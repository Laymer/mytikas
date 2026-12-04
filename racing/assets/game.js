import { api, node, action, message, $ } from "/common.js";
import { rosterNavigation } from "/roster.js";
import { spawn, step, stepTime, buoys, checkpoints } from "./course.js";
import { render } from "./view.js";

const base = "/api/racing",
  keys = new Set(),
  pointers = new Map();
/** @type {import("../types.js").Person} */
let me;
/** @type {WebSocket | {readyState?: undefined, close?: undefined} | null} */
let socket = null;
/** @type {import("../types.js").Snapshot | null} */
let snap = null;
/** @type {import("../types.js").Snapshot | null} */
let previous = null;
/** @type {import("../types.js").DisplayRider | null} */
let local = null;
let received = 0,
  practice = false,
  practiceTime = 0,
  seed = 0,
  seq = 0,
  roomId = sessionStorage.getItem("racingRoom"),
  retry = 0,
  lastSent = "",
  lastFrame = performance.now(),
  accumulator = 0,
  signature = "";
/** @param {string} verb */
const mutate = (verb, data = {}) => api(base + "/" + verb, data);
function input() {
  const held = new Set([...keys, ...pointers.values()]);
  /** @param {string} a @param {string} b */
  const down = (a, b) => Number(held.has(a) || held.has(b));
  return {
    steer: down("ArrowRight", "d") - down("ArrowLeft", "a"),
    throttle: down("ArrowUp", "w"),
    brake: down("ArrowDown", "s"),
  };
}
function release() {
  keys.clear();
  pointers.clear();
  sendInput();
}
function sendInput() {
  const value = input(),
    encoded = JSON.stringify(value);
  if (socket?.readyState === 1 && encoded !== lastSent) {
    socket.send(JSON.stringify({ ...value, seq: ++seq }));
    lastSent = encoded;
  }
}
for (const type of /** @type {const} */ (["keydown", "keyup"]))
  window.addEventListener(type, (e) => {
    if (
      $("#water").hidden ||
      ![
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "w",
        "a",
        "s",
        "d",
      ].includes(e.key)
    )
      return;
    e.preventDefault();
    if (type === "keydown") keys.add(e.key);
    else keys.delete(e.key);
    sendInput();
  });
for (const b of /** @type {NodeListOf<HTMLButtonElement>} */ (document.querySelectorAll("[data-key]"))) {
  b.onpointerdown = (e) => {
    b.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, b.dataset.key);
    sendInput();
  };
  b.onlostpointercapture = (e) => {
    pointers.delete(e.pointerId);
    sendInput();
  };
}
window.addEventListener("blur", release);
/** @param {boolean} water */
function show(water, room = false) {
  $("#lobby").hidden = water || room;
  $("#room").hidden = !room;
  $("#water").hidden = !water;
  $("#driving").hidden = !water;
  $("#restart").hidden = !practice;
}
function reset() {
  clearTimeout(retry);
  roomId = null;
  sessionStorage.removeItem("racingRoom");
  const ws = socket;
  socket = null;
  ws?.close?.();
  practice = false;
  local = snap = previous = null;
  signature = "";
  release();
  show(false);
}
async function refresh() {
  const data = await api(base);
  me = data.me;
  if (practice) return;
  if (data.room && !socket) {
    roomId = data.room;
    sessionStorage.setItem("racingRoom", roomId);
    connect();
    return;
  }
  if (!data.room && roomId) {
    reset();
    message(
      "Your previous room has closed or the race server restarted. You are back at the docks.",
    );
  }
  const rooms = $("#rooms");
  rooms.replaceChildren();
  if (!data.rooms.length) rooms.append(node("p", "No open rooms."));
  for (const r of data.rooms)
    rooms.append(
      action(
        r.host + " · " + r.count + "/8 · " + r.ready + " ready",
        async () => {
          await mutate("join", { room: r.id });
          await refresh();
        },
      ),
    );
}
async function connect() {
  if (!roomId || socket) return;
  const pending = {};
  socket = pending;
  try {
    const { ticket } = await api("/api/racing/ticket", {});
    if (socket !== pending) return;
    const url = new URL(base + "/socket", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("ticket", ticket);
    const ws = new WebSocket(url);
    socket = ws;
    lastSent = "";
    ws.onmessage = (e) => {
      if (socket !== ws) return;
      /** @type {import("../types.js").Snapshot | null} */
      const next = JSON.parse(e.data);
      if (!next) {
        reset();
        refresh().catch(fail);
        return;
      }
      if (!snap) message("");
      previous = snap;
      snap = next;
      received = performance.now();
      const p = next.riders.find((p) => p.id === me.id);
      if (!p) return;
      local = { ...p, state: { ...p.state } };
      accumulator = 0;
      const active = ["race", "countdown"].includes(next.phase);
      show(active, !active);
      if (active) {
        sendInput();
        return;
      }
      const key = JSON.stringify([
        next.phase,
        next.host,
        next.riders.map((p) => [p.id, p.ready, p.connected, p.time, p.retired]),
      ]);
      if (key === signature) return;
      signature = key;
      $("#room-title").textContent =
        next.phase === "results" ? "Finishing order" : "Starting grid";
      const list = $("#list");
      list.replaceChildren();
      for (const rider of next.riders) {
        const status =
          next.phase === "results"
            ? rider.time
              ? rider.time.toFixed(2) + " s"
              : "Retired"
            : [
                rider.id === next.host ? "Host" : "",
                rider.connected
                  ? rider.ready
                    ? "Ready"
                    : "Waiting"
                  : "Reconnecting",
              ]
                .filter(Boolean)
                .join(" · ");
        list.append(node("li", rider.name + " · " + status));
      }
      const actions = $("#actions");
      actions.replaceChildren();
      if (next.phase === "lobby") {
        actions.append(
          action(p.ready ? "Cancel ready" : "Ready", () =>
            mutate("ready", { ready: !p.ready }),
          ),
        );
        if (next.host === me.id) {
          const start = action("Start countdown", () => mutate("start"));
          start.disabled =
            next.riders.length < 2 ||
            !next.riders.every((p) => p.ready && p.connected);
          actions.append(start);
        }
      }
      actions.append(action("Leave room", leave));
    };
    ws.onclose = (e) => {
      if (socket !== ws) return;
      socket = null;
      signature = "";
      snap = null;
      local = null;
      show(false);
      if (e.code === 1008) {
        reset();
        location.replace("/account.html");
        return;
      }
      message(
        "Race connection interrupted. Close any other racing tab. Reconnecting…",
      );
      retry = setTimeout(() => refresh().catch(fail), 1500);
    };
  } catch (e) {
    if (socket === pending) socket = null;
    fail(e);
  }
}
/** @param {unknown} reason */
function fail(reason) {
  const e = /** @type {Error & {status?: number}} */ (reason);
  if (e.status === 401 || e.status === 403) {
    reset();
    location.replace("/account.html");
  } else message(e.message);
}
async function leave() {
  if (!practice) await mutate("leave");
  reset();
  await refresh();
}
function startPractice() {
  if (roomId) return;
  practice = true;
  practiceTime = 0;
  seed = 4;
  local = { ...me, state: spawn() };
  accumulator = 0;
  release();
  show(true);
}
$("#practice").onclick = $("#restart").onclick = startPractice;
$("#exit").onclick = () => leave().catch(fail);
$("#create").onclick = async () => {
  try {
    await mutate("create");
    await refresh();
  } catch (e) {
    fail(e);
  }
};
/** @param {import("../types.js").DisplayRider} p */
function rank(p) {
  const s = p.state,
    g = /** @type {(typeof checkpoints)[number]} */ (checkpoints[s.next]);
  return p.retired
    ? -Infinity
    : s.finished
      ? 1e7 - /** @type {number} */ (p.time)
      : (s.lap * checkpoints.length + (s.next || checkpoints.length)) * 1000 -
        Math.hypot(s.x - g.x, s.z - g.z);
}
/** @param {number} now */
function frame(now) {
  const elapsed = Math.min(0.12, (now - lastFrame) / 1000);
  lastFrame = now;
  const player = local;
  if (player && (practice || snap) && !$("#water").hidden) {
    // All multiplayer frames have a snapshot. Practice reads its local clock.
    const room = /** @type {import("../types.js").Snapshot} */ (snap);
    const racing = practice || snap?.phase === "race";
    accumulator += elapsed;
    while (accumulator >= stepTime) {
      accumulator -= stepTime;
      if (racing) {
        if (practice) practiceTime += stepTime;
        step(
          player.state,
          input(),
          practice
            ? practiceTime
            : room.tick * stepTime + (now - received) / 1000 - accumulator,
          practice ? seed : room.seed,
        );
      }
    }
    const alpha = Math.min(1, (now - received) / 100);
    const riders = practice
      ? [player]
      : room.riders.map((p) => {
          if (p.id === me.id) return player;
          const old = previous?.riders.find((r) => r.id === p.id)?.state;
          const state = { ...p.state };
          if (old) {
            for (const k of /** @type {const} */ (["x", "y", "z", "yaw", "bank", "pitch"]))
              state[k] = old[k] + alpha * (state[k] - old[k]);
          }
          return { ...p, state };
        });
    const s = player.state,
      buoy = buoys[s.buoy];
    const position =
      [...riders]
        .sort((a, b) => rank(b) - rank(a))
        .findIndex((p) => p.id === me.id) + 1;
    $("#hud").textContent =
      "Lap " +
      Math.min(3, s.lap + 1) +
      "/3 · " +
      position +
      "/" +
      riders.length +
      " · " +
      (buoy ? (buoy.side < 0 ? "◀ Left" : "Right ▶") : "Gold flags") +
      " · Power " +
      s.power +
      "/6";
    $("#count").textContent =
      snap?.phase === "countdown"
        ? String(
            Math.max(
              1,
              Math.ceil((/** @type {number} */ (snap.start) - snap.now - now + received) / 1000),
            ),
          )
        : s.finished
          ? "Finished"
          : "";
    render(
      $("canvas"),
      player,
      riders.filter((p) => !p.retired),
      practice ? practiceTime : room.tick * stepTime + (now - received) / 1000,
      practice ? seed : room.seed,
    );
  }
  requestAnimationFrame(frame);
}
try {
  rosterNavigation(await api("/api/auth/me"));
  await refresh();
  setInterval(() => {
    if (!socket) refresh().catch(fail);
  }, 4000);
  requestAnimationFrame(frame);
} catch (e) {
  fail(e);
}
