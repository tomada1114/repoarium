import { setTimeout as wait } from "node:timers/promises";

import type { Snapshot, Update } from "./report.js";

/** Milliseconds between the end of one look and the start of the next. */
const PAUSE = 1000;

export interface Source {
  readonly snapshot: () => Snapshot;
  readonly look: (now: number) => Promise<Update | undefined>;
}

export type Message = Snapshot | Update;

/** Hands the world to every open page, and rests while there is none. */
export class Feed {
  private readonly source: Source;
  private readonly clock: () => number;
  private readonly pause: number;
  private readonly pages = new Set<(message: Message) => void>();
  private queue: Promise<void> = Promise.resolve();
  private isWatching = false;

  /** @param clock - Seconds since 1970. */
  constructor(source: Source, clock: () => number, pause: number = PAUSE) {
    this.source = source;
    this.clock = clock;
    this.pause = pause;
  }

  /**
   * Sends the world as it is now, then each update.
   *
   * @returns A function that ends the subscription.
   */
  subscribe(send: (message: Message) => void): () => void {
    let hasLeft = false;
    // Between two looks: during one, the snapshot may hold half of its update.
    this.queue = this.queue.then(() => {
      if (hasLeft) return;
      send(this.source.snapshot());
      this.pages.add(send);
    });
    void this.watch();
    return () => {
      hasLeft = true;
      this.pages.delete(send);
    };
  }

  private async watch(): Promise<void> {
    if (this.isWatching) return;
    this.isWatching = true;
    do {
      this.queue = this.queue.then(() => this.look());
      await this.queue;
      await wait(this.pause);
    } while (this.pages.size > 0);
    this.isWatching = false;
  }

  private async look(): Promise<void> {
    try {
      const update = await this.source.look(this.clock());
      if (update !== undefined) for (const send of this.pages) send(update);
    } catch {
      // A file can vanish between two reads; the next look starts afresh.
    }
  }
}
