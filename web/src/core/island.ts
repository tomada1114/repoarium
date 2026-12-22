import type { HistoryReport } from "../../../src/report.js";
import type { Language, Role } from "../../../src/place.js";
import {
  layGround,
  outerRadius,
  scatter,
  shapeLand,
  type Land,
  type Square,
} from "./land.js";
import { clamp01, hash, lerp } from "./maths.js";
import { traitsOf, type Traits } from "./traits.js";

/** One square of ground, and the files whose changes pile up on it. */
export interface Plot {
  readonly x: number;
  readonly z: number;
  /** 0 in the middle of the island, 1 at its coast. */
  readonly reach: number;
  /** How far the rock below reaches down. */
  readonly depth: number;
  readonly seed: number;
  readonly language: Language;
  /** What most of the work here was for; it decides the shape of the building. */
  readonly role: Role;
  readonly functions: number;
  /** Height of the land it stands on, and the summit whose day raised it, or -1. */
  readonly ground: number;
  readonly summit: number;
}

/** A square without files. */
export type Bare = Pick<Plot, "x" | "z" | "depth" | "ground" | "summit">;

export interface Island {
  readonly traits: Traits;
  readonly tops: readonly Bare[];
  readonly lava: readonly Bare[];
  readonly ledges: readonly Bare[];
  /** Each from its source to the coast. */
  readonly streams: readonly (readonly Bare[])[];
  readonly radius: number;
  /** 0 for a handful of lines, 1 for ten million: the same ruler for everybody. */
  readonly level: number;
  readonly plots: readonly Plot[];
  /** The plots of each file; a file larger than its share has several. */
  readonly plotsOf: readonly (readonly number[])[];
}

const SECTORS = 12;

/** How busy each twelfth of the history was, 0 to 1. */
function rhythm(history: HistoryReport): number[] {
  const busy = Array.from({ length: SECTORS }, () => 0);
  const first = history.commits[0]?.at ?? 0;
  const span = (history.commits.at(-1)?.at ?? 0) - first + 1;
  for (const { at } of history.commits) {
    const sector = Math.floor(((at - first) / span) * SECTORS);
    busy[sector] = (busy[sector] ?? 0) + 1;
  }
  const most = Math.max(1, ...busy);
  return busy.map((count) => Math.sqrt(count / most));
}

/** Shares out `count` places by weight, at least one each while they last. */
export function shareOut(weights: readonly number[], count: number): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) return weights.map(() => 0);
  const free = Math.max(0, count - weights.length);
  let given = 0;
  let passed = 0;
  // Rounding the running total, so that the parts always add up to `count`.
  return weights.map((weight, index) => {
    passed += weight;
    const until = Math.min(count, index + 1) + Math.round((passed / total) * free);
    const mine = until - given;
    given = until;
    return mine;
  });
}

const FOLDERS = 11;

/** Files of each slice of the island: the most changed folders, and one for the rest. */
function sliceFiles(history: HistoryReport, volumes: readonly number[]): number[][] {
  const folders = new Map<number, { files: number[]; volume: number }>();
  for (const [index, { folder }] of history.files.entries()) {
    const slice = folders.get(folder) ?? { files: [], volume: 0 };
    slice.files.push(index);
    slice.volume += volumes[index] ?? 0;
    folders.set(folder, slice);
  }
  const ranked = [...folders].sort((a, b) => b[1].volume - a[1].volume || a[0] - b[0]);
  const own = ranked.slice(0, FOLDERS).sort((a, b) => a[0] - b[0]);
  const rest = ranked.slice(FOLDERS).flatMap(([, { files }]) => files);
  const slices = own.map(([, { files }]) => files);
  if (rest.length > 0) slices.push(rest.sort((a, b) => a - b));
  return slices;
}

/** Lines added and removed count the same. */
export function volumesOf(history: HistoryReport): number[] {
  const volumes = history.files.map(() => 0);
  for (const { changes } of history.commits) {
    for (const [file, added, removed] of changes) {
      volumes[file] = (volumes[file] ?? 0) + added + removed;
    }
  }
  return volumes;
}

/** The kind that most of the lines in some files belong to. */
function mostChanged<T>(
  volumes: readonly number[],
  files: readonly number[],
  kindOf: (file: number) => T | undefined,
): T | undefined {
  const sums = new Map<T, number>();
  for (const file of files) {
    const kind = kindOf(file);
    if (kind === undefined) continue;
    sums.set(kind, (sums.get(kind) ?? 0) + (volumes[file] ?? 0));
  }
  return [...sums].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Functions on each plot; those of a file with several plots are dealt out. */
function shareFunctions(
  { files }: HistoryReport,
  plotsOf: readonly (readonly number[])[],
  count: number,
): number[] {
  const shares = Array.from({ length: count }, () => 0);
  for (const [file, { functions }] of files.entries()) {
    const mine = plotsOf[file] ?? [];
    for (const [place, plot] of mine.entries()) {
      const until = Math.floor(((place + 1) * functions) / mine.length);
      const before = Math.floor((place * functions) / mine.length);
      shares[plot] = (shares[plot] ?? 0) + until - before;
    }
  }
  return shares;
}

const weigh = (
  slices: readonly (readonly number[])[],
  volumes: readonly number[],
): number[] =>
  slices.map((files) =>
    Math.sqrt(files.reduce((sum, file) => sum + (volumes[file] ?? 0), 0)),
  );

/** One land with a sector for each folder, or an islet for each of them. */
function layLands(
  history: HistoryReport,
  volumes: readonly number[],
  radius: number,
  traits: Traits,
): { readonly land: Land; readonly slices: readonly (readonly number[])[] }[] {
  const { seed } = history;
  const slices = sliceFiles(history, volumes);
  if (!traits.isScattered) {
    const flat = layGround(outerRadius(traits, radius), rhythm(history), seed);
    return [{ land: shapeLand(flat, [0, 0], radius, 0, traits, seed), slices }];
  }
  // The steps around the islets need room as well.
  const area = Math.PI * (radius * (traits.rhythm === "steady" ? 0.88 : 1)) ** 2;
  const weights = weigh(slices, volumes);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const radii = weights.map((weight) =>
    Math.max(1.1, Math.sqrt(((weight / total) * area) / Math.PI)),
  );
  const middles = scatter(
    radii.map((own) => outerRadius(traits, own)),
    seed,
  );
  const ranks = [...radii.keys()].sort((a, b) => (radii[b] ?? 0) - (radii[a] ?? 0));
  return ranks.map((index, rank) => {
    const own = radii[index] ?? 1;
    const flat = layGround(
      outerRadius(traits, own),
      Array.from({ length: SECTORS }, () => 0.6),
      seed + index,
    );
    const middle = middles[index] ?? [0, 0];
    return {
      land: shapeLand(flat, middle, own, rank, traits, seed + index),
      slices: [slices[index] ?? []],
    };
  });
}

/** Lays out the finished island. The same history always gives the same one. */
export function planIsland(history: HistoryReport): Island {
  const volumes = volumesOf(history);
  const total = volumes.reduce((sum, volume) => sum + volume, 0);
  const level = clamp01(Math.log10(total + 1) / 7);
  const radius = lerp(1.2, 13, level ** 2.4);
  const traits = traitsOf(history, radius >= 4);

  const lands = layLands(history, volumes, radius, traits);
  const plots: Plot[] = [];
  const plotsOf: number[][] = history.files.map(() => []);
  const depthOf = (land: Land, { x, z, reach }: Square): number => {
    const noise = hash(history.seed + x * 5, z * 11);
    return 0.5 + (1 - reach) * land.radius * 0.62 * (0.7 + 0.5 * noise) + noise;
  };
  for (const { land, slices } of lands) {
    // On a very small island there is no room to tell folders apart.
    const own =
      slices.length > land.squares.length
        ? [slices.flat().sort((a, b) => a - b)]
        : slices;
    const ground = [...land.squares].sort(
      (a, b) => a.angle - b.angle || a.reach - b.reach,
    );
    let taken = 0;
    const counts = shareOut(weigh(own, volumes), ground.length);
    for (const [index, count] of counts.entries()) {
      const files = own[index] ?? [];
      const squares = ground
        .slice(taken, taken + count)
        .sort((a, b) => a.reach - b.reach || a.angle - b.angle);
      taken += count;
      for (const [place, square] of squares.entries()) {
        // The oldest files are in the middle, as `files` is in order of appearance.
        const from = Math.floor((place * files.length) / count);
        const to = Math.max(from + 1, Math.floor(((place + 1) * files.length) / count));
        const mine = files.slice(from, to);
        for (const file of mine) plotsOf[file]?.push(plots.length);
        plots.push({
          x: square.x,
          z: square.z,
          reach: square.reach,
          ground: square.ground,
          summit: square.summit,
          depth: depthOf(land, square),
          seed: Math.floor(hash(square.x * 7 + history.seed, square.z * 13) * 1e6),
          language:
            mostChanged(volumes, mine, (file) => history.files[file]?.language) ??
            "other",
          role:
            mostChanged(volumes, mine, (file) => history.files[file]?.role) ?? "code",
          functions: 0,
        });
      }
    }
  }
  const bare = (land: Land, square: Square): Bare => ({
    x: square.x,
    z: square.z,
    ground: square.ground,
    summit: square.summit,
    depth: depthOf(land, square),
  });
  const functions = shareFunctions(history, plotsOf, plots.length);
  return {
    traits,
    tops: lands.flatMap(({ land }) => land.tops.map((square) => bare(land, square))),
    lava: lands.flatMap(({ land }) => land.lava.map((square) => bare(land, square))),
    ledges: lands.flatMap(({ land }) =>
      land.ledges.map((square) => bare(land, square)),
    ),
    streams: lands.flatMap(({ land }) =>
      land.streams.map((course) => course.map((square) => bare(land, square))),
    ),
    radius,
    level,
    plots: plots.map((plot, index) => ({ ...plot, functions: functions[index] ?? 0 })),
    plotsOf,
  };
}
