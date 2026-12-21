import { describe, expect, it } from "vitest";

import { readClaudeRecord } from "../src/claude.js";
import { readCodexRecord } from "../src/codex.js";
import { field, listField, parseLine, textField } from "../src/json.js";

const TIME = "2026-12-21T00:00:00.500Z";
const AT = 1_797_811_200.5;

describe("json", () => {
  it("reads own fields of the expected type only", () => {
    expect(field({ a: 1 }, "a")).toBe(1);
    expect(field({}, "toString")).toBeUndefined();
    expect(field(null, "a")).toBeUndefined();
    expect(field("text", "length")).toBeUndefined();
    expect(textField({ a: 1 }, "a")).toBeUndefined();
    expect(listField({ a: "no" }, "a")).toEqual([]);
  });

  it("gives nothing for a line that is not JSON", () => {
    expect(parseLine('{"cut": "o')).toBeUndefined();
    expect(parseLine("")).toBeUndefined();
  });
});

describe("readClaudeRecord", () => {
  const assistant = (
    content: unknown,
    stop: string | null = "tool_use",
    cwd: unknown = "/w/repo",
  ) =>
    readClaudeRecord({
      type: "assistant",
      timestamp: TIME,
      cwd,
      message: { stop_reason: stop, content },
    });
  const tool = (name: string, input: unknown = {}) => ({
    type: "tool_use",
    name,
    input,
  });

  it("takes nothing but time, folder, actions and the state of the reply", () => {
    expect(
      assistant([
        { type: "text", text: "hello" },
        tool("Edit", { file_path: "/w/repo/src/a.ts", new_string: "x" }),
      ]),
    ).toEqual({
      at: AT,
      cwd: "/w/repo",
      actions: [{ act: "write", target: { kind: "file", path: "/w/repo/src/a.ts" } }],
      reply: "running",
      small: undefined,
    });
  });

  it.each([
    ["Read", "read"],
    ["Write", "write"],
    ["Bash", "execute"],
    ["Grep", "search"],
    ["WebFetch", "search"],
    ["mcp__server__tool", "search"],
  ])("knows %s as %s, in the working folder when no file is named", (name, act) => {
    expect(assistant([tool(name)])?.actions).toEqual([
      { act, target: { kind: "folder", path: "/w/repo" } },
    ]);
  });

  it("ignores tools it does not know and content that is not a list", () => {
    expect(assistant([tool("SomethingNew"), 5, null])?.actions).toEqual([]);
    expect(assistant("text")?.actions).toEqual([]);
  });

  it("does not trust a relative folder or file", () => {
    const record = assistant(
      [tool("Read", { file_path: "../a" })],
      "tool_use",
      "relative",
    );
    expect(record?.cwd).toBeUndefined();
    expect(record?.actions).toEqual([{ act: "read", target: undefined }]);
  });

  it.each([
    ["end_turn", "ended"],
    ["stop_sequence", "ended"],
    ["max_tokens", "ended"],
    ["tool_use", "running"],
    ["pause_turn", "running"],
    [null, "running"],
  ])("reads the stop reason %s as %s", (stop, reply) => {
    expect(assistant([], stop)?.reply).toBe(reply);
  });

  it("starts a reply on a prompt but not on an inserted note", () => {
    const user = { type: "user", timestamp: TIME, message: { content: "hi" } };
    expect(readClaudeRecord(user)?.reply).toBe("running");
    expect(readClaudeRecord({ ...user, isMeta: true })?.reply).toBeUndefined();
  });

  it.each([
    ["another type of line", { type: "custom-title", timestamp: TIME }],
    ["a line without a time", { type: "user" }],
    ["a time that is not one", { type: "user", timestamp: "soon" }],
    ["nothing", undefined],
    ["a list", []],
  ])("gives nothing for %s", (_label, value) => {
    expect(readClaudeRecord(value)).toBeUndefined();
  });
});

describe("readCodexRecord", () => {
  const event = (payload: unknown) =>
    readCodexRecord({ type: "event_msg", timestamp: TIME, payload });
  const item = (value: unknown) =>
    event({ type: "item_completed", item: value })?.actions;
  const command = (steps: unknown, cwd = "file:///w/re%20po") =>
    item({ type: "CommandExecution", cwd, parsed_cmd: steps });
  const folder = { kind: "folder", path: "/w/re po" };

  it.each([
    ["user", false],
    ["subagent", true],
  ])("tells a session started by %s", (source, small) => {
    expect(
      readCodexRecord({
        type: "session_meta",
        timestamp: TIME,
        payload: { cwd: "/w/repo", thread_source: source, git: { branch: "x" } },
      }),
    ).toEqual({ at: AT, cwd: "/w/repo", actions: [], reply: undefined, small });
  });

  it("follows a change of folder between replies", () => {
    const payload = { cwd: "/w/other", model: "x" };
    expect(
      readCodexRecord({ type: "turn_context", timestamp: TIME, payload })?.cwd,
    ).toBe("/w/other");
  });

  it.each([
    ["task_started", "running"],
    ["task_complete", "ended"],
    ["turn_aborted", "ended"],
    ["token_count", undefined],
  ])("reads %s as a reply that is %s", (type, reply) => {
    expect(event({ type })?.reply).toBe(reply);
  });

  it("splits a command into the steps Codex recognised", () => {
    expect(
      command([
        { type: "read", cmd: "cat a", path: "src/a.ts" },
        { type: "read", cmd: "cat b", path: "/abs/b.ts" },
        { type: "list_files", cmd: "ls", path: "src" },
        { type: "search", cmd: "rg", query: "q", path: "src" },
        { type: "unknown", cmd: "make" },
      ]),
    ).toEqual([
      { act: "read", target: { kind: "file", path: "/w/re po/src/a.ts" } },
      { act: "read", target: { kind: "file", path: "/abs/b.ts" } },
      { act: "read", target: { kind: "folder", path: "/w/re po/src" } },
      { act: "search", target: folder },
      { act: "execute", target: folder },
    ]);
  });

  it("counts a command without steps as one execution", () => {
    expect(command(undefined)).toEqual([{ act: "execute", target: folder }]);
  });

  it.each([["relative"], ["file://host/share"], ["file:///bad%2Fpath"]])(
    "does not trust the folder %s",
    (cwd) => {
      expect(command([{ type: "read", path: "a" }], cwd)).toEqual([
        { act: "read", target: undefined },
      ]);
    },
  );

  it("reads changed files without their contents", () => {
    expect(
      item({ type: "FileChange", changes: { "/w/a": { unified_diff: "x" }, b: {} } }),
    ).toEqual([
      { act: "write", target: { kind: "file", path: "/w/a" } },
      { act: "write", target: undefined },
    ]);
    expect(item({ type: "FileChange" })).toEqual([]);
  });

  it("knows pictures, tools and nothing of the rest", () => {
    expect(item({ type: "ImageView", path: "/w/a.png" })).toEqual([
      { act: "read", target: { kind: "file", path: "/w/a.png" } },
    ]);
    expect(item({ type: "McpToolCall" })).toEqual([
      { act: "search", target: undefined },
    ]);
    expect(item({ type: "AgentMessage", content: "x" })).toEqual([]);
  });

  it("keeps only the time of a line it does not know", () => {
    const silent = {
      at: AT,
      cwd: undefined,
      actions: [],
      reply: undefined,
      small: undefined,
    };
    expect(
      readCodexRecord({ type: "new", timestamp: TIME, payload: { text: "x" } }),
    ).toEqual(silent);
    expect(readCodexRecord({ type: "new" })).toBeUndefined();
  });
});
