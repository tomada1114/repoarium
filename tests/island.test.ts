import { describe, expect, it } from "vitest";

import type { ChangeReport, HistoryReport } from "../src/report.js";
import { demoHistory } from "../web/src/core/demo.js";
import { planIsland, shareOut, volumesOf } from "../web/src/core/island.js";

const history = (...changes: ChangeReport[]): HistoryReport => {
  const count = Math.max(0, ...changes.map(([file]) => file + 1));
  return {
    name: "x",
    seed: 5,
    files: Array.from({ length: count }, (_, folder) => ({
      folder,
      language: "typescript",
      role: "code",
      functions: 0,
    })),
    commits: [{ at: 1, changes }],
  };
};

describe("volumesOf", () => {
  it("counts a removed line exactly like an added one", () => {
    expect(volumesOf(history([0, 7, 0], [1, 0, 7], [2, 3, 4]))).toEqual([7, 7, 7]);
  });
});

describe("shareOut", () => {
  it.each([
    { weights: [1, 1], count: 4, parts: [2, 2] },
    { weights: [3, 1], count: 6, parts: [4, 2] },
    { weights: [100, 1, 1], count: 3, parts: [1, 1, 1] },
    { weights: [1, 1, 1], count: 2, parts: [1, 1, 0] },
    { weights: [0, 0], count: 4, parts: [0, 0] },
    { weights: [], count: 4, parts: [] },
  ])("shares $count places by $weights", ({ weights, count, parts }) => {
    expect(shareOut(weights, count)).toEqual(parts);
  });
});

describe("planIsland", () => {
  it("is the same every time", () => {
    expect(planIsland(demoHistory(60))).toEqual(planIsland(demoHistory(60)));
  });

  it("has the same land for lines added and removed, which only add water", () => {
    const added = planIsland(history([0, 90_000, 0], [1, 4000, 0]));
    const removed = planIsland(history([0, 0, 90_000], [1, 1000, 3000]));
    const land = ({ plots, tops, lava, ledges, streams }: typeof added): string[] =>
      [...plots, ...tops, ...lava, ...ledges, ...streams.flat()]
        .map(({ x, z, depth }) => [x, z, depth].join(" "))
        .sort();
    expect(added.streams).toEqual([]);
    expect(removed.streams).toHaveLength(3);
    expect(land(removed)).toEqual(land(added));
    expect([removed.radius, removed.level]).toEqual([added.radius, added.level]);
    expect(removed.traits.summits).toEqual(added.traits.summits);
  });

  it("grows with the lines changed, and stays small enough to draw", () => {
    const sizes = [10, 1000, 100_000, 10_000_000, Number.MAX_SAFE_INTEGER].map(
      (lines) => planIsland(history([0, lines, 0])).plots.length,
    );
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(sizes[3]).toBeGreaterThan((sizes[1] ?? Infinity) * 5);
    expect(sizes.at(-1)).toBeLessThan(700);
  });

  it("gives every file a place, also when there are more files than plots", () => {
    const many = Array.from({ length: 900 }, (_, file): ChangeReport => [file, 1, 0]);
    const { plots, plotsOf } = planIsland(history(...many));
    expect(plotsOf).toHaveLength(900);
    for (const places of plotsOf) {
      expect(places.length).toBeGreaterThan(0);
      for (const place of places) expect(plots[place]).toBeDefined();
    }
  });

  it("gives a plot the language and role that changed most on it", () => {
    const { plots } = planIsland({
      name: "x",
      seed: 5,
      files: [{ folder: 0, language: "rust", role: "test", functions: 41 }],
      commits: [{ at: 1, changes: [[0, 5, 5]] }],
    });
    expect(new Set(plots.map(({ language }) => language))).toEqual(new Set(["rust"]));
    expect(new Set(plots.map(({ role }) => role))).toEqual(new Set(["test"]));
    expect(plots.length).toBeGreaterThan(1);
    expect(plots.reduce((sum, { functions }) => sum + functions, 0)).toBe(41);
  });

  it("lets the language with more lines win where several files share a plot", () => {
    const { plots, plotsOf } = planIsland({
      name: "x",
      seed: 5,
      files: Array.from({ length: 200 }, (_, file) => ({
        folder: 0,
        language: file % 2 === 0 ? ("rust" as const) : ("css" as const),
        role: "code" as const,
        functions: 1,
      })),
      commits: [
        {
          at: 1,
          changes: Array.from({ length: 200 }, (_, file): ChangeReport => [
            file,
            file % 2 === 0 ? 1 : 9,
            0,
          ]),
        },
      ],
    });
    const shared = plots.filter(
      (_, plot) => plotsOf.filter((places) => places.includes(plot)).length > 1,
    );
    expect(shared).not.toEqual([]);
    expect(new Set(shared.map(({ language }) => language))).toEqual(new Set(["css"]));
    expect(plots.reduce((sum, { functions }) => sum + functions, 0)).toBe(200);
  });

  it("gathers the less changed folders of a wide repository in one slice", () => {
    const large = Array.from({ length: 11 }, (_, f): ChangeReport => [f, 9000, 0]);
    const small = Array.from({ length: 5 }, (_, f): ChangeReport => [f + 11, 10, 0]);
    const { plotsOf } = planIsland(history(...large, ...small));
    const room = (files: readonly ChangeReport[]): number =>
      new Set(files.flatMap(([file]) => plotsOf[file] ?? [])).size;
    expect(room(small)).toBeGreaterThan(0);
    expect(room(small)).toBeLessThan(room(large.slice(0, 1)));
  });

  it("is empty ground for a history without lines", () => {
    const { plots, plotsOf } = planIsland(history());
    expect(plotsOf).toEqual([]);
    expect(plots).toEqual([]);
  });

  it("puts no two plots in one place", () => {
    const { plots } = planIsland(demoHistory(200));
    expect(new Set(plots.map(({ x, z }) => `${String(x)},${String(z)}`)).size).toBe(
      plots.length,
    );
  });
});
