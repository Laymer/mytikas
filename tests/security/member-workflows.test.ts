import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createApp } from '../../src/app.js';
import type { FightersPage } from '../../src/fighters.js';
import test from 'node:test';
import Zip from 'adm-zip';
import { Client, close, harness, listen, PASS } from '../harness.js';

const Socket: new (address: string, options: {headers: Record<string, string>}) => EventEmitter & {terminate(): void} =
  createRequire(import.meta.url)('ws');

async function accounts(h: Awaited<ReturnType<typeof harness>>) {
  const admin = new Client(h.cfg.origin);
  await admin.login();
  const members: {client: Client; name: string; id: string; application: string}[] = [];
  for (const [name, role] of [['Cove Pilot', 'USER'], ['Lake Captain', 'MODERATOR'], ['River Pilot', 'ADMIN']] as const) {
    const client = new Client(h.cfg.origin);
    const signup = await client.signup(name);
    assert.equal(signup.status, 201);
    const id = signup.data.user.id as string;
    if (role !== 'USER') assert.equal((await admin.request('/api/admin/users/' + id + '/role', {role})).status, 200);
    assert.equal((await client.init()).data.user.role, role);
    members.push({client, name, id, application: (await client.application()).application.id});
  }
  return {members, admin};
}

test('joined user, moderator and administrator can sail together through their own sessions', async t => {
  const h = await harness();
  const sockets: InstanceType<typeof Socket>[] = [];
  t.after(async () => { for (const socket of sockets) socket.terminate(); await h.stop(); });
  const {members, admin} = await accounts(h);
  for (const rider of members) {
    const isMember = await rider.client.request('/api/racing');
    assert.equal(isMember.status, 403);
    for (const step of ['approve', 'join']) {
      assert.equal((await admin.request('/api/admin/applications/' + rider.application + '/' + step, {})).status, 200);
    }
    const lobby = await rider.client.request('/api/racing');
    assert.equal(lobby.status, 200);
    assert.equal(lobby.data.me.id, rider.id);
    assert.equal(lobby.data.me.name, rider.name);
    const headers = {Cookie: rider.client.cookie};
    const game = await fetch(h.cfg.origin + '/api/racing/play', {headers});
    assert.equal(game.status, 200);
    assert.equal(await game.text(), await readFile('racing/game.html', 'utf8'));
    const asset = await fetch(h.cfg.origin + '/api/racing/assets/game.js', {headers});
    assert.equal(asset.status, 200);
    assert.equal(await asset.text(), await readFile('racing/assets/game.js', 'utf8'));
    const ticket = await rider.client.request('/api/racing/ticket', {});
    assert.equal(ticket.status, 200);
    const target = new URL('/api/racing/socket', h.cfg.origin.replace('http:', 'ws:'));
    target.searchParams.set('ticket', ticket.data.ticket);
    const socket = new Socket(target.toString(), {headers: {...headers, Origin: h.cfg.origin}});
    sockets.push(socket);
    await once(socket, 'open', {signal: AbortSignal.timeout(5000)});
  }
  const [pilot, captain, guest] = members;
  assert.ok(pilot && captain && guest);
  assert.equal((await captain.client.request('/api/racing/create', {})).status, 200);
  const created = (await captain.client.request('/api/racing')).data;
  assert.equal(created.rooms.length, 1);
  assert.equal(created.rooms[0].host, captain.name);
  const room = created.room as string;
  for (const rider of [pilot, guest]) assert.equal((await rider.client.request('/api/racing/join', {room})).status, 200);
  assert.equal((await guest.client.request('/api/racing/leave', {})).status, 200);
  const departed = (await guest.client.request('/api/racing')).data;
  assert.equal(departed.room, undefined);
  assert.equal(departed.rooms[0].count, 2);
  assert.equal((await guest.client.request('/api/racing/join', {room})).status, 200);
  for (const rider of members) assert.equal((await rider.client.request('/api/racing/ready', {ready: true})).status, 200);
  const assembled = (await captain.client.request('/api/racing')).data;
  assert.equal(assembled.rooms[0].count, 3);
  assert.equal(assembled.rooms[0].ready, 3);
  assert.equal((await captain.client.request('/api/racing/start', {})).status, 200);
  for (const rider of members) {
    const underway = (await rider.client.request('/api/racing')).data;
    assert.equal(underway.room, room);
    assert.deepEqual(underway.rooms, []);
  }
});

test('each signed-in account reads its own Discord identity and the published release before and after joining', async t => {
  const h = await harness();
  t.after(() => h.stop());
  const {members, admin} = await accounts(h);
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    const target = new URL(url instanceof Request ? url.url : url);
    if (target.origin === h.cfg.origin) return realFetch(url, init);
    assert.equal(target.origin, 'https://discord.com');
    return Response.json({});
  });
  const zip = new Zip();
  zip.addFile('Mytikas-fixture/Readme.txt', Buffer.from('local addon fixture'));
  const archive = zip.toBuffer(), hash = createHash('sha256').update(archive).digest('hex');
  await h.pool.query('INSERT INTO addon_releases(version,published_at,notes,sha256,archive) VALUES($1,now(),$2,$3,$4)',
    ['1.2.3', 'Fixture release', hash, archive]);
  let ordinal = 0;
  for (const rider of members) {
    const chatId = String(900000000000000000n + BigInt(++ordinal));
    await h.pool.query('INSERT INTO discord_links(user_id,discord_id,username) VALUES($1,$2,$3)', [rider.id, chatId, rider.name]);
    for (const joined of [false, true]) {
      if (joined) {
        for (const step of ['approve','join']) {
          assert.equal((await admin.request('/api/admin/applications/' + rider.application + '/' + step, {})).status, 200);
        }
      }
      const social = await rider.client.request('/api/discord');
      assert.equal(social.status, 200);
      assert.deepEqual(social.data.link, {username: rider.name, discord_id: chatId});
      const listing = await rider.client.request('/api/addon');
      assert.equal(listing.status, 200);
      assert.equal(listing.data.length, 1);
      assert.equal(listing.data[0].sha256, hash);
      assert.equal(listing.data[0].version, '1.2.3');
      const download = await fetch(h.cfg.origin + '/api/addon/1.2.3', {headers: {Cookie: rider.client.cookie}});
      assert.equal(download.status, 200);
      assert.deepEqual(Buffer.from(await download.arrayBuffer()), archive);
    }
  }
  assert.equal((await h.pool.query('SELECT count(*)::int AS n FROM discord_links')).rows[0].n, 3);
  assert.equal((await h.pool.query('SELECT count(*)::int AS n FROM addon_releases')).rows[0].n, 1);
});

test('the public landing page, rules and service information are visible throughout account activation and membership', async t => {
  const h = await harness();
  t.after(() => h.stop());
  const {members, admin} = await accounts(h);
  const anonymous = new Client(h.cfg.origin), pending = new Client(h.cfg.origin), separate = new Client(h.cfg.origin);
  const published = await admin.request('/api/admin/rules', {content: 'Read the guild rules before registering.'});
  assert.equal(published.status, 201);
  await pending.init();
  assert.equal((await pending.request('/api/auth/register', {
    email: 'waiting@example.test', password: PASS, characterName: 'Waiting Pilot',
    motivation: 'Local fixture', acceptRules: true, rulesId: published.data.id,
  })).status, 201);
  assert.equal((await h.pool.query("SELECT status FROM applications WHERE character_name='Waiting Pilot'")).rows[0].status, 'PENDING_EMAIL');
  assert.equal((await separate.signup('Another Candidate')).status, 201);
  const page: FightersPage = {
    fighters: [{name: 'Friendly Pilot', class: 'Mage', level: 50, armoryUrl: 'https://example.invalid/friendly-pilot'}],
    total: 1, page: 1, pageCount: 1, updatedAt: '2026-01-01T00:00:00.000Z', stale: false,
    showLegacy: true, partial: false,
  };
  let directoryReads = 0;
  const app = createApp(h.pool, h.cfg, h.verify, async input => {
    assert.equal(input, '1');
    directoryReads++;
    return page;
  });
  const server = createServer(app);
  const origin = 'http://127.0.0.1:' + await listen(server);
  t.after(() => close(server));
  const landing = await readFile('public/index.html', 'utf8');
  async function visit(client: Client) {
    const headers = {Cookie: client.cookie};
    const home = await fetch(origin + '/', {headers});
    assert.equal(home.status, 200);
    assert.equal(await home.text(), landing);
    for (const [path, content] of [
      ['/api/runtime', {mode: 'normal', publicSiteOrigin: h.cfg.origin}],
      ['/api/live', {live: true}], ['/api/health', {ready: true}], ['/api/availability', {ready: true}],
      ['/api/fighters?page=1', page],
    ] as const) {
      const response = await fetch(origin + path, {headers});
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), content);
    }
    const rules = await fetch(origin + '/api/rules', {headers});
    assert.equal(rules.status, 200);
    const current = await rules.json();
    assert.equal(current.content, published.data.content);
    assert.equal(current.id, published.data.id);
  }
  for (const client of [anonymous, pending, separate, ...members.map(rider => rider.client)]) await visit(client);
  for (const rider of members) {
    for (const step of ['approve', 'join']) {
      assert.equal((await admin.request('/api/admin/applications/' + rider.application + '/' + step, {})).status, 200);
    }
    await visit(rider.client);
  }
  assert.equal(directoryReads, 9);
});
