import { expect, test } from "./helpers";

/** Every flight here is computed by the engine. The first plan is the one a student finds, the second one solves the mission. */
const MISSIONS = [
  { id: "first-orbit", name: "First orbit", sliders: { Altitude: "565" }, grade: "Excellent" },
  { id: "closing-the-gap", name: "Closing the gap", sliders: { "Start height below Meridian": "620" }, grade: "Good" },
  { id: "rendezvous", name: "Rendezvous", sliders: { "Transfer time": "65" }, pick: "Kalman filter", grade: "Excellent" },
  { id: "final-approach", name: "Final approach", sliders: { "Highest approach speed": "0.2", "Contact speed": "0.05" }, grade: "Excellent" },
  { id: "docking", name: "Docking", sliders: { "Transfer time": "70" }, pick: "CW targeting", grade: "Excellent" },
];

for (const m of MISSIONS)
  test(`mission ${m.name}: the first plan fails, a better one passes`, async ({ page }) => {
    const review = page.getByRole("region", { name: "Flight review" });
    const fly = async () => {
      await page.getByRole("button", { name: "Launch" }).click();
      await expect(page).toHaveURL(/\/flight/);
      await expect(page.getByRole("region", { name: "Mission objective" })).toContainText(m.name);
      await expect(review).toHaveCount(0);
      await page.getByRole("button", { name: "Skip to the end" }).click();
      await expect(review).toBeVisible({ timeout: 40_000 });
    };
    await page.goto(`/missions/${m.id}`);
    await expect(page.getByRole("heading", { level: 1, name: m.name })).toBeVisible();
    await fly();
    await expect(review).toContainText("Not there yet");
    await expect(review).not.toContainText("not counted");

    await review.getByRole("link", { name: "Change the plan" }).click();
    for (const [label, v] of Object.entries(m.sliders)) await page.getByRole("slider", { name: label }).fill(v);
    if (m.pick) await page.getByText(m.pick, { exact: true }).click();
    await fly();
    await expect(review).toContainText(`${m.name} passed`);
    await expect(review).toContainText(m.grade);
    await expect(review).toContainText("Second look");

    // The result is kept and shown on the Mission page.
    await page.goto("/");
    await expect(page.getByRole("listitem").filter({ hasText: m.name }).first()).toContainText(m.grade);
    await page.reload();
    await expect(page.getByRole("listitem").filter({ hasText: m.name }).first()).toContainText(m.grade);
  });

test("the review can be closed, reopened and disappears when the flight is played again", async ({ page }) => {
  await page.goto("/missions/closing-the-gap");
  await page.getByRole("button", { name: "Launch" }).click();
  await page.getByRole("button", { name: "Skip to the end" }).click();
  const review = page.getByRole("region", { name: "Flight review" });
  await expect(review).toBeVisible({ timeout: 40_000 });
  await review.getByRole("button", { name: "Close the review" }).click();
  await expect(review).toHaveCount(0);
  await page.getByRole("button", { name: "Show the review" }).click();
  await expect(review).toBeVisible();
  await page.getByRole("button", { name: "Back to start" }).click();
  await expect(review).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Mission objective" })).toContainText("Step 1 of 3");
});
