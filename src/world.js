// The registry every course fills and the simulation reads: solid boxes to stand on, holds to grip, brick faces to climb.
import * as THREE from 'three';
import { layoutWall } from './brickwall.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export const boxes = [], holds = [], walls = [], checkpoints = [], coins = [], tips = [], loose = [];

// ---- solid boxes: x0,x1, z0,z1, top. `face`: above this height the sides stay true to the box so holds sit flush.
const DEEP = -48;
export function addBox(x0, x1, z0, z1, top, o = {}) {
  const b = { x0, x1, z0, z1, y1: top, y0: o.bottom ?? DEEP, face: o.face ?? top - 1.2, mat: 'rock', grass: 1, ledges: '', ...o };
  boxes.push(b); return b;
}

// Grip strength lost per second (negative rests the hand) against the depth of the lip in metres. Shallow edges burn out fast.
const DRAIN = [[0.035, 0.42], [0.05, 0.27], [0.075, 0.165], [0.1, 0.1], [0.13, 0.05], [0.165, 0], [0.2, -0.12]];
export function drainFor(depth) {
  if (depth <= DRAIN[0][0]) return DRAIN[0][1];
  for (let i = 1; i < DRAIN.length; i++) { const [d1, v1] = DRAIN[i], [d0, v0] = DRAIN[i - 1]; if (depth < d1) return v0 + (v1 - v0) * (depth - d0) / (d1 - d0); }
  return DRAIN.at(-1)[1];
}
const FIXED = { ledge: -0.12, bar: 0.03, bell: 0 };

const slabs = new Map(), SLAB = 2;      // holds bucketed by height, so a tall course costs no more than a short one
export function addHold(p, n, type, o = {}) {
  const h = { p, n, type, drain: FIXED[type], active: true, timer: 0, ...o };
  h.t = o.t ?? V(0, 1, 0).cross(n).normalize(); h.id = holds.length; holds.push(h); if (h.crumble) loose.push(h);
  const k = Math.floor(p.y / SLAB); if (!slabs.has(k)) slabs.set(k, []); slabs.get(k).push(h); return h;
}
export function* holdsNear(y) { const k = Math.floor(y / SLAB); for (let i = k - 1; i <= k + 1; i++) yield* slabs.get(i) ?? []; }

// Kinds of hold a route can ask for. Each entry of a route is [position along the wall, height, kind, crumbles].
export const KINDS = {
  s: { units: 3, depth: 0.2 },      // long deep ledge, rests the hand, fits both hands
  e: { units: 2, depth: 0.135 },    // one brick
  c: { units: 1, depth: 0.075 },    // half brick
  p: { units: 1, depth: 0.075 },    // two-finger pocket
  t: { units: 2, depth: 0.075 },    // horizontal crevice for the fingertips
  k: { units: 1, depth: 0.075 },    // upright crack for the fingers
  n: { units: 1, depth: 0.075 },    // narrow upright stone to pinch
};
// Lay one face of a box in brick, from its top down to `foot`, around a marked route. Two in five plain route holds are recesses.
export function layFace(box, side, foot, route = []) {
  const wall = layoutWall({ box, side, foot, route: route.map(([u, y, kind, crumble], i) => ({ key: [u, y], u, y, kind, ...KINDS[kind], crumble: !!crumble, inset: 'sec'.includes(kind) && !crumble && i % 5 % 2 === 1 })) });
  for (const l of wall.lips) {
    const type = l.depth >= 0.165 ? 'shelf' : l.depth >= 0.09 ? 'edge' : 'crimp';
    l.hold = addHold(V(...l.p), V(...l.n), type, { hw: l.units === 1 ? 0.075 : l.width / 2, depth: l.depth, drain: drainFor(l.depth), plane: wall.S.at * (l.n[0] + l.n[2]), crumble: !!l.spec?.crumble, key: l.spec?.key });
  }
  walls.push(wall); return wall;
}
// Top edges of platforms become ledges to hang from; laid faces finish in a coping that stands slightly proud.
export function addLedges() {
  for (const b of boxes) for (const s of b.ledges) {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, laid = b.brick?.includes(s), o = laid ? 0.065 : 0, y = b.y1 + (laid ? 0.015 : 0), box = laid ? null : b;
    const [p, n, hw] = { E: [V(b.x1 + o, y, cz), V(1, 0, 0), b.z1 - b.z0], W: [V(b.x0 - o, y, cz), V(-1, 0, 0), b.z1 - b.z0], S: [V(cx, y, b.z1 + o), V(0, 0, 1), b.x1 - b.x0], N: [V(cx, y, b.z0 - o), V(0, 0, -1), b.x1 - b.x0] }[s];
    addHold(p, n, 'ledge', { hw: hw / 2, box, plane: p.dot(n) - o });
  }
}
