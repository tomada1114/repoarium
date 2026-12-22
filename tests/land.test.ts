import { describe, expect, it } from "vitest";

import type { ChangeReport, HistoryReport } from "../src/report.js";
import type { Role } from "../src/place.js";
import { groundAt, planGrowth, type Growth } from "../web/src/core/growth.js";
import { scatter, streamsFor } from "../web/src/core/land.js";
import { traitsOf } from "../web/src/core/traits.js";
import { glassAt } from "../web/src/core/vessel.js";

const DAY = 86_400;
const LATER = 4_000_000_000;

interface Made {
  /** Lines changed on each day. */
  readonly days: readonly number[];
  readonly folders?: number;
  /** Share of the lines that is removed. */
  readonly removed?: number;
  readonly role?: Role;
}

/** Each day's lines are spread evenly over 60 files. */
function history({
  days,
  folders = 1,
  removed = 0,
  role = "code",
}: Made): HistoryReport {
  return {
    name: "x",
    seed: 5,
    files: Array.from({ length: 60 }, (_, file) => ({
      folder: file % folders,
      language: "go",
      role,
      functions: 0,
    })),
    commits: days.map((lines, day) => ({
      at: day * DAY,
      changes: Array.from({ length: 60 }, (_, file): ChangeReport => {
        const mine = lines / 60;
        return [file, mine * (1 - removed), mine * removed];
      }),
    })),
  };
}

const EVEN = Array.from({ length: 40 }, () => 60_000);
const BURST = [2_000_000, 60_000, 60_000];
const WAVES = [900_000, 600_000, 400_000, ...EVEN.slice(0, 30)];

const LANDS: readonly [string, Made][] = [
  ["volcano", { days: BURST, removed: 0.3 }],
  ["peaks", { days: WAVES, removed: 0.5 }],
  ["terraces", { days: EVEN, removed: 0.2 }],
  ["volcanic isles", { days: BURST, folders: 8, removed: 0.5 }],
  ["spire isles", { days: WAVES, folders: 8, removed: 0.3 }],
  ["terraced isles", { days: EVEN, folders: 8, removed: 0.3 }],
];

describe("traitsOf", () => {
  it.each(LANDS)("finds %s", (land, made) => {
    expect(traitsOf(history(made), true).name).toContain(land);
  });

  it.each([
    [{ days: [60], role: "test" }, "one-day volcano of lighthouses"],
    [{ days: EVEN, removed: 0.5 }, "40-day terraces of waterfalls"],
    [{ days: EVEN, role: "docs" }, "40-day terraces of books"],
    [{ days: EVEN, role: "settings" }, "40-day terraces of masts"],
    [{ days: EVEN }, "40-day terraces"],
  ] satisfies [Made, string][])("names %j", (made, name) => {
    expect(traitsOf(history(made), true).name).toBe(name);
  });

  it("keeps a small island in one piece", () => {
    const made = history({ days: EVEN, folders: 8 });
    expect(traitsOf(made, false).isScattered).toBe(false);
  });

  it("copes with a history without lines", () => {
    const made = traitsOf({ ...history({ days: [] }), files: [] }, true);
    expect(made).toMatchObject({ summits: [], days: 0, isScattered: false });
  });
});

describe("streamsFor", () => {
  it("gives more water the more was rewritten", () => {
    expect([0, 0.1, 0.3, 0.5].map(streamsFor)).toEqual([0, 1, 2, 3]);
  });
});

describe("scatter", () => {
  it("leaves water between all lands", () => {
    const radii = [4, 1.5, 3, 2, 1.1, 2.5];
    const middles = scatter(radii, 9);
    for (const [index, [x, z]] of middles.entries()) {
      for (const [other, [left, back]] of middles.entries()) {
        if (other === index) continue;
        const apart = (radii[index] ?? 0) + (radii[other] ?? 0);
        expect(Math.hypot(x - left, z - back)).toBeGreaterThan(apart + 1);
      }
    }
  });
});

describe.each(LANDS)("%s", (_, made) => {
  const growth: Growth = planGrowth(history(made), LATER);
  const { island, vessel, steps } = growth;
  const { plots, tops, lava, ledges, streams } = island;

  it("puts nothing in the place of anything else, and gives every file a place", () => {
    const all = [...plots, ...tops, ...lava, ...ledges, ...streams.flat()];
    const places = new Set(all.map(({ x, z }) => `${String(x)} ${String(z)}`));
    expect(places.size).toBe(all.length);
    expect(island.plotsOf.every((mine) => mine.length > 0)).toBe(true);
  });

  it("fits under its glass", () => {
    for (const [index, plot] of plots.entries()) {
      const top = plot.ground + (steps[index]?.at(-1)?.to ?? 0);
      expect(Math.hypot(plot.x, plot.z)).toBeLessThan(glassAt(vessel, top));
    }
    for (const { x, z } of ledges) {
      expect(Math.hypot(x, z)).toBeLessThan(vessel.radius);
    }
    for (const top of tops) {
      expect(Math.hypot(top.x, top.z)).toBeLessThan(glassAt(vessel, top.ground));
    }
  });

  it("has water that only runs downhill", () => {
    expect(streams).not.toEqual([]);
    for (const course of streams) {
      const heights = course.map(({ ground }) => ground);
      expect(heights).toEqual([...heights].sort((a, b) => b - a));
    }
  });

  it("raises its land during the film, a summit on its own day", () => {
    const highest = [...plots].sort((a, b) => b.ground - a.ground)[0];
    if (highest === undefined) throw new Error("no land");
    expect(groundAt(growth, highest, 0)).toBe(0);
    expect(groundAt(growth, highest, growth.duration)).toBe(highest.ground);
    const uplift = growth.uplifts[highest.summit];
    if (uplift !== undefined) {
      expect(groundAt(growth, highest, uplift.from)).toBe(0);
      expect(groundAt(growth, highest, uplift.until)).toBe(highest.ground);
    }
  });

  it("brings a ledge up only once there is something beside it", () => {
    const first = Math.min(...steps.map((list) => list[0]?.at ?? Infinity));
    expect(growth.shores).toHaveLength(ledges.length);
    for (const at of growth.shores) {
      expect(at).toBeGreaterThan(first);
      expect(at).toBeLessThan(growth.duration);
    }
  });

  it("is the same every time", () => {
    expect(planGrowth(history(made), LATER).island).toEqual(island);
  });
});

describe("ledges", () => {
  const ledgesOf = (days: readonly number[]): number[] => [
    ...new Set(
      planGrowth(history({ days }), LATER).island.ledges.map(({ ground }) => ground),
    ),
  ];

  it("adds steps to a steady island after 30 and 100 days", () => {
    const daily = (days: number): number[] =>
      Array.from({ length: days }, () => 3_000_000 / days);
    expect([20, 40, 120].map((days) => ledgesOf(daily(days)).length)).toEqual([
      1, 2, 3,
    ]);
  });

  it("gives a small volcano a shore, and a large one none", () => {
    expect(ledgesOf([3000])).toEqual([0]);
    expect(ledgesOf([3_000_000])).toEqual([]);
  });
});
