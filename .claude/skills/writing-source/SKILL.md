---
name: writing-source
description: >
  Use before designing or editing anything under src/ (the npx command and its local
  server) or web/ (the Three.js page) - what may be read, what may reach the browser,
  how the deterministic core and the drawing code are split, types at boundaries, and
  error classes and codes.
---

# Writing Source

**Owns:** the judgment the linter and compiler cannot make about `src/` and `web/`.
**Does not own:** what the product shows (`docs/product/requirements.md`), tests
(`writing-tests`), scripts (`writing-repo-scripts`).

## The promises the product makes

Requirements sections 2, 5 and 6 are contract. In code they mean:

- `src/` never writes a file, never opens an outgoing connection and listens on
  `127.0.0.1` only. A new `node:child_process` call needs a reason in the pull request.
- The code of the last commit is only ever counted, by Git: its text never enters this
  process.
- Only allowlisted fields leave a reader. Extract the field; never pass a record on.
- The page loads nothing from another origin. Libraries are bundled, so they are
  `devDependencies`; the published package has no runtime dependency.

## The page

- `web/src/core/` is data and arithmetic: the same script and time always give the same
  frame. Time and randomness are arguments. Enforced by: `eslint.config.mjs`
  "core/deterministic".
- `web/src/view/` draws a moment `t`. It keeps no state that depends on the previous
  frame, because the video encoder jumps to any `t`.
- A line removed grows the island exactly as much as a line added, and removal is never
  drawn in red or as a loss.
- Shape comes from the history and a file's role, colour from the language or the chosen
  palette.

## Types at boundaries

- Take `unknown` at an untyped boundary and narrow it; `any` turns checking off for
  everything downstream. Prefer `satisfies` to `as`; an assertion gives no runtime
  safety, so narrow on runtime shape with a type guard.
- Prefer `interface X extends Y` to `type X = Y & Z`: intersections are much slower to
  check.
- `noUncheckedIndexedAccess`: treat the `undefined` branch as real. Under
  `exactOptionalPropertyTypes`, an argument whose omission would be a bug takes a
  required `T | undefined`.
- Model mutually exclusive shapes as a discriminated union on a literal field, not a bag
  of optional flags.
- Keep a constant next to the code that uses it; no shared `constants.ts`.

## Errors

- **`code` is the contract; `message` is not.** Callers branch on `code`, which changes
  only in a breaking release; `message` may be reworded in a patch.
- Subclass `Error`, set `this.name`, declare `readonly code = "ERR_…" as const`. Add
  `readonly` fields describing what was rejected (a limit, the flag's name) — never the
  rejected value itself.
- `ERR_` prefix, `SCREAMING_SNAKE_CASE`, naming the failure, not the function. Several
  structurally different failures are a union keyed on `code`, not one class with
  optional fields. A `scripts/**` code also carries the prefix of the check that raised
  it (`ERR_SMOKE_*`, `ERR_DEPENDENCY_*`); reuse an existing prefix.
- Adding, renaming or removing a `code` on a public error is a contract change.
