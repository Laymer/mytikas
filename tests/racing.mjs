import assert from "node:assert/strict";
import {
  spawn,
  step,
  stepTime,
  neutral,
  checkpoints,
  wave,
} from "../racing/assets/course.js";
import { Fleet } from "../racing/rooms.js";
const seed = 4;
assert.notEqual(wave(4, 10, 1, seed), wave(4, 10, 2, seed));
const s = spawn();
let airborne = false,
  landed = false,
  banked = false;
for (let i = 0; i < 18000 && !s.finished; i++) {
  const g = checkpoints[s.next],
    delta = Math.atan2(g.x + 4 * g.nx - s.x, g.z + 4 * g.nz - s.z) - s.yaw;
  const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
  const wasAir = s.air;
  step(
    s,
    {
      steer: Math.abs(angle) > 0.05 ? Math.sign(angle) : 0,
      throttle: Number(s.speed < 16),
      brake: 0,
    },
    i * stepTime,
    seed,
  );
  airborne ||= s.air;
  landed ||= wasAir && !s.air;
  banked ||= Math.abs(s.bank) > 0.2;
}
assert.ok(s.finished && airborne && landed && banked);
assert.equal(s.lap, 3);
for (const [next, z, yaw] of [
  [0, 0.1, Math.PI],
  [3, -0.1, 0],
]) {
  const s = { ...spawn(), next, x: 0, z, yaw, speed: 14 };
  step(s, neutral, 0, seed);
  assert.equal(s.lap, 0);
  assert.equal(s.next, next);
}
const pass = (x, power) => {
  const s = { ...spawn(), x, z: 34.8, speed: 15, power };
  step(s, neutral, 0, seed);
  return s.power;
};
assert.equal(pass(-3, 1), 2);
assert.equal(pass(3, 3), 0);
const onWater = { ...spawn(), speed: 20 },
  inAir = { ...onWater, air: true, y: 3 };
for (const s of [onWater, inAir]) step(s, { ...neutral, steer: 1 }, 0, seed);
assert.ok(inAir.yaw < onWater.yaw * 0.2);
const fleet = new Fleet(),
  room = fleet.enter({ id: "a" }, null, 100);
for (let i = 1; i < 8; i++) fleet.enter({ id: i }, room.id, 100);
assert.throws(() => fleet.enter({ id: "a" }, room.id, 100));
assert.throws(() => fleet.enter({ id: 9 }, room.id, 100));
fleet.leave(room, room.riders[0]);
assert.equal(room.host, 1);
assert.throws(() => fleet.start(room, 1, 100));
for (const p of room.riders) {
  p.ready = true;
  p.away = null;
}
fleet.start(room, 1, 100);
assert.throws(() => fleet.enter({ id: 9 }, room.id, 200));
fleet.update(3100);
assert.equal(room.phase, "race");
room.riders[0].away = 3200;
fleet.update(33199);
assert.equal(room.riders[0].retired, undefined);
fleet.update(33200);
assert.equal(room.riders[0].retired, true);
fleet.update(603100);
assert.equal(room.phase, "results");
const cutoff = new Fleet(),
  final = cutoff.enter({ id: "one" }, null, 0);
cutoff.enter({ id: "two" }, final.id, 0);
for (const p of final.riders) {
  p.ready = true;
  p.away = null;
}
cutoff.start(final, "one", 0);
final.riders[1].state.finished = true;
final.riders[1].time = 1;
final.first = 4000;
cutoff.update(93999);
assert.equal(final.phase, "race");
cutoff.update(94000);
assert.equal(final.phase, "results");
assert.equal(final.riders[0].id, "two");

// Q6 rule 5 ends simulation 90 seconds after the first finish, including when
// the update that discovers the finish also spans the entire finish window.
/** @param {number[]} updates */
function finishWithUpdates(updates, everyoneFinishes = false) {
  const fleet = new Fleet();
  const room = fleet.enter({ id: "winner", name: "Winner", class: null }, null, 100);
  fleet.enter({ id: "other", name: "Other", class: null }, room.id, 100);
  room.seed = 0;
  for (const rider of room.riders) {
    rider.ready = true;
    rider.away = null;
  }
  fleet.start(room, "winner", 100);
  fleet.update(3100);
  const finishers = everyoneFinishes ? room.riders : [room.riders[0]];
  for (const rider of finishers)
    Object.assign(rider.state, { lap: 2, next: 0, x: 0, z: -0.1, yaw: 0, speed: 14 });
  for (const now of updates) fleet.update(now);
  return room;
}
for (const times of [[200000], [3140, 200000]]) {
  const completed = finishWithUpdates(times, true);
  assert.equal(completed.phase, "results");
  assert.deepEqual(completed.riders.map(rider => rider.time), [stepTime, stepTime]);
  assert.equal(completed.tick, 1, "stop on the tick when all riders finish");
}
const batched = finishWithUpdates([200000]);
const incremental = finishWithUpdates([3140, 200000]);
for (const completed of [batched, incremental]) {
  assert.equal(completed.phase, "results");
  assert.equal(completed.riders[0].id, "winner");
  assert.equal(completed.riders[0].time, stepTime);
  assert.equal(completed.riders[1].retired, true);
  assert.equal(completed.tick, 2701, "one finishing tick and 90 seconds at 30 ticks per second");
}
assert.deepEqual(batched.riders[1].state, incremental.riders[1].state);
console.log(
  "Three laps, wave handling, ordered gates, boosts, capacity, host transfer and timeouts passed.",
);
