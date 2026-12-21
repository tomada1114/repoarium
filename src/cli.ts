#!/usr/bin/env node

import { spawn, type ChildProcess } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { startServer, type RunningServer } from "./server.js";

export const USAGE = `Usage: repoarium [options]

Opens a cyberspace in your browser. This version shows made-up repositories only:
it reads nothing on your computer.

Options:
  --port <number>  Port on 127.0.0.1 (default: any free port).
  --no-open        Print the address instead of opening a browser.
  -h, --help       Show this help message.
`;

export type Command =
  | { readonly kind: "help" }
  | { readonly kind: "invalid"; readonly reason: string }
  | { readonly kind: "serve"; readonly port: number; readonly open: boolean };

/** Turns arguments into what to do, without doing it. */
export function parseCommand(argv: readonly string[]): Command {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: {
        help: { type: "boolean", short: "h" },
        port: { type: "string" },
        "no-open": { type: "boolean" },
      },
      strict: true,
      allowPositionals: false,
    });
    if (values.help === true) return { kind: "help" };
    const port = Number(values.port ?? "0");
    if (!/^\d+$/.test(values.port ?? "0") || port > 65_535) {
      return { kind: "invalid", reason: "--port must be a whole number up to 65535." };
    }
    return { kind: "serve", port, open: values["no-open"] !== true };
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
  try {
    const running = await startServer(host.webRoot, command.port);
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
  const { exitCode } = await run(process.argv.slice(2), {
    webRoot: fileURLToPath(new URL("web", import.meta.url)),
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
    open: (url) => {
      launch(...openerFor(process.platform, url));
    },
  });
  process.exitCode = exitCode;
}
