import { open, readdir, stat, type FileHandle } from "node:fs/promises";
import path from "node:path";

import { readClaudeRecord } from "./claude.js";
import { readCodexRecord } from "./codex.js";
import { parseLine } from "./json.js";
import type { AgentRecord } from "./record.js";

export type Agent = "claude-code" | "codex";

export interface SessionFile {
  readonly agent: Agent;
  readonly file: string;
  readonly size: number;
  /** Seconds since 1970. */
  readonly changed: number;
}

export interface Session {
  readonly agent: Agent;
  /** Name of the session's file, which is unique and never changes. */
  readonly id: string;
  readonly small: boolean;
  /** Records from the start and the end of the file, for finding repositories. */
  readonly edges: readonly AgentRecord[];
  /** Records since the time asked for, oldest first. */
  readonly recent: readonly AgentRecord[];
}

async function listJsonl(root: string): Promise<string[]> {
  try {
    const names = await readdir(root, { recursive: true, encoding: "utf8" });
    return names
      .filter((name) => name.endsWith(".jsonl"))
      .map((name) => path.join(root, name));
  } catch {
    return [];
  }
}

/** The file as it is now, or `undefined` when it is gone. */
export async function sizeOf({
  agent,
  file,
}: Pick<SessionFile, "agent" | "file">): Promise<SessionFile | undefined> {
  try {
    const { size, mtimeMs } = await stat(file);
    return { agent, file, size, changed: mtimeMs / 1000 };
  } catch {
    return undefined;
  }
}

/** Every session file of both agents. A missing folder is an agent not in use. */
export async function listSessionFiles(
  claudeHome: string,
  codexHome: string,
): Promise<SessionFile[]> {
  const roots: readonly (readonly [Agent, string])[] = [
    ["claude-code", path.join(claudeHome, "projects")],
    ["codex", path.join(codexHome, "sessions")],
    ["codex", path.join(codexHome, "archived_sessions")],
  ];
  const found = await Promise.all(
    roots.map(async ([agent, root]) =>
      Promise.all(
        (await listJsonl(root)).map(
          async (file) => (await sizeOf({ agent, file })) ?? [],
        ),
      ),
    ),
  );
  return found.flat(2);
}

const FIRST_WINDOW = 64 * 1024;
const LARGEST_HEAD = 4 * 1024 * 1024;
const LARGEST_TAIL = 64 * 1024 * 1024;

async function readBytes(
  handle: FileHandle,
  from: number,
  to: number,
): Promise<Buffer> {
  const buffer = Buffer.alloc(Math.max(0, to - from));
  let filled = 0;
  while (filled < buffer.length) {
    const { bytesRead } = await handle.read(
      buffer,
      filled,
      buffer.length - filled,
      from + filled,
    );
    if (bytesRead === 0) break;
    filled += bytesRead;
  }
  return buffer.subarray(0, filled);
}

/** Whole lines only: the last one may still be being written. */
function wholeLines(bytes: Buffer, fromStart: boolean): string[] {
  const newline = 0x0a;
  const start = fromStart ? 0 : bytes.indexOf(newline) + 1;
  const end = bytes.lastIndexOf(newline);
  if (end < start) return [];
  return bytes.toString("utf8", start, end).split("\n");
}

/**
 * Reads the start of a session file and as much of its end as reaches back to
 * `since`. Lines can be megabytes long, so both windows grow until they hold enough.
 */
export async function readSession(
  { agent, file, size, changed }: SessionFile,
  since: number,
): Promise<Session | undefined> {
  const extract = agent === "codex" ? readCodexRecord : readClaudeRecord;
  const take = (bytes: Buffer, fromStart: boolean): AgentRecord[] =>
    wholeLines(bytes, fromStart).flatMap((line) => extract(parseLine(line)) ?? []);

  let handle: FileHandle;
  try {
    handle = await open(file, "r");
  } catch {
    return undefined;
  }
  try {
    let head: AgentRecord[] = [];
    for (let window = FIRST_WINDOW; ; window *= 8) {
      head = take(await readBytes(handle, 0, Math.min(window, size)), true);
      const placed = head.some(({ cwd }) => cwd !== undefined);
      if (placed || window >= size || window >= LARGEST_HEAD) break;
    }
    let tail: AgentRecord[] = [];
    for (let window = FIRST_WINDOW; ; window *= 4) {
      const from = Math.max(0, size - window);
      tail = take(await readBytes(handle, from, size), from === 0);
      const oldest = tail[0]?.at ?? Infinity;
      const enough = changed < since || oldest < since;
      if (enough || from === 0 || window >= LARGEST_TAIL) break;
    }
    const nested = file.split(path.sep).includes("subagents");
    return {
      agent,
      id: path.basename(file, ".jsonl"),
      small: agent === "codex" ? head.some(({ small }) => small === true) : nested,
      edges: [...head, ...tail],
      recent: tail.filter(({ at }) => at >= since),
    };
  } catch {
    return undefined;
  } finally {
    await handle.close();
  }
}
