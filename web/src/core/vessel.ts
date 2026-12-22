import type { Bare } from "./island.js";

/** The glass that the island grows in, and the base it stands on. */
export interface Vessel {
  readonly radius: number;
  /** Where the glass stands on the base; the island floats above it. */
  readonly floor: number;
  /** Up to here the glass is upright, and from here it is a dome. */
  readonly shoulder: number;
  readonly top: number;
  readonly baseRadius: number;
  readonly baseDepth: number;
}

/** Air between the island and the glass. */
const AIR = 1.2;

/**
 * @param plots - Everything that the glass has to close over.
 * @param heights - Of the finished column on each of them.
 */
export function planVessel(
  plots: readonly Pick<Bare, "x" | "z" | "depth">[],
  heights: readonly number[],
): Vessel {
  const reach = plots.reduce((most, { x, z }) => Math.max(most, Math.hypot(x, z)), 1);
  const depth = plots.reduce((most, plot) => Math.max(most, plot.depth), 0.5);
  const tallest = heights.reduce((most, height) => Math.max(most, height), 0);
  const radius = reach + AIR;
  const shoulder = Math.max(1, tallest * 0.45);
  let dome = radius * 0.72;
  for (const [index, { x, z }] of plots.entries()) {
    const above = (heights[index] ?? 0) + AIR - shoulder;
    if (above <= 0) continue;
    // The dome is an ellipsoid; it has to pass over the top of this column.
    const inward = Math.sqrt(1 - (Math.hypot(x, z) / radius) ** 2);
    dome = Math.max(dome, above / inward);
  }
  const baseRadius = radius * 1.12;
  return {
    radius,
    floor: -depth - 0.8,
    shoulder,
    top: shoulder + dome,
    baseRadius,
    baseDepth: baseRadius * 0.46,
  };
}

/** How far the glass reaches from its axis at a height. */
export function glassAt({ radius, shoulder, top }: Vessel, y: number): number {
  if (y <= shoulder) return radius;
  return radius * Math.sqrt(Math.max(0, 1 - ((y - shoulder) / (top - shoulder)) ** 2));
}
