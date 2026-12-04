import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { numRuns, seed, propertyOptions } from './options.js';
import { Client, harness, PASS } from '../harness.js';

type Role = 'USER' | 'MODERATOR' | 'ADMIN';
type Actor = { name: string; client: Client; role: Role | null; joined: boolean; email?: string; application?: string };

test('normal account and application views reflect activation, ownership, staff role and membership', async t => {
  const h = await harness();
  t.after(() => h.stop());
  const client = () => new Client(h.cfg.origin);
  const admin = client();
  await admin.login();
  const moderator = client();
  await moderator.login('mod@example.test');
  const pending = client();
  await pending.init();
  const rules = (await pending.request('/api/rules')).data;
  assert.equal((await pending.request('/api/auth/register', {
    email: 'waiting@example.test', password: PASS, characterName: 'Waiting Applicant',
    motivation: 'Fixture registration', rulesId: rules.id, acceptRules: true,
  })).status, 201);
  const pendingRow = (await h.pool.query("SELECT id,status FROM applications WHERE character_key='waiting applicant'")).rows[0];
  assert.equal(pendingRow.status, 'PENDING_EMAIL');
  const actors: Actor[] = [
    { name: 'anonymous', client: client(), role: null, joined: false },
    { name: 'pending', client: pending, role: null, joined: false },
    { name: 'moderator', client: moderator, role: 'MODERATOR', joined: false, email: 'mod@example.test' },
    { name: 'administrator', client: admin, role: 'ADMIN', joined: false, email: 'admin@example.test' },
  ];
  for (const [name, character, role, joined] of [
    ['owner', 'First Applicant', 'USER', false], ['other-owner', 'Second Applicant', 'USER', false],
    ['joined-user', 'Joined Member', 'USER', true], ['joined-moderator', 'Joined Moderator', 'MODERATOR', true],
    ['joined-admin', 'Joined Administrator', 'ADMIN', true],
  ] as const) {
    const member = client();
    const email = name + '@example.test';
    const signup = await member.signup(character, email);
    assert.equal(signup.status, 201);
    const application = (await member.application()).application.id as string;
    if (joined) {
      for (const action of ['approve', 'join'])
        assert.equal((await admin.request(`/api/admin/applications/${application}/${action}`, {})).status, 200);
    }
    if (role !== 'USER') {
      assert.equal((await admin.request(`/api/admin/users/${signup.data.user.id}/role`, { role })).status, 200);
    }
    actors.push({ name, client: member, email, application, role, joined });
  }

  // Registration and activation commit one immutable submission and exactly one verified outbox job.
  const snapshot = async () => (await h.pool.query(`
    SELECT a.id, a.status, a.revision, u.role,
      (SELECT count(*)::int FROM submissions s WHERE s.application_id=a.id) AS submissions,
      (SELECT count(*)::int FROM submissions s JOIN discord_jobs j ON j.submission_id=s.id WHERE s.application_id=a.id) AS jobs,
      (SELECT array_agg(e.to_status::text ORDER BY e.id) FROM events e WHERE e.application_id=a.id) AS events
      FROM applications a JOIN users u ON a.user_id=u.id ORDER BY a.id`)).rows;
  const before = await snapshot();
  assert.equal(before.length, 6);
  for (const row of before) {
    assert.equal(row.submissions, 1);
    assert.equal(row.jobs, row.id === pendingRow.id ? 0 : 1);
    const history = ['PENDING_EMAIL'];
    if (row.id !== pendingRow.id) history.push('SUBMITTED');
    if (row.status === 'JOINED') history.push('APPROVED', 'JOINED');
    assert.deepEqual(row.events, history);
  }

  const views = ['session', 'own-application', 'roster'] as const;
  const witnesses = new Set<string>();
  async function check(actor: Actor, view: typeof views[number]) {
    witnesses.add(actor.name + '/' + view);
    if (view === 'session') {
      const { status, data } = await actor.client.init();
      assert.equal(status, 200);
      assert.equal(data.activated, actor.role !== null);
      assert.equal(data.user?.email, actor.email);
      assert.equal(data.user?.role ?? null, actor.role);
      assert.equal(data.canRace, actor.joined);
      assert.equal(data.canEditRosters, actor.role === 'ADMIN');
      assert.equal(data.canViewRosters, actor.joined || actor.role === 'ADMIN');
    } else if (view === 'own-application') {
      const { status, data } = await actor.client.request('/api/application');
      if (!actor.role) {
        assert.equal(status, 401);
        assert.equal(typeof data.error, 'string');
      } else {
        assert.equal(status, 200);
        assert.equal(data.application?.id, actor.application);
        assert.equal(data.submissions.length, actor.application ? 1 : 0);
        if (actor.application) assert.equal(data.submissions[0].application_id, actor.application);
      }
    } else {
      const { status, data } = await actor.client.request('/api/rosters');
      if (actor.joined || actor.role === 'ADMIN') {
        assert.equal(status, 200);
        assert.deepEqual(data.rosters.map((r: {size: number}) => r.size), [10, 20, 40]);
      } else {
        assert.equal(status, 403);
        assert.equal(typeof data.error, 'string');
      }
    }
  }
  for (const actor of actors) for (const view of views) await check(actor, view);
  // Fixed examples guarantee all states. A seed drives independent ordering of reads against shared sessions.
  const generated = new Set<string>();
  await fc.assert(fc.asyncProperty(fc.constantFrom(...actors), fc.constantFrom(...views), async (actor, view) => {
    await check(actor, view);
    generated.add(actor.name + '/' + view);
  }), propertyOptions);
  assert.equal(witnesses.size, actors.length * views.length);
  assert.deepEqual(await snapshot(), before);
  console.log('Generated witnesses:', [...generated].sort().join(', '));
  console.log(`Seed ${seed}, ${numRuns} generated reads, ${witnesses.size} fixed account-state/view witnesses.`);
});
