import type { HistoryReport } from "../../../src/report.js";
import type { Language } from "../../../src/place.js";
import { planBridges, type Bridge } from "./bridges.js";
import { planIsland, volumesOf, type Bare, type Island } from "./island.js";
import { TIP } from "./land.js";
import { clamp01, lerp, overshoot, pulse, smooth } from "./maths.js";
import { planTimeline, type Peak, type Week } from "./timeline.js";
import { planVessel, type Vessel } from "./vessel.js";

/** Lines that reach one plot at about the same time. */
export interface Step {
  readonly at: number;
  readonly added: number;
  readonly removed: number;
  /** Height of the column before and after. */
  readonly from: number;
  readonly to: number;
  /** Part of a highlight. */
  readonly isGrand: boolean;
}

/** A block that comes down hard enough to be felt around it. */
export interface Landing {
  readonly at: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** 0 to 1. */
  readonly strength: number;
}

/** A language and its share of all lines changed. */
export interface LanguageShare {
  readonly language: Language;
  readonly share: number;
}

interface Uplift {
  readonly from: number;
  readonly until: number;
}

/** A running count, one entry for each moment at which it changes. */
interface Count {
  readonly at: number;
  readonly added: number;
  readonly removed: number;
}

/** A whole history, worked out in advance: any moment can be drawn from it. */
export interface Growth {
  readonly island: Island;
  /** Per plot, in order of time. */
  readonly steps: readonly (readonly Step[])[];
  readonly peaks: readonly Peak[];
  readonly counts: readonly Count[];
  readonly added: number;
  readonly removed: number;
  /** The three most changed plots, which carry a crystal. */
  readonly crowned: ReadonlySet<number>;
  /** Distance from the centre to the farthest plot, every quarter of a second. */
  readonly reach: readonly number[];
  /** When each summit of the island is raised. */
  readonly uplifts: readonly Uplift[];
  /** When each ledge of the island comes up. */
  readonly shores: readonly number[];
  /** Top of the tallest column of the finished island. */
  readonly height: number;
  readonly vessel: Vessel;
  /** In order of time. */
  readonly landings: readonly Landing[];
  readonly bridges: readonly Bridge[];
  /** In all files, as they are now. */
  readonly functions: number;
  readonly week: Week | undefined;
  /** The plots that changed this week. */
  readonly fresh: ReadonlySet<number>;
  /** Most changed first. */
  readonly languages: readonly LanguageShare[];
  readonly grownAt: number;
  readonly duration: number;
}

/** Changes of one plot closer than this arrive together. */
const TOGETHER = 0.25;
/** Seconds that pieces of removed work take to flow back. */
export const RETURN = 0.6;
/** Seconds that a block falls, alone and in the whirl of a highlight. */
const FALL = 0.26;
const WHIRL = 0.7;

/** Height from which a new block is large enough to be shown falling. */
const SEEN = 0.12;

/** Height for a number of lines: the same ruler on every island. */
export function heightOf(lines: number, reach: number): number {
  const central = 1.3 - 0.7 * reach;
  return 0.066 * lines ** 0.43 * central;
}

type Arrival = Count & Pick<Step, "isGrand">;

function shareLanguages(history: HistoryReport): LanguageShare[] {
  const sums = new Map<Language, number>();
  let total = 0;
  for (const [file, volume] of volumesOf(history).entries()) {
    const language = history.files[file]?.language ?? "other";
    sums.set(language, (sums.get(language) ?? 0) + volume);
    total += volume;
  }
  return [...sums]
    .map(([language, volume]) => ({ language, share: volume / Math.max(1, total) }))
    .sort((a, b) => b.share - a.share);
}

/** @param now - When the film is started, in seconds since 1970. */
export function planGrowth(history: HistoryReport, now: number): Growth {
  const island = planIsland(history);
  const { moments, peaks, week, grownAt, duration } = planTimeline(history, now);

  const arrivals = island.plots.map((): Arrival[] => []);
  const counts: Count[] = [];
  let added = 0;
  let removed = 0;
  for (const { commit, start, end, isGrand } of moments) {
    for (const [index, [file, more, less]] of commit.changes.entries()) {
      const at = lerp(start, end, (index + 1) / commit.changes.length);
      const plots = island.plotsOf[file] ?? [];
      for (const plot of plots) {
        arrivals[plot]?.push({
          at,
          added: more / plots.length,
          removed: less / plots.length,
          isGrand,
        });
      }
      added += more;
      removed += less;
    }
    counts.push({ at: end, added, removed });
  }

  const summit = Math.max(1, ...island.plots.map(({ ground }) => ground));
  const steps = island.plots.map(({ reach, ground, summit: hill }, index) =>
    // Lower buildings on a slope, or they would hide the mountain.
    joinSteps(
      arrivals[index] ?? [],
      reach,
      hill < 0 ? 1 : lerp(1, 0.4, Math.sqrt(ground / summit)),
    ),
  );
  const heights = steps.map(
    (list, index) => (list.at(-1)?.to ?? 0) + (island.plots[index]?.ground ?? 0),
  );
  const uplifts = island.traits.summits.map(({ date }): Uplift => {
    const day = moments.filter(({ commit }) => Math.floor(commit.at / 86_400) === date);
    const from = day[0]?.start ?? 0;
    return { from, until: Math.max(from + 0.7, day.at(-1)?.end ?? 0) };
  });
  const rise = { uplifts, grownAt };
  const seenAt = new Map(moments.map(({ commit, end }) => [commit, end]));
  const tip = island.traits.rhythm === "waves" ? TIP * island.radius : 0;
  const vessel = planVessel(
    [...island.plots, ...island.tops, ...island.ledges],
    [...heights, ...island.tops.map(({ ground }) => ground + tip)],
  );
  const bridges = planBridges(history, island, heights, vessel, (index) => {
    const commit = history.commits[index];
    return (commit === undefined ? undefined : seenAt.get(commit)) ?? grownAt;
  });
  const crowned = steps
    .map((list, index) => ({
      index,
      lines: list.reduce((sum, step) => sum + step.added + step.removed, 0),
    }))
    .sort((a, b) => b.lines - a.lines || a.index - b.index)
    .slice(0, Math.min(3, Math.floor(steps.length / 6)))
    .map(({ index }) => index);
  const fresh = steps.flatMap((list, index) =>
    week !== undefined && (list.at(-1)?.at ?? 0) >= week.from ? [index] : [],
  );
  return {
    island,
    steps,
    peaks,
    counts,
    added,
    removed,
    crowned: new Set(crowned),
    reach: planReach(island, steps, duration),
    height: Math.max(0, ...heights, ...island.tops.map(({ ground }) => ground + tip)),
    vessel,
    uplifts,
    shores: planShores(island, steps, grownAt),
    landings: planLandings(island, steps, rise),
    bridges,
    functions: history.files.reduce((sum, file) => sum + file.functions, 0),
    week,
    fresh: new Set(fresh),
    languages: shareLanguages(history),
    grownAt,
    duration,
  };
}

/** A ledge follows the nearest building. */
function planShores(
  { ledges, plots }: Island,
  steps: readonly (readonly Step[])[],
  grownAt: number,
): number[] {
  return ledges.map(({ x, z }) => {
    let nearest = { away: Infinity, at: grownAt };
    for (const [index, plot] of plots.entries()) {
      const at = steps[index]?.[0]?.at;
      const away = Math.hypot(plot.x - x, plot.z - z);
      if (at !== undefined && away < nearest.away) nearest = { away, at };
    }
    return nearest.at + nearest.away * 0.06;
  });
}

function planLandings(
  island: Island,
  steps: readonly (readonly Step[])[],
  rise: Pick<Growth, "uplifts" | "grownAt">,
): readonly Landing[] {
  return island.plots
    .flatMap((plot, index) =>
      (steps[index] ?? [])
        .filter(({ from, to }) => to - from >= SEEN)
        .map((step) => ({
          // Removed work is felt just the same, once its pieces are back.
          at: step.at + RETURN * shareRemoved(step),
          x: plot.x,
          y: step.from + groundAt(rise, plot, step.at),
          z: plot.z,
          strength: clamp01((step.to - step.from) * 0.8),
        })),
    )
    .sort((a, b) => a.at - b.at);
}

/** How high the land is at time `t`: a summit is raised on the day it stands for. */
export function groundAt(
  { uplifts, grownAt }: Pick<Growth, "uplifts" | "grownAt">,
  { ground, summit }: Pick<Bare, "ground" | "summit">,
  t: number,
): number {
  const { from, until } = uplifts[summit] ?? { from: 0, until: grownAt };
  return ground * smooth(from, until, t);
}

/** Landings that can still be felt at `t`. */
export function landingsAt({ landings }: Growth, t: number): readonly Landing[] {
  return landings.filter(({ at }) => at <= t && at > t - 0.5);
}

function joinSteps(arrivals: readonly Arrival[], reach: number, scale: number): Step[] {
  const joined: { -readonly [Key in keyof Arrival]: Arrival[Key] }[] = [];
  for (const arrival of arrivals) {
    const last = joined.at(-1);
    // This week's work never joins what came before the pause.
    if (last !== undefined && arrival.at - last.at < TOGETHER) {
      last.added += arrival.added;
      last.removed += arrival.removed;
      last.isGrand ||= arrival.isGrand;
    } else {
      joined.push({ ...arrival });
    }
  }
  let lines = 0;
  return joined.map((step) => {
    const from = heightOf(lines, reach) * scale;
    lines += step.added + step.removed;
    return { ...step, from, to: heightOf(lines, reach) * scale };
  });
}

const PER_SECOND = 4;

function planReach(
  island: Island,
  steps: readonly (readonly Step[])[],
  duration: number,
): number[] {
  const farthest = Array.from(
    { length: Math.ceil(duration * PER_SECOND) + 1 },
    () => 1,
  );
  for (const [index, { x, z }] of island.plots.entries()) {
    const born = steps[index]?.[0]?.at;
    if (born === undefined) continue;
    const slot = Math.floor(born * PER_SECOND);
    farthest[slot] = Math.max(farthest[slot] ?? 1, Math.hypot(x, z));
  }
  let most = 1;
  const grown = farthest.map((value) => (most = Math.max(most, value)));
  // The camera is already on its way when the coast moves out.
  return grown.map((_, index) => {
    const near = grown.slice(Math.max(0, index - 6), index + 7);
    return near.reduce((sum, value) => sum + value, 0) / near.length;
  });
}

function shareRemoved({ added, removed }: Step): number {
  return removed / Math.max(1e-9, added + removed);
}

export interface PlotState {
  /** Height of the column now. */
  readonly height: number;
  /** 0 before its ground is there, 1 once it has risen. */
  readonly ground: number;
  /** Light from what has just arrived. */
  readonly light: number;
}

/** What stands on a plot at time `t`. */
export function plotState(steps: readonly Step[], t: number): PlotState {
  const first = steps[0];
  if (first === undefined || t < first.at - 0.3) {
    return { height: 0, ground: 0, light: 0 };
  }
  let height = 0;
  let light = 0;
  for (const step of steps) {
    const age = t - step.at;
    if (age < 0) break;
    const broken = shareRemoved(step);
    const gain = step.to - step.from;
    // Added lines land now; removed ones break off first and come back as growth.
    height +=
      gain * (1 - broken) * overshoot(age / 0.4) +
      gain * broken * smooth(RETURN * 0.6, RETURN * 1.2, age);
    const size = clamp01(gain * 1.5 + 0.1);
    // A block that was seen falling is there at once.
    if (gain * (1 - broken) >= SEEN) {
      height += gain * (1 - broken) * (1 - overshoot(age / 0.4));
    }
    if (broken > 0.2) {
      const dip = Math.sin(Math.PI * clamp01(age / RETURN));
      height -= height * 0.45 * broken * Math.min(1, size * 2) * dip;
      light = Math.max(light, size * broken * pulse(age, RETURN, 0.22));
    }
    light = Math.max(light, size * (1 - broken) * pulse(age, 0, 0.2));
  }
  return { height, ground: overshoot((t - first.at + 0.3) / 0.5), light };
}

/** Pieces of removed work in the air above a plot. */
export interface Break {
  /** 0 as they come off, 1 once they are back. */
  readonly progress: number;
  /** 0 to 1. */
  readonly size: number;
  readonly at: number;
}

export function breaksAt(steps: readonly Step[], t: number): Break[] {
  return steps
    .filter((step) => t >= step.at && t < step.at + RETURN && shareRemoved(step) > 0.2)
    .map((step) => ({
      progress: (t - step.at) / RETURN,
      size: clamp01(Math.log10(1 + step.removed) / 3.5),
      at: step.at,
    }));
}

/** A block on its way to its place. */
interface Falling {
  readonly above: number;
  readonly tall: number;
  /** Radians around the island's axis that are left to go. */
  readonly turn: number;
  /** Its distance from the axis, relative to that of its place. */
  readonly out: number;
}

export function fallingAt(steps: readonly Step[], t: number): Falling | undefined {
  const next = steps.find(
    ({ at, isGrand }) => t < at && t > at - (isGrand ? WHIRL : FALL),
  );
  if (next === undefined) return undefined;
  const tall = (next.to - next.from) * (1 - shareRemoved(next));
  if (tall < SEEN) return undefined;
  if (!next.isGrand) {
    const left = (next.at - t) / FALL;
    return { above: left * left * 5, tall, turn: 0, out: 1 };
  }
  const left = (next.at - t) / WHIRL;
  return { above: left ** 1.6 * 11, tall, turn: left * 2.6, out: 1 + left * 0.5 };
}

/** Lines changed up to `t`. */
export function countAt(growth: Growth, t: number): Omit<Count, "at"> {
  let from: Omit<Count, "at"> & { readonly at: number } = {
    at: 0,
    added: 0,
    removed: 0,
  };
  let low = 0;
  let high = growth.counts.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const count = growth.counts[middle];
    if (count !== undefined && count.at <= t) {
      from = count;
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  const to = growth.counts[low];
  if (to === undefined) return { added: from.added, removed: from.removed };
  const share = clamp01((t - from.at) / Math.max(1e-6, to.at - from.at));
  return {
    added: Math.round(lerp(from.added, to.added, share)),
    removed: Math.round(lerp(from.removed, to.removed, share)),
  };
}

export interface CameraState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Half the visible height, in plots. */
  readonly half: number;
  /** Degrees around the vertical axis. */
  readonly turn: number;
}

/** The angle at which the film ends. */
export const FINAL_TURN = 45;

/** A small island is filmed closer, but never so close that it looks like a big one. */
function halfFor(reach: number, height: number): number {
  return 3.6 + reach * 0.66 + height * 0.22;
}

/** Where the film looks from at time `t`. */
export function cameraAt(growth: Growth, t: number): CameraState {
  const { duration, grownAt } = growth;
  const at = clamp01(t / duration) * (growth.reach.length - 1);
  const reach = lerp(
    growth.reach[Math.floor(at)] ?? 1,
    growth.reach[Math.ceil(at)] ?? 1,
    at % 1,
  );
  const grown = smooth(0, grownAt, t);
  let closer = 0;
  for (const peak of growth.peaks) {
    closer +=
      peak.strength *
      smooth(peak.at - 0.5, peak.at + 0.15, t) *
      (1 - smooth(peak.at + 0.5, peak.at + 1.7, t));
  }
  const near = 1.16 * halfFor(reach, growth.height * grown);
  // At the end the camera draws back, and the world turns out to be in a glass.
  const closing = smooth(grownAt - 0.1, grownAt + 1.5, t);
  const whole = frameVessel(growth.vessel);
  return {
    x: 0,
    y: lerp(growth.height * 0.3 * grown, whole.y, closing),
    z: 0,
    half: lerp(near * (1 - 0.13 * Math.min(1, closer)), whole.half, closing),
    turn: FINAL_TURN - 150 * (1 - smooth(-grownAt * 0.35, grownAt + 1.8, t)),
  };
}

/** How far the camera looks down, in radians. */
export const PITCH = (33 * Math.PI) / 180;

/** The view that holds the glass and its base, with a line of text below. */
function frameVessel(vessel: Vessel): Pick<CameraState, "y" | "half"> {
  const [flat, upright] = [Math.sin(PITCH), Math.cos(PITCH)];
  // The outline of the dome, which is an ellipsoid, as seen from above.
  const dome = Math.hypot(
    (vessel.top - vessel.shoulder) * upright,
    vessel.radius * flat,
  );
  const top = vessel.shoulder * upright + dome;
  const bottom = (vessel.floor - vessel.baseDepth) * upright - vessel.baseRadius * flat;
  // A wide base has to leave room for the legend beside its plate.
  const half = Math.max((top - bottom) * 0.6, vessel.baseRadius * 1.38);
  return { y: ((top + bottom) / 2 - half * 0.045) / upright, half };
}

/** Seconds after the last change at which the glass touches its base. */
export const SEALED = 1.6;

/** How many of the windows are lit, 0 to 1: they come on as the glass closes. */
export function lightsAt({ grownAt }: Growth, t: number): number {
  return smooth(grownAt + 0.8, grownAt + 2.3, t);
}

/** How far the glass still is above its base, 1 to 0. */
export function lidAt({ grownAt }: Growth, t: number): number {
  const left = 1 - clamp01((t - grownAt - 0.7) / (SEALED - 0.7));
  return 1 - (1 - left) ** 2.2;
}
