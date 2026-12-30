// Optional cold-load lab. Keep device-dependent timings separate from CI assertions.
// Run with node --import tsx tests/highhall-performance.mjs
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { Client, harness } from "./harness.ts";

function observePage() {
  const metrics = window.lab = { lcp: 0, cls: 0, interaction: null };
  let first = -Infinity, last = -Infinity, score = 0;
  function observe(type, record, options = {}) {
    new PerformanceObserver(list => list.getEntries().forEach(record)).observe({ type, buffered: true, ...options });
  }
  observe("largest-contentful-paint", entry => { metrics.lcp = entry.startTime; });
  observe("layout-shift", entry => {
    if (entry.hadRecentInput) return;
    if (entry.startTime - last >= 1000 || entry.startTime - first >= 5000) {
      first = entry.startTime;
      score = 0;
    }
    last = entry.startTime;
    score += entry.value;
    metrics.cls = Math.max(metrics.cls, score);
  });
  // Longest observed interaction event in this short scenario. No field INP estimate.
  function sample(entry) {
    metrics.interaction = Math.max(metrics.interaction ?? 0, entry.duration);
  }
  observe("first-input", sample);
  observe("event", entry => { if (entry.interactionId) sample(entry); }, { durationThreshold: 16 });
}

const profiles = [
  { width: 390, height: 844, mobile: true },
  { width: 1440, height: 900, mobile: false },
];
const h = await harness();
let browser;
try {
  browser = await chromium.launch();
  const admin = new Client(h.cfg.origin), applicant = new Client(h.cfg.origin);
  await admin.login();
  await applicant.signup("Metrics Summit");
  const [name, value] = admin.cookie.split("=");
  const review = (await applicant.application()).application.id;
  const pages = [
    ["signup", "/account.html", "#signup-email"],
    ["review", "/admin.html#" + review, "#review-note"],
    ["agenda", "/availability.html", "#agenda .slot"],
  ];
  const rows = [];
  for (let trial = 1; trial <= 5; trial++) {
    for (const { width, height, mobile } of profiles) {
      for (const [view, path, ready] of pages) {
        for (const theme of trial % 2 ? ["classic", "highhall"] : ["highhall", "classic"]) {
          assert.equal((await admin.request("/api/admin/theme", { theme })).status, 200);
          const context = await browser.newContext({
            viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
            deviceScaleFactor: mobile ? 2 : 1, timezoneId: "Europe/Budapest",
          });
          if (view !== "signup") await context.addCookies([{ name, value, url: h.cfg.origin, httpOnly: true, sameSite: "Lax" }]);
          const page = await context.newPage();
          if (mobile) {
            const cdp = await context.newCDPSession(page);
            await cdp.send("Network.enable");
            await cdp.send("Network.emulateNetworkConditions", {
              offline: false, latency: 80, downloadThroughput: 500000, uploadThroughput: 250000,
            });
            await cdp.send("Emulation.setCPUThrottlingRate", { rate: 2 });
          }
          await page.addInitScript(observePage);
          await page.goto(h.cfg.origin + path, { waitUntil: "networkidle" });
          await page.locator(ready).first().waitFor();
          const bytes = await page.evaluate(() => {
            const resources = [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")];
            return resources.reduce((sum, entry) => sum + entry.transferSize, 0);
          });
          if (view === "signup") {
            await page.locator("#login-email").click();
            await page.keyboard.type("abc", { delay: 100 });
          } else if (view === "review") {
            await page.getByText("Admin tools · rules and account roles", { exact: true }).click();
            await page.locator(".transition summary").click();
          } else {
            const slot = page.locator('.slot[data-day="0"][data-time="10:00"]').first();
            await slot.click();
            await slot.click();
          }
          // Allow the buffered Event Timing observer to report the last input.
          await page.waitForTimeout(300);
          const metrics = await page.evaluate(() => window.lab);
          assert.ok(metrics.lcp > 0);
          rows.push({ trial, width, view, theme, bytes, ...metrics });
          await context.close();
        }
      }
    }
  }

  await mkdir("test-results/highhall", { recursive: true });
  await writeFile("test-results/highhall/lab.json", JSON.stringify({ chromium: browser.version(), rows }, null, 2));
  const groups = Object.groupBy(rows, r => [r.width, r.view, r.theme].join(" "));
  console.log("Five cold loads per group. Medians in milliseconds, CLS units and bytes.");
  console.table(Object.entries(groups).map(([group, runs]) => {
    const median = key => runs.map(r => r[key]).filter(v => v != null).sort((a, b) => a - b)[2] ?? null;
    return { group, lcp: median("lcp"), cls: median("cls"), event: median("interaction"), bytes: median("bytes") };
  }));
} finally {
  await browser?.close();
  await h.stop();
}
