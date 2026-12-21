# repoarium

[![CI](https://github.com/tomada1114/repoarium/actions/workflows/ci.yml/badge.svg)](https://github.com/tomada1114/repoarium/actions/workflows/ci.yml)

Every repository you work in, as an island growing in one cyberspace.

> **Status: in development.** The page shows your own repositories, live. The growth
> video still uses made-up ones, and nothing is published to npm yet.

## Try it

```sh
pnpm install
pnpm build
node dist/cli.js
```

Requires Node.js 22 or newer to run; development uses Node.js 24. It opens
`http://127.0.0.1:<port>` in your browser.

- Every repository in the records of Claude Code and Codex is an island;
  `node dist/cli.js ~/projects` adds the ones inside a folder.
- An island lights up while an agent works on it, scaffolds appear where files change,
  and a commit turns them to crystal. When nothing happens, nothing moves.
- Click an island to move closer, Escape to move back, arrow keys to turn. Move the
  pointer to see the names.
- The address holds a key made for this start; without it the page stays empty.

Add `?mode=growth` before the `#` for the 20-second demo with made-up islands, which you
can save as a square MP4 or PNG. Use a recent Chrome.

## See what it would read

```sh
node dist/cli.js inspect            # the repositories in your agents' records
node dist/cli.js inspect ~/projects # and the ones inside a folder
```

This prints, as JSON, what the page receives: repository names, and times, amounts and
kinds of activity. Conversation, commands, code, commit messages, file and folder names
and other people's names are never in it. It needs Git and reads the session files of
Claude Code and Codex.

## What it will never do

It never writes to a repository or an agent's settings, never calls a language model,
and never connects to anything but `127.0.0.1`.
[The requirements](docs/product/requirements.md) say what it will read, field by field.

## Development

```sh
corepack pnpm@11.18.0 install --frozen-lockfile
pnpm hooks:install
pnpm check
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the complete workflow.

## License

[MIT](LICENSE) © tomada
