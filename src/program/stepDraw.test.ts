import { describe, expect, it } from "vitest";
import type { StepDraw } from "./model";
import { drawStepsForSession } from "./stepDraw";

/** Tests for the seeded step pick behind `drawSteps`. */

const POOL = ["Charleston", "Suzie Q", "Fall Off the Log", "Boogie Back", "Shorty George", "Truckin'", "Scarecrow", "Mess Around"];
const DRAW: StepDraw = { pool: POOL, countMin: 1, countMax: 3 };

/** 300 distinct seed keys shaped like the real ones. */
const SEEDS = Array.from({ length: 300 }, (_unused, index) => `2026-11-20|day 5|block 6|item ${index}`);

describe("drawStepsForSession", () => {
  it("gives the same steps for the same seed", () => {
    for (const seed of SEEDS.slice(0, 20)) {
      expect(drawStepsForSession(DRAW, seed)).toEqual(drawStepsForSession(DRAW, seed));
    }
  });

  it("picks every count in the range, and nothing outside it", () => {
    const counts = new Set(SEEDS.map((seed) => drawStepsForSession(DRAW, seed).length));

    expect([...counts].sort()).toEqual([1, 2, 3]);
  });

  it("picks distinct names from the pool, in pool order", () => {
    for (const seed of SEEDS) {
      const picked = drawStepsForSession(DRAW, seed);
      const positions = picked.map((name) => POOL.indexOf(name));

      expect(positions.every((position) => position >= 0), seed).toBe(true);
      // Strictly rising positions mean both pool order and no repeats.
      expect(positions.every((position, index) => index === 0 || position > positions[index - 1]!), seed).toBe(true);
    }
  });

  it("can pick every name, and can take the whole pool", () => {
    expect(new Set(SEEDS.flatMap((seed) => drawStepsForSession(DRAW, seed)))).toEqual(new Set(POOL));
    expect(drawStepsForSession({ pool: POOL, countMin: POOL.length, countMax: POOL.length }, SEEDS[0]!)).toEqual(POOL);
  });

  it("gives different picks for different dates", () => {
    const fridays = ["2026-11-20", "2026-11-27", "2026-12-04", "2026-12-11", "2026-12-18"];
    const picks = new Set(fridays.map((date) => drawStepsForSession(DRAW, `${date}|day 5|block 6|item 7`).join()));

    expect(picks.size).toBeGreaterThan(1);
  });
});
