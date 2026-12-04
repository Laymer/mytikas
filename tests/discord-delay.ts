import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { deliverDiscord } from "../src/discord.js";
import { Client, close, harness, listen } from "./harness.js";

// Q2 / README "Discord notifications": the one-hour cap includes both rate-limit
// replies, the durable singleton pause, and the next availability of pending jobs.
for (const status of [429, 204]) {
  test(`Discord HTTP ${status} with a 24-hour hint schedules at most one hour`, async t => {
    const h = await harness();
    t.after(() => h.stop());
    let requests = 0;
    const fixture = createServer((req, res) => {
      req.resume();
      requests++;
      if (status === 429) {
        res.writeHead(429, { "Retry-After": "30" });
        res.end(JSON.stringify({ retry_after: 86400 }));
      } else {
        res.writeHead(204, { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset-After": "86400" });
        res.end();
      }
    });
    const webhook = `http://127.0.0.1:${await listen(fixture)}/discord`;
    t.after(() => close(fixture));
    for (const name of ["First Rider", "Second Rider"]) {
      assert.equal((await new Client(h.cfg.origin).signup(name)).status, 201);
    }

    // Bracket each persisted timestamp using the database's own clock. A short
    // fixed tolerance or the application host's wall clock would make this flaky.
    const before: string = (await h.pool.query("SELECT clock_timestamp()::text AS time")).rows[0].time;
    assert.equal(await deliverDiscord(h.pool, webhook, h.cfg.origin), true);
    const jobs = await h.pool.query("SELECT status, attempts FROM discord_jobs ORDER BY attempts DESC");
    assert.deepEqual(jobs.rows, [
      { status: status === 429 ? "PENDING" : "DELIVERED", attempts: 1 },
      { status: "PENDING", attempts: 0 },
    ]);
    const { rows } = await h.pool.query(`
      SELECT kind, due BETWEEN $1::timestamptz + interval '1 hour' AND now() + interval '1 hour' AS capped,
             round(extract(epoch FROM due - $1::timestamptz))::int AS seconds_after_start
      FROM (
        SELECT 'delivery state' AS kind, not_before AS due FROM discord_delivery_state WHERE id = 1
        UNION ALL
        SELECT CASE attempts WHEN 0 THEN 'queued job' ELSE 'claimed job' END, available_at FROM discord_jobs
      ) deadlines ORDER BY kind`, [before]);
    assert.deepEqual(rows.map(row => [row.kind, row.capped]), [
      ["claimed job", true], ["delivery state", true], ["queued job", true],
    ], JSON.stringify(rows));
    assert.equal(await deliverDiscord(h.pool, webhook, h.cfg.origin), false);
    assert.equal(requests, 1);
  });
}
