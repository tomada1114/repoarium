# repoarium

[![CI](https://github.com/tomada1114/repoarium/actions/workflows/ci.yml/badge.svg)](https://github.com/tomada1114/repoarium/actions/workflows/ci.yml)

Watch the whole history of a Git repository grow into a small world in a glass, in about
12 seconds.

> **Status: in development.** This is a prototype, and nothing is published to npm yet.

## Try it

```sh
pnpm install
pnpm build
node dist/cli.js                # the repository around the current folder
node dist/cli.js ~/projects/app # or around another one
```

Requires Node.js 22 or newer and Git to run; development uses Node.js 24. It opens
`http://127.0.0.1:<port>` in your browser. Use a recent Chrome to save videos.

- Every line changed makes the island grow. Lines added and lines removed count the
  same: removed work breaks apart, flows back and becomes growth.
- No two look alike. Work done in one huge day becomes a volcano, a few great days
  become snowy peaks, steady work becomes terraces. Work across many folders breaks up
  into islets, and the more was rewritten, the more water runs. The plate gives your
  island its name, such as "one-day volcano of lighthouses".
- Folders are slices of the island, the oldest files are in the middle, and each block
  has the colour of its language. **Colours** switches to another palette.
- Buildings say what their files are for: tests are lighthouses, documents are piles of
  books, settings carry a mast. A bridge joins two files that keep changing together.
- Every lit window is a function or method in today's code. They light up at the end,
  and the picture says how many there are. The number is an estimate.
- The days that changed the most come whirling in with their date. A crystal marks the
  three most changed places. At the end a glass closes over the island, and the number
  of lines is engraved on its base.
- Run it again another day: the last seven days are shown for themselves, and the hour
  and the season of your run decide the light and what falls in the glass.
- After the film, drag or use the arrow keys to turn, and click to move closer. **←
  Whole island** or Escape leads back.
- Save the film as a square MP4 or its last picture as a PNG. The repository's name is
  in them only if you switch on **Name in picture**.
- To see a public repository, clone it first. A partial clone (`--filter`) cannot be
  counted.

Lockfiles, generated files and vendored code are not counted, nor are merge commits.

## See what it would read

```sh
node dist/cli.js inspect ~/projects/app
```

This prints, as JSON, all that the page receives: the repository's name, the time of
each commit, and per file the number of lines added and removed, its language, what it
is for (code, test, docs or settings), how many functions it has now and a number for
its folder. To count functions, Git searches the files of the last commit on your
computer and answers with numbers only. Commit messages, code, file and folder names and
people's names are never in it.

## What it will never do

It never writes to a repository, never calls a language model, and never connects to
anything but `127.0.0.1`. [The requirements](docs/product/requirements.md) say what it
reads.

## Development

```sh
corepack pnpm@11.18.0 install --frozen-lockfile
pnpm hooks:install
pnpm check
```

`pnpm dev` and `/?demo=300` show a made-up history of 300 commits; `&at=5` holds the
film at five seconds, and `&when=2026-04-05T08:00` plays it as on a spring morning. See
[CONTRIBUTING.md](CONTRIBUTING.md) for the complete workflow.

## License

[MIT](LICENSE) © tomada
