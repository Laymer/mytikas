import assert from "node:assert/strict";
import { expect, type Browser, type Page } from "@playwright/test";

const scenes: Record<string, string> = {
  "/account.html": "high-hall",
  "/fighters.html": "champions-balcony",
  "/roster.html": "war-table",
  "/availability.html": "strategist-ridges",
  "/admin.html": "council-chamber",
  "/email.html": "dawn-peaks",
  "/addon.html": "guild-armoury",
  "/blacklist.html": "watchtower",
};

// Review output is never written to the approved First Light fixtures.
export async function captureDesign(page: Page, theme: string, path: string, state = "page") {
  if (process.env.HIGHHALL_GALLERY !== "1") return;
  const name = path === "/" ? "summit" : path === "/api/racing/play" ? "wave" : path.slice(1, -5);
  await page.screenshot({
    path: `test-results/highhall/${theme}/${page.viewportSize()!.width}-${name}-${state}.png`,
    animations: "disabled", fullPage: state !== "menu",
  });
}

// The existing solid-background test deliberately ignores paintings. Capture the
// true composite with just the text suppressed, preserving layout and line wraps.
async function introContrast(page: Page) {
  const intro = page.locator(".portal-intro");
  const png = await intro.screenshot({
    style: ".portal-intro :is(h1, p) { visibility: hidden !important }", scale: "css",
  });
  const samples = await intro.evaluate(async (panel, data) => {
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const bounds = panel.getBoundingClientRect();
    const results = [];
    const linear = Array.from({ length: 256 }, (_, i) =>
      i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4);
    for (const text of panel.querySelectorAll("h1, p")) {
      if (!text.textContent?.trim()) continue;
      const before = results.length;
      const style = getComputedStyle(text);
      const [r, g, b] = style.color.match(/\d+/g)!.map(Number);
      const fg = linear[r!]! * 0.2126 + linear[g!]! * 0.7152 + linear[b!]! * 0.0722;
      const size = parseFloat(style.fontSize);
      const required = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const line of range.getClientRects()) {
        if (!line.width || !line.height) continue;
        const pixels = context.getImageData(line.x - bounds.x, line.y - bounds.y, line.width, line.height).data;
        let ratio = Infinity;
        for (let i = 0; i < pixels.length; i += 4) {
          const bg = linear[pixels[i]!]! * 0.2126 + linear[pixels[i+1]!]! * 0.7152 + linear[pixels[i+2]!]! * 0.0722;
          ratio = Math.min(ratio, (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05));
        }
        results.push({ label: text.textContent, ratio, required });
      }
      if (before === results.length) throw new Error("Missing introduction text: " + text.textContent);
    }
    return results;
  }, png.toString("base64"));
  assert.ok(samples.length > 0, "Introduction has visible text");
  assert.deepEqual(samples.filter(line => line.ratio < line.required), [], `${page.url()} text over artwork`);
}

export async function checkHighHall(page: Page, path: string, art: string[]) {
  const scene = scenes[path];
  const paintings = art.filter(file => file.includes("/scenes/"));
  assert.equal(paintings.length, scene ? 1 : 0, `${path} selects only its own painting: ${paintings}`);
  if (scene) {
    assert.ok(paintings[0]!.startsWith(`/themes/highhall/scenes/${scene}-`), path);
    await introContrast(page);
  }

  // Exercise the remaining target widths in the desktop pass. Calendar and
  // roster overflow must stay confined to their own scrollable regions.
  const original = page.viewportSize()!;
  if (original.width !== 1280) return;
  for (const [width, height] of [[320,568], [430,932], [768,1024], [1024,768], [1440,1000],
    [1920,1080], [2560,1440], [3440,1440], [3840,2160]] as const) {
    await page.setViewportSize({ width, height });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `High Hall ${width}${path} overflows horizontally by ${overflow}px`);
    if (process.env.HIGHHALL_GALLERY === "1") {
      await page.waitForLoadState("networkidle");
      await captureDesign(page, "highhall", path);
    }
  }
  await page.setViewportSize(original);
}

// Keep changes in the draft UI so every design starts with the same records.
export async function designInteractions(page: Page, theme: string, path: string) {
  if (path === "/admin.html") {
    await page.getByText("Edit Raid Rosters", { exact: true }).click();
    const cells = page.locator("button.roster-cell");
    await cells.first().press("Enter");
    await expect(page.locator("#slot-member")).toBeFocused();
    await page.locator("#slot-member").selectOption({ label: "Theme Rider" });
    await page.locator("#slot-role").selectOption("HEALER");
    await page.getByRole("button", { name: "Apply to draft" }).click();
    await expect(cells.first()).toContainText("Theme Rider");
    await expect(cells.first()).toBeFocused();
    await cells.nth(1).click();
    await expect(page.locator("#slot-member option").filter({ hasText: "Theme Rider" })).toBeDisabled();
    await captureDesign(page, theme, path, "edit");
    await page.keyboard.press("Escape");
    await expect(cells.nth(1)).toBeFocused();
  }
  if (path === "/availability.html") {
    const selected = page.locator("#agenda .slot[aria-pressed=true]");
    await expect(selected).toHaveCount(0);
    await page.locator("#agenda .slot").first().press("Space");
    await page.keyboard.press("Shift+ArrowDown");
    await expect(selected).toHaveCount(2);
    await expect(page.locator(".agenda-bar")).toHaveClass(/is-dirty/);
    await expect(page.locator("#save")).toBeInViewport();
    await captureDesign(page, theme, path, "selection");
    await page.keyboard.press("ControlOrMeta+z");
    await page.locator("#undo").click();
    await expect(selected).toHaveCount(0);
    await expect(page.locator("#undo")).toBeDisabled();
    if (theme === "highhall" && page.viewportSize()!.width === 390) {
      // Move back across a horizontally scrolled row. Checking the focus
      // target alone cannot tell if the sticky day label overlaps its text.
      await page.emulateMedia({ reducedMotion: "reduce" });
      const ranked = page.locator(".rank-slot");
      await ranked.nth(23).focus();
      for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowLeft");
      await expect(ranked.nth(3)).toBeFocused();
      await expect(ranked.nth(3)).toBeInViewport();
      assert.ok(await ranked.nth(3).evaluate(slot =>
        slot.getBoundingClientRect().left >= slot.closest("tr")!.querySelector("th")!.getBoundingClientRect().right
      ), "The focused hour clears the sticky day label");

      // Return from the week end to the first hour, under the sticky Save
      // bar and time headings. The cell must actually receive hit testing.
      const slots = page.locator("#agenda .slot");
      await slots.last().focus();
      await page.locator("#agenda tbody tr").nth(1).locator(".slot").first().press("ArrowUp");
      await expect(slots.first()).toBeFocused();
      await expect(page.locator("#save")).toBeInViewport();
      assert.ok(await slots.first().evaluate(slot => {
        const box = slot.getBoundingClientRect();
        return box.top >= document.querySelector(".agenda-bar")!.getBoundingClientRect().bottom
          && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === slot;
      }), "The focused agenda hour is visible below Save and the sticky headings");
      await page.emulateMedia({ reducedMotion: null });
    }
  }
}

// No route interception here. A second browser context uses its real HTTP
// cache when the admin saves High Hall and later returns to Current UI.
export async function highHallSelection(browser: Browser, staff: Page, origin: string) {
  const visitor = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  try {
    const picker = staff.getByLabel("Active design");
    const save = staff.getByRole("button", { name: "Save design" });
    await expect(picker.locator("option")).toHaveText([
      "Current UI", "Marble Temple", "Summit Night", "War Camp", "First Light — The High Hall",
    ]);
    await visitor.goto(origin + "/account.html");
    await expect(visitor.locator("#login")).toBeVisible();
    await expect(visitor.locator("body")).toHaveCSS("background-color", "rgb(11, 14, 20)");
    await captureDesign(visitor, "classic", "/account.html", "guest");
    await picker.selectOption("highhall");
    await expect(staff.locator("body")).toHaveCSS("background-color", "rgb(11, 14, 20)");
    await save.click();
    await expect(staff.locator("#message")).toHaveText("Site design saved.");
    await expect(staff.locator("body")).toHaveCSS("background-color", "rgb(13, 21, 33)");
    await expect(staff.locator('link[href^="/theme.css"]')).toHaveAttribute("href", /^\/theme\.css\?saved=\d+$/);
    await expect(visitor.locator("body")).toHaveCSS("background-color", "rgb(11, 14, 20)");
    const paintings: string[] = [];
    visitor.on("response", response => {
      if (response.url().startsWith(origin + "/themes/highhall/scenes/") && response.ok()) paintings.push(response.url());
    });
    await visitor.goto(origin + "/account.html");
    await expect(visitor.locator("#signup")).toBeVisible();
    await expect(visitor.locator("body")).toHaveCSS("background-color", "rgb(13, 21, 33)");
    await expect.poll(() => paintings.length, { message: "The unsigned account loads one painting" }).toBe(1);
    await visitor.waitForLoadState("networkidle");
    assert.equal(paintings.length, 1);
    assert.match(paintings[0]!, /\/ceremonial-gates-/);
    await introContrast(visitor);
    await captureDesign(visitor, "highhall", "/account.html", "guest");
    await visitor.getByLabel("Why do you want to join?").fill("A".repeat(301));
    await expect(visitor.locator("#counter")).toHaveText("301 / 300 characters");
    assert.equal(await visitor.locator("#motivation").evaluate(el => (el as HTMLTextAreaElement).checkValidity()), false);

    // An independent page can still submit a form and see its focused alert
    // even if all the optional images fail to load.
    const offlineArt = await browser.newPage({ viewport: { width: 320, height: 568 } });
    await offlineArt.route(origin + "/themes/highhall/**", route => route.abort());
    await offlineArt.route(origin + "/api/auth/login", route => route.fulfill({ status: 401, json: {} }));
    await offlineArt.goto(origin + "/account.html");
    await offlineArt.locator("#login-email").fill("visitor@example.test");
    await offlineArt.locator("#login-password").fill("Invalid-password");
    await offlineArt.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(offlineArt.getByRole("alert")).toHaveText("Email or password is incorrect.");
    await expect(offlineArt.getByRole("alert")).toBeFocused();
    await captureDesign(offlineArt, "highhall", "/account.html", "failed-art");
    await offlineArt.close();

    await staff.reload();
    await staff.getByText("Admin tools · rules and account roles", { exact: true }).click();
    await expect(picker).toHaveValue("highhall");
    await expect(staff.locator("#detail .tag")).toHaveText("REOPENED");
    await captureDesign(staff, "highhall", "/admin.html", "review");
    await picker.selectOption("classic");
    await save.click();
    await expect(staff.locator("body")).toHaveCSS("background-color", "rgb(11, 14, 20)");
    await visitor.goto(origin + "/account.html");
    await expect(visitor.locator("body")).toHaveCSS("background-color", "rgb(11, 14, 20)");
  } finally {
    await visitor.close();
  }
}

// The game loads /theme.css after game.css. Compare actual lobby pixels and
// protected geometry in solo practice, including the short landscape layout.
export async function wavePresentation(page: Page) {
  await page.mouse.move(0, 0);
  const lobby = await page.locator("#lobby").screenshot({ animations: "disabled" });
  const practice = [];
  const viewport = page.viewportSize()!;
  for (const size of viewport.width === 390 ? [viewport, { width: 844, height: 390 }] : [viewport]) {
    await page.setViewportSize(size);
    await page.locator("#practice").click();
    await expect(page.locator("#hud")).toContainText("Lap 1/3");
    await page.mouse.move(0, 0);
    practice.push(await page.evaluate(() => {
      const canvas = document.querySelector("canvas")!;
      const boxes = [...document.querySelectorAll("#water, canvas, #hud, #count, .touch, .touch button, #driving, #driving button")].map(el => {
        const rect = el.getBoundingClientRect(), style = getComputedStyle(el);
        return {
          id: el.id || el.className || el.tagName, x: rect.x + scrollX, y: rect.y + scrollY,
          width: rect.width, height: rect.height, font: style.font, color: style.color,
          background: style.background, border: style.border, touch: style.touchAction,
        };
      });
      return { buffer: [canvas.width, canvas.height], boxes };
    }));
    await page.locator("#exit").click();
    await expect(page.locator("#lobby")).toBeVisible();
  }
  return { lobby, practice };
}
