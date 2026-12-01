import type { BlockView, ItemView } from "../program/schedule";
import type { DayNumber, Program } from "../program/model";
import { countSetsForItem, itemTracksReps, prefillForSet, setNeedsMax } from "../log/itemSets";
import type { LoggedSet, WorkoutLog } from "../log/model";
import { editSet, logSet, setsForItem, skippedSetNumbersForItem, type SetKey } from "../log/operations";
import { lastTimeForItem } from "./lastTimeHint";
import type { TimerRoundAction } from "./timerView";

/**
 * Logging a set from a timer: the EMOM timer (PR 33, one minute is one set)
 * and the heavy-bag and wall-sit timers (PR 35, one round is one set). Today
 * builds one of these per row and hands it to `openTimer`, so that tapping
 * "Log set N" on the timer saves the same set the log screen would save for
 * that minute or round.
 *
 *   EMOM timer "Log set 3" ──onTap(3)──▶ buildRoundAction
 *        ├─ prefill (rule 8): earlier set this session, else plan, else last time
 *        ├─ LoggedSet { setNumber: 3, ... } (same shape as the log screen's)
 *        └─ source.changeLog(fresh => logSet(fresh, date, set, context))
 *              ↑ app.ts re-reads storage, saves, and keeps the new log
 *
 * The timer keeps running; `describe(3)` then reads "Logged set 3" from the
 * app's fresh log, so the button updates on the next timer render.
 */

/** What app.ts provides so a timer can read and save the log without a screen re-render. */
export interface TimerSetLoggingSource {
  /** The stored log as app.ts holds it now (fresh after every change). */
  currentLog(): WorkoutLog;

  /**
   * Applies one change through app.ts's save path. `error` is set when saving
   * failed; the change is then kept in memory only, as on the log screen.
   */
  changeLog(operation: (freshLog: WorkoutLog) => WorkoutLog): { log: WorkoutLog; error: string | null };

  /** False for a `?date=` preview of a future day: nothing can be logged there. */
  canLog: boolean;

  /**
   * Redraws Today so the row counts ("2/9") show the sets logged from the
   * timer. Called when the timer closes, not on each tap, so the timer's own
   * button and the open overlay are not redrawn underneath Ed.
   */
  refresh(): void;
}

/** The session facts a new set is saved with, as the log screen works them out for a row. */
export interface SetSessionContext {
  /** Program week the session belongs to. */
  programWeek: number;

  /** Program day the set is saved under: the combined host day, or the row's own day. */
  day: DayNumber;
}

/** Everything about one timer row (EMOM or interval) that its log button needs. */
export interface RoundInput {
  program: Program;
  item: ItemView;
  block: BlockView;

  /** Date of the session (`YYYY-MM-DD`). */
  date: string;

  /** The block's position on its day, as Today numbers blocks. */
  blockPosition: number;

  /** The day this row belongs to (the row's own day, also on combined days). */
  dayNumber: DayNumber;

  /** True on a combined date: each set then names its day (`LoggedSet.day`). */
  isCombined: boolean;

  sessionContext: SetSessionContext;
  source: TimerSetLoggingSource;
}

/**
 * The sets of this exercise on this date, read from the app's current log.
 * Shared by both round-action builders; reads the log fresh on every call so
 * it always matches what app.ts holds after a save.
 */
function loggedSetsNow(input: RoundInput): LoggedSet[] {
  const { item, date, blockPosition, dayNumber, source } = input;
  return setsForItem(source.currentLog(), date, blockPosition, item.exercise.id, dayNumber);
}

/**
 * The values a round's set would start at (rule 8): an earlier set this
 * session, else the plan, else last time. Last time is read each call, so it
 * always matches the log the app holds. Used by both builders for the
 * button's pre-fill and for what a new set is saved with.
 */
function prefillFor(input: RoundInput, round: number): { reps?: number; loadKg: number } {
  const { program, item, block, date, dayNumber, source } = input;
  const lastTime = lastTimeForItem(source.currentLog(), program, item, block, dayNumber, date);
  return prefillForSet(item, round, loggedSetsNow(input), lastTime);
}

/**
 * Why the round can't be logged, or undefined when it can. A round past the
 * item's sets (an EMOM with a set count other than its minutes), a future
 * preview, and a target that needs a max the app doesn't have all block it.
 * Shared so the single-button and the reps-aware timers show the same messages.
 */
function blockedReasonFor(input: RoundInput, round: number, prefillReps: number | undefined): string | undefined {
  const { item, block, source } = input;
  if (!source.canLog) return "Can't log here";
  if (round > countSetsForItem(item, block)) return "No set for this round";
  if (itemTracksReps(item) && prefillReps === undefined && setNeedsMax(item, round)) return "Set your max to log";
  return undefined;
}

/**
 * A new LoggedSet for `round`, shaped as the log screen would save it: the
 * set's own day on combined dates, and reps and load only when the item
 * tracks reps (reps undefined means none). `loggedAt` is now.
 */
function newLoggedSet(input: RoundInput, round: number, reps: number | undefined, loadKg: number): LoggedSet {
  const { item, blockPosition, dayNumber, isCombined } = input;
  const loggedSet: LoggedSet = { exerciseId: item.exercise.id, blockPosition, setNumber: round, loggedAt: new Date() };
  if (isCombined) loggedSet.day = dayNumber;
  if (itemTracksReps(item)) {
    if (reps !== undefined) loggedSet.reps = reps;
    if (loadKg > 0) loggedSet.loadKg = loadKg;
  }
  return loggedSet;
}

/**
 * Builds the timer's round action for one row. Pure except for the source
 * calls, so the rules (which rounds can be logged, what the set holds) are
 * testable with a fake source. A round is numbered as the timer numbers it
 * (EMOM: the minute; intervals: the round).
 */
export function buildRoundAction(input: RoundInput): TimerRoundAction {
  const { date, sessionContext, source } = input;

  /** True when a set is already saved for `round`. */
  function isLogged(round: number): boolean {
    return loggedSetsNow(input).some((set) => set.setNumber === round);
  }

  /** What the button shows for `round` right now, and whether tapping it can save anything. */
  function stateOf(round: number): { label: string; disabled: boolean } {
    // A logged round stays enabled (so focus stays on the button) but tapping it saves nothing.
    if (isLogged(round)) {
      return { label: `Logged set ${round}`, disabled: false };
    }
    const reason = blockedReasonFor(input, round, prefillFor(input, round).reps);
    if (reason !== undefined) return { label: reason, disabled: true };
    return { label: `Log set ${round}`, disabled: false };
  }

  return {
    describe: stateOf,

    /**
     * Saves the round's set, pre-filled as the log screen would. A disabled or
     * already logged round is a no-op, so a double tap cannot save twice.
     * Returns the save error, if any, for the timer to show.
     */
    onTap(round: number): string | null {
      if (stateOf(round).disabled || isLogged(round)) return null;

      const prefill = prefillFor(input, round);
      const loggedSet = newLoggedSet(input, round, prefill.reps, prefill.loadKg);

      return source.changeLog((freshLog) => logSet(freshLog, date, loggedSet, sessionContext)).error;
    },
  };
}

/** One minute of an EMOM as the timer's rep stepper and minute chips show it. */
export interface MinuteRepsState {
  round: number;

  /** "logged": a set is saved for this minute; "skipped": skipped on the log screen; "open": nothing yet; "blocked": can't be logged (see blockedReason). */
  status: "open" | "logged" | "skipped" | "blocked";

  /** Saved reps when logged; otherwise the pre-fill (rule 8, same prefill as buildRoundAction); undefined if there is none. */
  reps: number | undefined;

  /** Why the minute can't be logged, same messages as buildRoundAction. Only when status is "blocked". */
  blockedReason?: string;
}

/**
 * The reps-aware round action for an EMOM that records reps: the timer's rep
 * stepper and minute chips read `describeMinute` and save with `saveReps`.
 */
export interface TimerRepsAction {
  /** The minute's status and the number the stepper should start at. */
  describeMinute(round: number): MinuteRepsState;

  /**
   * Saves `reps` for `round`: a new set when the minute isn't logged yet (this
   * also clears a skip), an edit of the saved set when it is. A blocked minute
   * or invalid reps save nothing and return null. Returns the save error, if any.
   */
  saveReps(round: number, reps: number): string | null;

  /** Sum of the reps of the sets logged for this item on this date (the chips' total). */
  loggedTotal(): number;
}

/**
 * Builds the reps-aware round action for one EMOM row, or undefined when the
 * item doesn't track reps (then the caller falls back to `buildRoundAction`).
 * Today passes the result to the timer next to the round action; the timer
 * draws a stepper instead of the single "Log set N" button when it is present.
 *
 *   timer stepper ──saveReps(3, 4)──▶ not logged? logSet (clears a skip)
 *                                     logged?     editSet (keeps loggedAt)
 *                                          ↑ via source.changeLog, like the log screen
 */
export function buildRepsAction(input: RoundInput): TimerRepsAction | undefined {
  const { item, date, blockPosition, dayNumber, isCombined, sessionContext, source } = input;
  if (!itemTracksReps(item)) return undefined;

  /** The saved set for `round`, if there is one. */
  function loggedSetFor(round: number): LoggedSet | undefined {
    return loggedSetsNow(input).find((set) => set.setNumber === round);
  }

  /**
   * Describes one minute. Precedence, first match wins: a log that can't be
   * written (`canLog` false) is "blocked" even if a set exists; then "logged";
   * then "blocked" for a reason of its own (no set for the round, max needed);
   * then "skipped"; otherwise "open".
   */
  function describeMinute(round: number): MinuteRepsState {
    if (!source.canLog) return { round, status: "blocked", reps: undefined, blockedReason: "Can't log here" };

    const loggedSet = loggedSetFor(round);
    if (loggedSet !== undefined) return { round, status: "logged", reps: loggedSet.reps };

    const prefillReps = prefillFor(input, round).reps;
    const reason = blockedReasonFor(input, round, prefillReps);
    if (reason !== undefined) return { round, status: "blocked", reps: prefillReps, blockedReason: reason };

    const skippedRounds = skippedSetNumbersForItem(source.currentLog(), date, blockPosition, item.exercise.id, dayNumber);
    return { round, status: skippedRounds.includes(round) ? "skipped" : "open", reps: prefillReps };
  }

  return {
    describeMinute,

    saveReps(round: number, reps: number): string | null {
      if (!Number.isInteger(reps) || reps < 0) return null;

      const state = describeMinute(round);
      if (state.status === "blocked") return null;

      if (state.status === "logged") {
        // Same keying as the set was saved with: the row's own day on a combined date.
        const key: SetKey = { exerciseId: item.exercise.id, blockPosition, setNumber: round };
        if (isCombined) key.day = dayNumber;
        return source.changeLog((freshLog) => editSet(freshLog, date, key, { reps })).error;
      }

      // Not logged yet (open or skipped): the load comes from the pre-fill, the reps from the athlete.
      const loggedSet = newLoggedSet(input, round, reps, prefillFor(input, round).loadKg);
      return source.changeLog((freshLog) => logSet(freshLog, date, loggedSet, sessionContext)).error;
    },

    loggedTotal(): number {
      return loggedSetsNow(input).reduce((total, set) => total + (set.reps ?? 0), 0);
    },
  };
}

/**
 * What Today passes down to each row so the row's timer can log a set: the
 * program, the app's log source, and the session facts a new set is saved
 * with (week, combined host day). Built once per Today render.
 */
export interface RowTimerLogging {
  program: Program;
  source: TimerSetLoggingSource;

  /** Program week of the shown session. */
  programWeek: number;

  /** The combined date's host day, or undefined on a normal date. Sets save under it when present. */
  hostDay: DayNumber | undefined;

  /** True on a combined date. */
  isCombined: boolean;
}
