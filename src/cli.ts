#!/usr/bin/env node

import { spawn, type ChildProcess } from "node:child_process";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { Feed, type Source } from "./feed.js";
import { FolderError } from "./locate.js";
import { World } from "./observe.js";
import { startServer, type RunningServer } from "./server.js";

export const USAGE = `Usage: repoarium [folder...] [options]
       repoarium inspect [folder...]

Opens a cyberspace in your browser in which every repository you work in with
Claude Code or Codex is an island. It reads Git and the session files of both;
it writes nothing and sends nothing. The repositories inside each folder given
are added.

Commands:
  inspect          Print, as JSON, everything the page receives.

Options:
  --port <number>  Port on 127.0.0.1 (default: any free port).
  --no-open        Print the address instead of opening a browser.
  -h, --help       Show this help message.
`;

export type Command =
  | { readonly kind: "help" }
  | { readonly kind: "invalid"; readonly reason: string }
  | { readonly kind: "inspect"; readonly folders: readonly string[] }
  | {
      readonly kind: "serve";
      readonly folders: readonly string[];
      readonly port: number;
      readonly open: boolean;
    };

/** Turns arguments into what to do, without doing it. */
export function parseCommand(argv: readonly string[]): Command {
  try {
    const { values, positionals } = parseArgs({
      args: [...argv],
      options: {
        help: { type: "boolean", short: "h" },
        port: { type: "string" },
        "no-open": { type: "boolean" },
      },
      strict: true,
      allowPositionals: true,
    });
    if (values.help === true) return { kind: "help" };
    if (positionals[0] === "inspect") {
      if (values.port !== undefined || values["no-open"] !== undefined) {
        return { kind: "invalid", reason: "inspect takes folders only." };
      }
      return { kind: "inspect", folders: positionals.slice(1) };
    }
    const port = Number(values.port ?? "0");
    if (!/^\d+$/.test(values.port ?? "0") || port > 65_535) {
      return { kind: "invalid", reason: "--port must be a whole number up to 65535." };
    }
    return {
      kind: "serve",
      folders: positionals,
      port,
      open: values["no-open"] !== true,
    };
  } catch {
    return { kind: "invalid", reason: "Unknown or incomplete option." };
  }
}

/** The platform's own "open this address" command. */
export function openerFor(platform: string, url: string): readonly [string, string[]] {
  if (platform === "darwin") return ["open", [url]];
  if (platform === "win32") return ["cmd", ["/c", "start", "", url]];
  return ["xdg-open", [url]];
}

/** Starts a program that outlives this one, and does not mind if it is missing. */
export function launch(command: string, args: readonly string[]): ChildProcess {
  const child = spawn(command, args, { stdio: "ignore", detached: true });
  // The address is printed as well, so a missing opener is not a failure.
  child.on("error", () => undefined);
  child.unref();
  return child;
}

function canonicalize(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return path.resolve(target);
  }
}

/** What the command needs from the process around it. */
export interface Host {
  readonly webRoot: string;
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
  readonly open: (url: string) => void;
  readonly look: (folders: readonly string[]) => Promise<Source>;
  /** Seconds since 1970. */
  readonly clock: () => number;
}

/** Where each agent keeps its files, which both let the user move. */
export function agentHomes(
  env: NodeJS.ProcessEnv,
  home: string,
): { readonly claudeHome: string; readonly codexHome: string } {
  const orElse = (value: string | undefined, name: string): string =>
    value === undefined || value === "" ? path.join(home, name) : value;
  return {
    claudeHome: orElse(env["CLAUDE_CONFIG_DIR"], ".claude"),
    codexHome: orElse(env["CODEX_HOME"], ".codex"),
  };
}

export interface Outcome {
  readonly exitCode: number;
  /** Present while the page is being served. */
  readonly running?: RunningServer;
}

export async function run(argv: readonly string[], host: Host): Promise<Outcome> {
  const command = parseCommand(argv);
  if (command.kind === "help") {
    host.out(USAGE);
    return { exitCode: 0 };
  }
  if (command.kind === "invalid") {
    host.err(`${command.reason} Run repoarium --help for usage.\n`);
    return { exitCode: 2 };
  }
  let world: Source;
  try {
    world = await host.look(command.folders);
    if (command.kind === "inspect") await world.look(host.clock());
  } catch (error) {
    // Any other error may carry a path or a piece of a record in its message.
    const known = error instanceof FolderError;
    host.err(`${known ? error.message : "Could not read this computer."}\n`);
    return { exitCode: 1 };
  }
  if (command.kind === "inspect") {
    host.out(`${JSON.stringify(world.snapshot(), null, 2)}\n`);
    return { exitCode: 0 };
  }
  try {
    const feed = new Feed(world, host.clock);
    const running = await startServer(host.webRoot, command.port, feed);
    host.out(`repoarium  ${running.url}  (Ctrl+C to stop)\n`);
    if (command.open) host.open(running.url);
    return { exitCode: 0, running };
  } catch (error) {
    host.err(`${error instanceof Error ? error.message : "Could not start."}\n`);
    return { exitCode: 1 };
  }
}

const entry = process.argv[1];
if (
  entry !== undefined &&
  canonicalize(entry) === canonicalize(fileURLToPath(import.meta.url))
) {
  const clock = (): number => Math.floor(Date.now() / 1000);
  const { exitCode } = await run(process.argv.slice(2), {
    webRoot: fileURLToPath(new URL("web", import.meta.url)),
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
    open: (url) => {
      launch(...openerFor(process.platform, url));
    },
    look: (folders) =>
      World.open({
        ...agentHomes(process.env, homedir()),
        folders,
        now: clock(),
      }),
    clock,
  });
  process.exitCode = exitCode;
}
