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
import { lookAt, run } from "../src/cli.js";
import type { HistoryReport } from "../src/report.js";

/** Stands in every place that must never be shown. */
const SECRET = "PLANTED";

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

function init(repo: string, ...options: string[]): void {
  mkdirSync(repo, { recursive: true });
  git(repo, ["init", "-q", ...options]);
}

function commit(cwd: string, at: number, ...options: string[]): void {
  git(cwd, ["add", "-A"]);
  git(cwd, ["commit", "-q", "-m", `${SECRET} message`, ...options], at);
}

function makeIsland(): string {
  const repo = inHome("work", "island");
  init(repo, "-b", `${SECRET}-branch`);
  const file = path.join(repo, `${SECRET}-src`, `${SECRET}.ts`);
  write(file, "one\ntwo\n");
  write(path.join(repo, ".gitattributes"), "*.ts diff=trapped\n*.dat filter=trapped\n");
  commit(repo, 1_700_000_000);
  write(path.join(repo, `${SECRET}-docs`, "other.md"), "x\n");
  write(path.join(repo, "package-lock.json"), "{}\n");
  commit(repo, 1_700_000_100, `--author=${SECRET} Person <${SECRET}@example.com>`);
  write(file, `one\nthree\nfunction ${SECRET}() {}\n`);
  write(path.join(repo, "kept.dat"), "one\n");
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

  write(file, `${SECRET}\n${"function later() {}\n".repeat(9)}`);
  write(path.join(repo, "kept.dat"), "two\n");
  write(path.join(repo, `${SECRET}-new`, "untracked.ts"), SECRET);
  const settings: readonly (readonly [string, string])[] = [
    ["remote.origin.url", `https://${SECRET}.example/x.git`],
    ["log.showSignature", "true"],
    ["log.showRoot", "false"],
    ["grep.patternType", "fixed"],
    ["grep.lineNumber", "true"],
    ["grep.column", "true"],
    ["core.fsmonitor", trap("fsmonitor", "exit 1")],
    ["diff.external", trap("external", "")],
    ["diff.trapped.textconv", trap("textconv", 'cat "$1"')],
    ["filter.trapped.clean", trap("clean", "cat")],
  ];
  for (const [key, value] of settings) git(repo, ["config", key, value]);
  return repo;
}

/** A clone without old file contents, which Git would fetch when asked to diff. */
function makePartial(port: number): string {
  const origin = path.join(root, "origin");
  init(origin);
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

interface Printed {
  readonly exitCode: number;
  readonly out: string;
  readonly err: string;
}

/** Runs the command as a user would. */
async function inspect(folder: string): Promise<Printed> {
  let out = "";
  let err = "";
  const { exitCode } = await run(["inspect", folder], {
    webRoot: root,
    out: (text) => (out += text),
    err: (text) => (err += text),
    open: () => undefined,
    look: lookAt,
  });
  return { exitCode, out, err };
}

async function read(folder: string): Promise<HistoryReport> {
  return (await lookAt(folder)).read(() => undefined);
}

let island: string;
let partial: string;

beforeAll(async () => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "repoarium-inspect-")));
  home = path.join(root, "home");
  bin = path.join(root, "bin");
  traps = path.join(root, "traps");
  gitCalls = path.join(root, "git-calls");
  mkdirSync(traps);
  write(inHome(".gitconfig"), `[user]\n\tname = ${SECRET}\n\temail = me@example.com\n`);
  remote = createServer((socket) => {
    connections += 1;
    socket.destroy();
  });
  await new Promise<void>((resolve) => remote.listen(0, "127.0.0.1", resolve));
  const address = remote.address();
  const port = typeof address === "object" ? (address?.port ?? 0) : 0;

  island = makeIsland();
  partial = makePartial(port);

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
    const { exitCode, out } = await inspect(island);
    expect(exitCode).toBe(0);
    expect(out).not.toContain(SECRET);
    expect(out).not.toContain(root);
    expect(out).not.toContain("example.com");

    const texts = new Set<string>();
    const keys = new Set<string>();
    JSON.parse(out, (key, value: unknown) => {
      if (!/^\d*$/.test(key)) keys.add(key);
      if (typeof value === "string") texts.add(value);
      return value;
    });
    expect([...texts].sort()).toEqual([
      "code",
      "docs",
      "island",
      "markdown",
      "other",
      "settings",
      "typescript",
    ]);
    expect([...keys].sort()).toEqual([
      "at",
      "changes",
      "commits",
      "files",
      "folder",
      "functions",
      "language",
      "name",
      "role",
      "seed",
    ]);
  });

  it("counts every author's lines, and no lockfile or uncommitted change", async () => {
    const { files, commits } = await read(island);
    const total = (index: 1 | 2): number =>
      commits
        .flatMap(({ changes }) => changes)
        .reduce((sum, change) => sum + change[index], 0);
    expect(files.map(({ language }) => language).sort()).toEqual([
      "markdown",
      "other",
      "other",
      "typescript",
    ]);
    expect(commits.map(({ at }) => at)).toEqual([
      1_700_000_000, 1_700_000_100, 1_700_000_200,
    ]);
    // The one that is committed, whatever the user's settings for a search are.
    expect(files.reduce((sum, { functions }) => sum + functions, 0)).toBe(1);
    // 2 + 2 lines, then 1, then 2 + 1 added and 1 removed.
    expect([total(1), total(2)]).toEqual([8, 1]);
  });

  it("leaves everything byte-identical and runs none of the planted programs", async () => {
    const before = fingerprint(home);
    await inspect(island);
    expect(fingerprint(home)).toEqual(before);
    expect(readdirSync(traps)).toEqual([]);
  });

  it("opens no connection for a clone with missing contents, and says so", async () => {
    const connect = vi.spyOn(Socket.prototype, "connect");
    await expect(read(partial)).rejects.toMatchObject({
      code: "ERR_HISTORY_INCOMPLETE",
    });
    expect(await inspect(partial)).toMatchObject({ exitCode: 1, out: "" });
    expect(connect).not.toHaveBeenCalled();
    expect(connections).toBe(0);
  });

  it("makes every Git call read-only, offline and without a file monitor", async () => {
    writeFileSync(gitCalls, "");
    await inspect(island);
    const calls = readFileSync(gitCalls, "utf8").trim().split("\n");
    expect(calls.length).toBeGreaterThan(2);
    for (const call of calls) {
      expect(call).toMatch(
        /^0\|1\|\|--no-pager -c core\.fsmonitor=false (?:-c log\.showRoot=true )?(?:rev-parse|rev-list|log|grep) /,
      );
    }
    const searches = calls.filter((text) => text.includes(" grep "));
    expect(searches).not.toEqual([]);
    for (const call of searches) {
      // Counts only, of what is committed.
      expect(call).toMatch(
        / grep --no-textconv --no-recurse-submodules .*-c .* HEAD -- /,
      );
    }
    const logs = calls.filter((text) => text.includes(" log "));
    expect(logs).not.toEqual([]);
    for (const call of logs) {
      expect(call).toContain("--no-show-signature --no-ext-diff --no-textconv");
    }
  });
});

describe("lookAt", () => {
  it("finds the repository around a folder inside it", async () => {
    expect((await read(path.join(island, `${SECRET}-src`))).name).toBe("island");
  });

  it("names a worktree after the repository it belongs to", async () => {
    const repo = path.join(root, "main-one");
    init(repo);
    write(path.join(repo, "a.ts"), "1\n");
    commit(repo, 1_700_003_000);
    const tree = path.join(root, "second-tree");
    git(repo, ["worktree", "add", "-q", tree]);
    expect((await read(tree)).name).toBe("main-one");
  });

  it("follows many commits in order and reports progress up to the end", async () => {
    const repo = path.join(root, "many");
    init(repo);
    for (let index = 0; index < 25; index += 1) {
      write(path.join(repo, "a.ts"), "1\n".repeat(index + 1));
      commit(repo, 1_700_004_000 + index);
    }
    const shares: number[] = [];
    const { commits } = await (await lookAt(repo)).read((share) => shares.push(share));
    expect(commits.map(({ at }) => at - 1_700_004_000)).toEqual([...Array(25).keys()]);
    expect(commits.every(({ changes }) => changes[0]?.[1] === 1)).toBe(true);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shares.at(-1)).toBe(1);
  });

  it("leaves merge commits out, so that no line counts twice", async () => {
    const repo = path.join(root, "merged");
    init(repo, "-b", "main");
    write(path.join(repo, "a.ts"), "1\n");
    commit(repo, 1_700_005_000);
    git(repo, ["switch", "-q", "-c", "side"]);
    write(path.join(repo, "b.ts"), "1\n2\n");
    commit(repo, 1_700_005_100);
    git(repo, ["switch", "-q", "main"]);
    git(repo, ["merge", "-q", "--no-ff", "-m", "merge", "side"], 1_700_005_200);
    expect((await read(repo)).commits).toEqual([
      { at: 1_700_005_000, changes: [[0, 1, 0]] },
      { at: 1_700_005_100, changes: [[1, 2, 0]] },
    ]);
  });

  it("refuses a folder outside any repository, a missing one and an empty one", async () => {
    const empty = path.join(root, "empty");
    init(empty);
    await expect(lookAt(empty)).rejects.toMatchObject({ code: "ERR_NO_HISTORY" });
    for (const folder of [traps, path.join(root, "nowhere")]) {
      await expect(lookAt(folder)).rejects.toMatchObject({
        code: "ERR_NOT_A_REPOSITORY",
      });
    }
  });
});

// Last, because the traps go off here: it proves that they were armed above.
describe("the planted programs", () => {
  it.each([
    ["fsmonitor", ["status"]],
    ["external", ["diff"]],
    ["textconv", ["log", "-p", "--no-ext-diff"]],
    ["gpg", ["log"]],
    ["clean", ["diff"]],
  ])("run %s when Git is called without care", (name, args) => {
    git(island, args);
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
