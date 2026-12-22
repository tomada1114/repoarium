import {
  BoxGeometry,
  HalfFloatType,
  NeutralToneMapping,
  OctahedronGeometry,
  OrthographicCamera,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

import { colourOf, type Palette } from "../core/colours.js";
import {
  breaksAt,
  countAt,
  fallingAt,
  groundAt,
  landingsAt,
  lightsAt,
  PITCH,
  plotState,
  SEALED,
  type Break,
  type CameraState,
  type Growth,
  type Landing,
  type Step,
} from "../core/growth.js";
import { archAt, type Bridge } from "../core/bridges.js";
import type { Plot } from "../core/island.js";
import { hash, lerp, overshoot, pulse, smooth } from "../core/maths.js";
import type { Occasion } from "../core/occasion.js";
import { BlockBatch } from "./blocks.js";
import { Backdrop, SCENES } from "./light.js";
import { VesselView } from "./vessel.js";
import { drawLedges, drawTops, drawWater, ROCK, SNOW } from "./land.js";
import { drawWeather, GROUNDS, SOILS } from "./weather.js";

const WAVE_SPEED = 12;
const SLAB = 0.36;
const GAP = 0.05;
/** Landings that move the ground at one time; more would only blur. */
const FELT = 14;
const WARM = 0xffc873;
const SPAN = 0xa8e4ff;
const LAMP = 0xff9a28;

/** Draws any moment of a history. Holds no state that depends on the last frame. */
export class Stage {
  readonly canvas: HTMLCanvasElement;
  palette: Palette = "languages";
  occasion: Occasion = { daytime: "night", season: "winter" };
  private readonly renderer: WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, 400);
  private readonly boxes = new BlockBatch(new BoxGeometry(1, 1, 1), 30_000);
  private readonly gems = new BlockBatch(new OctahedronGeometry(0.5, 0), 64);
  private readonly backdrop = new Backdrop();
  private readonly vessel = new VesselView();
  private width = 1;
  private height = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    this.renderer.toneMapping = NeutralToneMapping;
    this.scene.add(
      this.backdrop.mesh,
      this.vessel.group,
      this.boxes.mesh,
      this.gems.mesh,
    );
    this.composer = new EffectComposer(
      this.renderer,
      new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }),
    );
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new Vector2(1, 1), 0.18, 0.4, 0.85));
    this.composer.addPass(new OutputPass());
  }

  /** Gives the graphics memory back; the stage cannot draw afterwards. */
  dispose(): void {
    this.vessel.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
  }

  /** Where the ground lies under a point of the canvas, in plots. */
  groundAt(x: number, y: number): { readonly x: number; readonly z: number } {
    const at = new Vector3((x / this.width) * 2 - 1, 1 - (y / this.height) * 2, -1);
    at.unproject(this.camera);
    const along = this.camera.getWorldDirection(new Vector3());
    at.addScaledVector(along, -at.y / along.y);
    return { x: at.x, z: at.z };
  }

  /**
   * @param growth - The history, or nothing for an empty sky.
   * @param t - Seconds into the film.
   * @param view - Where to look from.
   */
  render(growth: Growth | undefined, t: number, view: CameraState): void {
    this.aim(view);
    const scene = SCENES[this.occasion.daytime];
    this.backdrop.set(scene);
    const lit = growth === undefined ? 0 : lightsAt(growth, t);
    // It gets a little darker as the windows light up, whatever the hour.
    const dusk = 1 - 0.22 * lit;
    const tint = [
      scene.tint[0] * dusk,
      scene.tint[1] * dusk,
      scene.tint[2] * dusk,
    ] as const;
    this.boxes.begin({ tint, lit });
    this.gems.begin({ tint, lit: 0 });
    this.vessel.group.visible = growth !== undefined;
    if (growth !== undefined) {
      const turn = (view.turn * Math.PI) / 180;
      this.vessel.update(growth, t, turn, scene, SOILS[this.occasion.season]);
      this.setWave(growth, t);
      this.drawIsland(growth, t);
      for (const bridge of growth.bridges) this.drawBridge(growth, bridge, t);
      const base = GROUNDS[this.occasion.season];
      drawLedges(this.boxes, growth, t, base);
      drawTops(this.boxes, growth, t);
      // Water comes with the lines removed.
      const flow = countAt(growth, t).removed / Math.max(1, growth.removed);
      drawWater(this.boxes, growth, t, flow, base);
      drawWeather(this.boxes, growth, t, this.occasion);
    }
    this.boxes.end();
    this.gems.end();
    this.composer.render();
  }

  private aim(view: CameraState): void {
    const turn = (view.turn * Math.PI) / 180;
    const aspect = this.width / this.height;
    // Framed for a square: a narrow window keeps the width, a wide one the height.
    const half = view.half * Math.max(1 / aspect, 1);
    this.camera.top = half;
    this.camera.bottom = -half;
    this.camera.left = -half * aspect;
    this.camera.right = half * aspect;
    this.camera.position.set(
      view.x + Math.sin(turn) * Math.cos(PITCH) * 150,
      view.y + Math.sin(PITCH) * 150,
      view.z + Math.cos(turn) * Math.cos(PITCH) * 150,
    );
    this.camera.lookAt(view.x, view.y, view.z);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  /** Light on a plot from the waves that highlights and the ending send out. */
  private waveAt(growth: Growth, distance: number, t: number): number {
    let light = 0;
    for (const { at, strength } of growth.peaks) {
      const age = t - at;
      if (age < 0 || age > 1.6) continue;
      const gap = distance - age * WAVE_SPEED;
      light += Math.exp(-gap * gap * 0.5) * strength * (1 - age / 1.6);
    }
    const age = t - growth.grownAt - SEALED;
    const gap = distance - age * WAVE_SPEED;
    return light + (age < 0 ? 0 : Math.exp(-gap * gap * 0.25));
  }

  private setWave(growth: Growth, t: number): void {
    const sealedAt = growth.grownAt + SEALED;
    const last = growth.peaks.findLast(({ at }) => at <= t);
    const at = t >= sealedAt ? sealedAt : last?.at;
    const strength = t >= sealedAt ? 1 : (last?.strength ?? 0);
    this.vessel.setWave(at === undefined ? -1 : (t - at) * WAVE_SPEED, strength);
  }

  private drawIsland(growth: Growth, t: number): void {
    const { week, grownAt } = growth;
    const grown = smooth(0, grownAt, t);
    const landings = landingsAt(growth, t);
    const felt = landings.toSorted((a, b) => b.strength - a.strength).slice(0, FELT);
    for (const landing of felt) this.drawPuff(landing, t);
    const ground = GROUNDS[this.occasion.season];
    // The rest of the island steps back while this week is shown.
    const spot =
      week === undefined
        ? 0
        : smooth(week.from - 0.4, week.from, t) *
          (1 - smooth(grownAt + 0.4, grownAt + 1.2, t));
    for (const [index, plot] of growth.island.plots.entries()) {
      const steps = growth.steps[index] ?? [];
      const state = plotState(steps, t);
      if (state.ground <= 0) continue;
      const wave = this.waveAt(growth, Math.hypot(plot.x, plot.z), t);
      const depth = plot.depth * lerp(0.3, 1, grown);
      const land = groundAt(growth, plot, t);
      const sunk = (1 - state.ground) * 4 + dipAt(plot, felt, t);
      const isFresh = growth.fresh.has(index);
      const dim = isFresh ? 1 : 1 - 0.55 * spot;
      this.boxes.add({
        x: plot.x,
        y: -depth - sunk,
        z: plot.z,
        width: 1,
        depth: 1,
        height: depth + land,
        colour: landColour(growth, plot, ground),
        shade: (0.8 + 0.3 * hash(plot.seed, 3)) * dim,
        glow: wave * 0.35,
      });
      const colour = colourOf(this.palette, plot.language, plot.seed);
      const recent = isFresh ? this.drawFresh(growth, plot, land + state.height, t) : 0;
      const light = state.light + wave * 0.35 + recent;
      this.drawColumn(plot, steps, state.height, land - sunk, colour, light, dim);

      const falling = fallingAt(steps, t);
      if (falling !== undefined) {
        const width = widthOf(plot);
        const cos = Math.cos(falling.turn) * falling.out;
        const sin = Math.sin(falling.turn) * falling.out;
        this.boxes.add({
          x: plot.x * cos + plot.z * sin,
          y: land + state.height + falling.above,
          z: plot.z * cos - plot.x * sin,
          turn: falling.turn,
          width,
          depth: width,
          height: falling.tall,
          colour,
          glow: 0.25,
        });
      }
      for (const piece of breaksAt(steps, t)) {
        this.drawBreak(plot, piece, land, state.height, colour);
      }
      if (growth.crowned.has(index)) {
        const size = Math.max(0.62, growth.island.radius * 0.095);
        this.drawCrown(plot, land + state.height, colour, t - growth.grownAt, size);
      }
    }
  }

  /** Slabs stacked with a gap between them; a tall column steps in towards the top. */
  private drawColumn(
    plot: Plot,
    steps: readonly Step[],
    height: number,
    base: number,
    colour: number,
    light: number,
    dim: number,
  ): void {
    const full = steps.at(-1)?.to ?? 0;
    const floors = Math.max(1, Math.ceil((full - 0.02) / SLAB));
    const { role, functions, seed } = plot;
    const stepIn =
      role === "code" && full > 1.5 ? full * lerp(0.5, 0.8, hash(seed, 8)) : Infinity;
    for (let floor = 0; floor * SLAB < height - 0.02; floor += 1) {
      const y = floor * SLAB;
      const isTop = y + SLAB >= height;
      const width = widthOf(plot) * (y > stepIn ? 0.7 : 1);
      // Dealt out so that all floors together have as many windows as functions.
      const windows =
        Math.floor(((floor + 1) * functions) / floors) -
        Math.floor((floor * functions) / floors);
      let shade = 0.86 + 0.22 * hash(seed, floor + 20);
      // The bands of a lighthouse.
      if (role === "test") shade = floor % 2 === 0 ? 0.72 : 1.45;
      this.boxes.add({
        x: plot.x,
        y: base + y,
        z: plot.z,
        width,
        depth: role === "docs" ? width * 0.8 : width,
        height: Math.min(SLAB - (role === "settings" ? 0.01 : GAP), height - y),
        // Books that somebody has piled up by hand.
        turn: role === "docs" ? (hash(seed, floor + 60) - 0.5) * 0.5 : 0,
        colour,
        shade: shade * dim,
        windows: Math.min(8, Math.max(0, windows)),
        pattern: hash(seed, floor + 90),
        glow: light * (isTop ? 0.8 : 0.22),
        flash: isTop ? light * 0.3 : 0,
      });
    }
    this.drawRoof(plot, base + height, height / Math.max(full, 0.01), colour, dim);
  }

  /** A lamp room on tests, a mast on settings. */
  private drawRoof(
    { x, z, role, seed }: Plot,
    y: number,
    grown: number,
    colour: number,
    dim: number,
  ): void {
    const size = smooth(0.4, 0.9, grown);
    if (size === 0) return;
    const part = (
      width: number,
      height: number,
      up: number,
      look: { colour: number; shade?: number; flash?: number },
    ): void => {
      this.boxes.add({
        x,
        y: y + up * size,
        z,
        width: width * size,
        depth: width * size,
        height: height * size,
        ...look,
        shade: (look.shade ?? 1) * dim,
      });
    };
    if (role === "test") {
      part(0.82, 0.08, 0, { colour, shade: 0.7 });
      part(0.34, 0.3, 0.08, { colour: LAMP, flash: 0.45 });
      part(0.56, 0.1, 0.38, { colour, shade: 0.7 });
    } else if (role === "settings") {
      const tall = lerp(0.55, 0.9, hash(seed, 12));
      part(0.07, tall, 0, { colour, shade: 1.3 });
      part(0.34, 0.05, tall * 0.62, { colour, shade: 1.3 });
      part(0.13, 0.13, tall, { colour: 0xff9a6a, flash: 0.3 });
    }
  }

  /** An arc of light from roof to roof, laid from one end to the other. */
  private drawBridge(growth: Growth, bridge: Bridge, t: number): void {
    const { plots } = growth.island;
    const [start, end] = [plots[bridge.from], plots[bridge.to]];
    const built = smooth(bridge.at, bridge.at + 0.7, t);
    if (start === undefined || end === undefined || built === 0) return;
    const from =
      groundAt(growth, start, t) + plotState(growth.steps[bridge.from] ?? [], t).height;
    const to =
      groundAt(growth, end, t) + plotState(growth.steps[bridge.to] ?? [], t).height;
    const length = Math.hypot(end.x - start.x, end.z - start.z);
    const turn = Math.atan2(end.x - start.x, end.z - start.z);
    const count = Math.ceil((length + bridge.lift) * 4);
    const size = Math.max(0.15, growth.island.radius * 0.016);
    for (let index = 0; index <= count * built; index += 1) {
      const along = index / count;
      const y = archAt(from, to, bridge.lift, along);
      // Where it is steep, a piece reaches up to the next one.
      const next = archAt(from, to, bridge.lift, Math.min(1, along + 1 / count));
      const isHead = built < 1 && index + 1 > count * built;
      this.boxes.add({
        x: lerp(start.x, end.x, along),
        y: Math.min(y, next),
        z: lerp(start.z, end.z, along),
        width: size,
        height: size * 0.7 + Math.abs(next - y),
        depth: size * 1.7,
        turn,
        colour: SPAN,
        flash: isHead ? 0.9 : 0.35,
      });
    }
  }

  /** Removed work comes off in pieces, circles, and flows back into its column. */
  private drawBreak(
    plot: Plot,
    piece: Break,
    land: number,
    height: number,
    colour: number,
  ): void {
    const { progress, size } = piece;
    const count = 3 + Math.round(size * 9);
    const away = Math.sin(Math.PI * Math.min(1, progress ** 0.8));
    for (let index = 0; index < count; index += 1) {
      const seed = plot.seed + index * 17;
      const turn = hash(seed, 1) * 6.28 + progress * 2.4;
      const out = away * (0.7 + (0.6 + hash(seed, 2)) * size * 2.2);
      const side = lerp(0.12, 0.3, hash(seed, 4)) * lerp(0.7, 1, size);
      this.boxes.add({
        x: plot.x + Math.sin(turn) * out,
        y:
          land +
          height * (0.35 + 0.6 * hash(seed, 3)) +
          away * (0.6 + size * 3 * hash(seed, 5)),
        z: plot.z + Math.cos(turn) * out,
        width: side,
        height: side,
        depth: side,
        turn: turn * 2,
        colour,
        glow: 0.2 + 0.5 * progress,
        flash: 0.1 + 0.25 * progress,
      });
    }
  }

  private drawCrown(
    plot: Plot,
    height: number,
    colour: number,
    age: number,
    full: number,
  ): void {
    const size = full * overshoot((age - 0.3) / 0.6);
    if (age <= 0.3) return;
    this.gems.add({
      x: plot.x,
      y: height + 0.22,
      z: plot.z,
      width: size,
      height: size * 1.6,
      depth: size,
      colour,
      shade: 1.2,
      glow: 0.4,
      flash: 0.25 + 0.5 * pulse(age, 0.3, 0.35),
    });
  }

  /** A little dust where a block has come down. */
  private drawPuff({ at, x, y, z, strength }: Landing, t: number): void {
    const age = (t - at) / 0.5;
    const out = 0.45 + (1 - (1 - age) ** 3) * (0.5 + 0.7 * strength);
    for (let index = 0; index < 7; index += 1) {
      const turn = (index / 7) * Math.PI * 2 + x * 7 + z;
      const size = lerp(0.08, 0.17, hash(index, 9)) * (1 - age) * (0.6 + strength);
      this.boxes.add({
        x: x + Math.sin(turn) * out,
        y: y + 0.05 + age * 0.35 * hash(index, 10),
        z: z + Math.cos(turn) * out,
        width: size,
        height: size,
        depth: size,
        turn,
        colour: 0xd9dfec,
        flash: 0.15,
      });
    }
  }

  /** Marks a place that grew this week, and returns the light on its column. */
  private drawFresh(growth: Growth, plot: Plot, height: number, t: number): number {
    const from = growth.week?.from ?? Infinity;
    const shown = smooth(from - 0.1, from + 0.5, t);
    if (shown === 0) return 0;
    for (let index = 0; index < 3; index += 1) {
      const rise = (hash(plot.seed, index + 30) + (t - from + 1) * 0.45) % 1;
      const size = 0.13 * shown * Math.sin(Math.PI * rise);
      this.boxes.add({
        x: plot.x + (hash(plot.seed, index + 40) - 0.5) * 0.8,
        y: height + rise * 2.4,
        z: plot.z + (hash(plot.seed, index + 50) - 0.5) * 0.8,
        width: size,
        height: size,
        depth: size,
        colour: WARM,
        flash: 0.7,
      });
    }
    return 0.35 * shown;
  }
}

/** How far the ground gives way under a landing, and in the ripple around it. */
function dipAt({ x, z }: Plot, landings: readonly Landing[], t: number): number {
  let dip = 0;
  for (const landing of landings) {
    const age = t - landing.at;
    const gap = Math.hypot(x - landing.x, z - landing.z) - age * 7;
    dip += Math.exp(-gap * gap * 1.4) * landing.strength * 0.24 * (1 - age / 0.5);
  }
  return Math.min(0.5, dip);
}

function landColour(growth: Growth, { ground, summit }: Plot, soil: number): number {
  const { traits, radius } = growth.island;
  if (summit < 0) return soil;
  if (traits.rhythm === "burst") return ground > radius * 0.12 ? ROCK : soil;
  return ground > radius * 0.3 ? SNOW : soil;
}

const WIDTHS = { code: 0.83, test: 0.58, docs: 0.86, settings: 0.88 } as const;

function widthOf({ role, seed }: Plot): number {
  return WIDTHS[role] + 0.16 * (hash(seed, 6) - 0.5) * (role === "code" ? 1 : 0.4);
}
