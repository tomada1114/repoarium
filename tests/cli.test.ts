import { once } from "node:events";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { launch, openerFor, parseCommand, run, USAGE } from "../src/cli.js";
import { NotARepositoryError } from "../src/git.js";
import type { HistoryReport } from "../src/report.js";

describe("parseCommand", () => {
  it.each([["--help"], ["-h"]])("shows help on %s", (flag) => {
    expect(parseCommand([flag])).toEqual({ kind: "help" });
  });

  it("shows the current folder on a free port and opens the browser by default", () => {
    expect(parseCommand([])).toEqual({
      kind: "serve",
      folder: ".",
      port: 0,
      open: true,
    });
  });

  it("takes a folder and a port, and leaves the browser alone when asked", () => {
    expect(parseCommand(["--port", "4000", "--no-open", "../b"])).toEqual({
      kind: "serve",
      folder: "../b",
      port: 4000,
      open: false,
    });
  });

  it.each([
    { argv: ["inspect"], folder: "." },
    { argv: ["inspect", "../b"], folder: "../b" },
  ])("inspects $folder on $argv", ({ argv, folder }) => {
    expect(parseCommand(argv)).toEqual({ kind: "inspect", folder });
  });

  it.each([
    { argv: ["a", "b"] },
    { argv: ["inspect", "a", "b"] },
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

  const history: HistoryReport = { name: "x", seed: 1, files: [], commits: [] };
  const host = () => ({
    webRoot,
    out: vi.fn(),
    err: vi.fn(),
    open: vi.fn(),
    look: vi.fn(() => Promise.resolve({ read: () => Promise.resolve(history) })),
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

  it("prints the history as JSON and starts nothing", async () => {
    const around = host();
    expect(await run(["inspect", "folder"], around)).toEqual({ exitCode: 0 });
    expect(around.look).toHaveBeenCalledWith("folder");
    expect(JSON.parse(String(around.out.mock.calls[0]?.at(0)))).toEqual(history);
    expect(around.open).not.toHaveBeenCalled();
  });

  it.each([
    ["inspect", "a folder outside any repository", new NotARepositoryError()],
    ["inspect", "anything else", new Error("/private/path")],
    ["--no-open", "a page without a repository", new NotARepositoryError()],
  ])("exits %s with 1 on %s, without repeating a path", async (arg, _label, error) => {
    const around = host();
    around.look.mockRejectedValue(error);
    expect(await run([arg], around)).toEqual({ exitCode: 1 });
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
