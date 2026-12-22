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

// What a hand makes of an opening, and what it costs. `drain` is grip strength lost per second; negative rests the hand.
// It depends on how much finger gets on (depth), how many fingers fit (width), and how awkward the grip is.
const curve = (pts, x) => { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) { const [b, v] = pts[i], [a, u] = pts[i - 1]; if (x < b) return u + (v - u) * (x - a) / (b - a); } return pts.at(-1)[1]; };
const FINGER = 0.0195;      // room one finger needs along an edge
export function gradeHold({ kind, depth, width, gap }) {
  const fit = Math.max(1, Math.min(4, Math.floor((width - 0.002) / FINGER))), few = [0, 2.6, 1.7, 1.22, 1][fit];
  if (kind === 'p') return { grip: 'pocket', label: 'Two-finger pocket', fingers: 2, drain: 0.25 };
  if (kind === 'k') return { grip: 'crack', label: 'Finger crack', fingers: 4, drain: 0.185 };
  if (kind === 'n') return { grip: 'pinch', label: 'Pinch', fingers: 4, drain: 0.145 };
  if (kind === 't') return { grip: 'tips', label: gap < 0.0275 ? 'Fingertip crevice' : 'Finger crevice', fingers: fit, drain: curve([[0.022, 0.36], [0.029, 0.27], [0.038, 0.21]], gap) * few };
  if (depth >= 0.165) return { grip: 'jug', label: 'Jug, resting', fingers: fit, drain: curve([[0.165, -0.02], [0.2, -0.12]], depth) };
  if (depth >= 0.095) return { grip: 'open', label: 'Open edge', fingers: fit, drain: curve([[0.095, 0.095], [0.13, 0.05], [0.165, 0.005]], depth) * few };
  if (depth >= 0.06) return { grip: 'half', label: 'Half crimp', fingers: fit, drain: curve([[0.06, 0.2], [0.075, 0.155], [0.095, 0.11]], depth) * few };
  return { grip: 'full', label: 'Full crimp', fingers: fit, drain: curve([[0.035, 0.42], [0.045, 0.31], [0.06, 0.225]], depth) * few };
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
  p: { units: 2, depth: 0.06 },    // two-finger pocket
  t: { units: 2, depth: 0.075 },    // horizontal crevice for the fingertips
  k: { units: 2, depth: 0.065 },    // upright crack for the fingers
  n: { units: 2, depth: 0.078 },    // narrow upright stone to pinch
};
// Lay one face of a box in brick, from its top down to `foot`, around a marked route. Two in five plain route holds are recesses.
export function layFace(box, side, foot, route = []) {
  const wall = layoutWall({ box, side, foot, route: route.map(([u, y, kind, crumble], i) => ({ key: [u, y], u, y, kind, ...KINDS[kind], crumble: !!crumble, inset: 'sec'.includes(kind) && !crumble && i % 5 % 2 === 1 })) });
  for (const l of wall.lips) {
    const g = gradeHold(l), type = l.depth >= 0.165 ? 'shelf' : l.depth >= 0.09 ? 'edge' : 'crimp', up = l.kind === 'k' || l.kind === 'n';
    l.hold = addHold(V(...l.p), V(...l.n), type, { ...g, t: up ? V(0, 1, 0) : undefined, hw: up ? 0.09 : l.width < 0.33 ? 0.075 : l.width / 2, solo: l.kind !== 'lip' && l.kind !== 't', kind: l.kind, depth: l.depth, plane: wall.S.at * (l.n[0] + l.n[2]), wall, lip: l, crumble: !!l.spec?.crumble, key: l.spec?.key });
    if (l.hold.crumble) l.cell.gone = () => !l.hold.active;
  }
  walls.push(wall); return wall;
}
// Top edges of platforms become ledges to hang from; laid faces finish in a coping that stands slightly proud.
export function addLedges() {
  for (const b of boxes) for (const s of b.ledges) {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, laid = b.brick?.includes(s), o = laid ? 0.065 : 0, y = b.y1 + (laid ? 0.015 : 0), box = laid ? null : b;
    const [p, n, hw] = { E: [V(b.x1 + o, y, cz), V(1, 0, 0), b.z1 - b.z0], W: [V(b.x0 - o, y, cz), V(-1, 0, 0), b.z1 - b.z0], S: [V(cx, y, b.z1 + o), V(0, 0, 1), b.x1 - b.x0], N: [V(cx, y, b.z0 - o), V(0, 0, -1), b.x1 - b.x0] }[s];
    addHold(p, n, 'ledge', { hw: hw / 2, box, plane: p.dot(n) - o, grip: 'jug', label: 'Ledge', fingers: 4, depth: undefined, gap: 1, wall: laid ? walls.find(q => q.box === b && q.S.n[0] === n.x && q.S.n[2] === n.z) : null });
  }
}
