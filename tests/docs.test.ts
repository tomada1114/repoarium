import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { parseJson, readKey, readString } from "../scripts/lib/json.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

describe("README's Node.js floor", () => {
  it("matches package.json's engines.node", () => {
    const readme = readFileSync(path.join(repoRoot, "README.md"), "utf8");
    const manifest = parseJson(
      readFileSync(path.join(repoRoot, "package.json"), "utf8"),
    );
    const nodeRange = readString(readKey(manifest, "engines"), "node");
    const floor = /^>=(\d+)$/.exec(nodeRange ?? "")?.[1];
    if (floor === undefined) {
      throw new Error(
        `package.json's engines.node (${String(nodeRange)}) is not a bare >=N range`,
      );
    }
    expect(readme).toContain(`Requires Node.js ${floor} or newer`);
  });
});
