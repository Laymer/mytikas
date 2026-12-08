import { prepareMutationContext, collectMutationCoverage } from "../qa/mutation/browser.mjs";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { harness, Client } from "./harness.ts";
import { openMyTikas } from "./nav.ts";
import { checkpoints } from "../racing/assets/course.js";
const h = await harness(),
  sessions = [],
  states = [],
  errors = [],
  seenLaps = [new Set(), new Set()];
let browser;
const collectCoverage = process.env.RACING_COVERAGE === "1";
try {
  browser = await chromium.launch();
  const base = h.cfg.origin + "/api/racing";
  for (let i = 0; i < 2; i++) {
    const c = new Client(h.cfg.origin),
      name = ["Harbor Rider", "Jungle Rider"][i];
    for (const path of ["/play", "/assets/game.js", ""])
      assert.equal((await fetch(base + path)).status, 401);
    await c.signup(name);
    async function access(status) {
      for (const path of ["/play", "/assets/game.js", ""])
        assert.equal(
          (await fetch(base + path, { headers: { Cookie: c.cookie } })).status,
          status,
        );
      assert.equal((await c.request("/api/racing/ticket", {})).status, status);
    }
    await access(403);
    const {
      rows: [person],
    } = await h.pool.query(
      "UPDATE applications SET status='JOINED' WHERE character_name=$1 RETURNING user_id",
      [name],
    );
    await access(200);
    const context = await browser.newContext({
      hasTouch: !!i,
      viewport: i ? { width: 844, height: 390 } : { width: 960, height: 600 },
    });
    await prepareMutationContext(context);
    const [key, ...value] = c.cookie.split("=");
    await context.addCookies([
      { name: key, value: value.join("="), url: h.cfg.origin },
    ]);
    const page = await context.newPage();
    if (collectCoverage) await page.coverage.startJSCoverage({ resetOnNavigation: false });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("websocket", (ws) =>
      ws.on("framereceived", ({ payload }) => {
        const state = JSON.parse(String(payload));
        states[i] = state;
        if (state)
          seenLaps[i].add(
            state.riders.find((p) => p.id === person.user_id).state.lap,
          );
      }),
    );
    await page.goto(h.cfg.origin + "/account.html");
    await openMyTikas(page);
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Mytikas Wave", exact: true })
      .click();
    await expect(page).toHaveURL(base + "/play");
    await expect(
      page.getByRole("heading", { name: "Mytikas Wave", exact: true }),
    ).toBeVisible();
    sessions.push({ page, c, id: person.user_id, context });
  }
  const [a, b] = sessions;
  await a.page.getByRole("button", { name: "Solo practice" }).click();
  await a.page.keyboard.down("ArrowUp");
  await a.page.waitForTimeout(600);
  await a.page.keyboard.up("ArrowUp");
  await a.page.getByText("Restart practice").click();
  await expect(a.page.locator("#hud")).toContainText("Lap 1/3");
  await a.page.getByText("Back to docks").click();
  await a.page.getByText("Create room").click();
  await b.page.getByRole("button", { name: /Harbor Rider/ }).click();
  for (const { page } of sessions)
    await page.getByRole("button", { name: "Ready", exact: true }).click();
  await a.page.getByText("Start countdown").click();
  await Promise.all(
    sessions.map(({ page }) =>
      expect(page.locator("#count")).toHaveText(/[123]/),
    ),
  );
  assert.equal(states[0].start, states[1].start);
  const cdp = await b.context.newCDPSession(b.page);
  const buttons = {};
  for (const key of ["ArrowUp", "ArrowLeft", "ArrowRight"]) {
    const rect = await b.page.locator('[data-key="' + key + '"]').boundingBox();
    buttons[key] = {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
      id: Object.keys(buttons).length + 1,
    };
  }
  const held = [new Set(), new Set()];
  async function drive(i) {
    const room = states[i];
    if (!room || room.phase !== "race") return;
    const { page, id } = sessions[i],
      s = room.riders.find((p) => p.id === id).state;
    const g = checkpoints[s.next],
      delta = Math.atan2(g.x + 5 * g.nx - s.x, g.z + 5 * g.nz - s.z) - s.yaw;
    const angle = Math.atan2(Math.sin(delta), Math.cos(delta)),
      want = new Set();
    if (!s.finished) {
      if (s.speed < 16) want.add("ArrowUp");
      if (Math.abs(angle) > 0.09)
        want.add(angle > 0 ? "ArrowRight" : "ArrowLeft");
    }
    for (const key of [...held[i]])
      if (!want.has(key)) {
        held[i].delete(key);
        if (!i) await page.keyboard.up(key);
        else
          await cdp
            .send("Input.dispatchTouchEvent", {
              type: "touchEnd",
              touchPoints: [],
            })
            .then(async () => {
              if (held[i].size)
                await cdp.send("Input.dispatchTouchEvent", {
                  type: "touchStart",
                  touchPoints: [...held[i]].map((k) => buttons[k]),
                });
            });
      }
    for (const key of want)
      if (!held[i].has(key)) {
        held[i].add(key);
        if (!i) await page.keyboard.down(key);
        else
          await cdp.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [...held[i]].map((k) => buttons[k]),
          });
      }
  }
  const deadline = Date.now() + 210000;
  while (states.some((s) => s.phase !== "results") && Date.now() < deadline) {
    await Promise.all([drive(0), drive(1)]);
    await new Promise((ok) => setTimeout(ok, 80));
  }
  assert.ok(
    states.every((s) => s.phase === "results"),
    JSON.stringify(states.map((r) => r.riders.map((p) => p.state))),
  );
  for (const laps of seenLaps) assert.deepEqual([...laps], [0, 1, 2, 3]);
  const orders = await Promise.all(
    sessions.map(({ page }) => page.locator("#list li").allTextContents()),
  );
  assert.deepEqual(orders[0], orders[1]);
  assert.ok(orders[0].every((line) => line.endsWith(" s")));
  for (const { page } of sessions) await collectMutationCoverage(page);
  const entries = collectCoverage
    ? (await Promise.all(sessions.map(({ page }) => page.coverage.stopJSCoverage()))).flat()
    : [];
  await h.pool.query(
    "UPDATE applications SET status='REOPENED' WHERE user_id=$1",
    [a.id],
  );
  await a.page.waitForURL("**/account.html", { timeout: 12000 });
  assert.equal((await a.c.request("/api/racing/ticket", {})).status, 403);
  assert.deepEqual(errors, []);
  if (collectCoverage) {
    await mkdir("coverage/raw/frontend", { recursive: true });
    await writeFile("coverage/raw/frontend/racing.json", JSON.stringify({ origin: h.cfg.origin, entries }));
  }
  console.log(
    "Keyboard and landscape multitouch completed three laps:",
    orders[0],
  );
} finally {
  await browser?.close();
  await h.stop();
}
