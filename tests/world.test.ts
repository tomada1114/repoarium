import { describe, expect, it } from "vitest";

import { growthScript, liveScript, trialScript } from "../web/src/core/demo.js";
import {
  cameraState,
  changeTimes,
  indexTouches,
  islandEnergy,
  navigatorState,
  slotState,
  tileBirths,
  type Commit,
  type Script,
} from "../web/src/core/world.js";

const commit: Commit = { start: 1, at: 2, island: 0, slots: [0], push: false };

describe("the 20-second script", () => {
  const script = growthScript();

  it("is the same every time", () => {
    expect(growthScript()).toEqual(script);
  });

  it("holds three repositories and fifty commits", () => {
    expect(script.islands).toHaveLength(3);
    expect(script.commits).toHaveLength(50);
    expect(script.duration).toBe(20);
  });

  it("never goes two seconds without a change before the closing card", () => {
    const times = [0, ...changeTimes(script)];
    const gaps = times.slice(1).map((t, index) => t - (times[index] ?? 0));
    expect(Math.max(...gaps)).toBeLessThan(2);
  });

  it("raises the ground before anything stands on it", () => {
    const touches = indexTouches(script);
    for (const [index, island] of script.islands.entries()) {
      const births = tileBirths(script, touches, index);
      for (const [slotIndex, slot] of island.slots.entries()) {
        const first = touches[index]?.[slotIndex]?.[0]?.start;
        expect(births[slot.tile]).toBeLessThan(first ?? -Infinity);
      }
    }
  });
});

describe("slotState", () => {
  it("is empty before the work, a scaffold during it and crystal after", () => {
    expect(slotState([commit], undefined, 0.5).reveal).toBe(0);
    expect(slotState([commit], undefined, 1.9)).toMatchObject({ reveal: 1, solid: 0 });
    expect(slotState([commit], undefined, 3)).toMatchObject({ solid: 1, shell: 0 });
  });

  it("wraps later work around what stands, and grows once it is committed", () => {
    const touches = [commit, { ...commit, start: 4, at: 5 }];
    expect(slotState(touches, undefined, 4.9)).toMatchObject({ solid: 1, shell: 1 });
    expect(slotState(touches, undefined, 7).height).toBeGreaterThan(
      slotState(touches, undefined, 4).height,
    );
  });

  it("overheats, then settles into a denser crystal", () => {
    const overcharge = { island: 0, district: 0, start: 3, peak: 4, settle: 5 };
    expect(slotState([commit], overcharge, 4.5)).toMatchObject({ heat: 1, dense: 0 });
    const after = slotState([commit], overcharge, 7);
    expect(after.heat).toBe(0);
    expect(after.dense).toBeCloseTo(1);
  });
});

describe("navigatorState", () => {
  const { islands, navigators } = liveScript();
  const at = (index: number, t: number) => {
    const navigator = navigators[index];
    const island = islands[navigator?.island ?? 0];
    if (navigator === undefined || island === undefined) throw new Error("no such one");
    return navigatorState(island, navigator, t);
  };

  it("rests, runs, works, then concentrates", () => {
    expect(at(0, 1)?.condition).toBe("resting");
    expect(at(0, 5.05)?.running).toBe(1);
    expect(at(0, 12)).toMatchObject({ condition: "active", act: "write", running: 0 });
    expect(at(0, 38)?.condition).toBe("focused");
  });

  it("shows a sub-agent only while it exists", () => {
    expect(at(1, 14)).toBeUndefined();
    expect(at(1, 20)?.presence).toBe(1);
    expect(at(1, 34)).toBeUndefined();
  });
});

describe("islandEnergy", () => {
  it("is dark at rest, full at work, and fades once work stops", () => {
    const script = liveScript();
    expect(islandEnergy(script, 0, 2)).toBe(0);
    expect(islandEnergy(script, 0, 20)).toBe(1);
    expect(islandEnergy(script, 0, 43.5)).toBeCloseTo(0.5);
    expect(islandEnergy(script, 0, 60)).toBe(0);
  });
});

describe("trialScript", () => {
  it("wakes exactly one navigator at each start", () => {
    const starts = [10, 60, 110, 160];
    const script: Script = trialScript(starts);
    for (const start of starts) {
      const waking = script.navigators.filter(({ cues }) =>
        cues.some(({ at, act }) => at === start && act !== "rest"),
      );
      expect(waking).toHaveLength(1);
    }
  });
});

describe("cameraState", () => {
  const key = { at: 0, x: 0, y: 0, z: 0, half: 4, turn: 0 };

  it("moves between keys and holds the last one", () => {
    const keys = [key, { ...key, at: 2, x: 10, half: 16 }];
    expect(cameraState(keys, 1)).toMatchObject({ x: 5, half: 8 });
    expect(cameraState(keys, 9)).toMatchObject({ x: 10, half: 16 });
  });

  it("has a default without keys", () => {
    expect(cameraState([], 0).half).toBeGreaterThan(0);
  });
});
