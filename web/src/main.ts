import type { Snapshot, Update } from "../../src/report.js";
import { growthScript, LIVE_LOOP, liveScript, trialScript } from "./core/demo.js";
import { createRandom, lerp, smooth } from "./core/maths.js";
import { closeUpAt, isStill, Present } from "./core/present.js";
import {
  cameraState,
  navigatorState,
  type CameraState,
  type Script,
} from "./core/world.js";
import { Stage } from "./view/stage.js";
import { drawTitle } from "./view/title.js";
import { encodeImage, encodeVideo } from "./view/video.js";

/** `now` is this computer; the others are made up. */
type Mode = "now" | "growth" | "live" | "trial";

const NAMES_SHOWN_FOR = 10;
/** Seconds the picture stays behind, so that a report arrives before its moment. */
const DELAY = 3;
const FRAME = 1 / 30;
/** Milliseconds between two looks at whether a still world moves again. */
const STILL_PAUSE = 250;
const TURN_SECONDS = 0.7;
const ISLAND_HALF = 8;
const CLOSE_HALF = 4.6;
const TRIALS = 10;
const NOTICE_WITHIN = 30;

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`#${id} is missing from the page.`);
  return found;
}

const world = element("world", HTMLCanvasElement);
const overlay = element("overlay", HTMLCanvasElement);
const names = element("names", HTMLDivElement);
const status = element("status", HTMLParagraphElement);
const overlayContext = overlay.getContext("2d");

const query = new URLSearchParams(location.search);
const frozenAt = query.has("at") ? Number(query.get("at")) : undefined;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Seconds on a clock that never jumps. */
const now = (): number => performance.now() / 1000;

interface View {
  readonly island: number | undefined;
  readonly close: boolean;
  /** Quarter turns from the default angle. */
  readonly turns: number;
}

const OVERVIEW: View = { island: undefined, close: false, turns: 0 };

class Page {
  private mode: Mode;
  private script: Script;
  private stage: Stage;
  private startedAt = now();
  private view = OVERVIEW;
  private from: CameraState;
  private movedAt = -Infinity;
  private namesUntil = 0;
  private labels: HTMLSpanElement[] = [];
  private present: Present | undefined;
  private epoch = 0;
  private closeUp: number | undefined;
  private touchedAt = -Infinity;
  private isDirty = true;
  private trial: { readonly starts: readonly number[]; readonly noticed: number[] };

  constructor(mode: Mode) {
    this.trial = { starts: trialStarts(), noticed: [] };
    this.mode = mode;
    this.script = this.scriptFor(mode);
    this.stage = new Stage(world, this.script);
    this.from = this.target();
    this.enter(mode, false);
  }

  private scriptFor(mode: Mode): Script {
    switch (mode) {
      case "now":
        return this.present?.script() ?? EMPTY;
      case "growth":
        return growthScript();
      case "live":
        return liveScript();
      case "trial":
        return trialScript(this.trial.starts);
    }
  }

  enter(mode: Mode, rebuild = true): void {
    this.mode = mode;
    if (rebuild) {
      if (mode === "trial") this.trial = { starts: trialStarts(), noticed: [] };
      this.script = this.scriptFor(mode);
      this.stage.setScript(this.script);
    }
    this.startedAt = now();
    this.view = OVERVIEW;
    this.from = this.target();
    this.movedAt = -Infinity;
    document.body.dataset["mode"] = mode;
    this.labels = this.script.islands.map(({ name }) => {
      const label = document.createElement("span");
      label.textContent = name;
      return label;
    });
    names.replaceChildren(...this.labels);
    this.touch();
    status.textContent =
      mode === "trial"
        ? "Leave this window at the edge of your view and do something else. " +
          "Press Space or click here the moment someone starts working."
        : "";
  }

  /** Somebody is looking: names appear, and the camera is theirs for a while. */
  touch(): void {
    this.namesUntil = now() + NAMES_SHOWN_FOR;
    this.touchedAt = now();
    this.isDirty = true;
  }

  /** The world of this computer, as the command first saw it. */
  open(snapshot: Snapshot): void {
    this.present = new Present(snapshot);
    this.epoch = snapshot.at;
    this.enter("now");
  }

  update(update: Update): void {
    if (this.present === undefined || this.mode !== "now") return;
    const count = this.script.islands.length;
    this.present.apply(update, this.time());
    this.script = this.present.script();
    this.stage.setScript(this.script);
    for (const { name } of this.script.islands.slice(count)) this.addLabel(name);
    this.isDirty = true;
  }

  private addLabel(name: string): void {
    const label = document.createElement("span");
    label.textContent = name;
    this.labels.push(label);
    names.append(label);
  }

  isReal(): boolean {
    return this.mode === "now";
  }

  /** Whether the next picture would be the same as the one on screen. */
  isStill(): boolean {
    return (
      this.mode === "now" &&
      !this.isDirty &&
      now() > this.namesUntil + 1 &&
      now() > this.movedAt + 2 &&
      isStill(this.script, this.time())
    );
  }

  private time(): number {
    if (this.mode === "now") return Date.now() / 1000 - this.epoch - DELAY;
    if (frozenAt !== undefined) return frozenAt;
    const elapsed = now() - this.startedAt;
    if (this.mode === "live") return elapsed % LIVE_LOOP;
    if (this.mode === "growth") return Math.min(elapsed, this.script.duration);
    return elapsed;
  }

  private target(): CameraState {
    const base = cameraState(this.script.camera, 0);
    const island =
      this.view.island === undefined
        ? undefined
        : this.script.islands[this.view.island];
    const turn = base.turn + this.view.turns * 90;
    if (island === undefined) return { ...base, turn };
    return {
      x: island.x,
      y: island.y + 0.6,
      z: island.z,
      half: this.view.close ? CLOSE_HALF : ISLAND_HALF,
      turn,
    };
  }

  private camera(t: number): CameraState {
    if (this.mode === "growth") return cameraState(this.script.camera, t);
    const to = this.target();
    const moved = calm ? 1 : smooth(this.movedAt, this.movedAt + TURN_SECONDS, now());
    return {
      x: lerp(this.from.x, to.x, moved),
      y: lerp(this.from.y, to.y, moved),
      z: lerp(this.from.z, to.z, moved),
      half: lerp(this.from.half, to.half, moved),
      turn: lerp(this.from.turn, to.turn, moved),
    };
  }

  private look(view: View): void {
    if (this.mode === "growth") return;
    this.from = this.camera(this.time());
    this.view = view;
    this.movedAt = now();
  }

  /** Moves in for a commit, and out again, unless somebody is using the camera. */
  private direct(t: number): void {
    if (this.mode !== "now" || calm) return;
    const isFree = now() > this.touchedAt + 30;
    const wanted = isFree ? closeUpAt(this.script, t) : undefined;
    if (wanted === this.closeUp) return;
    const mine = this.view.island === this.closeUp;
    this.closeUp = wanted;
    if (wanted !== undefined) this.look({ ...this.view, island: wanted, close: false });
    else if (mine) this.look({ ...this.view, island: undefined });
  }

  turn(quarter: number): void {
    this.look({ ...this.view, turns: this.view.turns + quarter });
  }

  back(): void {
    this.look(
      this.view.close
        ? { ...this.view, close: false }
        : { ...this.view, island: undefined },
    );
  }

  click(x: number, y: number): void {
    if (this.mode === "trial") {
      this.notice();
      return;
    }
    this.closeUp = undefined;
    const island = this.stage.islandAt(x, y);
    if (island === undefined) this.back();
    else this.look({ ...this.view, island, close: this.view.island === island });
  }

  /** Records that the viewer saw somebody start to work. */
  notice(): void {
    if (this.mode !== "trial") return;
    const t = this.time();
    const index = this.trial.starts.findLastIndex((start) => start <= t);
    if (index < 0 || this.trial.noticed[index] !== undefined) return;
    this.trial.noticed[index] = t - (this.trial.starts[index] ?? t);
    status.textContent = `${String(index + 1)} of ${String(TRIALS)}: noticed.`;
  }

  private reportTrial(t: number): void {
    const last = this.trial.starts.at(-1) ?? 0;
    if (this.mode !== "trial" || t < last + NOTICE_WITHIN) return;
    const seconds = this.trial.starts.map((_, index) => this.trial.noticed[index]);
    const missed = seconds.filter((s) => s === undefined || s > NOTICE_WITHIN).length;
    status.textContent =
      `Missed ${String(missed)} of ${String(TRIALS)} (more than 3 fails). ` +
      `Seconds: ${seconds.map((s) => s?.toFixed(1) ?? "–").join(", ")}`;
  }

  resize(): void {
    this.isDirty = true;
    this.stage.resize(innerWidth, innerHeight, Math.min(devicePixelRatio, 2));
    overlay.width = innerWidth * Math.min(devicePixelRatio, 2);
    overlay.height = innerHeight * Math.min(devicePixelRatio, 2);
  }

  frame(): void {
    const t = this.time();
    this.isDirty = false;
    this.direct(t);
    this.stage.render(t, this.camera(t));
    if (overlayContext !== null) {
      drawTitle(
        overlayContext,
        this.mode === "growth" ? t : 0,
        overlay.width,
        overlay.height,
      );
    }
    this.reportTrial(t);
    // The made-up day starts over behind a short blink.
    world.style.opacity =
      this.mode === "live" && frozenAt === undefined
        ? String(Math.min(1, t / 0.5, (LIVE_LOOP - t) / 0.5))
        : "1";
    this.placeNames();
    this.sayWhoWorks(t);
    document.body.dataset["ready"] = "true";
  }

  /** The one line of text in the world. */
  private sayWhoWorks(t: number): void {
    if (this.mode !== "now") return;
    status.dataset["visible"] = String(now() < this.namesUntil);
    if (this.script.islands.length === 0) return;
    const busy = new Set<string>();
    for (const navigator of this.script.navigators) {
      const island = this.script.islands[navigator.island];
      if (island === undefined) continue;
      const state = navigatorState(island, navigator, t);
      if (state !== undefined && state.condition !== "resting") busy.add(island.name);
    }
    const line = busy.size === 0 ? "All quiet" : `Working on ${[...busy].join(", ")}`;
    if (status.textContent !== line) status.textContent = line;
  }

  private placeNames(): void {
    const visible =
      (this.mode === "live" || this.mode === "now") && now() < this.namesUntil;
    names.dataset["visible"] = String(visible);
    for (const [index, label] of this.labels.entries()) {
      const island = this.script.islands[index];
      if (island === undefined) continue;
      const at = this.stage.project(island.x, island.y - 4.5, island.z);
      label.style.transform = `translate(${String(at.x)}px, ${String(at.y)}px) translate(-50%, 0)`;
    }
  }
}

const EMPTY: Script = {
  duration: Infinity,
  islands: [],
  births: [],
  commits: [],
  overcharges: [],
  navigators: [],
  camera: [{ at: 0, x: 0, y: 1.6, z: 0, half: 16, turn: 45 }],
  finale: Infinity,
};

/** Ten moments that nobody can guess. */
function trialStarts(): number[] {
  const random = createRandom(Math.floor(Math.random() * 1e9));
  const starts: number[] = [];
  let at = 5;
  for (let index = 0; index < TRIALS; index += 1) {
    at += 10 + random() * 35;
    starts.push(at);
    at += NOTICE_WITHIN;
  }
  return starts;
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

async function exportWith(
  button: HTMLButtonElement,
  work: () => Promise<void>,
): Promise<void> {
  const label = button.textContent;
  button.disabled = true;
  try {
    await work();
    status.textContent = "Saved to your downloads.";
  } catch {
    status.textContent = "This browser could not encode it. Try a recent Chrome.";
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

function initialMode(): Mode {
  const asked = query.get("mode");
  if (asked === "growth" || asked === "live" || asked === "trial") return asked;
  return "now";
}

/** Reads one JSON document a line until the command stops. */
async function follow(token: string): Promise<void> {
  const response = await fetch("/world", {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok || response.body === null) throw new Error("No world here.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  let isOpen = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (text + value).split("\n");
    text = lines.pop() ?? "";
    for (const line of lines) {
      if (isOpen) page.update(JSON.parse(line) as Update);
      else page.open(JSON.parse(line) as Snapshot);
      isOpen = true;
    }
  }
}

async function showThisComputer(): Promise<void> {
  const token = location.hash.slice(1);
  if (token === "") {
    status.textContent = "Open the address that repoarium printed in the terminal.";
    return;
  }
  try {
    await follow(token);
  } catch {
    // Said below: either way there is nothing more to come.
  }
  document.body.dataset["over"] = "true";
  status.textContent = "repoarium has stopped. Run it again and open the new address.";
}

const page = new Page(initialMode());
page.resize();

addEventListener("resize", () => {
  page.resize();
});
world.addEventListener("pointermove", () => {
  page.touch();
});
world.addEventListener("click", (event) => {
  page.click(event.clientX, event.clientY);
});
addEventListener("keydown", (event) => {
  page.touch();
  if (event.key === "Escape") page.back();
  if (event.key === "ArrowLeft") page.turn(-1);
  if (event.key === "ArrowRight") page.turn(1);
  if (event.key === " " && !(event.target instanceof HTMLButtonElement)) page.notice();
});

const onClick = (id: string, action: (button: HTMLButtonElement) => void): void => {
  const button = element(id, HTMLButtonElement);
  button.addEventListener("click", () => {
    action(button);
  });
};
onClick("growth", () => {
  page.enter("growth");
});
onClick("live", () => {
  page.enter("live");
});
onClick("turn", () => {
  page.turn(1);
});
onClick("video", (button) => {
  void exportWith(button, async () => {
    const video = await encodeVideo(growthScript(), (share) => {
      button.textContent = `${String(Math.round(share * 100))}%`;
    });
    save(video, "repoarium.mp4");
  });
});
onClick("image", (button) => {
  void exportWith(button, async () => {
    save(await encodeImage(growthScript(), 20), "repoarium.png");
  });
});

let drawnAt = -Infinity;
const loop = (): void => {
  if (page.isStill()) {
    setTimeout(loop, STILL_PAUSE);
    return;
  }
  // A demo is judged and recorded at full speed; the real world runs all day.
  if (!page.isReal() || now() - drawnAt > FRAME * 0.9) {
    drawnAt = now();
    page.frame();
  }
  if (frozenAt === undefined || page.isReal()) requestAnimationFrame(loop);
};
loop();
if (page.isReal()) void showThisComputer();
