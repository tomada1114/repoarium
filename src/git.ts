import { execFile } from "node:child_process";
import process from "node:process";

interface GitResult {
  readonly code: number;
  readonly out: string;
}

/**
 * The caller's environment without anything that points Git at another repository,
 * and with everything that writes, fetches, traces or asks switched off.
 */
export function gitEnvironment(from: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept = Object.entries(from).filter(([key]) => !key.startsWith("GIT_"));
  return {
    ...Object.fromEntries(kept),
    GIT_OPTIONAL_LOCKS: "0",
    GIT_NO_LAZY_FETCH: "1",
    // An empty list allows no transport at all, in case anything still tries.
    GIT_ALLOW_PROTOCOL: "",
    GIT_TERMINAL_PROMPT: "0",
    // The user's own configuration can name a trace file; these outrank it.
    GIT_TRACE2: "0",
    GIT_TRACE2_EVENT: "0",
    GIT_TRACE2_PERF: "0",
  };
}

/** The only place that starts Git. A run that cannot finish has the code -1. */
function runGit(
  cwd: string,
  args: readonly string[],
  input?: string,
): Promise<GitResult> {
  return new Promise((resolve) => {
    const child = execFile(
      "git",
      ["--no-pager", "-c", "core.fsmonitor=false", ...args],
      {
        cwd,
        env: gitEnvironment(process.env),
        encoding: "utf8",
        maxBuffer: 512 * 1024 * 1024,
        timeout: 60_000,
        windowsHide: true,
      },
      (error, out) => {
        const code = typeof error?.code === "number" ? error.code : -1;
        resolve({ code: error === null ? 0 : code, out });
      },
    );
    // Git may leave before it has read everything; its exit code says enough.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(input ?? "");
  });
}

const DIFF_SAFETY = ["--no-ext-diff", "--no-textconv", "--no-color", "--no-relative"];

function split(out: string): string[] {
  return out.split("\0").filter((part) => part !== "");
}

/** A changed path with its amounts. `from` is its earlier name when it moved. */
export interface Change {
  readonly file: string;
  readonly from: string | undefined;
  /** Lines, or `null` where they were not counted. */
  readonly added: number | null;
  readonly removed: number | null;
}

export interface OwnCommit {
  /** Seconds since 1970. */
  readonly at: number;
  readonly changes: readonly Change[];
}

const COMMIT_MARK = "\u0001";

/** Reads `--numstat -z`, or `--name-only -z`, whose paths come without amounts. */
export function parseChanges(parts: readonly string[]): Change[] {
  const changes: Change[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? "";
    const amounts = /^(\d+|-)\t(\d+|-)\t/.exec(part);
    if (amounts === null) {
      if (part !== "") {
        changes.push({ file: part, from: undefined, added: null, removed: null });
      }
      continue;
    }
    // Binary files have "-" for both amounts.
    const added = Number(amounts[1]) || 0;
    const removed = Number(amounts[2]) || 0;
    const file = part.slice(amounts[0].length);
    if (file !== "") {
      changes.push({ file, from: undefined, added, removed });
      continue;
    }
    // A move leaves the path empty; the old and the new name follow.
    const from = parts[index + 1];
    changes.push({ file: parts[index + 2] ?? "", from, added, removed });
    index += 2;
  }
  return changes;
}

/** Oldest first. */
export function parseLog(out: string): OwnCommit[] {
  const commits: { at: number; parts: string[] }[] = [];
  for (const raw of out.split("\0")) {
    const part = raw.startsWith("\n") ? raw.slice(1) : raw;
    if (part.startsWith(COMMIT_MARK) && /^\d+$/.test(part.slice(1))) {
      commits.push({ at: Number(part.slice(1)), parts: [] });
    } else {
      commits.at(-1)?.parts.push(part);
    }
  }
  return commits
    .map(({ at, parts }) => ({ at, changes: parseChanges(parts) }))
    .sort((a, b) => a.at - b.at);
}

async function logOwnCommits(
  top: string,
  form: readonly string[],
): Promise<OwnCommit[] | undefined> {
  const config = ["config", "-z", "--get-regexp", String.raw`^(user|author)\.email$`];
  const { out: emails } = await runGit(top, config);
  // Git compares the addresses itself, so nobody else's ever enters this process.
  const authors = split(emails)
    .map((entry) => entry.slice(entry.indexOf("\n") + 1).trim())
    .filter((email) => email !== "")
    .map((email) => `--author=<${email}>`);
  if (authors.length === 0) return [];

  const { code, out } = await runGit(top, [
    "log",
    "-z",
    ...form,
    `--format=%x01%at`,
    "--no-show-signature",
    "--no-merges",
    "--fixed-strings",
    "--regexp-ignore-case",
    ...DIFF_SAFETY,
    ...new Set(authors),
    "HEAD",
    "--branches",
    "--",
  ]);
  return code === 0 ? parseLog(out) : undefined;
}

/** Counting lines takes Git half a minute in a large history; naming files does not. */
const PATHS = ["--name-only", "--no-renames"];

/** Your commits made since a time, with their amounts where Git can count them. */
export async function readNewCommits(top: string, since: number): Promise<OwnCommit[]> {
  const from = `--since=${String(Math.floor(since))}`;
  return (
    (await logOwnCommits(top, [from, "--numstat", "-M"])) ??
    // A clone without file contents cannot count lines, but it knows the paths.
    (await logOwnCommits(top, [from, ...PATHS])) ??
    []
  );
}

/** Whether a program named by a `filter` setting would run on a tracked file. */
async function hasActiveFilter(top: string): Promise<boolean> {
  const drivers = await runGit(top, [
    "config",
    "-z",
    "--name-only",
    "--get-regexp",
    String.raw`^filter\..*\.(clean|process)$`,
  ]);
  // Exit code 1 is Git's way of saying that nothing matched.
  if (drivers.code === 1) return false;
  if (drivers.code !== 0) return true;
  const names = new Set(
    split(drivers.out).map((key) =>
      key.slice(key.indexOf(".") + 1, key.lastIndexOf(".")),
    ),
  );
  const tracked = await runGit(top, ["ls-files", "-z"]);
  const attributes = await runGit(
    top,
    ["check-attr", "-z", "--stdin", "filter"],
    tracked.out,
  );
  if (tracked.code !== 0 || attributes.code !== 0) return true;
  // Path, attribute and value repeat.
  return attributes.out
    .split("\0")
    .some((value, index) => index % 3 === 2 && names.has(value));
}

/** Uncommitted work, or `undefined` where looking would run somebody's program. */
export async function readPending(top: string): Promise<Change[] | undefined> {
  if (await hasActiveFilter(top)) return undefined;
  const [tracked, untracked] = await Promise.all([
    runGit(top, [
      "diff",
      "HEAD",
      "--numstat",
      "-z",
      "-M",
      // Git would look into each submodule, under that submodule's own settings.
      "--ignore-submodules=all",
      ...DIFF_SAFETY,
      "--",
    ]),
    runGit(top, ["ls-files", "-z", "--others", "--exclude-standard"]),
  ]);
  if (tracked.code !== 0 || untracked.code !== 0) return undefined;
  return [
    ...parseChanges(split(tracked.out)),
    ...split(untracked.out).map((file) => ({
      file,
      from: undefined,
      added: null,
      removed: null,
    })),
  ];
}

export interface RepositoryPlace {
  /** The checkout that this folder belongs to. */
  readonly top: string;
  /** Shared by every worktree of one repository. */
  readonly common: string;
}

export async function findRepository(
  folder: string,
): Promise<RepositoryPlace | undefined> {
  const { code, out } = await runGit(folder, [
    "rev-parse",
    "--path-format=absolute",
    "--show-toplevel",
    "--git-common-dir",
  ]);
  const [top, common] = out.split("\n");
  if (code !== 0 || top === undefined || common === undefined) return undefined;
  return { top, common };
}

export interface Repository {
  readonly files: readonly string[];
  readonly commits: readonly OwnCommit[];
}

/** Reads a repository, or gives `undefined` for one without a commit of yours. */
export async function readRepository(top: string): Promise<Repository | undefined> {
  const commits = await logOwnCommits(top, PATHS);
  if (commits === undefined || commits.length === 0) return undefined;
  const tree = await runGit(top, ["ls-tree", "-r", "-z", "--name-only", "HEAD"]);
  return { files: split(tree.out), commits };
}
