import { randomBytes } from "node:crypto";
import { ServerResponse } from "node:http";
import { resolve } from "node:path";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import { Fleet } from "./rooms.js";
import { neutral } from "./assets/course.js";

export const riderSql = `SELECT u.id, a.character_name AS name, coalesce(a.class_override,a.armory_class) AS class
  FROM users u JOIN applications a ON a.user_id=u.id WHERE u.id=$1 AND a.status='JOINED'
  AND (u.activation_exempt OR u.email_verified_at IS NOT NULL) AND u.auth_version=$2`;

/**
 * @param {import("express").Express} app
 * @param {import("../src/db.js").Pool} pool
 * @param {{origin: string}} config
 * @param {import("express").RequestHandler} sessions
 * @param {import("express-session").Store} store
 * @param {import("express").RequestHandler} authenticated
 */
export function installRacing(
  app,
  pool,
  config,
  sessions,
  store,
  authenticated,
) {
  const fleet = new Fleet(),
    tickets = /** @type {Map<string, {ticket:string, expires:number}>} */ (new Map()),
    clients = /** @type {Map<string, WebSocket>} */ (new Map());
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 512,
    perMessageDeflate: false,
  });
  /** @param {import("express-session").SessionData | null | undefined} session @returns {Promise<import("./types.js").Person | undefined>} */
  const identity = async (session) =>
    session?.userId ? (await pool.query(riderSql, [session.userId, session.authVersion ?? 0])).rows[0] : undefined;
  const base = "/api/racing";
  app.use(base, authenticated, async (req, res, next) => {
    const rider = await identity(req.session);
    if (!rider)
      return res.status(403).json({ error: "Guild membership required." });
    res.locals.rider = rider;
    res.set("Cache-Control", "private, no-store");
    next();
  });
  app.use(
    base + "/assets",
    express.static(resolve("racing/assets"), {
      cacheControl: false,
      index: false,
    }),
  );
  app.get(base + "/play", (_req, res) =>
    res.sendFile(resolve("racing/game.html"), { cacheControl: false }),
  );
  app.get(base, (_req, res) => {
    const me = res.locals.rider;
    res.json({
      me,
      room: fleet.roomOf(me.id)?.id,
      rooms: [...fleet.rooms.values()]
        .filter((r) => r.phase === "lobby")
        .map((r) => ({
          id: r.id,
          host: r.riders.find((p) => p.id === r.host)?.name,
          count: r.riders.length,
          ready: r.riders.filter((p) => p.ready).length,
        })),
    });
  });
  app.post(base + "/ticket", (req, res) => {
    const ticket = randomBytes(24).toString("hex");
    tickets.set(req.sessionID, { ticket, expires: Date.now() + 15000 });
    res.json({ ticket });
  });
  app.post(base + "/:action", (req, res) => {
    const person = res.locals.rider,
      id = person.id,
      r = fleet.roomOf(id),
      p = r?.riders.find((p) => p.id === id);
    try {
      switch (req.params.action) {
        case "create":
        case "join": {
          if (req.params.action === "join" && !req.body.room)
            throw Error("Choose a room.");
          const room = fleet.enter(
            person,
            req.params.action === "join" ? req.body.room : null,
            Date.now(),
          );
          // enter() appends this rider before returning the room.
          if (clients.has(id)) /** @type {import("./types.js").Rider} */ (room.riders.at(-1)).away = null;
          break;
        }
        case "leave":
          if (r && p) fleet.leave(r, p);
          break;
        case "ready":
          if (!p || r?.phase !== "lobby" || !clients.has(id))
            throw Error("Connect to the room first.");
          p.ready = req.body.ready === true;
          break;
        case "start":
          if (!r) throw Error("Join a room first.");
          fleet.start(r, id, Date.now());
          break;
        default:
          return res.sendStatus(404);
      }
      res.json({ ok: true });
    } catch (e) {
      res.status(409).json({ error: /** @type {Error} */ (e).message });
    }
  });
  /** @param {import("node:http").Server} server */
  function attach(server) {
    server.on("upgrade", (incoming, socket, head) => {
      // express-session adds its fields to the native upgrade request too.
      const req = /** @type {import("express").Request} */ (incoming);
      socket.on("error", () => socket.destroy());
      let url;
      try {
        url = new URL(req.url, "http://localhost");
      } catch {
        return socket.destroy();
      }
      if (
        url.pathname !== base + "/socket" ||
        req.headers.origin !== config.origin
      )
        return socket.destroy();
      sessions(req, /** @type {import("express").Response} */ (new ServerResponse(req)), async (err) => {
        try {
          if (err) return socket.destroy();
          const t = tickets.get(req.sessionID);
          if (
            !t ||
            t.expires <= Date.now() ||
            t.ticket !== url.searchParams.get("ticket")
          )
            return socket.destroy();
          tickets.delete(req.sessionID);
          const person = await identity(req.session);
          if (!person || clients.has(person.id) || socket.destroyed)
            return socket.destroy();
          sockets.handleUpgrade(req, socket, head, (ws) => {
            const id = person.id,
              rider = () => fleet.roomOf(id)?.riders.find((p) => p.id === id);
            clients.set(id, ws);
            const p = rider();
            if (p) {
              p.away = null;
              p.seq = -1;
              p.input = neutral;
            }
            let checking = false,
              lastPong = Date.now();
            ws.on("pong", () => {
              lastPong = Date.now();
            });
            const verify = setInterval(async () => {
              if (Date.now() - lastPong > 15000) return ws.terminate();
              if (checking) return;
              checking = true;
              try {
                ws.ping();
                const current = await new Promise((ok, no) =>
                  store.get(req.sessionID, (e, s) => (e ? no(e) : ok(s))),
                );
                if ((await identity(current))?.id !== id)
                  ws.close(1008, "Member access ended.");
              } catch {
                ws.terminate();
              } finally {
                checking = false;
              }
            }, 5000);
            ws.on("error", () => ws.terminate());
            ws.on("close", () => {
              clearInterval(verify);
              clients.delete(id);
              const p = rider();
              if (p) {
                p.away = Date.now();
                p.input = neutral;
                p.ready = false;
              }
            });
            ws.on("message", (data, binary) => {
              const p = rider();
              if (!p || binary || p.retired) return;
              try {
                const { seq, steer, throttle, brake } = JSON.parse(data.toString());
                if (
                  Number.isSafeInteger(seq) &&
                  seq > p.seq &&
                  [-1, 0, 1].includes(steer) &&
                  [0, 1].includes(throttle) &&
                  [0, 1].includes(brake)
                ) {
                  p.seq = seq;
                  p.input = { steer, throttle, brake };
                }
              } catch {
                ws.close(1007, "Invalid input");
              }
            });
          });
        } catch {
          socket.destroy();
        }
      });
    });
    let count = 0;
    const interval = setInterval(() => {
      const now = Date.now();
      fleet.update(now);
      if (++count % 3) return;
      for (const [sid, t] of tickets) if (t.expires <= now) tickets.delete(sid);
      for (const [id, ws] of clients)
        if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 16384) {
          const r = fleet.roomOf(id);
          ws.send(JSON.stringify(r ? fleet.snapshot(r) : null));
        }
    }, 1000 / 30);
    interval.unref();
    server.once("close", () => {
      clearInterval(interval);
      sockets.close();
    });
    return () => {
      for (const ws of clients.values()) ws.terminate();
    };
  }
  app.locals.attachRacing = attach;
}
