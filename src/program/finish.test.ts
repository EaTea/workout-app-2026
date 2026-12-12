import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { countSetsForItem } from "../log/itemSets";
import type { LoggedSet, WorkoutLog } from "../log/model";
import type { TrainingSettings } from "../settings/model";
import type { TrainingSessionView } from "./combine";
import { LOWER_BACK_HEAVY_EXERCISE_IDS, remainingPartOf, withoutBackExtensionsWhenLowerBackLoaded } from "./finish";
import { parseProgram } from "./parse";
import { buildSession } from "./schedule";

/**
 * Tests for the pure parts of a "finish" (PLAN.md rules 2, 4 and 6), using the
 * shipped public/program.json and a 2 Nov 2026 start: 9 Nov is W2 Day 1,
 * 12 Nov W2 Day 4, 13 Nov W2 Day 5.
 */

const program = parseProgram(JSON.parse(readFileSync("public/program.json", "utf-8"))).program;
const settings: TrainingSettings = { startDate: "2026-11-02", maxReps: { pull_up: 12, dip: 15 }, maxSavedOn: {}, maxHistory: {} };

const DAY_ONE_DATE = "2026-11-09";
const DAY_FOUR_DATE = "2026-11-12";
const DAY_FIVE_DATE = "2026-11-13";

/** The training session Today builds for a date. */
function trainingOn(date: string): TrainingSessionView {
  const session = buildSession(program, settings, date);
  if (session.kind !== "training") throw new Error(`expected a training day on ${date}`);
  return session;
}

/** A log with `count` sets of an exercise at a block position, logged on `date` as `day`. */
function setsLogged(date: string, day: number, blockPosition: number, exerciseId: string, count: number): LoggedSet[] {
  return Array.from({ length: count }, (_unused, index) => ({ exerciseId, day, blockPosition, setNumber: index + 1, reps: 5, loggedAt: new Date(`${date}T22:00:00Z`) }));
}

/** A log holding `sets` on `date`. */
function logWith(date: string, sets: LoggedSet[]): WorkoutLog {
  return { sessions: { [date]: { date, sets } } };
}

/** "position:exercise ids" of every block, e.g. "3:pull_up". */
function outline(session: TrainingSessionView): string[] {
  return session.blocks.map((block) => `${block.position}:${block.items.map((item) => item.exercise.id).join("&")}`);
}

describe("remainingPartOf", () => {
  const dayOne = trainingOn(DAY_ONE_DATE);
  const warmUpAndSlams = [
    ...setsLogged(DAY_ONE_DATE, 1, 1, "ytwi", 2),
    ...setsLogged(DAY_ONE_DATE, 1, 1, "pallof_press", 2),
    ...setsLogged(DAY_ONE_DATE, 1, 2, "med_ball_slam", 6),
  ];

  it("leaves out warm-ups, a fully done item and the block it empties, keeping the other blocks' own positions", () => {
    const part = remainingPartOf(dayOne, logWith(DAY_ONE_DATE, warmUpAndSlams), DAY_ONE_DATE);

    // Block 1 (warm-up) and block 2 (slams, all 6 done) are gone; 3 to 6 are not renumbered.
    expect(outline(part)).toEqual(["3:pull_up", "4:dip", "5:back_extension&hanging_leg_raise&side_plank", "6:heavy_bag"]);
    expect(part.blocks.map((block) => block.position)).toEqual([3, 4, 5, 6]);
  });

  it("keeps a part-done item as it is, with its full set count", () => {
    const log = logWith(DAY_ONE_DATE, [...warmUpAndSlams, ...setsLogged(DAY_ONE_DATE, 1, 3, "pull_up", 3)]);

    const pullUp = remainingPartOf(dayOne, log, DAY_ONE_DATE).blocks[0]!.items[0]!;

    expect(pullUp.exercise.id).toBe("pull_up");
    expect(countSetsForItem(pullUp, dayOne.blocks[2]!)).toBe(9);
  });

  it("counts skipped sets as done", () => {
    const log: WorkoutLog = {
      sessions: {
        [DAY_ONE_DATE]: {
          date: DAY_ONE_DATE,
          day: 1,
          sets: setsLogged(DAY_ONE_DATE, 1, 2, "med_ball_slam", 4),
          skippedSets: [5, 6].map((setNumber) => ({ exerciseId: "med_ball_slam", day: 1, blockPosition: 2, setNumber })),
        },
      },
    };

    expect(outline(remainingPartOf(dayOne, log, DAY_ONE_DATE))).not.toContain("2:med_ball_slam");
  });

  it("ignores sets logged for the same block position on another day", () => {
    const otherDaySets = setsLogged(DAY_ONE_DATE, 2, 2, "med_ball_slam", 6);

    expect(outline(remainingPartOf(dayOne, logWith(DAY_ONE_DATE, otherDaySets), DAY_ONE_DATE))).toContain("2:med_ball_slam");
  });

  it("keeps an optional item nothing was done for, and drops it once it is complete", () => {
    const untouched = remainingPartOf(dayOne, logWith(DAY_ONE_DATE, warmUpAndSlams), DAY_ONE_DATE);
    expect(outline(untouched)).toContain("5:back_extension&hanging_leg_raise&side_plank");

    const plankDone = [...warmUpAndSlams, ...setsLogged(DAY_ONE_DATE, 1, 5, "side_plank", 2)];
    expect(outline(remainingPartOf(dayOne, logWith(DAY_ONE_DATE, plankDone), DAY_ONE_DATE))).toContain("5:back_extension&hanging_leg_raise");
  });

  it("scales the minutes by the share of required sets left, to the nearest 5", () => {
    // Required sets of Day 1: slams 6, pull-ups 9, dips 2, back extensions 4, leg raises 3, bag rounds 4 = 28. 22 left after the slams: 50 x 22/28 = 39.3.
    const part = remainingPartOf(dayOne, logWith(DAY_ONE_DATE, warmUpAndSlams), DAY_ONE_DATE);

    expect(part.targetMinutes).toBe(40);
  });

  it("keeps the full minutes when only the warm-up was done", () => {
    const warmUpOnly = logWith(DAY_ONE_DATE, setsLogged(DAY_ONE_DATE, 1, 1, "ytwi", 2));

    expect(remainingPartOf(dayOne, warmUpOnly, DAY_ONE_DATE).targetMinutes).toBe(50);
  });

  it("gives 5 minutes when only the bag is left (the floor)", () => {
    const almostEverything = [
      ...warmUpAndSlams,
      ...setsLogged(DAY_ONE_DATE, 1, 3, "pull_up", 9),
      ...setsLogged(DAY_ONE_DATE, 1, 4, "dip", 2),
      ...setsLogged(DAY_ONE_DATE, 1, 5, "back_extension", 4),
      ...setsLogged(DAY_ONE_DATE, 1, 5, "hanging_leg_raise", 3),
    ];
    const part = remainingPartOf(dayOne, logWith(DAY_ONE_DATE, almostEverything), DAY_ONE_DATE);

    expect(outline(part)).toEqual(["5:side_plank", "6:heavy_bag"]);
    expect(part.targetMinutes).toBe(5); // 4 bag rounds of 28 = 7.1 minutes, which rounds to 5
  });

  it("does not change the session it was given", () => {
    const before = JSON.stringify(dayOne);
    remainingPartOf(dayOne, logWith(DAY_ONE_DATE, warmUpAndSlams), DAY_ONE_DATE);

    expect(JSON.stringify(dayOne)).toBe(before);
  });
});

describe("withoutBackExtensionsWhenLowerBackLoaded", () => {
  const dayFive = trainingOn(DAY_FIVE_DATE);
  const dayFour = trainingOn(DAY_FOUR_DATE);

  /** Day 5's back extension rows, as "position:id". */
  function backExtensionsOf(session: ReturnType<typeof withoutBackExtensionsWhenLowerBackLoaded>): string[] {
    if (session.kind !== "training") return [];
    return session.blocks.flatMap((block) => block.items.filter((item) => item.exercise.id === "back_extension").map(() => `${block.position}:back_extension`));
  }

  it("names the two lower-back-heavy exercises", () => {
    expect(LOWER_BACK_HEAVY_EXERCISE_IDS).toEqual(["kettlebell_swing", "single_leg_rdl"]);
  });

  it("removes Day 5's back extensions when Day 4's swings are carried in ([4, 5] is not a pair)", () => {
    expect(backExtensionsOf(dayFive)).toEqual(["5:back_extension"]);

    const guarded = withoutBackExtensionsWhenLowerBackLoaded(dayFive, dayFour, program);

    expect(backExtensionsOf(guarded)).toEqual([]);
    if (guarded.kind !== "training") throw new Error("expected training");
    expect(guarded.blocks.find((block) => block.position === 5)!.items.map((item) => item.exercise.id)).toEqual(["hanging_leg_raise", "hollow_hold"]);
  });

  it("removes a host block that the back extensions leave empty", () => {
    const onlyBackExtensions: TrainingSessionView = {
      ...dayFive,
      blocks: dayFive.blocks.map((block) => (block.position === 5 ? { ...block, items: block.items.filter((item) => item.exercise.id === "back_extension") } : block)),
    };

    const guarded = withoutBackExtensionsWhenLowerBackLoaded(onlyBackExtensions, dayFour, program);

    expect(guarded.kind === "training" && guarded.blocks.some((block) => block.position === 5)).toBe(false);
  });

  it("removes nothing when only the calf raise is carried", () => {
    const calfRaiseOnly: TrainingSessionView = { ...dayFour, blocks: dayFour.blocks.filter((block) => block.position === 4) };

    expect(withoutBackExtensionsWhenLowerBackLoaded(dayFive, calfRaiseOnly, program)).toBe(dayFive);
  });

  it("removes nothing in an allowed pair, as a normal combine does not (swings carried with [4, 5] allowed)", () => {
    const programAllowingFourFive = { ...program, combinePairs: [...program.combinePairs, [4, 5] as const] };

    expect(withoutBackExtensionsWhenLowerBackLoaded(dayFive, dayFour, programAllowingFourFive)).toBe(dayFive);
  });

  it("removes nothing for Day 1 into Day 2", () => {
    const dayTwo = trainingOn("2026-11-10");

    expect(withoutBackExtensionsWhenLowerBackLoaded(dayTwo, trainingOn(DAY_ONE_DATE), program)).toBe(dayTwo);
  });

  it("returns a rest-day host as it is", () => {
    const rest = buildSession(program, settings, "2026-11-15");

    expect(withoutBackExtensionsWhenLowerBackLoaded(rest, dayFour, program)).toBe(rest);
  });
});
