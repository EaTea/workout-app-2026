import { expect, test, type Page } from "@playwright/test";

/**
 * The Day 5 vernacular step ladder lists its steps: start date 2 Nov 2026, so
 * 6 Nov is week 1 day 5. The clock starts at noon that day.
 */

const STEPS = [
  "Charleston", "Suzie Q", "Fall Off the Log", "Boogie Back", "Boogie Forward", "Apple Jacks",
  "Shorty George", "Tacky Annie", "Truckin'", "Scarecrow", "Mess Around", "Kick-Ball-Change",
];

/** The row's one line: "1 Charleston · 2 Suzie Q · ...", with no-break hyphens inside names. */
const NUMBERED_LINE = STEPS.map((step, index) => `${index + 1} ${step.replaceAll("-", "\u2011")}`).join(" · ");

/** Saves settings before the app first loads and starts the clock at noon on 6 Nov. */
async function seedOnWeekOneDayFive(page: Page): Promise<void> {
  await page.addInitScript((settings) => {
    if (window.localStorage.getItem("explosive-endurance.settings") === null) {
      window.localStorage.setItem("explosive-endurance.settings", JSON.stringify(settings));
    }
  }, { version: 1, startDate: "2026-11-02", maxReps: { pull_up: 12, dip: 15 } });
  await page.clock.install({ time: new Date("2026-11-06T12:00:00") });
}

/** The ladder's row, on Today or a day plan. */
function ladderRow(page: Page) {
  return page.locator(".item-row", { hasText: "Vernacular step ladder" });
}

/** The page's scroll width, which must not exceed the 375px viewport. */
function scrollWidth(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth);
}

/** The steps line spans most of its row, not a narrow column beside the dose. */
async function expectFullWidthSteps(page: Page): Promise<void> {
  const rowBox = (await ladderRow(page).boundingBox())!;
  const lineBox = (await ladderRow(page).locator(".item-step-sequence").boundingBox())!;

  expect(lineBox.width).toBeGreaterThanOrEqual(rowBox.width * 0.8);
}

test("the ladder's row, day plan and log screen list its 12 steps in order at 375px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await seedOnWeekOneDayFive(page);
  await page.goto("/");

  await expect(ladderRow(page).locator(".item-step-sequence")).toHaveText(NUMBERED_LINE);
  await expectFullWidthSteps(page);
  expect(await scrollWidth(page)).toBeLessThanOrEqual(375);

  await page.goto("/#/plan/5/1");
  await expect(page.getByText("Day 5 · Week 1 of 8")).toBeVisible();
  await expect(ladderRow(page).locator(".item-step-sequence")).toHaveText(NUMBERED_LINE);
  await expectFullWidthSteps(page);
  expect(await scrollWidth(page)).toBeLessThanOrEqual(375);

  await page.goto("/");
  await ladderRow(page).locator(".item-open").click();
  await expect(page.getByRole("list", { name: "Steps in order" }).getByRole("listitem")).toHaveText(STEPS);
  await expect(page.locator("ol.log-step-sequence")).toBeVisible();
  expect(await scrollWidth(page)).toBeLessThanOrEqual(375);
});

test("the log screen opens at the top, even from far down Today", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await seedOnWeekOneDayFive(page);
  await page.goto("/");
  await ladderRow(page).locator(".item-open").scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  await ladderRow(page).locator(".item-open").click();

  const firstStep = page.getByRole("list", { name: "Steps in order" }).getByRole("listitem").first();
  await expect(firstStep).toHaveText("Charleston");
  for (const target of [page.getByRole("heading", { level: 1 }), firstStep]) {
    const box = (await target.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(740);
  }
});
