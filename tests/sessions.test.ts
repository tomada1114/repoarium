import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createLocator, findCheckouts } from "../src/locate.js";
import { listSessionFiles, readSession, type SessionFile } from "../src/sessions.js";

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "repoarium-sessions-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(name: string, content: string): string {
  const file = path.join(root, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

const line = (at: number, type: string, payload: unknown = {}): string =>
  `${JSON.stringify({ timestamp: new Date(at * 1000).toISOString(), type, payload })}\n`;

async function only(): Promise<SessionFile> {
  const [file] = await listSessionFiles(root, root);
  if (file === undefined) throw new Error("No session file was written.");
  return file;
}

describe("listSessionFiles", () => {
  it("finds the files of both agents and nothing else", async () => {
    write("projects/p/one.jsonl", "");
    write("projects/p/one/subagents/agent-1.jsonl", "");
    write("projects/p/one/subagents/agent-1.meta.json", "");
    write("sessions/2026/12/21/two.jsonl", "");
    write("archived_sessions/three.jsonl", "");
    write("history.jsonl", "");
    const found = await listSessionFiles(root, root);
    expect(found.map(({ agent, file }) => [agent, path.basename(file)]).sort()).toEqual(
      [
        ["claude-code", "agent-1.jsonl"],
        ["claude-code", "one.jsonl"],
        ["codex", "three.jsonl"],
        ["codex", "two.jsonl"],
      ],
    );
  });
});

describe("readSession", () => {
  it("sees a file grow and leaves a half-written line for later", async () => {
    const file = write(
      "sessions/live.jsonl",
      line(100, "session_meta", { cwd: "/w" }) + line(200, "a").slice(0, 20),
    );
    const first = await readSession(await only(), 0);
    expect(first?.recent.map(({ at }) => at)).toEqual([100]);

    appendFileSync(file, line(200, "a").slice(20) + line(300, "b"));
    const second = await readSession(await only(), 150);
    expect(second?.recent.map(({ at }) => at)).toEqual([200, 300]);
    expect(second?.edges[0]?.cwd).toBe("/w");
  });

  it("reaches past lines far longer than one read", async () => {
    const long = "x".repeat(300_000);
    write(
      "sessions/long.jsonl",
      line(100, "session_meta", { cwd: "/w", thread_source: "subagent", long }) +
        line(200, "a") +
        line(300, "b", { long }) +
        line(400, "c", { long }),
    );
    const session = await readSession(await only(), 150);
    expect(session?.small).toBe(true);
    expect(session?.edges.some(({ cwd }) => cwd === "/w")).toBe(true);
    expect(session?.recent.map(({ at }) => at)).toEqual([200, 300, 400]);
  });

  it("knows a Claude Code sub-agent by its folder", async () => {
    write("projects/p/one/subagents/agent-1.jsonl", "");
    expect(await readSession(await only(), 0)).toMatchObject({
      id: "agent-1",
      small: true,
      recent: [],
    });
  });

  it("survives broken lines and a file that has gone", async () => {
    const file = write("sessions/broken.jsonl", `\0\0\n{"a":\n[]\n${line(100, "a")}`);
    const listed = await only();
    expect((await readSession(listed, 0))?.recent).toHaveLength(1);
    rmSync(file);
    expect(await readSession(listed, 0)).toBeUndefined();
  });
});

describe("createLocator", () => {
  it("finds the checkout around files and folders that may be gone", () => {
    write("repo/.git/HEAD", "");
    const locate = createLocator();
    const top = path.join(root, "repo");
    const file = path.join(top, "src", "gone", "a.ts");
    expect(locate({ kind: "file", path: file })).toEqual({
      top,
      inside: "src/gone/a.ts",
    });
    expect(locate({ kind: "folder", path: top })).toEqual({ top, inside: "" });
    expect(locate({ kind: "folder", path: root })).toBeUndefined();
  });
});

describe("findCheckouts", () => {
  it("stops at checkouts and skips hidden folders and packages", async () => {
    for (const name of [
      "host/owner/one",
      "two",
      "two/inner",
      ".hidden/three",
      "node_modules/four",
      "a/b/c/d/too-deep",
    ]) {
      write(`${name}/.git/HEAD`, "");
    }
    expect((await findCheckouts(root)).sort()).toEqual([
      path.join(root, "host/owner/one"),
      path.join(root, "two"),
    ]);
  });
});
