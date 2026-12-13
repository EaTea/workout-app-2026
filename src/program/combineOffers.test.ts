import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CombinesByDate } from "../combine/model";
import type { WorkoutLog } from "../log/model";
import type { SessionRemainder } from "../log/sessionProgress";
import { activeCombineOn, activeDonorOn, combineOffersFor, donorOnDate, isFinishCombine, isLapsedCombine } from "./combineOffers";
import { parseProgram } from "./parse";

/**
 * Tests for which "Add Day N" buttons Today offers (rule 2) and for donor
 * dates (rule 6), against the worked examples (start 2 Nov 2026) and the
 * rule's other conditions.
 */

const program = parseProgram(JSON.parse(readFileSync("public/program.json", "utf-8"))).program;
const steadyStrength = parseProgram(JSON.parse(readFileSync("public/steady-strength.json", "utf-8"))).program;

const START = "2026-11-02";
const NO_COMBINES: CombinesByDate = new Map();
const EMPTY_LOG: WorkoutLog = { sessions: {} };

/** A log with one logged set on each of the given dates. */
function logOn(...dates: string[]): WorkoutLog {
  const sessions: WorkoutLog["sessions"] = {};
  for (const date of dates) {
    sessions[date] = { date, sets: [{ exerciseId: "pull_up", blockPosition: 3, setNumber: 1, reps: 5, loggedAt: new Date(`${date}T10:00:00.000Z`) }] };
  }
  return { sessions };
}

/** The offers as "kind day date" text, for short assertions. */
function offers(
  today: string,
  log: WorkoutLog = EMPTY_LOG,
  combines: CombinesByDate = NO_COMBINES,
  startDate: string | null = START,
  forProgram = program,
  realToday: string = today,
  yesterdayRemainder: SessionRemainder | undefined = undefined,
): string[] {
  return combineOffersFor(forProgram, startDate, [], today, log, combines, realToday, yesterdayRemainder).map((offer) => `${offer.kind} ${offer.day} ${offer.date}`);
}

describe("combineOffersFor, worked examples", () => {
  it("9 Nov (W2 D1), nothing logged: Add Day 2, and no missed button", () => {
    expect(offers("2026-11-09")).toEqual(["addNext 2 2026-11-10"]);
  });

  it("gives the record to store with the offer", () => {
    expect(combineOffersFor(program, START, [], "2026-11-09", EMPTY_LOG, NO_COMBINES, "2026-11-09", undefined)[0]!.combine).toEqual({ hostDay: 1, addedDay: 2, addedDate: "2026-11-10" });
  });

  it("12 Nov (W2 D4), Day 3 not logged: Add missed Day 3, and no Add Day 5", () => {
    expect(offers("2026-11-12")).toEqual(["addMissed 3 2026-11-11"]);
  });

  it("14 Nov (W2 D6), Day 5 not logged: Add missed Day 5 only", () => {
    expect(offers("2026-11-14")).toEqual(["addMissed 5 2026-11-13"]);
  });

  it("shows both buttons, next first, when both apply (Day 2 or Day 3 with neighbours)", () => {
    expect(offers("2026-11-10")).toEqual(["addNext 3 2026-11-11", "addMissed 1 2026-11-09"]);
    expect(offers("2026-11-11")).toEqual(["addNext 4 2026-11-12", "addMissed 2 2026-11-10"]);
  });

  it("10 Nov after Day 1 + 2 were combined on 9 Nov: no buttons (it is a donor date)", () => {
    const combines: CombinesByDate = new Map([["2026-11-09", { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" }]]);
    // Day 1 was trained (a set is logged on 9 Nov), so the combine stands.
    expect(offers("2026-11-10", logOn("2026-11-09"), combines)).toEqual([]);
    expect(donorOnDate(combines, "2026-11-10")).toEqual({ day: 2, hostDay: 1, hostDate: "2026-11-09" });
  });
});

describe("combineOffersFor, the other conditions", () => {
  it("offers nothing once a set is logged today", () => {
    expect(offers("2026-11-09", logOn("2026-11-09"))).toEqual([]);
  });

  it("ignores a session that exists but has no sets", () => {
    const log: WorkoutLog = { sessions: { "2026-11-09": { date: "2026-11-09", sets: [] } } };
    expect(offers("2026-11-09", log)).toEqual(["addNext 2 2026-11-10"]);
  });

  it("offers no missed day that has something logged on it", () => {
    expect(offers("2026-11-12", logOn("2026-11-11"))).toEqual([]);
  });

  it("offers nothing on the rest day", () => {
    expect(offers("2026-11-08")).toEqual([]);
  });

  it("offers no Day 6 + next week's Day 1 (the pair is not allowed, and crossing a week)", () => {
    expect(offers("2026-11-14")).not.toContain("addNext 1 2026-11-15");
    // The new week's Day 1 offers only its own Day 2: no "missed Day 6" across the week boundary.
    expect(offers("2026-11-16")).toEqual(["addNext 2 2026-11-17"]);
  });

  it("offers no Day 4 + Day 5 either way", () => {
    expect(offers("2026-11-13")).toEqual(["addNext 6 2026-11-14"]);
    expect(offers("2026-11-12").some((offer) => offer.includes(" 5 "))).toBe(false);
  });

  it("offers nothing before the start date, after week 8, or with no start date", () => {
    expect(offers("2026-11-01")).toEqual([]);
    expect(offers("2026-12-28")).toEqual([]);
    expect(offers("2026-11-09", EMPTY_LOG, NO_COMBINES, null)).toEqual([]);
  });

  it("still offers on the last training days of week 8", () => {
    expect(offers("2026-12-21")).toEqual(["addNext 2 2026-12-22"]);
  });

  it("offers nothing when today is already the host of a combine", () => {
    const combines: CombinesByDate = new Map([["2026-11-09", { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" }]]);
    expect(offers("2026-11-09", EMPTY_LOG, combines)).toEqual([]);
  });

  it("does not offer a day that is already part of a combine", () => {
    const hostedElsewhere: CombinesByDate = new Map([["2026-11-11", { hostDay: 3, addedDay: 4, addedDate: "2026-11-12" }]]);
    // Day 3 (11 Nov) is a host and Day 4 (12 Nov) a donor: neither can be added to Day 2 or Day 5.
    expect(offers("2026-11-10", EMPTY_LOG, hostedElsewhere)).toEqual(["addMissed 1 2026-11-09"]);

    const donorAlready: CombinesByDate = new Map([["2026-11-09", { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" }]]);
    expect(offers("2026-11-11", logOn("2026-11-09"), donorAlready)).toEqual(["addNext 4 2026-11-12"]);
  });

  it("offers nothing for a program without combining (Steady Strength)", () => {
    expect(offers("2026-11-09", EMPTY_LOG, NO_COMBINES, START, steadyStrength)).toEqual([]);
  });
});

describe("donorOnDate", () => {
  const combines: CombinesByDate = new Map([
    ["2026-11-09", { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" }],
    ["2026-11-12", { hostDay: 4, addedDay: 3, addedDate: "2026-11-11" }],
  ]);

  it("finds the donor date of a pulled-forward day and of a caught-up day", () => {
    expect(donorOnDate(combines, "2026-11-10")).toEqual({ day: 2, hostDay: 1, hostDate: "2026-11-09" });
    expect(donorOnDate(combines, "2026-11-11")).toEqual({ day: 3, hostDay: 4, hostDate: "2026-11-12" });
  });

  it("is undefined for a host date and for a date with no combine", () => {
    expect(donorOnDate(combines, "2026-11-09")).toBeUndefined();
    expect(donorOnDate(combines, "2026-11-20")).toBeUndefined();
    expect(donorOnDate(NO_COMBINES, "2026-11-10")).toBeUndefined();
  });
});

describe("activeCombineOn and activeDonorOn (a stored combine is only used while it still fits the program)", () => {
  const combines: CombinesByDate = new Map([["2026-11-09", { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" }]]);

  it("gives the combine on its host date and the donor on the added date", () => {
    expect(activeCombineOn(program, START, [], "2026-11-09", combines, EMPTY_LOG, "2026-11-09")).toEqual({ hostDay: 1, addedDay: 2, addedDate: "2026-11-10" });
    expect(activeDonorOn(program, START, [], "2026-11-10", combines, logOn("2026-11-09"), "2026-11-10")).toEqual({ day: 2, hostDay: 1, hostDate: "2026-11-09" });
  });

  it("gives nothing on other dates, and the host date is not a donor date", () => {
    expect(activeCombineOn(program, START, [], "2026-11-10", combines, EMPTY_LOG, "2026-11-09")).toBeUndefined();
    expect(activeDonorOn(program, START, [], "2026-11-09", combines, EMPTY_LOG, "2026-11-09")).toBeUndefined();
  });

  it("handles a missed day caught up: host Day 4 on 12 Nov, Day 3 from 11 Nov", () => {
    const missed: CombinesByDate = new Map([["2026-11-12", { hostDay: 4, addedDay: 3, addedDate: "2026-11-11" }]]);

    expect(activeCombineOn(program, START, [], "2026-11-12", missed, EMPTY_LOG, "2026-11-12")).toBeDefined();
    expect(activeDonorOn(program, START, [], "2026-11-11", missed, EMPTY_LOG, "2026-11-12")).toEqual({ day: 3, hostDay: 4, hostDate: "2026-11-12" });
  });

  it("ignores a combine when the start date moved so the host date is a different day", () => {
    expect(activeCombineOn(program, "2026-11-03", [], "2026-11-09", combines, EMPTY_LOG, "2026-11-09")).toBeUndefined();
    expect(activeDonorOn(program, "2026-11-03", [], "2026-11-10", combines, EMPTY_LOG, "2026-11-09")).toBeUndefined();
  });

  it("ignores a combine without a start date, or for a pair the program does not allow", () => {
    expect(activeCombineOn(program, null, [], "2026-11-09", combines, EMPTY_LOG, "2026-11-09")).toBeUndefined();
    expect(activeCombineOn(steadyStrength, START, [], "2026-11-09", combines, EMPTY_LOG, "2026-11-09")).toBeUndefined();
    expect(activeDonorOn(steadyStrength, START, [], "2026-11-10", combines, EMPTY_LOG, "2026-11-09")).toBeUndefined();
  });

  it("ignores a combine whose added date is not where the added day falls", () => {
    const wrongDate: CombinesByDate = new Map([["2026-11-09", { hostDay: 1, addedDay: 2, addedDate: "2026-11-17" }]]);
    expect(activeCombineOn(program, START, [], "2026-11-09", wrongDate, EMPTY_LOG, "2026-11-09")).toBeUndefined();
    expect(activeDonorOn(program, START, [], "2026-11-17", wrongDate, EMPTY_LOG, "2026-11-09")).toBeUndefined();
  });
});


describe("lapsed combines (rule 6: the host date passed with nothing logged)", () => {
  const combines: CombinesByDate = new Map([["2026-11-09", { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" }]]);

  it("isLapsedCombine: only a past host date with nothing logged", () => {
    expect(isLapsedCombine("2026-11-09", EMPTY_LOG, "2026-11-10")).toBe(true);
    expect(isLapsedCombine("2026-11-09", EMPTY_LOG, "2026-11-09")).toBe(false);
    expect(isLapsedCombine("2026-11-09", EMPTY_LOG, "2026-11-08")).toBe(false);
    expect(isLapsedCombine("2026-11-09", logOn("2026-11-09"), "2026-11-12")).toBe(false);
  });

  it("combine on 9 Nov, nothing logged, seen on 10 Nov: no combine, no donor, and Day 2 can be offered again", () => {
    expect(activeCombineOn(program, START, [], "2026-11-09", combines, EMPTY_LOG, "2026-11-10")).toBeUndefined();
    expect(activeDonorOn(program, START, [], "2026-11-10", combines, EMPTY_LOG, "2026-11-10")).toBeUndefined();
    // 10 Nov is a normal Day 2 again, and 9 Nov (Day 1) can be caught up.
    expect(offers("2026-11-10", EMPTY_LOG, combines)).toEqual(["addNext 3 2026-11-11", "addMissed 1 2026-11-09"]);
  });

  it("stays active when the host date is today or later, or has sets logged", () => {
    expect(activeCombineOn(program, START, [], "2026-11-09", combines, EMPTY_LOG, "2026-11-09")).toBeDefined();
    expect(activeCombineOn(program, START, [], "2026-11-09", combines, EMPTY_LOG, "2026-11-08")).toBeDefined();
    expect(activeDonorOn(program, START, [], "2026-11-10", combines, logOn("2026-11-09"), "2026-11-12")).toBeDefined();
  });
});

describe("combineOffersFor, only on the real today", () => {
  it("offers nothing on a preview of another date, past or future", () => {
    expect(offers("2026-11-09", EMPTY_LOG, NO_COMBINES, START, program, "2026-11-12")).toEqual([]);
    expect(offers("2026-11-09", EMPTY_LOG, NO_COMBINES, START, program, "2026-11-01")).toEqual([]);
  });

  it("offers Day 2 on 9 Nov when 9 Nov is the real today", () => {
    expect(offers("2026-11-09", EMPTY_LOG, NO_COMBINES, START, program, "2026-11-09")).toEqual(["addNext 2 2026-11-10"]);
  });
});

describe("combineOffersFor, stale combines do not block offers", () => {
  it("combine made on 9 Nov, then the start date moved to 3 Nov: 10 Nov offers Add Day 2 again", () => {
    const stale: CombinesByDate = new Map([["2026-11-09", { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" }]]);

    // With the new start date 10 Nov is W2 D1 (3 Nov start), so Day 2 is 11 Nov.
    expect(offers("2026-11-10", EMPTY_LOG, stale, "2026-11-03")).toEqual(["addNext 2 2026-11-11"]);
  });
});

// ---------------------------------------------------------------------------
// "Finish Day N today" (a part-done yesterday)
// ---------------------------------------------------------------------------

/** What `setsLeft` would report for a part-done yesterday: some sets logged, `exercisesLeft` exercises to do. */
function partDone(exercisesLeft: number, loggedSetCount = 2): SessionRemainder {
  return { loggedSetCount, itemsWithSetsLeft: exercisesLeft, requiredSetsLeft: exercisesLeft * 2 };
}

/** The offers on `today` (also the real today) as "kind day date left" text, given yesterday's remainder. */
function finishOffers(today: string, log: WorkoutLog, remainder: SessionRemainder | undefined, combines: CombinesByDate = NO_COMBINES): string[] {
  return combineOffersFor(program, START, [], today, log, combines, today, remainder).map((offer) => `${offer.kind} ${offer.day} ${offer.date} ${offer.exercisesLeft}`);
}

describe("combineOffersFor, finish (worked examples)", () => {
  it("9 Nov D1 part done, 10 Nov D2 nothing logged: Finish Day 1 (3 left) after Add Day 3, no Add missed", () => {
    expect(finishOffers("2026-11-10", logOn("2026-11-09"), partDone(3))).toEqual(["addNext 3 2026-11-11 0", "finish 1 2026-11-09 3"]);
  });

  it("gives the record to store: host Day 2, added Day 1 from 9 Nov", () => {
    const offer = combineOffersFor(program, START, [], "2026-11-10", logOn("2026-11-09"), NO_COMBINES, "2026-11-10", partDone(3)).find((candidate) => candidate.kind === "finish")!;
    expect(offer.combine).toEqual({ hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true });
    expect(isFinishCombine(offer.combine)).toBe(true);
  });

  it("every required set done yesterday: no finish, and no Add missed either (something is logged)", () => {
    expect(finishOffers("2026-11-10", logOn("2026-11-09"), { loggedSetCount: 5, itemsWithSetsLeft: 0, requiredSetsLeft: 0 })).toEqual(["addNext 3 2026-11-11 0"]);
  });

  it("nothing logged yesterday: Add missed Day 1 as before", () => {
    expect(finishOffers("2026-11-10", EMPTY_LOG, { loggedSetCount: 0, itemsWithSetsLeft: 6, requiredSetsLeft: 12 })).toEqual(["addNext 3 2026-11-11 0", "addMissed 1 2026-11-09 0"]);
  });

  it("a set logged today: no offer", () => {
    expect(finishOffers("2026-11-10", logOn("2026-11-09", "2026-11-10"), partDone(3))).toEqual([]);
  });

  it("11 Nov D3 -> 12 Nov D4 (a pair): Finish Day 3", () => {
    expect(finishOffers("2026-11-12", logOn("2026-11-11"), partDone(2))).toEqual(["finish 3 2026-11-11 2"]);
  });

  it("12 Nov D4 -> 13 Nov D5 (not a pair): Finish Day 4, with Add Day 6 first", () => {
    expect(finishOffers("2026-11-13", logOn("2026-11-12"), partDone(4))).toEqual(["addNext 6 2026-11-14 0", "finish 4 2026-11-12 4"]);
  });

  it("14 Nov D6 -> 15 Nov rest day: Finish Day 6 only (no Add buttons on the rest day)", () => {
    expect(finishOffers("2026-11-15", logOn("2026-11-14"), partDone(2))).toEqual(["finish 6 2026-11-14 2"]);
  });

  it("the rest day with Day 6 untouched or done: nothing", () => {
    expect(finishOffers("2026-11-15", EMPTY_LOG, undefined)).toEqual([]);
    expect(finishOffers("2026-11-15", logOn("2026-11-14"), { loggedSetCount: 3, itemsWithSetsLeft: 0, requiredSetsLeft: 0 })).toEqual([]);
  });

  it("rule 7: Day 1 finished on 10 Nov (a host), Day 2's leftovers on 11 Nov: Finish Day 2 only, Day 1 never offered", () => {
    const combines: CombinesByDate = new Map([["2026-11-10", { hostDay: 2, addedDay: 1, addedDate: "2026-11-09" }]]);
    // Both days' sets are on 10 Nov; the remainder passed in is Day 2's own (2 exercises left).
    expect(finishOffers("2026-11-11", logOn("2026-11-09", "2026-11-10"), partDone(2), combines)).toEqual(["addNext 4 2026-11-12 0", "finish 2 2026-11-10 2"]);
  });

  it("10 Nov D2 -> 12 Nov D4 with 11 Nov empty: Add missed Day 3 (as now), Day 2 not offered (two days back)", () => {
    expect(finishOffers("2026-11-12", logOn("2026-11-10"), undefined)).toEqual(["addMissed 3 2026-11-11 0"]);
  });
});

describe("combineOffersFor, finish (when it is not offered)", () => {
  it("not on a ?date preview of another date", () => {
    expect(combineOffersFor(program, START, [], "2026-11-10", logOn("2026-11-09"), NO_COMBINES, "2026-11-12", partDone(3))).toEqual([]);
  });

  it("not when yesterday is across a break", () => {
    const breakOnTenth = [{ from: "2026-11-10", to: "2026-11-11" }];
    // 11 Nov is the first day back: program day 2 (10 Nov was a break day), so 10 Nov is not Day 1.
    const offersAfterBreak = combineOffersFor(program, START, breakOnTenth, "2026-11-11", logOn("2026-11-10"), NO_COMBINES, "2026-11-11", partDone(3));
    expect(offersAfterBreak.map((offer) => offer.kind)).not.toContain("finish");
  });

  it("not when yesterday is a donor date of an active combine", () => {
    // Day 3 (11 Nov) was folded into Day 2 on 10 Nov: its date is a donor, whatever is logged there.
    const combines: CombinesByDate = new Map([["2026-11-10", { hostDay: 2, addedDay: 3, addedDate: "2026-11-11" }]]);
    expect(finishOffers("2026-11-12", logOn("2026-11-10", "2026-11-11"), partDone(2), combines)).toEqual([]);
  });

  it("not on Day 1 of a week (the rest day ends each week), whatever the remainder", () => {
    expect(finishOffers("2026-11-16", logOn("2026-11-15"), partDone(2))).toEqual(["addNext 2 2026-11-17 0"]);
  });

  it("not when today is already a host or donor", () => {
    const combines: CombinesByDate = new Map([["2026-11-10", { hostDay: 2, addedDay: 1, addedDate: "2026-11-09" }]]);
    expect(finishOffers("2026-11-10", logOn("2026-11-09"), partDone(3), combines)).toEqual([]);
  });

  it("not before the start, after the program, or without a remainder", () => {
    expect(finishOffers("2026-11-10", logOn("2026-11-09"), undefined)).toEqual(["addNext 3 2026-11-11 0"]);
    expect(combineOffersFor(program, START, [], "2026-11-01", logOn("2026-10-31"), NO_COMBINES, "2026-11-01", partDone(1))).toEqual([]);
    expect(combineOffersFor(program, START, [], "2026-12-28", logOn("2026-12-27"), NO_COMBINES, "2026-12-28", partDone(1))).toEqual([]);
  });

  it("not when yesterday has a remainder but no logged sets", () => {
    expect(finishOffers("2026-11-10", logOn("2026-11-09"), { loggedSetCount: 0, itemsWithSetsLeft: 3, requiredSetsLeft: 3 })).toEqual(["addNext 3 2026-11-11 0"]);
  });
});

describe("isFinishCombine", () => {
  it("is the stored flag: true for a finish record, false for a plain combine", () => {
    expect(isFinishCombine({ hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true })).toBe(true);
    expect(isFinishCombine({ hostDay: 2, addedDay: 1, addedDate: "2026-11-09" })).toBe(false);
  });
});

describe("activeCombineOn and finish combines", () => {
  it("accepts a Day 4 -> 5 finish (not an allowed pair) once Day 4 has a set", () => {
    const finish: CombinesByDate = new Map([["2026-11-13", { hostDay: 5, addedDay: 4, addedDate: "2026-11-12", finish: true }]]);

    expect(activeCombineOn(program, START, [], "2026-11-13", finish, logOn("2026-11-12", "2026-11-13"), "2026-11-13")).toBeDefined();
    // Day 4 was trained on 12 Nov, so that date is not a donor date.
    expect(activeDonorOn(program, START, [], "2026-11-12", finish, logOn("2026-11-12", "2026-11-13"), "2026-11-13")).toBeUndefined();
  });

  it("still rejects a non-finish [4, 5] combine (nothing logged on Day 4's date)", () => {
    const missed: CombinesByDate = new Map([["2026-11-13", { hostDay: 5, addedDay: 4, addedDate: "2026-11-12" }]]);

    expect(activeCombineOn(program, START, [], "2026-11-13", missed, logOn("2026-11-13"), "2026-11-13")).toBeUndefined();
  });

  it("accepts a Day 6 -> rest day finish (the host is not a training day)", () => {
    const finish: CombinesByDate = new Map([["2026-11-15", { hostDay: 7, addedDay: 6, addedDate: "2026-11-14", finish: true }]]);

    expect(activeCombineOn(program, START, [], "2026-11-15", finish, logOn("2026-11-14", "2026-11-15"), "2026-11-15")).toBeDefined();
    expect(activeDonorOn(program, START, [], "2026-11-14", finish, logOn("2026-11-14", "2026-11-15"), "2026-11-15")).toBeUndefined();
  });

  it("still rejects a rest-day host that is not a finish", () => {
    const missed: CombinesByDate = new Map([["2026-11-15", { hostDay: 7, addedDay: 6, addedDate: "2026-11-14" }]]);

    expect(activeCombineOn(program, START, [], "2026-11-15", missed, logOn("2026-11-15"), "2026-11-15")).toBeUndefined();
  });

  it("rejects a finish whose host day does not match the date, or whose added day is the rest day", () => {
    const wrongHost: CombinesByDate = new Map([["2026-11-13", { hostDay: 4, addedDay: 3, addedDate: "2026-11-12" }]]);
    expect(activeCombineOn(program, START, [], "2026-11-13", wrongHost, logOn("2026-11-12", "2026-11-13"), "2026-11-13")).toBeUndefined();

    // Day 7 (the rest day) cannot be finished into Day 1 of the next week: added day has no training.
    const restAdded: CombinesByDate = new Map([["2026-11-16", { hostDay: 1, addedDay: 7, addedDate: "2026-11-15" }]]);
    expect(activeCombineOn(program, START, [], "2026-11-16", restAdded, logOn("2026-11-15", "2026-11-16"), "2026-11-16")).toBeUndefined();
  });

  it("rule 7: yesterday is both a host (of Day 1) and the added date of today's finish; both stay active", () => {
    const combines: CombinesByDate = new Map([
      ["2026-11-10", { hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true }],
      ["2026-11-11", { hostDay: 3, addedDay: 2, addedDate: "2026-11-10", finish: true }],
    ]);
    const log = logOn("2026-11-09", "2026-11-10", "2026-11-11");

    expect(activeCombineOn(program, START, [], "2026-11-10", combines, log, "2026-11-11")).toBeDefined();
    expect(activeCombineOn(program, START, [], "2026-11-11", combines, log, "2026-11-11")).toBeDefined();
    // 10 Nov was trained, so it is no donor date: it keeps its own combined session.
    expect(activeDonorOn(program, START, [], "2026-11-10", combines, log, "2026-11-11")).toBeUndefined();
    expect(activeDonorOn(program, START, [], "2026-11-09", combines, log, "2026-11-11")).toBeUndefined();
  });

  it("a finish is only valid with its added date the day before the host date", () => {
    const twoDaysBack: CombinesByDate = new Map([["2026-11-13", { hostDay: 5, addedDay: 3, addedDate: "2026-11-11", finish: true }]]);

    expect(activeCombineOn(program, START, [], "2026-11-13", twoDaysBack, logOn("2026-11-11", "2026-11-13"), "2026-11-13")).toBeUndefined();
  });

  it("survives yesterday's sets being deleted: Day 4 -> 5 stays active, the same combine without the flag does not", () => {
    const finish: CombinesByDate = new Map([["2026-11-13", { hostDay: 5, addedDay: 4, addedDate: "2026-11-12", finish: true }]]);

    expect(activeCombineOn(program, START, [], "2026-11-13", finish, logOn("2026-11-13"), "2026-11-13")).toBeDefined();
  });

  it("Steady Strength (no combining section) accepts no finish", () => {
    const finish: CombinesByDate = new Map([["2026-11-10", { hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true }]]);

    expect(activeCombineOn(steadyStrength, START, [], "2026-11-10", finish, logOn("2026-11-09", "2026-11-10"), "2026-11-10")).toBeUndefined();
  });
});

describe("Steady Strength offers no finish", () => {
  it("a part-done yesterday offers nothing", () => {
    expect(combineOffersFor(steadyStrength, START, [], "2026-11-10", logOn("2026-11-09"), NO_COMBINES, "2026-11-10", partDone(3))).toEqual([]);
  });
});

describe("a finish's added date is not a donor date", () => {
  const finishCombines: CombinesByDate = new Map([["2026-11-10", { hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true }]]);
  const plainCombines: CombinesByDate = new Map([["2026-11-09", { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" }]]);

  it("donorOnDate ignores a finish but still reports a plain combine", () => {
    expect(donorOnDate(finishCombines, "2026-11-09")).toBeUndefined();
    expect(donorOnDate(plainCombines, "2026-11-10")).toEqual({ day: 2, hostDay: 1, hostDate: "2026-11-09" });
  });

  it("activeDonorOn of a plain combine is unchanged", () => {
    expect(activeDonorOn(program, START, [], "2026-11-10", plainCombines, logOn("2026-11-09"), "2026-11-10")).toEqual({ day: 2, hostDay: 1, hostDate: "2026-11-09" });
  });

  it("rule 7 chain: 10 Nov hosts a finish of Day 1, 11 Nov finishes Day 2; neither earlier date is a donor, both combines are active", () => {
    const chain: CombinesByDate = new Map([
      ["2026-11-10", { hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true }],
      ["2026-11-11", { hostDay: 3, addedDay: 2, addedDate: "2026-11-10", finish: true }],
    ]);
    const log = logOn("2026-11-09", "2026-11-10", "2026-11-11");

    for (const date of ["2026-11-09", "2026-11-10"]) {
      expect(activeDonorOn(program, START, [], date, chain, log, "2026-11-11")).toBeUndefined();
    }
    expect(activeCombineOn(program, START, [], "2026-11-10", chain, log, "2026-11-11")?.addedDay).toBe(1);
    expect(activeCombineOn(program, START, [], "2026-11-11", chain, log, "2026-11-11")?.addedDay).toBe(2);
  });

  it("yesterday being the added date of a finish does not block a finish offer, but a plain donor does", () => {
    // 10 Nov (Day 2) hosted a finish of Day 1; 11 Nov: Finish Day 2 is still offered (rule 7).
    expect(finishOffers("2026-11-11", logOn("2026-11-09", "2026-11-10"), partDone(2), finishCombines)).toContain("finish 2 2026-11-10 2");
  });
});
