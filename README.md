# repoarium

[![CI](https://github.com/tomada1114/repoarium/actions/workflows/ci.yml/badge.svg)](https://github.com/tomada1114/repoarium/actions/workflows/ci.yml)

Every repository you work in, as an island growing in one cyberspace.

> **Status: a prototype of the look.** It shows made-up repositories and reads nothing
> on your computer. Nothing is published to npm yet.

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
