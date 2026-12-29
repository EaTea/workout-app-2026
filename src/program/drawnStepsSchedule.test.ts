import { describe, expect, it } from "vitest";
import { combineSessions, blockSlotsOf } from "./combine";
import { buildDayPlan } from "./dayPlan";
import { parseProgram } from "./parse";
import { applyStandIn, buildSession, type ItemView, type SessionView } from "./schedule";
import { drawStepsForSession } from "./stepDraw";
import { formatDrawnSteps } from "../ui/format";
import type { TrainingSettings } from "../settings/model";

/**
 * Tests for how drawn steps reach the screens: `buildSession` puts them on
 * the item (`ItemView.drawnSteps`), and the day plan and a combined day show
 * the same ones. Uses a small inline program.
 */

const POOL = Array.from({ length: 40 }, (_unused, index) => `Step ${index + 1}`);

/** Days 1 and 2 (combinable): Day 2 has an item that only runs in week 1 ahead of the drawn-steps drill. */
const PROGRAM = parseProgram({
  program: { name: "Draw test program", goal: "Draw steps", lengthWeeks: 2, restDay: 7, sessionOrder: ["finisher"], rules: ["Keep it simple."] },
  exercises: {
    drawn_steps: { name: "Drawn steps", category: "finisher", evidence: "coaching practice" },
    routine: { name: "Routine", category: "finisher", evidence: "coaching practice" },
    squat: { name: "Squat", category: "finisher", evidence: "coaching practice" },
  },
  days: [
    { day: 1, focus: "Legs", targetMinutes: 10, blocks: [{ type: "finisher", items: [{ exercise: "squat", sets: 1, reps: 5 }] }] },
    {
      day: 2,
      focus: "Jazz",
      targetMinutes: 10,
      blocks: [
        {
          type: "finisher",
          items: [
            { exercise: "routine", sets: 1, reps: 1, weeks: [1], optional: true },
            { exercise: "drawn_steps", sets: 2, reps: "1 song", drawSteps: { from: POOL, count: 3 } },
          ],
        },
      ],
    },
  ],
  progression: [{ weeks: [1, 2], phase: "Base", changes: ["Build"] }],
  combining: { pairs: [[1, 2]] },
}).program;

const SETTINGS: TrainingSettings = { startDate: "2026-11-02", maxReps: {}, maxSavedOn: {}, maxHistory: {} };

/** The drawn-steps row among a session's items. */
function drawRow(session: SessionView | ReturnType<typeof combineSessions> | undefined): ItemView {
  if (session?.kind !== "training" && session?.kind !== "combined") throw new Error("expected a training day");
  return blockSlotsOf(session)
    .flatMap((part) => part.block.items)
    .find((item) => item.exercise.id === "drawn_steps")!;
}

describe("drawn steps in the session", () => {
  const stepsOn = (date: string): string[][] => drawRow(buildSession(PROGRAM, SETTINGS, date)).drawnSteps!;

  it("puts that date's steps on the item, one list per set, and none on other items", () => {
    const session = buildSession(PROGRAM, SETTINGS, "2026-11-03");

    expect(stepsOn("2026-11-03").map((steps) => steps.length)).toEqual([3, 3]);
    expect(stepsOn("2026-11-03")).toEqual(stepsOn("2026-11-03"));
    expect(session.kind === "training" && session.blocks[0]!.items[0]!.drawnSteps).toBeUndefined();
  });

  it("draws each set on its own, seeded with the set number", () => {
    const draw = PROGRAM.days[2]!.blocks[0]!.items[1]!.drawSteps!;
    const [firstSong, secondSong] = stepsOn("2026-11-03");

    expect(firstSong).toEqual(drawStepsForSession(draw, "2026-11-03|day 2|block 1|item 2|set 1"));
    expect(secondSong).toEqual(drawStepsForSession(draw, "2026-11-03|day 2|block 1|item 2|set 2"));
    expect(secondSong).not.toEqual(firstSong);
  });

  it("draws afresh on another date", () => {
    expect(stepsOn("2026-11-10")).not.toEqual(stepsOn("2026-11-03"));
  });

  it("shows the same steps on the day plan and on a combined day", () => {
    const expected = stepsOn("2026-11-03");
    const plan = buildDayPlan(PROGRAM, SETTINGS, 1, 2, "2026-11-02");
    // The combine drops the optional item ahead of the drill, which must not move the draw.
    const combined = combineSessions(PROGRAM, buildSession(PROGRAM, SETTINGS, "2026-11-02"), buildSession(PROGRAM, SETTINGS, "2026-11-03"));

    expect(drawRow(plan).drawnSteps).toEqual(expected);
    expect(drawRow(combined).drawnSteps).toEqual(expected);
  });

  it("is not carried onto a swap or stand-in", () => {
    const item = PROGRAM.days[2]!.blocks[0]!.items[1]!;

    expect(applyStandIn(item, { exercise: PROGRAM.exercises.routine! }).drawSteps).toBeUndefined();
  });

  it("is worded as one line per song, and no lines for other items", () => {
    const row = drawRow(buildSession(PROGRAM, SETTINGS, "2026-11-03"));
    const drawn = { ...row, drawnSteps: [["Suzie Q", "Shorty George"], ["Charleston"]] };

    expect(formatDrawnSteps(drawn)).toEqual(["Song 1: Suzie Q · Shorty George", "Song 2: Charleston"]);
    expect(formatDrawnSteps({ ...row, drawnSteps: undefined })).toEqual([]);
  });
});
