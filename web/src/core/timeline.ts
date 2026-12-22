import type { CommitReport, HistoryReport } from "../../../src/report.js";
import { clamp01, lerp } from "./maths.js";

/** A commit on the film's clock: its changes are spread from `start` to `end`. */
export interface Moment {
  readonly commit: CommitReport;
  readonly start: number;
  readonly end: number;
  /** Part of a highlight, whose blocks arrive in a great whirl. */
  readonly isGrand: boolean;
}

/** A day that changed far more than the others. */
export interface Peak {
  readonly at: number;
  /** Relative to the largest one, 0 to 1. */
  readonly strength: number;
  /** The day itself, in seconds since 1970. */
  readonly day: number;
}

/** The last seven days before the film was started, shown for themselves. */
export interface Week {
  readonly from: number;
  readonly lines: number;
}

export interface Timeline {
  readonly moments: readonly Moment[];
  readonly peaks: readonly Peak[];
  /** Absent when nothing changed this week, or nothing before it. */
  readonly week: Week | undefined;
  /** When the last change has arrived. */
  readonly grownAt: number;
  readonly duration: number;
}

/** Seconds before the first change and after the last one. */
const OPENING = 0.3;
const CLOSING = 3.8;
const DAY = 86_400;
const PEAKS = 4;
/** Seconds between two peaks, so that each one is seen for itself. */
const APART = 1.3;
/** Seconds of silence before this week's work, and for that work. */
const BREATH = 0.45;
const WEEK = 1.3;
/** Below 1, the film starts slowly and gathers speed. */
const GATHERING = 0.62;

export function volumeOf({ changes }: CommitReport): number {
  return changes.reduce((sum, [, added, removed]) => sum + added + removed, 0);
}

interface Day {
  readonly date: number;
  readonly commits: CommitReport[];
  volume: number;
}

/** Days with work, oldest first; empty days take no time in the film. */
function activeDays(commits: readonly CommitReport[]): Day[] {
  const days = new Map<number, Day>();
  for (const commit of commits) {
    if (commit.changes.length === 0) continue;
    const date = Math.floor(commit.at / DAY);
    const day = days.get(date) ?? { date, commits: [], volume: 0 };
    day.commits.push(commit);
    day.volume += volumeOf(commit);
    days.set(date, day);
  }
  return [...days.values()];
}

const volumeOfDays = (days: readonly Day[]): number =>
  days.reduce((sum, { volume }) => sum + volume, 0);

/** Gives each day its share of the seconds from `from` to `from + length`. */
function layDays(
  days: readonly Day[],
  largest: ReadonlySet<Day>,
  from: number,
  length: number,
  gathering: number,
): { readonly day: Day; readonly start: number; readonly end: number }[] {
  const roots = days.reduce((sum, { volume }) => sum + Math.sqrt(volume), 0);
  // A large day gets more time, but far less than in proportion.
  const weights = days.map(
    (day) =>
      0.4 / days.length +
      (0.6 * Math.sqrt(day.volume)) / Math.max(1, roots) +
      (largest.has(day) ? 0.08 : 0),
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let passed = 0;
  const place = (): number => from + length * Math.min(1, passed / total) ** gathering;
  return days.map((day, index) => {
    const start = place();
    passed += weights[index] ?? 0;
    return { day, start, end: place() };
  });
}

/**
 * Puts the history on the film's clock.
 *
 * @param now - When the film is started, in seconds since 1970.
 */
export function planTimeline(history: HistoryReport, now: number): Timeline {
  const weekStart = now - 7 * DAY;
  const older = activeDays(history.commits.filter(({ at }) => at < weekStart));
  const recent = activeDays(history.commits.filter(({ at }) => at >= weekStart));
  const hasWeek = older.length > 0 && recent.length > 0;
  const days = hasWeek ? older : activeDays(history.commits);

  const count = history.commits.length;
  const length =
    lerp(3, 8, clamp01(Math.log10(count + 1) / 2)) - (hasWeek ? BREATH + 0.5 : 0);
  const mean = volumeOfDays(days) / days.length;
  const largest = new Set(
    days
      .filter(({ volume }) => volume > mean * 2.5)
      .sort((a, b) => b.volume - a.volume)
      .slice(0, PEAKS),
  );
  const main = layDays(days, largest, OPENING, length, GATHERING);
  let grownAt = main.at(-1)?.end ?? 0;
  let week: Week | undefined;
  if (hasWeek) {
    const from = grownAt + BREATH;
    main.push(...layDays(recent, new Set(), from, WEEK, 1));
    grownAt = from + WEEK;
    week = { from, lines: volumeOfDays(recent) };
  }

  const moments: Moment[] = [];
  const candidates: { at: number; day: Day }[] = [];
  for (const { day, start: from, end: until } of main) {
    const span = until - from;
    const isGrand = largest.has(day);
    // A peak arrives at once, and the rest of its time is for looking at it.
    const used = isGrand ? Math.min(span, Math.max(0.2, span * 0.4)) : span;
    const within = day.commits.reduce((sum, c) => sum + Math.sqrt(volumeOf(c)), 0);
    let start = from;
    for (const commit of day.commits) {
      const end = start + (Math.sqrt(volumeOf(commit)) / within) * used;
      moments.push({ commit, start, end, isGrand });
      start = end;
    }
    if (isGrand) candidates.push({ at: from + used * 0.5, day });
  }

  const peaks: Peak[] = [];
  const top = Math.max(1, ...candidates.map(({ day }) => day.volume));
  for (const { at, day } of candidates.sort((a, b) => b.day.volume - a.day.volume)) {
    if (peaks.some((peak) => Math.abs(peak.at - at) < APART)) continue;
    peaks.push({ at, strength: Math.sqrt(day.volume / top), day: day.date * DAY });
  }
  return {
    moments,
    peaks: peaks.sort((a, b) => a.at - b.at),
    week,
    grownAt,
    duration: grownAt + CLOSING,
  };
}
