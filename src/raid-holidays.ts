import Holidays from "date-holidays";

// UN M49 Europe, Northern America, Central America and Caribbean, ISO alpha-2.
const jurisdictions = [
  "BY BG CZ HU PL MD RO RU SK UA AX DK EE FO FI GG IS IE IM JE LV LT NO SJ SE GB",
  "AL AD BA HR GI GR VA IT MT ME MK PT SM RS SI ES AT BE FR DE LI LU MC NL CH",
  "BM CA GL PM US BZ CR SV GT HN MX NI PA",
  "AI AG AW BS BB BQ VG KY CU CW DM DO GD GP HT JM MQ MS PR BL KN LC MF VC SX TT TC VI",
].join(" ").split(" ");
const countries = new Holidays().getCountries("en");
type Entry = { date: string; name: string };
const cache = new Map<string, Entry[]>();

function countryYear(country: string, year: number) {
  const key = country + year;
  let entries = cache.get(key);
  if (!entries) {
    const holidays = new Holidays(country, { languages: ["en"], types: ["public"] });
    entries = holidays.getHolidays(year).filter(h => h.type === "public")
      .map(h => ({ date: h.date.slice(0, 10), name: h.name }));
    if (cache.size >= jurisdictions.length * 5) cache.delete(cache.keys().next().value!);
    cache.set(key, entries);
  }
  return entries;
}

export function weekHolidays(week: string) {
  const end = new Date(Date.parse(week) + 6 * 86400000).toISOString().slice(0, 10);
  const days = new Map<string, Map<string, Set<string>>>();
  for (const country of jurisdictions) {
    if (!countries[country]) continue;
    for (const year of new Set([Number(week.slice(0,4)), Number(end.slice(0,4))])) {
      for (const {date, name} of countryYear(country, year)) {
        if (date < week || date > end) continue;
        const names = days.get(date) ?? new Map<string, Set<string>>();
        const group = names.get(name) ?? new Set<string>();
        group.add(countries[country]!);
        names.set(name, group);
        days.set(date, names);
      }
    }
  }
  return Object.fromEntries([...days].map(([date, names]) => [date,
    [...names].sort(([a],[b]) => a.localeCompare(b)).map(([name, group]) => ({name, countries: [...group].sort()}))]));
}
