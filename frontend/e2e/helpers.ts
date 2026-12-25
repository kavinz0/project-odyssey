import { expect, test as base, type Page } from "@playwright/test";

/** Fails a test when the page logs an error or an exception is not caught. */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (e) => problems.push(e.message));
      page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
      await use(problems);
      expect(problems, "errors in the browser console").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** Starts the browser in Engineering mode. New students start in Guided mode, so tests of the full tools have to ask for it. */
export const engineering = (page: Page) =>
  page.addInitScript(() => {
    if (!localStorage.getItem("odyssey.settings")) localStorage.setItem("odyssey.settings", JSON.stringify({ state: { mode: "engineering" }, version: 1 }));
  });

/** Runs an example mission to its end in this browser's workspace, without the interface. */
export async function finishedRun(page: Page, preset = "simple-rendezvous", name?: string): Promise<{ id: string; name: string }> {
  if (page.url() === "about:blank") await page.goto("/settings");
  await expect.poll(() => page.evaluate(() => fetch("/api/health").then((r) => r.ok))).toBe(true);
  return page.evaluate(
    async ({ preset, name }) => {
      let ws = localStorage.getItem("odyssey.workspace");
      if (!ws) localStorage.setItem("odyssey.workspace", (ws = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("")));
      const call = async (method: string, path: string, body?: unknown) => {
        const r = await fetch(path, { method, headers: { "X-Odyssey-Workspace": ws!, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
        if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
        return r;
      };
      const presets = (await (await call("GET", "/api/presets")).json()) as { id: string; config: { name: string } }[];
      const config = presets.find((p) => p.id === preset)!.config;
      const run = (await (await call("POST", "/api/runs", { config, name: name ?? config.name })).json()) as { id: string };
      for (let k = 0; k < 100; k++) {
        await (await call("POST", `/api/runs/${run.id}/advance`, { seconds: 3600, after: null })).arrayBuffer();
        const d = (await (await call("GET", `/api/runs/${run.id}`)).json()) as { outcome: string | null; name: string };
        if (d.outcome) return { id: run.id, name: d.name };
      }
      throw new Error("the run did not finish");
    },
    { preset, name },
  );
}

export const seconds = (hms: string) => hms.split(":").reduce((s, p) => s * 60 + Number(p), 0);
