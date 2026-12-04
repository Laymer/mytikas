// Coordinates are metres east and north of the harbor starting line.
/** @typedef {[number, number]} CoursePoint */
/** @type {CoursePoint[]} */
export const course = [
  [0, 0],
  [0, 70],
  [25, 125],
  [85, 150],
  [145, 120],
  [165, 55],
  [135, -15],
  [65, -45],
  [0, -30],
];
export const stepTime = 1 / 30;
export const neutral = { throttle: 0, brake: 0, steer: 0 };
/** @param {number} x @param {number} a @param {number} b */
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
/** @param {number} x @param {number} z @param {number} t @param {number} seed */
export function wave(x, z, t, seed) {
  const exposed = clamp((x - 45) / 85, 0, 1);
  return (
    (0.16 + 1.35 * exposed) * Math.sin(0.19 * x + 0.12 * z - 2.8 * t + seed) +
    (0.08 + 0.42 * exposed) *
      Math.sin(0.13 * z - 0.09 * x - 1.6 * t + seed * 0.7)
  );
}
/** @param {[number, number]} from @param {[number, number]} to @param {number} part @param {number} width */
function gate(from, to, part, width, side = 0) {
  const dx = to[0] - from[0],
    dz = to[1] - from[1],
    length = Math.hypot(dx, dz);
  return {
    x: from[0] + part * dx,
    z: from[1] + part * dz,
    nx: dx / length,
    nz: dz / length,
    width,
    side,
  };
}
export const checkpoints = course.map((p, i) =>
  gate(/** @type {CoursePoint} */ (course[(i + course.length - 1) % course.length]), p, 1, 18),
);
export const buoys = course.map((p, i) =>
  gate(p, /** @type {CoursePoint} */ (course[(i + 1) % course.length]), 0.5, 18, i % 2 ? 1 : -1),
);
export function spawn(slot = 0) {
  return {
    x: ((slot % 4) - 1.5) * 2,
    z: -3 - 3 * Math.floor(slot / 4),
    yaw: 0,
    speed: 0,
    y: 0,
    vy: 0,
    pitch: 0,
    bank: 0,
    air: false,
    lap: 0,
    next: 1,
    buoy: 0,
    power: 0,
    finished: false,
  };
}
/** @param {ReturnType<typeof gate>} g @param {number} x @param {number} z @param {ReturnType<typeof spawn>} s */
function crossing(g, x, z, s) {
  const before = (x - g.x) * g.nx + (z - g.z) * g.nz,
    after = (s.x - g.x) * g.nx + (s.z - g.z) * g.nz;
  if (before >= 0 || after < 0) return null;
  const f = -before / (after - before);
  return (x + f * (s.x - x) - g.x) * g.nz - (z + f * (s.z - z) - g.z) * g.nx;
}
/** @param {ReturnType<typeof spawn>} s @param {typeof neutral} input @param {number} t @param {number} seed */
export function step(s, input, t, seed) {
  if (s.finished) return;
  const dt = stepTime,
    x = s.x,
    z = s.z;
  const grip = s.air ? 0.18 : 1 - clamp((x - 45) / 100, 0, 1) * 0.23;
  s.speed = clamp(
    s.speed +
      dt *
        (input.throttle * (14 + s.power * 0.5) -
          input.brake * 24 -
          1.5 -
          s.speed * 0.34),
    0,
    34 + s.power,
  );
  s.yaw += input.steer * dt * 1.48 * grip * Math.min(1, s.speed / 5);
  const fx = Math.sin(s.yaw),
    fz = Math.cos(s.yaw);
  s.x += fx * s.speed * dt;
  s.z += fz * s.speed * dt;
  // Keep the hull inside the water corridor, including at the harbor hairpin.
  let distance = Infinity,
    cx = x,
    cz = z;
  for (let i = 0; i < course.length; i++) {
    const [ax, az] = /** @type {CoursePoint} */ (course[i]),
      [bx, bz] = /** @type {CoursePoint} */ (course[(i + 1) % course.length]),
      dx = bx - ax,
      dz = bz - az;
    const f = clamp(
      ((s.x - ax) * dx + (s.z - az) * dz) / (dx * dx + dz * dz),
      0,
      1,
    );
    const px = ax + f * dx,
      pz = az + f * dz,
      d = Math.hypot(s.x - px, s.z - pz);
    if (d < distance) {
      distance = d;
      cx = px;
      cz = pz;
    }
  }
  if (distance > 17) {
    s.x = cx + ((s.x - cx) * 17) / distance;
    s.z = cz + ((s.z - cz) * 17) / distance;
    s.speed *= 0.96;
  }
  /** @param {number} along @param {number} across */
  const surface = (along, across) =>
    wave(
      s.x + along * fx + across * fz,
      s.z + along * fz - across * fx,
      t,
      seed,
    );
  const bow = surface(1.6, 0),
    stern = surface(-1.6, 0),
    right = surface(0, 0.8),
    left = surface(0, -0.8);
  const height = (bow + stern + right + left) / 4;
  const free = s.y + (s.vy - 12 * dt) * dt;
  if (free > height + 0.025) {
    s.y = free;
    s.vy -= 12 * dt;
    s.air = true;
  } else {
    s.vy = clamp((height - s.y) / dt, -7, 7);
    s.y = height;
    s.air = false;
  }
  s.pitch += (Math.atan2(bow - stern, 3.2) - s.pitch) * (s.air ? 0.04 : 0.28);
  s.bank +=
    (Math.atan2(right - left, 1.6) - input.steer * 0.28 * grip - s.bank) * 0.22;
  const buoy = buoys[s.buoy];
  if (buoy) {
    const offset = crossing(buoy, x, z, s);
    if (offset !== null) {
      s.power =
        offset * buoy.side > 0.8 && Math.abs(offset) < buoy.width
          ? Math.min(6, s.power + 1)
          : 0;
      s.buoy = -1;
    }
  }
  const offset = crossing(/** @type {ReturnType<typeof gate>} */ (checkpoints[s.next]), x, z, s);
  if (offset !== null && Math.abs(offset) <= 18) {
    if (s.buoy !== -1) s.power = 0;
    s.buoy = s.next;
    if (s.next === 0) {
      s.lap++;
      s.finished = s.lap === 3;
    }
    s.next = (s.next + 1) % course.length;
  }
}
