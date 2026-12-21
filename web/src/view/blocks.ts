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

/** What the shader paints on a block besides its colour. */
export const Surface = {
  crystal: 0,
  city: 1,
  forest: 2,
  /** Up to `lava` for molten; down to `lava - 0.4` for crusted over. */
  lava: 3,
  matte: 4,
} as const;

export interface Block {
  readonly x: number;
  /** Bottom of the block. */
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly colour: number;
  readonly turn?: number;
  readonly lean?: number;
  /** 0 draws a scaffold of light, 1 a filled block. */
  readonly solid?: number;
  /** Brightness of the edges and, faintly, of the faces. */
  readonly glow?: number;
  /** White light mixed over everything. */
  readonly flash?: number;
  readonly heat?: number;
  /** Share of the block drawn, from the bottom. */
  readonly reveal?: number;
  readonly surface?: number;
  readonly seed?: number;
}

const VERTEX = /* glsl */ `
attribute vec3 corner;
attribute vec3 colour;
attribute vec4 state;
attribute vec3 extra;
uniform float time;
uniform float nearer;
varying vec3 vCorner;
varying vec3 vNormalView;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vWorldNormal;
varying vec3 vColour;
varying vec4 vState;
varying vec3 vExtra;

float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

void main() {
  vec4 placed = instanceMatrix * vec4(position, 1.0);
  // Overcharge tears the block into horizontal slices.
  float slice = floor(placed.y * 5.0) + extra.y * 7.0;
  float beat = floor(time * 15.0);
  float tear = step(0.62, hash(slice + beat * 1.7));
  placed.x += (hash(slice * 3.1 + beat) - 0.5) * 0.75 * tear * state.z;
  placed.z += (hash(slice * 5.7 + beat) - 0.5) * 0.75 * tear * state.z;
  vCorner = corner;
  vLocal = position + 0.5;
  vWorld = placed.xyz;
  vWorldNormal = normalize(mat3(instanceMatrix) * normal);
  vNormalView = normalize(normalMatrix * vWorldNormal);
  vColour = colour;
  vState = state;
  vExtra = extra;
  gl_Position = projectionMatrix * viewMatrix * placed;
  gl_Position.z -= nearer;
}
`;

const FRAGMENT = /* glsl */ `
uniform float time;
uniform vec3 hot;
varying vec3 vCorner;
varying vec3 vNormalView;
varying vec3 vLocal;
varying vec3 vWorld;
varying vec3 vWorldNormal;
varying vec3 vColour;
varying vec4 vState;
varying vec3 vExtra;

float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float cracks(vec2 p) {
  vec2 cell = floor(p);
  vec2 inner = fract(p);
  float nearest = 8.0;
  float second = 8.0;
  for (int i = -1; i <= 1; i++) {
    for (int j = -1; j <= 1; j++) {
      vec2 o = vec2(float(i), float(j));
      vec2 q = o + vec2(hash2(cell + o), hash2(cell + o + 9.2)) - inner;
      float d = dot(q, q);
      if (d < nearest) { second = nearest; nearest = d; }
      else if (d < second) { second = d; }
    }
  }
  return sqrt(second) - sqrt(nearest);
}

void main() {
  float solid = vState.x;
  float glow = vState.y;
  float heat = vState.z;
  float reveal = vState.w;
  float surface = vExtra.x;
  float seed = vExtra.y;
  float flash = vExtra.z;

  if (vLocal.y > reveal + 0.001) discard;
  float front = reveal < 0.995 ? smoothstep(0.14, 0.0, reveal - vLocal.y) : 0.0;

  vec3 blend = smoothstep(vec3(0.0), fwidth(vCorner) * 1.5, vCorner);
  float edge = 1.0 - min(blend.x, min(blend.y, blend.z));

  vec3 base = mix(vColour, hot, clamp(heat, 0.0, 1.0));
  float light = 0.52 + 0.46 * vNormalView.y - 0.24 * vNormalView.x;
  float upward = step(0.7, vWorldNormal.y);

  vec3 body;
  if (surface > 3.5) {
    body = base * (0.08 + 0.62 * light) + base * glow;
  } else {
    float rise = mix(0.55, 1.15, vLocal.y);
    vec3 dark = vec3(0.010, 0.020, 0.052);
    body = (dark + base * (0.035 + 0.11 * glow) * rise) * (0.3 + 1.15 * light);
    body += base * upward * (0.015 + 0.1 * glow);
  }

  if (upward > 0.5) {
    if (surface > 0.5 && surface < 1.5) {
      // Circuit traces along the streets, with a slow signal on some of them.
      vec2 cell = floor(vWorld.xz + 0.5);
      vec2 at = abs(fract(vWorld.xz + 0.5) - 0.5);
      float lane = min(at.x, at.y);
      float trace = 1.0 - smoothstep(0.035, 0.065, lane);
      float along = at.x < at.y ? vWorld.z : vWorld.x;
      float id = hash2(at.x < at.y ? vec2(cell.x, 3.0) : vec2(7.0, cell.y));
      float signal = smoothstep(0.93, 1.0, fract(along * 0.09 - time * 0.12 + id));
      body += vColour * trace * (0.16 + 1.5 * signal * step(0.45, id));
    } else if (surface > 1.5 && surface < 2.5) {
      // Moss of small lights.
      vec2 grid = vWorld.xz * 4.0;
      float on = step(0.72, hash2(floor(grid) + 2.0));
      float dotted = on * (1.0 - smoothstep(0.16, 0.3, length(fract(grid) - 0.5)));
      float breathe = 0.6 + 0.4 * sin(time * 0.8 + hash2(floor(grid)) * 6.28);
      body += vColour * dotted * 0.55 * breathe;
    } else if (surface > 2.5 && surface < 3.5) {
      float gap = cracks(vWorld.xz * 0.72 + seed);
      float flow = 0.65 + 0.35 * sin(time * 0.9 - (vWorld.x + vWorld.z) * 0.9);
      float lava = 1.0 - smoothstep(0.02, 0.11, gap);
      float molten = clamp((surface - 2.6) / 0.4, 0.0, 1.0);
      body = body * 0.62 + vec3(1.0, 0.34, 0.06) * lava * (0.3 + 1.4 * molten) * flow;
    }
  }

  float line = surface > 3.5 ? 0.1 : 0.12 + 1.35 * glow;
  vec3 lined = body + base * edge * line;
  vec3 colour = lined;

  if (solid < 0.999) {
    float hatch = step(0.86, fract((vWorld.x + vWorld.y * 1.4 - vWorld.z) * 2.6 - time * 0.7));
    vec3 frame = mix(base, vec3(1.0), 0.45);
    float keep = max(edge, max(hatch * 0.32, front));
    if (solid < 0.5 && keep < 0.2) discard;
    colour = mix(frame * (edge * 0.8 + hatch * 0.16 + front * 1.3), lined, step(0.5, solid) * solid);
  }

  colour += base * heat * (0.08 + 0.18 * hash2(vec2(seed, floor(time * 15.0)))) * (0.35 + edge);
  colour = mix(colour, mix(base, vec3(1.0), 0.5) * (0.95 + 1.2 * edge), clamp(flash, 0.0, 1.0));
  gl_FragColor = vec4(colour, 1.0);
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

const HOT = new Color(0xff2e88);

/** Draws many blocks of one shape in a single call, refilled every frame. */
export class BlockBatch {
  readonly mesh: InstancedMesh<BufferGeometry, ShaderMaterial>;
  private readonly colour: InstancedBufferAttribute;
  private readonly state: InstancedBufferAttribute;
  private readonly extra: InstancedBufferAttribute;
  private readonly matrix = new Matrix4();
  private readonly place = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly euler = new Euler();
  private readonly size = new Vector3();
  private readonly tint = new Color();
  private readonly capacity: number;
  private count = 0;

  /**
   * @param source - Geometry one unit across, centred on the origin.
   * @param nearer - Depth to pull everything forward by, so nothing hides it.
   */
  constructor(source: BufferGeometry, capacity: number, nearer = 0) {
    this.capacity = capacity;
    const geometry = withCorners(source);
    this.colour = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.state = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.extra = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    geometry.setAttribute("colour", this.colour);
    geometry.setAttribute("state", this.state);
    geometry.setAttribute("extra", this.extra);
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { time: { value: 0 }, hot: { value: HOT }, nearer: { value: nearer } },
    });
    this.mesh = new InstancedMesh(geometry, material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    for (const attribute of [this.colour, this.state, this.extra]) {
      attribute.setUsage(DynamicDrawUsage);
    }
  }

  begin(time: number): void {
    this.count = 0;
    const uniform = this.mesh.material.uniforms["time"];
    if (uniform !== undefined) uniform.value = time;
  }

  add(block: Block): void {
    if (this.count >= this.capacity || block.width <= 0 || block.height <= 0) return;
    const index = this.count;
    this.count += 1;
    this.place.set(block.x, block.y + block.height / 2, block.z);
    this.euler.set(0, block.turn ?? 0, block.lean ?? 0, "YXZ");
    this.rotation.setFromEuler(this.euler);
    this.size.set(block.width, block.height, block.depth);
    this.matrix.compose(this.place, this.rotation, this.size);
    this.mesh.setMatrixAt(index, this.matrix);
    this.tint.setHex(block.colour);
    this.colour.setXYZ(index, this.tint.r, this.tint.g, this.tint.b);
    this.state.setXYZW(
      index,
      block.solid ?? 1,
      block.glow ?? 0.3,
      block.heat ?? 0,
      block.reveal ?? 1,
    );
    this.extra.setXYZ(
      index,
      block.surface ?? Surface.crystal,
      (block.seed ?? 0) % 97,
      block.flash ?? 0,
    );
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.colour.needsUpdate = true;
    this.state.needsUpdate = true;
    this.extra.needsUpdate = true;
  }
}
