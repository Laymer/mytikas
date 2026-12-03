import { expect, type Page } from "@playwright/test";

export async function checkCalendarEdges(page: Page) {
  const planner = page.locator("#planner");
  const grid = page.locator("#agenda");
  const cell = (day: number, time: string) => grid.locator(`.slot[data-day="${day}"][data-time="${time}"]`);

  // Only supply the initial week and zone. Each read, edit and copy uses the
  // real authenticated routes and the database attached to this browser run.
  async function openWeek(week: string, zone: string, query = "") {
    await page.route(url => url.pathname === "/api/raid-availability/week" && !url.searchParams.has("week"), route => {
      const url = new URL(route.request().url());
      url.searchParams.set("week", week);
      url.searchParams.set("timeZone", zone);
      return route.continue({url: url.href});
    }, {times: 1});
    await page.goto(new URL("/availability.html" + query, page.url()).href);
    await expect(page.locator("#zone")).toHaveValue(zone);
    await expect(page.locator(`#preferences input[data-week="${week}"]`)).toHaveCount(3);
    await expect(planner).toBeEnabled();
  }
  async function save() {
    await page.locator("#scope").selectOption("dated");
    await page.locator("#save").click();
    await expect(page.locator("#selection")).toContainText("Availability saved");
    await expect(planner).toBeEnabled();
  }

  // The suggestions calendar follows Budapest's clock, including missing and
  // repeated half hours. Focus moves in real time through the autumn fold.
  const rankedSlots = page.locator("#ranked-calendar .rank-slot");
  await openWeek("2026-03-25", "Europe/Budapest");
  await expect(rankedSlots).toHaveCount(334);
  await openWeek("2026-10-21", "Europe/Budapest");
  await expect(rankedSlots).toHaveCount(338);
  const instant = (start: string) => page.locator(`#ranked-calendar .rank-slot[data-start="${start}"]`);
  await instant("2026-10-25T00:30:00.000Z").focus();
  await page.keyboard.press("ArrowRight");
  await expect(instant("2026-10-25T01:00:00.000Z")).toBeFocused();

  await openWeek("2026-02-25", "America/New_York");
  await cell(4,"02:30").click();
  await cell(4,"03:00").click();
  await save();
  await page.locator("#next").click();
  await expect(grid.locator(".slot")).toHaveCount(334);
  await expect(grid.locator("td.empty")).toHaveCount(2);
  await page.locator("#copy").click();
  await expect(cell(4,"02:30")).toHaveCount(0);
  await expect(cell(4,"03:00")).toHaveAttribute("aria-pressed","true");
  await expect(page.locator("#selection")).toContainText("Review 1");
  await save();

  // Tuesday evening in New York, early Wednesday in Budapest. Both guild
  // weeks overlap this editor; the new guild week should open by default.
  await page.addInitScript(() => {
    if (location.search === "?guild-reset-test") Date.now = () => Date.parse("2026-11-04T01:00:00Z");
  });
  await openWeek("2026-10-28", "America/New_York", "?guild-reset-test");
  await expect(page.locator("#guild-week")).toHaveValue("2026-11-04");
  const changedWeek = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === "/api/raid-availability/suggestions" &&
      url.searchParams.get("week") === "2026-10-28" && response.ok();
  });
  await page.locator("#guild-week").selectOption("2026-10-28");
  await changedWeek;
  await expect(grid.locator(".slot")).toHaveCount(338);
  const fold = cell(4,"01:30");
  await expect(fold).toHaveCount(2);
  await expect(fold.first()).toHaveAccessibleName(/GMT-4/);
  await expect(fold.last()).toHaveAccessibleName(/GMT-5/);
  await fold.last().click();
  await expect(fold.first()).toHaveAttribute("aria-pressed","false");
  await cell(4,"03:00").click();
  await save();
  await page.locator("#next").click();
  await page.locator("#copy").click();
  await expect(page.locator("#selection")).toContainText("Review 1");
  await expect(cell(4,"01:30")).toHaveAttribute("aria-pressed","false");
  await expect(cell(4,"03:00")).toHaveAttribute("aria-pressed","true");
  await save();

  await openWeek("2031-12-31", "UTC");
  await expect(page.locator("#week-label")).toContainText(/2031.*2032/);
  const newYear = grid.locator("thead th").nth(2);
  await newYear.locator("summary").click();
  await expect(newYear.locator("details")).toContainText("United States");
  await newYear.locator("summary").click();
  await cell(0,"12:00").click();
  await save();
  const zone = page.locator("#zone");
  const kathmandu = await zone.locator("option").evaluateAll(options =>
    options.find(option => /^Asia\/Kath?mandu$/.test(option.textContent ?? ""))?.textContent
  );
  if (!kathmandu) throw new Error("Nepal time zone missing from the selector");
  await zone.selectOption(kathmandu);
  const mixed = grid.locator('[aria-pressed="mixed"]');
  await expect(mixed).toHaveCount(2);
  await save();
  await page.locator("#reload").click();
  await expect(planner).toBeEnabled();
  await expect(mixed).toHaveCount(2);
  const first = cell(0,"17:30"), second = cell(0,"18:00");
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed","true");
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed","false");
  await expect(second).toHaveAttribute("aria-pressed","mixed");
  await save();
  await page.locator("#reload").click();
  await expect(planner).toBeEnabled();
  await expect(mixed).toHaveCount(1);
  await expect(second).toHaveAttribute("aria-pressed","mixed");
}
