import type { Language, Role } from "../../../src/place.js";
import type { ChangeReport, CommitReport, HistoryReport } from "../../../src/report.js";
import { createRandom } from "./maths.js";

const LANGUAGES: readonly Language[] = [
  "typescript",
  "typescript",
  "typescript",
  "css",
  "markdown",
  "javascript",
  "data",
  "shell",
];

const ROLES: readonly Role[] = ["code", "code", "code", "test", "docs", "settings"];

/**
 * A made-up history, for working on the page without a repository.
 *
 * @param count - Number of commits.
 */
export function demoHistory(count: number): HistoryReport {
  const random = createRandom(7);
  const files: HistoryReport["files"][number][] = [];
  const commits: CommitReport[] = [];
  let at = 1_700_000_000;
  for (let index = 0; index < count; index += 1) {
    at += random() < 0.3 ? 86_400 * (1 + random() * 4) : 3600;
    // Every now and then a large day, and one great clean-up.
    const isCleanup = index === Math.floor(count * 0.7);
    const isLarge = isCleanup || random() < 0.05;
    const changes: ChangeReport[] = [];
    const fresh = Math.ceil(random() * (isLarge ? 14 : 3));
    for (let made = 0; made < fresh; made += 1) {
      const language = LANGUAGES[Math.floor(random() ** 1.6 * LANGUAGES.length)];
      const role = ROLES[Math.floor(random() ** 1.6 * ROLES.length)] ?? "code";
      files.push({
        folder: Math.floor(random() * 6),
        language: language ?? "other",
        role,
        functions: role === "code" || role === "test" ? Math.floor(random() * 14) : 0,
      });
      changes.push([files.length - 1, Math.ceil(random() ** 3 * 900) + 10, 0]);
    }
    const again = Math.min(files.length - fresh, isLarge ? 40 : 3);
    for (let edit = 0; edit < again; edit += 1) {
      const file = Math.floor(random() * (files.length - fresh));
      const lines = Math.ceil(random() ** 3 * (isLarge ? 700 : 160));
      changes.push([file, isCleanup ? 0 : lines, isCleanup ? lines * 2 : lines >> 1]);
    }
    commits.push({ at: Math.floor(at), changes });
  }
  return { name: "made-up", seed: 11, files, commits };
}
