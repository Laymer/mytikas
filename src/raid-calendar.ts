const MINUTE = 60_000;
export const HALF_HOUR = 30 * MINUTE;
export const HOUR = 2 * HALF_HOUR;
const TWO_HOURS = 2 * HOUR;
const DAY = 24 * 60 * MINUTE;

function calendarFormatter(timeZone: string) {
  if (typeof timeZone !== "string" || !timeZone || /^[+-]/.test(timeZone))
    throw new RangeError("Choose a named time zone.");
  return new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hourCycle: "h23", hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset",
  });
}

function localParts(formatter: Intl.DateTimeFormat, instant: number) {
  const fields = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]));
  return {
    date: `${fields.year!.padStart(4, "0")}-${fields.month}-${fields.day}`,
    time: `${fields.hour}:${fields.minute}`,
    offset: fields.timeZoneName!,
  };
}

function dateLabel(instant: number) {
  return new Date(instant).toISOString().split("T")[0]!;
}

export function currentWednesday(timeZone: string, now = new Date()) {
  const {date} = localParts(calendarFormatter(timeZone), now.getTime());
  const midnight = Date.parse(date);
  const daysSinceWednesday = (new Date(midnight).getUTCDay() + 4) % 7;
  return dateLabel(midnight - daysSinceWednesday * DAY);
}

// Locate the first real minute of the civil date. Midnight may skip or repeat,
// and subtracting a fixed UTC offset gives the wrong result across DST.
function localDayStart(date: string, formatter: Intl.DateTimeFormat) {
  const utcMinute = Date.parse(date) / MINUTE;
  let earlier = utcMinute - 36 * 60;
  let later = utcMinute + 36 * 60;
  while (later - earlier > 1) {
    const middle = Math.floor((earlier + later) / 2);
    if (localParts(formatter, middle * MINUTE).date < date) earlier = middle;
    else later = middle;
  }
  return later * MINUTE;
}

export interface CalendarSlot {
  start: string;
  day: number;
  time: string;
  offset: string;
}

/** Slots start every `step` from local midnight. Hourly steps need clocks that only change by whole hours. */
export function buildCalendarWeek(wednesday: string, timeZone: string, step = HALF_HOUR) {
  const midnight = Date.parse(wednesday);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(wednesday) || !Number.isFinite(midnight) ||
      dateLabel(midnight) !== wednesday || new Date(midnight).getUTCDay() !== 3)
    throw new RangeError("Choose a Wednesday in YYYY-MM-DD format.");
  const following = dateLabel(midnight + 7 * DAY);
  if (following.length !== 10) throw new RangeError("Week is outside the calendar.");
  const formatter = calendarFormatter(timeZone);
  const start = localDayStart(wednesday, formatter);
  const end = localDayStart(following, formatter);
  const slots: CalendarSlot[] = [];
  for (let instant = start; instant < end; instant += step) {
    const {date, time, offset} = localParts(formatter, instant);
    if (step === HOUR && !time.endsWith(":00")) throw new RangeError("Hourly calendars need whole-hour clock changes.");
    slots.push({start: new Date(instant).toISOString(), day: (Date.parse(date) - midnight) / DAY, time, offset});
  }
  return {start: new Date(start).toISOString(), end: new Date(end).toISOString(), slots};
}

export interface RaidWindow {
  start: string;
  end: string;
  count: number;
  userIds: string[];
}

/**
 * Each player supplies the UTC starts of their available 30-minute blocks.
 * Counts and candidate window starts advance by `step` from the week start.
 */
export function rankWindows(weekStart: string, weekEnd: string, players: ReadonlyMap<string, ReadonlySet<string>>,
  now = new Date(), step = HALF_HOUR) {
  const start = Date.parse(weekStart);
  const end = Date.parse(weekEnd);
  const earliest = now.getTime() < end ? Math.max(start, now.getTime()) : start;
  const counts = Array<number>(Math.ceil((end - start) / step)).fill(0);
  const attendance = new Map<number, string[]>();
  for (const [userId, slots] of players) {
    const instants = [...slots].map(slot => Date.parse(slot)).sort((a, b) => a - b);
    // Merge touching blocks before testing coverage. A member's local
    // half-hours can start at :15 or :45 on the guild clock.
    for (let i = 0; i < instants.length;) {
      const first = instants[i++]!;
      let until = first + HALF_HOUR;
      while (i < instants.length && instants[i]! <= until) {
        until = instants[i++]! + HALF_HOUR;
      }
      const firstIndex = Math.max(0, Math.ceil((first - start) / step));
      const limit = Math.min(until, end);
      for (let index = firstIndex; start + (index + 1) * step <= limit; index++) {
        const t = start + index * step;
        counts[index] = counts[index]! + 1;
        if (t < earliest || t + TWO_HOURS > limit) continue;
        const available = attendance.get(t);
        if (available) available.push(userId);
        else attendance.set(t, [userId]);
      }
    }
  }
  const ranked = [...attendance].sort(([a, aUsers], [b, bUsers]) => bUsers.length - aUsers.length || a - b);
  const selected: [number, string[]][] = [];
  for (const candidate of ranked) {
    if (selected.every(([startTime]) => Math.abs(candidate[0] - startTime) >= TWO_HOURS)) {
      selected.push(candidate);
      if (selected.length === 3) break;
    }
  }
  const windows: RaidWindow[] = selected.map(([startTime, userIds]) => ({
    start: new Date(startTime).toISOString(),
    end: new Date(startTime + TWO_HOURS).toISOString(),
    count: userIds.length, userIds,
  }));
  return {windows, counts, best: windows[0] ?? null, alternative: windows[1] ?? null};
}
