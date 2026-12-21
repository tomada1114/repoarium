# repoarium

[![CI](https://github.com/tomada1114/repoarium/actions/workflows/ci.yml/badge.svg)](https://github.com/tomada1114/repoarium/actions/workflows/ci.yml)

Every repository you work in, as an island growing in one cyberspace.

> **Status: in development.** The page shows made-up repositories and reads nothing on
> your computer; only `inspect` reads. Nothing is published to npm yet.

## Try it

```sh
pnpm install
pnpm build
node dist/cli.js
```

Requires Node.js 22 or newer to run; development uses Node.js 24. It opens
`http://127.0.0.1:<port>` in your browser.

- **Watch it grow** — 20 seconds from nothing to three islands.
- **Live** — three islands where work comes and goes. Click an island to move closer,
  Escape to move back, arrow keys to turn.
- **Save video / Save image** — a square MP4 or PNG, encoded in the page. Use a recent
  Chrome.

## See what it would read

```sh
node dist/cli.js inspect            # the repositories in your agents' records
node dist/cli.js inspect ~/projects # and the ones inside a folder
```

This prints, as JSON, exactly what the page will receive: repository names, and times,
amounts and kinds of activity. Conversation, commands, code, commit messages, file and
folder names and other people's names are never in it. It needs Git, reads the session
files of Claude Code and Codex, and can take half a minute with a very large history.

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
