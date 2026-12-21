import type { NavigatorState } from "../core/world.js";
import { Surface, type Block } from "./blocks.js";
import type { Brushes } from "./structures.js";

/** Accent colours, one per session; none of them is an island's or overcharge's. */
const ACCENTS = [0xfff06a, 0x9d7bff, 0xffffff, 0x5ce1ff, 0xb8ff4d, 0x7fa8ff] as const;
const SKIN = 0xd3e2ff;
const SHADE = 0x5a6a96;

export function accentOf(look: number): number {
  return ACCENTS[look % ACCENTS.length] ?? ACCENTS[0];
}

/** A voxel figure two heads tall. Its head and colour stay with the session. */
export function drawNavigator(
  brushes: Brushes,
  at: { readonly x: number; readonly y: number; readonly z: number },
  state: NavigatorState,
  look: number,
  scale: number,
  t: number,
): void {
  const accent = accentOf(look);
  const resting = state.condition === "resting";
  const focused = state.condition === "focused";
  const working = !resting && !focused && state.running === 0;
  const stride = state.running * Math.sin(state.since * 22);
  const breath = 0.5 + 0.5 * Math.sin(t * (focused ? 2.2 : 3.4));
  const bob =
    state.running * Math.abs(stride) * 0.1 +
    (working ? Math.abs(Math.sin(state.since * 7)) * 0.07 : 0) +
    (focused ? 0.16 + breath * 0.1 : 0);
  const size = scale * state.presence;
  const sin = Math.sin(state.facing);
  const cos = Math.cos(state.facing);
  const lit = resting ? 0 : focused ? 0.25 + breath * 0.6 : 0.8;
  const dim = resting ? 0.42 : 1;

  const part = (
    side: number,
    up: number,
    front: number,
    width: number,
    height: number,
    depth: number,
    colour: number,
    glow = 0,
    brush: (block: Block) => void = brushes.box,
  ): void => {
    brush({
      x: at.x + (side * cos + front * sin) * size,
      y: at.y + (up + bob) * size,
      z: at.z + (front * cos - side * sin) * size,
      width: width * size,
      height: height * size,
      depth: depth * size,
      turn: state.facing,
      colour,
      glow,
      surface: Surface.matte,
      flash: (1 - state.presence) * 0.9,
    });
  };

  const skin = mixDim(SKIN, dim);
  const shade = mixDim(SHADE, dim);
  const trim = mixDim(accent, resting ? 0.35 : 1);
  const low = resting ? -0.22 : 0;

  if (resting) {
    part(-0.13, 0, 0.24, 0.18, 0.16, 0.42, shade);
    part(0.13, 0, 0.24, 0.18, 0.16, 0.42, shade);
  } else {
    part(-0.13, Math.max(0, stride) * 0.12, stride * 0.2, 0.18, 0.3, 0.22, shade);
    part(0.13, Math.max(0, -stride) * 0.12, -stride * 0.2, 0.18, 0.3, 0.22, shade);
  }
  part(0, 0.28 + low, 0, 0.5, 0.44, 0.36, skin);
  part(0, 0.42 + low, 0.19, 0.18, 0.16, 0.04, trim, lit);
  part(0, 0.36 + low, -0.24, 0.32, 0.32, 0.14, trim, lit * 0.25);

  const reach = working ? 0.22 + 0.08 * Math.sin(state.since * 14) : 0;
  const lift = working ? 0.14 : 0;
  part(-0.33, 0.36 + low + lift, reach - stride * 0.16, 0.15, 0.32, 0.18, skin);
  part(0.33, 0.36 + low + lift, reach * 0.8 + stride * 0.16, 0.15, 0.32, 0.18, skin);

  const nod = resting ? 0.08 : 0;
  part(0, 0.74 + low, nod, 0.84, 0.66, 0.7, skin);
  part(0, 0.92 + low, nod + 0.35, 0.6, 0.22, 0.05, mixDim(0x0a1230, 1));
  if (!resting) {
    part(-0.15, 0.96 + low, nod + 0.38, 0.12, 0.15, 0.03, trim, lit);
    part(0.15, 0.96 + low, nod + 0.38, 0.12, 0.15, 0.03, trim, lit);
  }
  drawCrest(part, look, 1.4 + low, trim, lit * 0.3);

  if (state.act === "search" && working) {
    const raised = Math.min(1, state.since * 2.5);
    part(0, 1.4, 0, 0.07, 0.9 * raised, 0.07, trim, 0.6);
    part(0, 1.4 + 0.9 * raised, 0, 0.3, 0.3, 0.3, trim, 0.8 + breath, brushes.gem);
  }
}

type Part = (
  side: number,
  up: number,
  front: number,
  width: number,
  height: number,
  depth: number,
  colour: number,
  glow?: number,
) => void;

function drawCrest(
  part: Part,
  look: number,
  top: number,
  colour: number,
  glow: number,
): void {
  switch (look % 6) {
    case 0:
      part(-0.28, top, 0, 0.16, 0.34, 0.16, colour, glow);
      part(0.28, top, 0, 0.16, 0.34, 0.16, colour, glow);
      return;
    case 1:
      part(0, top, -0.08, 0.14, 0.3, 0.66, colour, glow);
      return;
    case 2:
      part(-0.48, top - 0.52, 0, 0.14, 0.36, 0.36, colour, glow);
      part(0.48, top - 0.52, 0, 0.14, 0.36, 0.36, colour, glow);
      return;
    case 3:
      part(0, top, 0, 0.92, 0.12, 0.8, colour, glow);
      part(0, top + 0.12, -0.1, 0.5, 0.18, 0.44, colour, glow);
      return;
    case 4:
      part(-0.46, top - 0.12, 0, 0.18, 0.44, 0.18, colour, glow);
      part(0.46, top - 0.12, 0, 0.18, 0.44, 0.18, colour, glow);
      part(0, top, 0.2, 0.16, 0.16, 0.16, colour, glow);
      return;
    default:
      part(0, top, 0, 0.12, 0.3, 0.12, colour, glow);
      part(0, top + 0.3, 0, 0.26, 0.2, 0.26, colour, glow);
  }
}

export function mixDim(colour: number, amount: number): number {
  const channel = (shift: number): number =>
    Math.round(((colour >> shift) & 0xff) * amount) << shift;
  return channel(16) | channel(8) | channel(0);
}
