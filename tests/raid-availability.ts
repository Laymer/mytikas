import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { Client, harness } from "./harness.js";

const h = await harness();
const admin = new Client(h.cfg.origin), user = new Client(h.cfg.origin);
const mod = new Client(h.cfg.origin), anon = new Client(h.cfg.origin);
const date = "2035-03-07"; // Wednesday, ahead of both US and EU spring changes
const base = "/api/raid-availability";
const editor = base + "/week?week=" + date;
const suggestions = base + "/suggestions?week=" + date;
// Each raid size has its own agenda. A save names the size on screen and, for "Save to all
// sizes", the other sizes it copies to, each with the revision the editor loaded.
const of = (view: any, size: number) => view.agendas.find((agenda: any) => agenda.size === size);
const post = (view: any, slots: string[], size = 10, copyTo: number[] = []) => ({
  timeZone: view.timeZone, size, revision: of(view, size).revision, slots,
  copyTo: copyTo.map(other => ({ size: other, revision: of(view, other).revision })),
});
try {
  await admin.login();
  await mod.login("mod@example.test");
  const account = (await user.signup("Agenda Raider")).data.user.id;
  const target = editor + "&userId=" + account;
  assert.equal((await anon.request(editor)).status, 401);
  assert.equal((await anon.request(suggestions)).status, 401);
  assert.equal((await user.request(suggestions)).status, 403);
  assert.equal((await user.request(editor + "&userId=" + h.admin.id)).status, 403);
  assert.equal((await mod.request(target)).status, 403);
  assert.equal((await admin.request(editor + "&userId=" + randomUUID())).status, 404);
  assert.equal((await admin.request(editor + "&userId=bad")).status, 400);
  assert.equal((await user.request(base + "/week?week=2035-03-08")).status, 400);
  assert.equal((await user.request(editor + "&timeZone=Bad/Zone")).status, 400);
  assert.equal((await user.request(editor + "&timeZone=%2B01:00")).status, 400);
  assert.equal((await user.request(base + "/week")).status, 200);

  const fresh = (await user.request(editor + "&fallbackTimeZone=America/New_York")).data;
  assert.deepEqual(fresh.agendas.map((a: any) => [a.size, a.revision, a.source]), [[10,0,"empty"],[20,0,"empty"],[40,0,"empty"]]);
  assert.equal(fresh.storedTimeZone, null);
  assert.equal(fresh.timeZone, "America/New_York");
  assert.deepEqual(fresh.agendas.map((a: any) => a.slots), [[],[],[]]);
  // A New York week spans two guild weeks; the suggestions picker offers both.
  assert.deepEqual(fresh.guildWeeks.map((p: any) => p.week), [date, "2035-03-14"]);
  const selected: string[] = fresh.calendar.slots.slice(8,16).map((s: any) => s.start);
  const payload = post(fresh, selected, 10, [40]);
  assert.equal((await user.request(editor, {}, {})).status, 400);
  assert.equal((await user.request(editor, payload, {"X-CSRF-Token": ""})).status, 403);
  assert.equal((await mod.request(target, payload)).status, 403);
  assert.equal((await user.request(editor,{...payload, slots: ["2035-01-01T12:15:00Z"]})).status, 400);
  assert.equal((await user.request(editor,{...payload, slots: [selected[0], selected[0]]})).status, 400);
  // Pages from before separate raid sizes sent weekly size checkboxes and no agenda size.
  const legacy = {timeZone: fresh.timeZone, revision: 0, slots: selected, preferences: fresh.guildWeeks.map((p: any) => ({week: p.week, sizes: [10]}))};
  assert.equal((await user.request(editor, legacy)).status, 400);
  assert.equal((await user.request(editor,{...payload, size: 11})).status, 400);
  for (const copyTo of ["40", [null], [{size: 11, revision: 0}], [{size: 20, revision: -1}], [{size: 20, revision: 1.5}],
    [{size: 40, revision: 0}, {size: 40, revision: 0}], [{size: 10, revision: 0}]])
    assert.equal((await user.request(editor,{...payload, copyTo})).status, 400, JSON.stringify(copyTo));
  assert.equal((await user.request(editor,{...payload, scope: "restore"})).status, 400);
  const race = await Promise.all([admin.request(target, payload), user.request(editor, payload)]);
  assert.deepEqual(race.map(r => r.status).sort(), [200,409]);
  const saved = (await user.request(editor + "&fallbackTimeZone=UTC")).data;
  assert.deepEqual(saved.agendas.map((a: any) => a.revision), [1,0,1]);
  assert.equal(saved.storedTimeZone, "America/New_York");
  assert.deepEqual(of(saved, 10).slots, selected);
  assert.deepEqual(saved.agendas.map((a: any) => a.slots.length), [8,0,8]);
  assert.deepEqual((await user.request(base + "/week?week=2035-03-14")).data.agendas.map((a: any) => a.slots), [[],[],[]]);
  assert.equal((await admin.request(suggestions)).data.raids.every((r: any) => !r.best && !r.alternative), true);

  const quarterZone = (await admin.request(target + "&timeZone=Asia/Kathmandu")).data;
  assert.equal(of(quarterZone, 10).slots.length, 7);
  assert.equal(of(quarterZone, 10).partialSlots.length, 2);
  assert.equal((await admin.request(target, {
    ...post(quarterZone, of(quarterZone, 10).slots), clearedPartialSlots: [selected[0]],
  })).status, 400);
  assert.equal((await admin.request(target, post(quarterZone, of(quarterZone, 10).slots))).status, 200);
  const back = (await user.request(editor + "&timeZone=America/New_York")).data;
  assert.deepEqual(of(back, 10).slots, selected);
  // Saving the 10-player agenda left the 40-player agenda and its revision alone.
  assert.deepEqual(of(back, 40).slots, selected);
  assert.deepEqual(back.agendas.map((a: any) => a.revision), [2,0,1]);
  assert.equal((await user.request(editor, post(saved, []))).status, 409);

  await h.pool.query("UPDATE applications SET status='JOINED' WHERE user_id=$1", [account]);
  const suggested = (await user.request(suggestions)).data;
  const options = suggested.raids;
  for (const raid of options) {
    assert.equal(raid.counts.length,suggested.calendar.slots.length);
    // Guild views count whole Budapest hours: the eight selected half hours form four hours.
    assert.deepEqual(suggested.calendar.slots.filter((_: any,i: number) => raid.counts[i]).map((s: any) => s.start),
      raid.size === 20 ? [] : selected.filter((_, i) => i % 2 === 0));
    assert.deepEqual(raid.windows, [raid.best,raid.alternative].filter(Boolean));
    for (const window of raid.windows) assert.deepEqual(Object.keys(window).sort(), ["count","end","start"]);
  }
  assert(!JSON.stringify(suggested).includes("Agenda Raider"));
  assert(!JSON.stringify(suggested).includes(account));
  assert.deepEqual(options.map((r: any) => r.best?.count ?? 0), [1,0,1]);
  assert.equal(options[0].alternative.start, selected[4]);
  assert.deepEqual(Object.keys(options[0].best).sort(), ["count","end","start"]);
  const officerOptions = (await admin.request(suggestions)).data.raids;
  assert.deepEqual(officerOptions[0].windows.map((w: any) => w.attendees), [["Agenda Raider"],["Agenda Raider"]]);
  assert.deepEqual(officerOptions[0].best.attendees, ["Agenda Raider"]);
  assert.deepEqual(officerOptions[0].alternative.attendees, ["Agenda Raider"]);
  // Without 40-player hours the member leaves the 40-player raids and stays in the 10-player ones.
  const both = (await admin.request(target)).data;
  assert.equal((await admin.request(target, post(both, [], 40))).status, 200);
  const onlyTen = (await admin.request(suggestions)).data.raids;
  assert.deepEqual(onlyTen.map((r: any) => r.best?.count ?? 0), [1,0,0]);
  assert.deepEqual(onlyTen[0].best.attendees, ["Agenda Raider"]);
  assert.deepEqual(onlyTen[2].windows, []);
  await h.pool.query("UPDATE applications SET status='REMOVED' WHERE user_id=$1", [account]);
  assert.equal((await user.request(suggestions)).status, 403);
  assert.equal((await admin.request(suggestions)).data.raids[0].best, null);
  const revised = (await admin.request(target + "&timeZone=Asia/Kathmandu")).data;
  const [erase, fill] = of(revised, 10).partialSlots;
  const adjusted = await admin.request(target, {
    ...post(revised, [...of(revised, 10).slots, fill]), clearedPartialSlots: [erase],
  });
  assert.equal(adjusted.status, 200);
  assert.deepEqual(of(adjusted.data, 10).partialSlots, []);
  assert.deepEqual(of((await user.request(editor)).data, 10).slots, [...of(revised, 10).slots, fill]);
  const removed = await user.request(editor, post(adjusted.data, [], 10, [40]));
  assert.equal(removed.status, 200);
  assert.deepEqual((await user.request(editor)).data.agendas.map((a: any) => a.slots), [[],[],[]]);
  // The admin plans the following Thursday before the member opens that week.
  await h.pool.query("UPDATE applications SET status='JOINED' WHERE user_id=$1", [account]);
  const local = (await user.request(editor + "&timeZone=America/New_York")).data;
  const evening = local.calendar.slots.filter((s: any) => s.day === 1 && s.time >= "20:00" && s.time < "22:00");
  const regular = await user.request(editor, {...post(local, evening.map((s: any) => s.start), 20), scope:"recurring"});
  assert.equal(regular.status, 200);
  assert.equal(of(regular.data, 20).source, "usual");
  const following = "2035-03-14", third = "2035-03-21";
  const overlap = base + "/overlap?week=";
  for (const viewer of [user, mod, anon]) assert.equal((await viewer.request(overlap + following)).status, viewer === anon ? 401 : 403);
  const roster = async (week: string, size = "") => {
    const response = await admin.request(overlap + week + size);
    assert.equal(response.status, 200);
    return response.data.calendar.slots.filter((s: any) => s.count);
  };
  const names = await roster(following);
  assert.equal(names.length, 2);
  const hourly = (await admin.request(overlap + following)).data;
  assert.equal(hourly.calendar.slots.length, 168);
  assert.equal(hourly.eligible, 1);
  assert.equal(names[0].start, "2035-03-16T00:00:00.000Z"); // US has changed clocks, Budapest has not.
  for (const slot of names) { assert.equal(slot.count, 1); assert.deepEqual(slot.names, ["Agenda Raider"]); }
  assert.deepEqual(await roster(following, "&size=20"), names);
  for (const size of [10,40]) assert.deepEqual(await roster(following, "&size=" + size), []);
  assert.equal((await admin.request(overlap + following + "&size=30")).status, 400);
  const counts = async (week: string) => (await user.request(base + "/suggestions?week=" + week)).data.raids.map((r: any) => r.best?.count ?? 0);
  assert.deepEqual(await counts(following), [0,1,0]);
  const nextPath = base + "/week?week=" + following;
  const nextWeek = (await user.request(nextPath)).data;
  assert.equal(of(nextWeek, 20).source, "usual");
  const vacation = await user.request(nextPath, {...post(nextWeek, [], 20), scope:"dated"});
  assert.equal(of(vacation.data, 20).source, "dated");
  assert.deepEqual(await roster(following), []);
  assert.deepEqual(await counts(following), [0,0,0]);
  assert.deepEqual(await counts(third), [0,1,0]);
  assert.equal((await roster(third)).length, 2);
  // An earlier change to the usual schedule leaves the future vacation in place.
  const current = (await user.request(editor)).data;
  await user.request(editor, {...post(current, of(current, 20).slots, 20), scope:"recurring"});
  assert.deepEqual(await counts(following), [0,0,0]);
  const away = (await user.request(nextPath)).data;
  assert.equal(of((await user.request(nextPath, {...post(away, [], 20), scope:"restore"})).data, 20).source, "usual");
  assert.deepEqual(await counts(following), [0,1,0]);

  const spring = (await user.request(base + "/week?week=2035-02-28&timeZone=America/New_York")).data;
  const clocks = spring.calendar.slots.filter((s: any) => s.day === 4 && ["01:30","02:00"].includes(s.time));
  await user.request(base + "/week?week=" + spring.week, {...post(spring, clocks.map((s: any) => s.start), 20), scope:"recurring"});
  assert.equal(of((await user.request(editor)).data, 20).slots.length, 1);
  const fold = (await user.request(base + "/week?week=2035-10-31")).data;
  assert.equal(of(fold, 20).slots.length, 3);

  // Without a size, the overlap counts a member once for an hour any one of their agendas covers.
  const june = "2035-06-06", junePath = base + "/week?week=" + june + "&timeZone=Europe/Budapest";
  const juneView = (await user.request(junePath)).data;
  const hour = (index: number) => juneView.calendar.slots.slice(index, index + 2).map((s: any) => s.start);
  const tenOnly = (await user.request(junePath, post(juneView, hour(40), 10))).data;
  assert.equal((await user.request(junePath, post(tenOnly, [...hour(40), ...hour(42)], 40))).status, 200);
  const juneRoster = async (size = "") => (await roster(june, size)).map((s: any) => [s.start, s.count]);
  assert.deepEqual(await juneRoster(), [[hour(40)[0], 1], [hour(42)[0], 1]]);
  assert.deepEqual(await juneRoster("&size=10"), [[hour(40)[0], 1]]);
  assert.deepEqual(await juneRoster("&size=40"), [[hour(40)[0], 1], [hour(42)[0], 1]]);
  assert.deepEqual(await juneRoster("&size=20"), []);

  // The admin's own agenda: first saves of two sizes at once, and one size's usual schedule
  // running on while another size starts a new one.
  const may = base + "/week?week=2035-05-02&timeZone=Europe/Budapest";
  const own = (await admin.request(may)).data;
  const evenings = (view: any, day: number) => view.calendar.slots
    .filter((s: any) => s.day === day && s.time >= "20:00" && s.time < "22:00").map((s: any) => s.start);
  const firsts = await Promise.all([admin.request(may, {...post(own, evenings(own, 0), 10), scope: "recurring"}),
    admin.request(may, {...post(own, evenings(own, 1), 20), scope: "dated"})]);
  assert.deepEqual(firsts.map(r => r.status), [200, 200]);
  const mayView = (await admin.request(may)).data;
  assert.deepEqual(mayView.agendas.map((a: any) => [a.size, a.revision, a.source]), [[10,1,"usual"],[20,1,"dated"],[40,0,"empty"]]);
  assert.deepEqual(of(mayView, 10).slots, evenings(mayView, 0));
  assert.deepEqual(of(mayView, 20).slots, evenings(mayView, 1));
  const later = ["2035-05-09", "2035-05-16"].map(week => base + "/week?week=" + week + "&timeZone=Europe/Budapest");
  const laterView = (await admin.request(later[0]!)).data;
  assert.equal((await admin.request(later[0]!, {...post(laterView, evenings(laterView, 2), 20), scope: "recurring"})).status, 200);
  for (const path of later) {
    const view = (await admin.request(path)).data;
    assert.deepEqual(of(view, 10).slots, evenings(view, 0));
    assert.deepEqual(of(view, 20).slots, evenings(view, 2));
    assert.deepEqual(view.agendas.map((a: any) => a.revision), [1,2,0]);
  }
  // "Save to all sizes" copies exact quarter hours, even those shown as partial blocks.
  const newYork = base + "/week?week=2035-05-23&timeZone=America/New_York";
  const ny = (await admin.request(newYork)).data;
  const morning: string[] = ny.calendar.slots.slice(8, 16).map((s: any) => s.start);
  assert.equal((await admin.request(newYork, post(ny, morning, 40))).status, 200);
  const nepal = (await admin.request(base + "/week?week=2035-05-23&timeZone=Asia/Kathmandu")).data;
  assert.equal(of(nepal, 40).partialSlots.length, 2);
  const copied = await admin.request(newYork, post(nepal, of(nepal, 40).slots, 40, [10, 20]));
  assert.equal(copied.status, 200);
  const all = (await admin.request(newYork)).data;
  for (const size of [10, 20, 40]) assert.deepEqual(of(all, size).slots, morning, String(size));
  assert.deepEqual(all.agendas.map((a: any) => a.revision), [2,3,2]);
  // A stale revision for any copied size rejects the whole save.
  const stale = {...all, agendas: all.agendas.map((a: any) => a.size === 20 ? {...a, revision: 1} : a)};
  assert.equal((await admin.request(newYork, post(stale, [], 10, [20]))).status, 409);
  assert.deepEqual((await admin.request(newYork)).data, all);

  // Rehearse the actual migration against 010 data in a rolled-back schema.
  const client = await h.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("CREATE SCHEMA seed_test; SET LOCAL search_path=seed_test");
    await client.query("CREATE TABLE users(id uuid PRIMARY KEY)");
    await client.query(await readFile("migrations/010_raid_agendas.sql", "utf8"));
    const ids = Array.from({length:4}, () => randomUUID());
    await client.query("INSERT INTO users SELECT unnest($1::uuid[])", [ids]);
    await client.query("INSERT INTO raid_agendas SELECT id,'Europe/Budapest',1 FROM users");
    const now = "(now() AT TIME ZONE 'Europe/Budapest')::date";
    const wed = "(" + now + " - ((extract(isodow FROM " + now + ")::int + 4) % 7))";
    for (const [i, offsets] of [[-7,0,7],[-7,7,14],[-14,-7],[]].entries()) {
      for (const offset of offsets) {
        const hour = 10 + offset / 7;
        await client.query(`INSERT INTO raid_availability VALUES($1,
          ((${wed} + $2::int) + make_time($3,15,0)) AT TIME ZONE 'Europe/Budapest')`, [ids[i],offset,hour]);
        await client.query(`INSERT INTO raid_week_preferences VALUES($1,${wed}+$2::int,ARRAY[20])`, [ids[i],offset]);
      }
    }
    await client.query(`INSERT INTO raid_week_preferences VALUES($1,${wed}+21,ARRAY[40])`, [ids[0]]);
    await client.query(await readFile("migrations/011_recurring_raid_availability.sql", "utf8"));
    for (const [i,offset] of [0,7,-7].entries()) {
      const row = (await client.query(`SELECT quarters, (effective_at AT TIME ZONE time_zone)::date - ${wed} AS delta,
        raid_effective_sizes(user_id,${wed}+14) AS sizes FROM raid_usual_hours WHERE user_id=$1`, [ids[i]])).rows[0];
      assert.deepEqual(row, {quarters:[192 + (10 + offset / 7) * 4 + 1], delta:Math.max(0,offset), sizes:[20]});
    }
    assert.equal((await client.query("SELECT count(*)::int AS n FROM raid_usual_hours")).rows[0].n,3);
    const empty = await client.query(`SELECT * FROM raid_effective_units($1,(${wed}+21)::timestamp AT TIME ZONE 'Europe/Budapest',
      (${wed}+28)::timestamp AT TIME ZONE 'Europe/Budapest')`, [ids[0]]);
    assert.equal(empty.rowCount, 0);
  } finally { await client.query("ROLLBACK"); client.release(); }

  // Rehearse migration 013 against 011 data: every size must keep exactly the hours it had.
  const sizes = await h.pool.connect();
  try {
    await sizes.query("BEGIN");
    await sizes.query("CREATE SCHEMA seed_test; SET LOCAL search_path=seed_test");
    await sizes.query("CREATE TABLE users(id uuid PRIMARY KEY)");
    await sizes.query(await readFile("migrations/010_raid_agendas.sql", "utf8"));
    await sizes.query(await readFile("migrations/011_recurring_raid_availability.sql", "utf8"));
    await rehearseSizeMigration(sizes);
  } finally { await sizes.query("ROLLBACK"); sizes.release(); }
  console.log("Per-size raid agendas: permissions, revisions, time zones, recommendations and migrations passed.");
} finally {
  await h.stop();
}

async function rehearseSizeMigration(c: PoolClient) {
  const [A, B, C, D] = ["a", "b", "c", "d"].map(id => "00000000-0000-0000-0000-00000000000" + id) as [string, string, string, string];
  await c.query("INSERT INTO users SELECT unnest($1::uuid[])", [[A, B, C, D]]);
  // Local quarters from a weekday and time, e.g. q("Wed 20:00", 8) covers 20:00-22:00 on Wednesday.
  const q = (at: string, n: number) => {
    const [day, time] = at.split(" "), [hh, mm] = time!.split(":").map(Number);
    const first = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].indexOf(day!) * 96 + hh! * 4 + mm! / 15;
    return Array.from({ length: n }, (_, i) => first + i);
  };
  const budapest = (day: string) => `('${day}'::timestamp AT TIME ZONE 'Europe/Budapest')`;
  const span = (from: string, to: string) => `tstzrange('${from}','${to}','[)')`;
  // A, Budapest: usual evenings plus a Sunday quarter that spring skips; 40 unticked from
  // 2026-12-23 until 2027-03-24; a dated [10,40] week, a [] week, a dated week without units,
  // a {20} preference week and one stray unit outside any dated range.
  await c.query(`INSERT INTO raid_agendas VALUES ($1,'Europe/Budapest',3, tstzmultirange(
    ${span("2026-12-08T23:00:00Z","2026-12-15T23:00:00Z")}, ${span("2027-01-12T23:00:00Z","2027-01-19T23:00:00Z")}))`, [A]);
  await c.query(`INSERT INTO raid_usual_hours VALUES ($1,${budapest("2026-12-02")},'Europe/Budapest',$2)`,
    [A, [...q("Wed 20:00", 8), ...q("Sun 20:00", 8), ...q("Sun 02:00", 4)]]);
  await c.query(`INSERT INTO raid_availability SELECT $1,t
    FROM generate_series('2026-12-10T18:00:00Z'::timestamptz,'2026-12-10T19:45:00Z','15 min') t`, [A]);
  await c.query("INSERT INTO raid_availability VALUES ($1,'2026-11-26T11:00:00Z')", [A]);
  await c.query(`INSERT INTO raid_usual_sizes VALUES ($1,'2026-12-02','{10,20,40}'),($1,'2026-12-23','{10,20}'),
    ($1,'2027-03-24','{10,20,40}')`, [A]);
  await c.query(`INSERT INTO raid_week_preferences(user_id,guild_week,raid_sizes) VALUES
    ($1,'2026-12-09','{10,40}'),($1,'2026-12-16','{}'),($1,'2027-01-06','{20}'),($1,'2027-01-13','{10,20,40}')`, [A]);
  // B, New York: Tuesday late evenings fall in the next guild week; a later usual-size row keeps
  // only 10; a dated local week also wrote a preference for the guild week at its edge.
  await c.query(`INSERT INTO raid_agendas VALUES ($1,'America/New_York',2,
    tstzmultirange(${span("2026-12-16T05:00:00Z","2026-12-23T05:00:00Z")}))`, [B]);
  await c.query("INSERT INTO raid_usual_hours VALUES ($1,'2026-12-02T05:00:00Z','America/New_York',$2)",
    [B, [...q("Tue 21:00", 10), ...q("Sun 01:30", 6)]]);
  await c.query(`INSERT INTO raid_availability SELECT $1,t FROM (
    SELECT generate_series('2026-12-23T02:00:00Z'::timestamptz,'2026-12-23T04:15:00Z','15 min') UNION ALL
    SELECT generate_series('2026-12-18T01:00:00Z'::timestamptz,'2026-12-18T01:45:00Z','15 min')) s(t)`, [B]);
  await c.query(`INSERT INTO raid_usual_sizes VALUES ($1,'2026-12-02','{10,20,40}'),($1,'2026-12-16','{10}'),
    ($1,'2027-03-10','{10,20,40}')`, [B]);
  await c.query("INSERT INTO raid_week_preferences VALUES ($1,'2026-12-16','{10}','2026-12-16'),($1,'2026-12-23','{20}','2026-12-16')", [B]);
  // C, Kathmandu: recurring {10} from local week 12-02, then a recurring save that changed only
  // its own guild week to {10,20}. That template starts on a Budapest Tuesday, in guild week 12-09.
  await c.query("INSERT INTO raid_agendas VALUES ($1,'Asia/Kathmandu',2,'{}')", [C]);
  await c.query(`INSERT INTO raid_usual_hours VALUES ($1,'2026-12-01T18:15:00Z','Asia/Kathmandu',$2),
    ($1,'2026-12-15T18:15:00Z','Asia/Kathmandu',$3)`,
    [C, [...q("Wed 00:00", 4), ...q("Sat 20:00", 8)], [...q("Wed 00:00", 4), ...q("Sat 20:00", 8), ...q("Sun 10:00", 4)]]);
  await c.query("INSERT INTO raid_usual_sizes VALUES ($1,'2026-11-25','{10}'),($1,'2026-12-02','{10}'),($1,'2026-12-16','{10,20}')", [C]);
  // D: an agenda without hours.
  await c.query("INSERT INTO raid_agendas VALUES ($1,'UTC',1,'{}')", [D]);

  // Compare far beyond each member's last change, including both spring clock changes.
  const weeks: string[] = [];
  for (let t = Date.parse("2026-11-18"); t <= Date.parse("2027-04-14"); t += 7 * 864e5) weeks.push(new Date(t).toISOString().slice(0, 10));
  const bounds = (week: string) => [budapest(week), budapest(new Date(Date.parse(week) + 7 * 864e5).toISOString().slice(0, 10))];
  const before = new Map<string, string[]>();
  for (const member of [A, B, C, D]) for (const week of weeks) {
    const [lo, hi] = bounds(week);
    const units = (await c.query(`SELECT starts_at FROM raid_effective_units($1,${lo},${hi}) ORDER BY 1`, [member]))
      .rows.map(row => row.starts_at.toISOString());
    const ticked: number[] = (await c.query("SELECT raid_effective_sizes($1,$2) AS sizes", [member, week])).rows[0].sizes;
    for (const size of [10, 20, 40]) before.set(`${member}/${size}/${week}`, ticked.includes(size) ? units : []);
  }
  const migration = await readFile("migrations/013_raid_size_agendas.sql", "utf8");
  assert(migration.includes("-- m013 self-check"));
  // Losing a single seeded hour must abort the migration rather than pass unnoticed.
  await c.query("SAVEPOINT sabotage");
  await assert.rejects(c.query(migration.replace("-- m013 self-check",
    "DELETE FROM raid_availability WHERE starts_at='2026-12-10T18:00:00Z' AND raid_size=10;")),
    /Per-size raid agendas would lose the 10-player hour/);
  await c.query("ROLLBACK TO SAVEPOINT sabotage");
  await c.query(migration);
  for (const member of [A, B, C, D]) for (const week of weeks) for (const size of [10, 20, 40]) {
    const [lo, hi] = bounds(week);
    const after = (await c.query(`SELECT starts_at FROM raid_effective_units($1,$2,${lo},${hi}) ORDER BY 1`, [member, size]))
      .rows.map(row => row.starts_at.toISOString());
    assert.deepEqual(after, before.get(`${member}/${size}/${week}`), `${member} ${size} ${week}`);
  }
  const hours = (member: string, size: number, week: string) => before.get(`${member}/${size}/${week}`)!.length;
  assert(hours(A, 40, "2026-12-02") > 0 && hours(A, 40, "2026-12-30") === 0 && hours(A, 40, "2027-03-24") > 0);
  for (const size of [20, 40]) assert.deepEqual(before.get(`${A}/${size}/2026-12-02`), before.get(`${A}/10/2026-12-02`));
  assert(hours(A, 20, "2026-12-09") === 0 && hours(A, 10, "2026-12-09") > 0);
  for (const size of [10, 20, 40]) assert.equal(hours(A, size, "2026-12-16"), 0);
  assert.equal(hours(A, 10, "2026-11-25"), 1);
  assert(hours(B, 20, "2026-12-23") > 0 && hours(B, 10, "2026-12-23") === 0 && hours(B, 40, "2026-12-23") === 0);
  assert(hours(C, 20, "2026-12-09") === 0 && hours(C, 20, "2026-12-16") > 0);
  const agendas = (await c.query("SELECT user_id, raid_size, revision FROM raid_size_agendas ORDER BY 1,2")).rows;
  assert.deepEqual(agendas.map(row => [row.raid_size, row.revision]), [A, B, C, D].flatMap(() => [[10,1],[20,1],[40,1]]));
  const gone = (await c.query(`SELECT to_regclass('raid_week_preferences') IS NULL AND to_regclass('raid_usual_sizes') IS NULL
    AND to_regprocedure('raid_effective_sizes(uuid,date)') IS NULL
    AND to_regprocedure('raid_effective_units(uuid,timestamptz,timestamptz)') IS NULL AS gone`)).rows[0].gone;
  assert.equal(gone, true);
}
