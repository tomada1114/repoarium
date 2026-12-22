import type { HistoryReport, Message } from "../../src/report.js";
import { PALETTES, type Palette } from "./core/colours.js";
import { demoHistory } from "./core/demo.js";
import { cameraAt, planGrowth, type CameraState, type Growth } from "./core/growth.js";
import { lerp, smooth } from "./core/maths.js";
import { occasionOf } from "./core/occasion.js";
import { drawCard } from "./view/card.js";
import { Stage } from "./view/stage.js";
import { encodeImage, encodeVideo, type Film } from "./view/video.js";

/** Seconds a move of the camera takes. */
const MOVE = 0.7;
/** Share of the whole view that is left after moving in. */
const CLOSE = 0.36;
/** Pixels that a laptop on battery still draws 60 times a second. */
const FAST_PIXELS = 3_200_000;
/** Pointer travel, in pixels, from which a press is a drag and not a click. */
const DRAG = 5;

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`#${id} is missing from the page.`);
  return found;
}

const world = element("world", HTMLCanvasElement);
const overlay = element("overlay", HTMLCanvasElement);
const status = element("status", HTMLParagraphElement);
const heading = element("name", HTMLHeadingElement);
const palette = element("palette", HTMLSelectElement);
const named = element("named", HTMLInputElement);
const overlayContext = overlay.getContext("2d");

const query = new URLSearchParams(location.search);
/** `?at=` holds the film at one moment, for looking at it closely. */
const heldAt = query.has("at") ? Number(query.get("at")) : undefined;
/** `?when=2026-04-03T18:00` shows the film as it would be at another time. */
const openedAt = query.has("when") ? new Date(query.get("when") ?? "") : new Date();
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Seconds on a clock that never jumps. */
const now = (): number => performance.now() / 1000;

/** What the user has chosen to look at, on top of where the film ends. */
interface View {
  /** Degrees from the film's last angle. */
  readonly turn: number;
  /** The place moved in to. */
  readonly close: { readonly x: number; readonly z: number } | undefined;
}

const WHOLE: View = { turn: 0, close: undefined };

class Page {
  private readonly stage = new Stage(world);
  private name = "";
  private growth: Growth | undefined;
  private startedAt = 0;
  private view = WHOLE;
  private from: CameraState | undefined;
  private movedAt = -Infinity;
  private isDirty = true;

  constructor() {
    this.stage.occasion = occasionOf(openedAt.getMonth(), openedAt.getHours());
  }

  /** @param at - The end of "this week", in seconds since 1970. */
  open(history: HistoryReport, at = openedAt.getTime() / 1000): void {
    const growth = planGrowth(history, at);
    this.name = history.name;
    heading.textContent = history.name;
    if (growth.added + growth.removed === 0) {
      status.textContent = "There are no changed lines to show in this repository.";
      return;
    }
    status.textContent = "";
    this.growth = growth;
    this.startedAt = calm ? -Infinity : now();
    this.redraw();
  }

  replay(): void {
    this.view = WHOLE;
    this.from = undefined;
    this.startedAt = now();
    status.textContent = "";
    this.redraw();
  }

  redraw(): void {
    this.isDirty = true;
  }

  film(): Film | undefined {
    if (this.growth === undefined) return undefined;
    return {
      growth: this.growth,
      palette: this.stage.palette,
      occasion: this.stage.occasion,
      name: named.checked ? this.name : undefined,
    };
  }

  paint(chosen: Palette): void {
    this.stage.palette = chosen;
    this.redraw();
  }

  private time(growth: Growth): number {
    return Math.min(heldAt ?? now() - this.startedAt, growth.duration);
  }

  private isOver(): boolean {
    return this.growth !== undefined && this.time(this.growth) >= this.growth.duration;
  }

  private target(growth: Growth): CameraState {
    const whole = cameraAt(growth, growth.duration);
    const turn = whole.turn + this.view.turn;
    const { close } = this.view;
    if (close === undefined) return { ...whole, turn };
    return { ...close, y: growth.height * 0.35, half: whole.half * CLOSE, turn };
  }

  private camera(growth: Growth, t: number): CameraState {
    if (t < growth.duration) return cameraAt(growth, t);
    const to = this.target(growth);
    const { from } = this;
    if (from === undefined || calm) return to;
    const moved = smooth(this.movedAt, this.movedAt + MOVE, now());
    return {
      x: lerp(from.x, to.x, moved),
      y: lerp(from.y, to.y, moved),
      z: lerp(from.z, to.z, moved),
      half: lerp(from.half, to.half, moved),
      turn: lerp(from.turn, to.turn, moved),
    };
  }

  private look(view: View): void {
    if (this.growth === undefined || !this.isOver()) return;
    this.from = this.camera(this.growth, this.growth.duration);
    this.view = view;
    this.movedAt = now();
  }

  /** Turns with the pointer, without easing. */
  drag(degrees: number): void {
    if (!this.isOver()) return;
    this.view = { ...this.view, turn: this.view.turn + degrees };
    this.from = undefined;
    this.redraw();
  }

  turn(degrees: number): void {
    this.look({ ...this.view, turn: this.view.turn + degrees });
  }

  back(): void {
    if (this.view.close !== undefined) this.look({ ...this.view, close: undefined });
  }

  click(x: number, y: number): void {
    if (this.growth === undefined) return;
    const at = this.stage.groundAt(x, y);
    // The coast reaches a little beyond the radius.
    const isLand = Math.hypot(at.x, at.z) < this.growth.island.radius * 1.15 + 1;
    if (isLand) this.look({ ...this.view, close: at });
    else this.back();
  }

  resize(): void {
    const pixels = Math.min(devicePixelRatio, 2);
    const affordable = Math.sqrt(FAST_PIXELS / (innerWidth * innerHeight));
    const ratio = Math.min(pixels, Math.max(1, affordable));
    this.stage.resize(innerWidth, innerHeight, ratio);
    overlay.width = innerWidth * pixels;
    overlay.height = innerHeight * pixels;
    this.redraw();
  }

  /** Draws the next picture, unless it would be the same as the last. */
  frame(): void {
    const isMoving = now() < this.movedAt + MOVE + 0.1;
    const isPlaying =
      this.growth !== undefined && heldAt === undefined && !this.isOver();
    if (!this.isDirty && !isMoving && !isPlaying) return;
    this.isDirty = isPlaying;
    const { growth } = this;
    if (growth === undefined) {
      this.stage.render(undefined, 0, { x: 0, y: 0, z: 0, half: 8, turn: 45 });
      return;
    }
    const t = this.time(growth);
    this.stage.render(growth, t, this.camera(growth, t));
    if (overlayContext !== null) {
      drawCard(overlayContext, growth, t, overlay.width, overlay.height, {
        palette: this.stage.palette,
        name: named.checked ? this.name : undefined,
      });
    }
    const isClose = this.view.close !== undefined;
    overlay.hidden = isClose;
    document.body.dataset["close"] = String(isClose);
    document.body.dataset["state"] = this.isOver() ? "done" : "playing";
  }
}

function save(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

async function saveWith(
  button: HTMLButtonElement,
  file: string,
  encode: (film: Film) => Promise<Blob>,
): Promise<void> {
  const film = page.film();
  if (film === undefined) return;
  const label = button.textContent;
  button.disabled = true;
  try {
    save(await encode(film), file);
    status.textContent = "Saved to your downloads.";
  } catch {
    status.textContent = "This browser could not encode it. Try a recent Chrome.";
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

const percent = (share: number): string => `${String(Math.round(share * 100))}%`;

function receive(message: Message): void {
  if (message.kind === "history") page.open(message.history);
  else if (message.kind === "failed") status.textContent = message.reason;
  else status.textContent = `Reading the history… ${percent(message.share)}`;
}

/** Reads one message a line until the history has arrived. */
async function readHistory(token: string): Promise<void> {
  const response = await fetch("/history", {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok || response.body === null) throw new Error("No history here.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (text + value).split("\n");
    text = lines.pop() ?? "";
    for (const line of lines) receive(JSON.parse(line) as Message);
  }
}

async function start(): Promise<void> {
  if (query.has("demo")) {
    const history = demoHistory(Number(query.get("demo")) || 120);
    page.open(history, history.commits.at(-1)?.at);
    return;
  }
  const token = location.hash.slice(1);
  if (token === "") {
    status.textContent = "Open the address that repoarium printed in the terminal.";
    return;
  }
  status.textContent = "Reading the history…";
  try {
    await readHistory(token);
  } catch {
    status.textContent =
      "repoarium has stopped. Run it again and open the new address.";
  }
}

const page = new Page();
page.resize();

for (const name of PALETTES) {
  palette.append(new Option(name.charAt(0).toUpperCase() + name.slice(1), name));
}
palette.addEventListener("change", () => {
  page.paint(PALETTES[palette.selectedIndex] ?? "languages");
});
named.addEventListener("change", () => {
  page.redraw();
});
addEventListener("resize", () => {
  page.resize();
});

let pressed: { readonly x: number; readonly y: number; last: number } | undefined;
let isDrag = false;
world.addEventListener("pointerdown", (event) => {
  world.setPointerCapture(event.pointerId);
  pressed = { x: event.clientX, y: event.clientY, last: event.clientX };
  isDrag = false;
});
world.addEventListener("pointermove", (event) => {
  if (pressed === undefined) return;
  isDrag ||= Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > DRAG;
  if (!isDrag) return;
  page.drag((pressed.last - event.clientX) * 0.35);
  pressed.last = event.clientX;
});
world.addEventListener("pointerup", (event) => {
  if (pressed !== undefined && !isDrag) page.click(event.clientX, event.clientY);
  pressed = undefined;
});
world.addEventListener("pointercancel", () => {
  pressed = undefined;
});
addEventListener("keydown", (event) => {
  if (event.key === "Escape") page.back();
  if (event.target instanceof HTMLSelectElement) return;
  if (event.key === "ArrowLeft") page.turn(-45);
  if (event.key === "ArrowRight") page.turn(45);
});

element("back", HTMLButtonElement).addEventListener("click", () => {
  page.back();
});
element("replay", HTMLButtonElement).addEventListener("click", () => {
  page.replay();
});
const video = element("video", HTMLButtonElement);
video.addEventListener("click", () => {
  void saveWith(video, "repoarium.mp4", (film) =>
    encodeVideo(film, (share) => {
      video.textContent = percent(share);
    }),
  );
});
const image = element("image", HTMLButtonElement);
image.addEventListener("click", () => {
  void saveWith(image, "repoarium.png", encodeImage);
});

const loop = (): void => {
  page.frame();
  requestAnimationFrame(loop);
};
loop();
void start();
