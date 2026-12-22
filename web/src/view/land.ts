import { groundAt, SEALED, type Growth } from "../core/growth.js";
import { TIP } from "../core/land.js";
import { hash, lerp, pulse, smooth } from "../core/maths.js";
import type { BlockBatch } from "./blocks.js";

const LAVA = 0xff4a08;
const EMBER = 0xff8a18;
/** Bare rock around a crater, snow on a sharp peak. */
export const ROCK = 0x8d8184;
export const SNOW = 0xe6eef8;
const WATER = 0x4fb2ea;
const FOAM = 0xd8f1ff;

/** The bare steps between the buildings and the coast. */
export function drawLedges(
  boxes: BlockBatch,
  growth: Growth,
  t: number,
  soil: number,
): void {
  const { ledges, traits } = growth.island;
  for (const [index, ledge] of ledges.entries()) {
    const born = growth.shores[index] ?? 0;
    const risen = smooth(born, born + 0.5, t);
    if (risen === 0) continue;
    const sunk = (1 - risen) * 3;
    boxes.add({
      x: ledge.x,
      y: -ledge.depth - sunk,
      z: ledge.z,
      width: 1,
      depth: 1,
      height: ledge.depth + groundAt(growth, ledge, t),
      colour: traits.rhythm === "burst" ? ROCK : soil,
      shade: (traits.rhythm === "steady" ? 1.55 : 1.05) + 0.12 * hash(ledge.x, ledge.z),
    });
  }
}

/** The tips of peaks, the glowing mouth of a volcano, and its sparks. */
export function drawTops(boxes: BlockBatch, growth: Growth, t: number): void {
  const { tops, lava, radius, traits } = growth.island;
  if (traits.rhythm === "steady") return;
  const isVolcano = traits.rhythm === "burst";
  let top = 0;
  for (const [index, square] of [...tops, ...lava].entries()) {
    const uplift = growth.uplifts[square.summit] ?? { from: 0, until: growth.grownAt };
    // A flow comes down once the mountain stands.
    const course = index - tops.length;
    const from = course < 0 ? uplift.from : uplift.until - 0.2 + course * 0.12;
    const risen = smooth(uplift.from, uplift.until, t);
    if (risen === 0) continue;
    const land = groundAt(growth, square, t);
    top = Math.max(top, land);
    boxes.add({
      x: square.x,
      y: -square.depth * risen,
      z: square.z,
      width: 1,
      depth: 1,
      height: square.depth * risen + land,
      colour: isVolcano ? ROCK : SNOW,
      shade: 0.9 + 0.2 * hash(square.x, square.z),
    });
    const hot = isVolcano ? smooth(from, from + 0.3, t) : 0;
    const beat = 0.8 + 0.2 * Math.sin(t * 2.4 - index * 0.9);
    boxes.add({
      x: square.x,
      y: land,
      z: square.z,
      width: hot,
      depth: hot,
      height: 0.14,
      colour: index % 3 === 0 ? EMBER : LAVA,
      shade: 1.3,
      glow: 0.6 * beat,
    });
  }
  for (const [summit, { from, until }] of growth.uplifts.entries()) {
    const own = tops.filter((square) => square.summit === summit);
    const first = own[0];
    if (isVolcano || first === undefined) continue;
    const risen = smooth(from, until, t);
    const wide = Math.sqrt(own.length) * 0.95;
    const tall = (TIP * radius) / 5;
    for (let layer = 0; layer < 5; layer += 1) {
      const width = wide * (1 - layer * 0.19) * risen;
      boxes.add({
        x: own.reduce((sum, square) => sum + square.x, 0) / own.length,
        y: groundAt(growth, first, t) + layer * tall * risen,
        z: own.reduce((sum, square) => sum + square.z, 0) / own.length,
        width,
        depth: width,
        height: tall * risen,
        colour: SNOW,
        shade: 1.15,
        flash: 0.12,
      });
    }
  }
  const uplift = growth.uplifts[0];
  if (!isVolcano || uplift === undefined || tops.length === 0) return;
  // It throws sparks while its day is shown, and once more under the glass.
  const x = tops.reduce((sum, square) => sum + square.x, 0) / tops.length;
  const z = tops.reduce((sum, square) => sum + square.z, 0) / tops.length;
  const working =
    smooth(uplift.from, uplift.from + 0.4, t) * pulse(t, uplift.until, 0.35);
  const during = t < uplift.until ? smooth(uplift.from, uplift.from + 0.4, t) : working;
  const strength = Math.max(during, pulse(t, growth.grownAt + SEALED, 0.5));
  if (strength < 0.02) return;
  for (let index = 0; index < 46; index += 1) {
    const age = (hash(index, 401) + t * 0.9) % 1;
    const turn = hash(index, 402) * Math.PI * 2;
    const out = age * radius * lerp(0.1, 0.42, hash(index, 403));
    const jump = radius * lerp(0.7, 1.5, hash(index, 404));
    const size = lerp(0.1, 0.24, hash(index, 405)) * strength * (1 - age * 0.6);
    boxes.add({
      x: x + Math.sin(turn) * out,
      y: top + jump * age * (1 - age) * 2.2,
      z: z + Math.cos(turn) * out,
      width: size,
      height: size,
      depth: size,
      turn: turn + age * 4,
      colour: index % 3 === 0 ? EMBER : LAVA,
      shade: 1.3,
      glow: 0.9,
    });
  }
}

/**
 * Streams that run to the coast and fall into the vessel.
 *
 * @param flow - How much of the water is there, 0 to 1.
 */
export function drawWater(
  boxes: BlockBatch,
  growth: Growth,
  t: number,
  flow: number,
  soil: number,
): void {
  const grown = lerp(0.3, 1, smooth(0, growth.grownAt, t));
  for (const course of growth.island.streams) {
    const wet = flow * (course.length + 1);
    for (const [index, square] of course.entries()) {
      const shown = smooth(index - 0.5, index + 0.5, wet);
      if (shown === 0) continue;
      const land = groundAt(growth, square, t) - 0.12;
      // Down to the next square, so that a step is a cascade.
      const next = course[index + 1];
      const below = next === undefined ? land : groundAt(growth, next, t) - 0.12;
      const depth = square.depth * grown;
      boxes.add({
        x: square.x,
        y: -depth,
        z: square.z,
        width: shown,
        depth: shown,
        height: depth + land,
        colour: soil,
        shade: 0.85,
      });
      const ripple = Math.sin(index * 1.7 - t * 7 + hash(square.x, square.z) * 2);
      boxes.add({
        x: square.x,
        y: below,
        z: square.z,
        width: shown * 1.02,
        depth: shown * 1.02,
        height: land - below + 0.1,
        colour: WATER,
        shade: 1.05 + 0.1 * ripple,
        flash: 0.12,
      });
    }
    const mouth = course.at(-1);
    const falls = smooth(0.35, 0.8, flow);
    if (mouth === undefined || falls === 0) continue;
    // The square before the mouth tells where the water is going.
    const start = course[0] ?? mouth;
    const length = Math.max(1, Math.hypot(mouth.x - start.x, mouth.z - start.z));
    const [east, south] = [(mouth.x - start.x) / length, (mouth.z - start.z) / length];
    const wide = course.length > length * 1.7 + 2 ? 1.7 : 0.85;
    const from = groundAt(growth, mouth, t);
    const drop = (from - growth.vessel.floor) * falls;
    const turn = Math.atan2(east, south);
    const sheet = {
      x: mouth.x + east * 0.6,
      z: mouth.z + south * 0.6,
      width: wide,
      turn,
    };
    boxes.add({
      ...sheet,
      y: from - drop,
      height: drop,
      depth: 0.2,
      colour: WATER,
      flash: 0.1,
    });
    for (let index = 0; index < drop * 3; index += 1) {
      const fallen = (hash(index, 511) + t * lerp(0.7, 1, hash(index, 512))) % 1;
      const aside = (hash(index, 513) - 0.5) * wide * 0.85;
      boxes.add({
        x: sheet.x + east * 0.1 + south * aside,
        y: from - drop * fallen,
        z: sheet.z + south * 0.1 - east * aside,
        width: 0.13,
        height: Math.min(drop * fallen, 0.7),
        depth: 0.1,
        turn,
        colour: FOAM,
        flash: 0.15,
      });
    }
    // Spray where it meets the floor.
    for (let index = 0; falls === 1 && index < 12; index += 1) {
      const age = (hash(index, 501) + t * 0.8) % 1;
      const way = hash(index, 502) * Math.PI * 2;
      const size = 0.26 * (1 - age);
      boxes.add({
        x: mouth.x + east * 0.95 + Math.sin(way) * age * 1.1,
        y: growth.vessel.floor + 0.05 + age * 0.4,
        z: mouth.z + south * 0.95 + Math.cos(way) * age * 1.1,
        width: size,
        height: size,
        depth: size,
        turn: way,
        colour: FOAM,
        flash: 0.2,
      });
    }
  }
}
