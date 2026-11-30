import { describe, expect, it } from "vitest";
import { phaseWordFor, repsLogButtonState, roundCounterText, skipButtonAccessibleName, skipButtonText } from "./timerText";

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
    expect(repsLogButtonState(open, 5)).toEqual({ label: "Log 5 reps", disabled: false });
    expect(repsLogButtonState({ ...open, status: "skipped" }, 1)).toEqual({ label: "Log 1 rep", disabled: false });
    expect(repsLogButtonState(open, 0)).toEqual({ label: "Log 0 reps", disabled: false });
  });

  it("reads Logged when a logged minute matches the stepper, and Update when it differs", () => {
    const logged = { round: 2, status: "logged", reps: 5 } as const;
    expect(repsLogButtonState(logged, 5)).toEqual({ label: "Logged ✓ 5 reps", disabled: false });
    expect(repsLogButtonState(logged, 4)).toEqual({ label: "Update to 4 reps", disabled: false });
    expect(repsLogButtonState(logged, 1)).toEqual({ label: "Update to 1 rep", disabled: false });
  });

  it("shows the reason and is disabled when the minute is blocked", () => {
    const blocked = { round: 10, status: "blocked", reps: undefined, blockedReason: "No set for this round" } as const;
    expect(repsLogButtonState(blocked, 0)).toEqual({ label: "No set for this round", disabled: true });
  });
});
