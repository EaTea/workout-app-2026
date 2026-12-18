import type { SegmentPhase, TimerSegment, TimerStatus } from "../timer/engine";
import type { MinuteRepsState } from "./timerSetLogging";

/**
 * Small pure helpers that choose the words the timer overlay (timerView.ts)
 * shows, so the choices can be unit tested without a DOM. The gear-up break
 * before round 1 of an interval timer reads differently from the rounds:
 *
 *   phase     big word   round line                        Skip slot
 *   gearUp    GEAR UP    Round 1 starts after the countdown  Ready › (running), else More ⋯
 *   work      WORK       Round 2 of 5                        More ⋯  (reveals "Skip work ›")
 *   rest      REST       Round 2 of 5                        More ⋯  (reveals "Skip rest ›")
 *
 * Only the running gear-up keeps a one-tap button; everything else tucks
 * Skip behind "More ⋯" (see `skipIsTucked` and `revealedSkipText`).
 */

/** The big word for a phase; "" for the EMOM minute style, which draws a ring instead. A finished timer says DONE. */
export function phaseWordFor(phase: SegmentPhase, isFinished: boolean): string {
  if (isFinished) return "DONE";
  if (phase === "gearUp") return "GEAR UP";
  if (phase === "work") return "WORK";
  if (phase === "rest") return "REST";
  return "";
}

/** The round line under the clock: gear-up is not a round, so it announces round 1 instead of counting. */
export function roundCounterText(phase: SegmentPhase, round: number, totalRounds: number): string {
  if (phase === "gearUp") return "Round 1 starts after the countdown";
  return `Round ${round} of ${totalRounds}`;
}

/**
 * True while the Skip button acts as "Ready": the timer is running in the
 * gear-up. Before Start the gear-up is the current segment too, but the button
 * is disabled then; while paused, skipping keeps the timer paused (engine
 * `skipSegment`), so "Ready" would not start round 1 and the button stays the
 * normal Skip.
 */
function isReadyButton(phase: SegmentPhase, status: TimerStatus): boolean {
  return phase === "gearUp" && status === "running";
}

/**
 * The Skip slot's text when it is NOT tucked, i.e. a one-tap button: "Ready ›"
 * during a running gear-up (it starts round 1). Every other segment shows
 * "More ⋯" instead (timerView.ts `renderSkipSlot`), so "Skip ›" is only the
 * fallback for a slot that is disabled (ready or finished).
 */
export function skipButtonText(phase: SegmentPhase, status: TimerStatus): string {
  return isReadyButton(phase, status) ? "Ready ›" : "Skip ›";
}

/** The Skip button's accessible name when it differs from its text: only for the running gear-up; otherwise undefined (the text is the name). */
export function skipButtonAccessibleName(phase: SegmentPhase, status: TimerStatus): string | undefined {
  return isReadyButton(phase, status) ? "Ready, start round 1" : undefined;
}

/**
 * True when the Skip slot shows "More ⋯" (the skip is tucked away behind a
 * second tap) instead of a one-tap button. Only the running gear-up's
 * "Ready ›" stays one tap, because it starts the workout rather than
 * throwing part of it away. Every other phase/status combination is tucked;
 * when the timer is ready or finished the button is disabled elsewhere
 * (timerView.ts), so returning true there is harmless.
 */
export function skipIsTucked(phase: SegmentPhase, status: TimerStatus): boolean {
  return !isReadyButton(phase, status);
}

/**
 * The label of the revealed skip button (the one in the row that opens above
 * the controls), naming what the tap throws away. timerView.ts calls it with
 * the current segment and two facts it knows about the plan:
 *
 *   last segment of the timer        -> "Finish ›"
 *   lone rest timer (only segment)   -> "End rest ›"   (wins over "Finish ›")
 *   EMOM minute                      -> "Skip to minute N ›"  (N = next round)
 *   work                             -> "Skip work ›"
 *   rest in a longer plan            -> "Skip rest ›"
 *   gear-up (paused, where skip is still tucked) -> "Skip gear-up ›"
 *   anything else                    -> "Skip ›"
 */
export function revealedSkipText(segment: TimerSegment, isLastSegment: boolean, isLoneRest: boolean): string {
  if (isLoneRest) return "End rest ›";
  if (isLastSegment) return "Finish ›";
  if (segment.phase === "minute") return `Skip to minute ${segment.round + 1} ›`;
  if (segment.phase === "work") return "Skip work ›";
  if (segment.phase === "rest") return "Skip rest ›";
  if (segment.phase === "gearUp") return "Skip gear-up ›";
  return "Skip ›";
}

/** "5 reps", or "1 rep": the count with its noun, for the reps Log button. */
function repsPhrase(reps: number): string {
  return `${reps} ${reps === 1 ? "rep" : "reps"}`;
}

/**
 * True when the minute is logged and the stepper still shows what is saved, so
 * a Log tap would change nothing. A set saved without reps (reps undefined, e.g.
 * logged on the log screen with no number) counts as matching a stepper of 0,
 * which is where the stepper starts for it. Shared by the button label here and
 * the tap handler in timerView.ts so the two cannot disagree.
 */
export function isLoggedAndUnchanged(minute: MinuteRepsState, stepperReps: number): boolean {
  return minute.status === "logged" && (minute.reps ?? 0) === stepperReps;
}

/**
 * What the EMOM timer's Log button shows and whether it is disabled, for the
 * selected minute and the number on the stepper (timerView.ts calls it on
 * every render). Blocked minutes show why and are disabled; a logged minute
 * reads "Logged ✓ 5 reps" when the stepper matches the saved value (enabled,
 * so focus stays, but tapping saves nothing) and "Update to 4 reps" when not.
 * `isAlreadyLogged` marks the "Logged ✓" state so timerView.ts can give it the
 * quiet secondary look (a tap there does nothing, so it must not look like the
 * primary action).
 *
 *   open / skipped        -> Log 5 reps
 *   logged, same          -> Logged ✓ 5 reps
 *   logged without reps   -> Logged ✓ no reps (stepper at 0), Update to 4 reps once moved
 *   logged, stepper moved -> Update to 4 reps
 *   blocked               -> <reason>, disabled
 */
export function repsLogButtonState(
  minute: MinuteRepsState,
  stepperReps: number,
): { label: string; disabled: boolean; isAlreadyLogged: boolean } {
  if (minute.status === "blocked") return { label: minute.blockedReason ?? "Can't log here", disabled: true, isAlreadyLogged: false };
  if (minute.status === "logged") {
    if (isLoggedAndUnchanged(minute, stepperReps)) {
      // A set saved with no reps has no number to show; do not claim "0 reps".
      const savedText = minute.reps === undefined ? "no reps" : repsPhrase(stepperReps);
      return { label: `Logged ✓ ${savedText}`, disabled: false, isAlreadyLogged: true };
    }
    return { label: `Update to ${repsPhrase(stepperReps)}`, disabled: false, isAlreadyLogged: false };
  }
  return { label: `Log ${repsPhrase(stepperReps)}`, disabled: false, isAlreadyLogged: false };
}

/**
 * The few characters a minute chip shows (timerView.ts draws one per minute):
 * the logged reps ("—" for a set saved without reps), "skip" for a minute skipped on the log screen, and "·" for
 * a minute with nothing logged yet or one that can't be logged.
 *
 *   logged 5 -> "5"     skipped -> "skip"     open / blocked -> "·"
 */
export function minuteChipText(minute: MinuteRepsState): string {
  if (minute.status === "logged") return minute.reps === undefined ? "—" : String(minute.reps);
  if (minute.status === "skipped") return "skip";
  return "·";
}

/**
 * The accessible name of a minute chip, so a screen reader hears more than "5"
 * or "·": "Minute 3, 5 reps", "Minute 3, logged" (saved without reps), "Minute 4, not logged", "Minute 5, skipped",
 * "Minute 9, not available" (a blocked minute, e.g. past the item's sets).
 */
export function minuteChipAccessibleName(minute: MinuteRepsState): string {
  const prefix = `Minute ${minute.round}`;
  if (minute.status === "logged") return minute.reps === undefined ? `${prefix}, logged` : `${prefix}, ${repsPhrase(minute.reps)}`;
  if (minute.status === "skipped") return `${prefix}, skipped`;
  if (minute.status === "blocked") return `${prefix}, not available`;
  return `${prefix}, not logged`;
}

/**
 * The CSS classes of a minute chip (style.css, `.timer-chip*`): one for the
 * status, one when it is the minute the log row applies to, and one when it is
 * the minute the clock is in (shown as an underline, so Ed can see where the
 * clock is while he is fixing an earlier minute).
 */
export function minuteChipClassName(minute: MinuteRepsState, isSelected: boolean, isClockMinute: boolean): string {
  const classNames = ["timer-chip", `timer-chip-${minute.status}`];
  if (isSelected) classNames.push("timer-chip-selected");
  if (isClockMinute) classNames.push("timer-chip-clock");
  return classNames.join(" ");
}

/** Why the log row is held on a minute instead of following the clock. */
export type MinuteHoldReason = "chip" | "edit";

/**
 * A minute the log row is held on, so the clock's beep cannot move it away.
 * Created by a chip tap ("chip") or by a stepper change that leaves an unsaved
 * value for the minute being edited ("edit"). timerView.ts owns it.
 */
export interface MinuteHold {
  minute: number;
  reason: MinuteHoldReason;
}

/**
 * Which minute the log row applies to: the clock's minute, except while a
 * hold exists (then the held minute). timerView.ts calls this on every render
 * with its stored hold and releases the hold itself when a save of the held
 * minute succeeds, another chip replaces it, or the clock minute's own chip is
 * tapped, so after fixing a missed minute the row is back on the clock.
 *
 *   clock 4, no hold              -> 4
 *   clock 4, held on 3 (chip)     -> 3
 *   clock 5, held on 4 (edit)     -> 4   (the beep does not throw the edit away)
 */
export function logRowMinuteFor(clockMinute: number, hold: MinuteHold | undefined): number {
  return hold === undefined ? clockMinute : hold.minute;
}
