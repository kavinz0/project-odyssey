import { readFile } from "node:fs/promises";
import { engineering, expect, finishedRun, seconds, test } from "./helpers";

test.beforeEach(({ page }) => engineering(page));

test("a mission starts from an example, plays, pauses, changes speed and can be stopped", async ({ page }) => {
  await page.goto("/flight");
  await expect(page.getByRole("heading", { name: "Nothing is flying yet" })).toBeVisible();
  await page.getByRole("button", { name: /Full rendezvous/ }).click();
  const timeline = page.getByRole("region", { name: "Timeline" });
  const clock = timeline.getByTitle("Simulated mission time");
  await expect(timeline.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect.poll(async () => seconds(await clock.innerText())).toBeGreaterThan(3);

  await timeline.getByRole("button", { name: "Pause" }).click();
  const held = await clock.innerText();
  await page.waitForTimeout(600);
  expect(await clock.innerText()).toBe(held);
  await timeline.getByRole("button", { name: /Step forward/ }).click();
  await expect(clock).not.toHaveText(held);

  await timeline.getByRole("combobox", { name: "Playback speed" }).click();
  await page.getByRole("option", { name: "500×" }).click();
  const before = seconds(await clock.innerText());
  await page.keyboard.press("Escape");
  await timeline.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(async () => seconds(await clock.innerText())).toBeGreaterThan(before + 300);

  await timeline.getByRole("button", { name: "Stop the run" }).click();
  await page.getByRole("button", { name: "Stop run" }).click();
  await expect(timeline.getByText("Fully computed")).toBeVisible();
  await expect(timeline.getByRole("button", { name: "Stop the run" })).toBeDisabled();
});

test("telemetry, clock and timeline show the same recorded state", async ({ page }) => {
  const run = await finishedRun(page);
  await page.goto(`/flight?run=${run.id}`);
  const strip = page.getByRole("slider", { name: "Mission time" });
  await expect(strip).toHaveAttribute("aria-valuemax", /[1-9]\d+/);
  const box = (await strip.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height / 2);
  const t = Number(await strip.getAttribute("aria-valuenow"));
  expect(t).toBeGreaterThan(0);
  const clock = seconds(await page.getByRole("region", { name: "Timeline" }).getByTitle("Simulated mission time").innerText());
  expect(Math.abs(clock - t)).toBeLessThanOrEqual(1);

  // The value on screen has to be one of the recorded ones next to the playhead.
  const csv = await page.evaluate((id) => fetch(`/api/runs/${id}/csv`, { headers: { "X-Odyssey-Workspace": localStorage.getItem("odyssey.workspace")! } }).then((r) => r.text()), run.id);
  const lines = csv.split("\n").filter((l) => l && !l.startsWith("#"));
  const head = lines[0].split(",");
  const [it, ir] = [head.findIndex((h) => /^t\b|^time/i.test(h)), head.findIndex((h) => /^range(_|$|\s)/i.test(h))];
  expect([it, ir].every((k) => k >= 0), head.join()).toBe(true);
  const rows = lines.slice(1).map((l) => l.split(",").map(Number)).filter((r) => Math.abs(r[it] - clock) <= 30);
  const shown = await page.getByRole("group", { name: "Main readings" }).getByText("Separation", { exact: true }).locator("../..").innerText();
  const value = Number(shown.match(/[\d,]+\.\d+/)![0].replaceAll(",", "")) * (/km/.test(shown) ? 1000 : 1);
  expect(Math.min(...rows.map((r) => Math.abs(r[ir] - value)))).toBeLessThan(0.51);
});

test("operator commands change the running mission", async ({ page }) => {
  await page.goto("/flight");
  await page.getByRole("button", { name: /Full rendezvous/ }).click();
  await expect(page.getByRole("region", { name: "Timeline" }).getByTitle("Simulated mission time")).not.toHaveText("0:00:00.0");
  await page.getByRole("button", { name: /Sensor outage/ }).click();
  await page.getByRole("tab", { name: "Event log" }).click();
  await expect(page.getByLabel("Mission events").getByText(/outage/i).first()).toBeVisible();
  await page.getByRole("button", { name: "Abort approach" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Abort/ }).click();
  await expect(page.getByLabel("Mission events").getByText(/abort/i).first()).toBeVisible();
});

test("the 3D view draws, turns and changes camera", async ({ page }) => {
  const run = await finishedRun(page);
  await page.goto(`/flight?run=${run.id}`);
  const view = page.getByRole("application", { name: /3D view/ });
  await expect(view.locator("canvas").first()).toBeVisible();
  // An empty view compresses to almost nothing.
  await expect.poll(async () => (await view.screenshot()).length, { timeout: 30_000 }).toBeGreaterThan(60_000);
  const before = await view.screenshot();
  const b = (await view.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 220, b.y + b.height / 2 + 60, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => before.equals(await view.screenshot())).toBe(false);
  await page.getByRole("combobox", { name: "Camera" }).click();
  const modes = page.getByRole("option");
  expect(await modes.count()).toBeGreaterThanOrEqual(8);
  await modes.filter({ hasText: /orbit/i }).first().click();
  const [picture] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save picture" }).first().click()]);
  const png = await readFile(await picture.path());
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect(png.length).toBeGreaterThan(30_000);
});

test("without a graphics card the 3D view starts at low quality", async ({ page }) => {
  await page.goto("/settings");
  const renderer = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2")!;
    return String(gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")!.UNMASKED_RENDERER_WEBGL));
  });
  test.skip(!/swiftshader|llvmpipe/i.test(renderer), "this browser uses a graphics card");
  const textures: string[] = [];
  page.on("request", (r) => r.url().includes("/textures/") && textures.push(r.url().split("/").pop()!));
  const run = await finishedRun(page);
  await page.goto(`/flight?run=${run.id}`);
  const view = page.getByRole("application", { name: /3D view/ });
  await expect.poll(async () => (await view.screenshot()).length).toBeGreaterThan(60_000);
  expect(textures).toContain("earth-day-2k.webp");
  expect(textures.filter((t) => /[48]k/.test(t))).toEqual([]);
});

test("charts draw data, show a table and export it", async ({ page }) => {
  const run = await finishedRun(page);
  await page.goto(`/flight?run=${run.id}`);
  const chart = page.getByRole("img", { name: /^Separation over time/ });
  await expect(chart.locator("canvas")).toBeVisible();
  const inked = () =>
    chart.locator("canvas").evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 150 && d[i + 2] > d[i] + 60 && d[i + 3] > 100) n++;
      return n;
    });
  // Charts show the run up to the playhead.
  await page.getByRole("button", { name: "Go to the last computed state" }).click();
  await expect.poll(inked).toBeGreaterThan(100);
  const options = page.getByRole("button", { name: "Separation options" });
  await options.click();
  await page.getByRole("menuitem", { name: "Show values as table" }).click();
  expect(await page.getByRole("dialog").getByRole("row").count()).toBeGreaterThan(20);
  await page.keyboard.press("Escape");
  await options.click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Save values as CSV" }).click()]);
  const text = await readFile(await file.path(), "utf8");
  expect(text.split("\n").length).toBeGreaterThan(50);
});

test("the last mission is there again after a reload", async ({ page }) => {
  const run = await finishedRun(page);
  await page.goto(`/flight?run=${run.id}`);
  await expect(page.getByText("Fully computed")).toBeVisible();
  await page.goto("/flight");
  await expect(page.getByText("Fully computed")).toBeVisible();
  await expect(page.getByRole("banner").getByText(run.name).first()).toBeVisible();
});
