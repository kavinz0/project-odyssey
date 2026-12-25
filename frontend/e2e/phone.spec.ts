import { expect, finishedRun, test } from "./helpers";

test("pages fit a phone", async ({ page }) => {
  const run = await finishedRun(page);
  for (const path of ["/", "/flight", "/analysis/orbital-mechanics", "/analysis/relative-motion", "/analysis/navigation", "/analysis/guidance", "/analysis/docking", "/lab/scenarios", "/lab/results", `/lab/results/${run.id}`, "/lab/reports", "/lab/library", "/lab/learn", "/lab/learn/elements", "/settings"]) {
    await page.goto(path);
    await expect(page.locator("main")).not.toBeEmpty();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide, `${path} is wider than the screen`).toBeLessThanOrEqual(0);
  }
});

test("navigation and telemetry open as drawers", async ({ page }) => {
  const run = await finishedRun(page);
  await page.goto(`/flight?run=${run.id}`);
  await page.getByRole("button", { name: "Telemetry" }).first().click();
  await expect(page.getByRole("dialog")).toContainText("Separation");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /navigation|menu/i }).first().click();
  await page.getByRole("dialog").getByRole("link", { name: "Mission Results" }).click();
  await expect(page).toHaveURL(/\/results/);
  await expect(page.getByRole("table").getByRole("link", { name: run.name })).toBeVisible();
});
