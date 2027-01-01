import type { Range } from "../program/model";
import type { BlockView, ItemView, MaxBasis, RepTarget, SetView } from "../program/schedule";
import { itemDisplayName } from "../program/rotation";
import type { LastTime } from "../log/lastTime";
import type { LoggedSet } from "../log/model";

/**
 * Pure text formatting for the Today screen and the exercise sheet.
 * Everything here turns already-computed `SessionView` data into strings;
 * it never does training arithmetic (that lives in program/schedule.ts).
 *
 *   ItemView ──▶ formatItemDose        "5 / min", "6 × 6", "Set max"
 *            ──▶ formatItemDetails     ["Rest 30–45s", "per side", ...]
 *            ──▶ formatSetBreakdown    "8–10 heavy, then 15–25 moderate ×2"
 *   LastTime ──▶ formatLastTime        "Last time (2 Nov): 6 × 6 at 6 kg"
 */

/** Typographic separators used across the UI. */
const EN_DASH = "–";
const MULTIPLY = "×";
const DOT = " · ";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Friendly names for the block type ids used in program.json. One place to edit. */
const BLOCK_LABELS: Record<string, string> = {
  warmup: "Warm-up",
  explosive: "Explosive",
  mainStrength: "Main strength",
  miniDose: "Mini-dose",
  core: "Core",
  finisher: "Finisher",
  balance: "Balance",
  isometric: "Isometric holds",
  strength: "Strength",
  walk: "Walk",
  cooldown: "Cool-down",
};

/** The big right-hand figure of an item row, plus optional extras. */
export interface ItemDose {
  /** Main figure, e.g. "6 × 6" or "Set max". */
  text: string;
  /** Smaller line under it, e.g. "9 min" for an EMOM. */
  subtext?: string;
  /** Set when the figure depends on a max Ed hasn't entered; the UI links to Settings. */
  needsMaxExerciseId?: string;
}

/** "12–15" for a real range, "6" when both ends match. */
export function formatRange(range: Range): string {
  return range.min === range.max ? String(range.min) : `${range.min}${EN_DASH}${range.max}`;
}

/** Text for one rep target; a missing max reads "Set max". */
export function formatRepTarget(target: RepTarget): string {
  switch (target.kind) {
    case "fixed":
      return String(target.count);
    case "range":
      return `${target.min}${EN_DASH}${target.max}`;
    case "text":
      return target.text;
    case "needsMax":
      return "Set max";
  }
}

/** "9 Nov" from "2026-11-09". Used in the Today header and "Program starts ..." line. */
export function formatShortDate(calendarDate: string): string {
  const [, month = 1, day = 1] = calendarDate.split("-").map(Number);
  return `${day} ${MONTH_NAMES[month - 1]}`;
}

/**
 * Small header line, e.g. "9 Nov · Week 2 of 8 · Day 1": the real
 * calendar date, then the program week (out of `lengthWeeks`) and day number
 * (counted from the start date). Used by the training header and the rest-day card.
 */
export function formatSessionKicker(calendarDate: string, week: number, lengthWeeks: number, dayNumber: number): string {
  return `${formatShortDate(calendarDate)}${DOT}${formatWeekAndDay(week, lengthWeeks, dayNumber)}`;
}

/**
 * Kicker of a combined session: "9 Nov · Week 2 of 8 · Day 1 + Day 2".
 * `daysText` is the already-worded days part ("Day 1 + Day 2", "Day 2 + rest
 * of Day 1", "Rest of Day 6"), which `combinedHeadingOf` (combinedHeading.ts)
 * produces so a finish and a normal combine share one place for their wording.
 * Used by Today when two days were merged on one date (PR 25).
 */
export function formatCombinedSessionKicker(calendarDate: string, week: number, lengthWeeks: number, daysText: string): string {
  return `${formatShortDate(calendarDate)}${DOT}Week ${week} of ${lengthWeeks}${DOT}${daysText}`;
}

/** "Week 1 of 8 · Day 7". Only used by `formatSessionKicker`. */
function formatWeekAndDay(week: number, lengthWeeks: number, dayNumber: number): string {
  return `Week ${week} of ${lengthWeeks}${DOT}Day ${dayNumber}`;
}

/** Friendly label for a block type id; unknown ids fall back to the raw id. */
export function blockLabel(type: string): string {
  return BLOCK_LABELS[type] ?? type;
}

/** Block card title, e.g. "1 · Warm-up · 2 rounds" or "3 · Main strength · 9 min". */
export function formatBlockTitle(position: number, block: BlockView): string {
  const parts = [String(position), blockLabel(block.type)];

  if (block.rounds) {
    parts.push(`${formatRange(block.rounds)} ${block.rounds.max === 1 ? "round" : "rounds"}`);
  } else if (block.minutes !== undefined) {
    parts.push(`${block.minutes} min`);
  } else if (block.format === "superset") {
    parts.push("superset");
  }

  return parts.join(DOT);
}

/**
 * The dose of an item described from its structure only, never "Set max":
 * used by `formatItemChange` so a previous week's needs-max row is still
 * described ("2 sets", "9 min") rather than as the prompt to enter a max.
 * Items with a missing max get "N sets" (set count) or, for an EMOM, no main
 * text and just the minutes; everything else is the normal dose.
 */
function describeDoseStructure(item: ItemView): ItemDose {
  if (missingMaxExerciseId(item) === undefined) {
    return formatItemDose(item);
  }
  if (item.format === "emom" && item.minutes !== undefined) {
    return { text: "", subtext: `${item.minutes} min` };
  }
  if (item.sets.length > 0) {
    return { text: item.sets.length === 1 ? "1 set" : `${item.sets.length} sets` };
  }
  return { text: "" };
}

/**
 * The "Changed" line under an item on the Day plan: only the parts of the
 * previous week's figure that differ, e.g. "Changed: 6 × 6 in week 3" or
 * "Changed: 4 / min in week 1" (an EMOM whose minutes held). The dose's main
 * text and sub text (an EMOM's minutes) are compared separately. Items that
 * need a max are described by structure ("2 sets", "9 min"), never "Set max".
 * A different display name (a rotated warm-up) is reported as the previous
 * name, "Changed: YTWI raises in week 4". When the dose is the same and only a
 * detail differs (e.g. rest), the previous details are shown instead.
 *
 * `blockReportsFigures` is true when the block's own "Changed" line already
 * reports its minutes/rounds; an item sub text (minutes) is then not repeated,
 * and the result is undefined when that was the only difference (no line).
 * `previous` is the earlier week's item, `current` this week's.
 */
export function formatItemChange(previous: ItemView, current: ItemView, previousWeek: number, blockReportsFigures = false): string | undefined {
  const needsStructure = missingMaxExerciseId(previous) !== undefined || missingMaxExerciseId(current) !== undefined;
  const previousDose = needsStructure ? describeDoseStructure(previous) : formatItemDose(previous);
  const currentDose = needsStructure ? describeDoseStructure(current) : formatItemDose(current);

  const mainDiffers = previousDose.text !== currentDose.text;
  const subDiffers = (previousDose.subtext ?? "") !== (currentDose.subtext ?? "");

  const parts: string[] = [];
  if (mainDiffers && previousDose.text !== "") {
    parts.push(previousDose.text);
  }
  if (subDiffers && !blockReportsFigures && previousDose.subtext) {
    parts.push(previousDose.subtext);
  }

  if (parts.length === 0) {
    if (itemDisplayName(previous) !== itemDisplayName(current)) {
      parts.push(itemDisplayName(previous));
    } else if (mainDiffers || subDiffers) {
      // The only difference is figures the block line already reports.
      return undefined;
    } else {
      const previousDetails = formatItemDetails(previous);
      if (previousDetails.length === 0) {
        return undefined;
      }
      parts.push(previousDetails.join(DOT));
    }
  }

  return `Changed: ${parts.join(DOT)} in week ${previousWeek}`;
}

/**
 * The "Changed" line under a block title on the Day plan, built from the
 * previous week's block: its figures after the position and label (rounds or
 * minutes) plus the rest between pairs, e.g. "Changed: 3 rounds in week 3".
 * `position` is the block's 1-based position, as in `formatBlockTitle`.
 */
export function formatBlockChange(position: number, previous: BlockView, previousWeek: number): string {
  // "superset" in the title is a format label, not a figure that can change.
  const figures = formatBlockTitle(position, previous).split(DOT).slice(2).filter((part) => part !== "superset");
  if (previous.restSecBetweenPairs) {
    figures.push(`rest ${formatRange(previous.restSecBetweenPairs)}s after each superset`);
  }

  return `Changed: ${figures.length > 0 ? figures.join(DOT) : blockLabel(previous.type)} in week ${previousWeek}`;
}

/**
 * Day plan kicker, e.g. "Day 1 · Week 4 of 8 · Deload": no calendar date,
 * since the plan is for a program week and day, not a date.
 */
export function formatPlanKicker(dayNumber: number, week: number, lengthWeeks: number, phaseName: string): string {
  return `Day ${dayNumber}${DOT}Week ${week} of ${lengthWeeks}${DOT}${phaseName}`;
}

/** True when every set has the same target text, so "N × target" is accurate. */
function setsAreUniform(sets: SetView[]): boolean {
  const [firstSet] = sets;
  if (!firstSet) return true;
  const first = describeSet(firstSet);
  return sets.every((set) => describeSet(set) === first);
}

/** A set reduced to "reps load" text, used to compare and group sets. */
function describeSet(set: SetView): string {
  const reps = set.target ? formatRepTarget(set.target) : "";
  return set.load ? `${reps} ${set.load}`.trim() : reps;
}

/** The first set's needsMax target, if any set depends on a missing max. */
function missingMaxExerciseId(item: ItemView): string | undefined {
  const candidates = [item.target, ...item.sets.map((set) => set.target)];
  for (const target of candidates) {
    if (target?.kind === "needsMax") {
      return target.exerciseId;
    }
  }
  return undefined;
}

/**
 * The dose shown at the right of an item row. Examples:
 * "6 × 6", "5 / min" (+ "9 min"), "4–5 × 20–30s", "2 × 30s", "12–15",
 * "3 sets" (per-set prescriptions), "Set max".
 */
export function formatItemDose(item: ItemView): ItemDose {
  const needsMaxExerciseId = missingMaxExerciseId(item);
  if (needsMaxExerciseId !== undefined) {
    return { text: "Set max", needsMaxExerciseId };
  }

  if (item.format === "emom" && item.minutes !== undefined) {
    const perMinute = item.target ? `${formatRepTarget(item.target)} / min` : "EMOM";
    return { text: perMinute, subtext: `${item.minutes} min` };
  }

  if (item.rounds && item.workSec) {
    return { text: `${formatRange(item.rounds)} ${MULTIPLY} ${formatRange(item.workSec)}s` };
  }

  if (item.sets.length > 0) {
    const count = item.sets.length;

    if (item.durationSec !== undefined && item.sets.every((set) => !set.target)) {
      return { text: `${count} ${MULTIPLY} ${item.durationSec}s` };
    }
    if (!setsAreUniform(item.sets)) {
      return { text: `${count} sets` };
    }
    const target = item.sets[0]?.target;
    return { text: target ? `${count} ${MULTIPLY} ${formatRepTarget(target)}` : `${count} sets` };
  }

  if (item.target) {
    return { text: formatRepTarget(item.target) };
  }
  if (item.durationSec !== undefined) {
    return { text: `${item.durationSec}s` };
  }
  return { text: "" };
}

/**
 * Describes sets that differ, grouping neighbours:
 * "8–10 heavy, then 15–25 moderate ×2". Returns undefined when the sets are
 * uniform (the dose already says everything) or there are none.
 */
export function formatSetBreakdown(item: ItemView): string | undefined {
  if (item.sets.length === 0 || setsAreUniform(item.sets)) {
    return undefined;
  }

  const groups: { text: string; count: number }[] = [];
  for (const set of item.sets) {
    const text = describeSet(set);
    const last = groups[groups.length - 1];
    if (last && last.text === text) {
      last.count += 1;
    } else {
      groups.push({ text, count: 1 });
    }
  }

  return groups.map((group) => (group.count > 1 ? `${group.text} ${MULTIPLY}${group.count}` : group.text)).join(", then ");
}

/** The max-percentage basis of the item's first percent-of-max target, if any. */
function firstBasis(item: ItemView): MaxBasis | undefined {
  const candidates = [item.target, ...item.sets.map((set) => set.target)];
  for (const target of candidates) {
    if (target && (target.kind === "fixed" || target.kind === "range") && target.basis) {
      return target.basis;
    }
  }
  return undefined;
}

/**
 * True when the item is a retest-week EMOM still holding last week's reps
 * because no new max was saved this week, so Today can offer an "Update max"
 * link to Settings.
 */
export function isAwaitingRetest(item: ItemView): boolean {
  return firstBasis(item)?.awaitingRetest === true;
}

/**
 * Explains a percent-of-max target: "40% of max 12 · +1 this week",
 * "40% of max 12 · +2, held for deload", "40% of max 12 · +2 held until you
 * save a retested max", "40% of your retested max 15", "40–50% of max 15". The increase
 * part is left out when nothing was added (week 1 of a phase).
 */
export function formatMaxBasis(basis: MaxBasis | undefined): string | undefined {
  if (!basis) return undefined;

  const toPercent = (fraction: number) => Math.round(fraction * 100);
  const percent =
    basis.percentMin === basis.percentMax
      ? `${toPercent(basis.percentMin)}%`
      : `${toPercent(basis.percentMin)}${EN_DASH}${toPercent(basis.percentMax)}%`;

  const parts = [`${percent} of max ${basis.max}`];
  if (basis.awaitingRetest) {
    // Retest week with no max saved yet: last week's reps are held.
    parts.push(basis.weeklyIncrease > 0 ? `+${basis.weeklyIncrease} held until you save a retested max` : "held until you save a retested max");
  } else if (basis.usesRetestedMax) {
    parts[0] = `${percent} of your retested max ${basis.max}`;
  } else if (basis.weeklyIncrease > 0) {
    parts.push(basis.heldForDeload ? `+${basis.weeklyIncrease}, held for deload` : `+${basis.weeklyIncrease} this week`);
  }
  return parts.join(DOT);
}

/**
 * The line under the name of an item with listed steps (`ItemView.stepSequence`):
 * "1 Charleston · 2 Suzie Q". No-break spaces keep each number, name and the dot
 * after it together, and hyphens inside a name become no-break hyphens (U+2011,
 * else "Kick-Ball-Change" splits), so the line only wraps between steps.
 * Undefined for every other item.
 * Used by Today and the day plans; the log screen draws its own numbered list.
 */
export function formatStepSequence({ stepSequence }: Pick<ItemView, "stepSequence">): string | undefined {
  return stepSequence
    ?.map((step, index) => `${index + 1}\u00a0${step.replaceAll(" ", "\u00a0").replaceAll("-", "\u2011")}`)
    .join("\u00a0· ");
}

/**
 * One set's drawn steps as words: "Song 1: Suzie Q · Shorty George". The number
 * is the set's own song number, not its row on screen, so the second song stays
 * "Song 2" when it is the only one left. Undefined for a set with no drawn
 * steps. Used by the log screen's set rows, and by `formatDrawnSteps`.
 */
export function formatDrawnStepsLine({ drawnSteps }: SetView): string | undefined {
  return drawnSteps === undefined ? undefined : `Song ${drawnSteps.songNumber}: ${drawnSteps.steps.join(DOT)}`;
}

/**
 * The lines under the name of an item with drawn steps (`SetView.drawnSteps`),
 * one per set the row still has, so a finish with song 1 done shows only
 * "Song 2: ...". Empty for every other item, so callers can just loop. Used by
 * Today (normal and combined days) and the day plans by week.
 */
export function formatDrawnSteps(item: ItemView): string[] {
  return item.sets.flatMap((set) => formatDrawnStepsLine(set) ?? []);
}

/**
 * The secondary line facts for an item, in reading order. Only data present
 * in the view is shown (nothing is invented).
 */
export function formatItemDetails(item: ItemView): string[] {
  const details: string[] = [];

  const breakdown = formatSetBreakdown(item);
  if (breakdown) details.push(breakdown);
  if (item.restSec) details.push(`Rest ${formatRange(item.restSec)}s`);
  if (item.perSide) details.push("per side");
  if (item.tempo) details.push(`tempo: ${item.tempo}`);
  if (item.load) details.push(item.load.charAt(0).toUpperCase() + item.load.slice(1));
  const basisText = formatMaxBasis(firstBasis(item));
  if (basisText) details.push(basisText);
  if (item.note) details.push(item.note);
  if (item.optional) details.push("optional");

  return details;
}

/** One-line prescription for the exercise sheet: dose plus the item's details. */
export function formatPrescriptionSummary(item: ItemView): string {
  const dose = formatItemDose(item);
  const doseText = dose.subtext ? `${dose.text}, ${dose.subtext}` : dose.text;
  return [doseText, ...formatItemDetails(item)].filter((part) => part !== "").join(DOT);
}

/**
 * The "last time" hint, e.g. "Last time (2 Nov): 6 × 6 at 6 kg". Shown on
 * Today rows and under the log screen's set list (via `ui/lastTimeHint.ts`).
 *
 *  - Reps: "6 × 6" (sets × reps) when every set had the same reps, else the
 *    reps listed in set order with their sum, "6, 6, 5 (17 total)" (EMOM minutes
 *    included). Sets without reps are left out of the list and of the total.
 *  - Load: " at 6 kg" when the sets that had a load all had the same one,
 *    " at 6–8 kg" (lowest to highest) when they differed, nothing without a load.
 *  - Ticked-only sets (heavy-bag rounds, timed holds: no reps at all) read as
 *    a count of `setNoun`, e.g. "5 rounds" or "2 sets". The caller picks the
 *    singular noun from the item (see `itemSets.setNounFor`).
 *
 * The date goes through `formatShortDate`, so there is never a weekday.
 */
export function formatLastTime(lastTime: LastTime, setNoun: string): string {
  return `Last time (${formatShortDate(lastTime.date)}): ${formatSetsSummary(lastTime.sets, setNoun)}`;
}

/**
 * The compact summary of an exercise's sets without any prefix: "6 × 6 at 6 kg",
 * "6, 6, 5 (17 total)" or "5 rounds" (rules in `formatLastTime`'s comment). Shared by the
 * "Last time" hint and History's exercise rows, so both read the same way.
 * `sets` must not be empty.
 */
export function formatSetsSummary(sets: Pick<LoggedSet, "reps" | "loadKg">[], setNoun: string): string {
  const repsPerSet = sets.flatMap((set) => (set.reps === undefined ? [] : [set.reps]));
  if (repsPerSet.length === 0) {
    const count = sets.length;
    return `${count} ${count === 1 ? setNoun : `${setNoun}s`}`;
  }

  const allSameReps = repsPerSet.every((reps) => reps === repsPerSet[0]);
  // Uneven lists get their total appended, since adding "4, 5, 5, ..." up is tedious;
  // even lists stay "9 × 5" because that total is easy to see.
  const totalReps = repsPerSet.reduce((sum, reps) => sum + reps, 0);
  const repsText = allSameReps
    ? `${repsPerSet.length} ${MULTIPLY} ${repsPerSet[0]}`
    : `${repsPerSet.join(", ")} (${totalReps} total)`;

  const loads = sets.flatMap((set) => (set.loadKg === undefined ? [] : [set.loadKg]));
  if (loads.length === 0) return repsText;

  const lowestLoad = Math.min(...loads);
  const highestLoad = Math.max(...loads);
  const loadText = lowestLoad === highestLoad ? `${lowestLoad} kg` : `${lowestLoad}${EN_DASH}${highestLoad} kg`;

  return `${repsText} at ${loadText}`;
}

/**
 * The short line for a phase's timer adjustment, e.g. "Power endurance: +5s
 * work" or "Power endurance: −15s rest", so Today's text explains why the
 * numbers (and the timer defaults) differ from the program's base figures.
 * `kind` picks the word. Used by Today for interval rows and core blocks.
 */
export function formatTimerAdjustment(phase: string, seconds: number, kind: "work" | "rest"): string {
  const sign = seconds < 0 ? "\u2212" : "+";
  return `${phase}: ${sign}${Math.abs(seconds)}s ${kind}`;
}

/**
 * A weekly training time as friendly text for the Overview headline and the
 * picker cards: under an hour it is exact ("45 min"); otherwise it is rounded
 * to the nearest 15 minutes and prefixed "about", e.g. 242 min -> "about 4 h",
 * 135 min -> "about 2 h 15 min". Whole hours print without minutes. Used by
 * `formatOverviewHeadline`.
 */
export function formatWeeklyDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;

  const roundedMinutes = Math.round(minutes / 15) * 15;
  const hours = Math.floor(roundedMinutes / 60);
  const leftoverMinutes = roundedMinutes % 60;

  return leftoverMinutes === 0 ? `about ${hours} h` : `about ${hours} h ${leftoverMinutes} min`;
}

/**
 * The Overview's headline under the goal, e.g. "8 weeks · 6 training days a
 * week · about 4 h a week". All three numbers come from the program via the
 * overview view model; this only words them (singular/plural included).
 */
export function formatOverviewHeadline(lengthWeeks: number, trainingDaysPerWeek: number, weeklyMinutes: number): string {
  const weeksText = `${lengthWeeks} ${lengthWeeks === 1 ? "week" : "weeks"}`;
  const daysText = `${trainingDaysPerWeek} training ${trainingDaysPerWeek === 1 ? "day" : "days"} a week`;
  const timeText = `${formatWeeklyDuration(weeklyMinutes)} a week`;

  return [weeksText, daysText, timeText].join(DOT);
}

/** "Week 4" for a one-week phase, "Weeks 1–3" otherwise. Labels the Overview's phase list. */
export function formatWeekRange(firstWeek: number, lastWeek: number): string {
  return firstWeek === lastWeek ? `Week ${firstWeek}` : `Weeks ${firstWeek}${EN_DASH}${lastWeek}`;
}
