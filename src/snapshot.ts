import { createHash } from "node:crypto";

import { countFunctions, readCommits, type Commit, type Repository } from "./git.js";
import { isUnwritten, languageOf, roleOf } from "./place.js";
import type {
  ChangeReport,
  CommitReport,
  FileReport,
  HistoryReport,
} from "./report.js";

/** Gives each key the next number, and the same number from then on. */
function createNumbers(): (key: string) => number {
  const known = new Map<string, number>();
  return (key) => {
    const number = known.get(key) ?? known.size;
    known.set(key, number);
    return number;
  };
}

/**
 * Turns names into numbers, which is all of them that may leave.
 *
 * @param commits - Parents before children.
 * @param functions - How many there are now in the file at a path.
 */
export function reportHistory(
  { name, commits: hashes }: Pick<Repository, "name" | "commits">,
  commits: readonly Commit[],
  functions: ReadonlyMap<string, number>,
): HistoryReport {
  const files: Omit<FileReport, "functions">[] = [];
  /** Which file a path means at this point of the history. */
  const known = new Map<string, number>();
  const folderNumber = createNumbers();

  const report = commits.map(({ at, changes }): CommitReport => {
    const lines: ChangeReport[] = [];
    for (const { file, from, added, removed } of changes) {
      const earlier = from === undefined ? undefined : known.get(from);
      if (from !== undefined && earlier !== undefined) {
        known.delete(from);
        known.set(file, earlier);
      }
      if (isUnwritten(file) || added + removed === 0) continue;
      let index = known.get(file);
      if (index === undefined) {
        index = files.length;
        known.set(file, index);
        const slash = file.indexOf("/");
        files.push({
          folder: folderNumber(slash < 1 ? "" : file.slice(0, slash)),
          language: languageOf(file),
          role: roleOf(file),
        });
      }
      lines.push([index, added, removed]);
    }
    return { at, changes: lines };
  });
  const counts = files.map(() => 0);
  for (const [file, index] of known) counts[index] = functions.get(file) ?? 0;
  return {
    name,
    seed: createHash("sha256")
      .update(hashes[0] ?? "")
      .digest()
      .readUInt32BE(0),
    files: files.map((file, index) => ({ ...file, functions: counts[index] ?? 0 })),
    commits: report.sort((a, b) => a.at - b.at),
  };
}

/** What the page is made of. */
export interface Source {
  readonly read: (onProgress: (share: number) => void) => Promise<HistoryReport>;
}

/** Reads the repository anew each time, so that reloading the page is up to date. */
export function createSource(open: () => Promise<Repository>): Source {
  return {
    read: async (onProgress) => {
      const repository = await open();
      const commits = await readCommits(repository, onProgress);
      const paths = commits.flatMap(({ changes }) => changes.map(({ file }) => file));
      const functions = await countFunctions(
        repository,
        new Set(paths.map(languageOf)),
      );
      return reportHistory(repository, commits, functions);
    },
  };
}
