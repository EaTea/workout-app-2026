import type { Combine, CombinesByDate } from "../combine/model";
import type { WorkoutLog } from "../log/model";
import type { SessionRemainder } from "../log/sessionProgress";
import type { TrainingBreak } from "../break/model";
import { addDaysToDate, programStatus } from "./calendar";
import type { DayNumber, Program } from "./model";

/**
 * Which "Add Day N" buttons Today offers (rule 2 of the PR 23 design) and
 * which dates are donor dates (rule 6). Pure: the caller passes in everything
 * (program, start date, the date being shown, the log, the stored combines and
 * the device's real today), so there is no clock or storage in here.
 *
 *   program.combinePairs ─┐
 *   start date, date ─────┤
 *   log (what is logged) ─┼─▶ combineOffersFor ─▶ ["Add Day D+1", "Add missed Day D-1"]
 *   combines store ───────┤
 *   real today ───────────┘
 *   combines, log, real today ──▶ activeCombineOn / activeDonorOn ─▶ "Day N done with Day M on <date>"
 *
 * A stored combine only counts while it is ACTIVE: it still fits the program
 * (`activeCombineOn`) and it has not lapsed (`isLapsedCombine`).
 *
 * `CombineOffer.combine` is the record Today stores when the button is
 * tapped (`addCombine` in `combine/storage.ts`).
 */

/**
 * One button Today may show.
 *  - "addNext": "Add Day D+1 to today" (pulled forward from tomorrow)
 *  - "addMissed": "Add missed Day D-1 to today" (caught up from yesterday)
 *  - "finish": "Finish Day D-1 today (N exercises left)": yesterday has sets
 *    logged and required sets left; only what is left is added to today
 *    (finish rules of PLAN.md, "finish a part-done day"). Allowed pairs do
 *    not apply, and today may be the rest day.
 */
export interface CombineOffer {
  kind: "addNext" | "addMissed" | "finish";

  /** The day that would be added. */
  day: DayNumber;

  /** The date that day would normally be trained on. */
  date: string;

  /** The record to store under today's date if the person taps the button. */
  combine: Combine;

  /** For "finish": how many exercises of the added day are still to do. 0 for "addNext" and "addMissed". */
  exercisesLeft: number;
}

/** A date that shows "Day N done with Day M on <date>" instead of a session. */
export interface DonorInfo {
  /** The day whose session was folded into another date (the day the donor date would have trained). */
  day: DayNumber;

  /** The day it was folded into. */
  hostDay: DayNumber;

  /** The date it was folded into. */
  hostDate: string;
}

/**
 * The buttons to offer on `today`, in the order Today lists them ("Add Day
 * D+1" before "Add missed Day D-1"). Empty when none apply. An offer needs:
 *  - `today` is the device's real today (`realToday`): combining is "on the
 *    day", so a `?date=` preview of any other date offers nothing;
 *  - today is inside the program (not before the start date, not after the
 *    last week) with nothing logged today, and today is not already part of
 *    a combine (host or donor); "Add next" and "Add missed" also need today
 *    to be a training day D (not the rest day);
 *  - the other day's pair is allowed in `program.combinePairs`:
 *    [D, D+1] for "addNext", [D-1, D] for "addMissed";
 *  - the other day is in the same week (always true for adjacent days
 *    inside one week), its date has nothing logged on it, and its date is
 *    not part of an ACTIVE combine (a stale or lapsed one is ignored, so a
 *    day whose host never got trained can be caught up again). "addMissed"
 *    also requires the missed date to be before `realToday`.
 * `startDate` is the settings' start date (null when not set: no offers);
 * `breaks` are the settings' breaks (a break day is not "active", so no offers there).
 *
 * The "finish" offer (a part-done yesterday) replaces "addMissed" for
 * yesterday, so at most one of the two appears. It needs, besides the
 * real-today, active-status and nothing-logged-today conditions:
 *  - today may be the rest day (Day 6's leftovers become a short session);
 *  - yesterday is program day (today's day - 1) in the schedule with breaks
 *    and a training day, so a break or the start of a week never joins;
 *  - yesterday is not a donor date of an active combine (it MAY be a host
 *    date: PLAN.md rule 7, only its own day's leftovers count);
 *  - `yesterdayRemainder` (from `setsLeft`, for yesterday's OWN program day
 *    only; undefined when the caller has none) has sets logged and exercises
 *    left. The allowed pairs do not apply (rule 6).
 */
export function combineOffersFor(
  program: Program,
  startDate: string | null,
  breaks: readonly TrainingBreak[],
  today: string,
  log: WorkoutLog,
  combines: CombinesByDate,
  realToday: string,
  yesterdayRemainder: SessionRemainder | undefined,
): CombineOffer[] {
  // Combining is "on the day": no buttons on a preview of any other date.
  if (today !== realToday) return [];

  const status = programStatus(startDate, program.lengthWeeks, today, breaks);
  if (status.kind !== "active") return [];

  const activeCombines = activeCombinesOf(program, startDate, breaks, combines, log, realToday);

  const todayDay = status.dayNumber;
  const todayIsFreeOfLogsAndCombines = !hasLoggedSets(log, today) && !isPartOfCombine(activeCombines, today);
  if (!todayIsFreeOfLogsAndCombines) return [];

  const isTrainingDay = program.days[todayDay] !== undefined;
  const offers: CombineOffer[] = [];

  // "Add next day" and "Add missed day" need today to be a training day; a finish does not.
  const nextDay = todayDay + 1;
  if (isTrainingDay && isAllowedPair(program, todayDay, nextDay)) {
    const nextDate = addDaysToDate(today, 1);
    // A break starting tomorrow means tomorrow is not Day N+1 (it is on a break).
    if (isProgramDay(program, startDate, breaks, nextDate, nextDay) && canBeAdded(log, activeCombines, nextDate)) {
      offers.push({ kind: "addNext", day: nextDay, date: nextDate, exercisesLeft: 0, combine: { hostDay: todayDay, addedDay: nextDay, addedDate: nextDate } });
    }
  }

  const previousDay = todayDay - 1;
  const previousDate = addDaysToDate(today, -1);
  const previousIsProgramDay = isProgramDay(program, startDate, breaks, previousDate, previousDay);

  const finishOffer = finishOfferFor(program, todayDay, previousDay, previousDate, previousIsProgramDay, activeCombines, yesterdayRemainder);
  if (finishOffer !== undefined) {
    // Yesterday has sets logged, so "Add missed" cannot also apply to it.
    offers.push(finishOffer);
  } else if (isTrainingDay && isAllowedPair(program, previousDay, todayDay)) {
    if (previousDate < realToday && previousIsProgramDay && canBeAdded(log, activeCombines, previousDate)) {
      offers.push({ kind: "addMissed", day: previousDay, date: previousDate, exercisesLeft: 0, combine: { hostDay: todayDay, addedDay: previousDay, addedDate: previousDate } });
    }
  }

  return offers;
}

/**
 * The "finish" offer for a part-done yesterday, or undefined. Split out of
 * `combineOffersFor`, which has already checked today (real today, active,
 * nothing logged, not in a combine); this checks the yesterday side. A program
 * without combining at all (`programOffersCombining`, Steady Strength) never
 * offers a finish. The offer's `combine` carries `finish: true`, which is how
 * the stored record stays a finish whatever happens to the log afterwards.
 */
function finishOfferFor(
  program: Program,
  todayDay: DayNumber,
  yesterdayDay: DayNumber,
  yesterdayDate: string,
  yesterdayIsProgramDay: boolean,
  activeCombines: CombinesByDate,
  yesterdayRemainder: SessionRemainder | undefined,
): CombineOffer | undefined {
  if (!programOffersCombining(program)) return undefined;
  if (!yesterdayIsProgramDay || program.days[yesterdayDay] === undefined) return undefined;

  // Yesterday may host a combine (rule 7) but must not have been folded into another date by a PLAIN
  // combine (`donorOnDate` ignores finishes, whose added date was trained).
  if (donorOnDate(activeCombines, yesterdayDate) !== undefined) return undefined;

  if (yesterdayRemainder === undefined || yesterdayRemainder.loggedSetCount === 0 || yesterdayRemainder.itemsWithSetsLeft === 0) return undefined;

  return {
    kind: "finish",
    day: yesterdayDay,
    date: yesterdayDate,
    exercisesLeft: yesterdayRemainder.itemsWithSetsLeft,
    combine: { hostDay: todayDay, addedDay: yesterdayDay, addedDate: yesterdayDate, finish: true },
  };
}

/**
 * Whether `date` is a donor date (rule 6): the date of a day that was folded
 * into another date's session. Returns who it was folded into, or undefined.
 * Today shows "Day N done with Day M on <date>" and no session for it. A
 * host date is not a donor date (it keeps its own session). The added date of
 * a FINISH combine is not a donor date either: that day was trained (part
 * done), so it keeps its own session and log screen.
 */
export function donorOnDate(combines: CombinesByDate, date: string): DonorInfo | undefined {
  for (const [hostDate, combine] of combines) {
    if (combine.addedDate === date && combine.finish !== true) {
      return { day: combine.addedDay, hostDay: combine.hostDay, hostDate };
    }
  }
  return undefined;
}

/**
 * The combine on `date` if it still makes sense for the program as it is now,
 * else undefined. A stored combine can go stale (the start date moved, or
 * program.json's pairs changed); Today then treats the date as a normal day
 * instead of failing. It is valid when `date` is a training day of the
 * program whose day is the combine's `hostDay`, the two days are an allowed
 * pair, and `addedDate` is where the added day falls in the same week.
 * Used by Today, the log screen and the wake lock to decide whether to build
 * a combined session. A "finish" combine (`isFinishCombine`) skips the pair
 * check and may have the rest day as host, but needs a program that has
 * combining at all (`programOffersCombining`) and an added date that is the
 * day before the host date. A combine that has LAPSED (`isLapsedCombine`: its host
 * date passed with nothing logged) is not active either: it is treated as if
 * it had never been made, so both days can be trained or caught up again.
 */
export function activeCombineOn(
  program: Program,
  startDate: string | null,
  breaks: readonly TrainingBreak[],
  date: string,
  combines: CombinesByDate,
  log: WorkoutLog,
  realToday: string,
): Combine | undefined {
  const combine = combines.get(date);
  if (combine === undefined) return undefined;
  if (isLapsedCombine(date, log, realToday)) return undefined;

  const status = programStatus(startDate, program.lengthWeeks, date, breaks);
  if (status.kind !== "active" || status.dayNumber !== combine.hostDay) return undefined;

  // A finish (part-done yesterday) ignores the allowed pairs, and its host may be the rest day.
  if (isFinishCombine(combine)) {
    if (!programOffersCombining(program)) return undefined;
    if (combine.addedDate !== addDaysToDate(date, -1)) return undefined;
  } else {
    const earlierDay = Math.min(combine.hostDay, combine.addedDay);
    const laterDay = Math.max(combine.hostDay, combine.addedDay);
    if (!isAllowedPair(program, earlierDay, laterDay)) return undefined;
    if (program.days[combine.hostDay] === undefined) return undefined;
  }
  if (program.days[combine.addedDay] === undefined) return undefined;
  if (combine.addedDate !== addDaysToDate(date, combine.addedDay - combine.hostDay)) return undefined;

  return combine;
}

/**
 * `donorOnDate`, but only when the donor date and its host combine are still
 * consistent with the program as it is now (see `activeCombineOn`): the date
 * must be the added day's date and the host's combine must be active. Today
 * shows the "done with" card only for this.
 */
export function activeDonorOn(
  program: Program,
  startDate: string | null,
  breaks: readonly TrainingBreak[],
  date: string,
  combines: CombinesByDate,
  log: WorkoutLog,
  realToday: string,
): DonorInfo | undefined {
  const donor = donorOnDate(combines, date);
  if (donor === undefined) return undefined;

  const status = programStatus(startDate, program.lengthWeeks, date, breaks);
  if (status.kind !== "active" || status.dayNumber !== donor.day) return undefined;
  if (activeCombineOn(program, startDate, breaks, donor.hostDate, combines, log, realToday) === undefined) return undefined;

  return donor;
}

/**
 * True when `combine` is a "finish": the stored flag set when the person
 * tapped "Finish Day N today". It is deliberately not worked out from the log,
 * so deleting yesterday's sets afterwards does not change what the record is.
 * Used by `activeCombineOn` (skips the allowed-pair check), `donorOnDate`
 * (a finish makes no donor date) and the session builder.
 */
export function isFinishCombine(combine: Combine): boolean {
  return combine.finish === true;
}

/**
 * True when the program has combining at all: it lists at least one allowed
 * pair. A program without a `combining` section (Steady Strength) parses to
 * an empty `combinePairs` (see `Program.combinePairs`) and shows no combine
 * button, so it offers no finish either.
 */
export function programOffersCombining(program: Program): boolean {
  return program.combinePairs.length > 0;
}

/**
 * Rule 6's lapse: a combine is lapsed when its host date is before the
 * device's real today and nothing is logged on the host date. Then the person
 * never trained the combined session, so the combine is dropped (not deleted:
 * it is just ignored) and the donor day gets its normal session back. A host
 * date of today or later, or one with sets logged, is not lapsed.
 */
export function isLapsedCombine(hostDate: string, log: WorkoutLog, realToday: string): boolean {
  return hostDate < realToday && !hasLoggedSets(log, hostDate);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** True when `date` is, in the schedule as it is now (breaks skipped), program day `dayNumber` of an active week. */
function isProgramDay(program: Program, startDate: string | null, breaks: readonly TrainingBreak[], date: string, dayNumber: DayNumber): boolean {
  const status = programStatus(startDate, program.lengthWeeks, date, breaks);
  return status.kind === "active" && status.dayNumber === dayNumber;
}

/** True when [earlierDay, laterDay] is one of the program's allowed pairs. */
function isAllowedPair(program: Program, earlierDay: DayNumber, laterDay: DayNumber): boolean {
  return program.combinePairs.some(([allowedEarlier, allowedLater]) => allowedEarlier === earlierDay && allowedLater === laterDay);
}

/** The stored combines that are active (valid for the program and not lapsed); the offers only look at these. */
function activeCombinesOf(program: Program, startDate: string | null, breaks: readonly TrainingBreak[], combines: CombinesByDate, log: WorkoutLog, realToday: string): CombinesByDate {
  const active: CombinesByDate = new Map();
  for (const hostDate of combines.keys()) {
    const combine = activeCombineOn(program, startDate, breaks, hostDate, combines, log, realToday);
    if (combine !== undefined) active.set(hostDate, combine);
  }
  return active;
}

/** True when `date` is a host date or a donor date of any of the (active) `combines`. */
function isPartOfCombine(combines: CombinesByDate, date: string): boolean {
  return combines.has(date) || donorOnDate(combines, date) !== undefined;
}

/** True when at least one set is logged on `date`. */
function hasLoggedSets(log: WorkoutLog, date: string): boolean {
  return (log.sessions[date]?.sets.length ?? 0) > 0;
}

/** True when the other day's date is free to be added: nothing logged on it and not already combined. */
function canBeAdded(log: WorkoutLog, activeCombines: CombinesByDate, otherDate: string): boolean {
  return !hasLoggedSets(log, otherDate) && !isPartOfCombine(activeCombines, otherDate);
}
