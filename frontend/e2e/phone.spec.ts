import { expect, finishedRun, test } from "./helpers";

test("pages fit a phone", async ({ page }) => {
  const run = await finishedRun(page);
  for (const path of ["/", "/missions/docking", "/flight", "/spacecraft", "/analysis", "/analysis/uncertainty", "/analysis/constraints", "/analysis/experiments", "/analysis/orbital-mechanics", "/analysis/relative-motion", "/analysis/navigation", "/analysis/guidance", "/analysis/docking", "/lab", "/lab/experiments", "/lab/model", "/lab/scenarios", "/lab/results", `/lab/results/${run.id}`, "/lab/reports", "/lab/library", "/lab/learn", "/lab/learn/elements", "/settings"]) {
    await page.goto(path);
    await expect(page.locator("main")).not.toBeEmpty();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide, `${path} is wider than the screen`).toBeLessThanOrEqual(0);
  }
});

test("readings open as a drawer, and the bar at the bottom changes the page", async ({ page }) => {
  const run = await finishedRun(page);
  await page.goto(`/flight?run=${run.id}`);
  // Everything needed to fly is on the screen.
  for (const name of ["Play", "Skip to the end"]) await expect(page.getByRole("region", { name: "Timeline" }).getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "All readings" }).first().click();
  await expect(page.getByRole("dialog")).toContainText("Separation");
  await page.keyboard.press("Escape");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Lab" }).click();
  await page.getByRole("navigation", { name: "Research Lab" }).getByRole("link", { name: "Results" }).click();
  await expect(page).toHaveURL(/\/lab\/results/);
  await expect(page.getByRole("table").getByRole("link", { name: run.name })).toBeVisible();
});
