import assert from 'node:assert/strict';
import test from 'node:test';
import { Client, harness } from '../harness.js';

test('a staff role change takes effect in the same session and keeps class edits limited to the selected joined member', async t => {
  const h = await harness();
  t.after(() => h.stop());
  const admin = new Client(h.cfg.origin), staff = new Client(h.cfg.origin);
  const target = new Client(h.cfg.origin), other = new Client(h.cfg.origin);
  await admin.login();
  await staff.login('mod@example.test');
  assert.equal((await target.signup('Cedar Knight')).status, 201);
  assert.equal((await other.signup('Ash Healer')).status, 201);
  const id = (await target.application()).application.id;
  const separate = await other.application();
  for (const action of ['approve', 'join']) {
    assert.equal((await admin.request('/api/admin/applications/' + id + '/' + action, {})).status, 200);
  }
  const lookup = '/api/admin/users?q=mod%40example.test';
  const user = await admin.request(lookup);
  assert.equal(user.status, 200);
  assert.deepEqual(user.data.users.map((r: {id: string; role: string}) => [r.id, r.role]), [[h.moderator.id, 'MODERATOR']]);
  const classPath = '/api/admin/members/' + id + '/class';
  const refreshPath = '/api/admin/members/' + id + '/refresh-class';
  const memberClass = async () => (await h.pool.query('SELECT class_override FROM applications WHERE id=$1', [id])).rows[0].class_override;
  const roleHistory = async () => (await h.pool.query(
    'SELECT old_role,new_role,actor_id FROM role_events WHERE user_id=$1 ORDER BY id', [h.moderator.id],
  )).rows;
  assert.equal((await staff.request(lookup)).status, 403);
  assert.equal((await staff.request('/api/admin/roster-members')).status, 403);
  assert.equal((await staff.request(classPath, {class: 'Mage'})).status, 403);
  assert.equal(await memberClass(), null);
  const rolePath = '/api/admin/users/' + h.moderator.id + '/role';
  assert.equal((await admin.request(rolePath, {role: 'ADMIN'})).status, 200);
  assert.equal((await staff.init()).data.user.role, 'ADMIN');
  const list = await staff.request('/api/admin/roster-members');
  assert.equal(list.status, 200);
  assert.deepEqual(list.data.members.map((r: {id: string}) => r.id), [id]);
  assert.equal((await staff.request(classPath, {class: 'Mage'})).status, 200);
  assert.equal(await memberClass(), 'Mage');
  assert.equal((await staff.request(refreshPath, {})).status, 200);
  const jobs = async () => (await h.pool.query('SELECT * FROM class_jobs WHERE application_id=$1', [id])).rows;
  const before = await jobs();
  assert.equal(before.length, 1);
  assert.equal((await admin.request(rolePath, {role: 'MODERATOR'})).status, 200);
  assert.equal((await staff.init()).data.user.role, 'MODERATOR');
  assert.equal((await staff.request(classPath, {class: 'Warrior'})).status, 403);
  assert.equal((await staff.request(refreshPath, {})).status, 403);
  assert.equal(await memberClass(), 'Mage');
  assert.deepEqual(await jobs(), before);
  assert.deepEqual(await roleHistory(), [
    {old_role: 'MODERATOR', new_role: 'ADMIN', actor_id: h.admin.id},
    {old_role: 'ADMIN', new_role: 'MODERATOR', actor_id: h.admin.id},
  ]);
  assert.deepEqual(await other.application(), separate);
});
