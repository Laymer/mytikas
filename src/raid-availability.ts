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
type Target = { size: number; revision: number };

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

// Each raid size has its own agenda; the member's time zone is shared by all three.
async function readAgenda(c: PoolClient, target: string, week: unknown, zone: unknown, fallback?: unknown) {
  const account = (await c.query(
    "SELECT a.time_zone FROM users u LEFT JOIN raid_agendas a ON a.user_id=u.id WHERE u.id=$1",
    [target],
  )).rows[0];
  if (!account) throw new HttpError(404, "Account not found.");
  const view = resolveWeek(week, zone ?? account.time_zone ?? fallback ?? guildZone);
  const { start, end } = view.calendar;
  const guildDates = [...new Set([
    currentWednesday(guildZone, new Date(start)),
    currentWednesday(guildZone, new Date(Date.parse(end) - 1)),
  ])];
  const stored = await c.query<{ size: number; revision: number; dated: boolean; usual: boolean; units: Date[] }>(
    `SELECT s.size, coalesce(a.revision, 0) AS revision,
       coalesce(a.dated_hours && tstzmultirange(tstzrange($2,$3,'[)')), false) AS dated,
       EXISTS (SELECT 1 FROM raid_usual_hours h WHERE h.user_id=$1 AND h.raid_size=s.size AND h.effective_at < $3) AS usual,
       ARRAY(SELECT starts_at FROM raid_effective_units($1,s.size,$2,$3)) AS units
     FROM unnest($4::int[]) s(size)
     LEFT JOIN raid_size_agendas a ON a.user_id=$1 AND a.raid_size=s.size
     ORDER BY s.size`, [target, start, end, raidSizes]);
  const agendas = stored.rows.map(row => {
    const units = new Set(row.units.map(t => t.getTime()));
    const slots: string[] = [], partialSlots: string[] = [];
    for (const slot of view.calendar.slots) {
      const t = Date.parse(slot.start), first = units.has(t), second = units.has(t + quarter);
      if (first && second) slots.push(slot.start);
      else if (first || second) partialSlots.push(slot.start);
    }
    return { size: row.size, revision: row.revision, source: row.dated ? "dated" : row.usual ? "usual" : "empty",
      slots, partialSlots };
  });
  return {
    ...view, holidays: weekHolidays(view.week), storedTimeZone: account.time_zone as string | null,
    guildWeeks: guildDates.map(date => {
      const bounds = buildCalendarWeek(date, guildZone);
      return { week: date, start: bounds.start, end: bounds.end };
    }),
    agendas,
  };
}

// The agenda on screen comes first; "Save to all sizes" adds the others with their own revisions.
function saveTargets(size: unknown, revision: unknown, copyTo: unknown, scope: unknown): Target[] {
  if (!raidSizes.includes(size as number))
    throw new HttpError(400, "Choose the 10, 20 or 40 player agenda. Reload the page if it shows raid size checkboxes.");
  if (!Array.isArray(copyTo) || (copyTo.length > 0 && scope === "restore"))
    throw new HttpError(400, "Copy hours to the other raid sizes only when saving them.");
  const targets = [{ size, revision }, ...copyTo.map(other => ({ size: other?.size, revision: other?.revision }))] as Target[];
  if (targets.some(t => !raidSizes.includes(t.size) || !Number.isSafeInteger(t.revision) || t.revision < 0) ||
      new Set(targets.map(t => t.size)).size !== targets.length)
    throw new HttpError(400, "Name each raid size once, with the revision you loaded.");
  return targets;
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
    const { size, revision, timeZone, slots, scope = "dated", clearedPartialSlots = [], copyTo = [] } = req.body;
    if (typeof req.query.week !== "string" || typeof timeZone !== "string" ||
        !["dated","recurring","restore"].includes(scope) || !Array.isArray(slots))
      throw new HttpError(400, "Send the complete week, time zone, selections and revision.");
    const targets = saveTargets(size, revision, copyTo, scope);
    const saved = await transaction(pool, async c => {
      if (target !== req.user!.id) await assertRole(c, req.user!.id, true);
      const view = await readAgenda(c, target, req.query.week, timeZone);
      const conflict = () => new HttpError(409, "This agenda changed. Reload the latest schedule before saving.");
      const agenda = (n: number) => view.agendas.find(a => a.size === n)!;
      if (targets.some(t => agenda(t.size).revision !== t.revision)) throw conflict();
      // Every save of one member queues on the member's row first, whichever sizes it writes,
      // so saves that touch several sizes in different orders cannot deadlock.
      await c.query(`INSERT INTO raid_agendas(user_id,time_zone) VALUES($1,$2)
        ON CONFLICT (user_id) DO UPDATE SET time_zone=excluded.time_zone`, [target, timeZone]);
      for (const t of targets) {
        // The conditional write serializes edits of one size, including two first saves racing an insert.
        const updated = t.revision === 0
          ? await c.query("INSERT INTO raid_size_agendas(user_id,raid_size,revision) VALUES($1,$2,1) ON CONFLICT DO NOTHING",
            [target, t.size])
          : await c.query("UPDATE raid_size_agendas SET revision=revision+1 WHERE user_id=$1 AND raid_size=$2 AND revision=$3",
            [target, t.size, t.revision]);
        if (!updated.rowCount) throw conflict();
      }
      const allowed = new Set(view.calendar.slots.map(slot => slot.start));
      if (slots.length > allowed.size || slots.some(t => !allowed.has(t)) || new Set(slots).size !== slots.length)
        throw new HttpError(400, "Select each available block once within the displayed week.");
      const shown = agenda(size);
      const next = new Set<string>(slots), partial = new Set(shown.partialSlots);
      if (!Array.isArray(clearedPartialSlots) || clearedPartialSlots.length > partial.size ||
          clearedPartialSlots.some(t => !partial.has(t) || next.has(t)) ||
          new Set(clearedPartialSlots).size !== clearedPartialSlots.length)
        throw new HttpError(400, "Only partially covered blocks can be cleared this way.");
      const {start, end} = view.calendar;
      // Untouched partial blocks keep their saved quarter hours; read them before any size is rewritten.
      const keep = shown.partialSlots.filter(t => !next.has(t) && !clearedPartialSlots.includes(t));
      const retained = await c.query<{starts_at: Date}>(
        "SELECT starts_at FROM raid_effective_units($1,$2,$3,$4) WHERE starts_at=ANY($5::timestamptz[])",
        [target, size, start, end, quarters(keep)]);
      const units = [...quarters(slots), ...retained.rows.map(row => row.starts_at.toISOString())];
      for (const t of targets) {
        await c.query("DELETE FROM raid_availability WHERE user_id=$1 AND raid_size=$2 AND starts_at >= $3 AND starts_at < $4",
          [target, t.size, start, end]);
        await c.query(`UPDATE raid_size_agendas SET dated_hours=dated_hours ${scope === "dated" ? "+" : "-"}
          tstzmultirange(tstzrange($3,$4,'[)')) WHERE user_id=$1 AND raid_size=$2`, [target, t.size, start, end]);
        if (scope === "dated")
          await c.query("INSERT INTO raid_availability(user_id,raid_size,starts_at) SELECT $1,$2,unnest($3::timestamptz[])",
            [target, t.size, units]);
        else if (scope === "recurring") {
          await c.query("DELETE FROM raid_usual_hours WHERE user_id=$1 AND raid_size=$2 AND effective_at >= $3",
            [target, t.size, start]);
          await c.query(`INSERT INTO raid_usual_hours(user_id,raid_size,effective_at,time_zone,quarters) VALUES ($1,$2,$3,$4,
            ARRAY(SELECT DISTINCT raid_quarter(t AT TIME ZONE $4) FROM unnest($5::timestamptz[]) t))`,
            [target, t.size, start, timeZone, units]);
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
      const filter = req.query.size === undefined ? undefined : Number(req.query.size);
      if (filter !== undefined && !raidSizes.includes(filter)) throw new HttpError(400, "Invalid raid size.");
      // Guild views use whole Budapest hours; member coverage is still measured per half hour.
      const hours = buildCalendarWeek(week, guildZone, HOUR);
      const actor = (await c.query("SELECT role FROM users WHERE id=$1", [req.user!.id])).rows[0];
      // One row per eligible member and raid size, read from that size's own agenda.
      const members = await c.query<{ user_id: string; character_name: string; size: number; units: Date[] }>(
        `SELECT m.user_id, m.character_name, s.size,
           ARRAY(SELECT starts_at FROM raid_effective_units(m.user_id,s.size,$1,$2)) AS units
         FROM (SELECT a.user_id, min(a.character_name) AS character_name
               FROM applications a JOIN users u ON u.id=a.user_id
               WHERE a.status='JOINED' AND (u.email_verified_at IS NOT NULL OR u.activation_exempt)
               GROUP BY a.user_id) m
         CROSS JOIN unnest($3::int[]) s(size)`, [calendar.start, calendar.end, raidSizes]);
      const attendance = new Map<string,Set<string>>();
      const names = new Map<string,string>();
      const pools = new Map(raidSizes.map(size => [size, new Map<string,Set<string>>()]));
      for (const member of members.rows) {
        names.set(member.user_id, member.character_name);
        // Without hours for a size, the member is not part of that size's raids.
        if (!member.units.length) continue;
        const units = new Set(member.units.map(t => t.getTime()));
        const covered = (start: string, quarters: number) =>
          Array.from({ length: quarters }, (_, k) => Date.parse(start) + k * quarter).every(t => units.has(t));
        // Without a size filter, an hour counts a member whom any one of their agendas covers.
        if (overlap && (filter === undefined || member.size === filter)) {
          for (const slot of hours.slots) {
            if (!covered(slot.start, 4)) continue;
            const attendees = attendance.get(slot.start) ?? new Set<string>();
            attendees.add(member.user_id);
            attendance.set(slot.start, attendees);
          }
        }
        const slots = new Set(calendar.slots.filter(slot => covered(slot.start, 2)).map(slot => slot.start));
        pools.get(member.size)!.set(member.user_id, slots);
      }
      if (overlap) return {week, holidays: weekHolidays(week), eligible: names.size, calendar: {...hours,
        slots: hours.slots.map(slot => {
          const present = [...attendance.get(slot.start) ?? []].map(id => names.get(id)!).sort();
          return {...slot, count: present.length, names: present};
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
