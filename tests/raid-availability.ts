import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Client, harness } from "./harness.js";

const h = await harness();
const admin = new Client(h.cfg.origin), user = new Client(h.cfg.origin);
const mod = new Client(h.cfg.origin), anon = new Client(h.cfg.origin);
const date = "2035-03-07"; // Wednesday, ahead of both US and EU spring changes
const base = "/api/raid-availability";
const editor = base + "/week?week=" + date;
const suggestions = base + "/suggestions?week=" + date;
const post = (agenda: any, slots: string[], sizes?: number[]) => ({
  timeZone: agenda.timeZone, revision: agenda.revision, slots,
  preferences: agenda.preferences.map((p: any) => ({ week: p.week, sizes: sizes ?? p.sizes })),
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
  assert.equal(fresh.revision, 0);
  assert.equal(fresh.storedTimeZone, null);
  assert.equal(fresh.timeZone, "America/New_York");
  assert.deepEqual(fresh.slots, []);
  assert.deepEqual(fresh.preferences.map((p: any) => [p.week,p.sizes]),
    [[date,[10,20,40]], ["2035-03-14",[10,20,40]]]);
  const selected: string[] = fresh.calendar.slots.slice(8,16).map((s: any) => s.start);
  const payload = post(fresh, selected, [10,40]);
  assert.equal((await user.request(editor, {}, {})).status, 400);
  assert.equal((await user.request(editor, payload, {"X-CSRF-Token": ""})).status, 403);
  assert.equal((await mod.request(target, payload)).status, 403);
  assert.equal((await user.request(editor,{...payload, slots: ["2035-01-01T12:15:00Z"]})).status, 400);
  assert.equal((await user.request(editor,{...payload, slots: [selected[0], selected[0]]})).status, 400);
  assert.equal((await user.request(editor,{...payload, preferences: []})).status, 400);
  assert.equal((await user.request(editor,{...payload, preferences: fresh.preferences.map((p: any) => ({week:p.week,sizes:[11]}))})).status, 400);
  const race = await Promise.all([admin.request(target, payload), user.request(editor, payload)]);
  assert.deepEqual(race.map(r => r.status).sort(), [200,409]);
  const saved = (await user.request(editor + "&fallbackTimeZone=UTC")).data;
  assert.equal(saved.revision, 1);
  assert.equal(saved.storedTimeZone, "America/New_York");
  assert.deepEqual(saved.slots, selected);
  assert.deepEqual(saved.preferences.map((p: any) => p.sizes), [[10,40],[10,40]]);
  assert.equal((await user.request(base + "/week?week=2035-03-14")).data.slots.length, 0);
  assert.equal((await admin.request(suggestions)).data.raids.every((r: any) => !r.best && !r.alternative), true);

  const quarterZone = (await admin.request(target + "&timeZone=Asia/Kathmandu")).data;
  assert.equal(quarterZone.slots.length, 7);
  assert.equal(quarterZone.partialSlots.length, 2);
  assert.equal((await admin.request(target, {
    ...post(quarterZone, quarterZone.slots), clearedPartialSlots: [selected[0]],
  })).status, 400);
  assert.equal((await admin.request(target, post(quarterZone, quarterZone.slots))).status, 200);
  const back = (await user.request(editor + "&timeZone=America/New_York")).data;
  assert.deepEqual(back.slots, selected);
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
  await h.pool.query("UPDATE applications SET status='REMOVED' WHERE user_id=$1", [account]);
  assert.equal((await user.request(suggestions)).status, 403);
  assert.equal((await admin.request(suggestions)).data.raids[0].best, null);
  const revised = (await admin.request(target + "&timeZone=Asia/Kathmandu")).data;
  const [erase, fill] = revised.partialSlots;
  const adjusted = await admin.request(target, {
    ...post(revised, [...revised.slots, fill]), clearedPartialSlots: [erase],
  });
  assert.equal(adjusted.status, 200);
  assert.deepEqual(adjusted.data.partialSlots, []);
  assert.deepEqual((await user.request(editor)).data.slots, [...revised.slots, fill]);
  const removed = await user.request(editor, post(adjusted.data, []));
  assert.equal(removed.status, 200);
  assert.deepEqual((await user.request(editor)).data.slots, []);
  // The admin plans the following Thursday before the member opens that week.
  await h.pool.query("UPDATE applications SET status='JOINED' WHERE user_id=$1", [account]);
  const local = (await user.request(editor + "&timeZone=America/New_York")).data;
  const evening = local.calendar.slots.filter((s: any) => s.day === 1 && s.time >= "20:00" && s.time < "22:00");
  const regular = await user.request(editor, {...post(local, evening.map((s: any) => s.start), [20]), scope:"recurring"});
  assert.equal(regular.status, 200);
  assert.equal(regular.data.source, "usual");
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
  assert.equal(nextWeek.source, "usual");
  const vacation = await user.request(nextPath, {...post(nextWeek, []), scope:"dated"});
  assert.equal(vacation.data.source, "dated");
  assert.deepEqual(await roster(following), []);
  assert.deepEqual(await counts(following), [0,0,0]);
  assert.deepEqual(await counts(third), [0,1,0]);
  assert.equal((await roster(third)).length, 2);
  // An earlier change to the usual schedule leaves the future vacation in place.
  const current = (await user.request(editor)).data;
  await user.request(editor, {...post(current, current.slots), scope:"recurring"});
  assert.deepEqual(await counts(following), [0,0,0]);
  const away = (await user.request(nextPath)).data;
  assert.equal((await user.request(nextPath, {...post(away, []), scope:"restore"})).data.source, "usual");
  assert.deepEqual(await counts(following), [0,1,0]);

  const spring = (await user.request(base + "/week?week=2035-02-28&timeZone=America/New_York")).data;
  const clocks = spring.calendar.slots.filter((s: any) => s.day === 4 && ["01:30","02:00"].includes(s.time));
  await user.request(base + "/week?week=" + spring.week, {...post(spring, clocks.map((s: any) => s.start)), scope:"recurring"});
  assert.equal((await user.request(editor)).data.slots.length, 1);
  const fold = (await user.request(base + "/week?week=2035-10-31")).data;
  assert.equal(fold.slots.length, 3);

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
  console.log("Weekly raid agenda permissions, revisions, weekly preferences, time zones and recommendations passed.");
} finally {
  await h.stop();
}
