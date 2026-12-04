import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import pg from 'pg';
import { createApp } from '../../src/app.js';
import { createFightersProvider } from '../../src/fighters.js';
import { Client, close, harness, listen } from '../harness.js';

// ARCHITECTURE.md separates process liveness from database readiness. The public directory has a
// documented no-snapshot outage and keeps private upstream errors out of the public response.
test('local database and directory failures preserve liveness and redact provider details', async t => {
  const pool = new pg.Pool();
  t.after(() => pool.end());
  let queries = 0, upstream = 0;
  t.mock.method(pool, 'query', async () => { queries++; throw Error('private database fixture detail'); });
  const fighters = createFightersProvider(async () => { upstream++; throw Error('private upstream fixture detail'); });
  const app = createApp(pool, { databaseUrl: '', sessionSecret: 'synthetic'.repeat(8), origin: 'http://127.0.0.1', port: 0, secureCookies: false }, undefined, fighters);
  const server = createServer(app);
  const origin = 'http://127.0.0.1:' + await listen(server);
  t.after(() => close(server));
  for (const endpoint of ['/api/health', '/api/availability']) {
    const response = await fetch(origin + endpoint);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {ready: false});
    assert.equal(response.headers.get('set-cookie'), null);
  }
  const live = await fetch(origin + '/api/live');
  assert.equal(live.status, 200);
  assert.deepEqual(await live.json(), {live: true});
  const directory = await fetch(origin + '/api/fighters');
  assert.equal(directory.status, 503);
  const body = await directory.json();
  assert.deepEqual(Object.keys(body), ['error']);
  assert.equal(typeof body.error, 'string');
  assert.ok(body.error.length > 0 && !body.error.includes('private upstream fixture detail'));
  assert.ok(queries >= 2 && upstream >= 1);
});

test('a failed transaction checkout leaves the rules history intact and a later publish succeeds', async t => {
  const h = await harness();
  t.after(() => h.stop());
  const admin = new Client(h.cfg.origin);
  await admin.login();
  const rules = async () => (await h.pool.query('SELECT id,content,actor_id FROM rules ORDER BY id')).rows;
  const before = await rules();
  const pool = h.pool;
  const connect = pool.connect;
  let attempts = 0;
  // pg.Pool.query uses a callback to check out a client. Isolate the explicit promise-based
  // transaction checkout so authenticating the session can complete through the real database.
  const fault = t.mock.method(pool, 'connect', function(this: pg.Pool, ...args: unknown[]) {
    if (args.length) return Reflect.apply(connect, this, args);
    attempts++;
    return Promise.reject(Error('internal checkout fixture detail'));
  });
  const result = await admin.request('/api/admin/rules', {content: 'Published when service recovers'});
  fault.mock.restore();
  assert.equal(attempts, 1);
  assert.ok(result.status >= 500 && result.status < 600);
  assert.deepEqual(Object.keys(result.data), ['error']);
  assert.equal(typeof result.data.error, 'string');
  assert.ok(result.data.error.length > 0 && !result.data.error.includes('internal checkout fixture detail'));
  assert.deepEqual(await rules(), before);
  const retry = await admin.request('/api/admin/rules', {content: 'Published when service recovers'});
  assert.equal(retry.status, 201);
  assert.deepEqual(await rules(), [...before, {id: retry.data.id, content: 'Published when service recovers', actor_id: h.admin.id}]);
});
