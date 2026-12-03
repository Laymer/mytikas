import { expect, type Page } from "@playwright/test";
import { Client, type harness } from "./harness.js";
import { checkCalendarEdges } from "./raid-calendar-browser.js";

export async function raidAgendaBrowser(page: Page, h: Awaited<ReturnType<typeof harness>>, checkpoint: () => Promise<void>) {
  const origin = h.cfg.origin;
  const path = origin + "/availability.html";
  // Pin the initially opened week so the EU/US reset boundary cannot make
  // one browser session start the scenarios a week ahead of another.
  const initialWeek = (url: URL) => url.pathname === "/api/raid-availability/week" && !url.searchParams.has("week");
  await page.route(initialWeek, route => {
    const url = new URL(route.request().url());
    url.searchParams.set("week", "2035-03-07");
    return route.continue({ url: url.href });
  });
  const player = new Client(origin);
  const signup = await player.signup("Agenda Browser");
  expect(signup.status).toBe(201);
  const playerId = signup.data.user.id;
  const adminCookies = await page.context().cookies();
  const changeSession = async (cookie?: string) => {
    await page.context().clearCookies();
    if (cookie) {
      const split = cookie.indexOf("=");
      await page.context().addCookies([{ name: cookie.slice(0, split), value: cookie.slice(split + 1), url: origin }]);
    }
    await checkpoint();
    await page.goto(path);
  };
  await changeSession();
  await expect(page.locator("#signin")).toBeVisible();
  await expect(page.getByRole("link", { name: "Raid availability" })).toHaveCount(0);
  await changeSession(player.cookie);
  await expect(page.getByRole("link", { name: "Raid availability" })).toBeVisible();
  await expect(page.locator("#owner")).toHaveText("My agenda");
  await expect(page.locator("#admin-picker")).toBeHidden();
  await expect(page.locator("#suggestions")).toBeHidden();
  await expect(page.locator("#agenda thead th")).toHaveCount(8);
  await expect(page.locator(".slot[aria-pressed=true]")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const enabled = () => expect(page.locator("#planner")).toBeEnabled();
  await enabled();
  await page.locator("#next").click();
  await enabled();
  await page.locator("#zone").selectOption("America/New_York");
  await enabled();
  const slot = (day: number, time: string) => page.locator(`.slot[data-day="${day}"][data-time="${time}"]`).first();
  const first = slot(0, "10:00");
  await page.locator("#range").click();
  await first.click();
  await slot(1, "10:30").click();
  await expect(page.locator("#selection")).toContainText("same day");
  await slot(0, "11:30").click();
  await expect(page.locator(".slot[aria-pressed=true]")).toHaveCount(4);
  await page.locator("#range").click();
  await first.focus();
  await page.keyboard.press("ArrowDown");
  await expect(slot(0, "10:30")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(slot(1, "10:30")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await expect(first).toBeFocused();
  await page.keyboard.press("Space");
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Space");
  const preference = page.locator("#preferences input").first();
  await preference.uncheck();
  await preference.check();
  await page.locator("#scope").selectOption("dated");
  await page.locator("#save").click();
  await expect(page.locator("#selection")).toContainText("Availability saved.");
  const week = await preference.getAttribute("data-week");
  const savedEndpoint = "/api/raid-availability/week?week=" + week;
  const stored = (await player.request(savedEndpoint)).data;
  expect(stored.slots).toHaveLength(4);
  expect(stored.timeZone).toBe("America/New_York");

  // A delayed admin save must preserve the member's draft and require a reload.
  const admin = new Client(origin);
  await admin.login();
  expect((await admin.request(savedEndpoint + "&userId=" + playerId, stored)).status).toBe(200);
  await first.click();
  await page.locator("#scope").selectOption("dated");
  await page.locator("#save").click();
  await expect(page.locator("#message")).toContainText("changed");
  await expect(first).toHaveAttribute("aria-pressed", "false");
  page.once("dialog", d => d.dismiss());
  await page.locator("#reload").click();
  await expect(first).toHaveAttribute("aria-pressed", "false");
  page.once("dialog", d => d.accept());
  await page.locator("#reload").click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await page.locator("#next").click();
  await expect(page.locator(".slot[aria-pressed=true]")).toHaveCount(0);
  await page.locator("#copy").click();
  await expect(page.locator(".slot[aria-pressed=true]")).toHaveCount(4);
  page.once("dialog", d => d.dismiss());
  await page.locator("#copy").click();
  page.once("dialog", d => d.accept());
  await page.locator("#previous").click();
  await enabled();

  // The admin selects this account without exposing the member picker to others.
  await page.context().clearCookies();
  await page.context().addCookies(adminCookies);
  await checkpoint();
  await page.goto(path);
  await expect(page.locator("#suggestions")).toBeVisible();
  await expect(page.locator("#raids")).toContainText("No two-hour window yet.");
  expect(await page.locator("#suggestions").evaluate(suggestions =>
    Boolean(suggestions.compareDocumentPosition(document.querySelector("#agenda")!) & Node.DOCUMENT_POSITION_FOLLOWING)
  )).toBe(true);
  await expect(page.locator("#suggestion-size")).toHaveValue("10");
  await page.locator("#account-query").fill("unmatched");
  await page.getByRole("button", { name: "Search accounts" }).click();
  await expect(page.locator("#matches")).toHaveText("No matching accounts.");
  await page.locator("#account-query").fill("agenda.browser");
  await page.getByRole("button", { name: "Search accounts" }).click();
  await page.getByLabel("Account to edit").selectOption(playerId);
  await expect(page.locator("#owner")).toContainText("agenda.browser@example.test");
  await expect(page.locator("#zone")).toHaveValue("America/New_York");
  await h.pool.query("UPDATE applications SET status='JOINED' WHERE user_id=$1", [playerId]);
  await page.locator("#next").click();
  await enabled();
  await expect(page.locator("#raids")).toContainText("1 available · 9 short");
  await expect(page.locator("#raids")).toContainText("Agenda Browser");
  const ranks = page.locator("#raids ol > li[data-rank]");
  const calendar = page.locator("#ranked-calendar");
  await expect(ranks).toHaveCount(1);
  await page.locator("#range").click();
  await slot(0, "12:00").click();
  await slot(0, "15:30").click();
  await page.locator(`#preferences input[data-week="${week}"][value="40"]`).uncheck();
  await page.locator("#scope").selectOption("dated");
  await page.locator("#save").click();
  await expect(ranks).toHaveCount(3);
  const card = (rank: number) => ranks.nth(rank - 1);
  const block = (rank: number) => calendar.locator(`.rank-slot[data-rank="${rank}"]`);
  const inspector = calendar.locator(".rank-inspect");
  await expect(card(1)).toContainText("1st choice");
  await expect(card(2)).toContainText("Alternative 1");
  await expect(card(3)).toContainText("Alternative 2");
  for (const rank of [1, 2, 3]) await expect(block(rank)).toHaveCount(4);

  await block(2).first().hover();
  await expect(card(2)).toHaveClass(/is-active/);
  await expect(calendar.locator('.rank-active[data-rank="2"]')).toHaveCount(4);
  await expect(inspector).toContainText("1 available for the full two hours");

  await card(3).getByRole("button").focus();
  await expect(calendar.locator('.rank-active[data-rank="3"]')).toHaveCount(4);
  await card(1).getByRole("button").hover();
  await expect(calendar.locator('.rank-active[data-rank="1"]')).toHaveCount(4);
  await block(3).first().tap();
  await expect(card(3)).toHaveClass(/is-active/);
  await block(2).first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(block(2).nth(1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(calendar.locator(".rank-slot:focus")).toHaveAttribute("data-count", "0");
  await expect(inspector).toContainText("0 available");
  await page.keyboard.press("ArrowUp");
  await expect(block(2).nth(1)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(block(2).first()).toBeFocused();
  await page.keyboard.press("Enter");
  await card(2).getByRole("button").tap();
  await expect(card(2)).toHaveClass(/is-active/);
  await expect(page.locator("#selection")).not.toContainText("Unsaved");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.locator("#suggestion-size").selectOption("40");
  await expect(page.locator("#raids")).toContainText("No two-hour window yet.");
  await expect(calendar.locator(".rank-slot[data-rank]")).toHaveCount(0);
  await page.locator("#suggestion-size").selectOption("20");
  await expect(card(1)).toContainText("1 available · 19 short");
  await page.locator("#guild-week").selectOption({ index: 1 });
  await expect(page.locator("#raids")).toContainText("No two-hour window yet.");

  await changeSession(player.cookie);
  await expect(page.locator("#suggestions")).toBeVisible();
  await page.locator("#next").click();
  await expect(page.locator("#raids")).toContainText("1 available · 9 short");
  await expect(page.locator("#suggestions")).not.toContainText("Agenda Browser");
  await block(1).first().tap();
  await expect(inspector).toContainText("1 available for the full two hours");
  await expect(inspector).not.toContainText("Agenda Browser");
  // Check full and oversubscribed counts in a large-guild response.
  await page.route("**/api/raid-availability/suggestions?*", async route => {
    const apiResponse = await route.fetch(), json = await apiResponse.json();
    for (const raid of json.raids) {
      const best = raid.windows[0];
      if (!best) continue;
      best.count = raid.size === 10 ? 11 : raid.size;
      for (const [index, slot] of json.calendar.slots.entries()) {
        if (slot.start >= best.start && slot.start < best.end)
          raid.counts[index] = best.count + (slot.start === best.start ? 1 : 0);
      }
    }
    await route.fulfill({response: apiResponse, json});
  });
  await page.locator("#reload").click();
  await expect(page.locator("#raids")).toContainText("11 available · 1 extra");
  await block(1).first().tap();
  await expect(inspector).toContainText("11 available for the full two hours");
  await expect(inspector).toContainText("12 available this half hour");
  await page.locator("#suggestion-size").selectOption("20");
  await expect(page.locator("#raids")).toContainText("20 available · full raid");
  await page.unroute("**/api/raid-availability/suggestions?*");
  await page.context().clearCookies();
  await page.context().addCookies(adminCookies);
  await checkpoint();
  await page.goto(path);
  await enabled();
  await expect(page.locator("#raids")).toContainText("No two-hour window yet.");
  await page.route(url => url.pathname.endsWith("/overlap") && !url.searchParams.has("week"), route => {
    const url = new URL(route.request().url());
    url.searchParams.set("week", "2035-03-14");
    return route.continue({url: url.href});
  }, {times: 1});
  await page.locator("#overlap summary").first().click();
  await expect(page.locator("#overlap-inspect")).toContainText("Hover");
  const originalWeek = await page.locator("#overlap-week").textContent();
  await page.locator("#overlap-next").click();
  await expect(page.locator("#overlap-week")).not.toHaveText(originalWeek!);
  await page.locator("#overlap-prev").click();
  await expect(page.locator("#overlap-week")).toHaveText(originalWeek!);
  for (const size of ["10","20","40",""]) {
    const oldBody = await page.locator("#overlap-grid tbody").elementHandle();
    await page.locator("#overlap-size").selectOption(size);
    await page.waitForFunction(body => !body.isConnected, oldBody!);
    await enabled();
    await oldBody!.dispose();
  }
  const count = page.locator("#overlap-grid td button").first();
  await count.focus();
  await expect(count).toBeFocused();
  await expect(page.locator("#overlap-inspect")).toHaveText((await count.getAttribute("aria-label"))!);
  const available = page.locator("#overlap-grid button").filter({hasText:/^1$/}).first();
  await available.hover();
  await expect(page.locator("#overlap-inspect")).toContainText("Agenda Browser");
  await count.tap();
  await expect(page.locator("#overlap-inspect")).toContainText("No members available");
  await available.tap();
  await expect(page.locator("#overlap-inspect")).toContainText("Agenda Browser");
  await expect(page.locator("#scope")).toHaveValue("recurring");
  await slot(1,"20:00").click();
  await page.locator("#save").click();
  await expect(page.locator("#source")).toContainText("usual schedule");
  await page.locator("#next").click();
  await expect(slot(1,"20:00")).toHaveAttribute("aria-pressed","true");
  await slot(1,"20:00").click();
  await page.locator("#scope").selectOption("dated");
  await page.locator("#save").click();
  await expect(page.locator("#source")).toContainText("dated exception");
  await page.locator("#restore").click();
  await expect(slot(1,"20:00")).toHaveAttribute("aria-pressed","true");
  await expect(page.locator("#restore")).toBeHidden();
  await checkpoint();
  await page.unroute(initialWeek);
  await checkCalendarEdges(page);
  await h.pool.query("UPDATE applications SET status='SUBMITTED' WHERE user_id=$1", [playerId]);
  await checkpoint();
  await page.goto(origin + "/account.html");
  await expect(page.getByRole("heading", { name: "Your staff account" })).toBeVisible();
}
