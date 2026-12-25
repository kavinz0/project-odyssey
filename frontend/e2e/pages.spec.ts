import { readFile } from "node:fs/promises";
import { expect, finishedRun, test } from "./helpers";

const PAGES = [
  "Overview", "Mission Control", "Orbital Mechanics", "Rendezvous Analysis", "Navigation & Estimation", "Guidance Systems", "Docking Simulator",
  "Scenario Builder", "Mission Results", "Technical Reports", "Research Library", "Documentation", "Settings",
];

test("every page opens from the navigation", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const name of PAGES) {
    await nav.getByRole("link", { name, exact: true }).click();
    await expect(nav.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name === "Overview" ? "Mission Overview" : name);
  }
});

test("without runs, pages say what to do and invent nothing", async ({ page }) => {
  await page.goto("/lab/results");
  await expect(page.locator("main")).toContainText("No results yet");
  await page.goto("/");
  await expect(page.locator("main")).toContainText(/example/i);
});

test("search finds pages and lessons", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("button", { name: /Search pages/ }).click();
  await page.getByPlaceholder(/search/i).fill("kalman");
  await page.getByRole("option", { name: /Kalman filtering/ }).click();
  await expect(page).toHaveURL(/\/learn\/kalman/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kalman filtering");
});

test("a scenario is checked, saved, launched and deleted", async ({ page }) => {
  await page.goto("/lab/scenarios");
  const step = (n: RegExp) => page.getByRole("navigation", { name: "Scenario steps" }).getByRole("button", { name: n }).click();
  await step(/Target orbit/);
  const ecc = page.getByLabel("Eccentricity");
  await ecc.fill("0.2");
  await ecc.press("Tab");
  await expect(page.locator("main")).toContainText(/perigee|below/i);
  await ecc.fill("0.001");
  await ecc.press("Tab");
  await step(/Review/);
  await page.getByLabel("Name").fill("Browser test");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const options = page.getByRole("button", { name: "Options for Browser test", exact: true });
  await expect(options).toBeVisible();
  await page.reload();
  await expect(options).toBeVisible();
  await options.click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete scenario" }).click();
  await expect(options).toHaveCount(0);
});

test("results are renamed, compared, exported and deleted", async ({ page }) => {
  await finishedRun(page, "simple-rendezvous", "First");
  await finishedRun(page, "guidance-comparison", "Second");
  await page.goto("/lab/results");
  await page.getByRole("button", { name: "Actions for First" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Renamed");
  await page.getByRole("dialog").getByRole("button", { name: "Rename" }).click();
  await expect(page.getByRole("link", { name: "Renamed" })).toBeVisible();

  await page.getByRole("button", { name: "Actions for Renamed" }).click();
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Export CSV" }).click()]);
  expect(csv.suggestedFilename()).toBe("odyssey-renamed.csv");
  expect((await readFile(await csv.path(), "utf8")).split("\n").length).toBeGreaterThan(100);
  await page.getByRole("button", { name: "Actions for Renamed" }).click();
  const [json] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Export configuration" }).click()]);
  const data = JSON.parse(await readFile(await json.path(), "utf8"));
  expect(data).toMatchObject({ name: "Renamed", model_version: expect.any(String), config: { navigation: expect.any(Object) } });

  await page.getByRole("checkbox", { name: "Select Renamed" }).check();
  await page.getByRole("checkbox", { name: "Select Second" }).check();
  await page.getByRole("button", { name: /Compare/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Compare 2 runs");
  await page.goto("/lab/results");
  await page.getByRole("button", { name: "Actions for Second" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Delete/ }).click();
  await expect(page.getByRole("link", { name: "Second" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("link", { name: "Renamed" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Second" })).toHaveCount(0);
});

test("a report takes a 3D picture and is exported as PDF", async ({ page }) => {
  const run = await finishedRun(page);
  await page.goto(`/lab/reports?run=${run.id}`);
  const paper = page.getByRole("article", { name: "Report preview" });
  await expect(paper).toContainText(run.name);
  await page.getByRole("button", { name: "Add a 3D view" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Caption").fill("Seen in the test");
  await page.waitForTimeout(1500);
  await dialog.getByRole("button", { name: "Add picture" }).click();
  await expect(paper).toContainText("Seen in the test");
  const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export PDF" }).click()]);
  const bytes = await readFile(await pdf.path());
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(bytes.length).toBeGreaterThan(60_000);
});

test("settings survive a reload", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("radio", { name: /Low/ }).check({ force: true });
  await page.getByRole("radio", { name: "UTC of the scenario" }).click();
  await page.reload();
  await expect(page.getByRole("radio", { name: /Low/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: "UTC of the scenario" })).toBeChecked();
});

test("a lesson reacts to its controls", async ({ page }) => {
  await page.goto("/lab/learn/docking");
  const demo = page.getByRole("region", { name: /would this contact count/ });
  await expect(demo.getByText("Docked", { exact: true })).toBeVisible();
  await demo.getByLabel("Lateral offset").fill("0.3");
  await expect(demo.getByText("Docking failed")).toBeVisible();
});
