import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
} from "three";

/** Columns of light that fade towards the top. */
export class Beams {
  readonly mesh: InstancedMesh<CylinderGeometry, ShaderMaterial>;
  private readonly light: InstancedBufferAttribute;
  private readonly matrix = new Matrix4();
  private readonly tint = new Color();
  private count = 0;
  private readonly capacity = 400;

  constructor() {
    const geometry = new CylinderGeometry(0.5, 0.5, 1, 12, 1, true);
    geometry.translate(0, 0.5, 0);
    this.light = new InstancedBufferAttribute(new Float32Array(this.capacity * 3), 3);
    geometry.setAttribute("light", this.light);
    this.mesh = new InstancedMesh(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        blending: AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec3 light;
          varying vec3 vLight;
          varying float vUp;
          void main() {
            vLight = light;
            vUp = position.y;
            gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vLight;
          varying float vUp;
          void main() { gl_FragColor = vec4(vLight * pow(max(1.0 - vUp, 0.0), 1.8), 1.0); }`,
      }),
      this.capacity,
    );
    this.mesh.frustumCulled = false;
  }

  begin(): void {
    this.count = 0;
  }

  add(
    at: { readonly x: number; readonly y: number; readonly z: number },
    width: number,
    height: number,
    colour: number,
    strength: number,
  ): void {
    if (this.count >= this.capacity || strength <= 0.004) return;
    this.matrix.makeScale(width, height, width).setPosition(at.x, at.y, at.z);
    this.mesh.setMatrixAt(this.count, this.matrix);
    this.tint.setHex(colour).multiplyScalar(strength);
    this.light.setXYZ(this.count, this.tint.r, this.tint.g, this.tint.b);
    this.count += 1;
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.light.needsUpdate = true;
  }
}

/** Small square lights: shards, embers and dust. */
export class Sparks {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  private readonly position: Float32BufferAttribute;
  private readonly light: Float32BufferAttribute;
  private readonly size: Float32BufferAttribute;
  private readonly tint = new Color();
  private readonly capacity = 6000;
  private count = 0;

  constructor() {
    this.position = new Float32BufferAttribute(new Float32Array(this.capacity * 3), 3);
    this.light = new Float32BufferAttribute(new Float32Array(this.capacity * 3), 3);
    this.size = new Float32BufferAttribute(new Float32Array(this.capacity), 1);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", this.position);
    geometry.setAttribute("light", this.light);
    geometry.setAttribute("size", this.size);
    this.points = new Points(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { pixelsPerTile: { value: 20 } },
        vertexShader: /* glsl */ `
          attribute vec3 light;
          attribute float size;
          uniform float pixelsPerTile;
          varying vec3 vLight;
          void main() {
            vLight = light;
            gl_PointSize = max(1.0, size * pixelsPerTile);
            gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vLight;
          void main() { gl_FragColor = vec4(vLight, 1.0); }`,
      }),
    );
    this.points.frustumCulled = false;
  }

  begin(pixelsPerTile: number): void {
    this.count = 0;
    const uniform = this.points.material.uniforms["pixelsPerTile"];
    if (uniform !== undefined) uniform.value = pixelsPerTile;
  }

  add(
    x: number,
    y: number,
    z: number,
    size: number,
    colour: number,
    strength: number,
  ): void {
    if (this.count >= this.capacity || strength <= 0.01) return;
    this.position.setXYZ(this.count, x, y, z);
    this.tint.setHex(colour).multiplyScalar(strength);
    this.light.setXYZ(this.count, this.tint.r, this.tint.g, this.tint.b);
    this.size.setX(this.count, size);
    this.count += 1;
  }

  end(): void {
    this.points.geometry.setDrawRange(0, this.count);
    this.position.needsUpdate = true;
    this.light.needsUpdate = true;
    this.size.needsUpdate = true;
  }
}

/** The deep blue behind everything. */
export function createBackdrop(): Mesh<PlaneGeometry, ShaderMaterial> {
  const mesh = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vAt;
        void main() { vAt = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vAt;
        void main() {
          float d = length(vAt * vec2(0.85, 1.0) - vec2(0.0, 0.08));
          vec3 c = mix(vec3(0.0150, 0.0260, 0.0800), vec3(0.0018, 0.0030, 0.0110), smoothstep(0.0, 1.25, d));
          float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          gl_FragColor = vec4(c + (grain - 0.5) * 0.0016, 1.0);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** A faint grid far below, so that the islands float over something. */
export function createFloor(): Mesh<PlaneGeometry, ShaderMaterial> {
  const geometry = new PlaneGeometry(240, 240);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -16, 0);
  const mesh = new Mesh(
    geometry,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { time: { value: 0 }, wave: { value: -1 }, strength: { value: 1 } },
      vertexShader: /* glsl */ `
        varying vec2 vAt;
        void main() {
          vAt = position.xz;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float time;
        uniform float wave;
        uniform float strength;
        varying vec2 vAt;
        float hash(float n) { return fract(sin(n * 91.17) * 43758.5453); }
        void main() {
          vec2 p = vAt / 3.0;
          vec2 off = abs(fract(p - 0.5) - 0.5) / fwidth(p);
          float line = 1.0 - min(min(off.x, off.y), 1.0);
          float fade = exp(-dot(vAt, vAt) / 1500.0);
          bool alongX = off.y < off.x;
          float lane = alongX ? floor(p.y + 0.5) : floor(p.x + 0.5) + 50.0;
          float s = (alongX ? p.x : p.y) * 0.035 + time * 0.035 * (hash(lane) > 0.5 ? 1.0 : -1.0) + hash(lane + 3.0);
          float runner = smoothstep(0.965, 1.0, fract(s)) * step(0.6, hash(lane + 7.0));
          float gap = (length(vAt) - wave) / 2.6;
          float ring = wave < 0.0 ? 0.0 : exp(-gap * gap);
          vec3 c = vec3(0.05, 0.16, 0.42) * line * (0.32 + 2.6 * runner + 5.0 * ring) * fade * strength;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;
  return mesh;
}
