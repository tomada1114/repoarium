import { cameraState, type Script } from "../core/world.js";
import { Stage } from "./stage.js";
import { drawTitle } from "./title.js";

const FRAMES_PER_SECOND = 30;
/** Square, because it fills the most of a phone's timeline. */
export const VIDEO_SIZE = 1080;

/** Draws frames of a script at a fixed size, away from the page. */
export class Recorder {
  readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly overlay: HTMLCanvasElement;
  private readonly overlayContext: CanvasRenderingContext2D;
  private readonly stage: Stage;
  private readonly script: Script;

  constructor(script: Script, size: number) {
    this.script = script;
    [this.canvas, this.context] = createLayer(size);
    [this.overlay, this.overlayContext] = createLayer(size);
    this.stage = new Stage(document.createElement("canvas"), script);
    this.stage.resize(size, size, 1);
  }

  draw(t: number): void {
    const size = this.canvas.width;
    this.stage.render(t, cameraState(this.script.camera, t));
    drawTitle(this.overlayContext, t, size, size);
    this.context.drawImage(this.stage.canvas, 0, 0);
    this.context.drawImage(this.overlay, 0, 0);
  }

  dispose(): void {
    this.stage.dispose();
  }
}

function createLayer(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("This browser cannot draw in 2D.");
  return [canvas, context];
}

/**
 * Encodes the script frame by frame, so a slow computer gives the same video.
 *
 * @param onProgress - Called with the share done, 0 to 1.
 */
export async function encodeVideo(
  script: Script,
  onProgress: (share: number) => void,
): Promise<Blob> {
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality } =
    await import("mediabunny");
  const recorder = new Recorder(script, VIDEO_SIZE);
  try {
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat(), target });
    const source = new CanvasSource(recorder.canvas, {
      codec: "avc",
      quality: new Quality("high"),
    });
    output.addVideoTrack(source, { frameRate: FRAMES_PER_SECOND });
    await output.start();
    const frames = Math.round(script.duration * FRAMES_PER_SECOND);
    for (let frame = 0; frame < frames; frame += 1) {
      recorder.draw(frame / FRAMES_PER_SECOND);
      await source.add(frame / FRAMES_PER_SECOND, 1 / FRAMES_PER_SECOND);
      onProgress((frame + 1) / frames);
    }
    await output.finalize();
    if (target.buffer === null) throw new Error("The encoder returned nothing.");
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    recorder.dispose();
  }
}

/** One frame as a PNG. */
export async function encodeImage(script: Script, t: number): Promise<Blob> {
  const recorder = new Recorder(script, VIDEO_SIZE);
  try {
    recorder.draw(t);
    return await new Promise((resolve, reject) => {
      recorder.canvas.toBlob((blob) => {
        if (blob === null) reject(new Error("The image could not be encoded."));
        else resolve(blob);
      }, "image/png");
    });
  } finally {
    recorder.dispose();
  }
}
