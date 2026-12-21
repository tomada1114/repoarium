import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";

import type { Target } from "./record.js";

export class FolderError extends Error {
  readonly code = "ERR_FOLDER_UNREADABLE" as const;

  constructor(cause: unknown) {
    super("A folder given on the command line could not be read.", { cause });
    this.name = "FolderError";
  }
}

export interface Located {
  /** Folder that holds `.git`. */
  readonly top: string;
  /** Path inside it, written with `/`; empty for the folder itself. */
  readonly inside: string;
}

/** Finds the checkout around a path by looking for `.git` upwards, once per folder. */
export function createLocator(): (target: Target) => Located | undefined {
  const known = new Map<string, string | undefined>();
  const topOf = (folder: string): string | undefined => {
    if (known.has(folder)) return known.get(folder);
    const parent = path.dirname(folder);
    let top: string | undefined;
    if (existsSync(path.join(folder, ".git"))) top = folder;
    else if (parent !== folder) top = topOf(parent);
    known.set(folder, top);
    return top;
  };
  return ({ kind, path: target }) => {
    const absolute = path.resolve(target);
    const top = topOf(kind === "file" ? path.dirname(absolute) : absolute);
    if (top === undefined) return undefined;
    return { top, inside: path.relative(top, absolute).split(path.sep).join("/") };
  };
}

/** Deep enough for `<root>/<host>/<owner>/<repository>`. */
const DEPTH = 4;

/** Checkouts inside a folder the user named, without looking inside a checkout. */
export async function findCheckouts(folder: string): Promise<string[]> {
  const visit = async (at: string, depth: number): Promise<string[]> => {
    if (existsSync(path.join(at, ".git"))) return [at];
    if (depth === DEPTH) return [];
    let entries;
    try {
      entries = await readdir(at, { withFileTypes: true });
    } catch (error) {
      if (depth === 0) throw new FolderError(error);
      return [];
    }
    const inner = entries.filter(
      (entry) =>
        entry.isDirectory() &&
        !entry.name.startsWith(".") &&
        entry.name !== "node_modules",
    );
    const found = await Promise.all(
      inner.map(({ name }) => visit(path.join(at, name), depth + 1)),
    );
    return found.flat();
  };
  return visit(path.resolve(folder), 0);
}
