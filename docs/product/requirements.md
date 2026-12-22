# repoarium — Requirements

- **Status:** product decisions signed off 2026-12-21, replacing the live view of
  working agents. Sections marked _(proposal)_ are the working design: they hold until
  the prototype or a measurement disproves them, and a change replaces the text here.
- **Platform and stack:** an npm command (`npx repoarium`) that starts a local server
  and opens a Three.js page. ESM-only TypeScript, cut from
  `tomada1114/typescript-template`.

## 1. Overview

- **What it is:** run `npx repoarium` inside a Git repository and watch its whole
  history build one floating island in about 12 seconds. A glass closes over it, and its
  number is engraved on the base: a picture made to be shared.
- **Who it is for:** anyone with a Git repository. The more somebody has changed, the
  more there is to be proud of.
- **What it competes on, in order:** fun to watch, striking, cool enough to share,
  something anyone wants to try. When two options conflict, this order decides.

## 2. Hard constraints

1. **Read-only.** Nothing is written to the repository, its configuration or the home
   directory. The only files created are the ones the user saves from the page.
2. **No LLM.** No model is called, at build time or run time.
3. **No network.** No telemetry, no update check, no remote font, no GitHub API. The
   only listener is on `127.0.0.1`. A public repository is shown once it is cloned.
4. **Git only.** Records of coding agents, and any other file outside the repository,
   are not read.
5. **Own visual identity.** No name, character, insignia or distinctive design of an
   existing game or franchise.

## 3. What is shown

| Subject            | Decision                                                                                                                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| World              | A small world in a glass, as the name says. The island grows above a base of wood and brass; at the end the glass comes down over it and the number is engraved on the plate                                                     |
| Repository         | One: the one around the current folder, or around the folder given                                                                                                                                                               |
| Whose work         | Everybody's commits, without telling them apart                                                                                                                                                                                  |
| Added and removed  | Equal. One line removed grows the island exactly as much as one line added. Neither is ever drawn as a loss, and red is not used for removal                                                                                     |
| How removal moves  | Blocks break apart and their pieces flow back into the same place, which then grows. The same number of lines gives the same land, whichever they were; what was removed also runs through it as water                           |
| Scale              | One ruler for everybody, compressed: more change is a larger island. A short history gets a closer camera and a shorter film                                                                                                     |
| Highlights         | Relative to that repository's own history                                                                                                                                                                                        |
| Colour             | Each block has the colour people associate with its language. The viewer can switch to another palette                                                                                                                           |
| Difference         | Two repositories are told apart by outline alone, with the colour removed. How the work was spread shapes the land, and a name on the plate says what it became. Kinds, never grades: each one has to look as good as the others |
| Shape              | From the history and from what a file is for, never from the language                                                                                                                                                            |
| Meaning of code    | Windows are functions, bridges join files that change together, the shape of a building says what its files are for. Counts only: nothing is rated, and no quality or complexity is judged                                       |
| Characters         | None. The island and the number are the subject                                                                                                                                                                                  |
| Another day        | The same history looks different later: the time of day and the season of the run decide the light and what drifts in the glass, and the last seven days are shown for themselves. Nothing is stored for this                    |
| Light              | Restrained. Shapes read before glow. Ordinary days have only the touch of a landing: a dip, a ripple, a little dust. Spectacle belongs to highlights and the ending                                                              |
| Live activity      | None. Reload the page to read the history again                                                                                                                                                                                  |
| Signals never used | Commit messages, diff bodies, authors and release tags                                                                                                                                                                           |

### 3.1 The island _(proposal)_

- Ground is a disc of square plots whose radius follows the logarithm of all lines
  changed. Its coast bulges where the history was busy, read clockwise from first to
  last commit.
- The days decide the land. One day with at least half of all lines: a volcano, with a
  glowing mouth and lava down its front. The three largest days with at least 40%:
  snow-capped peaks, one for each of those days that has at least 8%. Otherwise
  terraces: pale steps without files down to the coast, with more of them after 30 and
  100 days of work where there is room. A small volcano is steeper and has a shore of
  bare rock, or it would look like a block. A summit rises in the film during the day it
  stands for.
- Folders decide the coast. When the lines are spread as widely as over five equal
  folders, and there is room, each folder is an islet of its own; else one island.
- Removed lines are water. One, two or three streams from 10%, 25% and 42% of all lines;
  they run to the coast and fall, and swell as lines are removed. Among islets, the
  three, six or nine largest have one each if they are large enough.
- The name on the plate is put together from these: the days with work, the land, and
  what it is known for, if anything stands out (tests 25%, removed lines 45%, documents
  75%, settings 40%). For example "one-day volcano of lighthouses".
- Buildings on a slope are lower, so that they do not hide the mountain.
- On one island, a top-level folder is a slice. Within a slice the oldest files are in
  the middle, so the island grows outwards like the rings of a tree.
- A column's height follows a root of the lines changed on its plot, so that the places
  of the most work stand out as towers. The three most changed plots carry a crystal.
- A test is a banded lighthouse, a document a pile of books, a setting a block with a
  mast; everything else is a plain building. The path decides. Where files share a plot,
  the role with the most lines changed wins.
- A window is a function or method in the last commit. A slab has room for eight; a
  place with more has all of its windows lit. The count is an estimate by the look of
  each line: within 7% of a real parser on three TypeScript repositories, 0.2% on two
  Python ones.
- A bridge joins two files that shared at least three commits, and at least 30% of the
  commits of either. Commits across more than 12 files are left out. At most nine, one
  to a place, and only where it clears the roofs and the glass.
- The same history always gives the same island, on any computer.

### 3.2 The film _(proposal)_

- It starts by itself and stops on the finished island. With reduced motion, the page
  opens on the finished island.
- 7 to 13 s, about 12 for an ordinary repository. It starts slowly and gathers speed.
  Only active days are on the time axis, and a day gets more time the more it changed.
- An added block lands from above. Removal follows section 3.
- Up to four days that changed far more than the average are highlights: their blocks
  whirl in together, the date appears, a wave crosses the base and the camera moves in.
- When the last seven days before the run changed something, and there is older work,
  they come last, after a pause: the rest of the island steps back, the places that grew
  glow, and the picture says "this week" with the lines changed. A week without work
  leaves this part out; nothing says that it is missing.
- A bridge is built when its two files change together for the third time.
- While the glass settles, the island darkens a little and the windows light up one by
  one, at any hour, as the number of functions is counted up above the glass.
- A count of lines changed runs from the start. At the end it is engraved on the plate,
  large, with added and removed below it at equal size, and a small `npx repoarium`.
- Frames are a function of the history, the moment of the run and the time in the film,
  so the same input gives the same video. 1080×1080 at 30 fps, MP4; the last frame also
  as PNG.

| Of the run | Decides                                                                                              |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| Hour       | morning (5–10), day (10–16), evening (16–19) or night                                                |
| Month      | snow (December–February), petals (March–May), motes or fireflies (June–August), leaves (to November) |

### 3.3 The page _(proposal)_

- After the film: drag or use the arrow keys to turn, click to move in, replay, change
  the palette, save the video or the image.
- A small legend in the bottom corners says what things mean: colour is a language, with
  its share of the lines; loose pieces are removed lines, a crystal is one of the three
  most changed places, gold is this week. The land, the three shapes, bridges and the
  number of functions have an entry when they occur. It is in the saved picture as well.
  Another palette has no language colours, so that part goes.
- While moved in, a visible button leads back to the whole island. Escape does the same.
- The repository's name is on the page. It is left out of anything saved unless the user
  switches it on, and never in a file name.
- At rest, rendering stops.

## 4. Data

| Used                                                                                                                                                                             | Never used                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| commit order and time; per file the number of lines added and removed; path, for its folder, language, role and renames; the number of functions in each file of the last commit | commit messages, diff bodies, earlier contents of files, names and addresses of people, remote URLs, uncommitted work |

- The files of the last commit are searched on this computer, by Git itself, which
  answers with a number per file. No line of code reaches repoarium or the browser.
- File and folder names become numbers on the server and never reach the browser.
- `npx repoarium inspect` prints exactly what the browser would receive.
- History is what `HEAD` can reach, without merge commits.
- Lockfiles, generated and vendored files are left out of the picture and of the count.
  Binary files have no lines.
- A clone without file contents cannot be counted, and says so instead of guessing.

## 5. Safety

- Every Git call sets `GIT_OPTIONAL_LOCKS=0` and `GIT_NO_LAZY_FETCH=1`, and passes
  `-c core.fsmonitor=false`; diffs add `--no-ext-diff --no-textconv`, the search
  `--no-textconv`.
- The working tree is never compared, so no `filter` program of a repository can run.
  Signatures are not checked and no transport is allowed.
- The server listens on `127.0.0.1`, checks Host and Origin, and requires a token made
  for each start. The page's CSP forbids outside connections. Fonts are bundled.

## 6. Performance targets _(proposal)_

- 10 s from command to moving picture for 12,000 commits, 1 s for 600 of ordinary size;
  one enormous commit can take several seconds by itself. The page shows how far reading
  is. Measured on an M2 laptop: 7 to 9 s for 12,299 commits, 0.6 s for 570.
- 60 fps on a laptop while the film runs.

## 7. Not in the first release

Several repositories at once, a list to choose from, fetching from a host, telling
people apart, live activity, music, wide and tall video, accounts and cloud sync.

## 8. Stages

A stage starts only after the one before it has passed.

| Stage        | Contents                                                | Passes when                                                                                 |
| ------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 0. Prototype | a real history as film, last picture, palettes and page | the owner wants to share it; neither 3 commits nor 12,000 drags                             |
| 1. Trust     | the promises of sections 2, 4 and 5 under test          | planted marker strings never appear in output; the repository is byte-identical after a run |
| 2. Release   | README opening with the video, npm, MIT                 | `npx repoarium` works on a clean Mac and Linux                                              |
