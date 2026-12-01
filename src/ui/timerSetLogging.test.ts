import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseProgram } from "../program/parse";
import { buildSession, type BlockView, type ItemView } from "../program/schedule";
import type { TrainingSettings } from "../settings/model";
import type { WorkoutLog } from "../log/model";
import { logSet, setsForItem, skipSet } from "../log/operations";
import { buildRepsAction, buildRoundAction, type RoundInput, type TimerSetLoggingSource } from "./timerSetLogging";

const program = parseProgram(JSON.parse(readFileSync("public/program.json", "utf-8"))).program;
const settings: TrainingSettings = { startDate: "2026-11-02", maxReps: { pull_up: 12, dip: 15 }, maxSavedOn: {}, maxHistory: {} };

/** The EMOM pull-up item and its block on a date, as Today sees them. */
function pullUpEmom(date: string, overrides: Partial<TrainingSettings> = {}): { item: ItemView; block: BlockView; blockPosition: number } {
  const session = buildSession(program, { ...settings, ...overrides }, date);
  if (session.kind !== "training") throw new Error(`expected training on ${date}`);
  for (const block of session.blocks) {
    const item = block.items.find((candidate) => candidate.exercise.id === "pull_up" && candidate.format === "emom");
    if (item) return { item, block, blockPosition: block.position };
  }
  throw new Error(`no pull-up EMOM on ${date}`);
}

/**
 * A fake of app.ts's log source: holds one log, applies each change to it
 * the way the real change path does, and counts the saves.
 */
function fakeSource(initialLog: WorkoutLog, canLog = true, saveError: string | null = null): TimerSetLoggingSource & { saves: number; refreshes: number; log: WorkoutLog } {
  const source = {
    log: initialLog,
    saves: 0,
    refreshes: 0,
    canLog,
    refresh() {
      source.refreshes += 1;
    },
    currentLog() {
      return source.log;
    },
    changeLog(operation: (freshLog: WorkoutLog) => WorkoutLog) {
      source.log = operation(source.log);
      source.saves += 1;
      return { log: source.log, error: saveError };
    },
  };
  return source;
}

const DATE = "2026-11-02";
const BASE_CONTEXT = { programWeek: 1, day: 1 };

describe("buildRoundAction", () => {
  it("offers 'Log set N' for each open minute and saves the set on tap", () => {
    const { item, block, blockPosition } = pullUpEmom(DATE);
    const source = fakeSource({ sessions: {} });
    const action = buildRoundAction({ program, item, block, date: DATE, blockPosition, dayNumber: 1, isCombined: false, sessionContext: BASE_CONTEXT, source });

    expect(action.describe(1)).toEqual({ label: "Log set 1", disabled: false });

    action.onTap(1);

    expect(source.saves).toBe(1);
    const saved = setsForItem(source.log, DATE, blockPosition, "pull_up", 1);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.setNumber).toBe(1);
    // Pre-filled from the plan's target: 4 reps on week 1, the same as the log screen would start at.
    expect(saved[0]?.reps).toBe(4);
  });

  it("shows a logged minute as done and does not save it twice", () => {
    const { item, block, blockPosition } = pullUpEmom(DATE);
    const source = fakeSource({ sessions: {} });
    const action = buildRoundAction({ program, item, block, date: DATE, blockPosition, dayNumber: 1, isCombined: false, sessionContext: BASE_CONTEXT, source });

    action.onTap(2);
    action.onTap(2);

    // Still enabled, so focus stays on it, but a second tap saves nothing.
    expect(action.describe(2)).toEqual({ label: "Logged set 2", disabled: false });
    expect(source.saves).toBe(1);
  });

  it("does not log a minute past the item's sets", () => {
    const { item, block, blockPosition } = pullUpEmom(DATE);
    const source = fakeSource({ sessions: {} });
    const action = buildRoundAction({ program, item, block, date: DATE, blockPosition, dayNumber: 1, isCombined: false, sessionContext: BASE_CONTEXT, source });

    expect(action.describe(99)).toEqual({ label: "No set for this round", disabled: true });
    action.onTap(99);
    expect(source.saves).toBe(0);
  });

  it("returns the save error so the timer can say the set was not saved", () => {
    const { item, block, blockPosition } = pullUpEmom(DATE);
    const source = fakeSource({ sessions: {} }, true, "Storage is full");
    const action = buildRoundAction({ program, item, block, date: DATE, blockPosition, dayNumber: 1, isCombined: false, sessionContext: BASE_CONTEXT, source });

    expect(action.onTap(1)).toBe("Storage is full");
    expect(action.onTap(2)).toBe("Storage is full");
    expect(action.onTap(99)).toBeNull();
  });

  it("is disabled on a future preview", () => {
    const { item, block, blockPosition } = pullUpEmom(DATE);
    const source = fakeSource({ sessions: {} }, false);
    const action = buildRoundAction({ program, item, block, date: DATE, blockPosition, dayNumber: 1, isCombined: false, sessionContext: BASE_CONTEXT, source });

    expect(action.describe(1)).toEqual({ label: "Can't log here", disabled: true });
    action.onTap(1);
    expect(source.saves).toBe(0);
  });

  it("saves under the combined host day and names the set's own day", () => {
    const { item, block, blockPosition } = pullUpEmom(DATE);
    const source = fakeSource({ sessions: {} });
    const action = buildRoundAction({
      program, item, block, date: DATE, blockPosition, dayNumber: 2, isCombined: true,
      sessionContext: { programWeek: 1, day: 1 }, source,
    });

    action.onTap(3);

    const savedSession = source.log.sessions[DATE];
    expect(savedSession?.day).toBe(1);
    expect(savedSession?.sets[0]?.day).toBe(2);
  });

  it("is consistent with the log screen's logSet shape: the set appears under the same exercise and block", () => {
    const { item, block, blockPosition } = pullUpEmom(DATE);
    const source = fakeSource(logSet({ sessions: {} }, DATE, { exerciseId: "pull_up", blockPosition, setNumber: 1, reps: 4, loggedAt: new Date() }, BASE_CONTEXT));
    const action = buildRoundAction({ program, item, block, date: DATE, blockPosition, dayNumber: 1, isCombined: false, sessionContext: BASE_CONTEXT, source });

    // Minute 1 was logged on the log screen; the timer sees that and offers minute 2.
    expect(action.describe(1)).toEqual({ label: "Logged set 1", disabled: false });
    expect(action.describe(2)).toEqual({ label: "Log set 2", disabled: false });
  });
});

/** The RoundInput for the week 1 pull-up EMOM, with overrides for the combined-day and source cases. */
function repsInput(source: TimerSetLoggingSource, overrides: Partial<RoundInput> = {}, settingsOverrides: Partial<TrainingSettings> = {}): RoundInput {
  const { item, block, blockPosition } = pullUpEmom(DATE, settingsOverrides);
  return { program, item, block, date: DATE, blockPosition, dayNumber: 1, isCombined: false, sessionContext: BASE_CONTEXT, source, ...overrides };
}

describe("buildRepsAction", () => {
  it("is undefined for an item that does not track reps", () => {
    const session = buildSession(program, settings, DATE);
    if (session.kind !== "training") throw new Error("expected training");
    const allItems = session.blocks.flatMap((block) => block.items.map((item) => ({ item, block })));
    const timedOrInterval = allItems.find(({ item }) => item.durationSec !== undefined || item.format === "interval");
    if (!timedOrInterval) throw new Error("no non-reps item on the fixture day");

    const source = fakeSource({ sessions: {} });
    const input = repsInput(source, { item: timedOrInterval.item, block: timedOrInterval.block, blockPosition: timedOrInterval.block.position });

    expect(buildRepsAction(input)).toBeUndefined();
  });

  it("shows the pre-fill for an open minute", () => {
    const action = buildRepsAction(repsInput(fakeSource({ sessions: {} })));

    expect(action?.describeMinute(1)).toEqual({ round: 1, status: "open", reps: 4 });
  });

  it("saves the reps it is given, not the pre-fill", () => {
    const source = fakeSource({ sessions: {} });
    const input = repsInput(source);
    const action = buildRepsAction(input);

    expect(action?.saveReps(1, 6)).toBeNull();

    const saved = setsForItem(source.log, DATE, input.blockPosition, "pull_up", 1);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.reps).toBe(6);
    expect(action?.describeMinute(1)).toEqual({ round: 1, status: "logged", reps: 6 });
  });

  it("pre-fills the next minute with the reps just logged", () => {
    const action = buildRepsAction(repsInput(fakeSource({ sessions: {} })));

    action?.saveReps(1, 7);

    expect(action?.describeMinute(2)).toEqual({ round: 2, status: "open", reps: 7 });
  });

  it("edits a logged minute in place: one set, new reps, same loggedAt", () => {
    const source = fakeSource({ sessions: {} });
    const input = repsInput(source);
    const action = buildRepsAction(input);

    action?.saveReps(1, 5);
    const loggedAtBefore = setsForItem(source.log, DATE, input.blockPosition, "pull_up", 1)[0]?.loggedAt;
    action?.saveReps(1, 3);

    const saved = setsForItem(source.log, DATE, input.blockPosition, "pull_up", 1);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.reps).toBe(3);
    expect(saved[0]?.loggedAt).toBe(loggedAtBefore);
    expect(source.saves).toBe(2);
  });

  it("shows a skipped minute as skipped, and saving it clears the skip", () => {
    const base = pullUpEmom(DATE);
    const skippedLog = skipSet(
      { sessions: {} }, DATE,
      { exerciseId: "pull_up", blockPosition: base.blockPosition, setNumber: 2 },
      BASE_CONTEXT,
    );
    const source = fakeSource(skippedLog);
    const action = buildRepsAction(repsInput(source));

    expect(action?.describeMinute(2).status).toBe("skipped");

    action?.saveReps(2, 4);

    expect(action?.describeMinute(2)).toEqual({ round: 2, status: "logged", reps: 4 });
    expect(source.log.sessions[DATE]?.skippedSets ?? []).toHaveLength(0);
  });

  it("blocks every minute on a future preview and saves nothing", () => {
    const source = fakeSource({ sessions: {} }, false);
    const action = buildRepsAction(repsInput(source));

    expect(action?.describeMinute(1)).toMatchObject({ status: "blocked", blockedReason: "Can't log here" });
    expect(action?.saveReps(1, 5)).toBeNull();
    expect(source.saves).toBe(0);
  });

  it("blocks a minute past the item's sets and saves nothing", () => {
    const source = fakeSource({ sessions: {} });
    const action = buildRepsAction(repsInput(source));

    expect(action?.describeMinute(99)).toMatchObject({ status: "blocked", blockedReason: "No set for this round" });
    expect(action?.saveReps(99, 5)).toBeNull();
    expect(source.saves).toBe(0);
  });

  it("blocks a minute whose target needs a max the app does not have", () => {
    const source = fakeSource({ sessions: {} });
    const action = buildRepsAction(repsInput(source, {}, { maxReps: {} }));

    expect(action?.describeMinute(1)).toMatchObject({ status: "blocked", blockedReason: "Set your max to log", reps: undefined });
    expect(action?.saveReps(1, 5)).toBeNull();
    expect(source.saves).toBe(0);
  });

  it("saves nothing for reps that are not whole numbers of at least zero", () => {
    const source = fakeSource({ sessions: {} });
    const action = buildRepsAction(repsInput(source));

    for (const invalidReps of [-1, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(action?.saveReps(1, invalidReps)).toBeNull();
    }
    expect(source.saves).toBe(0);

    // Zero is a real answer (a minute where Ed got none).
    action?.saveReps(1, 0);
    expect(source.saves).toBe(1);
  });

  it("totals the reps logged for the item", () => {
    const action = buildRepsAction(repsInput(fakeSource({ sessions: {} })));

    expect(action?.loggedTotal()).toBe(0);

    action?.saveReps(1, 5);
    action?.saveReps(2, 5);
    action?.saveReps(3, 4);
    action?.saveReps(2, 6);

    expect(action?.loggedTotal()).toBe(15);
  });

  it("saves and edits under the row's own day on a combined date", () => {
    const source = fakeSource({ sessions: {} });
    const input = repsInput(source, { dayNumber: 2, isCombined: true, sessionContext: { programWeek: 1, day: 1 } });
    const action = buildRepsAction(input);

    action?.saveReps(3, 5);
    // A set of the same exercise and block on the host day must stay untouched by the edit.
    const withHostDaySet = logSet(
      source.log, DATE,
      { exerciseId: "pull_up", blockPosition: input.blockPosition, setNumber: 3, day: 1, reps: 9, loggedAt: new Date() },
      { programWeek: 1, day: 1 },
    );
    source.log = withHostDaySet;
    action?.saveReps(3, 2);

    const sets = source.log.sessions[DATE]?.sets ?? [];
    expect(sets).toHaveLength(2);
    expect(sets.find((set) => set.day === 2)?.reps).toBe(2);
    expect(sets.find((set) => set.day === 1)?.reps).toBe(9);
  });

  it("returns the save error for a new set and for an edit", () => {
    const source = fakeSource({ sessions: {} }, true, "Storage is full");
    const action = buildRepsAction(repsInput(source));

    expect(action?.saveReps(1, 5)).toBe("Storage is full");
    expect(action?.saveReps(1, 6)).toBe("Storage is full");
  });
});
