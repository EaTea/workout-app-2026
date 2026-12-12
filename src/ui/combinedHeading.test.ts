import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CombinedSession } from "../program/combine";
import { parseProgram } from "../program/parse";
import { combinedHeadingOf } from "./combinedHeading";

const program = parseProgram(JSON.parse(readFileSync("public/program.json", "utf-8"))).program;

/** A combined session with only the fields the heading reads. */
function combinedOf(days: [number, number], focus: string, finishOf?: number): CombinedSession {
  return { kind: "combined", week: 2, phase: "Base", isDeload: false, days, focus, targetMinutes: 60, explosiveAlternates: false, droppedForTime: { optionalItems: false, bagRounds: false }, blocks: [], ...(finishOf === undefined ? {} : { finishOf }) } as CombinedSession;
}

describe("combinedHeadingOf", () => {
  it("keeps a normal combine as it was", () => {
    expect(combinedHeadingOf(program, combinedOf([1, 2], "Upper: pull + Lower: knee"))).toEqual({ daysText: "Day 1 + Day 2", focusText: "Upper: pull + Lower: knee" });
  });

  it("names the host first, then the rest of the finished day", () => {
    expect(combinedHeadingOf(program, combinedOf([1, 2], "Upper: pull + Lower: knee", 1))).toEqual({ daysText: "Day 2 + rest of Day 1", focusText: "Lower: knee + rest of Upper: pull" });
  });

  it("words a finish on the rest day as only the rest of that day", () => {
    expect(combinedHeadingOf(program, combinedOf([6, 7], "Lower: ankle", 6))).toEqual({ daysText: "Rest of Day 6", focusText: "Rest of Lower: ankle" });
  });
});
