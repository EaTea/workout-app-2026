import type { DayNumber } from "../program/model";

/**
 * Internal (in-memory) form of the "combine two days" records (PR 23 design,
 * "Storage"). One record exists per HOST date: the date whose Today screen
 * got a second day added to it. Only `wire.ts` converts between this and the
 * stored JSON; `storage.ts`, the offers and merge logic in `program/combine.ts`
 * and the Today screen work with these types.
 *
 *   host date "2026-11-09" ──▶ { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" }
 *
 * Reading it: on 9 Nov (Day 1) the session is Day 1 plus Day 2. Day 2's own
 * date, 10 Nov, is the DONOR date and shows "Day 2 done with Day 1 on 9 Nov".
 * `addedDate` may also be BEFORE the host date (a missed day caught up).
 */
export interface Combine {
  /** The program day the host date would normally train. */
  hostDay: DayNumber;

  /** The program day folded into the host date's session. */
  addedDay: DayNumber;

  /** The calendar date ("YYYY-MM-DD") `addedDay` would normally have been trained on. */
  addedDate: string;

  /**
   * True when this combine is a "finish" (PLAN.md, "finish a part-done day"):
   * `addedDay` was part done on `addedDate` (the day before the host date) and
   * only what is left of it is carried to the host date. It is stored, not
   * worked out from the log, so deleting yesterday's sets in History cannot
   * turn a finish into a plain combine. Absent for a plain combine (and for
   * everything stored before finishes existed). A finish's added date is NOT
   * a donor date: it was trained, so it keeps its own session.
   */
  finish?: true;
}

/** All combines of one program, keyed by host date ("YYYY-MM-DD"). */
export type CombinesByDate = Map<string, Combine>;
