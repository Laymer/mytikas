import { randomUUID } from "node:crypto";
import { spawn, step, stepTime, neutral } from "./assets/course.js";

export class Fleet {
  /** @type {Map<string, import("./types.js").Room>} */
  rooms = new Map();
  /** @param {string} id */
  roomOf(id) {
    return [...this.rooms.values()].find((r) =>
      r.riders.some((p) => !p.left && p.id === id),
    );
  }
  /** @param {import("./types.js").Person} person @param {string | null} id @param {number} now */
  enter(person, id, now) {
    if (this.roomOf(person.id)) throw Error("Leave your current room first.");
    /** @type {import("./types.js").Room | undefined} */
    const r = id
      ? this.rooms.get(id)
      : {
          id: randomUUID(),
          phase: "lobby",
          host: person.id,
          seed: Math.random() * 100,
          riders: [],
          tick: 0,
        };
    if (!r || r.phase !== "lobby" || r.riders.length >= 8)
      throw Error("Room unavailable.");
    r.riders.push({
      ...person,
      ready: false,
      away: now,
      seq: -1,
      input: neutral,
      state: spawn(r.riders.length),
    });
    this.rooms.set(r.id, r);
    return r;
  }
  /** @param {import("./types.js").Room} r @param {import("./types.js").Rider} p */
  leave(r, p) {
    if (r.phase === "lobby") r.riders = r.riders.filter((other) => other !== p);
    else {
      p.left = true;
      p.retired = !p.state.finished;
      p.away = null;
      p.input = neutral;
    }
    if (!r.riders.length || r.riders.every((p) => p.left))
      this.rooms.delete(r.id);
    else if (r.host === p.id)
      r.host = r.riders.find((other) => !other.left)?.id;
  }
  /** @param {import("./types.js").Room} r @param {string} id @param {number} now */
  start(r, id, now) {
    if (
      r.phase !== "lobby" ||
      id !== r.host ||
      r.riders.length < 2 ||
      !r.riders.every((p) => p.ready && p.away === null)
    )
      throw Error(
        "The host can start when every rider is connected and ready.",
      );
    r.phase = "countdown";
    r.start = now + 3000;
    r.riders.forEach((p, i) => {
      p.state = spawn(i);
    });
  }
  /** @param {number} now */
  update(now) {
    for (const r of this.rooms.values()) {
      for (const p of [...r.riders])
        if (p.away !== null && now - p.away >= 30000) this.leave(r, p);
      // start() sets the deadline before the countdown or race can advance.
      const start = /** @type {number} */ (r.start);
      if (r.phase === "countdown" && now >= start) r.phase = "race";
      if (r.phase !== "race") continue;
      let limit = Math.min(
        now,
        start + 600000,
        (r.first ?? Infinity) + 90000,
      );
      let remaining = r.riders.filter((p) => !p.retired && !p.state.finished).length;
      while (remaining > 0 && (r.tick + 1) * stepTime * 1000 <= limit - start) {
        const t = ++r.tick * stepTime;
        for (const p of r.riders)
          if (!p.retired && !p.state.finished) {
            step(p.state, p.input, t, r.seed);
            if (p.state.finished) {
              remaining--;
              p.time = t;
              r.first ??= start + t * 1000;
              limit = Math.min(limit, r.first + 90000);
            }
          }
      }
      if (
        now >= start + 600000 ||
        now >= (r.first ?? Infinity) + 90000 ||
        remaining === 0
      ) {
        r.phase = "results";
        r.riders.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
        for (const p of r.riders) if (!p.state.finished) p.retired = true;
      }
    }
  }
  /** @param {import("./types.js").Room} r @returns {import("./types.js").Snapshot} */
  snapshot(r) {
    return {
      ...r,
      now: Date.now(),
      riders: r.riders.map(({ input, away, ...p }) => ({
        ...p,
        connected: !p.left && away === null,
      })),
    };
  }
}
