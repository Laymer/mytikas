import assert from "node:assert/strict";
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
  const options = (await user.request(suggestions)).data.raids;
  assert.deepEqual(options.map((r: any) => r.best?.count ?? 0), [1,0,1]);
  assert.equal(options[0].alternative.start, selected[4]);
  assert.deepEqual(Object.keys(options[0].best).sort(), ["count","end","start"]);
  const officerOptions = (await admin.request(suggestions)).data.raids;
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
  console.log("Weekly raid agenda permissions, revisions, weekly preferences, time zones and recommendations passed.");
} finally {
  await h.stop();
}
