import { textField } from "./json.js";

/** What an agent did, by kind of tool only. */
export type Act = "read" | "write" | "execute" | "search";

/** Where it was done: an absolute path that never leaves the server. */
export interface Target {
  readonly kind: "file" | "folder";
  readonly path: string;
}

export interface Action {
  readonly act: Act;
  readonly target: Target | undefined;
}

/** Everything that is ever taken from one line of an agent's session file. */
export interface AgentRecord {
  /** Seconds since 1970. */
  readonly at: number;
  readonly cwd: string | undefined;
  readonly actions: readonly Action[];
  /** Whether this line leaves the reply running or ends it; absent when it says neither. */
  readonly reply: "running" | "ended" | undefined;
  /** Whether the session belongs to a sub-agent; absent when the line does not say. */
  readonly small: boolean | undefined;
}

/** The `timestamp` both agents put on a line, in seconds. */
export function recordTime(value: unknown): number | undefined {
  const at = Date.parse(textField(value, "timestamp") ?? "");
  return Number.isNaN(at) ? undefined : at / 1000;
}
