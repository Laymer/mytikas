import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { harness, Client } from './harness.js';
import { migrate } from '../src/migrate.js';
import { createPool } from '../src/db.js';
const h = await harness();
try {
  const victim = createPool(h.cfg.databaseUrl);
  try {
    const pid = (await victim.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    const logs: unknown[][] = [];
    const originalError = console.error;
    let deadline: NodeJS.Timeout | undefined;
    console.error = (...values) => { logs.push(values); };
    try {
      const lost = new Promise<void>((resolve, reject) => {
        victim.once("error", () => resolve());
        deadline = setTimeout(() => reject(new Error("Idle failure event missing")), 5000);
      });
      await h.pool.query("SELECT pg_terminate_backend($1)", [pid]);
      await lost;
      assert.deepEqual(logs, [[JSON.stringify({ event: "database_idle_connection_lost" })]]);
    } finally { console.error = originalError; clearTimeout(deadline); }
    assert.equal((await victim.query("SELECT 1 AS recovered")).rows[0].recovered, 1);
  } finally { await victim.end(); }
  const client = new Client(h.cfg.origin);
  assert.equal((await client.signup('Database Summit')).status, 201);
  const before = await client.application();
  assert.ok(before.application?.id);
  // Rehearse the constraint change on the original 012 table for every possible
  // active design. Neither migration between 012 and 015 touches this table.
  const original = await readFile('migrations/012_site_theme.sql', 'utf8');
  const upgrade = await readFile('migrations/015_site_theme_highhall.sql', 'utf8');
  const legacy = ['classic', 'marble', 'night', 'warcamp'];
  const connection = await h.pool.connect();
  try {
    for (const active of [null, ...legacy]) {
      await connection.query('BEGIN');
      await connection.query('CREATE SCHEMA theme_upgrade; SET LOCAL search_path=theme_upgrade,public');
      await connection.query(original);
      if (active) {
        for (const [i, theme] of [...legacy, active, active].entries()) {
          await connection.query(`INSERT INTO site_theme_events(theme,actor_id,created_at)
            VALUES ($1,$2,timestamptz '2026-01-01 00:00+00' + $3 * interval '1 day')`, [theme, h.admin.id, i]);
        }
        // Model a gap left by aborted writes. Rebuilding the sequence from MAX(id) would lose it.
        await connection.query('ALTER TABLE site_theme_events ALTER COLUMN id RESTART WITH 42');
      }
      const history = () => connection.query('SELECT id,theme,actor_id,created_at::text FROM site_theme_events ORDER BY id');
      const old = await history();
      await connection.query(upgrade);
      assert.deepEqual((await history()).rows, old.rows, `Preserved ${active ?? 'empty'} history`);
      const next = await connection.query("INSERT INTO site_theme_events(theme,actor_id) VALUES ('highhall',$1) RETURNING id", [h.admin.id]);
      assert.equal(next.rows[0].id, active ? '42' : '1');
      await assert.rejects(connection.query("INSERT INTO site_theme_events(theme,actor_id) VALUES ('HighHall',$1)", [h.admin.id]),
        { code: '23514', constraint: 'site_theme_events_theme_check' });
      await connection.query('ROLLBACK');
    }
  } finally { connection.release(true); }
  await Promise.all([migrate(h.pool), migrate(h.pool)]);
  assert.deepEqual(await client.application(), before);
  const migration = (await h.pool.query('SELECT name,checksum FROM migrations ORDER BY name LIMIT 1')).rows[0];
  await h.pool.query('UPDATE migrations SET checksum=$2 WHERE name=$1', [migration.name, 'mismatch']);
  await assert.rejects(migrate(h.pool), /checksum mismatch/);
  await h.pool.query('UPDATE migrations SET checksum=NULL WHERE name=$1', [migration.name]);
  await assert.rejects(migrate(h.pool), /ADOPT_MIGRATION_CHECKSUMS/);
  process.env.ADOPT_MIGRATION_CHECKSUMS = '1';
  await migrate(h.pool);
  delete process.env.ADOPT_MIGRATION_CHECKSUMS;
  assert.equal((await h.pool.query('SELECT checksum FROM migrations WHERE name=$1', [migration.name])).rows[0].checksum, migration.checksum);
  assert.deepEqual(await client.application(), before);
  assert.throws(() => createPool(h.cfg.databaseUrl + '?sslmode=no-verify'), /URL SSL/);
  process.env.DATABASE_TLS = 'verify-full';
  const tlsPool = createPool(h.cfg.databaseUrl);
  try { await assert.rejects(tlsPool.query('SELECT 1')); } finally { await tlsPool.end(); }
  delete process.env.DATABASE_TLS;
  process.env.DATABASE_POOL_MAX = '0';
  assert.throws(() => createPool(h.cfg.databaseUrl), /positive integer/);
  delete process.env.DATABASE_POOL_MAX;
  console.log('✓ Concurrent migrations, checksum enforcement/adoption, data preservation, TLS fail closed and pool validation');
} finally { await h.stop(); }
