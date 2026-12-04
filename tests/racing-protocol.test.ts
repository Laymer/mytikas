import assert from "node:assert/strict";
import { once } from "node:events";
import test, { type TestContext } from "node:test";
import WebSocket, { type RawData } from "ws";
import type { Snapshot } from "../racing/types.js";
import { Client, harness } from "./harness.js";

// Q6 rules 7 and 8 in docs/RACING.md. The server, PostgreSQL, account and sockets
// belong to this test. Each example uses an ordinary joined rider session.
async function joinedRider(t: TestContext) {
  const h = await harness();
  const sockets: WebSocket[] = [];
  t.after(async () => {
    for (const ws of sockets) ws.terminate();
    await h.stop();
  });
  const client = new Client(h.cfg.origin);
  await client.signup("Harbor Rider");
  const joined = await h.pool.query(
    "UPDATE applications SET status='JOINED' WHERE character_name=$1 RETURNING user_id", ["Harbor Rider"],
  );
  assert.equal(joined.rowCount, 1);
  async function ticket(): Promise<string> {
    const response = await client.request("/api/racing/ticket", {});
    assert.equal(response.status, 200);
    assert.equal(typeof response.data.ticket, "string");
    return response.data.ticket;
  }
  function connect(value: string) {
    const url = new URL("/api/racing/socket", h.cfg.origin);
    url.protocol = "ws:";
    url.searchParams.set("ticket", value);
    const socket = new WebSocket(url, {headers: {Cookie: client.cookie, Origin: h.cfg.origin}});
    sockets.push(socket);
    return socket;
  }
  return { client, connect, ticket, id: joined.rows[0].user_id as string };
}

function event(socket: WebSocket, name: string) {
  return once(socket, name, {signal: AbortSignal.timeout(5000)});
}

test("a replacement ticket supersedes the old one and expires at exactly 15 seconds", async t => {
  const rider = await joinedRider(t);
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const old = await rider.ticket();
  const current = await rider.ticket();
  assert.notEqual(current, old);
  await assert.rejects(event(rider.connect(old), "open"), {code: "ECONNRESET"});
  now += 14999;
  const connected = rider.connect(current);
  await event(connected, "open");
  const closed = event(connected, "close");
  connected.close();
  await closed;
  await assert.rejects(event(rider.connect(current), "open"), {code: "ECONNRESET"});
  const expired = await rider.ticket();
  now += 15000;
  await assert.rejects(event(rider.connect(expired), "open"), {code: "ECONNRESET"});
});

test("seated controls advance only on a valid new sequence and malformed text closes with 1007", async t => {
  const rider = await joinedRider(t);
  assert.equal((await rider.client.request("/api/racing/create", {})).status, 200);
  const ws = rider.connect(await rider.ticket());
  await event(ws, "open");
  async function observedSequence() {
    // An echoed ping follows all previous input frames on this connection.
    const pong = event(ws, "pong");
    ws.ping();
    await pong;
    const [frame] = await event(ws, "message") as [RawData, boolean];
    const room: Snapshot = JSON.parse(frame.toString());
    const seat = room.riders.find(p => p.id === rider.id);
    assert.ok(seat?.connected);
    return seat.seq;
  }
  const input = {seq: 4, steer: 0, throttle: 1, brake: 0};
  ws.send(JSON.stringify(input));
  assert.equal(await observedSequence(), 4);
  for (const change of [{seq: 3}, {seq: 5, steer: 2}, {seq: 6, throttle: 2}, {seq: 7, brake: -1}]) {
    ws.send(JSON.stringify({...input, ...change}));
    assert.equal(await observedSequence(), 4);
  }
  ws.send(Buffer.from(JSON.stringify({...input, seq: 8})));
  assert.equal(await observedSequence(), 4);
  ws.send(JSON.stringify({...input, seq: 9}));
  assert.equal(await observedSequence(), 9);
  const closed = event(ws, "close");
  ws.send("{");
  const [code] = await closed;
  assert.equal(code, 1007);
});
