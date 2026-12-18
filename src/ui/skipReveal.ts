/**
 * The state machine behind the timer overlay's "More ⋯" reveal row, kept free
 * of the DOM so it can be unit tested with plain numbers. timerView.ts holds
 * one `SkipReveal` value, replaces it with the result of these functions, and
 * draws the row from it.
 *
 *                 openReveal(now, index)
 *   ┌────────┐ ─────────────────────────▶ ┌──────────────────────────┐
 *   │ closed │                            │ open (openedAt, segment) │
 *   └────────┘ ◀───────────────────────── └──────────────────────────┘
 *     closeReveal(), or revealAfterTick when open ≥ 5 s
 *     or the clock has moved to another segment
 *
 * While open, the revealed Skip ignores taps for its first 300 ms
 * (`canSkipFromReveal`), in case the row opens under a thumb heading for Log.
 */

/** How long the revealed row stays open before it closes by itself. */
export const REVEAL_OPEN_MS = 5000;

/** How long after opening the revealed Skip ignores taps (a guard against a stray thumb). */
export const REVEAL_TAP_GUARD_MS = 300;

/** Internal state of the reveal row: closed, or open since a moment, in a given segment. */
export type SkipReveal =
  | { isOpen: false }
  | { isOpen: true; openedAtMs: number; segmentIndex: number };

/** The reveal row hidden (More ⋯ showing); the starting state, and where every close lands. */
export function closedReveal(): SkipReveal {
  return { isOpen: false };
}

/** The reveal row opened at `nowMs` while the clock is in segment `segmentIndex`; called when More ⋯ is tapped. */
export function openReveal(nowMs: number, segmentIndex: number): SkipReveal {
  return { isOpen: true, openedAtMs: nowMs, segmentIndex };
}

/** The reveal row closed; called on ✕, on Less ⋯, and after a skip. */
export function closeReveal(): SkipReveal {
  return closedReveal();
}

/**
 * Applies the passage of time and the clock's position: closes an open row
 * after REVEAL_OPEN_MS, or as soon as the clock is in a different segment
 * than the one it was opened in. timerView.ts calls it on every render tick;
 * it returns the same object when nothing changes so callers can compare.
 */
export function revealAfterTick(reveal: SkipReveal, nowMs: number, segmentIndex: number): SkipReveal {
  if (!reveal.isOpen) return reveal;

  const hasTimedOut = nowMs - reveal.openedAtMs >= REVEAL_OPEN_MS;
  const segmentChanged = segmentIndex !== reveal.segmentIndex;

  return hasTimedOut || segmentChanged ? closedReveal() : reveal;
}

/** True only when the row is open and the 300 ms tap guard has passed; the revealed Skip's click handler checks it. */
export function canSkipFromReveal(reveal: SkipReveal, nowMs: number): boolean {
  return reveal.isOpen && nowMs - reveal.openedAtMs >= REVEAL_TAP_GUARD_MS;
}
