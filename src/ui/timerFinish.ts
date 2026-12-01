import type { TimerStatus, TimerUpdate } from "../timer/engine";

/**
 * Tells whether `update` is the one that moved the timer into `finished`.
 *
 * Used by the timer overlay (timerView.ts `applyUpdate`) to decide when to
 * start the optional auto-close countdown (`closeAfterFinishMs`, used by the
 * rest timer). It must be true exactly once per timer: on the update that
 * finishes it, whether that came from a normal tick, a Skip on the last
 * segment, or a catch-up tick after the phone slept. Later updates (the
 * 250ms refresh keeps ticking a finished timer) return false, so the
 * countdown is never scheduled twice.
 *
 *   previous status     update's new status    result
 *   ready/running/paused ──▶ finished           true
 *   finished             ──▶ finished           false
 *   anything             ──▶ not finished       false
 */
export function justFinished(previousStatus: TimerStatus, update: TimerUpdate): boolean {
  return previousStatus !== "finished" && update.state.status === "finished";
}
