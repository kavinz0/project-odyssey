import { describe, expect, it } from "vitest";
import { Pace } from "@/components/scene/pace";

/** Plays a loop in which every frame keeps the browser busy for `cost` ms. Returns when quality was asked to drop. */
function play(pace: Pace, cost: number, ms: number, from = 0) {
  const drops: number[] = [];
  let now = from;
  let busy = 0;
  while (now < from + ms) {
    const wait = pace.wait(now);
    if (wait > 0) {
      now += wait;
      continue;
    }
    if (pace.drawn(now)) drops.push(now - from);
    now += cost;
    busy += cost;
    pace.ready(now);
  }
  return { drops, share: busy / ms };
}

describe("frame pace of the 3D view", () => {
  it("keeps the quality at 60 frames per second and never waits", () => {
    const pace = new Pace();
    const r = play(pace, 1000 / 60, 10_000);
    expect(r.drops).toEqual([]);
    expect(r.share).toBeCloseTo(1, 1);
    expect(pace.fps).toBe(60);
  });

  it("asks for less quality after three seconds below 38 frames per second", () => {
    const { drops } = play(new Pace(), 40, 3500);
    expect(drops).toHaveLength(1);
    expect(drops[0]).toBeGreaterThan(3000);
  });

  it("asks for less quality when single frames take longer than a quarter of a second", () => {
    for (const cost of [300, 600, 2000, 4000]) expect(play(new Pace(), cost, 30_000).drops.length, `${cost} ms`).toBeGreaterThan(0);
  });

  it("does not take a pause for a slow frame", () => {
    const pace = new Pace();
    for (let t = 0; t < 60_000; t += 900) {
      expect(pace.drawn(t)).toBe(false);
      pace.ready(t + 16);
    }
  });

  it("does not react to one long frame, such as a texture upload", () => {
    const pace = new Pace();
    expect(play(pace, 16, 2000).drops).toEqual([]);
    expect(play(pace, 700, 700, 2000).drops).toEqual([]);
    expect(play(pace, 16, 8000, 3500).drops).toEqual([]);
  });

  it("leaves the page half of the time when frames are slow", () => {
    const { share } = play(new Pace(), 500, 20_000);
    expect(share).toBeGreaterThan(0.4);
    expect(share).toBeLessThan(0.6);
  });
});
