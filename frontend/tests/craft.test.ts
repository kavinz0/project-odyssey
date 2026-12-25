import { describe, expect, it } from "vitest";
import { PART_INFO } from "@/components/scene/craft/parts";
import { buildChaser, buildTarget } from "@/components/scene/craft/models";
import { COMPONENTS, FIDELITY } from "@/lib/craft";
import { LESSONS } from "@/lib/lessons";

describe("spacecraft components", () => {
  const drawn = { chaser: buildChaser, target: buildTarget };
  for (const craft of ["chaser", "target"] as const) {
    const list = COMPONENTS[craft];
    it(`${craft}: every component points at a part of the model, and every part has a component`, () => {
      const parts = new Set(drawn[craft]().map((p) => p.part));
      for (const c of list) if (c.part) expect(parts, c.id).toContain(c.part);
      for (const p of parts) expect(list.map((c) => c.part), p).toContain(p);
      for (const p of parts) expect(PART_INFO).toHaveProperty(p);
    });
    it(`${craft}: ids are unique and lessons exist`, () => {
      expect(new Set(list.map((c) => c.id)).size).toBe(list.length);
      for (const c of list) if (c.lesson) expect(LESSONS.map((l) => l.slug)).toContain(c.lesson);
    });
    it(`${craft}: a component that is only drawn says so and shows no values`, () => {
      for (const c of list) {
        expect(FIDELITY).toHaveProperty(c.fidelity);
        if (c.fidelity === "drawn") {
          expect(c.model, c.id).toMatch(/^Drawn for appearance\./);
          expect(c.values).toBeUndefined();
        } else expect(c.values, c.id).toBeDefined();
      }
    });
  }
});
