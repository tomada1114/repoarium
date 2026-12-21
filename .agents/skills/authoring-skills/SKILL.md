---
name: authoring-skills
description: >
  Covers where agent guidance in this repository belongs — a config, AGENTS.md, or a
  skill under .agents/skills/ — how a SKILL.md is shaped, and how it is copied so that
  Claude Code and Codex load the same text. Use when adding, editing, or reviewing a
  skill or sub-agent, when `pnpm agents:check` fails, deciding where new guidance goes,
  or investigating why a skill never fires.
---

# Authoring Skills

**Owns:** where a piece of agent guidance lives, and the shape of a skill. **Does not
own:** the content of any one skill; the `.mjs` contract for a script a skill ships
(`writing-repo-scripts`); `.claude/agents/`, which is generated outside this repository
and never edited here.

## Two agents, one source

Claude Code and Codex must be able to do the same work here. Edit a skill in
`.agents/skills/` only, then run `pnpm agents:sync`: it copies skills to
`.claude/skills/` and converts `.claude/agents/*.md` to `.codex/agents/*.toml`. Never
use a feature only one of them has (path-scoped rules, extra frontmatter keys, a tool
name in prose).

## Where guidance belongs

Put each rule in exactly one place, the first that fits:

1. **A config** (`eslint.config.mjs`, `tsconfig.json`, `vitest.config.ts`, a test) when
   a machine can check it. Then write nothing; the gate teaches it.
2. **`AGENTS.md`** when it must hold before the task is known, or is a prohibition an
   agent meets while its declared task is something else ("never weaken a gate").
3. **`.agents/skills/<name>/`** when it is judgment about a kind of file, or a recurring
   workflow or decision someone asks for by name (shipping an issue, landing bot PRs,
   deciding a semver level).

A rule stated in two places costs context twice and the copies drift. Extend an existing
skill rather than adding a near-duplicate, and add none for a fact stated once.

## Shape of a skill

- `.agents/skills/<name>/SKILL.md`, one directory level, `name` byte-identical to the
  directory. No nested file named `SKILL.md`; name reference files for their content.
- Frontmatter has exactly `name` and `description`. The description is a retrieval
  string — the situation, file globs, commands and errors that should load it — never a
  summary of the workflow. English only; length-capped.
- Open with `**Owns:**` / `**Does not own:**`, naming the neighbor that owns each
  adjacent decision. Point at another skill by name with `**REQUIRED:**` (must load) or
  `**BACKGROUND:**` (explains why).
- Do not restate what a config enforces: `Enforced by: <file> "<setting>".` and spend
  the words on the judgment the config cannot express.
- Target 150 body lines, never over 200; a `references/*.md` file under 400 lines,
  linked relatively, one level deep.
- Name sub-agents by tier (`executor`, `architect`, `scout`, `worker`), never a model or
  effort.

## Checks

Enforced by: `tests/skills-frontmatter.test.ts` (frontmatter keys, `name` match, length
cap, English). `tests/sync-agents.test.ts` (the copies match). Prettier and `typos`
cover `.agents/skills/`. Any backticked repository path in a skill or AGENTS.md must
exist.

```bash
pnpm fix
pnpm agents:sync
pnpm exec vitest run tests/skills-frontmatter.test.ts
```
