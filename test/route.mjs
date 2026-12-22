// Climbs both courses through the public inputs only (move, look, jump, grip), with no rendering.
// node test/route.mjs                  every section of the ruins, then a few temple towers from the causeway to the bell
// node test/route.mjs 3                one section of the ruins
// node test/route.mjs tower a-seed 4   one tower, or one beat of it
// node test/route.mjs towers 30        that many new towers
import './three-hook.mjs';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { createHash } from 'node:crypto';
const PACE = +process.env.PACE || 0; // seconds of thought between moves, to see what stamina is left for someone slower
const [what, seed, only] = process.argv.slice(2),
  TOWERS = [
    'amber-crane',
    'misty-stair',
    'iron-heron',
    'dawn-bell',
    'quiet-ladder',
    'salt-dragon',
    'pale-lantern',
    'old-moon',
  ];
if (what === undefined || what === 'towers') {
  const jobs = [
      ...(what ? [] : Array(7).keys()),
      ...(what ? Array.from({ length: +seed || 20 }, (_, i) => `${i + (+only || 0)}-of-many`) : TOWERS),
    ].map(j => (typeof j === 'number' ? [String(j)] : ['tower', j])),
    out = [];
  let bad = 0,
    next = 0;
  const one = async () => {
    while (next < jobs.length) {
      const i = next++,
        r = await new Promise(done => {
          const p = spawn(process.execPath, ['--no-warnings', new URL(import.meta.url).pathname, ...jobs[i]]);
          let o = '',
            e = '';
          p.stdout.on('data', d => (o += d));
          p.stderr.on('data', d => (e += d));
          p.on('close', c => done([c, o, e]));
        });
      if (r[0]) bad++;
      out[i] = r[1] + (r[0] ? r[2] : '');
    }
  };
  await Promise.all(Array.from({ length: Math.max(2, availableParallelism()) }, one));
  process.stdout.write(out.join(''));
  console.log(bad ? `${bad} of ${jobs.length} failed` : 'Every bell can be rung.');
  process.exit(bad ? 1 : 0);
}
globalThis.chalkline = { course: what === 'tower' ? 'tower' : 'ruins', seed };
const { Player } = await import('../src/player.js');
const { boxes, holds, checkpoints, walls, plan, course, buildLevel } = await import('../src/level.js'),
  THREE = await import('three');
for (const _ of buildLevel(new THREE.Scene())); // some scenery is solid, and all of it must at least build
const TOWER = what === 'tower',
  seg = TOWER ? +(only ?? 0) : +what || 0;
let falls = 0,
  fin = false,
  log = [],
  reason = '';
const P = new Player((e, d) => {
  if (e === 'fall') {
    falls++;
    log.push('FALL @' + P.pos.toArray().map(v => v.toFixed(1)) + ' last ' + reason);
    P.respawn();
    dead = true;
  }
  if (e === 'finish') fin = true;
  if (e === 'checkpoint') log.push('cp' + d.i + ' t=' + P.clock.toFixed(1));
  if (e === 'release' && d.why === 'slip') log.push('slip y=' + P.pos.y.toFixed(1));
}, course.drop);
let dead = false;
P.cp = seg;
P.respawn();
const I = { mx: 0, mz: 0, jump: false, jumpHeld: false, sprint: true, slide: false, grip: [false, false] };
let tk = 0,
  pk = 0;
const step = n => {
  for (let i = 0; i < (n || 1); i++) {
    P.step(1 / 120, I);
    I.jump = false;
    if (PO && (pk ^= 1)) poseTick();
    if (process.env.TR && tk++ % 12 === 0)
      console.log(
        P.clock.toFixed(1),
        P.pos
          .toArray()
          .map(v => v.toFixed(2))
          .join(),
        P.vel
          .toArray()
          .map(v => v.toFixed(1))
          .join(),
        P.ground ? 'G' : '',
        P.wall ? 'W' : '',
        P.mantle ? 'M' : '',
        P.climbing ? 'C' : '',
      );
  }
};
const face = (x, z, y) => {
  const e = P.eye();
  P.yaw = Math.atan2(-(x - e.x), -(z - e.z));
  P.pitch = y === undefined ? 0 : Math.atan2(y - e.y, Math.hypot(x - e.x, z - e.z));
};
const run = (x, z, stop = 0.35, max = 900) => {
  I.mz = 1;
  while (max-- && Math.hypot(P.pos.x - x, P.pos.z - z) > stop && !dead) {
    face(x, z);
    step();
  }
  I.mz = 0;
};
const jumpTo = (ex, ez, x, z) => {
  reason = 'jump to ' + x + ',' + z;
  run(ex, ez, 0.25);
  face(x, z);
  I.mz = 1;
  I.jump = true;
  I.jumpHeld = true;
  step(3);
  let k = 400;
  while (k-- && !dead && (!P.ground || P.mantle)) {
    face(x, z);
    step();
  }
  I.jumpHeld = false;
  I.mz = 0;
};
const idx = (u, y) => holds.find(h => h.key && h.key[0] === u && h.key[1] === y);
const { makePose } = await import('./pose-stub.mjs');
const PO = process.env.NOPOSE ? null : await makePose(),
  M = { hand: [], foot: [], twist: [], jerk: [], fj: [] };
let lastPos = [null, null],
  lastF = [null, null];
const poseTick = () => {
  PO.update(1 / 60, P, P.pos, {});
  P.hands.forEach((h, i) => {
    const A = PO.hand[i];
    if (h.hold && A.w >= 1) {
      if (A.over > 0.05 && !M.dbg) {
        M.dbg = 1;
        log.push(
          'GAP ' +
            A.over.toFixed(2) +
            ' ' +
            h.hold.type +
            ' arr ' +
            h.arrive.toFixed(2) +
            ' d ' +
            P.shoulder(i).distanceTo(h.point).toFixed(2) +
            ' m ' +
            !!P.mantle +
            ' y ' +
            (h.point.y - P.mid().y).toFixed(2) +
            ' n ' +
            P.onWall,
        );
      }
      M.hand.push(Math.max(0, A.over));
      M.twist.push(Math.abs(A.twist * 57.3));
      if (process.env.TW && Math.abs(A.twist) > 2)
        console.log(
          'twist',
          (A.twist * 57.3).toFixed(0),
          h.hold.grip,
          'side',
          i,
          'rel',
          P.shoulder(i)
            .sub(h.point)
            .toArray()
            .map(x => x.toFixed(2))
            .join(),
          'w',
          A.w.toFixed(2),
          'sw',
          (A.sw || 0).toFixed(2),
          't',
          P.clock.toFixed(2),
        );
    }
    if (lastPos[i]) {
      const sp = A.pos.distanceTo(lastPos[i]) * 60;
      M.jerk.push(sp);
      if (sp > 16 && P.onWall)
        (M.pop ??= []).push(
          A.key.slice(0, 9) +
            ' ' +
            sp.toFixed(0) +
            ' w' +
            A.w.toFixed(2) +
            ' ' +
            (h.reach ? 'R' : '') +
            (h.hold ? 'H' : ''),
        );
    }
    lastPos[i] = A.pos.clone();
    const L = PO.foot[i],
      F = P.feet[i];
    if (P.onWall && F.on && L.w >= 1) M.foot.push(L.over > 0.9995 ? 1 : 0);
    if (lastF[i]) M.fj.push(L.pos.distanceTo(lastF[i]) * 60);
    lastF[i] = L.pos.clone();
  });
};
let nh = 0;
const stats = { maxArm: 0, feetOn: 0, n: 0, moves: 0, tMove: 0 };
const watch = () => {
  if (!P.onWall) return;
  for (const h of P.hands)
    if (h.hold && h.arrive <= 0) {
      const d = P.shoulder(h.side).distanceTo(h.point);
      if (d > stats.maxArm) stats.maxArm = d;
    }
  stats.n++;
  stats.feetOn += P.feet.filter(f => f.on || f.step).length / 2;
};
const tick = () => {
  step();
  watch();
};
const tryHand = (i, h, secs, at) => {
  const t0 = P.clock;
  I.grip[i] = false;
  tick();
  tick();
  let t = secs * 120;
  while (t-- > 0 && !dead) {
    let w = Math.max(-h.hw + 0.07, Math.min(h.hw - 0.07, P.shoulder(i).sub(h.p).dot(h.t)));
    if (at) w = at;
    const a = h.p.clone().addScaledVector(h.t, h.hw > 0.1 ? w : 0);
    for (let k = 0; k < (TOWER ? 4 : 1); k++) face(a.x, a.z, a.y); // turning the head moves the eyes, so aim again
    if (P.hands[i].reach || P.hands[i].hold === h) {
      tick();
      if (P.hands[i].hold === h && P.hands[i].arrive <= 0) {
        stats.moves++;
        stats.tMove += P.clock - t0;
        return true;
      }
      continue;
    }
    {
      const q = P.hands[i].hold;
      if (TOWER && q && q !== h && !q.key && q.p.distanceTo(h.p) < 0.42 && q.drain < 0.3) {
        while (P.hands[i].arrive > 0 && !dead) tick();
        if (P.hands[i].hold === q) return true;
      }
    } // the brick next to it will do, as it would for a person
    I.grip[i] = P.hands[i].target === h && !(P.hands[i].held && P.hands[i].want);
    tick();
  }
  I.grip[i] = false;
  return false;
};
const reachFor = (h, secs = 1.4, at) => {
  const i = nh;
  reason = 'hold ' + h.type + ' y' + h.p.y.toFixed(2);
  if (tryHand(i, h, secs, at)) {
    nh = 1 - i;
    return true;
  }
  if (dead) return false;
  if (process.env.V > 1) {
    const j = P.hands[1 - i],
      rel = q => q.clone().sub(P.mid()),
      T = P.T,
      f = q => [rel(q).dot(T).toFixed(2), rel(q).y.toFixed(2), rel(q).dot(P.N).toFixed(2)].join();
    console.log(
      '   short',
      i ? 'R' : 'L',
      'to',
      h.type,
      h.grip ?? '',
      f(h.p),
      'hw',
      h.hw.toFixed(2),
      'from',
      P.hands[i].hold ? f(P.hands[i].point) : '-',
      'anchor',
      j.hold ? f(j.point) : '-',
      'plan',
      !!P.plan(
        i,
        h.p
          .clone()
          .addScaledVector(
            h.t,
            Math.max(-h.hw + 0.07, Math.min(h.hw - 0.07, P.shoulder(i).sub(h.p).dot(h.t))),
          ),
        h,
      ),
      'sees',
      P.hands[i].target ? f(P.hands[i].target.p) + ' ' + P.hands[i].target.type : '-',
      'str',
      P.hands.map(q => q.strength.toFixed(2)).join(),
    );
  }
  // the other hand may be better placed, if this one can go back on
  const back = P.hands[1 - i].hold;
  if (!back) {
    log.push('MISS ' + reason);
    return false;
  }
  log.push('match y' + back.p.y.toFixed(1));
  if (tryHand(i, back, 2)) {
    if (tryHand(1 - i, h, secs)) {
      nh = i;
      return true;
    }
  }
  // failing that, a brick in between
  {
    const j = P.hands[1 - i],
      c = holds
        .filter(
          q =>
            q.active &&
            q.depth > 0.05 &&
            q !== j.hold &&
            q.p.distanceTo(h.p) < 1.1 &&
            Math.abs(q.n.dot(P.N) - 1) < 0.01 &&
            P.plan(i, q.p, q),
        )
        .sort(
          (a, b) => a.p.distanceTo(h.p) + Math.max(0, a.drain) - b.p.distanceTo(h.p) - Math.max(0, b.drain),
        );
    for (const q of c.slice(0, 4)) {
      log.push('via ' + q.p.y.toFixed(1));
      if (tryHand(i, q, 1.2) && tryHand(1 - i, h, 1.6)) {
        nh = i;
        return true;
      }
      if (!P.climbing) break;
    }
  }
  log.push(
    'MISS ' +
      reason +
      ' S.y ' +
      P.mid().y.toFixed(2) +
      ' ' +
      P.hands.map(q => (q.hold?.p.y.toFixed(2) || '-') + ' ' + q.strength.toFixed(2)).join(' / '),
  );
  return false;
};
const topout = () => {
  I.mz = 1;
  let t = 360;
  I.mx = 0;
  while (t-- && !P.mantle && !P.ground) tick();
  while (P.mantle) step();
  I.grip = [false, false];
  step(10);
  I.mz = 0;
  log.push('top y=' + P.pos.y.toFixed(1) + ' t=' + P.clock.toFixed(1));
};
const ledge = (y, n) =>
  holds.find(h => h.type === 'ledge' && Math.abs(h.p.y - y) < 0.05 && h.n[n] === 1 && !h.box);
const climb = l => {
  for (const [u, y] of l) {
    const h = idx(u, y);
    if (!h) throw 'no hold ' + u + ',' + y;
    if (!reachFor(h)) return false;
  }
  return true;
};
const R = (w, a, b) => walls[w].route.slice(a, b).map(q => q.key);
const dyno = (u, y) => {
  const h = idx(u, y);
  reason = 'dyno ' + y;
  I.mz = 1;
  I.mx = 0;
  I.grip = [true, true];
  face(h.p.x, h.p.z, h.p.y);
  step(110);
  face(h.p.x, h.p.z, h.p.y);
  I.jump = true;
  let k = 140;
  while (k-- && !dead) {
    face(h.p.x, h.p.z, h.p.y);
    step();
    if (P.climbing && P.hands.some(q => q.hold === h)) break;
  }
  log.push('dyno ' + (P.hands.some(q => q.hold === h) ? 'ok' : 'FAILED'));
  step(60);
  nh = P.hands[0].hold ? 1 : 0;
  I.grip = P.hands.map(q => !!q.hold);
};
const S = [
  () => {
    run(5, 0);
    jumpTo(6.8, 0, 12, 0);
    jumpTo(16.8, 0, 21.5, 0);
    face(40, 0);
    I.mz = 1;
    step(12);
    I.slide = true;
    let k = 300;
    while (k-- && P.pos.x < 26.4) step();
    I.slide = false;
    step(20);
    log.push('past beam ' + P.pos.x.toFixed(1));
    jumpTo(27.3, 0, 32, -1);
    run(34, -2);
  },
  () => {
    run(36, -7.3, 0.25);
    if (climb(R(0, 0, 12)) && reachFor(ledge(10, 'z'))) topout();
    run(39.5, -13);
  },
  () => {
    run(38, -15.4);
    reason = 'wallrun';
    run(41.7, -15.55, 0.3);
    face(60, -15.6);
    I.mz = 1;
    I.jump = I.jumpHeld = true;
    step(5);
    let k = 500,
      w = false;
    while (k-- && !P.ground && !dead) {
      if (P.wall) w = true;
      if (w && P.pos.x > 50.5) {
        I.jump = true;
      }
      step();
    }
    log.push('wallrun ' + w + ' landed ' + P.pos.toArray().map(v => v.toFixed(1)));
    I.jumpHeld = false;
    if (dead) return;
    reason = 'poles';
    run(57, -13);
    run(61.7, -12.9, 0.3);
    face(66, -12.9);
    I.mz = 1;
    I.jump = I.jumpHeld = true;
    step(4);
    for (const x of [65.6, 70, 74.4]) {
      I.grip = [true, true];
      let k = 200;
      while (k-- && !P.hands.some(h => h.hold && h.hold.p.x === x) && !dead) {
        face(x, -12.9, P.eye().y + 1);
        step();
      }
      log.push('pole ' + x + ' ' + P.climbing);
      if (dead) return;
      k = 500;
      I.jumpHeld = false;
      P.pitch = 0.2;
      P.yaw = -Math.PI / 2;
      while (k-- && !(P.vel.x > 3.6 && P.pos.x > x + 0.35)) step();
      I.jump = true;
      I.grip = [true, true];
      step(2);
      if (x > 74) I.grip = [false, false];
    }
    k = 400;
    face(84, -10);
    while (k-- && !P.ground && !dead) step();
    run(82, -9);
  },
  () => {
    run(84, -14.1, 0.25);
    if (climb(R(1, 0, 10)) && reachFor(ledge(17.5, 'z'))) topout();
    run(87.6, -15.4, 0.3);
  },
  () => {
    nh = 1;
    run(88, -15.3, 0.2);
    if (!climb(R(2, 0, 14))) return;
    I.grip = [true, true];
    const k = R(2, 14, 15)[0];
    dyno(k[0], k[1]);
    if (climb(R(2, 15, 17)) && reachFor(ledge(26, 'z'))) topout();
    run(81, -23.5, 0.5);
  },
  () => {
    jumpTo(78.3, -24, 71.8, -24.2);
    jumpTo(70.3, -24.6, 63.8, -25.8);
    jumpTo(62.3, -25.6, 56.3, -24);
    run(56.6, -24);
  },
  () => {
    run(55.7, -24, 0.25);
    if (!climb(R(3, 0, 15))) return;
    const k = R(3, 15, 16)[0];
    dyno(k[0], k[1]);
    if (climb(R(3, 16, 25)) && reachFor(ledge(44, 'x'))) topout();
    run(49.5, -24, 0.4);
    face(48.5, -24, 45.6);
    step(5);
    I.grip = [true, true];
    step(60);
  },
];
// ---- the tower says what its line is, one list of moves per checkpoint; this follows it with the same inputs
const find = ({ key: [u, y] }, near) =>
  holds
    .filter(h => h.key && h.key[0] === u && h.key[1] === y)
    .sort((a, b) => a.p.distanceTo(near) - b.p.distanceTo(near))[0];
const topAt = (x, z) =>
  Math.max(
    ...boxes.filter(b => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.y1 < P.pos.y + 1.6).map(b => b.y1),
  );
// in the air: steer towards the speed that would land on the target
const fly = (x, z, k = 400) => {
  const y = topAt(x, z),
    f0 = P.forward();
  while (k-- && !dead && (!P.ground || P.mantle)) {
    const t = Math.max(0.15, (P.vel.y + Math.sqrt(Math.max(0, P.vel.y ** 2 + 34 * (P.pos.y - y)))) / 17),
      c = v => Math.max(-1, Math.min(1, v)),
      f = P.forward(),
      r = P.right(),
      ax = ((x - P.pos.x) / t - P.vel.x) / 1.5,
      az = ((z - P.pos.z) / t - P.vel.z) / 1.5;
    I.mz = c(ax * f.x + az * f.z);
    I.mx = c(ax * r.x + az * r.z);
    step();
  }
  I.mz = I.mx = 0;
};
const hop = (ex, ez, x, z) => {
  reason = 'jump to ' + x.toFixed(1) + ',' + z.toFixed(1);
  const l = Math.hypot(x - ex, z - ez),
    dx = (x - ex) / l,
    dz = (z - ez) / l;
  if ((ex - P.pos.x) * dx + (ez - P.pos.z) * dz < 1.4) run(ex - dx * 1.7, ez - dz * 1.7, 0.3);
  run(ex, ez, 0.25);
  face(x, z);
  I.mz = 1;
  I.jump = I.jumpHeld = true;
  step(3);
  fly(x, z);
  I.jumpHeld = false;
};
const ACT = {
  run: a => run(...a.to, 0.4),
  jump: a => hop(...a.from, ...a.to),
  slide: a => {
    reason = 'slide';
    run(...a.from, 0.4);
    face(...a.to);
    I.mz = 1;
    const s0 = P.pos.clone(),
      L = p => (p[0] - a.from[0]) * (a.to[0] - a.from[0]) + (p[1] - a.from[1]) * (a.to[1] - a.from[1]),
      end = L(a.past);
    step(30);
    I.slide = true;
    let k = 300;
    while (k-- && L([P.pos.x, P.pos.z]) < end && !dead) {
      face(...a.to);
      step();
    }
    I.slide = false;
    I.mz = 0;
    step(12);
  },
  climb: a => {
    run(...a.stand, 0.2);
    const hs = a.line.map(m => find(m, P.pos));
    reason = 'foot of the climb';
    face(...a.wall);
    nh = a.line[0].hand;
    for (let i = 0; i < hs.length; i++) {
      if (!hs[i]) throw 'no hold ' + a.line[i].key;
      if (a.line[i].dyno) {
        jumpUp(hs[i]);
        if (!P.climbing) return false;
        for (const k of [0, 1])
          if (P.hands[k].hold !== hs[i] && P.hands[1 - k].hold === hs[i]) tryHand(k, hs[i], 1.6);
        continue;
      }
      if (a.line[i].hand !== 2) nh = a.line[i].hand;
      if (!reachFor(hs[i], 1.6, a.line[i].at)) return false;
      if (PACE) for (let k = PACE * 120; k-- > 0 && P.climbing; ) tick();
    }
    return true;
  },
  top: a => {
    const n = { S: 'z', N: 'z', E: 'x', W: 'x' }[a.n],
      s = 'SE'.includes(a.n) ? 1 : -1,
      h = holds
        .filter(h => h.type === 'ledge' && Math.abs(h.p.y - a.y) < 0.05 && h.n[n] === s)
        .sort((x, y) => x.p.distanceTo(P.pos) - y.p.distanceTo(P.pos))[0];
    if (!reachFor(h)) return false;
    topout();
    return true;
  },
  drop: a => {
    I.grip = [false, false];
    step(4);
    let k = 200;
    while (k-- && !P.ground && !dead) step();
    run(...a.to, 0.4);
    return true;
  },
  wallrun: a => {
    reason = 'wallrun';
    run(...a.run, 0.4);
    run(...a.from, 0.3);
    face(...a.aim);
    const d = [a.aim[0] - a.from[0], a.aim[1] - a.from[1]],
      l = Math.hypot(...d),
      along = q => (q[0] * d[0] + q[1] * d[1]) / l,
      end = along(a.leave);
    I.mz = 1;
    I.jump = I.jumpHeld = true;
    step(5);
    let k = 500,
      w = false;
    while (k-- && !P.ground && !dead) {
      if (P.wall) w = true;
      if (w && P.wall && along([P.pos.x, P.pos.z]) > end) {
        I.jump = true;
        step(2);
        fly(...a.to);
        break;
      }
      step();
    }
    log.push('wallrun ' + w);
    I.jumpHeld = false;
    I.mz = 0;
    run(...a.to, 0.5);
  },
  poles: a => {
    reason = 'poles';
    const d = [a.to[0] - a.from[0], a.to[1] - a.from[1]],
      l = Math.hypot(...d),
      along = q => (q[0] * d[0] + q[1] * d[1]) / l,
      yaw = Math.atan2(-d[0], -d[1]);
    run(a.from[0] - (d[0] / l) * 3, a.from[1] - (d[1] / l) * 3, 0.4);
    run(...a.from, 0.3);
    face(...a.bars[0]);
    I.mz = 1;
    I.jump = I.jumpHeld = true;
    step(4);
    for (const b of a.bars) {
      I.grip = [true, true];
      const at = along(b);
      let k = 200;
      while (
        k-- &&
        !P.hands.some(h => h.hold && Math.abs(along([h.hold.p.x, h.hold.p.z]) - at) < 0.3) &&
        !dead
      ) {
        face(...b, P.eye().y + 1);
        step();
      }
      log.push('pole ' + P.climbing);
      if (dead) return false;
      k = 500;
      I.jumpHeld = false;
      P.pitch = 0.2;
      P.yaw = yaw;
      while (k-- && !((P.vel.x * d[0] + P.vel.z * d[1]) / l > 3.6 && along([P.pos.x, P.pos.z]) > at + 0.35))
        step();
      I.jump = true;
      I.grip = [true, true];
      step(2);
      if (b === a.bars.at(-1)) I.grip = [false, false];
    }
    fly(...a.to);
    run(...a.to, 0.5);
  },
  bell: a => {
    const v = [a.at[0] - P.pos.x, a.at[1] - P.pos.z],
      l = Math.hypot(...v);
    run(a.at[0] - (v[0] / l) * 0.9, a.at[1] - (v[1] / l) * 0.9, 0.3);
    face(...a.at, a.y);
    step(5);
    I.grip = [true, true];
    step(60);
  },
};
const jumpUp = h => {
  reason = 'dyno ' + h.p.y.toFixed(1);
  const aim = () => face(h.p.x, h.p.z, h.p.y);
  I.mz = 1;
  I.mx = 0;
  I.grip = [true, true];
  aim();
  step(110);
  aim();
  I.jump = true;
  let k = 140;
  while (k-- && !dead) {
    aim();
    step();
    if (P.climbing && P.hands.some(q => q.hold === h)) break;
  }
  log.push('dyno ' + (P.hands.some(q => q.hold === h) ? 'ok' : 'FAILED'));
  step(60);
  nh = P.hands[0].hold ? 1 : 0;
  I.grip = P.hands.map(q => !!q.hold);
  I.mz = 0;
};
// ---- a tower must be what it looks like, and stay what its name says
const solidTopAt = ({ x, z }, below) =>
  Math.max(
    -99,
    ...boxes.filter(b => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.y1 < below).map(b => b.y1),
  );
const falseFloors = () =>
  plan.ring.flatMap((sides, l) =>
    (sides ?? []).flatMap((pieces, q) =>
      pieces
        .filter(
          p =>
            p.kind === 'breach' &&
            p.s1 - p.s0 > 0.6 &&
            !plan.slabs.some(
              ({ l: storey, q: side, s0, s1 }) =>
                storey === l && (side & 3) === q && s0 < (p.s0 + p.s1) / 2 && s1 > (p.s0 + p.s1) / 2,
            ),
        )
        .filter(
          p =>
            solidTopAt(
              plan.at(q, (p.s0 + p.s1) / 2, 0, (plan.ext[l][q] + plan.ext[l - 1][q]) / 2),
              plan.Y[l] + 0.1,
            ) >
            p.top + 0.6,
        )
        .map(p => `storey ${l} side ${q} at ${p.s0.toFixed(1)}`),
    ),
  );
const layoutPrint = () =>
  createHash('md5')
    .update(
      JSON.stringify(
        [boxes.map(b => [b.x0, b.x1, b.z0, b.z1, b.y1]), holds.map(h => [...h.p])]
          .flat(2)
          .map(v => +v.toFixed(3)),
      ),
    )
    .digest('hex')
    .slice(0, 12);
const KNOWN = { 'amber-crane': '224b296e8227' };
if (TOWER) {
  const pits = falseFloors();
  if (pits.length) {
    console.error(seed, 'has solid air over a drawn pit:', pits.join('; '));
    process.exit(1);
  }
  if (KNOWN[seed] && KNOWN[seed] !== layoutPrint()) {
    console.error(
      `${seed} is no longer the same tower (${layoutPrint()}). If that is intended, raise GENERATION in tower.js and update KNOWN here.`,
    );
    process.exit(1);
  }
}
let falls0 = 0;
const notes = [];
if (TOWER) {
  let tries = 0;
  for (let i = seg; i < plan.beats.length; i++) {
    const b = plan.beats[i],
      t0 = P.clock,
      l0 = log.length;
    dead = false;
    if (P.cp !== i) {
      notes.push(`beat ${i} ${b.name} starts from checkpoint ${P.cp}`);
      tries = 9;
    }
    if (tries < 3)
      for (const a of b.acts) {
        I.jumpHeld = I.slide = false;
        ACT[a.do](a);
        if (dead || (a.do === 'climb' && !P.climbing)) break;
      }
    step(10);
    const good = !dead && (i === plan.beats.length - 1 ? fin : P.cp === i + 1);
    if (process.env.V)
      console.log(i, b.name, good ? 'ok' : 'FELL', (P.clock - t0).toFixed(1), log.slice(l0).join(' ; '));
    if (!good) {
      notes.push(
        `${i} ${b.name}: ${reason} at ${P.pos.toArray().map(v => v.toFixed(1))} ${log.slice(l0).join(' ; ')}`,
      );
      if (++tries >= 3) break;
      falls0++;
      I.grip = [false, false];
      I.mz = 0;
      P.respawn();
      step(20);
      i--;
    } else tries = 0;
    if (only !== undefined) break;
  }
} else {
  dead = false;
  S[seg]();
  step(10);
}
const ok =
  !dead && (TOWER ? (only !== undefined ? P.cp === seg + 1 : fin) : seg === 6 ? fin : P.cp === seg + 1);
console.log(
  ok ? 'PASS' : 'FAIL',
  TOWER
    ? `tower ${seed}: ${plan.beats.length} beats, ${(plan.Y.at(-1) + 1.8).toFixed(0)} m, ${falls0} falls${notes.length ? '\n   ' + notes.join('\n   ') : ''}`
    : 'zone ' + seg,
  'pos',
  P.pos
    .toArray()
    .map(v => v.toFixed(1))
    .join(),
  'time',
  P.clock.toFixed(1),
  'arm max',
  stats.maxArm.toFixed(3),
  'feet on',
  ((100 * stats.feetOn) / Math.max(1, stats.n)).toFixed(0) + '%',
  's/move',
  (stats.tMove / Math.max(1, stats.moves)).toFixed(2),
  '|',
  TOWER ? '' : log.join(' ; '),
);
if (PO && M.pop) console.log('   pops', M.pop.slice(0, 8).join(' | '));
if (PO) {
  const q = (a, p) => {
    a = [...a].sort((x, y) => x - y);
    return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;
  };
  console.log(
    '   hand gap mm p95/max',
    (q(M.hand, 0.95) * 1000).toFixed(0),
    (q(M.hand, 1) * 1000).toFixed(0),
    '| wrist twist p50/p95/max',
    q(M.twist, 0.5).toFixed(0),
    q(M.twist, 0.95).toFixed(0),
    q(M.twist, 1).toFixed(0),
    '| feet at full stretch',
    ((100 * M.foot.reduce((a, b) => a + b, 0)) / Math.max(1, M.foot.length)).toFixed(1) + '%',
    '| hand speed p99/max m/s',
    q(M.jerk, 0.99).toFixed(1),
    q(M.jerk, 1).toFixed(1),
    '| foot speed p99/max',
    q(M.fj, 0.99).toFixed(1),
    q(M.fj, 1).toFixed(1),
  );
}
// the climber must stay human: arms no longer than they are, hands on their holds
const sorted = [...M.hand].sort((a, b) => a - b),
  gap = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
if (stats.maxArm > 0.76) {
  console.error('arm stretched to', stats.maxArm);
  process.exit(1);
}
if (gap > 0.01) {
  console.error('hands float off their holds by', gap);
  process.exit(1);
}
process.exit(ok ? 0 : 1);
