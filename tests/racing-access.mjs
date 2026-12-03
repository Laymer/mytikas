import assert from "node:assert/strict";
import { once } from "node:events";
import WebSocket from "ws";
import { harness, Client } from "./harness.ts";
const h = await harness(),
  c = new Client(h.cfg.origin),
  origin = h.cfg.origin,
  base = "/api/racing";
const join = async () =>
  h.pool.query(
    "UPDATE applications SET status='JOINED' WHERE character_name='Harbor Pilot'",
  );
const connect = (ticket, cookie = c.cookie, source = origin) =>
  new WebSocket(
    origin.replace("http", "ws") + base + "/socket?ticket=" + ticket,
    { headers: { Cookie: cookie, Origin: source } },
  );
const ticket = async () => (await c.request(base + "/ticket", {})).data.ticket;
const denied = async (ws) => {
  await assert.rejects(once(ws, "open"));
};
const allowed = async (t) => {
  const ws = connect(t);
  await once(ws, "open");
  return ws;
};
try {
  await denied(connect("missing", ""));
  await c.signup("Harbor Pilot");
  await denied(connect("missing"));
  await join();
  assert.equal(
    (await c.request(base + "/ticket", {}, { "X-CSRF-Token": "" })).status,
    403,
  );
  const t = await ticket();
  await denied(connect(t, ""));
  await denied(connect(t, c.cookie, "https://different.example"));
  const ws = await allowed(t);
  await denied(connect(t));
  await denied(connect(await ticket()));
  await c.request(base + "/create", {});
  const first = (await c.request(base)).data.room;
  ws.close();
  await once(ws, "close");
  const ws2 = await allowed(await ticket());
  const [msg] = await once(ws2, "message");
  assert.equal(JSON.parse(msg).id, first);
  await c.request("/api/auth/logout", {});
  assert.equal((await once(ws2, "close"))[0], 1008);
  await c.login("harbor.pilot@example.test");
  const live = await allowed(await ticket()),
    pending = await ticket();
  await h.pool.query(
    "UPDATE applications SET status='REOPENED' WHERE character_name='Harbor Pilot'",
  );
  await denied(connect(pending));
  assert.equal((await once(live, "close"))[0], 1008);
  for (const path of ["/play", "/assets/game.js", ""])
    assert.equal(
      (await fetch(origin + base + path, { headers: { Cookie: c.cookie } }))
        .status,
      403,
    );
  await join();
  await h.restart();
  assert.equal((await c.request(base)).data.room, undefined);
  console.log(
    "Session-bound tickets, duplicate tabs, reconnect, logout, membership removal and restart passed.",
  );
} finally {
  await h.stop();
}
