#!/usr/bin/env node
// Generate the copies that let Claude Code and Codex share one set of guidance.
//
// - Skills are written in `.agents/skills/`, where Codex looks, and copied byte
//   for byte to `.claude/skills/`, where Claude Code looks. A symlink would not
//   survive a fresh clone on every platform, so the copy is a committed one.
// - Sub-agent tiers arrive in `.claude/agents/*.md` from outside this repository
//   and are converted to `.codex/agents/*.toml`.
//
// `pnpm agents:check`, `tests/sync-agents.test.ts` and lefthook report drift.
import console from "node:console";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Authoring copy: what a human or an agent edits. */
export const SOURCE_DIRECTORY = ".agents/skills";

/** Generated copy: committed, never hand-edited. */
export const MIRROR_DIRECTORY = ".claude/skills";

/** Sub-agent tiers in Claude Code's format. */
export const CLAUDE_AGENTS_DIRECTORY = ".claude/agents";

/** The same tiers in Codex's format: committed, never hand-edited. */
export const CODEX_AGENTS_DIRECTORY = ".codex/agents";

/**
 * Codex inherits the session's model, so a tier there differs by effort alone
 * and cannot reuse the effort that was chosen for a Claude model.
 *
 * @type {Readonly<Record<string, string>>}
 */
const CODEX_EFFORT = {
  architect: "high",
  executor: "medium",
  scout: "low",
  worker: "medium",
};

/**
 * One way in which the mirror disagrees with the source.
 *
 * @typedef {{ kind: "missing" | "extra" | "differs", relative: string }} TreeDifference
 */

/**
 * Error with a stable code and an actionable message.
 */
export class SyncAgentsError extends Error {
  /**
   * @param {string} code - Stable `ERR_AGENTS_*` identifier.
   * @param {string} message - Human-readable detail.
   */
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.name = "SyncAgentsError";
    this.code = code;
  }
}

/**
 * Refuse a linked skills directory before a read or write follows it.
 * @param {string} directory - Absolute directory path; may be absent.
 * @param {string} label - Repository-relative name for an actionable report.
 * @returns {void}
 */
function assertUnlinkedDirectory(directory, label) {
  try {
    if (lstatSync(directory).isSymbolicLink()) {
      throw new SyncAgentsError(
        "ERR_AGENTS_UNSUPPORTED_ENTRY",
        `${label} is a symlink.\nExpected: a real directory, so synchronizing cannot overwrite its link target.\nNext: replace the link with a real directory before running \`pnpm agents:sync\`.`,
      );
    }
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return;
    }
    throw error;
  }
}

/**
 * List every regular file under a directory, as paths relative to it.
 *
 * @param {string} directory - Absolute path to walk; may be absent.
 * @param {string} label - Repository-relative name used in error messages.
 * @returns {string[]} Sorted relative paths, using `/` separators.
 *
 * @remarks
 * Exported so `tests/sync-agents.test.ts` can exercise its recursion, its
 * missing-directory tolerance and its unsupported-entry error directly,
 * rather than only indirectly through {@link diffTrees}.
 */
export function listFiles(directory, label) {
  assertUnlinkedDirectory(directory, label);
  /** @type {string[]} */
  const files = [];
  /** @type {(current: string, prefix: string) => void} */
  const visit = (current, prefix) => {
    /** @type {import("node:fs").Dirent[]} */
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        return;
      }
      throw error;
    }
    for (const entry of entries) {
      const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        visit(path.join(current, entry.name), relative);
      } else if (entry.isFile()) {
        files.push(relative);
      } else {
        throw new SyncAgentsError(
          "ERR_AGENTS_UNSUPPORTED_ENTRY",
          `${label}/${relative} is neither a file nor a directory.\n` +
            "Expected: real files only, so both copies work from a fresh clone.\n" +
            "Actual: a symlink, socket, or device entry.\n" +
            `Next: replace it with a real file under ${SOURCE_DIRECTORY}/, then run \`pnpm agents:sync\`.`,
        );
      }
    }
  };
  visit(directory, "");
  return files.sort();
}

/**
 * Compare two files byte for byte.
 *
 * @param {string} left - Absolute path.
 * @param {string} right - Absolute path.
 * @returns {boolean} True when the contents are identical.
 */
function sameContents(left, right) {
  return readFileSync(left).equals(readFileSync(right));
}

/**
 * Report every way in which the mirror disagrees with the source tree.
 *
 * @param {string} sourceDirectory - Absolute path of the authoring tree.
 * @param {string} mirrorDirectory - Absolute path of the generated tree.
 * @returns {TreeDifference[]} Empty when the two trees are identical.
 */
export function diffTrees(sourceDirectory, mirrorDirectory) {
  const sourceFiles = listFiles(sourceDirectory, SOURCE_DIRECTORY);
  const mirrorFiles = new Set(listFiles(mirrorDirectory, MIRROR_DIRECTORY));

  /** @type {TreeDifference[]} */
  const differences = [];
  for (const relative of sourceFiles) {
    if (!mirrorFiles.has(relative)) {
      differences.push({ kind: "missing", relative });
      continue;
    }
    mirrorFiles.delete(relative);
    if (
      !sameContents(
        path.join(sourceDirectory, relative),
        path.join(mirrorDirectory, relative),
      )
    ) {
      differences.push({ kind: "differs", relative });
    }
  }
  for (const relative of [...mirrorFiles].sort()) {
    differences.push({ kind: "extra", relative });
  }
  return differences;
}

/**
 * Remove a directory once nothing is left in it, and its emptied parents.
 *
 * @param {string} directory - Absolute path that may now be empty.
 * @param {string} stopAt - Absolute path to keep, however empty.
 * @returns {void}
 */
function pruneEmptyDirectories(directory, stopAt) {
  let current = directory;
  while (current.startsWith(stopAt) && current !== stopAt) {
    if (readdirSync(current).length > 0) {
      return;
    }
    rmSync(current, { recursive: true });
    current = path.dirname(current);
  }
}

/**
 * Make the mirror a byte-identical copy of the source tree.
 *
 * @param {string} sourceDirectory - Absolute path of the authoring tree.
 * @param {string} mirrorDirectory - Absolute path of the generated tree.
 * @returns {TreeDifference[]} The differences that were repaired.
 */
export function syncTrees(sourceDirectory, mirrorDirectory) {
  const differences = diffTrees(sourceDirectory, mirrorDirectory);
  // Deletions run before copies. A path that changed kind — a mirror file
  // where the source now has a directory, or the reverse — is reported as one
  // `extra` and one `missing`, and copying first would hit the stale entry
  // (`EISDIR`, or `ENOTDIR` from `mkdirSync`) instead of replacing it.
  for (const { kind, relative } of differences) {
    if (kind !== "extra") {
      continue;
    }
    const target = path.join(mirrorDirectory, relative);
    rmSync(target);
    pruneEmptyDirectories(path.dirname(target), mirrorDirectory);
  }
  for (const { kind, relative } of differences) {
    if (kind === "extra") {
      continue;
    }
    const target = path.join(mirrorDirectory, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(path.join(sourceDirectory, relative), target);
  }
  return differences;
}

/**
 * Refuse to run against a repository that has no authoring tree.
 *
 * @param {string} sourceDirectory - Absolute path of the authoring tree.
 * @returns {void}
 */
export function assertSourceDirectory(sourceDirectory) {
  let isDirectory = false;
  try {
    isDirectory = statSync(sourceDirectory).isDirectory();
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
      throw error;
    }
  }
  if (!isDirectory) {
    throw new SyncAgentsError(
      "ERR_AGENTS_SOURCE_MISSING",
      `the skills source tree is absent.\n` +
        `Expected: ${SOURCE_DIRECTORY}/ to be a directory.\n` +
        "Actual: no such directory.\n" +
        `Next: restore ${SOURCE_DIRECTORY}/ from version control.`,
    );
  }
}

/**
 * Convert one Claude Code tier file to a Codex agent definition.
 *
 * @param {string} name - Tier name, the file's stem.
 * @param {string} source - Contents of the `.md` file.
 * @returns {string} Contents of the `.toml` file.
 */
export function toCodexAgent(name, source) {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source);
  const folded = /^description: >-?\n((?: {2}.*\n?)+)/m.exec(match?.[1] ?? "");
  const effort = CODEX_EFFORT[name];
  if (match === null || folded === null || effort === undefined) {
    throw new SyncAgentsError(
      "ERR_AGENTS_TIER_FORMAT",
      `${CLAUDE_AGENTS_DIRECTORY}/${name}.md cannot be converted.\n` +
        "Expected: a known tier with frontmatter and a folded description.\n" +
        "Next: regenerate the tier, or add its effort to CODEX_EFFORT.",
    );
  }
  const description = (folded[1] ?? "")
    .trim()
    .split(/\s+/)
    .join(" ")
    // A folded line that ends in a hyphen is a word the formatter split.
    .replace(/(\w)- (?=\w)/g, "$1-")
    .replace(/^\w+ at \w+ effort, the /, "The ");
  const body = (match[2] ?? "").trim();
  if (/["\\]/.test(description) || body.includes("\\") || body.includes('"""')) {
    throw new SyncAgentsError(
      "ERR_AGENTS_TIER_FORMAT",
      `${CLAUDE_AGENTS_DIRECTORY}/${name}.md uses a character TOML would need escaped.\n` +
        "Next: extend toCodexAgent in scripts/sync-agents.mjs to escape it.",
    );
  }
  return (
    `# Generated from ${CLAUDE_AGENTS_DIRECTORY}/${name}.md by \`pnpm agents:sync\`.\n` +
    `name = "${name}"\n` +
    `description = "${description}"\n` +
    `model_reasoning_effort = "${effort}"\n` +
    `developer_instructions = """\n${body}\n"""\n`
  );
}

/**
 * Bring `.codex/agents/` in line with `.claude/agents/`, or only compare.
 *
 * @param {string} root - Repository root.
 * @param {boolean} write - Whether to repair what differs.
 * @returns {string[]} Repository-relative paths that differed.
 */
export function syncCodexAgents(root, write) {
  /** @type {Map<string, string>} */
  const expected = new Map();
  for (const file of listFiles(
    path.join(root, CLAUDE_AGENTS_DIRECTORY),
    CLAUDE_AGENTS_DIRECTORY,
  )) {
    const name = path.basename(file, ".md");
    const source = readFileSync(path.join(root, CLAUDE_AGENTS_DIRECTORY, file), "utf8");
    expected.set(`${name}.toml`, toCodexAgent(name, source));
  }
  const directory = path.join(root, CODEX_AGENTS_DIRECTORY);
  const present = new Set(listFiles(directory, CODEX_AGENTS_DIRECTORY));
  /** @type {string[]} */
  const changed = [];
  for (const [file, text] of expected) {
    const target = path.join(directory, file);
    if (present.delete(file) && readFileSync(target, "utf8") === text) {
      continue;
    }
    changed.push(`${CODEX_AGENTS_DIRECTORY}/${file}`);
    if (write) {
      mkdirSync(directory, { recursive: true });
      writeFileSync(target, text);
    }
  }
  for (const file of present) {
    changed.push(`${CODEX_AGENTS_DIRECTORY}/${file}`);
    if (write) {
      rmSync(path.join(directory, file));
    }
  }
  return changed;
}

/**
 * Render a drift report for `--check`.
 *
 * @param {readonly TreeDifference[]} differences - Non-empty difference list.
 * @returns {string} The full multi-line error message.
 */
export function formatDrift(differences) {
  const detail = differences
    .map(({ kind, relative }) => `  ${kind}: ${MIRROR_DIRECTORY}/${relative}`)
    .join("\n");
  return (
    `ERR_AGENTS_DRIFT: ${MIRROR_DIRECTORY}/ is not a copy of ${SOURCE_DIRECTORY}/.\n` +
    `Expected: a byte-identical mirror of ${SOURCE_DIRECTORY}/.\n` +
    `Actual:\n${detail}\n` +
    "Next: run `pnpm agents:sync`."
  );
}

/**
 * Mirror the tree, or report drift without writing anything.
 *
 * @param {readonly string[]} argv - Arguments after the script name.
 * @param {string} [root] - Repository root; defaults to this checkout.
 * @returns {number} Process exit code.
 */
export function main(argv, root = ROOT) {
  const check = argv.includes("--check");
  const unknown = argv.filter((argument) => argument !== "--check");
  if (unknown.length > 0) {
    console.error(
      `ERR_AGENTS_ARGUMENT: unknown option: ${unknown.join(" ")}\n` +
        "Expected: no arguments, or --check.\n" +
        "Next: run `pnpm agents:sync` or `pnpm agents:check`.",
    );
    return 2;
  }

  const sourceDirectory = path.join(root, SOURCE_DIRECTORY);
  const mirrorDirectory = path.join(root, MIRROR_DIRECTORY);
  try {
    for (const relative of [SOURCE_DIRECTORY, MIRROR_DIRECTORY]) {
      const parent = path.dirname(relative);
      assertUnlinkedDirectory(path.join(root, parent), parent);
    }
    assertSourceDirectory(sourceDirectory);
    if (check) {
      const differences = diffTrees(sourceDirectory, mirrorDirectory);
      if (differences.length > 0) {
        console.error(formatDrift(differences));
        return 1;
      }
      const stale = syncCodexAgents(root, false);
      if (stale.length > 0) {
        console.error(
          `ERR_AGENTS_DRIFT: ${stale.join(", ")} does not match ${CLAUDE_AGENTS_DIRECTORY}/.\n` +
            "Next: run `pnpm agents:sync`.",
        );
        return 1;
      }
      console.log(
        `agents:check: ${MIRROR_DIRECTORY}/ and ${CODEX_AGENTS_DIRECTORY}/ are in sync.`,
      );
      return 0;
    }
    const repaired = syncTrees(sourceDirectory, mirrorDirectory);
    console.log(
      repaired.length === 0
        ? `agents:sync: ${MIRROR_DIRECTORY}/ was already in sync.`
        : `agents:sync: updated ${String(repaired.length)} path(s) in ${MIRROR_DIRECTORY}/.`,
    );
    for (const { kind, relative } of repaired) {
      console.log(`- ${kind}: ${relative}`);
    }
    for (const file of syncCodexAgents(root, true)) {
      console.log(`- regenerated: ${file}`);
    }
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return error instanceof SyncAgentsError ? 2 : 1;
  }
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
