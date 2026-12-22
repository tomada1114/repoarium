import {
  type BufferGeometry,
  Color,
  DynamicDrawUsage,
  Euler,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";

export interface Block {
  readonly x: number;
  /** Bottom of the block. */
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly colour: number;
  /** Multiplies the colour. */
  readonly shade?: number;
  readonly turn?: number;
  /** Brightness of the edges and, faintly, of the faces. */
  readonly glow?: number;
  /** White light mixed over everything. */
  readonly flash?: number;
  /** How many of the eight windows are lit, two on each side. */
  readonly windows?: number;
  /** Decides which of them, 0 to 1. */
  readonly pattern?: number;
}

/** The light that falls on everything. */
export interface Daylight {
  /** Linear red, green and blue that multiply every colour. */
  readonly tint: readonly [number, number, number];
  /** Share of those windows whose light is already on. */
  readonly lit: number;
}

const VERTEX = /* glsl */ `
attribute vec3 corner;
attribute vec3 colour;
attribute vec3 light;
varying vec3 vAt;
varying vec3 vSide;
varying vec3 vCorner;
varying vec3 vNormalView;
varying float vUp;
varying float vTall;
varying vec3 vColour;
varying vec3 vLight;

void main() {
  vAt = position;
  vSide = normal;
  vec4 placed = instanceMatrix * vec4(position, 1.0);
  vCorner = corner;
  vUp = position.y + 0.5;
  vTall = placed.y;
  vNormalView = normalize(normalMatrix * normalize(mat3(instanceMatrix) * normal));
  vColour = colour;
  vLight = light;
  gl_Position = projectionMatrix * viewMatrix * placed;
}
`;

const FRAGMENT = /* glsl */ `
varying vec3 vCorner;
varying vec3 vNormalView;
varying float vUp;
varying float vTall;
varying vec3 vColour;
varying vec3 vLight;
varying vec3 vAt;
varying vec3 vSide;
uniform vec3 tint;
uniform float lit;

/** 1 inside a lit window. The whole part of vLight.z is their number, the rest a seed. */
float windowAt() {
  float count = floor(vLight.z);
  if (count < 1.0 || abs(vSide.y) > 0.5) return 0.0;
  bool isEast = abs(vSide.x) > 0.5;
  float along = ((isEast ? vAt.z : vAt.x) + 0.5) * 2.0;
  float number = floor(along) + (isEast ? 2.0 : 0.0) + (vSide.x + vSide.z > 0.0 ? 4.0 : 0.0);
  float seed = fract(vLight.z);
  // 3 and 8 share no factor, so every window gets a place of its own.
  if (mod(number * 3.0 + floor(seed * 8.0), 8.0) >= count) return 0.0;
  if (fract(sin(seed * 129.898 + number * 78.233) * 43758.5453) >= lit) return 0.0;
  return step(abs(fract(along) - 0.5), 0.2) * step(abs(vAt.y), 0.27);
}

void main() {
  vec3 blend = smoothstep(vec3(0.0), fwidth(vCorner) * 1.4, vCorner);
  float edge = 1.0 - min(blend.x, min(blend.y, blend.z));
  float shine = 0.5 + 0.5 * vNormalView.y - 0.3 * vNormalView.x;
  // Streets between the columns lie in shadow, roofs in the light.
  float open = smoothstep(-1.5, 3.5, vTall);
  vec3 body = vColour * (0.06 + 0.72 * shine * mix(0.55, 1.0, open)) * mix(0.82, 1.06, vUp);
  body = body * tint + vec3(0.004, 0.008, 0.022);
  body = mix(body, vec3(1.0, 0.66, 0.28), windowAt());
  vec3 lined = body + vColour * edge * (0.14 + 1.1 * vLight.x) + vColour * vLight.x * 0.3;
  vec3 bright = mix(vColour, vec3(1.0), 0.55) * (0.8 + 0.5 * edge);
  gl_FragColor = vec4(mix(lined, bright, clamp(vLight.y, 0.0, 1.0)), 1.0);
}
`;

/**
 * Gives each corner a barycentric coordinate, and hides an edge shared by two
 * triangles in one plane, so that only real edges are drawn as light.
 */
function withCorners(source: BufferGeometry): BufferGeometry {
  const geometry = source.index === null ? source.clone() : source.toNonIndexed();
  geometry.computeVertexNormals();
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const keyOf = (i: number): string =>
    [position.getX(i), position.getY(i), position.getZ(i)]
      .map((value) => Math.round(value * 1000))
      .join();
  const faces = new Map<string, Vector3[]>();
  const edgeKey = (a: number, b: number): string =>
    [keyOf(a), keyOf(b)].sort().join("|");
  const normalAt = (i: number): Vector3 =>
    new Vector3(normal.getX(i), normal.getY(i), normal.getZ(i));
  const opposite = [
    [1, 2],
    [2, 0],
    [0, 1],
  ] as const;
  for (let face = 0; face < position.count; face += 3) {
    for (const [a, b] of opposite) {
      const key = edgeKey(face + a, face + b);
      faces.set(key, [...(faces.get(key) ?? []), normalAt(face)]);
    }
  }
  const corners = new Float32Array(position.count * 3);
  for (let face = 0; face < position.count; face += 3) {
    for (const [axis, [a, b]] of opposite.entries()) {
      const sharing = faces.get(edgeKey(face + a, face + b)) ?? [];
      const flat =
        sharing.length > 1 && sharing.every((n) => n.dot(normalAt(face)) > 0.999);
      for (let vertex = 0; vertex < 3; vertex += 1) {
        corners[(face + vertex) * 3 + axis] = flat || vertex === axis ? 1 : 0;
      }
    }
  }
  geometry.setAttribute("corner", new Float32BufferAttribute(corners, 3));
  return geometry;
}

/** Draws many blocks of one shape in a single call, refilled every frame. */
export class BlockBatch {
  readonly mesh: InstancedMesh<BufferGeometry, ShaderMaterial>;
  private readonly colour: InstancedBufferAttribute;
  private readonly light: InstancedBufferAttribute;
  private readonly matrix = new Matrix4();
  private readonly place = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly euler = new Euler();
  private readonly size = new Vector3();
  private readonly tint = new Color();
  private readonly tintUniform = { value: new Vector3(1, 1, 1) };
  private readonly litUniform = { value: 0 };
  private readonly capacity: number;
  private count = 0;

  /** @param source - Geometry one unit across, centred on the origin. */
  constructor(source: BufferGeometry, capacity: number) {
    this.capacity = capacity;
    const geometry = withCorners(source);
    this.colour = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.light = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    geometry.setAttribute("colour", this.colour);
    geometry.setAttribute("light", this.light);
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { tint: this.tintUniform, lit: this.litUniform },
    });
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.colour.setUsage(DynamicDrawUsage);
    this.light.setUsage(DynamicDrawUsage);
  }

  begin({ tint, lit }: Daylight): void {
    this.count = 0;
    this.tintUniform.value.set(...tint);
    this.litUniform.value = lit;
  }

  add(block: Block): void {
    if (this.count >= this.capacity || block.width <= 0 || block.height <= 0) return;
    const index = this.count;
    this.count += 1;
    this.place.set(block.x, block.y + block.height / 2, block.z);
    this.euler.set(0, block.turn ?? 0, 0);
    this.rotation.setFromEuler(this.euler);
    this.size.set(block.width, block.height, block.depth);
    this.matrix.compose(this.place, this.rotation, this.size);
    this.mesh.setMatrixAt(index, this.matrix);
    this.tint.setHex(block.colour).multiplyScalar(block.shade ?? 1);
    this.colour.setXYZ(index, this.tint.r, this.tint.g, this.tint.b);
    this.light.setXYZ(
      index,
      block.glow ?? 0,
      block.flash ?? 0,
      (block.windows ?? 0) + Math.min(0.99, block.pattern ?? 0),
    );
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.colour.needsUpdate = true;
    this.light.needsUpdate = true;
  }
}
