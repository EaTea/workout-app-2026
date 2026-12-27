import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Opens Today on Day 1 (week 1) with a fake clock, a recording stand-in for
 * navigator.vibrate and a recording fake AudioContext, so the EMOM timer can
 * be run in seconds and its cues checked.
 */
async function openToday(page: Page): Promise<void> {
  await page.clock.install({ time: new Date("2026-11-02T09:00:00") });
  await page.addInitScript((settings) => {
    window.localStorage.setItem("explosive-endurance.settings", JSON.stringify(settings));

    const scope = window as unknown as Record<string, unknown>;
    scope.__vibrations = [];
    scope.__beeps = [];
    scope.__audioContextCount = 0;
    scope.__audioSessionTypes = [];
    navigator.vibrate = (pattern) => {
      (scope.__vibrations as unknown[]).push(pattern);
      return true;
    };
    Object.defineProperty(navigator, "audioSession", {
      configurable: true,
      value: {
        set type(value: string) { (scope.__audioSessionTypes as string[]).push(value); },
      },
    });
    scope.AudioContext = class {
      constructor() { (scope.__audioContextCount as number) += 1; }
      /** Seconds since this context was made, on the page's (fake) clock, like a real audio clock. */
      private readonly madeAtMs = Date.now();
      get currentTime() { return (Date.now() - this.madeAtMs) / 1000; }
      state = "running";
      destination = {};
      resume() {}
      createGain() { return { gain: { value: 0 }, connect() {}, disconnect() {} }; }
      createOscillator() {
        const oscillator = {
          frequency: { value: 0 },
          connect() {},
          start: (when: number) => {
            // Record the pitch, the absolute audio time it is due, and how far ahead of "now" it was scheduled.
            // `stoppedEarly` / `disconnected` show that the page cancelled the tone (stop(0) and disconnect()).
            record = { frequency: oscillator.frequency.value, whenSec: when, atSec: when - this.currentTime, stoppedEarly: false, disconnected: false };
            (scope.__beeps as unknown[]).push(record);
          },
          stop: (when: number) => { if (record && when === 0) record.stoppedEarly = true; },
          disconnect: () => { if (record) record.disconnected = true; },
        };
        let record: Record<string, unknown> | undefined;
        return oscillator;
      }
    };
  }, { version: 2, startDate: "2026-11-02", maxReps: { pull_up: 12, dip: 15 }, maxSavedOn: {} });

  await page.goto("/");
}

/** Sets the heavy bag timer's gear-up stepper to "No gear-up" (120s in 15s steps), so a test can start straight on round 1. */
async function removeGearUp(overlay: Locator): Promise<void> {
  const decreaseGearUp = overlay.getByRole("button", { name: "Decrease gear up" });
  for (let click = 0; click < 8; click += 1) await decreaseGearUp.click();
  await expect(overlay.locator(".timer-stepper-value", { hasText: "No gear-up" })).toBeVisible();
}

/** One tone the page created: pitch, absolute audio time it is due, and that time relative to when it was scheduled. */
interface RecordedBeep {
  frequency: number;
  whenSec: number;
  atSec: number;
  /** The page called stop(0) on it: it was cancelled. */
  stoppedEarly: boolean;
  /** The page disconnected it: it was cancelled. */
  disconnected: boolean;
}

/** Every tone the page has created on the fake audio context, in creation order. */
function recordedBeeps(page: Page): Promise<RecordedBeep[]> {
  return page.evaluate(() => (window as unknown as { __beeps: RecordedBeep[] }).__beeps);
}

/** How far ahead of the moment it was scheduled (seconds, rounded to 0.1 s, -0 normalised to 0 because the fake clock runs in real time between reads) every recorded tone of one pitch is due, in time order. Everything is scheduled at Start in these tests, so this is the offset into the run. */
function dueTimes(beeps: RecordedBeep[], frequency: number): number[] {
  return beeps.filter((beep) => beep.frequency === frequency).map((beep) => Math.round(beep.atSec * 10) / 10 + 0).sort((a, b) => a - b);
}

/** Tones due more than half a second after they were scheduled (so not the immediate ones) that the page has not cancelled: what would still sound later. */
function pendingTones(beeps: RecordedBeep[]): RecordedBeep[] {
  return beeps.filter((beep) => beep.atSec > 0.5 && !(beep.stoppedEarly && beep.disconnected));
}

/** Fails if two tones of the same pitch are due at (nearly) the same moment: that would be a double beep. */
function expectNoDoubleBeeps(beeps: RecordedBeep[]): void {
  const keys = beeps.map((beep) => `${beep.frequency}@${beep.whenSec.toFixed(1)}`);
  expect(new Set(keys).size).toBe(keys.length);
}

/** Everything the page recorded through the fake navigator.vibrate. */
function vibrations(page: Page): Promise<number[][]> {
  return page.evaluate(() => (window as unknown as { __vibrations: number[][] }).__vibrations);
}

test("an EMOM runs minute by minute, vibrates, finishes and returns focus to Today", async ({ page }) => {
  await openToday(page);

  const startEmom = page.getByRole("button", { name: "Start EMOM, Pull-ups" });
  await expect(startEmom).toBeVisible();
  await startEmom.click();

  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  await expect(overlay).toBeVisible();
  await expect(overlay.locator(".timer-title")).toHaveText("Pull-ups EMOM · 9 min");
  await expect(overlay.locator(".timer-ring-number")).toHaveText("1/9");
  await expect(overlay.getByText("Target 4 reps")).toBeVisible();

  await overlay.getByRole("button", { name: "Start" }).click();
  expect(await vibrations(page)).toEqual([[150]]);

  await page.clock.runFor(61_000);
  await expect(overlay.locator(".timer-ring-number")).toHaveText("2/9");
  expect((await vibrations(page)).length).toBeGreaterThanOrEqual(2);

  // Tones are scheduled on the (fake) audio clock: Start beeps now, then each minute's 3-2-1 ticks
  // at 57/58/59 s and the next minute's beep at 60 s, all queued up front.
  const beeps = await recordedBeeps(page);
  const ticks = dueTimes(beeps, 660);
  expect(ticks.slice(0, 6)).toEqual([57, 58, 59, 117, 118, 119]);
  expect(ticks).toHaveLength(27);
  const minuteBeeps = dueTimes(beeps, 880);
  expect(minuteBeeps.slice(0, 3)).toEqual([0, 60, 120]);
  expectNoDoubleBeeps(beeps);

  await page.clock.runFor(8 * 60_000);
  await expect(overlay.getByRole("button", { name: "Done" })).toBeVisible();
  expect(await vibrations(page)).toContainEqual([300, 100, 300]);

  // Finished reads DONE (not the green WORK/neutral minute styling) and the ring is gone.
  await expect(overlay.locator(".timer-phase")).toHaveText("DONE");
  await expect(overlay.locator(".timer-ring")).toBeHidden();

  await overlay.getByRole("button", { name: "Done" }).click();
  await expect(overlay).toBeHidden();
  await expect(startEmom).toBeFocused();
});

test("pausing stops the EMOM from progressing", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog");

  await overlay.getByRole("button", { name: "Start" }).click();
  await page.clock.runFor(5_000);
  await overlay.getByRole("button", { name: "❚❚ Pause" }).click();

  await page.clock.runFor(30_000);
  await expect(overlay.locator(".timer-ring-number")).toHaveText("1/9");
  await expect(overlay.locator(".timer-digits")).toHaveText("0:55");

  await overlay.getByRole("button", { name: "▶ Resume" }).click();
  await page.clock.runFor(56_000);
  await expect(overlay.locator(".timer-ring-number")).toHaveText("2/9");
});

test("the row button opens the log screen, whose ⓘ button opens the exercise details", async ({ page }) => {
  await openToday(page);
  await page.locator(".item-open", { hasText: /Pull-ups/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Exercise details" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog", { name: /EMOM/ })).toHaveCount(0);
});

test("the heavy bag timer: adjust rounds, run work and rest, finish after 3 rounds", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start timer, Heavy bag finisher" }).click();

  // The dialog's accessible name is stable while the visible title follows the rounds.
  const overlay = page.getByRole("dialog", { name: "Heavy bag timer" });
  await expect(overlay).toBeVisible();
  await expect(overlay.locator(".timer-title")).toHaveText("Heavy bag · 5 rounds");
  // The shipped heavy bag opens with a 2:00 gear-up break (see gearUp.spec.ts); this test runs the rounds without it.
  await expect(overlay.locator(".timer-phase")).toHaveText("GEAR UP");
  await expect(overlay.getByText("5 rounds", { exact: true })).toBeVisible();
  await removeGearUp(overlay);
  await expect(overlay.locator(".timer-phase")).toHaveText("WORK");
  await expect(overlay.locator(".timer-digits")).toHaveText("0:30");
  await expect(overlay.getByText("Round 1 of 5")).toBeVisible();

  // Stepper buttons are thumb-sized.
  const decrease = overlay.getByRole("button", { name: "Decrease rounds" });
  const box = await decrease.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(48);
  expect(box?.height).toBeGreaterThanOrEqual(48);

  await decrease.click();
  await decrease.click();
  await expect(overlay.locator(".timer-title")).toHaveText("Heavy bag · 3 rounds");
  await expect(overlay).toBeVisible();
  await expect(overlay.getByText("Round 1 of 3")).toBeVisible();

  await overlay.getByRole("button", { name: "Start" }).click();
  // Once started the setup is locked: no steppers, just the summary.
  await expect(overlay.getByRole("button", { name: "Decrease rounds" })).toBeHidden();
  await expect(overlay.getByText("Work 30s · Rest 30s · 3 rounds · No gear-up")).toBeVisible();
  expect(await vibrations(page)).toEqual([[150]]);

  await page.clock.runFor(31_000);
  await expect(overlay.locator(".timer-phase")).toHaveText("REST");
  await expect(overlay.getByText("Round 1 of 3")).toBeVisible();
  expect(await vibrations(page)).toContainEqual([80, 60, 80]);
  const beeps = await recordedBeeps(page);
  expect(dueTimes(beeps, 1175).slice(0, 2)).toEqual([0, 60]);
  expect(dueTimes(beeps, 523).slice(0, 2)).toEqual([30, 90]);
  expectNoDoubleBeeps(beeps);

  await page.clock.runFor(120_000);
  await expect(overlay.getByRole("button", { name: "Done" })).toBeVisible();
  expect(await vibrations(page)).toContainEqual([300, 100, 300]);
});

test("a deload week heavy bag timer defaults to 2 rounds", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-23T09:00:00") });
  await page.addInitScript((settings) => {
    window.localStorage.setItem("explosive-endurance.settings", JSON.stringify(settings));
  }, { version: 2, startDate: "2026-11-02", maxReps: { pull_up: 12, dip: 15 }, maxSavedOn: {} });
  await page.goto("/");

  await page.getByRole("button", { name: "Start timer, Heavy bag finisher" }).click();

  const overlay = page.getByRole("dialog", { name: "Heavy bag timer" });
  await expect(overlay.locator(".timer-title")).toHaveText("Heavy bag · 2 rounds");
});

test("a rest timer from a set: default 30s, raise to 35s, finish cue and buzz", async ({ page }) => {
  await openToday(page);

  const restButton = page.getByRole("button", { name: "Rest 30s, Med ball slams" });
  await expect(restButton).toHaveText("Rest 30s");
  await restButton.click();

  const overlay = page.getByRole("dialog", { name: "Rest timer" });
  await expect(overlay.locator(".timer-title")).toHaveText("Rest · Med ball slams");
  await expect(overlay.locator(".timer-digits")).toHaveText("0:30");
  await expect(overlay.locator(".timer-stepper-value")).toHaveText("Rest 30s");

  await overlay.getByRole("button", { name: "Increase rest" }).click();
  await expect(overlay.locator(".timer-digits")).toHaveText("0:35");
  await expect(overlay.locator(".timer-stepper-value")).toHaveText("Rest 35s");

  await overlay.getByRole("button", { name: "Start" }).click();
  await expect(overlay.locator(".timer-phase")).toHaveText("REST");
  await expect(overlay.getByText("Next set when it ends")).toBeVisible();

  await page.clock.runFor(36_000);
  await expect(overlay.getByRole("button", { name: "Done" })).toBeVisible();
  expect(await vibrations(page)).toContainEqual([300, 100, 300]);

  await overlay.getByRole("button", { name: "Done" }).click();
  await expect(overlay).toBeHidden();
  // The adjusted 35s was started, so the button now says so (same element, still focused).
  await expect(page.getByRole("button", { name: "Rest 35s, Med ball slams" })).toBeFocused();
});

/**
 * Skips the current timer segment the way a user now has to: More ⋯ opens the
 * reveal row above the controls, then the revealed button (`revealedName`,
 * e.g. "Skip to minute 2 ›") is tapped. The revealed button ignores taps for
 * its first 300 ms, so the page's fake clock is moved 350 ms on in between.
 */
async function skipThroughMore(page: Page, overlay: Locator, revealedName: string): Promise<void> {
  await overlay.getByRole("button", { name: "More ⋯" }).click();
  await page.clock.runFor(350);
  await overlay.getByRole("button", { name: revealedName }).click();
}

/**
 * Opens the rest timer behind `buttonName` on Today, freezes the fake clock a
 * little ahead of now (so every runFor below is exact, with no real time
 * flowing in between) and presses Start.
 */
async function startFrozenRest(page: Page, buttonName: string): Promise<Locator> {
  await openToday(page);
  await page.getByRole("button", { name: buttonName, exact: true }).click();
  const overlay = page.getByRole("dialog", { name: "Rest timer" });

  const pageNowMs = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(new Date(pageNowMs + 100));
  await overlay.getByRole("button", { name: "Start" }).click();
  return overlay;
}

test("a finished rest shows Done, then closes by itself after 1.5s and returns focus to the rest button", async ({ page }) => {
  const overlay = await startFrozenRest(page, "Rest 30s, Med ball slams");
  const restButton = page.getByRole("button", { name: "Rest 30s, Med ball slams" });

  // Just past the 30s finish: DONE is showing and the overlay is still open.
  await page.clock.runFor(30_500);
  await expect(overlay.locator(".timer-phase")).toHaveText("DONE");
  await expect(overlay.getByRole("button", { name: "Done" })).toBeVisible();

  // About 1.2s after finishing, still open (the close is due 1.5s after finishing).
  await page.clock.runFor(700);
  await expect(overlay).toBeVisible();

  // Past 1.5s after finishing, it has closed without any tap.
  await page.clock.runFor(1_000);
  await expect(overlay).toBeHidden();
  await expect(restButton).toBeFocused();
});

test("Skip on a running rest finishes it, and it closes by itself 1.5s later", async ({ page }) => {
  const overlay = await startFrozenRest(page, "Rest 30s, Med ball slams");

  await skipThroughMore(page, overlay, "End rest ›");
  await expect(overlay.locator(".timer-phase")).toHaveText("DONE");

  await page.clock.runFor(1_200);
  await expect(overlay).toBeVisible();

  await page.clock.runFor(500);
  await expect(overlay).toBeHidden();
});

test("tapping Done inside the 1.5s closes at once and leaves no tap guard behind", async ({ page }) => {
  const overlay = await startFrozenRest(page, "Rest 30s, Med ball slams");

  await page.clock.runFor(30_500);
  await expect(overlay.getByRole("button", { name: "Done" })).toBeVisible();
  await page.clock.runFor(500);
  await overlay.getByRole("button", { name: "Done" }).click();
  await expect(overlay).toBeHidden();

  // No time has passed since the close: a guard would still swallow this tap on a real control.
  await page.getByRole("button", { name: "Rest 30s, Med ball slams" }).click();
  await expect(page.getByRole("dialog", { name: "Rest timer" })).toBeVisible();

  // The cancelled auto-close does not fire later and shut the new overlay.
  await page.clock.runFor(2_000);
  await expect(page.getByRole("dialog", { name: "Rest timer" })).toBeVisible();
});

test("the between-pairs rest also closes by itself after it finishes", async ({ page }) => {
  const overlay = await startFrozenRest(page, "Rest 45s after each superset");

  await page.clock.runFor(45_500);
  await expect(overlay.locator(".timer-phase")).toHaveText("DONE");
  await page.clock.runFor(1_000);
  await expect(overlay).toBeVisible();

  await page.clock.runFor(700);
  await expect(overlay).toBeHidden();
});

test("a rest that finishes while the page is hidden stays open until the page is visible again, then closes 1.5s later", async ({ page }) => {
  const overlay = await startFrozenRest(page, "Rest 30s, Med ball slams");
  const setVisibility = (state: "hidden" | "visible") =>
    page.evaluate((visibility) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);

  // Hidden, the rest runs out and keeps ticking for several more seconds: Ed has not seen DONE, so it stays open.
  await setVisibility("hidden");
  await page.clock.runFor(30_500);
  await page.clock.runFor(5_000);
  await expect(overlay).toBeVisible();
  await expect(overlay.locator(".timer-phase")).toHaveText("DONE");

  // Visible again: the countdown starts now, so it is still open shortly after and closed after 1.5s.
  await setVisibility("visible");
  await page.clock.runFor(1_000);
  await expect(overlay).toBeVisible();
  await page.clock.runFor(600);
  await expect(overlay).toBeHidden();
});

test("an EMOM timer still shows Done and stays open well after it finishes", async ({ page }) => {
  await openToday(page);

  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  await overlay.getByRole("button", { name: "Start" }).click();

  await page.clock.runFor(9 * 60_000 + 500);
  await expect(overlay.locator(".timer-phase")).toHaveText("DONE");
  await expect(overlay.getByRole("button", { name: "Done" })).toBeVisible();

  // Well past the rest timer's 1.5s close delay: it is still waiting for Done.
  await page.clock.runFor(5_000);
  await expect(overlay).toBeVisible();
  await expect(overlay.getByRole("button", { name: "Done" })).toBeVisible();
});

test("the superset block has a between-pairs rest button defaulting to 45s", async ({ page }) => {
  await openToday(page);

  // The visible caption is the whole accessible name, so voice control ("tap Rest 45s after each superset") works.
  const betweenPairs = page.getByRole("button", { name: "Rest 45s after each superset", exact: true });
  await expect(betweenPairs).toHaveText("Rest 45s after each superset");
  await betweenPairs.click();

  const overlay = page.getByRole("dialog", { name: "Rest timer" });
  await expect(overlay.locator(".timer-title")).toHaveText("Rest · After each superset");
  await expect(overlay.locator(".timer-digits")).toHaveText("0:45");
});

/** Everything the fake navigator.wakeLock has handed out so far, and whether each lock was released. */
function wakeLocks(page: Page): Promise<{ type: string; released: boolean }[]> {
  return page.evaluate(() => (window as unknown as { __wakeLocks: { type: string; released: boolean }[] }).__wakeLocks);
}

test("the screen wake lock is held for as long as the timer is open, and released on close", async ({ page }) => {
  await page.addInitScript(() => {
    const scope = window as unknown as { __wakeLocks: { type: string; released: boolean }[] };
    scope.__wakeLocks = [];
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async (type: string) => {
          const record = { type, released: false };
          scope.__wakeLocks.push(record);
          return { release: async () => { record.released = true; } };
        },
      },
    });
  });
  await openToday(page);
  expect(await wakeLocks(page)).toEqual([]);

  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });

  // Held while merely ready, and still held through pause and resume.
  await expect.poll(() => wakeLocks(page)).toEqual([{ type: "screen", released: false }]);
  await overlay.getByRole("button", { name: "Start" }).click();
  await overlay.getByRole("button", { name: "❚❚ Pause" }).click();
  await overlay.getByRole("button", { name: "▶ Resume" }).click();
  expect(await wakeLocks(page)).toEqual([{ type: "screen", released: false }]);

  await overlay.getByRole("button", { name: "✕ Close" }).click();
  await expect(overlay).toBeHidden();
  await expect.poll(() => wakeLocks(page)).toEqual([{ type: "screen", released: true }]);
});

test("every timer shares one audio context, and taps resume it and ask for playback audio", async ({ page }) => {
  await openToday(page);
  const audioContextCount = () => page.evaluate(() => (window as unknown as { __audioContextCount: number }).__audioContextCount);

  // Before any tap no context exists (browsers only allow audio after a gesture).
  expect(await audioContextCount()).toBe(0);

  for (let timerNumber = 0; timerNumber < 3; timerNumber += 1) {
    await page.getByRole("button", { name: "Rest 30s, Med ball slams" }).click();
    const overlay = page.getByRole("dialog", { name: "Rest timer" });
    await overlay.getByRole("button", { name: "Start" }).click();
    await page.clock.runFor(31_000);
    await expect(overlay.getByRole("button", { name: "Done" })).toBeVisible();
    await overlay.getByRole("button", { name: "Done" }).click();
    await expect(overlay).toBeHidden();
  }

  expect(await audioContextCount()).toBe(1);
  // The silent-switch hint was requested once, when the context was made.
  expect(await page.evaluate(() => (window as unknown as { __audioSessionTypes: string[] }).__audioSessionTypes)).toEqual(["playback"]);
});

test("a long jump of the clock adds no tones: the audio-clock tones stay the only ones, each once", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start timer, Heavy bag finisher" }).click();
  const overlay = page.getByRole("dialog", { name: "Heavy bag timer" });
  await removeGearUp(overlay);
  await overlay.getByRole("button", { name: "Start" }).click();
  const beepsBefore = await recordedBeeps(page);

  // One big jump of 100s covers work(30) rest(30) work(30) rest(10): several segment starts in one update.
  await page.clock.fastForward(100_000);
  await expect(overlay.locator(".timer-phase")).toHaveText("REST");

  // The audio clock already holds every boundary tone at its own time (rest beeps at 30 s and 90 s,
  // the work beep at 60 s), so the jump creates no burst of extra tones and nothing is queued twice.
  const beepsAfter = await recordedBeeps(page);
  expect(beepsAfter).toHaveLength(beepsBefore.length);
  expect(dueTimes(beepsAfter, 523).slice(0, 2)).toEqual([30, 90]);
  expect(dueTimes(beepsAfter, 1175).slice(0, 2)).toEqual([0, 60]);
  expectNoDoubleBeeps(beepsAfter);
});

test("pausing stops every pending tone, and resuming queues them once", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  await overlay.getByRole("button", { name: "Start" }).click();
  expect(pendingTones(await recordedBeeps(page)).length).toBeGreaterThan(0);

  await overlay.getByRole("button", { name: "❚❚ Pause" }).click();
  expect(pendingTones(await recordedBeeps(page))).toEqual([]);

  await overlay.getByRole("button", { name: "▶ Resume" }).click();
  const pending = pendingTones(await recordedBeeps(page));
  expect(pending.length).toBeGreaterThan(0);
  expectNoDoubleBeeps(pending);
});

test("Skip plays the new segment's start tone at once and queues the rest without duplicates", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  await overlay.getByRole("button", { name: "Start" }).click();
  await skipThroughMore(page, overlay, "Skip to minute 2 ›");
  await expect(overlay.locator(".timer-ring-number")).toHaveText("2/9");

  const beeps = await recordedBeeps(page);
  // One minute beep for Start and one for the skipped-to minute, both played immediately.
  expect(beeps.filter((beep) => beep.frequency === 880 && beep.atSec <= 0.5)).toHaveLength(2);
  // What is still queued is the new schedule only: minute 3 at 60 s, minute 4 at 120 s, ...
  const pending = pendingTones(beeps);
  expect(dueTimes(pending, 880).slice(0, 3)).toEqual([60, 120, 180]);
  expect(dueTimes(pending, 660).slice(0, 3)).toEqual([57, 58, 59]);
  expectNoDoubleBeeps(pending);
});

test("closing the timer stops every pending tone", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  await overlay.getByRole("button", { name: "Start" }).click();
  expect(pendingTones(await recordedBeeps(page)).length).toBeGreaterThan(0);

  await overlay.getByRole("button", { name: "✕ Close" }).click();
  await expect(overlay).toBeHidden();

  expect(pendingTones(await recordedBeeps(page))).toEqual([]);
});

test("changing a stepper before Start leaves nothing queued", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start timer, Heavy bag finisher" }).click();
  const overlay = page.getByRole("dialog", { name: "Heavy bag timer" });
  await overlay.getByRole("button", { name: "Decrease rounds" }).click();

  expect(pendingTones(await recordedBeeps(page))).toEqual([]);
});

test("focus moves to a working control when the focused one becomes disabled", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start timer, Heavy bag finisher" }).click();
  const overlay = page.getByRole("dialog", { name: "Heavy bag timer" });

  await removeGearUp(overlay);

  // Rounds 5 -> 1: the decrease button disables itself, focus goes to its opposite.
  const decrease = overlay.getByRole("button", { name: "Decrease rounds" });
  for (let click = 0; click < 4; click += 1) await decrease.click();
  await expect(decrease).toBeDisabled();
  await expect(overlay.getByRole("button", { name: "Increase rounds" })).toBeFocused();

  // Skip through the only round: Skip disables itself on finish, focus goes to the primary button.
  await overlay.getByRole("button", { name: "Start" }).click();
  await skipThroughMore(page, overlay, "Finish ›");
  await expect(overlay.locator(".timer-phase")).toHaveText("DONE");
  await expect(overlay.getByRole("button", { name: "Done" })).toBeFocused();
});

test("a rest adjusted and started is remembered for the next open and the button label", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Rest 30s, Med ball slams" }).click();
  const overlay = page.getByRole("dialog", { name: "Rest timer" });
  await overlay.getByRole("button", { name: "Increase rest" }).click();
  await expect(overlay.locator(".timer-digits")).toHaveText("0:35");
  await overlay.getByRole("button", { name: "Start" }).click();
  await overlay.getByRole("button", { name: "✕ Close" }).click();
  await expect(overlay).toBeHidden();

  // The button label follows, and reopening starts at the remembered value.
  const restButton = page.getByRole("button", { name: "Rest 35s, Med ball slams" });
  await expect(restButton).toHaveText("Rest 35s");
  await restButton.click();
  await expect(page.getByRole("dialog", { name: "Rest timer" }).locator(".timer-digits")).toHaveText("0:35");
});

test("an adjusted rest that was never started is not remembered", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Rest 30s, Med ball slams" }).click();
  const overlay = page.getByRole("dialog", { name: "Rest timer" });
  await overlay.getByRole("button", { name: "Increase rest" }).click();
  await overlay.getByRole("button", { name: "✕ Close" }).click();

  await expect(page.getByRole("button", { name: "Rest 30s, Med ball slams" })).toHaveText("Rest 30s");
});

test("Skip during an EMOM moves to the next minute and round", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  await overlay.getByRole("button", { name: "Start" }).click();
  await expect(overlay.locator(".timer-ring-number")).toHaveText("1/9");

  // On an EMOM there is no visible Skip; it is tucked behind More ⋯.
  await expect(overlay.getByRole("button", { name: /^Skip/ })).toHaveCount(0);

  await skipThroughMore(page, overlay, "Skip to minute 2 ›");
  await expect(overlay.locator(".timer-ring-number")).toHaveText("2/9");
  await expect(overlay.locator(".timer-digits")).toHaveText("1:00");
});

test("a double tap on More ⋯ does not skip: the second tap only closes the row", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  await overlay.getByRole("button", { name: "Start" }).click();

  const more = overlay.getByRole("button", { name: "More ⋯" });
  await more.dblclick();
  await expect(overlay.locator(".timer-ring-number")).toHaveText("1/9");
  await expect(overlay.getByRole("button", { name: "Skip to minute 2 ›" })).toBeHidden();
  await expect(overlay.getByRole("button", { name: "More ⋯" })).toHaveAttribute("aria-expanded", "false");
});

test("More ⋯ opens a row above the controls, Less ⋯ and ✕ close it, and it closes by itself after 5 s", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  await overlay.getByRole("button", { name: "Start" }).click();

  const more = overlay.getByRole("button", { name: "More ⋯" });
  const revealed = overlay.getByRole("button", { name: "Skip to minute 2 ›" });
  await expect(revealed).toBeHidden();
  await expect(more).toHaveAttribute("aria-expanded", "false");

  // Opening: the row sits above the slot, and focus stays on the slot.
  await more.click();
  await expect(revealed).toBeVisible();
  const toggleName = overlay.getByRole("button", { name: "Less ⋯" });
  await expect(toggleName).toHaveAttribute("aria-expanded", "true");
  await expect(toggleName).toBeFocused();
  const revealedBox = await revealed.boundingBox();
  const slotBox = await toggleName.boundingBox();
  expect(revealedBox!.y + revealedBox!.height).toBeLessThanOrEqual(slotBox!.y);

  // Less ⋯ closes it.
  await toggleName.click();
  await expect(revealed).toBeHidden();

  // ✕ closes it too, and hands focus back to More ⋯.
  await overlay.getByRole("button", { name: "More ⋯" }).click();
  await overlay.getByRole("button", { name: "Close skip" }).click();
  await expect(revealed).toBeHidden();
  await expect(overlay.getByRole("button", { name: "More ⋯" })).toBeFocused();

  // Left alone, it closes by itself after 5 s.
  await overlay.getByRole("button", { name: "More ⋯" }).click();
  await expect(revealed).toBeVisible();
  await page.clock.runFor(4_000);
  await expect(revealed).toBeVisible();
  await page.clock.runFor(1_500);
  await expect(revealed).toBeHidden();
  await expect(overlay.getByRole("button", { name: "More ⋯" })).toBeVisible();
  await expect(overlay.locator(".timer-ring-number")).toHaveText("1/9");
});

test("the revealed Skip ignores a tap in its first 300 ms", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  await overlay.getByRole("button", { name: "Start" }).click();
  const nowMs = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(new Date(nowMs + 100));

  await overlay.getByRole("button", { name: "More ⋯" }).click();
  await overlay.getByRole("button", { name: "Skip to minute 2 ›" }).click();
  await expect(overlay.locator(".timer-ring-number")).toHaveText("1/9");
  await expect(overlay.getByRole("button", { name: "Skip to minute 2 ›" })).toBeVisible();

  await page.clock.runFor(350);
  await overlay.getByRole("button", { name: "Skip to minute 2 ›" }).click();
  await expect(overlay.locator(".timer-ring-number")).toHaveText("2/9");
  await expect(overlay.getByRole("button", { name: "More ⋯" })).toHaveAttribute("aria-expanded", "false");
});

test("on an interval timer More ⋯ then Skip work moves to the rest", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start timer, Heavy bag finisher" }).click();
  const overlay = page.getByRole("dialog", { name: "Heavy bag timer" });
  await removeGearUp(overlay);
  await overlay.getByRole("button", { name: "Start" }).click();
  await expect(overlay.locator(".timer-phase")).toHaveText("WORK");

  await skipThroughMore(page, overlay, "Skip work ›");
  await expect(overlay.locator(".timer-phase")).toHaveText("REST");
  await expect(overlay.getByRole("button", { name: "More ⋯" })).toHaveAttribute("aria-expanded", "false");
});

test("after the page was hidden for several segments, becoming visible shows the right later segment", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start timer, Heavy bag finisher" }).click();
  const overlay = page.getByRole("dialog", { name: "Heavy bag timer" });
  await removeGearUp(overlay);
  await overlay.getByRole("button", { name: "Start" }).click();

  // Hide the page and let the clock jump 70s (work 30, rest 30, work 10 into round 2) with no timers firing.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  });
  await page.clock.setSystemTime(new Date("2026-11-02T09:01:10"));
  await expect(overlay.locator(".timer-phase")).toHaveText("WORK");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });

  await expect(overlay.getByText("Round 2 of 5")).toBeVisible();
  await expect(overlay.locator(".timer-phase")).toHaveText("WORK");
  await expect(overlay.locator(".timer-digits")).toHaveText("0:20");
});

test("Log on an EMOM timer saves that minute, keeps the timer running, and shows on Today", async ({ page }) => {
  await openToday(page);

  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  await expect(overlay).toBeVisible();
  await overlay.getByRole("button", { name: "Start" }).click();

  // Minute 1 is the current round; logging it marks it done and the timer carries on running.
  await expect(overlay.getByText("Minute 1")).toBeVisible();
  const logMinuteOne = overlay.getByRole("button", { name: /^Log \d+ reps?$/ });
  await expect(logMinuteOne).toBeEnabled();
  await logMinuteOne.click();
  // Focus stays on the button after a log (it must not jump to Pause).
  await expect(overlay.getByRole("button", { name: /^Logged ✓ \d+ reps?$/ })).toBeFocused();

  await page.clock.runFor(61_000);
  await expect(overlay.locator(".timer-ring-number")).toHaveText("2/9");
  await expect(overlay.getByText("Minute 2")).toBeVisible();
  await expect(overlay.getByRole("button", { name: /^Log \d+ reps?$/ })).toBeEnabled();
  await overlay.getByRole("button", { name: /^Log \d+ reps?$/ }).click();

  // Closing the timer returns to Today, where the row now shows two of nine sets.
  await overlay.getByRole("button", { name: /Close/ }).click();
  await expect(overlay).toBeHidden();
  const pullUpRow = page.locator(".item-row").filter({ hasText: /Pull-ups/ }).first();
  await expect(pullUpRow.locator(".item-progress")).toContainText("2/9");

  // The sets are real: after a reload the row still shows them.
  await page.reload();
  await expect(page.locator(".item-row").filter({ hasText: /Pull-ups/ }).first().locator(".item-progress")).toContainText("2/9");
});

/** Opens the pull-up EMOM timer on Day 1 week 1 and starts it; returns the overlay. */
async function startPullUpEmom(page: Page): Promise<Locator> {
  await openToday(page);
  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  await expect(overlay).toBeVisible();
  await overlay.getByRole("button", { name: "Start" }).click();
  return overlay;
}

/** The saved reps of the pull-up EMOM, minute by minute, read from the stored log (null when nothing is saved). */
async function savedPullUpReps(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const logKey = Object.keys(window.localStorage).find((key) => key.includes("log"));
    const stored = logKey ? JSON.parse(window.localStorage.getItem(logKey) ?? "{}") : {};
    const sets: Array<{ exerciseId: string; setNumber: number; reps?: number }> = [];
    const collect = (node: unknown): void => {
      if (Array.isArray(node)) node.forEach(collect);
      else if (node && typeof node === "object") {
        const record = node as Record<string, unknown>;
        if (typeof record.exerciseId === "string" && typeof record.setNumber === "number") sets.push(record as never);
        else Object.values(record).forEach(collect);
      }
    };
    collect(stored);
    return sets.filter((set) => set.exerciseId.includes("pull")).sort((a, b) => a.setNumber - b.setNumber).map((set) => set.reps ?? -1);
  });
}

test("the EMOM rep stepper logs different reps for different minutes", async ({ page }) => {
  const overlay = await startPullUpEmom(page);
  const value = overlay.locator(".timer-log-value");

  // Minute 1 at the pre-fill, minute 2 at the pre-fill (the number just logged), minute 3 one lower.
  await expect(overlay.getByText("Minute 1")).toBeVisible();
  const prefill = Number(await value.textContent());
  await overlay.getByRole("button", { name: /^Log \d+ reps?$/ }).click();

  await page.clock.runFor(61_000);
  await expect(overlay.getByText("Minute 2")).toBeVisible();
  await expect(value).toHaveText(String(prefill));
  await overlay.getByRole("button", { name: /^Log \d+ reps?$/ }).click();

  await page.clock.runFor(60_000);
  await expect(overlay.getByText("Minute 3")).toBeVisible();
  await overlay.getByRole("button", { name: "Fewer reps" }).click();
  await expect(value).toHaveText(String(prefill - 1));
  // The stepper keeps its value across the timer's own redraws.
  await page.clock.runFor(1_000);
  await expect(value).toHaveText(String(prefill - 1));
  await overlay.getByRole("button", { name: `Log ${prefill - 1} reps` }).click();

  await overlay.getByRole("button", { name: /Close/ }).click();
  await page.reload();

  expect(await savedPullUpReps(page)).toEqual([prefill, prefill, prefill - 1]);
  await expect(page.locator(".item-row").filter({ hasText: /Pull-ups/ }).first().locator(".item-progress")).toContainText("3/9");
});

test("on a logged EMOM minute, changing the stepper and tapping Update changes the saved reps", async ({ page }) => {
  const overlay = await startPullUpEmom(page);
  const value = overlay.locator(".timer-log-value");

  const prefill = Number(await value.textContent());
  await overlay.getByRole("button", { name: /^Log \d+ reps?$/ }).click();
  await expect(overlay.getByRole("button", { name: `Logged ✓ ${prefill} reps` })).toBeVisible();

  await overlay.getByRole("button", { name: "More reps" }).click();
  await expect(overlay.getByRole("button", { name: `Update to ${prefill + 1} reps` })).toBeVisible();
  await overlay.getByRole("button", { name: `Update to ${prefill + 1} reps` }).click();
  await expect(overlay.getByRole("button", { name: `Logged ✓ ${prefill + 1} reps` })).toBeVisible();

  await overlay.getByRole("button", { name: /Close/ }).click();
  expect(await savedPullUpReps(page)).toEqual([prefill + 1]);
});

test("the 250ms redraws do not rewrite the stepper value, so a screen reader is not told it again", async ({ page }) => {
  const overlay = await startPullUpEmom(page);
  await overlay.getByRole("button", { name: "More reps" }).click();

  await overlay.locator(".timer-log-value").evaluate((node) => {
    const scope = window as unknown as { __valueMutations: number };
    scope.__valueMutations = 0;
    new MutationObserver((records) => { scope.__valueMutations += records.length; })
      .observe(node, { childList: true, characterData: true, subtree: true });
  });

  await page.clock.runFor(3_000);
  expect(await page.evaluate(() => (window as unknown as { __valueMutations: number }).__valueMutations)).toBe(0);
});

test("the EMOM stepper stops at 0 and the Log button names a single rep", async ({ page }) => {
  const overlay = await startPullUpEmom(page);
  const fewer = overlay.getByRole("button", { name: "Fewer reps" });

  while (await fewer.isEnabled()) await fewer.click();
  await expect(overlay.locator(".timer-log-value")).toHaveText("0");
  await expect(overlay.getByRole("button", { name: "Log 0 reps" })).toBeVisible();

  await overlay.getByRole("button", { name: "More reps" }).click();
  await expect(overlay.getByRole("button", { name: "Log 1 rep" })).toBeVisible();
});

/** The minute chip with this accessible-name prefix, e.g. "Minute 3". */
function minuteChip(overlay: Locator, minute: number): Locator {
  return overlay.getByRole("button", { name: new RegExp(`^Minute ${minute}, `) });
}

test("minute chips: fill a forgotten minute from the timer, then the row goes straight back to the clock minute", async ({ page }) => {
  const overlay = await startPullUpEmom(page);
  const prefill = Number(await overlay.locator(".timer-log-value").textContent());
  await expect(overlay.getByText("total")).toBeHidden();

  // Minutes 1 and 2 are logged at the pre-fill, then the clock runs on to minute 4 without minute 3.
  await overlay.getByRole("button", { name: /^Log \d+ reps?$/ }).click();
  await expect(minuteChip(overlay, 1)).toHaveAccessibleName(`Minute 1, ${prefill} reps`);
  await expect(overlay.getByText(`${prefill} total`)).toBeVisible();
  await page.clock.runFor(61_000);
  await overlay.getByRole("button", { name: /^Log \d+ reps?$/ }).click();
  await page.clock.runFor(120_000);
  await expect(overlay.getByText("Minute 4")).toBeVisible();
  await expect(minuteChip(overlay, 3)).toHaveAccessibleName("Minute 3, not logged");
  await expect(minuteChip(overlay, 4)).toHaveAttribute("aria-pressed", "true");

  // Tap minute 3, change the number, log it. The log row says Minute 3 and is held there across the clock's redraws (the pick is unsaved).
  await minuteChip(overlay, 3).click();
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 3");
  await expect(minuteChip(overlay, 3)).toHaveAttribute("aria-pressed", "true");
  await overlay.getByRole("button", { name: "Fewer reps" }).click();
  await page.clock.runFor(1_000);
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 3");
  await overlay.getByRole("button", { name: `Log ${prefill - 1} reps` }).click();

  await expect(minuteChip(overlay, 3)).toHaveAccessibleName(`Minute 3, ${prefill - 1} reps`);
  await expect(minuteChip(overlay, 3)).toHaveText(String(prefill - 1));
  await expect(overlay.getByText(`${prefill * 3 - 1} total`)).toBeVisible();

  // The save released the hold: the row is back on minute 4, and the next Log tap logs minute 4.
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 4");
  await expect(minuteChip(overlay, 4)).toHaveAttribute("aria-pressed", "true");
  await expect(minuteChip(overlay, 4)).toHaveAccessibleName("Minute 4, not logged");
  const minuteFourReps = Number(await overlay.locator(".timer-log-value").textContent());
  await overlay.getByRole("button", { name: /^Log \d+ reps?$/ }).click();
  await expect(minuteChip(overlay, 4)).toHaveAccessibleName(`Minute 4, ${minuteFourReps} reps`);

  // Minute 5 starts: the row follows the clock.
  await page.clock.runFor(60_000);
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 5");
  await expect(minuteChip(overlay, 5)).toHaveAttribute("aria-pressed", "true");
  await expect(minuteChip(overlay, 3)).toHaveAttribute("aria-pressed", "false");

  await overlay.getByRole("button", { name: /Close/ }).click();
  expect(await savedPullUpReps(page)).toEqual([prefill, prefill, prefill - 1, minuteFourReps]);
});

test("minute chips: an unsaved chip pick stays held when the next minute starts, until it is saved", async ({ page }) => {
  const overlay = await startPullUpEmom(page);
  await page.clock.runFor(1_000);

  await minuteChip(overlay, 3).click();
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 3");

  // Minute 2 starts: the hold keeps the row on minute 3.
  await page.clock.runFor(60_000);
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 3");

  // Tapping the chip of the clock's minute releases the hold.
  await minuteChip(overlay, 2).click();
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 2");
  await expect(minuteChip(overlay, 2)).toHaveAttribute("aria-pressed", "true");
});

test("minute chips: an unsaved stepper edit survives the minute change, and saving puts the row on the clock minute", async ({ page }) => {
  const overlay = await startPullUpEmom(page);
  const value = overlay.locator(".timer-log-value");
  const prefill = Number(await value.textContent());

  // 3 seconds left in minute 1: edit the number twice, then let the beep pass.
  await page.clock.runFor(57_000);
  await overlay.getByRole("button", { name: "More reps" }).click();
  await overlay.getByRole("button", { name: "More reps" }).click();
  await page.clock.runFor(5_000);

  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 1");
  await expect(value).toHaveText(String(prefill + 2));

  await overlay.getByRole("button", { name: `Log ${prefill + 2} reps` }).click();
  await expect(minuteChip(overlay, 1)).toHaveAccessibleName(`Minute 1, ${prefill + 2} reps`);
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 2");

  await overlay.getByRole("button", { name: /Close/ }).click();
  expect(await savedPullUpReps(page)).toEqual([prefill + 2]);
});

test("minute chips: a chip picked before Start does not carry into minute 1", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });

  await minuteChip(overlay, 5).click();
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 5");

  await overlay.getByRole("button", { name: "Start" }).click();
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 1");
  await expect(minuteChip(overlay, 1)).toHaveAttribute("aria-pressed", "true");
  await page.clock.runFor(1_000);
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 1");
});

test("minute chips: tapping a logged earlier minute and tapping Update fixes it, and the total follows", async ({ page }) => {
  const overlay = await startPullUpEmom(page);
  const prefill = Number(await overlay.locator(".timer-log-value").textContent());

  await overlay.getByRole("button", { name: /^Log \d+ reps?$/ }).click();
  await page.clock.runFor(61_000);
  await overlay.getByRole("button", { name: /^Log \d+ reps?$/ }).click();
  await expect(overlay.getByText(`${prefill * 2} total`)).toBeVisible();

  await minuteChip(overlay, 1).click();
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 1");
  await expect(overlay.getByRole("button", { name: `Logged ✓ ${prefill} reps` })).toBeVisible();
  await overlay.getByRole("button", { name: "More reps" }).click();
  await overlay.getByRole("button", { name: `Update to ${prefill + 1} reps` }).click();

  await expect(minuteChip(overlay, 1)).toHaveAccessibleName(`Minute 1, ${prefill + 1} reps`);
  await expect(overlay.getByText(`${prefill * 2 + 1} total`)).toBeVisible();

  await overlay.getByRole("button", { name: /Close/ }).click();
  expect(await savedPullUpReps(page)).toEqual([prefill + 1, prefill]);
});

test("minute chips: a minute skipped on the log screen shows as skipped, and logging it from the timer clears the skip", async ({ page }) => {
  await openToday(page);
  const pullUpRow = page.locator(".item-row").filter({ hasText: /Pull-ups/ }).first();
  await pullUpRow.locator(".item-open").click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("link", { name: "Back to Today", exact: true }).click();
  await expect(pullUpRow.locator(".item-progress")).toContainText("1 skipped");

  // Chips work before Start: minute 1 is skipped, and logging it from the ready timer replaces the skip.
  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  await expect(minuteChip(overlay, 1)).toHaveAccessibleName("Minute 1, skipped");
  await expect(minuteChip(overlay, 1)).toHaveText("skip");
  await minuteChip(overlay, 2).click();
  await expect(overlay.locator(".timer-log-minute")).toHaveText("Minute 2");
  await minuteChip(overlay, 1).click();
  await overlay.getByRole("button", { name: /^Log \d+ reps?$/ }).click();
  await expect(minuteChip(overlay, 1)).toHaveAccessibleName(/^Minute 1, \d+ reps?$/);

  await overlay.getByRole("button", { name: /Close/ }).click();
  await expect(pullUpRow.locator(".item-progress")).not.toContainText("skipped");
  await expect(pullUpRow.locator(".item-progress")).toContainText("1/9");
});

test.describe("on an iPhone SE sized screen", () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test("the EMOM timer fits without scrolling, Pause, More and Log included", async ({ page }) => {
    const overlay = await startPullUpEmom(page);
    await page.clock.runFor(1_000);

    const viewportHeight = 667;
    // Log a minute first so the total line is drawn too; the nine chips must all be on screen.
    await overlay.getByRole("button", { name: /^Log \d+ reps?$/ }).click();
    await expect(overlay.locator(".timer-chips-total")).toBeVisible();
    const chips = overlay.locator(".timer-chip");
    expect(await chips.count()).toBe(9);
    for (const chip of await chips.all()) {
      const box = await chip.boundingBox();
      expect(box, "chip is drawn").not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(375);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewportHeight);
      expect(box!.height).toBeGreaterThanOrEqual(36);
    }
    const totalBox = await overlay.locator(".timer-chips-total").boundingBox();
    expect(totalBox!.y + totalBox!.height).toBeLessThanOrEqual(viewportHeight);

    for (const name of [/Pause/, /^More ⋯$/, /^Logged ✓ \d+ reps?$/, /Close/]) {
      const box = await overlay.getByRole("button", { name }).boundingBox();
      expect(box, `${name} is drawn`).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewportHeight);
    }

    // A gap between Log and Pause, so a low tap on Log cannot hit Pause; the saved state is the quiet grey, not the primary blue.
    const logBox = await overlay.getByRole("button", { name: /^Logged ✓ \d+ reps?$/ }).boundingBox();
    const pauseBox = await overlay.getByRole("button", { name: /Pause/ }).boundingBox();
    expect(pauseBox!.y - (logBox!.y + logBox!.height)).toBeGreaterThanOrEqual(8);
    await expect(overlay.locator(".timer-log-button")).toHaveClass(/timer-log-button-logged/);

    const overflow = await overlay.evaluate((node) => ({ scroll: node.scrollHeight, client: node.clientHeight }));
    expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);
  });
});

test.describe("on a 320 x 568 screen (iPhone SE, first generation)", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  /** Asserts the overlay does not scroll and every named control and all nine chips lie inside the viewport. */
  async function expectEmomFits(overlay: Locator, controlNames: RegExp[]): Promise<void> {
    const overflow = await overlay.evaluate((node) => ({ scroll: node.scrollHeight, client: node.clientHeight }));
    expect(overflow.scroll).toBeLessThanOrEqual(overflow.client);

    const boxes = [];
    const chips = overlay.locator(".timer-chip");
    expect(await chips.count()).toBe(9);
    for (const chip of await chips.all()) boxes.push(await chip.boundingBox());
    for (const name of controlNames) boxes.push(await overlay.getByRole("button", { name }).boundingBox());

    for (const box of boxes) {
      expect(box, "control is drawn").not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(320);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(568);
    }

    // All nine chips on one row, and tall enough to tap.
    const chipBoxes = boxes.slice(0, 9);
    expect(new Set(chipBoxes.map((box) => Math.round(box!.y))).size).toBe(1);
    for (const box of chipBoxes) expect(box!.height).toBeGreaterThanOrEqual(36);
  }

  test("the 9-minute EMOM fits without scrolling when ready, running and finished", async ({ page }) => {
    await openToday(page);
    await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
    const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
    await expect(overlay).toBeVisible();
    await expectEmomFits(overlay, [/^Start$/, /^More ⋯$/, /^Log \d+ reps?$/, /Close/]);

    await overlay.getByRole("button", { name: "Start" }).click();
    await page.clock.runFor(1_000);
    await overlay.getByRole("button", { name: /^Log \d+ reps?$/ }).click();
    await expect(overlay.locator(".timer-chips-total")).toBeVisible();
    await expectEmomFits(overlay, [/Pause/, /^More ⋯$/, /^Logged ✓ \d+ reps?$/, /Close/]);

    // Opening the reveal row overlays the space above the controls: nothing moves, nothing scrolls, the row is on screen.
    const moreBefore = await overlay.getByRole("button", { name: /^More ⋯$/ }).boundingBox();
    await overlay.getByRole("button", { name: /^More ⋯$/ }).click();
    const rowBox = await overlay.getByRole("button", { name: "Skip to minute 2 ›" }).boundingBox();
    expect(rowBox!.y).toBeGreaterThanOrEqual(0);
    expect(rowBox!.x + rowBox!.width).toBeLessThanOrEqual(320);
    const moreAfter = await overlay.getByRole("button", { name: /^Less ⋯$/ }).boundingBox();
    expect(moreAfter).toEqual(moreBefore);
    await expectEmomFits(overlay, [/Pause/, /^Less ⋯$/, /Close skip/, /^Logged ✓ \d+ reps?$/, /Close$/]);
    await overlay.getByRole("button", { name: "Close skip" }).click();

    await page.clock.runFor(9 * 60_000);
    await expect(overlay.getByRole("button", { name: "Done" })).toBeVisible();
    const finishedOverflow = await overlay.evaluate((node) => ({ scroll: node.scrollHeight, client: node.clientHeight }));
    expect(finishedOverflow.scroll).toBeLessThanOrEqual(finishedOverflow.client);
    const doneBox = await overlay.getByRole("button", { name: "Done" }).boundingBox();
    expect(doneBox!.y + doneBox!.height).toBeLessThanOrEqual(568);
  });
});

test("after a set, Today scrolls to the next unfinished exercise, not the top", async ({ page }) => {
  await openToday(page);

  const rows = page.locator(".item-row");
  const workedIndex = 2;
  const nextIndex = workedIndex + 1;
  expect(await rows.count()).toBeGreaterThan(nextIndex);

  // Scroll down to the exercise, open it, and log one set.
  await rows.nth(workedIndex).scrollIntoViewIfNeeded();
  await rows.nth(workedIndex).locator(".item-open").click();
  await page.getByRole("button", { name: /✓ Log set/ }).click();
  const restDialog = page.getByRole("dialog", { name: "Rest timer" });
  if (await restDialog.isVisible()) await restDialog.getByRole("button", { name: "✕ Close" }).click();

  // Back on Today, the next exercise is on screen, not the top of the day.
  await page.getByRole("link", { name: "Back to Today", exact: true }).click();
  await expect(rows.nth(nextIndex)).toBeInViewport();
});

/**
 * Asserts that, with the reveal row open, a tap on each named control of the
 * overlay still lands on that control: `document.elementFromPoint` at its
 * left, centre and right returns the control itself (or something inside it),
 * never the row. This is the guard against a stray More ⋯ tap turning the
 * next tap on Log into a skip.
 */
async function expectControlsNotCoveredByRow(overlay: Locator, controlNames: Array<string | RegExp>): Promise<void> {
  for (const name of controlNames) {
    const button = overlay.getByRole("button", { name });
    const box = (await button.boundingBox())!;
    expect(box, `${name} is drawn`).not.toBeNull();

    for (const fraction of [0.15, 0.5, 0.85]) {
      const isOnButton = await button.evaluate(
        (node, point) => {
          const hit = document.elementFromPoint(point.x, point.y);
          return hit !== null && node.contains(hit);
        },
        { x: box.x + box.width * fraction, y: box.y + box.height / 2 },
      );
      expect(isOnButton, `${name} at ${fraction} of its width is hit by a tap`).toBe(true);
    }
  }
}

/** Asserts the open reveal row lies fully inside the viewport. */
async function expectRevealRowOnScreen(page: Page, overlay: Locator): Promise<void> {
  const rowBox = (await overlay.locator(".timer-reveal").boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(rowBox.x).toBeGreaterThanOrEqual(0);
  expect(rowBox.y).toBeGreaterThanOrEqual(0);
  expect(rowBox.x + rowBox.width).toBeLessThanOrEqual(viewport.width);
  expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(viewport.height);
}

/** The open row on a running EMOM must leave Log, − and + tappable, and sit fully on screen. */
async function expectEmomRowClearOfLogRow(page: Page): Promise<void> {
  const overlay = await startPullUpEmom(page);
  await page.clock.runFor(1_000);
  await overlay.getByRole("button", { name: "More ⋯" }).click();
  await expect(overlay.getByRole("button", { name: "Skip to minute 2 ›" })).toBeVisible();

  await expectRevealRowOnScreen(page, overlay);
  await expectControlsNotCoveredByRow(overlay, [/^Log \d+ reps?$/, "Fewer reps", "More reps", /Pause/]);
}

test("on an EMOM the open More ⋯ row does not cover Log, the stepper or Pause (iPhone 13)", async ({ page }) => {
  await expectEmomRowClearOfLogRow(page);
});

test.describe("on a 320 x 568 screen with the More ⋯ row open", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("on an EMOM the row does not cover Log, the stepper or Pause", async ({ page }) => {
    await expectEmomRowClearOfLogRow(page);
  });
});

test("on the heavy bag timer the open More ⋯ row does not cover Log set or Pause", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start timer, Heavy bag finisher" }).click();
  const overlay = page.getByRole("dialog", { name: "Heavy bag timer" });
  await removeGearUp(overlay);
  await overlay.getByRole("button", { name: "Start" }).click();
  await overlay.getByRole("button", { name: "More ⋯" }).click();
  await expect(overlay.getByRole("button", { name: "Skip work ›" })).toBeVisible();

  await expectRevealRowOnScreen(page, overlay);
  await expectControlsNotCoveredByRow(overlay, [/Pause/, /^Log set \d+/]);
});

test("a revealed Skip tapped just after the next minute began does not skip the new minute", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start EMOM, Pull-ups" }).click();
  const overlay = page.getByRole("dialog", { name: "Pull-ups EMOM timer" });
  const nowMs = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(new Date(nowMs + 100));
  await overlay.getByRole("button", { name: "Start" }).click();

  // Open the row near the end of minute 1 and let the 300 ms tap guard pass.
  await page.clock.runFor(59_000);
  await overlay.getByRole("button", { name: "More ⋯" }).click();
  await page.clock.runFor(400);
  await expect(overlay.locator(".timer-ring-number")).toHaveText("1/9");

  // Minute 2 begins, but no timer fires before the tap (the render loop has not noticed yet).
  await page.clock.setSystemTime(new Date(nowMs + 100 + 60_050));
  await overlay.locator(".timer-reveal-skip").click();

  await expect(overlay.locator(".timer-ring-number")).toHaveText("2/9");
  await expect(overlay.locator(".timer-reveal")).toBeHidden();
});

test("a row opened in a paused gear-up does not come back after Resume and Pause", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Start timer, Heavy bag finisher" }).click();
  const overlay = page.getByRole("dialog", { name: "Heavy bag timer" });
  await overlay.getByRole("button", { name: "Start" }).click();
  await expect(overlay.locator(".timer-phase")).toHaveText("GEAR UP");

  await overlay.getByRole("button", { name: /Pause/ }).click();
  await overlay.getByRole("button", { name: "More ⋯" }).click();
  await expect(overlay.getByRole("button", { name: "Skip gear-up ›" })).toBeVisible();

  // Resume: the slot becomes "Ready ›" and the row must be gone, not just hidden behind it.
  await overlay.getByRole("button", { name: /Resume/ }).click();
  await expect(overlay.getByRole("button", { name: "Ready, start round 1" })).toBeVisible();
  await expect(overlay.locator(".timer-reveal")).toBeHidden();

  await overlay.getByRole("button", { name: /Pause/ }).click();
  await expect(overlay.getByRole("button", { name: "More ⋯" })).toHaveAttribute("aria-expanded", "false");
  await expect(overlay.locator(".timer-reveal")).toBeHidden();
});
