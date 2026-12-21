import { createRandom, hash, type Random } from "./maths.js";

/** The kinds of island the look is being judged on. */
export type IslandKind = "circuit-city" | "data-forest" | "foundry";

export const KIND_COLOURS: Readonly<Record<IslandKind, number>> = {
  "circuit-city": 0x38d6ff,
  "data-forest": 0x4dffa6,
  foundry: 0xff8a3d,
};

export interface Tile {
  readonly x: number;
  readonly z: number;
  /** Height of the walkable surface. */
  readonly top: number;
  /** How far the rock below reaches down. */
  readonly depth: number;
  /** 0 for the first tile to appear, 1 for the last. */
  readonly order: number;
  readonly rim: boolean;
}

/** A place one file can grow a structure on. */
export interface Slot {
  readonly x: number;
  readonly z: number;
  readonly top: number;
  readonly tile: number;
  readonly district: number;
  readonly seed: number;
}

export interface Island {
  readonly kind: IslandKind;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly tiles: readonly Tile[];
  readonly slots: readonly Slot[];
}

export interface IslandPlan {
  readonly kind: IslandKind;
  readonly name: string;
  readonly seed: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const DISTRICTS = 5;
const REACH = 7;

interface Shape {
  /** Distance from the centre as a share of the coast, or above 1 for water. */
  readonly distance: (x: number, z: number) => number;
  readonly top: (x: number, z: number, distance: number) => number;
  readonly depth: (distance: number, noise: number) => number;
  readonly spacing: number;
  readonly aligned: boolean;
}

function cityShape(): Shape {
  return {
    // Three overlapping blocks: a stepped, right-angled coast.
    distance: (x, z) =>
      Math.min(
        Math.max(Math.abs(x) / 6, Math.abs(z) / 4),
        Math.max(Math.abs(x) / 4, Math.abs(z) / 6),
        Math.max(Math.abs(x - 2) / 3, Math.abs(z + 3) / 3) * 1.01,
      ),
    top: () => 0,
    // Flat plates hang below instead of rock; see drawIsland.
    depth: () => 0.45,
    spacing: 2,
    aligned: true,
  };
}

function forestShape(seed: number): Shape {
  const phase = hash(seed) * 6.28;
  return {
    distance: (x, z) => {
      const angle = Math.atan2(z, x);
      const coast =
        5.7 + 0.8 * Math.sin(angle * 2 + phase) + 0.5 * Math.sin(angle * 3 - phase);
      return Math.hypot(x, z) / coast;
    },
    top: (_x, _z, distance) => (distance < 0.38 ? 0.9 : distance < 0.7 ? 0.45 : 0),
    depth: (distance, noise) => 0.9 + (1 - distance) * 3.2 + noise * 0.8,
    spacing: 1.75,
    aligned: false,
  };
}

function foundryShape(seed: number): Shape {
  return {
    distance: (x, z) => {
      const crack =
        Math.abs(x * 0.55 - z * 0.85 + 1.4) < 0.55 ||
        Math.abs(x * 0.9 + z * 0.5 - 1.2) < 0.5;
      const jag = hash(seed + x * 31, z * 17) * 0.28;
      return crack ? 2 : Math.hypot(x * 0.92, z) / 6.4 + (jag > 0.2 ? 0.2 : 0);
    },
    top: (x, z) =>
      0.38 * Math.floor(hash(Math.floor((x + 9) / 3), Math.floor((z + 9) / 3)) * 3),
    depth: (distance, noise) => 0.8 + (1 - distance) * 4.4 + noise * 2.2,
    spacing: 1.7,
    aligned: false,
  };
}

function shapeOf(kind: IslandKind, seed: number): Shape {
  switch (kind) {
    case "circuit-city":
      return cityShape();
    case "data-forest":
      return forestShape(seed);
    case "foundry":
      return foundryShape(seed);
  }
}

function buildTiles(shape: Shape, seed: number): Tile[] {
  const found: { x: number; z: number; distance: number; rank: number }[] = [];
  for (let x = -REACH; x <= REACH; x += 1) {
    for (let z = -REACH; z <= REACH; z += 1) {
      const distance = shape.distance(x, z);
      if (distance > 1) continue;
      const rank = distance + hash(seed + x * 13, z * 7) * 0.18;
      found.push({ x, z, distance, rank });
    }
  }
  found.sort((a, b) => a.rank - b.rank);
  const land = new Set(found.map(({ x, z }) => `${String(x)},${String(z)}`));
  return found.map(({ x, z, distance }, index) => ({
    x,
    z,
    top: shape.top(x, z, distance),
    depth: shape.depth(distance, hash(seed + x * 5, z * 11)),
    order: index / Math.max(1, found.length - 1),
    rim: [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx = 0, dz = 0]) => !land.has(`${String(x + dx)},${String(z + dz)}`)),
  }));
}

function districtAt(x: number, z: number): number {
  const turn = Math.atan2(z, x) / (Math.PI * 2) + 0.5;
  return Math.min(DISTRICTS - 1, Math.floor(turn * DISTRICTS));
}

function buildSlots(tiles: readonly Tile[], shape: Shape, random: Random): Slot[] {
  const slots: Slot[] = [];
  for (const [index, tile] of tiles.entries()) {
    if (shape.aligned && (tile.x % 2 !== 0 || tile.z % 2 !== 0)) continue;
    const clear = slots.every(
      (slot) => Math.hypot(slot.x - tile.x, slot.z - tile.z) >= shape.spacing,
    );
    if (!clear) continue;
    slots.push({
      x: tile.x,
      z: tile.z,
      top: tile.top,
      tile: index,
      district: districtAt(tile.x, tile.z),
      seed: Math.floor(random() * 1e6),
    });
  }
  return slots;
}

/** The same plan always gives the same island. */
export function buildIsland(plan: IslandPlan): Island {
  const shape = shapeOf(plan.kind, plan.seed);
  const tiles = buildTiles(shape, plan.seed);
  return {
    kind: plan.kind,
    name: plan.name,
    x: plan.x,
    y: plan.y,
    z: plan.z,
    radius: REACH,
    tiles,
    slots: buildSlots(tiles, shape, createRandom(plan.seed)),
  };
}
