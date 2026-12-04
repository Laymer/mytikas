import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { Client, harness } from '../harness.js';
import { propertyOptions } from './options.js';

// README: only admins publish immutable rules. Version history must survive rejected and accepted edits.
test('admin rule publication commits one immutable version per valid change', async t => {
  const h = await harness();
  t.after(() => h.stop());
  const admin = new Client(h.cfg.origin);
  await admin.login();
  const current = async () => (await h.pool.query('SELECT id, content, actor_id FROM rules ORDER BY id DESC LIMIT 1')).rows[0];
  const count = async () => (await h.pool.query('SELECT count(*)::int AS n FROM rules')).rows[0].n as number;
  const witnesses = { accepted: 0, rejected: 0 };
  async function publish(content: string) {
    const prior = await current();
    const before = await count();
    const { status, data } = await admin.request('/api/admin/rules', { content });
    if (content.trim().length === 0 || content.trim().length > 20_000) {
      assert.ok(status >= 400 && status < 500, 'Invalid rule content requires a client refusal.');
      assert.equal(typeof data.error, 'string');
      assert.equal(await count(), before);
      assert.deepEqual(await current(), prior);
      witnesses.rejected++;
    } else {
      assert.equal(status, 201);
      assert.equal(data.content, content.trim());
      assert.equal(data.actor_id, h.admin.id);
      assert.ok(data.id > prior.id);
      assert.deepEqual(await current(), { id: data.id, content: content.trim(), actor_id: h.admin.id });
      assert.equal(await count(), before + 1);
      const old = (await h.pool.query('SELECT id,content,actor_id FROM rules WHERE id=$1', [prior.id])).rows[0];
      assert.deepEqual(old, prior);
      witnesses.accepted++;
    }
  }
  for (const boundary of ['', 'a', 'a'.repeat(20_000), 'a'.repeat(20_001)]) await publish(boundary);
  const alphabet = fc.constantFrom('a', 'é', 'Ö', 'U', ' ', '\n');
  await fc.assert(fc.asyncProperty(fc.oneof(
    fc.array(alphabet, { minLength: 1, maxLength: 80 }).map(chars => chars.join('')),
    fc.integer({ min: 0, max: 30 }).map(size => ' '.repeat(size)),
  ), publish), propertyOptions);
  console.log('Rule publication witnesses:', witnesses);
});
