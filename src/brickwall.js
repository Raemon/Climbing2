// Hand-laid masonry. `layoutWall` decides where every stone sits, corner by corner, then reads the holds off the result: anywhere
// a stone stands proud of the one above it, or a joint has opened wide enough for fingers, there is something to grip.
// The mesh and `surface` share the same corners, so hands and feet touch what is drawn (`surface` ignores the 12 mm chamfer).
import * as THREE from 'three';
import { rng, noise3 } from './noise.js';
import { clamp } from './maths.js';

export const COURSE = 0.3;
const GAP = 0.006,
  BEVEL = 0.012,
  MIN_LIP = 0.035,
  HOLE = 0.25;
const POCKET = { w: 0.052, h: 0.044, d: 0.062 },
  CRACK = { w: 0.032, d: 0.085 },
  PINCH = { w: 0.078, out: 0.078 };
const MORTAR = -96.5 / 97,
  LOOSE = 194.5 / 97; // tones sit mid-step, because the shader floors tone * 97 to seed each brick

// side -> outward normal, wall plane, start of the u axis, and whether (u, up, out) is left-handed
export const SIDES = {
  S: b => ({ n: [0, 0, 1], at: b.z1, u0: b.x0, u1: b.x1, flip: false }),
  N: b => ({ n: [0, 0, -1], at: b.z0, u0: b.x0, u1: b.x1, flip: true }),
  E: b => ({ n: [1, 0, 0], at: b.x1, u0: b.z0, u1: b.z1, flip: true }),
  W: b => ({ n: [-1, 0, 0], at: b.x0, u0: b.z0, u1: b.z1, flip: false }),
};

// route: [{ u, y, kind, units, depth, inset, crumble, ... }] are the marked holds; the rest of the wall is laid around them.
export function layoutWall({ box, side, foot, route = [] }) {
  const S = SIDES[side](box),
    units = Math.round((S.u1 - S.u0) / 0.3),
    unit = (S.u1 - S.u0) / units,
    rows = Math.ceil((box.y1 - foot) / COURSE);
  const seed = Math.round(S.at * 13 + box.y1 * 7 + side.charCodeAt(0)),
    R = rng(seed);
  const [nx, , nz] = S.n,
    alongX = !!nz;
  const at = (u, y, o) => (alongX ? [u, y, S.at + nz * o] : [S.at + nx * o, y, u]);
  // courses sag and wander, joints are never quite where they should be
  const line = (r, u) =>
    box.y1 -
    r * COURSE +
    (r
      ? (noise3(u * 0.55 + seed, r * 0.35, 2) - 0.5) * 0.075 + (noise3(u * 2.1, r * 1.7, seed) - 0.5) * 0.022
      : 0.02);
  const joint = (r, i) =>
    S.u0 + i * unit + (i && i < units ? (noise3(i * 5.3, r * 3.7, seed) - 0.5) * 0.09 : 0);
  const fixed = Array.from({ length: rows + 1 }, () => []),
    calm = new Set(),
    marks = new Map(); // marks: features asked for at a joint
  const place = (r, seg) => {
    if (
      r < 1 ||
      r >= rows ||
      seg.a < 0 ||
      seg.a + seg.n > units ||
      fixed[r].some(q => q.a < seg.a + seg.n && seg.a < q.a + q.n)
    )
      throw new Error(`Route hold ${seg.spec.key} does not fit`);
    fixed[r].push(seg);
  };
  const quiet = (r, a, n) => {
    for (let k = a; k < a + n; k++) calm.add(r * 100 + k);
  };
  for (const spec of route) {
    const n = spec.units,
      a = Math.round((spec.u - S.u0) / unit - n / 2),
      r = Math.round((box.y1 - spec.y) / COURSE);
    if ('pkn'.includes(spec.kind)) {
      // an opened joint, or a sliver of stone set in one, between two plain halves
      const i = Math.round((spec.u - S.u0) / unit);
      place(r, { a: i - 1, n: 1, out: 0, spec, flush: true });
      place(r, { a: i, n: 1, out: 0, spec, flush: true });
      marks.set(r * 100 + i, { kind: spec.kind, spec });
      quiet(r - 1, i - 1, 2);
      quiet(r + 1, i - 1, 2);
    } else if (spec.kind === 't') {
      place(r, { a, n, out: 0.004, spec, lip: true, slot: 0.026 });
      quiet(r - 1, a, n);
    } else if (spec.inset) {
      place(r - 1, { a, n, out: -spec.depth, spec });
      place(r, { a, n, out: 0, spec, lip: true });
    } else {
      place(r, { a, n, out: spec.depth, spec, lip: true });
      quiet(r - 1, a, n);
    }
  }
  const wall = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let i = 0; i < units; ) {
      const f = fixed[r].find(q => q.a === i);
      if (f) {
        row.push(f);
        i += f.n;
        continue;
      }
      const odd = R(),
        want = odd < 0.1 ? 1 : odd < 0.2 ? 3 : (i + r) % 2 ? 1 : 2;
      let n = 1;
      while (n < want && i + n < units && !fixed[r].some(q => q.a === i + n)) n++;
      // some patches of wall have shifted more than others
      const wild = clamp((noise3((S.u0 + i * unit) * 0.4, r * 0.13, seed) - 0.3) * 2.2, 0, 1),
        k = R();
      let out;
      if (r === 0) out = 0.05 + R() * 0.03;
      else if ([...Array(n).keys()].some(q => calm.has(r * 100 + i + q))) out = -R() * 0.012;
      else if (k < 0.12) out = -0.025 - R() * R() * 0.07;
      else if (k < 0.62 - wild * 0.3) out = (R() - 0.4) * 0.03;
      else if (k < 0.92 - wild * 0.12) out = 0.025 + R() * 0.045;
      else out = 0.065 + R() * 0.075;
      row.push({ a: i, n, out });
      i += n;
    }
    wall.push(row);
  }
  // ---- unplanned openings: here and there the mortar has gone, a filler stone has dropped, or a sliver has crept out
  const O = rng(seed + 77);
  for (let r = 1; r < rows - 1; r++)
    for (let j = 0; j < wall[r].length; j++) {
      const s = wall[r][j],
        q = wall[r][j + 1],
        x = O(),
        y = O(),
        flat = b =>
          b &&
          !b.spec &&
          Math.abs(b.out) < 0.022 &&
          !b.slot &&
          ![...Array(b.n).keys()].some(k => calm.has(r * 100 + b.a + k));
      if (flat(s) && x < 0.07 && s.n > 1) {
        s.slot = 0.022 + y * 0.016;
        continue;
      }
      const room =
        q && [r - 1, r + 1].every(z => wall[z].every(t => t.a > q.a || t.a + t.n < q.a || t.out < 0.03)); // a palm needs somewhere to go
      if (flat(s) && flat(q) && room && x > 0.6 && !marks.has(r * 100 + q.a))
        marks.set(r * 100 + q.a, { kind: x > 0.88 ? 'p' : x > 0.75 ? 'k' : 'n' });
    }
  // ---- every stone, corner by corner: bottom-left, bottom-right, top-right, top-left, each [u, y, out]
  const stone = (cell, uL, uR, yb, yt, out, { cocked = 1, gap = GAP, bevel = BEVEL, wear = 1 } = {}) => {
    const J = rng((seed * 31 + cell.r * 977 + Math.round(uL * 100) * 13) | 0),
      q = () => J() - 0.5,
      w = uR - uL,
      tu = q() * 0.034 * cocked * Math.min(1, w / 0.3),
      ty = q() * 0.03 * cocked,
      roll = q() * 0.014 * cocked * Math.min(1, w / 0.3),
      g = gap + bevel;
    const sx = [1, -1, -1, 1],
      sy = [1, 1, -1, -1],
      us = [uL, uR, uR, uL],
      ys = [yb(uL), yb(uR), yt(uR), yt(uL)];
    cell.c = us.map((u, i) => [
      u + sx[i] * g + q() * 0.012 * wear,
      ys[i] + sy[i] * g + sx[i] * roll + q() * 0.009 * wear,
      out - sx[i] * tu - sy[i] * ty + q() * 0.007 * wear,
    ]);
    cell.bevel = bevel;
    cell.out = out;
    cell.n = [(-2 * tu) / w, (-2 * ty) / COURSE];
    cell.tone = J();
    return cell;
  };
  const cells = wall.map((row, r) => {
    const list = [],
      top = u => line(r, u),
      bot = u => line(r + 1, u);
    row.forEach((s, j) => {
      const mL = marks.get(r * 100 + s.a),
        mR = marks.get(r * 100 + s.a + s.n),
        half = m => (m ? { p: POCKET.w, k: CRACK.w, n: PINCH.w }[m.kind] / 2 : 0);
      const uL = joint(r, s.a) + half(mL),
        uR = joint(r, s.a + s.n) - half(mR);
      if (mL && j) {
        // the feature in the joint before this stone
        const a = joint(r, s.a) - half(mL),
          b = uL,
          c = { r, uL: a, uR: b, top, bot, kind: mL.kind, spec: mL.spec };
        if (mL.kind === 'k') {
          c.hole = CRACK.d;
          list.push(c);
        } else if (mL.kind === 'n')
          list.push(stone(c, a, b, bot, top, PINCH.out, { cocked: 0.5, wear: 0.5 }));
        else {
          c.slot = POCKET.h;
          c.hole = POCKET.d;
          list.push(
            stone(c, a, b, bot, u => top(u) - POCKET.h, 0.002, {
              cocked: 0.2,
              gap: 0.002,
              bevel: 0.004,
              wear: 0.3,
            }),
          );
        }
        c.mark = mL;
      }
      const c = { r, uL, uR, top, bot, seg: s, spec: s.spec };
      if (s.spec?.inset && !s.lip) c.hole = HOLE;
      else {
        if (s.slot) {
          c.slot = s.slot;
          c.hole = 0.07;
          c.kind = 't';
        }
        stone(c, uL, uR, bot, s.slot ? u => top(u) - s.slot : top, s.out, {
          cocked: r === 0 ? 0.5 : s.lip || s.flush || s.slot ? 0.35 : 1,
        });
        if (s.spec?.crumble) c.crumble = true;
      }
      list.push(c);
    });
    return list;
  });
  // ---- where exactly is the stone? out from the wall plane at any point of the face
  const yAt = (c, u, k) => {
    const [a, b] = k ? [c.c[3], c.c[2]] : [c.c[0], c.c[1]],
      t = clamp((u - a[0]) / (b[0] - a[0] || 1), 0, 1);
    return a[1] + (b[1] - a[1]) * t + (k ? c.bevel : -c.bevel);
  };
  const oAt = (c, u, y) => {
    const [A, B, C, D] = c.c,
      t = clamp((u - A[0]) / (B[0] - A[0] || 1), 0, 1),
      y0 = A[1] + (B[1] - A[1]) * t,
      y1 = D[1] + (C[1] - D[1]) * t,
      s = clamp((y - y0) / (y1 - y0 || 1), 0, 1);
    return (A[2] + (B[2] - A[2]) * t) * (1 - s) + (D[2] + (C[2] - D[2]) * t) * s;
  };
  const cellAt = (r, u) => {
    const l = cells[r];
    let a = 0,
      b = l.length - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (l[m].uL <= u) a = m;
      else b = m - 1;
    }
    return l[a];
  };
  const surface = (u, y) => {
    if (u < S.u0 - 0.02 || u > S.u1 + 0.02) return -1;
    let r = clamp(Math.floor((box.y1 - y) / COURSE), 0, rows - 1);
    const below = box.y1 - r * COURSE - y; // a course line never strays 5 cm, so the costly noise is only needed near one
    if (r > 0 && below < 0.05 && y > line(r, u)) r--;
    else if (r < rows - 1 && below > COURSE - 0.05 && y < line(r + 1, u)) r++;
    if (r === 0 && y > yAt(cellAt(0, u), u, 1)) return -0.6; // over the top
    let c = cellAt(r, u);
    if (c.c && !c.slot && r > 0 && y > yAt(c, u, 1)) c = cellAt(r - 1, u);
    else if (c.c && r < rows - 1 && y < yAt(c, u, 0)) c = cellAt(r + 1, u); // in the joint, the neighbour's face is what is met
    if (!c.c || c.gone?.()) return -(c.hole ?? HOLE);
    if (c.slot && y > yAt(c, u, 1)) return -c.hole;
    return oAt(c, u, y);
  };
  // the working edge of a stone at u: its top corner, as drawn
  const edge = (c, u) => ({ y: yAt(c, u, 1), o: oAt(c, u, 1e9) });

  // ---- read the holds
  const lips = [];
  cells.forEach((row, r) => {
    if (r)
      for (const c of row) {
        const add = o => {
          const e = c.c ? edge(c, o.u) : o,
            l = { p: at(o.u, o.y ?? e.y, o.o ?? e.o), n: S.n, spec: o.spec ?? null, cell: c, r, ...o };
          lips.push(l);
        };
        if (c.kind === 'k') {
          const u = (c.uL + c.uR) / 2,
            y = (c.top(u) + c.bot(u)) / 2;
          add({
            kind: 'k',
            u,
            y,
            o: 0,
            depth: CRACK.d - 0.02,
            width: CRACK.w,
            gap: CRACK.w,
            u0: c.uL,
            u1: c.uR,
            spec: c.spec,
          });
          continue;
        }
        if (c.kind === 'n') {
          const u = (c.uL + c.uR) / 2,
            y = (c.top(u) + c.bot(u)) / 2;
          add({
            kind: 'n',
            u,
            y,
            o: oAt(c, u, y),
            depth: PINCH.out,
            width: PINCH.w,
            gap: 1,
            u0: c.uL,
            u1: c.uR,
            spec: c.spec,
          });
          continue;
        }
        if (c.kind === 'p') {
          add({
            kind: 'p',
            u: (c.uL + c.uR) / 2,
            depth: POCKET.d,
            width: POCKET.w,
            gap: POCKET.h,
            u0: c.uL,
            u1: c.uR,
            spec: c.spec,
          });
          continue;
        }
        if (c.kind === 't') {
          add({
            kind: 't',
            u: (c.uL + c.uR) / 2,
            depth: c.hole - 0.008,
            width: c.uR - c.uL - 0.03,
            gap: c.slot,
            u0: c.uL + 0.015,
            u1: c.uR - 0.015,
            spec: c.spec,
          });
          continue;
        }
        if (!c.c || c.seg.out < -0.1) continue;
        // a proud stone: how far does it stand out from what is above it, along its length?
        const N = Math.ceil((c.uR - c.uL) / 0.015),
          w = (c.uR - c.uL) / N,
          e = Array.from({ length: N }, (_, k) => {
            const u = c.uL + (k + 0.5) * w,
              t = edge(c, u);
            return t.o - surface(u, t.y + 0.05);
          }),
          top = Math.max(...e);
        if (top < MIN_LIP) continue;
        let a = e.indexOf(top),
          b = a;
        const good = v =>
          v >= Math.max(MIN_LIP, Math.min(top, c.seg.lip && !c.seg.spec.inset ? c.seg.out : 1) * 0.6);
        while (a > 0 && good(e[a - 1])) a--;
        while (b < N - 1 && good(e[b + 1])) b++;
        const u0 = c.uL + a * w + 0.012,
          u1 = c.uL + (b + 1) * w - 0.012,
          u = (u0 + u1) / 2,
          depth = e.slice(a, b + 1).reduce((x, y) => x + y) / (b - a + 1);
        if (u1 - u0 < 0.05) continue;
        add({
          kind: 'lip',
          u,
          depth: Math.min(depth, 0.26),
          width: u1 - u0,
          gap: COURSE - 0.02,
          u0,
          u1,
          spec: c.seg.lip ? c.seg.spec : null,
        });
      }
  });
  return { S, box, side, rows, cells, at, lips, route, surface, edge, cellAt };
}

class Bricks {
  constructor(L) {
    this.L = L;
    this.pos = [];
    this.nor = [];
    this.brick = [];
    this.chalk = [];
    this.idx = [];
  }
  // n is (along, up, out)
  vert(u, y, o, n, tone, shade, chalk = -2) {
    const { S, at } = this.L,
      [nx, , nz] = S.n;
    this.pos.push(...at(u, y, o));
    this.nor.push(...(nz ? [n[0], n[1], n[2] * nz] : [n[2] * nx, n[1], n[0]]));
    this.brick.push(tone, shade);
    this.chalk.push(chalk);
    return this.pos.length / 3 - 1;
  }
  tri(a, b, c) {
    this.L.S.flip ? this.idx.push(a, c, b) : this.idx.push(a, b, c);
  }
  quad(a, b, c, d) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }
  stone({ c, n: [tx, ty], bevel, out, tone }, { back = -0.27, as, chalk = [-2, -2] } = {}) {
    const t = as ?? (Math.floor(tone * 96) + 0.5) / 97,
      l = Math.hypot(tx, ty, 1),
      N = [tx / l, ty / l, 1 / l];
    const D = [
        [0, -1, 0],
        [1, 0, 0],
        [0, 1, 0],
        [-1, 0, 0],
      ],
      ck = i => chalk[i > 1 ? 0 : 1],
      F = c.map((p, i) => this.vert(...p, N, t, 1, ck(i))),
      E = [];
    this.quad(...F);
    D.forEach((n, s) => {
      const ends = [s, (s + 1) % 4],
        v = (i, o, sh) =>
          this.vert(c[i][0] + n[0] * bevel, c[i][1] + n[1] * bevel, o, n, t, sh, s === 2 ? chalk[0] : ck(i));
      const [a, b] = ends.map(i => v(i, c[i][2] - bevel, 1)),
        [d, e] = ends.map(i => v(i, back, out > 0.02 ? 0.6 : 0.3));
      this.quad(a, b, F[ends[1]], F[ends[0]]);
      this.quad(d, e, b, a);
      E[s] = [a, b, d, e];
    });
    for (let i = 0; i < 4; i++) {
      const p = E[(i + 3) % 4],
        q = E[i];
      this.tri(F[i], p[1], q[0]);
      this.quad(p[3], q[2], q[0], p[1]);
    } // chamfered corners, front to back
  }
  mortar(q, o) {
    this.quad(...q.map(([u, y]) => this.vert(u, y, o, [0, 0, 1], MORTAR, 1)));
  }
  // the hollow around a missing or sunken brick, with an optionally chalked sill
  pocket([A, B, C, D], depth, chalk) {
    const f = -0.004,
      b = -depth,
      t = 0.4,
      dk = 1 - Math.min(0.58, depth * 3),
      e = 0.003;
    const P = (pts, n, sh, ch) =>
      this.quad(
        ...pts.map(([p, o], i) => this.vert(p[0], p[1] + (ch !== undefined ? e : 0), o, n, t, sh[i], ch)),
      );
    P(
      [
        [A, b],
        [B, b],
        [C, b],
        [D, b],
      ],
      [0, 0, 1],
      [dk, dk, dk * 0.7, dk * 0.7],
    );
    P(
      [
        [A, f],
        [B, f],
        [B, b],
        [A, b],
      ],
      [0, 1, 0],
      [1, 1, dk, dk],
      chalk,
    );
    P(
      [
        [D, b],
        [C, b],
        [C, f],
        [D, f],
      ],
      [0, -1, 0],
      [dk, dk, 0.9, 0.9],
    );
    P(
      [
        [A, f],
        [A, b],
        [D, b],
        [D, f],
      ],
      [1, 0, 0],
      [0.9, dk, dk, 0.9],
    );
    P(
      [
        [B, b],
        [B, f],
        [C, f],
        [C, b],
      ],
      [-1, 0, 0],
      [dk, 0.9, 0.9, dk],
    );
  }
  geometry() {
    const g = new THREE.BufferGeometry(),
      f = (k, a, n) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
    f('position', this.pos, 3);
    f('normal', this.nor, 3);
    f('aBrick', this.brick, 2);
    f('aChalk', this.chalk, 1);
    g.setIndex(this.idx);
    return g;
  }
}

export function buildWall(L) {
  const W = new Bricks(L),
    loose = [];
  L.cells.forEach((row, r) =>
    row.forEach(c => {
      const { uL: a, uR: b, spec } = c,
        q = [
          [a, c.bot(a)],
          [b, c.bot(b)],
          [b, c.top(b)],
          [a, c.top(a)],
        ],
        marked = !!spec,
        sill = c.seg?.lip;
      if (r === 0) return W.stone(c, { back: -0.6, chalk: [0.2, -2] });
      if (c.kind === 'k') return W.pocket(q, c.hole, marked ? 0.6 : undefined);
      if (!c.c) return W.pocket(q, c.hole, 1.05);
      if (c.crumble) {
        W.pocket(q, HOLE);
        const M = new Bricks(L);
        M.stone(c, { back: -0.1, as: LOOSE, chalk: [0.7, -1.6] });
        const l = L.lips.find(l => l.cell === c);
        loose.push([l, M.geometry().translate(-l.p[0], -l.p[1], -l.p[2])]);
        return;
      }
      if (c.slot)
        W.pocket(
          [[a, c.top(a) - c.slot - 0.004], [b, c.top(b) - c.slot - 0.004], q[2], q[3]],
          c.hole,
          marked ? 1.0 : undefined,
        );
      if (c.out < -0.03) W.pocket(q, -c.out + 0.012, spec ? 0.9 : undefined);
      else if (!c.slot) W.mortar(q, Math.min(-0.018, c.out - 0.022));
      else W.mortar([q[0], q[1], [b, c.top(b) - c.slot - 0.006], [a, c.top(a) - c.slot - 0.006]], -0.018);
      const chalk = !marked
        ? undefined
        : sill
          ? [spec.inset || c.slot ? 0.75 : 1, -1.9]
          : c.kind === 'n'
            ? [0.75, -0.5]
            : c.kind === 'p'
              ? [1, 0.6]
              : c.seg?.flush && spec.kind !== 'n'
                ? [0.15, -1.6]
                : undefined;
      W.stone(c, { back: r === L.rows - 1 ? -0.3 : -0.27, chalk });
    }),
  );
  return { geometry: W.geometry(), loose };
}
