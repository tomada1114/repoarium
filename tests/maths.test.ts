import { describe, expect, it } from "vitest";

import { createRandom, hash, overshoot, pulse, smooth } from "../web/src/core/maths.js";

describe("smooth", () => {
  it.each([
    { start: 0, end: 2, t: -1, expected: 0 },
    { start: 0, end: 2, t: 1, expected: 0.5 },
    { start: 0, end: 2, t: 3, expected: 1 },
    { start: 2, end: 2, t: 1.9, expected: 0 },
    { start: 2, end: 2, t: 2, expected: 1 },
  ])("is $expected at $t between $start and $end", ({ start, end, t, expected }) => {
    expect(smooth(start, end, t)).toBe(expected);
  });
});

describe("overshoot", () => {
  it("starts at nothing, passes the target and settles on it", () => {
    expect(overshoot(0)).toBeCloseTo(0);
    expect(overshoot(0.7)).toBeGreaterThan(1);
    expect(overshoot(5)).toBe(1);
  });
});

describe("pulse", () => {
  it("is dark before, full at once, and half after one half-life", () => {
    expect([0.9, 1, 1.5].map((t) => pulse(t, 1, 0.5))).toEqual([0, 1, 0.5]);
  });
});

describe("hash and createRandom", () => {
  it("repeat themselves and stay between 0 and 1", () => {
    const [one, two] = [createRandom(4), createRandom(4)];
    for (let index = 0; index < 100; index += 1) {
      const value = one();
      expect(two()).toBe(value);
      expect(hash(index, 3)).toBe(hash(index, 3));
      for (const number of [value, hash(index, 3)]) {
        expect(number).toBeGreaterThanOrEqual(0);
        expect(number).toBeLessThan(1);
      }
    }
  });
});
