import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { countSetsForItem } from "../log/itemSets";
import type { LoggedSet, WorkoutLog } from "../log/model";
import { setsLeft, setsNeededToComplete } from "../log/sessionProgress";
import type { TrainingSettings } from "../settings/model";
import type { TrainingSessionView } from "./combine";
import { LOWER_BACK_HEAVY_EXERCISE_IDS, remainingPartOf, withoutBackExtensionsWhenLowerBackLoaded } from "./finish";
import { parseProgram } from "./parse";
import { buildSession, type BlockView } from "./schedule";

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

/** The program day number of a training session. */
function dayNumberOf(session: TrainingSessionView): number {
  return session.dayNumber;
}

/** `session` with only the block at `position`, as a part to cut. */
function dayWithOnlyBlock(session: TrainingSessionView, position: number): TrainingSessionView {
  return { ...session, blocks: session.blocks.filter((block) => block.position === position) };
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
    expect(outline(part)).toEqual(["3:pull_up&towel_negative_pull_up", "4:dip", "5:back_extension&hanging_leg_raise&side_plank", "6:heavy_bag"]);
    expect(part.blocks.map((block) => block.position)).toEqual([3, 4, 5, 6]);
  });

  it("cuts a part-done EMOM to its minutes left and records what was done", () => {
    // Day 1's pull-ups are an EMOM of 9 minutes: 3 done leaves 6.
    const log = logWith(DAY_ONE_DATE, [...warmUpAndSlams, ...setsLogged(DAY_ONE_DATE, 1, 3, "pull_up", 3)]);

    const pullUp = remainingPartOf(dayOne, log, DAY_ONE_DATE).blocks[0]!.items[0]!;

    expect(pullUp.exercise.id).toBe("pull_up");
    expect(pullUp.minutes).toBe(6);
    expect(countSetsForItem(pullUp, dayOne.blocks[2]!)).toBe(6);
    expect(pullUp.carriedFromYesterday).toEqual({ done: 3, total: 9 });
  });

  it("cuts slams 2 of 6 logged to 4 sets left", () => {
    const log = logWith(DAY_ONE_DATE, setsLogged(DAY_ONE_DATE, 1, 2, "med_ball_slam", 2));

    const slams = remainingPartOf(dayOne, log, DAY_ONE_DATE).blocks[0]!.items[0]!;

    expect(slams.exercise.id).toBe("med_ball_slam");
    expect(slams.sets).toHaveLength(4);
    expect(slams.carriedFromYesterday).toEqual({ done: 2, total: 6 });
  });

  it("keeps the targets of the sets not done when done sets are not contiguous (1 and 3 done)", () => {
    // Calf raise is Day 6's block 3 (14 Nov): heavy 8-10, then 15-25, 15-25.
    const daySixDate = "2026-11-14";
    const daySix = trainingOn(daySixDate);
    const calfRaiseBlock = daySix.blocks.find((block) => block.position === 3)!;
    const calfRaise = calfRaiseBlock.items[0]!;
    expect(calfRaise.exercise.id).toBe("single_leg_calf_raise");
    expect(calfRaise.sets.map((setView) => setView.target)).toEqual([
      { kind: "range", min: 8, max: 10 },
      { kind: "range", min: 15, max: 25 },
      { kind: "range", min: 15, max: 25 },
    ]);

    // Set 1 (the heavy one) logged: the two moderate sets are left.
    const heavyDone = logWith(daySixDate, setsLogged(daySixDate, dayNumberOf(daySix), 3, "single_leg_calf_raise", 1));
    const afterHeavy = remainingPartOf(dayWithOnlyBlock(daySix, 3), heavyDone, daySixDate).blocks[0]!.items[0]!;
    expect(afterHeavy.sets.map((setView) => setView.target)).toEqual([
      { kind: "range", min: 15, max: 25 },
      { kind: "range", min: 15, max: 25 },
    ]);

    // Sets 1 and 3 done (3 skipped): only set 2's target is left.
    const day = dayNumberOf(daySix);
    const log: WorkoutLog = {
      sessions: {
        [daySixDate]: {
          date: daySixDate,
          day,
          sets: setsLogged(daySixDate, day, 3, "single_leg_calf_raise", 1),
          skippedSets: [{ exerciseId: "single_leg_calf_raise", day, blockPosition: 3, setNumber: 3 }],
        },
      },
    };
    const afterOneAndThree = remainingPartOf(dayWithOnlyBlock(daySix, 3), log, daySixDate).blocks[0]!.items[0]!;
    expect(afterOneAndThree.sets.map((setView) => setView.target)).toEqual([{ kind: "range", min: 15, max: 25 }]);
    expect(afterOneAndThree.carriedFromYesterday).toEqual({ done: 2, total: 3 });
  });

  it("keeps sets 2, 4, 5 and 6 of the slams when sets 1 and 3 are done", () => {
    const log = logWith(DAY_ONE_DATE, [...setsLogged(DAY_ONE_DATE, 1, 2, "med_ball_slam", 1), { ...setsLogged(DAY_ONE_DATE, 1, 2, "med_ball_slam", 3)[2]! }]);
    // Give each slam set a distinguishable target so the kept ones can be identified.
    const slamBlock = dayOne.blocks.find((block) => block.position === 2)!;
    const numbered: TrainingSessionView = {
      ...dayOne,
      blocks: dayOne.blocks.map((block) =>
        block === slamBlock
          ? { ...block, items: [{ ...block.items[0]!, sets: block.items[0]!.sets.map((_setView, index) => ({ target: { kind: "fixed" as const, count: index + 1 } })) }] }
          : block,
      ),
    };

    const slams = remainingPartOf(numbered, log, DAY_ONE_DATE).blocks[0]!.items[0]!;

    expect(slams.sets.map((setView) => setView.target)).toEqual([2, 4, 5, 6].map((count) => ({ kind: "fixed", count })));
  });

  it("cuts a part-done heavy bag's rounds range by what was done, and drops it at its minimum", () => {
    const heavyBagBlock = dayOne.blocks.find((block) => block.position === 6)!;
    expect(heavyBagBlock.items[0]!.rounds).toEqual({ min: 4, max: 5 });

    const bag = remainingPartOf(dayOne, logWith(DAY_ONE_DATE, setsLogged(DAY_ONE_DATE, 1, 6, "heavy_bag", 2)), DAY_ONE_DATE).blocks.find((block) => block.position === 6)!.items[0]!;
    expect(bag.rounds).toEqual({ min: 2, max: 3 });
    expect(bag.carriedFromYesterday).toEqual({ done: 2, total: 5 });

    const atMinimum = remainingPartOf(dayOne, logWith(DAY_ONE_DATE, setsLogged(DAY_ONE_DATE, 1, 6, "heavy_bag", 4)), DAY_ONE_DATE);
    expect(outline(atMinimum)).not.toContain("6:heavy_bag");
  });

  it("leaves an untouched item as it is, with no carriedFromYesterday", () => {
    const part = remainingPartOf(dayOne, logWith(DAY_ONE_DATE, warmUpAndSlams), DAY_ONE_DATE);

    for (const block of part.blocks) for (const item of block.items) expect(item.carriedFromYesterday).toBeUndefined();
  });

  it("leaves an item with block-level rounds uncut, but records what was done", () => {
    const sharedRoundsBlock: BlockView = { ...dayOne.blocks[2]!, rounds: { min: 3, max: 3 } };
    const pullUpItem = { ...sharedRoundsBlock.items[0]!, format: "straight sets" as const, sets: [], minutes: undefined };
    const session: TrainingSessionView = { ...dayOne, blocks: [{ ...sharedRoundsBlock, items: [pullUpItem] }] };

    const item = remainingPartOf(session, logWith(DAY_ONE_DATE, setsLogged(DAY_ONE_DATE, 1, 3, "pull_up", 1)), DAY_ONE_DATE).blocks[0]!.items[0]!;

    expect(item.sets).toEqual([]);
    expect(countSetsForItem(item, sharedRoundsBlock)).toBe(3);
    expect(item.carriedFromYesterday).toEqual({ done: 1, total: 3 });
  });

  it("gives setsLeft and setsNeededToComplete the cut counts", () => {
    const log = logWith(DAY_ONE_DATE, setsLogged(DAY_ONE_DATE, 1, 2, "med_ball_slam", 2));
    const part = remainingPartOf(dayOne, log, DAY_ONE_DATE);
    const slamBlock = part.blocks[0]!;

    expect(setsNeededToComplete(slamBlock.items[0]!, slamBlock)).toBe(4);
    // Nothing is logged for the cut part on a fresh date: its slams need 4, not 6 - 2.
    expect(setsLeft(part, { sessions: {} }, DAY_ONE_DATE).requiredSetsLeft).toBe(4 + 9 + 3 + 2 + 4 + 3 + 4);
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

  it("scales the minutes from the uncut session, so a part-done item counts only what is left", () => {
    // 6 slams, 2 done: 29 of 31 required sets left, 57 x 29/31 = 53.3, to 55.
    const log = logWith(DAY_ONE_DATE, [...setsLogged(DAY_ONE_DATE, 1, 1, "ytwi", 2), ...setsLogged(DAY_ONE_DATE, 1, 2, "med_ball_slam", 2)]);

    expect(remainingPartOf(dayOne, log, DAY_ONE_DATE).targetMinutes).toBe(55);
  });

  it("scales the minutes by the share of required sets left, to the nearest 5", () => {
    // Required sets of Day 1: slams 6, pull-ups 9, towel negative pull-ups 3, dips 2, back extensions 4, leg raises 3, bag rounds 4 = 31. 25 left after the slams: 57 x 25/31 = 46.0.
    const part = remainingPartOf(dayOne, logWith(DAY_ONE_DATE, warmUpAndSlams), DAY_ONE_DATE);

    expect(part.targetMinutes).toBe(45);
  });

  it("keeps the full minutes when only the warm-up was done", () => {
    const warmUpOnly = logWith(DAY_ONE_DATE, setsLogged(DAY_ONE_DATE, 1, 1, "ytwi", 2));

    expect(remainingPartOf(dayOne, warmUpOnly, DAY_ONE_DATE).targetMinutes).toBe(55);
  });

  it("gives 5 minutes when only the bag is left (the floor)", () => {
    const almostEverything = [
      ...warmUpAndSlams,
      ...setsLogged(DAY_ONE_DATE, 1, 3, "pull_up", 9),
      ...setsLogged(DAY_ONE_DATE, 1, 3, "towel_negative_pull_up", 3),
      ...setsLogged(DAY_ONE_DATE, 1, 4, "dip", 2),
      ...setsLogged(DAY_ONE_DATE, 1, 5, "back_extension", 4),
      ...setsLogged(DAY_ONE_DATE, 1, 5, "hanging_leg_raise", 3),
    ];
    const part = remainingPartOf(dayOne, logWith(DAY_ONE_DATE, almostEverything), DAY_ONE_DATE);

    expect(outline(part)).toEqual(["5:side_plank", "6:heavy_bag"]);
    expect(part.targetMinutes).toBe(5); // 4 bag rounds of 31 = 7.1 minutes, which rounds to 5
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
