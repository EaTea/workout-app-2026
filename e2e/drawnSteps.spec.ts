import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

/**
 * The drawn-steps drill on Day 5 of weeks 3 and 7: start date 2 Nov 2026, so
 * 20 Nov is week 3 day 5. The clock is fixed at noon that day.
 */

/** The names the drill draws from, read from the shipped program so editing the list needs no test change. */
const POOL: string[] = JSON.parse(readFileSync("public/program.json", "utf-8"))
  .days.find((day: { day: number }) => day.day === 5)
  .blocks.flatMap((block: { items: { drawSteps?: { from: string[] } }[] }) => block.items)
  .find((item: { drawSteps?: unknown }) => item.drawSteps !== undefined).drawSteps.from;

/** Saves settings before the app first loads and fixes the clock at noon on 20 Nov. */
async function seedOnWeekThreeDayFive(page: Page): Promise<void> {
  await page.addInitScript((settings) => {
    if (window.localStorage.getItem("explosive-endurance.settings") === null) {
      window.localStorage.setItem("explosive-endurance.settings", JSON.stringify(settings));
    }
  }, { version: 1, startDate: "2026-11-02", maxReps: { pull_up: 12, dip: 15 } });
  await page.clock.install({ time: new Date("2026-11-20T12:00:00") });
}

/** The drawn-steps line of the drill's row ("Today's steps: ..." on Today, "Steps: ..." on a day plan). */
function stepsLine(page: Page) {
  return page.locator(".item-row", { hasText: "Drawn steps in AABA" }).locator(".item-drawn-steps");
}

test("week 3 day 5 shows 1 to 3 drawn steps, the same after a reload, on the day plan and on a combined day", async ({ page }) => {
  await seedOnWeekThreeDayFive(page);
  await page.goto("/");

  await expect(stepsLine(page)).toHaveText(/^Today's steps: /);
  const shown = (await stepsLine(page).textContent())!;
  const steps = shown.replace("Today's steps: ", "").split(" · ");
  expect(steps.length).toBeGreaterThanOrEqual(1);
  expect(steps.length).toBeLessThanOrEqual(3);
  for (const step of steps) expect(POOL).toContain(step);

  await page.reload();
  await expect(stepsLine(page)).toHaveText(shown);

  await page.getByRole("button", { name: "Short on time? Add Day 6 to today" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("+");
  await expect(stepsLine(page)).toHaveText(shown);

  await page.goto("/#/plan/5/3");
  await expect(page.getByText("Day 5 · Week 3 of 8")).toBeVisible();
  // The day plan may be for another date, so it says "Steps:", not "Today's steps:".
  await expect(stepsLine(page)).toHaveText(shown.replace("Today's steps: ", "Steps: "));
});
