import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { HistoryIncompleteError } from "../src/git.js";
import type { HistoryReport } from "../src/report.js";
import { startServer, type RunningServer } from "../src/server.js";
import type { Source } from "../src/snapshot.js";

let root: string;
let running: RunningServer | undefined;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "repoarium-server-"));
  mkdirSync(path.join(root, "web/assets"), { recursive: true });
  writeFileSync(path.join(root, "web/index.html"), "<p>page</p>");
  writeFileSync(path.join(root, "web/assets/a.js"), "1;");
  writeFileSync(path.join(root, "web/unlisted.bin"), "x");
  writeFileSync(path.join(root, "outside.html"), "outside");
});

afterEach(() => {
  running?.server.close();
  running = undefined;
  rmSync(root, { recursive: true, force: true });
});

interface Reply {
  readonly status: number | undefined;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: string;
}

/** Sends the path as written; `fetch` would tidy it up first. */
function ask(
  target: string,
  options: { method?: string; headers?: Record<string, string> } = {},
): Promise<Reply> {
  const { port } = new URL(running?.url ?? "");
  return new Promise((resolve, reject) => {
    request(
      { host: "127.0.0.1", port, path: target, agent: false, ...options },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => (body += chunk));
        response.on("end", () => {
          resolve({ status: response.statusCode, headers: response.headers, body });
        });
      },
    )
      .on("error", reject)
      .end();
  });
}

const history: HistoryReport = { name: "x", seed: 1, files: [], commits: [] };
const source: Source = {
  read: (onProgress) => {
    onProgress(0.5);
    return Promise.resolve(history);
  },
};

const bearer = (): Record<string, string> => ({
  authorization: `Bearer ${new URL(running?.url ?? "").hash.slice(1)}`,
});

describe("startServer", () => {
  it("serves the page and its assets from the loopback address", async () => {
    running = await startServer(path.join(root, "web"), 0, source);
    expect(running.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#[\w-]{32}$/);

    const page = await ask("/?at=3");
    expect(page).toMatchObject({ status: 200, body: "<p>page</p>" });
    expect(page.headers["content-security-policy"]).toContain("default-src 'none'");
    expect((await ask("/assets/a.js")).headers["content-type"]).toMatch(/javascript/);
  });

  it("answers HEAD without a body", async () => {
    running = await startServer(path.join(root, "web"), 0, source);
    expect(await ask("/", { method: "HEAD" })).toMatchObject({ status: 200, body: "" });
  });

  it.each([
    ["a parent folder", "/../outside.html", {}, 404],
    ["an encoded parent folder", "/%2e%2e/outside.html", {}, 404],
    ["a file of an unknown type", "/unlisted.bin", {}, 404],
    ["another host name", "/", { headers: { host: "evil.example" } }, 403],
    ["another origin", "/", { headers: { origin: "https://evil.example" } }, 403],
    ["a write", "/", { method: "POST" }, 405],
  ])("refuses %s", async (_label, target, options, status) => {
    running = await startServer(path.join(root, "web"), 0, source);
    expect((await ask(target, options)).status).toBe(status);
  });

  it("sends progress and then the history to the holder of the token", async () => {
    running = await startServer(path.join(root, "web"), 0, source);
    const reply = await ask("/history", { headers: bearer() });
    expect(reply.headers["access-control-allow-origin"]).toBeUndefined();
    const lines = reply.body.trim().split("\n");
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
      { kind: "progress", share: 0.5 },
      { kind: "history", history },
    ]);
  });

  it.each([
    ["a known failure", new HistoryIncompleteError(), "partial clone"],
    ["anything else", new Error("/private/path"), "Could not read"],
  ])("explains %s without repeating a path", async (_label, error, expected) => {
    const failing: Source = { read: () => Promise.reject(error) };
    running = await startServer(path.join(root, "web"), 0, failing);
    const { body } = await ask("/history", { headers: bearer() });
    expect(JSON.parse(body)).toMatchObject({ kind: "failed" });
    expect(body).toContain(expected);
    expect(body).not.toContain("/private");
  });

  it.each([
    ["no token", {}],
    ["a wrong token", { authorization: `Bearer ${"x".repeat(32)}` }],
  ])("keeps the history from a request with %s", async (_label, headers) => {
    running = await startServer(path.join(root, "web"), 0, source);
    expect(await ask("/history", { headers })).toMatchObject({ status: 401, body: "" });
  });

  it("makes a new token at each start", async () => {
    running = await startServer(path.join(root, "web"), 0, source);
    const second = await startServer(path.join(root, "web"), 0, source);
    second.server.close();
    expect(new URL(second.url).hash).not.toBe(new URL(running.url).hash);
  });

  it.each([["missing"], ["web/assets"]])("reports a page missing at %s", async (at) => {
    await expect(startServer(path.join(root, at), 0, source)).rejects.toMatchObject({
      code: "ERR_PAGE_MISSING",
    });
  });

  it("reports a port that is taken", async () => {
    running = await startServer(path.join(root, "web"), 0, source);
    const port = Number(new URL(running.url).port);
    await expect(
      startServer(path.join(root, "web"), port, source),
    ).rejects.toMatchObject({ code: "ERR_LISTEN", port });
  });
});
