import { expect, type Locator, type Page } from "@playwright/test";
import { Client, type harness } from "./harness.js";
import { checkCalendarEdges } from "./raid-calendar-browser.js";
import { closeMyTikas, myTikas, openMyTikas } from "./nav.js";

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
  // Shortcuts stay inert while the planner is hidden.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator("#planner")).toBeHidden();
  await expect(page.getByRole("link", { name: "Raid availability" })).toHaveCount(0);
  await expect(myTikas(page)).toHaveCount(0);
  await changeSession(player.cookie);
  await openMyTikas(page);
  await expect(page.getByRole("link", { name: "Raid availability" })).toBeVisible();
  await closeMyTikas(page);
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
  const pressed = page.locator(".slot[aria-pressed=true]");
  const hourLabel = (hour: number) => page.locator(`.hour-fill[data-hour="${hour}"]`);
  const dayLabel = (day: number) => page.locator(`.day-fill[data-fill-day="${day}"]`);
  const scroller = page.locator("#grid-scroll");
  const sizePicker = page.locator("#agenda-size"), sizeOptions = sizePicker.locator("option");
  const centre = async (target: Locator) => {
    await target.evaluate(element => element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
    const box = (await target.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  // Drag with a mouse; `during` runs before the button is released.
  const drag = async (from: Locator, to: Locator, during?: () => Promise<void>) => {
    const a = await centre(from), b = (await to.boundingBox())!;
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
    await during?.();
    await page.mouse.up();
  };
  // Touch gestures are dispatched as pointer events so hold timing stays exact in every engine.
  // Coordinates are read when each event fires, so a scroll still settling cannot move the target.
  const touch = (type: string, target: Locator, { id = 7, dx = 0 } = {}) => target.evaluate((element, [type, id, dx]) => {
    const box = element.getBoundingClientRect();
    const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: "touch",
      isPrimary: id === 7, clientX: box.left + box.width / 2 + dx, clientY: box.top + box.height / 2, button: 0 });
    (type === "pointerdown" ? element : window).dispatchEvent(event);
  }, [type, id, dx] as const);
  const cancelled = (type: string) => page.locator("#agenda").evaluate((agenda, type) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    agenda.querySelector(".slot")!.dispatchEvent(event);
    return event.defaultPrevented;
  }, type);

  const first = slot(0, "10:00");
  // Spreadsheet affordances: a cell cursor, and hovering lights up the row and day headings.
  await expect(first).toHaveCSS("cursor", "cell");
  await expect(page.locator(".agenda-bar #save")).toHaveClass(/primary/);
  await first.hover();
  await expect(hourLabel(10)).toHaveClass(/is-hover/);
  await expect(dayLabel(0)).toHaveClass(/is-hover/);
  await hourLabel(12).hover();
  await expect(page.locator(".slot.is-hover")).toHaveCount(7);
  await page.locator("#week-label").hover();
  await expect(page.locator("#agenda .is-hover")).toHaveCount(0);

  // A drag paints the rectangle across days; starting on a filled hour clears instead.
  await drag(first, slot(1, "11:00"), async () => {
    await expect(page.locator(".paint-fill")).toHaveCount(4);
    await expect(pressed).toHaveCount(0);
  });
  await expect(pressed).toHaveCount(4);
  await expect(page.locator("#selection")).toContainText("4 hours selected. Unsaved changes.");
  await expect(page.locator(".agenda-bar")).toHaveClass(/is-dirty/);
  await drag(slot(1, "10:00"), slot(1, "11:00"), async () => {
    await expect(page.locator(".paint-clear")).toHaveCount(2);
  });
  await expect(pressed).toHaveCount(2);
  await drag(slot(0, "13:00"), slot(0, "14:00"), async () => {
    await expect(page.locator(".paint-fill")).toHaveCount(2);
    expect(await cancelled("contextmenu")).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator(".paint-fill")).toHaveCount(0);
  });
  await expect(page.locator("#selection")).toContainText("Selection cancelled.");
  await expect(pressed).toHaveCount(2);
  expect(await cancelled("contextmenu")).toBe(false);
  await slot(0, "13:00").click({ button: "right" });
  await expect(pressed).toHaveCount(2);

  // Shift+click repeats the last change up to another cell; Undo and Ctrl/Cmd+Z step back.
  await slot(0, "13:00").click();
  await slot(0, "15:00").click({ modifiers: ["Shift"] });
  await expect(pressed).toHaveCount(5);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(pressed).toHaveCount(3);
  await expect(page.locator("#selection")).toContainText("Last change undone.");
  await page.locator("#undo").click();
  await expect(pressed).toHaveCount(2);

  // Hour and day headings fill whole rows and days, by click or by drag.
  await hourLabel(20).click();
  await expect(pressed).toHaveCount(9);
  await hourLabel(20).click();
  await expect(pressed).toHaveCount(2);
  await drag(hourLabel(20), hourLabel(21), async () => {
    await expect(page.locator(".paint-fill")).toHaveCount(14);
  });
  await expect(pressed).toHaveCount(16);
  await page.locator("#undo").click();
  await dayLabel(1).click();
  await expect(pressed).toHaveCount(26);
  await page.locator("#clear").click();
  await expect(pressed).toHaveCount(0);
  await expect(page.locator("#selection")).toContainText("Week cleared.");
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(pressed).toHaveCount(2);

  // Dragging near the grid's edge scrolls it.
  await scroller.evaluate(element => {
    element.scrollIntoView({ block: "end", behavior: "instant" });
    element.scrollTop = 0;
  });
  const edge = (await scroller.boundingBox())!, column = (await first.boundingBox())!;
  await page.mouse.move(column.x + column.width / 2, edge.y + edge.height / 2);
  await page.mouse.down();
  await page.mouse.move(column.x + column.width / 2, edge.y + edge.height - 8, { steps: 3 });
  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBeGreaterThan(20);
  await page.mouse.up();
  await expect(pressed).not.toHaveCount(2);
  await page.locator("#undo").click();
  await expect(pressed).toHaveCount(2);

  // Touch: a tap toggles; holding first paints; a quick swipe scrolls instead of painting.
  await slot(0, "13:00").tap();
  await expect(slot(0, "13:00")).toHaveAttribute("aria-pressed", "true");
  await slot(0, "13:00").tap();
  await expect(pressed).toHaveCount(2);
  const a = slot(0, "13:00"), b = slot(1, "14:00");
  await centre(a);
  await touch("pointerdown", a);
  await touch("pointermove", a, { dx: 30 });
  await touch("pointerup", a, { dx: 30 });
  await expect(pressed).toHaveCount(2);
  await touch("pointerdown", a);
  // A second finger restarts the gesture.
  await touch("pointerdown", a, { id: 8 });
  expect(await cancelled("touchmove")).toBe(false);
  // After the hold the touched hour previews, and the page stops scrolling under the finger.
  await expect(page.locator(".paint-fill")).toHaveCount(1);
  expect(await cancelled("touchmove")).toBe(true);
  // The first finger's release and cancel belong to the abandoned gesture.
  await touch("pointerup", a);
  await touch("pointercancel", a);
  await expect(page.locator(".paint-fill")).toHaveCount(1);
  await touch("pointermove", b, { id: 8 });
  await expect(page.locator(".paint-fill")).toHaveCount(4);
  await touch("pointerup", b, { id: 8 });
  await expect(pressed).toHaveCount(6);
  await touch("pointerdown", a);
  await touch("pointercancel", a);
  await expect(pressed).toHaveCount(6);
  await page.locator("#undo").click();
  await expect(pressed).toHaveCount(2);

  await first.focus();
  await page.keyboard.press("ArrowDown");
  await expect(slot(0, "11:00")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(slot(1, "11:00")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await expect(first).toBeFocused();
  await page.keyboard.press("Space");
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Space");
  // Shift+arrow carries the current state into the next hour.
  await page.keyboard.press("Shift+ArrowRight");
  await expect(slot(1, "10:00")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(slot(1, "10:00")).toHaveAttribute("aria-pressed", "false");
  // Arrow keys reach the hour and day headings, which toggle whole rows and days.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(hourLabel(10)).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(hourLabel(10)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(hourLabel(11)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(slot(0, "11:00")).toBeFocused();
  await slot(0, "00:00").focus();
  await page.keyboard.press("ArrowUp");
  await expect(dayLabel(0)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(dayLabel(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(pressed).toHaveCount(26);
  await page.keyboard.press("Enter");
  await expect(pressed).toHaveCount(2);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Escape");
  await expect(dayLabel(1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(slot(1, "00:00")).toBeFocused();
  await slot(6, "23:00").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(slot(6, "23:00")).toBeFocused();
  // Each raid size is a separate agenda with its own draft. Sizes without hours are flagged.
  await expect(sizePicker).toHaveValue("10");
  await expect(sizeOptions).toHaveText(["10 players — unsaved", "20 players — no hours", "40 players — no hours"]);
  await expect(page.locator("#size-note")).toBeHidden();
  await sizePicker.selectOption("20");
  await expect(pressed).toHaveCount(0);
  await expect(page.locator("#save")).toHaveText("Save 20-player agenda");
  await expect(page.locator("#size-note")).toContainText("No 20-player hours this week.");
  await expect(page.locator("#selection")).toContainText("10-player agenda unsaved.");
  await expect(page.locator("#undo")).toBeDisabled();
  // Copying another size's draft is one step Undo reverts; copying over hours asks first.
  await page.getByRole("button", { name: "Copy 10-player hours" }).click();
  await expect(pressed).toHaveCount(2);
  await expect(page.locator("#selection")).toContainText("10-player hours copied. 2 hours selected.");
  await expect(page.locator("#size-note")).toBeHidden();
  page.once("dialog", d => d.dismiss());
  await page.getByRole("button", { name: "Copy 40-player hours" }).click();
  await expect(pressed).toHaveCount(2);
  // Undo is ignored inside form fields, but the button still reverts the copy.
  await sizePicker.focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(pressed).toHaveCount(2);
  await page.locator("#undo").click();
  await expect(pressed).toHaveCount(0);
  await expect(sizeOptions.nth(1)).toHaveText("20 players — no hours");
  await page.getByRole("button", { name: "Copy 10-player hours" }).click();
  await sizePicker.selectOption("10");
  await expect(pressed).toHaveCount(2);
  await expect(page.locator("#undo")).toBeEnabled();
  await expect(sizeOptions).toHaveText(["10 players — unsaved", "20 players — unsaved", "40 players — no hours"]);
  await page.locator("#scope").selectOption("dated");
  // The save bar stays pinned while the grid scrolls past it.
  await page.locator("#agenda tbody tr").nth(23).evaluate(row => row.scrollIntoView({ block: "end", behavior: "instant" }));
  expect(await page.locator(".agenda-bar").evaluate(bar => Math.round(bar.getBoundingClientRect().top))).toBe(0);
  await expect(page.locator("#save")).toBeInViewport();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.locator("#selection")).toContainText("Availability saved.");
  await expect(page.locator("#undo")).toBeDisabled();
  // Saving stores only the size on screen; the other draft stays unsaved.
  await expect(page.locator("#selection")).toContainText("20-player agenda unsaved.");
  await expect(sizeOptions).toHaveText(["10 players", "20 players — unsaved", "40 players — no hours"]);
  // The suggestions picker offers the guild weeks of this agenda week, starting with its own.
  const week = await page.locator("#guild-week option").first().getAttribute("value");
  const savedEndpoint = "/api/raid-availability/week?week=" + week;
  const stored = (await player.request(savedEndpoint)).data;
  expect(stored.agendas[0].slots).toHaveLength(4);
  expect(stored.agendas[1].slots).toHaveLength(0);
  expect(stored.timeZone).toBe("America/New_York");

  // A delayed admin save must preserve the member's draft and require a reload.
  const admin = new Client(origin);
  await admin.login();
  const { revision, slots } = stored.agendas[0];
  expect((await admin.request(savedEndpoint + "&userId=" + playerId, { size: 10, revision, slots, timeZone: stored.timeZone })).status).toBe(200);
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
  await expect(page.locator(".slot[aria-pressed=true]")).toHaveCount(2);
  await expect(page.locator("#selection")).toContainText("Previous week copied. 2 hours selected.");
  page.once("dialog", d => d.dismiss());
  await page.locator("#copy").click();
  // Leaving the week asks first while any size has unsaved changes, even one not on screen.
  await sizePicker.selectOption("40");
  page.once("dialog", d => d.dismiss());
  await page.locator("#previous").click();
  await expect(sizeOptions.first()).toHaveText("10 players — unsaved");
  page.once("dialog", d => d.accept());
  await page.locator("#previous").click();
  await enabled();
  await expect(sizeOptions.first()).toHaveText("10 players");

  // The admin selects this account without exposing the member picker to others.
  await page.context().clearCookies();
  await page.context().addCookies(adminCookies);
  await checkpoint();
  await page.goto(path);
  await expect(page.locator("#suggestions")).toBeVisible();
  // The page reopens the raid size picked last.
  await expect(sizePicker).toHaveValue("40");
  await expect(page.locator("#save")).toHaveText("Save 40-player agenda");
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
  // Saving to all sizes asks before replacing another size's unsaved changes.
  await slot(0, "20:00").click();
  await sizePicker.selectOption("10");
  await drag(slot(0, "12:00"), slot(0, "15:00"));
  await expect(page.locator("#selection")).toContainText("6 hours selected.");
  await expect(page.locator("#selection")).toContainText("40-player agenda unsaved.");
  await page.locator("#scope").selectOption("dated");
  page.once("dialog", d => d.dismiss());
  await page.locator("#save-all").click();
  await expect(sizeOptions).toHaveText(["10 players — unsaved", "20 players — no hours", "40 players — unsaved"]);
  page.once("dialog", d => d.accept());
  await page.locator("#save-all").click();
  await expect(page.locator("#selection")).toContainText("Availability saved for every raid size.");
  await expect(sizeOptions).toHaveText(["10 players", "20 players", "40 players"]);
  // The 40-player agenda then drops these hours on its own.
  await sizePicker.selectOption("40");
  await expect(pressed).toHaveCount(6);
  await page.locator("#clear").click();
  await page.locator("#scope").selectOption("dated");
  await page.locator("#save").click();
  await expect(ranks).toHaveCount(3);
  await expect(page.locator("#size-note")).toContainText("No 40-player hours this week.");
  const card = (rank: number) => ranks.nth(rank - 1);
  const block = (rank: number) => calendar.locator(`.rank-slot[data-rank="${rank}"]`);
  const inspector = calendar.locator(".rank-inspect");
  await expect(card(1)).toContainText("1st choice");
  await expect(card(2)).toContainText("Alternative 1");
  await expect(card(3)).toContainText("Alternative 2");
  for (const rank of [1, 2, 3]) await expect(block(rank)).toHaveCount(2);

  await block(2).first().hover();
  await expect(card(2)).toHaveClass(/is-active/);
  await expect(calendar.locator('.rank-active[data-rank="2"]')).toHaveCount(2);
  await expect(inspector).toContainText("1 available for the full two hours");

  await card(3).getByRole("button").focus();
  await expect(calendar.locator('.rank-active[data-rank="3"]')).toHaveCount(2);
  await card(1).getByRole("button").hover();
  await expect(calendar.locator('.rank-active[data-rank="1"]')).toHaveCount(2);
  // One member of ten colours an hour at the lowest level; the legend runs to the raid size.
  await expect(block(1).first()).toHaveClass(/rank-heat-1/);
  await expect(calendar.locator(".rank-scale")).toHaveAttribute("aria-label", "0 to 10 or more available");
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
  await expect(inspector).toContainText("12 available this hour");
  await expect(block(1).first()).toHaveClass(/rank-heat-4/);
  expect(await page.evaluate(async () => {
    const module = "/ranked-calendar.js";
    const { heatLevel } = await import(module);
    return [[0, 10], [1, 10], [4, 10], [7, 10], [9, 10], [10, 10], [12, 10]].map(([count, target]) => heatLevel(count, target));
  })).toEqual([0, 1, 2, 3, 3, 4, 4]);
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
  await expect(page.locator("#overlap-grid tbody tr")).toHaveCount(24);
  await page.locator("#overlap-size").selectOption("10");
  await expect(page.locator("#overlap-inspect")).toContainText("reach 10 players");
  await expect(available).toHaveClass("heat-1");
  await page.locator("#overlap-size").selectOption("");
  await expect(page.locator("#overlap-inspect")).toContainText("every eligible member");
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
  // Restoring the usual schedule asks before dropping unsaved changes to this week.
  await slot(1,"21:00").click();
  page.once("dialog", d => d.dismiss());
  await page.locator("#restore").click();
  await expect(slot(1,"21:00")).toHaveAttribute("aria-pressed","true");
  await page.locator("#undo").click();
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
