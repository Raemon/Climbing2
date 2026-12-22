// Turns the simulation into a posed human. Everything is solved from contacts: hands sit on real edges, feet stand on real edges,
// the pelvis hangs or stands between them, and the muscles follow the load.
import * as THREE from 'three';
import { HandGrip, seeLedge } from './grip.js';
import { V, clamp, mix, smooth } from './maths.js';

const Q = () => new THREE.Quaternion(),
  UP = V(0, 1, 0),
  M4 = new THREE.Matrix4();
const bump = (x, c, w) => Math.exp(-(((x - c) / w) ** 2)),
  wrap = a => Math.atan2(Math.sin(a), Math.cos(a)),
  D = Math.PI / 180;
// orientation from a main axis and a second axis that is squared up against it
const frame = (a, h) => {
  const x = a.clone().normalize(),
    y = h.clone().addScaledVector(x, -h.dot(x)).normalize(),
    z = x.clone().cross(y);
  return Q().setFromRotationMatrix(M4.makeBasis(x, y, z));
};
const axis = (v, a) => Q().setFromAxisAngle(v, a),
  rot = (q, v) => v.clone().applyQuaternion(q);
// how far q turns about the unit vector v
const twistAbout = (q, v) => wrap(2 * Math.atan2(V(q.x, q.y, q.z).dot(v), q.w));
const face = yaw => axis(UP, yaw + Math.PI); // the rest pose looks along +Z
const X = V(1, 0, 0),
  Z = V(0, 0, 1),
  SIDE = ['L', 'R'];

// Finger flexion measured from the line of the hand, per phalanx, plus thumb [across the palm, base, middle, tip].
const HANDS = {
  bar: { f: [58, 132, 176], t: [58, 34, 34, 26] },
  flat: { f: [4, 8, 10], t: [-12, 0, 0, 0] },
  open: { f: [6, 20, 28], t: [-8, 0, 4, 6] },
  relax: { f: [24, 48, 60], t: [12, 6, 10, 12] },
  fist: { f: [48, 118, 156], t: [44, 24, 28, 22] },
  chalk: { f: [30, 52, 62], t: [32, 14, 14, 14] },
};

export class Pose {
  constructor(body) {
    this.b = body;
    const r = body.rest,
      j = body.joint;
    this.r = r;
    this.SM = V(0, j.shoulderL.y, j.shoulderL.z);
    this.side = SIDE.map(s => {
      const palm = V(...body.head.palm[s]),
        S = r['uarm1' + s],
        E = r['farm1' + s],
        W = r['hand' + s],
        u = E.clone().sub(S),
        v = W.clone().sub(E),
        h = u.clone().cross(v).normalize();
      const y = r['f31' + s].clone().sub(W).normalize(),
        z = palm.clone().negate();
      z.addScaledVector(y, -z.dot(y)).normalize();
      const pn = z.clone().negate();
      const fingers = [1, 2, 3, 4, 5].map(i => {
        const p = [1, 2, 3].map(k => r[`f${i}${k}${s}`]).concat(j[`tip${i}${s}`]),
          dir = p[3].clone().sub(p[0]).normalize();
        let ax;
        if (i > 1) ax = dir.clone().cross(pn).normalize();
        else {
          const to = r['f41' + s].clone().sub(W).normalize();
          ax = dir.clone().cross(to.multiplyScalar(0.6).addScaledVector(pn, 0.8)).normalize();
        }
        const rest = [0, 1, 2].map(k => {
          const d = p[k + 1].clone().sub(p[k]).normalize();
          d.addScaledVector(ax, -d.dot(ax)).normalize();
          return i > 1 ? Math.atan2(d.dot(pn), d.dot(y)) : 0;
        });
        return { p, ax, rest, off: p.map((q, k) => q.clone().sub(k ? p[k - 1] : W)) };
      });
      const H = r['thigh1' + s],
        K = r['shin1' + s],
        A = r['foot' + s],
        T = r['toe' + s],
        t = K.clone().sub(H),
        sh = A.clone().sub(K),
        fw = T.clone().sub(A).setY(0).normalize();
      return {
        s,
        sg: s === 'L' ? 1 : -1,
        palm: pn,
        S,
        E,
        W,
        la: u.length(),
        lb: v.length(),
        BU: frame(u, h).invert(),
        BF: frame(v, h).invert(),
        BH: frame(y, z).invert(),
        hy: y,
        hz: z,
        hx: y.clone().cross(z),
        fingers,
        H,
        K,
        A,
        T,
        lt: t.length(),
        ls: sh.length(),
        BT: frame(t, X).invert(),
        BS: frame(sh, X).invert(),
        BA: frame(fw, UP).invert(),
        fw,
        u0: u.normalize(),
        t0: t.normalize(),
        sole: A.y,
      };
    });
    this.grips = this.side.map(R => new HandGrip(R));
    this.hand = [0, 1].map(() => ({
      pos: V(),
      q: Q(),
      from: null,
      w: 1,
      key: '',
      free: 0,
      dp: V(),
      fa: [0, 1, 2, 3, 4].map(() => [0, 0.3, 0.8, 1]),
    }));
    this.foot = [0, 1].map(() => ({
      pos: V(),
      q: Q(),
      toe: 0,
      key: '',
      from: null,
      w: 1,
      pole: V(0, 0, 1),
      sway: V(),
      sv: V(),
      plant: null,
    }));
    this.yaw = null;
    this.phase = 0;
    this.t = 0;
    this.run = 0;
    this.S = V();
    this.qC = Q();
    this.qP = Q();
    this.act = new Float32Array(body.act.length);
    this.vel = V();
    this.dip = 0;
    this.pump = [0, 0];
    this.chalk = [0.5, 0.5];
    this.sweat = 0;
    this.first = true;
    this.nudge = V();
    this.give = 1;
    this.eye = V();
    this.lead = 0;
  }
  // point on the body, in world space, from rest coordinates and the bone that carries it
  at(bone, p) {
    const m = this.b.bones[this.b.index[bone]].matrixWorld;
    return p.clone().sub(this.r[bone]).applyMatrix4(m);
  }

  update(dt, P, cur, opt = {}) {
    this.t += dt;
    const off = cur.clone().sub(P.pos),
      t = this.t,
      k = r => (this.first ? 1 : 1 - Math.exp(-dt * r)),
      v = P.vel,
      hs = Math.hypot(v.x, v.z);
    const wall = P.onWall,
      pole = P.climbing && !wall,
      m = P.mantle,
      ground = P.ground && !P.climbing && !m,
      slide = P.slide > 0,
      crouch = P.height < 1.2,
      air = !ground && !P.climbing && !m && !P.wall;
    if (ground) this.airT = 0;
    else if (air) this.airT = (this.airT || 0) + dt;
    // ---- which way the trunk faces
    const wallYaw = Math.atan2(P.N.x, P.N.z);
    let yaw = P.yaw,
      dev = 0;
    if (wall || m?.climb) {
      const w = m?.climb ? Math.atan2(-m.dir.x, -m.dir.z) : wallYaw;
      dev = wrap(P.yaw - w);
      yaw = w + clamp(dev * 0.3, -0.42, 0.42) + Math.sign(dev) * smooth(1.3, 2.6, Math.abs(dev)) * 0.9;
    }
    if (P.wall) {
      yaw = Math.atan2(-v.x, -v.z);
    }
    if (this.yaw === null || this.first) this.yaw = yaw;
    this.yaw += wrap(yaw - this.yaw) * k(wall ? 9 : 16);
    const f = V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)),
      right = V(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    // ---- gait clock: longer strides as speed rises
    const going = (ground && !slide) || P.wall ? hs : 0;
    this.run += (clamp(going / 6.2, 0, 1.35) - this.run) * k(10);
    const cyc = 0.95 + 0.42 * Math.max(1.2, hs);
    this.phase = (this.phase + (going * dt) / cyc) % 1;
    const run = this.run,
      ph = this.phase;
    // ---- chest: position from the simulation, plus the bounce of running and the give of a landing
    const S = P.mid().add(off),
      bob = opt.calm ? 0 : Math.min(1, run);
    S.y += (Math.abs(Math.sin(ph * 2 * Math.PI)) * 0.06 - 0.03) * bob - this.dip;
    S.addScaledVector(right, Math.sin(ph * 2 * Math.PI) * 0.02 * bob);
    // if a gripping arm would come up short, the trunk leans in and unwinds a little: contact always wins over style
    if (P.climbing) {
      let short = 0;
      P.hands.forEach((h, i) => {
        const n = this.hand[i].need;
        if (h.hold && h.arrive <= 0 && n) {
          this.nudge.addScaledVector(n, 0.55);
          short = Math.max(short, n.length());
        }
      });
      this.give += ((short > 0.004 ? 0.25 : 1) - this.give) * k(short > 0.004 ? 20 : 3);
    }
    this.nudge.multiplyScalar(Math.exp(-dt * (P.climbing ? 5 : 14)));
    if (this.nudge.length() > 0.18) this.nudge.setLength(0.18);
    S.add(this.nudge);
    const breath = Math.sin(t * (1.5 + this.sweat * 2.4)) * (0.004 + 0.004 * this.sweat);
    let lean = 0,
      roll = 0,
      twist = 0,
      pLean = 0,
      pRoll = 0,
      pTwist = 0,
      up = UP;
    this.vel.lerp(v, k(9));
    const vf = this.vel.dot(f),
      vr = this.vel.dot(right),
      tw = P.twist * this.give;
    const down = smooth(-0.45, -1.0, P.pitch);
    if (wall) {
      const pu = P.pull,
        stood = P.feet.filter(q => q.on || q.step).length;
      lean = mix(-0.1, 0.03, clamp(pu, 0, 1)) - 0.05 * clamp(-pu, 0, 1) - 0.1 * down;
      roll = -0.15 * tw - 0.03 * vr;
      twist = 0.36 * tw;
      const a = P.feet[0],
        b = P.feet[1];
      pRoll = stood > 1 ? clamp((b.p.y - a.p.y) * 0.22, -0.16, 0.16) : -0.05 * vr;
      pTwist = 0.55 * tw;
      pLean = stood ? -0.17 - 0.05 * down : 0.1;
      if (P.crouch > 0) {
        pLean = 0.35;
        lean = 0.08;
      }
    } else if (pole) {
      up = P.hang ? P.hang.clone().negate() : UP;
      const kip = clamp(vf * 0.05, -0.35, 0.35);
      lean = -kip * 0.3 - 0.05;
      pLean = kip * 1.1;
    } else if (m) {
      const w = clamp(m.t, 0, 1),
        c = Math.sin(Math.PI * w);
      lean = (m.climb ? 0.75 : 0.55) * c;
      pLean = (m.climb ? 0.95 : 0.8) * c;
    } else if (P.wall) {
      roll = P.wall.side * -0.3;
      pRoll = P.wall.side * -0.34;
      lean = 0.12;
      pLean = 0.1;
    } else if (slide) {
      lean = -0.62;
      pLean = -1.05;
      twist = 0.25;
    } else if (crouch) {
      lean = 0.62;
      pLean = 0.85;
    } else {
      const acc = clamp(vf * 0.022, -0.08, 0.19);
      lean = acc + this.dip * 1.1 + (air ? clamp(-v.y * 0.012, -0.05, 0.1) : 0);
      pLean = acc * 0.55 + this.dip * 1.9;
      roll = clamp(vr * 0.012, -0.08, 0.08);
      const s = Math.sin(ph * 2 * Math.PI) * run;
      twist = -s * 0.2;
      pTwist = s * 0.16;
      pRoll = Math.cos(ph * 2 * Math.PI) * run * 0.05;
      lean += Math.sin(t * 0.8) * 0.006;
    }
    const base = face(this.yaw);
    if (up !== UP) base.premultiply(Q().setFromUnitVectors(UP, up));
    // running sideways turns the hips to the travel, not the shoulders
    if (ground && hs > 1 && !slide) {
      const a = wrap(Math.atan2(-v.x, -v.z) - this.yaw),
        b = Math.abs(a) > Math.PI / 2 ? wrap(a + Math.PI) : a;
      this.hipYaw = (this.hipYaw || 0) + (clamp(b, -0.9, 0.9) * 0.75 - (this.hipYaw || 0)) * k(9);
    } else this.hipYaw = (this.hipYaw || 0) * (1 - k(9));
    pTwist += this.hipYaw;
    const ori = (tws, le, ro) =>
      base.clone().multiply(axis(UP, tws)).multiply(axis(X, le)).multiply(axis(Z, ro));
    this.qC.slerp(ori(twist, lean + breath * 2, roll), k(m ? 18 : 12));
    this.qP.slerp(ori(pTwist, pLean, pRoll), k(m ? 18 : 11));
    const qU = this.qC,
      qP = this.qP,
      q1 = qP.clone().slerp(qU, 0.28),
      q2 = qP.clone().slerp(qU, 0.54),
      qCh = qP.clone().slerp(qU, 0.8),
      r = this.r;
    if (pole) {
      const A = V();
      let n = 0;
      P.hands.forEach(h => {
        if (h.hold) {
          A.add(h.point);
          n++;
        }
      });
      S.copy(A.divideScalar(n)).addScaledVector(P.hang || UP, P.hang ? 0.665 : -0.665);
    }
    if (m)
      S.copy(P.pos)
        .add(off)
        .add(V(0, P.eyeH - 0.24, 0));
    // spine, built down from the shoulders
    const seg = (q, a, b) => rot(q, r[b].clone().sub(r[a])),
      pUp = S.clone().sub(rot(qU, this.SM.clone().sub(r.upper))),
      pCh = pUp.clone().sub(seg(qCh, 'chest', 'upper')),
      p2 = pCh.clone().sub(seg(q2, 'spine2', 'chest')),
      p1 = p2.clone().sub(seg(q1, 'spine1', 'spine2')),
      pP = p1.clone().sub(seg(qP, 'pelvis', 'spine1'));
    const B = this.b;
    B.set('pelvis', pP, qP);
    B.set('spine1', p1, q1);
    B.set('spine2', p2, q2);
    B.set('chest', pCh, qCh);
    B.set('upper', pUp, qU);
    // head follows the look, the neck shares the bend
    const qH = face(P.yaw).multiply(axis(X, -P.pitch)),
      lim = qU.clone().slerp(qH, Math.min(1, 1.45 / Math.max(0.01, qU.angleTo(qH)))),
      qN = qU.clone().slerp(lim, 0.45),
      pN = pUp.clone().add(seg(qU, 'upper', 'neck')),
      pH = pN.clone().add(seg(qN, 'neck', 'head'));
    B.set('neck', pN, qN);
    B.set('head', pH, lim);
    this.eye.copy(P.eye()).add(S).sub(P.mid());
    if (pole) this.eye.copy(pN).add(rot(qH, V(0, 0.141, 0.118)));
    this.S.copy(S);
    this.pel = pP;
    this.fwd = f;
    this.right = right;

    const ctx = {
      dt,
      P,
      S,
      f,
      right,
      k,
      wall,
      pole,
      m,
      ground,
      slide,
      crouch,
      air,
      run,
      ph,
      hs,
      v,
      down,
      off,
      qU,
      qP,
      pP,
      pUp,
    };
    for (const i of [0, 1]) this.legSolve(i, ctx);
    for (const i of [0, 1]) this.armSolve(i, ctx);
    this.muscles(ctx);
    this.dip *= Math.exp(-dt * 8);
    this.first = false;
    return this.eye;
  }

  // ---- blend a limb from where it was to where it is going when its job changes
  settle(L, key, pos, q, dt, dur, arc) {
    if (this.first) {
      L.key = key;
      L.pos.copy(pos);
      L.q.copy(q);
      L.w = 1;
      return 1;
    }
    if (key !== L.key) {
      L.key = key;
      L.from = { p: L.pos.clone(), q: L.q.clone() };
      L.w = 0;
      L.dur = dur;
    }
    if (L.w < 1) {
      L.w = Math.min(1, L.w + dt / L.dur);
      const e = L.w * L.w * (3 - 2 * L.w);
      L.pos.lerpVectors(L.from.p, pos, e);
      L.q.slerpQuaternions(L.from.q, q, e);
      if (arc) L.pos.addScaledVector(arc, Math.sin(Math.PI * L.w));
    } else {
      L.pos.copy(pos);
      L.q.copy(q);
    }
    return L.w;
  }

  // ================= legs =================
  legSolve(i, c) {
    const { P, dt, S, f, right, k, wall, pole, m, ground, slide, crouch, air, run, ph, qP, pP, off } = c,
      R = this.side[i],
      L = this.foot[i],
      sd = i ? 1 : -1,
      F = P.feet[i],
      r = this.r;
    const hip = pP.clone().add(rot(qP, R.H.clone().sub(r.pelvis)));
    let ank,
      q,
      pole_ = V(),
      toe = 0,
      key,
      dur = 0.16,
      arc = null;
    const footQ = (fw, upv) => frame(fw, upv).multiply(R.BA),
      N = P.N,
      T = P.T;
    const local = (x, y, z) =>
      hip
        .clone()
        .addScaledVector(right, x * sd)
        .addScaledVector(UP, y)
        .addScaledVector(f, z);
    if (wall && (F.on || F.step)) {
      const turn = F.floor ? 0.25 : 0.62 - 0.5 * Math.max(0, P.twist * sd),
        inw = N.clone()
          .negate()
          .multiplyScalar(Math.cos(turn))
          .addScaledVector(T, sd * Math.sin(turn)),
        smear = !F.lip && !F.floor,
        tilt = smear ? 0.95 : F.floor ? 0 : 0.1 - F.q * 0.14;
      const fw = inw.multiplyScalar(Math.cos(tilt)).addScaledVector(UP, Math.sin(tilt)),
        upv = UP.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(N, Math.sin(tilt));
      q = footQ(fw, upv);
      const contact = F.floor
        ? R.A.clone().setY(0).addScaledVector(R.fw, 0.04)
        : R.A.clone().addScaledVector(R.fw, 0.15).setY(0.002);
      contact.sub(R.A);
      ank = F.p.clone().sub(rot(q, contact));
      // out of leg? come up onto the toes before losing the foothold
      const maxL = R.lt + R.ls - 0.006,
        lat = V().crossVectors(UP, R.fw).normalize();
      for (let z = 1; z <= 6 && ank.distanceTo(hip) > maxL; z++) {
        const q2 = q.clone().multiply(axis(lat, z * 0.17));
        ank = F.p.clone().sub(rot(q2, contact));
        if (z === 6 || ank.distanceTo(hip) <= maxL) {
          q = q2;
          toe = -z * 0.1;
          break;
        }
      }
      key = 'w' + F.p.x.toFixed(2) + F.p.y.toFixed(2) + F.p.z.toFixed(2);
      dur = F.dur;
      arc = N.clone().multiplyScalar(0.075).addScaledVector(UP, 0.035);
      toe = F.floor ? 0 : 0.14;
      const dk = clamp(P.twist * sd, 0, 1) * 0.75,
        frog = T.clone()
          .multiplyScalar(sd * 0.95)
          .addScaledVector(N, 0.55)
          .addScaledVector(UP, 0.3),
        drop = T.clone()
          .multiplyScalar(-sd * 0.3)
          .addScaledVector(N, 1)
          .addScaledVector(UP, -0.35);
      pole_ = frog.lerp(drop, dk);
    } else if (wall || pole) {
      // hanging free: legs trail like a pendulum
      const push = this.vel.clone().multiplyScalar(-0.055);
      push.y = clamp(push.y, -0.05, 0.12);
      L.sv.addScaledVector(push.sub(L.sway), 60 * dt).multiplyScalar(Math.exp(-dt * 5));
      L.sway.addScaledVector(L.sv, dt);
      const dn = pole ? rot(qP, V(0, -1, 0)) : UP.clone().negate(),
        kn = pole ? 0.3 + 0.12 * i : 0.12 + 0.16 * i;
      ank = hip
        .clone()
        .addScaledVector(dn, 0.84 - kn * 0.22)
        .addScaledVector(f, -kn * 0.8 + (pole ? 0 : 0.06))
        .addScaledVector(right, sd * (pole ? 0.0 : 0.05))
        .add(L.sway);
      q = footQ(
        f.clone().multiplyScalar(0.55).addScaledVector(UP, -0.75),
        f.clone().multiplyScalar(0.75).addScaledVector(UP, 0.55),
      );
      key = 'hang';
      dur = 0.26;
      pole_.copy(f).addScaledVector(right, sd * 0.25);
      toe = -0.2;
    } else if (m) {
      const w = clamp(m.t, 0, 1),
        first = i === 1,
        E = m.edge.clone(),
        inn = m.dir,
        sideV = V(-inn.z, 0, inn.x).multiplyScalar(sd * 0.13);
      const a = m.climb ? (first ? 0.34 : 0.6) : first ? 0.22 : 0.4,
        b = m.climb ? (first ? 0.58 : 0.86) : first ? 0.62 : 0.86,
        e = smooth(a, b, w),
        low = m.climb
          ? hip
              .clone()
              .addScaledVector(UP, -0.74)
              .addScaledVector(inn, -0.1)
              .add(sideV.clone().multiplyScalar(0.4))
          : local(0.08, -0.8, -0.12);
      const on = m.to
        .clone()
        .addScaledVector(inn, first ? 0.04 : -0.06)
        .add(sideV)
        .setY(m.top + R.sole);
      ank = low.lerp(on, e).addScaledVector(UP, Math.sin(Math.PI * e) * (first ? 0.2 : 0.14));
      const pt = (1 - e) * 0.7;
      q = footQ(
        inn.clone().multiplyScalar(Math.cos(pt)).addScaledVector(UP, -Math.sin(pt)),
        UP.clone().multiplyScalar(Math.cos(pt)).addScaledVector(inn, Math.sin(pt)),
      );
      key = 'mantle';
      dur = 0.12;
      pole_.copy(inn).addScaledVector(sideV, first ? 4.5 : 2);
    } else if (slide) {
      const front = i === 0;
      ank = V()
        .copy(P.pos)
        .add(off)
        .addScaledVector(f, front ? 0.82 : 0.22)
        .addScaledVector(right, front ? -0.06 : 0.16)
        .setY(P.pos.y + off.y + (front ? 0.11 : 0.1));
      q = footQ(
        front
          ? f.clone().multiplyScalar(0.75).addScaledVector(UP, 0.6)
          : f.clone().multiplyScalar(0.7).addScaledVector(right, 0.7),
        front ? UP.clone().multiplyScalar(0.75).addScaledVector(f, -0.6) : UP.clone(),
      );
      key = 'slide';
      dur = 0.14;
      pole_
        .copy(UP)
        .addScaledVector(f, 0.4)
        .addScaledVector(right, front ? 0 : 0.9);
    } else if (P.wall) {
      const n = P.wall.n,
        x = ((ph + (i ? 0.5 : 0) + 0.5) % 1) - 0.5,
        st = 0.34,
        z = Math.abs(x) < st / 2 ? (-x / st) * 0.9 : 0,
        sw = Math.abs(x) < st / 2 ? 0 : 1,
        w = sw ? (((x + 1) % 1) - st / 2) / (1 - st) : 0,
        zz = sw ? mix(-0.45, 0.45, smooth(0, 1, w)) : z,
        lift = sw ? Math.sin(Math.PI * w) * 0.3 : 0;
      const d = P.touchWall(1.4),
        out = d ? Math.hypot(P.pos.x - d.q.x, P.pos.z - d.q.z) : 0.5;
      ank = P.pos
        .clone()
        .add(off)
        .addScaledVector(n, -out + 0.1 + lift)
        .addScaledVector(f, zz)
        .setY(P.pos.y + off.y + 0.3 + (i === (P.wall.side > 0 ? 0 : 1) ? 0.12 : 0) + lift * 0.5);
      q = footQ(f.clone().multiplyScalar(0.9).addScaledVector(UP, 0.35), n.clone().addScaledVector(UP, 0.5));
      key = 'wrun';
      dur = 0.12;
      pole_.copy(f).addScaledVector(n, 0.5).addScaledVector(UP, 0.4);
    } else if (air) {
      const rise = smooth(-3, 4, P.vel.y),
        lead = i === this.lead,
        a = Math.min(1, (this.airT || 0) * 5),
        y = lead ? mix(-0.8, -0.52, rise) : mix(-0.84, -0.74, rise),
        z = lead ? mix(0.2, 0.3, rise) : mix(0.06, -0.34, rise);
      ank = local(0.07, y, z * a);
      const pt = lead ? mix(-0.15, 0.35, rise) : mix(0.0, 1.0, rise);
      q = footQ(
        f.clone().multiplyScalar(Math.cos(pt)).addScaledVector(UP, -Math.sin(pt)),
        UP.clone().multiplyScalar(Math.cos(pt)).addScaledVector(f, Math.sin(pt)),
      );
      key = 'air';
      dur = 0.15;
      pole_.copy(f).addScaledVector(right, sd * 0.18);
      const gy = c.floor ?? -1e9;
      if (ank.y < gy + R.sole) ank.y = gy + R.sole;
    } else {
      const gy = P.pos.y + off.y,
        sp = c.hs;
      if (sp > 0.7) {
        const d = V(c.v.x, 0, c.v.z).normalize(),
          back = d.dot(f) < -0.3 ? -1 : 1,
          cyc = 0.95 + 0.42 * Math.max(1.2, sp),
          st = clamp(0.64 - 0.047 * sp, 0.24, 0.6),
          x = ((ph + (i ? 0.5 : 0) + 0.5) % 1) - 0.5,
          half = st / 2,
          reach = half * cyc,
          ru = clamp(sp / 6.2, 0, 1.2) * (crouch ? 0.4 : 1);
        let z,
          y = 0,
          pt = 0;
        if (Math.abs(x) <= half) {
          z = -x * cyc;
          const e = (x + half) / st;
          pt = smooth(0.45, 1, e) * (0.45 + 0.5 * ru) - (1 - smooth(0, 0.22, e)) * 0.18;
          y = smooth(0.5, 1, e) * (0.05 + 0.07 * ru);
        } else {
          const w = (((x + 1) % 1) - half) / (1 - st);
          z = mix(-reach, reach, smooth(-0.05, 0.98, w)) + bump(w, 0.86, 0.12) * 0.06;
          y =
            (0.05 + 0.07 * ru) * (1 - smooth(0, 0.3, w)) +
            ru * (0.44 * bump(w, 0.34, 0.21) + 0.2 * bump(w, 0.66, 0.17)) +
            (1 - Math.min(1, ru)) * 0.08 * Math.sin(Math.PI * w);
          pt = mix(0.95 * ru + 0.3, -0.18, smooth(0.12, 0.92, w));
        }
        ank = V(P.pos.x + off.x, gy + R.sole + y, P.pos.z + off.z)
          .addScaledVector(d, z * 0.98)
          .addScaledVector(right, sd * mix(0.11, 0.065, Math.min(1, ru)) * 1);
        const fd = d.clone().multiplyScalar(back);
        fd.lerp(f, 0.35).normalize();
        q = footQ(
          fd.clone().multiplyScalar(Math.cos(pt)).addScaledVector(UP, -Math.sin(pt)),
          UP.clone().multiplyScalar(Math.cos(pt)).addScaledVector(fd, Math.sin(pt)),
        );
        toe = Math.max(0, pt) * 0.6 * (Math.abs(x) <= half ? 1 : 0.2);
        key = 'gait';
        dur = 0.13;
        L.plant = null;
        pole_.copy(fd).addScaledVector(right, sd * 0.1);
      } else {
        // standing: feet stay planted and step only when the body has moved or turned away from them
        const want = V(P.pos.x + off.x, gy + R.sole, P.pos.z + off.z)
            .addScaledVector(right, sd * 0.115)
            .addScaledVector(f, sd * 0.035),
          other = this.foot[1 - i];
        if (
          !L.plant ||
          (L.w >= 1 &&
            other.w >= 1 &&
            (L.plant.p.distanceTo(want) > 0.17 || Math.abs(wrap(L.plant.yaw - this.yaw)) > 0.6))
        )
          L.plant = { p: want, yaw: this.yaw, n: (L.plant?.n || 0) + 1 };
        ank = L.plant.p.clone();
        ank.y = gy + R.sole;
        const a = L.plant.yaw - sd * 0.16,
          fd = V(-Math.sin(a), 0, -Math.cos(a));
        q = footQ(fd, UP);
        key = 'stand' + L.plant.n;
        dur = 0.22;
        arc = V(0, 0.06, 0);
        pole_.copy(fd).addScaledVector(right, sd * 0.12);
      }
    }
    this.settle(L, key, ank, q, dt, dur, arc);
    L.toe += (toe - L.toe) * k(16);
    L.pole.lerp(pole_.normalize(), k(12)).normalize();
    // two bones
    const d = L.pos.clone().sub(hip);
    let l = d.length();
    const max = R.lt + R.ls - 0.004;
    if (l > max) {
      L.pos.copy(hip).addScaledVector(d, max / l);
      d.copy(L.pos).sub(hip);
      l = max;
    }
    d.divideScalar(l);
    L.over = l / max;
    const p = L.pole.clone().addScaledVector(d, -L.pole.dot(d)).normalize(),
      x = (R.lt ** 2 - R.ls ** 2 + l * l) / (2 * l),
      y = Math.sqrt(Math.max(0, R.lt ** 2 - x * x)),
      kn = hip.clone().addScaledVector(d, x).addScaledVector(p, y),
      h = p.clone().cross(d).normalize(),
      t = kn.clone().sub(hip),
      s = L.pos.clone().sub(kn);
    const qT = frame(t, h).multiply(R.BT),
      qS = frame(s, h).multiply(R.BS),
      B = this.b,
      sw = Q().setFromUnitVectors(rot(qP, R.t0), t.clone().normalize()).multiply(qP),
      q1 = sw.slerp(qT, 0.5);
    B.set('thigh1' + R.s, hip, q1);
    B.set('thigh2' + R.s, hip.clone().add(rot(qT, r['thigh2' + R.s].clone().sub(R.H))), qT);
    B.set('shin1' + R.s, kn, qS);
    // ankle twist is shared down the shin
    const rel = L.q.clone().multiply(qS.clone().invert()),
      sn = s.clone().normalize(),
      qS2 = axis(sn, twistAbout(rel, sn) * 0.5).multiply(qS);
    B.set('shin2' + R.s, kn.clone().add(rot(qS, r['shin2' + R.s].clone().sub(R.K))), qS2);
    B.set('foot' + R.s, L.pos, L.q);
    const lat = V().crossVectors(UP, R.fw).normalize();
    B.set(
      'toe' + R.s,
      L.pos.clone().add(rot(L.q, R.T.clone().sub(R.A))),
      L.q.clone().multiply(axis(lat, -L.toe)),
    );
    L.bend = Math.PI - Math.acos(clamp((R.lt ** 2 + R.ls ** 2 - l * l) / (2 * R.lt * R.ls), -1, 1));
    L.knee = kn;
    L.hip = hip;
  }

  // ================= arms =================
  // Finger joints from absolute angles in radians [swing, base, middle, tip]; the thumb takes [across the palm, base, middle, tip].
  // Fills joint offsets from the wrist and orientations, in the rest frame of the hand, and returns the tip.
  finger(R, i, a, out) {
    const F = R.fingers[i],
      p = V(),
      sw = i ? axis(R.hz, a[0]) : axis(R.hy, a[0] * -R.sg);
    let q;
    for (let k = 0; k < 3; k++) {
      p.add(k ? rot(q, F.off[k]) : F.off[0]);
      q = axis(F.ax, a[k + 1] - F.rest[k]);
      q.premultiply(sw);
      if (out) {
        out.p[k] = p.clone();
        out.q[k] = q;
      }
    }
    return p.add(rot(q, F.off[3]));
  }
  // poles and ropes: a plain wrap of the whole hand
  wrap(R, h) {
    const o = h.hold,
      G = h.point.clone(),
      sd = R.s === 'R' ? 1 : -1,
      y =
        o.type === 'bell'
          ? this.fwd.clone().addScaledVector(UP, 0.25)
          : UP.clone().addScaledVector(this.fwd, 0.1),
      z = o.type === 'bell' ? this.right.clone().multiplyScalar(sd) : this.fwd.clone().negate();
    if (o.type === 'bar') {
      const a = o.t;
      z.addScaledVector(a, -z.dot(a)).normalize();
      y.addScaledVector(a, -y.dot(a));
    }
    const q = frame(y, z).multiply(R.BH),
      c = R.fingers[2].p[0].clone().sub(R.W).addScaledVector(R.palm, 0.036).addScaledVector(R.hy, 0.004);
    return { p: G.sub(rot(q, c)), q };
  }
  armSolve(i, c) {
    const { P, dt, S, f, right, k, wall, pole, m, slide, crouch, air, run, ph, qU, pUp, qP, pP } = c,
      R = this.side[i],
      A = this.hand[i],
      h = P.hands[i],
      sd = i ? 1 : -1,
      r = this.r,
      B = this.b,
      s = R.s;
    const clavP = pUp.clone().add(rot(qU, r['clav' + s].clone().sub(r.upper))),
      sh0 = clavP.clone().add(rot(qU, R.S.clone().sub(r['clav' + s]))),
      chestUp = rot(qU, UP),
      hq = (y, z) => frame(y, z).multiply(R.BH);
    const at = (x, y, z) =>
      S.clone()
        .addScaledVector(right, x * sd)
        .addScaledVector(UP, y)
        .addScaledVector(f, z);
    let pos,
      q,
      fi = HANDS.relax.f,
      th = HANDS.relax.t,
      key,
      dur = 0.18,
      arc = null,
      pl = null,
      level = false;
    if (h.hold) {
      const o = h.hold;
      if (o.n.lengthSq()) {
        const G = this.grips[i];
        if (A.gid !== h.at || G.h !== o) {
          seeLedge(o, h.point);
          G.take(o, h.point, sd);
          A.gid = h.at;
          A.landed = 0;
        }
        // the hand lines up with the arm that hangs from it, as far as the edge allows
        const dir = h.point.clone().sub(sh0);
        dir.addScaledVector(G.W.n, -dir.dot(G.W.n));
        if (dir.dot(G.b) < 0) dir.negate();
        const roll = G.upright
          ? 0
          : clamp(Math.atan2(G.b.clone().cross(dir).dot(G.W.n), G.b.dot(dir)), -0.8, 0.8) * 0.8;
        const Pm = G.solve(
          sh0,
          {
            a: R.la,
            b: R.lb,
            pole: A.up || UP.clone().negate(),
            twist: (Pm, v, hn) =>
              twistAbout(hq(Pm.y, Pm.z).multiply(frame(v, hn).multiply(R.BF).invert()), v),
          },
          roll,
          dt,
          this.first || h.arrive <= dt * 2,
        );
        pos = Pm.pos;
        q = hq(Pm.y, Pm.z);
        level = true;
      } else {
        const g = this.wrap(R, h);
        pos = g.p;
        q = g.q;
        fi = HANDS.bar.f;
        th = HANDS.bar.t;
      }
      key = 'g' + h.at;
      dur = h.hold.n.lengthSq() ? Math.max(0.12, h.flight + 0.015) : 0.1;
      const n = h.hold.n.lengthSq() ? h.hold.n : f.clone().negate();
      arc = n.clone().multiplyScalar(0.075).addScaledVector(UP, 0.03);
      A.free = 0;
      const tr = Math.max(0, 0.35 - h.strength) * 0.01 + (h.hold.crumble ? h.hold.timer * 0.0016 : 0);
      pos.x += Math.sin(this.t * 61 + sd) * tr;
      pos.y += Math.sin(this.t * 73) * tr * 0.6;
    } else {
      A.free += dt;
      if (m) {
        const w = clamp(m.t, 0, 1),
          inn = m.dir,
          sv = V(-inn.z, 0, inn.x),
          E = m.edge
            .clone()
            .addScaledVector(inn, 0.075)
            .addScaledVector(sv, sd * 0.23)
            .setY(m.top + 0.03),
          press = m.climb || i === 0 || m.d > 0.9;
        if (press && w < (m.climb ? 0.66 : 0.62)) {
          pos = E;
          q = hq(inn.clone().addScaledVector(sv, -sd * 0.35), UP.clone().addScaledVector(inn, -0.12));
          fi = HANDS.flat.f;
          th = HANDS.flat.t;
          pl = f
            .clone()
            .multiplyScalar(-1)
            .addScaledVector(sv, sd * 0.55);
        } else {
          pos = at(0.3, -0.34, 0.22);
          q = hq(f.clone().addScaledVector(UP, -0.3), UP.clone().addScaledVector(right, sd * 0.6));
        }
        key = press && w < (m.climb ? 0.66 : 0.62) ? 'press' : 'mfree';
        dur = 0.14;
      } else if ((h.want && h.target) || (air && h.want)) {
        // reaching for something not held yet
        const aim = h.target
          ? h.tpoint.clone().sub(sh0)
          : P.look().multiplyScalar(0.6).addScaledVector(UP, 0.35);
        aim.setLength(Math.min(aim.length(), 0.56));
        pos = sh0.clone().add(aim).addScaledVector(UP, -0.03);
        q = hq(
          aim.clone().normalize().addScaledVector(UP, 0.35),
          f.clone().negate().addScaledVector(UP, 0.35),
        );
        fi = HANDS.open.f;
        th = HANDS.open.t;
        key = 'reach';
        dur = 0.13;
      } else if (wall || pole) {
        const cy = A.free % 5.2;
        if (A.free > 0.75 && cy > 0.75 && cy < 2.1) {
          // dip into the chalk bag
          const dip = Math.sin(clamp((cy - 1.0) / 0.8, 0, 1) * Math.PI * 3) * 0.018;
          pos = pP.clone().add(rot(qP, V(-sd * 0.012, 1.035 + dip, -0.185).sub(r.pelvis)));
          q = hq(
            UP.clone().negate().addScaledVector(f, -0.25),
            f
              .clone()
              .negate()
              .addScaledVector(right, sd * 0.5),
          );
          fi = HANDS.chalk.f;
          th = HANDS.chalk.t;
          key = 'chalk';
          dur = 0.34;
          pl = f
            .clone()
            .negate()
            .addScaledVector(right, sd * 0.9);
          if (cy > 1.2) this.chalk[i] = Math.min(1, this.chalk[i] + dt * 1.1);
        } else if (A.free > 0.75) {
          const w = Math.sin(this.t * 19) * 0.012;
          pos = sh0
            .clone()
            .addScaledVector(UP, -0.52)
            .addScaledVector(right, sd * (0.1 + w))
            .addScaledVector(f, -0.02 + w);
          q = hq(
            UP.clone()
              .negate()
              .addScaledVector(right, sd * w * 10),
            right.clone().multiplyScalar(sd),
          );
          key = 'shake';
          dur = 0.32;
        } else {
          pos = sh0
            .clone()
            .addScaledVector(UP, -0.08)
            .addScaledVector(f, 0.26)
            .addScaledVector(right, sd * 0.05);
          q = hq(UP.clone(), f.clone().negate());
          fi = HANDS.open.f;
          th = HANDS.open.t;
          key = 'ready';
          dur = 0.16;
        }
      } else if (P.wall) {
        const inner = P.wall.side > 0 ? i === 0 : i === 1;
        if (inner) {
          pos = at(0.34, 0.06, 0.16);
          q = hq(UP.clone().addScaledVector(f, 0.7), P.wall.n.clone());
          fi = HANDS.flat.f;
          th = HANDS.flat.t;
        } else {
          pos = at(0.46, -0.12, 0.06);
          q = hq(right.clone().multiplyScalar(sd).addScaledVector(f, 0.5), UP.clone());
          fi = HANDS.open.f;
          th = HANDS.open.t;
        }
        key = 'wr' + inner;
        dur = 0.14;
      } else if (slide) {
        pos = i ? at(0.36, -0.42, -0.3) : at(0.2, -0.14, 0.34);
        q = hq(
          i ? f.clone().multiplyScalar(-0.4).addScaledVector(right, 0.8) : f.clone().addScaledVector(UP, 0.4),
          UP.clone(),
        );
        fi = HANDS.open.f;
        th = HANDS.open.t;
        key = 'slide';
        dur = 0.15;
      } else if (air) {
        const up_ = smooth(-6, 3, c.v.y);
        pos = at(mix(0.44, 0.32, up_), mix(0.02, -0.14, up_), mix(0.18, 0.3, up_));
        q = hq(
          f
            .clone()
            .addScaledVector(right, sd * 0.5)
            .addScaledVector(UP, 0.25),
          UP.clone().addScaledVector(right, sd * 0.5),
        );
        fi = HANDS.open.f;
        th = HANDS.open.t;
        key = 'air';
        dur = 0.18;
      } else {
        // arms counter the legs: folded and pumping at a run, loose at a walk
        const g = Math.min(1, run),
          w = Math.sin(ph * 2 * Math.PI + (i ? 0 : Math.PI)),
          sw = w * g,
          dn = 1 - smooth(0.15, 0.75, g);
        const rp = at(
            0.235 - 0.075 * Math.max(0, sw),
            -0.345 + 0.115 * sw + 0.05 * Math.max(0, sw),
            0.085 + 0.245 * sw,
          ),
          wp = at(0.245, -0.555 + Math.sin(this.t * 1.5 + i) * 0.003, 0.045 + 0.2 * sw);
        pos = rp.lerp(wp, dn);
        const ry = f.clone().addScaledVector(UP, 0.35 + 0.6 * sw),
          wy = UP.clone()
            .negate()
            .addScaledVector(f, 0.12 + sw * 0.4);
        q = hq(
          ry.lerp(wy, dn),
          right
            .clone()
            .multiplyScalar(sd)
            .addScaledVector(UP, 0.25 * (1 - dn))
            .addScaledVector(f, 0.12),
        );
        fi = HANDS.fist.f.map((x, j) => mix(x * 0.82, HANDS.relax.f[j], dn));
        th = HANDS.fist.t.map((x, j) => mix(x, HANDS.relax.t[j], dn));
        key = 'gait';
        dur = 0.18;
        pl = f
          .clone()
          .negate()
          .multiplyScalar(0.9)
          .addScaledVector(UP, -0.5)
          .addScaledVector(right, sd * 0.3);
        if (crouch) pos.addScaledVector(f, 0.14).addScaledVector(UP, 0.05);
      }
    }
    const w = this.settle(A, key, pos, q, dt, dur, arc);
    // ---- shoulder girdle: the blade swings up and round as the arm rises
    const to = A.pos.clone().sub(sh0),
      reach = to.length(),
      dir = to.clone().divideScalar(reach || 1),
      cf = rot(qU, Z),
      el = clamp((dir.dot(chestUp) + 0.25) * 0.62, 0, 1) * smooth(0.3, 0.6, reach),
      pr = clamp(dir.dot(cf), -0.5, 1) * smooth(0.25, 0.55, reach),
      far = smooth(0.4, 0.53, reach);
    const e = (0.12 + 0.4 * far) * el,
      qCl = qU
        .clone()
        .multiply(axis(Z, R.sg * e))
        .multiply(axis(UP, -R.sg * pr * 0.2));
    let sh = clavP.clone().add(rot(qCl, R.S.clone().sub(r['clav' + s])));
    let d = A.pos.clone().sub(sh),
      l = d.length();
    const max = R.la + R.lb - 0.003;
    if (l > max) {
      const give = Math.min(0.035, l - max);
      sh.addScaledVector(d, give / l);
      clavP.addScaledVector(d, (give * 0.6) / l);
      d = A.pos.clone().sub(sh);
      l = d.length();
    }
    A.over = l - max;
    A.need = l > max ? d.clone().multiplyScalar((l - max) / l) : null;
    if (l > max) {
      A.pos.copy(sh).addScaledVector(d, max / l);
      d.multiplyScalar(max / l);
      l = max;
    }
    d.divideScalar(l);
    // ---- elbow: hangs down and a little out; tucks to the ribs in a lock-off, flares when the hand is turned in
    const p0 =
      pl ||
      (h.hold
        ? UP.clone()
            .negate()
            .addScaledVector(right, sd * mix(0.62, 0.2, clamp((0.42 - l) / 0.3, 0, 1)))
            .addScaledVector(f, -0.42)
        : UP.clone()
            .negate()
            .addScaledVector(right, sd * 0.45)
            .addScaledVector(f, -0.3));
    p0.normalize();
    A.dp.lerp(p0, A.dp.lengthSq() ? k(13) : 1).normalize();
    const p = A.dp.clone().addScaledVector(d, -A.dp.dot(d));
    if (p.lengthSq() < 1e-4) p.copy(right).multiplyScalar(sd);
    p.normalize();
    const x = (R.la ** 2 - R.lb ** 2 + l * l) / (2 * l),
      y = Math.sqrt(Math.max(0, R.la ** 2 - x * x)),
      mid = sh.clone().addScaledVector(d, x);
    // a forearm turns about a right angle each way; past that the whole elbow has to swing round
    const twistAt = a => {
      const p2 = p.clone().applyQuaternion(axis(d, a)),
        v2 = A.pos.clone().sub(mid).addScaledVector(p2, -y),
        q2 = frame(v2, p2.clone().cross(d)).multiply(R.BF);
      return twistAbout(A.q.clone().multiply(q2.invert()), v2.normalize());
    };
    const Gw = level && this.grips[i].W ? this.grips[i] : null,
      elbowAt = a => mid.clone().addScaledVector(p.clone().applyQuaternion(axis(d, a)), y);
    let bestA = 0,
      bestC = 1e9;
    for (let n = -10; n <= 10; n++) {
      const a = n * 0.2,
        tw = Math.abs(twistAt(a)),
        e2 = elbowAt(a),
        up = e2.clone().sub(sh).dot(UP) / R.la,
        c2 =
          Math.max(0, tw - 1.0) * 1.5 +
          Math.max(0, tw - 1.45) * 5 +
          Math.abs(a) * 0.42 +
          Math.max(0, up - 0.35) * 1.2 +
          Math.abs(a - (A.sw || 0)) * 0.1 +
          (Gw
            ? Gw.inside(Gw.W, e2, 0.045) * 28 + Gw.inside(Gw.W, e2.clone().lerp(A.pos, 0.4), 0.036) * 24
            : 0);
      if (c2 < bestC) {
        bestC = c2;
        bestA = a;
      }
    }
    A.sw = (A.sw || 0) + (bestA - (A.sw || 0)) * k(11);
    p.applyQuaternion(axis(d, A.sw));
    A.up = p.clone();
    const eb = mid.clone().addScaledVector(p, y),
      hn = p.clone().cross(d).normalize(),
      u = eb.clone().sub(sh),
      v = A.pos.clone().sub(eb),
      vn = v.clone().normalize();
    const qA = frame(u, hn).multiply(R.BU),
      qF = frame(v, hn).multiply(R.BF),
      qSw = Q().setFromUnitVectors(rot(qCl, R.u0), u.clone().normalize()).multiply(qCl);
    B.set('clav' + s, clavP, qCl);
    [0.12, 0.5, 0.88].forEach((f, n) =>
      B.set(
        `uarm${n + 1}${s}`,
        sh.clone().add(rot(qA, r[`uarm${n + 1}${s}`].clone().sub(R.S))),
        qSw.clone().slerp(qA, f),
      ),
    );
    const rel = A.q.clone().multiply(qF.clone().invert()),
      tw = twistAbout(rel, vn);
    [0, 0.3, 0.66, 0.97].forEach((f, n) =>
      B.set(
        `farm${n + 1}${s}`,
        eb.clone().add(rot(qF, r[`farm${n + 1}${s}`].clone().sub(R.E))),
        axis(vn, tw * f).multiply(qF),
      ),
    );
    B.set('hand' + s, A.pos, A.q);
    A.twist = tw;
    A.bow = vn.angleTo(rot(A.q, R.hy)) / D;
    A.bend = Math.PI - Math.acos(clamp((R.la ** 2 + R.lb ** 2 - l * l) / (2 * R.la * R.lb), -1, 1));
    A.lift = dir.dot(chestUp);
    A.reach = reach;
    // ---- fingers: open in flight, then each one bent to its own spot on the stone
    const flying = h.hold && w < 0.74,
      rad = x => x * D,
      inv = A.q.clone().invert(),
      G = this.grips[i],
      loc = v => {
        const x = v.applyQuaternion(inv);
        return V(x.dot(R.hx), x.dot(R.hy), x.dot(R.hz));
      },
      out = { p: [], q: [] };
    const base = flying ? HANDS.open : level ? null : { f: fi, t: th },
      touch = level && !flying;
    if (touch) A.landed = Math.min(1, (A.landed || 0) + dt / 0.14);
    const kf = touch && A.landed >= 1 ? 1 : k(h.hold ? 32 : 16);
    let dip = null;
    for (let n = 1; n < 5; n++) {
      let a;
      if (touch) {
        const C = G.contacts?.[n];
        if (C) {
          const d = loc(C.d.clone()),
            o = G.bend(G.f[n], loc(C.p.clone().sub(A.pos)), Math.atan2(-d.z, d.y), {});
          a = [o.yaw, o.a, o.b, o.c];
        } else a = [0, ...G.spare(n, A.pos, G.frame(rot(A.q, R.hy), rot(A.q, R.hz)))];
      } else {
        const b = base ?? { f: fi },
          splay = (n - 2.5) * 1.5;
        a = [0, rad(b.f[0] + splay), rad(b.f[1] + splay * 1.5), rad(b.f[2])];
      }
      const c = A.fa[n],
        kk = touch && G.contacts?.[n] ? kf : k(18);
      for (let j = 0; j < 4; j++) c[j] += (a[j] - c[j]) * kk;
      out.p = [];
      out.q = [];
      this.finger(R, n, c, out);
      for (let j = 0; j < 3; j++)
        B.set(`f${n + 1}${j + 1}${s}`, A.pos.clone().add(rot(A.q, out.p[j])), A.q.clone().multiply(out.q[j]));
      if (n === 1) dip = A.pos.clone().add(rot(A.q, out.p[2]));
    }
    // ---- thumb: reaches for its spot from the pose that suits the grip
    const tp = touch
        ? { lock: [52, 20, 38, 62], pinch: [66, 10, 24, 40], face: [26, 6, 14, 24] }[G.g.thumb]
        : (base ?? { t: th }).t,
      want = [rad(tp[0]), rad(tp[1]), rad(tp[1] + tp[2]), rad(tp[1] + tp[2] + tp[3])],
      c0 = A.fa[0];
    if (touch) {
      const spot = G.thumbSpot(
          { Q: G.frame(rot(A.q, R.hy), rot(A.q, R.hz)), pos: A.pos, z: rot(A.q, R.hz) },
          dip,
        )
          ?.sub(A.pos)
          .applyQuaternion(inv),
        cost = x => {
          const m = [0, 0, 0];
          out.p = m;
          out.q = [0, 0, 0];
          const tip = this.finger(R, 0, x, out),
            at = v => rot(A.q, v).add(A.pos);
          return (
            (spot ? Math.min(3, tip.distanceToSquared(spot) * 1500) : 0) +
            x.reduce((q, v, j) => q + (v - want[j]) ** 2, 0) * 0.07 +
            Math.max(0, x[1] - x[2]) * 2 +
            Math.max(0, x[2] - x[3] - 0.35) * 2 +
            (G.inside(G.W, at(tip), 0.01) +
              G.inside(G.W, at(out.p[2].clone()), 0.011) +
              G.inside(G.W, at(out.p[1].clone()), 0.012) +
              G.inside(G.W, at(out.p[2].clone().lerp(tip, 0.5)), 0.011)) *
              130
          );
        };
      if (!A.landed || A.landed < 0.2 || cost(c0) > 0.45) {
        let b0 = 1e9,
          s0 = null;
        for (const s of [
          want,
          [-0.25, 0.1, 0.2, 0.3],
          [0.2, -0.1, 0.1, 0.3],
          [0.6, -0.2, 0.2, 0.7],
          [1.0, 0.1, 0.5, 1.0],
          [0.9, -0.4, 0.0, 0.3],
          [-0.5, -0.45, -0.2, 0],
          [0.3, -0.5, -0.35, -0.2],
          [-0.4, 0.5, 0.9, 1.3],
          [-0.7, 0.5, 1.2, 1.1],
          [1, 0.1, 0.1, 0.9],
          [0.8, -0.6, -0.4, 0],
          [1.1, 0.3, 0, 0.5],
        ]) {
          const cc = cost(s);
          if (cc < b0) {
            b0 = cc;
            s0 = s;
          }
        }
        if (cost(c0) > b0 + (A.landed < 0.2 ? 0 : 0.25)) for (let q = 0; q < 4; q++) c0[q] = s0[q];
      }
      let bc = cost(c0);
      const rounds = A.landed < 1 ? 4 : 1;
      for (let z = 0; z < rounds; z++)
        for (const st of [0.22, 0.07])
          for (let j = 0; j < 4; j++)
            for (const g of [1, -1]) {
              const x = c0.slice();
              x[j] = clamp(x[j] + g * st, j ? -0.6 : -0.8, j ? 2.2 : 1.5);
              const cc = cost(x);
              if (cc < bc - 1e-5) {
                bc = cc;
                for (let q = 0; q < 4; q++) c0[q] = x[q];
              }
            }
    } else for (let j = 0; j < 4; j++) c0[j] += (want[j] - c0[j]) * k(18);
    out.p = [];
    out.q = [];
    this.finger(R, 0, c0, out);
    for (let j = 0; j < 3; j++)
      B.set(`f1${j + 1}${s}`, A.pos.clone().add(rot(A.q, out.p[j])), A.q.clone().multiply(out.q[j]));
  }

  // ---- muscles: who is working, and how hard
  muscles({ P, dt, wall, pole, m, run, ph, k }) {
    const a = {},
      T = this.act,
      G = this.b.group;
    const press = m ? Math.sin(Math.PI * clamp(m.t * 1.25, 0, 1)) : 0,
      cut = (wall || pole) && !P.feet.some(f => f.on) ? 1 : 0;
    [0, 1].forEach(i => {
      const s = SIDE[i],
        A = this.hand[i],
        L = this.foot[i],
        h = P.hands[i],
        F = P.feet[i],
        load = pole ? (h.hold ? 0.6 : 0) : h.load,
        bend = clamp((A.bend || 0) / 2.3, 0, 1),
        pull = clamp(P.pull * 0.6 + (P.hands[1 - i].reach ? 0.55 : 0), 0, 1),
        thin = h.hold ? clamp(0.55 + Math.max(0, h.hold.drain) * 1.6, 0, 1.1) : 0,
        up = clamp(A.lift || 0, 0, 1),
        reachUp = h.reach || h.arrive > 0 ? 1 : 0;
      a['biceps' + s] = load * (0.25 + 1.0 * bend) + bend * 0.22 + run * bend * 0.15;
      a['flexor' + s] = load * (0.45 + 0.75 * thin) + (run > 0.3 ? 0.15 : 0);
      a['extensor' + s] = load * (0.35 + 0.5 * thin) + 0.12 * bend + press * 0.5;
      a['triceps' + s] = press * 1.05 + (1 - bend) * 0.12 + load * 0.18 + reachUp * 0.25;
      a['delt' + s] =
        0.1 + 0.55 * up * (h.hold ? 0.45 + load * 0.5 : 1) + reachUp * 0.4 + press * 0.6 + run * 0.12;
      a['lat' + s] = load * (0.35 + 0.75 * bend + 0.4 * pull) + press * 0.35;
      a['trap' + s] = load * (0.3 + 0.45 * pull) + 0.3 * up * reachUp + press * 0.3;
      a['pec' + s] = load * 0.22 * bend + press * 0.85;
      const kb = clamp((L.bend || 0) / 2.2, 0, 1),
        st = wall && F.on ? 0.5 + 0.5 * F.q : 0,
        x = Math.abs(((ph + (i ? 0.5 : 0) + 0.5) % 1) - 0.5) < 0.16 ? 1 : 0,
        dr = P.hands.some(z => z.reach) ? 0.5 : 0;
      a['quad' + s] = st * (0.25 + 0.45 * kb + dr) + run * (x * 0.75 + 0.15) + press * 0.6 * i + this.dip * 3;
      a['ham' + s] = st * (0.2 + 0.4 * kb) + run * (0.55 - 0.3 * x);
      a['calf' + s] =
        st * (F.floor ? 0.15 : 0.65 + dr * 0.5) + run * x * 0.95 + (P.vel.y > 2 && !P.climbing ? 0.5 : 0);
      const low = 1 - h.strength;
      this.pump[i] += (clamp(low * 1.05 + load * 0.3, 0, 1.15) - this.pump[i]) * k(1.8);
      this.chalk[i] = Math.max(0.18, this.chalk[i] - (h.hold ? dt * 0.006 : 0));
    });
    a.abs =
      0.15 + cut * 0.75 + press * 0.3 + (pole ? (0.5 * Math.abs(this.vel.dot(this.fwd))) / 6 : 0) + run * 0.2;
    for (const n in a) {
      const j = G[n];
      T[j] += (Math.min(1.15, 0.06 + a[n]) - T[j]) * k(a[n] > T[j] ? 13 : 6);
    }
    const work = Math.max(...P.hands.map(h => (h.hold ? 1 - h.strength : 0)), run > 0.9 ? 0.5 : 0);
    this.sweat += (work - this.sweat) * k(0.35);
    this.b.act.set(T);
    const u = this.b.u;
    u.uPump.value.set(this.pump[0], this.pump[1]);
    u.uChalk.value.set(this.chalk[0], this.chalk[1]);
    u.uSweat.value = this.sweat;
  }
}
