import assert from "node:assert/strict";
import { expect, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { Client } from "./harness.js";
import { myTikas, openMyTikas } from "./nav.js";

type Coverage = Awaited<ReturnType<Page["coverage"]["stopJSCoverage"]>>;
const publicTabs = ["The summit", "Our fighters", "Your account"];

// The top bar keeps the three public tabs for visitors. Signed-in members get My Tikas: it still opens
// Member Home, and its menu lists their pages with Sign out last. A resting pointer opens the menu, it
// stays open on the way in, and Escape, an outside press or leaving it closes it. Touch screens and
// keyboards use its arrow button. Returns the pages' JavaScript coverage when collected.
export async function accountMenuBrowser(browser: Browser, origin: string, collect: boolean) {
  const coverage: Coverage = [], errors: string[] = [], pages: Page[] = [];
  const open = async (options: BrowserContextOptions, cookie?: string) => {
    const context = await browser.newContext(options);
    if (cookie) {
      const at = cookie.indexOf("=");
      await context.addCookies([{ name: cookie.slice(0, at), value: cookie.slice(at + 1), url: origin, httpOnly: true, sameSite: "Lax" }]);
    }
    const page = await context.newPage();
    page.on("pageerror", e => errors.push(e.message));
    if (collect) await page.coverage.startJSCoverage({ resetOnNavigation: false });
    pages.push(page);
    return page;
  };
  const checkpoint = async (page: Page) => {
    if (!collect) return;
    coverage.push(...await page.coverage.stopJSCoverage());
    await page.coverage.startJSCoverage({ resetOnNavigation: false });
  };
  const bar = (page: Page) => page.getByRole("navigation", { name: "Main navigation" });

  // Visitors: the three public tabs and no menu, on public pages and on the sign-in page.
  const visitor = await open({ viewport: { width: 1280, height: 900 } });
  for (const path of ["/fighters.html", "/account.html"]) {
    await checkpoint(visitor);
    await visitor.goto(origin + path);
    await expect(bar(visitor).getByRole("link")).toHaveText(publicTabs);
    await expect(myTikas(visitor)).toHaveCount(0);
  }

  // An applicant with a mouse on desktop.
  const applicant = new Client(origin);
  await applicant.signup("Menu Summit");
  const desk = await open({ viewport: { width: 1280, height: 900 } }, applicant.cookie);
  await desk.goto(origin + "/availability.html");
  const tab = bar(desk).getByRole("link", { name: "My Tikas", exact: true });
  const toggle = myTikas(desk), list = desk.locator("#account-menu-list");
  await expect(bar(desk).getByRole("link")).toHaveText(["The summit", "Our fighters", "My Tikas"]);
  await expect(tab).toHaveAttribute("href", "/account.html");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  // Resting on the tab opens the menu; the page you are on is marked.
  await tab.hover();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(list.getByRole("listitem")).toHaveText(["Raid availability", "Mytikas Addon", "Sign out"]);
  await expect(list.getByRole("link", { name: "Raid availability" })).toHaveAttribute("aria-current", "page");
  await expect(list.getByRole("link", { name: "Mytikas Addon" })).not.toHaveAttribute("aria-current");
  // A pointer that briefly crosses outside on its way in keeps the menu open (WCAG 2.2 SC 1.4.13).
  const box = (await list.boundingBox())!;
  await desk.mouse.move(box.x - 30, box.y + 10);
  await desk.mouse.move(box.x + 20, box.y + box.height / 2);
  await desk.waitForTimeout(450);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  // Escape dismisses it without moving the pointer; resting on the tab again reopens it.
  await desk.keyboard.press("Escape");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await desk.waitForTimeout(450);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await desk.mouse.move(5, 600);
  await tab.hover();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  // Leaving closes it after the pause.
  await desk.mouse.move(5, 600);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  // Keyboard: the arrow button opens the menu, Tab walks it, and Escape returns to the button.
  await tab.focus();
  await desk.keyboard.press("Tab");
  await expect(toggle).toBeFocused();
  await desk.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await desk.keyboard.press("Tab");
  await expect(list.getByRole("link", { name: "Raid availability" })).toBeFocused();
  await desk.keyboard.press("Escape");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
  await desk.keyboard.press("Escape");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  // Tabbing past Sign out leaves the menu and closes it.
  await desk.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  for (let step = 0; step < 3; step++) await desk.keyboard.press("Tab");
  await expect(list.getByRole("button", { name: "Sign out" })).toBeFocused();
  await desk.keyboard.press("Tab");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  // The arrow button toggles, and a press elsewhere on the page closes the menu.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await desk.mouse.move(5, 600);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await desk.mouse.click(5, 600);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  // My Tikas itself still opens Member Home, where it is marked as the current page.
  await checkpoint(desk);
  await tab.click();
  await expect(desk).toHaveURL(origin + "/account.html");
  await expect(desk.getByText("Current guild rules", { exact: true })).toBeVisible();
  await expect(tab).toHaveAttribute("aria-current", "page");

  // Sign out from the menu. The addon page loads its own copy of common.js, so a failed attempt
  // keeps the member signed in and a second one ends the session.
  await checkpoint(desk);
  await desk.goto(origin + "/addon.html");
  await openMyTikas(desk);
  await expect(list.getByRole("link", { name: "Mytikas Addon" })).toHaveAttribute("aria-current", "page");
  const signOut = list.getByRole("button", { name: "Sign out" });
  await desk.route("**/api/auth/logout", route => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  await signOut.click();
  await expect(desk.locator("#message")).toContainText("service could not complete");
  // The pending button loses focus, which closes the menu; reopened, it shows the attempt is blocked.
  await openMyTikas(desk);
  await expect(signOut).toBeDisabled();
  await expect(list.getByRole("link", { name: "Reload current state before trying again" })).toBeVisible();
  await desk.unroute("**/api/auth/logout");
  await checkpoint(desk);
  await desk.reload();
  await openMyTikas(desk);
  await signOut.click();
  await expect(desk).toHaveURL(origin + "/account.html");
  await expect(desk.locator("#login")).toBeVisible();
  await expect(bar(desk).getByRole("link")).toHaveText(publicTabs);
  await expect(myTikas(desk)).toHaveCount(0);
  assert.equal((await desk.evaluate(() => fetch("/api/auth/me").then(r => r.json()))).user, null);

  // An administrator on a phone: the arrow button opens every staff page, and the menu stays on screen.
  const admin = new Client(origin);
  await admin.login();
  const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true }, admin.cookie);
  await phone.goto(origin + "/roster.html");
  const phoneToggle = myTikas(phone), phoneList = phone.locator("#account-menu-list");
  await phoneToggle.tap();
  await expect(phoneToggle).toHaveAttribute("aria-expanded", "true");
  await expect(phoneList.getByRole("listitem")).toHaveText(["Raid availability", "Mytikas Addon", "Blacklist", "Raid Roster", "Sign out"]);
  await expect(phoneList.getByRole("link", { name: "Raid Roster" })).toHaveAttribute("aria-current", "page");
  const shown = (await phoneList.boundingBox())!;
  assert.ok(shown.x >= 0 && shown.y >= 0 && shown.x + shown.width <= 390 && shown.y + shown.height <= 844, "the menu stays on screen");
  await phone.touchscreen.tap(5, 800);
  await expect(phoneToggle).toHaveAttribute("aria-expanded", "false");
  await phoneToggle.tap();
  await checkpoint(phone);
  await phoneList.getByRole("link", { name: "Blacklist" }).tap();
  await expect(phone).toHaveURL(origin + "/blacklist.html");
  await phone.waitForLoadState("networkidle");
  // Member Home's own Sign out rebuilds the bar for a visitor.
  await checkpoint(phone);
  await phone.goto(origin + "/account.html");
  await expect(bar(phone).getByRole("link", { name: "My Tikas", exact: true })).toHaveAttribute("aria-current", "page");
  await phone.locator(".toolbar").getByRole("button", { name: "Sign out" }).tap();
  await expect(phone.locator("#login")).toBeVisible();
  await expect(bar(phone).getByRole("link")).toHaveText(publicTabs);
  await expect(bar(phone).getByRole("link", { name: "Your account" })).not.toHaveAttribute("aria-current");
  await expect(myTikas(phone)).toHaveCount(0);

  for (const page of pages) {
    if (collect) coverage.push(...await page.coverage.stopJSCoverage());
    await page.context().close();
  }
  assert.deepEqual(errors, []);
  console.log("✓ Browser: My Tikas menu for members by pointer, keyboard and touch; visitors keep the three public tabs");
  return coverage;
}
