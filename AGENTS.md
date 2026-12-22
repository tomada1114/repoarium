# Project Guide

This file is the source of truth for every agent working in this repository. It holds
what has to be true _before_ you know which task you are on: what this package is, how
to check a change, and which decisions need a human. `CLAUDE.md` only imports it.

Machine-enforceable rules are not written down here. `eslint.config.mjs`,
`tsconfig.json`, `.prettierrc.json`, `vitest.config.ts` and `pnpm-workspace.yaml` are
the source of truth for those, and running the gate is how you learn them. The
conventions of a particular kind of work live in `.agents/skills/` (loaded when the task
matches a description).

Everything an agent needs is in this repository. A cloud session starts with nothing
else — no personal skills, sub-agents or settings — so never rely on one being present.

## Overview

`npx repoarium`, run inside a Git repository, plays its whole history as one floating
island that grows in about 12 seconds inside a glass vessel, and ends on a picture and a
number made to be shared. Lines added and lines removed count the same.
[docs/product/requirements.md](docs/product/requirements.md) says what it is, what is
undecided, and which stage comes next; read it before designing anything a user sees.

- **What decides between options:** fun to watch, striking, cool enough to share,
  something anyone wants to try — in that order.
- **Never:** write to a repository or the home directory; call an LLM; open a network
  connection beyond `127.0.0.1`; read commit messages, diff bodies or authors; let
  anything but counts of the current code leave Git; borrow an existing franchise's
  names or designs.
- **Not in the first release:** requirements section 7.

It is an ESM-only TypeScript command published to npm, with no import surface.
Development runs on Node 24; the published floor is `engines.node`. pnpm 11 is the
package manager, used through Corepack.

## Setup

A fresh checkout (a cloud session included) runs `pnpm install` and then
`pnpm hooks:install` before its first commit. The pre-commit hook is the only layer that
blocks a secret from being committed, and it exists only once it is installed.

## Quick reference

```sh
pnpm check:quick   # format check, lint, typecheck, tests — the everyday gate
pnpm check         # the full gate, including build and packaging
pnpm dev           # the page with made-up data, reloading on edit
pnpm fix           # ESLint autofix, then Prettier
pnpm test          # tests only
pnpm test:coverage # tests with the coverage thresholds enforced
pnpm test:e2e      # open the built page in a real browser
pnpm agents:sync   # copy skills and sub-agents for the other agent
pnpm build         # emit dist/ from src/ and web/
pnpm package:check # build and pack once, then run every artifact check
pnpm package:smoke # install the tarball into throwaway consumers and run it
pnpm repo:labels   # create/update GitHub labels from .github/labels.yml
```

Run a single test file with `pnpm exec vitest run tests/<name>.test.ts`.

`pnpm check:quick` is the full local source gate, and CI runs those source/package
checks as separate steps, so a green run here means those are green too. `lefthook`'s
pre-commit hook runs a staged-file-scoped version of the same tools before every commit.
Nothing — not a hook, not a workflow — defines a check of its own; they all call these
scripts.

Development and source checks stay on Node 24. The published floor is lower, so the
`package-floor` CI job builds and packs on Node 24, then consumes that artifact with
`pnpm --config.runtime-on-fail=ignore run package:smoke -- --pack-dir .smoke` on that
floor. The override is only for that compatibility check. Never relax
`devEngines.runtime`'s `onFail: error` for normal development or source checks.

## Validating a change

Run the narrowest check that can fail, then the gate. Reaching for `pnpm check` on every
edit is slow enough that it stops being run at all.

| What you changed                         | The narrowest check that can fail                                       |
| ---------------------------------------- | ----------------------------------------------------------------------- |
| A module under `src/` or `web/src/core/` | `pnpm exec vitest run tests/<module>.test.ts`                           |
| Anything drawn                           | `pnpm dev` and look at it, then `pnpm build && pnpm test:e2e`           |
| A test                                   | `pnpm exec vitest run tests/<name>.test.ts`                             |
| A script under `scripts/`                | `pnpm exec vitest run tests/<script>.test.ts`                           |
| A skill under `.agents/skills/`          | `pnpm fix`, `pnpm agents:sync`, then `tests/skills-frontmatter.test.ts` |
| `package.json`, `pnpm-workspace.yaml`    | `pnpm install`, then `pnpm check`                                       |
| Markdown                                 | `pnpm fix`                                                              |

## Architecture

```
src/          # the command: options, local server, reader of Git (no dependencies)
web/
├── index.html
└── src/
    ├── core/ # what the island is at time t: pure, no DOM, no clock
    ├── view/ # draws that moment with Three.js, encodes the video
    └── main.ts
```

`scripts/*.mjs` is repository automation that never ships. Two facts hold for every
change, because no config can check whether a change was meant:

- Options, exit codes, what is read and what the page shows are the published contract.
  A change to them carries its tests, README and a `Release impact:` line in one pull
  request (`release-impact` owns the semver call).
- An error's `code` is contract; its `message` is not.

## Skills and sub-agents

This repository is developed from both Claude Code and Codex, on equal terms. Guidance
has one source and a generated copy; `pnpm agents:check` fails when they drift.

| What            | Edit                                                 | Generated              |
| --------------- | ---------------------------------------------------- | ---------------------- |
| This file       | `AGENTS.md`                                          | `CLAUDE.md` imports it |
| Skills          | `.agents/skills/`                                    | `.claude/skills/`      |
| Sub-agent tiers | nowhere here: `.claude/agents/` is generated outside | `.codex/agents/`       |

Each skill owns one kind of work; its `description` says when. Read `writing-source`
before designing a change to `src/` or `web/`, and `authoring-skills` before editing a
skill.

The sub-agent tiers are `executor`, `architect`, `scout` and `worker`. Delegate by
naming a tier, never a bare model: each tier file carries its effort and instructions.
Pick the tier by its `description`. Most work needs no delegation, and a decision that
needs this conversation stays with the main session. Repository prose names tiers by
role only, never a model or an effort level.

## Security and human approval

- **Commit, push, pull request, merge, and publish need a human's go-ahead.** Nothing in
  this repository blocks the dangerous spellings mechanically; this sentence is the
  rule.
- **Standing exceptions.** When the user explicitly asks for one of these skills, that
  request is the go-ahead for the writes the skill exists to make, for that invocation
  only. A skill the model loads on its own, or reads during analysis, authorizes
  nothing.
  - `smart-commit`: commits of the working tree, and pushing them to the current branch
    when asked to push.
  - `create-pr`: pushing the current branch and creating or updating its pull request.
  - `shipping-issues`: the writes its `SKILL.md` lists — issue labels, branches, pushes,
    the pull request, merging it once CI passes, follow-up issues, and removing the
    branches and worktrees it created.

  None of them covers publishing, a release tag, `pnpm repo:labels`, a workflow
  dispatch, or a gate change. A skill that reaches one stops and asks.

- **Never bypass the hooks** — no `--no-verify`, no `LEFTHOOK=0`, no other way of
  turning the pre-commit hook off. It is the only check that stops a secret, and it
  cannot see itself being disabled.
- Never read or write `.env*` (the `.example`, `.sample` and `.template` variants are
  fine) or anything under `secrets/`. Never write a credential into a tracked file.
- Every pull request states whether a release is required; `release-impact` holds the
  two literal forms and the semver call.
- `pnpm-lock.yaml` is generated by `pnpm install`, never hand-edited;
  `managing-dependencies` holds the reasoning.
- Never weaken a gate to make a run pass: no lowered coverage threshold in
  `vitest.config.ts`, no file added to `coverage.exclude` to move a number, no deleted
  security workflow, no removed `--frozen-lockfile`, no removed or relaxed ESLint rule
  or `pnpm-workspace.yaml` supply-chain setting, no `@ts-ignore`, no blanket
  `eslint-disable`, no skipped or deleted test. If a gate is wrong, say so and let a
  human decide.
- A denied command is not re-spelled (`git -C`, `bash -c`, a wrapper). Fix what made the
  workaround look necessary, or ask.

The hook and gate rules stay here rather than in a skill, because the agent they have to
reach is looking at a red run and has classified its task as "make CI green", so no
skill fires. Which layer enforces what, and what none of them sees, is `changing-gates`.

## Conventions

- All committed code, comments, configuration, and public documentation are in English.
- **A comment carries only what the code cannot** — a non-obvious why, a trap the next
  edit would spring, an external constraint. Default to none and keep the rest to a line
  or two.
- Do what was asked; nothing more. Prefer editing an existing file to creating a new
  one, and do not add documentation files that were not requested.
- Note improvements you spot outside the current scope instead of making them.
