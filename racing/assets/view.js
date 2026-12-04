import { course, buoys, checkpoints, wave } from "./course.js";
import { classes } from "/roster.js";

/** @typedef {[number, number]} Point2 */
/** @typedef {[number, number, number]} Point3 */
/** @type {[Point3[], string][]} */
const scenery = [];
/** @typedef {[Point3, Point3, Point3, Point3]} Ring */
/** @param {number} x @param {number} y @param {number} z @param {number} w @param {number} d @returns {Ring} */
function ring(x, y, z, w, d) {
  return [[x - w, y, z - d], [x + w, y, z - d], [x + w, y, z + d], [x - w, y, z + d]];
}
const edges = /** @type {const} */ ([[0, 1], [1, 2], [2, 3], [3, 0]]);
/** @param {number} x @param {number} y @param {number} z @param {number} w @param {number} h @param {number} d @param {string} color */
function box(x, y, z, w, h, d, color) {
  const low = ring(x, y, z, w, d), high = ring(x, y + h, z, w, d);
  for (const [i, next] of edges)
    scenery.push([[low[i], low[next], high[next], high[i]], color]);
  scenery.push([high, color]);
}
/** @param {number} x @param {number} z @param {number} h */
function palm(x, z, h) {
  box(x, 0, z, 0.55, h, 0.55, "#865332");
  for (let i = 0; i < 7; i++) {
    const a = i * 0.898,
      dx = Math.sin(a),
      dz = Math.cos(a);
    scenery.push([
      [
        [x, h, z],
        [x + dx * 3 + dz, h + 1, z + dz * 3 - dx],
        [x + dx * 6, h - 2, z + dz * 6],
        [x + dx * 3 - dz, h + 1, z + dz * 3 + dx],
      ],
      i % 2 ? "#397f54" : "#246549",
    ]);
  }
}
for (let i = 0; i < course.length; i++) {
  const [x, z] = /** @type {Point2} */ (course[i]),
    [bx, bz] = /** @type {Point2} */ (course[(i + 1) % course.length]),
    g = /** @type {(typeof buoys)[number]} */ (buoys[i]);
  for (let j = 0; j < 6; j++)
    for (const side of [-1, 1]) {
      const f = j / 6,
        px = x + (bx - x) * f + g.nz * side * 25,
        pz = z + (bz - z) * f - g.nx * side * 25;
      if (i >= 3 && i <= 6 && side === -1) continue;
      const h = 2 + Math.cos(i + j) * 1.6;
      scenery.push([
        [
          [px - 8, -2, pz - 7],
          [px + 7, -2, pz - 7],
          [px + 5, -2, pz + 8],
          [px - 6, -2, pz + 7],
        ],
        "#d6b374",
      ]);
      for (let k = 0; k < 4; k++) {
        /** @param {number} a @returns {Point3} */
        const corner = (a) => [px + Math.sin(a) * 8, -1, pz + Math.cos(a) * 8];
        scenery.push([
          [
            corner((k * Math.PI) / 2),
            [px, h, pz],
            corner(((k + 1) * Math.PI) / 2),
          ],
          k % 2 ? "#989367" : "#717855",
        ]);
      }
      if (i < 4) palm(px, pz, 7 + ((i + j) % 5));
    }
}
for (let z = -12; z <= 24; z += 4) {
  box(-12, -1, z, 1.8, 2.4, 1.95, "#ad7546");
  box(-13, 0.4, z, 0.3, 2, 0.3, "#49362c");
}
box(-17, 1, 6, 3, 4, 5, "#c38b54");
box(-17, 5, 6, 3.8, 1, 5.8, "#894431");
for (const x of [12, 38]) {
  box(x, -2, 125, 2.2, 12, 2, "#827f65");
  box(x, 9, 125, 3, 1.4, 2.5, "#97967b");
}
box(25, 10, 125, 14, 2, 2, "#8e9076");
box(168, 0, 124, 3, 13, 3, "#e1c49b");
box(168, 13, 124, 3.6, 2, 3.6, "#ad543c");
/** @param {HTMLCanvasElement} canvas @param {import("../types.js").DisplayRider} self @param {import("../types.js").DisplayRider[]} riders @param {number} time @param {number} seed */
export function render(canvas, self, riders, time, seed) {
  const w = Math.round(canvas.clientWidth),
    h = Math.round(canvas.clientHeight);
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d")),
    s = self.state;
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.6);
  sky.addColorStop(0, "#68afc7");
  sky.addColorStop(0.8, "#f8d5a5");
  sky.addColorStop(1, "#58a8ad");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const sx = Math.sin(s.yaw),
    sz = Math.cos(s.yaw),
    cx = s.x - 8 * sx,
    cz = s.z - 8 * sz,
    cy = s.y + 4.4,
    f = Math.min(w * 0.8, h * 1.15);
  /** @type {{pts:Point2[], color:string, depth:number}[]} */
  const polygons = [];
  /** @param {Point3} point @returns {Point3} */
  function camera([x, y, z]) {
    const dx = x - cx,
      dz = z - cz,
      forward = dx * sx + dz * sz,
      up = y - cy;
    return [
      dx * sz - dz * sx,
      up * 0.982 + forward * 0.19,
      forward * 0.982 - up * 0.19,
    ];
  }
  /** @param {Point3} point @returns {Point2} */
  function screen([x, y, z]) {
    return [w / 2 + (x * f) / z, h * 0.48 - (y * f) / z];
  }
  /** @param {Point3[]} points @param {string} color */
  function poly(points, color) {
    const v = points.map(camera),
      clipped = [];
    for (const [i, a] of v.entries()) {
      const b = /** @type {Point3} */ (v[(i + 1) % v.length]);
      if (a[2] >= 0.7) clipped.push(a);
      if (a[2] >= 0.7 !== b[2] >= 0.7) {
        const t = (0.7 - a[2]) / (b[2] - a[2]);
        /** @param {0|1|2} axis */
        const mix = axis => a[axis] + t * (b[axis] - a[axis]);
        clipped.push(/** @type {Point3} */ ([mix(0), mix(1), mix(2)]));
      }
    }
    if (clipped.length < 3) return;
    const pts = clipped.map(screen);
    if (
      pts.every((p) => p[0] < 0) ||
      pts.every((p) => p[0] > w) ||
      pts.every((p) => p[1] > h)
    )
      return;
    polygons.push({
      pts,
      color,
      depth: clipped.reduce((sum, p) => sum + p[2], 0) / clipped.length,
    });
  }
  /** @param {number} x @param {number} z @returns {Point3} */
  const waterPoint = (x, z) => [x, wave(x, z, time, seed), z];
  const tile = 5,
    ax = Math.floor(cx / tile) * tile,
    az = Math.floor(cz / tile) * tile;
  for (let x = ax - 90; x < ax + 90; x += tile)
    for (let z = az - 90; z < az + 90; z += tile) {
      if ((x - cx) * sx + (z - cz) * sz < -8) continue;
      /** @type {Ring} */
      const corners = [waterPoint(x, z), waterPoint(x + tile, z), waterPoint(x + tile, z + tile), waterPoint(x, z + tile)];
      const shade = Math.round(10 * (corners[1][1] - corners[3][1]));
      poly(corners, "rgb(26," + (145 + shade) + "," + (151 + shade) + ")");
    }
  for (const [v, c] of scenery) poly(v, c);
  /** @type {{px:number, py:number, text:string, color:string, size:number}[]} */
  const labels = [];
  /** @param {number} x @param {number} y @param {number} z @param {string} text @param {string} color @param {number} size */
  function label(x, y, z, text, color, size) {
    const v = camera([x, y, z]);
    if (v[2] < 1 || v[2] > 85) return;
    const [px, py] = screen(v);
    labels.push({
      px,
      py,
      text,
      color,
      size: Math.max(11, Math.min(size, (size * 18) / v[2])),
    });
  }
  for (const g of buoys) {
    const y = wave(g.x, g.z, time, seed),
      color = g.side < 0 ? "#eb673f" : "#9fe75b";
    /** @type {Point3[]} */
    const base = Array.from({ length: 6 }, (_, i) => [
      g.x + Math.sin((i * Math.PI) / 3) * 0.65,
      y,
      g.z + Math.cos((i * Math.PI) / 3) * 0.65,
    ]);
    base.forEach((v, i) =>
      poly([v, /** @type {Point3} */ (base[(i + 1) % 6]), [g.x, y + 1.6, g.z]], color),
    );
    label(g.x, y + 2.6, g.z, g.side < 0 ? "◀" : "▶", color, 29);
  }
  const g = /** @type {(typeof checkpoints)[number]} */ (checkpoints[s.next]);
  for (const side of [-1, 1]) {
    const x = g.x + g.nz * side * 14,
      z = g.z - g.nx * side * 14;
    poly(
      [
        [x, 0, z],
        [x + 0.22, 0, z],
        [x + 0.22, 5, z],
        [x, 5, z],
      ],
      "#fff1c1",
    );
    poly(
      [
        [x, 5, z],
        [x + g.nz * 2, 4.6, z - g.nx * 2],
        [x, 4, z],
      ],
      "#ffca62",
    );
  }
  for (const rider of riders) {
    const b = rider.state,
      fx = Math.sin(b.yaw),
      fz = Math.cos(b.yaw);
    /** @param {number} x @param {number} y @param {number} z @returns {Point3} */
    function local(x, y, z) {
      const by = y * Math.cos(b.bank) + x * Math.sin(b.bank),
        bx = x * Math.cos(b.bank) - y * Math.sin(b.bank);
      const py = by * Math.cos(b.pitch) + z * Math.sin(b.pitch),
        pz = z * Math.cos(b.pitch) - by * Math.sin(b.pitch);
      return [
        b.x + bx * fz + pz * fx,
        b.y + py + 0.18,
        b.z - bx * fx + pz * fz,
      ];
    }
    /** @param {Point3[]} v @param {string} c */
    function hull(v, c) {
      poly(
        v.map((p) => local(...p)),
        c,
      );
    }
    // Loft the hull through transverse sections. The rub rail follows both chines.
    /** @type {Point3[]} */
    const sections = [
      [-1.6, 0.68, 0.36],
      [-0.65, 0.85, 0.39],
      [0.65, 0.74, 0.6],
      [1.55, 0.43, 0.66],
      [1.95, 0.05, 0.63],
    ];
    for (let i = 1; i < sections.length; i++) {
      const [az, aw, ah] = /** @type {Point3} */ (sections[i - 1]),
        [bz, bw, bh] = /** @type {Point3} */ (sections[i]);
      for (const side of [-1, 1]) {
        const a = side * aw,
          d = side * bw;
        hull(
          [
            [a * 0.68, -0.08, az],
            [d * 0.68, -0.08, bz],
            [d, bh - 0.12, bz],
            [a, ah - 0.12, az],
          ],
          "#274652",
        );
        hull(
          [
            [a, ah - 0.12, az],
            [d, bh - 0.12, bz],
            [d, bh, bz],
            [a, ah, az],
          ],
          "#e3aa42",
        );
        hull(
          [
            [a, ah, az],
            [d, bh, bz],
            [0, bh + 0.08, bz],
            [0, ah + 0.08, az],
          ],
          side < 0 ? "#d9e7da" : "#b1ceca",
        );
      }
    }
    hull(
      [
        [-0.68, 0.36, -1.6],
        [0.68, 0.36, -1.6],
        [0.46, -0.08, -1.6],
        [-0.46, -0.08, -1.6],
      ],
      "#394d51",
    );
    /** @param {number} x @param {number} y @param {number} z @param {number} width @param {number} height @param {number} depth @param {string} side */
    function block(x, y, z, width, height, depth, side, top = side) {
      const low = ring(x, y, z, width, depth), high = ring(x, y + height, z, width, depth);
      for (const [i, next] of edges)
        hull([low[i], low[next], high[next], high[i]], side);
      hull(high, top);
    }
    block(0, 0.44, -0.43, 0.34, 0.21, 0.76, "#3b4548", "#555d57");
    block(0, 0.66, 0.68, 0.22, 0.38, 0.27, "#30505a", "#57767b");
    block(0, 1.02, 0.58, 0.55, 0.09, 0.07, "#333f44");
    const jacket = classes[rider.class ?? ""] || "#cb9c45";
    for (const side of [-1, 1]) {
      block(side * 0.37, 0.43, -0.23, 0.13, 0.35, 0.32, "#353f49");
      block(side * 0.42, 0.36, -0.57, 0.14, 0.12, 0.19, "#222f36");
      block(side * 0.37, 1.01, 0.04, 0.12, 0.22, 0.25, jacket);
      block(side * 0.42, 1.02, 0.36, 0.085, 0.12, 0.19, "#b67e59");
    }
    block(0, 0.67, -0.23, 0.29, 0.26, 0.25, "#4e5556");
    block(0, 0.87, -0.16, 0.33, 0.51, 0.22, jacket);
    for (const side of [-1, 1])
      block(side * 0.19, 0.93, -0.39, 0.04, 0.43, 0.02, "#3a4b4d");
    block(0, 1.38, -0.1, 0.19, 0.28, 0.19, "#bf8864");
    block(0, 1.54, -0.12, 0.22, 0.19, 0.22, "#345661", "#678795");
    if (b.speed > 3 && !b.air) {
      for (const side of [-1, 1]) {
        const length = Math.min(5, b.speed * 0.15);
        hull(
          [
            [side * 0.54, 0.04, -1.5],
            [side * 0.82, 0.06, -1.4],
            [side * (1 + length * 0.3), 0.02, -1.6 - length],
          ],
          "#b2ddcf",
        );
      }
    }
    label(b.x, b.y + 2.6, b.z, rider.name, "#fff5dc", 14);
  }
  polygons.sort((a, b) => b.depth - a.depth);
  for (const { pts, color } of polygons) {
    ctx.beginPath();
    ctx.moveTo(.../** @type {Point2} */ (pts[0]));
    for (const p of pts.slice(1)) ctx.lineTo(...p);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.textAlign = "center";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#25373a";
  for (const { px, py, text, color, size } of labels) {
    ctx.font = "bold " + size + "px system-ui";
    ctx.strokeText(text, px, py);
    ctx.fillStyle = color;
    ctx.fillText(text, px, py);
  }
}
