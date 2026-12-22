import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";

import { lidAt, SEALED, type Growth } from "../core/growth.js";
import { smooth } from "../core/maths.js";
import type { Vessel } from "../core/vessel.js";
import { drawPlate, PLATE_SHAPE } from "./card.js";
import type { Daylight } from "./blocks.js";

const PLACED = /* glsl */ `
varying vec3 vNormalView;
varying vec2 vUv;
varying vec3 vPlace;
void main() {
  vNormalView = normalize(normalMatrix * normal);
  vUv = uv;
  vPlace = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SOLID = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vPlace;
uniform vec3 tint;
uniform vec3 colour;
void main() {
  vec3 n = normalize(vNormalView);
  float shine = 0.35 + 0.5 * max(0.0, n.y) + 0.3 * max(0.0, -n.x);
  float gloss = pow(max(0.0, 1.0 - abs(n.x + 0.45) * 2.2), 3.0) * 0.5;
  gl_FragColor = vec4(colour * tint * (shine + gloss), 1.0);
}`;

/** The top of the base: rings like those of a tree, and the waves that cross it. */
const FLOOR = /* glsl */ `
varying vec3 vPlace;
uniform vec3 tint;
uniform vec3 soil;
uniform float wave;
uniform float strength;
uniform float reach;
void main() {
  float d = length(vPlace.xy);
  float rings = abs(fract(d / 1.6) - 0.5) / fwidth(d / 1.6);
  float line = 1.0 - min(rings, 1.0);
  float gap = (d - wave) / 1.5;
  float ring = wave < 0.0 ? 0.0 : exp(-gap * gap) * strength;
  float speck = fract(sin(dot(floor(vPlace.xy * 2.5), vec2(12.9898, 78.233))) * 43758.5453);
  vec3 c = soil * tint * (0.75 + 0.4 * speck) * (1.0 - 0.55 * exp(-d * d / reach));
  c += vec3(0.05, 0.10, 0.22) * line * (0.22 + 1.6 * ring) + vec3(0.03, 0.06, 0.14) * ring;
  gl_FragColor = vec4(c, 1.0);
}`;

const GLASS = /* glsl */ `
varying vec3 vNormalView;
varying vec3 vPlace;
uniform float glint;
uniform float bottom;
uniform float top;
void main() {
  vec3 n = normalize(vNormalView);
  float side = gl_FrontFacing ? 1.0 : 0.35;
  if (!gl_FrontFacing) n = -n;
  float rim = pow(1.0 - abs(n.z), 3.2);
  float up = (vPlace.y - bottom) / (top - bottom);
  // The reflection of a window, broken by its bar.
  float band = smoothstep(0.62, 0.66, -n.x) * (1.0 - smoothstep(0.80, 0.84, -n.x));
  band *= smoothstep(0.16, 0.2, up) * (1.0 - smoothstep(0.62, 0.7, up));
  band *= 1.0 - 0.8 * smoothstep(0.012, 0.004, abs(up - 0.43));
  float sweep = exp(-pow((n.x + up * 0.5 - glint) * 5.0, 2.0));
  float light = 0.012 + 0.36 * rim + (gl_FrontFacing ? 0.09 * band + 0.16 * sweep : 0.0);
  gl_FragColor = vec4(vec3(0.62, 0.80, 1.0) * light * side, 1.0);
}`;

/** The name plate: dark metal, on which the numbers appear from left to right. */
const PLATE = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
uniform sampler2D text;
uniform vec3 tint;
uniform float written;
uniform vec2 shape;
void main() {
  vec2 edge = min(vUv, 1.0 - vUv) * shape;
  float frame = step(0.16, min(edge.x, edge.y)) * (1.0 - step(0.24, min(edge.x, edge.y)));
  vec3 c = vec3(0.012, 0.016, 0.034) * tint * (0.8 + 0.5 * vUv.y);
  c += vec3(0.42, 0.30, 0.14) * frame * 0.7;
  float head = written * 1.2 - 0.1;
  vec4 ink = texture2D(text, vUv);
  c = mix(c, ink.rgb, ink.a * smoothstep(head + 0.02, head - 0.02, vUv.x));
  float spark = written <= 0.0 || written >= 1.0 ? 0.0 : exp(-pow((vUv.x - head) * 40.0, 2.0));
  c += vec3(1.0, 0.72, 0.36) * spark * 0.8;
  gl_FragColor = vec4(c, 1.0);
}`;

function material(
  fragmentShader: string,
  uniforms: Record<string, { value: unknown }>,
): ShaderMaterial {
  return new ShaderMaterial({ vertexShader: PLACED, fragmentShader, uniforms });
}

/** From the foot of the glass up to its highest point. */
function outline({ radius, floor, shoulder, top }: Vessel): Vector2[] {
  const points = [new Vector2(radius, floor), new Vector2(radius, shoulder)];
  for (let step = 1; step <= 32; step += 1) {
    const angle = (step / 32) * (Math.PI / 2);
    points.push(
      new Vector2(
        Math.max(0.001, radius * Math.cos(angle)),
        shoulder + (top - shoulder) * Math.sin(angle),
      ),
    );
  }
  return points;
}

/** The glass, its base and the plate. They face the viewer while the island turns. */
export class VesselView {
  readonly group = new Group();
  private readonly lid = new Group();
  private readonly plate = document.createElement("canvas");
  private readonly tint = { value: new Vector3(1, 1, 1) };
  private readonly soil = { value: new Color() };
  private readonly wave = { value: -1 };
  private readonly strength = { value: 1 };
  private readonly glint = { value: -9 };
  private readonly written = { value: 0 };
  private readonly texture: CanvasTexture;
  private shown: Growth | undefined;

  constructor() {
    this.plate.width = 2048;
    this.plate.height = Math.round(2048 / PLATE_SHAPE);
    this.texture = new CanvasTexture(this.plate);
    this.texture.anisotropy = 8;
  }

  /** Builds the vessel of another island. */
  private build(growth: Growth): void {
    this.shown = growth;
    this.dispose();
    const { vessel } = growth;
    const { radius, floor, top, baseRadius, baseDepth } = vessel;
    const { tint } = this;

    const base = new Mesh(
      new CylinderGeometry(baseRadius, baseRadius * 1.03, baseDepth, 128, 1),
      material(SOLID, { tint, colour: { value: new Vector3(0.17, 0.085, 0.045) } }),
    );
    base.position.y = floor - baseDepth / 2;
    const ground = new Mesh(
      new CircleGeometry(baseRadius, 128),
      material(FLOOR, {
        tint,
        soil: this.soil,
        wave: this.wave,
        strength: this.strength,
        // The island throws a soft shadow of about its own size.
        reach: { value: radius * radius * 0.5 },
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = floor + 0.01;

    const brass = material(SOLID, {
      tint,
      colour: { value: new Vector3(0.62, 0.42, 0.18) },
    });
    const thickness = radius * 0.014;
    const edge = new Mesh(new TorusGeometry(baseRadius, thickness, 8, 128), brass);
    edge.rotation.x = Math.PI / 2;
    edge.position.y = floor;

    const wide = baseRadius * 1.56;
    const tall = wide / PLATE_SHAPE;
    const thick = baseRadius * 0.4;
    const plate = new Mesh(
      new BoxGeometry(wide, tall, thick),
      material(PLATE, {
        tint,
        text: { value: this.texture },
        written: this.written,
        shape: {
          value: new Vector2((wide / baseRadius) * 14, (tall / baseRadius) * 14),
        },
      }),
    );
    const plateSides = new Mesh(
      new BoxGeometry(wide * 1.001, tall * 1.001, thick * 0.99),
      material(SOLID, { tint, colour: { value: new Vector3(0.05, 0.05, 0.075) } }),
    );
    plate.position.set(0, floor - baseDepth / 2, baseRadius * 1.04 - thick / 2);
    plateSides.position.copy(plate.position);

    const glass = new Mesh(
      new LatheGeometry(outline(vessel), 128),
      new ShaderMaterial({
        vertexShader: PLACED,
        fragmentShader: GLASS,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        uniforms: {
          glint: this.glint,
          bottom: { value: floor },
          top: { value: top },
        },
      }),
    );
    glass.renderOrder = 5;
    const foot = new Mesh(new TorusGeometry(radius, thickness * 1.3, 8, 128), brass);
    foot.rotation.x = Math.PI / 2;
    foot.position.y = floor + thickness;
    const knob = new Mesh(new SphereGeometry(radius * 0.055, 24, 16), brass);
    knob.position.y = top + radius * 0.045;

    this.lid.clear();
    this.lid.add(glass, foot, knob);
    this.group.clear();
    this.group.add(base, ground, edge, plateSides, plate, this.lid);

    const context = this.plate.getContext("2d");
    if (context !== null) {
      drawPlate(context, growth, this.plate.width, this.plate.height);
      this.texture.needsUpdate = true;
    }
  }

  /** @param turn - Radians the camera has gone around the island. */
  update(
    growth: Growth,
    t: number,
    turn: number,
    { tint }: Pick<Daylight, "tint">,
    soil: number,
  ): void {
    this.soil.value.setHex(soil);
    if (this.shown !== growth) this.build(growth);
    this.tint.value.set(...tint);
    this.group.rotation.y = turn;
    const left = lidAt(growth, t);
    const age = t - growth.grownAt - SEALED;
    this.lid.visible = left < 1;
    this.lid.position.y = left * growth.vessel.radius * 3;
    this.glint.value = age < 0 ? -9 : -1.4 + age * 2.4;
    this.written.value = smooth(-0.5, 0.45, age);
  }

  setWave(radius: number, strength: number): void {
    this.wave.value = radius;
    this.strength.value = strength;
  }

  dispose(): void {
    this.group.traverse((item) => {
      if (!(item instanceof Mesh)) return;
      const mesh = item as Mesh<BoxGeometry, ShaderMaterial>;
      mesh.geometry.dispose();
      mesh.material.dispose();
    });
  }
}
