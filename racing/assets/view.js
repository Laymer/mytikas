import { course, buoys, checkpoints, wave } from "./course.js";
import { classes } from "/roster.js";

const scenery = [];
function box(x, y, z, w, h, d, color) {
  const ring = (at) =>
    [
      [-w, -d],
      [w, -d],
      [w, d],
      [-w, d],
    ].map(([a, b]) => [x + a, y + at, z + b]);
  const low = ring(0),
    high = ring(h);
  for (let i = 0; i < 4; i++)
    scenery.push([
      [low[i], low[(i + 1) % 4], high[(i + 1) % 4], high[i]],
      color,
    ]);
  scenery.push([high, color]);
}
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
  const [x, z] = course[i],
    [bx, bz] = course[(i + 1) % course.length],
    g = buoys[i];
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
export function render(canvas, self, riders, time, seed) {
  const w = Math.round(canvas.clientWidth),
    h = Math.round(canvas.clientHeight);
  if (!w || !h) return;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d"),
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
  const polygons = [];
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
  function screen([x, y, z]) {
    return [w / 2 + (x * f) / z, h * 0.48 - (y * f) / z];
  }
  function poly(points, color) {
    const v = points.map(camera),
      clipped = [];
    for (let i = 0; i < v.length; i++) {
      const a = v[i],
        b = v[(i + 1) % v.length];
      if (a[2] >= 0.7) clipped.push(a);
      if (a[2] >= 0.7 !== b[2] >= 0.7) {
        const t = (0.7 - a[2]) / (b[2] - a[2]);
        clipped.push(a.map((n, j) => n + t * (b[j] - n)));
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
  const tile = 5,
    ax = Math.floor(cx / tile) * tile,
    az = Math.floor(cz / tile) * tile;
  for (let x = ax - 90; x < ax + 90; x += tile)
    for (let z = az - 90; z < az + 90; z += tile) {
      if ((x - cx) * sx + (z - cz) * sz < -8) continue;
      const corners = [
        [x, z],
        [x + tile, z],
        [x + tile, z + tile],
        [x, z + tile],
      ].map(([x, z]) => [x, wave(x, z, time, seed), z]);
      const shade = Math.round(10 * (corners[1][1] - corners[3][1]));
      poly(corners, "rgb(26," + (145 + shade) + "," + (151 + shade) + ")");
    }
  for (const [v, c] of scenery) poly(v, c);
  const labels = [];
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
    const base = Array.from({ length: 6 }, (_, i) => [
      g.x + Math.sin((i * Math.PI) / 3) * 0.65,
      y,
      g.z + Math.cos((i * Math.PI) / 3) * 0.65,
    ]);
    base.forEach((v, i) =>
      poly([v, base[(i + 1) % 6], [g.x, y + 1.6, g.z]], color),
    );
    label(g.x, y + 2.6, g.z, g.side < 0 ? "◀" : "▶", color, 29);
  }
  const g = checkpoints[s.next];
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
    function hull(v, c) {
      poly(
        v.map((p) => local(...p)),
        c,
      );
    }
    const nose = [0, 0.5, 2],
      left = [-0.8, 0.25, -1.5],
      right = [0.8, 0.25, -1.5],
      keel = [0, -0.3, -1.2],
      seat = [0, 0.7, -0.3];
    for (const [v, c] of [
      [[nose, left, keel], "#263f47"],
      [[nose, right, keel], "#303f44"],
      [[nose, left, seat], "#e9b958"],
      [[nose, right, seat], "#ffe19a"],
      [[seat, left, right], "#483731"],
    ])
      hull(v, c);
    function solid(y, width, height, depth, color) {
      const ring = (dy) =>
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([x, z]) => [x * width, y + dy, z * depth - 0.3]);
      const a = ring(0),
        b = ring(height);
      for (let i = 0; i < 4; i++)
        hull([a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]], color);
      hull(b, color);
    }
    solid(0.53, 0.36, 0.83, 0.28, classes[rider.class] || "#cb9c45");
    solid(1.36, 0.23, 0.46, 0.22, "#bb835a");
    label(b.x, b.y + 2.6, b.z, rider.name, "#fff5dc", 14);
  }
  polygons.sort((a, b) => b.depth - a.depth);
  for (const { pts, color } of polygons) {
    ctx.beginPath();
    ctx.moveTo(...pts[0]);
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
