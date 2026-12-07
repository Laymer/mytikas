import assert from "node:assert/strict";
import { buildCalendarWeek, currentWednesday, HOUR, rankWindows } from "../src/raid-calendar.js";

const guild = "Europe/Budapest";
const us = "America/New_York";
assert.equal(currentWednesday(guild, new Date("2026-11-24T23:00:00Z")), "2026-11-25");
assert.equal(currentWednesday(us, new Date("2026-11-24T23:00:00Z")), "2026-11-18");
assert.equal(currentWednesday(us, new Date("2026-11-25T05:00:00Z")), "2026-11-25");
for (const invalid of ["2026-02-31", "2026-11-24", "2026-1-7", ""])
  assert.throws(() => buildCalendarWeek(invalid, guild), RangeError);
for (const invalid of ["", "+01:00", "Unknown/Clock"])
  assert.throws(() => buildCalendarWeek("2026-11-25", invalid), RangeError);

const euFall = buildCalendarWeek("2026-10-21", guild);
const usFall = buildCalendarWeek("2026-10-21", us);
assert.equal(euFall.slots.length, 338);
assert.equal(usFall.slots.length, 336);
assert.deepEqual(euFall.slots.filter(s => s.day === 4 && s.time === "02:00"), [
  {start: "2026-10-25T00:00:00.000Z", day: 4, time: "02:00", offset: "GMT+2"},
  {start: "2026-10-25T01:00:00.000Z", day: 4, time: "02:00", offset: "GMT+1"},
]);
assert.equal(buildCalendarWeek("2026-10-28", us).slots.length, 338);
assert.equal(buildCalendarWeek("2026-10-28", guild).slots.length, 336);
const usSpring = buildCalendarWeek("2026-03-04", us);
assert.equal(usSpring.slots.length, 334);
assert.equal(usSpring.slots.some(s => s.day === 4 && s.time === "02:30"), false);
assert.equal(buildCalendarWeek("2026-03-04", guild).slots.length, 336);
const nepal = buildCalendarWeek("2026-03-04", "Asia/Kathmandu");
assert.deepEqual(nepal.slots[0], {start:"2026-03-03T18:15:00.000Z", day:0, time:"00:00", offset:"GMT+5:45"});
assert.equal(nepal.slots.at(-1)?.day, 6);

// Guild views use whole hours: the same weeks, including the repeated and the skipped hour.
const euFallHours = buildCalendarWeek("2026-10-21", guild, HOUR);
assert.equal(euFallHours.slots.length, 169);
assert.deepEqual([euFallHours.start, euFallHours.end], [euFall.start, euFall.end]);
assert.deepEqual(euFallHours.slots.filter(s => s.day === 4 && s.time === "02:00"), [
  {start: "2026-10-25T00:00:00.000Z", day: 4, time: "02:00", offset: "GMT+2"},
  {start: "2026-10-25T01:00:00.000Z", day: 4, time: "02:00", offset: "GMT+1"},
]);
const euSpringHours = buildCalendarWeek("2026-03-25", guild, HOUR);
assert.equal(euSpringHours.slots.length, 167);
assert.equal(euSpringHours.slots.some(s => s.day === 4 && s.time === "02:00"), false);
assert.equal(buildCalendarWeek("2026-11-25", guild, HOUR).slots.length, 168);
// Local hours stay whole in half-hour zones; a half-hour clock change cannot be shown hourly.
assert.equal(buildCalendarWeek("2026-03-04", "Asia/Kolkata", HOUR).slots.every(s => s.time.endsWith(":00")), true);
assert.throws(() => buildCalendarWeek("2026-09-30", "Australia/Lord_Howe", HOUR), RangeError);
assert.equal(buildCalendarWeek("2026-09-30", "Australia/Lord_Howe").slots.length, 335);

const week = buildCalendarWeek("2026-11-25", guild);
const from = (start: string, blocks: number) => new Set(
  Array.from({length: blocks}, (_, i) => new Date(Date.parse(start) + i * 1_800_000).toISOString()),
);
const beforeWeek = new Date("2026-11-20T00:00:00Z");
const players = new Map([
  ["all evening", from("2026-11-26T21:00:00Z", 9)],
  ["first raid", from("2026-11-26T21:00:00Z", 5)],
  ["missing a block", from("2026-11-26T21:00:00Z", 4)],
  ["off grid", from("2026-11-26T20:45:00Z", 5)],
]);
players.get("missing a block")!.delete("2026-11-26T22:00:00.000Z");
const ranked = rankWindows(week.start, week.end, players, beforeWeek);
assert.deepEqual(ranked.best, {
  start: "2026-11-26T21:00:00.000Z", end:"2026-11-26T23:00:00.000Z", count: 3,
  userIds: ["all evening", "first raid", "off grid"],
});
assert.deepEqual(ranked.alternative, {
  start: "2026-11-26T23:00:00.000Z", end:"2026-11-27T01:00:00.000Z", count: 1, userIds: ["all evening"],
});
const ongoing = rankWindows(week.start, week.end, players, new Date("2026-11-26T21:00:00.001Z"));
assert.equal(ongoing.best?.start, "2026-11-26T21:30:00.000Z");
assert.equal(ongoing.best?.count, 2);
const empty = rankWindows(week.start, week.end, new Map(), beforeWeek);
assert.deepEqual(empty, {best:null, alternative:null, windows:[], counts:week.slots.map(() => 0)});
const tied = rankWindows(week.start, week.end, new Map([["evening",from("2026-11-26T16:00:00Z",16)]]), beforeWeek);
assert.deepEqual(tied.windows.map(w => w.start), [
  "2026-11-26T16:00:00.000Z", "2026-11-26T18:00:00.000Z", "2026-11-26T20:00:00.000Z",
]);
assert.deepEqual(tied.windows.slice(0,2), [tied.best, tied.alternative]);
const shorter = new Map([["early",from("2026-11-26T18:00:00Z",3)],["late",from("2026-11-26T18:30:00Z",3)]]);
const partial = rankWindows(week.start,week.end,shorter,beforeWeek);
assert.equal(partial.best, null);
assert.deepEqual(partial.counts.filter(n => n > 0), [1,2,2,1]);
assert.deepEqual(ongoing.counts, ranked.counts);

const reset = new Map([["boundary", from("2026-12-01T21:30:00Z", 6)]]);
assert.equal(rankWindows(week.start,week.end,reset,beforeWeek).best, null);
reset.set("boundary", from("2026-12-01T21:00:00Z", 6));
const ending = rankWindows(week.start,week.end,reset,beforeWeek);
assert.equal(ending.best?.end, week.end);
assert.equal(ending.alternative, null);
const acrossFold = new Map([["both hours", from("2026-10-25T00:00:00Z", 4)]]);
const foldRanked = rankWindows(euFall.start, euFall.end, acrossFold, new Date("2026-10-01T00:00:00Z"));
assert.equal(foldRanked.best?.end, "2026-10-25T02:00:00.000Z");
assert.equal(foldRanked.counts.length,338);
assert.deepEqual(euFall.slots.filter((_,index) => foldRanked.counts[index]).map(s=>s.time),["02:00","02:30","02:00","02:30"]);

// Hourly guild views count whole hours and only start windows on the hour.
const hourly = rankWindows(week.start, week.end, players, beforeWeek, HOUR);
assert.equal(hourly.counts.length, 168);
assert.deepEqual([hourly.best, hourly.alternative], [ranked.best, ranked.alternative]);
assert.deepEqual(hourly.counts.filter(n => n > 0), [4,3,1,1]);
const ongoingHourly = rankWindows(week.start, week.end, players, new Date("2026-11-26T21:00:00.001Z"), HOUR);
assert.deepEqual([ongoingHourly.best?.start, ongoingHourly.best?.count], ["2026-11-26T22:00:00.000Z", 1]);
assert.equal(ongoingHourly.alternative, null);
const halfPast = new Map([["late", from("2026-11-26T18:30:00Z", 4)]]);
assert.equal(rankWindows(week.start, week.end, halfPast, beforeWeek).best?.start, "2026-11-26T18:30:00.000Z");
const halfPastHourly = rankWindows(week.start, week.end, halfPast, beforeWeek, HOUR);
assert.equal(halfPastHourly.best, null);
assert.deepEqual(halfPastHourly.counts.filter(n => n > 0), [1]);
const foldHourly = rankWindows(euFall.start, euFall.end, acrossFold, new Date("2026-10-01T00:00:00Z"), HOUR);
assert.equal(foldHourly.counts.length, 169);
assert.equal(foldHourly.best?.end, "2026-10-25T02:00:00.000Z");
assert.deepEqual(euFallHours.slots.filter((_, index) => foldHourly.counts[index]).map(s => s.time + " " + s.offset),
  ["02:00 GMT+2", "02:00 GMT+1"]);
console.log("Raid calendar and recommendation checks passed");
