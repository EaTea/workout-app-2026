import type { StepDraw } from "./model";

/**
 * The seeded pick behind an item's `drawSteps` (the "Drawn steps in AABA"
 * drill). Pure: the same pool and seed key always give the same steps, so a
 * reload, the day plan and a combined day agree without storing anything.
 *
 *   seedKey ("2026-11-20|day 5|block 6|item 7|set 1")
 *      │  hashSeed         -> a 32-bit number
 *      ▼
 *   mulberry32             -> a repeatable stream of numbers in [0, 1)
 *      │  1st number       -> how many steps (countMin..countMax)
 *      │  next numbers     -> which positions of the pool (no repeats)
 *      ▼
 *   those names, in pool order
 */

/**
 * Picks one set's steps for `draw`. `seedKey` names the session, row and set
 * (built in schedule.ts from the date, day, block and item position and set
 * number). Returns
 * between `countMin` and `countMax` distinct names from the pool, kept in the
 * pool's order so they read like the step ladder.
 */
export function drawStepsForSession(draw: StepDraw, seedKey: string): string[] {
  const nextRandom = mulberry32(hashSeed(seedKey));
  const count = draw.countMin + Math.floor(nextRandom() * (draw.countMax - draw.countMin + 1));

  // Take positions out of the list of those not yet picked, so none repeats.
  const unpicked = draw.pool.map((_name, index) => index);
  const picked: number[] = [];
  for (let pick = 0; pick < count; pick++) {
    picked.push(...unpicked.splice(Math.floor(nextRandom() * unpicked.length), 1));
  }

  return picked.sort((first, second) => first - second).map((index) => draw.pool[index]!);
}

/** FNV-1a: turns the seed text into the generator's 32-bit starting state. Used only by `drawStepsForSession`. */
function hashSeed(seedKey: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seedKey.length; index++) {
    hash = Math.imul(hash ^ seedKey.charCodeAt(index), 0x01000193);
  }
  return hash >>> 0;
}

/**
 * mulberry32, a small seeded generator: each call gives the next number in
 * [0, 1). Math.random can't be seeded, and the pick must be repeatable. Its
 * mixing also spreads out seeds that differ by one character (next week's date).
 */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
