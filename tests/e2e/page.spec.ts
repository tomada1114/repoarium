import { readFileSync, statSync } from "node:fs";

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

const body = (page: Page) => page.locator("body");

test("plays by itself and ends with the buttons", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/?demo=3");
  await expect(body(page)).toHaveAttribute("data-state", "playing");
  await expect(page.getByRole("button", { name: "Save video" })).toBeHidden();
  await expect(body(page)).toHaveAttribute("data-state", "done", { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Save video" })).toBeVisible();
  await page.getByRole("button", { name: "Replay" }).click();
  await expect(body(page)).toHaveAttribute("data-state", "playing");
  expect(problems).toEqual([]);
});

test("opens on the finished island when motion is unwelcome", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?demo=300");
  await expect(body(page)).toHaveAttribute("data-state", "done", { timeout: 3000 });
});

test("moves in on a click, and a visible button leads back", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/?demo=300&at=99");
  await expect(body(page)).toHaveAttribute("data-state", "done");
  const back = page.getByRole("button", { name: "Whole island" });
  await expect(back).toBeHidden();
  await page.mouse.click(640, 330);
  await expect(back).toBeVisible();
  await back.click();
  await expect(back).toBeHidden();
  await page.mouse.click(640, 330);
  await expect(back).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(back).toBeHidden();
  expect(problems).toEqual([]);
});

test("reads the history with the token and shows how far it is", async ({ page }) => {
  const problems = watch(page);
  await page.route("**/history", async (route) => {
    expect(route.request().headers()["authorization"]).toBe("Bearer token");
    const history = {
      name: "lantern",
      seed: 1,
      files: [{ folder: 0, language: "rust", role: "code", functions: 12 }],
      commits: [{ at: 1, changes: [[0, 40, 2]] }],
    };
    const lines = [
      { kind: "progress", share: 0.5 },
      { kind: "history", history },
    ];
    await route.fulfill({
      body: lines.map((line) => `${JSON.stringify(line)}\n`).join(""),
    });
  });
  await page.goto("/#token");
  await expect(page.locator("#name")).toHaveText("lantern");
  await expect(page.locator("#status")).toBeEmpty();
  expect(problems).toEqual([]);
});

test("says why there is nothing to show", async ({ page }) => {
  await page.route("**/history", (route) =>
    route.fulfill({
      body: `${JSON.stringify({ kind: "failed", reason: "Nothing here." })}\n`,
    }),
  );
  await page.goto("/#token");
  await expect(page.locator("#status")).toHaveText("Nothing here.");
});

test("asks for the printed address when the token is missing", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#status")).toContainText("printed in the terminal");
  await expect(page.locator("#status")).toBeVisible();
});

test("saves the video as a file", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/?demo=3&at=99");
  const download = page.waitForEvent("download", { timeout: 200_000 });
  await page.getByRole("button", { name: "Save video" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("repoarium.mp4");
  expect(statSync(await file.path()).size).toBeGreaterThan(100_000);
  expect(problems).toEqual([]);
});

test("looks different at another time, and the same at the same one", async ({
  page,
}) => {
  const picture = async (when: string): Promise<Buffer> => {
    await page.goto(`/?demo=30&at=99&when=${when}`);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save image" }).click();
    return readFileSync(await (await download).path());
  };
  const winter = await picture("2026-12-21T20:00");
  expect((await picture("2026-12-21T20:00")).equals(winter)).toBe(true);
  expect((await picture("2026-12-21T12:00")).equals(winter)).toBe(false);
  expect((await picture("2026-04-05T20:00")).equals(winter)).toBe(false);
});

test("writes the name into the image only when asked to", async ({ page }) => {
  await page.goto("/?demo=30&at=99");
  const save = async (): Promise<Buffer> => {
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save image" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("repoarium.png");
    return readFileSync(await file.path());
  };
  const plain = await save();
  expect((await save()).equals(plain)).toBe(true);
  await page.getByLabel("Name in picture").check();
  expect((await save()).equals(plain)).toBe(false);
});
