import type { Island, Slot } from "../core/island.js";
import { KIND_COLOURS } from "../core/island.js";
import { hash } from "../core/maths.js";
import type { SlotState } from "../core/world.js";
import type { Block } from "./blocks.js";

/** Where each shape of block goes. */
export interface Brushes {
  readonly box: (block: Block) => void;
  readonly gem: (block: Block) => void;
  readonly prism: (block: Block) => void;
}

const WHITE_HOT = 0xffc78a;

/** Skylines rise towards the middle, with a few landmarks. */
function stature(slot: Slot): number {
  const central = Math.max(0, 1 - Math.hypot(slot.x, slot.z) / 7.5);
  const landmark = hash(slot.seed, 77) > 0.86 ? 0.55 : 0;
  return 0.35 + central * 0.75 + hash(slot.seed, 78) * 0.45 + landmark;
}

type Style = Pick<
  Block,
  "colour" | "solid" | "flash" | "heat" | "seed" | "reveal" | "glow"
>;

/** Draws what stands on a slot. A share of the structure is a share of its parts. */
export function drawStructure(
  brushes: Brushes,
  island: Island,
  slot: Slot,
  state: SlotState,
  lit: number,
): void {
  if (state.reveal <= 0) return;
  const x = island.x + slot.x;
  const z = island.z + slot.z;
  const y = island.y + slot.top;
  const colour = KIND_COLOURS[island.kind];

  if (state.dense > 0) {
    drawDense(brushes, x, y, z, slot.seed, colour, state);
    return;
  }
  const style: Style = {
    colour,
    solid: state.solid,
    flash: state.flash * 0.4,
    heat: state.heat,
    seed: slot.seed,
    glow: 0.36 * lit + state.flash * 0.45 + state.shell * 0.12,
  };
  const swell = 1 + state.heat * 0.18;
  draw(brushes, island, slot, x, y, z, state.height * swell, state.reveal, style);

  if (state.shell > 0) {
    // New work wraps what already stands in a taller scaffold.
    brushes.box({
      ...style,
      x,
      y,
      z,
      width: 1.02,
      depth: 1.02,
      height: 2.5 * state.height + 0.35,
      solid: 0,
      flash: 0,
      reveal: state.shell,
      heat: state.heat,
    });
  }
}

function draw(
  brushes: Brushes,
  island: Island,
  slot: Slot,
  x: number,
  y: number,
  z: number,
  height: number,
  reveal: number,
  style: Style,
): void {
  switch (island.kind) {
    case "circuit-city":
      drawCity(brushes, slot, x, y, z, height, reveal, style);
      return;
    case "data-forest":
      drawTree(brushes, slot, x, y, z, height, reveal, style);
      return;
    case "foundry":
      drawFurnace(brushes, slot, x, y, z, height, reveal, style);
      return;
  }
}

/** Share of one part shown while the whole is revealed from the ground up. */
function partReveal(reveal: number, from: number, to: number): number {
  return Math.min(1, Math.max(0, (reveal - from) / (to - from)));
}

/** Thin plates stacked with gaps between them, right angles only. */
function drawCity(
  brushes: Brushes,
  slot: Slot,
  x: number,
  y: number,
  z: number,
  height: number,
  reveal: number,
  style: Style,
): void {
  const seed = slot.seed;
  const plates = 1 + Math.round(stature(slot) ** 1.5 * 11);
  const long = hash(seed, 1) > 0.6;
  const shown = Math.max(2, Math.round(plates * height));
  for (let index = 0; index < shown; index += 1) {
    const step = index < plates * 0.55 ? 1 : 0.68;
    brushes.box({
      ...style,
      x,
      y: y + index * 0.3,
      z,
      width: (long ? 1.55 : 1.12) * step,
      depth: 1.12 * step,
      height: 0.19,
      reveal: partReveal(reveal, index / shown, (index + 1) / shown),
      glow: (style.glow ?? 0) * (index === shown - 1 ? 1.5 : 0.8),
    });
  }
  if (hash(seed, 2) > 0.5) {
    brushes.box({
      ...style,
      x: x + 0.2,
      y: y + shown * 0.3,
      z: z - 0.2,
      width: 0.09,
      depth: 0.09,
      height: 0.75 * height,
      glow: (style.glow ?? 0) + 0.6,
      reveal: partReveal(reveal, 0.85, 1),
    });
  }
}

/** A pillar of light that branches at right angles and ends in buds. */
function drawTree(
  brushes: Brushes,
  slot: Slot,
  x: number,
  y: number,
  z: number,
  height: number,
  reveal: number,
  style: Style,
): void {
  const seed = slot.seed;
  const tall = (1 + stature(slot) * 2) * height;
  const bright = (style.glow ?? 0) + 0.15;
  brushes.box({
    ...style,
    x,
    y,
    z,
    width: 0.17,
    depth: 0.17,
    height: tall,
    glow: bright,
    reveal: partReveal(reveal, 0, 0.7),
  });
  const branches = 3 + Math.floor(hash(seed, 1) * 3);
  const crown = partReveal(reveal, 0.45, 1);
  if (crown <= 0) return;
  for (let index = 0; index < branches; index += 1) {
    const turn = ((index + Math.floor(hash(seed, 2) * 4)) * Math.PI) / 2;
    const reach = (0.34 + hash(seed, 10 + index) * 0.32) * crown;
    const from = tall * (0.42 + (0.4 * index) / branches);
    const dx = Math.sin(turn);
    const dz = Math.cos(turn);
    const up = 0.25 + hash(seed, 20 + index) * 0.5;
    brushes.box({
      ...style,
      x: x + (dx * reach) / 2,
      y: y + from,
      z: z + (dz * reach) / 2,
      width: 0.1 + Math.abs(dx) * reach,
      depth: 0.1 + Math.abs(dz) * reach,
      height: 0.1,
      glow: bright,
    });
    brushes.box({
      ...style,
      x: x + dx * reach,
      y: y + from,
      z: z + dz * reach,
      width: 0.1,
      depth: 0.1,
      height: up * crown,
      glow: bright,
    });
    brushes.gem({
      ...style,
      x: x + dx * reach,
      y: y + from + up * crown - 0.04,
      z: z + dz * reach,
      width: 0.42 * crown,
      depth: 0.42 * crown,
      height: 0.52 * crown,
      glow: bright,
    });
  }
  brushes.gem({
    ...style,
    x,
    y: y + tall - 0.1,
    z,
    width: 0.62 * crown,
    depth: 0.62 * crown,
    height: 0.86 * crown,
    glow: bright,
  });
}

/** Squat six-sided furnaces with a glowing mouth, and leaning basalt. */
function drawFurnace(
  brushes: Brushes,
  slot: Slot,
  x: number,
  y: number,
  z: number,
  height: number,
  reveal: number,
  style: Style,
): void {
  const seed = slot.seed;
  const wide = 0.95 + hash(seed) * 0.45;
  const tall = (0.35 + stature(slot) * 1.15) * height;
  brushes.prism({
    ...style,
    x,
    y,
    z,
    width: wide,
    depth: wide,
    height: tall,
    reveal: partReveal(reveal, 0, 0.7),
    glow: (style.glow ?? 0) * 0.7,
  });
  brushes.prism({
    ...style,
    x,
    y: y + tall,
    z,
    width: wide * 0.62,
    depth: wide * 0.62,
    height: 0.16,
    colour: (style.solid ?? 1) > 0.5 ? WHITE_HOT : style.colour,
    glow: 0.15 + (style.glow ?? 0) * 1.7,
    reveal: partReveal(reveal, 0.65, 0.8),
  });
  const shards = 2 + Math.floor(hash(seed, 2) * 2);
  for (let index = 0; index < shards; index += 1) {
    const turn = hash(seed, 30 + index) * 6.28;
    brushes.prism({
      ...style,
      x: x + Math.sin(turn) * wide * 0.55,
      y: y - 0.1,
      z: z + Math.cos(turn) * wide * 0.55,
      width: 0.34,
      depth: 0.34,
      height: (0.5 + hash(seed, 40 + index) * 1.1) * height,
      turn,
      lean: 0.22,
      glow: (style.glow ?? 0) * 0.9,
      reveal: partReveal(reveal, 0.4, 1),
    });
  }
}

/** What an overcharge leaves behind: fewer, larger, purer crystals. */
function drawDense(
  brushes: Brushes,
  x: number,
  y: number,
  z: number,
  seed: number,
  colour: number,
  state: SlotState,
): void {
  const grown = state.dense;
  const heat = state.heat;
  brushes.gem({
    x,
    y: y - 0.25,
    z,
    width: 0.95 * grown,
    depth: 0.95 * grown,
    height: (2.5 + hash(seed) * 1.1) * grown,
    colour,
    glow: 0.6 + state.shell * 0.2,
    flash: state.flash * 0.5,
    heat,
    seed,
  });
  for (let index = 0; index < 4; index += 1) {
    const turn = (index + hash(seed, index)) * 1.57;
    brushes.gem({
      x: x + Math.sin(turn) * 0.5,
      y: y - 0.2,
      z: z + Math.cos(turn) * 0.5,
      width: 0.44 * grown,
      depth: 0.44 * grown,
      height: (0.9 + hash(seed, 5 + index) * 0.9) * grown,
      turn,
      lean: -0.2,
      colour,
      glow: 0.5,
      flash: state.flash * 0.5,
      heat,
      seed,
    });
  }
}
