import { readFile } from "node:fs/promises";
import { expect, finishedRun, test } from "./helpers";

const PLACES: Record<string, string[]> = {
  Mission: [],
  Flight: [],
  Analysis: ["Overview", "Orbital mechanics", "Relative motion", "Navigation", "Guidance", "Docking", "Errors and uncertainty", "Constraints", "Experimental results"],
  Spacecraft: [],
  "Research Lab": ["Overview", "Scenarios", "Experiments", "Results", "Reports", "Model and limits", "Documentation", "Library"],
};

test("every page opens from the navigation", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("navigation", { name: "Main" });
  for (const [place, tabs] of Object.entries(PLACES)) {
    const link = main.getByRole("link", { name: place });
    await link.click();
    await expect(link).toHaveAttribute("aria-current", /page|true/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    for (const name of tabs) {
      const tab = page.getByRole("navigation", { name: place }).getByRole("link", { name, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("heading", { level: 1 })).not.toBeEmpty();
    }
  }
});

test("addresses from before the redesign still lead somewhere", async ({ page }) => {
  for (const [old, now] of [["/mission", "/flight"], ["/orbital", "/analysis/orbital-mechanics"], ["/scenarios", "/lab/scenarios"], ["/results", "/lab/results"], ["/learn/kalman", "/lab/learn/kalman"]]) {
    await page.goto(old);
    expect(new URL(page.url()).pathname).toBe(now);
  }
});

test("a new student starts in Guided mode, and the mode changes no value", async ({ page }) => {
  const run = await finishedRun(page, "guidance-comparison");
  await page.goto(`/flight?run=${run.id}`);
  const mode = (name: string) => page.getByRole("banner").getByRole("radio", { name });
  await expect(mode("Guided")).toBeChecked();
  const essentials = page.getByRole("region", { name: "Essential readings" });
  await expect(essentials).toContainText("Distance to target");
  await expect(page.getByRole("button", { name: "Stop the run" })).toHaveCount(0);
  const strip = page.getByRole("slider", { name: "Mission time" });
  await strip.focus();
  await page.keyboard.press("End");
  const t = await strip.getAttribute("aria-valuenow");
  const text = await essentials.innerText();
  const range = Number(text.match(/Distance to target\s*([\d.,]+)/)![1].replaceAll(",", ""));

  await mode("Engineering").click();
  await expect(page.getByRole("button", { name: "Stop the run" })).toBeVisible();
  expect(await strip.getAttribute("aria-valuenow")).toBe(t);
  const full = await page.getByRole("group", { name: "Main readings" }).getByText("Separation", { exact: true }).locator("../..").innerText();
  expect(Math.abs(Number(full.match(/[\d,]+\.\d+/)![0].replaceAll(",", "")) - range)).toBeLessThan(0.51);

  // The choice is remembered.
  await page.reload();
  await expect(mode("Engineering")).toBeChecked();
});

test("a value explains itself", async ({ page }) => {
  const run = await finishedRun(page, "guidance-comparison");
  await page.goto(`/flight?run=${run.id}`);
  await page.getByRole("region", { name: "Essential readings" }).getByRole("button", { name: /Closing speed/ }).click();
  const card = page.getByRole("dialog");
  for (const part of [/Why it matters/i, /Now/i, /Exact definition|Definition/i, /m\/s/]) await expect(card).toContainText(part);
});

test("a closed side pane cannot be reached with the keyboard, an open one can", async ({ page }) => {
  await finishedRun(page, "guidance-comparison");
  await page.goto("/analysis/navigation");
  const closed = page.locator("#right [inert]");
  await expect(closed).toHaveCount(1);
  await page.getByRole("button", { name: "Readings" }).click();
  await expect(closed).toHaveCount(0);
  await expect(page.locator("#right")).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Readings" }).click();
  await expect(closed).toHaveCount(1);
});

test("no page scrolls sideways", async ({ page }) => {
  const run = await finishedRun(page, "guidance-comparison");
  await page.goto(`/flight?run=${run.id}`);
  for (const path of ["/", "/flight", "/spacecraft", "/lab/reports", "/lab/scenarios", ...["orbital-mechanics", "relative-motion", "navigation", "guidance", "docking", "uncertainty", "constraints"].map((p) => `/analysis/${p}`)]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    // Side panes and charts appear once the flight is loaded.
    await page.waitForTimeout(700);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
});

test("a chart can be enlarged", async ({ page }) => {
  const run = await finishedRun(page, "guidance-comparison");
  await page.goto(`/flight?run=${run.id}`);
  await page.goto("/analysis/guidance");
  await page.getByRole("button", { name: "Enlarge Tracking error" }).click();
  await expect(page.getByRole("dialog").getByRole("img", { name: /^Tracking error over time/ }).locator("canvas")).toBeVisible();
});

test("spacecraft components are explained and shown on the model", async ({ page }) => {
  await page.goto("/spacecraft");
  const list = page.getByRole("navigation", { name: "Components" });
  await list.getByRole("button", { name: "Thrusters" }).click();
  const text = page.getByRole("article");
  await expect(text).toContainText("Simplified");
  await expect(text).toContainText("420");
  await text.getByText("How the engine models it").click();
  await expect(text).toContainText("No single thrusters");
  await page.getByRole("radio", { name: "Meridian, the target" }).click();
  await list.getByRole("button", { name: "Radiators" }).click();
  await expect(text).toContainText("Drawn only");
  await page.getByRole("radio", { name: "Axes and attitude" }).click();
  await expect(page.getByRole("img", { name: /^Orientation error over time/ }).locator("canvas")).toBeVisible();
  // The clip comes from the engine and plays by itself.
  const time = page.getByRole("slider", { name: "Time", exact: true });
  await expect.poll(async () => Number(await time.inputValue())).toBeGreaterThan(5);
});

test("a question of the lab opens a plan, runs it and keeps the result", async ({ page }) => {
  await page.goto("/lab");
  await page.getByRole("link", { name: /Which control law needs the least propellant/ }).click();
  await expect(page.getByRole("button", { name: "Run 25 simulations" })).toBeVisible();
  for (const law of ["PID", "LQR", "MPC"]) await page.getByRole("checkbox", { name: law, exact: true }).uncheck();
  await page.getByLabel("Seeds per case").fill("2");
  await page.getByLabel("Seeds per case").press("Tab");
  await page.getByRole("button", { name: "Run 4 simulations" }).click();
  await expect(page).toHaveURL(/experiment=/);
  await expect(page.locator("main")).toContainText(/2 of 2.*2 of 2/s);
  await page.goto("/analysis/experiments");
  await expect(page.locator("main")).toContainText("Guidance comparison case");
});

test("the model page runs the checks of the engine", async ({ page }) => {
  await page.goto("/lab/model");
  await expect(page.getByRole("region", { name: "The engine checks itself" })).toContainText("6 of 6 within limits");
  await expect(page.getByRole("heading", { name: "Sensors" })).toBeVisible();
});

test("without runs, pages say what to do and invent nothing", async ({ page }) => {
  await page.goto("/lab/results");
  await expect(page.locator("main")).toContainText("No results yet");
  await page.goto("/flight");
  await expect(page.locator("main")).toContainText("Nothing is flying yet");
  await page.goto("/");
  await expect(page.locator("main")).toContainText("No mission passed yet");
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
  await page.getByRole("button", { name: /Simplified rendezvous/ }).click();
  await page.getByRole("button", { name: "Set parameters" }).click();
  await page.getByRole("button", { name: /^Orbit of Meridian/ }).click();
  const ecc = page.getByLabel("Eccentricity");
  await ecc.fill("0.2");
  await ecc.press("Tab");
  await expect(page.locator("main")).toContainText(/perigee|below/i);
  await ecc.fill("0.001");
  await ecc.press("Tab");
  await expect(page.locator("main")).toContainText("Valid scenario");
  await page.getByRole("button", { name: "Review", exact: true }).last().click();
  await page.getByLabel("Name").fill("Browser test");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/open=/);
  await page.reload();
  const options = page.getByRole("button", { name: "Options for Browser test", exact: true });
  await expect(options).toBeVisible();
  await options.click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete scenario" }).click();
  await expect(options).toHaveCount(0);
  // Still open in the builder, so it can fly.
  await page.getByRole("navigation", { name: "Steps" }).getByRole("button", { name: /Review/ }).click();
  await page.getByRole("button", { name: "Launch" }).click();
  await expect(page).toHaveURL(/\/flight/);
  await expect(page.getByRole("banner")).toContainText("Browser test");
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

test("visitors learn when flights are deleted, and old ones are not linked", async ({ page }) => {
  await finishedRun(page);
  const note = "Flights are deleted 30 days after launch.";
  await page.goto("/lab/results");
  await expect(page.locator("main")).toContainText(note);
  await page.goto("/settings");
  await expect(page.locator("main")).toContainText(note);
  await page.evaluate(() => {
    const best = (days: number) => ({ value: 1, shown: `${days} days`, label: "Best", run: "a".repeat(32), at: new Date(Date.now() - days * 86_400_000).toISOString() });
    const record = (days: number) => ({ attempts: 1, passed: true, grade: 1, best: best(days), last: null, laws: [] });
    const state = { records: { "first-orbit": record(31), "closing-the-gap": record(29) }, milestones: {}, seen: [], plans: {} };
    localStorage.setItem("odyssey.progress", JSON.stringify({ state, version: 1 }));
  });
  await page.goto("/");
  const progress = page.getByRole("region", { name: "Your progress" });
  await expect(progress).toContainText(note);
  await expect(progress.getByRole("link", { name: "29 days" })).toBeVisible();
  await expect(progress.getByText("31 days")).toBeVisible();
  await expect(progress.getByRole("link", { name: "31 days" })).toHaveCount(0);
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

test.describe("wrong addresses", () => {
  // The browser itself logs the 404 as an error.
  test.use({ problems: [] as string[] });
  test("lead to a page with a way back", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    for (const path of ["/missions/none", "/lab/learn/none", "/analysis/none", "/nowhere"]) {
      expect((await page.goto(path))!.status()).toBe(404);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("There is no page at this address");
    }
    await page.getByRole("link", { name: "All missions" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Six missions to a docking");
    expect(errors).toEqual([]);
  });
});
