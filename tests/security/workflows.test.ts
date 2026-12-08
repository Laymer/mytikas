import assert from 'node:assert/strict';
import test from 'node:test';
import { Client, harness } from '../harness.js';

test('staff review and membership changes preserve the other applicant and the applicant’s immutable history', async t => {
  const h = await harness();
  t.after(() => h.stop());
  const admin = new Client(h.cfg.origin), moderator = new Client(h.cfg.origin);
  const owner = new Client(h.cfg.origin), other = new Client(h.cfg.origin);
  await admin.login();
  await moderator.login('mod@example.test');
  assert.equal((await owner.signup('Review Candidate')).status, 201);
  assert.equal((await other.signup('Separate Applicant')).status, 201);
  const candidate = await owner.application(), separate = await other.application();
  const id = candidate.application.id;
  const path = '/api/admin/applications/' + id;
  for (const staff of [moderator, admin]) {
    const queue = await staff.request('/api/admin/applications');
    assert.equal(queue.status, 200);
    assert.deepEqual(queue.data.applications.map((a: {id: string}) => a.id).sort(), [id, separate.application.id].sort());
    const detail = await staff.request(path);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.application.id, id);
    assert.deepEqual(detail.data.submissions, candidate.submissions);
  }
  const events = async () => (await h.pool.query(
    'SELECT from_status, to_status, actor_id, method, note FROM events WHERE application_id=$1 ORDER BY id', [id],
  )).rows;
  async function act(staff: Client, action: string, from: string, to: string, note: string) {
    const before = await events();
    const response = await staff.request(path + '/' + action, { note });
    assert.equal(response.status, 200);
    assert.equal(response.data.application.id, id);
    assert.equal(response.data.application.status, to);
    assert.deepEqual(await events(), [...before, {
      from_status: from, to_status: to, actor_id: staff === admin ? h.admin.id : h.moderator.id,
      method: action === 'join' ? 'MANUAL' : 'STAFF', note,
    }]);
  }
  await act(moderator, 'approve', 'SUBMITTED', 'APPROVED', 'Reviewed the first submission');
  await act(moderator, 'reject', 'APPROVED', 'REJECTED', 'Please clarify availability');
  await act(moderator, 'reopen', 'REJECTED', 'REOPENED', 'Applicant may revise');
  const reopened = await events();
  assert.equal((await moderator.request(path + '/join', {})).status, 403);
  assert.deepEqual(await events(), reopened);
  assert.equal((await owner.application()).application.status, 'REOPENED');
  await act(admin, 'join', 'REOPENED', 'JOINED', 'Membership confirmed');
  assert.equal((await owner.init()).data.canRace, true);
  await act(admin, 'remove', 'JOINED', 'REMOVED', 'On leave');
  assert.equal((await owner.init()).data.canRace, false);
  await act(admin, 'restore', 'REMOVED', 'JOINED', 'Returned from leave');
  assert.equal((await owner.init()).data.canRace, true);
  assert.deepEqual((await owner.application()).submissions, candidate.submissions);
  assert.deepEqual(await other.application(), separate);
  assert.equal((await h.pool.query('SELECT count(*)::int AS n FROM discord_jobs')).rows[0].n, 2);
});

test('two agenda owners save independently and an administrator edits the selected owner’s week', async t => {
  const h = await harness();
  t.after(() => h.stop());
  const owner = new Client(h.cfg.origin), other = new Client(h.cfg.origin), admin = new Client(h.cfg.origin);
  const member = await owner.signup('First Planner'), second = await other.signup('Second Planner');
  assert.equal(member.status, 201);
  assert.equal(second.status, 201);
  await admin.login();
  const week = '/api/raid-availability/week?week=2035-03-07';
  const firstView = await owner.request(week), secondView = await other.request(week);
  assert.equal(firstView.status, 200);
  assert.equal(secondView.status, 200);
  const firstSlot = firstView.data.calendar.slots[2].start as string;
  const otherSlot = secondView.data.calendar.slots[9].start as string;
  // Both owners edit their 10-player agendas.
  const payload = (revision: number, slots: string[]) => ({
    timeZone: firstView.data.timeZone, size: 10, revision, slots,
  });
  const ten = (view: { agendas: { size: number; revision: number; slots: string[] }[] }) =>
    view.agendas.find(agenda => agenda.size === 10)!;
  assert.equal((await owner.request(week, payload(0, [firstSlot]))).status, 200);
  assert.equal((await other.request(week, payload(0, [otherSlot]))).status, 200);
  const separate = (await other.request(week)).data;
  assert.deepEqual(ten(separate).slots, [otherSlot]);
  assert.equal(ten(separate).revision, 1);
  const target = week + '&userId=' + member.data.user.id;
  const staffView = await admin.request(target);
  assert.equal(staffView.status, 200);
  assert.deepEqual(ten(staffView.data).slots, [firstSlot]);
  assert.equal(ten(staffView.data).revision, 1);
  const updated = await admin.request(target, payload(1, []));
  assert.equal(updated.status, 200);
  assert.equal(ten(updated.data).revision, 2);
  assert.deepEqual(ten(updated.data).slots, []);
  const saved = (await owner.request(week)).data;
  assert.deepEqual(ten(saved).slots, []);
  assert.equal(ten(saved).revision, 2);
  assert.equal((await owner.request(week, payload(1, [firstSlot]))).status, 409);
  assert.deepEqual((await owner.request(week)).data, saved);
  assert.deepEqual((await other.request(week)).data, separate);
  const rows = await h.pool.query('SELECT user_id, revision FROM raid_size_agendas WHERE raid_size=10 ORDER BY user_id');
  const revisions = new Map(rows.rows.map(row => [row.user_id, row.revision]));
  assert.equal(revisions.size, 2);
  assert.equal(revisions.get(member.data.user.id), 2);
  assert.equal(revisions.get(second.data.user.id), 1);
});
