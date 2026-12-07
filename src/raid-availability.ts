import type { Express, Request, RequestHandler } from "express";
import type { PoolClient } from "pg";
import { assertRole } from "./applications.js";
import { transaction, type Pool } from "./db.js";
import { buildCalendarWeek, currentWednesday, HOUR, rankWindows } from "./raid-calendar.js";
import { weekHolidays } from "./raid-holidays.js";
import { rosterAccess } from "./rosters.js";
import { HttpError, uuid } from "./validation.js";

const guildZone = "Europe/Budapest";
const raidSizes = [10, 20, 40];
const quarter = 15 * 60 * 1000;
const base = "/api/raid-availability";
type Preference = { week: string; sizes: number[] };

function resolveWeek(week: unknown, zone: unknown) {
  if (typeof zone !== "string" || !zone || zone.length > 100 || /^[+-]/.test(zone))
    throw new HttpError(400, "Choose a named time zone.");
  try {
    const date = week === undefined ? currentWednesday(zone) : week;
    if (typeof date !== "string") throw new RangeError();
    return { week: date, timeZone: zone, calendar: buildCalendarWeek(date, zone) };
  } catch (error) {
    if (error instanceof RangeError) throw new HttpError(400, "Choose a valid Wednesday and time zone.");
    throw error;
  }
}

function targetId(req: Request) {
  const target = req.query.userId === undefined ? req.user!.id : uuid(req.query.userId);
  if (target !== req.user!.id && req.user!.role !== "ADMIN")
    throw new HttpError(403, "Administrator permission required to access another agenda.");
  return target;
}

async function readAgenda(c: PoolClient, target: string, week: unknown, zone: unknown, fallback?: unknown) {
  const account = (await c.query(
    "SELECT a.time_zone, a.revision FROM users u LEFT JOIN raid_agendas a ON a.user_id=u.id WHERE u.id=$1",
    [target],
  )).rows[0];
  if (!account) throw new HttpError(404, "Account not found.");
  const view = resolveWeek(week, zone ?? account.time_zone ?? fallback ?? guildZone);
  const { start, end } = view.calendar;
  const guildDates = [...new Set([
    currentWednesday(guildZone, new Date(start)),
    currentWednesday(guildZone, new Date(Date.parse(end) - 1)),
  ])];
  const selected = await c.query<{ starts_at: Date }>(
    "SELECT starts_at FROM raid_effective_units($1,$2,$3)",
    [target, start, end],
  );
  const units = new Set(selected.rows.map(row => row.starts_at.getTime()));
  const slots: string[] = [], partialSlots: string[] = [];
  for (const slot of view.calendar.slots) {
    const t = Date.parse(slot.start), first = units.has(t), second = units.has(t + quarter);
    if (first && second) slots.push(slot.start);
    else if (first || second) partialSlots.push(slot.start);
  }
  const preferences = await c.query<{ week: string; raid_sizes: number[] }>(
    "SELECT w::text AS week, raid_effective_sizes($1,w) AS raid_sizes FROM unnest($2::date[]) w",
    [target, guildDates],
  );
  const source = (await c.query(`SELECT dated_hours && tstzmultirange(tstzrange($2,$3,'[)')) AS dated,
    EXISTS (SELECT 1 FROM raid_usual_hours WHERE user_id=$1 AND effective_at < $3) AS recurring
    FROM raid_agendas WHERE user_id=$1`, [target, start, end])).rows[0];
  return {
    ...view, source: source?.dated ? "dated" : source?.recurring ? "usual" : "empty",
    holidays: weekHolidays(view.week), storedTimeZone: account.time_zone as string | null,
    revision: Number(account.revision), slots, partialSlots,
    preferences: guildDates.map(date => {
      const bounds = buildCalendarWeek(date, guildZone);
      return { week: date, start: bounds.start, end: bounds.end,
        sizes: preferences.rows.find(p => p.week === date)?.raid_sizes ?? raidSizes };
    }),
  };
}

function validatePreferences(value: unknown, expected: Preference[]): Preference[] {
  if (!Array.isArray(value) || value.length !== expected.length)
    throw new HttpError(400, "Provide raid sizes for each visible guild week.");
  return expected.map(({ week }) => {
    const sizes: unknown = value.find(p => p?.week === week)?.sizes;
    if (!Array.isArray(sizes) || sizes.some(n => !raidSizes.includes(n)) || new Set(sizes).size !== sizes.length)
      throw new HttpError(400, "Choose among the 10, 20 and 40 player raid sizes.");
    return { week, sizes: raidSizes.filter(n => sizes.includes(n)) };
  });
}

function quarters(slots: string[]) {
  return slots.flatMap(t => [t, new Date(Date.parse(t) + quarter).toISOString()]);
}

export function installRaidAvailability(app: Express, pool: Pool, authenticated: RequestHandler) {
  app.get(base + "/week", authenticated, async (req, res) => {
    const target = targetId(req);
    const agenda = await transaction(pool, async c => {
      await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      if (target !== req.user!.id) await assertRole(c, req.user!.id, true);
      return readAgenda(c, target, req.query.week, req.query.timeZone, req.query.fallbackTimeZone);
    });
    res.json(agenda);
  });

  app.post(base + "/week", authenticated, async (req, res) => {
    const target = targetId(req);
    const { revision, timeZone, slots, preferences, scope = "dated", clearedPartialSlots = [] } = req.body;
    if (typeof req.query.week !== "string" || typeof timeZone !== "string" ||
        !["dated","recurring","restore"].includes(scope) || !Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(slots))
      throw new HttpError(400, "Send the complete week, time zone, selections and revision.");
    const saved = await transaction(pool, async c => {
      if (target !== req.user!.id) await assertRole(c, req.user!.id, true);
      const view = await readAgenda(c, target, req.query.week, timeZone);
      const conflict = () => new HttpError(409, "This agenda changed. Reload the latest schedule before saving.");
      if (view.revision !== revision) throw conflict();
      // The conditional write serializes every edit, including two first saves
      // racing an insert and edits to preferences that span local week boundaries.
      const updated = revision === 0
        ? await c.query("INSERT INTO raid_agendas(user_id,time_zone,revision) VALUES($1,$2,1) ON CONFLICT DO NOTHING", [target, timeZone])
        : await c.query("UPDATE raid_agendas SET time_zone=$2,revision=revision+1 WHERE user_id=$1 AND revision=$3", [target, timeZone, revision]);
      if (!updated.rowCount) throw conflict();
      const allowed = new Set(view.calendar.slots.map(slot => slot.start));
      if (slots.length > allowed.size || slots.some(t => !allowed.has(t)) || new Set(slots).size !== slots.length)
        throw new HttpError(400, "Select each available block once within the displayed week.");
      const next = new Set<string>(slots), partial = new Set(view.partialSlots);
      if (!Array.isArray(clearedPartialSlots) || clearedPartialSlots.length > partial.size ||
          clearedPartialSlots.some(t => !partial.has(t) || next.has(t)) ||
          new Set(clearedPartialSlots).size !== clearedPartialSlots.length)
        throw new HttpError(400, "Only partially covered blocks can be cleared this way.");
      const opted = validatePreferences(preferences, view.preferences);
      const {start, end} = view.calendar;
      const keep = view.partialSlots.filter(t => !next.has(t) && !clearedPartialSlots.includes(t));
      const retained = await c.query<{starts_at: Date}>(
        "SELECT starts_at FROM raid_effective_units($1,$2,$3) WHERE starts_at=ANY($4::timestamptz[])",
        [target, start, end, quarters(keep)]);
      const units = [...quarters(slots), ...retained.rows.map(row => row.starts_at.toISOString())];
      await c.query("DELETE FROM raid_availability WHERE user_id=$1 AND starts_at >= $2 AND starts_at < $3",
        [target, start, end]);
      const span = "tstzmultirange(tstzrange($2,$3,'[)'))";
      await c.query(`UPDATE raid_agendas SET dated_hours=dated_hours ${scope === "dated" ? "+" : "-"} ${span} WHERE user_id=$1`,
        [target, start, end]);
      if (scope === "dated") {
        await c.query("INSERT INTO raid_availability SELECT $1,unnest($2::timestamptz[])", [target, units]);
        for (const [i,p] of opted.entries()) {
          if (p.week !== view.week && req.body.scope !== undefined && p.sizes.join() === view.preferences[i]!.sizes.join()) continue;
          await c.query(`INSERT INTO raid_week_preferences(user_id,guild_week,raid_sizes,editor_week) VALUES($1,$2,$3,$4)
            ON CONFLICT(user_id,guild_week) DO UPDATE SET raid_sizes=excluded.raid_sizes,editor_week=excluded.editor_week`,
            [target,p.week,p.sizes,view.week]);
        }
      } else {
        if (scope === "recurring") {
          await c.query("DELETE FROM raid_usual_hours WHERE user_id=$1 AND effective_at >= $2", [target,start]);
          await c.query(`INSERT INTO raid_usual_hours VALUES ($1,$2,$3,
            ARRAY(SELECT DISTINCT raid_quarter(t AT TIME ZONE $3) FROM unnest($4::timestamptz[]) t))`, [target,start,timeZone,units]);
          await c.query("DELETE FROM raid_usual_sizes WHERE user_id=$1 AND guild_week >= $2", [target, view.week]);
        }
        for (const [i,p] of opted.entries()) {
          const changed = p.sizes.join() !== view.preferences[i]!.sizes.join();
          // A local editor may show the edge of a neighboring guild week.
          // Preserve its dated preference unless the member edits it.
          if (p.week !== view.week && (!changed || scope === "restore")) {
            await c.query("DELETE FROM raid_week_preferences WHERE user_id=$1 AND guild_week=$2 AND editor_week=$3",
              [target,p.week,view.week]);
            continue;
          }
          await c.query("DELETE FROM raid_week_preferences WHERE user_id=$1 AND guild_week=$2", [target,p.week]);
          if (scope === "recurring") {
            await c.query("DELETE FROM raid_usual_sizes WHERE user_id=$1 AND guild_week=$2", [target,p.week]);
            await c.query("INSERT INTO raid_usual_sizes VALUES($1,$2,$3)", [target,p.week,p.sizes]);
          }
        }
      }
      return readAgenda(c, target, req.query.week, timeZone);
    });
    res.json(saved);
  });

  app.get([base + "/suggestions", base + "/overlap"], authenticated, async (req, res) => {
    const data = await transaction(pool, async c => {
      await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const overlap = req.path.endsWith("/overlap");
      if (overlap) await assertRole(c, req.user!.id, true);
      else if (!(await rosterAccess(c, req.user!.id)))
        throw new HttpError(403, "Confirmed membership is required to view raid suggestions.");
      const { week, calendar } = resolveWeek(req.query.week, guildZone);
      // Guild views use whole Budapest hours; member coverage is still measured per half hour.
      const hours = buildCalendarWeek(week, guildZone, HOUR);
      const actor = (await c.query("SELECT role FROM users WHERE id=$1", [req.user!.id])).rows[0];
      const members = await c.query<{ user_id: string; character_name: string; sizes: number[]; units: Date[] }>(
        `SELECT a.user_id, min(a.character_name) AS character_name, raid_effective_sizes(a.user_id,$1) AS sizes,
          ARRAY(SELECT starts_at FROM raid_effective_units(a.user_id,$2,$3)) AS units
         FROM applications a JOIN users u ON u.id=a.user_id
         WHERE a.status='JOINED' AND (u.email_verified_at IS NOT NULL OR u.activation_exempt)
         GROUP BY a.user_id`, [week, calendar.start, calendar.end]);
      const filter = req.query.size === undefined ? undefined : Number(req.query.size);
      if (filter !== undefined && !raidSizes.includes(filter)) throw new HttpError(400, "Invalid raid size.");
      const attendance = new Map<string,string[]>();
      const names = new Map<string,string>();
      const pools = new Map(raidSizes.map(size => [size, new Map<string,Set<string>>()]));
      for (const member of members.rows) {
        names.set(member.user_id, member.character_name);
        const units = new Set(member.units.map(t => t.getTime()));
        const covered = (start: string, quarters: number) =>
          Array.from({ length: quarters }, (_, k) => Date.parse(start) + k * quarter).every(t => units.has(t));
        if (overlap && (filter === undefined || member.sizes.includes(filter))) {
          for (const slot of hours.slots) {
            if (!covered(slot.start, 4)) continue;
            const attendees = attendance.get(slot.start) ?? [];
            attendees.push(member.character_name);
            attendance.set(slot.start, attendees);
          }
        }
        const slots = new Set(calendar.slots.filter(slot => covered(slot.start, 2)).map(slot => slot.start));
        for (const size of member.sizes) pools.get(size)!.set(member.user_id, slots);
      }
      if (overlap) return {week, holidays: weekHolidays(week), eligible: members.rows.length, calendar: {...hours,
        slots: hours.slots.map(slot => {
          const names = (attendance.get(slot.start) ?? []).sort();
          return {...slot, count: names.length, names};
        })}};
      const now = new Date();
      return { week, calendar: hours, raids: raidSizes.map(size => {
        const ranked = rankWindows(calendar.start, calendar.end, pools.get(size)!, now, HOUR);
        const windows = ranked.windows.map(window => ({
          start: window.start, end: window.end, count: window.count,
          ...(actor.role === "ADMIN" ? { attendees: window.userIds.map(id => names.get(id)!).sort() } : {}),
        }));
        return { size, counts: ranked.counts, windows, best: windows[0] ?? null, alternative: windows[1] ?? null };
      }) };
    });
    res.json(data);
  });
}
