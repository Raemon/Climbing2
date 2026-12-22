// How a hand takes hold of stone. Nothing here is a stored animation: the fingertips are put on the actual surface, the palm looks for
// a place where neither it, the wrist nor the elbow cuts into the wall, and every finger is bent to connect the two.
import * as THREE from 'three';
import { V, clamp } from './maths.js';

const UP = V(0, 1, 0),
  D = Math.PI / 180;
const M4 = new THREE.Matrix4();
// Metres, measured on the baked mesh. PAD: flesh under each fingertip, thumb first. SINK: joint centre to palm side.
const PAD = [0.0115, 0.015, 0.0132, 0.013, 0.0115],
  KNUCKLE = 0.0112,
  SINK = 0.006;

// What each grip aims for. tip: how far the pads reach in (at most). lie: how the last bone lies, 90 = flat on the edge, less = pads rolled up
// (hyperextended), more = hooked behind it. out/up/lean: where the knuckles like to be, and how far the hand tips towards the wall.
export const GRIPS = {
  jug: { tip: 0.062, lie: 97, out: 0.024, up: -0.03, lean: 0.1, thumb: 'face' },
  open: { tip: 0.058, lie: 93, out: 0.026, up: -0.026, lean: 0.12, thumb: 'face' },
  half: { tip: 0.046, lie: 91, out: 0.036, up: 0.0, lean: 0.1, thumb: 'face' },
  full: { tip: 0.036, lie: 87, out: 0.048, up: 0.014, lean: 0.05, thumb: 'lock' },
  tips: { tip: 0.034, lie: 90, out: 0.052, up: -0.036, lean: 0.42, thumb: 'face' },
  pocket: { tip: 0.048, lie: 94, out: 0.06, up: -0.034, lean: 0.3, thumb: 'face' },
  crack: { tip: 0.056, lie: 88, out: 0.044, up: -0.03, lean: 0.7, thumb: 'face' },
  pinch: { tip: 0.05, lie: 84, out: 0.04, up: -0.02, lean: 0.4, thumb: 'pinch' },
};

// Local coordinates of the wall around a hold: along (u), up (y), out (o), with the drawn surface to test against.
export function wallFrame(h) {
  const L = h.wall;
  if (L) {
    const nx = L.S.n[0],
      nz = L.S.n[2],
      s = L.S.flip ? -1 : 1;
    const cell = h.lip?.cell,
      ledge = h.type === 'ledge';
    return {
      n: V(nx, 0, nz),
      T: V(nz, 0, -nx),
      s,
      u: p => (nz ? p.x : p.z),
      o: p => (nz ? (p.z - L.S.at) * nz : (p.x - L.S.at) * nx),
      at: (u, y, o, v = V()) => v.set(...L.at(u, y, o)),
      surf: L.surface,
      edge: ledge ? u => L.edge(L.cellAt(0, u), u) : u => L.edge(cell, u),
      u0: h.lip?.u0 ?? -1e9,
      u1: h.lip?.u1 ?? 1e9,
      lip: h.lip,
    };
  }
  const n = V(h.n.x, 0, h.n.z).normalize(),
    T = V(n.z, 0, -n.x),
    base = h.p.dot(n),
    top = h.p.y;
  return {
    n,
    T,
    s: 1,
    u: p => p.dot(T),
    o: p => p.dot(n) - base,
    at: (u, y, o, v = V()) =>
      v
        .copy(T)
        .multiplyScalar(u)
        .addScaledVector(n, base + o)
        .setY(y),
    surf: (u, y) => (y > (h.seen?.y ?? top) ? -0.6 : (h.seen?.o ?? 0)),
    edge: () => ({ y: h.seen?.y ?? top, o: h.seen?.o ?? 0 }),
    u0: -1e9,
    u1: 1e9,
    lip: null,
  };
}

// Ruins only, where the rock is weathered: a few rays find where the edge really is.
const ray = new THREE.Raycaster();
export function seeLedge(h, point) {
  if (h.wall || !h.surface) return;
  const n = h.n,
    hits = [];
  ray.far = 0.5;
  for (let k = 0.16; k >= -0.2; k -= 0.02) {
    ray.set(
      point
        .clone()
        .addScaledVector(n, k)
        .setY(point.y + 0.2),
      V(0, -1, 0),
    );
    const q = ray.intersectObject(h.surface, false)[0];
    if (q) hits.push([k, q.point.y]);
  }
  if (!hits.length) return;
  const y = Math.max(...hits.map(q => q[1])),
    e = hits.find(q => q[1] > y - 0.022);
  h.seen = { y: e[1], o: point.dot(n) + e[0] - h.p.dot(n) };
}

export class HandGrip {
  constructor(R) {
    this.R = R;
    const loc = v => V(v.dot(R.hx), v.dot(R.hy), v.dot(R.hz));
    this.thumbX = Math.sign(loc(R.fingers[0].off[0]).x) || 1;
    this.f = R.fingers.map((F, i) => {
      const base = loc(F.off[0]),
        l = [1, 2, 3].map(k => F.off[k].length()),
        dir = loc(F.p[3].clone().sub(F.p[0]));
      return { base, l, spread: -Math.atan2(dir.x, Math.hypot(dir.y, dir.z)), i };
    });
    this.p = null;
  }
  frame(y, z) {
    const x = y.clone().cross(z).normalize(),
      z2 = x.clone().cross(y).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(M4.makeBasis(x, y.clone().normalize(), z2));
  } // hand-local axes to world

  // ---- one finger, exactly: joint angles that put its tip at t (hand-local) with the last bone lying at angle phi3
  bend(F, t, phi3, out) {
    const mx = t.x - F.base.x,
      my = t.y - F.base.y,
      mz = t.z - F.base.z,
      r = Math.hypot(my, mz),
      yaw = clamp(-Math.atan2(mx, r) - F.spread, -0.3, 0.3),
      fl = Math.hypot(mx, r) || 1e-6,
      ang = Math.atan2(-mz, my);
    const My = Math.cos(ang) * fl,
      Mp = Math.sin(ang) * fl,
      dy = My - F.l[2] * Math.cos(phi3),
      dp = Mp - F.l[2] * Math.sin(phi3),
      L = Math.hypot(dy, dp),
      max = F.l[0] + F.l[1],
      base = Math.atan2(dp, dy),
      Lc = clamp(L, 0.008, max * 0.9995);
    const a = Math.acos(clamp((F.l[0] ** 2 + Lc * Lc - F.l[1] ** 2) / (2 * F.l[0] * Lc), -1, 1)),
      b = Math.acos(clamp((F.l[1] ** 2 + Lc * Lc - F.l[0] ** 2) / (2 * F.l[1] * Lc), -1, 1));
    out.yaw = yaw;
    out.a = base - a;
    out.b = base + b;
    out.c = phi3;
    out.miss = Math.max(0, L - max);
    return out;
  }
  // how far outside what a finger can do
  strain(o) {
    const p = o.b - o.a,
      d = o.c - o.b;
    return (
      Math.max(0, -0.42 - o.a) +
      Math.max(0, o.a - 1.62) +
      Math.max(0, p - 1.95) +
      Math.max(0, -0.56 - d) +
      Math.max(0, d - 1.35)
    );
  }

  // depth of a ball inside the stone (0 when clear)
  inside(W, p, r) {
    const u = W.u(p),
      o = W.o(p);
    let m = W.surf(u, p.y) - (o - r);
    const lo = W.surf(u, p.y - r * 0.85) - o,
      hi = W.surf(u, p.y + r * 0.85) - o,
      a = W.surf(u - r * 0.85, p.y) - o,
      b = W.surf(u + r * 0.85, p.y) - o;
    if (lo > m) m = Math.min(lo, r);
    if (hi > m) m = Math.min(hi, r);
    if (a > m) m = Math.min(a, r);
    if (b > m) m = Math.min(b, r);
    return m > 0 ? Math.min(m, 0.06) : 0;
  }

  take(h, point, sd) {
    const W = (this.W = wallFrame(h)),
      g = GRIPS[h.grip] ?? GRIPS.jug,
      upright = h.kind === 'k' || h.kind === 'n';
    this.h = h;
    this.g = g;
    this.sd = sd;
    this.upright = upright;
    this.contacts = null;
    this.p = null;
    this.at = null;
    this.queue = null;
    this.point = point.clone();
    this.thumb = null;
    // b points out of the gripped surface, `along` towards the thumb side
    this.b = upright ? W.T.clone().multiplyScalar(sd) : UP.clone();
    this.along = upright ? UP.clone() : W.T.clone().multiplyScalar(-sd);
    this.use =
      h.grip === 'pocket'
        ? [2, 3]
        : h.fingers >= 4 || !h.fingers
          ? [1, 2, 3, 4]
          : h.fingers === 3
            ? [1, 2, 3]
            : [2, 3];
  }
  // point on the gripped surface: k along the edge from the hand's centre, e in from the lip
  seat(k, e, lift, v = V()) {
    const W = this.W,
      h = this.h;
    if (this.upright) {
      const c = h.lip.cell,
        left = this.sd * W.s > 0,
        crack = h.kind === 'k',
        u = crack
          ? (left ? c.uL : c.uR) + (left ? 1 : -1) * lift
          : (left ? c.uR : c.uL) + (left ? 1 : -1) * lift,
        o = crack ? -e : W.o(this.point) - Math.min(e, 0.052);
      return W.at(u, clamp(this.point.y + k, c.bot(u) + 0.02, c.top(u) - 0.02), o, v);
    }
    const u = clamp(W.u(this.point) - k * this.sd * W.s, W.u0 + 0.009, W.u1 - 0.009),
      E = W.edge(u);
    return W.at(u, E.y + lift, E.o - e, v);
  }
  // hand transform for knuckles at (out, up) from the lip, leaning by th, rolled by ro along the wall
  palm(q) {
    const { b } = this,
      n = this.W.n,
      c = Math.cos(q.th),
      s = Math.sin(q.th),
      y = b.clone().multiplyScalar(c).addScaledVector(n, -s),
      z = n.clone().multiplyScalar(c).addScaledVector(b, s),
      rq = new THREE.Quaternion().setFromAxisAngle(n, q.ro);
    y.applyQuaternion(rq);
    z.applyQuaternion(rq);
    const Q = this.frame(y, z),
      lip = this.seat(0, 0, 0),
      k3 = this.f[2].base,
      k = V((this.f[1].base.x + this.f[4].base.x) / 2, k3.y, k3.z).applyQuaternion(Q),
      pos = lip.addScaledVector(n, q.out).addScaledVector(b, q.up).sub(k);
    return { Q, pos, y, z };
  }
  // how far in finger i can go at this spot: the stone behind is never quite parallel to the edge
  tipDepth(i, k) {
    const h = this.h,
      W = this.W,
      like = this.g.tip * (i === 4 ? 0.86 : i === 1 ? 0.96 : 1);
    if (this.upright) return Math.min(like, h.lip.depth - 0.004);
    if (!h.lip) return like;
    const u = clamp(W.u(this.point) - k * this.sd * W.s, W.u0 + 0.006, W.u1 - 0.006),
      E = W.edge(u);
    let d = 1;
    for (const [a, b] of [
      [0, 0.006],
      [-0.008, 0.006],
      [0.008, 0.006],
      [0, 0.018],
    ])
      d = Math.min(d, E.o - W.surf(u + a, E.y + b));
    return clamp(d - 0.003, 0.012, like);
  }

  // ---- how good is a placement? lower is better
  score(q, sh, arm, cap = 1e9) {
    const P = this.palm(q),
      W = this.W,
      inv = P.Q.clone().invert(),
      g = this.g;
    let c = 0;
    const o = (this.tmp ??= {}),
      t = V();
    c +=
      Math.abs(q.out - g.out) * 2.2 +
      Math.abs(q.up - g.up) * 1.6 +
      Math.abs(q.th - g.lean) * 0.1 +
      Math.abs(q.ro) * 0.1;
    for (const [x, y, z, r] of [
      [0, 0.006, -0.004, 0.022],
      [0, 0.055, -0.012, 0.017],
      [-0.026, 0.092, -0.008, 0.013],
      [0.028, 0.084, -0.008, 0.013],
      [this.thumbX * 0.032, 0.045, -0.018, 0.015],
      [-this.thumbX * 0.028, 0.04, -0.012, 0.015],
      [this.thumbX * 0.05, 0.074, -0.018, 0.012],
    ])
      c += this.inside(W, t.set(x, y, z).applyQuaternion(P.Q).add(P.pos), r) * 75;
    if (c > cap) return c;
    if (sh) {
      // the arm behind the hand
      const w = P.pos,
        d = sh.clone().sub(w),
        L = Math.min(d.length(), arm.a + arm.b - 0.002);
      d.normalize();
      const pole = arm.pole.clone().addScaledVector(d, -arm.pole.dot(d)).normalize(),
        x = (arm.b ** 2 - arm.a ** 2 + L * L) / (2 * L),
        y = Math.sqrt(Math.max(0, arm.b ** 2 - x * x)),
        e = w.clone().addScaledVector(d, x).addScaledVector(pole, y),
        v = w.clone().sub(e).normalize();
      const bend = v.angleTo(P.y);
      c += Math.max(0, bend - 0.35) * 0.9 + Math.max(0, bend - 0.85) * 3.5;
      c +=
        this.inside(W, w.clone().lerp(e, 0.4), 0.03) * 30 +
        this.inside(W, w.clone().lerp(e, 0.75), 0.036) * 22 +
        this.inside(W, e, 0.04) * 16;
      if (arm.twist) {
        const tw = Math.abs(arm.twist(P, v, pole.clone().cross(d.clone().negate())));
        c += Math.max(0, tw - 1.1) * 0.9 + Math.max(0, tw - 1.6) * 2.4;
      }
      const far = sh.distanceTo(w) - (arm.a + arm.b);
      c += Math.max(0, far) * 9;
    }
    if (c > cap) return c;
    const C = this.contacts ?? this.land(P);
    for (const i of this.use) {
      const T = C[i];
      if (!T) {
        c += 0.22;
        continue;
      }
      t.copy(T.p).sub(P.pos).applyQuaternion(inv);
      const d = V().copy(T.d).applyQuaternion(inv);
      this.bend(this.f[i], t, Math.atan2(-d.z, d.y), o);
      c += o.miss * 90 + this.strain(o) * 1.1 + Math.max(0, Math.abs(o.yaw) - 0.2) * 0.8;
      // the middle joint and the bones either side of it must clear the stone too
      const F = this.f[i],
        j = V(F.base.x, F.base.y + F.l[0] * Math.cos(o.a), F.base.z - F.l[0] * Math.sin(o.a) - SINK)
          .applyQuaternion(P.Q)
          .add(P.pos);
      c += this.inside(W, j, KNUCKLE) * 60;
      const j0 = V(
        F.base.x,
        F.base.y + F.l[0] * 0.5 * Math.cos(o.a),
        F.base.z - F.l[0] * 0.5 * Math.sin(o.a) - SINK,
      )
        .applyQuaternion(P.Q)
        .add(P.pos);
      c += this.inside(W, j0, KNUCKLE * 1.1) * 45;
      const m = V(
        F.base.x,
        F.base.y + F.l[0] * Math.cos(o.a) + F.l[1] * 0.5 * Math.cos(o.b),
        F.base.z - F.l[0] * Math.sin(o.a) - F.l[1] * 0.5 * Math.sin(o.b) - SINK,
      )
        .applyQuaternion(P.Q)
        .add(P.pos);
      c += this.inside(W, m, KNUCKLE * 0.9) * 40;
    }
    return c;
  }
  // Where the fingers would come down from this palm: each straight ahead of its own knuckle, side by side without crossing,
  // and only as far in as that finger can stretch.
  land(P) {
    const W = this.W,
      lip = this.seat(0, 0, 0),
      n = W.n,
      up = this.b,
      lay = this.g.lie * D,
      y = V(0, 1, 0).applyQuaternion(P.Q),
      pw = V(0, 0, -1).applyQuaternion(P.Q),
      yn = y.dot(n),
      yb = y.dot(up),
      zn = pw.dot(n),
      zb = pw.dot(up),
      det = yn * zb - yb * zn;
    const free = i => {
      const F = this.f[i],
        K = V(F.base.x, F.base.y, F.base.z).applyQuaternion(P.Q).add(P.pos).sub(lip);
      if (Math.abs(det) > 0.05) {
        const rn = -this.g.tip * 0.8 - K.dot(n),
          rb = PAD[i] - K.dot(up);
        K.addScaledVector(y, (rn * zb - rb * zn) / det).addScaledVector(pw, (yn * rb - yb * rn) / det);
      }
      return K.dot(this.along);
    };
    const k = [],
      tight = this.h.grip === 'pocket',
      mid = this.use.includes(2) ? 2 : this.use[0],
      off = tight ? ((this.use.length - 1) / 2) * 0.0185 : 0;
    k[mid] = tight ? (mid === 2 && this.use[0] === 1 ? off - 0.0185 : off) : clamp(free(mid), -0.004, 0.022);
    for (let i = mid - 1; i >= 1; i--)
      if (this.use.includes(i))
        k[i] = tight ? k[i + 1] + 0.0185 : clamp(free(i), k[i + 1] + 0.0175, k[i + 1] + 0.03);
    for (let i = mid + 1; i <= 4; i++)
      if (this.use.includes(i))
        k[i] = tight
          ? k[i - 1] - 0.0185
          : clamp(free(i), k[i - 1] - 0.029, k[i - 1] - (i === 4 ? 0.0165 : 0.0175));
    const d = n.clone().multiplyScalar(-Math.sin(lay)).addScaledVector(up, Math.cos(lay)),
      inv = P.Q.clone().invert(),
      dl = d.clone().applyQuaternion(inv),
      phi = Math.atan2(-dl.z, dl.y),
      o = (this.tmp2 ??= {}),
      out = [],
      t = V();
    for (const i of this.use) {
      let e = this.tipDepth(i, k[i]),
        p;
      for (let z = 0; z < 5; z++) {
        p = this.seat(k[i], e, PAD[i]);
        t.copy(p).sub(P.pos).applyQuaternion(inv);
        if (this.bend(this.f[i], t, phi, o).miss < 0.0005) break;
        e *= 0.74;
      }
      if (o.miss < 0.004 || i === 2 || i === 3) out[i] = { p, d, k: k[i], e };
    } // an outer finger that cannot get there stays folded
    return out;
  }

  // ---- solve. A broad look, spread over the frames while the hand is still in the air, then small corrections as the body moves.
  solve(sh, arm, roll, dt, now) {
    const g = this.g,
      near = (q, cap) => this.score(q, sh, arm, cap),
      moved = this.at ? this.at.distanceToSquared(sh) > 1e-6 : true;
    if (!this.p) {
      const ros = this.upright
        ? [0, 0.45, -0.45, 0.9, -0.9]
        : Math.abs(roll) > 0.12
          ? [roll, roll * 0.5, 0]
          : [roll]; // on an upright hold the fingers come in from the side, as steeply as the arm likes
      this.queue = [];
      for (const [out, up] of [
        [g.out, g.up],
        [0.055, -0.02],
        [0.03, 0.025],
      ])
        for (const th of this.upright ? [g.lean, 0.2, 1.2] : [g.lean, 0.0, 0.45, 0.9, 1.4, 1.85, 2.15])
          for (const ro of ros) this.queue.push({ th, ro, out, up });
      this.p = this.queue.shift();
      this.cost = near(this.p);
      this.fine = 1;
    }
    if (this.queue) {
      for (let n = now ? 1e9 : 9; n-- > 0 && this.queue.length; ) {
        const q = this.queue.shift(),
          c = near(q, this.cost);
        if (c < this.cost) {
          this.cost = c;
          this.p = q;
        }
      }
      if (!this.queue.length)
        for (let n = now ? 9 : 1; n-- > 0 && this.queue; ) {
          this.improve(near, this.fine);
          if ((this.fine *= 0.55) < 0.15) this.queue = null;
        }
      if (!this.queue && !this.contacts) {
        this.contacts = this.land(this.palm(this.p));
        this.cost = this.worst = near(this.p);
        this.show = { ...this.p };
      }
      if (!this.contacts) {
        this.show = { ...this.p };
        return this.palm(this.p);
      }
    } else if (moved) {
      this.at = sh.clone();
      this.improve(near, (this.odd = !this.odd) ? 0.35 : 0.12);
      // look afresh when the body has moved so far that small corrections cannot follow
      if (this.cost > this.worst + 0.5 && (this.wait = (this.wait || 0) - dt) <= 0) {
        this.wait = 0.3;
        this.fine = 1;
        this.queue = [];
        for (const th of this.upright ? [0.2, 0.7, 1.2] : [0.1, 0.7, 1.4, 2.0])
          for (const ro of [-0.6, 0, 0.6]) this.queue.push({ ...this.p, th, ro });
      }
    }
    const k = 1 - Math.exp(-dt * 16);
    for (const n in this.show) this.show[n] += (this.p[n] - this.show[n]) * k;
    return this.palm(this.show);
  }
  improve(near, s) {
    let bc = near(this.p);
    for (const [n, d] of [
      ['th', 0.16],
      ['out', 0.009],
      ['up', 0.011],
      ['ro', 0.13],
    ])
      for (const sg of [1, -1]) {
        const q = { ...this.p, [n]: this.p[n] + sg * d * s };
        q.th = clamp(q.th, -0.25, this.upright ? 1.25 : 2.4);
        q.ro = clamp(q.ro, -1.0, 1.0);
        const c = near(q, bc);
        if (c < bc - 1e-4) {
          bc = c;
          this.p = q;
          break;
        }
      }
    this.cost = bc;
  }
  // fingers that found no room fold away, whichever way leaves the stone alone
  spare(i, pos, Q) {
    const F = this.f[i],
      W = this.W,
      p = V();
    let best = null,
      bc = 1e9;
    const was = this.fold?.[i];
    for (const s of [
      [70, 165, 215],
      [84, 178, 225],
      [52, 135, 185],
      [20, 122, 190],
      [30, 95, 140],
      [-10, 95, 170],
      [8, 48, 76],
      [-16, 6, 16],
      [-26, 40, 80],
    ]) {
      let c = Math.abs(s[0] - 60) * 0.0032 + (s[0] < 0 ? 0.12 : 0) + (was === s[1] ? -0.02 : 0),
        y = F.base.y,
        z = F.base.z;
      for (let k = 0; k < 3; k++) {
        y += F.l[k] * Math.cos(s[k] * D);
        z -= F.l[k] * Math.sin(s[k] * D);
        p.set(F.base.x, y, z - SINK)
          .applyQuaternion(Q)
          .add(pos);
        c += this.inside(W, p, KNUCKLE) * 26;
        if (k < 2) {
          p.set(F.base.x, y - F.l[k] * 0.5 * Math.cos(s[k] * D), z + F.l[k] * 0.5 * Math.sin(s[k] * D) - SINK)
            .applyQuaternion(Q)
            .add(pos);
          c += this.inside(W, p, KNUCKLE) * 16;
        }
      }
      if (c < bc) {
        bc = c;
        best = s;
      }
    }
    (this.fold ??= {})[i] = best[1];
    return best.map(x => x * D);
  }
  // where the thumb would like its pad
  thumbSpot(P, joints) {
    const W = this.W,
      n = W.n,
      up = this.b,
      along = this.along,
      k = V(this.f[1].base.x, this.f[1].base.y, this.f[1].base.z).applyQuaternion(P.Q).add(P.pos);
    if (this.g.thumb === 'lock' && joints && this.show.th < 0.9)
      return joints.clone().addScaledVector(P.z, 0.013).addScaledVector(along, 0.004);
    if (this.g.thumb === 'pinch') {
      const c = this.h.lip.cell,
        left = this.sd * W.s > 0;
      return W.at(
        (left ? c.uL : c.uR) + (left ? -1 : 1) * PAD[0],
        this.point.y - 0.012,
        Math.max(0.02, W.o(this.point) - 0.028),
      );
    }
    if (this.show.th > 1.2) return this.seat(0.058, 0.012, PAD[0]);
    k.addScaledVector(along, 0.02).addScaledVector(up, -0.016);
    // on the face below the lip, never into the hollow above it; if there is no face there, the thumb just hangs
    const u = W.u(k);
    if (this.upright) return W.at(u, k.y, W.surf(u, k.y) + PAD[0]);
    const E = W.edge(clamp(u, W.u0, W.u1)),
      y = Math.min(k.y, E.y - 0.02),
      o = W.surf(u, y);
    return o < E.o - 0.05 ? null : W.at(u, y, o + PAD[0]);
  }
}
