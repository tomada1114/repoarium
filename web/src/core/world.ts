import type { Island } from "./island.js";
import { clamp01, hash, lerp, overshoot, pulse, smooth } from "./maths.js";

/** Work on some files that ends in a commit. */
export interface Commit {
  /** When the work starts showing. */
  readonly start: number;
  /** When it is committed. */
  readonly at: number;
  readonly island: number;
  readonly slots: readonly number[];
  /** Whether light then runs to the core. */
  readonly push: boolean;
}

export interface Overcharge {
  readonly island: number;
  readonly district: number;
  readonly start: number;
  readonly peak: number;
  readonly settle: number;
  /** The places affected; the whole district without them. */
  readonly slots?: readonly number[];
}

export type Act = "rest" | "focus" | "stand" | "read" | "write" | "execute" | "search";

/** From `at` on, the navigator does this, at this slot. */
export interface Cue {
  readonly at: number;
  readonly act: Act;
  readonly slot: number;
}

export interface Navigator {
  readonly island: number;
  readonly look: number;
  /** A sub-agent is a half-size copy. */
  readonly small: boolean;
  readonly enter: number;
  readonly leave: number;
  readonly cues: readonly Cue[];
}

export interface CameraKey {
  readonly at: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Half the visible height, in tiles. */
  readonly half: number;
  /** Degrees around the vertical axis. */
  readonly turn: number;
}

/** Everything that happens, written down in advance. */
export interface Script {
  readonly duration: number;
  readonly islands: readonly Island[];
  /** When each island is born. */
  readonly births: readonly number[];
  readonly commits: readonly Commit[];
  readonly overcharges: readonly Overcharge[];
  readonly navigators: readonly Navigator[];
  readonly camera: readonly CameraKey[];
  /** When the closing wave leaves the core; past `duration` for never. */
  readonly finale: number;
}

export interface SlotState {
  /** Share of the height drawn so far, from the ground up. */
  readonly reveal: number;
  /** 0 is a scaffold of light, 1 is crystal. */
  readonly solid: number;
  /** Share of the structure's full height. */
  readonly height: number;
  /** White light at the moment of crystallising. */
  readonly flash: number;
  /** A new scaffold around a structure that already stands. */
  readonly shell: number;
  /** Overcharge, 0 to 1. */
  readonly heat: number;
  /** The denser crystal left once an overcharge settles. */
  readonly dense: number;
}

/** Per island and slot, the commits that touch it, oldest first. */
export type TouchIndex = readonly (readonly (readonly Commit[])[])[];

export function indexTouches(script: Script): TouchIndex {
  return script.islands.map((island, islandIndex) =>
    island.slots.map((_, slotIndex) =>
      script.commits
        .filter((c) => c.island === islandIndex && c.slots.includes(slotIndex))
        .sort((a, b) => a.at - b.at),
    ),
  );
}

const HIDDEN: SlotState = {
  reveal: 0,
  solid: 0,
  height: 0,
  flash: 0,
  shell: 0,
  heat: 0,
  dense: 0,
};

/** Seconds a scaffold takes at most; its commit may never come. */
const SCAFFOLD = 21;

function scaffoldEnd({ start, at }: Commit, share: number): number {
  return lerp(start, Math.min(at, start + SCAFFOLD), share);
}

/** What stands on one slot at time `t`. */
export function slotState(
  touches: readonly Commit[],
  overcharge: Overcharge | undefined,
  t: number,
): SlotState {
  const first = touches[0];
  if (first === undefined || t < first.start) return HIDDEN;

  let growth = 0;
  let flash = 0;
  let shell = 0;
  for (const [index, touch] of touches.entries()) {
    if (index > 0 && t >= touch.start) {
      shell = Math.max(
        shell,
        t < touch.at ? smooth(touch.start, scaffoldEnd(touch, 0.7), t) : 0,
      );
    }
    if (t >= touch.at) {
      if (index > 0) growth += overshoot((t - touch.at) / 0.5);
      flash = Math.max(flash, pulse(t, touch.at, 0.22));
    }
  }

  let heat = 0;
  let dense = 0;
  if (overcharge !== undefined) {
    heat =
      t < overcharge.settle
        ? smooth(overcharge.start, overcharge.peak, t)
        : 1 - smooth(overcharge.settle, overcharge.settle + 0.35, t);
    dense = overshoot((t - overcharge.settle) / 0.8);
    flash = Math.max(flash, 1.4 * pulse(t, overcharge.settle, 0.3));
  }

  return {
    reveal: smooth(first.start, scaffoldEnd(first, 0.8), t),
    solid: smooth(first.at, first.at + 0.18, t),
    height: Math.min(1, 0.62 + 0.13 * growth),
    flash,
    shell,
    heat,
    dense: t < (overcharge?.settle ?? Infinity) ? 0 : dense,
  };
}

/** When each tile rises: with the island's share of files, or for its own slot. */
export function tileBirths(
  script: Script,
  touches: TouchIndex,
  index: number,
): number[] {
  const island = script.islands[index];
  const birth = script.births[index];
  if (island === undefined || birth === undefined) return [];
  const slotTouches = touches[index] ?? [];
  const firsts = slotTouches
    .map((list) => list[0]?.start)
    .filter((start): start is number => start !== undefined)
    .sort((a, b) => a - b);

  const births = island.tiles.map((tile) => {
    const early = 0.3;
    if (tile.order <= early) return birth + (tile.order / early) * 0.7;
    const share = (tile.order - early) / (1 - early);
    const file = firsts[Math.min(firsts.length - 1, Math.floor(share * firsts.length))];
    return Math.max(birth + 0.7, file ?? birth) + hash(tile.x, tile.z) * 0.3;
  });
  for (const [slotIndex, slot] of island.slots.entries()) {
    const start = slotTouches[slotIndex]?.[0]?.start;
    if (start === undefined) continue;
    births[slot.tile] = Math.min(births[slot.tile] ?? start, start - 0.45);
  }
  return births;
}

export type Condition = "active" | "focused" | "resting";

export interface NavigatorState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Direction faced, in radians. */
  readonly facing: number;
  readonly condition: Condition;
  readonly act: Act;
  /** 0 standing, 1 at full run. */
  readonly running: number;
  /** Seconds since the current act began. */
  readonly since: number;
  /** 0 gone, 1 fully there. */
  readonly presence: number;
}

function conditionOf(act: Act): Condition {
  if (act === "rest") return "resting";
  return act === "focus" ? "focused" : "active";
}

/** Beside the slot, on the side the camera sees first. */
function standingPoint(
  island: Island,
  slotIndex: number,
  look: number,
): readonly [number, number, number] {
  const slot = island.slots[slotIndex % Math.max(1, island.slots.length)];
  if (slot === undefined) return [0, 0, 0];
  const sides: readonly (readonly [number, number])[] =
    look % 2 === 0
      ? [
          [1, 0],
          [0, 1],
          [-1, 0],
          [0, -1],
        ]
      : [
          [0, 1],
          [1, 0],
          [0, -1],
          [-1, 0],
        ];
  for (const [dx, dz] of sides) {
    const tile = island.tiles.find((c) => c.x === slot.x + dx && c.z === slot.z + dz);
    if (tile !== undefined) return [tile.x, tile.top, tile.z];
  }
  return [slot.x, slot.top, slot.z];
}

const SPEED = 9;

/** Where a navigator is and what it is doing, in island coordinates. */
export function navigatorState(
  island: Island,
  navigator: Navigator,
  t: number,
): NavigatorState | undefined {
  if (t < navigator.enter || t > navigator.leave) return undefined;
  let index = -1;
  for (const [i, cue] of navigator.cues.entries()) if (t >= cue.at) index = i;
  const cue = navigator.cues[Math.max(0, index)];
  if (cue === undefined) return undefined;
  const previous = navigator.cues[Math.max(0, index - 1)] ?? cue;

  const [toX, toY, toZ] = standingPoint(island, cue.slot, navigator.look);
  const [fromX, fromY, fromZ] = standingPoint(island, previous.slot, navigator.look);
  const distance = Math.hypot(toX - fromX, toZ - fromZ);
  const next = navigator.cues[index + 1]?.at ?? Infinity;
  const travel = Math.min(distance / SPEED, (next - cue.at) * 0.8);
  const since = Math.max(0, t - cue.at);
  const progress = travel <= 0 ? 1 : clamp01(since / travel);
  const moving = progress < 1;

  // Long trips leap over what stands in between.
  const leap =
    distance > 2.5 ? Math.sin(progress * Math.PI) * (0.6 + distance * 0.16) : 0;
  const slot = island.slots[cue.slot % Math.max(1, island.slots.length)];
  const facing = moving
    ? Math.atan2(toX - fromX, toZ - fromZ)
    : slot === undefined
      ? 0
      : cue.act === "rest" || cue.act === "focus"
        ? Math.PI / 4
        : Math.atan2(slot.x - toX, slot.z - toZ);
  return {
    x: lerp(fromX, toX, progress),
    y: lerp(fromY, toY, progress) + leap,
    z: lerp(fromZ, toZ, progress),
    facing,
    condition: moving ? "active" : conditionOf(cue.act),
    act: moving ? "stand" : cue.act,
    running: moving ? 1 : 0,
    since: moving ? since : since - travel,
    presence:
      smooth(navigator.enter, navigator.enter + 0.5, t) *
      (1 - smooth(navigator.leave - 0.5, navigator.leave, t)),
  };
}

/** How awake an island is: 0 while everyone rests, 1 while anyone works. */
export function islandEnergy(script: Script, index: number, t: number): number {
  let energy = 0;
  for (const navigator of script.navigators) {
    if (navigator.island !== index || navigator.small) continue;
    let mine = 0;
    for (const [i, cue] of navigator.cues.entries()) {
      if (cue.at > t) break;
      const wasResting = navigator.cues[i - 1]?.act === "rest";
      if (cue.act === "rest") mine = i === 0 ? 0 : 1 - smooth(cue.at, cue.at + 3, t);
      else mine = wasResting ? smooth(cue.at, cue.at + 0.8, t) : 1;
    }
    energy = Math.max(energy, mine);
  }
  return energy;
}

export interface CameraState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly half: number;
  readonly turn: number;
}

export function cameraState(keys: readonly CameraKey[], t: number): CameraState {
  const first = keys[0];
  if (first === undefined) return { x: 0, y: 0, z: 0, half: 20, turn: 45 };
  let from = first;
  let to = first;
  for (const key of keys) {
    if (key.at <= t) from = key;
    to = key;
    if (key.at > t) break;
  }
  const amount = smooth(from.at, to.at, t);
  return {
    x: lerp(from.x, to.x, amount),
    y: lerp(from.y, to.y, amount),
    z: lerp(from.z, to.z, amount),
    half: from.half * (to.half / from.half) ** amount,
    turn: lerp(from.turn, to.turn, amount),
  };
}

/** Moments at which something visibly begins, ends or crystallises. */
export function changeTimes(script: Script): number[] {
  return [
    ...script.births,
    ...script.commits.flatMap((c) => [c.start, c.at]),
    ...script.overcharges.flatMap((o) => [o.start, o.peak, o.settle]),
    script.finale,
  ]
    .filter((t) => t >= 0 && t <= script.duration)
    .sort((a, b) => a - b);
}
