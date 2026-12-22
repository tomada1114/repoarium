import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import path from "node:path";

import { HistoryIncompleteError, NoHistoryError, NotARepositoryError } from "./git.js";
import type { Message } from "./report.js";
import type { Source } from "./snapshot.js";

/** The only address the server ever listens on. */
export const LOOPBACK = "127.0.0.1";

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "media-src blob:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

export class PageMissingError extends Error {
  readonly code = "ERR_PAGE_MISSING" as const;

  constructor() {
    super("The page is missing from this installation. Reinstall repoarium.");
    this.name = "PageMissingError";
  }
}

export class ListenError extends Error {
  readonly code = "ERR_LISTEN" as const;
  readonly port: number;

  constructor(port: number, cause: unknown) {
    super(`Could not listen on ${LOOPBACK}:${String(port)}.`, { cause });
    this.name = "ListenError";
    this.port = port;
  }
}

interface Asset {
  readonly body: Buffer;
  readonly type: string;
}

/**
 * Reads the page once, so a request can only name a file that was there at start
 * and never reaches the file system.
 */
function loadAssets(webRoot: string): ReadonlyMap<string, Asset> {
  const assets = new Map<string, Asset>();
  let files: string[];
  try {
    files = readdirSync(webRoot, { recursive: true, encoding: "utf8" });
  } catch {
    throw new PageMissingError();
  }
  for (const file of files) {
    const type = CONTENT_TYPES[path.extname(file)];
    if (type === undefined) continue;
    const url = `/${file.split(path.sep).join("/")}`;
    assets.set(url, { body: readFileSync(path.join(webRoot, file)), type });
  }
  const index = assets.get("/index.html");
  if (index === undefined) throw new PageMissingError();
  assets.set("/", index);
  return assets;
}

function isSame(given: string, expected: string): boolean {
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.byteLength === b.byteLength && timingSafeEqual(a, b);
}

/** What may be said about a failure; any other message may carry a path. */
export function reasonOf(error: unknown): string {
  return error instanceof NotARepositoryError ||
    error instanceof NoHistoryError ||
    error instanceof HistoryIncompleteError
    ? error.message
    : "Could not read this repository.";
}

/** One JSON document a line: progress, and then the history. */
async function answer(response: ServerResponse, source: Source): Promise<void> {
  response.writeHead(200, {
    "content-type": "application/x-ndjson",
    "cross-origin-resource-policy": "same-origin",
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  });
  const send = (message: Message): void => {
    response.write(`${JSON.stringify(message)}\n`);
  };
  try {
    const history = await source.read((share) => {
      send({ kind: "progress", share });
    });
    send({ kind: "history", history });
  } catch (error) {
    send({ kind: "failed", reason: reasonOf(error) });
  }
  response.end();
}

export interface RunningServer {
  /** Holds the token after `#`, which a browser keeps to itself. */
  readonly url: string;
  readonly server: Server;
}

/**
 * Serves the page on the loopback address, and the history to whoever has the token.
 *
 * @param webRoot - Folder holding the built page.
 * @param port - Port to use; `0` picks a free one.
 * @param source - What the page shows.
 */
export async function startServer(
  webRoot: string,
  port: number,
  source: Source,
): Promise<RunningServer> {
  const token = randomBytes(24).toString("base64url");
  const assets = loadAssets(webRoot);
  let origin = "";

  const server = createServer((request, response) => {
    const reject = (status: number): void => {
      response.writeHead(status, { "content-type": "text/plain" }).end();
    };
    // A foreign Host means a page elsewhere resolved its own name to loopback.
    if (`http://${request.headers.host ?? ""}` !== origin) {
      reject(403);
      return;
    }
    if (request.headers.origin !== undefined && request.headers.origin !== origin) {
      reject(403);
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      reject(405);
      return;
    }
    const target = (request.url ?? "/").split("?", 1)[0] ?? "/";
    if (target === "/history") {
      // Other programs and people on this computer can reach the port as well.
      if (!isSame(request.headers.authorization ?? "", `Bearer ${token}`)) reject(401);
      else if (request.method === "HEAD") reject(405);
      else void answer(response, source);
      return;
    }
    const asset = assets.get(target);
    if (asset === undefined) {
      reject(404);
      return;
    }
    response.writeHead(200, {
      "content-type": asset.type,
      "content-length": asset.body.byteLength,
      "content-security-policy": CONTENT_SECURITY_POLICY,
      "cross-origin-opener-policy": "same-origin",
      "cross-origin-resource-policy": "same-origin",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    });
    response.end(request.method === "HEAD" ? undefined : asset.body);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", (error) => {
      reject(new ListenError(port, error));
    });
    server.listen(port, LOOPBACK, resolve);
  });
  const address = server.address();
  const actual = typeof address === "object" && address !== null ? address.port : port;
  origin = `http://${LOOPBACK}:${String(actual)}`;
  return { url: `${origin}/#${token}`, server };
}
