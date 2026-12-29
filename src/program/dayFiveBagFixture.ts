import type { Program } from "./model";

/**
 * A test fixture: the program with Day 1's optional heavy bag finisher put on
 * Day 5 as well, in place of Day 5's own finisher.
 *
 * The shipped program had that shape until Day 5's finisher became solo jazz.
 * Unit tests that need the same interval exercise, or an optional block, on two
 * different days (telling two days' logged sets apart in History and "Last
 * time") build it here rather than from the shipped file. Not used by the app.
 */
export function withHeavyBagOnDayFive(program: Program): Program {
  const dayOneFinisher = program.days[1]!.blocks.find((block) => block.type === "finisher")!;
  const dayFive = program.days[5]!;
  const blocks = dayFive.blocks.map((block) => (block.type === "finisher" ? dayOneFinisher : block));

  return { ...program, days: { ...program.days, 5: { ...dayFive, blocks } } };
}
