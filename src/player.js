// Movement and climbing. Pure simulation: no DOM, no rendering. Hand 0 is left, hand 1 is right, and so are the feet.
//
// On the wall the climber is a chest hanging from two arms of human length and standing on two feet. A hand cannot simply teleport
// to a hold: the body first shifts, twists and locks off until the hold is within an arm's length, then the hand goes.
import * as THREE from 'three';
import { boxes, holds, holdsNear, loose, checkpoints, coins } from './world.js';
import { BODY, chestFor } from './reach.js';
import { V, clamp, mix, smooth } from './maths.js';

const UP = V(0, 1, 0);
const G = 17,
  RAD = 0.33,
  RUN = 6.2,
  SPRINT = 8.6;
const { SHOULDER, HALF, ARM, REACH, HIP, LEG, EYE, LOCK } = BODY;

export class Player {
  constructor(emit = () => {}, drop = Infinity) {
    // drop: landing this far below the checkpoint is a fall
    this.drop = drop;
    this.emit = emit;
    this.pos = V();
    this.vel = V();
    this.cp = 0;
    this.clock = 0;
    this.eyeH = EYE;
    this.hands = [0, 1].map(side => ({
      side,
      hold: null,
      point: V(),
      normal: V(),
      strength: 1,
      want: false,
      held: false,
      lock: 0,
      last: null,
      lastT: 0,
      target: null,
      tpoint: V(),
      s: 0,
      reach: null,
      arrive: 0,
      load: 0,
    }));
    this.feet = [0, 1].map(side => ({
      side,
      on: false,
      step: false,
      t: 0,
      dur: 0.25,
      p: V(),
      from: V(),
      n: V(0, 0, 1),
      q: 0,
      floor: false,
      lip: null,
    }));
    this.chest = V();
    this.N = V(0, 0, 1);
    this.T = V(1, 0, 0);
    this.got = new Set();
    this.respawn();
  }
  respawn() {
    const c = checkpoints[this.cp];
    this.pos.copy(c.p);
    this.pos.y += 0.05;
    this.vel.set(0, 0, 0);
    this.yaw = c.yaw;
    this.pitch = 0;
    this.leapY = -100;
    this.mantle = null;
    this.wall = null;
    this.wallCool = 0;
    this.slide = 0;
    this.ground = true;
    this.coyote = 0;
    this.buffer = 0;
    this.pull = 0;
    this.height = 1.75;
    this.twist = 0;
    this.crouch = 0;
    this.footWait = 0;
    this.legs = 0;
    for (const f of this.feet) {
      f.on = f.step = false;
      f.lip = null;
    }
    for (const h of this.hands) {
      h.hold = null;
      h.reach = null;
      h.arrive = 0;
      h.load = 0;
      h.held = true;
      h.strength = 1;
      h.lock = 0;
      h.target = null;
    }
    for (const h of loose) this.putBack(h);
  }

  putBack(brick) {
    brick.timer = 0;
    if (brick.active) return;
    brick.active = true;
    this.emit('restore', { hold: brick });
  }

  forward() {
    return V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }
  right() {
    return V(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
  }
  look() {
    const c = Math.cos(this.pitch);
    return V(-Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c);
  }
  // shoulder line, and the eyes carried by a neck that tips with the look
  mid() {
    return V(this.pos.x, this.pos.y + SHOULDER - (EYE - this.eyeH), this.pos.z);
  }
  eye() {
    const c = Math.cos(this.pitch),
      s = Math.sin(this.pitch),
      f = this.forward(),
      S = this.mid(),
      out = -0.007 + 0.118 * c - 0.141 * s + 0.07 * clamp((-s - 0.45) / 0.5, 0, 1);
    return V(S.x + f.x * out, S.y + 0.107 + 0.141 * c + 0.118 * s, S.z + f.z * out);
  }
  get onWall() {
    return this.climbing && this.N.lengthSq() > 0.5;
  }
  shoulder(i) {
    return this.mid().addScaledVector(this.onWall ? this.T : this.right(), i ? HALF : -HALF);
  }
  get climbing() {
    return !!(this.hands[0].hold || this.hands[1].hold);
  }

  // ---- collision against the level's boxes
  collide() {
    let ground = false;
    const p = this.pos,
      tall = this.height > 1.2;
    for (const oy of tall ? [RAD, 0.9, 1.42] : [RAD, 0.62])
      for (const b of boxes) {
        const cx = p.x,
          cy = p.y + oy,
          cz = p.z;
        if (
          cx < b.x0 - RAD ||
          cx > b.x1 + RAD ||
          cy < b.y0 - RAD ||
          cy > b.y1 + RAD ||
          cz < b.z0 - RAD ||
          cz > b.z1 + RAD
        )
          continue;
        const qx = clamp(cx, b.x0, b.x1),
          qy = clamp(cy, b.y0, b.y1),
          qz = clamp(cz, b.z0, b.z1);
        const n = V(cx - qx, cy - qy, cz - qz);
        let d = n.length(),
          push;
        if (d >= RAD) continue;
        if (d > 1e-5) {
          n.divideScalar(d);
          push = RAD - d;
        } else {
          const o = [
            [b.y1 - cy, 0, 1, 0],
            [cx - b.x0, -1, 0, 0],
            [b.x1 - cx, 1, 0, 0],
            [cz - b.z0, 0, 0, -1],
            [b.z1 - cz, 0, 0, 1],
            [cy - b.y0, 0, -1, 0],
          ].sort((a, c) => a[0] - c[0])[0];
          n.set(o[1], o[2], o[3]);
          push = o[0] + RAD;
        }
        p.addScaledVector(n, push);
        const vn = this.vel.dot(n);
        if (vn < 0) this.vel.addScaledVector(n, -vn);
        if (n.y > 0.6 && oy === RAD) ground = true;
      }
    return ground;
  }
  blocked(x, y0, y1, z, r = 0.25) {
    return boxes.some(
      b => x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r && y1 > b.y0 && y0 < b.y1,
    );
  }

  // ---- gripping: the hold nearest the line of sight that this hand can physically reach
  findHold(i) {
    const h = this.hands[i],
      other = this.hands[1 - i],
      sh = this.shoulder(i),
      eye = this.eye(),
      look = this.look();
    const flying = !this.climbing && !this.ground; // mid-air, a pole or an edge within reach is caught without precise aim
    let best = null,
      bestScore = 9;
    const bp = V();
    for (const o of holdsNear(sh.y)) {
      if (
        o.type !== 'ledge' &&
        o.type !== 'bar' &&
        (Math.abs(o.p.y - sh.y) > 1.5 || Math.abs(o.p.x - sh.x) > 1.7 || Math.abs(o.p.z - sh.z) > 1.7)
      )
        continue;
      if (
        this.leapY > -99 &&
        this.vel.y > 0 &&
        (o.drain > 0.06 || o.p.y < this.leapY + 0.8) &&
        o.n.lengthSq()
      )
        continue; // still rising: hold out for something good
      if ((o === h.hold && o.type !== 'ledge') || (o.solo && other.hold === o)) continue;
      if (!o.active || (o === h.last && this.clock - h.lastT < 0.5)) continue;
      const w = Math.max(0, o.hw - 0.06),
        s0 = clamp(sh.clone().sub(o.p).dot(o.t), -w, w),
        lo = -w,
        hi = w;
      // closest point of the hold's segment to the view ray
      const r = o.p.clone().sub(eye),
        b = o.t.dot(look),
        den = 1 - b * b;
      let s = den > 1e-3 ? (b * r.dot(look) - r.dot(o.t)) / den : s0;
      s = clamp(s, Math.max(lo, s0 - 0.6), Math.min(hi, s0 + 0.6));
      if (other.hold === o) {
        // both hands on one hold needs room for both
        const rt = Math.sign(o.t.dot(this.right())) || 1,
          want = i ? rt : -rt,
          gap = o.type === 'bell' ? 0.12 : 0.17;
        if (Math.abs(s - other.s) < gap) {
          s = other.s + want * gap;
          if (s < lo || s > hi) s = other.s - want * gap;
        }
        if (s < lo - 1e-6 || s > hi + 1e-6) continue;
      }
      if (o === h.hold && Math.abs(s - h.s) < 0.3) continue; // too short a shuffle to be a move
      const p = o.p.clone().addScaledVector(o.t, s),
        to = p.clone().sub(eye),
        dist = to.length();
      if (o.n.lengthSq() && to.dot(o.n) > 0.12) continue; // behind the face
      if (o.type === 'ledge' && this.ground && p.y < this.pos.y + 0.9) continue;
      const ang = Math.acos(clamp(to.dot(look) / dist, -1, 1));
      const score = ang + dist * 0.05 + Math.max(0, o.drain) * 0.1;
      if (
        score <
          Math.min(bestScore, (flying && o.n.lengthSq() < 0.5) || (flying && o.type === 'ledge') ? 9 : 0.8) &&
        this.plan(i, p, o)
      ) {
        bestScore = score;
        best = o;
        bp.copy(p);
        h.ts = s;
      }
    }
    h.target = best;
    if (best) h.tpoint.copy(bp);
    return best;
  }
  // Where would the chest have to be for hand i to touch p while the other hand stays put? Null if no human could.
  plan(i, p, o) {
    const j = this.hands[1 - i],
      anchor = j.hold && j.hold.type !== 'bell' ? j.point : null,
      slack = this.climbing ? (this.feet.some(f => f.on) ? 0.2 : 0) : this.ground ? 0.1 : 0.04;
    const right = this.onWall
      ? this.T
      : !this.climbing && o.n.lengthSq()
        ? UP.clone().cross(o.n).normalize()
        : this.right();
    return chestFor(i, p, anchor, this.mid(), { right, slack, N: this.onWall && this.N, plane: this.plane });
  }
  // Start a move. Off the wall the hand just goes; on it, the body has to get there first.
  go(i) {
    const h = this.hands[i];
    if (!h.target) return;
    if (!this.climbing || !h.target.n.lengthSq() || !this.onWall) {
      h.reach = null;
      this.grab(i);
      return;
    }
    h.reach = { o: h.target, s: h.ts, p: h.tpoint.clone(), t: 0 };
    h.held = true;
  }
  grab(i) {
    const h = this.hands[i],
      o = h.reach ? h.reach.o : h.target,
      fresh = !this.climbing,
      from = h.hold ? h.point.clone() : this.shoulder(i).add(V(0, -0.2, 0));
    if (h.hold) {
      h.last = h.hold;
      h.lastT = this.clock;
    }
    h.arrive = h.flight = fresh
      ? this.ground
        ? 0.2
        : 0.06
      : clamp(0.13 + from.distanceTo(h.reach ? h.reach.p : h.tpoint) * 0.15, 0.16, 0.32); // time the hand spends in the air
    h.hold = o;
    h.s = h.reach ? h.reach.s : h.ts;
    h.point.copy(h.reach ? h.reach.p : h.tpoint);
    h.normal.copy(o.n);
    h.held = true;
    h.target = null;
    h.reach = null;
    h.at = this.clock;
    if (o.type === 'bar' && fresh) {
      const v = this.vel;
      v.addScaledVector(o.t, -v.dot(o.t) * 0.8);
    } else if (fresh) {
      this.vel.multiplyScalar(this.ground ? 0.3 : 0.6);
      this.pull = 0;
      this.footWait = this.ground ? 0.12 : 0.34;
      for (const f of this.feet) {
        f.on = f.step = false;
        f.lip = null;
      }
    }
    this.wall = null;
    this.slide = 0;
    this.leapY = -100;
    if (o.n.lengthSq()) this.face(o);
  }
  face(o) {
    this.N.copy(o.n).setY(0).normalize();
    this.T.copy(UP).cross(this.N);
    this.plane = o.plane ?? o.p.dot(this.N);
  }
  arrived(i) {
    const h = this.hands[i],
      o = h.hold;
    this.emit('grab', { hand: i, hold: o, point: h.point });
    if (o.type === 'bell' && !this.done) {
      this.done = true;
      this.emit('finish', {});
    }
  }
  release(i, why = 'open') {
    const h = this.hands[i];
    h.reach = null;
    if (!h.hold) return;
    h.arrive = 0;
    h.last = h.hold;
    h.lastT = why === 'open' ? -9 : this.clock;
    h.hold = null;
    h.lock = why === 'open' ? 0 : 0.2;
    h.held = why !== 'leap'; // after a leap, a held button catches the next hold
    this.emit('release', { hand: i, why });
  }

  tryMantle(dir, maxH, minH = 0.35) {
    const p = this.pos,
      climb = this.climbing;
    for (const reach of [0.62, 0.95]) {
      const x = p.x + dir.x * reach,
        z = p.z + dir.z * reach;
      let top = -1e9,
        box = null;
      for (const b of boxes)
        if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.y1 > top && b.y1 - p.y < maxH) {
          top = b.y1;
          box = b;
        }
      const d = top - p.y;
      if (d < minH || d > maxH) continue;
      const crouch = this.blocked(x, top + 0.1, top + 1.6, z, 0.12);
      if (crouch || this.blocked(p.x, p.y + 1.5, top + 1.5, p.z, 0.05)) continue;
      const keep = Math.max(2.5, Math.hypot(this.vel.x, this.vel.z) * 0.85);
      this.mantle = {
        from: p.clone(),
        to: V(x, top + 0.01, z),
        t: 0,
        dur: climb ? 0.75 + d * 0.28 : 0.24 + d * 0.17,
        dir: dir.clone(),
        keep,
        climb,
        top,
        d,
        edge: V(clamp(p.x, box.x0, box.x1), top, clamp(p.z, box.z0, box.z1)),
      };
      for (const i of [0, 1]) this.release(i, 'mantle');
      this.vel.set(0, 0, 0);
      this.wall = null;
      this.emit('mantle', { point: V(x, top, z) });
      return true;
    }
    return false;
  }

  step(dt, I) {
    this.clock += dt;
    const p = this.pos,
      v = this.vel;
    this.buffer = I.jump ? 0.13 : this.buffer - dt;
    this.wallCool -= dt;

    // crumbling holds, whether or not anyone is still on them
    for (const h of loose) {
      const on = this.hands.some(k => k.hold === h);
      if (h.active && (on || h.timer > 0)) {
        h.timer += on ? dt : -dt * 0.5;
        if (h.timer < 0) h.timer = 0;
        if (h.timer > 1.9) {
          h.active = false;
          h.timer = 0;
          h.back = this.clock + 5;
          this.emit('crumble', { hold: h });
          this.hands.forEach((k, i) => k.hold === h && this.release(i, 'slip'));
        }
      } else if (!h.active && this.clock > h.back) this.putBack(h);
    }

    // ---- hands. Feet carry weight, so losing them costs grip.
    const gripping = this.hands.filter(h => h.hold && h.arrive <= 0).length,
      stood = this.onWall ? this.feet.reduce((a, f) => a + (f.on ? 0.5 + f.q * 0.5 : 0), 0) : 0;
    const effort = (this.onWall ? 1.4 - 0.24 * stood : 1) * (1 + 0.25 * Math.max(0, this.pull));
    this.hands.forEach((h, i) => {
      h.want = I.grip[i];
      h.lock -= dt;
      if (!h.want) h.held = false;
      if (this.mantle) {
        h.target = null;
        h.reach = null;
        return;
      }
      if (h.hold && h.arrive > 0 && (h.arrive -= dt) <= 0) this.arrived(i);
      if (h.reach) {
        const r = h.reach,
          sh = this.shoulder(i),
          other = this.hands[1 - i];
        r.t += dt;
        if (!r.o.active || !h.want || r.t > 1.1 || !this.climbing) h.reach = null;
        else if (
          r.t > 0.07 &&
          sh.distanceTo(r.p) < REACH + 0.04 &&
          (!other.hold || other.arrive <= 0) &&
          !other.reach?.t
        )
          this.grab(i);
        else if (r.t > 0.07 && other.reach && other.reach.t > r.t) r.t = 0.05; // one hand at a time
      }
      if (h.hold) {
        if (!h.want) this.release(i);
        else {
          if (h.arrive <= 0)
            h.strength = clamp(
              h.strength - h.hold.drain * (h.hold.drain > 0 ? effort : 1) * (gripping > 1 ? 0.55 : 1) * dt,
              0,
              1,
            );
          if (h.strength <= 0) this.release(i, 'slip');
          else if (I.latched && !h.reach)
            this.findHold(i); // where a click would move this hand
          else h.target = null;
        }
      }
      if (!h.hold) {
        h.strength = Math.min(1, h.strength + dt * (this.ground ? 1.3 : gripping ? 0.34 : 0.05));
        if (!h.reach) {
          this.findHold(i);
          if (h.want && !h.held && h.lock <= 0 && h.target && h.strength > 0.08) this.go(i);
        }
      }
      h.load +=
        ((h.hold && h.arrive <= 0 ? (gripping > 1 ? 0.5 : 0.95) * (1.25 - 0.32 * stood) : 0) - h.load) *
        Math.min(1, dt * 14);
    });

    if (this.mantle) {
      const m = this.mantle;
      m.t += dt / m.dur;
      const t = Math.min(1, m.t),
        a = Math.min(1, t * 1.55),
        b = clamp((t - 0.42) / 0.58, 0, 1);
      if (m.climb) {
        // pull to the chest, press out on straight arms while a foot comes up, then stand over it
        const e = (x0, x1) => smooth(x0, x1, t),
          press = m.top - SHOULDER + 0.5,
          squat = m.top - SHOULDER + 0.7;
        const first = e(0, 0.4),
          second = e(0.36, 0.64),
          third = e(0.6, 1),
          x = 0.3 * e(0.05, 0.42) + 0.34 * e(0.38, 0.68) + 0.36 * e(0.64, 1);
        p.set(
          mix(m.from.x, m.to.x, x),
          mix(mix(mix(m.from.y, press, first), squat, second), m.to.y, third),
          mix(m.from.z, m.to.z, x),
        );
      } else {
        const ea = 1 - (1 - a) * (1 - a),
          eb = b * b * (3 - 2 * b);
        p.set(
          m.from.x + (m.to.x - m.from.x) * eb,
          m.from.y + (m.to.y - m.from.y) * ea,
          m.from.z + (m.to.z - m.from.z) * eb,
        );
      }
      if (t >= 1) {
        v.copy(m.dir).multiplyScalar(I.mz > 0 ? m.keep : 0.5);
        this.mantle = null;
        this.ground = true;
      }
    } else if (this.climbing) this.climb(dt, I);
    else this.move(dt, I);

    for (const f of this.feet) if (!this.climbing) f.on = f.step = false;
    const eh = this.slide > 0 || this.height < 1.2 ? 0.82 : EYE;
    this.eyeH += (eh - this.eyeH) * Math.min(1, dt * 14);

    checkpoints.forEach((c, i) => {
      if (
        i > this.cp &&
        this.ground &&
        Math.hypot(p.x - c.p.x, p.z - c.p.z) < c.r &&
        Math.abs(p.y - c.p.y) < 1
      ) {
        this.cp = i;
        this.emit('checkpoint', { i });
      }
    });
    coins.forEach((c, i) => {
      if (!this.got.has(i) && c.distanceTo(V(p.x, p.y + 1.1, p.z)) < 1.25) {
        this.got.add(i);
        this.emit('coin', { i });
      }
    });
    const from = checkpoints[this.cp].p.y;
    if (p.y < Math.max(from - 15, -17) || (this.ground && p.y < from - this.drop)) this.emit('fall', {});
  }

  climb(dt, I) {
    I = this.lean(I);
    const v = this.vel,
      p = this.pos,
      H = this.hands.filter(h => h.hold),
      f = this.forward(),
      r = this.right();
    this.ground = false;
    this.height = 1.75;
    this.eyeH = EYE;
    if (!H.some(h => h.normal.lengthSq())) return this.swing(dt, I, H, f, r);
    if (this.N.lengthSq() < 0.5) this.face(H.find(h => h.normal.lengthSq()).hold);
    const N = this.N,
      T = this.T;
    if (this.buffer > 0 && this.crouch <= 0) {
      this.buffer = 0;
      if (this.tryMantle(N.clone().negate(), 2.0)) return;
      this.crouch = 0.13;
    }
    if (this.crouch > 0 && (this.crouch -= dt) <= 0) {
      // the legs have loaded: go
      const facing = -f.dot(N),
        k = I.mz < 0 ? 0 : 1,
        legs = this.feet.filter(q => q.on).length / 2;
      if (facing > 0.15)
        v.set(0, (4.6 + 1.1 * legs) * k + 0.8, 0)
          .addScaledVector(T, I.mx * 2.6 + T.dot(this.look()) * 2.1)
          .addScaledVector(N, 0.2 + (1 - k) * 4);
      else v.copy(f).multiplyScalar(6.6).addScaledVector(N, 1.4).setY(5.6);
      this.leap();
      return;
    }
    // ---- where the chest wants to be
    this.pull += clamp(I.mz - this.pull, -3 * dt, 2.4 * dt);
    const held = H.filter(h => h.arrive <= 0 || H.length === 1),
      hi = held.length ? Math.max(...held.map(h => h.point.y)) : H[0].point.y,
      u = q => q.dot(T);
    const reach = this.hands.find(h => h.reach),
      solo = held.length === 1,
      lead = held[0] ?? H[0],
      S = this.mid(),
      goal = V();
    const pu = this.pull,
      y = hi + (pu > 0 ? -0.5 + pu * 0.56 : -0.5 + pu * 0.2) - (this.crouch > 0 ? 0.2 : 0);
    let gu = solo ? u(lead.point) - (lead.side ? 1 : -1) * 0.13 : (u(held[0].point) + u(held[1].point)) / 2;
    const fu = this.feet.filter(q => q.on).map(q => u(q.p));
    if (fu.length) gu = gu * 0.8 + (fu.reduce((a, b) => a + b) / fu.length) * 0.2;
    gu += I.mx * 0.3;
    const down = clamp((-this.pitch - 0.4) / 0.6, 0, 1),
      out = 0.44 - 0.07 * Math.max(0, pu) + 0.05 * Math.max(0, -pu) + 0.13 * down;
    goal
      .copy(T)
      .multiplyScalar(gu)
      .addScaledVector(N, this.plane + out)
      .setY(y);
    const fly = !reach && H.length > 1 && H.find(h => h.arrive > 0),
      mover = reach || fly; // stay stretched out until the hand has caught
    if (mover) {
      const mp = reach ? reach.reach.p : fly.point,
        q = this.plan(mover.side, mp, reach ? reach.reach.o : fly.hold);
      if (q) {
        goal.lerp(q, 0.94);
        const d = mp
          .clone()
          .sub(q)
          .addScaledVector(T, mover.side ? -HALF : HALF);
        goal.addScaledVector(d, 0.05);
      }
    }
    this.twist +=
      ((reach
        ? reach.side
          ? 1
          : -1
        : H.length > 1 && H.some(h => h.arrive > 0)
          ? H.find(h => h.arrive > 0).side
            ? 1
            : -1
          : 0) -
        this.twist) *
      Math.min(1, dt * (reach ? 9 : 4));
    this.leash(goal, held, null);
    const stand = this.feet.some(q => q.on),
      w = mover ? 11 : stand ? 8.5 : 7,
      z = stand || !solo ? 0.85 : 0.4;
    v.addScaledVector(goal.sub(S), w * w * dt).multiplyScalar(Math.max(0, 1 - 2 * z * w * dt));
    if (v.length() > 9) v.setLength(9);
    p.addScaledVector(v, dt);
    this.collide();
    const S2 = this.mid(),
      before = S2.clone();
    this.leash(S2, held, v);
    p.add(S2.sub(before));
    this.footwork(dt);
    const top = held.find(h => h.hold.type === 'ledge' && h.point.y >= hi - 0.05);
    if (I.mz > 0 && top && this.pull > 0.5 && !reach) this.tryMantle(N.clone().negate(), 1.8, 0.2);
  }
  // Arms do not stretch, and one arm alone cannot lift the chest above a lock-off.
  leash(S, held, v) {
    const d = V();
    for (let k = 0; k < 4; k++)
      for (const h of held) {
        if (!h.normal.lengthSq()) continue;
        d.copy(h.point)
          .sub(S)
          .addScaledVector(this.T, h.side ? -HALF : HALF);
        const l = d.length();
        if (l > ARM) {
          d.divideScalar(l);
          S.addScaledVector(d, l - ARM);
          if (v) {
            const out = -v.dot(d);
            if (out > 0) v.addScaledVector(d, out);
          }
        }
        if (S.y > h.point.y + LOCK && held.length === 1) S.y = h.point.y + LOCK;
      }
    return S;
  }
  // Pole: hang as a pendulum from straight arms and pump the swing with the legs.
  swing(dt, I, H, f, r) {
    const v = this.vel,
      p = this.pos,
      A = V();
    H.forEach(h => A.add(h.point));
    A.divideScalar(H.length);
    this.N.set(0, 0, 0);
    this.footWait = 0.2;
    for (const q of this.feet) q.on = q.step = false;
    if (this.buffer > 0) {
      this.buffer = 0;
      const out = Math.max(0, v.dot(f));
      v.multiplyScalar(1.05).addScaledVector(f, 1.6 + Math.max(0, 3.2 - out));
      v.y = Math.min(
        6.3,
        Math.max(v.y, 0) * 0.7 + 5.6,
        Math.sqrt(2 * G * Math.max(0.12, A.y + 0.55 - p.y - SHOULDER)),
      ); // no higher than would carry clean over the next pole
      const fast = Math.hypot(v.x, v.z) / 7.4;
      if (fast > 1) {
        v.x /= fast;
        v.z /= fast;
      }
      this.leap();
      return;
    }
    const axis = H[0].hold.t,
      up = SHOULDER - 0.95,
      L = up + 0.68,
      push = f.multiplyScalar(I.mz * 9).addScaledVector(r, I.mx * 3);
    if (axis.y < 0.5) push.addScaledVector(axis, -push.dot(axis) * 0.7);
    v.y -= G * dt;
    v.addScaledVector(push, dt).multiplyScalar(1 - 0.35 * dt);
    p.addScaledVector(v, dt);
    const c = V(p.x, p.y + 0.95, p.z).sub(A),
      d = c.length() || 1;
    c.divideScalar(d);
    const tgt = A.clone().addScaledVector(c, d + (L - d) * Math.min(1, dt * 16));
    p.set(tgt.x, tgt.y - 0.95, tgt.z);
    const rad = v.dot(c);
    if (rad > 0) v.addScaledVector(c, -rad);
    if (v.length() > 8.2) v.setLength(8.2);
    this.hang = c;
    this.collide();
  }

  // ---- feet. One moves at a time, always looking for the best edge under the hips; bare wall will do for a smear.
  footwork(dt) {
    const N = this.N,
      T = this.T,
      S = this.mid(),
      u = S.dot(T),
      F = this.feet,
      busy = this.hands.some(h => h.reach),
      hipY = S.y - HIP;
    this.footWait -= dt;
    let floor = -1e9;
    const gx = S.x + N.x * 0.12,
      gz = S.z + N.z * 0.12;
    for (const b of boxes)
      if (gx > b.x0 && gx < b.x1 && gz > b.z0 && gz < b.z1 && b.y1 < hipY - 0.3 && b.y1 > floor) floor = b.y1;
    const legs = f =>
        Math.hypot(
          f.p.dot(T) - u - (f.side ? 0.1 : -0.1),
          f.p.y - hipY,
          f.p.dot(N) - S.dot(N) + (f.onFloor || f.floor ? 0.08 : 0.17),
        ),
      sideU = f => u + (f.side ? 0.21 : -0.21);
    const prefer = clamp(S.y - 1.1 + (busy ? 0.04 : 0), hipY - 0.95, hipY - 0.5);
    const cost = (f, fu, fy, q) => Math.abs(fu - sideU(f)) * 1.15 + Math.abs(fy - prefer) * 0.95 - q * 0.34;
    for (const f of F)
      if (f.step && (f.t += dt / f.dur) >= 1) {
        f.step = false;
        f.on = true;
        this.emit('foot', { foot: f.side, point: f.p, q: f.q });
      }
    let pick = null,
      need = 0;
    for (const f of F) {
      if (f.step) continue;
      const d = legs(f);
      let n = 0;
      if (f.on && (d > LEG || f.p.y > hipY - 0.12)) {
        n = 3;
        if (d > LEG + 0.05) f.on = false;
      } else if (!f.on) n = 2 + (f.t < 1 ? 0 : 0.1);
      else if (this.footWait <= 0 && !busy && this.vel.length() < 0.9) n = 1;
      if (n > need) {
        need = n;
        pick = f;
      }
    }
    if (!pick || F.some(f => f.step) || this.footWait > 0) return;
    const order = need === 1 ? F : [pick];
    let best = null,
      bestGain = need === 1 ? 0.17 : -1e9;
    for (const f of order) {
      const o = F[1 - f.side],
        now = f.on ? cost(f, f.p.dot(T), f.p.y, f.q) : 9,
        ok = (fu, fy) =>
          (!o.on || Math.hypot(fu - o.p.dot(T), fy - o.p.y) > 0.17) &&
          (f.side ? 1 : -1) * (fu - u) > -0.1 &&
          (!o.on || (f.side ? 1 : -1) * (fu - o.p.dot(T)) > 0.06);
      const offer = (fu, fy, out, q, lip, onFloor) => {
        const p = T.clone().multiplyScalar(fu).addScaledVector(N, out).setY(fy),
          t = { p, side: f.side };
        if (legs(t) > LEG - 0.06 || fy > hipY - 0.2) return;
        const gain = now - cost(f, fu, fy, q);
        if (gain > bestGain && ok(fu, fy)) {
          bestGain = gain;
          best = { f, p, q, lip, onFloor };
        }
      };
      const low = Math.max(prefer, floor + 0.02);
      if (floor > prefer - 0.22) offer(sideU(f), floor, this.plane + 0.24, 1, null, true);
      offer(sideU(f), low, this.plane, 0.1, null, false);
      for (const h of holdsNear(prefer)) {
        if (
          !h.active ||
          h.kind !== 'lip' ||
          Math.abs(h.p.y - prefer) > 0.55 ||
          Math.abs(h.p.x - S.x) > 1.2 ||
          Math.abs(h.p.z - S.z) > 1.2 ||
          h.n.dot(N) < 0.9 ||
          h.p.y < floor + 0.05
        )
          continue;
        const hu = h.p.dot(T),
          w = Math.max(0, h.hw - 0.04),
          fu = clamp(sideU(f), hu - w, hu + w);
        offer(
          fu,
          h.p.y,
          h.p.dot(N) - Math.min(0.035, h.depth * 0.5),
          clamp(h.depth / 0.11, 0.35, 1),
          h,
          false,
        );
      }
    }
    if (!best) return;
    const f = best.f;
    f.from.copy(f.p);
    f.fresh = !f.on;
    f.dur = clamp(0.22 + f.from.distanceTo(best.p) * 0.22, 0.24, 0.42);
    f.p = best.p;
    f.n.copy(N);
    f.q = best.q;
    f.lip = best.lip;
    f.floor = best.onFloor;
    f.on = false;
    f.step = true;
    f.t = 0;
    this.footWait = need === 1 ? 0.16 : 0.02;
  }
  // With no movement keys, looking aside leans, looking down lowers and looking up tops out a ledge. Lets a trackpad climb alone.
  lean(I) {
    if (!I.follow || I.mx || I.mz) return I;
    const n = this.hands.reduce((a, h) => (h.hold ? a.add(h.normal) : a), V());
    if (!n.lengthSq()) return I;
    const side =
      clamp(-this.forward().dot(V(n.z, 0, -n.x).normalize()) * 1.6, -1, 1) *
      Math.sign(-this.right().dot(V(n.z, 0, -n.x)) || 1);
    const top = this.hands.some(h => h.hold?.type === 'ledge' && h.arrive <= 0);
    return {
      ...I,
      mz: this.pitch > 0.12 && top ? 1 : this.pitch < -0.5 ? -0.6 : 0,
      mx: Math.abs(side) > 0.25 ? side * 0.8 : 0,
    };
  }
  leap() {
    this.leapY = Math.max(...this.hands.map(h => (h.hold ? h.point.y : -99)));
    this.crouch = 0;
    this.leapT = this.clock;
    for (const i of [0, 1]) this.release(i, 'leap');
    this.emit('leap', {});
  }

  move(dt, I) {
    const v = this.vel,
      p = this.pos,
      f = this.forward(),
      r = this.right();
    const wish = f.clone().multiplyScalar(I.mz).addScaledVector(r, I.mx),
      wl = wish.length();
    if (wl > 1) wish.divideScalar(wl);
    const sp = () => Math.hypot(v.x, v.z),
      was = this.ground,
      fallV = v.y;
    this.coyote = was ? 0.12 : this.coyote - dt;

    // slide
    if (I.slide && was && this.slide <= 0 && !this.slid && sp() > 3.5) {
      this.slide = 0.85;
      this.slid = true;
      const k = Math.max(sp(), 8.4) / sp();
      v.x *= k;
      v.z *= k;
      this.emit('slide', {});
    }
    if (!I.slide) this.slid = false;
    this.slide -= dt;
    const headroom = !this.blocked(p.x, p.y + 0.9, p.y + 1.72, p.z, 0.3);
    if (this.slide > 0 || (I.slide && was) || !headroom) this.height = 0.95;
    else this.height = 1.75;

    // wall run
    if (this.wall) {
      const w = this.wall;
      w.t -= dt;
      const q = this.touchWall(1.1);
      if (!q || w.t <= 0 || I.mz <= 0 || was) {
        this.wall = null;
        this.wallCool = 0.35;
        w.done = true;
      } else {
        const tan = UP.clone().cross(q.n);
        if (tan.dot(v) < 0) tan.negate();
        const s = Math.max(8.4, v.dot(tan));
        v.x = tan.x * s - q.n.x * 1.2;
        v.z = tan.z * s - q.n.z * 1.2;
        v.y -= G * (w.t > 0.8 ? 0.2 : 0.42) * dt;
        w.n = q.n;
        if (this.buffer > 0) {
          this.buffer = 0;
          v.copy(tan)
            .multiplyScalar(s * 0.95)
            .addScaledVector(q.n, 3.4)
            .setY(6.3);
          this.wall = null;
          this.wallCool = 0.35;
          this.lastWall = null;
          this.emit('jump', {});
        }
      }
    } else {
      const crouched = this.height < 1.2,
        max = crouched ? 2.6 : I.sprint ? SPRINT : RUN;
      if (this.slide > 0) {
        const k = 1 - 0.9 * dt;
        v.x *= k;
        v.z *= k;
      } else if (was) {
        const a = 1 - Math.exp(-dt * 11);
        v.x += (wish.x * max - v.x) * a;
        v.z += (wish.z * max - v.z) * a;
      } else {
        const m = Math.max(max, 6),
          add = Math.min(18 * dt, Math.max(0, m * Math.min(1, wl) - (v.x * wish.x + v.z * wish.z)));
        v.x += wish.x * add;
        v.z += wish.z * add;
        const s = sp();
        if (s > m) {
          const k = 1 - (1 - m / s) * Math.min(1, dt * 2);
          v.x *= k;
          v.z *= k;
        }
        if (wl < 0.1) {
          v.x *= 1 - 2 * dt;
          v.z *= 1 - 2 * dt;
        }
      }
      v.y -= G * (v.y > 0 && !I.jumpHeld && this.leapY < -99 ? 1.35 : 1) * dt;
      v.y = Math.max(v.y, -32);
    }
    if (this.buffer > 0 && this.coyote > 0 && headroom) {
      v.y = 6.7;
      this.coyote = 0;
      this.buffer = 0;
      this.slide = 0;
      this.ground = false;
      this.emit('jump', {});
    }

    p.addScaledVector(v, dt);
    const g = this.collide();
    this.ground = g && v.y < 1;
    if (this.ground) this.leapY = -100;
    if (this.ground && !was) {
      this.lastWall = null;
      if (fallV < -3) this.emit('land', { v: -fallV });
    }
    if (this.ground) v.y = Math.max(v.y, -1);

    if (
      !this.ground &&
      !this.wall &&
      I.mz > 0 &&
      this.wallCool <= 0 &&
      sp() > 4 &&
      v.y > -7 &&
      !this.hands.some(h => h.want)
    ) {
      const q = this.touchWall(0.95);
      if (q) {
        const d = Math.abs(q.n.dot(V(v.x, 0, v.z).normalize())),
          same = this.lastWall && this.lastWall.dot(q.n) > 0.9;
        if (d < 0.6 && !same) {
          this.wall = { t: 1.3, n: q.n, side: Math.sign(q.n.dot(r)) };
          this.lastWall = q.n;
          v.y = Math.max(v.y, 2.4);
          this.emit('wallrun', {});
        }
      }
    }
    this.twist *= 1 - Math.min(1, dt * 5);
    if (I.mz > 0 && !this.wall && this.slide <= 0 && this.height > 1.2 && !this.hands.some(h => h.want)) {
      if (was && sp() < 3) this.tryMantle(f, 1.15, 0.36);
      else if (!was && v.y < 3.5) this.tryMantle(f, 1.45, 0.25);
    }
  }
  touchWall(range) {
    const p = this.pos;
    let best = null,
      bd = range;
    for (const b of boxes) {
      if (b.hidden || p.y + 0.3 < b.y0 || p.y + 1.7 > b.y1) continue;
      const dx = p.x - clamp(p.x, b.x0, b.x1),
        dz = p.z - clamp(p.z, b.z0, b.z1),
        d = Math.hypot(dx, dz);
      if (d > 1e-4 && d < bd) {
        bd = d;
        best = { n: V(dx / d, 0, dz / d), q: V(p.x - dx, p.y, p.z - dz) };
      }
    }
    return best;
  }
}
