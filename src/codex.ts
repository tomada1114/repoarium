import path from "node:path";
import { fileURLToPath } from "node:url";

import { field, listField, textField } from "./json.js";
import {
  recordTime,
  type Act,
  type Action,
  type AgentRecord,
  type Target,
} from "./record.js";

/** A folder is written as a path in one place and as a `file:` address in another. */
function toFolder(written: string | undefined): string | undefined {
  if (written === undefined) return undefined;
  if (!written.startsWith("file:")) {
    return path.isAbsolute(written) ? written : undefined;
  }
  try {
    return fileURLToPath(written);
  } catch {
    return undefined;
  }
}

const PARSED: ReadonlyMap<string, Act> = new Map([
  ["read", "read"],
  ["list_files", "read"],
  ["search", "search"],
]);

/** One command can hold several steps; Codex names the kind of each that it knows. */
function commandActions(item: unknown): Action[] {
  const cwd = toFolder(textField(item, "cwd"));
  const folder: Target | undefined =
    cwd === undefined ? undefined : { kind: "folder", path: cwd };
  const steps = listField(item, "parsed_cmd").map((step): Action => {
    const act = PARSED.get(textField(step, "type") ?? "") ?? "execute";
    const file = act === "read" ? textField(step, "path") : undefined;
    if (cwd === undefined || file === undefined) return { act, target: folder };
    const kind = textField(step, "type") === "read" ? "file" : "folder";
    return { act, target: { kind, path: path.resolve(cwd, file) } };
  });
  return steps.length > 0 ? steps : [{ act: "execute", target: folder }];
}

function fileAction(act: Act, file: string | undefined): Action {
  const known = file !== undefined && path.isAbsolute(file);
  return { act, target: known ? { kind: "file", path: file } : undefined };
}

function itemActions(item: unknown): Action[] {
  switch (textField(item, "type")) {
    case "CommandExecution":
      return commandActions(item);
    case "FileChange": {
      const changes = field(item, "changes");
      return typeof changes === "object" && changes !== null
        ? Object.keys(changes).map((file) => fileAction("write", file))
        : [];
    }
    case "ImageView":
      return [fileAction("read", textField(item, "path"))];
    case "McpToolCall":
    case "Extension":
      return [{ act: "search", target: undefined }];
    default:
      return [];
  }
}

/**
 * Takes the allowed fields out of one line of a Codex session file.
 *
 * Observed with Codex Desktop 0.179.0; a line of any other shape still tells the time.
 */
export function readCodexRecord(value: unknown): AgentRecord | undefined {
  const at = recordTime(value);
  if (at === undefined) return undefined;
  const payload = field(value, "payload");
  const silent = {
    at,
    cwd: undefined,
    actions: [],
    reply: undefined,
    small: undefined,
  };
  switch (textField(value, "type")) {
    case "session_meta":
      return {
        ...silent,
        cwd: toFolder(textField(payload, "cwd")),
        small: textField(payload, "thread_source") === "subagent",
      };
    case "turn_context":
      return { ...silent, cwd: toFolder(textField(payload, "cwd")) };
    case "event_msg":
      switch (textField(payload, "type")) {
        case "task_started":
          return { ...silent, reply: "running" };
        case "task_complete":
        case "turn_aborted":
          return { ...silent, reply: "ended" };
        case "item_completed":
          return { ...silent, actions: itemActions(field(payload, "item")) };
        default:
          return silent;
      }
    default:
      return silent;
  }
}
