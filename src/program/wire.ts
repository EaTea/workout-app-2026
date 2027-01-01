/**
 * Wire types: the exact JSON shape of `public/program.json`, unions and all.
 *
 * These types exist only so `parse.ts` can describe what it expects to read.
 * No other module may import them (CLAUDE.md section 6); the rest of the app
 * uses the normalised types in `model.ts`.
 *
 *   program.json --(fetch)--> ProgramWire --parseProgram()--> Program
 */

/** A single number, or a `[min, max]` tuple (e.g. `restSec: [30, 45]`). */
export type NumberOrRangeWire = number | [number, number];

/** Reps are a number (6), or free text ("12-15", "easy, ~50% effort", "8 each direction"). */
export type RepsWire = number | string;

/** One entry of a per-set `sets` array (the calf raise). */
export interface SetWire {
  reps: RepsWire;
  load?: string;
}

/** `sets` is either a count (3) or an explicit list of per-set prescriptions. */
export type SetsWire = number | SetWire[];

/** Either a URL to a study, or the literal text "coaching practice". */
export type EvidenceWire = string;

/** The block-level and item-level `format` values that appear in the file. */
export type FormatWire = "superset" | "emom" | "interval";

/** One entry of the top-level `exercises` object (keyed by exercise id). */
export interface ExerciseWire {
  name: string;
  category: string;
  cues?: string[];
  alternative?: string;
  evidence: EvidenceWire;
  progression?: string[];
  maxTested?: boolean;
  /**
   * Optional: how much the exercise loads each injured area, keyed by area
   * ("shoulder") with the value "avoid" or "caution". An exercise that
   * loads no area leaves it out. The parser rejects unknown areas and levels.
   */
  loads?: Record<string, string>;
}

/**
 * An item's optional household-kit swap (`noEquipment`). It holds only what
 * the swap changes: its own exercise and dose text. Everything structural
 * (sets, rest, format, minutes, rounds, workSec, perSide, optional,
 * weeklyIncrease, sameEveryWeek) is kept from the original item, so those
 * keys are parse errors here. `load`, `note` and `tempo` are the swap's own
 * and never carried over from the original.
 */
export interface NoEquipmentSwapWire {
  /** A key of `exercises`; must not be max-tested or the item's own exercise. */
  exercise: string;
  /** Required when the original item's reps are a percentage of a tested max. */
  reps?: RepsWire;
  durationSec?: number;
  load?: string;
  note?: string;
  tempo?: string;
}

/**
 * An item's optional stand-in for one injured area (`injury.<area>`). It has
 * the fields, and the parse rules, of a `noEquipment` swap (its own exercise
 * and dose text, everything structural kept from the original item), plus an
 * optional `perSide` that a stand-in may set and a `noEquipment` swap may not.
 */
export interface InjurySwapWire extends NoEquipmentSwapWire {
  /** Optional: overrides the original item's `perSide` (e.g. false for a side plank done on the uninjured side only). */
  perSide?: boolean;
}

/**
 * An item's optional steps to draw for each session (`drawSteps`, the solo
 * jazz "Drawn steps in AABA" drill): the app picks `count` names from `from`.
 * The model holds it as `BlockItem.drawSteps`.
 */
export interface DrawStepsWire {
  /** At least two different, non-empty step names. */
  from: string[];
  /** How many to pick: a whole number or `[min, max]`, with 1 <= min <= max <= the number of names. */
  count: number | [number, number];
}

/** One exercise inside a block. `exercise` is a key of `exercises`. */
export interface ItemWire {
  exercise: string;
  format?: FormatWire;
  sets?: SetsWire;
  reps?: RepsWire;
  /** Fraction of the athlete's tested max, e.g. 0.40 or [0.40, 0.50]. */
  repsPctOfMax?: NumberOrRangeWire;
  restSec?: NumberOrRangeWire;
  minutes?: number;
  rounds?: NumberOrRangeWire;
  workSec?: NumberOrRangeWire;
  /** Seconds of gear-up break (wrap hands, gloves on) before an interval timer's round 1; absent or 0 means none. */
  gearUpSec?: number;
  durationSec?: number;
  perSide?: boolean;
  optional?: boolean;
  /** True opts the item out of the phase timer adjustments and the deload halving (see `BlockItem.sameEveryWeek`). */
  sameEveryWeek?: boolean;
  load?: string;
  note?: string;
  tempo?: string;
  weeklyIncrease?: string;
  /** Optional household-kit swap for this item; see `NoEquipmentSwapWire`. */
  noEquipment?: NoEquipmentSwapWire;
  /** Optional stand-ins while an area is injured, keyed by area ("shoulder"); see `InjurySwapWire`. */
  injury?: Record<string, InjurySwapWire>;
  /**
   * The program weeks the item runs in: a non-empty list of whole numbers
   * from 1 to `program.lengthWeeks`, no repeats. Absent means every week.
   * The model holds it as `BlockItem.runsInWeeks`.
   */
  weeks?: number[];
  /** Optional: step names the app draws from for each session; see `DrawStepsWire`. */
  drawSteps?: DrawStepsWire;
  /**
   * Optional: steps done one after the other, shown numbered in this order (the
   * solo jazz step ladder). At least two different, non-empty names. An item
   * can't have both this and `drawSteps`. The model holds it as
   * `BlockItem.stepSequence`.
   */
  steps?: string[];
}

/**
 * A block-level `optional` marker: the athlete may skip the whole block for a
 * session. `label` names it in the "<label> today?" question. Not to be
 * confused with the item-level `optional: true` flag. `minutes` (a whole number
 * from 1 to 120) is what a skip takes off the header, for a block whose length
 * its interval timer can't measure, or not all of it (the solo jazz finisher,
 * whose only timed item is the Charleston intervals in weeks 2 and 6).
 */
export interface OptionalBlockWire {
  label: string;
  minutes?: number;
}

/** One block of a day (warmup, explosive, mainStrength, miniDose, core, finisher). */
export interface BlockWire {
  type: string;
  format?: FormatWire;
  rounds?: NumberOrRangeWire;
  minutes?: number;
  restSecBetweenPairs?: NumberOrRangeWire;
  /** Marks the whole block as skippable (the Day 1 and Day 5 finishers); see `OptionalBlockWire`. */
  optional?: OptionalBlockWire;
  items: ItemWire[];
}

/** One training day. */
export interface DayWire {
  /** Program day number, 1-6 in the shipped file (7 is the rest day). */
  day: number;
  focus: string;
  targetMinutes: number;
  blocks: BlockWire[];
}

/**
 * Optional per-phase timer changes, in whole seconds (negative allowed).
 * Either key may be left out, which means "no change".
 */
export interface TimerAdjustmentsWire {
  /** Added to every interval item's `workSec` range (heavy bag). */
  intervalWorkSec?: number;
  /** Added to every core block's `restSecBetweenPairs` range. */
  coreRestBetweenPairsSec?: number;
}

/** One phase of the 8-week progression. */
export interface ProgressionPhaseWire {
  weeks: number[];
  phase: string;
  changes: string[];
  /** True in a retest week: EMOM targets use the current max with no weekly increase or hold. */
  retest?: boolean;
  /** Optional timer defaults changes for this phase (power endurance). */
  timerAdjustments?: TimerAdjustmentsWire;
}

/** The `program` object: name, length and session-wide rules. */
export interface ProgramInfoWire {
  name: string;
  goal: string;
  lengthWeeks: number;
  restDay: number;
  sessionOrder: string[];
  rules: string[];
  /** Optional: short safety notes a program shows before anyone starts it (each non-empty). */
  safety?: string[];
}

/** One warm-up swap: replace exercise id `out` with free text `in`. */
export interface WarmupSwapWire {
  out: string;
  in: string;
  /** Optional: injury levels of the rotated-in exercise, same shape as an exercise's `loads`; they replace the original's while rotated in. */
  loads?: Record<string, string>;
}

/** Warm-up rotation reminder data. */
export interface WarmupRotationWire {
  everyWeeks: number;
  swaps: WarmupSwapWire[];
  alsoAvailable: string[];
}

/** Weekly fatigue check data. */
export interface FatigueCheckWire {
  frequency: string;
  tests: string[];
  rule: string;
  lowerBackRule: string;
}

/**
 * Optional `combining` section: which two days Today may offer to merge into
 * one session. Each pair is `[lowerDay, higherDay]`; `parseProgram` checks
 * every pair (unusable ones become warnings and are ignored), so entries are
 * `unknown` here.
 */
export interface CombiningWire {
  pairs: unknown[];
}

/**
 * One entry of the top-level `injurySessions` object: the session Today shows
 * instead of a training day when an injured area leaves that day with no main
 * block. `blocks` are written exactly like a day's blocks, except that their
 * items can't carry `noEquipment` or `injury` of their own.
 */
export interface InjurySessionWire {
  name: string;
  blocks: BlockWire[];
}

/** The whole `program.json` document. */
export interface ProgramWire {
  program: ProgramInfoWire;
  exercises: Record<string, ExerciseWire>;
  days: DayWire[];
  progression: ProgressionPhaseWire[];
  /** Optional: a program without core progressions simply omits the section. */
  coreProgressions?: Record<string, string>;
  /** Optional: omitted by programs that never swap warm-ups. */
  warmupRotation?: WarmupRotationWire;
  /** Optional: omitted by programs without a weekly fatigue check-in. */
  fatigueCheck?: FatigueCheckWire;
  /** Optional: omitted by programs that never offer combining two days (Steady Strength). */
  combining?: CombiningWire;
  /** Optional: area-free sessions keyed by injured area ("shoulder"). Omitted by programs with no injury support. */
  injurySessions?: Record<string, InjurySessionWire>;
}
