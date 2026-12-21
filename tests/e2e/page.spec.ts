import { statSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

/** Fails the test on any script error or any request that leaves this computer. */
function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("request", (request) => {
    if (!/^(http:\/\/127\.0\.0\.1:|blob:|data:)/.test(request.url())) {
      problems.push(`outside request: ${request.url()}`);
    }
  });
  return problems;
}

for (const mode of ["growth", "live", "trial"]) {
  test(`draws the ${mode} world without errors`, async ({ page }) => {
    const problems = watch(page);
    await page.goto(`/?mode=${mode}&at=12`);
    await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
    expect(problems).toEqual([]);
  });
}

test("draws the world of this computer, and says when it is over", async ({ page }) => {
  const problems = watch(page);
  const island = { seed: 1, districts: [9], commits: [], pending: [] };
  const kinds = [
    "circuit-city",
    "data-forest",
    "foundry",
    "crystal-garden",
    "orbital-port",
    "archive",
    "grid",
  ];
  await page.route("**/world", async (route) => {
    expect(route.request().headers()["authorization"]).toBe("Bearer token");
    const islands = kinds.map((kind) => ({ ...island, kind, name: `the ${kind}` }));
    const body = { at: Date.now() / 1000, islands, navigators: [] };
    await route.fulfill({ body: `${JSON.stringify(body)}\n` });
  });
  await page.goto("/#token");
  await expect(page.locator("#names span")).toHaveText(
    kinds.map((kind) => `the ${kind}`),
  );
  await expect(page.locator("#status")).toContainText("has stopped");
  expect(problems).toEqual([]);
});

test("asks for the printed address when the token is missing", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#status")).toContainText("printed in the terminal");
  await expect(page.locator("#status")).toBeVisible();
});

test("saves the video as a file", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/?mode=live&at=1");
  const download = page.waitForEvent("download", { timeout: 200_000 });
  await page.getByRole("button", { name: "Save video" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("repoarium.mp4");
  expect(statSync(await file.path()).size).toBeGreaterThan(100_000);
  expect(problems).toEqual([]);
});
