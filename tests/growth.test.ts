import { describe, expect, it } from "vitest";

import type { ChangeReport, HistoryReport } from "../src/report.js";
import { colourOf, LANGUAGE_COLOURS, PALETTES } from "../web/src/core/colours.js";
import { demoHistory } from "../web/src/core/demo.js";
import {
  breaksAt,
  cameraAt,
  countAt,
  fallingAt,
  FINAL_TURN,
  heightOf,
  landingsAt,
  lightsAt,
  lidAt,
  planGrowth,
  plotState,
  RETURN,
  SEALED,
  type Step,
} from "../web/src/core/growth.js";
import { occasionOf } from "../web/src/core/occasion.js";
import { planTimeline } from "../web/src/core/timeline.js";
import { glassAt } from "../web/src/core/vessel.js";

const DAY = 86_400;
/** Long after every history here, so that none of it is "this week". */
const LATER = 4_000_000_000;

/** One commit a day, each changing the one file there is. */
const daily = (...amounts: [added: number, removed: number][]): HistoryReport => ({
  name: "x",
  seed: 5,
  files: [{ folder: 0, language: "go", role: "code", functions: 3 }],
  commits: amounts.map(([added, removed], day) => {
    const change: ChangeReport = [0, added, removed];
    return { at: day * DAY, changes: [change] };
  }),
});

describe("planTimeline", () => {
  it.each([1, 3, 60, 3000])("fits %d commits into 7 to 13 seconds", (count) => {
    const history = demoHistory(count);
    for (const now of [LATER, history.commits.at(-1)?.at ?? 0]) {
      const { duration } = planTimeline(history, now);
      expect(duration).toBeGreaterThan(7);
      expect(duration).toBeLessThan(13);
    }
  });

  it("starts slowly and gathers speed", () => {
    const even = Array.from({ length: 40 }, (): [number, number] => [10, 0]);
    const { moments, grownAt } = planTimeline(daily(...even), LATER);
    const early = moments.filter(({ end }) => end < grownAt / 2);
    expect(early.length).toBeGreaterThan(5);
    expect(early.length).toBeLessThan(17);
  });

  it("shows the last seven days for themselves, after a pause", () => {
    const days = Array.from({ length: 30 }, (): [number, number] => [10, 5]);
    const { moments, week, grownAt } = planTimeline(daily(...days), 30 * DAY);
    expect(week?.lines).toBe(7 * 15);
    const before = moments.filter(({ end }) => end < (week?.from ?? 0));
    expect(before).toHaveLength(23);
    expect(moments[23]?.start).toBe(week?.from);
    expect(moments.at(-1)?.end).toBeCloseTo(grownAt);
  });

  it("has no week to show when all or none of the history is in it", () => {
    const history = daily([10, 0], [10, 0]);
    expect(planTimeline(history, 2 * DAY).week).toBeUndefined();
    expect(planTimeline(history, LATER).week).toBeUndefined();
  });

  it("gives a longer history a longer film", () => {
    const length = (count: number): number =>
      planTimeline(demoHistory(count), LATER).duration;
    expect(length(3)).toBeLessThan(length(30));
    expect(length(30)).toBeLessThan(length(300));
  });

  it("plays every change once, in order, before the end", () => {
    const { moments, grownAt } = planTimeline(demoHistory(300), LATER);
    expect(moments).toHaveLength(300);
    const ends = moments.map(({ end }) => end);
    expect(ends).toEqual([...ends].sort((a, b) => a - b));
    expect(ends.at(-1)).toBeLessThanOrEqual(grownAt + 1e-9);
  });

  it("finds the day that stands out, whether it added or removed", () => {
    const quiet = Array.from({ length: 12 }, (): [number, number] => [10, 0]);
    const at = (large: [number, number]) =>
      planTimeline(daily(...quiet, large, ...quiet), LATER).peaks;
    expect(at([5000, 0])).toMatchObject([{ day: 12 * DAY, strength: 1 }]);
    expect(at([0, 5000])).toEqual(at([5000, 0]));
    expect(planTimeline(daily(...quiet), LATER).peaks).toEqual([]);
  });

  it("keeps at most four highlights, apart from each other", () => {
    const { peaks } = planTimeline(demoHistory(2000), LATER);
    expect(peaks.length).toBeGreaterThan(0);
    expect(peaks.length).toBeLessThanOrEqual(4);
    for (const [index, { at }] of peaks.entries()) {
      expect(at - (peaks[index - 1]?.at ?? -Infinity)).toBeGreaterThan(1.2);
    }
  });
});

describe("planGrowth", () => {
  it("counts everything, from nothing to the exact totals", () => {
    const growth = planGrowth(daily([100, 0], [20, 70], [0, 5]), LATER);
    expect(countAt(growth, 0)).toEqual({ added: 0, removed: 0 });
    expect(countAt(growth, growth.duration)).toEqual({ added: 120, removed: 75 });
    const middle = countAt(growth, growth.grownAt / 2);
    expect(middle.added + middle.removed).toBeGreaterThan(0);
    expect(middle.added + middle.removed).toBeLessThan(195);
  });

  it("grows a removed line exactly as high as an added one", () => {
    const heights = (...amounts: [number, number][]): number[] => {
      const growth = planGrowth(daily(...amounts), LATER);
      return growth.steps.map((steps) => plotState(steps, growth.duration).height);
    };
    // Too small for a stream, and too little removed for one.
    for (const [added, mixed] of [
      [heights([40, 0], [40, 0]), heights([0, 40], [0, 40])],
      [heights([4000, 0], [4000, 0]), heights([3700, 300], [3700, 300])],
    ] as const) {
      expect(Math.min(...added)).toBeGreaterThan(0);
      expect(mixed).toHaveLength(added.length);
      for (const [index, height] of mixed.entries()) {
        expect(height).toBeCloseTo(added[index] ?? NaN);
      }
    }
  });

  it("has nothing to show for a history without lines", () => {
    const growth = planGrowth({ name: "x", seed: 1, files: [], commits: [] }, LATER);
    expect(countAt(growth, 1)).toEqual({ added: 0, removed: 0 });
    expect(growth.crowned.size).toBe(0);
  });

  it("crowns three plots of a large island", () => {
    expect(planGrowth(demoHistory(200), LATER).crowned.size).toBe(3);
  });

  it("marks only the places that changed this week", () => {
    const history = demoHistory(300);
    const now = history.commits.at(-1)?.at ?? 0;
    const { fresh, island, week, steps } = planGrowth(history, now);
    expect(fresh.size).toBeGreaterThan(0);
    expect(fresh.size).toBeLessThan(island.plots.length);
    for (const plot of fresh) {
      expect(steps[plot]?.at(-1)?.at).toBeGreaterThanOrEqual(week?.from ?? Infinity);
    }
    expect(planGrowth(history, LATER).fresh.size).toBe(0);
  });

  it("shares all lines between the languages, largest first", () => {
    const shares = planGrowth(demoHistory(300), LATER).languages.map((l) => l.share);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1);
    expect(shares).toEqual([...shares].sort((a, b) => b - a));
  });

  it("lets a landing be felt for a moment, removed work included", () => {
    for (const change of [
      [900, 0],
      [0, 900],
    ] as [number, number][]) {
      const growth = planGrowth(daily(change), LATER);
      const at = growth.landings[0]?.at ?? NaN;
      expect(landingsAt(growth, at + 0.1).length).toBeGreaterThan(0);
      expect(landingsAt(growth, at + 0.6)).toEqual([]);
    }
  });
});

describe("the glass", () => {
  it.each([1, 30, 2000])("closes over every column of %d commits", (count) => {
    const { island, steps, vessel } = planGrowth(demoHistory(count), LATER);
    for (const [index, { x, z, depth, ground }] of island.plots.entries()) {
      const height = ground + (steps[index]?.at(-1)?.to ?? 0);
      expect(Math.hypot(x, z)).toBeLessThan(glassAt(vessel, height));
      expect(-depth).toBeGreaterThan(vessel.floor);
    }
    expect(glassAt(vessel, vessel.top)).toBeCloseTo(0);
  });

  it("comes down after the last change and stays", () => {
    const growth = planGrowth(demoHistory(30), LATER);
    expect(lidAt(growth, growth.grownAt)).toBe(1);
    expect(lidAt(growth, growth.grownAt + SEALED)).toBe(0);
    expect(lidAt(growth, growth.duration)).toBe(0);
  });
});

describe("the windows", () => {
  it("stay dark while the island grows and are all lit at the end", () => {
    const growth = planGrowth(daily([10, 0]), LATER);
    expect(growth.functions).toBe(3);
    expect(lightsAt(growth, growth.grownAt)).toBe(0);
    expect(lightsAt(growth, growth.duration)).toBe(1);
  });
});

describe("occasionOf", () => {
  it.each([
    [11, 23, "winter", "night"],
    [1, 6, "winter", "morning"],
    [2, 12, "spring", "day"],
    [6, 17, "summer", "evening"],
    [10, 3, "autumn", "night"],
  ])("month %d at %d o'clock is a %s %s", (month, hour, season, daytime) => {
    expect(occasionOf(month, hour)).toEqual({ season, daytime });
  });
});

describe("heightOf", () => {
  it("rises with the lines, more in the middle than at the coast", () => {
    expect(heightOf(0, 0)).toBe(0);
    expect(heightOf(1000, 0.5)).toBeGreaterThan(heightOf(100, 0.5));
    expect(heightOf(1000, 0)).toBeGreaterThan(heightOf(1000, 1));
  });
});

describe("a plot", () => {
  const added: Step = { at: 2, added: 500, removed: 0, from: 0, to: 1, isGrand: false };
  const removed: Step = {
    at: 4,
    added: 0,
    removed: 500,
    from: 1,
    to: 2,
    isGrand: false,
  };
  const steps = [added, removed];

  it("is not there before its first change", () => {
    expect(plotState(steps, 1)).toEqual({ height: 0, ground: 0, light: 0 });
    expect(plotState([], 9).ground).toBe(0);
  });

  it("lets added work fall from above onto its place", () => {
    const early = fallingAt(steps, 1.8);
    const late = fallingAt(steps, 1.95);
    expect(early?.above).toBeGreaterThan(late?.above ?? Infinity);
    expect(late?.tall).toBe(1);
    expect(fallingAt(steps, 2.1)).toBeUndefined();
    expect(plotState(steps, 3).height).toBeCloseTo(1);
  });

  it("whirls the blocks of a highlight in to the same place", () => {
    const grand = [{ ...added, isGrand: true }];
    const early = fallingAt(grand, 1.5);
    expect(early?.turn).toBeGreaterThan(1);
    expect(early?.out).toBeGreaterThan(1);
    const late = fallingAt(grand, 1.9999);
    expect(late?.turn).toBeCloseTo(0, 1);
    expect(late?.out).toBeCloseTo(1, 1);
  });

  it("breaks for removed work, and is taller once the pieces are back", () => {
    expect(breaksAt(steps, 3.9)).toEqual([]);
    expect(breaksAt(steps, 4 + RETURN / 2)[0]?.progress).toBeCloseTo(0.5);
    expect(plotState(steps, 4 + RETURN / 3).height).toBeLessThan(1);
    expect(breaksAt(steps, 5)).toEqual([]);
    expect(plotState(steps, 6).height).toBeCloseTo(2);
  });

  it("lights up as something arrives, and is dark at rest", () => {
    expect(plotState(steps, 2).light).toBeGreaterThan(0.5);
    expect(plotState(steps, 30).light).toBeLessThan(0.001);
  });
});

describe("cameraAt", () => {
  const large = planGrowth(demoHistory(2000), LATER);
  const small = planGrowth(daily([30, 0]), LATER);

  it("moves without a jump and ends at the last angle", () => {
    let last = cameraAt(large, 0);
    for (let t = 1 / 30; t < large.duration; t += 1 / 30) {
      const next = cameraAt(large, t);
      expect(Math.abs(next.half / last.half - 1)).toBeLessThan(0.05);
      last = next;
    }
    expect(cameraAt(large, large.duration).turn).toBeCloseTo(FINAL_TURN);
  });

  it("comes closer to a small island, which still looks smaller", () => {
    const { half: near } = cameraAt(small, small.duration);
    const { half: far } = cameraAt(large, large.duration);
    expect(near).toBeLessThan(far);
    expect(small.island.radius / near).toBeLessThan(large.island.radius / far);
  });
});

describe("colourOf", () => {
  it("shows languages by default and shades of one mood otherwise", () => {
    expect(colourOf("languages", "javascript", 3)).toBe(LANGUAGE_COLOURS.javascript);
    for (const palette of PALETTES.filter((name) => name !== "languages")) {
      expect(colourOf(palette, "javascript", 3)).toBe(colourOf(palette, "rust", 3));
    }
  });
});
