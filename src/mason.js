// Stone-by-stone modelling. Every storey is thousands of small parts, so they are written straight into a few big meshes,
// one per material and storey: fast to build, few draw calls, and whole storeys can be skipped when out of view.
import * as THREE from 'three';

const T = new THREE.Vector3();
// A place on a wall: s runs along it, y up, o outward. Parts are described here and end up in world space.
export class Frame {
  constructor(o, S, O) {
    this.c = o;
    this.S = S;
    this.O = O;
    this.flip = -S[1] * O[0] + S[0] * O[1] < 0;
  }
  x(s, o) {
    return this.c[0] + this.S[0] * s + this.O[0] * o;
  }
  z(s, o) {
    return this.c[1] + this.S[1] * s + this.O[1] * o;
  }
  // the same wall seen end on: along becomes out
  get endOn() {
    return new Frame(this.c, this.O, this.S);
  }
  // the same place turned by `a` about a point on it
  turn(s, o, a) {
    const c = Math.cos(a),
      k = Math.sin(a),
      { S, O } = this;
    return new Frame(
      [this.x(s, o), this.z(s, o)],
      [S[0] * c + O[0] * k, S[1] * c + O[1] * k],
      [O[0] * c - S[0] * k, O[1] * c - S[1] * k],
    );
  }
}

class Heap {
  constructor() {
    this.p = [];
    this.n = [];
    this.i = [];
    this.extra = {};
  }
}
// extra vertex data per material: name and size
const EXTRA = { plaster: ['aWear', 1], tiles: ['aTile', 2], paint: ['color', 3], cloth: ['color', 3] };

export class Mason {
  constructor(R) {
    this.R = R;
    this.heaps = new Map();
  }
  // choose where the next parts go: which storey, which material
  to(part, mat) {
    const k = part + '|' + mat;
    if (!this.heaps.has(k)) this.heaps.set(k, new Heap());
    this.h = this.heaps.get(k);
    const kind = mat.split('.')[0],
      e = EXTRA[kind];
    this.kind = kind;
    this.e = e && (this.h.extra[e[0]] ??= []);
    if (kind === 'cloth') this.uv = this.h.extra.uv ??= [];
    return this;
  }
  vert(F, s, y, o, ns, ny, no, a, b, c) {
    const h = this.h,
      l = Math.sqrt(ns * ns + ny * ny + no * no) || 1;
    h.p.push(F.x(s, o), y, F.z(s, o));
    h.n.push((F.S[0] * ns + F.O[0] * no) / l, ny / l, (F.S[1] * ns + F.O[1] * no) / l);
    if (this.e) {
      if (this.kind === 'plaster') this.e.push(a ?? 0);
      else if (this.kind === 'tiles') this.e.push(a ?? 0, b ?? 0);
      else this.e.push(a ?? 1, b ?? 1, c ?? 1);
    }
    return h.p.length / 3 - 1;
  }
  tri(F, a, b, c) {
    F.flip ? this.h.i.push(a, c, b) : this.h.i.push(a, b, c);
  }
  quad(F, a, b, c, d) {
    this.tri(F, a, b, c);
    this.tri(F, a, c, d);
  }

  // A dressed block with softened edges. jig roughens the corners so no two are alike.
  block(F, s0, s1, y0, y1, o0, o1, { bevel = 0.018, jig = 0.012, col, wear } = {}) {
    const R = this.R,
      P = [],
      X = [s0, s1],
      Y = [y0, y1],
      O = [o0, o1],
      c = col ?? [wear, 0, 0],
      b = Math.min(bevel, (s1 - s0) / 3, (y1 - y0) / 3, (o1 - o0) / 3);
    for (let i = 0; i < 8; i++) {
      const a = i & 1,
        u = (i >> 1) & 1,
        w = i >> 2,
        j = () => (R() - 0.5) * 2 * jig,
        p = [X[a] + j(), Y[u] + j(), O[w] + j()],
        d = [a ? -b : b, u ? -b : b, w ? -b : b],
        q = [];
      for (let k = 0; k < 3; k++)
        q.push(
          this.vert(
            F,
            p[0] + (k === 0 ? 0 : d[0]),
            p[1] + (k === 1 ? 0 : d[1]),
            p[2] + (k === 2 ? 0 : d[2]),
            k === 0 ? (a ? 1 : -1) : 0,
            k === 1 ? (u ? 1 : -1) : 0,
            k === 2 ? (w ? 1 : -1) : 0,
            ...c,
          ),
        );
      P.push(q);
    }
    const f = (k, a, b, c, d) => this.quad(F, P[a][k], P[b][k], P[c][k], P[d][k]),
      e = (k, m, a, b) => this.quad(F, P[a][k], P[b][k], P[b][m], P[a][m]),
      t = (a, k, l, m) => this.tri(F, P[a][k], P[a][l], P[a][m]);
    f(2, 4, 5, 7, 6);
    f(2, 1, 0, 2, 3);
    f(0, 5, 1, 3, 7);
    f(0, 0, 4, 6, 2);
    f(1, 6, 7, 3, 2);
    f(1, 0, 1, 5, 4);
    e(0, 2, 5, 7);
    e(2, 0, 4, 6);
    e(2, 0, 1, 3);
    e(0, 2, 0, 2);
    e(2, 1, 6, 7);
    e(1, 2, 4, 5);
    e(1, 2, 2, 3);
    e(2, 1, 0, 1);
    e(0, 1, 7, 3);
    e(1, 0, 6, 2);
    e(1, 0, 5, 1);
    e(0, 1, 4, 0);
    t(7, 0, 1, 2);
    t(6, 1, 0, 2);
    t(5, 1, 0, 2);
    t(4, 0, 1, 2);
    t(3, 1, 0, 2);
    t(2, 0, 1, 2);
    t(1, 0, 1, 2);
    t(0, 1, 0, 2);
  }
  // A plain beam between any eight corners, given as two rings of four [s, y, o], wound the same way.
  hexa(F, A, B, col = []) {
    const face = (...q) => {
      const [a, b, , d] = q,
        u = b.map((v, i) => v - a[i]),
        w = d.map((v, i) => v - a[i]),
        n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      this.quad(F, ...q.map(p => this.vert(F, ...p, ...n, ...col)));
    };
    face(...B);
    face(A[3], A[2], A[1], A[0]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      face(A[i], A[j], B[j], B[i]);
    }
  }
  slab(F, s0, s1, y0, y1, o0, o1, col) {
    this.hexa(
      F,
      [
        [s0, y0, o0],
        [s1, y0, o0],
        [s1, y1, o0],
        [s0, y1, o0],
      ],
      [
        [s0, y0, o1],
        [s1, y0, o1],
        [s1, y1, o1],
        [s0, y1, o1],
      ],
      col,
    );
  }
  // A square timber from a to b.
  beam(F, a, b, w, h, col) {
    const d = b.map((v, i) => v - a[i]),
      l = Math.hypot(d[0], d[2]),
      L = Math.hypot(...d),
      upright = l < 1e-3;
    const u = upright ? [w / 2, 0, 0] : [((d[2] / l) * w) / 2, 0, ((-d[0] / l) * w) / 2],
      up = upright
        ? [0, 0, -h / 2]
        : [(((-d[0] * d[1]) / l / L) * h) / 2, ((l / L) * h) / 2, (((-d[2] * d[1]) / l / L) * h) / 2];
    const ring = p =>
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([x, y]) => p.map((v, i) => v + u[i] * x + up[i] * y));
    this.hexa(F, ring(a), ring(b), col);
  }
  // A smooth sheet: f(u, v) gives [s, y, o, ...extra]. Normals come from the shape itself.
  sheet(F, nu, nv, f, { skip, face = 1 } = {}) {
    const P = [],
      base = [],
      N = nu + 1;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) P.push(f(i / nu, j / nv, i, j));
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const u = sub(P[j * N + Math.min(nu, i + 1)], P[j * N + Math.max(0, i - 1)]),
          v = sub(P[Math.min(nv, j + 1) * N + i], P[Math.max(0, j - 1) * N + i]),
          p = P[j * N + i];
        base.push(
          this.vert(
            F,
            p[0],
            p[1],
            p[2],
            (u[1] * v[2] - u[2] * v[1]) * face,
            (u[2] * v[0] - u[0] * v[2]) * face,
            (u[0] * v[1] - u[1] * v[0]) * face,
            p[3],
            p[4],
            p[5],
          ),
        );
        if (this.kind === 'cloth') this.uv.push(i / nu, 1 - j / nv);
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++)
        if (!skip?.(i, j)) {
          const a = base[j * N + i],
            b = base[j * N + i + 1],
            c = base[(j + 1) * N + i + 1],
            d = base[(j + 1) * N + i];
          face > 0 ? this.quad(F, a, b, c, d) : this.quad(F, d, c, b, a);
        }
  }
  // Turned work: profile is [radius, height] from the bottom up.
  turned(F, s, y, o, profile, n = 12, col = [], squash = 1) {
    const rows = profile.map(([r, h], k) => {
      const [r0, h0] = profile[Math.max(0, k - 1)],
        [r1, h1] = profile[Math.min(profile.length - 1, k + 1)],
        nr = h1 - h0,
        ny = r0 - r1;
      return Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2,
          c = Math.cos(a),
          d = Math.sin(a);
        return this.vert(F, s + c * r, y + h, o + d * r * squash, c * nr, ny, d * nr, ...col);
      });
    });
    for (let k = 0; k + 1 < rows.length; k++)
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.quad(F, rows[k][j], rows[k][i], rows[k + 1][i], rows[k + 1][j]);
      }
  }
  // A round rod through points [s, y, o, radius].
  rod(F, pts, n = 6, col = []) {
    let U = null;
    const rows = pts.map((p, k) => {
      const a = pts[Math.max(0, k - 1)],
        b = pts[Math.min(pts.length - 1, k + 1)],
        d = T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
          .normalize()
          .clone();
      U = (U ?? (Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0))).clone();
      U.addScaledVector(d, -U.dot(d)).normalize();
      const W = d.clone().cross(U);
      return Array.from({ length: n }, (_, i) => {
        const t = (i / n) * Math.PI * 2,
          c = Math.cos(t),
          s = Math.sin(t),
          q = [0, 1, 2].map(m => U.getComponent(m) * c + W.getComponent(m) * s);
        return this.vert(F, p[0] + q[0] * p[3], p[1] + q[1] * p[3], p[2] + q[2] * p[3], ...q, ...col);
      });
    });
    for (let k = 0; k + 1 < rows.length; k++)
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.quad(F, rows[k][i], rows[k][j], rows[k + 1][j], rows[k + 1][i]);
      }
  }
  // Turn everything written so far into meshes. mats(name) gives the material.
  *build(mats, add) {
    for (const [k, h] of this.heaps) {
      if (!h.i.length) continue;
      const g = new THREE.BufferGeometry(),
        f = (n, a, c) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, c)),
        [part, mat] = k.split('|');
      f('position', h.p, 3);
      f('normal', h.n, 3);
      const e = EXTRA[mat.split('.')[0]];
      if (e) f(e[0], h.extra[e[0]], e[1]);
      if (h.extra.uv) f('uv', h.extra.uv, 2);
      g.setIndex(h.i);
      add(new THREE.Mesh(g, mats(mat)), part, mat);
      yield;
    }
  }
}
