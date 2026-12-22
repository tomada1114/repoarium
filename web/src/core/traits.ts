import type { Role } from "../../../src/place.js";
import type { HistoryReport } from "../../../src/report.js";
import { volumeOf } from "./timeline.js";

/** How the work was spread over time, which shapes the land. */
export type Rhythm = "burst" | "waves" | "steady";

/** A day that raised a summit. */
export interface Summit {
  /** Days since 1970. */
  readonly date: number;
  /** Relative to the largest one, 0 to 1. */
  readonly strength: number;
}

/** What sets this history apart from another. Kinds, not grades. */
export interface Traits {
  readonly rhythm: Rhythm;
  /** Largest first; none where the work was steady. */
  readonly summits: readonly Summit[];
  /** Days with work. */
  readonly days: number;
  /** Whether the work is spread over many folders, each of which is an islet. */
  readonly isScattered: boolean;
  /** Share of all lines changed that were removed, 0 to 1. */
  readonly rewritten: number;
  readonly name: string;
}

const DAY = 86_400;

/** As if all folders were equally large, how many of them there would be. */
const SCATTERED = 5;

const LANDS = {
  burst: ["volcano", "volcanic isles"],
  waves: ["peaks", "spire isles"],
  steady: ["terraces", "terraced isles"],
} as const;

/** What a place is known for, once its share is as large as this. */
const FAMOUS: readonly (readonly [Role | "rewritten", number, string])[] = [
  ["test", 0.25, "lighthouses"],
  ["rewritten", 0.45, "waterfalls"],
  ["docs", 0.75, "books"],
  ["settings", 0.4, "masts"],
];

function sharesOf<Key>(sums: ReadonlyMap<Key, number>, total: number): [Key, number][] {
  return [...sums]
    .map(([key, sum]): [Key, number] => [key, sum / Math.max(1, total)])
    .sort((a, b) => b[1] - a[1]);
}

const add = <Key>(sums: Map<Key, number>, key: Key, amount: number): unknown =>
  sums.set(key, (sums.get(key) ?? 0) + amount);

/** @param hasRoom - Whether there is ground enough for several islets. */
export function traitsOf(history: HistoryReport, hasRoom: boolean): Traits {
  const byDay = new Map<number, number>();
  const byFolder = new Map<number, number>();
  const byKind = new Map<Role | "rewritten", number>();
  let total = 0;
  for (const commit of history.commits) {
    const volume = volumeOf(commit);
    if (volume > 0) add(byDay, Math.floor(commit.at / DAY), volume);
    total += volume;
    for (const [index, added, removed] of commit.changes) {
      const file = history.files[index];
      if (file === undefined) continue;
      add(byFolder, file.folder, added + removed);
      add(byKind, file.role, added + removed);
      add(byKind, "rewritten", removed);
    }
  }

  const days = sharesOf(byDay, total);
  const largest = days.slice(0, 3);
  const top = largest[0]?.[1] ?? 0;
  const together = largest.reduce((sum, [, share]) => sum + share, 0);
  const rhythm = top >= 0.5 ? "burst" : together >= 0.4 ? "waves" : "steady";
  const reaching = { burst: 1, waves: 3, steady: 0 }[rhythm];
  const summits = largest
    .slice(0, reaching)
    .filter(([, share]) => share >= 0.08)
    .map(([date, share]) => ({ date, strength: Math.sqrt(share / top) }));

  const evenness = sharesOf(byFolder, total).reduce((sum, [, s]) => sum + s * s, 0);
  const isScattered = hasRoom && evenness > 0 && 1 / evenness >= SCATTERED;

  const kinds = new Map(sharesOf(byKind, total));
  const fame = FAMOUS.map(([kind, enough, word]) => ({
    word,
    size: (kinds.get(kind) ?? 0) / enough,
  }))
    .filter(({ size }) => size >= 1)
    .sort((a, b) => b.size - a.size)[0];
  const land = LANDS[rhythm][isScattered ? 1 : 0];
  const lasting = days.length === 1 ? "one-day" : `${String(days.length)}-day`;
  return {
    rhythm,
    summits,
    days: days.length,
    isScattered,
    rewritten: kinds.get("rewritten") ?? 0,
    name: `${lasting} ${land}${fame === undefined ? "" : ` of ${fame.word}`}`,
  };
}
