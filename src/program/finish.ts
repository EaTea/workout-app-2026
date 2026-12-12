import { setsLeft, setsNeededToComplete } from "../log/sessionProgress";
import type { WorkoutLog } from "../log/model";
import { setsForItem, skippedSetNumbersForItem } from "../log/operations";
import type { TrainingSessionView } from "./combine";
import type { DayNumber, Program } from "./model";
import { originalExerciseIdOf } from "./noEquipment";
import type { BlockView, ItemView, SessionView } from "./schedule";

/**
 * Pure helpers for a "finish": a part-done day added to the next date
 * (PLAN.md "finish a part-done day by adding it to today", rules 2, 4, 6).
 *
 *   added day, as built ──▶ remainingPartOf ──▶ what is left of it ─┐
 *                                                                   ├─▶ combineSessions(.., { finishOf })
 *   host day, as built ──▶ withoutBackExtensionsWhenLowerBackLoaded ┘
 *
 * Kept out of `combine.ts` on purpose: `log/sessionProgress.ts` imports
 * `combine.ts`, and this file needs `sessionProgress.ts`, so putting it in
 * `combine.ts` would make a cycle.
 */

/**
 * The exercises that load the lower back hard. PLAN.md rule 6 names them
 * because the program data has no "loads the lower back" flag: Day 4's
 * swings and single-leg RDL, with Day 5's back extensions, would load it
 * three times in one session, which is why [4, 5] is not an allowed pair.
 */
export const LOWER_BACK_HEAVY_EXERCISE_IDS: readonly string[] = ["kettlebell_swing", "single_leg_rdl"];

/** The exercise whose items are left out of the host when the lower back is already loaded. */
const BACK_EXTENSION_EXERCISE_ID = "back_extension";

/** Minutes are shown to the nearest 5, and a finish is never shorter than this. */
const MINUTES_STEP = 5;

/**
 * What is left of the added day of a finish (rule 2), read from what was
 * logged on `date` (the added day's own date). Called by
 * `buildSwappedCombinedSession` before `combineSessions`.
 *
 *   warm-up blocks                         ──▶ left out (done before the session stopped)
 *   item with all required sets done       ──▶ left out
 *   item with some sets done               ──▶ kept as it is (full set count, for now)
 *   optional item nothing was done for     ──▶ kept (the merge drops it for time)
 *   block with no items left               ──▶ left out
 *   remaining blocks                       ──▶ keep their own `position` (sets are keyed by it)
 *
 * `targetMinutes` is scaled by the share of required sets still left, rounded
 * to the nearest 5, at least 5 (rule 4). A skipped block (boxing) and an item
 * an injury leaves out are kept untouched: neither has anything to do, and
 * `setsLeft` does not count them. Does not change its input.
 */
export function remainingPartOf(session: TrainingSessionView, log: WorkoutLog, date: string): TrainingSessionView {
  const keptBlocks: BlockView[] = [];

  for (const block of session.blocks) {
    // A finish's added day always has sets logged, so its warm-up was done.
    if (block.type === "warmup") continue;

    // A skipped block has nothing to do; keep it so Today can still offer "Add it back".
    if (block.skipped) {
      keptBlocks.push(block);
      continue;
    }

    const keptItems = block.items.filter((item) => !isItemDone(item, block, session.dayNumber, log, date));
    if (keptItems.length > 0) keptBlocks.push({ ...block, items: keptItems });
  }

  return { ...session, blocks: keptBlocks, targetMinutes: scaledMinutes(session, log, date) };
}

/**
 * True when every set an item needs is done on `date`: logged or skipped,
 * counted for the item's own day and block position, against the same
 * "needed" rule `setsLeft` uses. An optional item nothing was done for is
 * never done, and an item an injury leaves out is not trimmed.
 */
function isItemDone(item: ItemView, block: BlockView, day: DayNumber, log: WorkoutLog, date: string): boolean {
  if (item.leftOut !== undefined) return false;

  const exerciseId = item.exercise.id;
  const loggedCount = setsForItem(log, date, block.position, exerciseId, day).length;
  const doneCount = loggedCount + skippedSetNumbersForItem(log, date, block.position, exerciseId, day).length;
  if (doneCount === 0) return false;

  return doneCount >= setsNeededToComplete(item, block);
}

/**
 * The session's minutes scaled by (required sets left) / (required sets of
 * the whole, untrimmed session), both counted by `setsLeft` (the untrimmed
 * total by counting against an empty log). Rounded to the nearest 5, never
 * below 5.
 */
function scaledMinutes(session: TrainingSessionView, log: WorkoutLog, date: string): number {
  const setsLeftNow = setsLeft(session, log, date).requiredSetsLeft;
  const setsInWholeSession = setsLeft(session, { sessions: {} }, date).requiredSetsLeft;
  const shareLeft = setsInWholeSession === 0 ? 0 : setsLeftNow / setsInWholeSession;

  const roundedMinutes = Math.round((session.targetMinutes * shareLeft) / MINUTES_STEP) * MINUTES_STEP;
  return Math.max(MINUTES_STEP, roundedMinutes);
}

/**
 * Rule 6's guard. When the carried part still has a lower-back-heavy
 * exercise (`LOWER_BACK_HEAVY_EXERCISE_IDS`) and the two days are NOT an
 * allowed pair (Day 4 into Day 5), the host's back extensions are left out,
 * and a host block left empty with them. In an allowed pair (Day 1 into Day 2)
 * nothing is removed, as a normal combine does not. A host that is not a
 * training session (the rest day) is returned as it is. A swapped item
 * (a backpack RDL) is matched by its original exercise id. Does not change
 * its input; returns `host` itself when nothing is removed.
 */
export function withoutBackExtensionsWhenLowerBackLoaded(host: SessionView, carriedPart: TrainingSessionView, program: Program): SessionView {
  if (host.kind !== "training") return host;

  const carriesLowerBackWork = carriedPart.blocks.some((block) => block.items.some((item) => LOWER_BACK_HEAVY_EXERCISE_IDS.includes(originalExerciseIdOf(item))));
  if (!carriesLowerBackWork) return host;

  const earlierDay = Math.min(host.dayNumber, carriedPart.dayNumber);
  const laterDay = Math.max(host.dayNumber, carriedPart.dayNumber);
  const isAllowedPair = program.combinePairs.some(([allowedEarlier, allowedLater]) => allowedEarlier === earlierDay && allowedLater === laterDay);
  if (isAllowedPair) return host;

  const blocks = host.blocks
    .map((block) => ({ ...block, items: block.items.filter((item) => originalExerciseIdOf(item) !== BACK_EXTENSION_EXERCISE_ID) }))
    .filter((block) => block.items.length > 0);

  return { ...host, blocks };
}
