import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/**
 * The drawn-steps drill on Day 5 of weeks 3 and 7: start date 2 Nov 2026, so
 * 20 Nov is week 3 day 5. The clock starts at noon that day.
 */

/** The names the drill draws from, read from the shipped program so editing the list needs no test change. */
const POOL: string[] = JSON.parse(readFileSync("public/program.json", "utf-8"))
  .days.find((day: { day: number }) => day.day === 5)
  .blocks.flatMap((block: { items: { drawSteps?: { from: string[] } }[] }) => block.items)
  .find((item: { drawSteps?: unknown }) => item.drawSteps !== undefined).drawSteps.from;

/** Saves settings before the app first loads and starts the clock at noon on 20 Nov. */
async function seedOnWeekThreeDayFive(page: Page): Promise<void> {
  await page.addInitScript((settings) => {
    if (window.localStorage.getItem("explosive-endurance.settings") === null) {
      window.localStorage.setItem("explosive-endurance.settings", JSON.stringify(settings));
    }
  }, { version: 1, startDate: "2026-11-02", maxReps: { pull_up: 12, dip: 15 } });
  await page.clock.install({ time: new Date("2026-11-20T12:00:00") });
}

/** The drawn-steps lines of the drill's row, one per song ("Song 1: ...", "Song 2: ..."). */
function stepsLines(page: Page) {
  return page.locator(".item-row", { hasText: "Drawn steps in AABA" }).locator(".item-drawn-steps");
}

test("week 3 day 5 shows 1 to 3 drawn steps per song, the same after a reload, on the day plan and on a combined day", async ({ page }) => {
  await seedOnWeekThreeDayFive(page);
  await page.goto("/");

  await expect(stepsLines(page)).toHaveText([/^Song 1: /, /^Song 2: /]);
  const shown = await stepsLines(page).allTextContents();
  for (const line of shown) {
    const steps = line.replace(/^Song \d: /, "").split(" · ");
    expect(steps.length).toBeGreaterThanOrEqual(1);
    expect(steps.length).toBeLessThanOrEqual(3);
    for (const step of steps) expect(POOL).toContain(step);
  }

  await page.reload();
  await expect(stepsLines(page)).toHaveText(shown);

  await page.getByRole("button", { name: "Short on time? Add Day 6 to today" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("+");
  await expect(stepsLines(page)).toHaveText(shown);

  await page.goto("/#/plan/5/3");
  await expect(page.getByText("Day 5 · Week 3 of 8")).toBeVisible();
  await expect(stepsLines(page)).toHaveText(shown);
});

test("finishing week 3 day 5 the next day carries only song 2, with the steps it showed", async ({ page }) => {
  await seedOnWeekThreeDayFive(page);
  await page.goto("/");
  await expect(stepsLines(page)).toHaveText([/^Song 1: /, /^Song 2: /]);
  const songTwo = (await stepsLines(page).allTextContents())[1]!;

  // Log song 1 only, then come back the next day.
  await page.locator(".item-row", { hasText: "Drawn steps in AABA" }).locator(".item-open").click();
  await page.getByRole("button", { name: /^✓ Log set/ }).click();
  await expect(page.locator(".log-set-row").first()).toBeVisible();
  const restTimer = page.getByRole("dialog", { name: "Rest timer" });
  if (await restTimer.isVisible()) await restTimer.getByRole("button", { name: "✕ Close" }).click();
  await page.clock.setSystemTime(new Date("2026-11-21T12:00:00"));
  await page.goto("/");
  await page.reload();

  await page.getByRole("button", { name: /^Finish Day 5 today/ }).click();

  await expect(stepsLines(page)).toHaveText([songTwo]);
});

/** Closes the rest timer that logging a set may open, so the screen under it can be used. */
async function closeRestTimer(page: Page): Promise<void> {
  // Wait for the log screen to settle after "Log set" before asking whether the timer opened.
  await expect(page.locator(".log-set-row").first()).toBeVisible();
  const restTimer = page.getByRole("dialog", { name: "Rest timer" });
  if (await restTimer.isVisible()) await restTimer.getByRole("button", { name: "✕ Close" }).click();
}

test("the drill's log screen shows each set's song steps, and on a finish only song 2's", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await seedOnWeekThreeDayFive(page);
  await page.goto("/");
  await expect(stepsLines(page)).toHaveText([/^Song 1: /, /^Song 2: /]);
  const shown = await stepsLines(page).allTextContents();

  // Set 1 is open and set 2 collapsed: both carry their line.
  await page.locator(".item-row", { hasText: "Drawn steps in AABA" }).locator(".item-open").click();
  const logSteps = page.locator(".log-set-steps");
  await expect(logSteps).toHaveText(shown);
  await expect(page.locator(".log-set-current .log-set-steps")).toHaveText(shown[0]!);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  // The collapsed row's accessible name replaces its text, so it repeats the steps.
  await expect(page.getByRole("button", { name: `Set 2, not done, tap to log. ${shown[1]!}`, exact: true })).toBeVisible();

  // Logging song 1 collapses its row and opens song 2; the lines stay with their rows.
  await page.getByRole("button", { name: /^✓ Log set/ }).click();
  await closeRestTimer(page);
  await expect(page.locator(".log-set-logged .log-set-steps")).toHaveText(shown[0]!);
  await expect(page.locator(".log-set-current .log-set-steps")).toHaveText(shown[1]!);

  // The next day, the finished part's only row is song 2.
  await page.clock.setSystemTime(new Date("2026-11-21T12:00:00"));
  await page.goto("/");
  await page.reload();
  await page.getByRole("button", { name: /^Finish Day 5 today/ }).click();
  await page.locator(".item-row", { hasText: "Drawn steps in AABA" }).locator(".item-open").click();
  await expect(logSteps).toHaveText([shown[1]!]);
});

test("a skipped song keeps its steps on its log screen row", async ({ page }) => {
  await seedOnWeekThreeDayFive(page);
  await page.goto("/");
  await expect(stepsLines(page)).toHaveText([/^Song 1: /, /^Song 2: /]);
  const shown = await stepsLines(page).allTextContents();

  await page.locator(".item-row", { hasText: "Drawn steps in AABA" }).locator(".item-open").click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.locator(".log-set-skipped .log-set-steps")).toHaveText(shown[0]!);
  await expect(page.locator(".log-set-current .log-set-steps")).toHaveText(shown[1]!);
});

test("with song 2 done first, the finish's only log row is Set 1 and says Song 1", async ({ page }) => {
  await seedOnWeekThreeDayFive(page);
  await page.goto("/");
  await expect(stepsLines(page)).toHaveText([/^Song 1: /, /^Song 2: /]);
  const shown = await stepsLines(page).allTextContents();

  // Open song 2's row and log it, leaving song 1 undone.
  await page.locator(".item-row", { hasText: "Drawn steps in AABA" }).locator(".item-open").click();
  await page.getByRole("button", { name: /^Set 2, not done, tap to log/ }).click();
  await expect(page.locator(".log-set-current .log-set-steps")).toHaveText(shown[1]!);
  await page.getByRole("button", { name: /^✓ Log set/ }).click();
  await closeRestTimer(page);

  // The next day, the finish carries song 1 only, on Today and on the log screen.
  await page.clock.setSystemTime(new Date("2026-11-21T12:00:00"));
  await page.goto("/");
  await page.reload();
  await page.getByRole("button", { name: /^Finish Day 5 today/ }).click();
  await expect(stepsLines(page)).toHaveText([shown[0]!]);
  await page.locator(".item-row", { hasText: "Drawn steps in AABA" }).locator(".item-open").click();
  await expect(page.locator(".log-set-steps")).toHaveText([shown[0]!]);
});
