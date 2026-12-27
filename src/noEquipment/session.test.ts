import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { WorkoutLog } from "../log/model";
import { isSessionInProgress, setsLeft, setsNeededToComplete } from "../log/sessionProgress";
import { blockSlotsOf } from "../program/combine";
import { parseProgram } from "../program/parse";
import { buildSession, type SessionView } from "../program/schedule";
import type { TrainingSettings } from "../settings/model";
import type { NoEquipmentTicks } from "./model";
import { buildSwappedCombinedSession, buildSwappedSession, buildSwappedSessionFor, yesterdayRemainderFor } from "./session";

const program = parseProgram(JSON.parse(readFileSync("public/program.json", "utf-8"))).program;
const settings: TrainingSettings = {
  startDate: "2026-11-02",
  maxReps: { pull_up: 12, dip: 15 },
  maxSavedOn: {},
  maxHistory: { pull_up: [{ savedOn: null, reps: 12 }], dip: [{ savedOn: null, reps: 15 }] },
};

/** W1 D4 (Thu 5 Nov): single-leg RDL is block 3. */
const THURSDAY = "2026-11-05";
const RDL_KEY = "3:single_leg_rdl";
const noSets: WorkoutLog = { sessions: {} };

/** The exercise id of the item at `blockPosition` (1-based), first item. */
function firstItemId(session: ReturnType<typeof buildSwappedSession>["session"], blockPosition: number): string | undefined {
  return session.kind === "training" ? session.blocks[blockPosition - 1]?.items[0]?.exercise.id : undefined;
}

describe("buildSwappedSession", () => {
  it("returns the plain session with nothing ticked or logged", () => {
    const result = buildSwappedSession(program, settings, noSets, new Map(), THURSDAY);

    expect(result.session).toEqual(buildSession(program, settings, THURSDAY));
    expect(result.locked.size).toBe(0);
  });

  it("swaps a ticked item on its own date only", () => {
    const ticks: NoEquipmentTicks = new Map([[THURSDAY, new Set([RDL_KEY])]]);

    const ticked = buildSwappedSession(program, settings, noSets, ticks, THURSDAY);
    expect(firstItemId(ticked.session, 3)).toBe("backpack_single_leg_rdl");
    expect(ticked.locked.size).toBe(0);

    const otherWeek = buildSwappedSession(program, settings, noSets, ticks, "2026-11-12");
    expect(firstItemId(otherWeek.session, 3)).toBe("single_leg_rdl");
  });

  it("locks the item and keeps the swap once a set is logged under the swap's id, with no tick", () => {
    const log: WorkoutLog = {
      sessions: {
        [THURSDAY]: {
          date: THURSDAY, programWeek: 1, day: 4,
          sets: [{ exerciseId: "backpack_single_leg_rdl", blockPosition: 3, setNumber: 1, reps: 12, loggedAt: new Date("2026-11-05T10:00:00Z") }],
        },
      },
    };

    const result = buildSwappedSession(program, settings, log, new Map(), THURSDAY);

    expect(firstItemId(result.session, 3)).toBe("backpack_single_leg_rdl");
    expect([...result.locked]).toEqual([RDL_KEY]);
    // The wake-lock check counts that swapped set, so the session is in progress.
    expect(isSessionInProgress(result.session, log, THURSDAY, new Date("2026-11-05T10:05:00Z"))).toBe(true);
  });
});

describe("buildSwappedCombinedSession and buildSwappedSessionFor", () => {
  const hostDate = "2026-11-09";
  const combine = { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" };
  const combines = new Map([[hostDate, combine]]);

  it("merges the two days the way Today builds them (82 minutes, Day 2's rows keep their own block positions)", () => {
    const { session } = buildSwappedCombinedSession(program, settings, noSets, new Map(), hostDate, combine);

    expect(session.days).toEqual([1, 2]);
    expect(session.targetMinutes).toBe(82);
    const rows = session.blocks.flatMap((block) => block.parts.map((part) => `D${part.source.day}#${part.source.blockPosition}`));
    expect(rows).toEqual(["D1#1", "D2#1", "D1#2", "D2#2", "D1#3", "D2#3", "D1#4", "D2#4", "D1#5", "D1#6"]);
  });

  it("swaps a ticked row by its day-qualified key only: Day 2's RDL (2.4) and not a plain 4:", () => {
    const rdlKey = "2.4:single_leg_rdl";
    const ticked = buildSwappedCombinedSession(program, settings, noSets, new Map([[hostDate, new Set([rdlKey])]]), hostDate, combine);
    const plainKey = buildSwappedCombinedSession(program, settings, noSets, new Map([[hostDate, new Set(["4:single_leg_rdl"])]]), hostDate, combine);

    const idsOfDayTwoMiniDose = (session: typeof ticked.session) => session.blocks.flatMap((block) => block.parts).filter((part) => part.source.day === 2 && part.source.blockPosition === 4).flatMap((part) => part.block.items.map((item) => item.exercise.id));
    expect(idsOfDayTwoMiniDose(ticked.session)).toEqual(["backpack_single_leg_rdl"]);
    expect(idsOfDayTwoMiniDose(plainKey.session)).toEqual(["single_leg_rdl"]);
  });

  it("locks a row from sets logged under its own day only", () => {
    const log: WorkoutLog = {
      sessions: {
        [hostDate]: {
          date: hostDate, programWeek: 2, day: 1,
          sets: [{ exerciseId: "backpack_single_leg_rdl", day: 2, blockPosition: 4, setNumber: 1, reps: 10, loggedAt: new Date("2026-11-09T10:00:00Z") }],
        },
      },
    };

    const result = buildSwappedCombinedSession(program, settings, log, new Map(), hostDate, combine);

    expect([...result.locked]).toEqual(["2.4:single_leg_rdl"]);
    expect(isSessionInProgress(result.session, log, hostDate, new Date("2026-11-09T10:05:00Z"))).toBe(true);
  });

  it("buildSwappedSessionFor gives the combined session for a host date and the normal one otherwise", () => {
    expect(buildSwappedSessionFor(program, settings, noSets, new Map(), combines, hostDate, hostDate).session.kind).toBe("combined");
    expect(buildSwappedSessionFor(program, settings, noSets, new Map(), combines, "2026-11-11", hostDate).session.kind).toBe("training");
    expect(buildSwappedSessionFor(program, settings, noSets, new Map(), new Map(), hostDate, hostDate).session).toEqual(buildSession(program, settings, hostDate));
  });

  it("ignores a stale combine instead of failing (the start date moved)", () => {
    const moved: TrainingSettings = { ...settings, startDate: "2026-11-05" };

    expect(buildSwappedSessionFor(program, moved, noSets, new Map(), combines, hostDate, hostDate).session.kind).toBe("training"); // 9 Nov is now Day 5
  });
  it("reads a plain tick saved on the single-day screen as the host day's tick (Day 1's pull-up swap)", () => {
    const pullUpBlock3 = (session: ReturnType<typeof buildSwappedCombinedSession>["session"]) => session.blocks.flatMap((block) => block.parts).find((part) => part.source.day === 1 && part.source.blockPosition === 3)!.block.items.map((item) => item.exercise.id);
    const plain = buildSwappedCombinedSession(program, settings, noSets, new Map([[hostDate, new Set(["3:pull_up"])]]), hostDate, combine);
    const qualified = buildSwappedCombinedSession(program, settings, noSets, new Map([[hostDate, new Set(["1.3:pull_up"])]]), hostDate, combine);
    const both = buildSwappedCombinedSession(program, settings, noSets, new Map([[hostDate, new Set(["3:pull_up", "1.3:pull_up"])]]), hostDate, combine);
    const none = buildSwappedCombinedSession(program, settings, noSets, new Map(), hostDate, combine);

    // Block 3 now also holds the towel negative pull-ups, which a "3:pull_up" tick leaves alone (the tick is per exercise).
    expect(pullUpBlock3(none.session)).toEqual(["pull_up", "towel_negative_pull_up"]);
    expect(pullUpBlock3(plain.session)).not.toEqual(["pull_up", "towel_negative_pull_up"]);
    expect(pullUpBlock3(plain.session)).toEqual(pullUpBlock3(qualified.session));
    expect(pullUpBlock3(both.session)).toEqual(pullUpBlock3(qualified.session));
  });

  it("does not turn a plain tick into a swap of Day 2's row with the same position and exercise", () => {
    // Day 2's block 4 is the single-leg RDL; a plain "4:single_leg_rdl" is about the HOST day (Day 1 has no such row).
    const session = buildSwappedCombinedSession(program, settings, noSets, new Map([[hostDate, new Set(["4:single_leg_rdl"])]]), hostDate, combine).session;
    const dayTwoMini = session.blocks.flatMap((block) => block.parts).find((part) => part.source.day === 2 && part.source.blockPosition === 4)!;
    expect(dayTwoMini.block.items.map((item) => item.exercise.id)).toEqual(["single_leg_rdl"]);
  });

  it("after Undo (no combine) the plain tick still swaps the single-day session", () => {
    const ticks: NoEquipmentTicks = new Map([[hostDate, new Set(["3:pull_up"])]]);
    const withCombine = buildSwappedSessionFor(program, settings, noSets, ticks, combines, hostDate, hostDate).session;
    const undone = buildSwappedSessionFor(program, settings, noSets, ticks, new Map(), hostDate, hostDate).session;

    expect(withCombine.kind).toBe("combined");
    expect(undone.kind).toBe("training");
    expect(firstItemId(undone as SessionView, 3)).not.toBe("pull_up");
  });

  it("a lapsed combine (host date passed, nothing logged) gives the normal session on both dates", () => {
    const realToday = "2026-11-10";

    expect(buildSwappedSessionFor(program, settings, noSets, new Map(), combines, hostDate, realToday).session).toEqual(buildSession(program, settings, hostDate));
    expect(buildSwappedSessionFor(program, settings, noSets, new Map(), combines, "2026-11-10", realToday).session.kind).toBe("training");
  });

  it("builds a combined deload day (23 Nov, Day 1 + Day 2) with both days' sets halved", () => {
    const deloadCombine = { hostDay: 1, addedDay: 2, addedDate: "2026-11-24" };
    const { session } = buildSwappedCombinedSession(program, settings, noSets, new Map(), "2026-11-23", deloadCombine);

    expect(session.isDeload).toBe(true);
    expect(session.days).toEqual([1, 2]);
    const hostSlams = session.blocks.flatMap((block) => block.parts).find((part) => part.source.day === 1 && part.source.blockPosition === 2)!.block.items[0]!;
    expect(hostSlams.exercise.id).toBe("med_ball_slam");
    expect(hostSlams.sets).toHaveLength(3); // 3 x 6 on W4 D1, per the worked examples
  });
});

describe("yesterdayRemainderFor", () => {
  /** Logs one set on `date`, as the given day, for the exercise at a block position. */
  function setOn(date: string, day: number, exerciseId: string, blockPosition: number, setNumber: number): WorkoutLog["sessions"][string]["sets"][number] {
    return { exerciseId, day, blockPosition, setNumber, reps: 6, loggedAt: new Date(`${date}T22:00:00Z`) };
  }

  it("counts a plain yesterday's logged sets and what is left", () => {
    // 9 Nov is W2 D1; today is 10 Nov. Two med ball slams (block 2) logged yesterday.
    const log: WorkoutLog = { sessions: { "2026-11-09": { date: "2026-11-09", programWeek: 2, day: 1, sets: [setOn("2026-11-09", 1, "med_ball_slam", 2, 1), setOn("2026-11-09", 1, "med_ball_slam", 2, 2)] } } };

    const remainder = yesterdayRemainderFor(program, settings, log, new Map(), new Map(), [], new Map(), "2026-11-10")!;

    expect(remainder.loggedSetCount).toBe(2);
    expect(remainder.itemsWithSetsLeft).toBeGreaterThan(0);
  });

  it("is zero logged for an untouched yesterday", () => {
    expect(yesterdayRemainderFor(program, settings, noSets, new Map(), new Map(), [], new Map(), "2026-11-10")!.loggedSetCount).toBe(0);
  });

  it("counts only the host day's own items when yesterday was a combined session (rule 7)", () => {
    // 10 Nov hosted Day 2 + Day 1; a Day 1 set and a Day 2 set are logged on it. Today is 11 Nov.
    const log: WorkoutLog = {
      sessions: { "2026-11-10": { date: "2026-11-10", programWeek: 2, day: 2, sets: [setOn("2026-11-10", 1, "med_ball_slam", 2, 1), setOn("2026-11-10", 2, "split_squat_jump", 2, 1)] } },
    };
    const dayTwoOnly = yesterdayRemainderFor(program, settings, log, new Map(), new Map(), [], new Map(), "2026-11-11")!;
    const dayOneSetRemoved: WorkoutLog = { sessions: { "2026-11-10": { ...log.sessions["2026-11-10"]!, sets: [log.sessions["2026-11-10"]!.sets[1]!] } } };

    // Day 1's set is ignored: removing it changes nothing.
    expect(dayTwoOnly).toEqual(yesterdayRemainderFor(program, settings, dayOneSetRemoved, new Map(), new Map(), [], new Map(), "2026-11-11"));
    expect(dayTwoOnly.loggedSetCount).toBe(1);
  });

  it("counts the rows the finish actually brings: a started side plank (optional, dropped for time) is not one of them", () => {
    // 9 Nov (W2 D1): warm-up and slams (all 6) and pull-ups done; side plank has 1 of 2 sets, so setsLeft counts it.
    const sets = [
      ...Array.from({ length: 2 }, (_unused, index) => setOn("2026-11-09", 1, "ytwi", 1, index + 1)),
      ...Array.from({ length: 2 }, (_unused, index) => setOn("2026-11-09", 1, "pallof_press", 1, index + 1)),
      ...Array.from({ length: 6 }, (_unused, index) => setOn("2026-11-09", 1, "med_ball_slam", 2, index + 1)),
      setOn("2026-11-09", 1, "side_plank", 5, 1),
    ];
    const log: WorkoutLog = { sessions: { "2026-11-09": { date: "2026-11-09", programWeek: 2, day: 1, sets } } };

    const { session: yesterdayAlone } = buildSwappedSession(program, settings, log, new Map(), "2026-11-09");
    const countedBySetsLeft = setsLeft(yesterdayAlone, log, "2026-11-09").itemsWithSetsLeft;
    const remainder = yesterdayRemainderFor(program, settings, log, new Map(), new Map(), [], new Map(), "2026-11-10")!;

    const finish = { hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true as const };
    const { session } = buildSwappedCombinedSession(program, settings, log, new Map(), "2026-11-10", finish);
    const carriedRowCount = blockSlotsOf(session).filter((slot) => slot.source.day === 1).reduce((count, slot) => count + slot.block.items.length, 0);

    expect(blockSlotsOf(session).flatMap((slot) => slot.block.items.map((item) => item.exercise.id))).not.toContain("side_plank");
    expect(countedBySetsLeft).toBe(carriedRowCount + 1);
    expect(remainder.itemsWithSetsLeft).toBe(carriedRowCount);
  });

  it("is undefined when yesterday is the rest day, before the start, or the program has no session there", () => {
    expect(yesterdayRemainderFor(program, settings, noSets, new Map(), new Map(), [], new Map(), "2026-11-16")).toBeUndefined(); // yesterday 15 Nov is the rest day
    expect(yesterdayRemainderFor(program, settings, noSets, new Map(), new Map(), [], new Map(), "2026-11-02")).toBeUndefined(); // yesterday is before the start
  });
});

describe("buildSwappedCombinedSession for a stored finish (part-done day added to the next date)", () => {
  /** A set logged on `date` for `day`. */
  function setOn(date: string, day: number, exerciseId: string, blockPosition: number, setNumber: number): WorkoutLog["sessions"][string]["sets"][number] {
    return { exerciseId, day, blockPosition, setNumber, reps: 6, loggedAt: new Date(`${date}T22:00:00Z`) };
  }

  /** `count` sets of an item. */
  function setsOf(date: string, day: number, exerciseId: string, blockPosition: number, count: number): WorkoutLog["sessions"][string]["sets"] {
    return Array.from({ length: count }, (_unused, index) => setOn(date, day, exerciseId, blockPosition, index + 1));
  }

  /** "D<day>#<position>" of every row, in the order Today shows them. */
  function rowsOf(session: ReturnType<typeof buildSwappedCombinedSession>["session"]): string[] {
    return session.blocks.flatMap((block) => block.parts.map((part) => `D${part.source.day}#${part.source.blockPosition}`));
  }

  it("9 Nov (W2 D1) warm-up and slams done, finished on 10 Nov (D2): Day 1's warm-up and slams are left out", () => {
    const dayOneSets = [...setsOf("2026-11-09", 1, "ytwi", 1, 2), ...setsOf("2026-11-09", 1, "pallof_press", 1, 2), ...setsOf("2026-11-09", 1, "med_ball_slam", 2, 6)];
    const log: WorkoutLog = { sessions: { "2026-11-09": { date: "2026-11-09", programWeek: 2, day: 1, sets: dayOneSets } } };
    const finish = { hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true as const };

    const { session } = buildSwappedCombinedSession(program, settings, log, new Map(), "2026-11-10", finish);

    expect(session.days).toEqual([1, 2]);
    expect(session.finishOf).toBe(1);
    // Day 2's own warm-up and jumps stay in full; Day 1 brings blocks 3 to 6 with their own positions.
    expect(rowsOf(session)).toEqual(["D2#1", "D2#2", "D1#3", "D2#3", "D1#4", "D2#4", "D1#5", "D1#6"]);
    // Day 2 (32) plus the 45 minutes left of Day 1 (57 scaled by 25 of 31 required sets, to the nearest 5), less 4 for dropped extras.
    expect(session.targetMinutes).toBe(32 + 45 - 4);
  });

  it("sets saved on the host date with day = 1 are found by the row's own day and position (blockSlotsOf)", () => {
    const dayOneSets = setsOf("2026-11-09", 1, "ytwi", 1, 2);
    const hostSets = setsOf("2026-11-10", 1, "pull_up", 3, 2); // a carried row: host date, day = added day, original position 3
    const log: WorkoutLog = {
      sessions: {
        "2026-11-09": { date: "2026-11-09", programWeek: 2, day: 1, sets: dayOneSets },
        "2026-11-10": { date: "2026-11-10", programWeek: 2, day: 2, sets: hostSets },
      },
    };
    const finish = { hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true as const };

    const { session } = buildSwappedCombinedSession(program, settings, log, new Map(), "2026-11-10", finish);
    const carriedPullUp = blockSlotsOf(session).find((slot) => slot.source.day === 1 && slot.source.blockPosition === 3)!;

    expect(carriedPullUp.block.items[0]!.exercise.id).toBe("pull_up");
    expect(setsLeft(session, log, "2026-11-10").loggedSetCount).toBe(2);
  });

  it("reads the added day's swap from the ticks and sets of the ADDED date, and locks it", () => {
    // Day 1 ticked "No equipment" for its pull-ups on 9 Nov (plain key) and logged a warm-up set there.
    const log: WorkoutLog = { sessions: { "2026-11-09": { date: "2026-11-09", programWeek: 2, day: 1, sets: setsOf("2026-11-09", 1, "ytwi", 1, 2) } } };
    const ticks: NoEquipmentTicks = new Map([["2026-11-09", new Set(["3:pull_up"])]]);
    const finish = { hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true as const };

    const { session } = buildSwappedCombinedSession(program, settings, log, ticks, "2026-11-10", finish);
    const carriedBlock = blockSlotsOf(session).find((slot) => slot.source.day === 1 && slot.source.blockPosition === 3)!.block;

    expect(carriedBlock.items[0]!.exercise.id).not.toBe("pull_up");
    expect(carriedBlock.items[0]!.swappedFrom?.id).toBe("pull_up");
  });

  it("Day 4 swings carried into Day 5 (13 Nov): Day 5's back extensions are left out, its other rows stay", () => {
    const log: WorkoutLog = { sessions: { "2026-11-12": { date: "2026-11-12", programWeek: 2, day: 4, sets: setsOf("2026-11-12", 4, "single_leg_hip_thrust", 1, 2) } } };
    const finish = { hostDay: 5, addedDay: 4, addedDate: "2026-11-12", finish: true as const };

    const { session } = buildSwappedCombinedSession(program, settings, log, new Map(), "2026-11-13", finish);
    const exerciseIds = blockSlotsOf(session).flatMap((slot) => slot.block.items.map((item) => item.exercise.id));

    expect(session.days).toEqual([4, 5]);
    expect(exerciseIds).toContain("kettlebell_swing");
    expect(exerciseIds).not.toContain("back_extension");
    expect(exerciseIds).toContain("hanging_leg_raise");
  });

  it("Day 4 with swings and RDL done: Day 5 keeps its back extensions", () => {
    const sets = [...setsOf("2026-11-12", 4, "kettlebell_swing", 2, 8), ...setsOf("2026-11-12", 4, "single_leg_rdl", 3, 3)];
    const log: WorkoutLog = { sessions: { "2026-11-12": { date: "2026-11-12", programWeek: 2, day: 4, sets } } };
    const finish = { hostDay: 5, addedDay: 4, addedDate: "2026-11-12", finish: true as const };

    const { session } = buildSwappedCombinedSession(program, settings, log, new Map(), "2026-11-13", finish);

    expect(blockSlotsOf(session).flatMap((slot) => slot.block.items.map((item) => item.exercise.id))).toContain("back_extension");
  });

  it("Day 6 finished on the rest day (15 Nov): a short session with only the carried blocks, via buildSwappedSessionFor", () => {
    const sets = [...setsOf("2026-11-14", 6, "cossack_squat", 1, 2), ...setsOf("2026-11-14", 6, "single_leg_hip_thrust", 1, 2), ...setsOf("2026-11-14", 6, "lateral_skater_bound", 2, 2)];
    const log: WorkoutLog = { sessions: { "2026-11-14": { date: "2026-11-14", programWeek: 2, day: 6, sets } } };
    const combines = new Map([["2026-11-15", { hostDay: 7, addedDay: 6, addedDate: "2026-11-14", finish: true as const }]]);

    const { session } = buildSwappedSessionFor(program, settings, log, new Map(), combines, "2026-11-15", "2026-11-15");

    expect(session.kind).toBe("combined");
    if (session.kind !== "combined") return;
    expect(session.days).toEqual([6, 7]);
    expect(session.finishOf).toBe(6);
    expect(rowsOf(session)).toEqual(["D6#2", "D6#3", "D6#4", "D6#5"]); // all of Day 6 except the warm-up
    expect(session.targetMinutes).toBeGreaterThanOrEqual(5);
  });

  it("a carried part-done row has only its sets left, and a set logged on the host date counts against them (via buildSwappedSessionFor)", () => {
    // Day 1's slams (block 2): 2 of 6 done on 9 Nov. Finished on 10 Nov (Day 2).
    const log: WorkoutLog = { sessions: { "2026-11-09": { date: "2026-11-09", programWeek: 2, day: 1, sets: setsOf("2026-11-09", 1, "med_ball_slam", 2, 2) } } };
    const combines = new Map([["2026-11-10", { hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true as const }]]);

    const carriedSlams = (currentLog: WorkoutLog) => {
      const { session } = buildSwappedSessionFor(program, settings, currentLog, new Map(), combines, "2026-11-10", "2026-11-10");
      if (session.kind !== "combined") throw new Error("expected a combined session");
      return { session, row: blockSlotsOf(session).find((slot) => slot.source.day === 1 && slot.source.blockPosition === 2)!.block.items[0]! };
    };

    const before = carriedSlams(log);
    expect(before.row.sets).toHaveLength(4);
    expect(before.row.carriedFromYesterday).toEqual({ done: 2, total: 6 });

    // Set 1 of today's numbering: host date, day = added day, the slams' original block position.
    const withSetOne: WorkoutLog = {
      sessions: { ...log.sessions, "2026-11-10": { date: "2026-11-10", programWeek: 2, day: 2, sets: setsOf("2026-11-10", 1, "med_ball_slam", 2, 1) } },
    };
    const after = carriedSlams(withSetOne);
    const slamSlot = blockSlotsOf(after.session).find((slot) => slot.source.day === 1 && slot.source.blockPosition === 2)!;

    // The cut row needs 4; one logged today leaves 3 (the row is still counted among the items with sets left).
    expect(setsNeededToComplete(slamSlot.block.items[0]!, slamSlot.block)).toBe(4);
    expect(setsLeft(after.session, withSetOne, "2026-11-10").requiredSetsLeft - setsLeft(after.session, log, "2026-11-10").requiredSetsLeft).toBe(-1);
  });

  it("a plain combine (no finish flag) is not a finish, even with sets on its added date: both days in full", () => {
    const log: WorkoutLog = { sessions: { "2026-11-09": { date: "2026-11-09", programWeek: 2, day: 1, sets: setsOf("2026-11-09", 1, "ytwi", 1, 2) } } };
    const { session } = buildSwappedCombinedSession(program, settings, log, new Map(), "2026-11-10", { hostDay: 2, addedDay: 1, addedDate: "2026-11-09" });

    expect(session.finishOf).toBeUndefined();
    expect(rowsOf(session)).toContain("D1#1");
  });

  it("tap Finish, then delete all of yesterday's sets: it stays a finish; with nothing done, every non-warm-up item of Day 1 is carried", () => {
    // The stored record says finish, whatever the log now holds. Nothing is done on 9 Nov, so
    // remainingPartOf keeps every item with sets to do; only the warm-up is left out.
    const finish = { hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true as const };

    const { session } = buildSwappedCombinedSession(program, settings, noSets, new Map(), "2026-11-10", finish);

    expect(session.finishOf).toBe(1);
    expect(rowsOf(session)).not.toContain("D1#1");
    expect(rowsOf(session)).toEqual(expect.arrayContaining(["D1#2", "D1#3", "D1#4", "D1#5", "D1#6"]));

    // And through buildSwappedSessionFor, the entry point Today uses.
    const viaFor = buildSwappedSessionFor(program, settings, noSets, new Map(), new Map([["2026-11-10", finish]]), "2026-11-10", "2026-11-10").session;
    expect(viaFor.kind).toBe("combined");
  });

  it("the finish's added date (9 Nov) keeps its own session when viewed, and the rule 7 chain builds both combined sessions", () => {
    const log: WorkoutLog = {
      sessions: {
        "2026-11-09": { date: "2026-11-09", programWeek: 2, day: 1, sets: setsOf("2026-11-09", 1, "ytwi", 1, 2) },
        "2026-11-10": { date: "2026-11-10", programWeek: 2, day: 2, sets: setsOf("2026-11-10", 2, "split_squat_jump", 2, 1) },
        "2026-11-11": { date: "2026-11-11", programWeek: 2, day: 3, sets: setsOf("2026-11-11", 3, "pull_up", 3, 1) },
      },
    };
    const chain = new Map([
      ["2026-11-10", { hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true as const }],
      ["2026-11-11", { hostDay: 3, addedDay: 2, addedDate: "2026-11-10", finish: true as const }],
    ]);
    const sessionOn = (date: string) => buildSwappedSessionFor(program, settings, log, new Map(), chain, date, "2026-11-11").session;

    // 9 Nov: a ?date= preview or the log screen still sees plain Day 1 (a donor date would have no session).
    const ninth = sessionOn("2026-11-09");
    expect(ninth.kind).toBe("training");

    const tenth = sessionOn("2026-11-10");
    const eleventh = sessionOn("2026-11-11");
    expect(tenth.kind === "combined" && tenth.days).toEqual([1, 2]);
    expect(eleventh.kind === "combined" && eleventh.days).toEqual([2, 3]);
  });
  describe("choices made on the added date (yesterday) carry into the finish", () => {
    const yesterday = "2026-11-09";
    const finish = { hostDay: 2, addedDay: 1, addedDate: yesterday, finish: true as const };
    /** Day 1's warm-up and one slam logged yesterday; the rest of Day 1 is left. */
    const partDoneLog: WorkoutLog = { sessions: { [yesterday]: { date: yesterday, programWeek: 2, day: 1, sets: [...setsOf(yesterday, 1, "ytwi", 1, 2), ...setsOf(yesterday, 1, "med_ball_slam", 2, 1)] } } };
    const boxingSkippedYesterday = new Map([[yesterday, new Set(["1:6"])]]);

    it("yesterday's skipped boxing stays skipped in the carried part: no heavy bag row, and the offer count equals the carried rows", () => {
      const remainder = yesterdayRemainderFor(program, settings, partDoneLog, new Map(), boxingSkippedYesterday, [], new Map(), "2026-11-10")!;

      const { session } = buildSwappedSessionFor(program, settings, partDoneLog, new Map(), new Map([["2026-11-10", finish]]), "2026-11-10", "2026-11-10", boxingSkippedYesterday);
      if (session.kind !== "combined") throw new Error("expected a combined session");
      const carriedRows = blockSlotsOf(session).filter((slot) => slot.source.day === 1 && !slot.block.skipped).flatMap((slot) => slot.block.items);
      const boxingBlock = blockSlotsOf(session).find((slot) => slot.source.day === 1 && slot.source.blockPosition === 6)!.block;

      expect(boxingBlock.skipped).toBe(true);
      expect(carriedRows.map((item) => item.exercise.id)).not.toContain("heavy_bag");
      expect(remainder.itemsWithSetsLeft).toBe(carriedRows.length);
    });

    it("without a skip the boxing block is carried, and a skip stored under the host date works as before", () => {
      const rowsOfBoxing = (skips: Map<string, Set<string>>) => {
        const { session } = buildSwappedSessionFor(program, settings, partDoneLog, new Map(), new Map([["2026-11-10", finish]]), "2026-11-10", "2026-11-10", skips);
        if (session.kind !== "combined") throw new Error("expected a combined session");
        return blockSlotsOf(session).find((slot) => slot.source.day === 1 && slot.source.blockPosition === 6)!.block.skipped === true;
      };

      expect(rowsOfBoxing(new Map())).toBe(false);
      expect(rowsOfBoxing(new Map([["2026-11-10", new Set(["1:6"])]]))).toBe(true);
    });

    it("a skip stored yesterday never hides a block that already has sets logged (logged sets win)", () => {
      const startedBoxing: WorkoutLog = { sessions: { [yesterday]: { ...partDoneLog.sessions[yesterday]!, sets: [...partDoneLog.sessions[yesterday]!.sets, ...setsOf(yesterday, 1, "heavy_bag", 6, 1)] } } };

      const { session } = buildSwappedSessionFor(program, settings, startedBoxing, new Map(), new Map([["2026-11-10", finish]]), "2026-11-10", "2026-11-10", boxingSkippedYesterday);
      if (session.kind !== "combined") throw new Error("expected a combined session");

      expect(blockSlotsOf(session).find((slot) => slot.source.day === 1 && slot.source.blockPosition === 6)?.block.skipped).not.toBe(true);
    });

    it("an injury add-back chosen yesterday carries over: the pull-up EMOM is back (halved) in the carried part", () => {
      const shoulder = [{ area: "shoulder" as const, side: "both" as const, from: "2026-11-01" }];
      const pullUpIn = (choices: Map<string, Map<string, "addBack">>) => {
        const { session } = buildSwappedCombinedSession(program, settings, partDoneLog, new Map(), "2026-11-10", finish, new Set(), shoulder, choices);
        return blockSlotsOf(session).find((slot) => slot.source.day === 1 && slot.source.blockPosition === 3)?.block.items[0];
      };

      const leftOut = pullUpIn(new Map());
      const addedBackYesterday = pullUpIn(new Map([[yesterday, new Map([["3:pull_up", "addBack" as const]])]]));
      const addedBackToday = pullUpIn(new Map([["2026-11-10", new Map([["1.3:pull_up", "addBack" as const]])]]));

      expect(leftOut?.leftOut).toBeDefined();
      expect(addedBackYesterday?.leftOut).toBeUndefined();
      expect(addedBackYesterday?.exercise.id).toBe("pull_up");
      expect(addedBackToday?.leftOut).toBeUndefined();
    });
  });
});
