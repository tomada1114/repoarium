import path from "node:path";

import { field, listField, textField } from "./json.js";
import { recordTime, type Act, type Action, type AgentRecord } from "./record.js";

const TOOLS: ReadonlyMap<string, { readonly act: Act; readonly key?: string }> =
  new Map([
    ["Read", { act: "read", key: "file_path" }],
    ["Edit", { act: "write", key: "file_path" }],
    ["MultiEdit", { act: "write", key: "file_path" }],
    ["Write", { act: "write", key: "file_path" }],
    ["NotebookEdit", { act: "write", key: "notebook_path" }],
    ["Bash", { act: "execute" }],
    ["Grep", { act: "search" }],
    ["Glob", { act: "search" }],
    ["WebSearch", { act: "search" }],
    ["WebFetch", { act: "search" }],
  ]);

function toAction(block: unknown, cwd: string | undefined): Action | undefined {
  if (textField(block, "type") !== "tool_use") return undefined;
  const name = textField(block, "name") ?? "";
  const tool =
    TOOLS.get(name) ??
    (name.startsWith("mcp__") ? { act: "search" as const } : undefined);
  if (tool === undefined) return undefined;
  const file =
    tool.key === undefined ? undefined : textField(field(block, "input"), tool.key);
  if (file !== undefined && path.isAbsolute(file)) {
    return { act: tool.act, target: { kind: "file", path: file } };
  }
  return {
    act: tool.act,
    target: cwd === undefined ? undefined : { kind: "folder", path: cwd },
  };
}

/** Takes the allowed fields out of one line of a Claude Code session file. */
export function readClaudeRecord(value: unknown): AgentRecord | undefined {
  const type = textField(value, "type");
  // Titles, links and other bookkeeping are also appended long after the work.
  if (type !== "assistant" && type !== "user") return undefined;
  const at = recordTime(value);
  if (at === undefined) return undefined;
  const folder = textField(value, "cwd");
  const cwd = folder !== undefined && path.isAbsolute(folder) ? folder : undefined;
  if (type === "user") {
    const reply = field(value, "isMeta") === true ? undefined : "running";
    return { at, cwd, actions: [], reply, small: undefined };
  }
  const message = field(value, "message");
  const stop = textField(message, "stop_reason");
  return {
    at,
    cwd,
    actions: listField(message, "content").flatMap(
      (block) => toAction(block, cwd) ?? [],
    ),
    reply:
      stop === undefined || stop === "tool_use" || stop === "pause_turn"
        ? "running"
        : "ended",
    small: undefined,
  };
}
