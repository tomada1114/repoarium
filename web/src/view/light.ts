import { Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from "three";

import type { Daytime } from "../core/occasion.js";
import type { Daylight } from "./blocks.js";

type Rgb = readonly [number, number, number];

/** The light of a time of day. Colours are linear. */
export interface Scene extends Pick<Daylight, "tint"> {
  /** Behind the glass, and towards the corners of the picture. */
  readonly sky: Rgb;
  readonly dark: Rgb;
}

export const SCENES: Readonly<Record<Daytime, Scene>> = {
  morning: {
    sky: [0.145, 0.09, 0.125],
    dark: [0.014, 0.014, 0.045],
    tint: [1.08, 0.98, 0.96],
  },
  day: {
    sky: [0.06, 0.17, 0.3],
    dark: [0.006, 0.022, 0.06],
    tint: [1.12, 1.12, 1.1],
  },
  evening: {
    sky: [0.135, 0.048, 0.048],
    dark: [0.011, 0.006, 0.024],
    tint: [1.1, 0.9, 0.82],
  },
  night: {
    sky: [0.02, 0.034, 0.095],
    dark: [0.0018, 0.003, 0.011],
    tint: [0.72, 0.78, 0.98],
  },
};

/** The room behind the glass. */
export class Backdrop {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly sky = { value: new Vector3() };
  private readonly dark = { value: new Vector3() };

  constructor() {
    this.mesh = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: { sky: this.sky, dark: this.dark },
        vertexShader: /* glsl */ `
          varying vec2 vAt;
          void main() { vAt = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform vec3 sky;
          uniform vec3 dark;
          varying vec2 vAt;
          void main() {
            float d = length(vAt * vec2(0.85, 1.0) - vec2(0.0, 0.12));
            vec3 c = mix(sky, dark, smoothstep(0.0, 1.2, d));
            float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
            gl_FragColor = vec4(c + (grain - 0.5) * 0.0016, 1.0);
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  set(scene: Scene): void {
    this.sky.value.set(...scene.sky);
    this.dark.value.set(...scene.dark);
  }
}
