import { describe, expect, it } from "vitest";

import type {
  CueReport,
  IslandReport,
  NavigatorReport,
  Snapshot,
  Update,
} from "../src/report.js";
import { closeUpAt, isStill, placeOf, Present } from "../web/src/core/present.js";
import {
  indexTouches,
  islandEnergy,
  navigatorState,
  slotState,
  type Script,
} from "../web/src/core/world.js";

const NOW = 1_800_000_000;
const touch = { district: 0, files: 3, fresh: 1, added: 9, removed: 1 };

const island = (more: Partial<IslandReport> = {}): IslandReport => ({
  seed: 42,
  name: "lantern",
  kind: "circuit-city",
  districts: [40, 10],
  commits: [{ at: NOW - 90_000, touches: [touch] }],
  pending: null,
  ...more,
});

const navigator = (more: Partial<NavigatorReport> = {}): NavigatorReport => ({
  look: 7,
  island: 0,
  small: false,
  since: NOW,
  lastAt: NOW,
  replies: [{ from: NOW, to: null }],
  cues: [],
  ...more,
});

const snapshot = (more: Partial<Snapshot> = {}): Snapshot => ({
  at: NOW,
  islands: [island()],
  navigators: [],
  ...more,
});

const update = (more: Partial<Update>): Update => ({
  at: NOW,
  islands: [],
  changes: [],
  navigators: [],
  ...more,
});

const conditionAt = (script: Script, t: number): string | undefined => {
  const [first] = script.islands;
  const [who] = script.navigators;
  if (first === undefined || who === undefined) throw new Error("nobody is there");
  return navigatorState(first, who, t)?.condition;
};

const solidAt = (script: Script, t: number): number =>
  indexTouches(script)[0]?.filter((of) => slotState(of, undefined, t).solid === 1)
    .length ?? 0;

const scaffoldsAt = (script: Script, t: number): number =>
  indexTouches(script)[0]?.filter((of) => slotState(of, undefined, t).shell > 0)
    .length ?? 0;

describe("placeOf", () => {
  it("keeps any two islands apart", () => {
    const places = Array.from({ length: 60 }, (_, index) => placeOf(index));
    for (const [index, a] of places.entries()) {
      for (const b of places.slice(index + 1)) {
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(14);
      }
    }
  });
});

describe("Present", () => {
  it("shows a standing, sleeping world at once", () => {
    const script = new Present(snapshot()).script();
    expect(solidAt(script, -3)).toBeGreaterThan(0);
    expect(islandEnergy(script, 0, 0)).toBe(0);
    expect(isStill(script, 0)).toBe(true);
  });

  it("shows an empty computer", () => {
    const script = new Present(snapshot({ islands: [] })).script();
    expect(script.islands).toEqual([]);
    expect(isStill(script, 0)).toBe(true);
  });

  it("follows a reply through its three states", () => {
    const cues: CueReport[] = [{ at: NOW + 5, act: "write", district: 0 }];
    const silent = navigator({ cues, lastAt: NOW + 5 });
    const open = new Present(snapshot({ navigators: [silent] })).script();
    expect(conditionAt(open, 6)).toBe("active");
    expect(conditionAt(open, 75)).toBe("focused");
    expect(conditionAt(open, 700)).toBe("resting");
    expect(isStill(open, 6)).toBe(false);
    expect(isStill(open, 700)).toBe(true);

    const ended = { ...silent, replies: [{ from: NOW, to: NOW + 20 }] };
    const over = new Present(snapshot({ navigators: [ended] })).script();
    expect(conditionAt(over, 29)).not.toBe("resting");
    expect(conditionAt(over, 32)).toBe("resting");
  });

  it("wakes a navigator again when its next reply starts", () => {
    const replies = [
      { from: NOW, to: NOW + 5 },
      { from: NOW + 100, to: null },
    ];
    const again = navigator({ replies, lastAt: NOW + 100 });
    const script = new Present(snapshot({ navigators: [again] })).script();
    expect(conditionAt(script, 60)).toBe("resting");
    expect(conditionAt(script, 102)).toBe("active");
  });

  it("builds a scaffold that only a commit turns to crystal", () => {
    const cues: CueReport[] = [{ at: NOW + 1, act: "write", district: 1 }];
    const present = new Present(
      snapshot({
        islands: [island({ commits: [] })],
        navigators: [navigator({ cues, lastAt: NOW + 1 })],
      }),
    );
    const open = present.script();
    expect([0, 60, 500].map((t) => scaffoldsAt(open, t))).toEqual([0, 1, 1]);

    const commits = [{ at: NOW + 30, touches: [{ ...touch, district: 1 }] }];
    present.apply(
      update({
        navigators: [navigator({ cues, lastAt: NOW + 1 })],
        changes: [{ island: 0, commits, pending: [] }],
      }),
      31,
    );
    // It arrived late, so it happens now and not in the past.
    const done = present.script();
    expect([31, 33].map((t) => scaffoldsAt(done, t))).toEqual([1, 0]);
  });

  it("marks uncommitted change that nobody was seen making", () => {
    const before = new Present(snapshot()).script().commits.length;
    const script = new Present(
      snapshot({ islands: [island({ pending: [touch] })] }),
    ).script();
    expect(script.commits).toHaveLength(before + 1);
    expect(script.commits.at(-1)?.at).toBe(Infinity);
  });

  it("adds an island without moving the others", () => {
    const present = new Present(snapshot());
    const [first] = present.script().islands;
    present.apply(update({ islands: [island({ seed: 5, name: "new" })] }), 10);
    const script = present.script();
    expect(script.islands[0]).toEqual(first);
    expect(script.islands[1]?.name).toBe("new");
    expect(script.births[1]).toBeGreaterThan(10);
  });

  it("overcharges a place only after many rewrites, and lets it cool", () => {
    const writes = (count: number): NavigatorReport => {
      const cues = Array.from({ length: count }, (_, nth): CueReport => ({
        at: NOW + nth * 4,
        act: "write",
        district: 0,
      }));
      return navigator({ cues, lastAt: cues.at(-1)?.at ?? NOW });
    };
    const of = (count: number) =>
      new Present(snapshot({ navigators: [writes(count)] })).script().overcharges;
    expect(of(10)).toEqual([]);
    const [hot] = of(40);
    expect(hot).toMatchObject({ island: 0, district: 0 });
    expect(hot?.settle).toBe(39 * 4 + 120);
    expect(hot?.slots?.length).toBeLessThanOrEqual(3);
  });
});

describe("closeUpAt", () => {
  it("moves in for a commit, and not for the next one right after", () => {
    const commits = [10, 25, 90].map((at) => ({ at: NOW + at, touches: [touch] }));
    const present = new Present(snapshot());
    present.apply(update({ changes: [{ island: 0, commits, pending: [] }] }), 0);
    const script = present.script();
    expect([5, 11, 20, 26, 91].map((t) => closeUpAt(script, t))).toEqual([
      undefined,
      0,
      undefined,
      undefined,
      0,
    ]);
  });
});
