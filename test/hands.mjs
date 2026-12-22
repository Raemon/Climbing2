// Poses the drawn hand on every kind of brick hold and fails a kind whose skin typically sinks over 10 mm into the stone.
// node test/hands.mjs [holds per kind]
import './three-hook.mjs';
import fs from 'node:fs';
globalThis.chalkline ??= { course: 'ruins' };
const THREE = await import('three'),
  { holds } = await import('../src/level.js'),
  { Player } = await import('../src/player.js'),
  { makePose } = await import('./pose-stub.mjs'),
  { parseClimber, buildGeometry } = await import('../src/body.js');
const per = +process.argv[2] || 14,
  V = (x, y, z) => new THREE.Vector3(x, y, z);
const buf = Buffer.from(
    JSON.parse(fs.readFileSync(new URL('../assets/climber.json', import.meta.url))).data,
    'base64',
  ),
  data = parseClimber(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
  geo = buildGeometry(data, true),
  names = data.head.bones.map(b => b[0]);
const pos = geo.attributes.position,
  si = geo.attributes.skinIndex,
  sw = geo.attributes.skinWeight,
  part = [0, 1].map(i => {
    const s = 'LR'[i],
      ok = names.map(n => n.endsWith(s) && /^(hand|f[1-5]\d|farm[34])/.test(n)),
      l = [];
    for (let v = 0; v < pos.count; v++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (ok[si.getComponent(v, k)]) w += sw.getComponent(v, k);
      if (w > 0.9) l.push(v);
    }
    return l.filter((_, k) => k % 5 === 0);
  });
const pose = await makePose(),
  inv = names.map(n => new THREE.Matrix4().makeTranslation(pose.b.rest[n].clone().negate())),
  skin = (v, m) => {
    const p = V(pos.getX(v), pos.getY(v), pos.getZ(v)),
      o = V(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(v, k);
      if (w) o.addScaledVector(p.clone().applyMatrix4(m[si.getComponent(v, k)]), w);
    }
    return o;
  };
// shortest way out of the stone, in metres
const WAY = {};
let way = '';
const depth = (W, p) => {
  const u = W.u(p),
    o = W.o(p),
    hid = (a, b, c) => W.surf(u + a, p.y + b) > o + c;
  if (!hid(0, 0, 0)) return 0;
  for (let d = 0.001; d < 0.06; d += 0.0015) {
    way = !hid(0, d, 0)
      ? 'up'
      : !hid(0, 0, d)
        ? 'out'
        : !hid(0, -d, 0)
          ? 'down'
          : !hid(d, 0, 0) || !hid(-d, 0, 0)
            ? 'side'
            : '';
    if (way) return d;
  }
  return 0.06;
};
const only = process.env.ONLY,
  kinds = {};
for (const h of holds)
  if (h.grip && h.wall && (!only || h.grip === only))
    (kinds[h.grip + (h.fingers < 4 && h.grip !== 'pocket' ? ' x' + h.fingers : '')] ??= []).push(h);
const worst = [];
let bad = 0;
console.log('skin inside the stone, mm'.padEnd(30), 'median  p90  worst | tip off the edge, mm | wrist bend');
for (const [name, list] of Object.entries(kinds)) {
  const D = [],
    gap = [],
    bend = [];
  for (let j = 0; j < Math.min(per, list.length); j++) {
    const h = list[Math.floor(((j + 0.5) / Math.min(per, list.length)) * list.length)];
    for (const [dx, dy] of [
      [0, -0.52],
      [0.28, -0.38],
      [-0.22, -0.45],
      [0.35, -0.05],
      [0.05, 0.22],
    ]) {
      const i = j % 2,
        sd = i ? 1 : -1,
        P = new Player(),
        T = V(h.n.z, 0, -h.n.x),
        k = P.hands[i];
      P.ground = false;
      P.pos
        .copy(h.p)
        .addScaledVector(h.n, 0.4)
        .addScaledVector(T, -sd * (0.2 + dx));
      P.pos.y += dy - 1.42;
      P.yaw = Math.atan2(h.n.x, h.n.z);
      k.hold = h;
      k.point.copy(h.p);
      k.normal.copy(h.n);
      k.at = 1;
      k.arrive = 0;
      P.face(h);
      pose.first = true;
      pose.grips[i].p = null;
      pose.hand[i].gid = null;
      for (let n = 0; n < 34; n++) pose.update(1 / 60, P, P.pos, {});
      const m = names.map((n, q) => pose.b.bones[q].matrixWorld.clone().multiply(inv[q])),
        W = pose.grips[i].W;
      let d = 0,
        at = null;
      for (const v of part[i]) {
        const p = skin(v, m),
          x = depth(W, p);
        if (x > d) {
          d = x;
          at = names[si.getComponent(v, 0)] + '>' + way;
        }
      }
      if (process.env.DBG && +process.env.DBG === h.id && dy === -0.52) {
        const G = pose.grips[i],
          ss = 'LR'[i];
        for (const f of G.use) {
          const a = pose.at(`f${f + 1}3${ss}`, pose.r[`f${f + 1}3${ss}`]),
            b = pose.at(`f${f + 1}3${ss}`, pose.b.joint[`tip${f + 1}${ss}`]),
            E = W.edge(W.u(b)),
            vs = part[i].filter(v => names[si.getComponent(v, 0)] === `f${f + 1}3${ss}`).map(v => skin(v, m)),
            lo = vs.reduce((q, p) => (p.y < q.y ? p : q));
          console.log(
            'finger',
            f,
            'dip y',
            ((a.y - E.y) * 1000).toFixed(1),
            'out',
            ((W.o(a) - E.o) * 1000).toFixed(1),
            'tip y',
            ((b.y - E.y) * 1000).toFixed(1),
            'out',
            ((W.o(b) - E.o) * 1000).toFixed(1),
            'du',
            ((W.u(b) - W.u(a)) * 1000).toFixed(1),
            'lowest skin y',
            ((lo.y - W.edge(W.u(lo)).y) * 1000).toFixed(1),
            'out',
            ((W.o(lo) - E.o) * 1000).toFixed(1),
            'fa',
            pose.hand[i].fa[f].map(x => ((x / Math.PI) * 180).toFixed(0)).join(),
          );
        }
        console.log(
          'show',
          Object.entries(G.show)
            .map(([k, v]) => k + ' ' + v.toFixed(3))
            .join(' '),
        );
      }
      D.push(d * 1000);
      const G = pose.grips[i];
      for (const f of G.use)
        if (G.contacts[f]) {
          const tip = pose.at(`f${f + 1}3${'LR'[i]}`, pose.b.joint[`tip${f + 1}${'LR'[i]}`]);
          gap.push(tip.distanceTo(G.contacts[f].p) * 1000);
        }
      bend.push(pose.hand[i].bow ?? 0);
      if (process.env.OFF)
        for (const f of G.use) {
          const tip = pose.at(`f${f + 1}3${'LR'[i]}`, pose.b.joint[`tip${f + 1}${'LR'[i]}`]),
            g = tip.distanceTo(G.contacts[f].p) * 1000;
          if (g > 9)
            console.log(
              name,
              h.id,
              dx,
              dy,
              'finger',
              f,
              'off',
              g.toFixed(0),
              'over',
              (pose.hand[i].over * 1000).toFixed(0),
              'nudge',
              pose.nudge.length().toFixed(2),
              'fa',
              pose.hand[i].fa[f].map(x => (x * 57.3).toFixed(0)).join(),
              'show',
              Object.values(G.show)
                .map(x => x.toFixed(2))
                .join(),
            );
        }
      worst.push([d * 1000, name, h.id, i, dx, dy, at, G.cost.toFixed(2)]);
    }
  }
  const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
  console.log(
    `${name} (${list.length})`.padEnd(30),
    q(D, 0.5).toFixed(1).padStart(6),
    q(D, 0.9).toFixed(1).padStart(5),
    q(D, 1).toFixed(1).padStart(6),
    '|',
    q(gap, 0.5).toFixed(1).padStart(5),
    q(gap, 0.9).toFixed(1).padStart(6),
    '|',
    q(bend, 0.5).toFixed(0),
    q(bend, 0.95).toFixed(0),
  );
  if (q(D, 0.9) > 10 && list.length > 9) bad++;
}
const by = {};
for (const w of worst) (by[w[1] + ' ' + String(w[6])] ??= []).push(w[0]);
if (process.env.PARTS)
  console.log(
    Object.entries(by)
      .filter(([, l]) => l.length > 2)
      .map(([k, l]) => `${k} x${l.length} ${(l.reduce((a, b) => a + b) / l.length).toFixed(0)}mm`)
      .join(' | '),
  );
worst.sort((a, b) => b[0] - a[0]);
if (process.env.WORST)
  console.log(
    worst
      .slice(0, +process.env.WORST)
      .map(w => w.map(x => (typeof x === 'number' ? +x.toFixed(2) : x)).join(' '))
      .join('\n'),
  );
process.exit(bad ? 1 : 0);
