import assert from "node:assert/strict";
import test from "node:test";
import * as fc from "fast-check";
import { checkProperty } from "./unit/fc-setup.ts";
import { Fleet } from "../racing/rooms.js";
import { course, neutral, spawn, step } from "../racing/assets/course.js";

/** @param {number} seat */
function person(seat) {
  return { id: String(seat), name: `Rider ${seat}`, class: null };
}

/** @param {number} size @param {number} seed */
function startRace(size, seed) {
  const fleet = new Fleet();
  const room = fleet.enter(person(0), null, 0);
  for (let i = 1; i < size; i++) fleet.enter(person(i), room.id, 0);
  room.seed = seed;
  for (const rider of room.riders) {
    rider.away = null;
    rider.ready = true;
  }
  fleet.start(room, "0", 0);
  fleet.update(3000);
  return { fleet, room };
}

const operations = ["join", "connect", "disconnect", "ready", "leave", "start", "advance"];
const operation = fc.record({
  kind: fc.constantFrom(...operations), seat: fc.integer({ min: 0, max: 8 }),
  ms: fc.constantFrom(0, 1, 2999, 3000, 29999, 30000),
});

/** @param {string} kind @param {number} seat */
function act(kind, seat = 0, ms = 0) {
  return { kind, seat, ms };
}

test("Fleet membership, host and clock follow the lobby and countdown rules", () => {
  // Q6 rules 1–4. This separate roster stores account seats in join order, with
  // explicit disconnect deadlines. Socket events are inputs supplied to Fleet.
  checkProperty(fc.property(fc.array(operation, { minLength: 1, maxLength: 48 }), actions => {
    const fleet = new Fleet();
    const room = fleet.enter(person(0), null, 0);
    room.seed = 1;
    /** @type {Map<number, {ready: boolean, expires: number | null}>} */
    const members = new Map([[0, { ready: false, expires: 30000 }]]);
    let clock = 0;
    /** @type {number | undefined} */
    let scheduled;
    for (const { kind, seat, ms } of actions) {
      const expected = members.get(seat);
      const rider = room.riders.find(p => p.id === String(seat) && !p.left);
      if (kind === "join") {
        if (expected) assert.throws(() => fleet.enter(person(seat), null, clock));
        if (scheduled === undefined && members.size > 0 && members.size < 8 && !expected) {
          fleet.enter(person(seat), room.id, clock);
          members.set(seat, { ready: false, expires: clock + 30000 });
        } else {
          assert.throws(() => fleet.enter(person(seat), room.id, clock));
        }
      } else if (kind === "advance") {
        clock += ms;
        for (const [id, member] of members)
          if (member.expires !== null && clock >= member.expires) members.delete(id);
        fleet.update(clock);
      } else if (kind === "start") {
        const eligible = scheduled === undefined && members.size >= 2 &&
          seat === members.keys().next().value && [...members.values()].every(m => m.ready && m.expires === null);
        if (eligible) {
          fleet.start(room, String(seat), clock);
          scheduled = clock + 3000;
        } else if (members.size) {
          assert.throws(() => fleet.start(room, String(seat), clock));
        }
      } else if (expected) {
        assert.ok(rider);
        if (kind === "leave") {
          fleet.leave(room, rider);
          members.delete(seat);
        } else if (kind === "connect") {
          expected.expires = null;
          rider.away = null;
        } else if (kind === "disconnect" && expected.expires === null) {
          expected.expires = clock + 30000;
          expected.ready = false;
          rider.away = clock;
          rider.ready = false;
          rider.input = neutral;
        } else if (kind === "ready" && scheduled === undefined && expected.expires === null) {
          expected.ready = !expected.ready;
          rider.ready = !rider.ready;
        }
      }
      assert.equal(fleet.rooms.has(room.id), members.size > 0);
      for (let i = 0; i <= 8; i++) assert.equal(fleet.roomOf(String(i))?.id, members.has(i) ? room.id : undefined);
      if (members.size) {
        const snapshot = fleet.snapshot(room);
        assert.equal(snapshot.host, String(members.keys().next().value));
        assert.deepEqual(snapshot.riders.filter(p => !p.left).map(p => [p.id, p.ready, p.connected]),
          [...members].map(([id, m]) => [String(id), m.ready, m.expires === null]));
        const phase = scheduled === undefined ? "lobby" : clock < scheduled ? "countdown" :
          clock >= scheduled + 600000 ? "results" : "race";
        assert.equal(snapshot.phase, phase);
        assert.equal(snapshot.start, scheduled);
      }
    }
  }), { examples: [
    [[...Array.from({ length: 8 }, (_, i) => act("join", i + 1)), act("join", 1), act("leave", 0), act("join", 8)]],
    [[act("connect"), act("join", 1), act("connect", 1), act("ready"), act("ready", 1),
      act("disconnect", 1), act("advance", 0, 29999), act("connect", 1), act("start"), act("ready", 1),
      act("start", 1), act("start"), act("advance", 0, 2999), act("advance", 0, 1),
      act("disconnect", 1), act("advance", 0, 29999), act("advance", 0, 1), act("leave")]],
  ] });
});

test("race results rank finish ticks and preserve grid order for ties and retirements", () => {
  // Q6 rules 3–6. Schedule final-gate crossings by tick and use the scheduled
  // outcomes as the independent ranking oracle. Zero denotes a departure.
  checkProperty(fc.property(fc.array(fc.integer({ min: 0, max: 3 }), { minLength: 1, maxLength: 7 }), plan => {
    const outcomes = [...plan, 2]; // Retain a connected finisher for every generated race.
    const { fleet, room } = startRace(outcomes.length, 0);
    const grid = [...room.riders];
    for (const [i, rider] of grid.entries()) if (!outcomes[i]) fleet.leave(room, rider);
    for (let tick = 1; tick <= 3; tick++) {
      for (const [i, rider] of grid.entries())
        if (outcomes[i] === tick) Object.assign(rider.state, { lap: 2, next: 0, x: 0, z: -0.1, yaw: 0, speed: 14 });
      fleet.update(3000 + Math.ceil(tick * 1000 / 30));
      // Some finishers leave before the other riders cross. They retain their
      // times and rank. The last grid rider stays to receive the final snapshot.
      for (const [i, rider] of grid.entries())
        if (outcomes[i] === tick && i % 2 === 0 && i < grid.length - 1) fleet.leave(room, rider);
    }
    const expected = [1, 2, 3, 0].flatMap(tick => outcomes.flatMap((outcome, seat) =>
      outcome === tick ? [[String(seat), tick ? tick * (1 / 30) : undefined, tick === 0]] : []));
    assert.equal(room.phase, "results");
    assert.equal(room.tick, Math.max(...outcomes));
    assert.deepEqual(fleet.snapshot(room).riders.map(p => [p.id, p.time, Boolean(p.retired)]), expected);
  }), { examples: [[[0, 3, 1, 3, 0, 1, 2]]] });
});

test("the first applicable race deadline includes its exact instant", () => {
  // Q6 rule 5. Stage the preceding tick directly for the expensive long race;
  // tests/racing.mjs also advances a delayed update from the starting grid.
  checkProperty(fc.property(fc.integer({ min: 0, max: 599 }), firstSecond => {
    const { fleet, room } = startRace(2, 1);
    if (firstSecond) {
      room.tick = firstSecond * 30 - 1;
      const winner = room.riders[0]; assert.ok(winner);
      Object.assign(winner.state, { lap: 2, next: 0, x: 0, z: -0.1, yaw: 0, speed: 14 });
      fleet.update(3000 + firstSecond * 1000);
      assert.equal(winner.time, firstSecond);
    }
    const seconds = firstSecond ? Math.min(600, firstSecond + 90) : 600;
    room.tick = seconds * 30 - 2;
    fleet.update(3000 + seconds * 1000 - 1);
    assert.equal(room.phase, "race");
    fleet.update(3000 + seconds * 1000);
    assert.equal(room.phase, "results");
    assert.equal(room.tick, seconds * 30);
    assert.deepEqual(room.riders.map(p => Boolean(p.retired)), [firstSecond === 0, true]);
  }), { examples: [[0], [1], [510], [599]] });
});

const controls = fc.record({ steer: fc.integer({ min: -1, max: 1 }), throttle: fc.integer({ min: 0, max: 1 }),
  brake: fc.integer({ min: 0, max: 1 }), ticks: fc.integer({ min: 1, max: 15 }) });

test("fixed-tick race replay has finite state across different update schedules", () => {
  // Q6 docs/RACING.md. Both simulations receive the same inputs on the same
  // ticks; only one server's delivery of updates is delayed until each block ends.
  checkProperty(fc.property(fc.integer({ min: 0, max: 99 }),
    fc.array(controls, { minLength: 1, maxLength: 15 }), (seed, blocks) => {
      const fine = startRace(2, seed);
      const batched = startRace(2, seed);
      let tick = 0;
      for (const { ticks, ...input } of blocks) {
        for (const run of [fine, batched]) {
          const rider = run.room.riders[0]; assert.ok(rider);
          rider.input = input;
        }
        for (let i = 1; i <= ticks; i++)
          fine.fleet.update(3000 + Math.ceil((tick + i) * 1000 / 30));
        tick += ticks;
        batched.fleet.update(3000 + Math.ceil(tick * 1000 / 30));
        assert.equal(fine.room.tick, tick);
        assert.equal(batched.room.tick, tick);
        const states = fine.room.riders.map(p => p.state);
        for (const state of states) for (const value of Object.values(state))
          if (typeof value === "number") assert.ok(Number.isFinite(value));
        assert.deepEqual(batched.room.riders.map(p => p.state), states);
      }
    }), { examples: [[41, [{ throttle: 1, brake: 0, steer: 1, ticks: 15 }, { throttle: 0, brake: 1, steer: -1, ticks: 5 }]]] });
});

test("only cumulative forward crossings of the ordered flags complete three laps", () => {
  // Q6 rule 3. Use the centerline and its incoming segment to position the
  // boat for a chosen crossing. Progress is counted from commands independently.
  const forward = "forward";
  const moves = fc.array(fc.constantFrom(forward, forward, "reverse", "skip"), { minLength: 1, maxLength: 70 });
  checkProperty(fc.property(moves, actions => {
    const boat = spawn();
    let passed = 0;
    for (const [tick, action] of actions.entries()) {
      if (passed === 3 * course.length) {
        const end = { ...boat };
        step(boat, { ...neutral, throttle: 1 }, tick / 30, 0);
        assert.deepEqual(boat, end);
        continue;
      }
      const gate = (passed + (action === "skip" ? 2 : 1)) % course.length;
      const center = course[gate];
      const previous = course[(gate + course.length - 1) % course.length];
      assert.ok(center && previous);
      const dx = center[0] - previous[0], dz = center[1] - previous[1];
      const length = Math.hypot(dx, dz) * (action === "reverse" ? -1 : 1);
      const nx = dx / length, nz = dz / length;
      Object.assign(boat, { x: center[0] - nx * 0.1, z: center[1] - nz * 0.1,
        yaw: Math.atan2(nx, nz), speed: 14 });
      step(boat, neutral, tick / 30, 0);
      if (action === forward) passed++;
      assert.equal(boat.next, (passed + 1) % course.length);
      assert.equal(boat.lap, Math.floor(passed / course.length));
      assert.equal(boat.finished, passed === 3 * course.length);
    }
  }), { examples: [[["skip", "reverse", ...Array(3 * course.length).fill(forward), "reverse"]]] });
});
