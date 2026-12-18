import { describe, expect, it } from "vitest";
import {
  REVEAL_OPEN_MS,
  REVEAL_TAP_GUARD_MS,
  canSkipFromReveal,
  closeReveal,
  closedReveal,
  openReveal,
  revealAfterTick,
} from "./skipReveal";

describe("skip reveal state machine", () => {
  it("opens with the time and segment it was opened in", () => {
    expect(openReveal(1000, 2)).toEqual({ isOpen: true, openedAtMs: 1000, segmentIndex: 2 });
  });

  it("ignores taps for the first 300 ms, then allows them", () => {
    const reveal = openReveal(1000, 0);
    expect(REVEAL_TAP_GUARD_MS).toBe(300);
    expect(canSkipFromReveal(reveal, 1000)).toBe(false);
    expect(canSkipFromReveal(reveal, 1299)).toBe(false);
    expect(canSkipFromReveal(reveal, 1300)).toBe(true);
  });

  it("never allows a skip while closed", () => {
    expect(canSkipFromReveal(closedReveal(), 99999)).toBe(false);
  });

  it("closes itself after 5 s, not before", () => {
    const reveal = openReveal(1000, 0);
    expect(REVEAL_OPEN_MS).toBe(5000);
    expect(revealAfterTick(reveal, 1000 + 4999, 0)).toBe(reveal);
    expect(revealAfterTick(reveal, 1000 + 5000, 0)).toEqual(closedReveal());
  });

  it("closes when the clock moves to another segment", () => {
    expect(revealAfterTick(openReveal(1000, 3), 1100, 4)).toEqual(closedReveal());
  });

  it("stays closed when ticked while closed", () => {
    const closed = closedReveal();
    expect(revealAfterTick(closed, 99999, 7)).toBe(closed);
  });

  it("closeReveal returns the closed state", () => {
    expect(closeReveal()).toEqual({ isOpen: false });
  });
});
