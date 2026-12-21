import { describe, expect, it } from "vitest";

import {
  buildIsland,
  KIND_COLOURS,
  type Island,
  type IslandKind,
} from "../web/src/core/island.js";

const kinds = Object.keys(KIND_COLOURS) as IslandKind[];
const build = (kind: IslandKind, districts?: readonly number[], seed = 3): Island =>
  buildIsland({
    kind,
    name: kind,
    seed,
    x: 0,
    y: 0,
    z: 0,
    ...(districts === undefined ? {} : { districts }),
  });

describe("buildIsland", () => {
  it.each(kinds)("gives %s ground to stand on, the same every time", (kind) => {
    const island = build(kind, [40, 10]);
    expect(island.slots.length).toBeGreaterThan(3);
    for (const { tile } of island.slots) expect(island.tiles[tile]).toBeDefined();
    expect(build(kind, [40, 10])).toEqual(island);
  });

  it("gives every kind an outline of its own", () => {
    const outlines = kinds.map((kind) =>
      JSON.stringify(build(kind).tiles.map(({ x, z }) => [x, z])),
    );
    expect(new Set(outlines).size).toBe(kinds.length);
  });

  it.each(kinds)("makes %s larger with more files, up to a limit", (kind) => {
    const tiles = [[3], [300], [30_000]].map(
      (files) => build(kind, files).tiles.length,
    );
    expect(tiles).toEqual([...tiles].sort((a, b) => a - b));
    expect(tiles[2]).toBeGreaterThan(tiles[0] ?? Infinity);
    expect(build(kind, [10 ** 9]).tiles.length).toBeLessThan(260);
  });

  it("gives a district with more files more room, and an empty one none", () => {
    const { slots } = build("grid", [2000, 5, 0]);
    const count = (district: number): number =>
      slots.filter((slot) => slot.district === district).length;
    expect(count(0)).toBeGreaterThan(count(1));
    expect(count(2)).toBe(0);
  });

  it("survives a repository without files", () => {
    const { slots } = build("grid", [0]);
    expect(slots.every(({ district }) => district === 0)).toBe(true);
  });
});
