/** A source of numbers in `[0, 1)`. */
export type Random = () => number;

/** The same seed always gives the same sequence (mulberry32). */
export function createRandom(seed: number): Random {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

/** A repeatable number in `[0, 1)` for a pair of values, with no sequence to keep. */
export function hash(a: number, b = 0): number {
  let mixed = Math.imul(Math.floor(a) | 0, 0x9e3779b1) ^ (Math.floor(b) | 0);
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x21f0aaad);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97);
  return ((mixed ^ (mixed >>> 15)) >>> 0) / 0x1_0000_0000;
}

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

/** Progress of `t` through `[start, end]`, eased at both ends. */
export function smooth(start: number, end: number, t: number): number {
  const x = end <= start ? (t >= start ? 1 : 0) : clamp01((t - start) / (end - start));
  return x * x * (3 - 2 * x);
}

/** Lands past the target and settles back. */
export function overshoot(x: number): number {
  const u = clamp01(x) - 1;
  return 1 + 2.6 * u * u * u + 1.6 * u * u;
}

/** A sudden rise at `at` that fades with the given half-life. */
export function pulse(t: number, at: number, halfLife: number): number {
  return t < at ? 0 : 0.5 ** ((t - at) / halfLife);
}
