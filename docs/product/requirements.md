# repoarium — Requirements

- **Status:** product decisions signed off 2026-12-21. Sections marked _(proposal)_ are
  the working design: they hold until the prototype or a measurement disproves them, and
  a change replaces the text here.
- **Platform and stack:** an npm command (`npx repoarium`) that starts a local server
  and opens a Three.js page. ESM-only TypeScript, cut from
  `tomada1114/typescript-template`.

## 1. Overview

- **What it is:** run `npx repoarium` anywhere and every repository you work in appears
  as an island floating in one cyberspace, seen from an isometric angle. You can tell
  that a coding agent is working from the state of the world, without looking at its
  terminal. A video of about 20 seconds shows your own universe growing, ready to share.
- **Who it is for:** everyone who uses GitHub. Live activity starts with Claude Code and
  Codex.
- **What it competes on, in order:** fun to watch, striking, cool enough to share,
  something anyone wants to try. When two options conflict, this order decides.

## 2. Hard constraints

1. **Read-only.** Nothing is written to a repository, an agent's configuration or the
   home directory. The only files created are the ones the user saves from the page.
2. **No LLM.** No model is called, at build time or run time.
3. **No network.** No telemetry, no update check, no remote font, no GitHub API. The
   only listener is on `127.0.0.1`.
4. **Two agents, both required.** Claude Code and Codex are detected on equal terms. The
   repository itself is also developed from either one.
5. **Own visual identity.** No name, character, insignia or distinctive design of an
   existing game or franchise.

## 3. The world

| Subject            | Decision                                                                                                                                                             |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shape              | One world for all repositories: a core with floating islands. An island is a repository; closer in, its folders are districts                                        |
| Character          | The main language decides the kind of island (colour, terrain, air)                                                                                                  |
| Scale of drama     | Highlights are relative to that person's own history; land area follows real size                                                                                    |
| Overcharge         | Heavy rewriting of one place turns it unstable red-violet; when it settles it becomes a denser crystal. It is never called a bug                                     |
| Large deletions    | The island or district dissolves into particles and is rebuilt                                                                                                       |
| Inhabitants        | Voxel navigators. When files change they run there and build scaffolds of light; a commit turns the scaffolds to crystal at once                                     |
| Temperature        | Quiet normally, vivid only at a change                                                                                                                               |
| Idle               | Nothing is staged to fill silence, and past scenes are not replayed                                                                                                  |
| History            | An island is born on the day of your own first commit. Its size is the whole repository; the parts you touched are bright. A clone without your commits is not shown |
| Signals never used | Commit messages and release tags. Effects come from the amount, breadth, repetition and direction of change                                                          |

### 3.1 Form _(proposal)_

- Parallel projection from above at an angle. Rotation in 90° steps, three zoom levels:
  world, island, district.
- The core is a floating polyhedron; only its pulse rate follows total activity.
- An island is a set of tiles whose area is logarithmic in file count. The same
  repository always has the same shape and place, and a new island never moves another.
- At most 12 districts, from top-level folders; the rest share one. Low crystals and
  monoliths only, so a running navigator is never hidden.
- Paths of light join the core to each island. Import relations are not analysed.

| Kind           | Main languages         | Outline and terrain                       | Base colour |
| -------------- | ---------------------- | ----------------------------------------- | ----------- |
| Circuit city   | TypeScript, JavaScript | straight blocks, stacked thin plates      | `#38D6FF`   |
| Data forest    | Python, R              | branching pillars of light                | `#4DFFA6`   |
| Foundry        | Rust, C, C++           | cracked bedrock, light flowing in grooves | `#FF8A3D`   |
| Crystal garden | Swift, Kotlin, Dart    | clusters of sharp crystals                | `#FF7AC6`   |
| Orbital port   | Go, Java, C#           | rings and launch pads                     | `#8C8CFF`   |
| Archive        | mostly Markdown        | layered slabs and floating pages          | `#FFE08A`   |

Any other language is a quiet grid. Kinds must be told apart by outline, not colour
alone. `#FF2E88` is reserved for overcharge.

### 3.2 Activity _(proposal)_

| Signal                          | World                                                        |
| ------------------------------- | ------------------------------------------------------------ |
| Read                            | light falls on the district                                  |
| Write, or a working-tree change | a navigator runs there and builds a scaffold                 |
| Execute                         | ripples at its feet                                          |
| Search or an external tool      | an antenna rises above its head                              |
| Commit                          | scaffolds crystallise together and a wave crosses the island |

One session is one navigator; a sub-agent is a half-size copy. Head shape and colour are
fixed per session. A navigator has three states:

| State   | Condition                                        | Appearance             |
| ------- | ------------------------------------------------ | ---------------------- |
| Active  | a record within the last 60 s                    | runs and builds        |
| Focused | silent, but the reply has not ended              | pulses slowly in place |
| Resting | 10 s after the reply ended, or 10 min of silence | sits, light off        |

A push is not shown: nothing that may be read says that one happened.

The world runs 3 s behind, so that a record arrives before its moment is drawn. One
district written 24 times within 5 minutes overcharges the places worked on; it settles
at the next commit there or after 2 minutes without a write.

Waiting for approval cannot be told from a long task, so it is never claimed.

### 3.3 Camera and text _(proposal)_

- The world view holds still by default. The camera moves in only for a crystallising
  commit, a settling overcharge or a large dissolution: 6 s at most, 60 s apart.
- Clicking an island moves in, Esc moves out. The reduced-motion setting is respected.
- Text is island names and one line at the bottom; both fade after 10 s without input.

## 4. The growth video

- About 20 seconds, for the whole world or one island. Square by default, wide and tall
  as options. The first run opens with it; later runs go straight to the present.
- It ends on the whole world, an emblem, a short title and a small `npx repoarium` that
  can be removed. English and Japanese.
- Repository names are shown on screen and hidden by default in anything saved.
- Music is synthesised from the history. Sound is off at first, and the video must work
  without it.
- _(proposal)_ Only active days are on the time axis. The unit that assembles is the
  file, not the commit, so a one-commit repository also grows. Three to five highlights
  come from the person's own history, with no stretch of 5 s without change. Lockfiles,
  generated and vendored files are left out, and one commit has a ceiling on screen.
- _(proposal)_ Titles describe how it grew, never how good it is: Big Bang, Phoenix,
  Archipelago, Monolith, Metamorph.
- _(proposal)_ Frames are rendered one at a time from fixed records and a fixed seed, so
  the same input gives the same video. 1080×1080 at 30 fps, MP4; the final frame also as
  PNG.

## 5. Data

What is taken from an agent's records is time, kind of tool and place only.

| Source        | Used                                                                                                                                      | Never used                                                                    |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Agent records | time; read, write, execute or search; working folder; target folder; whether the reply ended; session identity; whether it is a sub-agent | conversation, reasoning, command text, output, code, URLs, cost               |
| Git           | commit time, changed paths and amounts, whether the commit is yours, size of uncommitted change                                           | commit messages, diff bodies, other people's names and addresses, remote URLs |

- Record lines also contain conversation, so the claim is exact: the reader extracts the
  allowed fields and neither stores nor sends the rest.
- File names become districts on the server and never reach the browser.
- `npx repoarium inspect` prints exactly what the browser would receive on opening.
- Lines are counted only for uncommitted change and for commits made while it runs.
  Counting a whole history takes Git half a minute; naming its files does not.
- Repositories in the records are found automatically. `npx repoarium <folder>` adds the
  ones inside a folder. Nothing else is searched.
- An unreadable or changed record format never breaks the world: it runs on Git alone.

**Codex while it runs** was observed on 2026-12-21 with Codex Desktop 0.179.0, over 7
minutes and 91 writes. One file per session, `sessions/<year>/<month>/<day>/rollout-*`,
only ever grows, by whole lines, about 0.05 s after the time written on the line. A
finished command is recorded only when it ends, so a long one is a silence (170 s seen)
inside a reply that has not ended. The Codex CLI and IDE extension have not been
observed; an unknown line still gives its time and nothing else.

What the readers do with it _(proposal)_:

- A session without a record for 30 minutes has no navigator.
- A worktree counts as its repository. Only your own commits are sent, matched by the
  `user.email` and `author.email` Git knows there.
- Districts are sent as numbers and file counts, without the folder's name.
- Lockfiles, generated and vendored files are left out before anything is counted.
- Hidden folders and shell scripts do not decide the main language.

## 6. Safety _(proposal)_

- Every Git call sets `GIT_OPTIONAL_LOCKS=0` and `GIT_NO_LAZY_FETCH=1`, and passes
  `-c core.fsmonitor=false`; diffs add `--no-ext-diff --no-textconv`.
- A repository's own `filter.*.clean` can run a command during `git status` or
  `git diff`. No reliable way to stop that is known yet; until one is, an affected
  island shows no uncommitted change. Affected means that a tracked file has a filter
  attribute for which such a program is configured.
- Submodules are not looked into, signatures are not checked and no transport is
  allowed, because each can run a program or connect.
- The server listens on `127.0.0.1`, checks Host and Origin, and requires a token made
  for each start. The page's CSP forbids outside connections. Fonts are bundled.

## 7. Performance targets _(proposal)_

- 3 s from command to visible world, after download, for 40 repositories and 20,000
  commits.
- At rest, rendering stops and CPU stays under 5%. 30 fps is enough while active.

## 8. Not in the first release

Walking the world yourself, an exhibition of well-known open source, agents other than
Claude Code and Codex, approval notices, import bridges, a time-lapse of today, replay
of past scenes, controlling an agent, accounts and cloud sync.

## 9. Stages

A stage starts only after the one before it has passed.

| Stage                 | Contents                                                                                              | Passes when                                                                                                                   |
| --------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 0. Look               | made-up data: three kinds of island, navigators, scaffold to crystal, overcharge, a 20 s growth video | no failure condition below holds, and the owner wants to share it                                                             |
| 1. Readers            | Claude Code, Codex and Git readers, the allowlist, `inspect`, the safety set                          | planted marker strings never appear in output; repositories and settings are byte-identical after a run; zero network traffic |
| 2. Present            | real islands, the three states, the camera, stopping at rest                                          | replaying one real day, activity is noticed; section 7 is met                                                                 |
| 3. Growth and sharing | the video, music, titles and emblems, hidden names, MP4 and PNG                                       | neither one island with 3 commits nor 38 islands drags; a hidden name appears in no image or file name                        |
| 4. Release            | English and Japanese README opening with the video, npm, MIT                                          | `npx repoarium` works on a clean Mac and Linux                                                                                |

**Stage 0 fails if** any of these holds:

1. With the window at the edge of vision, the start of activity is missed for 30 s in
   more than 3 of 10 tries.
2. A video of 3 repositories and 50 commits has 5 s or more without change.
3. At 500 px wide, silent and without names, the kinds of island cannot be told apart.
