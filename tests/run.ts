import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { seededOrder } from "../qa/reliability/seed.js";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { createApp } from "../src/app.js";
import { scanTick } from "../src/blacklist.js";
import { harness, Client, character, html, PASS, close, listen } from "./harness.js";
import {
  checkMembership,
  parseProfile,
  membershipResult,
  limitedText,
  verifyMembership,
  profileUrl,
} from "../src/armory.js";
import { tick } from "../src/worker.js";
import { deliverDiscord } from "../src/discord.js";
import { migrate } from "../src/migrate.js";
import { themes } from "../src/theme.js";
import { assertHighHallAssets } from "./highhall-assets.js";

let h: Awaited<ReturnType<typeof harness>>;
beforeEach(async () => {
  if (h) await h.reset();
  else h = await harness();
});
after(async () => { await h?.stop(); });

const client = () => new Client(h.cfg.origin);
async function staff(email = "admin@example.test") {
  const account = client();
  await account.login(email);
  return account;
}
async function applicant(name = "Alice Summit", email?: string) {
  const account = client();
  assert.equal((await account.signup(name, email)).status, 201);
  return { account, id: (await account.application()).application.id as string };
}
async function action(c: Client, id: string, verb: string, body = {}) {
  return c.request(`/api/admin/applications/${id}/${verb}`, body);
}
async function publishedRules(admin: Client) {
  const result = await admin.request("/api/admin/rules", { content: "New published rules. Be respectful." });
  assert.equal(result.status, 201);
}
async function approvedMember(admin: Client) {
  const member = await applicant("Manual Peak");
  assert.equal((await action(admin, member.id, "approve")).status, 200);
  return member;
}

const cases: { name: string; run: () => Promise<void> }[] = [];
function scenario(name: string, run: () => Promise<void>) { cases.push({ name, run }); }

scenario("migrations are idempotent; readiness requires the database", async () => {
  const admin = await staff();
  await migrate(h.pool);
  assert.equal((await admin.request("/api/health")).status, 200);
  assert.equal(
    (await h.pool.query("SELECT count(*) FROM rules")).rows[0].count,
    "1",
  );
});

scenario("signup is atomic, normalizes identity, ignores role escalation, and rotates the session", async () => {
  const alice = client();
  await alice.init();
  const oldCookie = alice.cookie;
  const r = await alice.signup("Alice Summit", " ALICE@EXAMPLE.TEST ", {
    role: "ADMIN",
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.role, "USER");
  assert.notEqual(oldCookie, alice.cookie);
  assert.match(r.headers.get("set-cookie")!, /HttpOnly/);
  assert.match(r.headers.get("set-cookie")!, /SameSite=Lax/);
  const a = await alice.application();
  assert.equal(a.application.status, "SUBMITTED");
  assert.equal(a.application.character_key, "alice summit");
  assert.equal(a.submissions.length, 1);
  assert.equal(a.events.length, 2);
  const {
    rows: [job],
  } = await h.pool.query(
    "SELECT * FROM discord_jobs WHERE submission_id=$1",
    [a.submissions[0].id],
  );
  assert.equal(job.status, "PENDING");
});

scenario("rejects missing/overlong motivation, rules acceptance and malformed names without partial accounts", async () => {
  for (const extra of [
    { motivation: "" },
    { motivation: "   " },
    { motivation: "x".repeat(301) },
    { acceptRules: false },
    { acceptRules: "true" },
    { characterName: "SurnameMissing" },
    { characterName: "Name <script>" },
    { password: "short" },
  ]) {
    const c = client();
    assert.equal(
      (await c.signup("Invalid Test", undefined, extra)).status,
      400,
    );
  }
  assert.equal(
    (
      await h.pool.query(
        "SELECT count(*) FROM users WHERE email='invalid.test@example.test'",
      )
    ).rows[0].count,
    "0",
  );
});

scenario("unique normalized email and character identities roll back conflicting registrations", async () => {
  await applicant("Alice Summit", "alice@example.test");
  assert.equal(
    (await client().signup("Other Summit", "alice@example.test")).status,
    409,
  );
  assert.equal(
    (await client().signup("ALICE   SUMMIT", "other@example.test")).status,
    409,
  );
  assert.equal(
    (
      await h.pool.query(
        "SELECT count(*) FROM users WHERE email='other@example.test'",
      )
    ).rows[0].count,
    "0",
  );
});

scenario("authentication, CSRF, origin checks, and private routes protect application data", async () => {
  const { account: alice, id } = await applicant();
  const mod = await staff("mod@example.test");
  const stranger = client();
  await stranger.init();
  assert.equal((await stranger.request("/api/application")).status, 401);
  assert.equal(
    (
      await stranger.request(
        "/api/auth/login",
        { email: "admin@example.test", password: PASS },
        { "X-CSRF-Token": "" },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await stranger.request(
        "/api/auth/login",
        { email: "admin@example.test", password: PASS },
        { Origin: "https://evil.example" },
      )
    ).status,
    403,
  );
  assert.equal(
    (await alice.request(`/api/admin/applications/${id}`)).status,
    403,
  );
  assert.equal((await alice.request("/api/application/" + id)).status, 404);
  assert.equal(
    (await alice.request("/api/admin/rules", { content: "bad" })).status,
    403,
  );
  assert.equal(
    (await mod.request("/api/admin/rules", { content: "bad" })).status,
    403,
  );
  assert.equal((await mod.request("/api/admin/users")).status, 403);
  assert.equal(
    (
      await mod.request(`/api/admin/users/${h.admin.id}/role`, {
        role: "USER",
      })
    ).status,
    403,
  );
});

scenario("immutable rules and submissions; stale acceptance is rejected atomically", async () => {
  const { account: alice } = await applicant();
  const admin = await staff();
  const old = (await alice.application()).submissions[0];
  assert.equal(
    (
      await admin.request("/api/admin/rules", {
        content: "New published rules. Be respectful.",
      })
    ).status,
    201,
  );
  assert.equal(
    (await alice.application()).submissions[0].rules_content,
    old.rules_content,
  );
  const c = client();
  assert.equal(
    (await c.signup("Stale Rules", undefined, { rulesId: old.rules_id }))
      .status,
    409,
  );
  assert.equal(
    (
      await h.pool.query(
        "SELECT count(*) FROM users WHERE email='stale.rules@example.test'",
      )
    ).rows[0].count,
    "0",
  );
  await assert.rejects(
    h.pool.query("UPDATE rules SET content=$1 WHERE id=$2", [
      "tampered",
      old.rules_id,
    ]),
    /immutable/,
  );
  await assert.rejects(
    h.pool.query("DELETE FROM submissions WHERE id=$1", [old.id]),
    /immutable/,
  );
});

scenario("submitted applications cannot be edited, joined directly, or reopened directly", async () => {
  const { account: alice, id } = await applicant();
  const admin = await staff();
  const rules = (await alice.request("/api/rules")).data;
  assert.equal(
    (
      await alice.request("/api/application", {
        characterName: "Alice Summit",
        motivation: "Edit",
        rulesId: rules.id,
        acceptRules: true,
      })
    ).status,
    409,
  );
  assert.equal((await action(admin, id, "join")).status, 409);
  assert.equal((await action(admin, id, "reopen")).status, 409);
});

scenario("rejection → reopening → revised resubmission preserves acceptance and history", async () => {
  const { account: alice, id } = await applicant();
  const mod = await staff("mod@example.test");
  await publishedRules(await staff());
  assert.equal(
    (
      await action(mod, id, "reject", {
        note: "Please clarify your motivation.",
      })
    ).status,
    200,
  );
  assert.equal((await action(mod, id, "reopen")).status, 200);
  const rules = (await alice.request("/api/rules")).data;
  assert.equal(
    (
      await alice.request("/api/application", {
        characterName: "Alice Summit",
        motivation: "I would like to help guild groups.",
        rulesId: rules.id,
        acceptRules: true,
      })
    ).status,
    200,
  );
  const a = await alice.application();
  assert.equal(a.submissions.length, 2);
  assert.notEqual(a.submissions[0].rules_id, a.submissions[1].rules_id);
  assert.equal(a.events.length, 5);
  assert.equal(
    a.submissions[0].motivation,
    "I would like to help guild groups.",
  );
  assert.equal(
    (
      await h.pool.query(
        "SELECT count(*) FROM discord_jobs j JOIN submissions s ON s.id=j.submission_id WHERE s.application_id=$1",
        [id],
      )
    ).rows[0].count,
    "2",
  );
});

scenario("staff approval → scheduled armory match joins without any browser request", async () => {
  const { account: alice, id } = await applicant();
  const mod = await staff("mod@example.test");
  const admin = await staff();
  assert.equal((await action(mod, id, "approve")).status, 200);
  assert.equal((await alice.application()).application.status, "APPROVED");
  await tick(h.pool, undefined, h.cfg.origin, h.verify);
  const a = await alice.application();
  assert.equal(a.application.status, "JOINED");
  assert.equal(a.application.joined_via, "ARMORY");
  assert.equal(a.events.at(-1).method, "ARMORY");
  assert.equal(a.application.next_check_at, null);
  assert.ok(
    !(await admin.request("/api/admin/applications")).data.applications.some(
      (a: any) => a.id === id,
    ),
  );
  assert.equal(
    (await alice.request("/api/application/check", {})).status,
    409,
  );
  assert.equal((await action(mod, id, "reopen")).status, 409);
});

scenario("new account can see only its own application; login and logout invalidate old sessions", async () => {
  const { id } = await applicant();
  const bob = client();
  assert.equal((await bob.signup("Bob Ridge")).status, 201);
  assert.notEqual((await bob.application()).application.id, id);
  const oldCookie = bob.cookie;
  await bob.request("/api/auth/logout", {});
  const stolen = client();
  stolen.cookie = oldCookie;
  assert.equal((await stolen.request("/api/application")).status, 401);
  await bob.login("bob.ridge@example.test");
  assert.equal(
    (await bob.application()).application.character_name,
    "Bob Ridge",
  );
  const previous = bob.cookie;
  await bob.login("bob.ridge@example.test");
  assert.notEqual(bob.cookie, previous);
  stolen.cookie = previous;
  assert.equal((await stolen.request("/api/application")).status, 401);
});

scenario("only admins can confirm reopened membership and preserve its history", async () => {
  const mod = await staff("mod@example.test");
  const admin = await staff();
  await h.pool.query("DELETE FROM auth_limits");
  const member = client();
  await member.signup("Reopened Peak");
  const before = await member.application();
  const id = before.application.id;
  await action(mod, id, "reject");
  await action(mod, id, "reopen");
  assert.equal((await action(mod, id, "join")).status, 403);
  const note = "Confirmed existing membership.";
  assert.equal((await action(admin, id, "join", {note})).status, 200);
  assert.equal((await action(admin, id, "join")).status, 409);
  const after = await member.application();
  assert.equal(after.application.status, "JOINED");
  assert.equal(after.application.joined_via, "MANUAL");
  assert.deepEqual(after.submissions, before.submissions);
  const event = after.events.at(-1);
  assert.deepEqual([event.from_status, event.to_status, event.method, event.note],
    ["REOPENED", "JOINED", "MANUAL", note]);
  assert.equal(after.events.length, before.events.length + 3);
  assert.ok(!(await admin.request("/api/admin/applications")).data.applications.some((a: any) => a.id === id));
});

scenario("resubmission and manual confirmation cannot both consume a reopening", async () => {
  const admin = await staff();
  const member = client();
  await member.signup("Racing Ridge");
  const id = (await member.application()).application.id;
  await action(admin, id, "reject");
  await action(admin, id, "reopen");
  const rules = (await member.request("/api/rules")).data;
  const results = await Promise.all([
    action(admin, id, "join"),
    member.request("/api/application", {characterName: "Racing Ridge", motivation: "Revision", rulesId: rules.id, acceptRules: true}),
  ]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
});

scenario("armory structured data rejects wrong identity, region, ruleset, and substring guilds", async () => {
  for (const [patch, expected] of [
    [{ name: "Someone" }, "CHARACTER_MISMATCH"],
    [{ region: "eu" }, "REGION_MISMATCH"],
    [{ ruleset: { slug: "pve" } }, "RULESET_MISMATCH"],
    [{ guild: { name: "Olympus Mytikas fans" } }, "GUILD_MISMATCH"],
    [{ guild: null }, "GUILD_MISMATCH"],
    [{ surname: undefined }, "MALFORMED_PROFILE"],
  ] as const) {
    h.profiles.set("manual-peak", {
      character: character("Manual Peak", patch),
    });
    assert.equal(await h.verify("Manual Peak"), expected);
  }
  assert.equal(
    membershipResult(
      parseProfile(
        html(
          character("Manual Peak", {
            guild: { name: " OLYMPUS   MYTIKAS " },
          }),
        ),
      ),
      "manual peak",
    ),
    "MATCH",
  );
  assert.throws(() =>
    parseProfile("<script>characterProfileInitialState = alert(1)</script>"),
  );
  assert.equal(
    profileUrl("Àlice Summit"),
    "https://worldofwarcraft.blizzard.com/en-us/forever/us/armory/character/%C3%A0lice-summit",
  );
});

scenario("HTTP failures, missing and malformed profiles, redirects, size limits and transport outages fail closed", async () => {
  for (const [status, expected] of [
    [404, "PROFILE_NOT_FOUND"],
    [403, "HTTP_403"],
    [503, "HTTP_503"],
    [302, "UNAVAILABLE"],
  ] as const) {
    h.profiles.set("manual-peak", { status });
    assert.equal(await h.verify("Manual Peak"), expected);
  }
  h.profiles.set("manual-peak", { raw: "<html>No profile</html>" });
  assert.equal(await h.verify("Manual Peak"), "MALFORMED_PROFILE");
  h.profiles.set("manual-peak", { raw: "x".repeat(2_000_001) });
  assert.equal(await h.verify("Manual Peak"), "RESPONSE_TOO_LARGE");
  await assert.rejects(
    limitedText(new Response("x".repeat(50)), 20),
    /RESPONSE_TOO_LARGE/,
  );
  assert.equal(
    await verifyMembership("Manual Peak", async () => {
      throw new Error("offline");
    }),
    "UNAVAILABLE",
  );
});

scenario("armory timeout aborts an actual slow fixture request", async () => {
  h.profiles.set("timeout-profile", { delay: 10500 });
  const started = Date.now();
  assert.equal(await h.verify("Timeout Profile"), "UNAVAILABLE");
  assert.ok(Date.now() - started < 12000);
});

scenario("failed membership check keeps approval; shared cooldown covers staff and owner", async () => {
  const admin = await staff();
  const { account: manual, id: mid } = await approvedMember(admin);
  h.profiles.set("manual-peak", { status: 503 });
  assert.equal(
    (await manual.request("/api/application/check", {})).status,
    200,
  );
  const a = await manual.application();
  assert.equal(a.application.status, "APPROVED");
  assert.equal(a.application.check_result, "HTTP_503");
  assert.ok(a.application.next_check_at);
  assert.equal((await action(admin, mid, "check")).status, 429);
  assert.equal(
    (await manual.request("/api/application/check", {})).status,
    429,
  );
});

scenario("manual joining wins over a slow armory check and history records one joined event", async () => {
  const { account: manual, id: mid } = await approvedMember(await staff());
  const mod = await staff("mod@example.test");
  await h.pool.query(
    "UPDATE applications SET last_check_at=now()-interval '2 minutes' WHERE id=$1",
    [mid],
  );
  let finish!: (s: string) => void, started!: () => void;
  const ready = new Promise<void>((r) => (started = r));
  const pending = checkMembership(h.pool, mid, async () => {
    started();
    return new Promise((r) => (finish = r));
  });
  await ready;
  assert.equal((await action(mod, mid, "check")).status, 429);
  assert.equal(
    (
      await action(mod, mid, "join", {
        note: "Invited and verified in game.",
      })
    ).status,
    200,
  );
  finish("MATCH");
  await pending;
  const a = await manual.application();
  assert.equal(a.application.status, "JOINED");
  assert.equal(a.application.joined_via, "MANUAL");
  assert.equal(
    a.events.filter((e: any) => e.to_status === "JOINED").length,
    1,
  );
});

scenario("concurrent conflicting staff transitions cannot both commit", async () => {
  const mod = await staff("mod@example.test");
  const admin = await staff();
  const b = client();
  await b.signup("Concurrent Summit");
  const bid = (await b.application()).application.id;
  const responses = await Promise.all([
    action(admin, bid, "approve"),
    action(mod, bid, "approve"),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    (await b.application()).events.filter(
      (e: any) => e.to_status === "APPROVED",
    ).length,
    1,
  );
});

scenario("last-admin protection and current database roles apply to existing sessions", async () => {
  const mod = await staff("mod@example.test");
  const admin = await staff();
  assert.equal(
    (
      await admin.request(`/api/admin/users/${h.admin.id}/role`, {
        role: "USER",
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await admin.request(`/api/admin/users/${h.moderator.id}/role`, {
        role: "USER",
      })
    ).status,
    200,
  );
  assert.equal((await mod.request("/api/admin/applications")).status, 403);
  assert.equal(
    (
      await admin.request(`/api/admin/users/${h.moderator.id}/role`, {
        role: "MODERATOR",
      })
    ).status,
    200,
  );
  assert.equal((await mod.request("/api/admin/applications")).status, 200);
});

scenario("concurrent admin demotions leave exactly one administrator", async () => {
  const mod = await staff("mod@example.test");
  const admin = await staff();
  await admin.request(`/api/admin/users/${h.moderator.id}/role`, {
    role: "ADMIN",
  });
  const results = await Promise.all([
    admin.request(`/api/admin/users/${h.admin.id}/role`, { role: "USER" }),
    mod.request(`/api/admin/users/${h.moderator.id}/role`, { role: "USER" }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    (await h.pool.query("SELECT count(*) FROM users WHERE role='ADMIN'"))
      .rows[0].count,
    "1",
  );
  const remaining = results[0].status === 200 ? mod : admin;
  await remaining.request(`/api/admin/users/${h.admin.id}/role`, {
    role: "ADMIN",
  });
  await admin.request(`/api/admin/users/${h.moderator.id}/role`, {
    role: "MODERATOR",
  });
});

scenario("Discord outage never rolls back signup; retries back off and payload excludes private fields", async () => {
  h.discord.status = 503;
  const c = client();
  assert.equal(
    (
      await c.signup("Discord Outage", "private@example.test", {
        motivation: "secret motivation",
      })
    ).status,
    201,
  );
  assert.equal(
    await deliverDiscord(h.pool, h.cfg.discordWebhook, h.cfg.origin),
    true,
  );
  const job = (
    await h.pool.query(
      "SELECT * FROM discord_jobs WHERE attempts>0 ORDER BY created_at LIMIT 1",
    )
  ).rows[0];
  assert.equal(job.status, "PENDING");
  assert.equal(job.last_error, "HTTP_503");
  assert.ok(new Date(job.available_at).getTime() > Date.now());
  const payload = h.discord.messages[0];
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  assert.ok(payload.content.includes("/admin.html#"));
  assert.ok(!payload.content.includes("@example.test"));
  assert.ok(!payload.content.includes("motivation"));
  h.discord.status = 204;
  await h.pool.query(
    "UPDATE discord_jobs SET available_at=now()-interval '1 hour' WHERE id=$1",
    [job.id],
  );
  await deliverDiscord(h.pool, h.cfg.discordWebhook, h.cfg.origin);
  assert.equal(
    (
      await h.pool.query("SELECT status FROM discord_jobs WHERE id=$1", [
        job.id,
      ])
    ).rows[0].status,
    "DELIVERED",
  );
});

scenario("Discord respects 429 retry timing globally, bounds attempts, and disables jobs without configuration", async () => {
  const admin = await staff();
  await applicant("Waiting Rider");
  h.discord.status = 429;
  h.discord.retryAfter = 120;
  await deliverDiscord(h.pool, h.cfg.discordWebhook, h.cfg.origin);
  assert.equal(
    await deliverDiscord(h.pool, h.cfg.discordWebhook, h.cfg.origin),
    false,
  );
  const job = (
    await h.pool.query(
      "SELECT * FROM discord_jobs WHERE last_error='HTTP_429'",
    )
  ).rows[0];
  assert.ok(new Date(job.available_at).getTime() > Date.now() + 110000);
  const fresh = client();
  await fresh.signup("Rate Limited");
  assert.equal(
    await deliverDiscord(h.pool, h.cfg.discordWebhook, h.cfg.origin),
    false,
  );
  await h.pool.query("UPDATE discord_delivery_state SET not_before=now()");
  await h.pool.query(
    "UPDATE discord_jobs SET attempts=7,available_at=now()-interval '1 hour' WHERE id=$1",
    [job.id],
  );
  h.discord.status = 503;
  await deliverDiscord(h.pool, h.cfg.discordWebhook, h.cfg.origin);
  assert.equal(
    (
      await h.pool.query("SELECT status FROM discord_jobs WHERE id=$1", [
        job.id,
      ])
    ).rows[0].status,
    "FAILED",
  );
  const original = h.cfg.discordWebhook;
  h.cfg.discordWebhook = undefined;
  try {
    const c = client();
    await c.signup("No Notifications");
    const a = await c.application();
    assert.equal(
      (
        await h.pool.query(
          "SELECT status FROM discord_jobs WHERE submission_id=$1",
          [a.submissions[0].id],
        )
      ).rows[0].status,
      "DISABLED",
    );
    assert.equal(
      (await admin.request("/api/admin/applications")).data
        .notificationsEnabled,
      false,
    );
  } finally {
    h.cfg.discordWebhook = original;
  }
});

scenario("auth attempts are rate limited and stored in PostgreSQL", async () => {
  await h.pool.query("DELETE FROM auth_limits");
  const c = client();
  await c.init();
  for (let i = 0; i < 12; i++)
    assert.equal(
      (
        await c.request("/api/auth/login", {
          email: "missing@example.test",
          password: PASS,
        })
      ).status,
      401,
    );
  const result = await c.request("/api/auth/login", {
    email: "missing@example.test",
    password: PASS,
  });
  assert.equal(result.status, 429);
  assert.equal(result.headers.get("retry-after"), "900");
});

scenario("database and application restart preserve login sessions, rules, applications and history", async () => {
  const admin = await staff();
  const { account: alice, id } = await applicant();
  await publishedRules(admin);
  assert.equal((await action(admin, id, "reject")).status, 200);
  assert.equal((await action(admin, id, "reopen")).status, 200);
  const rules = (await alice.request("/api/rules")).data;
  assert.equal((await alice.request("/api/application", { characterName: "Alice Summit",
    motivation: "Revised motivation", rulesId: rules.id, acceptRules: true })).status, 200);
  assert.equal((await action(admin, id, "approve")).status, 200);
  await tick(h.pool, undefined, h.cfg.origin, h.verify);
  const before = await alice.application();
  await h.restart();
  const after = await alice.application();
  assert.deepEqual(after, before);
  assert.equal((await admin.request("/api/auth/me")).data.user.role, "ADMIN");
  assert.equal((await admin.request("/api/rules")).data.id, 2);
});

scenario("only admins choose the site design; every page receives it and falls back to the current UI", async () => {
  const admin = await staff(), mod = await staff("mod@example.test"), { account: alice } = await applicant();
  const stylesheet = () => fetch(h.cfg.origin + "/theme.css");
  let css = await stylesheet();
  assert.equal(css.status, 200);
  assert.match(css.headers.get("content-type")!, /^text\/css/);
  assert.equal(css.headers.get("cache-control"), "private, no-cache");
  assert.equal(await css.text(), "", "The current UI needs no extra stylesheet");
  assert.equal((await admin.request("/api/admin/theme")).data.theme, "classic");
  for (const account of [alice, mod]) {
    assert.equal((await account.request("/api/admin/theme")).status, 403);
    assert.equal((await account.request("/api/admin/theme", { theme: "night" })).status, 403);
  }
  assert.equal((await client().request("/api/admin/theme")).status, 401);
  for (const theme of ["neon", "", 3, null, ["night"]])
    assert.equal((await admin.request("/api/admin/theme", { theme })).status, 400);
  assert.equal((await admin.request("/api/admin/theme", { theme: "night" }, { "X-CSRF-Token": "0".repeat(64) })).status, 403);
  assert.equal((await h.pool.query("SELECT count(*) FROM site_theme_events")).rows[0].count, "0");
  for (const [theme, marker] of [["marble", "--bg: #f5f1e9"], ["night", "--bg: #0a101d"], ["warcamp", "--bg: #17100e"]] as const) {
    const saved = await admin.request("/api/admin/theme", { theme });
    assert.deepEqual([saved.status, saved.data], [200, { theme }]);
    assert.equal((await admin.request("/api/admin/theme")).data.theme, theme);
    css = await stylesheet();
    const text = await css.text();
    assert.ok(text.includes("Shared layer for the alternative designs") && text.includes(marker), theme);
    const etag = css.headers.get("etag")!;
    // A browser revalidating its cached copy (fetch() itself would add Cache-Control: no-cache).
    const revalidated = await fetch(h.cfg.origin + "/theme.css", { headers: { "If-None-Match": etag, "Cache-Control": "max-age=0" } });
    assert.equal(revalidated.status, 304);
  }
  assert.equal((await admin.request("/api/admin/theme", { theme: "classic" })).status, 200);
  assert.equal(await (await stylesheet()).text(), "");
  const history = await h.pool.query("SELECT theme, actor_id FROM site_theme_events ORDER BY id");
  assert.deepEqual(history.rows.map(r => r.theme), ["marble", "night", "warcamp", "classic"]);
  assert.ok(history.rows.every(r => r.actor_id === h.admin.id));
  await h.pool.query("INSERT INTO site_theme_events(theme,actor_id) VALUES ('night',$1)", [h.admin.id]);
  await h.pool.query("ALTER TABLE site_theme_events RENAME TO site_theme_events_unavailable");
  try {
    css = await stylesheet();
    assert.deepEqual([css.status, await css.text()], [200, ""], "A failed lookup keeps the current UI");
  } finally {
    await h.pool.query("ALTER TABLE site_theme_events_unavailable RENAME TO site_theme_events");
  }
});

scenario("High Hall artwork is local, complete and within size budgets", assertHighHallAssets);

scenario("all five designs switch, revalidate and persist with append-only history", async () => {
  const admin = await staff(), path = "/api/admin/theme";
  const designs = ["classic", "marble", "night", "warcamp", "highhall"];
  assert.deepEqual(themes, designs);
  const base = await readFile("public/themes/base.css", "utf8");
  const expected = new Map<string, string>();
  for (const design of designs)
    expected.set(design, design === "classic" ? "" : base + "\n" + await readFile(`public/themes/${design}.css`, "utf8"));
  const events: { theme: string; actor_id: string }[] = [];
  const save = async (theme: string) => {
    const saved = await admin.request(path, { theme });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.data, { theme });
    assert.deepEqual((await admin.request(path)).data, { theme });
    events.push({ theme, actor_id: h.admin.id });
  };
  const stylesheet = (etag?: string) => fetch(h.cfg.origin + "/theme.css", {
    headers: etag ? { "If-None-Match": etag, "Cache-Control": "max-age=0" } : {},
  });
  for (const from of designs) {
    for (const to of designs) {
      await save(from);
      const current = await stylesheet();
      assert.equal(await current.text(), expected.get(from));
      const tag = current.headers.get("etag");
      assert.ok(tag);
      await save(to);
      const next = await stylesheet(tag);
      assert.equal(next.status, from === to ? 304 : 200, `${from} to ${to}`);
      assert.equal(next.headers.get("set-cookie"), null);
      assert.equal(next.headers.get("cache-control"), "private, no-cache");
      if (from !== to) {
        assert.notEqual(next.headers.get("etag"), tag);
        assert.equal(await next.text(), expected.get(to));
      }
    }
  }
  await h.restart();
  assert.deepEqual((await admin.request(path)).data, { theme: "highhall" });
  assert.equal(await (await stylesheet()).text(), expected.get("highhall"));
  assert.deepEqual((await h.pool.query("SELECT theme,actor_id FROM site_theme_events ORDER BY id")).rows, events);

  // Simulate a missing CSS file without renaming a file in a shared checkout.
  await h.pool.query(`ALTER TABLE site_theme_events RENAME TO saved_theme_events;
    CREATE VIEW site_theme_events AS SELECT id, 'missing-theme-file'::text AS theme FROM saved_theme_events`);
  try {
    const fallback = await stylesheet();
    assert.equal(fallback.status, 200);
    assert.equal(fallback.headers.get("cache-control"), "private, no-cache");
    assert.equal(await fallback.text(), "");
  } finally {
    await h.pool.query("DROP VIEW site_theme_events; ALTER TABLE saved_theme_events RENAME TO site_theme_events");
  }
});

scenario("High Hall refuses invalid, unauthorized and concurrently demoted selections", async () => {
  const admin = await staff(), mod = await staff("mod@example.test"), visitor = client();
  const { account } = await applicant();
  const path = "/api/admin/theme", choice = { theme: "highhall" };
  await visitor.init();
  assert.equal((await visitor.request(path, choice)).status, 401);
  for (const other of [mod, account]) assert.equal((await other.request(path, choice)).status, 403);
  for (const theme of ["highhal", "HighHall", " highhall", "highhall ", ["highhall"]])
    assert.equal((await admin.request(path, { theme })).status, 400);
  assert.equal((await admin.request(path, choice, { Origin: "https://example.invalid" })).status, 403);
  assert.equal((await admin.request(path, choice, { "X-CSRF-Token": "" })).status, 403);

  // Hold the demotion open through the session read, then let the transactional
  // role check observe it before any theme event can be appended.
  const connection = await h.pool.connect();
  try {
    await connection.query("BEGIN");
    await connection.query("UPDATE users SET role='MODERATOR' WHERE id=$1", [h.admin.id]);
    const pending = admin.request(path, choice);
    let waiting = false;
    for (let i = 0; i < 500 && !waiting; i++) {
      waiting = !!(await h.pool.query(
        "SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE 'SELECT role FROM users%FOR SHARE'",
      )).rowCount;
      if (!waiting) await delay(10);
    }
    assert.ok(waiting, "Theme selection rechecks the administrator inside the transaction");
    await connection.query("COMMIT");
    assert.equal((await pending).status, 403);
  } finally { connection.release(true); }
  assert.equal((await h.pool.query("SELECT theme FROM site_theme_events")).rowCount, 0);
});

const transitionPath = "/api/admin/guild-transition";
const grace = { showLegacy: true, allowLegacy: true, revision: "0" };

scenario("only admins change the independent grace settings, with immutable history and stale-save protection", async () => {
  const admin = await staff(), mod = await staff("mod@example.test");
  const { account } = await applicant();
  const read = () => admin.request(transitionPath);
  const first = await read();
  assert.equal(first.status, 200);
  assert.deepEqual(first.data, { ...grace, updatedAt: null });
  assert.equal(first.headers.get("cache-control"), "no-store");
  const change = { ...grace, showLegacy: false };
  assert.equal((await client().request(transitionPath)).status, 401);
  for (const unauthorized of [mod, account]) {
    assert.equal((await unauthorized.request(transitionPath)).status, 403);
    assert.equal((await unauthorized.request(transitionPath, change)).status, 403);
  }
  assert.equal((await admin.request(transitionPath, change, { "X-CSRF-Token": "a".repeat(64) })).status, 403);
  assert.equal((await admin.request(transitionPath, change, { Origin: "https://example.invalid" })).status, 403);
  for (const bad of [{}, { ...change, revision: 0 }, { ...change, revision: "01" },
    { ...change, allowLegacy: "true" }, { ...change, showLegacy: 0 }, { ...change, actorId: h.admin.id }])
    assert.equal((await admin.request(transitionPath, bad)).status, 400);
  const noChange = await admin.request(transitionPath, grace);
  assert.deepEqual(noChange.data, first.data);
  const simultaneous = await Promise.all([admin.request(transitionPath, change), admin.request(transitionPath, change)]);
  assert.deepEqual(simultaneous.map(r => r.status).sort(), [200, 409]);
  const saved = simultaneous.find(r => r.status === 200)!.data;
  assert.ok(Number.isFinite(Date.parse(saved.updatedAt)));
  assert.deepEqual(saved, { ...change, revision: "1", updatedAt: saved.updatedAt });
  assert.deepEqual((await read()).data, saved);
  assert.equal((await admin.request(transitionPath, { ...grace, allowLegacy: false })).status, 409);
  await h.restart();
  assert.deepEqual((await read()).data, saved);
  const restored = await admin.request(transitionPath, { ...grace, revision: saved.revision });
  assert.equal(restored.data.revision, "2");
  assert.equal(restored.data.showLegacy, true);
  assert.deepEqual((await h.pool.query("SELECT show_legacy, allow_legacy, actor_id FROM guild_transition_events ORDER BY id")).rows, [
    { show_legacy: false, allow_legacy: true, actor_id: h.admin.id },
    { show_legacy: true, allow_legacy: true, actor_id: h.admin.id },
  ]);
});

scenario("ending the grace period while an Armory check is in flight preserves accounts and respects Mytikas membership", async () => {
  const admin = await staff();
  const { account: first, id: firstId } = await applicant("Legacy Pilot");
  assert.equal((await action(admin, firstId, "approve")).status, 200);
  const hidden = await admin.request(transitionPath, { ...grace, showLegacy: false });
  assert.equal((await first.request("/api/application/check", {})).data.application.status, "JOINED");
  const { account: second, id: secondId } = await applicant("Second Pilot");
  assert.equal((await action(admin, secondId, "approve")).status, 200);
  const result = await checkMembership(h.pool, secondId, async name => {
    const verdict = await h.verify(name);
    const stop = await admin.request(transitionPath, { ...grace, revision: hidden.data.revision, allowLegacy: false });
    assert.equal(stop.status, 200);
    return verdict;
  });
  assert.equal(result, "GUILD_MISMATCH");
  assert.equal((await second.application()).application.status, "APPROVED");
  assert.equal((await first.application()).application.status, "JOINED");
  await h.pool.query("UPDATE applications SET last_check_at=NULL, next_check_at=now() WHERE id=$1", [secondId]);
  await tick(h.pool, h.cfg.discordWebhook, h.cfg.origin, h.verify);
  assert.equal((await second.application()).application.check_result, "GUILD_MISMATCH");
  h.profiles.set("second-pilot", { character: character("Second Pilot", { guild: { name: " MYTIKAS " } }) });
  await h.pool.query("UPDATE applications SET last_check_at=NULL WHERE id=$1", [secondId]);
  const verified = await action(admin, secondId, "check");
  assert.equal(verified.data.application.status, "JOINED");
  assert.equal(verified.data.application.check_result, "MATCH");
  assert.equal(membershipResult(character("Second Pilot", { guild: { name: "Mytikas Fans" } }), "Second Pilot"), "GUILD_MISMATCH");
  assert.equal(membershipResult(character("Second Pilot", { guild: { name: "Mytikas" } }), "Second Pilot"), "MATCH");
});

scenario("blacklist scans follow membership eligibility independently of public visibility", async () => {
  const admin = await staff();
  await h.pool.query(`INSERT INTO blacklist_reports
    (message_id,guild_id,channel_id,reporter_id,reported_at,character_name,character_key,reason)
    VALUES ('1','2','3','4',now(),'Legacy Scout','legacy scout','Fixture')`);
  const scan = async () => {
    await h.pool.query("UPDATE blacklist_checks SET scan_day=current_date-2");
    await scanTick(h.pool, h.verify);
    return (await h.pool.query("SELECT result, present FROM blacklist_checks")).rows;
  };
  const visible = await admin.request(transitionPath, { ...grace, allowLegacy: false });
  assert.deepEqual(await scan(), [{ result: "GUILD_MISMATCH", present: false }]);
  assert.equal((await h.pool.query("SELECT id FROM blacklist_warnings")).rowCount, 0);
  const allow = await admin.request(transitionPath, { ...grace, showLegacy: false, revision: visible.data.revision });
  assert.equal(allow.status, 200);
  assert.deepEqual(await scan(), [{ result: "MATCH", present: true }]);
  assert.equal((await h.pool.query("SELECT id FROM blacklist_warnings")).rowCount, 1);
  await admin.request(transitionPath, { ...grace, allowLegacy: false, revision: allow.data.revision });
  h.profiles.set("legacy-scout", { character: character("Legacy Scout", { guild: { name: "Mytikas" } }) });
  assert.deepEqual(await scan(), [{ result: "MATCH", present: true }]);
  assert.equal((await h.pool.query("SELECT id FROM blacklist_warnings")).rowCount, 1);
});

scenario("an in-flight directory refresh cannot leak a now-hidden legacy roster", async () => {
  const admin = await staff();
  const queries: boolean[] = [];
  const injected = createApp(h.pool, h.cfg, h.verify, async (_requested, showLegacy = true) => {
    queries.push(showLegacy);
    if (showLegacy)
      assert.equal((await admin.request(transitionPath, { ...grace, showLegacy: false })).status, 200);
    return {
      fighters: [], total: showLegacy ? 1 : 0, page: 1, pageCount: 1,
      stale: false, partial: false, showLegacy, updatedAt: new Date().toISOString(),
    };
  });
  const server = createServer(injected);
  const url = "http://127.0.0.1:" + await listen(server) + "/api/fighters";
  try {
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal((await response.json()).total, 0);
    assert.deepEqual(queries, [true, false]);
    assert.equal((await (await fetch(url)).json()).showLegacy, false);
    await h.pool.query("ALTER TABLE guild_transition_events RENAME TO transition_unavailable");
    try {
      assert.equal((await (await fetch(url)).json()).showLegacy, false);
    } finally {
      await h.pool.query("ALTER TABLE transition_unavailable RENAME TO guild_transition_events");
    }
    assert.deepEqual(queries, [true, false, false, false]);
  } finally {
    await close(server);
  }
});

const fallbackSeed = process.env.P18_CASE_SEED;
const ordered = fallbackSeed === undefined ? cases : seededOrder(cases, Number(fallbackSeed));
for (const { name, run } of ordered) test(name, run);
