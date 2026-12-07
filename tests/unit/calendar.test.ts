import assert from "node:assert/strict";
import test from "node:test";
import * as fc from "fast-check";
import { checkProperty } from "./fc-setup.js";
import { buildCalendarWeek, currentWednesday, HOUR } from "../../src/raid-calendar.js";
import { weekHolidays } from "../../src/raid-holidays.js";

const day = 86_400_000;
const halfHour = 1_800_000;
const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10);

// USER-MANUAL.md, Raid Availability: the new guild week starts at local Wednesday midnight.
// Reference epochs are UTC instants of local midnight on Wednesday 2026-01-07.
// Each zone keeps its offset across these Northern Hemisphere winter weeks.
const januaryReset = {
  "Europe/Budapest": "2026-01-06T23:00:00Z",
  "America/Los_Angeles": "2026-01-07T08:00:00Z",
  "Pacific/Kiritimati": "2026-01-06T10:00:00Z",
} as const;
type ResetZone = keyof typeof januaryReset;

test("the current Wednesday changes at each named zone's local midnight", () => {
  const zones: ResetZone[] = ["Europe/Budapest", "America/Los_Angeles", "Pacific/Kiritimati"];
  const firstWednesday = Date.UTC(2026, 0, 7);
  const formula = fc.property(fc.constantFrom(...zones), fc.integer({ min: -1, max: 3 }),
    fc.integer({ min: -day, max: 7 * day - 1 }), (zone, week, offset) => {
      const now = new Date(Date.parse(januaryReset[zone]) + week * 7 * day + offset);
      const expectedWeek = offset < 0 ? week - 1 : week;
      assert.equal(currentWednesday(zone, now), isoDate(firstWednesday + expectedWeek * 7 * day));
    });
  const examples: [ResetZone, number, number][] = zones.flatMap(zone =>
    [-1, 0].map((offset): [ResetZone, number, number] => [zone, 0, offset]));
  checkProperty(formula, { examples });
});

// The overlap and gap from tests/raid-calendar.ts. That suite pins the repeated 02:00
// in Budapest and absent 02:30 in New York. The property checks either side of both
// transitions and every generated half-hour against these known UTC transition instants.
const transitions = {
  overlap: { zone: "Europe/Budapest", week: "2026-10-21", start: "2026-10-20T22:00:00Z",
    change: "2026-10-25T01:00:00Z", before: 2, after: 1, length: 338 },
  gap: { zone: "America/New_York", week: "2026-03-04", start: "2026-03-04T05:00:00Z",
    change: "2026-03-08T07:00:00Z", before: -5, after: -4, length: 334 },
} as const;

test("half-hour slots cover the real instants across the autumn overlap and spring gap", () => {
  const overlap = buildCalendarWeek(transitions.overlap.week, transitions.overlap.zone);
  const gap = buildCalendarWeek(transitions.gap.week, transitions.gap.zone);
  const kind = fc.constantFrom("overlap" as const, "gap" as const);
  const slot = kind.chain(kind => fc.tuple(fc.constant(kind), fc.integer({ min: 0, max: transitions[kind].length - 1 })));
  const formula = fc.property(slot, ([kind, index]) => {
    const t = transitions[kind];
    const actual = kind === "overlap" ? overlap : gap;
    const start = Date.parse(t.start);
    const instant = start + index * halfHour;
    const hours = instant < Date.parse(t.change) ? t.before : t.after;
    const civil = new Date(instant + hours * 3_600_000).toISOString();
    assert.equal(actual.slots.length, t.length);
    assert.equal(actual.end, new Date(start + t.length * halfHour).toISOString());
    assert.deepEqual(actual.slots[index], {
      start: new Date(instant).toISOString(), day: (Date.parse(civil.slice(0, 10)) - Date.parse(t.week)) / day,
      time: civil.slice(11, 16), offset: `GMT${hours > 0 ? "+" : ""}${hours}`,
    });
  });
  // Europe repeats 02:00/02:30 at indices 196..199; New York jumps from 01:30 to 03:00 at 196.
  checkProperty(formula, { examples: [
    [["overlap", 196]], [["overlap", 197]], [["overlap", 198]], [["overlap", 199]],
    [["gap", 195]], [["gap", 196]],
  ] });
});

// USER-MANUAL.md, Plan a raid week: guild views count whole hours. The same two weeks in
// hourly steps keep both 02:00 hours in Budapest and skip New York's 02:00.
test("hourly slots cover the real instants across the autumn overlap and spring gap", () => {
  const hourly = { overlap: { ...transitions.overlap, length: 169 }, gap: { ...transitions.gap, length: 167 } };
  const overlap = buildCalendarWeek(hourly.overlap.week, hourly.overlap.zone, HOUR);
  const gap = buildCalendarWeek(hourly.gap.week, hourly.gap.zone, HOUR);
  const kind = fc.constantFrom("overlap" as const, "gap" as const);
  const slot = kind.chain(kind => fc.tuple(fc.constant(kind), fc.integer({ min: 0, max: hourly[kind].length - 1 })));
  const formula = fc.property(slot, ([kind, index]) => {
    const t = hourly[kind];
    const actual = kind === "overlap" ? overlap : gap;
    const start = Date.parse(t.start);
    const instant = start + index * HOUR;
    const hours = instant < Date.parse(t.change) ? t.before : t.after;
    const civil = new Date(instant + hours * 3_600_000).toISOString();
    assert.equal(actual.slots.length, t.length);
    assert.equal(actual.end, new Date(start + t.length * HOUR).toISOString());
    assert.deepEqual(actual.slots[index], {
      start: new Date(instant).toISOString(), day: (Date.parse(civil.slice(0, 10)) - Date.parse(t.week)) / day,
      time: civil.slice(11, 16), offset: `GMT${hours > 0 ? "+" : ""}${hours}`,
    });
  });
  // Europe repeats 02:00 at indices 98 and 99; New York jumps from 01:00 to 03:00 at 98.
  checkProperty(formula, { examples: [[["overlap", 98]], [["overlap", 99]], [["gap", 97]], [["gap", 98]]] });
});

// docs/RAID-HOLIDAYS.md selects the English country-level public/substitute rules in
// date-holidays 3.40.0. These fixed civil dates and labels come from that provider's
// getHolidays(2021) and getHolidays(2022) for US and GB, independently of weekHolidays.
const holidayWitnesses = [
  ["2021-12-24", "Christmas Day (substitute day)", "United States of America"],
  ["2021-12-25", "Christmas Day", "United States of America"],
  ["2021-12-25", "Christmas Day", "United Kingdom"],
  ["2021-12-27", "Christmas Day (substitute day)", "United Kingdom"],
  ["2021-12-28", "Boxing Day (substitute day)", "United Kingdom"],
  ["2021-12-31", "New Year’s Day (substitute day)", "United States of America"],
  ["2022-01-01", "New Year’s Day", "United States of America"],
  ["2022-01-03", "New Year’s Day (substitute day)", "United Kingdom"],
] as const;

test("holiday groups use local civil dates throughout a seven-day week including a year boundary", () => {
  const firstWednesday = Date.UTC(2021, 0, 6);
  checkProperty(fc.property(fc.integer({ min: 0, max: 53 }), week => {
    const start = firstWednesday + week * 7 * day;
    const holidays = weekHolidays(isoDate(start));
    for (const [date, groups] of Object.entries(holidays)) {
      assert.ok(date >= isoDate(start) && date <= isoDate(start + 6 * day), date);
      assert.equal(new Set(groups.map(group => group.name)).size, groups.length, date);
    }
    for (const [date, name, country] of holidayWitnesses) {
      const expected = date >= isoDate(start) && date <= isoDate(start + 6 * day);
      const present = holidays[date]?.find(group => group.name === name)?.countries.includes(country) ?? false;
      assert.equal(present, expected, `${date} ${country} ${name} (week of ${isoDate(start)})`);
    }
  }), { examples: [[50], [51], [52]] });
});
