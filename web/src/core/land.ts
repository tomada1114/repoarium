import { hash, lerp } from "./maths.js";
import type { Traits } from "./traits.js";

/** One square of land. */
export interface Square {
  readonly x: number;
  readonly z: number;
  /** 0 in the middle of its land, 1 at the coast. */
  readonly reach: number;
  /** 0 to 1, clockwise from the back. */
  readonly angle: number;
  /** How high the land is raised here. */
  readonly ground: number;
  /** The summit whose day raised it, or -1 where it rises all the time. */
  readonly summit: number;
}

/** A piece of land with water all around. */
export interface Land {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Where files can go. */
  readonly squares: readonly Square[];
  /** The bare summits: the mouth of a volcano, or the tips of peaks. */
  readonly tops: readonly Square[];
  /** From the mouth of a volcano down its front. */
  readonly lava: readonly Square[];
  /** Steps without files between the buildings and the coast. */
  readonly ledges: readonly Square[];
  /** From the source to the coast, over which each one falls. */
  readonly streams: readonly (readonly Square[])[];
}

type Flat = Omit<Square, "ground" | "summit">;

/** Height of the tip on a peak, for each unit of the island's radius. */
export const TIP = 0.24;

const SECTORS = 12;
/** Radians; the film ends with the camera on this side. */
const FRONT = Math.PI / 4;

interface Skirt {
  readonly rings: number;
  readonly width: number;
  /** Height of each ring above the one outside it. */
  readonly step: number;
}

/** The steps around a land: terraces where work was steady, a shore below a small volcano. */
function skirtOf({ rhythm, days }: Traits, radius: number): Skirt {
  const width = Math.max(1, radius * 0.1);
  if (rhythm === "steady" && radius >= 1.1) {
    const lasting = 1 + Number(days >= 30) + Number(days >= 100);
    const rings = Math.min(lasting, 1 + Math.floor(radius / 3));
    return { rings, width, step: Math.max(0.7, radius * 0.16) };
  }
  const isSmall = rhythm === "burst" && radius >= 1.8 && radius < 6;
  return { rings: Number(isSmall), width, step: 0.3 };
}

/** How far a land reaches from its middle, with the steps around it. */
export function outerRadius(traits: Traits, radius: number): number {
  const { rings, width } = skirtOf(traits, radius);
  return radius + rings * width;
}

/** A disc whose coast bulges where the history was busy. */
export function layGround(
  radius: number,
  busy: readonly number[],
  seed: number,
): Flat[] {
  const squares: Flat[] = [];
  const far = Math.ceil(radius * 1.2);
  for (let x = -far; x <= far; x += 1) {
    for (let z = -far; z <= far; z += 1) {
      const angle = (Math.atan2(x, -z) / (Math.PI * 2) + 1) % 1;
      const sector = angle * SECTORS;
      const from = busy[Math.floor(sector) % SECTORS] ?? 0;
      const to = busy[(Math.floor(sector) + 1) % SECTORS] ?? 0;
      const bulge = lerp(from, to, sector % 1);
      const jag = (hash(seed + x * 31, z * 17) - 0.5) * 0.12;
      const reach = Math.hypot(x, z) / (radius * (0.84 + 0.26 * bulge + jag));
      if (reach <= 1) squares.push({ x, z, reach, angle });
    }
  }
  return squares;
}

/** Middles of discs that lie close together with water between them. */
export function scatter(radii: readonly number[], seed: number): [number, number][] {
  const placed: { x: number; z: number; radius: number }[] = [];
  const order = [...radii.keys()].sort((a, b) => (radii[b] ?? 0) - (radii[a] ?? 0));
  const middles: [number, number][] = radii.map(() => [0, 0]);
  for (const index of order) {
    const radius = radii[index] ?? 0;
    let best = { x: 0, z: 0, away: Infinity };
    for (let step = 0; step < 24; step += 1) {
      const angle = ((step + hash(seed, index)) / 24) * Math.PI * 2;
      let away = 0;
      const at = (): { x: number; z: number } => ({
        x: Math.round(Math.sin(angle) * away),
        z: Math.round(Math.cos(angle) * away),
      });
      const isFree = ({ x, z }: { x: number; z: number }): boolean =>
        placed.every(
          (other) =>
            Math.hypot(x - other.x, z - other.z) > (radius + other.radius) * 1.03 + 1.1,
        );
      while (!isFree(at())) away += 0.5;
      if (away < best.away) best = { ...at(), away };
    }
    placed.push({ x: best.x, z: best.z, radius });
    middles[index] = [best.x, best.z];
  }
  // The whole group is in the middle of the glass.
  const middle = (of: "x" | "z"): number => {
    const low = Math.min(...placed.map((land) => land[of] - land.radius));
    const high = Math.max(...placed.map((land) => land[of] + land.radius));
    return Math.round((low + high) / 2);
  };
  const [x, z] = [middle("x"), middle("z")];
  return middles.map(([left, back]) => [left - x, back - z]);
}

interface Hill {
  readonly x: number;
  readonly z: number;
  readonly strength: number;
  readonly summit: number;
}

/** The summits that stand on one land. */
function hillsOf(
  { rhythm, summits, isScattered }: Traits,
  radius: number,
  rank: number,
  seed: number,
): Hill[] {
  const all = summits.map(({ strength }, summit) => ({ strength, summit }));
  // Every islet carries one at most.
  const mine = isScattered ? all.slice(rank, rank + 1) : all;
  if (rhythm === "burst" || mine.length === 1) {
    return mine.map((hill) => ({ ...hill, x: 0, z: 0 }));
  }
  const first = hash(seed, 77) * Math.PI * 2;
  return mine.map((hill, index) => {
    const angle = first + (index / mine.length) * Math.PI * 2;
    const out = radius * (index === 0 ? 0.3 : 0.5);
    return { ...hill, x: Math.sin(angle) * out, z: Math.cos(angle) * out };
  });
}

function raise(
  square: Flat,
  { rhythm }: Traits,
  hills: readonly Hill[],
  radius: number,
): Square {
  if (hills.length === 0) {
    // The steps go on between the buildings.
    const level = Math.floor((1 - square.reach) * 2.999);
    return { ...square, ground: level * Math.max(0.45, radius * 0.1), summit: -1 };
  }
  let ground = 0;
  let summit = -1;
  for (const hill of hills) {
    const away = Math.hypot(square.x - hill.x, square.z - hill.z) / radius;
    const height =
      rhythm === "burst"
        ? // Steeper where only a few squares make the whole cone.
          Math.max(0.95, 1.7 - radius * 0.15) * Math.max(0, 1 - away) ** 1.25
        : 1.45 * hill.strength * Math.max(0, 1 - away / 0.62) ** 1.7;
    if (height * radius <= ground) continue;
    ground = height * radius;
    summit = hill.summit;
  }
  return { ...square, ground, summit };
}

const keyOf = ({ x, z }: Pick<Square, "x" | "z">): string =>
  `${String(x)} ${String(z)}`;

/** Squares from a source outwards until the land ends. */
function runStream(
  squares: readonly Square[],
  from: { readonly x: number; readonly z: number },
  angle: number,
  isWide: boolean,
): Square[] {
  const at = new Map(
    squares.map((square) => [`${String(square.x)} ${String(square.z)}`, square]),
  );
  const course = new Set<Square>();
  const take = (x: number, z: number): boolean => {
    const square = at.get(`${String(Math.round(x))} ${String(Math.round(z))}`);
    if (square !== undefined) course.add(square);
    return square !== undefined;
  };
  for (let gone = 0; gone < 60; gone += 0.25) {
    const aside = Math.sin(gone * 0.7) * 0.7;
    const x = from.x + Math.sin(angle) * gone + Math.cos(angle) * aside;
    const z = from.z + Math.cos(angle) * gone - Math.sin(angle) * aside;
    // It springs from below a bare summit.
    if (!take(x, z)) {
      if (course.size > 0) break;
      continue;
    }
    if (isWide) take(x + Math.cos(angle), z - Math.sin(angle));
  }
  // Water never runs uphill.
  let low = Infinity;
  return [...course].map((square) => {
    low = Math.min(low, square.ground);
    return { ...square, ground: low };
  });
}

/** How many streams there are: the more was rewritten, the more water. */
export function streamsFor(rewritten: number): number {
  return [0.1, 0.25, 0.42].filter((enough) => rewritten >= enough).length;
}

/**
 * Raises and waters one land.
 *
 * @param flat - As wide as `outerRadius`.
 * @param rank - 0 for the largest land.
 */
export function shapeLand(
  flat: readonly Flat[],
  [x, z]: readonly [number, number],
  radius: number,
  rank: number,
  traits: Traits,
  seed: number,
): Land {
  const hills = hillsOf(traits, radius, rank, seed);
  const { rings, width, step } = skirtOf(traits, radius);
  const outer = radius + rings * width;
  let squares: Square[] = [];
  let ledges: Square[] = [];
  for (const square of flat) {
    const ring = Math.floor(((1 - square.reach) * outer) / width);
    if (ring < rings) {
      ledges.push({ ...square, reach: 1, ground: ring * step, summit: -1 });
      continue;
    }
    const reach = Math.min(1, (square.reach * outer) / radius);
    const raised = raise({ ...square, reach }, traits, hills, radius);
    squares.push({ ...raised, ground: raised.ground + rings * step });
  }
  let tops: Square[] = [];
  let lava: Square[] = [];
  const streams: Square[][] = [];
  const isRoomy = radius >= 2.6;
  const isVolcano = traits.rhythm === "burst" && hills.length > 0;
  const mouth = isVolcano ? radius * 0.2 : 0;
  /** Takes squares out of the ground for files. */
  const clear = (taken: readonly Square[]): void => {
    const places = new Set(taken.map(keyOf));
    squares = squares.filter((square) => !places.has(keyOf(square)));
    ledges = ledges.filter((square) => !places.has(keyOf(square)));
  };
  if (isRoomy) {
    tops = squares.filter((square) =>
      hills.some(
        (hill) =>
          Math.hypot(square.x - hill.x, square.z - hill.z) <
          (isVolcano ? mouth : Math.max(0.75, radius * 0.17)),
      ),
    );
    clear(tops);
    // Level, so that lava lies in it, or a tip stands on it.
    tops = tops.map((top) => ({
      ...top,
      ground: Math.min(
        ...tops
          .filter(({ summit }) => summit === top.summit)
          .map(({ ground }) => ground),
      ),
    }));
  }
  if (isRoomy && isVolcano) {
    const from = { x: Math.sin(FRONT) * mouth, z: Math.cos(FRONT) * mouth };
    lava = runStream([...squares, ...tops], from, FRONT, false).filter(
      (square) =>
        square.reach < (rings > 0 ? 1 : 0.8) &&
        !tops.some((top) => keyOf(top) === keyOf(square)),
    );
    clear(lava);
  }
  const count = streamsFor(traits.rewritten);
  // A group of islets shares its water out, one stream to an islet.
  const mine = traits.isScattered ? Number(rank < count * 3) : count;
  for (let index = 0; isRoomy && index < mine; index += 1) {
    const angle =
      FRONT + ((isVolcano ? [-0.95, 1.05, 2.6] : [0.12, -1.15, 1.3])[index] ?? 0);
    const spring = traits.rhythm === "waves" ? hills[index % hills.length] : undefined;
    const out = Math.max(mouth + 0.8, radius * 0.16);
    const from = {
      x: (spring?.x ?? 0) + Math.sin(angle) * out,
      z: (spring?.z ?? 0) + Math.cos(angle) * out,
    };
    const isWide =
      index === 0 && (traits.isScattered ? radius >= 3 : radius >= 6 && count === 3);
    const course = runStream([...squares, ...ledges], from, angle, isWide);
    clear(course);
    if (course.length > 0) streams.push(course);
  }
  const move = <T extends Square>(square: T): T => ({
    ...square,
    x: square.x + x,
    z: square.z + z,
  });
  return {
    x,
    z,
    radius,
    squares: squares.map(move),
    tops: tops.map(move),
    lava: lava.map(move),
    ledges: ledges.map(move),
    streams: streams.map((course) => course.map(move)),
  };
}
