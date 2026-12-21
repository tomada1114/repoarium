import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, Socket, type Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { isolatedGitEnv } from "../scripts/lib/git-env.mjs";
import { run } from "../src/cli.js";
import { World, type WorldOptions } from "../src/observe.js";
import type { Snapshot } from "../src/report.js";

/** Stands in every place that must never be shown. */
const SECRET = "PLANTED";
const NOW = 1_800_000_000;
const ME = "me@example.com";

let root: string;
let home: string;
let bin: string;
let traps: string;
let gitCalls: string;
let remote: Server;
let connections = 0;

const inHome = (...parts: string[]): string => path.join(home, ...parts);

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** A program that leaves a trace when it runs, then does what Git expects of it. */
function trap(name: string, then: string): string {
  const file = path.join(bin, `${name}.sh`);
  write(file, `#!/bin/sh\n: > '${path.join(traps, name)}'\n${then}\n`);
  execFileSync("chmod", ["+x", file]);
  return file;
}

function git(cwd: string, args: readonly string[], at = 1_700_000_000): string {
  const date = `${String(at)} +0000`;
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...isolatedGitEnv(),
      HOME: home,
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_DATE: date,
    },
  });
}

function commit(cwd: string, at: number, ...options: string[]): void {
  git(cwd, ["add", "-A"]);
  git(cwd, ["commit", "-q", "-m", `${SECRET} message`, ...options], at);
}

function makeIsland(): string {
  const repo = inHome("work", "island");
  mkdirSync(repo, { recursive: true });
  git(repo, ["init", "-q", "-b", `${SECRET}-branch`]);
  write(path.join(repo, `${SECRET}-src`, `${SECRET}.ts`), "one\ntwo\n");
  write(path.join(repo, ".gitattributes"), "*.ts diff=trapped\n");
  commit(repo, 1_700_000_000);
  write(path.join(repo, `${SECRET}-src`, "other.ts"), "x\n");
  commit(repo, 1_700_000_100, `--author=${SECRET} Person <${SECRET}@example.com>`);
  write(path.join(repo, `${SECRET}-src`, `${SECRET}.ts`), "one\nthree\nfour\n");
  git(repo, [
    "config",
    "gpg.program",
    trap(
      "gpg",
      "echo '[GNUPG:] SIG_CREATED ' >&2; echo '-----BEGIN PGP SIGNATURE-----'",
    ),
  ]);
  commit(repo, 1_700_000_200, "-S");
  rmSync(path.join(traps, "gpg"));

  write(path.join(repo, `${SECRET}-src`, `${SECRET}.ts`), `${SECRET}\n`);
  write(path.join(repo, `${SECRET}-new`, "untracked.ts"), SECRET);
  const settings: readonly (readonly [string, string])[] = [
    ["remote.origin.url", `https://${SECRET}.example/x.git`],
    ["log.showSignature", "true"],
    ["core.fsmonitor", trap("fsmonitor", "exit 1")],
    ["diff.external", trap("external", "")],
    ["diff.trapped.textconv", trap("textconv", 'cat "$1"')],
  ];
  for (const [key, value] of settings) git(repo, ["config", key, value]);
  return repo;
}

function makeFiltered(): string {
  const repo = inHome("work", "filtered");
  mkdirSync(repo, { recursive: true });
  git(repo, ["init", "-q"]);
  write(path.join(repo, "data.dat"), "one\n");
  write(path.join(repo, ".gitattributes"), "*.dat filter=trapped\n");
  commit(repo, 1_700_001_000);
  git(repo, ["config", "filter.trapped.clean", trap("clean", "cat")]);
  write(path.join(repo, "data.dat"), "two\n");
  return repo;
}

/** A clone without old file contents, which Git would fetch when asked to diff. */
function makePartial(port: number): string {
  const origin = path.join(root, "origin");
  mkdirSync(origin);
  git(origin, ["init", "-q"]);
  write(path.join(origin, "src", "a.go"), "one\n");
  commit(origin, 1_700_002_000);
  write(path.join(origin, "src", "a.go"), "two\n");
  commit(origin, 1_700_002_100);
  git(origin, ["config", "uploadpack.allowFilter", "true"]);
  git(origin, ["config", "uploadpack.allowAnySHA1InWant", "true"]);
  const repo = inHome("work", "partial");
  git(home, ["clone", "-q", "--filter=blob:none", `file://${origin}`, repo]);
  git(repo, ["config", "remote.origin.url", `http://127.0.0.1:${String(port)}/x.git`]);
  return repo;
}

const line = (value: unknown): string => `${JSON.stringify(value)}\n`;
const iso = (at: number): string => new Date(at * 1000).toISOString();

function makeRecords(repo: string): void {
  const file = path.join(repo, `${SECRET}-src`, `${SECRET}.ts`);
  const claude = { cwd: repo, gitBranch: SECRET, sessionId: SECRET, slug: SECRET };
  write(
    inHome(".claude", "projects", "p", `${SECRET}.jsonl`),
    line({ type: "custom-title", title: SECRET }) +
      line({
        ...claude,
        type: "user",
        timestamp: iso(NOW - 60),
        message: { content: SECRET },
      }) +
      line({
        ...claude,
        type: "assistant",
        timestamp: iso(NOW - 50),
        costUSD: 7,
        message: {
          stop_reason: "tool_use",
          content: [
            { type: "thinking", thinking: SECRET },
            { type: "text", text: SECRET },
            { type: "tool_use", name: "Bash", input: { command: `echo ${SECRET}` } },
            {
              type: "tool_use",
              name: "Edit",
              input: { file_path: file, old_string: SECRET, new_string: SECRET },
            },
            { type: "tool_use", name: `mcp__${SECRET}`, input: { url: SECRET } },
          ],
        },
      }) +
      `{"type":"assistant","timestamp":"${SECRET}`,
  );
  const event = (at: number, payload: unknown): string =>
    line({ timestamp: iso(at), type: "event_msg", payload });
  write(
    inHome(".codex", "sessions", "2027", "01", "15", `rollout-${SECRET}.jsonl`),
    line({
      timestamp: iso(NOW - 40),
      type: "session_meta",
      payload: {
        cwd: repo,
        thread_source: "subagent",
        agent_nickname: SECRET,
        base_instructions: { text: SECRET },
        git: { repository_url: SECRET, branch: SECRET },
      },
    }) +
      event(NOW - 39, { type: "task_started", turn_id: SECRET }) +
      event(NOW - 30, {
        type: "item_completed",
        item: {
          type: "CommandExecution",
          command: [SECRET],
          cwd: `file://${repo}`,
          aggregated_output: SECRET,
          parsed_cmd: [{ type: "unknown", cmd: SECRET }],
        },
      }) +
      event(NOW - 20, {
        type: "item_completed",
        item: {
          type: "FileChange",
          changes: { [file]: { type: "update", unified_diff: SECRET } },
          stdout: SECRET,
        },
      }) +
      event(NOW - 10, { type: "task_complete", last_agent_message: SECRET }),
  );
  write(inHome(".claude", "settings.json"), `{"secret":"${SECRET}"}`);
  write(inHome(".codex", "auth.json"), `{"secret":"${SECRET}"}`);
}

/** Every file with its content, mode and time of change. */
function fingerprint(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .sort()
    .map((name) => {
      const file = path.join(folder, name);
      const { mode, mtimeMs } = lstatSync(file);
      const content = lstatSync(file).isFile()
        ? createHash("sha256").update(readFileSync(file)).digest("hex")
        : "";
      return [name, mode, mtimeMs, content].join(" ");
    });
}

function options(...folders: string[]): WorldOptions {
  return {
    claudeHome: inHome(".claude"),
    codexHome: inHome(".codex"),
    folders,
    now: NOW,
  };
}

async function takeSnapshot(given: WorldOptions): Promise<Snapshot> {
  const world = await World.open(given);
  await world.look(given.now);
  return world.snapshot();
}

/** The text that the command prints. */
async function inspect(...folders: string[]): Promise<string> {
  let printed = "";
  const { exitCode } = await run(["inspect", ...folders], {
    webRoot: root,
    out: (text) => (printed += text),
    err: (text) => (printed += text),
    open: () => undefined,
    look: (given) => World.open(options(...given)),
    clock: () => NOW,
  });
  expect(exitCode).toBe(0);
  return printed;
}

let island: string;
let filtered: string;
let partial: string;

beforeAll(async () => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "repoarium-inspect-")));
  home = path.join(root, "home");
  bin = path.join(root, "bin");
  traps = path.join(root, "traps");
  gitCalls = path.join(root, "git-calls");
  mkdirSync(traps);
  write(inHome(".gitconfig"), `[user]\n\tname = ${SECRET}\n\temail = ${ME}\n`);
  remote = createServer((socket) => {
    connections += 1;
    socket.destroy();
  });
  await new Promise<void>((resolve) => remote.listen(0, "127.0.0.1", resolve));
  const address = remote.address();
  const port = typeof address === "object" ? (address?.port ?? 0) : 0;

  island = makeIsland();
  filtered = makeFiltered();
  partial = makePartial(port);
  makeRecords(island);

  const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  write(
    path.join(bin, "git"),
    `#!/bin/sh\n` +
      `echo "$GIT_OPTIONAL_LOCKS|$GIT_NO_LAZY_FETCH|$GIT_ALLOW_PROTOCOL|$*" >> '${gitCalls}'\n` +
      `exec '${real}' "$@"\n`,
  );
  execFileSync("chmod", ["+x", path.join(bin, "git")]);
});

beforeEach(() => {
  vi.stubEnv("HOME", home);
  vi.stubEnv("PATH", `${bin}:${process.env["PATH"] ?? ""}`);
  // As a Git hook would leave it; it must not redirect a single call.
  vi.stubEnv("GIT_DIR", path.join(root, "nowhere"));
});

afterAll(() => {
  remote.close();
  rmSync(root, { recursive: true, force: true });
});

describe("inspect", () => {
  it("shows no planted text and no text that is not on the list", async () => {
    const printed = await inspect(inHome("work"));
    expect(printed).not.toContain(SECRET);
    expect(printed).not.toContain(root);
    expect(printed).not.toContain(ME);

    const texts = new Set<string>();
    const keys = new Set<string>();
    JSON.parse(printed, (key, value: unknown) => {
      if (!/^\d*$/.test(key)) keys.add(key);
      if (typeof value === "string") texts.add(value);
      return value;
    });
    expect([...texts].sort()).toEqual(
      // Names, kinds of island and kinds of tool.
      [
        "circuit-city",
        "execute",
        "filtered",
        "grid",
        "island",
        "orbital-port",
        "partial",
        "search",
        "write",
      ],
    );
    expect([...keys].sort()).toEqual(
      "act added at commits cues district districts files fresh from island islands kind lastAt look name navigators pending removed replies seed since small to touches"
        .split(" ")
        .sort(),
    );
  });

  it("leaves repositories and settings byte-identical and runs none of their programs", async () => {
    const before = fingerprint(home);
    await inspect(inHome("work"));
    expect(fingerprint(home)).toEqual(before);
    expect(readdirSync(traps)).toEqual([]);
  });

  it("opens no connection, not even for a clone with missing contents", async () => {
    const connect = vi.spyOn(Socket.prototype, "connect");
    const { islands } = JSON.parse(await inspect(partial)) as Snapshot;
    expect(connect).not.toHaveBeenCalled();
    expect(connections).toBe(0);
    // The paths are known without the contents; the amounts are not.
    expect(islands.find(({ name }) => name === "partial")?.commits).toEqual([
      {
        at: 1_700_002_000,
        touches: [{ district: 0, files: 1, fresh: 1, added: null, removed: null }],
      },
      {
        at: 1_700_002_100,
        touches: [{ district: 0, files: 1, fresh: 0, added: null, removed: null }],
      },
    ]);
  });

  it("makes every Git call read-only, offline and without a file monitor", async () => {
    writeFileSync(gitCalls, "");
    await inspect(inHome("work"));
    const calls = readFileSync(gitCalls, "utf8").trim().split("\n");
    expect(calls.length).toBeGreaterThan(10);
    for (const call of calls) {
      expect(call).toMatch(
        /^0\|1\|\|--no-pager -c core\.fsmonitor=false (?:rev-parse|config|log|ls-tree|ls-files|check-attr|diff) /,
      );
    }
    for (const call of calls.filter((text) => / (?:log|diff) /.test(text))) {
      expect(call).toContain("--no-ext-diff --no-textconv");
    }
  });

  it("reports your own commits, uncommitted change and both agents", async () => {
    const { islands, navigators } = await takeSnapshot(options());
    // Without a folder given, only the repository in the records is found.
    expect(islands).toMatchObject([
      {
        name: "island",
        kind: "circuit-city",
        districts: [2, 1],
        commits: [
          {
            at: 1_700_000_000,
            touches: [
              { district: 0, files: 1, fresh: 1, added: null, removed: null },
              { district: 1, files: 1, fresh: 1, added: null, removed: null },
            ],
          },
          {
            at: 1_700_000_200,
            touches: [{ district: 0, files: 1, fresh: 0, added: null, removed: null }],
          },
        ],
        pending: [
          { district: 0, files: 1, fresh: 0, added: 1, removed: 3 },
          { district: 1, files: 1, fresh: 1, added: null, removed: null },
        ],
      },
    ]);
    const claude = navigators.find(({ small }) => !small);
    const codex = navigators.find(({ small }) => small);
    expect(claude).toMatchObject({
      island: 0,
      lastAt: NOW - 50,
      replies: [{ from: NOW - 60, to: null }],
      cues: [
        { at: NOW - 50, act: "execute", district: null },
        { at: NOW - 50, act: "write", district: 0 },
        { at: NOW - 50, act: "search", district: null },
      ],
    });
    expect(codex).toMatchObject({
      island: 0,
      lastAt: NOW - 10,
      replies: [{ from: NOW - 39, to: NOW - 10 }],
      cues: [
        { at: NOW - 30, act: "execute", district: null },
        { at: NOW - 20, act: "write", district: 0 },
      ],
    });
  });

  it("shows no uncommitted change where a filter program would run", async () => {
    const { islands } = await takeSnapshot(options(filtered));
    expect(islands.find(({ name }) => name === "filtered")?.pending).toBeNull();
  });

  it("counts a worktree as the repository it belongs to", async () => {
    const tree = path.join(root, "tree");
    git(filtered, ["worktree", "add", "-q", "--no-checkout", tree]);
    const { islands } = await takeSnapshot(options(tree, filtered));
    expect(islands.map(({ name }) => name).sort()).toEqual(["filtered", "island"]);
  });

  it("does not show a repository without a commit of yours", async () => {
    const repo = path.join(root, "stranger");
    mkdirSync(repo);
    git(repo, ["init", "-q"]);
    write(path.join(repo, "a.ts"), "1\n");
    commit(repo, 1_700_003_000, "--author=Me Too <not-me@example.com>");
    const empty = path.join(root, "empty");
    mkdirSync(empty);
    git(empty, ["init", "-q"]);
    const { islands } = await takeSnapshot(options(repo, empty));
    expect(islands.map(({ name }) => name)).toEqual(["island"]);
  });

  it("runs on an empty computer", async () => {
    const nowhere = path.join(root, "nowhere");
    expect(
      await takeSnapshot({
        claudeHome: nowhere,
        codexHome: nowhere,
        folders: [],
        now: NOW,
      }),
    ).toEqual({ at: NOW, islands: [], navigators: [] });
  });

  it("refuses a folder that cannot be read", async () => {
    await expect(
      takeSnapshot(options(path.join(root, "nowhere"))),
    ).rejects.toMatchObject({ code: "ERR_FOLDER_UNREADABLE" });
  });
});

describe("World.look", () => {
  it("says only what is new: commits with amounts, open work, a new island", async () => {
    const repo = path.join(root, "alive");
    mkdirSync(repo);
    git(repo, ["init", "-q"]);
    write(path.join(repo, "a.ts"), "1\n");
    commit(repo, NOW - 5000);
    const claudeHome = path.join(root, "alive-claude");
    const world = await World.open({
      claudeHome,
      codexHome: claudeHome,
      folders: [repo],
      now: NOW,
    });
    expect(world.snapshot().islands[0]?.pending).toBeNull();
    expect((await world.look(NOW))?.changes).toEqual([
      { island: 0, commits: [], pending: [] },
    ]);
    expect(await world.look(NOW + 1)).toBeUndefined();

    write(path.join(repo, "a.ts"), "1\n2\n3\n");
    commit(repo, NOW + 2);
    const added = { district: 0, files: 1, fresh: 0, added: 2, removed: 0 };
    expect((await world.look(NOW + 3))?.changes).toEqual([
      { island: 0, commits: [{ at: NOW + 2, touches: [added] }], pending: [] },
    ]);
    expect(await world.look(NOW + 4)).toBeUndefined();

    write(path.join(repo, "a.ts"), "1\n");
    const tree = path.join(root, "alive-second");
    mkdirSync(tree);
    git(tree, ["init", "-q"]);
    write(path.join(tree, "main.go"), "x\n");
    commit(tree, NOW + 5);
    write(
      path.join(claudeHome, "projects", "p", "s.jsonl"),
      line({
        type: "user",
        cwd: tree,
        timestamp: iso(NOW + 14),
        message: { content: SECRET },
      }),
    );
    const update = await world.look(NOW + 15);
    expect(update).toMatchObject({
      islands: [{ name: "alive-second", kind: "orbital-port" }],
      changes: [{ island: 0, commits: [], pending: [{ removed: 2 }] }],
      navigators: [{ island: 1, since: NOW + 14 }],
    });
    expect(JSON.stringify(update)).not.toContain(SECRET);
    // Half an hour of silence, and it has left.
    expect((await world.look(NOW + 1900))?.navigators).toEqual([]);
  });
});

// Last, because the traps go off here: it proves that they were armed above.
describe("the planted programs", () => {
  it.each([
    ["fsmonitor", () => island, ["status"]],
    ["external", () => island, ["diff"]],
    ["textconv", () => island, ["log", "-p", "--no-ext-diff"]],
    ["gpg", () => island, ["log"]],
    ["clean", () => filtered, ["diff"]],
  ])("run %s when Git is called without care", (name, repo, args) => {
    git(repo(), args);
    expect(existsSync(path.join(traps, name))).toBe(true);
  });

  it("include a clone that connects when Git is called without care", async () => {
    // Not synchronous: the listener has to answer from this very process.
    await new Promise((resolve) => {
      execFile(
        "git",
        ["log", "-p"],
        { cwd: partial, env: { ...isolatedGitEnv(), HOME: home } },
        resolve,
      );
    });
    expect(connections).toBeGreaterThan(0);
  });
});
