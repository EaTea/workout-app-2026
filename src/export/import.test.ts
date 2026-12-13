import { describe, expect, it } from "vitest";
import { breakReplacementWarning, injuryReplacementWarning, parseImport, wrongProgramMessage } from "./import";
import { exportToWire, serializeExport, type ExportBundle } from "./wire";

const bundle: ExportBundle = {
  programId: "explosive-endurance",
  exportedAt: new Date("2026-11-09T08:00:00.000Z"),
  settings: {
    startDate: "2026-11-02",
    maxReps: { pull_up: 14 },
    maxSavedOn: { pull_up: "2026-12-18" },
    maxHistory: { pull_up: [{ savedOn: "2026-11-02", reps: 12 }, { savedOn: "2026-12-18", reps: 14 }], dip: [{ savedOn: "2026-11-02", reps: 15 }] },
  },
  log: {
    sessions: {
      "2026-11-02": {
        date: "2026-11-02", programWeek: 1, day: 1,
        sets: [
          { exerciseId: "pull_up", blockPosition: 3, setNumber: 1, reps: 5, loadKg: 8, note: "ok", loggedAt: new Date("2026-11-02T18:00:00.000Z") },
          { exerciseId: "pull_up", blockPosition: 3, setNumber: 2, reps: 4, loggedAt: new Date("2026-11-02T18:05:00.000Z") },
        ],
      },
      "2026-11-04": {
        date: "2026-11-04", programWeek: 1, day: 3,
        sets: [{ exerciseId: "dip", blockPosition: 3, setNumber: 1, reps: 7, loggedAt: new Date("2026-11-04T18:00:00.000Z") }],
      },
    },
  },
  fatigueHistory: { checks: [{ date: "2026-11-09", savedProgramWeek: 2, maxPullUps: 10, savedAt: new Date("2026-11-09T07:30:00.000Z") }] },
  combines: new Map([["2026-11-09", { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" }]]),
  optionalBlockChoices: new Map([["2026-11-09", new Set(["1:6"])]]),
  injuries: [{ area: "shoulder", side: "right", from: "2026-11-22", to: "2026-12-01", note: "pinch" }, { area: "shoulder", side: "left", from: "2026-12-10" }],
  breaks: [{ from: "2026-11-26", to: "2026-12-03", note: "Physio" }, { from: "2026-12-20", to: "2026-12-22" }],
  corruptLogBackups: [],
  importBackups: [],
};

/** The export file text for `bundle`, optionally edited as a plain object first. */
function fileText(edit: (file: Record<string, unknown>) => void = () => undefined): string {
  const file = JSON.parse(serializeExport(exportToWire(bundle))) as Record<string, unknown>;
  edit(file);
  return JSON.stringify(file);
}

describe("parseImport", () => {
  it("round trips: export then import gives back the same internal data", () => {
    const result = parseImport(serializeExport(exportToWire(bundle)));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toEqual({ programId: bundle.programId, settings: bundle.settings, log: bundle.log, fatigueHistory: bundle.fatigueHistory, combines: bundle.combines, optionalBlockChoices: bundle.optionalBlockChoices, injuries: bundle.injuries, breaks: bundle.breaks });
    expect(result.problems).toEqual([]);
  });

  it("round trips a finish combine's flag through export then import", () => {
    const withFinish = { ...bundle, combines: new Map([["2026-11-10", { hostDay: 2, addedDay: 1, addedDate: "2026-11-09", finish: true as const }]]) };

    const result = parseImport(serializeExport(exportToWire(withFinish)));

    expect(result.ok && result.data.combines).toEqual(withFinish.combines);
  });

  it("round trips a set's own day through the export file, and leaves old sets without one", () => {
    const logWithDays = {
      sessions: {
        "2026-11-09": {
          date: "2026-11-09",
          day: 1,
          sets: [
            { exerciseId: "pull_up", day: 1, blockPosition: 3, setNumber: 1, loggedAt: new Date("2026-11-09T10:00:00.000Z") },
            { exerciseId: "pull_up", day: 5, blockPosition: 4, setNumber: 1, loggedAt: new Date("2026-11-09T10:05:00.000Z") },
            { exerciseId: "dip", blockPosition: 4, setNumber: 1, loggedAt: new Date("2026-11-09T10:10:00.000Z") },
          ],
        },
      },
    };

    const result = parseImport(serializeExport(exportToWire({ ...bundle, log: logWithDays })));

    expect(result.ok && result.data.log).toEqual(logWithDays);
    expect(result.ok && result.problems).toEqual([]);
  });

  it("summarises sessions, sets, checks, date range and start date", () => {
    const result = parseImport(fileText());

    expect(result.ok && result.summary).toEqual({
      exportedAt: "2026-11-09T08:00:00.000Z", sessionCount: 2, setCount: 3, checkCount: 1, firstSessionDate: "2026-11-02", lastSessionDate: "2026-11-04", startDate: "2026-11-02", injuryCount: 2, breakCount: 2,
    });
  });

  it("summarises an empty app without dates", () => {
    const empty = serializeExport(exportToWire({ ...bundle, log: { sessions: {} }, fatigueHistory: { checks: [] } }));

    const result = parseImport(empty);

    expect(result.ok && result.summary.sessionCount).toBe(0);
    expect(result.ok && result.summary.firstSessionDate).toBeUndefined();
  });

  it("reads v1 settings inside the file, with each max as the only history entry", () => {
    const result = parseImport(fileText((file) => {
      file.settings = { version: 1, startDate: "2026-11-02", maxReps: { pull_up: 12 } };
      delete file.maxHistory;
    }));

    expect(result.ok && result.data.settings).toEqual({
      startDate: "2026-11-02", maxReps: { pull_up: 12 }, maxSavedOn: {}, maxHistory: { pull_up: [{ savedOn: null, reps: 12 }] },
    });
  });

  it("accepts a file with no maxHistory block, rebuilding the history from the settings' maxes", () => {
    const result = parseImport(fileText((file) => void delete file.maxHistory));

    expect(result.ok).toBe(true);
    expect(result.ok && result.problems).toEqual([]);
    expect(result.ok && result.data.settings.maxHistory).toEqual({ pull_up: [{ savedOn: "2026-12-18", reps: 14 }] });
  });

  it("restores the max history from the maxHistory block, including an exercise with no current max", () => {
    const result = parseImport(fileText());

    expect(result.ok && result.data.settings.maxHistory.dip).toEqual([{ savedOn: "2026-11-02", reps: 15 }]);
  });

  it("refuses an unknown settings version, changing nothing", () => {
    const result = parseImport(fileText((file) => void (file.settings = { version: 7 })));

    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toContain("version 7");
    expect(!result.ok && result.error).toContain("Nothing was changed");
  });

  it("refuses a maxHistory block that is not version 1, changing nothing", () => {
    for (const block of [{ version: 9, maxHistory: {} }, "text", [], null]) {
      const result = parseImport(fileText((file) => void (file.maxHistory = block)));

      expect(result.ok).toBe(false);
      expect(!result.ok && result.error).toContain("max history");
      expect(!result.ok && result.error).toContain("Nothing was changed");
    }
  });

  it("handles exercise ids that are Object.prototype member names without throwing", () => {
    const names = ["constructor", "toString", "hasOwnProperty", "__proto__", "valueOf"];
    for (const name of names) {
      const result = parseImport(fileText((file) => {
        file.settings = { version: 2, startDate: "2026-11-02", maxReps: { [name]: 7 }, maxSavedOn: {} };
        file.maxHistory = { version: 1, maxHistory: { [name]: [{ savedOn: null, reps: 5 }] } };
      }));

      expect(result.ok).toBe(true);
    }

    const constructorResult = parseImport(fileText((file) => {
      file.settings = { version: 2, startDate: "2026-11-02", maxReps: { constructor: 7 }, maxSavedOn: {} };
      delete file.maxHistory;
    }));
    expect(constructorResult.ok && constructorResult.data.settings.maxReps).toEqual({ constructor: 7 });
    expect(constructorResult.ok && constructorResult.data.settings.maxHistory.constructor).toEqual([{ savedOn: null, reps: 7 }]);
  });

  it("keeps a max saved date for an exercise called constructor", () => {
    const result = parseImport(fileText((file) => {
      file.settings = { version: 2, startDate: "2026-11-02", maxReps: { constructor: 7 }, maxSavedOn: { constructor: "2026-11-03" } };
      delete file.maxHistory;
    }));

    expect(result.ok && result.data.settings.maxHistory.constructor).toEqual([{ savedOn: "2026-11-03", reps: 7 }]);
  });

  it("never throws, whatever the text is", () => {
    const texts = ["", "\u0000", "[[[[", '{"format":"explosive-endurance-export","version":1,"settings":{"version":2,"maxReps":{"constructor":7}},"log":{"version":1,"sessions":[{"date":"2026-11-02","sets":[{"exerciseId":"constructor"}]}]},"fatigueChecks":{"version":1,"checks":[null,7,{"date":"x"}]}}'];
    for (const text of texts) {
      expect(() => parseImport(text)).not.toThrow();
    }
  });

  it("keeps readable sets and lists the unreadable ones as problems", () => {
    const result = parseImport(fileText((file) => {
      const log = file.log as { sessions: { sets: Record<string, unknown>[] }[] };
      log.sessions[0]!.sets[1]!.reps = -4;
    }));

    expect(result.ok && result.summary.setCount).toBe(2);
    expect(result.ok && result.problems).toHaveLength(1);
    expect(result.ok && result.problems[0]).toContain("reps");
  });

  it("keeps readable checks and lists the unreadable ones", () => {
    const result = parseImport(fileText((file) => {
      (file.fatigueChecks as { checks: unknown[] }).checks.push({ date: "nonsense" });
    }));

    expect(result.ok && result.summary.checkCount).toBe(1);
    expect(result.ok && result.problems).toHaveLength(1);
  });

  it("ignores corruptLogBackups and importBackups in the file", () => {
    const result = parseImport(fileText((file) => {
      file.corruptLogBackups = [{ key: "explosive-endurance.log.corrupt-x", text: "{" }];
      file.importBackups = [{ key: "explosive-endurance.import-backup-x", text: "{}" }];
    }));

    expect(result.ok && result.data).toEqual({ programId: bundle.programId, settings: bundle.settings, log: bundle.log, fatigueHistory: bundle.fatigueHistory, combines: bundle.combines, optionalBlockChoices: bundle.optionalBlockChoices, injuries: bundle.injuries, breaks: bundle.breaks });
  });

  it("imports an older export without a combines section as no combines", () => {
    const result = parseImport(fileText((file) => {
      delete file.combines;
    }));

    expect(result.ok && result.data.combines).toEqual(new Map());
    expect(result.ok && result.problems).toEqual([]);
  });

  it("imports an older export without an optionalBlockChoices section as no skips", () => {
    const result = parseImport(fileText((file) => {
      delete file.optionalBlockChoices;
    }));

    expect(result.ok && result.data.optionalBlockChoices).toEqual(new Map());
    expect(result.ok && result.problems).toEqual([]);
  });

  it("drops bad optionalBlockChoices entries, or a section it cannot read, without refusing the file", () => {
    const withBadEntries = parseImport(fileText((file) => {
      file.optionalBlockChoices = { version: 1, choices: { "2026-11-09": { skipped: ["1:6", "9:1", 5] }, "tomorrow": { skipped: ["1:6"] } } };
    }));
    expect(withBadEntries.ok && withBadEntries.data.optionalBlockChoices).toEqual(new Map([["2026-11-09", new Set(["1:6"])]]));

    for (const unreadable of [5, "x", [], { version: 2, choices: {} }]) {
      const result = parseImport(fileText((file) => {
        file.optionalBlockChoices = unreadable;
      }));
      expect(result.ok && result.data.optionalBlockChoices).toEqual(new Map());
    }
  });

  it("round-trips the injuries through an export and an import", () => {
    const result = parseImport(fileText(() => {}));

    expect(result.ok && result.data.injuries).toEqual(bundle.injuries);
  });

  it("reads an older export without an injuries section as 'keep the stored injuries' (undefined, no problem)", () => {
    const result = parseImport(fileText((file) => {
      delete file.injuries;
    }));

    expect(result.ok && result.data.injuries).toBeUndefined();
    expect(result.ok && result.summary.injuryCount).toBeUndefined();
    expect(result.ok && result.problems).toEqual([]);
  });

  it("reads a file with an empty injuries section as 'replace with none'", () => {
    const result = parseImport(fileText((file) => {
      file.injuries = { version: 1, injuries: [] };
    }));

    expect(result.ok && result.data.injuries).toEqual([]);
    expect(result.ok && result.summary.injuryCount).toBe(0);
  });

  it("drops bad injuries, and reports a section it cannot read as a problem (stored injuries kept), without refusing the file", () => {
    const withBadEntries = parseImport(fileText((file) => {
      file.injuries = { version: 1, injuries: [{ area: "shoulder", side: "left", from: "2026-11-22" }, { area: "knee", side: "left", from: "2026-11-22" }, { area: "shoulder", side: "up", from: "2026-11-22" }, { area: "shoulder", side: "left", from: "tomorrow" }] };
    }));
    expect(withBadEntries.ok && withBadEntries.data.injuries).toEqual([{ area: "shoulder", side: "left", from: "2026-11-22" }]);

    for (const unreadable of [5, "x", [], { version: 2, injuries: [] }]) {
      const result = parseImport(fileText((file) => {
        file.injuries = unreadable;
      }));
      expect(result.ok && result.data.injuries).toBeUndefined();
      expect(result.ok && result.problems).toEqual(["The injuries section could not be read, so your current injuries will be kept."]);
    }
  });

  it("round-trips the breaks through an export and an import", () => {
    const result = parseImport(fileText(() => {}));

    expect(result.ok && result.data.breaks).toEqual(bundle.breaks);
    expect(result.ok && result.summary.breakCount).toBe(2);
  });

  it("reads an older export without a breaks section as 'keep the stored breaks' (undefined, no problem)", () => {
    const result = parseImport(fileText((file) => {
      delete file.breaks;
    }));

    expect(result.ok && result.data.breaks).toBeUndefined();
    expect(result.ok && result.summary.breakCount).toBeUndefined();
    expect(result.ok && result.problems).toEqual([]);
  });

  it("reads a file with an empty breaks section as 'replace with none'", () => {
    const result = parseImport(fileText((file) => {
      file.breaks = { version: 1, breaks: [] };
    }));

    expect(result.ok && result.data.breaks).toEqual([]);
    expect(result.ok && result.summary.breakCount).toBe(0);
  });

  it("drops bad breaks, and reports a section it cannot read as a problem (stored breaks kept), without refusing the file", () => {
    const withBadEntries = parseImport(fileText((file) => {
      file.breaks = { version: 1, breaks: [{ from: "2026-11-26", to: "2026-12-03" }, { from: "2026-12-03", to: "2026-11-26" }, { from: "tomorrow", to: "2026-12-03" }] };
    }));
    expect(withBadEntries.ok && withBadEntries.data.breaks).toEqual([{ from: "2026-11-26", to: "2026-12-03" }]);

    for (const unreadable of [5, "x", [], { version: 2, breaks: [] }]) {
      const result = parseImport(fileText((file) => {
        file.breaks = unreadable;
      }));
      expect(result.ok && result.data.breaks).toBeUndefined();
      expect(result.ok && result.problems).toEqual(["The breaks section could not be read, so your current breaks will be kept."]);
    }
  });

  it("warns when the file's breaks would remove or change a stored break, and only then", () => {
    const stored = { from: "2026-11-26", to: "2026-12-03", note: "Physio" };

    expect(breakReplacementWarning(undefined, [stored])).toBeNull();
    expect(breakReplacementWarning([stored], [stored])).toBeNull();
    expect(breakReplacementWarning([], [])).toBeNull();
    expect(breakReplacementWarning([stored], [])).toBeNull();
    expect(breakReplacementWarning([], [stored])).toContain("would be removed or changed");
    expect(breakReplacementWarning([{ ...stored, to: "2026-12-05" }], [stored])).toContain("one of your breaks");
    expect(breakReplacementWarning([{ from: stored.from, to: stored.to }], [stored])).toContain("would be removed or changed");
  });

  it("warns when the file's injuries would remove or change an open flag, and only then", () => {
    const open = { area: "shoulder", side: "right", from: "2026-11-22" } as const;
    const closed = { ...open, to: "2026-12-01" };

    expect(injuryReplacementWarning(undefined, [open])).toBeNull();
    expect(injuryReplacementWarning([open], [open])).toBeNull();
    expect(injuryReplacementWarning([], [closed])).toBeNull();
    expect(injuryReplacementWarning([], [open])).toContain("would be removed or changed");
    expect(injuryReplacementWarning([closed], [open])).toContain("would be removed or changed");
    expect(injuryReplacementWarning([{ ...open, side: "left" }], [open])).toContain("your open flag");
  });

  it("drops bad combines entries, or a combines section it cannot read, without refusing the file", () => {
    const withBadEntry = parseImport(fileText((file) => {
      file.combines = {
        version: 1,
        combines: {
          "2026-11-09": { hostDay: 1, addedDay: 2, addedDate: "2026-11-10" },
          "2026-11-11": { hostDay: 3, addedDay: 3, addedDate: "2026-11-12" },
        },
      };
    }));
    expect(withBadEntry.ok && [...withBadEntry.data.combines.keys()]).toEqual(["2026-11-09"]);

    for (const unreadable of [5, "x", [], { version: 2, combines: {} }]) {
      const result = parseImport(fileText((file) => {
        file.combines = unreadable;
      }));
      expect(result.ok && result.data.combines).toEqual(new Map());
    }
  });

  it("refuses text that is not JSON", () => {
    const result = parseImport("{nope");

    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toContain("could not be read as JSON");
  });

  it("refuses JSON that is not our format", () => {
    for (const text of ["[]", "null", "42", '{"format":"something-else","version":1}', '{"version":1}']) {
      const result = parseImport(text);
      expect(result.ok).toBe(false);
      expect(!result.ok && result.error).toContain("not an export file from this app");
    }
  });

  it("refuses an unknown version, naming it", () => {
    for (const version of [3, 0, "1", "2", null]) {
      const result = parseImport(fileText((file) => void (file.version = version)));
      expect(result.ok).toBe(false);
      expect(!result.ok && result.error).toContain(`version ${JSON.stringify(version)}`);
    }
    const missing = parseImport(fileText((file) => void delete file.version));
    expect(missing.ok).toBe(false);
  });

  it("round trips the program id of a version 2 file", () => {
    const result = parseImport(fileText((file) => void (file.programId = "steady-strength")));

    expect(result.ok && result.data.programId).toBe("steady-strength");
    expect(parseImport(fileText()).ok && parseImport(fileText())).toMatchObject({ data: { programId: "explosive-endurance" } });
  });

  it("reads a version 1 file (no programId) as belonging to explosive-endurance", () => {
    const result = parseImport(
      fileText((file) => {
        file.version = 1;
        delete file.programId;
      }),
    );

    expect(result.ok && result.data.programId).toBe("explosive-endurance");
    expect(result.ok && result.summary.sessionCount).toBe(2);
  });

  it("ignores a stray programId in a version 1 file", () => {
    const result = parseImport(fileText((file) => void ((file.version = 1), (file.programId = "steady-strength"))));

    expect(result.ok && result.data.programId).toBe("explosive-endurance");
  });

  it("refuses a version 2 file whose programId is missing or not a valid id, changing nothing", () => {
    for (const programId of [undefined, null, 5, "", "Steady Strength", "../x", "-a"]) {
      const result = parseImport(
        fileText((file) => {
          if (programId === undefined) delete file.programId;
          else file.programId = programId;
        }),
      );
      expect(result.ok).toBe(false);
      expect(!result.ok && result.error).toContain('"programId"');
      expect(!result.ok && result.error).not.toContain("undefined");
      if (programId === undefined) expect(!result.ok && result.error).toContain("(missing)");
      expect(!result.ok && result.error).toContain("Nothing was changed");
    }
  });

  it("refuses a file whose log, check-ins or settings section is missing or unreadable", () => {
    for (const section of ["settings", "log", "fatigueChecks"]) {
      const missing = parseImport(fileText((file) => void delete file[section]));
      expect(missing.ok).toBe(false);
      expect(!missing.ok && missing.error).toContain(`"${section}"`);
    }

    const wrongLogVersion = parseImport(fileText((file) => void (file.log = { version: 5, sessions: [] })));
    expect(wrongLogVersion.ok).toBe(false);
    expect(!wrongLogVersion.ok && wrongLogVersion.error).toContain("log in this file");

    const wrongChecksShape = parseImport(fileText((file) => void (file.fatigueChecks = { version: 1, checks: "x" })));
    expect(wrongChecksShape.ok).toBe(false);
    expect(!wrongChecksShape.ok && wrongChecksShape.error).toContain("check-ins");
  });
});

describe("wrongProgramMessage", () => {
  it("is null when the backup is for the active program", () => {
    expect(wrongProgramMessage("explosive-endurance", "explosive-endurance")).toBeNull();
  });

  it("names both programs by id when no display names are known, and says what to do", () => {
    expect(wrongProgramMessage("steady-strength", "explosive-endurance")).toContain(
      'This backup is for "steady-strength", but you\'re using "explosive-endurance". Switch program first, then import it.',
    );
  });

  it("names both programs by their display names when known", () => {
    const names = { "explosive-endurance": "Explosive Endurance", "steady-strength": "Steady Strength" };

    expect(wrongProgramMessage("steady-strength", "explosive-endurance", names)).toContain(
      'This backup is for "Steady Strength", but you\'re using "Explosive Endurance". Switch program first, then import it.',
    );
  });

  it("falls back to the id for a program that is not loaded", () => {
    expect(wrongProgramMessage("removed-program", "explosive-endurance", { "explosive-endurance": "Explosive Endurance" })).toContain(
      'This backup is for "removed-program", but you\'re using "Explosive Endurance".',
    );
  });
});
