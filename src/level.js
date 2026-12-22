// The route. Everything the player can stand on is an axis-aligned box; everything they can grip is a "hold".
import * as THREE from 'three';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { layoutWall, buildWall } from './brickwall.js';
import { rng, noise3, fbm, rockMaterial, windMaterial } from './gfx.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Grip strength lost per second (negative rests the hand) against the depth of the lip in metres. Shallow edges burn out fast.
const DRAIN = [[0.035, 0.42], [0.05, 0.27], [0.075, 0.165], [0.1, 0.1], [0.13, 0.05], [0.165, 0], [0.2, -0.12]];
export function drainFor(depth) {
  if (depth <= DRAIN[0][0]) return DRAIN[0][1];
  for (let i = 1; i < DRAIN.length; i++) { const [d1, v1] = DRAIN[i], [d0, v0] = DRAIN[i - 1]; if (depth < d1) return v0 + (v1 - v0) * (depth - d0) / (d1 - d0); }
  return DRAIN.at(-1)[1];
}
const FIXED = { ledge: -0.12, bar: 0.03, bell: 0 };

// ---- solid boxes: x0,x1, z0,z1, top. `face`: above this height the walls stay true to the box so holds sit flush.
const DEEP = -48;
export const boxes = [];
const B = (x0, x1, z0, z1, top, o = {}) => {
  const b = { x0, x1, z0, z1, y1: top, y0: o.bottom ?? DEEP, face: o.face ?? top - 1.2, mat: 'rock', grass: 1, ledges: '', ...o };
  boxes.push(b); return b;
};
// 1. The causeway
B(-8, 7, -6, 6, 0, { mat: 'stone', slab: 1.6, ledges: 'E', grass: 0.6 });
B(9.6, 17, -3, 3, 0, { ledges: 'WE' });
B(19.8, 27.6, -2.6, 2.6, 0.4, { mat: 'stone', slab: 1.4, ledges: 'WE', grass: 0.5 });
B(24.7, 25.8, -2.6, 2.6, 3.0, { bottom: 1.5, mat: 'stone', grass: 0, lintel: true, ledges: 'W' });
B(30, 42, -8, 6, 1, { ledges: 'W' });
// 2. First wall
const WALL1 = B(30, 42, -20, -8, 10, { face: 0, brick: 'SEW', ledges: 'SE' });
// 3. Wall run and poles
B(43.6, 77, -19, -16, 17.5, { face: 7, relief: 0.5 });
B(53, 62, -16, -9, 9, { ledges: 'WE' });
B(78, 90, -14.8, -4, 10, { ledges: 'WS' });
// 4. The crimp face
const WALL2 = B(78, 90, -16, -14.8, 17.5, { face: 9, brick: 'S', ledges: 'S', grass: 0 });
const WALL3 = B(78, 90, -30, -16, 26, { face: 9, brick: 'SW', ledges: 'SW' });
// 5. Stepping spires and the bell tower
B(70, 73.6, -26, -22.4, 26.5, { ledges: 'NESW' });
B(62, 65.6, -27.6, -24, 27.2, { ledges: 'NESW' });
B(55, 57.6, -28, -20, 28, { ledges: 'E' });
const TOWER = B(43, 55, -30, -18, 44, { face: 27, brick: 'ES', ledges: 'E' });

// ---- holds
export const holds = [];
const hold = (p, n, type, o = {}) => {
  const h = { p, n, type, drain: FIXED[type], active: true, timer: 0, ...o };
  h.t = o.t ?? V(0, 1, 0).cross(n).normalize(); h.id = holds.length; holds.push(h); return h;
};
// Good holds along the route: [position along the wall, height, size, crumbles]. Two in five are missing or sunken bricks, gripped by the sill.
const SIZE = { s: [3, 0.2], e: [2, 0.135], c: [1, 0.075] };
export const walls = [];
const face = (box, side, foot, list = []) => {
  const wall = layoutWall({ box, side, foot, route: list.map(([u, y, k, crumble], i) => ({ key: [u, y], u, y, units: SIZE[k][0], depth: SIZE[k][1], crumble: !!crumble, inset: !crumble && i % 5 % 2 === 1 })) });
  for (const l of wall.lips) {
    const type = l.depth >= 0.165 ? 'shelf' : l.depth >= 0.09 ? 'edge' : 'crimp';
    l.hold = hold(V(...l.p), V(...l.n), type, { hw: l.units === 1 ? 0.075 : l.width / 2, depth: l.depth, drain: drainFor(l.depth), plane: wall.S.at * (l.n[0] + l.n[2]), crumble: !!l.spec?.crumble, key: l.spec?.key });
  }
  walls.push(wall);
};
face(WALL1, 'S', 0.7, [
  [36, 2.8, 's'], [36.5, 3.4, 'e'], [35.9, 4, 's'], [36.5, 4.6, 'e'], [36, 5.2, 's'], [36.6, 5.8, 'e'], [36.1, 6.4, 's'], [36.7, 7, 'e'], [36.2, 7.6, 'e'], [36.8, 8.2, 's'], [36.3, 8.8, 'e'], [36.9, 9.4, 'e'],
  [32.7, 2.8, 'e'], [33.2, 3.4, 'c'], [32.7, 4, 'e'], [33.2, 4.6, 'c'], [32.7, 5.2, 'e'], [33.2, 5.8, 'c'], [32.8, 6.4, 'e'], [33.3, 7, 'c'], [32.8, 7.6, 'e'], [33.3, 8.2, 'c'], [32.8, 8.8, 'e'], [33.3, 9.4, 'c'],
]);
face(WALL2, 'S', 9.7, [
  [84, 11.8, 'e'], [84.5, 12.4, 'e'], [83.9, 13, 'c'], [84.4, 13.6, 'e'], [83.9, 14.2, 'c'], [84.4, 14.8, 'c'], [83.8, 15.4, 'e'], [84.3, 16, 'c'], [83.8, 16.6, 'e'], [84.5, 16.9, 'e'],
  [80, 11.8, 's'], [80.6, 12.4, 'e'], [80, 13, 's'], [80.6, 13.6, 'e'], [80, 14.2, 's'], [80.6, 14.8, 'e'], [80, 15.4, 's'], [80.6, 16, 'e'], [80, 16.6, 's'], [80.8, 16.9, 'e'],
]);
face(WALL3, 'S', 17.2, [
  [88, 19.4, 'e'], [87.4, 20, 'e'], [87.9, 20.3, 'c'], [86.9, 20.3, 'c'], [87.3, 20.6, 'c'], [86.3, 20.3, 'e'], [86.8, 20.9, 'c'], [85.7, 20.6, 'c'], [86.2, 21.2, 'c'],
  [85.2, 21.2, 'e', 1], [85.7, 21.8, 'c', 1], [85.1, 22.4, 'e'], [85.6, 22.7, 'c'], [85, 23, 's'], [85, 24.5, 's'], [85.5, 25.1, 'e'], [85, 25.4, 'e'],
]);
face(TOWER, 'E', 26.6, [
  [-24, 29.9, 'e'], [-24.5, 30.5, 'c'], [-23.9, 31.1, 'e'], [-24.4, 31.7, 'c'], [-23.7, 32.3, 'e'], [-24.1, 32.6, 'c'], [-23, 32.6, 'c'], [-23.5, 33.2, 'e'], [-22.6, 33.2, 's'],
  [-23.1, 33.8, 'c', 1], [-22.5, 34.4, 'e', 1], [-23.1, 35, 'c'], [-22.6, 35.6, 'e'], [-23.2, 36.2, 'c'], [-22.8, 36.8, 's'],
  [-23, 38.3, 's'], [-23.6, 38.9, 'c'], [-23, 39.5, 'e'], [-23.6, 40.1, 'e', 1], [-23.1, 40.7, 'c'], [-23.7, 41.3, 'e'], [-23.2, 41.9, 'c'], [-23.8, 42.5, 'e'], [-23.3, 43.1, 'c'], [-23.9, 43.4, 'e'],
]);
// the other faces are laid the same way, with no marked route
face(WALL1, 'E', 0.4); face(WALL1, 'W', 0.4); face(WALL3, 'W', 9.4); face(TOWER, 'S', 26.6);
for (const x of [65.6, 70, 74.4]) hold(V(x, 12.3, -12.9), V(0, 0, 0), 'bar', { t: V(0, 0, 1), hw: 2.4 });
export const BELL = V(48.5, 47.2, -24);
hold(V(48.5, 45.55, -24), V(0, 0, 0), 'bell', { t: V(0, 1, 0), hw: 0.3 });
// top edges of platforms; brick walls finish in a coping that stands slightly proud
for (const b of boxes) for (const s of b.ledges) {
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, laid = b.brick?.includes(s), o = laid ? 0.065 : 0, y = b.y1 + (laid ? 0.015 : 0), box = laid ? null : b;
  const [p, n, hw] = { E: [V(b.x1 + o, y, cz), V(1, 0, 0), b.z1 - b.z0], W: [V(b.x0 - o, y, cz), V(-1, 0, 0), b.z1 - b.z0], S: [V(cx, y, b.z1 + o), V(0, 0, 1), b.x1 - b.x0], N: [V(cx, y, b.z0 - o), V(0, 0, -1), b.x1 - b.x0] }[s];
  hold(p, n, 'ledge', { hw: hw / 2, box, plane: p.dot(n) - o });
}

const E = -Math.PI / 2, W = Math.PI / 2;
export const checkpoints = [
  { p: V(-4, 0, 0), yaw: E, r: 0, name: 'The causeway' },
  { p: V(34, 1, -2), yaw: -0.5, r: 5, name: 'First wall' },
  { p: V(39.5, 10, -13), yaw: E, r: 4.5, name: 'The long wall' },
  { p: V(80.5, 10, -10), yaw: -0.6, r: 5, name: 'Crimp face' },
  { p: V(87.6, 17.5, -15.4), yaw: 0, r: 2.6, name: 'The traverse' },
  { p: V(81, 26, -23.5), yaw: W, r: 5, name: 'Stepping spires' },
  { p: V(56.6, 28, -24), yaw: W, r: 2.4, name: 'Bell tower' },
];
export const coins = [
  V(13.3, 2.2, 0), V(25.2, 1.1, 0), V(33.3, 9.3, -7.3), V(48.5, 11.9, -15.4), V(67.8, 12.9, -12.9),
  V(80.1, 15.6, -14.1), V(85.7, 21.4, -15.3), V(67.8, 28.9, -25), V(55.8, 38.6, -23),
];
// [min corner, max corner, tip id]
export const tips = [
  [V(-9, -1, -7), V(3, 4, 7), 'move'], [V(3, -1, -7), V(19, 5, 7), 'jump'], [V(19, -1, -4), V(28, 5, 4), 'slide'],
  [V(30, 0, -9), V(42, 3.4, 6), 'grip'], [V(30, 3.4, -9), V(42, 9.9, -6), 'climb'], [V(36, 9.8, -21), V(45, 13, -7), 'wallrun'],
  [V(53, 8.8, -17), V(63, 12, -8), 'swing'], [V(78, 9.5, -15), V(91, 12, -3), 'strength'], [V(78, 17.4, -16.5), V(91, 19, -14.5), 'traverse'],
  [V(83, 21, -16.5), V(86, 24, -14.5), 'dyno'], [V(76, 25.8, -31), V(91, 29, -16), 'spires'], [V(43, 43.8, -31), V(55, 48, -17), 'bell'],
];

// ================= visuals =================
function rockBox(b) {
  if (b.brick) { const k = s => b.brick.includes(s) ? 0.35 : 0; b = { ...b, x0: b.x0 + k('W'), x1: b.x1 - k('E'), z0: b.z0 + k('N'), z1: b.z1 - k('S') }; }   // make room for the modelled bricks
  const sx = b.x1 - b.x0, sz = b.z1 - b.z0, low = b.y0 < -20 ? -31 : b.y0, sy = b.y1 - low;
  const step = b.face < b.y1 - 1.5 ? 0.46 : 0.62, n = v => Math.max(2, Math.min(90, Math.round(v / step)));
  let g = new THREE.BoxGeometry(sx, sy, sz, n(sx), n(sy), n(sz));
  g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g, 1e-4);
  const p = g.attributes.position, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, r = 0.14;
  const hx = sx / 2, hz = sz / 2, slab = b.slab && b.y1 - b.slab;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i) + (b.y1 + low) / 2, z = p.getZ(i);
    const top = y > b.y1 - 1e-3, side = Math.abs(x) > hx - 1e-3 || Math.abs(z) > hz - 1e-3;
    // round the corners
    const qx = Math.max(-hx + r, Math.min(hx - r, x)), qz = Math.max(-hz + r, Math.min(hz - r, z)), qy = Math.min(b.y1 - r, y);
    const dx = x - qx, dy = y - qy, dz = z - qz, l = Math.hypot(dx, dy, dz);
    if (l > 1e-4) { x = qx + dx / l * r; y = qy + dy / l * r; z = qz + dz / l * r; }
    const wx = x + cx, wz = z + cz;
    if (top && !side) y += (noise3(wx * 0.9, 5, wz * 0.9) - 0.5) * 0.05;
    if (side) {
      const strata = noise3(3, y * 1.7, 9) * 0.5 + noise3(wx * 0.5, y * 3.1, wz * 0.5) * 0.5;
      const lumps = fbm(wx * 0.55, y * 0.4, wz * 0.55);
      let inset = b.lintel ? strata * 0.06 : (strata * 0.10 + lumps * 0.12 - 0.05) * Math.min(1, (b.y1 - y) * 2 + 0.15);
      if (b.brick && y > b.face) inset = strata * 0.015;
      else if (!b.lintel && !b.slab && y > b.face - 1) {    // buttresses and fissures
        const u = noise3(wx * 0.42 + 7, y * 0.07, wz * 0.42) * 0.7 + noise3(wx * 1.3, y * 0.16 + 4, wz * 1.3) * 0.3, step = Math.round(u * 5) / 5 * 0.6 + u * 0.4;
        inset += Math.max(0, 0.62 - step) * (b.relief ?? 2.4) * Math.min(1, Math.max(0, (b.y1 - y - 0.25) / 1.4));
      }
      if (slab !== undefined && y > slab) inset = strata * 0.05;
      else if (y < b.face) {   // eroded below the playable part
        const depth = b.face - y, reach = Math.min(hx, hz);
        inset += Math.min(1, depth / 7) * reach * (0.62 * fbm(wx * 0.13, y * 0.09, wz * 0.13) + 0.22 * strata) * 0.95 + (b.slab ? 0.35 : 0);
        inset -= Math.max(0, depth - 16) * 0.12;
      }
      const m = Math.max(Math.abs(x) / hx, Math.abs(z) / hz) || 1, ex = Math.abs(x) / hx >= m - 0.02, ez = Math.abs(z) / hz >= m - 0.02;
      if (ex) x -= Math.sign(x) * inset; if (ez) z -= Math.sign(z) * inset;
    }
    p.setXYZ(i, x + cx, y, z + cz);
  }
  g.computeVertexNormals(); return g;
}

const tube = (pts, r, seg = 24, rad = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, rad);

// Generator: yields between steps so the loading bar can move and the tab never freezes.
export function* buildLevel(scene) {
  const rock = rockMaterial(), stone = rockMaterial({ blocks: true, moss: 0.75 }), brickwork = rockMaterial({ wall: true, moss: 0 });
  const plaster = rockMaterial({ moss: 0.4, tint: 0xfff1e2 });
  const shade = m => { m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
  const R = rng(11);

  for (const b of boxes) { b.mesh = shade(new THREE.Mesh(rockBox(b), b.brick ? rockMaterial({ brick: true, top: b.y1, base: b.face + 0.5 }) : b.mat === 'stone' ? stone : rock)); yield; }

  for (const h of holds) if (h.box) h.surface = h.box.mesh;
  for (const w of walls) {
    const { geometry, loose } = buildWall(w); shade(new THREE.Mesh(geometry, brickwork));
    for (const [{ hold: h }, g] of loose) { h.mesh = shade(new THREE.Mesh(g, brickwork)); h.home = h.p.clone(); h.mesh.position.copy(h.p); }
    yield;
  }

  // poles
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a4a2c, roughness: 0.65 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x3b3230, roughness: 0.45, metalness: 0.8 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xffb648, roughness: 0.25, metalness: 1, emissive: 0x5a2c04 });
  const cyl = (r, l, m, p, axis) => { const c = shade(new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 16), m)); c.position.copy(p); if (axis === 'z') c.rotation.x = Math.PI / 2; if (axis === 'x') c.rotation.z = Math.PI / 2; return c; };
  for (const h of holds) if (h.type === 'bar') {
    const mid = h.p.clone(); mid.z -= 0.4; cyl(0.035, 6.1, wood, mid, 'z');
    for (const z of [-15.6, -10.45]) cyl(0.055, 0.12, iron, V(h.p.x, h.p.y, z), 'z');
    const wrap = cyl(0.039, 0.7, new THREE.MeshStandardMaterial({ color: 0xe8e2d8, roughness: 1 }), h.p.clone(), 'z'); wrap.castShadow = false;
  }

  // columns, arches and broken masonry
  const colGeo = h => {
    const pts = [[0.52, 0], [0.52, 0.18], [0.44, 0.22], [0.46, 0.34], [0.36, 0.42]], N = 10;
    for (let i = 0; i <= N; i++) pts.push([0.36 - 0.05 * (i / N) ** 1.6, 0.42 + (h - 1) * (i / N)]);
    pts.push([0.36, h - 0.5], [0.46, h - 0.32], [0.5, h - 0.3], [0.5, h - 0.02], [0, h]);
    const g = new THREE.LatheGeometry(pts.map(a => new THREE.Vector2(...a)), 48), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i); if (y < 0.44 || y > h - 0.55) continue;
      const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 - 0.07 * Math.abs(Math.sin(a * 8)); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k);
    }
    g.computeVertexNormals(); return g;
  };
  const solid = (x, z, y0, y1, w) => boxes.push({ x0: x - w, x1: x + w, z0: z - w, z1: z + w, y0, y1, hidden: true });
  const column = (x, y, z, h) => { const m = shade(new THREE.Mesh(colGeo(h), plaster)); m.position.set(x, y - 0.03, z); solid(x, z, y, y + h, 0.38); };
  const block = (x, y, z, sx, sy, sz, ry = 0) => {
    const m = shade(new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz, 4, 4, 4), stone)), p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 - 0.05 * noise3(p.getX(i) * 9 + x, p.getY(i) * 9, p.getZ(i) * 9 + z); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
    m.geometry.computeVertexNormals(); m.position.set(x, y + sy / 2, z); m.rotation.y = ry; return m;
  };
  const arch = (x, y, z, w, h, d) => {
    const s = new THREE.Shape(), t = 0.55, r = w / 2;
    s.moveTo(-r - t, 0); s.lineTo(-r, 0); s.lineTo(-r, h); s.absarc(0, h, r, Math.PI, 0, true); s.lineTo(r, 0); s.lineTo(r + t, 0); s.lineTo(r + t, h + r + 0.55); s.lineTo(-r - t, h + r + 0.55); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1, curveSegments: 20 });
    g.translate(0, 0, -d / 2); g.rotateY(Math.PI / 2);
    const m = shade(new THREE.Mesh(g, stone)); m.position.set(x, y, z);
    solid(x, z - r - t / 2, y, y + h, t / 2); solid(x, z + r + t / 2, y, y + h, t / 2);
  };
  for (const [x, z, h] of [[-6, -4.6, 5], [-2, -4.6, 5], [2, -4.6, 2.3], [-6, 4.6, 5], [-2, 4.6, 3.1], [2, 4.6, 5]]) column(x, 0, z, h);
  block(-4, 4.97, -4.6, 5, 0.5, 1.05); arch(5.4, 0, 0, 3.2, 2.7, 0.9);
  block(3.6, 0, -4.3, 0.9, 0.5, 0.7, 0.5); block(0.3, 0, 5.1, 1.1, 0.45, 0.6, -0.3);
  for (const z of [-2.2, 2.2]) { block(25.25, 0.4, z, 1.0, 1.1, 0.8); solid(25.25, z, 0.4, 1.5, 0.45); }
  column(40.8, 1, 4.6, 4); column(37, 1, 4.6, 4); block(38.9, 4.97, 4.6, 5, 0.5, 1.05); column(33, 1, 4.6, 1.8);
  for (const z of [-28, -26, -20.2]) column(88.6, 26, z, z === -26 ? 2 : 4.2);
  column(88.7, 10, -5.2, 3.8); column(88.7, 10, -8.6, 2.2);
  yield;

  // summit temple and bell
  const tx = BELL.x, tz = BELL.z;
  for (const a of [-1, 1]) for (const b of [-1, 1]) column(tx + a * 2.5, 44, tz + b * 2.5, 4.4);
  block(tx, 48.35, tz, 6.3, 0.45, 6.3);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xb5301c, roughness: 0.6, side: THREE.DoubleSide });
  const roof = (y, w, h) => {
    const n = 40, g = new THREE.PlaneGeometry(2, 2, n, n), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getY(i), m = Math.max(Math.abs(x), Math.abs(z)), c = Math.min(Math.abs(x), Math.abs(z));
      const u = Math.abs(x) > Math.abs(z) ? z : x;
      p.setXYZ(i, x * w, y + h * Math.pow(1 - m, 1.7) + 0.35 * Math.pow(m * c, 3) + 0.035 * Math.sin(u * w * 16), -z * w);
    }
    g.computeVertexNormals(); const r = shade(new THREE.Mesh(g, roofMat)); r.position.set(tx, 0, tz);
  };
  roof(48.6, 4.4, 1.9); block(tx, 50, tz, 2.6, 0.9, 2.6); roof(50.8, 2.4, 2.2);
  const fin = shade(new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [.22, 0], [.1, .2], [.26, .45], [.08, .7], [.12, .85], [.02, 1.6], [0, 1.6]].map(a => new THREE.Vector2(...a)), 20), gold)); fin.position.set(tx, 52.8, tz);
  const bell = new THREE.Group(); bell.position.set(tx, 48.2, tz); scene.add(bell);
  const bm = new THREE.Mesh(new THREE.LatheGeometry([[0, -.15], [.18, -.16], [.34, -.3], [.4, -.6], [.44, -1], [.62, -1.35], [.66, -1.42], [.58, -1.42], [.36, -1], [.3, -.5], [0, -.4]].map(a => new THREE.Vector2(...a)), 40), new THREE.MeshStandardMaterial({ color: 0xc08a3e, roughness: 0.32, metalness: 1 }));
  bm.castShadow = true; bell.add(bm);
  const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 2.2, 8), new THREE.MeshStandardMaterial({ color: 0xc63a22, roughness: 1 })); rope.position.y = -1.9; rope.castShadow = true; bell.add(rope);
  yield;

  // cloth: long banners and strings of pennants, vermilion against the stone
  const cloth = windMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide },
    'float sw=1.-uv.y;transformed+=normal*(sin(uT*2.1+position.y*1.6+modelMatrix[3].x)*.22+sin(uT*4.7+position.y*3.1+position.x*2.)*.07)*sw;');
  const red = new THREE.Color(0xc4301a), cream = new THREE.Color(0xf1e3cb);
  const banner = (x, y, z, w, h, ry) => {
    const g = new THREE.PlaneGeometry(w, h, 8, 28); g.translate(0, -h / 2, 0);
    const p = g.attributes.position, c = [];
    for (let i = 0; i < p.count; i++) {
      const v = -p.getY(i) / h, u = Math.abs(p.getX(i)) / w * 2; if (v > 0.99) p.setY(i, p.getY(i) + (1 - u) * w * 0.4);
      const k = (v > .05 && v < .075) || (Math.abs(v - .3) < .5 && Math.hypot(u, (v - .32) * h / w * 2) < .62 && Math.hypot(u, (v - .32) * h / w * 2) > .4) ? cream : red; c.push(k.r, k.g, k.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    const m = shade(new THREE.Mesh(g, cloth)); m.position.set(x, y, z); m.rotation.y = ry;
    const rod = shade(new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, w + .3, 8), wood)); rod.position.set(x, y, z); rod.rotation.set(0, ry, Math.PI / 2, 'YXZ');
  };
  banner(39.6, 9.2, -7.5, 1.3, 5.5, 0); banner(31.1, 9.2, -7.5, 1, 4.2, 0);
  banner(47, 16.4, -15.8, 1.5, 6, 0); banner(76, 16.6, -15.8, 1.2, 6, 0); banner(88.9, 25, -15.5, 1.2, 4.6, 0);
  banner(55.55, 42.6, -28.4, 1.5, 9, Math.PI / 2); banner(55.55, 42.6, -19.6, 1.5, 9, Math.PI / 2);
  banner(82, -1, -3.75, 2, 8, 0);
  const pennants = [], lines = [];
  const string = (a, b, sag, n) => {
    const at = t => a.clone().lerp(b, t).add(V(0, -sag * 4 * t * (1 - t), 0));
    lines.push(tube(Array.from({ length: 9 }, (_, i) => at(i / 8)), 0.012, 24, 4));
    for (let i = 1; i < n; i++) {
      const p = at(i / n), d = at((i + .5) / n).sub(p).setLength(.14), g = new THREE.BufferGeometry(), k = i % 3 ? red : cream;
      g.setAttribute('position', new THREE.Float32BufferAttribute([p.x - d.x, p.y, p.z - d.z, p.x + d.x, p.y, p.z + d.z, p.x, p.y - .42, p.z], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, .5, 0], 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute([k.r, k.g, k.b, k.r, k.g, k.b, k.r, k.g, k.b], 3));
      g.computeVertexNormals(); pennants.push(g);
    }
  };
  string(V(2, 5, 4.6), V(37, 5, 4.6), 3, 46); string(V(-6, 5, -4.6), V(-6, 5, 4.6), 1.2, 14);
  string(V(41.5, 10.2, -9), V(53.5, 9.2, -9.4), 2, 20); string(V(88.6, 30, -20.2), V(tx + 3, 48.6, tz + 3), 6, 60); string(V(40.8, 5, 4.6), V(88.7, 13.6, -5.2), 6, 64);
  shade(new THREE.Mesh(mergeGeometries(pennants), cloth)); shade(new THREE.Mesh(mergeGeometries(lines), iron));
  yield;

  // lantern shrines mark checkpoints
  checkpoints.forEach((c, i) => {
    if (!i) return;
    const off = { 1: [-3, 1.6], 2: [1.7, 3.6], 3: [-1.6, 4.6], 4: [1.9, 0.2], 5: [-2, 5], 6: [0.4, -3.4] }[i];
    const x = c.p.x + off[0], z = c.p.z + off[1], y = c.p.y;
    const g = new THREE.LatheGeometry([[0, 0], [.2, 0], [.2, .08], [.09, .14], [.08, .5], [.2, .58], [.2, .62], [0, .62]].map(a => new THREE.Vector2(...a)), 6);
    const cap = new THREE.LatheGeometry([[0, 1.12], [.05, 1.1], [.08, 1], [.3, .88], [.28, .85], [0, .85]].map(a => new THREE.Vector2(...a)), 6);
    const body = shade(new THREE.Mesh(mergeGeometries([g, cap]), plaster)); body.position.set(x, y, z);
    c.flame = new THREE.Mesh(new THREE.SphereGeometry(.09, 12, 10), new THREE.MeshBasicMaterial({ color: 0x55443a })); c.flame.position.set(x, y + .74, z); c.flame.scale.y = 1.3; scene.add(c.flame);
  });
  const discGeo = new THREE.TorusGeometry(.17, .035, 10, 32), dot = new THREE.SphereGeometry(.07, 14, 10), cg = mergeGeometries([discGeo, dot]);
  const coinMeshes = coins.map(p => { const m = new THREE.Mesh(cg, gold); m.position.copy(p); m.castShadow = true; scene.add(m); return m; });

  // wind-shaped pines
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x4a2f24, roughness: 1 }), trunks = [], tufts = [];
  const pine = (x, y, z, s, lean) => {
    const dir = V(Math.cos(lean), 0, Math.sin(lean)), at = (h, o) => V(x, y, z).addScaledVector(dir, o * s).add(V(0, h * s, 0));
    trunks.push(tube([at(-.2, 0), at(.7, .12), at(1.6, .02), at(2.4, .5), at(3.1, .8)], .11 * s, 20, 8));
    for (const [h, o, w] of [[3.2, .85, 1], [2.55, 1.5, .85], [2.1, -.55, .75], [1.6, .95, .6]]) {
      const c = at(h, o); trunks.push(tube([at(h - .7, o * .3), at(h - .2, o * .7), c], .045 * s, 8, 6));
      for (let i = 0; i < 95; i++) {
        const a = R() * 6.28, r = Math.sqrt(R()) * w * s, q = V(c.x + Math.cos(a) * r, c.y + (R() * .34 * (1 - (r / w / s) ** 2) + .02) * s, c.z + Math.sin(a) * r);
        tufts.push([q, (.13 + R() * .13) * s, R()]);
      }
    }
  };
  pine(-7, 0, 5.2, 1.5, .4); pine(15.9, 0, -2.2, 1.05, -.6); pine(31, 1, 3.6, 1.25, 2.6); pine(41, 10, -18.6, 1.6, -.2); pine(31.5, 10, -10, 1.3, 2);
  pine(61, 9, -10, 1.1, .7); pine(88.8, 10, -12.6, 1.3, .3); pine(79.3, 26, -29, 1.7, 2.6); pine(87, 26, -28.8, 1.4, .2); pine(44.4, 44, -19.2, 1.4, 1.6); pine(44.2, 44, -29, 1.2, 3.4); pine(71, 17.4, -17.6, 1.5, 1);
  shade(new THREE.Mesh(mergeGeometries(trunks), barkMat));
  const leafMat = windMaterial({ roughness: 0.9, flatShading: false }, 'transformed.y+=sin(uT*1.7+instanceMatrix[3].x*2.+instanceMatrix[3].z)*.18;transformed.x+=sin(uT*2.3+instanceMatrix[3].z*2.)*.12;');
  const spike = []; for (let i = 0; i < 9; i++) { const g = new THREE.ConeGeometry(.16, 1.5, 3, 1, true); g.translate(0, .6, 0); g.rotateZ(i ? .95 : 0); g.rotateY(i * .785); spike.push(g); }
  const inst = new THREE.InstancedMesh(mergeGeometries(spike), leafMat, tufts.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), C = new THREE.Color();
  tufts.forEach(([p, s, r], i) => { Q.setFromAxisAngle(V(0, 1, 0), r * 6); inst.setMatrixAt(i, M.compose(p, Q, V(s, s * .8, s))); inst.setColorAt(i, C.setHSL(.24 + r * .05, .36, .13 + r * .11)); });
  inst.frustumCulled = false; shade(inst);
  yield;

  // grass
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, -.34, .5, .1, .34, .5, .1, 0, 1, .42], 3));
  blade.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, .2, 0, 1, .2, 0, 1, .2, 0, 1, .2, 0, 1, .2], 3)); blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  const grassMat = windMaterial({ roughness: 1, side: THREE.DoubleSide }, 'float gs=sin(uT*2.2+instanceMatrix[3].x*.9+instanceMatrix[3].z*.7)+.5*sin(uT*5.1+instanceMatrix[3].x*3.);transformed.z+=gs*.16*position.y*position.y;');
  const spots = [];
  for (const b of boxes) {
    if (b.hidden || !b.grass) continue;
    const n = (b.x1 - b.x0) * (b.z1 - b.z0) * 95 * b.grass;
    for (let i = 0; i < n; i++) {
      const x = b.x0 + .1 + R() * (b.x1 - b.x0 - .2), z = b.z0 + .1 + R() * (b.z1 - b.z0 - .2);
      const e = Math.min(x - b.x0, b.x1 - x, z - b.z0, b.z1 - z), k = fbm(x * .5, 2, z * .5) + Math.max(0, .5 - e) * .3;
      if (k > .54 && R() < (k - .5) * 5) spots.push([x, b.y1 - .02, z, k]);
    }
  }
  const grass = new THREE.InstancedMesh(blade, grassMat, spots.length), EU = new THREE.Euler();
  spots.forEach(([x, y, z, k], i) => {
    Q.setFromEuler(EU.set((R() - .5) * .5, R() * 6.28, (R() - .5) * .5)); const s = .12 + R() * .2 + (k - .5) * .5;
    grass.setMatrixAt(i, M.compose(V(x, y, z), Q, V(.022, s, s))); grass.setColorAt(i, C.setHSL(.13 + R() * .07, .45, .22 + R() * .16));
  });
  grass.receiveShadow = true; grass.frustumCulled = false; scene.add(grass);
  yield;

  // distant spires
  for (let v = 0; v < 5; v++) {
    const g = new THREE.CylinderGeometry(1, 1, 1, 30, 58, false); g.deleteAttribute('uv'); g.deleteAttribute('normal');
    const gm = mergeVertices(g, 1e-4), p = gm.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) + .5, a = Math.atan2(p.getZ(i), p.getX(i)), r0 = Math.hypot(p.getX(i), p.getZ(i));
      const X = Math.cos(a), Z = Math.sin(a), n = fbm(X * 1.3 + v * 9, y * 4, Z * 1.3), s = noise3(v, y * 34, 1) * .6 + noise3(X * 2, y * 60, Z * 2) * .4;
      const cr = fbm(X * 5 + v, y * 2, Z * 5);
      const r = r0 * (.62 + n * .75 - s * .12 - Math.abs(cr - .5) * .5) * (1 - .25 * y) * Math.min(1, Math.pow(Math.max(0, 1 - y) * 14, .5) + .32);
      p.setXYZ(i, X * r, y + (n - .5) * .05 * (y > .97 ? 1 : 0), Z * r);
    }
    gm.computeVertexNormals();
    const im = new THREE.InstancedMesh(gm, rock, 13);
    for (let i = 0; i < 13; i++) {
      const near = i < 3, a = R() * 6.28 + v, d = near ? 75 + R() * 60 : 140 + R() * R() * 900, w = near ? 7 + R() * 8 : 14 + R() * 34 + d * .02;
      let x = 40 + Math.cos(a) * d, z = -12 + Math.sin(a) * d; const h = (near ? 45 : 60) + R() * (near ? 40 : 95) + d * .05;
      if (near && Math.cos(a) > .4 && Math.sin(a) > 0) x += 90;
      im.setMatrixAt(i, M.compose(V(x, -46, z), Q.setFromAxisAngle(V(0, 1, 0), R() * 6), V(w, h, w * (.7 + R() * .5))));
    }
    im.frustumCulled = false; scene.add(im); yield;
  }
  return { bell, coinMeshes };
}
