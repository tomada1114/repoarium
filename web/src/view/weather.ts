import type { Daytime, Occasion, Season } from "../core/occasion.js";
import { SEALED, type Growth } from "../core/growth.js";
import { hash, lerp, smooth } from "../core/maths.js";
import { glassAt } from "../core/vessel.js";
import type { BlockBatch } from "./blocks.js";

/** The ground of the island, which the seasons colour. */
export const GROUNDS: Readonly<Record<Season, number>> = {
  spring: 0x7d9e7c,
  summer: 0x4f8f6a,
  autumn: 0x9c7450,
  winter: 0xaebcd8,
};

/** What lies on the base, below the island. */
export const SOILS: Readonly<Record<Season, number>> = {
  spring: 0x47683f,
  summer: 0x2a5a3c,
  autumn: 0x6d462a,
  winter: 0x8295bb,
};

interface Weather {
  readonly colours: readonly number[];
  /** Heights of the glass that a flake passes in a second; negative when it rises. */
  readonly fall: number;
  readonly sway: number;
  /** Relative to the radius of the glass. */
  readonly size: number;
  /** Flat, as petals and leaves are. */
  readonly thin: number;
  readonly flash: number;
  readonly count: number;
}

const FIREFLIES: Weather = {
  colours: [0xe8f07a],
  fall: -0.02,
  sway: 0.09,
  size: 0.011,
  thin: 1,
  flash: 0.9,
  count: 70,
};

const WEATHERS: Readonly<Record<Season, Weather>> = {
  spring: {
    colours: [0xf6b8cc, 0xfbd3de, 0xf09ab8],
    fall: 0.075,
    sway: 0.08,
    size: 0.02,
    thin: 0.35,
    flash: 0.25,
    count: 170,
  },
  summer: {
    colours: [0xfff2b8, 0xd8f0a8],
    fall: -0.025,
    sway: 0.05,
    size: 0.009,
    thin: 1,
    flash: 0.5,
    count: 90,
  },
  autumn: {
    colours: [0xe08a3c, 0xc8542e, 0xe8b84a],
    fall: 0.09,
    sway: 0.1,
    size: 0.021,
    thin: 0.35,
    flash: 0.08,
    count: 150,
  },
  winter: {
    colours: [0xffffff, 0xdfeaff],
    fall: 0.085,
    sway: 0.04,
    size: 0.013,
    thin: 1,
    flash: 0.55,
    count: 260,
  },
};

const weatherOf = (season: Season, daytime: Daytime): Weather =>
  season === "summer" && (daytime === "night" || daytime === "evening")
    ? FIREFLIES
    : WEATHERS[season];

/** What drifts through the glass: thin while the island grows, full once it is closed. */
export function drawWeather(
  batch: BlockBatch,
  growth: Growth,
  t: number,
  { season, daytime }: Occasion,
): void {
  const weather = weatherOf(season, daytime);
  const { vessel, grownAt } = growth;
  const sealed = smooth(grownAt + SEALED - 0.7, grownAt + SEALED + 0.5, t);
  const count = weather.count * lerp(0.3, 1, sealed);
  // The glass coming down stirs up what is in it.
  const stirred = Math.max(0, t - grownAt - SEALED);
  const swirl = 0.5 * (1 - Math.exp(-stirred * 1.2));
  for (let index = 0; index < count; index += 1) {
    const appear = Math.min(1, count - index);
    const speed = weather.fall * lerp(0.7, 1.3, hash(index, 1));
    const passed = (((hash(index, 2) + t * speed) % 1) + 1) % 1;
    const y = lerp(vessel.top, vessel.floor, passed);
    const out = Math.sqrt(hash(index, 3)) * glassAt(vessel, y) * 0.92;
    const sway = weather.sway * Math.sin(t * lerp(0.8, 1.8, hash(index, 5)) + index);
    const turn = hash(index, 4) * Math.PI * 2 + sway + swirl;
    const size =
      vessel.radius *
      weather.size *
      lerp(0.7, 1.3, hash(index, 6)) *
      appear *
      smooth(0, 0.06, passed) *
      (1 - smooth(0.94, 1, passed));
    const colour = weather.colours[index % weather.colours.length] ?? 0xffffff;
    const blink = weather === FIREFLIES ? 0.5 + 0.5 * Math.sin(t * 2.2 + index) : 1;
    batch.add({
      x: Math.sin(turn) * out,
      y,
      z: Math.cos(turn) * out,
      width: size,
      height: size * weather.thin,
      depth: size,
      turn: turn * 3 + t,
      colour,
      flash: weather.flash * blink,
    });
  }
}
