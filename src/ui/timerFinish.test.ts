import { describe, expect, it } from "vitest";
import {
  createTimerPlan, createTimerState, pauseTimer, skipSegment, startTimer, tickTimer,
  type TimerSegment, type TimerState,
} from "../timer/engine";
import { justFinished } from "./timerFinish";

/** A segment with defaults; tests override what they care about. */
function segment(overrides: Partial<TimerSegment> = {}): TimerSegment {
  return { phase: "rest", durationSec: 10, round: 1, totalRounds: 1, label: "Rest", ...overrides };
}

/** A running state for a plan made of the given segments, started at T0. */
function runningState(segments: TimerSegment[]): TimerState {
  return startTimer(createTimerState(createTimerPlan("Test", segments)), T0).state;
}

const T0 = 1_000_000;

describe("justFinished", () => {
  it("is true for the tick that reaches the end of the last segment", () => {
    const running = runningState([segment()]);

    expect(justFinished(running.status, tickTimer(running, T0 + 10_000))).toBe(true);
  });

  it("is false for a tick that is still inside the segment", () => {
    const running = runningState([segment()]);

    expect(justFinished(running.status, tickTimer(running, T0 + 5_000))).toBe(false);
  });

  it("is true when Skip finishes a one-segment plan", () => {
    const running = runningState([segment()]);

    expect(justFinished(running.status, skipSegment(running, T0 + 2_000))).toBe(true);
  });

  it("is true when a caught-up batch of several events ends in finished", () => {
    const running = runningState([segment(), segment({ round: 2 }), segment({ round: 3 })]);

    const caughtUp = tickTimer(running, T0 + 3 * 60_000);

    expect(caughtUp.events.length).toBeGreaterThan(1);
    expect(justFinished(running.status, caughtUp)).toBe(true);
  });

  it("is false for a pause", () => {
    const running = runningState([segment()]);

    expect(justFinished(running.status, pauseTimer(running, T0 + 3_000))).toBe(false);
  });

  it("is false for an update while the timer is already finished", () => {
    const running = runningState([segment()]);
    const finished = tickTimer(running, T0 + 10_000).state;

    expect(finished.status).toBe("finished");
    expect(justFinished(finished.status, tickTimer(finished, T0 + 11_000))).toBe(false);
  });
});
