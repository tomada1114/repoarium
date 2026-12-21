import { clamp01, hash, smooth } from "../core/maths.js";

// Each glyph is seven rows of five pixels, one bit per pixel.
const GLYPHS: Readonly<Record<string, readonly number[]>> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  C: [0x0f, 0x10, 0x10, 0x10, 0x10, 0x10, 0x0f],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  G: [0x0f, 0x10, 0x10, 0x13, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x1f],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  a: [0x00, 0x00, 0x0e, 0x01, 0x0f, 0x11, 0x0f],
  e: [0x00, 0x00, 0x0e, 0x11, 0x1f, 0x10, 0x0e],
  i: [0x04, 0x00, 0x0c, 0x04, 0x04, 0x04, 0x0e],
  m: [0x00, 0x00, 0x1a, 0x15, 0x15, 0x15, 0x15],
  n: [0x00, 0x00, 0x1e, 0x11, 0x11, 0x11, 0x11],
  o: [0x00, 0x00, 0x0e, 0x11, 0x11, 0x11, 0x0e],
  p: [0x00, 0x00, 0x1e, 0x11, 0x1e, 0x10, 0x10],
  r: [0x00, 0x00, 0x16, 0x19, 0x10, 0x10, 0x10],
  u: [0x00, 0x00, 0x11, 0x11, 0x11, 0x11, 0x0f],
  x: [0x00, 0x00, 0x11, 0x0a, 0x04, 0x0a, 0x11],
};

const TITLE = "ARCHIPELAGO";
const COMMAND = "npx repoarium";
const TITLE_AT = 17.2;
const EMBLEM = 11;

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function drawText(
  context: Context,
  text: string,
  centre: number,
  top: number,
  pixel: number,
  progress: number,
): void {
  const left = Math.round(centre - ((text.length * 6 - 1) * pixel) / 2);
  for (let index = 0; index < text.length; index += 1) {
    const shown = clamp01(progress * text.length * 1.4 - index);
    const rows = GLYPHS[text.charAt(index)] ?? [];
    for (const [y, row] of rows.entries()) {
      for (let x = 0; x < 5; x += 1) {
        // A letter resolves out of noise.
        const noise = hash(index * 40 + y * 5 + x, Math.floor(progress * 30));
        const settled = ((row >> (4 - x)) & 1) === 1;
        if (shown <= 0 || !(shown >= 1 ? settled : noise > 0.55)) continue;
        context.fillRect(left + (index * 6 + x) * pixel, top + y * pixel, pixel, pixel);
      }
    }
  }
}

/** A mark with mirror symmetry, the same for the same seed. */
function drawEmblem(
  context: Context,
  centre: number,
  top: number,
  pixel: number,
  seed: number,
  progress: number,
): void {
  const middle = (EMBLEM - 1) / 2;
  const left = Math.round(centre - (EMBLEM * pixel) / 2);
  for (let y = 0; y < EMBLEM; y += 1) {
    for (let x = 0; x < EMBLEM; x += 1) {
      const dx = Math.abs(x - middle);
      const ring = dx + Math.abs(y - middle);
      if (ring > middle || ring / middle > progress * 1.2) continue;
      if (ring !== middle && hash(seed + dx, y) < 0.42) continue;
      context.fillRect(left + x * pixel, top + y * pixel, pixel, pixel);
    }
  }
}

/** The closing card: emblem, what this world is called, how to get one. */
export function drawTitle(
  context: Context,
  t: number,
  width: number,
  height: number,
): void {
  context.clearRect(0, 0, width, height);
  if (t < TITLE_AT) return;
  const pixel = Math.max(1, Math.round(Math.min(width, height * 1.2) / 118));
  const small = Math.max(1, Math.round(pixel * 0.45));
  const centre = width / 2;
  const top = height - pixel * 26;

  const shade = context.createLinearGradient(0, top - pixel * 6, 0, height);
  shade.addColorStop(0, "rgba(2, 4, 14, 0)");
  shade.addColorStop(0.5, "rgba(2, 4, 14, 0.72)");
  context.globalAlpha = smooth(TITLE_AT, TITLE_AT + 0.5, t);
  context.fillStyle = shade;
  context.fillRect(0, top - pixel * 6, width, height);
  context.globalAlpha = 1;

  context.shadowColor = "#38d6ff";
  context.shadowBlur = pixel * 2.5;
  context.fillStyle = "#bff1ff";
  drawEmblem(
    context,
    centre,
    top,
    Math.max(1, Math.round(pixel * 0.72)),
    7,
    clamp01((t - TITLE_AT) / 0.5),
  );
  context.fillStyle = "#ffffff";
  drawText(
    context,
    TITLE,
    centre,
    top + pixel * 10,
    pixel,
    clamp01((t - TITLE_AT - 0.25) / 0.8),
  );
  context.shadowBlur = 0;
  context.globalAlpha = 0.8 * smooth(TITLE_AT + 0.9, TITLE_AT + 1.4, t);
  context.fillStyle = "#9fc4ff";
  drawText(context, COMMAND, centre, top + pixel * 20, small, 1);
  context.globalAlpha = 1;
}
