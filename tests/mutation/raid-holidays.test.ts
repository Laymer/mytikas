import assert from "node:assert/strict";
import test from "node:test";
import Holidays from "date-holidays";
import { weekHolidays } from "../../src/raid-holidays.js";

test("Wednesday includes country-level public holidays and excludes local observances", () => {
  // docs/RAID-HOLIDAYS.md selects only country-level public days. Names and types
  // below are independent lookups in date-holidays 3.40.0 for BB, CA, FR, IE, and HU.
  assert.ok(weekHolidays("2026-01-21")["2026-01-21"]?.find(h => h.name === "Errol Barrow Day")?.countries.includes("Barbados"));
  assert.ok(weekHolidays("2026-07-01")["2026-07-01"]?.find(h => h.name === "Canada Day")?.countries.includes("Canada"));
  assert.ok(weekHolidays("2026-07-08")["2026-07-14"]?.find(h => h.name === "Bastille Day")?.countries.includes("France"));
  const march = weekHolidays("2026-03-11");
  assert.ok(march["2026-03-15"]?.find(h => h.name === "National Day")?.countries.includes("Hungary"));
  const patrick = march["2026-03-17"]?.find(h => h.name === "St. Patrick’s Day");
  assert.ok(patrick);
  assert.ok(patrick.countries.includes("Ireland"));
  assert.equal(patrick.countries.includes("Canada"), false);
});

test("calendar summaries sort holiday names and their country names for display", () => {
  // Owner-confirmed M3 contract: keep locale-sorted holiday names and default string order for countries.
  const holidays = weekHolidays("2021-12-22");
  const groups = holidays["2021-12-26"]!;
  const names = groups.map(group => group.name);
  assert.ok(names.length > 1);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
  const countries = holidays["2021-12-25"]!.find(group => group.name === "Christmas Day")!.countries;
  assert.ok(countries.length > 1);
  assert.deepEqual(countries, [...countries].sort());
});

test("the holiday cache evicts the oldest country-year at five years of jurisdictions", t => {
  // Owner-confirmed M3 bound. Count the real provider's computations; no access to the private cache.
  const provider = t.mock.method(Holidays.prototype, "getHolidays");
  function misses(week: string) {
    const before = provider.mock.callCount();
    weekHolidays(week);
    return provider.mock.callCount() - before;
  }
  const firstPair = misses("2036-12-31"); // Insert 2036 and 2037 for each jurisdiction, interleaved.
  assert.equal(misses("2036-12-03"), 0); // Hits must not refresh insertion order.
  const countries = misses("2032-12-01");
  assert.ok(countries > 0);
  assert.equal(firstPair, 2 * countries);
  assert.equal(misses("2033-12-28"), 2 * countries);
  assert.equal(misses("2035-12-05"), countries);
  // One cohort has now been evicted. Reloading 2036 in insertion order evicts each remaining
  // 2036 entry just before its turn. A capacity of 5N+1 leaves the last entry in cache.
  assert.equal(misses("2036-12-03"), countries);
});
