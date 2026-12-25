import { describe, expect, it } from "vitest";
import { History } from "@/lib/history";
import { closestPass, filterTotals, insideBand, limitUse } from "@/lib/insight";

const h = History.fromColumns(5, {
  t: [0, 10, 20, 30, 40],
  range: [50, 20, 12, 15, 30],
  x: [0, 0, 0, 0, 0], ex: [0.1, 0.4, 0.2, NaN, 0], sx: [0.1, 0.1, 0.1, 0.1, 0.1],
  y: [0, 0, 0, 0, 0], ey: [0, 0, 0, NaN, 0], sy: [0.1, 0.1, 0.1, 0.1, 0.1],
  z: [0, 0, 0, 0, 0], ez: [0, 0, 0, NaN, 0], sz: [0.1, 0.1, 0.1, 0.1, 0.1],
  mstat: [1, 2, 1, 3, 1], nis: [6, 90, 4, NaN, 8],
  c_corridor: [NaN, 0.4, 1.2, 1.1, 0.9],
});

describe("figures of a flight", () => {
  it("finds the closest pass and its time", () => expect(closestPass(h)).toEqual({ d: 12, t: 20 }));
  it("counts errors inside the band and skips gaps", () => expect(insideBand(h)).toBeCloseTo(11 / 12));
  it("averages the innovation over accepted measurements only", () => {
    const f = filterTotals(h);
    expect(f.nis).toBeCloseTo(6);
    expect(f.count).toEqual([0, 3, 1, 1]);
    expect(f.worst).toBeCloseTo(0.4);
  });
  it("reports the peak use of a limit, its time and the time beyond it", () => {
    const [corridor, speed] = limitUse(h);
    expect(corridor).toMatchObject({ peak: 1.2, at: 20, applied: 40, beyond: 20 });
    expect(speed.peak).toBeNaN();
    expect(speed.applied).toBe(0);
  });
});
