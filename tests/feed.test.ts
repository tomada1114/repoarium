import { describe, expect, it, vi } from "vitest";

import { Feed, type Message } from "../src/feed.js";
import type { Update } from "../src/report.js";

const snapshot = { at: 0, islands: [], navigators: [] };
const update = (at: number): Update => ({ ...snapshot, at, changes: [] });

describe("Feed", () => {
  it("sends the world, then what is new, and survives a failed look", async () => {
    const look = vi
      .fn<(now: number) => Promise<Update | undefined>>()
      .mockResolvedValue(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("gone"))
      .mockResolvedValueOnce(update(3));
    const feed = new Feed({ snapshot: () => snapshot, look }, () => 7, 1);
    const got: Message[] = [];
    const leave = feed.subscribe((message) => got.push(message));
    await vi.waitFor(() => {
      expect(got).toEqual([snapshot, update(3)]);
    });
    expect(look).toHaveBeenCalledWith(7);
    leave();
  });

  it("gives a page that comes during a look only the finished world", async () => {
    let islands = 0;
    let finish = (): void => undefined;
    const look = vi
      .fn<(now: number) => Promise<Update | undefined>>()
      .mockResolvedValue(undefined)
      .mockImplementationOnce(async () => {
        islands = 1;
        await new Promise<void>((resolve) => (finish = resolve));
        return update(1);
      });
    const feed = new Feed(
      { snapshot: () => ({ ...snapshot, at: islands }), look },
      () => 0,
      1,
    );
    const leaveFirst = feed.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(look).toHaveBeenCalled();
    });
    const got: Message[] = [];
    const leaveSecond = feed.subscribe((message) => got.push(message));
    finish();
    await vi.waitFor(() => {
      expect(look.mock.calls.length).toBeGreaterThan(2);
    });
    expect(got).toEqual([{ ...snapshot, at: 1 }]);
    leaveFirst();
    leaveSecond();
  });

  it("stops looking once every page has left", async () => {
    const look = vi.fn(() => Promise.resolve(undefined));
    const feed = new Feed({ snapshot: () => snapshot, look }, () => 0, 1);
    const send = vi.fn();
    feed.subscribe(send)();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(look).toHaveBeenCalledOnce();
    expect(send).not.toHaveBeenCalled();
  });
});
