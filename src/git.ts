import { execFile } from "node:child_process";
import { availableParallelism } from "node:os";
import path from "node:path";
import process from "node:process";

import { expressionOf, PATTERNS } from "./functions.js";
import { endingsOf, type Language } from "./place.js";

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

/** A changed path with its amounts. `from` is its earlier name when it moved. */
export interface Change {
  readonly file: string;
  readonly from: string | undefined;
  readonly added: number;
  readonly removed: number;
}

export interface Commit {
  /** Seconds since 1970. */
  readonly at: number;
  readonly changes: readonly Change[];
}

const COMMIT_MARK = "\u0001";

/** Reads `--numstat -z`. */
function parseChanges(parts: readonly string[]): Change[] {
  const changes: Change[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? "";
    const amounts = /^(\d+|-)\t(\d+|-)\t/.exec(part);
    if (amounts === null) continue;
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

/** Commits in the order Git gave them. */
export function parseLog(out: string): Commit[] {
  const commits: { at: number; parts: string[] }[] = [];
  for (const raw of out.split("\0")) {
    const part = raw.startsWith("\n") ? raw.slice(1) : raw;
    if (part.startsWith(COMMIT_MARK) && /^\d+$/.test(part.slice(1))) {
      commits.push({ at: Number(part.slice(1)), parts: [] });
    } else {
      commits.at(-1)?.parts.push(part);
    }
  }
  return commits.map(({ at, parts }) => ({ at, changes: parseChanges(parts) }));
}

export class NotARepositoryError extends Error {
  readonly code = "ERR_NOT_A_REPOSITORY" as const;

  constructor() {
    super("No Git repository here. Run repoarium inside one, or name its folder.");
    this.name = "NotARepositoryError";
  }
}

export class NoHistoryError extends Error {
  readonly code = "ERR_NO_HISTORY" as const;

  constructor() {
    super("This repository has no commits yet.");
    this.name = "NoHistoryError";
  }
}

export class HistoryIncompleteError extends Error {
  readonly code = "ERR_HISTORY_INCOMPLETE" as const;

  constructor() {
    super("Git could not count the changes. A partial clone lacks what that needs.");
    this.name = "HistoryIncompleteError";
  }
}

export interface Repository {
  /** The checkout that the folder belongs to. */
  readonly top: string;
  readonly name: string;
  /** Hashes, parents before children. */
  readonly commits: readonly string[];
}

/** Finds the repository around a folder and lists its commits. */
export async function openRepository(folder: string): Promise<Repository> {
  const place = await runGit(folder, [
    "rev-parse",
    "--path-format=absolute",
    "--show-toplevel",
    "--git-common-dir",
  ]);
  const [top, common] = place.out.split("\n");
  if (place.code !== 0 || top === undefined || common === undefined) {
    throw new NotARepositoryError();
  }
  const list = await runGit(top, [
    "rev-list",
    "--no-merges",
    "--topo-order",
    "--reverse",
    "HEAD",
    "--",
  ]);
  const commits = list.out.split("\n").filter((hash) => hash !== "");
  if (list.code !== 0 || commits.length === 0) throw new NoHistoryError();
  // A worktree has a folder name of its own; the repository is the one it shares.
  const isShared = path.basename(common) === ".git";
  return { top, name: path.basename(isShared ? path.dirname(common) : top), commits };
}

/**
 * Counts the lines on which a function begins, per file of the last commit. Git
 * searches and prints numbers only, so no code reaches this process.
 *
 * @param languages - Those that occur in the repository.
 */
export async function countFunctions(
  { top }: Pick<Repository, "top">,
  languages: ReadonlySet<Language>,
): Promise<ReadonlyMap<string, number>> {
  const counts = new Map<string, number>();
  const count = async (pattern: (typeof PATTERNS)[number]): Promise<void> => {
    const present = pattern.languages.filter((language) => languages.has(language));
    if (present.length === 0) return;
    const { out } = await runGit(top, [
      "grep",
      "--no-textconv",
      "--no-recurse-submodules",
      "--no-color",
      "--full-name",
      "-I",
      "-z",
      "-c",
      "-E",
      ...expressionOf(pattern),
      "HEAD",
      "--",
      ...present.flatMap(endingsOf).map((ending) => `:(top,icase,glob)**/*.${ending}`),
    ]);
    for (const [, file, lines] of out.matchAll(/HEAD:([^\0]+)\0(\d+)\n/g)) {
      counts.set(file ?? "", Number(lines));
    }
  };
  // Git uses several cores for each of these by itself.
  for (const pattern of PATTERNS) await count(pattern);
  return counts;
}

/** Most Git processes at a time. */
const WORKERS = Math.min(8, Math.max(1, availableParallelism() - 1));
/** Batches for each of them, so that one huge commit does not hold up the rest. */
const SHARES = 6;

/**
 * Counts the lines of every commit, several batches side by side because Git uses
 * one core for this.
 *
 * @param onProgress - Called with the share done, 0 to 1.
 */
export async function readCommits(
  { top, commits }: Repository,
  onProgress: (share: number) => void,
): Promise<Commit[]> {
  const batches: Commit[][] = [];
  const size = Math.max(10, Math.ceil(commits.length / (WORKERS * SHARES)));
  const count = Math.ceil(commits.length / size);
  let next = 0;
  let done = 0;
  const work = async (): Promise<void> => {
    while (next < count) {
      const index = next;
      next += 1;
      const hashes = commits.slice(index * size, (index + 1) * size);
      const { code, out } = await runGit(
        top,
        [
          "-c",
          "log.showRoot=true",
          "log",
          "--no-walk=unsorted",
          "--stdin",
          "-z",
          "--numstat",
          // Finding moves is also faster: a moved file needs no comparison.
          "-M",
          "--format=%x01%at",
          "--no-show-signature",
          "--no-ext-diff",
          "--no-textconv",
          "--no-color",
          "--no-relative",
        ],
        `${hashes.join("\n")}\n`,
      );
      if (code !== 0) {
        next = count;
        throw new HistoryIncompleteError();
      }
      batches[index] = parseLog(out);
      done += 1;
      onProgress(done / count);
    }
  };
  await Promise.all(Array.from({ length: Math.min(count, WORKERS) }, work));
  return batches.flat();
}
