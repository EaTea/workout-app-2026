import { describe, expect, it } from "vitest";
import { parseProgram } from "./parse";

/**
 * Tests for parsing the item field `drawSteps` (PLAN.md "solo jazz practice",
 * step 2): the accepted shapes, each rejected shape, and that a swap can't
 * set it. They use a small inline program, never public/program.json.
 */

/** A one-day program whose only item draws steps, with a household swap exercise available. */
function drawProgramJson(drawSteps: unknown = { from: ["Charleston", "Suzie Q", "Boogie Back"], count: [1, 2] }): any {
  return {
    program: { name: "Draw test program", goal: "Draw steps", lengthWeeks: 1, restDay: 7, sessionOrder: ["finisher"], rules: ["Keep it simple."] },
    exercises: {
      drawn_steps: { name: "Drawn steps", category: "finisher", evidence: "coaching practice" },
      freestyle: { name: "Freestyle", category: "finisher", evidence: "coaching practice" },
    },
    days: [{ day: 1, focus: "Jazz", targetMinutes: 10, blocks: [{ type: "finisher", items: [{ exercise: "drawn_steps", sets: 2, reps: "1 song", drawSteps }] }] }],
    progression: [{ weeks: [1], phase: "Base", changes: ["Build"] }],
  };
}

/** The fixture's only item, for editing. */
function drawItem(json: any): any {
  return json.days[0].blocks[0].items[0];
}

/** The parsed form of that item. */
function parsedItem(json: any) {
  return parseProgram(json).program.days[1]!.blocks[0]!.items[0]!;
}

describe("the drawSteps item field: accepted shapes", () => {
  it("keeps the names in file order with a [min, max] count", () => {
    const { warnings } = parseProgram(drawProgramJson());

    expect(parsedItem(drawProgramJson()).drawSteps).toEqual({ pool: ["Charleston", "Suzie Q", "Boogie Back"], countMin: 1, countMax: 2 });
    expect(warnings).toEqual([]);
  });

  it("reads a single count as min and max, up to the whole list", () => {
    expect(parsedItem(drawProgramJson({ from: ["A", "B"], count: 2 })).drawSteps).toEqual({ pool: ["A", "B"], countMin: 2, countMax: 2 });
  });

  it("is absent when the item has none", () => {
    const json = drawProgramJson();
    delete drawItem(json).drawSteps;

    expect(parsedItem(json).drawSteps).toBeUndefined();
  });

  it("warns about an unknown key inside it", () => {
    const { warnings } = parseProgram(drawProgramJson({ from: ["A", "B"], count: 1, cont: 2 }));

    expect(warnings.map((warning) => warning.path)).toEqual(["days[0].blocks[0].items[0].drawSteps.cont"]);
  });
});

describe("the drawSteps item field: rejected shapes", () => {
  const path = "days[0].blocks[0].items[0].drawSteps";

  it.each([
    ["not an object", ["A", "B"], `${path}: expected an object`],
    ["no from", { count: 1 }, `${path}.from: field is missing`],
    ["from not a list", { from: "A, B", count: 1 }, `${path}.from: expected a list`],
    ["a name that isn't text", { from: ["A", 2], count: 1 }, `${path}.from[1]: expected text`],
    ["an empty name", { from: ["A", " "], count: 1 }, `${path}.from[1]: expected a step name`],
    ["a repeated name", { from: ["A", "B", "A"], count: 1 }, `${path}.from[2]: step "A" is listed more than once`],
    ["a name with a trailing space", { from: ["A", "A "], count: 1 }, `${path}.from[1]: step "A " has spaces at the start or end`],
    ["a name with a leading space", { from: [" A", "B"], count: 1 }, `${path}.from[0]: step " A" has spaces at the start or end`],
    ["only one name", { from: ["A"], count: 1 }, `${path}.from: expected at least 2 step names`],
    ["no count", { from: ["A", "B"] }, `${path}.count: field is missing`],
    ["a text count", { from: ["A", "B"], count: "2" }, `${path}.count: expected a number or a [min, max] pair`],
    ["a three-number count", { from: ["A", "B"], count: [1, 2, 3] }, `${path}.count: expected a number or a [min, max] pair`],
    ["a fractional count", { from: ["A", "B"], count: 1.5 }, `${path}.count: expected whole numbers`],
    ["a fractional maximum", { from: ["A", "B"], count: [1, 1.5] }, `${path}.count: expected whole numbers`],
    ["a count of 0", { from: ["A", "B"], count: 0 }, `${path}.count: expected at least 1 step`],
    ["a minimum of 0", { from: ["A", "B"], count: [0, 2] }, `${path}.count: expected at least 1 step`],
    ["min above max", { from: ["A", "B"], count: [2, 1] }, `${path}.count: range minimum 2 is larger than maximum 1`],
    ["more steps than names", { from: ["A", "B"], count: [1, 3] }, `${path}.count: can't draw 3 steps from a list of 2`],
  ])("rejects %s", (_label, drawSteps, message) => {
    expect(() => parseProgram(drawProgramJson(drawSteps))).toThrow(message);
  });

  it.each([
    ["a valid draw", { from: ["A", "B"], count: 1 }],
    ["a broken draw", ["A", "B"]],
  ])("rejects %s on an item without sets", (_label, drawSteps) => {
    const json = drawProgramJson(drawSteps);
    delete drawItem(json).sets;

    expect(() => parseProgram(json)).toThrow(`${path}: "drawSteps" needs "sets": each set is one song with its own draw`);
  });

  it("can't be set on a no-equipment swap or an injury stand-in", () => {
    const drawSteps = { from: ["A", "B"], count: 1 };

    const swapped = drawProgramJson();
    drawItem(swapped).noEquipment = { exercise: "freestyle", drawSteps };
    expect(() => parseProgram(swapped)).toThrow(`items[0].noEquipment.drawSteps: a no-equipment swap has no drawn steps`);

    const injured = drawProgramJson();
    drawItem(injured).injury = { shoulder: { exercise: "freestyle", drawSteps } };
    expect(() => parseProgram(injured)).toThrow(`items[0].injury.shoulder.drawSteps: an injury stand-in has no drawn steps`);
  });
});
