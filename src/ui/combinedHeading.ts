import type { CombinedSession } from "../program/combine";
import type { Program } from "../program/model";

/**
 * The two pieces of wording at the top of a combined session on Today: the
 * days part of the kicker line and the big title (the focus).
 *
 *   normal combine   days "Day 1 + Day 2"            title "Upper: pull + Lower: knee"
 *   finish           days "Day 2 + rest of Day 1"    title "Lower: knee + rest of Upper: pull"
 *   finish, rest day days "Rest of Day 6"            title "Rest of Lower: ankle"
 *
 * A finish (`session.finishOf` set, see `combineSessions`) names the host
 * day first, then the part still to do of the day that was left unfinished.
 * The host is the rest day when `program.days` has no entry for it.
 */
export interface CombinedHeading {
  daysText: string;
  focusText: string;
}

/**
 * Builds the wording for `session`. Pure; the program is only read for the
 * days' focus names (a finish's host and carried focus are not kept
 * separately on the session) and to tell a rest-day host from a training one.
 * Called by `renderCombinedDay` in today.ts, which puts `daysText` in the
 * kicker (`formatCombinedSessionKicker`) and `focusText` in the title.
 */
export function combinedHeadingOf(program: Program, session: CombinedSession): CombinedHeading {
  const { finishOf } = session;

  if (finishOf === undefined) {
    return { daysText: session.days.map((day) => `Day ${day}`).join(" + "), focusText: session.focus };
  }

  const hostDay = session.days.find((day) => day !== finishOf);
  const hostFocus = hostDay === undefined ? undefined : program.days[hostDay]?.focus;
  const carriedFocus = program.days[finishOf]?.focus ?? `Day ${finishOf}`;

  // A rest-day host has no training of its own: only the carried day's leftovers are shown.
  if (hostDay === undefined || hostFocus === undefined) {
    return { daysText: `Rest of Day ${finishOf}`, focusText: `Rest of ${carriedFocus}` };
  }

  return {
    daysText: `Day ${hostDay} + rest of Day ${finishOf}`,
    focusText: `${hostFocus} + rest of ${carriedFocus}`,
  };
}
