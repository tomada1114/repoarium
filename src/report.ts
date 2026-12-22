import type { Language, Role } from "./place.js";

/** A file without its name. */
export interface FileReport {
  /** Number of its top-level folder; files outside any folder share one. */
  readonly folder: number;
  readonly language: Language;
  readonly role: Role;
  /** Functions and methods in it now, counted by their looks; 0 once it is gone. */
  readonly functions: number;
}

/** Index into `files`, lines added, lines removed. */
export type ChangeReport = readonly [file: number, added: number, removed: number];

export interface CommitReport {
  /** Seconds since 1970. */
  readonly at: number;
  readonly changes: readonly ChangeReport[];
}

/** All the browser receives about a repository. Whatever is not listed stays behind. */
export interface HistoryReport {
  readonly name: string;
  /** Fixes the island's details; the same for every clone of the repository. */
  readonly seed: number;
  /** In the order in which they first changed. */
  readonly files: readonly FileReport[];
  /** Oldest first. */
  readonly commits: readonly CommitReport[];
}

/** One line of the answer to the page: how far reading is, and then how it ended. */
export type Message =
  | { readonly kind: "progress"; readonly share: number }
  | { readonly kind: "history"; readonly history: HistoryReport }
  | { readonly kind: "failed"; readonly reason: string };
