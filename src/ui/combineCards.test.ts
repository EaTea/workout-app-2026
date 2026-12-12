import { describe, expect, it } from "vitest";
import { carriedNoteText, combinedNoteText, offerButtonLabel } from "./combineCards";

describe("combine card texts", () => {
  it("labels the two kinds of offer", () => {
    expect(offerButtonLabel({ kind: "addNext", day: 2, date: "2026-11-10", exercisesLeft: 0, combine: { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" } })).toBe("Short on time? Add Day 2 to today");
    expect(offerButtonLabel({ kind: "addMissed", day: 3, date: "2026-11-11", exercisesLeft: 0, combine: { hostDay: 4, addedDay: 3, addedDate: "2026-11-11" } })).toBe("Add missed Day 3 to today");
  });

  it("words a finish with the number of exercises left", () => {
    const finish = (exercisesLeft: number) => ({ kind: "finish" as const, day: 1, date: "2026-11-09", exercisesLeft, combine: { hostDay: 2, addedDay: 1, addedDate: "2026-11-09" } });
    expect(offerButtonLabel(finish(3))).toBe("Finish Day 1 today (3 exercises left)");
    expect(offerButtonLabel(finish(1))).toBe("Finish Day 1 today (1 exercise left)");
  });

  it("words the note on a carried row", () => {
    expect(carriedNoteText({ done: 2, total: 6 })).toBe("2 of 6 done yesterday");
  });

  it("words the day plan note with the other day and its date", () => {
    expect(combinedNoteText(2, "2026-11-10")).toBe("Combined with Day 2 on 10 Nov");
  });
});
