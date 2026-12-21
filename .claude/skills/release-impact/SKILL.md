---
name: release-impact
description: >
  Use when deciding whether a change is breaking and which semver level (MAJOR, MINOR,
  PATCH) it deserves, whether a PR needs a release at all, or how to word the `Release
  impact:` line in a PR body; when adding, removing, or renaming a command-line option,
  an output format, or an error `code`; or when writing a CHANGELOG.md entry.
---

# Release Impact

**Owns:** what a pull request must carry about its release consequences, and the semver
call. **Does not own:** what the public surface may contain (`writing-source`), doc
content (`create-pr`), dependency ranges (`managing-dependencies`).

## Same-PR checklist

The package is a command, so its public surface is what a user can observe: options,
exit codes, the shape of `repoarium inspect` output, what is read, the page, and the
supported Node range. A change to it lands in **one pull request** with its tests, the
README, and a release-impact note.

No gate reconstructs this list for you. `pnpm check` proves the package builds and
packs; it cannot tell you whether the change was _meant_, or what it does to the
version. That is what the release-impact note has to say — write it, do not let the gate
stand in for it.

## State the decision in every PR

Every pull request states whether a release is required, so a reviewer can tell an
intentional no-release change from a forgotten decision. Write one of these two literal
forms in the PR body:

```
Release impact: yes — <MAJOR|MINOR|PATCH>. <one line: what changed and why>.
Release impact: no — <one line: why this change has no published effect>.
```

A missing statement is not a "no" — treat it as an incomplete PR and ask for the line
before approving.

## Deciding MAJOR, MINOR, or PATCH

Judge the diff against what a user can observe, not against the implementation:

| Change                                                   | Level |
| -------------------------------------------------------- | ----- |
| Remove or rename an option, or change its meaning        | MAJOR |
| Change the shape of `inspect` output, or an error `code` | MAJOR |
| Read something that was not read before                  | MAJOR |
| Raise the `engines` floor                                | MAJOR |
| Add an option, a kind of island, or an effect            | MINOR |
| Reword a message, fix a bug, bump a dependency           | PATCH |

An error `code` is contract; an error `message` is not — **BACKGROUND:**
`writing-source` ("Errors") explains why that split exists and how the two fields are
used.

When a change spans more than one row (say, an added option alongside a renamed one),
the level is the highest row it touches — MAJOR outranks MINOR outranks PATCH for the
same PR.

Decide the level from the table first, then apply the version this package is actually
on. While it is below `1.0.0`, a MAJOR change ships as a minor bump and **must** carry
migration instructions for consumers; after `1.0.0` it ships as a major bump. Read the
current version from `package.json` rather than assuming which period applies — the note
still names the level the table gave, so the reviewer sees the breaking change rather
than a minor bump that hides one.

## CHANGELOG.md

`CHANGELOG.md` follows Keep a Changelog categories and SemVer, and is updated by release
pull requests, not by every feature PR — a feature PR states its release impact per the
section above; translating that into a changelog entry happens when the release PR is
cut. It is Prettier-ignored so entries stay focused on published changes rather than
reformatting noise. Write an entry in terms of observable behavior for a consumer, never
in terms of which files changed.

## Done when

- `pnpm check` is green, including `package:smoke` — this proves the package builds and
  packs, but proves nothing about intent.
- The PR body carries either a release-impact note (`yes` with a level and reason) or an
  explicit `no` statement, per the section above.
- Publishing itself is not part of this checklist: AGENTS.md gates commit, push, PR, and
  publish behind a human.
