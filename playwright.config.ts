import { defineConfig } from "@playwright/test";

const PORT = 4179;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 240_000,
  use: {
    baseURL: `http://127.0.0.1:${String(PORT)}`,
    // Installed Chrome: the bundled Chromium has no H.264 encoder.
    channel: "chrome",
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: `node dist/cli.js --no-open --port ${String(PORT)}`,
    url: `http://127.0.0.1:${String(PORT)}/`,
    reuseExistingServer: false,
    // The tests bring their own world; nobody's records are read.
    env: { CLAUDE_CONFIG_DIR: "/nonexistent", CODEX_HOME: "/nonexistent" },
  },
});
