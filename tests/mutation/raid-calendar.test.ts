import assert from "node:assert/strict";
import test from "node:test";
import { buildCalendarWeek, currentWednesday, HOUR, rankWindows } from "../../src/raid-calendar.js";

test("the week chooser refuses unusable dates and accepts named zones containing a hyphen", () => {
  // tests/raid-calendar.ts covers named zones, strict civil dates and Wednesday-only week selection.
  assert.equal(buildCalendarWeek("2026-03-04", "America/Port-au-Prince").slots[0]?.time, "00:00");
  assert.equal(currentWednesday("UTC", new Date("0099-01-07T00:00:00Z")), "0099-01-07");
  for (const date of ["2023-02-29", "2026-02-32", "2026-03-04T00:00:00Z", "2026-3-4", "9999-12-29"]) {
    assert.throws(() => buildCalendarWeek(date, "UTC"), e => e instanceof RangeError && e.message.trim().length > 0);
  }
  assert.throws(() => buildCalendarWeek("2026-03-04", "+01:00"), e => e instanceof RangeError && e.message.trim().length > 0);
});

test("rankings use full two-hour attendance then earliest start across unordered selections", () => {
  // USER-MANUAL.md "Plan a raid week": more available players win, then earlier starts.
  // Insert the least popular and latest candidate first to distinguish sorting from insertion order.
  const start = "2026-11-25T00:00:00Z";
  const end = "2026-12-02T00:00:00Z";
  function blocks(hour: number) {
    return new Set([3, 0, 2, 1].map(n => new Date(Date.parse(start) + (hour * 2 + n) * 1_800_000).toISOString()));
  }
  const players = new Map([
    ["a", blocks(12)], ["b", blocks(8)], ["c", blocks(8)], ["d", blocks(0)], ["e", blocks(0)],
  ]);
  assert.deepEqual(rankWindows(start, end, players, new Date(start)).windows.map(w => [w.start, w.count]), [
    ["2026-11-25T00:00:00.000Z", 2], ["2026-11-25T08:00:00.000Z", 2], ["2026-11-25T12:00:00.000Z", 1],
  ]);
});

test("historical raid suggestions remain available at and after the end of the guild week", () => {
  // Owner-confirmed M3 contract: completed weeks retain their historical rankings.
  const start = "2026-11-25T00:00:00.000Z";
  const end = "2026-12-02T00:00:00.000Z";
  const slots = new Set([0, 1, 2, 3].map(n => new Date(Date.parse(start) + n * 1_800_000).toISOString()));
  const members = new Map([["member", slots]]);
  for (const now of [Date.parse(end), Date.parse(end) + 1]) {
    assert.deepEqual(rankWindows(start, end, members, new Date(now)).best,
      { start, end: "2026-11-25T02:00:00.000Z", count: 1, userIds: ["member"] });
  }
});

test("hourly guild views refuse half-hour clock changes and start windows on whole hours", () => {
  // USER-MANUAL.md "Plan a raid week": guild views and suggestions use whole hours.
  assert.throws(() => buildCalendarWeek("2026-09-30", "Australia/Lord_Howe", HOUR),
    e => e instanceof RangeError && e.message.trim().length > 0);
  assert.equal(buildCalendarWeek("2026-09-30", "Australia/Lord_Howe").slots.at(-1)?.time, "23:30");
  assert.deepEqual(buildCalendarWeek("2026-11-25", "UTC", HOUR).slots.slice(0, 2).map(s => s.start),
    ["2026-11-25T00:00:00.000Z", "2026-11-25T01:00:00.000Z"]);
  const start = "2026-11-25T00:00:00.000Z";
  const end = "2026-12-02T00:00:00.000Z";
  const halves = (from: number, count: number) =>
    new Set(Array.from({ length: count }, (_, n) => new Date(Date.parse(start) + (from + n) * 1_800_000).toISOString()));
  // Two hours from 00:30 and from 01:00: half-hour views prefer 00:30, hourly views can only use 01:00.
  const players = new Map([["late", halves(1, 4)], ["long", halves(2, 4)]]);
  const ranked = rankWindows(start, end, players, new Date(start), HOUR);
  assert.equal(ranked.counts.length, 168);
  assert.deepEqual(ranked.counts.slice(0, 4), [0, 2, 1, 0]);
  assert.deepEqual(ranked.windows.map(w => [w.start, w.end, w.count]), [
    ["2026-11-25T01:00:00.000Z", "2026-11-25T03:00:00.000Z", 1],
  ]);
  assert.deepEqual(rankWindows(start, end, players, new Date(start)).windows.map(w => [w.start, w.count]), [
    ["2026-11-25T00:30:00.000Z", 1],
  ]);
});
