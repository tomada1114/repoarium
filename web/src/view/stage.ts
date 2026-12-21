import {
  BoxGeometry,
  CylinderGeometry,
  HalfFloatType,
  IcosahedronGeometry,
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

import { KIND_COLOURS, type Island } from "../core/island.js";
import { clamp01, hash, lerp, overshoot, pulse, smooth } from "../core/maths.js";
import {
  indexTouches,
  islandEnergy,
  navigatorState,
  slotState,
  tileBirths,
  type CameraState,
  type Commit,
  type Script,
  type TouchIndex,
} from "../core/world.js";
import { BlockBatch, Surface } from "./blocks.js";
import { Beams, createBackdrop, createFloor, Sparks } from "./light.js";
import { accentOf, drawNavigator, mixDim } from "./navigator.js";
import { drawStructure, type Brushes } from "./structures.js";

const PITCH = (33 * Math.PI) / 180;
const CORE = { x: 0, y: 3, z: 0 } as const;
const CORE_COLOUR = 0x9fc4ff;
const WAVE_SPEED = 13;

function surfaceOf({ kind }: Island, energy: number): number {
  if (kind === "circuit-city") return Surface.city;
  if (kind === "data-forest") return Surface.forest;
  return kind === "foundry" ? Surface.lava - 0.4 * (1 - energy) : Surface.crystal;
}

/** Draws any moment of a script. Holds no state that depends on the last frame. */
export class Stage {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, 400);
  private readonly boxes = new BlockBatch(new BoxGeometry(1, 1, 1), 40_000);
  private readonly gems = new BlockBatch(new OctahedronGeometry(0.5, 0), 8000);
  private readonly prisms = new BlockBatch(
    new CylinderGeometry(0.42, 0.5, 1, 6, 1),
    6000,
  );
  private readonly actorBoxes = new BlockBatch(new BoxGeometry(1, 1, 1), 2000, 0.2);
  private readonly actorGems = new BlockBatch(new OctahedronGeometry(0.5, 0), 100, 0.2);
  private readonly cores = new BlockBatch(new IcosahedronGeometry(0.5, 0), 4);
  private readonly beams = new Beams();
  private readonly sparks = new Sparks();
  private readonly floor = createFloor();
  private readonly brushes: Brushes = {
    box: (block) => {
      this.boxes.add(block);
    },
    gem: (block) => {
      this.gems.add(block);
    },
    prism: (block) => {
      this.prisms.add(block);
    },
  };
  private readonly actorBrushes: Brushes = {
    box: (block) => {
      this.actorBoxes.add(block);
    },
    gem: (block) => {
      this.actorGems.add(block);
    },
    prism: (block) => {
      this.prisms.add(block);
    },
  };
  private readonly batches = [
    this.boxes,
    this.gems,
    this.prisms,
    this.cores,
    this.actorBoxes,
    this.actorGems,
  ];
  private script: Script;
  private touches: TouchIndex = [];
  private births: readonly (readonly number[])[] = [];
  private width = 1;
  private height = 1;

  constructor(canvas: HTMLCanvasElement, script: Script) {
    this.canvas = canvas;
    this.script = script;
    this.setScript(script);
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.scene.add(
      createBackdrop(),
      this.floor,
      ...this.batches.map(({ mesh }) => mesh),
      this.beams.mesh,
      this.sparks.points,
    );
    this.composer = new EffectComposer(
      this.renderer,
      new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 }),
    );
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new Vector2(1, 1), 0.24, 0.45, 0.75));
    this.composer.addPass(new OutputPass());
  }

  setScript(script: Script): void {
    this.script = script;
    this.touches = indexTouches(script);
    this.births = script.islands.map((_, index) =>
      tileBirths(script, this.touches, index),
    );
  }

  /** Gives the graphics memory back; the stage cannot draw afterwards. */
  dispose(): void {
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

  /** Where a point of the world lands, in CSS pixels from the top left. */
  project(x: number, y: number, z: number): { x: number; y: number } {
    const point = new Vector3(x, y, z).project(this.camera);
    return {
      x: ((point.x + 1) / 2) * this.width,
      y: ((1 - point.y) / 2) * this.height,
    };
  }

  /** The island drawn under a point of the canvas, if any. */
  islandAt(x: number, y: number): number | undefined {
    let best: { index: number; distance: number } | undefined;
    for (const [index, island] of this.script.islands.entries()) {
      const centre = this.project(island.x, island.y, island.z);
      const reach = (island.radius * this.height) / (this.camera.top * 2);
      const distance = Math.hypot(centre.x - x, (centre.y - y) * 1.5) / reach;
      if (distance < 1.1 && distance < (best?.distance ?? Infinity)) {
        best = { index, distance };
      }
    }
    return best?.index;
  }

  /**
   * @param t - Seconds into the script.
   * @param view - Where to look from.
   */
  render(t: number, view: CameraState): void {
    this.aim(view);
    for (const batch of this.batches) batch.begin(t);
    this.beams.begin();
    const pixels = this.renderer.getPixelRatio();
    this.sparks.begin((this.height * pixels) / (this.camera.top * 2));

    const finaleRadius = (t - this.script.finale) * 17;
    this.setFloor(t, finaleRadius);
    this.drawCore(t);
    for (const [index, island] of this.script.islands.entries()) {
      this.drawIsland(index, island, t, finaleRadius);
      this.drawPath(index, island, t);
    }
    this.drawNavigators(t);
    this.drawDust(t);

    for (const batch of this.batches) batch.end();
    this.beams.end();
    this.sparks.end();
    this.composer.render();
  }

  private aim(view: CameraState): void {
    const turn = (view.turn * Math.PI) / 180;
    const aspect = this.width / this.height;
    // Framed for a square: a narrow window keeps the width, a wide one moves in.
    const half = view.half * Math.max(1 / aspect, 0.8);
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

  private setFloor(t: number, wave: number): void {
    const { uniforms } = this.floor.material;
    const set = (name: string, value: number): void => {
      const uniform = uniforms[name];
      if (uniform !== undefined) uniform.value = value;
    };
    set("time", t);
    set("wave", wave);
    set("strength", this.isStanding() ? 1 : smooth(0, 1.5, t));
  }

  /** Whether the world was there before the script began. */
  private isStanding(): boolean {
    return this.script.duration === Infinity || (this.script.births[0] ?? 0) < 0;
  }

  /** Light on the core: how much has just been committed anywhere. */
  private activity(t: number): number {
    let sum = pulse(t, this.script.finale, 0.5) * 2.2;
    for (const commit of this.script.commits) {
      sum += pulse(t, commit.at + (commit.push ? 0.9 : 0.1), 0.25) * 0.5;
    }
    return Math.min(2.4, sum);
  }

  private drawCore(t: number): void {
    const born = this.isStanding() ? 1 : overshoot(t / 0.7);
    const light = this.activity(t);
    const beat = 0.5 + 0.5 * Math.sin(t * 1.6);
    const size = 3.1 * born * (1 + light * 0.05);
    this.cores.add({
      ...CORE,
      y: CORE.y - size / 2,
      width: size,
      height: size,
      depth: size,
      turn: t * 0.25,
      colour: CORE_COLOUR,
      glow: 0.55 + light * 0.4,
      flash: pulse(t, this.script.finale, 0.25) * 0.8,
    });
    this.gems.add({
      ...CORE,
      y: CORE.y - size * 0.92,
      width: size * 1.45,
      height: size * 1.84,
      depth: size * 1.45,
      turn: -t * 0.35,
      colour: CORE_COLOUR,
      solid: 0,
      glow: 0.5 + beat * 0.3,
    });
    const plates = 28;
    for (let index = 0; index < plates; index += 1) {
      const turn = (index / plates) * Math.PI * 2 + t * 0.16;
      const reach = 3.7 * born;
      const on = hash(index, 4) > 0.3 ? 1 : 0.35;
      this.boxes.add({
        x: CORE.x + Math.sin(turn) * reach,
        y: CORE.y - 0.06 + Math.sin(turn * 2 + t * 0.7) * 0.12,
        z: CORE.z + Math.cos(turn) * reach,
        width: 0.56 * born,
        height: 0.1,
        depth: 0.24 * born,
        turn,
        colour: CORE_COLOUR,
        glow: on * (0.5 + light * 0.7),
      });
    }
    this.beams.add(
      { ...CORE, y: -16 },
      0.35,
      40,
      CORE_COLOUR,
      (0.1 + light * 0.12) * born,
    );
    this.beams.add(
      CORE,
      2.6,
      26,
      CORE_COLOUR,
      pulse(t, this.script.finale, 0.45) * 0.6,
    );
  }

  /** Extra light on a tile from the waves crossing the island. */
  private waveAt(
    commits: readonly Commit[],
    island: Island,
    x: number,
    z: number,
    t: number,
  ): number {
    let light = 0;
    for (const commit of commits) {
      const slot = island.slots[commit.slots[0] ?? 0];
      if (slot === undefined) continue;
      const age = t - commit.at;
      const gap = Math.hypot(x - slot.x, z - slot.z) - age * WAVE_SPEED;
      light += Math.exp(-gap * gap * 0.7) * (1 - age / 1.3);
    }
    return Math.min(1.3, light);
  }

  private drawIsland(
    index: number,
    island: Island,
    t: number,
    finaleRadius: number,
  ): void {
    const births = this.births[index] ?? [];
    const birth = this.script.births[index] ?? 0;
    if (t < birth) return;
    const recent = this.script.commits.filter(
      (c) => c.island === index && t >= c.at && t < c.at + 1.3,
    );
    const awake = this.awakening(index, t);
    const energy = islandEnergy(this.script, index, t);
    // Asleep, an island is an outline; awake, it is lit and light keeps flowing.
    const colour = mixDim(KIND_COLOURS[island.kind], lerp(0.5, 1, energy));
    const lit = 0.16 + 0.84 * energy;
    const surface = surfaceOf(island, energy);

    for (const [tileIndex, tile] of island.tiles.entries()) {
      const age = t - (births[tileIndex] ?? 0);
      if (age <= 0) continue;
      const rise = overshoot(age / 0.55);
      const arriving = pulse(age, 0, 0.22);
      const x = island.x + tile.x;
      const z = island.z + tile.z;
      const gap = Math.hypot(x, z) - finaleRadius;
      const finale = finaleRadius < 0 ? 0 : Math.exp(-gap * gap * 0.12) * 1.5;
      const wave = this.waveAt(recent, island, tile.x, tile.z, t) + finale;
      const reach = Math.hypot(tile.x, tile.z) / 9;
      const flow = Math.max(0, 1 - Math.abs(((t * 0.32 - reach) % 1) + 0.5) * 6);
      const top = island.y + tile.top - (1 - rise) * 7;
      this.boxes.add({
        x,
        y: top - tile.depth,
        z,
        width: 1,
        depth: 1,
        height: tile.depth,
        colour,
        glow:
          (tile.rim ? 0.42 : 0.05) * lit +
          energy * 0.22 * flow +
          wave * 0.28 +
          arriving * 0.35 +
          awake * 0.4,
        flash: arriving * 0.12 + Math.min(0.07, wave * 0.05),
        surface,
        seed: index * 13,
      });
      if (island.kind === "circuit-city")
        this.hangPlates(island, tile, x, top, z, rise, colour);
      if (island.kind === "data-forest")
        this.hangRoot(tile, x, top, z, rise, colour, t);
    }

    const overcharge = this.script.overcharges.find((o) => o.island === index);
    const touches = this.touches[index] ?? [];
    for (const [slotIndex, slot] of island.slots.entries()) {
      const isHot =
        overcharge?.slots?.includes(slotIndex) ??
        slot.district === overcharge?.district;
      const mine = isHot ? overcharge : undefined;
      const state = slotState(touches[slotIndex] ?? [], mine, t);
      const reach = Math.hypot(slot.x, slot.z) / 9;
      const flow = Math.max(0, 1 - Math.abs(((t * 0.32 - reach) % 1) + 0.5) * 6);
      drawStructure(
        this.brushes,
        island,
        slot,
        state,
        lit + energy * flow * 0.4,
        colour,
      );
      const x = island.x + slot.x;
      const y = island.y + slot.top;
      const z = island.z + slot.z;
      this.drawShards(x, y, z, touches[slotIndex] ?? [], slot.seed, colour, t);
      if (state.heat > 0.05) this.drawHeat(x, y, z, slot.seed, state.heat, t);
      if (mine !== undefined) {
        this.beams.add(
          { x, y, z },
          0.9,
          13,
          colour,
          pulse(t, mine.settle, 0.35) * 0.35,
        );
      }
      if (island.kind === "foundry" && state.solid > 0.5) {
        this.drawEmbers(x, y + 1, z, slot.seed, t);
      }
    }
  }

  /** The moment a navigator starts working, its whole island brightens. */
  private awakening(index: number, t: number): number {
    let light = 0;
    for (const navigator of this.script.navigators) {
      if (navigator.island !== index || navigator.small) continue;
      for (const [i, cue] of navigator.cues.entries()) {
        if (cue.act !== "rest" && navigator.cues[i - 1]?.act === "rest") {
          light += pulse(t, cue.at, 1.1);
        }
      }
    }
    return light;
  }

  private hangPlates(
    island: Island,
    tile: Island["tiles"][number],
    x: number,
    top: number,
    z: number,
    rise: number,
    colour: number,
  ): void {
    for (let layer = 1; layer <= 3; layer += 1) {
      const reach = island.radius - 1 - layer * 1.4;
      if (Math.abs(tile.x) > reach || Math.abs(tile.z) > reach) continue;
      const edge = Math.abs(tile.x) > reach - 1 || Math.abs(tile.z) > reach - 1;
      this.boxes.add({
        x,
        y: top - 0.45 - layer * 0.72 * rise,
        z,
        width: 1,
        depth: 1,
        height: 0.28,
        colour,
        glow: edge ? 0.22 : 0.02,
      });
    }
  }

  private hangRoot(
    tile: Island["tiles"][number],
    x: number,
    top: number,
    z: number,
    rise: number,
    colour: number,
    t: number,
  ): void {
    const chance = hash(tile.x + 40, tile.z + 40);
    if (chance < 0.72) return;
    const length = (1 + chance * 2.4) * rise;
    this.boxes.add({
      x,
      y: top - tile.depth - length,
      z,
      width: 0.13,
      depth: 0.13,
      height: length,
      colour,
      glow: 0.3 + 0.16 * Math.sin(t * 1.1 + chance * 40),
    });
  }

  /** Light flung out at the moment work turns to crystal. */
  private drawShards(
    x: number,
    y: number,
    z: number,
    touches: readonly Commit[],
    seed: number,
    colour: number,
    t: number,
  ): void {
    for (const touch of touches) {
      const age = t - touch.at;
      if (age < 0 || age > 0.9) continue;
      for (let index = 0; index < 9; index += 1) {
        const turn = hash(seed, index) * 6.28;
        const speed = 1.2 + hash(seed, index + 20) * 2.2;
        const out = speed * age * (1.6 - age);
        this.sparks.add(
          x + Math.sin(turn) * out,
          y + 0.6 + hash(seed, index + 40) * 1.4 + age * 2.6 - age * age * 2.2,
          z + Math.cos(turn) * out,
          0.17 * (1 - age),
          index % 3 === 0 ? 0xffffff : colour,
          1.5 * (1 - age / 0.9),
        );
      }
    }
  }

  private drawHeat(
    x: number,
    y: number,
    z: number,
    seed: number,
    heat: number,
    t: number,
  ): void {
    const beat = Math.floor(t * 12);
    for (let index = 0; index < 7; index += 1) {
      const turn = t * (1.4 + hash(seed, index)) + index * 0.9;
      const reach = 0.55 + 0.75 * hash(seed + index, beat);
      this.boxes.add({
        x: x + Math.sin(turn) * reach,
        y: y + hash(seed, index + 9) * 2.6 + 0.2,
        z: z + Math.cos(turn) * reach,
        width: 0.16,
        height: 0.16 + hash(beat, index) * 0.4,
        depth: 0.16,
        colour: 0xff2e88,
        glow: 1.4 * heat,
      });
    }
    this.beams.add({ x, y, z }, 1.1, 5 + 3 * hash(seed, beat), 0xff2e88, heat * 0.14);
  }

  private drawEmbers(x: number, y: number, z: number, seed: number, t: number): void {
    for (let index = 0; index < 3; index += 1) {
      const life = (t * (0.16 + hash(seed, index) * 0.12) + hash(seed, index + 5)) % 1;
      this.sparks.add(
        x + Math.sin(life * 5 + seed) * 0.25,
        y + life * 3.4,
        z + Math.cos(life * 4 + seed) * 0.25,
        0.085,
        0xff9a4a,
        1.3 * Math.sin(life * Math.PI),
      );
    }
  }

  /** The road from the core to an island, laid once the island stands. */
  private drawPath(index: number, island: Island, t: number): void {
    const birth = this.script.births[index] ?? 0;
    const laid = smooth(birth + 0.6, birth + 2, t);
    if (laid <= 0) return;
    const length = Math.hypot(island.x, island.z);
    const from = 4.2;
    const to = length - island.radius * 0.8;
    const steps = Math.max(1, Math.round((to - from) / 0.8));
    const turn = Math.atan2(island.x, island.z);
    const energy = islandEnergy(this.script, index, t);
    const colour = mixDim(KIND_COLOURS[island.kind], lerp(0.45, 1, energy));
    const pushes = this.script.commits.filter(
      (c) => c.push && c.island === index && t > c.at + 0.1 && t < c.at + 1.1,
    );
    for (let step = 0; step <= steps; step += 1) {
      const share = step / steps;
      if (share > laid) break;
      const distance = lerp(from, to, share);
      let light = (0.1 + 0.1 * Math.max(0, Math.sin(share * 9 + t * 1.3))) * energy;
      for (const push of pushes) {
        const head = 1 - (t - push.at - 0.1) / 0.85;
        light += 2.2 * Math.exp(-(((share - head) * 7) ** 2));
      }
      light += laid < 1 && smooth(share - 0.02, share + 0.02, laid) < 1 ? 1.2 : 0;
      this.boxes.add({
        x: (island.x / length) * distance,
        y: lerp(CORE.y - 1.4, island.y - 0.1, share) - Math.sin(share * Math.PI) * 1.1,
        z: (island.z / length) * distance,
        width: lerp(0.22, 0.95, energy),
        height: 0.1,
        depth: lerp(0.22, 0.5, energy),
        turn,
        colour,
        glow: light,
        flash: Math.min(0.7, Math.max(0, light - 0.6) * 0.4),
      });
    }
  }

  private drawNavigators(t: number): void {
    for (const navigator of this.script.navigators) {
      const island = this.script.islands[navigator.island];
      if (island === undefined) continue;
      const state = navigatorState(island, navigator, t);
      if (state === undefined) continue;
      const at = {
        x: island.x + state.x,
        y: island.y + state.y,
        z: island.z + state.z,
      };
      const accent = accentOf(navigator.look);
      const scale = navigator.small ? 0.85 : 1.6;
      drawNavigator(this.actorBrushes, at, state, navigator.look, scale, t);

      // Arriving, and waking from rest, both come with a shaft of light.
      this.beams.add(at, 1.3, 24, accent, pulse(t, navigator.enter, 0.3) * 0.5);
      let woken = 0;
      for (const [i, cue] of navigator.cues.entries()) {
        if (cue.act !== "rest" && navigator.cues[i - 1]?.act === "rest") {
          woken = Math.max(woken, pulse(t, cue.at, 0.9));
        }
      }
      this.beams.add(at, 1.6, 26, accent, woken * 0.9);
      if (state.condition === "active") {
        this.beams.add(at, 1.2, 15, accent, 0.1);
        this.drawAct(at, island, navigator.cues, state.act, state.since, accent, t);
      }
      if (state.running > 0) {
        for (let index = 1; index < 9; index += 1) {
          const past = navigatorState(island, navigator, t - index * 0.03);
          if (past === undefined || past.running === 0) break;
          this.sparks.add(
            island.x + past.x,
            island.y + past.y + 0.5 * scale,
            island.z + past.z,
            0.3 * (1 - index / 10),
            accent,
            0.7 * (1 - index / 9),
          );
        }
      }
    }
  }

  private drawAct(
    at: { readonly x: number; readonly y: number; readonly z: number },
    island: Island,
    cues: readonly { readonly at: number; readonly slot: number }[],
    act: string,
    since: number,
    accent: number,
    t: number,
  ): void {
    const cue = cues.findLast((c) => c.at <= t);
    const slot = island.slots[cue?.slot ?? 0];
    if (slot === undefined) return;
    const x = island.x + slot.x;
    const y = island.y + slot.top;
    const z = island.z + slot.z;
    if (act === "read") {
      this.beams.add({ x, y, z }, 2.2, 7, accent, 0.4 * clamp01(since * 3));
    }
    if (act === "write") {
      for (let index = 0; index < 5; index += 1) {
        const life = (since * 1.9 + index / 5) % 1;
        this.sparks.add(
          lerp(at.x, x, life),
          at.y + 0.9 + Math.sin(life * Math.PI) * 0.7,
          lerp(at.z, z, life),
          0.15,
          index % 2 === 0 ? 0xffffff : accent,
          1.6 * Math.sin(life * Math.PI),
        );
      }
    }
    if (act === "execute") {
      for (let index = 0; index < 2; index += 1) {
        this.ring(at, ((since * 0.9 + index / 2) % 1) * 3.2, accent);
      }
    }
  }

  private ring(
    at: { readonly x: number; readonly y: number; readonly z: number },
    radius: number,
    colour: number,
  ): void {
    const count = 40;
    for (let index = 0; index < count; index += 1) {
      const turn = (index / count) * Math.PI * 2;
      this.sparks.add(
        at.x + Math.sin(turn) * radius,
        at.y + 0.08,
        at.z + Math.cos(turn) * radius,
        0.12,
        colour,
        1.3 * (1 - radius / 3.2),
      );
    }
  }

  private drawDust(t: number): void {
    for (let index = 0; index < 260; index += 1) {
      const rise = (hash(index, 3) + t * (0.004 + hash(index, 4) * 0.008)) % 1;
      this.sparks.add(
        (hash(index, 1) - 0.5) * 70,
        rise * 34 - 16,
        (hash(index, 2) - 0.5) * 70,
        0.07,
        0x6f9dff,
        0.45 * Math.sin(rise * Math.PI),
      );
    }
  }
}
