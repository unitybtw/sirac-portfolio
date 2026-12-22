// A small rigid-body world for a handful of oriented boxes: separating axes for the
// test, edge clipping for the contact points, sequential impulses for the answer.
// Units are CSS pixels and seconds. Mass follows area.

const GRAVITY = 2300;
const FRICTION = 0.45;
const BOUNCE = 0.28;
const STEP = 1 / 120;

export function makeBody({ x, y, w, h }) {
  const m = (w * h) / 1000;
  return { x, y, w, h, a: 0, vx: 0, vy: 0, va: 0, im: 1 / m, ii: 12 / (m * (w * w + h * h)), rest: 0 };
}

const cross = (ax, ay, bx, by) => ax * by - ay * bx;

function corners(b) {
  const c = Math.cos(b.a);
  const s = Math.sin(b.a);
  const hw = b.w / 2;
  const hh = b.h / 2;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => [b.x + x * c - y * s, b.y + x * s + y * c]);
}

// the axis of `a` along which `b` sinks in least; null when they are apart
function leastOverlap(a, pa, pb) {
  let best = null;
  for (let i = 0; i < 4; i++) {
    const [x0, y0] = pa[i];
    const [x1, y1] = pa[(i + 1) % 4];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const nx = (y1 - y0) / len;
    const ny = -(x1 - x0) / len;
    let depth = -Infinity;
    for (const [px, py] of pb) depth = Math.max(depth, -((px - x0) * nx + (py - y0) * ny));
    if (depth <= 0) return null;
    if (!best || depth < best.depth) best = { depth, nx, ny, i };
  }
  return best;
}

// contacts between two boxes; the normal points from a to b
function collide(a, b, out) {
  if (Math.hypot(a.x - b.x, a.y - b.y) > (Math.hypot(a.w, a.h) + Math.hypot(b.w, b.h)) / 2) return;
  const pa = corners(a);
  const pb = corners(b);
  const oa = leastOverlap(a, pa, pb);
  if (!oa) return;
  const ob = leastOverlap(b, pb, pa);
  if (!ob) return;
  const flip = ob.depth < oa.depth - 0.05;
  const ref = flip ? ob : oa;
  const pr = flip ? pb : pa;
  const pi = flip ? pa : pb;
  // the other box's edge that faces the reference one the most
  let edge = 0;
  let most = Infinity;
  for (let i = 0; i < 4; i++) {
    const [x0, y0] = pi[i];
    const [x1, y1] = pi[(i + 1) % 4];
    const d = ((y1 - y0) * ref.nx - (x1 - x0) * ref.ny) / Math.hypot(x1 - x0, y1 - y0);
    if (d < most) { most = d; edge = i; }
  }
  let seg = [pi[edge], pi[(edge + 1) % 4]];
  const [r0, r1] = [pr[ref.i], pr[(ref.i + 1) % 4]];
  const tx = -ref.ny;
  const ty = ref.nx;
  const lim = [r0, r1].map(([x, y]) => x * tx + y * ty);
  const lo = Math.min(...lim);
  const hi = Math.max(...lim);
  const clip = (points, side, at) => {
    const d = points.map(([x, y]) => side * (x * tx + y * ty - at));
    if (d[0] < 0 && d[1] < 0) return [];
    if (d[0] >= 0 && d[1] >= 0) return points;
    const t = d[0] / (d[0] - d[1]);
    const mid = [points[0][0] + (points[1][0] - points[0][0]) * t, points[0][1] + (points[1][1] - points[0][1]) * t];
    return d[0] >= 0 ? [points[0], mid] : [mid, points[1]];
  };
  seg = clip(seg, 1, lo);
  if (seg.length) seg = clip(seg, -1, hi);
  for (const [x, y] of seg) {
    const depth = -((x - r0[0]) * ref.nx + (y - r0[1]) * ref.ny);
    if (depth > 0) out.push({ a, b, x, y, depth, nx: flip ? -ref.nx : ref.nx, ny: flip ? -ref.ny : ref.ny, jn: 0, jt: 0 });
  }
}

const WALL = { x: 0, y: 0, vx: 0, vy: 0, va: 0, im: 0, ii: 0 };

function prepare(c) {
  c.ax = c.x - c.a.x; c.ay = c.y - c.a.y;
  c.bx = c.x - c.b.x; c.by = c.y - c.b.y;
  const mass = (nx, ny) => c.a.im + c.b.im + cross(c.ax, c.ay, nx, ny) ** 2 * c.a.ii + cross(c.bx, c.by, nx, ny) ** 2 * c.b.ii;
  c.mn = mass(c.nx, c.ny);
  c.mt = mass(-c.ny, c.nx);
  const vn = speed(c, c.nx, c.ny);
  c.goal = (vn < -90 ? -vn * BOUNCE : 0) + Math.min(260, Math.max(0, c.depth - 0.6) * 22);
}
function speed({ a, b, ax, ay, bx, by }, nx, ny) {
  return (b.vx - b.va * by - a.vx + a.va * ay) * nx + (b.vy + b.va * bx - a.vy - a.va * ax) * ny;
}
function push(c, nx, ny, j) {
  const { a, b } = c;
  a.vx -= nx * j * a.im; a.vy -= ny * j * a.im; a.va -= cross(c.ax, c.ay, nx, ny) * j * a.ii;
  b.vx += nx * j * b.im; b.vy += ny * j * b.im; b.va += cross(c.bx, c.by, nx, ny) * j * b.ii;
}

function substep(bodies, room, grab) {
  for (const b of bodies) {
    b.vy += GRAVITY * STEP;
    b.va *= 0.995;
  }
  if (grab) {
    // a soft spring between the cursor and the spot that was picked up
    const { body: b } = grab;
    const c = Math.cos(b.a);
    const s = Math.sin(b.a);
    const rx = grab.lx * c - grab.ly * s;
    const ry = grab.lx * s + grab.ly * c;
    const k = 0.22 / STEP;
    const tvx = (grab.x - b.x - rx) * k * 0.45;
    const tvy = (grab.y - b.y - ry) * k * 0.45;
    const inv = b.im + (rx * rx + ry * ry) * b.ii;
    const jx = ((tvx - (b.vx - b.va * ry)) / inv) * 0.6;
    const jy = ((tvy - (b.vy + b.va * rx)) / inv) * 0.6;
    b.vx += jx * b.im; b.vy += jy * b.im;
    b.va = (b.va + cross(rx, ry, jx, jy) * b.ii) * 0.96;
  }
  const contacts = [];
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    for (let k = i + 1; k < bodies.length; k++) collide(b, bodies[k], contacts);
    for (const [x, y] of corners(b)) {
      if (y > room.bottom) contacts.push({ a: WALL, b, x, y, depth: y - room.bottom, nx: 0, ny: -1, jn: 0, jt: 0 });
      if (x < room.left) contacts.push({ a: WALL, b, x, y, depth: room.left - x, nx: 1, ny: 0, jn: 0, jt: 0 });
      if (x > room.right) contacts.push({ a: WALL, b, x, y, depth: x - room.right, nx: -1, ny: 0, jn: 0, jt: 0 });
      if (y < room.top) contacts.push({ a: WALL, b, x, y, depth: room.top - y, nx: 0, ny: 1, jn: 0, jt: 0 });
    }
  }
  contacts.forEach(prepare);
  for (let n = 0; n < 10; n++) {
    for (const c of contacts) {
      const jn = Math.max(0, c.jn + (c.goal - speed(c, c.nx, c.ny)) / c.mn);
      push(c, c.nx, c.ny, jn - c.jn);
      c.jn = jn;
      const max = FRICTION * c.jn;
      const jt = Math.max(-max, Math.min(max, c.jt - speed(c, -c.ny, c.nx) / c.mt));
      push(c, -c.ny, c.nx, jt - c.jt);
      c.jt = jt;
    }
  }
  for (const b of bodies) {
    const v = Math.hypot(b.vx, b.vy);
    if (v > 2600) { b.vx *= 2600 / v; b.vy *= 2600 / v; }
    b.va = Math.max(-22, Math.min(22, b.va));
    if (v < 40 && Math.abs(b.va) < 0.8) { b.vx *= 0.93; b.vy *= 0.93; b.va *= 0.9; } // let a pile settle
    b.x += b.vx * STEP; b.y += b.vy * STEP; b.a += b.va * STEP;
    b.rest = v < 24 && Math.abs(b.va) < 0.4 ? b.rest + STEP : 0;
  }
}

// advance the world by `dt`; returns true once everything has come to rest
export function simulate(world, dt) {
  world.left = Math.min(0.05, (world.left || 0) + dt);
  while (world.left >= STEP) {
    substep(world.bodies, world.room, world.grab);
    world.left -= STEP;
  }
  return !world.grab && world.bodies.every((b) => b.rest > 0.5);
}
