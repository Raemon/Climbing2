// The registry every course fills and the simulation reads: solid boxes to stand on, holds to grip, brick faces to climb.
import { layoutWall, SIDES } from './brickwall.js';
import { V } from './maths.js';

export const boxes = [],
  holds = [],
  walls = [],
  checkpoints = [],
  coins = [],
  tips = [],
  loose = [];

const holdsByHeight = new Map(),
  BAND_HEIGHT = 2; // so a tall course costs no more to search than a short one

export function clearWorld() {
  for (const list of [boxes, holds, walls, checkpoints, coins, tips, loose]) list.length = 0;
  holdsByHeight.clear();
}

// ---- solid boxes: x0,x1, z0,z1, top. `face`: below this height the sides erode away.
const DEEP = -48;
export function addBox(x0, x1, z0, z1, top, o = {}) {
  const b = {
    x0,
    x1,
    z0,
    z1,
    y1: top,
    y0: o.bottom ?? DEEP,
    face: o.face ?? top - 1.2,
    mat: 'rock',
    grass: 1,
    ledges: '',
    ...o,
  };
  boxes.push(b);
  return b;
}

// What a hand makes of an opening, and what it costs. `drain` is grip strength lost per second; negative rests the hand.
// It depends on how much finger gets on (depth), how many fingers fit (width), and how awkward the grip is.
const curve = (pts, x) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [b, v] = pts[i],
      [a, u] = pts[i - 1];
    if (x < b) return u + ((v - u) * (x - a)) / (b - a);
  }
  return pts.at(-1)[1];
};
const FINGER = 0.0195; // room one finger needs along an edge
export function gradeHold({ kind, depth, width, gap }) {
  const fit = Math.max(1, Math.min(4, Math.floor((width - 0.002) / FINGER))),
    few = [0, 2.6, 1.7, 1.22, 1][fit];
  if (kind === 'p') return { grip: 'pocket', fingers: 2, drain: 0.25 };
  if (kind === 'k') return { grip: 'crack', fingers: 4, drain: 0.185 };
  if (kind === 'n') return { grip: 'pinch', fingers: 4, drain: 0.145 };
  if (kind === 't')
    return {
      grip: 'tips',
      fingers: fit,
      drain:
        curve(
          [
            [0.022, 0.36],
            [0.029, 0.27],
            [0.038, 0.21],
          ],
          gap,
        ) * few,
    };
  if (depth >= 0.165)
    return {
      grip: 'jug',
      fingers: fit,
      drain: curve(
        [
          [0.165, -0.02],
          [0.2, -0.12],
        ],
        depth,
      ),
    };
  if (depth >= 0.095)
    return {
      grip: 'open',
      fingers: fit,
      drain:
        curve(
          [
            [0.095, 0.095],
            [0.13, 0.05],
            [0.165, 0.005],
          ],
          depth,
        ) * few,
    };
  if (depth >= 0.06)
    return {
      grip: 'half',
      fingers: fit,
      drain:
        curve(
          [
            [0.06, 0.2],
            [0.075, 0.155],
            [0.095, 0.11],
          ],
          depth,
        ) * few,
    };
  return {
    grip: 'full',
    fingers: fit,
    drain:
      curve(
        [
          [0.035, 0.42],
          [0.045, 0.31],
          [0.06, 0.225],
        ],
        depth,
      ) * few,
  };
}
const FIXED = { ledge: { grip: 'jug', fingers: 4, drain: -0.12 }, bar: { drain: 0.03 }, bell: { drain: 0 } };

export function addHold(p, n, type, o = {}) {
  const h = { p, n, type, active: true, timer: 0, ...FIXED[type], ...o };
  h.t = o.t ?? V(0, 1, 0).cross(n).normalize();
  h.id = holds.length;
  holds.push(h);
  if (h.crumble) loose.push(h);
  const band = Math.floor(p.y / BAND_HEIGHT);
  if (!holdsByHeight.has(band)) holdsByHeight.set(band, []);
  holdsByHeight.get(band).push(h);
  return h;
}
export function* holdsNear(y) {
  const band = Math.floor(y / BAND_HEIGHT);
  for (let i = band - 1; i <= band + 1; i++) yield* holdsByHeight.get(i) ?? [];
}

// Kinds of hold a route can ask for. Each entry of a route is [position along the wall, height, kind, crumbles].
export const KINDS = {
  s: { units: 3, depth: 0.2 }, // long deep ledge, rests the hand, fits both hands
  e: { units: 2, depth: 0.135 }, // one brick
  c: { units: 1, depth: 0.075 }, // half brick
  p: { units: 2 }, // two-finger pocket
  t: { units: 2 }, // horizontal crevice for the fingertips
  k: { units: 2 }, // upright crack for the fingers
  n: { units: 2 }, // narrow upright stone to pinch
};
// Two in five plain route holds are gaps in the wall instead of bricks that stick out.
export const isRecess = (kind, i, crumble) => 'sec'.includes(kind) && !crumble && (i % 5) % 2 === 1;

// Lay one face of a box in brick, from its top down to `foot`, around a marked route.
export function layFace(box, side, foot, route = []) {
  const wall = layoutWall({
    box,
    side,
    foot,
    route: route.map(([u, y, kind, crumble], i) => ({
      key: [u, y],
      u,
      y,
      kind,
      ...KINDS[kind],
      crumble: !!crumble,
      inset: isRecess(kind, i, crumble),
    })),
  });
  for (const l of wall.lips) {
    const up = l.kind === 'k' || l.kind === 'n';
    l.hold = addHold(V(...l.p), V(...l.n), 'brick', {
      ...gradeHold(l),
      t: up ? V(0, 1, 0) : undefined,
      hw: up ? 0.09 : l.width < 0.33 ? 0.075 : l.width / 2,
      solo: l.kind !== 'lip' && l.kind !== 't',
      kind: l.kind,
      depth: l.depth,
      plane: wall.S.at * (l.n[0] + l.n[2]),
      wall,
      lip: l,
      crumble: !!l.spec?.crumble,
      key: l.spec?.key,
    });
    if (l.hold.crumble) l.cell.gone = () => !l.hold.active;
  }
  walls.push(wall);
  return wall;
}
// Top edges of platforms become ledges to hang from; laid faces finish in a coping that stands slightly proud.
export function addLedges() {
  for (const b of boxes)
    for (const s of b.ledges) {
      const {
          n: [nx, , nz],
          at,
          u0,
          u1,
        } = SIDES[s](b),
        laid = b.brick?.includes(s),
        y = b.y1 + (laid ? 0.015 : 0),
        out = at + (nx + nz) * (laid ? 0.065 : 0),
        mid = (u0 + u1) / 2;
      addHold(nz ? V(mid, y, out) : V(out, y, mid), V(nx, 0, nz), 'ledge', {
        hw: (u1 - u0) / 2,
        box: laid ? null : b,
        plane: at * (nx + nz),
        wall: laid ? walls.find(q => q.box === b && q.side === s) : null,
      });
    }
}
