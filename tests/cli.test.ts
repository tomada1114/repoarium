import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { agentHomes, launch, openerFor, parseCommand, run, USAGE } from "../src/cli.js";
import { FolderError } from "../src/locate.js";

describe("parseCommand", () => {
  it.each([["--help"], ["-h"]])("shows help on %s", (flag) => {
    expect(parseCommand([flag])).toEqual({ kind: "help" });
  });

  it("serves on a free port and opens the browser by default", () => {
    expect(parseCommand([])).toEqual({
      kind: "serve",
      folders: [],
      port: 0,
      open: true,
    });
  });

  it("takes a port and leaves the browser alone when asked", () => {
    expect(parseCommand(["a", "--port", "4000", "--no-open", "b"])).toEqual({
      kind: "serve",
      folders: ["a", "b"],
      port: 4000,
      open: false,
    });
  });

  it.each([
    { argv: ["inspect"], folders: [] },
    { argv: ["inspect", "a", "../b"], folders: ["a", "../b"] },
  ])("inspects $folders on $argv", ({ argv, folders }) => {
    expect(parseCommand(argv)).toEqual({ kind: "inspect", folders });
  });

  it.each([
    { argv: ["inspect", "--port", "1"] },
    { argv: ["inspect", "--no-open"] },
    { argv: ["--unknown"] },
    { argv: ["--help=false"] },
    { argv: ["--port"] },
    { argv: ["--port", ""] },
    { argv: ["--port=-1"] },
    { argv: ["--port", "1.5"] },
    { argv: ["--port", "65536"] },
  ])("rejects $argv", ({ argv }) => {
    expect(parseCommand(argv).kind).toBe("invalid");
  });
});

describe("agentHomes", () => {
  it.each([
    [{}, "/home/me/.claude", "/home/me/.codex"],
    [{ CLAUDE_CONFIG_DIR: "", CODEX_HOME: "" }, "/home/me/.claude", "/home/me/.codex"],
    [{ CLAUDE_CONFIG_DIR: "/c", CODEX_HOME: "/x" }, "/c", "/x"],
  ])("follows %j", (env, claudeHome, codexHome) => {
    expect(agentHomes(env, "/home/me")).toEqual({ claudeHome, codexHome });
  });
});

describe("openerFor", () => {
  it.each([
    ["darwin", "open"],
    ["win32", "cmd"],
    ["linux", "xdg-open"],
  ])("uses the opener of %s", (platform, command) => {
    const [actual, args] = openerFor(platform, "http://127.0.0.1:1/");
    expect(actual).toBe(command);
    expect(args.at(-1)).toBe("http://127.0.0.1:1/");
  });
});

describe("launch", () => {
  it("runs the program with its arguments", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "repoarium-launch-"));
    const made = path.join(root, "made");
    launch(process.execPath, ["-e", "fs.writeFileSync(process.argv[1], '')", made]);
    await vi.waitFor(() => {
      expect(existsSync(made)).toBe(true);
    }, 10_000);
    rmSync(root, { recursive: true, force: true });
  });

  it("survives a computer without the program", async () => {
    const child = launch("repoarium-no-such-program", []);
    expect(child.listenerCount("error")).toBe(1);
    expect(await once(child, "error")).toMatchObject([{ code: "ENOENT" }]);
  });
});

describe("run", () => {
  let webRoot: string;

  beforeEach(() => {
    webRoot = mkdtempSync(path.join(tmpdir(), "repoarium-cli-"));
  });

  afterEach(() => {
    rmSync(webRoot, { recursive: true, force: true });
  });

  const snapshot = { at: 1, islands: [], navigators: [] };
  const world = {
    snapshot: () => snapshot,
    look: vi.fn(() => Promise.resolve(undefined)),
  };
  const host = () => ({
    webRoot,
    out: vi.fn(),
    err: vi.fn(),
    open: vi.fn(),
    look: vi.fn(() => Promise.resolve(world)),
    clock: () => 1,
  });

  it("prints help to standard output", async () => {
    const around = host();
    expect(await run(["--help"], around)).toEqual({ exitCode: 0 });
    expect(around.out).toHaveBeenCalledWith(USAGE);
  });

  it("explains a bad option on standard error and exits with 2", async () => {
    const around = host();
    expect(await run(["--nope"], around)).toEqual({ exitCode: 2 });
    expect(around.err).toHaveBeenCalledOnce();
    expect(around.out).not.toHaveBeenCalled();
  });

  it("prints the snapshot as JSON and starts nothing", async () => {
    const around = host();
    expect(await run(["inspect", "folder"], around)).toEqual({ exitCode: 0 });
    expect(around.look).toHaveBeenCalledWith(["folder"]);
    // What the page is sent a moment later belongs to the output as well.
    expect(world.look).toHaveBeenCalledWith(1);
    expect(JSON.parse(String(around.out.mock.calls[0]?.[0]))).toEqual(snapshot);
    expect(around.open).not.toHaveBeenCalled();
  });

  it.each([
    ["a folder it cannot read", new FolderError(new Error("/private/path"))],
    ["anything else", new Error("/private/path")],
  ])("exits with 1 on %s without repeating what was read", async (_label, error) => {
    const around = host();
    around.look.mockRejectedValue(error);
    expect(await run(["inspect"], around)).toEqual({ exitCode: 1 });
    expect(around.out).not.toHaveBeenCalled();
    expect(around.err).toHaveBeenCalledOnce();
    expect(around.err).not.toHaveBeenCalledWith(expect.stringContaining("/private"));
  });

  it("exits with 1 when the page is missing", async () => {
    const around = host();
    expect(await run([], around)).toEqual({ exitCode: 1 });
    expect(around.open).not.toHaveBeenCalled();
  });

  it.each([
    { argv: [], opened: 1 },
    { argv: ["--no-open"], opened: 0 },
  ])("serves the page and opens $opened browser windows for $argv", async (row) => {
    writeFileSync(path.join(webRoot, "index.html"), "page");
    const around = host();
    const { exitCode, running } = await run(row.argv, around);
    running?.server.close();
    expect(exitCode).toBe(0);
    expect(around.out).toHaveBeenCalledWith(
      expect.stringContaining(running?.url ?? "-"),
    );
    expect(around.open).toHaveBeenCalledTimes(row.opened);
  });
});
