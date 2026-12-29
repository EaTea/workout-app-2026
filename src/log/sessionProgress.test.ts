import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseProgram } from "../program/parse";
import { blockSlotsOf, combineSessions, type CombinedSession } from "../program/combine";
import { buildSession, type SessionView } from "../program/schedule";
import type { TrainingSettings } from "../settings/model";
import { countSetsForItem } from "./itemSets";
import type { LoggedSet, WorkoutLog } from "./model";
import { isSessionInProgress as isInProgressAt, SESSION_IDLE_TIMEOUT_MILLISECONDS, setsLeft } from "./sessionProgress";

const program = parseProgram(JSON.parse(readFileSync("public/program.json", "utf-8"))).program;
const settings: TrainingSettings = { startDate: "2026-11-02", maxReps: { pull_up: 12, dip: 15 }, maxSavedOn: {}, maxHistory: {} };

/** A training day (W2 D1) used by most tests. */
const trainingDate = "2026-11-09";

/** Ten minutes after the sets built by `allSetsOf` were logged: well inside the idle timeout. */
const shortlyAfterLogging = new Date("2026-11-09T18:10:00Z");

/** `isSessionInProgress` at `shortlyAfterLogging` unless a time is given. */
function isSessionInProgress(session: SessionView | CombinedSession, log: WorkoutLog, date: string, now: Date = shortlyAfterLogging): boolean {
  return isInProgressAt(session, log, date, now);
}

/** Builds the session for `date` with the shared settings. */
function sessionOn(date: string): SessionView {
  return buildSession(program, settings, date);
}

/** Every set of every item of a training session, as logged sets (what "everything logged" looks like). */
function allSetsOf(session: SessionView): LoggedSet[] {
  if (session.kind !== "training") throw new Error("expected a training day");

  const sets: LoggedSet[] = [];
  session.blocks.forEach((block, blockIndex) => {
    for (const item of block.items) {
      for (let setNumber = 1; setNumber <= countSetsForItem(item, block); setNumber++) {
        sets.push({ exerciseId: item.exercise.id, blockPosition: blockIndex + 1, setNumber, loggedAt: new Date("2026-11-09T18:00:00Z") });
      }
    }
  });
  return sets;
}

/** A log holding `sets` on `date`. */
function logWith(date: string, sets: LoggedSet[]): WorkoutLog {
  return { sessions: sets.length === 0 ? {} : { [date]: { date, sets } } };
}

/**
 * W2 D1 as the program defines it (hand-counted from public/program.json):
 *
 *   block 1 warm-up       ytwi 2 + pallof_press 2 + neck_isometric 2 = 6 sets, never required
 *   block 2 explosive     med_ball_slam 6
 *   block 3 mainStrength  pull_up 9, towel_negative_pull_up 3
 *   block 4 miniDose      dip 2
 *   block 5 core          back_extension 4, hanging_leg_raise 3, side_plank 2 (optional)
 *   block 6 finisher      heavy_bag 5 rounds, complete at its low end 4
 *
 * Required: 7 items, 6 + 9 + 3 + 2 + 4 + 3 + 4 = 31 sets. Every set of every item: 6 + 31 + 2 + 1 = 40.
 */
const trainingDayRequiredItems = 7;
const trainingDayRequiredSets = 31;
const trainingDayWarmupSets = 6;
const trainingDayAllSets = 40;

describe("setsLeft", () => {
  it("counts the whole required session as left when nothing is logged", () => {
    expect(setsLeft(sessionOn(trainingDate), logWith(trainingDate, []), trainingDate)).toEqual({
      loggedSetCount: 0,
      itemsWithSetsLeft: trainingDayRequiredItems,
      requiredSetsLeft: trainingDayRequiredSets,
    });
  });

  it("counts a partly logged session: two slams and one pull-up leave all seven items open", () => {
    const session = sessionOn(trainingDate);
    const sets = allSetsOf(session);
    const partial = [
      ...sets.filter((set) => set.exerciseId === "med_ball_slam").slice(0, 2),
      ...sets.filter((set) => set.exerciseId === "pull_up").slice(0, 1),
    ];
    expect(partial).toHaveLength(3);

    expect(setsLeft(session, logWith(trainingDate, partial), trainingDate)).toEqual({
      loggedSetCount: 3,
      itemsWithSetsLeft: trainingDayRequiredItems,
      requiredSetsLeft: trainingDayRequiredSets - 3,
    });
  });

  it("drops an item from the count once all its sets are logged", () => {
    const session = sessionOn(trainingDate);
    const sets = allSetsOf(session);
    const allSlams = sets.filter((set) => set.exerciseId === "med_ball_slam");
    expect(allSlams).toHaveLength(6);

    expect(setsLeft(session, logWith(trainingDate, allSlams), trainingDate)).toEqual({
      loggedSetCount: 6,
      itemsWithSetsLeft: trainingDayRequiredItems - 1,
      requiredSetsLeft: trainingDayRequiredSets - 6,
    });
  });

  it("has nothing left when every set is logged", () => {
    const session = sessionOn(trainingDate);

    expect(setsLeft(session, logWith(trainingDate, allSetsOf(session)), trainingDate)).toEqual({
      loggedSetCount: trainingDayAllSets,
      itemsWithSetsLeft: 0,
      requiredSetsLeft: 0,
    });
  });

  it("counts warm-up sets as logged but leaves the required work untouched", () => {
    const session = sessionOn(trainingDate);
    const warmupSets = allSetsOf(session).filter((set) => set.blockPosition === 1);
    expect(warmupSets).toHaveLength(trainingDayWarmupSets);

    expect(setsLeft(session, logWith(trainingDate, warmupSets), trainingDate)).toEqual({
      loggedSetCount: trainingDayWarmupSets,
      itemsWithSetsLeft: trainingDayRequiredItems,
      requiredSetsLeft: trainingDayRequiredSets,
    });
  });

  it("does not count an unstarted optional item (side plank) as left", () => {
    const session = sessionOn(trainingDate);
    const withoutSidePlank = allSetsOf(session).filter((set) => set.exerciseId !== "side_plank");

    expect(setsLeft(session, logWith(trainingDate, withoutSidePlank), trainingDate)).toEqual({
      loggedSetCount: trainingDayAllSets - 2,
      itemsWithSetsLeft: 0,
      requiredSetsLeft: 0,
    });
  });

  it("counts a started optional item as left until its sets are done", () => {
    const session = sessionOn(trainingDate);
    const everything = allSetsOf(session);
    const withOneSidePlankSet = everything.filter((set) => set.exerciseId !== "side_plank" || set.setNumber === 1);

    expect(setsLeft(session, logWith(trainingDate, withOneSidePlankSet), trainingDate)).toEqual({
      loggedSetCount: trainingDayAllSets - 1,
      itemsWithSetsLeft: 1,
      requiredSetsLeft: 1,
    });
  });

  it("counts a skipped set as done", () => {
    const session = sessionOn(trainingDate);
    const everythingButOneDip = allSetsOf(session).filter((set) => !(set.exerciseId === "dip" && set.setNumber === 2));
    const dipBlock = 4;

    // Without the skip, the second dip set is still to do.
    expect(setsLeft(session, logWith(trainingDate, everythingButOneDip), trainingDate)).toMatchObject({ itemsWithSetsLeft: 1, requiredSetsLeft: 1 });

    const skippedLog: WorkoutLog = {
      sessions: {
        [trainingDate]: {
          date: trainingDate,
          // The real app records the day on the session; skips are matched to a row by it.
          day: 1,
          sets: everythingButOneDip,
          skippedSets: [{ exerciseId: "dip", blockPosition: dipBlock, setNumber: 2 }],
        },
      },
    };
    expect(setsLeft(session, skippedLog, trainingDate)).toEqual({
      loggedSetCount: trainingDayAllSets - 1,
      itemsWithSetsLeft: 0,
      requiredSetsLeft: 0,
    });
  });

  it("counts a heavy-bag rounds range as complete at its low end", () => {
    const session = sessionOn(trainingDate);
    const everythingButBag = allSetsOf(session).filter((set) => set.exerciseId !== "heavy_bag");
    const bagRounds = (count: number): LoggedSet[] =>
      Array.from({ length: count }, (_unused, index) => ({ exerciseId: "heavy_bag", blockPosition: 6, setNumber: index + 1, loggedAt: new Date("2026-11-09T18:00:00Z") }));

    expect(setsLeft(session, logWith(trainingDate, [...everythingButBag, ...bagRounds(3)]), trainingDate)).toMatchObject({ itemsWithSetsLeft: 1, requiredSetsLeft: 1 });
    expect(setsLeft(session, logWith(trainingDate, [...everythingButBag, ...bagRounds(4)]), trainingDate)).toMatchObject({ itemsWithSetsLeft: 0, requiredSetsLeft: 0 });
  });

  it("returns all zeros for a rest day or a session that is not a training day", () => {
    const zeros = { loggedSetCount: 0, itemsWithSetsLeft: 0, requiredSetsLeft: 0 };
    const restDate = ["2026-11-03", "2026-11-05", "2026-11-07", "2026-11-08"].find((date) => sessionOn(date).kind === "rest");
    expect(restDate).toBeDefined();

    const strayLog = logWith(restDate!, allSetsOf(sessionOn(trainingDate)).slice(0, 1));
    expect(setsLeft(sessionOn(restDate!), strayLog, restDate!)).toEqual(zeros);
    expect(setsLeft({ kind: "complete" }, { sessions: {} }, "2030-01-01")).toEqual(zeros);
  });
});

describe("isSessionInProgress", () => {
  it("is false before anything is logged", () => {
    expect(isSessionInProgress(sessionOn(trainingDate), logWith(trainingDate, []), trainingDate)).toBe(false);
  });

  it("is true once some but not all sets are logged", () => {
    const session = sessionOn(trainingDate);
    const sets = allSetsOf(session);

    expect(isSessionInProgress(session, logWith(trainingDate, sets.slice(0, 1)), trainingDate)).toBe(true);
    // Everything but the last med ball slam set: still one set to go.
    const allButLastSlam = sets.filter((set) => !(set.exerciseId === "med_ball_slam" && set.setNumber === 6));
    expect(allButLastSlam).toHaveLength(sets.length - 1);
    expect(isSessionInProgress(session, logWith(trainingDate, allButLastSlam), trainingDate)).toBe(true);
  });

  it("is false once every set is logged", () => {
    const session = sessionOn(trainingDate);

    expect(isSessionInProgress(session, logWith(trainingDate, allSetsOf(session)), trainingDate)).toBe(false);
  });

  it("ends the session when only an untouched optional item (side plank) is left, but not a started one", () => {
    const session = sessionOn(trainingDate);
    const everything = allSetsOf(session);
    const withoutSidePlank = everything.filter((set) => set.exerciseId !== "side_plank");
    expect(withoutSidePlank.length).toBeLessThan(everything.length);
    expect(isSessionInProgress(session, logWith(trainingDate, withoutSidePlank), trainingDate)).toBe(false);

    const oneSidePlankSet = everything.filter((set) => set.exerciseId === "side_plank").slice(0, 1);
    expect(isSessionInProgress(session, logWith(trainingDate, [...withoutSidePlank, ...oneSidePlankSet]), trainingDate)).toBe(true);
  });

  it("ignores sets logged on other dates", () => {
    const session = sessionOn(trainingDate);
    const sets = allSetsOf(session).slice(0, 1);

    expect(isSessionInProgress(session, logWith("2026-11-02", sets), trainingDate)).toBe(false);
  });

  it("is false on a rest day, before the start date and without a start date", () => {
    const restDate = ["2026-11-03", "2026-11-05", "2026-11-07", "2026-11-08"].find((date) => sessionOn(date).kind === "rest");
    expect(restDate).toBeDefined();

    const strayLog = logWith(restDate!, allSetsOf(sessionOn(trainingDate)).slice(0, 1));
    expect(isSessionInProgress(sessionOn(restDate!), strayLog, restDate!)).toBe(false);

    expect(isSessionInProgress({ kind: "notStarted", startsOn: "2026-11-02" }, { sessions: {} }, "2026-11-01")).toBe(false);
    expect(isSessionInProgress({ kind: "noStartDate" }, { sessions: {} }, trainingDate)).toBe(false);
    expect(isSessionInProgress({ kind: "complete" }, { sessions: {} }, "2030-01-01")).toBe(false);
  });

  it("ends 45 minutes after the most recent logged set, and a later set restarts the clock", () => {
    const session = sessionOn(trainingDate);
    const [first, second] = allSetsOf(session);
    const early = { ...first!, loggedAt: new Date("2026-11-09T18:00:00Z") };
    const late = { ...second!, loggedAt: new Date("2026-11-09T18:30:00Z") };
    const justBefore = (loggedAt: Date) => new Date(loggedAt.getTime() + SESSION_IDLE_TIMEOUT_MILLISECONDS - 1);
    const exactly = (loggedAt: Date) => new Date(loggedAt.getTime() + SESSION_IDLE_TIMEOUT_MILLISECONDS);

    expect(isSessionInProgress(session, logWith(trainingDate, [early]), trainingDate, justBefore(early.loggedAt))).toBe(true);
    expect(isSessionInProgress(session, logWith(trainingDate, [early]), trainingDate, exactly(early.loggedAt))).toBe(false);

    // The second set (30 minutes later) keeps it open past the first set's 45 minutes.
    expect(isSessionInProgress(session, logWith(trainingDate, [early, late]), trainingDate, exactly(early.loggedAt))).toBe(true);
    expect(isSessionInProgress(session, logWith(trainingDate, [early, late]), trainingDate, exactly(late.loggedAt))).toBe(false);
  });

  it("does not need the warm-up block to be logged", () => {
    const session = sessionOn(trainingDate);
    if (session.kind !== "training") throw new Error("expected a training day");
    const warmupPositions = session.blocks.flatMap((block, index) => (block.type === "warmup" ? [index + 1] : []));
    expect(warmupPositions.length).toBeGreaterThan(0);

    const withoutWarmup = allSetsOf(session).filter((set) => !warmupPositions.includes(set.blockPosition));
    expect(isSessionInProgress(session, logWith(trainingDate, withoutWarmup), trainingDate)).toBe(false);
  });

  it("is in progress after only a warm-up set is logged", () => {
    const session = sessionOn(trainingDate);
    const warmupSet = allSetsOf(session).find((set) => set.blockPosition === 1);
    expect(isSessionInProgress(session, logWith(trainingDate, [warmupSet!]), trainingDate)).toBe(true);
  });

  it("counts a heavy-bag rounds range (4-5) as complete at its low end", () => {
    const session = sessionOn(trainingDate);
    if (session.kind !== "training") throw new Error("expected a training day");
    const bagBlock = session.blocks.findIndex((block) => block.items.some((item) => item.exercise.id === "heavy_bag")) + 1;
    const bagItem = session.blocks[bagBlock - 1]!.items.find((item) => item.exercise.id === "heavy_bag")!;
    expect(bagItem.rounds).toEqual({ min: 4, max: 5 });

    const everythingButBag = allSetsOf(session).filter((set) => set.exerciseId !== "heavy_bag");
    const bagRounds = (count: number): LoggedSet[] =>
      Array.from({ length: count }, (_unused, index) => ({ exerciseId: "heavy_bag", blockPosition: bagBlock, setNumber: index + 1, loggedAt: new Date("2026-11-09T18:00:00Z") }));

    expect(isSessionInProgress(session, logWith(trainingDate, [...everythingButBag, ...bagRounds(3)]), trainingDate)).toBe(true);
    expect(isSessionInProgress(session, logWith(trainingDate, [...everythingButBag, ...bagRounds(4)]), trainingDate)).toBe(false);
  });
});

describe("isSessionInProgress for a combined session", () => {
  // 9 Nov (W2 D1) with Day 2 added.
  const hostDate = "2026-11-09";
  const combine = { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" };

  /** The combined session for 9 Nov. */
  function combinedSession(): CombinedSession {
    return combineSessions(program, buildSession(program, settings, hostDate), buildSession(program, settings, combine.addedDate));
  }

  /** Every set of every row of the combined session, each carrying its own day. */
  function allCombinedSets(session: CombinedSession): LoggedSet[] {
    const sets: LoggedSet[] = [];
    for (const { source, block } of blockSlotsOf(session)) {
      for (const item of block.items) {
        for (let setNumber = 1; setNumber <= countSetsForItem(item, block); setNumber++) {
          sets.push({ exerciseId: item.exercise.id, day: source.day, blockPosition: source.blockPosition, setNumber, loggedAt: new Date("2026-11-09T18:00:00Z") });
        }
      }
    }
    return sets;
  }

  it("is false before anything is logged, true with some sets, false once everything is logged", () => {
    const session = combinedSession();
    const sets = allCombinedSets(session);

    expect(isInProgressAt(session, logWith(hostDate, []), hostDate, shortlyAfterLogging)).toBe(false);
    expect(isInProgressAt(session, logWith(hostDate, sets.slice(0, 1)), hostDate, shortlyAfterLogging)).toBe(true);
    expect(isInProgressAt(session, logWith(hostDate, sets), hostDate, shortlyAfterLogging)).toBe(false);
  });

  it("counts each row by its own day: Day 2's block 2 sets do not complete Day 1's block 2", () => {
    const session = combinedSession();
    const everythingButDayOneSlams = allCombinedSets(session).filter((set) => !(set.day === 1 && set.exerciseId === "med_ball_slam"));

    // Day 1's slams are still to do, so the session is open even though a block-2 set of Day 2 is logged.
    expect(isInProgressAt(session, logWith(hostDate, everythingButDayOneSlams), hostDate, shortlyAfterLogging)).toBe(true);
  });

  it("a set without its day (a stray old set) still counts for the row it matches", () => {
    const session = combinedSession();
    const sets = allCombinedSets(session).map(({ day: _day, ...rest }) => rest);

    // Every row's sets are found by block position and exercise alone, so the session reads as fully logged.
    expect(isInProgressAt(session, logWith(hostDate, sets), hostDate, shortlyAfterLogging)).toBe(false);
  });
});

describe("isSessionInProgress when an earlier block is left out of the week", () => {
  // A small program whose Day 1 explosive block (block 2) has no item in week 2, so week 2 has
  // only warm-up (block 1) and core (block 3): the core block keeps position 3, not 2.
  const gappedJson = {
    program: { name: "Gapped", goal: "Test", lengthWeeks: 2, restDay: 7, sessionOrder: ["warmup", "explosive", "core"], rules: ["Keep it simple."] },
    exercises: {
      arm_circles: { name: "Arm circles", category: "warmup", evidence: "coaching practice" },
      plyo_push_up: { name: "Plyo push-ups", category: "explosive", evidence: "coaching practice" },
      plank: { name: "Plank", category: "core", evidence: "coaching practice" },
    },
    days: [
      {
        day: 1,
        focus: "Gap",
        targetMinutes: 20,
        blocks: [
          { type: "warmup", items: [{ exercise: "arm_circles", sets: 1, reps: 10 }] },
          { type: "explosive", items: [{ exercise: "plyo_push_up", weeks: [1], sets: 2, reps: 5, restSec: 45 }] },
          { type: "core", items: [{ exercise: "plank", sets: 2, reps: 10 }] },
        ],
      },
    ],
    progression: [{ weeks: [1, 2], phase: "Base", changes: ["Build"] }],
  };
  const gapped = parseProgram(gappedJson).program;
  const gappedSettings: TrainingSettings = { startDate: "2026-11-02", maxReps: {}, maxSavedOn: {}, maxHistory: {} };
  const week2Day1 = "2026-11-09";
  const loggedAt = new Date("2026-11-09T18:00:00Z");

  /** Core sets logged under the given block position. */
  function plankSets(blockPosition: number, count: number): LoggedSet[] {
    return Array.from({ length: count }, (_unused, index) => ({ exerciseId: "plank", blockPosition, setNumber: index + 1, loggedAt }));
  }

  it("looks for logged sets at the block's original position", () => {
    const session = buildSession(gapped, gappedSettings, week2Day1);
    if (session.kind !== "training") throw new Error("expected a training day");
    expect(session.blocks.map((block) => block.position)).toEqual([1, 3]);

    // Core logged at position 3 (as Today logs it) with one of two sets still to do: in progress.
    expect(isSessionInProgress(session, logWith(week2Day1, plankSets(3, 1)), week2Day1)).toBe(true);
    // Both core sets at position 3 finish the session.
    expect(isSessionInProgress(session, logWith(week2Day1, plankSets(3, 2)), week2Day1)).toBe(false);
  });

  it("does not count sets under the position the block would have if the gap renumbered it", () => {
    const session = buildSession(gapped, gappedSettings, week2Day1);

    // A warm-up set shows the session has started. Position 2 is the left-out explosive block, so
    // core sets filed there must not complete the core block.
    const warmupSet: LoggedSet = { exerciseId: "arm_circles", blockPosition: 1, setNumber: 1, loggedAt };
    expect(isSessionInProgress(session, logWith(week2Day1, [warmupSet, ...plankSets(2, 2)]), week2Day1)).toBe(true);
  });
});
