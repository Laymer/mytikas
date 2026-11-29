import type { Express, Request, RequestHandler } from "express";
import type { PoolClient } from "pg";
import { assertRole } from "./applications.js";
import { transaction, type Pool } from "./db.js";
import { buildCalendarWeek, currentWednesday, rankWindows } from "./raid-calendar.js";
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
    "SELECT starts_at FROM raid_availability WHERE user_id=$1 AND starts_at >= $2 AND starts_at < $3",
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
    "SELECT guild_week::text AS week, raid_sizes FROM raid_week_preferences WHERE user_id=$1 AND guild_week=ANY($2::date[])",
    [target, guildDates],
  );
  return {
    ...view, storedTimeZone: account.time_zone as string | null,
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
    const { revision, timeZone, slots, preferences, clearedPartialSlots = [] } = req.body;
    if (typeof req.query.week !== "string" || typeof timeZone !== "string" ||
        !Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(slots))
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
      const old = new Set(view.slots), cleared = new Set<string>(clearedPartialSlots);
      // Preserve partially covered blocks when a zone switch changes grid alignment.
      await c.query("DELETE FROM raid_availability WHERE user_id=$1 AND starts_at=ANY($2::timestamptz[])",
        [target, quarters([...view.slots.filter(t => !next.has(t)), ...cleared])]);
      await c.query("INSERT INTO raid_availability(user_id,starts_at) SELECT $1,unnest($2::timestamptz[]) ON CONFLICT DO NOTHING",
        [target, quarters(slots.filter(t => !old.has(t)))]);
      for (const p of opted)
        await c.query(`INSERT INTO raid_week_preferences(user_id,guild_week,raid_sizes) VALUES($1,$2,$3)
          ON CONFLICT(user_id,guild_week) DO UPDATE SET raid_sizes=excluded.raid_sizes`, [target,p.week,p.sizes]);
      return { ...view, storedTimeZone: timeZone, revision: revision + 1,
        slots: view.calendar.slots.map(s => s.start).filter(t => next.has(t)),
        partialSlots: view.partialSlots.filter(t => !next.has(t) && !cleared.has(t)),
        preferences: view.preferences.map((p,i) => ({ ...p, sizes: opted[i]!.sizes })) };
    });
    res.json(saved);
  });

  app.get(base + "/suggestions", authenticated, async (req, res) => {
    const data = await transaction(pool, async c => {
      await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      if (!(await rosterAccess(c, req.user!.id)))
        throw new HttpError(403, "Confirmed membership is required to view raid suggestions.");
      const { week, calendar } = resolveWeek(req.query.week, guildZone);
      const actor = (await c.query("SELECT role FROM users WHERE id=$1", [req.user!.id])).rows[0];
      const members = await c.query<{ user_id: string; character_name: string; sizes: number[]; units: Date[] }>(
        `SELECT a.user_id, a.character_name, coalesce(p.raid_sizes,ARRAY[10,20,40]) AS sizes,
          array_agg(v.starts_at) AS units
         FROM applications a JOIN users u ON u.id=a.user_id
         JOIN raid_availability v ON v.user_id=a.user_id
         LEFT JOIN raid_week_preferences p ON p.user_id=a.user_id AND p.guild_week=$1
         WHERE a.status='JOINED' AND (u.email_verified_at IS NOT NULL OR u.activation_exempt)
           AND v.starts_at >= $2 AND v.starts_at < $3
         GROUP BY a.user_id, a.character_name, p.raid_sizes`, [week, calendar.start, calendar.end]);
      const names = new Map<string,string>();
      const pools = new Map(raidSizes.map(size => [size, new Map<string,Set<string>>()]));
      for (const member of members.rows) {
        names.set(member.user_id, member.character_name);
        const units = new Set(member.units.map(t => t.getTime()));
        const slots = new Set(calendar.slots.filter(slot => {
          const t = Date.parse(slot.start);
          return units.has(t) && units.has(t + quarter);
        }).map(slot => slot.start));
        for (const size of member.sizes) pools.get(size)!.set(member.user_id, slots);
      }
      const now = new Date();
      return { week, raids: raidSizes.map(size => {
        const { best, alternative } = rankWindows(calendar.start, calendar.end, pools.get(size)!, now);
        const serialize = (window: typeof best) => window && ({
          start: window.start, end: window.end, count: window.count,
          ...(actor.role === "ADMIN" ? { attendees: window.userIds.map(id => names.get(id)!).sort() } : {}),
        });
        return { size, best: serialize(best), alternative: serialize(alternative) };
      }) };
    });
    res.json(data);
  });
}
