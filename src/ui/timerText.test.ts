import { describe, expect, it } from "vitest";
import { isLoggedAndUnchanged, minuteChipAccessibleName, minuteChipClassName, minuteChipText, phaseWordFor, repsLogButtonState, roundCounterText, skipButtonAccessibleName, logRowMinuteFor, skipButtonText, skipIsTucked, revealedSkipText } from "./timerText";
import type { SegmentPhase, TimerSegment, TimerStatus } from "../timer/engine";
import type { MinuteRepsState } from "./timerSetLogging";

describe("timer overlay text", () => {
  it("names the gear-up phase GEAR UP, and finished is always DONE", () => {
    expect(phaseWordFor("gearUp", false)).toBe("GEAR UP");
    expect(phaseWordFor("work", false)).toBe("WORK");
    expect(phaseWordFor("rest", false)).toBe("REST");
    expect(phaseWordFor("minute", false)).toBe("");
    expect(phaseWordFor("gearUp", true)).toBe("DONE");
  });

  it("does not count the gear-up as a round", () => {
    expect(roundCounterText("gearUp", 1, 5)).toBe("Round 1 starts after the countdown");
    expect(roundCounterText("work", 1, 5)).toBe("Round 1 of 5");
  });

  it("the Skip button reads Ready during the gear-up and goes back to Skip", () => {
    expect(skipButtonText("gearUp", "running")).toBe("Ready ›");
    expect(skipButtonAccessibleName("gearUp", "running")).toBe("Ready, start round 1");
    expect(skipButtonText("rest", "running")).toBe("Skip ›");
    expect(skipButtonAccessibleName("rest", "running")).toBeUndefined();
  });

  it("before Start and while paused the gear-up Skip button is still the plain Skip", () => {
    for (const status of ["ready", "paused"] as const) {
      expect(skipButtonText("gearUp", status)).toBe("Skip ›");
      expect(skipButtonAccessibleName("gearUp", status)).toBeUndefined();
    }
  });
});

describe("EMOM reps Log button", () => {
  const open = { round: 2, status: "open", reps: 5 } as const;

  it("reads Log N reps for an open or skipped minute, singular for one", () => {
    expect(repsLogButtonState(open, 5)).toEqual({ label: "Log 5 reps", disabled: false, isAlreadyLogged: false });
    expect(repsLogButtonState({ ...open, status: "skipped" }, 1)).toEqual({ label: "Log 1 rep", disabled: false, isAlreadyLogged: false });
    expect(repsLogButtonState(open, 0)).toEqual({ label: "Log 0 reps", disabled: false, isAlreadyLogged: false });
  });

  it("reads Logged when a logged minute matches the stepper, and Update when it differs", () => {
    const logged = { round: 2, status: "logged", reps: 5 } as const;
    expect(repsLogButtonState(logged, 5)).toEqual({ label: "Logged ✓ 5 reps", disabled: false, isAlreadyLogged: true });
    expect(repsLogButtonState(logged, 4)).toEqual({ label: "Update to 4 reps", disabled: false, isAlreadyLogged: false });
    expect(repsLogButtonState(logged, 1)).toEqual({ label: "Update to 1 rep", disabled: false, isAlreadyLogged: false });
  });

  it("a minute logged without reps reads Logged ✓ no reps, never Update to 0 reps, until the stepper moves", () => {
    const loggedWithoutReps: MinuteRepsState = { round: 2, status: "logged", reps: undefined };
    expect(repsLogButtonState(loggedWithoutReps, 0)).toEqual({ label: "Logged ✓ no reps", disabled: false, isAlreadyLogged: true });
    expect(repsLogButtonState(loggedWithoutReps, 3)).toEqual({ label: "Update to 3 reps", disabled: false, isAlreadyLogged: false });
    expect(isLoggedAndUnchanged(loggedWithoutReps, 0)).toBe(true);
    expect(isLoggedAndUnchanged(loggedWithoutReps, 1)).toBe(false);
    expect(isLoggedAndUnchanged({ round: 2, status: "open", reps: 0 }, 0)).toBe(false);
  });

  it("shows the reason and is disabled when the minute is blocked", () => {
    const blocked = { round: 10, status: "blocked", reps: undefined, blockedReason: "No set for this round" } as const;
    expect(repsLogButtonState(blocked, 0)).toEqual({ label: "No set for this round", disabled: true, isAlreadyLogged: false });
  });
});

describe("minute chips", () => {
  const logged: MinuteRepsState = { round: 3, status: "logged", reps: 5 };
  const open: MinuteRepsState = { round: 4, status: "open", reps: 5 };
  const skipped: MinuteRepsState = { round: 5, status: "skipped", reps: 5 };
  const blocked: MinuteRepsState = { round: 9, status: "blocked", reps: 5, blockedReason: "Only 6 sets" };

  it("shows reps, a dot for open or blocked, and skip for a skipped minute", () => {
    expect(minuteChipText(logged)).toBe("5");
    expect(minuteChipText({ round: 1, status: "logged", reps: 0 })).toBe("0");
    expect(minuteChipText(open)).toBe("·");
    expect(minuteChipText(blocked)).toBe("·");
    expect(minuteChipText(skipped)).toBe("skip");
  });

  it("names each chip by minute and state", () => {
    expect(minuteChipAccessibleName(logged)).toBe("Minute 3, 5 reps");
    expect(minuteChipAccessibleName({ round: 2, status: "logged", reps: 1 })).toBe("Minute 2, 1 rep");
    expect(minuteChipAccessibleName(open)).toBe("Minute 4, not logged");
    expect(minuteChipAccessibleName(skipped)).toBe("Minute 5, skipped");
    expect(minuteChipAccessibleName(blocked)).toBe("Minute 9, not available");
  });

  it("adds selected and clock-minute classes only when they apply", () => {
    expect(minuteChipClassName(open, false, false)).toBe("timer-chip timer-chip-open");
    expect(minuteChipClassName(skipped, true, false)).toBe("timer-chip timer-chip-skipped timer-chip-selected");
    expect(minuteChipClassName(logged, false, true)).toBe("timer-chip timer-chip-logged timer-chip-clock");
    expect(minuteChipClassName(blocked, true, true)).toBe("timer-chip timer-chip-blocked timer-chip-selected timer-chip-clock");
  });
});

describe("a set logged without reps on a chip", () => {
  const loggedWithoutReps: MinuteRepsState = { round: 3, status: "logged", reps: undefined };

  it("shows a dash and is named logged", () => {
    expect(minuteChipText(loggedWithoutReps)).toBe("—");
    expect(minuteChipAccessibleName(loggedWithoutReps)).toBe("Minute 3, logged");
  });
});

describe("logRowMinuteFor", () => {
  it("follows the clock when there is no hold", () => {
    expect(logRowMinuteFor(4, undefined)).toBe(4);
  });

  it("stays on a minute held by a chip tap", () => {
    expect(logRowMinuteFor(4, { minute: 3, reason: "chip" })).toBe(3);
  });

  it("keeps a held minute after the clock has moved on, so an unsaved edit survives the beep", () => {
    expect(logRowMinuteFor(5, { minute: 4, reason: "edit" })).toBe(4);
    expect(logRowMinuteFor(9, { minute: 3, reason: "chip" })).toBe(3);
  });
});

describe("tucked skip", () => {
  const phases: SegmentPhase[] = ["minute", "gearUp", "work", "rest"];
  const statuses: TimerStatus[] = ["ready", "running", "paused", "finished"];

  it("is tucked for every phase and status except a running gear-up", () => {
    for (const phase of phases) {
      for (const status of statuses) {
        const expectedTucked = !(phase === "gearUp" && status === "running");
        expect(skipIsTucked(phase, status), `${phase} ${status}`).toBe(expectedTucked);
      }
    }
  });

  /** Builds a minimal 30 s segment of the given phase in round `round` of 5, for the label tests below. */
  function segmentOf(phase: SegmentPhase, round = 3): TimerSegment {
    return { phase, durationSec: 30, round, totalRounds: 5, label: "x" };
  }

  it("names the next minute on an EMOM minute", () => {
    expect(revealedSkipText(segmentOf("minute", 3), false, false)).toBe("Skip to minute 4 ›");
  });

  it("says Skip work / Skip rest on interval timers", () => {
    expect(revealedSkipText(segmentOf("work"), false, false)).toBe("Skip work ›");
    expect(revealedSkipText(segmentOf("rest"), false, false)).toBe("Skip rest ›");
  });

  it("says Finish on the last segment, whatever its phase", () => {
    for (const phase of ["minute", "work", "rest"] as const) {
      expect(revealedSkipText(segmentOf(phase), true, false)).toBe("Finish ›");
    }
  });

  it("says Skip gear-up on a paused gear-up", () => {
    expect(revealedSkipText(segmentOf("gearUp", 1), false, false)).toBe("Skip gear-up ›");
  });

  it("says End rest on a lone rest timer, ahead of Finish", () => {
    expect(revealedSkipText(segmentOf("rest", 1), true, true)).toBe("End rest ›");
  });
});
