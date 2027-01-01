import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseProgram } from "./parse";
import { buildSession, applyStandIn } from "./schedule";
import { applyRotationToBlocks } from "./rotation";
import { formatStepSequence } from "../ui/format";

/**
 * Tests for the item field `steps` (PLAN.md "the step ladder lists its
 * steps"): parsing, carrying it to `ItemView`, which views drop it, and the
 * numbered line. The shipped program is read only for the ladder itself.
 */

const NAMES = ["Charleston", "Suzie Q", "Boogie Back"];

/** A one-day program whose only item has `itemFields` on top of its exercise, sets and reps. */
function programJson(itemFields: Record<string, unknown> = { steps: NAMES }): any {
  return {
    program: { name: "Ladder test program", goal: "List steps", lengthWeeks: 1, restDay: 7, sessionOrder: ["finisher"], rules: ["Keep it simple."] },
    exercises: {
      ladder: { name: "Step ladder", category: "finisher", evidence: "coaching practice" },
      freestyle: { name: "Freestyle", category: "finisher", evidence: "coaching practice" },
    },
    days: [{ day: 1, focus: "Jazz", targetMinutes: 10, blocks: [{ type: "finisher", items: [{ exercise: "ladder", sets: 1, reps: "1 run", ...itemFields }] }] }],
    progression: [{ weeks: [1], phase: "Base", changes: ["Build"] }],
  };
}

/** The parsed form of that program's only item. */
function parsedItem(json: any) {
  return parseProgram(json).program.days[1]!.blocks[0]!.items[0]!;
}

describe("the steps item field: parsing", () => {
  const path = "days[0].blocks[0].items[0]";

  it("keeps the names in file order, with no warning", () => {
    expect(parsedItem(programJson()).stepSequence).toEqual(NAMES);
    expect(parseProgram(programJson()).warnings).toEqual([]);
  });

  it("is undefined when the item has none", () => {
    expect(parsedItem(programJson({})).stepSequence).toBeUndefined();
  });

  it("does not need sets", () => {
    expect(parsedItem(programJson({ sets: undefined, steps: NAMES })).stepSequence).toEqual(NAMES);
  });

  it.each([
    ["a string", "Charleston", `${path}.steps`],
    ["a name that is not text", ["Charleston", 2], `${path}.steps`],
    ["an empty list", [], `${path}.steps: expected at least 2 step names but found 0`],
    ["one name", ["Charleston"], `${path}.steps: expected at least 2 step names but found 1`],
    ["an empty name", ["Charleston", " "], `${path}.steps[1]: expected a step name but found an empty string`],
    ["spaces around a name", ["Charleston", "Suzie Q "], `${path}.steps[1]: step "Suzie Q " has spaces at the start or end`],
    ["a repeated name", ["Charleston", "Charleston"], `${path}.steps[1]: step "Charleston" is listed more than once`],
  ])("rejects %s", (_label, steps, message) => {
    expect(() => parseProgram(programJson({ steps }))).toThrow(message);
  });

  it("rejects an item with both steps and drawSteps", () => {
    const json = programJson({ steps: NAMES, drawSteps: { from: NAMES, count: 1 } });

    expect(() => parseProgram(json)).toThrow(`${path}.steps: use either "steps" or "drawSteps", not both`);
  });

  it("can't be set in a no-equipment swap or an injury stand-in", () => {
    const swapped = programJson({ noEquipment: { exercise: "freestyle", steps: NAMES } });
    expect(() => parseProgram(swapped)).toThrow(`items[0].noEquipment.steps: a no-equipment swap has no step list`);

    const injured = programJson({ injury: { shoulder: { exercise: "freestyle", steps: NAMES } } });
    expect(() => parseProgram(injured)).toThrow(`items[0].injury.shoulder.steps: an injury stand-in has no step list`);
  });
});

describe("the step list on the session's views", () => {
  const settings = { startDate: "2026-11-02", maxReps: {}, maxSavedOn: {}, maxHistory: {} };

  /** The first item of the fixture's session on the start date. */
  function sessionItem(json: any) {
    const session = buildSession(parseProgram(json).program, settings, "2026-11-02");
    if (session.kind !== "training") throw new Error(`expected a training day, got ${session.kind}`);
    return { blocks: session.blocks, item: session.blocks[0]!.items[0]! };
  }

  it("reaches the item's view, but not its swap or stand-in views", () => {
    const json = programJson({ steps: NAMES, noEquipment: { exercise: "freestyle" }, injury: { shoulder: { exercise: "freestyle" } } });
    const { item } = sessionItem(json);

    expect(item.stepSequence).toEqual(NAMES);
    expect(item.noEquipment!.stepSequence).toBeUndefined();
    expect(item.injury!.shoulder!.stepSequence).toBeUndefined();
    expect(applyStandIn(parsedItem(json), { exercise: parseProgram(json).program.exercises.freestyle! }).stepSequence).toBeUndefined();
  });

  it("is dropped from a warm-up the rotation replaces", () => {
    const { blocks } = sessionItem(programJson());
    const warmup = [{ ...blocks[0]!, type: "warmup" }];

    const rotated = applyRotationToBlocks(warmup, 2, { everyWeeks: 1, swaps: [{ out: "ladder", in: "Skipping" }], alsoAvailable: [] });

    expect(rotated[0]!.items[0]!.rotatedIn?.displayName).toBe("Skipping");
    expect(rotated[0]!.items[0]!.stepSequence).toBeUndefined();
  });
});

describe("formatStepSequence", () => {
  it("numbers the steps on one line that only wraps between steps", () => {
    expect(formatStepSequence({ stepSequence: NAMES })).toBe("1\u00a0Charleston\u00a0· 2\u00a0Suzie\u00a0Q\u00a0· 3\u00a0Boogie\u00a0Back");
  });

  it("keeps a hyphenated name in one piece with no-break hyphens", () => {
    expect(formatStepSequence({ stepSequence: ["Kick-Ball-Change", "Suzie Q"] })).toBe("1\u00a0Kick\u2011Ball\u2011Change\u00a0· 2\u00a0Suzie\u00a0Q");
  });

  it("is undefined without steps", () => {
    expect(formatStepSequence({})).toBeUndefined();
  });
});

describe("the shipped step ladder", () => {
  it("lists its 12 steps in order", () => {
    const { program } = parseProgram(JSON.parse(readFileSync("public/program.json", "utf-8")));
    const ladder = program.days[5]!.blocks.flatMap((block) => block.items).find((item) => item.exerciseId === "jazz_step_ladder")!;

    expect(ladder.stepSequence).toEqual([
      "Charleston", "Suzie Q", "Fall Off the Log", "Boogie Back", "Boogie Forward", "Apple Jacks",
      "Shorty George", "Tacky Annie", "Truckin'", "Scarecrow", "Mess Around", "Kick-Ball-Change",
    ]);
  });
});
