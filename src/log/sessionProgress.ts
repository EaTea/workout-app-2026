import { blockSlotsOf, type CombinedSession } from "../program/combine";
import type { BlockView, ItemView, SessionView } from "../program/schedule";
import { countSetsForItem } from "./itemSets";
import type { WorkoutLog } from "./model";
import { setsForItem, skippedSetNumbersForItem } from "./operations";

/** How long after the last logged set a session still counts as in progress (PLAN.md rule 8). */
export const SESSION_IDLE_TIMEOUT_MILLISECONDS = 45 * 60 * 1000;

/**
 * How many sets an item needs before it counts as complete. Normally every
 * set (`countSetsForItem`), but a heavy-bag item with a rounds range such as
 * 4-5 is complete at the low end: Ed stopping at 4 rounds has done the session.
 * Shared by `setsLeft` here and by `remainingPartOf` (program/finish.ts), so
 * "done" means the same thing for the offer and for what a finish carries.
 */
export function setsNeededToComplete(item: ItemView, block: BlockView): number {
  if (item.format === "interval" && item.rounds) return item.rounds.min;
  return countSetsForItem(item, block);
}

/**
 * What is left of a session on one date, counted without any clock. Produced
 * by `setsLeft`; read by `isSessionInProgress` (keep-awake) and, in later
 * steps, by the "Finish Day N today (N exercises left)" offer on Today.
 */
export interface SessionRemainder {
  /** Sets logged on the date for the session's items, warm-ups included (skipped sets are not logged sets). */
  loggedSetCount: number;
  /** How many items still have required sets to do. */
  itemsWithSetsLeft: number;
  /** The sum over those items of (sets needed to complete - sets done), where a skipped set counts as done. */
  requiredSetsLeft: number;
}

/**
 * Counts what has been logged on `date` for `session` and what is still left
 * to do (PLAN.md rule 8's counting, without the idle timeout). Not counted
 * as "left": warm-up blocks (their sets still count as logged), an optional
 * item nothing was done for (the side plank), skipped optional blocks, items
 * the injury leaves out, and rounds of a ranged interval item beyond its low
 * end. A skipped set counts as done. Rest days and other non-training
 * sessions return all zeros.
 *
 * A combined session (two days on one date) is counted row by row, looking
 * each row's sets up by its own day and block position, so Day 1's block 2
 * and Day 2's block 2 are never mixed up.
 *
 * Pure: reads only its arguments. Called by `isSessionInProgress` below.
 *
 *   session + log + date ──▶ setsLeft ──▶ SessionRemainder
 */
export function setsLeft(session: SessionView | CombinedSession, log: WorkoutLog, date: string): SessionRemainder {
  const remainder: SessionRemainder = { loggedSetCount: 0, itemsWithSetsLeft: 0, requiredSetsLeft: 0 };
  if (session.kind !== "training" && session.kind !== "combined") return remainder;

  for (const { source, block } of blockSlotsOf(session)) {
    // A block the athlete chose to skip (boxing) neither holds the session open nor counts its sets.
    if (block.skipped) continue;

    for (const item of block.items) {
      // An item the injury leaves out is not part of the session: nothing to log, nothing left to do.
      if (item.leftOut !== undefined) continue;

      const loggedCount = setsForItem(log, date, source.blockPosition, item.exercise.id, source.day).length;
      remainder.loggedSetCount += loggedCount;
      // A skipped set is done for the item, so it no longer leaves the session with sets to log.
      const doneCount = loggedCount + skippedSetNumbersForItem(log, date, source.blockPosition, item.exercise.id, source.day).length;

      // Warm-ups are never required to end the session.
      if (block.type === "warmup") continue;

      // An optional item nobody started (the side plank) doesn't hold the
      // session open: skipping it is normal, and it would otherwise keep the
      // screen awake until the idle timeout. Once started, it counts like any other.
      const isSkippedOptional = item.optional && doneCount === 0;
      if (isSkippedOptional) continue;

      const setsRemaining = setsNeededToComplete(item, block) - doneCount;
      if (setsRemaining > 0) {
        remainder.itemsWithSetsLeft += 1;
        remainder.requiredSetsLeft += setsRemaining;
      }
    }
  }

  return remainder;
}

/**
 * True while a workout is "in progress" (PLAN.md rule 8): the date's session
 * is a training day, at least one set has been logged on it, the most recent
 * logged set is less than 45 minutes old (`now`), and at least one item still
 * has sets left to log. What counts as "sets left" is decided by `setsLeft`
 * (the same counting, without the idle limit). Rest days, dates before the
 * program starts, a finished program and a fully logged session are never in
 * progress.
 *
 * Used by app.ts to decide whether the screen should be kept awake on Today
 * and the log screen. app.ts additionally requires `date` to be the real
 * current date (a session left open past midnight is over), and re-asks every
 * minute, because the idle timeout passes without any log change. Pure: reads
 * only its arguments.
 *
 *   session (SessionView for `date`) + log + now ──▶ isSessionInProgress ──▶ ScreenWakeLock.setWanted
 */
export function isSessionInProgress(session: SessionView | CombinedSession, log: WorkoutLog, date: string, now: Date): boolean {
  const remainder = setsLeft(session, log, date);
  if (remainder.loggedSetCount === 0 || remainder.itemsWithSetsLeft === 0) return false;

  return now.getTime() - latestLoggedTime(log, date) < SESSION_IDLE_TIMEOUT_MILLISECONDS;
}

/** The most recent `loggedAt` (milliseconds) among all sets logged on `date`, warm-ups included; 0 when there are none. */
function latestLoggedTime(log: WorkoutLog, date: string): number {
  const session = Object.hasOwn(log.sessions, date) ? log.sessions[date] : undefined;
  if (session === undefined) return 0;

  return Math.max(0, ...session.sets.map((set) => set.loggedAt.getTime()));
}
