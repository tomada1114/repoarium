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
