import type { HistoryReport } from "../../../src/report.js";
import type { Island } from "./island.js";
import { lerp } from "./maths.js";
import { glassAt, type Vessel } from "./vessel.js";

/** Joins two places whose files keep changing in the same commits. */
export interface Bridge {
  /** Plots at its ends. */
  readonly from: number;
  readonly to: number;
  /** How far its middle stands above a straight line between the roofs. */
  readonly lift: number;
  /** Seconds into the film at which it is built. */
  readonly at: number;
}

/** Height of an arch between two roofs, 0 to 1 along the way. */
export function archAt(from: number, to: number, lift: number, along: number): number {
  return lerp(from, to, along) + 4 * lift * along * (1 - along);
}

/** A commit across more files than this says little about any two of them. */
const FOCUSED = 12;
/** Commits that two files have to share before it is more than chance. */
const OFTEN = 3;
/** Share of the commits of either file that has to be a commit of both. */
const CLOSE = 0.3;

interface Pair {
  readonly a: number;
  readonly b: number;
  /** The commit that made it more than chance. */
  readonly habit: number;
}

/** Files that change together, the closest pair first. */
export function findPairs({ files, commits }: HistoryReport): readonly Pair[] {
  /** The commits of each file, and of each pair as "a b". */
  const changesOf = files.map((): number[] => []);
  const shared = new Map<string, number[]>();
  for (const [index, { changes }] of commits.entries()) {
    if (changes.length > FOCUSED) continue;
    const changed = [...new Set(changes.map(([file]) => file))].sort((a, b) => a - b);
    for (const [place, a] of changed.entries()) {
      changesOf[a]?.push(index);
      for (const b of changed.slice(place + 1)) {
        const key = `${String(a)} ${String(b)}`;
        shared.set(key, [...(shared.get(key) ?? []), index]);
      }
    }
  }
  const pairs: (Pair & { readonly score: number })[] = [];
  for (const [key, both] of shared) {
    const habit = both[OFTEN - 1];
    if (habit === undefined) continue;
    const [a = 0, b = 0] = key.split(" ").map(Number);
    const either = new Set([...(changesOf[a] ?? []), ...(changesOf[b] ?? [])]).size;
    const closeness = both.length / either;
    if (closeness >= CLOSE) pairs.push({ a, b, habit, score: both.length * closeness });
  }
  return pairs.sort((x, y) => y.score - x.score || x.a - y.a || x.b - y.b);
}

/** The top of a finished column. */
interface Roof {
  readonly plot: number;
  readonly x: number;
  readonly z: number;
  readonly height: number;
}

/** The arc needed to pass over everything in between. */
function liftOver(roofs: readonly Roof[], start: Roof, end: Roof): number {
  const [x, z] = [end.x - start.x, end.z - start.z];
  const length = Math.hypot(x, z);
  let lift = 0.5 + length * 0.1;
  for (const roof of roofs) {
    const [dx, dz] = [roof.x - start.x, roof.z - start.z];
    const along = (dx * x + dz * z) / (length * length);
    const aside = Math.abs(dx * z - dz * x) / length;
    // The two ends themselves are at 0 and at 1.
    if (along <= 0.05 || along >= 0.95 || aside > 0.75) continue;
    const above = roof.height + 0.3 - lerp(start.height, end.height, along);
    lift = Math.max(lift, above / (4 * along * (1 - along)));
  }
  return lift;
}

const SAMPLES = [0.2, 0.35, 0.5, 0.65, 0.8];

function isUnder(vessel: Vessel, start: Roof, end: Roof, lift: number): boolean {
  return SAMPLES.every((along) => {
    const top = archAt(start.height, end.height, lift, along);
    const [x, z] = [lerp(start.x, end.x, along), lerp(start.z, end.z, along)];
    return Math.hypot(x, z) + 0.3 < glassAt(vessel, top + 0.3);
  });
}

/**
 * @param heights - Of the finished column on each plot.
 * @param vessel - The glass that has to close over them.
 * @param timeOf - When a commit is seen in the film.
 */
export function planBridges(
  history: HistoryReport,
  { radius, plots, plotsOf }: Island,
  heights: readonly number[],
  vessel: Vessel,
  timeOf: (commit: number) => number,
): readonly Bridge[] {
  const most = Math.min(9, Math.max(2, Math.round(plots.length / 45)));
  const roofs = plots.map(({ x, z }, plot): Roof => ({
    plot,
    x,
    z,
    height: heights[plot] ?? 0,
  }));
  /** Where a file stands: on the tallest of its plots. */
  const placeOf = plotsOf.map(
    (mine) =>
      roofs
        .filter(({ plot }) => mine.includes(plot))
        .sort((one, other) => other.height - one.height)[0],
  );
  const taken = new Set<Roof>();
  const bridges: Bridge[] = [];
  for (const { a, b, habit } of findPairs(history)) {
    const [start, end] = [placeOf[a], placeOf[b]];
    if (bridges.length === most || start === undefined || end === undefined) break;
    // One bridge to a place, or they would become a net.
    if (taken.has(start) || taken.has(end)) continue;
    // Next door there is no gap to cross, and right across there is no seeing through.
    const length = Math.hypot(end.x - start.x, end.z - start.z);
    if (length < 1.5 || length > Math.max(4, radius * 0.9)) continue;
    const lift = liftOver(roofs, start, end);
    if (lift > 1.5 + length * 0.6 || !isUnder(vessel, start, end, lift)) continue;
    taken.add(start).add(end);
    bridges.push({ from: start.plot, to: end.plot, lift, at: timeOf(habit) });
  }
  return bridges;
}
