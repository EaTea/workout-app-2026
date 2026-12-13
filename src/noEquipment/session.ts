import type { Combine, CombinesByDate } from "../combine/model";
import type { WorkoutLog } from "../log/model";
import type { OptionalBlockKey, SkippedBlocksByDate } from "../optionalBlocks/model";
import { applySkippedBlocks } from "../optionalBlocks/session";
import { blockSlotsOf, combineSessions, type CombinedSession } from "../program/combine";
import { setsLeft, type SessionRemainder } from "../log/sessionProgress";
import { addDaysToDate, programStatus } from "../program/calendar";
import { activeCombineOn, isFinishCombine } from "../program/combineOffers";
import { remainingPartOf, withoutBackExtensionsWhenLowerBackLoaded } from "../program/finish";
import { applyNoEquipmentChoices } from "../program/noEquipment";
import type { Program } from "../program/model";
import { buildSession, type SessionView } from "../program/schedule";
import type { TrainingSettings } from "../settings/model";
import { activeAreasOn, recentlyClearedInjuriesOn } from "../injury/operations";
import type { Injury, InjuryChoices } from "../injury/model";
import { addBackKeysForDate, halfSetsKeysForDate } from "../injury/storage";
import { applyInjuries, applyReturnToTraining } from "../program/injury";
import { noEquipmentChoices, type NoEquipmentChoices } from "./choices";
import type { NoEquipmentTicks } from "./model";
import { ticksForDate } from "./storage";

/** "Nothing skipped": the default for callers that don't pass the date's skipped optional blocks. */
const NO_SKIPPED_BLOCKS: ReadonlySet<OptionalBlockKey> = new Set();

/** "Nothing flagged": the default for callers that don't pass injuries. */
const NO_INJURIES: readonly Injury[] = [];

/** "No injury choices": the default for callers that don't pass them. */
const NO_INJURY_CHOICES: InjuryChoices = new Map();

/** A date's session with its "No equipment" choices applied, plus which choices logged sets have locked. */
export interface SwappedSession {
  /** The session to show and count: swapped items carry the swap's exercise and dose. */
  session: SessionView;

  /** Item keys (`noEquipmentItemKey`) whose choice is fixed by logged sets; their tick is disabled. */
  locked: ReadonlySet<string>;
}

/**
 * Builds the session for `date` the way every screen that shows or counts
 * sets must: buildSession, then decide swapped/locked items from the log and
 * the ticks, then apply the swaps.
 *
 *   buildSession
 *        │
 *        ▼
 *   applyInjuries ─▶ applyReturnToTraining ─▶ noEquipmentChoices(log, ticks of date)
 *                                                  │
 *                                                  ├─ swapped ─▶ applyNoEquipmentChoices ─▶ Today,
 *                                                  │                                        log screen,
 *                                                  └─ locked ──────────────────────────────▶ wake lock
 *
 *
 * With flagged `injuries`, `applyInjuries` (program/injury.ts) runs right after
 * buildSession and BEFORE the swaps, so an injury wins: a row it leaves out or
 * stands in for loses its swap, and the choices below are worked out from the
 * injured session.
 *
 * Used by Today, the log screen and app.ts's wake-lock check, so they agree
 * on which exercise id an item's sets belong to. The day plan and overview
 * deliberately keep using the plain `buildSession`. `skippedBlockKeys` are the
 * date's skipped optional blocks (`optionalBlocks/session.ts`); they are marked
 * last, so the minutes and the progress checks see them. Throws what
 * `buildSession` throws (a program gap on the date).
 */
export function buildSwappedSession(
  program: Program,
  settings: TrainingSettings,
  log: WorkoutLog,
  ticks: NoEquipmentTicks,
  date: string,
  skippedBlockKeys: ReadonlySet<OptionalBlockKey> = NO_SKIPPED_BLOCKS,
  injuries: readonly Injury[] = NO_INJURIES,
  injuryChoices: InjuryChoices = NO_INJURY_CHOICES,
): SwappedSession {
  const injuryContext = { program, settings, log, logDate: date, sessionDate: date };
  const flaggedSession = applyInjuries(
    buildSession(program, settings, date),
    injuryContext,
    activeAreasOn(injuries, date),
    addBackKeysForDate(injuryChoices, date),
  );
  const injuredSession = applyReturnToTraining(
    flaggedSession,
    injuryContext,
    recentlyClearedInjuriesOn(injuries, date),
    halfSetsKeysForDate(injuryChoices, date),
  );
  const choices = noEquipmentChoices(injuredSession, log, date, ticksForDate(ticks, date));

  return {
    session: applySkippedBlocks(applyNoEquipmentChoices(injuredSession, choices.swapped), skippedBlockKeys, log, date),
    locked: choices.locked,
  };
}

/**
 * The host date's ticks as a combined session reads them: every plain key
 * ("3:pull_up", saved on the single-day screen) also stands for the host
 * day's qualified key ("1.3:pull_up"); keys that are already day-qualified
 * are kept as they are. Nothing is rewritten in storage, so "Undo combine"
 * shows the plain tick again. A ticked qualified key and a ticked plain key
 * for the same row are one tick.
 */
function withHostDayTicksQualified(ticksOfHostDate: ReadonlySet<string>, hostDay: number): ReadonlySet<string> {
  const readable = new Set(ticksOfHostDate);
  for (const itemKey of ticksOfHostDate) {
    const isPlainKey = /^\d+:/.test(itemKey);
    if (isPlainKey) readable.add(`${hostDay}.${itemKey}`);
  }
  return readable;
}

/** A combined date's session with its "No equipment" choices applied, plus which choices logged sets have locked. */
export interface SwappedCombinedSession {
  /** The merged session to show and count. */
  session: CombinedSession;

  /** Day-qualified item keys (`noEquipmentItemKey` with the day) whose choice is fixed by logged sets. */
  locked: ReadonlySet<string>;
}

/**
 * The combined counterpart of `buildSwappedSession`: builds each of the two
 * days' sessions the way Today always does (`buildSession` for its own date,
 * so deload halving, power-endurance changes, max-rep targets and the rest
 * are already applied), applies each day's "No equipment" choices, then merges
 * them (`combineSessions`).
 *
 *   buildSession(host date)  ─▶ choices ─▶ swaps ─┐
 *                                                 ├─▶ combineSessions ─▶ CombinedSession
 *   buildSession(added date) ─▶ choices ─▶ swaps ─┘
 *
 * Both days' sets live on the HOST date (each carrying its own `day`), so
 * the log is always read for `hostDate`; the tick keys are day-qualified
 * ("2.3:single_leg_rdl") because both days have a block 3. A plain key ticked
 * on the host date before combining ("3:pull_up", from the single-day screen)
 * counts as the HOST day's tick, so "Add Day 2" does not drop it. Throws what
 * `buildSession` or `combineSessions` throws. `skippedBlockKeys` (stored under
 * the HOST date) hold day-qualified keys, so each day's skips are applied to
 * that day's session before merging and the combined minutes drop the same
 * way; callers go through
 * `buildSwappedSessionFor`, which only combines a still-valid combine.
 *
 * `skippedBlockKeysOfAddedDate` matter for a finish only: the skips stored under the added
 * date (see below).
 *
 * A FINISH (`isFinishCombine`: the combine's stored `finish` flag; if yesterday's sets were deleted afterwards, nothing is done there, so the carried part is every non-warm-up item)
 * is built differently for the added day:
 *
 *   added date (sets, ticks) ─▶ build + choices ─▶ remainingPartOf ─┐
 *                                                                   ├─▶ combineSessions(.., { finishOf })
 *   host date ─▶ build + choices ─▶ back-extension guard ───────────┘
 *
 * its choices, locks, ticks, skipped optional blocks (boxing) and injury
 * "add back" / "half sets" keys are read from the ADDED date as well as the
 * host date, merged as a union (a block skipped, or an item added back, on
 * either date holds; "Add it back" on a finish's host date clears the skip on
 * both dates, see app.ts), and a block with sets logged on either date is never
 * treated as skipped (its earlier sets were logged on the added date; new sets go on the host date,
 * carrying `day = addedDay` and the item's own block position, which is how
 * `blockSlotsOf` and the log screen look a row up, so a part with fewer blocks
 * than the full day needs nothing special). The host may be the rest day.
 */
export function buildSwappedCombinedSession(
  program: Program,
  settings: TrainingSettings,
  log: WorkoutLog,
  ticks: NoEquipmentTicks,
  hostDate: string,
  combine: Combine,
  skippedBlockKeys: ReadonlySet<OptionalBlockKey> = NO_SKIPPED_BLOCKS,
  injuries: readonly Injury[] = NO_INJURIES,
  injuryChoices: InjuryChoices = NO_INJURY_CHOICES,
  skippedBlockKeysOfAddedDate: ReadonlySet<OptionalBlockKey> = NO_SKIPPED_BLOCKS,
): SwappedCombinedSession {
  const locked = new Set<string>();
  const ticksOfHostDate = withHostDayTicksQualified(ticksForDate(ticks, hostDate), combine.hostDay);
  const addBackKeysOfHostDate = withHostDayTicksQualified(addBackKeysForDate(injuryChoices, hostDate), combine.hostDay);
  const halfSetsKeysOfHostDate = withHostDayTicksQualified(halfSetsKeysForDate(injuryChoices, hostDate), combine.hostDay);
  const recentlyClearedInjuries = recentlyClearedInjuriesOn(injuries, hostDate);

  /**
   * One day's plain session for `dateOfDay`, with its swaps applied and its locked keys collected.
   * `extraChoiceDate` (a finish's added date) is a second date whose log and ticks also decide the
   * swaps: sets logged there lock a choice first, then the host date's, then the ticks.
   */
  function swappedDay(dateOfDay: string, extraChoiceDate?: string): SessionView {
    // The flag comes from the HOST date, the date Ed trains, for both days: a missed day added to
    // today is trained with today's shoulder. The day's own date only sets its week, deload and blocks.
    // "Add it back" keys are stored under the host date too.
    const injuryContext = { program, settings, log, logDate: hostDate, sessionDate: dateOfDay };
    // A finish's added day also honours what was chosen on its own date ("Add it back", "Half sets
    // today", boxing skipped), merged with the host date's choices; see `keysOfFinishedDay`.
    const isFinishedDay = extraChoiceDate !== undefined;
    const addBackKeys = isFinishedDay
      ? keysOfFinishedDay(addBackKeysForDate(injuryChoices, extraChoiceDate), combine.addedDay, addBackKeysOfHostDate)
      : addBackKeysOfHostDate;
    const halfSetsKeys = isFinishedDay
      ? keysOfFinishedDay(halfSetsKeysForDate(injuryChoices, extraChoiceDate), combine.addedDay, halfSetsKeysOfHostDate)
      : halfSetsKeysOfHostDate;
    const flagged = applyInjuries(
      buildSession(program, settings, dateOfDay),
      injuryContext,
      activeAreasOn(injuries, hostDate),
      addBackKeys,
      true,
    );
    const unswapped = applyReturnToTraining(flagged, injuryContext, recentlyClearedInjuries, halfSetsKeys, true);
    const choices =
      extraChoiceDate === undefined
        ? noEquipmentChoices(unswapped, log, hostDate, ticksOfHostDate, true)
        : choicesOfFinishedDay(unswapped, log, extraChoiceDate, hostDate, ticksOfFinishedDay(ticks, extraChoiceDate, combine.addedDay, ticksOfHostDate));
    for (const key of choices.locked) locked.add(key);
    const swapped = applyNoEquipmentChoices(unswapped, choices.swapped, true);
    if (!isFinishedDay) return applySkippedBlocks(swapped, skippedBlockKeys, log, hostDate);

    // Block keys are "<day>:<position>", already day-qualified, so both dates' skips can simply be merged.
    const skippedKeysOfFinishedDay = new Set([...skippedBlockKeysOfAddedDate, ...skippedBlockKeys]);
    return applySkippedBlocks(swapped, skippedKeysOfFinishedDay, log, hostDate, extraChoiceDate);
  }

  const hostSession = swappedDay(hostDate);

  if (isFinishCombine(combine)) {
    const addedSession = swappedDay(combine.addedDate, combine.addedDate);
    if (addedSession.kind !== "training") throw new Error(`Day ${combine.addedDay} has no training session to finish`);

    const carriedPart = remainingPartOf(addedSession, log, combine.addedDate);
    const guardedHost = withoutBackExtensionsWhenLowerBackLoaded(hostSession, carriedPart, program);

    return { session: combineSessions(program, guardedHost, carriedPart, { finishOf: combine.addedDay }), locked };
  }

  const addedSession = swappedDay(combine.addedDate);

  return { session: combineSessions(program, hostSession, addedSession), locked };
}

/**
 * Injury keys ("Add it back", "Half sets today") for a finish's added day:
 * the keys chosen on the added date (plain keys made day-qualified, like
 * `ticksOfFinishedDay`) plus the host date's keys (already qualified). They
 * are a union: a key chosen on either date holds. There is no "undo" for
 * these choices on a date, so the two dates cannot disagree. Pure; used by
 * `buildSwappedCombinedSession` only.
 */
function keysOfFinishedDay(keysOfAddedDate: ReadonlySet<string>, addedDay: number, keysOfHostDate: ReadonlySet<string>): ReadonlySet<string> {
  const mergedKeys = new Set(withHostDayTicksQualified(keysOfAddedDate, addedDay));
  for (const key of keysOfHostDate) mergedKeys.add(key);
  return mergedKeys;
}

/**
 * The ticks a finish's added day reads: its own date's plain keys (ticked on
 * the single-day screen before midnight) made day-qualified, plus the host
 * date's keys (ticked on the combined screen). Pure; used by
 * `buildSwappedCombinedSession` only.
 */
function ticksOfFinishedDay(ticks: NoEquipmentTicks, addedDate: string, addedDay: number, ticksOfHostDate: ReadonlySet<string>): ReadonlySet<string> {
  const combinedTicks = new Set(withHostDayTicksQualified(ticksForDate(ticks, addedDate), addedDay));
  for (const key of ticksOfHostDate) combinedTicks.add(key);
  return combinedTicks;
}

/**
 * "No equipment" choices for the added day of a finish, whose sets may be on
 * two dates: the added date (before midnight) and the host date (since the
 * finish). Precedence, as `noEquipmentChoices` says for one date: sets logged
 * on the added date fix a choice first, then sets logged on the host date,
 * then a tick. Keys are day-qualified. `session` is the UNSWAPPED day.
 */
function choicesOfFinishedDay(session: SessionView, log: WorkoutLog, addedDate: string, hostDate: string, ticksOfDay: ReadonlySet<string>): NoEquipmentChoices {
  const onAddedDate = noEquipmentChoices(session, log, addedDate, ticksOfDay, true);
  const onHostDate = noEquipmentChoices(session, log, hostDate, ticksOfDay, true);

  const swapped = new Set<string>();
  for (const key of new Set([...onAddedDate.swapped, ...onHostDate.swapped])) {
    const decidingChoices = onAddedDate.locked.has(key) ? onAddedDate : onHostDate;
    if (decidingChoices.swapped.has(key)) swapped.add(key);
  }

  return { swapped, locked: new Set([...onAddedDate.locked, ...onHostDate.locked]) };
}

/** What a date shows: a normal session or, when two days were combined on it, the merged one. */
export interface SessionForDate {
  session: SessionView | CombinedSession;

  /** Item keys fixed by logged sets (day-qualified when `session` is combined). */
  locked: ReadonlySet<string>;
}

/**
 * Builds whatever session `date` shows: the combined session when a still
 * valid combine is stored for the date (`activeCombineOn`, which also skips
 * a lapsed one, hence the log and the device's `realToday`), else the normal
 * swapped session.
 *
 * `skippedBlocks` are all the stored skips; only the shown date's apply, and
 * a block with a set logged on that date is never skipped (logged sets win).
 *
 * Used by Today, the log screen and app.ts's wake-lock check, so all three
 * agree on which rows exist and which day each belongs to. A stale combine
 * (e.g. the start date moved) is ignored, never an error.
 */
export function buildSwappedSessionFor(
  program: Program,
  settings: TrainingSettings,
  log: WorkoutLog,
  ticks: NoEquipmentTicks,
  combines: CombinesByDate,
  date: string,
  realToday: string,
  skippedBlocks: SkippedBlocksByDate = new Map(),
  injuries: readonly Injury[] = NO_INJURIES,
  injuryChoices: InjuryChoices = NO_INJURY_CHOICES,
): SessionForDate {
  const skippedBlockKeys = skippedBlocks.get(date) ?? NO_SKIPPED_BLOCKS;

  const combine = activeCombineOn(program, settings.startDate, settings.breaks ?? [], date, combines, log, realToday);
  if (combine !== undefined) {
    // A finish also reads the skips stored under its added date (yesterday's boxing choice).
    const skippedBlockKeysOfAddedDate = isFinishCombine(combine) ? skippedBlocks.get(combine.addedDate) ?? NO_SKIPPED_BLOCKS : NO_SKIPPED_BLOCKS;
    return buildSwappedCombinedSession(program, settings, log, ticks, date, combine, skippedBlockKeys, injuries, injuryChoices, skippedBlockKeysOfAddedDate);
  }

  return buildSwappedSession(program, settings, log, ticks, date, skippedBlockKeys, injuries, injuryChoices);
}

/**
 * What is left of YESTERDAY's own program day, for the "Finish Day N today"
 * offer. Builds yesterday's plain single-day session with
 * `buildSwappedSession` (never the combined one, so a yesterday that hosted a
 * combine counts only its own day's items: PLAN.md rule 7; sets logged in a
 * combined session carry their own `day`, which `setsLeft` matches) and
 * counts it with `setsLeft`. Yesterday's skipped optional blocks come from
 * `skippedBlocks` under yesterday's date, its ticks from `ticks` under the
 * same date (`buildSwappedSession` reads them). Returns undefined when
 * yesterday is not a training session or the session cannot be built.
 *
 * `itemsWithSetsLeft` (the "N exercises left") is then replaced by the number
 * of rows the finish ACTUALLY brings: `setsLeft` counts a started optional
 * item (side plank 1 of 2), but the merge (`combineSessions`) drops optional
 * core/finisher items for time. So the would-be finish is built the way Today
 * will build it (`buildSwappedCombinedSession` with the prospective combine,
 * today as host) and its rows of the added day are counted
 * (`rowsBroughtByFinish`). If that session cannot be built, `setsLeft`'s
 * count stands.
 *
 *   today ─▶ yesterday ─▶ buildSwappedSession ─▶ setsLeft ─▶ (rows of the would-be finish) ─▶ combineOffersFor(.., yesterdayRemainder)
 */
export function yesterdayRemainderFor(
  program: Program,
  settings: TrainingSettings,
  log: WorkoutLog,
  ticks: NoEquipmentTicks,
  skippedBlocks: SkippedBlocksByDate,
  injuries: readonly Injury[],
  injuryChoices: InjuryChoices,
  today: string,
): SessionRemainder | undefined {
  const yesterday = addDaysToDate(today, -1);

  try {
    const { session } = buildSwappedSession(program, settings, log, ticks, yesterday, skippedBlocks.get(yesterday) ?? NO_SKIPPED_BLOCKS, injuries, injuryChoices);
    if (session.kind !== "training") return undefined;

    const remainder = setsLeft(session, log, yesterday);
    if (remainder.loggedSetCount === 0 || remainder.itemsWithSetsLeft === 0) return remainder;

    const rowsLeft = rowsBroughtByFinish(program, settings, log, ticks, skippedBlocks, injuries, injuryChoices, today, session.dayNumber, yesterday);
    return rowsLeft === undefined ? remainder : { ...remainder, itemsWithSetsLeft: rowsLeft };
  } catch {
    // A program gap on yesterday: nothing to finish.
    return undefined;
  }
}

/**
 * How many rows a finish of `addedDay` (done on `addedDate`) would bring to
 * `today`: builds the finish session with the prospective combine and counts
 * the added day's rows that are neither in a skipped block nor left out by an
 * injury. Undefined when today is not an active program day or the session
 * cannot be built (the caller keeps `setsLeft`'s count). Used by
 * `yesterdayRemainderFor` only, so the offer's number matches what Today shows.
 */
function rowsBroughtByFinish(
  program: Program,
  settings: TrainingSettings,
  log: WorkoutLog,
  ticks: NoEquipmentTicks,
  skippedBlocks: SkippedBlocksByDate,
  injuries: readonly Injury[],
  injuryChoices: InjuryChoices,
  today: string,
  addedDay: number,
  addedDate: string,
): number | undefined {
  const todayStatus = programStatus(settings.startDate, program.lengthWeeks, today, settings.breaks ?? []);
  if (todayStatus.kind !== "active") return undefined;

  try {
    const prospectiveFinish: Combine = { hostDay: todayStatus.dayNumber, addedDay, addedDate, finish: true };
    const { session } = buildSwappedCombinedSession(
      program,
      settings,
      log,
      ticks,
      today,
      prospectiveFinish,
      skippedBlocks.get(today) ?? NO_SKIPPED_BLOCKS,
      injuries,
      injuryChoices,
      skippedBlocks.get(addedDate) ?? NO_SKIPPED_BLOCKS,
    );

    let rowCount = 0;
    for (const { source, block } of blockSlotsOf(session)) {
      if (source.day !== addedDay || block.skipped) continue;
      rowCount += block.items.filter((item) => item.leftOut === undefined).length;
    }

    return rowCount;
  } catch {
    return undefined;
  }
}
