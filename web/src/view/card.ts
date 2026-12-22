import { LANGUAGE_COLOURS, nameOf, type Palette } from "../core/colours.js";
import { countAt, lightsAt, type Growth } from "../core/growth.js";
import { clamp01, smooth } from "../core/maths.js";

// Each glyph is seven rows of five pixels, one bit per pixel.
const GLYPHS: Readonly<Record<string, readonly number[]>> = {
  "0": [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  "1": [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  "2": [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  "3": [0x0e, 0x11, 0x01, 0x06, 0x01, 0x11, 0x0e],
  "4": [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  "5": [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  "6": [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  "7": [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  "8": [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  "9": [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  "+": [0x00, 0x04, 0x04, 0x1f, 0x04, 0x04, 0x00],
  "-": [0x00, 0x00, 0x00, 0x1f, 0x00, 0x00, 0x00],
  ",": [0x00, 0x00, 0x00, 0x00, 0x06, 0x04, 0x08],
  a: [0x00, 0x00, 0x0e, 0x01, 0x0f, 0x11, 0x0f],
  b: [0x10, 0x10, 0x1e, 0x11, 0x11, 0x11, 0x1e],
  c: [0x00, 0x00, 0x0f, 0x10, 0x10, 0x10, 0x0f],
  d: [0x01, 0x01, 0x0f, 0x11, 0x11, 0x11, 0x0f],
  e: [0x00, 0x00, 0x0e, 0x11, 0x1f, 0x10, 0x0e],
  f: [0x06, 0x09, 0x08, 0x1c, 0x08, 0x08, 0x08],
  g: [0x00, 0x00, 0x0f, 0x11, 0x0f, 0x01, 0x0e],
  h: [0x10, 0x10, 0x1e, 0x11, 0x11, 0x11, 0x11],
  i: [0x04, 0x00, 0x0c, 0x04, 0x04, 0x04, 0x0e],
  k: [0x10, 0x10, 0x12, 0x14, 0x18, 0x14, 0x12],
  l: [0x0c, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  m: [0x00, 0x00, 0x1a, 0x15, 0x15, 0x15, 0x15],
  n: [0x00, 0x00, 0x1e, 0x11, 0x11, 0x11, 0x11],
  o: [0x00, 0x00, 0x0e, 0x11, 0x11, 0x11, 0x0e],
  p: [0x00, 0x00, 0x1e, 0x11, 0x1e, 0x10, 0x10],
  r: [0x00, 0x00, 0x16, 0x19, 0x10, 0x10, 0x10],
  s: [0x00, 0x00, 0x0f, 0x10, 0x0e, 0x01, 0x1e],
  t: [0x08, 0x08, 0x1c, 0x08, 0x08, 0x09, 0x06],
  u: [0x00, 0x00, 0x11, 0x11, 0x11, 0x11, 0x0f],
  v: [0x00, 0x00, 0x11, 0x11, 0x11, 0x0a, 0x04],
  w: [0x00, 0x00, 0x11, 0x11, 0x15, 0x15, 0x0a],
  x: [0x00, 0x00, 0x11, 0x0a, 0x04, 0x0a, 0x11],
  y: [0x00, 0x00, 0x11, 0x11, 0x0f, 0x01, 0x0e],
};

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function drawText(
  context: Context,
  text: string,
  centre: number,
  top: number,
  pixel: number,
): void {
  const start = centre - ((text.length * 6 - 1) * pixel) / 2;
  // On whole pixels, or seams would show between the squares.
  const across = (column: number): number => Math.round(start + column * pixel);
  const down = (row: number): number => Math.round(top + row * pixel);
  for (let index = 0; index < text.length; index += 1) {
    for (const [y, row] of (GLYPHS[text.charAt(index)] ?? []).entries()) {
      for (let x = 0; x < 5; x += 1) {
        if (((row >> (4 - x)) & 1) === 0) continue;
        const column = index * 6 + x;
        const left = across(column);
        context.fillRect(
          left,
          down(y),
          across(column + 1) - left,
          down(y + 1) - down(y),
        );
      }
    }
  }
}

const grouped = (value: number): string => value.toLocaleString("en-US");
const functionWord = (count: number): string =>
  count === 1 ? "function" : "functions";
const MONO = `ui-monospace, "SF Mono", Menlo, Consolas, monospace`;

/** Width of the name plate for each unit of its height. */
export const PLATE_SHAPE = 3.7;

/** The numbers engraved at the end: the total, then its two halves at one size. */
export function drawPlate(
  context: Context,
  growth: Growth,
  width: number,
  height: number,
): void {
  context.clearRect(0, 0, width, height);
  const total = grouped(growth.added + growth.removed);
  const amounts = `+${grouped(growth.added)}  -${grouped(growth.removed)}`;
  const fit = (text: string, tall: number): number =>
    Math.min((height * tall) / 7, (width * 0.86) / (text.length * 6));
  const { name } = growth.island.traits;
  context.fillStyle = "#ffd58a";
  drawText(context, name, width / 2, height * 0.09, fit(name, 0.13));
  const large = fit(total, 0.31);
  context.fillStyle = "#ffe3a8";
  drawText(context, total, width / 2, height * 0.44 - large * 3.5, large);
  context.fillStyle = "#c79a55";
  drawText(context, "lines changed", width / 2, height * 0.645, height * 0.0135);
  context.fillStyle = "#ffd58a";
  drawText(context, amounts, width / 2, height * 0.79, fit(amounts, 0.125));
}

/** How the writing over the film looks. */
export interface Card {
  readonly palette: Palette;
  /** Written into the picture; `undefined` keeps it out. */
  readonly name: string | undefined;
}

/** The count, the days worth a date, this week, and what everything means. */
export function drawCard(
  context: Context,
  growth: Growth,
  t: number,
  width: number,
  height: number,
  { palette, name }: Card,
): void {
  context.clearRect(0, 0, width, height);
  if (t <= 0) return;
  const { grownAt, week, peaks } = growth;
  const centre = width / 2;
  const unit = Math.min(width, height) / 180;
  const shown = clamp01(t / 0.6);

  // The count leaves the picture as the same number is engraved on the plate.
  const { added, removed } = countAt(growth, t);
  context.globalAlpha = shown * (1 - smooth(grownAt + 0.7, grownAt + 1.2, t));
  // A light floor may lie behind the words.
  const shade = context.createLinearGradient(0, height - unit * 40, 0, height);
  shade.addColorStop(0, "rgba(2, 4, 14, 0)");
  shade.addColorStop(1, "rgba(2, 4, 14, 0.6)");
  context.fillStyle = shade;
  context.fillRect(0, height - unit * 40, width, unit * 40);
  context.fillStyle = "#ffffff";
  drawText(context, grouped(added + removed), centre, height - unit * 17, unit * 1.2);

  // A date gives way to this week, which is written in the same place.
  const until = (week?.from ?? Infinity) - 0.3;
  for (const { at, day } of peaks) {
    const gone = Math.min(at + 0.95, until);
    context.globalAlpha =
      smooth(at - 0.35, at - 0.1, t) * (1 - smooth(gone - 0.25, gone, t));
    if (context.globalAlpha === 0) continue;
    const date = new Date(day * 1000).toISOString().slice(0, 10);
    drawText(context, date, centre, unit * 17, unit * 1.05);
  }
  if (week !== undefined) {
    const leaves = 1 - smooth(grownAt + 0.6, grownAt + 1, t);
    context.globalAlpha = smooth(week.from - 0.3, week.from, t) * leaves;
    if (context.globalAlpha > 0) {
      context.fillStyle = "#ffd58a";
      drawText(context, "this week", centre, unit * 14, unit * 0.62);
      const gained = `+${grouped(week.lines)}`;
      drawText(context, gained, centre, unit * 21.5, unit * 1.3);
    }
  }

  const { functions } = growth;
  context.globalAlpha =
    smooth(grownAt + 1.1, grownAt + 1.4, t) *
    (1 - smooth(grownAt + 2.7, grownAt + 3.1, t));
  if (functions > 0 && context.globalAlpha > 0) {
    // They are counted up as their windows light up.
    const count = Math.round(functions * lightsAt(growth, t));
    context.fillStyle = "#ffd58a";
    const words = `${grouped(count)} ${functionWord(functions)}`;
    // In the strip of sky above the glass.
    drawText(context, words, centre, unit * 3, unit * 0.75);
  }

  context.globalAlpha = shown;
  // On a phone held upright the words would otherwise be too small to read.
  const legend = Math.max(unit, Math.min(width / 112, height / 180));
  drawLegend(context, growth, palette, width, height, legend);

  context.globalAlpha = smooth(grownAt + 1.8, grownAt + 2.3, t);
  if (context.globalAlpha > 0) {
    if (name !== undefined) {
      context.font = `600 ${String(Math.round(unit * 4.6))}px ${MONO}`;
      context.textAlign = "center";
      context.fillStyle = "#ffffff";
      context.fillText(name, centre, height - unit * 9.5, width * 0.4);
    }
    context.fillStyle = "#a9bde8";
    drawText(context, "npx repoarium", centre, height - unit * 7, unit * 0.44);
  }
  context.globalAlpha = 1;
}

const css = (colour: number): string => `#${colour.toString(16).padStart(6, "0")}`;

/** Corners of the loose pieces in the legend. */
const PIECES = [
  [-1.3, 0.4],
  [-0.2, -1.5],
  [0.6, 0.1],
] as const;

/** Languages on the left, shapes on the right. */
function drawLegend(
  context: Context,
  growth: Growth,
  palette: Palette,
  width: number,
  height: number,
  unit: number,
): void {
  const line = unit * 5;
  const margin = unit * 4;
  const square = unit * 2.2;
  context.font = `500 ${String(unit * 3.1)}px ${MONO}`;
  context.textBaseline = "middle";

  // In another palette the colours do not stand for languages.
  if (palette === "languages") {
    const named = growth.languages.filter(({ share }) => share >= 0.01).slice(0, 4);
    context.textAlign = "left";
    for (const [index, { language, share }] of named.entries()) {
      const y = height - margin - (named.length - index - 0.5) * line;
      context.fillStyle = css(LANGUAGE_COLOURS[language]);
      context.fillRect(margin, y - square / 2, square, square);
      context.fillStyle = "#dfe8fb";
      const percent = String(Math.round(share * 100));
      context.fillText(`${nameOf(language)} ${percent}%`, margin + unit * 4, y);
    }
  }

  const bar = (x: number, y: number, wide: number, tall: number): void => {
    context.fillRect(x - (wide / 2) * unit, y * unit, wide * unit, tall * unit);
  };
  const shapes: { text: string; draw: (x: number) => void }[] = [];
  const roles = new Set(growth.island.plots.map(({ role }) => role));
  shapes.push({
    text: { burst: "one huge day", waves: "biggest days", steady: "day by day" }[
      growth.island.traits.rhythm
    ],
    draw: (x) => {
      const { rhythm } = growth.island.traits;
      if (rhythm === "steady") {
        for (const step of [0, 1, 2])
          bar(x + step * 0.4 * unit, 0.9 - step, 2.4 - step * 0.8, 0.9);
        return;
      }
      if (rhythm === "burst") {
        context.fillStyle = "#ff8a38";
        bar(x, -1.7, 0.8, 1.4);
        context.fillStyle = "#ffffff";
      }
      context.beginPath();
      context.moveTo(x - unit * 1.5, unit * 1.5);
      context.lineTo(
        x - unit * (rhythm === "burst" ? 0.6 : 0),
        -unit * (rhythm === "burst" ? 0.5 : 1.8),
      );
      context.lineTo(
        x + unit * (rhythm === "burst" ? 0.6 : 0),
        -unit * (rhythm === "burst" ? 0.5 : 1.8),
      );
      context.lineTo(x + unit * 1.5, unit * 1.5);
      context.fill();
    },
  });
  if (growth.island.traits.isScattered) {
    shapes.push({
      text: "a folder each",
      draw: (x) => {
        for (const right of [-1, 0, 1])
          bar(x + right * unit, right === 0 ? -1.1 : 0.4, 0.8, 0.8);
      },
    });
  }
  if (roles.has("test")) {
    shapes.push({
      text: "tests",
      draw: (x) => {
        for (const y of [-0.3, 0.9]) bar(x, y, 1.6, 0.8);
        context.fillStyle = "#ffd58a";
        bar(x, -1.8, 1, 1.1);
      },
    });
  }
  if (roles.has("docs")) {
    shapes.push({
      text: "docs",
      draw: (x) => {
        bar(x + 0.2 * unit, -1.4, 2.4, 0.7);
        bar(x - 0.2 * unit, -0.4, 2.4, 0.7);
        bar(x + 0.1 * unit, 0.6, 2.4, 0.7);
      },
    });
  }
  if (roles.has("settings")) {
    shapes.push({
      text: "settings",
      draw: (x) => {
        bar(x, 0.1, 2, 1.4);
        bar(x, -1.8, 0.4, 2);
      },
    });
  }
  if (growth.bridges.length > 0) {
    shapes.push({
      text: "change together",
      draw: (x) => {
        context.strokeStyle = "#a8e4ff";
        context.lineWidth = unit * 0.6;
        context.beginPath();
        context.arc(x, unit * 0.9, unit * 1.4, Math.PI, 0);
        context.stroke();
      },
    });
  }
  if (growth.functions > 0) {
    shapes.push({
      text: `${grouped(growth.functions)} ${functionWord(growth.functions)}`,
      draw: (x) => {
        context.fillStyle = "#ffb04a";
        for (const right of [-0.7, 0.7]) bar(x + right * unit, -0.8, 0.8, 1.6);
      },
    });
  }
  shapes.push({
    text: "lines removed",
    draw: (x) => {
      if (growth.island.streams.length > 0) context.fillStyle = "#4fb2ea";
      for (const [right, down] of PIECES) {
        context.fillRect(x + right * unit, down * unit, unit * 0.8, unit * 0.8);
      }
    },
  });
  if (growth.crowned.size > 0) {
    shapes.push({
      text: "most changed",
      draw: (x) => {
        context.beginPath();
        context.moveTo(x, -unit * 1.9);
        context.lineTo(x + unit * 1.2, 0);
        context.lineTo(x, unit * 1.9);
        context.lineTo(x - unit * 1.2, 0);
        context.fill();
      },
    });
  }
  if (growth.fresh.size > 0) {
    shapes.push({
      text: "this week",
      draw: (x) => {
        context.fillStyle = "#ffc873";
        context.fillRect(x - square / 2, -square / 2, square, square);
      },
    });
  }
  context.textAlign = "right";
  for (const [index, { text, draw }] of shapes.entries()) {
    const y = height - margin - (shapes.length - index - 0.5) * line;
    context.fillStyle = "#dfe8fb";
    context.fillText(text, width - margin - unit * 4, y);
    context.save();
    context.translate(0, y);
    draw(width - margin - square / 2);
    context.restore();
  }
  context.textBaseline = "alphabetic";
}
