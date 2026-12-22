// Hand-laid masonry. `layoutWall` decides where every brick sits, then reads the holds off the result: anywhere one brick
// stands proud of the brick above it is a lip you can grip, and the depth of that lip is how good the hold is.
import * as THREE from 'three';
import { rng, noise3 } from './gfx.js';

export const COURSE = 0.3;
const GAP = 0.006, BEVEL = 0.012, MIN_LIP = 0.035;
const MORTAR = -96.5 / 97, LOOSE = 194.5 / 97;   // tones sit mid-step, because the shader floors tone * 97 to seed each brick
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// side -> outward normal, wall plane, start of the u axis, and whether (u, up, out) is left-handed
const SIDES = {
  S: b => ({ n: [0, 0, 1], at: b.z1, u0: b.x0, u1: b.x1, flip: false }), N: b => ({ n: [0, 0, -1], at: b.z0, u0: b.x0, u1: b.x1, flip: true }),
  E: b => ({ n: [1, 0, 0], at: b.x1, u0: b.z0, u1: b.z1, flip: true }), W: b => ({ n: [-1, 0, 0], at: b.x0, u0: b.z0, u1: b.z1, flip: false }),
};

// route: [{ u, y, units, depth, inset, crumble, ... }] are the good holds; the rest of the wall is laid around them.
export function layoutWall({ box, side, foot, route = [] }) {
  const S = SIDES[side](box), units = Math.round((S.u1 - S.u0) / 0.3), unit = (S.u1 - S.u0) / units, rows = Math.ceil((box.y1 - foot) / COURSE);
  const seed = Math.round(S.at * 13 + box.y1 * 7 + side.charCodeAt(0)), R = rng(seed);
  const [nx, , nz] = S.n, alongX = !!nz;
  const at = (u, y, o) => alongX ? [u, y, S.at + nz * o] : [S.at + nx * o, y, u];
  // courses sag and wander, joints are never quite where they should be
  const line = (r, u) => box.y1 - r * COURSE + (r ? (noise3(u * 0.55 + seed, r * 0.35, 2) - 0.5) * 0.075 + (noise3(u * 2.1, r * 1.7, seed) - 0.5) * 0.022 : 0.02);
  const fixed = Array.from({ length: rows + 1 }, () => []), calm = new Set();
  const place = (r, seg) => {
    if (r < 1 || r >= rows || seg.a < 0 || seg.a + seg.n > units || fixed[r].some(q => q.a < seg.a + seg.n && seg.a < q.a + q.n)) throw new Error(`Route hold ${seg.spec.key} does not fit`);
    fixed[r].push(seg);
  };
  for (const spec of route) {
    const n = spec.units, a = Math.round((spec.u - S.u0) / unit - n / 2), r = Math.round((box.y1 - spec.y) / COURSE);
    if (spec.inset) { place(r - 1, { a, n, out: -spec.depth, spec }); place(r, { a, n, out: 0, spec, lip: true }); }
    else { place(r, { a, n, out: spec.depth, spec, lip: true }); for (let k = a; k < a + n; k++) calm.add((r - 1) * 100 + k); }
  }
  const wall = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let i = 0; i < units;) {
      const f = fixed[r].find(q => q.a === i); if (f) { row.push(f); i += f.n; continue; }
      const odd = R(), want = odd < 0.1 ? 1 : odd < 0.2 ? 3 : (i + r) % 2 ? 1 : 2; let n = 1;
      while (n < want && i + n < units && !fixed[r].some(q => q.a === i + n)) n++;
      // some patches of wall have shifted more than others
      const wild = clamp((noise3((S.u0 + i * unit) * 0.4, r * 0.13, seed) - 0.3) * 2.2, 0, 1), k = R(); let out;
      if (r === 0) out = 0.05 + R() * 0.03;
      else if ([...Array(n).keys()].some(q => calm.has(r * 100 + i + q))) out = -R() * 0.012;
      else if (k < 0.12) out = -0.025 - R() * R() * 0.07;
      else if (k < 0.62 - wild * 0.3) out = (R() - 0.4) * 0.03;
      else if (k < 0.92 - wild * 0.12) out = 0.025 + R() * 0.045;
      else out = 0.065 + R() * 0.075;
      row.push({ a: i, n, out }); i += n;
    }
    wall.push(row);
  }
  // read the lips
  const outs = wall.map(row => row.flatMap(q => Array(q.n).fill(q.out))), lips = [];
  wall.forEach((row, r) => { if (r) for (const s of row) {
    if (s.out < -0.1) continue;
    const e = Array.from({ length: s.n }, (_, k) => s.out - outs[r - 1][s.a + k]), top = Math.max(...e); if (top < MIN_LIP) continue;
    let a = e.indexOf(top), b = a; const good = v => v >= Math.max(MIN_LIP, top * 0.6);
    while (a > 0 && good(e[a - 1])) a--; while (b < s.n - 1 && good(e[b + 1])) b++;
    const n = b - a + 1, u = S.u0 + (s.a + a + n / 2) * unit, depth = e.slice(a, b + 1).reduce((x, y) => x + y) / n;
    lips.push({ p: at(u, line(r, u) - GAP, s.out), n: S.n, depth, width: n * unit, units: n, spec: s.lip ? s.spec : null, seg: s });
  } });
  return { S, units, unit, rows, wall, line, at, seed, lips, route };
}

class Bricks {
  constructor(L, seed) { this.L = L; this.R = rng(seed); this.pos = []; this.nor = []; this.brick = []; this.chalk = []; this.idx = []; }
  // n is (along, up, out)
  vert(u, y, o, n, tone, shade, chalk = -2) {
    const { S } = this.L, nx = S.n[0], nz = S.n[2];
    if (nz) { this.pos.push(u, y, S.at + nz * o); this.nor.push(n[0], n[1], n[2] * nz); } else { this.pos.push(S.at + nx * o, y, u); this.nor.push(n[2] * nx, n[1], n[0]); }
    this.brick.push(tone, shade); this.chalk.push(chalk); return this.pos.length / 3 - 1;
  }
  tri(a, b, c) { this.L.S.flip ? this.idx.push(a, c, b) : this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  // corners: bottom-left, bottom-right, top-right, top-left as [u, y]. tilt swings the face in depth, so each brick catches the light its own way.
  add(q, out, { back = -0.27, tone = (Math.floor(this.R() * 96) + 0.5) / 97, chalk = [-2, -2], cocked = 1 } = {}) {
    const R = () => this.R() - 0.5, tu = R() * 0.034 * cocked, ty = R() * 0.03 * cocked, roll = R() * 0.014 * cocked, g = GAP + BEVEL, w = q[1][0] - q[0][0];
    const sx = [1, -1, -1, 1], sy = [1, 1, -1, -1];
    const c = q.map(([u, y], i) => [u + sx[i] * g + R() * 0.012, y + sy[i] * g + sx[i] * roll + R() * 0.009, out - sx[i] * tu - sy[i] * ty + R() * 0.007]);
    const l = Math.hypot(2 * tu / w, 2 * ty / COURSE, 1), N = [-2 * tu / w / l, -2 * ty / COURSE / l, 1 / l];
    const D = [[0, -1, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0]], ck = i => chalk[i > 1 ? 0 : 1], F = c.map((p, i) => this.vert(...p, N, tone, 1, ck(i))), E = [];
    this.quad(...F);
    D.forEach((n, s) => {
      const ends = [s, (s + 1) % 4], v = (i, o, sh) => this.vert(c[i][0] + n[0] * BEVEL, c[i][1] + n[1] * BEVEL, o, n, tone, sh, s === 2 ? chalk[0] : ck(i));
      const [a, b] = ends.map(i => v(i, c[i][2] - BEVEL, 1)), [d, e] = ends.map(i => v(i, back, out > 0.02 ? 0.6 : 0.3));
      this.quad(a, b, F[ends[1]], F[ends[0]]); this.quad(d, e, b, a); E[s] = [a, b];
    });
    for (let i = 0; i < 4; i++) this.tri(F[i], E[(i + 3) % 4][1], E[i][0]);
  }
  mortar(q, o) { this.quad(...q.map(([u, y]) => this.vert(u, y, o, [0, 0, 1], MORTAR, 1))); }
  // the hollow around a missing or sunken brick, with an optionally chalked sill
  pocket([A, B, C, D], depth, chalk) {
    const f = -0.004, b = -depth, t = 0.4, dk = 1 - Math.min(0.58, depth * 3), e = 0.003;
    const P = (pts, n, sh, ch) => this.quad(...pts.map(([p, o], i) => this.vert(p[0], p[1] + (ch !== undefined ? e : 0), o, n, t, sh[i], ch)));
    P([[A, b], [B, b], [C, b], [D, b]], [0, 0, 1], [dk, dk, dk * 0.7, dk * 0.7]);
    P([[A, f], [B, f], [B, b], [A, b]], [0, 1, 0], [1, 1, dk, dk], chalk);
    P([[D, b], [C, b], [C, f], [D, f]], [0, -1, 0], [dk, dk, 0.9, 0.9]);
    P([[A, f], [A, b], [D, b], [D, f]], [1, 0, 0], [0.9, dk, dk, 0.9]);
    P([[B, b], [B, f], [C, f], [C, b]], [-1, 0, 0], [dk, 0.9, 0.9, dk]);
  }
  geometry() {
    const g = new THREE.BufferGeometry(), f = (k, a, n) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    f('position', this.pos, 3); f('normal', this.nor, 3); f('aBrick', this.brick, 2); f('aChalk', this.chalk, 1); g.setIndex(this.idx); return g;
  }
}

export function buildWall(L) {
  const W = new Bricks(L, L.seed + 1), loose = [], { S, unit, units, line } = L;
  const joint = (r, i) => S.u0 + i * unit + (i && i < units ? (noise3(i * 5.3, r * 3.7, L.seed) - 0.5) * 0.09 : 0);
  L.wall.forEach((row, r) => row.forEach(s => {
    const a = joint(r, s.a), b = joint(r, s.a + s.n), q = [[a, line(r + 1, a)], [b, line(r + 1, b)], [b, line(r, b)], [a, line(r, a)]], route = s.spec, last = r === L.wall.length - 1;
    if (r === 0) { W.add(q, s.out, { back: -0.6, cocked: 0.5, chalk: [0.2, -2] }); return; }
    if (route?.inset && !s.lip && s.out < -0.12) { W.pocket(q, 0.25, 1.05); return; }
    if (route?.crumble) {
      W.pocket(q, 0.25); const M = new Bricks(L, L.seed + s.a + r * 50); M.add(q, s.out, { back: -0.1, tone: LOOSE, chalk: [0.7, -1.6], cocked: 0.9 });
      const h = L.lips.find(l => l.seg === s); loose.push([h, M.geometry().translate(-h.p[0], -h.p[1], -h.p[2])]); return;
    }
    if (s.out < -0.03) W.pocket(q, -s.out + 0.012, route ? 0.9 : undefined); else W.mortar(q, Math.min(-0.018, s.out - 0.022));
    W.add(q, s.out, { back: last ? -0.3 : -0.27, cocked: s.lip ? 0.35 : 1, chalk: s.lip ? [route.inset ? 0.75 : 1, -1.9] : undefined });
  }));
  return { geometry: W.geometry(), loose };
}
