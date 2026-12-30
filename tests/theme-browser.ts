import assert from "node:assert/strict";
import { expect, type Browser } from "@playwright/test";
import { Client } from "./harness.js";
import { myTikas } from "./nav.js";
import { captureDesign, checkHighHall, designInteractions, wavePresentation } from "./highhall-visual.js";

// Each site design only restyles the current UI. Compare every page with the current UI, as loaded and
// with the My Tikas menu open, and require the same visible controls, no extra horizontal scrolling,
// readable text on solid backgrounds and a menu that stays on screen.
const pages = ["/", "/account.html", "/admin.html", "/availability.html", "/roster.html", "/fighters.html", "/blacklist.html", "/addon.html", "/email.html", "/api/racing/play"];
const viewports = [{ width: 390, height: 844 }, { width: 1280, height: 900 }];
const backgrounds: Record<string, string> = {
  classic: "rgb(11, 14, 20)", marble: "rgb(245, 241, 233)", night: "rgb(10, 16, 29)", warcamp: "rgb(23, 16, 14)",
  highhall: "rgb(13, 21, 33)",
};

type Inventory = { background: string; controls: string[]; attributes: string[][]; overflow: number; lowContrast: string[]; measured: number };

function inventory(): Inventory {
  const visible = (el: Element) => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  const elements = [...document.querySelectorAll("a[href], button, input, select, textarea, summary")].filter(visible);
  const controls = elements
    .map(el => el.tagName.toLowerCase() + ":" + (el.getAttribute("aria-label") || el.textContent || el.getAttribute("name") || el.id || "")
      .replace(/\s+/g, " ").trim());
  const attributes = elements.map(el => [...el.attributes]
    .filter(attr => /^(id|name|href|type|required|minlength|maxlength|disabled|autocomplete|tabindex|aria-.*)$/.test(attr.name))
    .map(attr => attr.name + "=" + attr.value));
  const rgba = (value: string) => {
    const parts = value.match(/rgba?\(([^)]+)\)/)?.[1]?.split(/[\s,/]+/).filter(Boolean).map(Number);
    return parts ? [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1] : undefined;
  };
  const over = (top: number[], below: number[]) => top.slice(0, 3).map((c, i) => c * top[3]! + below[i]! * (1 - top[3]!));
  // The solid colour behind an element, or undefined where artwork or a gradient sits behind its text.
  const backdrop = (el: Element) => {
    const layers: number[][] = [];
    for (let at: Element | null = el; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.backgroundImage !== "none") return undefined;
      const colour = rgba(style.backgroundColor);
      if (colour && colour[3]! > 0) layers.push(colour);
      if (colour?.[3] === 1) break;
    }
    let result = rgba(getComputedStyle(document.body).backgroundColor)!.slice(0, 3);
    for (const layer of layers.reverse()) result = over(layer, result);
    return result;
  };
  const luminance = (c: number[]) => {
    const [r, g, b] = c.map(v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const lowContrast: string[] = [];
  let measured = 0;
  for (const el of document.querySelectorAll("body *")) {
    const text = [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join("").trim();
    // Rank numbers are drawn by their ::first-letter rule; disabled controls are exempt.
    if (!text || !visible(el) || el.closest(".rank-slot, [aria-hidden='true']") || (el as HTMLButtonElement).disabled) continue;
    let faded = false;
    for (let at: Element | null = el; at; at = at.parentElement) if (Number(getComputedStyle(at).opacity) < 1) faded = true;
    const background = backdrop(el);
    if (faded || !background) continue;
    measured++;
    const style = getComputedStyle(el), colour = rgba(style.color)!;
    const [light, dark] = [luminance(over(colour, background)), luminance(background)].sort((a, b) => b - a);
    const ratio = (light! + 0.05) / (dark! + 0.05), size = parseFloat(style.fontSize), weight = Number(style.fontWeight);
    const required = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
    if (ratio < required) lowContrast.push(`${el.tagName.toLowerCase()} "${text.slice(0, 40)}" ${ratio.toFixed(2)}:1`);
  }
  return {
    background: getComputedStyle(document.body).backgroundColor,
    controls, attributes, lowContrast, measured,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
}

// tsx keeps function names with an __name() helper that does not exist inside the page.
const inventoryScript = `(() => { const __name = (fn) => fn; return (${inventory.toString()})(); })()`;

export async function themesBrowser(browser: Browser, origin: string) {
  const admin = new Client(origin);
  await admin.login();
  const [name, value] = admin.cookie.split("=") as [string, string];
  const rider = new Client(origin);
  await rider.signup("Theme Rider");
  const id = (await rider.application()).application.id;
  await admin.request(`/api/admin/applications/${id}/approve`, {});
  await admin.request(`/api/admin/applications/${id}/join`, {});
  const [riderName, riderValue] = rider.cookie.split("=") as [string, string];
  const baseline = new Map<string, Inventory>();
  const wave = new Map<number, Awaited<ReturnType<typeof wavePresentation>>>();
  for (const theme of ["classic", "marble", "night", "warcamp", "highhall"]) {
    assert.equal((await admin.request("/api/admin/theme", { theme })).status, 200);
    for (const viewport of viewports) {
      const context = await browser.newContext({ viewport });
      await context.addCookies([{ name, value, url: origin, httpOnly: true, sameSite: "Lax" }]);
      // Every design is compared on the same fixed roster, and the suite never contacts the armory.
      await context.route(`${origin}/api/fighters?*`, route => route.fulfill({ json: {
        fighters: Array.from({ length: 12 }, (_, index) => ({
          name: `Summit ${index + 1}`, class: index % 2 ? "Druid" : "Warrior", level: 60,
          armoryUrl: `https://worldofwarcraft.blizzard.com/en-us/forever/us/armory/character/summit-${index + 1}`,
        })),
        total: 30, page: 1, pageCount: 2, updatedAt: "2026-11-20T12:00:00.000Z", stale: false,
      }}));
      const page = await context.newPage(), errors: string[] = [];
      page.on("pageerror", e => errors.push(e.message));
      const art: string[] = [];
      page.on("request", request => {
        const path = new URL(request.url()).pathname;
        if (path.startsWith("/themes/highhall/")) art.push(path);
      });
      page.on("response", response => {
        if (response.status() >= 400 && response.url().startsWith(origin + "/themes/highhall/"))
          errors.push(`${response.status()} ${response.url()}`);
      });
      for (const path of pages) {
        art.length = 0;
        if (path === "/api/racing/play")
          await context.addCookies([{ name: riderName, value: riderValue, url: origin, httpOnly: true, sameSite: "Lax" }]);
        const response = await page.goto(origin + path);
        assert.equal(response?.status(), 200, path);
        await expect(page).toHaveTitle(/Mytikas/i);
        await page.waitForLoadState("networkidle");
        // Each page as loaded, then with the My Tikas menu open where the signed-in bar has it. The pointer
        // rests away from the bar, so the menu is not opened by hover where the last page had its button.
        await page.mouse.move(2, viewport.height / 2);
        const signedIn = await myTikas(page).count() > 0;
        // A hover-opened menu closes after a short delay. Wait for it before
        // sampling the painted background under the introduction text.
        if (signedIn) await expect(myTikas(page)).toHaveAttribute("aria-expanded", "false");
        if (theme !== "highhall") assert.deepEqual(art, [], `${theme} ${path} does not load High Hall assets`);
        else await checkHighHall(page, path, art);
        await captureDesign(page, theme, path);
        const states: [string, Inventory][] = [["", await page.evaluate(inventoryScript) as Inventory]];
        if (signedIn) {
          await myTikas(page).click();
          const list = (await page.locator("#account-menu-list").boundingBox())!;
          assert.ok(list.x >= 0 && list.y >= 0 && list.x + list.width <= viewport.width && list.y + list.height <= viewport.height,
            `${theme} ${viewport.width}${path} keeps the My Tikas menu on screen`);
          states.push([" with My Tikas open", await page.evaluate(inventoryScript) as Inventory]);
          await captureDesign(page, theme, path, "menu");
          await page.keyboard.press("Escape");
          await expect(myTikas(page)).toHaveAttribute("aria-expanded", "false");
        }
        if (path === "/admin.html") {
          await page.locator(".transition summary").click();
          await expect(page.getByLabel("Show members on Our fighters")).toBeEnabled();
          states.push([" with Guild transition open", await page.evaluate(inventoryScript) as Inventory]);
          await page.getByText("Admin tools · rules and account roles", { exact: true }).click();
          await expect(page.getByLabel("Active design")).toHaveValue(theme);
          states.push([" with Admin tools open", await page.evaluate(inventoryScript) as Inventory]);
          await captureDesign(page, theme, path, "tools");
        }
        for (const [state, seen] of states) {
          const key = viewport.width + path + state, where = `${theme} ${key}`;
          assert.equal(seen.background, backgrounds[theme], where + " applies its stylesheet");
          assert.ok(seen.overflow <= 0, `${where} overflows horizontally`);
          if (theme === "classic") baseline.set(key, seen);
          const current = baseline.get(key);
          assert.ok(current, where + " has the same states as the current UI");
          assert.deepEqual(seen.controls, current.controls, where + " offers the same visible controls as the current UI");
          assert.deepEqual(seen.attributes, current.attributes, where + " preserves destinations, form constraints and accessibility attributes");
          assert.ok(seen.overflow <= Math.max(0, current.overflow), `${where} scrolls sideways by ${seen.overflow}px`);
          assert.ok(seen.measured >= 5, `${where} measured contrast for only ${seen.measured} texts`);
          assert.deepEqual(seen.lowContrast, [], where + " keeps text readable");
        }
        await designInteractions(page, theme, path);
        if (path === "/api/racing/play" && (theme === "classic" || theme === "highhall")) {
          const presentation = await wavePresentation(page);
          if (theme === "classic") wave.set(viewport.width, presentation);
          else {
            const original = wave.get(viewport.width)!;
            assert.deepEqual(presentation.practice, original.practice, "The racing canvas, HUD and controls match Classic");
            assert.ok(presentation.lobby.equals(original.lobby), "The game lobby renders exactly as in Classic");
          }
        }
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  }
  assert.equal((await admin.request("/api/admin/theme", { theme: "classic" })).status, 200);
  console.log("✓ Browser: every site design keeps each page's controls, fits phone and desktop widths and passes text contrast");
}
