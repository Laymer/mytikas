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
console.log(
  "Three laps, wave handling, ordered gates, boosts, capacity, host transfer and timeouts passed.",
);
