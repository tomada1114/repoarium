import { describe, expect, it } from "vitest";

import type { HistoryReport } from "../src/report.js";
import { archAt, findPairs } from "../web/src/core/bridges.js";
import { planGrowth } from "../web/src/core/growth.js";
import { glassAt } from "../web/src/core/vessel.js";

const DAY = 86_400;
const LATER = 4_000_000_000;

/** A commit a day; each lists the files it changed by 200 lines. */
const history = (count: number, commits: readonly number[][]): HistoryReport => ({
  name: "x",
  seed: 5,
  files: Array.from({ length: count }, (_, folder) => ({
    folder,
    language: "go",
    role: "code",
    functions: 0,
  })),
  commits: commits.map((files, day) => ({
    at: day * DAY,
    changes: files.map((file) => [file, 200, 0] as const),
  })),
});

const names = (made: HistoryReport): string[] =>
  findPairs(made).map(({ a, b }) => `${String(a)}-${String(b)}`);

describe("findPairs", () => {
  it("finds files that keep changing in the same commits, the closest first", () => {
    const made = history(4, [
      [0, 1],
      [2, 3],
      [1, 0],
      [2, 3],
      [0, 1],
      [2, 3],
      [0, 1],
      [2],
    ]);
    expect(names(made)).toEqual(["0-1", "2-3"]);
    // The third time they changed together.
    expect(findPairs(made).map(({ habit }) => habit)).toEqual([4, 5]);
  });

  it("does not take two shared commits for a habit", () => {
    expect(names(history(2, [[0, 1], [0, 1], [0], [1]]))).toEqual([]);
  });

  it("does not join a file that changes all the time to everything", () => {
    const alone = Array.from({ length: 20 }, () => [0]);
    expect(names(history(2, [[0, 1], [0, 1], [0, 1], ...alone]))).toEqual([]);
  });

  it("ignores commits across many files", () => {
    const sweep = Array.from({ length: 13 }, (_, file) => file);
    expect(names(history(13, [sweep, sweep, sweep, sweep]))).toEqual([]);
  });
});

describe("the bridges", () => {
  // Neighbouring numbers change together, among other work.
  const made = history(
    40,
    Array.from({ length: 200 }, (_, day) => {
      const first = (day * 7) % 40;
      return [first, (first + 3) % 40];
    }),
  );
  const { bridges, island, steps, vessel, grownAt } = planGrowth(made, LATER);
  const heightOf = (plot: number): number => steps[plot]?.at(-1)?.to ?? 0;

  it("are few, and no place has two", () => {
    expect(bridges.length).toBeGreaterThan(0);
    expect(bridges.length).toBeLessThanOrEqual(9);
    const ends = bridges.flatMap(({ from, to }) => [from, to]);
    expect(new Set(ends).size).toBe(ends.length);
  });

  it("are built while the island grows, and stay under the glass", () => {
    for (const { from, to, lift, at } of bridges) {
      expect(at).toBeGreaterThan(0);
      expect(at).toBeLessThanOrEqual(grownAt);
      const [start, end] = [island.plots[from], island.plots[to]];
      const [x, z] = [
        ((start?.x ?? 0) + (end?.x ?? 0)) / 2,
        ((start?.z ?? 0) + (end?.z ?? 0)) / 2,
      ];
      const top = archAt(heightOf(from), heightOf(to), lift, 0.5);
      expect(Math.hypot(x, z)).toBeLessThan(glassAt(vessel, top));
    }
  });

  it("pass over every roof on their way", () => {
    for (const { from, to, lift } of bridges) {
      const [start, end] = [island.plots[from], island.plots[to]];
      if (start === undefined || end === undefined) throw new Error("no such plot");
      for (let along = 0.1; along < 0.9; along += 0.02) {
        const x = start.x + (end.x - start.x) * along;
        const z = start.z + (end.z - start.z) * along;
        const below = island.plots.findIndex(
          (plot) => plot.x === Math.round(x) && plot.z === Math.round(z),
        );
        if (below === from || below === to) continue;
        const arch = archAt(heightOf(from), heightOf(to), lift, along);
        expect(arch).toBeGreaterThan(heightOf(below));
      }
    }
  });

  it("need two places: files on one plot have none", () => {
    const small = history(2, [
      [0, 1],
      [0, 1],
      [0, 1],
    ]);
    const crowded = {
      ...small,
      commits: small.commits.map(({ at }) => ({
        at,
        changes: [[0, 1, 0] as const, [1, 1, 0] as const],
      })),
    };
    expect(findPairs(crowded)).toHaveLength(1);
    expect(planGrowth(crowded, LATER).bridges).toEqual([]);
  });

  it("are the same every time", () => {
    expect(planGrowth(made, LATER).bridges).toEqual(bridges);
  });
});

describe("archAt", () => {
  it("stands on both roofs and rises in the middle", () => {
    expect([archAt(1, 3, 2, 0), archAt(1, 3, 2, 0.5), archAt(1, 3, 2, 1)]).toEqual([
      1, 4, 3,
    ]);
  });
});
