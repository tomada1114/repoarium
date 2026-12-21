import type { IslandKind } from "./place.js";
import type { Act } from "./record.js";

/** How much changed in one district. */
export interface Touch {
  readonly district: number;
  readonly files: number;
  /** Of those files, the ones none of your earlier commits had touched. */
  readonly fresh: number;
  /** Lines, or `null` where they were not counted: in all but the newest commits. */
  readonly added: number | null;
  readonly removed: number | null;
}

export interface CommitReport {
  /** Seconds since 1970, like every time in a report. */
  readonly at: number;
  readonly touches: readonly Touch[];
}

export interface IslandReport {
  /** Fixes shape and place for as long as the repository stays in its folder. */
  readonly seed: number;
  readonly name: string;
  readonly kind: IslandKind;
  /** Files in each district; the last one is shared by all remaining folders. */
  readonly districts: readonly number[];
  /** Your own commits, oldest first. The island is born with the first. */
  readonly commits: readonly CommitReport[];
  /** Uncommitted change; `null` before it is read, or where that is not safe. */
  readonly pending: readonly Touch[] | null;
}

export interface CueReport {
  readonly at: number;
  readonly act: Act;
  /** `null` when the work was not in one particular district. */
  readonly district: number | null;
}

/** The time an agent spent on one reply; `to` is `null` while it is still running. */
export interface ReplyReport {
  readonly from: number;
  readonly to: number | null;
}

export interface NavigatorReport {
  /** Fixes head shape and colour for the whole session. */
  readonly look: number;
  /** Index into `islands`. */
  readonly island: number;
  /** A sub-agent. */
  readonly small: boolean;
  /** When it came to this island, or its oldest record that still counts. */
  readonly since: number;
  readonly lastAt: number;
  readonly replies: readonly ReplyReport[];
  readonly cues: readonly CueReport[];
}

/** The first thing the browser receives. Whatever is not listed here stays behind. */
export interface Snapshot {
  readonly at: number;
  readonly islands: readonly IslandReport[];
  readonly navigators: readonly NavigatorReport[];
}

/** What is new on an island that the browser already knows. */
export interface IslandChange {
  /** Index into `islands`. */
  readonly island: number;
  readonly commits: readonly CommitReport[];
  readonly pending: readonly Touch[] | null;
}

/** Everything the browser receives after the snapshot. */
export interface Update {
  readonly at: number;
  /** Islands to append; an index, once given, never changes. */
  readonly islands: readonly IslandReport[];
  readonly changes: readonly IslandChange[];
  /** All navigators, replacing the ones before. */
  readonly navigators: readonly NavigatorReport[];
}
