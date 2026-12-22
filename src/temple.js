// What the temple tower looks like: plaster and brick storeys, tiled eaves, galleries, windows, and the rock it all grew out of.
// tower.js decided where everything is; nothing here changes the climb.
import * as THREE from 'three';
import { holds, checkpoints, coins } from './world.js';
import { rockMaterial } from './gfx.js';
import { rng, noise3, fbm } from './noise.js';
import { rockBox, makeKit } from './kit.js';
import { Frame, Mason } from './mason.js';
import { V, clamp, mix, smooth, chances } from './maths.js';

const rgb = h => new THREE.Color(h).toArray();
const RED = rgb(0xb23a22),
  DARK = rgb(0x4a2118),
  WOOD = rgb(0x6d4129),
  CREAM = rgb(0xe9d6b4),
  GILT = rgb(0xd9a441),
  BLACK = rgb(0x120b0a),
  VERMILION = rgb(0xc4371d),
  CLOTH = rgb(0xc4301a),
  IVORY = rgb(0xf1e3cb),
  TILE = 0.27;

export function* buildTemple(scene, plan) {
  const { Y, ext, bays, ring, themes, STOREYS: K, at, footprint, n } = plan,
    seed = [...plan.name].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7),
    R = rng(seed),
    kit = makeKit(scene, rng(seed + 1)),
    { shade } = kit,
    M = new Mason(rng(seed + 2));
  const { between, chance, pick } = chances(R);
  const side = [0, 1, 2, 3].map(q => {
      const [a, b] = n(q),
        [c, d] = n(q + 1);
      return new Frame([0, 0], [c, d], [a, b]);
    }),
    sideOf = q => side[q & 3];
  const E = (j, q) => ext[j][q & 3],
    level = y => {
      let l = 0;
      while (l < K && y > Y[l + 1] - 0.3) l++;
      return l;
    }; // the terrace at or just under y
  const LIME = 'plaster.any'; // for small things that belong to no storey

  // ---------- materials, one per look. Storeys carry their own courses, so brick lines up with the bays that are laid by hand.
  const finish = themes.map(
      t =>
        ({
          foot: 'brick',
          cloister: 'plaster',
          banners: 'plaster',
          timber: 'plaster',
          ruin: 'brick',
          sanctum: 'plaster',
        })[t],
    ),
    cache = {};
  const mats = name =>
    (cache[name] ??= (() => {
      const [kind, j] = name.split('.');
      if (kind === 'plaster' || kind === 'brick') {
        const top = Y[+j + 1] ?? 0,
          band = {
            cloister: [top - 2.6, top - 1.5],
            banners: [top - 3.4, top - 2.4],
            timber: [-99, -98],
            sanctum: [top - 3.0, top - 1.6],
          }[themes[+j]] ?? [-99, -98];
        return rockMaterial({
          brick: true,
          plaster: kind === 'plaster' ? band : null,
          top,
          base: j === '0' ? Y[0] + 1.2 : -60,
          moss: 0.5,
        });
      }
      if (kind === 'glow')
        return new THREE.MeshStandardMaterial({
          color: 0x1a0a04,
          emissive: 0xff9a3c,
          emissiveIntensity: 1.5,
        });
      return {
        rock: kit.rock,
        stone: kit.stone,
        trim: (() => {
          const m = rockMaterial({ moss: 0.25 });
          m.color.setRGB(1.28, 1.42, 1.5);
          return m;
        })(),
        tiles: rockMaterial({ tiles: true, moss: 0 }),
        paint: rockMaterial({ paint: true, moss: 0 }),
        cloth: kit.cloth,
        gold: kit.gold,
      }[kind];
    })());

  // How far a storey's wall leans out at height y. Only the faces the way never touches: a fortress foot, as the old builders did.
  const lean = (j, q, y) => {
    const k = (q - j) & 3;
    if (k !== 1 && k !== 2) return 0;
    const v = clamp((y - Y[j]) / (Y[j + 1] - Y[j]), 0, 1);
    return (j ? 0.42 : 0.95) * (1 - v) ** 1.7;
  };
  const cuts = (j, q) => {
    const list = [];
    const b = bays[j];
    if (b.q === q) list.push({ s0: b.s0, s1: b.s1, y0: b.butt ? b.up - 0.3 : -99, y1: 999 });
    for (const p of plan.panels)
      if (p.l === j && (p.q & 3) === q) list.push({ s0: p.s0, s1: p.s1, y0: p.y0 - 0.2, y1: p.y1 });
    for (const p of ring[j + 1][q])
      if (p.kind === 'breach' || p.kind === 'stump')
        list.push({
          s0: p.s0,
          s1: p.s1,
          y0: p.kind === 'stump' ? ring[j + 1][q].find(e => e.kind === 'breach').top : p.top,
          y1: 999,
          ragged: true,
        });
    return list;
  };

  // ---------- the walls
  const facade = (j, q) => {
    const F = side[q],
      y0 = Y[j] - (j ? 0.5 : 5),
      y1 = Y[j + 1] - 0.06,
      holes = cuts(j, q),
      lo = -E(j, q + 3),
      hi = E(j, q + 1),
      f = finish[j],
      D = E(j, q);
    const S = new Set([lo, hi]),
      step = 0.62;
    for (let s = lo; s < hi; s += step) S.add(s);
    for (const h of holes) {
      S.add(clamp(h.s0, lo, hi));
      S.add(clamp(h.s1, lo, hi));
      if (h.ragged) for (let s = h.s0 - 1.2; s < h.s1 + 1.2; s += 0.3) if (s > lo && s < hi) S.add(s);
    }
    const Yl = new Set([y0, y1]);
    for (let y = Y[j + 1] - 0.3; y > y0; y -= holes.some(h => h.ragged && y > h.y0 - 1) ? 0.3 : 0.6)
      Yl.add(y);
    for (const h of holes) for (const y of [h.y0, h.y1]) if (y > y0 && y < y1) Yl.add(y);
    const tidy = l => [...l].sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > 0.02),
      s = tidy(S),
      y = tidy(Yl),
      seedAt = q * 31 + j * 7;
    const wear = (s, y) => {
      let w =
        0.62 * smooth(1.3, 0.1, y - Y[j]) +
        (themes[j] === 'timber' ? 0.12 : 0) +
        (noise3(s * 0.12, seedAt, y * 0.1) - 0.5) * 0.7;
      for (const h of holes) {
        const d = Math.max(h.s0 - s, s - h.s1, h.y0 - y, 0);
        w += 0.85 * smooth(1.7, 0, d);
      }
      return w;
    };
    M.to(j, `${f}.${j}`).sheet(
      F,
      s.length - 1,
      y.length - 1,
      (_, __, i, k) => {
        const yy = y[k],
          b = lean(j, q, yy),
          ss = i === 0 ? lo - lean(j, q + 3, yy) : i === s.length - 1 ? hi + lean(j, q + 1, yy) : s[i],
          edge = Math.min(ss - lo, hi - ss, 1);
        return [
          ss,
          yy,
          D + b - 0.03 - noise3(ss * 0.17, yy * 0.17, seedAt) * 0.05 * clamp(edge, 0, 1),
          wear(ss, yy),
        ];
      },
      {
        skip: (i, k) => {
          const a = (s[i] + s[i + 1]) / 2,
            b = (y[k] + y[k + 1]) / 2;
          return holes.some(h => {
            if (a > h.s0 && a < h.s1 && b > h.y0 && b < h.y1) return true;
            if (!h.ragged) return false;
            const out = Math.max(h.s0 - a, a - h.s1),
              below = h.y0 - b;
            return (
              ((out > 0 && out < 1 && below < 0) || (below > 0 && below < 0.7 && out < 0.3)) &&
              noise3(a * 2.6, b * 1.9, seedAt) > 0.34 + Math.max(out, below) * 0.55
            );
          });
        },
      },
    );
  };

  // A course of cut stones along s, no two the same length.
  const course = (F, s0, s1, y0, y1, o0, o1, { min = 0.5, max = 1.0, gap = 0.012, miss = 0, ...o } = {}) => {
    for (let s = s0; s < s1 - 0.02; ) {
      let e = Math.min(s1, s + between(min, max));
      if (s1 - e < min * 0.6) e = s1;
      if (!chance(miss))
        M.block(
          F,
          s + gap / 2,
          e - gap / 2,
          y0 + (R() - 0.5) * 0.02,
          y1 + (R() - 0.5) * 0.02,
          o0,
          o1 + (R() - 0.5) * 0.035,
          o,
        );
      s = e;
    }
  };
  // Stones that knit two faces together at a corner, long and short in turn.
  const quoins = (j, q) => {
    let long = chance(0.5);
    for (let y = Y[j] + (j ? -0.3 : 1.7); y < Y[j + 1] - 0.5; ) {
      const h = between(0.42, 0.66),
        yy = y + h / 2,
        a = E(j, q + 1) + lean(j, q + 1, yy),
        b = E(j, q) + lean(j, q, yy),
        l = long ? between(0.75, 1.0) : between(0.38, 0.5),
        m = long ? between(0.38, 0.5) : between(0.75, 1.0);
      if (!chance(0.04))
        M.to(j, 'trim').block(side[q], a - l, a + 0.05, y, y + h - 0.012, b - m, b + 0.05, {
          bevel: 0.03,
          jig: 0.018,
        });
      long = !long;
      y += h;
    }
  };

  // ---------- tiled eaves. The tiles run straight down the slope and are cut where two roofs meet, as real ones are.
  const roofAt = (e, t) => e.y - e.drop * (t * 1.5 - 0.5 * t * t);
  const eave = (part, F, D, e) => {
    const { s0, s1, reach, hip0, hip1 } = e,
      lift = e.lift ?? 0.62,
      a = s0 - (hip0 ? reach : 0),
      b = s1 + (hip1 ? reach : 0),
      cols = Math.max(1, Math.round((b - a) / TILE)),
      broken = !e.neat;
    const near = s => Math.max(hip0 ? smooth(2.4, 0, s - a) : 0, hip1 ? smooth(2.4, 0, b - s) : 0),
      curl = (s, t) => lift * near(s) ** 1.6 * t * t;
    const ends = Array.from({ length: cols }, (_, i) => {
      const s = a + (i + 0.5) * TILE,
        d = Math.min(hip0 ? 9 : s - a, hip1 ? 9 : b - s);
      return broken && d < 1.5 ? 1 - R() * 0.75 * smooth(1.5, 0.1, d) : 1;
    });
    const start = s => clamp(Math.max(hip0 ? (s0 - s) / reach : 0, hip1 ? (s - s1) / reach : 0) - 0.05, 0, 1),
      S = [0, 0.3, 0.5, 0.7],
      H = [0, 0.022, 0.078, 0.022];
    M.to(part, 'tiles').sheet(
      F,
      cols * 4,
      reach < 0.8 ? 2 : 4,
      (_, v, i) => {
        const c = Math.min(cols - 1, i >> 2),
          s = Math.min(b, a + ((i >> 2) + S[i & 3]) * TILE),
          t0 = start(s),
          t = t0 + (Math.max(t0, ends[c]) - t0) * v;
        return [
          s,
          roofAt(e, t) + H[i & 3] + curl(s, t),
          D + t * reach,
          (i >> 2) * TILE + S[i & 3] * TILE - TILE * 0.5,
          t * reach * 1.15,
        ];
      },
      { face: -1 },
    );
    // boards and rafters underneath, seen from the terrace below
    const P = M.to(part, 'paint'),
      under = (s, t) => roofAt(e, t) + curl(s, t) - 0.05;
    P.sheet(F, Math.max(2, Math.round((b - a) / 0.8)), 3, (u, v) => {
      const s = mix(a, b, u),
        t0 = start(s),
        t = mix(t0, 0.985, v);
      return [s, under(s, t) - 0.03, D + t * reach, ...DARK];
    });
    for (let s = a + 0.3; s < b - 0.15; s += 0.46) {
      const t0 = start(s),
        i = clamp(Math.floor((s - a) / TILE), 0, cols - 1),
        t1 = Math.min(0.95, ends[i] + 0.12);
      if (t1 - t0 < 0.15 || (broken && chance(0.03))) continue;
      const p = t => [s, under(s, t) - 0.085, D + t * reach];
      if (e.drop > 0.5) {
        const m = (t0 + t1) / 2;
        P.beam(F, p(t0), p(m), 0.085, 0.1, RED);
        P.beam(F, p(m), p(t1), 0.085, 0.1, RED);
      } else P.beam(F, p(t0), p(t1), 0.085, 0.1, RED);
      if (t1 > 0.9) {
        const [x, y, o] = p(t1);
        P.slab(F, x - 0.05, x + 0.05, y - 0.055, y + 0.055, o - 0.01, o + 0.02, GILT);
      }
    }
    // edge board and the round ends of the tiles
    P.sheet(F, Math.max(2, Math.round((b - a) / 0.5)), 1, (u, v) => {
      const s = mix(a, b, u),
        c = clamp(Math.floor((s - a) / TILE), 0, cols - 1),
        t = ends[c] < 0.97 ? ends[c] - 0.05 : 1;
      return [
        s,
        roofAt(e, t) + curl(s, t) - (v ? 0 : 0.15),
        D + Math.max(start(s), t) * reach - 0.015,
        ...RED,
      ];
    });
    for (let c = 0; c < cols; c++)
      if (ends[c] > 0.97) {
        const s = a + (c + 0.5) * TILE,
          y = roofAt(e, 1) + curl(s, 1) + 0.022,
          o = D + reach + 0.012,
          r = 0.062,
          q = [P.vert(F, s, y, o + 0.02, 0, 0, 1, ...GILT)];
        for (let k = 0; k < 6; k++)
          q.push(P.vert(F, s + Math.cos(k * 1.0472) * r, y + Math.sin(k * 1.0472) * r, o, 0, 0, 1, ...CREAM));
        for (let k = 0; k < 6; k++) P.tri(F, q[0], q[k + 1], q[((k + 1) % 6) + 1]);
      }
    M.to(part, 'trim');
    course(F, s0, s1, e.y - 0.02, e.y + 0.16, D - 0.1, D + 0.1, { min: 0.7, max: 1.3 });
    if (hip1) {
      // the ridge where two roofs meet, sweeping up to a gilded tip
      const pts = [0, 0.25, 0.5, 0.72, 0.88, 1, 1.09].map((t, i) => [
        s1 + t * reach,
        (t <= 1 ? roofAt(e, t) + lift * t * t : roofAt(e, 1) + lift + 0.16) + 0.09,
        D + t * reach,
        i === 6 ? 0.045 : 0.115,
      ]);
      M.to(part, 'paint').rod(F, pts, 7, DARK);
      const [s, y, o] = pts.at(-1);
      M.to(part, 'gold').turned(
        F,
        s,
        y - 0.05,
        o,
        [
          [0, 0],
          [0.06, 0.02],
          [0.075, 0.09],
          [0.035, 0.17],
          [0.045, 0.22],
          [0, 0.36],
        ],
        8,
      );
      if (e.bells ?? true) {
        const [bs, by, bo] = pts[5];
        M.turned(
          F,
          bs - 0.04,
          by - 0.62,
          bo - 0.04,
          [
            [0.085, 0],
            [0.075, 0.05],
            [0.055, 0.14],
            [0.02, 0.19],
            [0, 0.2],
          ],
          8,
        );
        M.to(part, 'paint').rod(
          F,
          [
            [bs - 0.04, by - 0.43, bo - 0.04, 0.006],
            [bs - 0.04, by - 0.15, bo - 0.04, 0.006],
          ],
          4,
          BLACK,
        );
      }
    }
  };
  // stepped brackets that carry an eave
  const brackets = (part, F, D, e) => {
    const span = e.s1 - e.s0,
      m = Math.max(1, Math.round(span / 1.9));
    for (let i = 0; i <= m; i++) {
      const s = clamp(e.s0 + (span * i) / m, e.s0 + 0.2, e.s1 - 0.2),
        P = M.to(part, 'paint');
      [0.6, 0.45, 0.3, 0.16].forEach((r, k) => {
        const y = roofAt(e, r) - 0.24 - k * 0.17 - (0.6 - r) * 0.12;
        P.slab(
          F,
          s - 0.18 + k * 0.03,
          s + 0.18 - k * 0.03,
          y,
          y + 0.13,
          D - 0.1,
          D + r * e.reach,
          k === 0 ? RED : k % 2 ? CREAM : DARK,
        );
        if (!k)
          P.slab(
            F,
            s - 0.12,
            s + 0.12,
            y + 0.02,
            y + 0.11,
            D + r * e.reach - 0.02,
            D + r * e.reach + 0.02,
            GILT,
          );
      });
    }
  };

  // ---------- windows: deep painted frames, a stepped lintel and shutters. A few are lit.
  const window = (part, F, s, y, o, w, h, kind = 0) => {
    const P = M.to(part, 'paint'),
      lit = chance(0.22),
      t = 0.13;
    P.slab(F, s - w / 2, s + w / 2, y, y + h, o - 0.1, o + 0.03, BLACK);
    if (lit) {
      M.to(part, 'glow').slab(
        F,
        s - w / 2 + 0.05,
        s + w / 2 - 0.05,
        y + 0.05,
        y + h - 0.05,
        o + 0.02,
        o + 0.04,
      );
      M.to(part, 'paint');
    }
    const bar = (a, b, c, d, z, col) =>
      P.block(F, a, b, c, d, o - 0.08, o + z, { col, bevel: 0.012, jig: 0.006 });
    bar(s - w / 2 - t * 1.5, s - w / 2 + 0.02, y - 0.1, y + h, 0.17, DARK);
    bar(s + w / 2 - 0.02, s + w / 2 + t * 1.5, y - 0.1, y + h, 0.17, DARK);
    bar(s - w / 2 - 0.34, s + w / 2 + 0.34, y - 0.24, y - 0.08, 0.24, CREAM);
    for (let k = 1; k < (w > 0.95 ? 4 : 3); k++) {
      const x = s - w / 2 + (w * k) / (w > 0.95 ? 4 : 3);
      P.slab(F, x - 0.022, x + 0.022, y, y + h, o + 0.03, o + 0.08, WOOD);
    }
    for (const k of [0.36, 0.7])
      P.slab(F, s - w / 2, s + w / 2, y + h * k - 0.02, y + h * k + 0.02, o + 0.04, o + 0.09, WOOD);
    [
      [0.2, 0.2, RED],
      [0.33, 0.26, CREAM],
      [0.48, 0.33, RED],
    ].forEach(([d, z, c], i) =>
      P.slab(
        F,
        s - w / 2 - d,
        s + w / 2 + d,
        y + h + i * 0.115,
        y + h + 0.115 + i * 0.115,
        o - 0.08,
        o + z,
        c,
      ),
    );
    for (let x = s - w / 2 - 0.16; x < s + w / 2 + 0.2; x += 0.2)
      P.slab(F, x - 0.04, x + 0.04, y + h + 0.125, y + h + 0.215, o + 0.2, o + 0.31, GILT);
    if (kind) {
      const v = y + h + 0.345;
      eave(part, F, o, {
        s0: s - w / 2 - 0.6,
        s1: s + w / 2 + 0.6,
        y: v + 0.34,
        reach: 0.62,
        drop: 0.3,
        neat: true,
      });
    }
    if (kind === 2)
      for (const k of [-1, 1]) {
        const x = s + k * (w / 2 + 0.05),
          G = F.turn(x, o + 0.16, k * 0.35);
        P.slab(
          G,
          k > 0 ? 0 : -w * 0.48,
          k > 0 ? w * 0.48 : 0,
          y + 0.02,
          y + h - 0.02,
          -0.03,
          0.02,
          VERMILION,
        );
      }
  };

  // ---------- cloth
  const banner = (part, F, s, y, o, w, h) => {
    M.to(part, 'cloth').sheet(
      F,
      6,
      22,
      (u, v) => {
        const x = (u - 0.5) * w,
          d = Math.abs(u - 0.5) * 2,
          r = Math.hypot(d, (((v - 0.3) * h) / w) * 2),
          tail = v > 0.99 ? (1 - d) * w * 0.4 : 0,
          c = (v > 0.045 && v < 0.07) || (r > 0.42 && r < 0.62) || r < 0.16 ? IVORY : CLOTH;
        return [s + x, y - v * h + tail, o, ...c];
      },
      { face: -1 },
    );
    M.to(part, 'paint').rod(
      F,
      [
        [s - w / 2 - 0.16, y, o, 0.03],
        [s + w / 2 + 0.16, y, o, 0.03],
      ],
      6,
      WOOD,
    );
    for (const k of [-1, 1])
      M.rod(
        F,
        [
          [s + k * w * 0.4, y, o, 0.018],
          [s + k * w * 0.4, y + 0.06, o - 0.45, 0.018],
        ],
        5,
        BLACK,
      );
  };
  // a paper lantern on a string
  const lampion = (part, F, s, y, o) => {
    M.to(part, 'paint').rod(
      F,
      [
        [s, y, o, 0.008],
        [s, y - 0.22, o, 0.008],
      ],
      4,
      BLACK,
    );
    M.turned(
      F,
      s,
      y - 0.62,
      o,
      [
        [0.06, 0],
        [0.075, 0.03],
        [0.16, 0.1],
        [0.185, 0.2],
        [0.16, 0.3],
        [0.075, 0.37],
        [0.06, 0.4],
      ],
      10,
      VERMILION,
    );
    for (const v of [-0.02, 0.37])
      M.turned(
        F,
        s,
        y - 0.62 + v,
        o,
        [
          [0, 0],
          [0.08, 0],
          [0.08, 0.04],
          [0, 0.04],
        ],
        8,
        GILT,
      );
  };
  yield;

  // ---------- storey by storey
  for (let j = 0; j < K; j++) {
    const b = bays[j],
      roofs = plan.eaves.filter(e => e.j === j);
    for (let q = 0; q < 4; q++) {
      const F = side[q],
        D = E(j, q),
        holes = cuts(j, q),
        lo = -E(j, q + 3),
        hi = E(j, q + 1),
        clear = (s, m, y0, y1) =>
          s - m > lo + 0.5 &&
          s + m < hi - 0.5 &&
          !holes.some(
            h => s + m > h.s0 - 0.35 && s - m < h.s1 + 0.35 && y1 > h.y0 - (h.ragged ? 0.8 : 0) && y0 < h.y1,
          );
      facade(j, q);
      quoins(j, q);
      yield;
      for (const e of roofs)
        if (e.q === q) {
          eave(j, F, D, e);
          brackets(j, F, D, e);
        }
      // the edge of the terrace above: a moulding, and coping stones where nobody has to climb over
      const solid = ring[j + 1][q].filter(p => p.kind === 'floor'),
        top = Y[j + 1];
      for (const p of solid) {
        const a = Math.max(p.s0, lo),
          z = p === ring[j + 1][q].at(-1) ? hi : p.s1;
        if (z - a < 0.2) continue;
        M.to(j, 'trim');
        course(F, a, z + (z === hi ? 0.07 : 0), p.top - 0.14, p.top + 0.035, D - 0.42, D + 0.085, {
          min: 0.55,
          max: 1.15,
          bevel: 0.03,
          jig: 0.015,
        });
        if (!roofs.some(e => e.q === q && e.s0 < z && e.s1 > a)) {
          course(F, a, z, p.top - 0.46, p.top - 0.3, D - 0.2, D + 0.1, { min: 0.8, max: 1.4 });
          for (let s = a + 0.2; s < z - 0.1; s += 0.44)
            M.block(F, s - 0.09, s + 0.09, p.top - 0.3, p.top - 0.15, D - 0.1, D + 0.13);
        }
        if (p.top > top + 0.1)
          M.to(j, `${finish[j]}.${j}`).sheet(F, Math.max(1, Math.round((z - a) / 0.7)), 4, (u, v) => [
            mix(a, z, u),
            mix(top - 0.2, p.top - 0.1, v),
            D - 0.01 - noise3(u * (z - a) * 0.6, v * 2, q) * 0.05,
            0.9,
          ]);
      }
      // openings, in loose groups rather than a grid
      const rows = {
          foot: [6.4],
          cloister: [5.2, 7.9],
          banners: [6.0],
          timber: [4.6, 7.2],
          ruin: [6.8],
          sanctum: [4.4],
        }[themes[j]],
        H = Y[j + 1] - Y[j],
        shown = (q - j) & 3;
      for (const [r, up] of rows.entries()) {
        if (up > H - 2.6) continue;
        for (let s = lo + between(1.3, 2.4); s < hi - 1; ) {
          const w = themes[j] === 'timber' ? 1.05 : between(0.72, 0.9),
            h = w * between(1.35, 1.6),
            y = Y[j] + up;
          if (clear(s, w / 2 + 0.4, y - 0.4, y + h + 0.9) && !chance(themes[j] === 'ruin' || !j ? 0.6 : 0.16))
            window(
              j,
              F,
              s,
              y,
              D + lean(j, q, y + h / 2),
              w,
              h,
              r === 0 && themes[j] !== 'ruin' ? pick([1, 1, 2]) : pick([0, 0, 2]),
            );
          s += pick([1.9, 2.1, 2.3, 4.2]);
        }
      }
      if (themes[j] === 'timber' && shown !== 0)
        for (let s = lo + 1; s < hi - 0.8; s += 2.45)
          if (clear(s, 0.2, Y[j], top))
            M.to(j, 'paint').block(
              F,
              s - 0.13,
              s + 0.13,
              Y[j] + 3.6,
              top - 1,
              D - 0.1 + lean(j, q, top - 3),
              D + 0.1 + lean(j, q, top - 5),
              { col: DARK },
            );
      if (themes[j] === 'timber')
        for (const y of [3.5, H - 1.4])
          for (let s = lo; s < hi - 0.5; s += 2.6) {
            const z = Math.min(hi, s + 2.6);
            if (clear((s + z) / 2, (z - s) / 2 - 0.6, Y[j] + y - 0.2, Y[j] + y + 0.2))
              M.to(j, 'paint').block(
                F,
                s,
                z,
                Y[j] + y - 0.13,
                Y[j] + y + 0.13,
                D - 0.1,
                D + 0.12 + lean(j, q, Y[j] + y),
                { col: DARK },
              );
          }
      // long banners on the great blank faces, shorter ones either side of the way up
      if ((shown === 1 || shown === 2) && themes[j] !== 'timber' && !(shown === 2 && j < 2))
        for (const k of themes[j] === 'banners' ? [-0.27, 0.27] : chance(0.45) ? [between(-0.2, 0.2)] : []) {
          const s = mix(lo, hi, 0.5 + k),
            h = Math.min(H - 3, between(6, 7.6));
          if (clear(s, 0.8, top - 1.6 - h, top - 1.6))
            banner(j, F, s, top - 1.7, D + 0.5 + lean(j, q, top - 4), 1.5, h);
        }
    }
    for (const [s, k] of [
      [b.s0, -1],
      [b.s1, 1],
    ]) {
      const F = side[b.q],
        D = b.o;
      if (
        s + k * 1.3 < E(j, b.q + 1) - 0.3 &&
        s + k * 1.3 > -E(j, b.q + 3) + 0.3 &&
        !cuts(j, b.q).some(h => h.ragged && s + k * 0.4 < h.s1 + 0.5 && s + k * 1.7 > h.s0 - 0.5)
      )
        banner(j, F, s + k * 1.0, Y[j + 1] - 0.75, D + 0.42, 1.0, between(3.6, 4.6));
    }
    yield;
  }

  // ---------- the rock the tower grew out of. It swells below, and climbs the masonry on the faces the way has not reached yet.
  const rockTop = f =>
    f < 1
      ? -0.7
      : f < 2
        ? mix(-0.7, Y[1] - 1.6, smooth(1.02, 1.5, f))
        : f < 3
          ? mix(Y[1] - 1.6, Y[2] - 2.2, smooth(2, 2.7, f))
          : f < 3.62
            ? mix(Y[2] - 2.2, Y[3] - 4.5, smooth(3, 3.4, f))
            : mix(Y[3] - 4.5, -0.7, smooth(3.62, 3.9, f));
  const outline = (dx, dz, y) => {
    // where a ray from the axis leaves the masonry at height y, and how far round the way (0..4) that is
    let j = 0;
    while (j < K - 1 && y > Y[j + 1]) j++;
    let best = 1e9,
      bq = 0;
    for (let q = 0; q < 4; q++) {
      const d = side[q].O[0] * dx + side[q].O[1] * dz;
      if (d > 1e-6) {
        const r = (E(j, q) + lean(j, q, y)) / d;
        if (r < best) {
          best = r;
          bq = q;
        }
      }
    }
    const s = (side[bq].S[0] * dx + side[bq].S[1] * dz) * best,
      lo = -E(j, bq + 3),
      hi = E(j, bq + 1);
    return [best, bq + clamp((s - lo) / (hi - lo), 0, 0.9999)];
  };
  const relief = (x, y, z) => {
    const u =
      noise3(x * 0.16 + 7, y * 0.035, z * 0.16) * 0.62 + noise3(x * 0.5, y * 0.09 + 4, z * 0.5) * 0.38;
    return ((Math.round(u * 6) / 6) * 0.55 + u * 0.45 - 0.5) * 2;
  };
  const crag = (a, y) => {
    const dx = Math.cos(a),
      dz = Math.sin(a),
      [r0, f] = outline(dx, dz, y),
      x = dx * r0,
      z = dz * r0,
      big = relief(x, y, z),
      strata = noise3(3, y * 1.25, 9) * 0.55 + noise3(x * 0.4, y * 2.6, z * 0.4) * 0.45,
      up = rockTop(f) + (noise3(x * 0.22, 3, z * 0.22) - 0.5) * 6.5 * (f > 1.1 && f < 3.8 ? 1 : 0.1);
    const front = f < 1 ? smooth(-1, -5, y) * 5.2 : 0,
      foot = y < 0 ? 0.6 + Math.pow(-y, 0.8) * 0.42 : 0,
      over = smooth(up + 0.6, up - 5.5, y);
    return [r0 + mix(-1.6, 1.0 + big * 2.1 + (0.5 - strata) * 0.9 + foot + front, over), f, over];
  };
  {
    const NA = 168,
      NY = 96,
      lowest = -44,
      highest = Y[3] - 1,
      y = k => mix(lowest, highest, (k / NY) ** 0.82);
    M.to('rock', 'rock').sheet(
      new Frame([0, 0], [1, 0], [0, 1]),
      NA,
      NY,
      (u, v, i, k) => {
        const a = (-(i % NA) / NA) * Math.PI * 2,
          yy = y(k),
          [r] = crag(a, yy);
        return [Math.cos(a) * r, yy, Math.sin(a) * r];
      },
      {
        skip: (i, k) => {
          const a = (-(i + 0.5) / NA) * Math.PI * 2,
            yy = y(k + 0.5);
          return yy > 0 && crag(a, yy)[2] < 0.02;
        },
      },
    );
    yield;
  }

  // ---------- floors, and what shows where the terrace has fallen in
  const paving = (part, F, s0, s1, o0, o1, y, rough = 0.03) =>
    M.to(part, 'stone').sheet(
      F,
      Math.max(1, Math.round((s1 - s0) / 0.6)),
      Math.max(1, Math.round((o1 - o0) / 0.6)),
      (u, v) => {
        const s = mix(s0, s1, u),
          o = mix(o1, o0, v);
        return [s, y + (noise3(s * 0.8, 5, o * 0.8) - 0.5) * rough, o];
      },
    );
  const core = (part, q, s0, s1, o0, o1, y0, y1) => {
    // rough stone with one eroded top
    const g = rockBox({ ...footprint(q, s0, s1, o0, o1), y0, y1, face: y1 - 1.4, relief: 0.5 }),
      m = shade(new THREE.Mesh(g, kit.rock));
    m.userData.part = part;
  };
  const rubble = (part, F, s0, s1, o0, o1, y, k) => {
    for (let i = 0; i < k; i++) {
      const s = between(s0, s1),
        o = between(o0, o1),
        w = between(0.18, 0.5),
        h = w * between(0.5, 0.9),
        G = F.turn(s, o, R() * 3);
      M.to(part, chance(0.5) ? 'trim' : 'rock').block(G, -w, w, y - 0.08, y + h, -w * 0.6, w * 0.6, {
        bevel: 0.05,
        jig: 0.07,
      });
    }
  };
  for (let l = 1; l <= K; l++)
    for (let q = 0; q < 4; q++) {
      const F = side[q],
        i0 = E(l, q),
        o1 = E(l - 1, q),
        list = ring[l][q];
      if (o1 - i0 < 1e-3) continue;
      for (const [i, p] of list.entries()) {
        const s1 = i === list.length - 1 ? E(l, q + 1) : p.s1,
          prev = list[i - 1],
          next = list[i + 1];
        if (p.kind !== 'breach') paving(l, F, p.s0, s1, i0 - 0.2, o1 - 0.35, p.top);
        if (p.kind === 'breach' || p.kind === 'stump') {
          const y0 = list.find(b => b.kind === 'breach').top - 1;
          M.to(l, `brick.${l - 1}`).sheet(F, Math.max(2, Math.round((p.s1 - p.s0) / 0.7)), 9, (u, v) => {
            const s = mix(p.s0 - 1.1, p.s1 + 1.1, u),
              y = mix(y0, Y[l] + 0.05, v);
            return [s, y, i0 - 0.02 - noise3(s, y, 3) * 0.1];
          });
        }
        if (p.kind === 'breach') {
          core(l, q, p.s0 - 0.6, p.s1 + 0.6, i0 - 0.4, o1 - 0.05, Y[l - 1] - 1, p.top);
          rubble(l, F, p.s0 + 0.3, p.s1 - 0.3, i0 + 0.3, o1 - 0.5, p.top, Math.round((p.s1 - p.s0) * 1.6));
        } else if (prev?.kind === 'breach' || next?.kind === 'breach' || p.kind === 'stump') {
          const a = p.kind === 'stump' ? 0.1 : prev?.kind === 'breach' ? 0.08 : 0,
            z = p.kind === 'stump' ? 0.1 : next?.kind === 'breach' ? 0.08 : 0,
            f = p.s0 + (prev?.kind === 'breach' ? 0 : Math.max(0, s1 - p.s0 - 3)),
            g = next?.kind === 'breach' ? s1 : Math.min(s1, p.s0 + 3);
          core(l, q, (a ? p.s0 : f) + a, (z ? s1 : g) - z, i0 - 0.4, o1 - 0.03, Y[l - 1] - 1, p.top - 0.1);
        }
        // broken edges get their own coping
        if (p.kind !== 'breach' && p.kind !== 'bay')
          for (const [edge, k, other] of [
            [p.s0, 1, prev],
            [s1, -1, next],
          ])
            if (other?.kind === 'breach') {
              M.to(l, 'trim');
              for (let o = i0; o < o1 - 0.1; ) {
                const w = Math.min(o1 + 0.05 - o, between(0.4, 0.75)),
                  d = between(0.42, 0.7);
                M.block(
                  F,
                  k > 0 ? edge - between(-0.02, 0.05) : edge - d,
                  k > 0 ? edge + d : edge + between(-0.02, 0.05),
                  p.top - between(0.16, 0.24),
                  p.top + 0.03,
                  o,
                  o + w - 0.014,
                  { bevel: 0.035, jig: 0.025 },
                );
                o += w;
              }
            }
        if (p.kind === 'stump')
          course(F, p.s0 - 0.03, p.s1 + 0.03, p.top - 0.2, p.top + 0.035, o1 - 0.42, o1 + 0.06, {
            bevel: 0.035,
            jig: 0.022,
          });
      }
    }
  yield;
  paving(
    K,
    side[0],
    -E(K - 1, 3) + 0.35,
    E(K - 1, 1) - 0.35,
    -E(K - 1, 2) + 0.35,
    E(K - 1, 0) - 0.35,
    Y[K] + 0.004,
  );
  // the flanks and the top of each buttress; its front is laid by hand with the bays
  for (const b of bays)
    if (b.butt) {
      const F = side[b.q],
        { s0, s1, o, foot, y1 } = b.butt;
      for (const [s, k] of [
        [s0, -1],
        [s1, 1],
      ]) {
        const G = new Frame(
          [F.x(s, 0), F.z(s, 0)],
          F.O,
          F.S.map(v => v * k),
        );
        M.to(b.j, `brick.${b.j}`).sheet(G, 5, 10, (u, v) => [
          mix(b.o - 0.1, o - 0.02, u),
          mix(foot - 0.2, y1 - 0.05, v),
          -0.02 - noise3(u * 2, v * 6, s) * 0.05,
        ]);
        M.to(b.j, 'trim');
        course(
          F.endOn,
          b.o,
          o - 0.3,
          y1 - 0.24,
          y1 + 0.03,
          k < 0 ? s0 - 0.05 : s1 - 0.36,
          k < 0 ? s0 + 0.36 : s1 + 0.05,
          { bevel: 0.03 },
        );
      }
      paving(b.j, F, s0 + 0.2, s1 - 0.2, b.o - 0.1, o - 0.3, y1);
    }
  // projecting balconies on stone corbels
  for (const b of plan.slabs) {
    const F = sideOf(b.q);
    M.to(b.l, 'stone').block(F, b.s0, b.s1, b.y - 0.3, b.y, b.o0 - 0.2, b.o1 - 0.1, { bevel: 0.03 });
    M.to(b.l, 'trim');
    course(F, b.s0 - 0.04, b.s1 + 0.04, b.y - 0.22, b.y + 0.035, b.o1 - 0.45, b.o1 + 0.05, {
      bevel: 0.03,
      jig: 0.018,
    });
    for (const e of [b.s0, b.s1])
      M.block(F, e - 0.22, e + 0.05, b.y - 0.24, b.y + 0.03, b.o0, b.o1 - 0.44, { bevel: 0.03 });
    const wall = b.o0,
      m = Math.round((b.s1 - b.s0) / 1.3);
    for (let i = 0; i <= m; i++) {
      const s = mix(b.s0 + 0.25, b.s1 - 0.25, i / m),
        d = b.o1 - wall;
      for (let k = 0; k < 3; k++)
        M.to(b.l, k === 1 ? 'trim' : 'stone').block(
          F,
          s - 0.15,
          s + 0.15,
          b.y - 0.56 - k * 0.27,
          b.y - 0.3 - k * 0.27,
          wall - 0.15,
          wall + d * (0.86 - k * 0.27),
          { bevel: 0.05, jig: 0.015 },
        );
    }
  }
  // kerbs, and the walls that close each corner: a window on the view, and a little roof of tiles along the top
  for (const k of plan.kerbs)
    if (k.s1 - k.s0 > 0.4) {
      M.to(level(k.y), 'trim');
      course(sideOf(k.q), k.s0, k.s1, k.y, k.y + 0.24, k.o - 0.3, k.o + 0.02, {
        min: 0.6,
        max: 1.2,
        bevel: 0.04,
        jig: 0.015,
      });
    }
  for (const w of plan.stops) {
    const F = sideOf(w.q),
      l = level(w.y),
      a = w.s0,
      z = w.s1,
      o0 = w.o - 0.36,
      o1 = w.o - 0.02,
      m = (a + z) / 2,
      r = 0.52,
      h = w.h,
      cy = w.y + 1.5,
      N = 28;
    M.to(l, LIME);
    for (const [o, k] of [
      [o1, 1],
      [o0, -1],
    ])
      M.sheet(
        F,
        N,
        5,
        (u, v) => {
          const t = (u - 0.5) * 2 * Math.PI,
            cs = Math.sin(t),
            cn = Math.cos(t),
            e = Math.max(Math.abs(cs) / ((z - a) / 2), cn > 0 ? cn / (w.y + h - cy) : -cn / (cy - w.y + 0.1)),
            R1 = 1 / e,
            q = mix(r, R1, v);
          return [
            m + cs * q,
            cy + cn * q,
            o + (noise3(m + cs * q, cy + cn * q, o) - 0.5) * 0.04,
            0.25 + smooth(0.8, 0, q - r) * 0.3,
          ];
        },
        { face: -k },
      );
    M.sheet(
      F,
      N,
      1,
      (u, v) => {
        const t = u * 2 * Math.PI;
        return [m + Math.sin(t) * r, cy + Math.cos(t) * r, mix(o0, o1, v), 0.1];
      },
      { face: -1 },
    );
    for (const s of [a, z])
      M.to(l, 'trim').block(F, s - 0.05, s + 0.05 + 0.02, w.y, w.y + h, o0 - 0.03, o1 + 0.03, {
        bevel: 0.02,
      });
    M.to(l, 'paint').rod(
      F,
      Array.from({ length: 29 }, (_, i) => {
        const t = (i / 28) * 2 * Math.PI;
        return [m + Math.sin(t) * r, cy + Math.cos(t) * r, o1 + 0.02, 0.055];
      }),
      6,
      RED,
    );
    for (const k of [-0.2, 0.2]) {
      const v = Math.sqrt(r * r - k * k);
      M.slab(F, m + k - 0.02, m + k + 0.02, cy - v, cy + v, w.o - 0.2, w.o - 0.16, WOOD);
      M.slab(F, m - v, m + v, cy + k - 0.02, cy + k + 0.02, w.o - 0.2, w.o - 0.16, WOOD);
    }
    for (const t of [0, Math.PI])
      eave(l, F.turn(m, w.o - 0.19, t), 0, {
        s0: a - m - 0.15,
        s1: z - m + 0.15,
        y: w.y + h + 0.3,
        reach: 0.5,
        drop: 0.24,
        neat: true,
      });
  }
  yield;

  // ---------- things the way uses: beams to swing on, and fallen lintels to slide under
  for (const h of holds)
    if (h.type === 'bar') {
      const F = side[h.q],
        s = F.S[0] * h.p.x + F.S[1] * h.p.z,
        o = F.O[0] * h.p.x + F.O[1] * h.p.z,
        a = o - h.len / 2 - 0.3,
        b = o + h.len / 2,
        y = h.p.y,
        l = level(y);
      M.to(l, 'paint').rod(
        F,
        [
          [s, y, a, 0.04],
          [s, y, b, 0.036],
        ],
        10,
        WOOD,
      );
      M.rod(
        F,
        [
          [s, y, o - 0.36, 0.043],
          [s, y, o + 0.36, 0.043],
        ],
        10,
        IVORY,
      );
      M.turned(
        F,
        s,
        y - 0.055,
        b,
        [
          [0, 0],
          [0.055, 0.01],
          [0.055, 0.1],
          [0, 0.11],
        ],
        8,
        GILT,
      );
      M.to(l, 'trim').block(F, s - 0.2, s + 0.2, y - 0.2, y + 0.2, a - 0.1, a + 0.38, { bevel: 0.03 });
      M.to(l, 'paint').beam(F, [s, y + 1.7, a + 0.2], [s, y + 0.03, b - 0.35], 0.025, 0.025, BLACK);
      M.slab(F, s - 0.05, s + 0.05, y + 1.62, y + 1.78, a + 0.1, a + 0.36, BLACK);
    }
  const lintel = (part, F, s0, s1, o0, o1, y) => {
    // the opening is 1.1 m high; everything above it can be climbed over
    M.to(part, 'paint').block(F, s0 + 0.06, s1 - 0.06, y + 1.12, y + 1.4, o0 - 0.1, o1 + 0.32, {
      col: DARK,
      bevel: 0.03,
      jig: 0.02,
    });
    for (const s of [s0 + 0.25, s1 - 0.25])
      M.block(F, s - 0.09, s + 0.09, y + 1.14, y + 1.34, o1 + 0.3, o1 + 0.36, { col: GILT });
    for (let r = 0, yy = y + 1.41; r < 4; r++, yy += 0.297)
      for (const [a, b] of [
        [s0, (s0 + s1) / 2],
        [(s0 + s1) / 2, s1],
      ])
        for (let o = o0 - (r % 2) * 0.2; o < o1 - 0.05; ) {
          const w = between(0.34, 0.66),
            z = Math.min(o1, o + w);
          if (z > o0 && !(r === 3 && chance(0.12)))
            M.to(part, chance(0.6) ? 'trim' : 'rock').block(
              F,
              a + between(-0.03, 0.05),
              b - 0.01 + between(-0.05, 0.03),
              yy + 0.008,
              yy + 0.289,
              Math.max(o0, o) + 0.006,
              z - 0.006,
              { bevel: 0.035, jig: 0.022 },
            );
          o += w;
        }
    for (const [a, b] of [
      [o0, o0 + 0.32],
      [o1 - 0.4, o1],
    ])
      for (let k = 0, yy = y - 0.03; k < 3; k++, yy += 0.385)
        M.to(part, 'trim').block(
          F,
          s0 + 0.1 + between(-0.05, 0.05),
          s1 - 0.1 + between(-0.05, 0.05),
          yy,
          yy + 0.375,
          a + between(-0.02, 0.02),
          b + between(-0.03, 0.03),
          { bevel: 0.045, jig: 0.03 },
        );
    rubble(part, F, s0 - 0.7, s0 - 0.2, o0 + 0.1, o0 + 0.35, y, 2);
    rubble(part, F, s1 + 0.2, s1 + 0.8, o0 + 0.1, o0 + 0.4, y, 3);
  };
  for (const b of plan.beams)
    if (b.along === 's') lintel(level(b.y), sideOf(b.q), b.s0, b.s1, b.o0, b.o1, b.y);
    else lintel('rock', side[0].endOn, b.o0, b.o1, b.s0, b.s1, b.y);

  // ---------- the causeway: islands of rock with old paving, and the gate that frames the first view of the tower
  const F0 = side[0],
    stack = (b, k) => {
      // a standing stone, wider than the floor it carries
      const cs = (b.s0 + b.s1) / 2,
        co = (b.o0 + b.o1) / 2,
        hs = (b.s1 - b.s0) / 2,
        ho = (b.o1 - b.o0) / 2,
        NA = 84,
        NY = 46,
        low = -44;
      const at = (a, y) => {
        const c = Math.cos(a),
          d = Math.sin(a),
          r0 = 1 / ((Math.abs(c) / hs) ** 7 + (Math.abs(d) / ho) ** 7) ** (1 / 7),
          x = cs + c * r0,
          z = co + d * r0,
          down = b.y - y,
          wob = noise3(c * 2.4 + k * 9, y * 0.05, d * 2.4),
          st = noise3(3, y * 1.25, 9) * 0.5 + noise3(x * 0.5, y * 2.4, z * 0.5) * 0.5;
        return (
          r0 * (1 + 0.05 * smooth(0, 1, down)) +
          (0.1 + noise3(c * 5 + k, 4, d * 5) * 0.5) * smooth(0, 1.2, down) +
          smooth(0, 5, down) *
            (relief(x + k * 13, y, z) * 0.13 * Math.min(hs, ho) - Math.min(hs, ho) * 0.12) -
          st * 0.42 * smooth(0, 1.2, down) +
          Math.max(0, down - 13) * (0.1 + 0.1 * wob)
        );
      };
      M.to('rock', 'rock').sheet(F0, NA, NY + 5, (_, __, i, j) => {
        const a = (i / NA) * Math.PI * 2;
        if (j < 5) {
          const t = j / 5;
          const r = at(a, b.y) * t;
          return [
            cs + Math.cos(a) * r,
            b.y -
              0.02 +
              (noise3((cs + Math.cos(a) * r) * 0.7, 5, (co + Math.sin(a) * r) * 0.7) - 0.5) *
                0.07 *
                (1 - t * 0.5),
            co + Math.sin(a) * r,
          ];
        }
        const y = mix(b.y, low, ((j - 5) / NY) ** 1.5) - (j > 5 ? 0.16 : 0.02),
          r = at(a, y);
        return [cs + Math.cos(a) * r, y, co + Math.sin(a) * r];
      });
    };
  plan.islands.forEach((b, k) => {
    stack(b.kind === 'court' ? { ...b, o0: b.o0 - 2.5 } : b, k);
    if (b.kind !== 'pillar') {
      const m = b.kind === 'landing' ? 1.9 : 0.55;
      paving(
        'rock',
        F0,
        b.s0 + m,
        b.s1 - m,
        b.o0 + (b.kind === 'court' ? 0 : 0.2),
        b.o1 - (b.kind === 'landing' ? 2.2 : 0.3),
        b.y + 0.035,
        0.05,
      );
    }
    if (b.kind === 'causeway')
      for (const o of [b.s0 + 0.12, b.s1 - 0.5])
        course(M.to('rock', 'trim') && F0.endOn, b.o0 + 0.1, b.o1 - 0.1, b.y - 0.1, b.y + 0.3, o, o + 0.38, {
          min: 0.6,
          max: 1.1,
          miss: 0.25,
          bevel: 0.05,
          jig: 0.03,
        });
  });
  const pillar = (part, F, s, y, o, h, r, { base = true, cap = true } = {}) => {
    if (base)
      M.to(part, 'trim').turned(
        F,
        s,
        y - 0.02,
        o,
        [
          [r * 1.75, 0],
          [r * 1.75, 0.12],
          [r * 1.5, 0.15],
          [r * 1.5, 0.24],
          [r * 1.2, 0.3],
          [r, 0.32],
        ],
        14,
      );
    M.to(part, 'paint').turned(
      F,
      s,
      y + 0.28,
      o,
      [
        [r * 1.04, 0],
        [r, h * 0.3],
        [r * 0.9, h - 0.28],
      ],
      14,
      VERMILION,
    );
    for (const v of [0.12, h - 0.62])
      M.turned(
        F,
        s,
        y + 0.28 + v,
        o,
        [
          [r * 1.04, 0],
          [r * 1.09, 0.02],
          [r * 1.09, 0.1],
          [r * 1.02, 0.12],
        ],
        14,
        GILT,
      );
    if (cap) {
      M.block(F, s - r * 1.5, s + r * 1.5, y + h - 0.02, y + h + 0.14, o - r * 1.5, o + r * 1.5, {
        col: GILT,
      });
      M.block(F, s - r * 2.6, s + r * 2.6, y + h + 0.14, y + h + 0.3, o - r * 1.1, o + r * 1.1, { col: RED });
    }
  };
  {
    const g = plan.gate,
      F = side[0],
      y = g.y;
    for (const k of [-1, 1]) {
      pillar('rock', F, g.s + k * g.half, y, g.o, 4.3, 0.21);
      M.to('rock', 'trim').block(
        F,
        g.s + k * g.half - 0.34,
        g.s + k * g.half + 0.34,
        y - 0.05,
        y + 0.42,
        g.o - 0.55,
        g.o + 0.55,
        { bevel: 0.05 },
      );
    }
    M.to('rock', 'paint').block(
      F,
      g.s - g.half - 0.9,
      g.s + g.half + 0.9,
      y + 4.55,
      y + 4.82,
      g.o - 0.13,
      g.o + 0.13,
      { col: RED },
    );
    M.block(F, g.s - g.half - 0.3, g.s + g.half + 0.3, y + 3.72, y + 3.94, g.o - 0.1, g.o + 0.1, {
      col: RED,
    });
    M.block(F, g.s - 0.6, g.s + 0.6, y + 3.9, y + 4.58, g.o - 0.07, g.o + 0.16, { col: DARK });
    M.block(F, g.s - 0.48, g.s + 0.48, y + 4.0, y + 4.48, g.o + 0.15, g.o + 0.19, { col: GILT });
    for (let x = -2.4; x <= 2.41; x += 0.8)
      M.block(F, g.s + x - 0.09, g.s + x + 0.09, y + 4.82, y + 5.1, g.o - 0.32, g.o + 0.32, {
        col: x % 1.6 ? CREAM : GILT,
      });
    for (const a of [0, Math.PI])
      eave('rock', F.turn(g.s, g.o, a), 0, {
        s0: -g.half - 0.5,
        s1: g.half + 0.5,
        y: y + 5.72,
        reach: 1.15,
        drop: 0.62,
        neat: true,
        hip0: true,
        hip1: true,
        lift: 0.5,
      });
    M.to('rock', 'trim');
    course(F, g.s - g.half - 0.5, g.s + g.half + 0.5, y + 5.68, y + 5.92, g.o - 0.12, g.o + 0.12, {
      min: 0.6,
      max: 0.9,
    });
  }

  // ---------- covered walks past each climb, with prayer wheels along the wall
  for (const g of plan.galleries) {
    const F = side[g.q],
      l = g.j;
    if (g.roof) {
      for (const s of g.at) {
        pillar(l, F, s, g.y, g.o1 - 0.42, 2.72, 0.15);
        M.to(l, 'paint').beam(F, [s, g.y + 3.12, g.o1 - 0.42], [s, g.y + 3.5, g.o0 - 0.05], 0.13, 0.16, DARK);
      }
      M.to(l, 'paint').block(F, g.s0, g.s1, g.y + 3.0, g.y + 3.2, g.o1 - 0.53, g.o1 - 0.31, { col: RED });
      eave(l, F, g.o0, {
        s0: g.s0 - 0.4,
        s1: g.s1 + 0.2,
        y: g.y + 4.05,
        reach: g.o1 - g.o0 + 0.55,
        drop: 1.0,
        neat: true,
      });
      for (const s of g.at.slice(1)) lampion(l, F, s - 1.2, g.y + 2.92, g.o1 - 0.42);
    }
    if (!g.wheels) continue;
    const [from, to] = g.wheels,
      m = Math.floor((to - from) / 0.62),
      P = M.to(l, 'paint');
    P.block(F, from - 0.3, to + 0.1, g.y + 0.36, g.y + 0.5, g.o0 - 0.05, g.o0 + 0.5, { col: DARK });
    P.block(F, from - 0.3, to + 0.1, g.y + 1.42, g.y + 1.56, g.o0 - 0.05, g.o0 + 0.55, { col: RED });
    for (let i = 0; i <= m; i++) {
      const s = from + i * 0.62;
      if (i) P.slab(F, s - 0.36, s - 0.28, g.y, g.y + 1.45, g.o0 + 0.36, g.o0 + 0.46, DARK);
      if (i < m && !chance(0.08)) {
        M.to(l, 'paint').turned(
          F,
          s,
          g.y + 0.52,
          g.o0 + 0.26,
          [
            [0.05, 0],
            [0.19, 0.02],
            [0.2, 0.06],
            [0.2, 0.78],
            [0.19, 0.82],
            [0.05, 0.84],
          ],
          12,
          i % 3 ? VERMILION : rgb(0xb06a2a),
        );
        M.to(l, 'gold');
        for (const v of [0.1, 0.42, 0.7])
          M.turned(
            F,
            s,
            g.y + 0.52 + v,
            g.o0 + 0.26,
            [
              [0.2, 0],
              [0.213, 0.02],
              [0.2, 0.06],
            ],
            10,
          );
        M.to(l, 'paint');
      }
    }
  }

  // ---------- watch turrets hung on corners the way does not turn, for the outline from afar
  const pagoda = (part, G, half, y, reach, drop, o = {}) => {
    for (let i = 0; i < 4; i++)
      eave(part, G.turn(0, 0, (i * Math.PI) / 2), half, {
        s0: -half,
        s1: half,
        y,
        reach,
        drop,
        neat: true,
        hip0: true,
        hip1: true,
        lift: 0.4,
        bells: false,
        ...o,
      });
  };
  const finial = (part, G, y, k = 1) =>
    M.to(part, 'gold').turned(
      G,
      0,
      y,
      0,
      [
        [0.34, 0],
        [0.36, 0.1],
        [0.16, 0.24],
        [0.3, 0.5],
        [0.34, 0.66],
        [0.2, 0.86],
        [0.09, 1.0],
        [0.15, 1.16],
        [0.06, 1.34],
        [0.1, 1.44],
        [0.025, 2.35],
        [0, 2.4],
      ].map(([r, h]) => [r * k, h * k]),
      14,
    );
  for (const j of [2, 3, 4, 5].filter(() => chance(0.62)).slice(0, 3)) {
    const q = j + 1,
      F = sideOf(q),
      h = between(1.15, 1.45) - j * 0.06,
      y = Y[j] + between(3.6, 4.6),
      s = E(j, q + 1) + 0.25,
      o = E(j, q) + 0.25,
      G = F.turn(s, o, 0),
      tall = 3.1;
    for (let k = 0; k < 5; k++)
      M.to(j, k % 2 ? 'trim' : 'stone').block(
        G,
        -h + k * 0.02 - 0.12,
        h * (1 - k * 0.2) + 0.12,
        y - 0.32 - k * 0.36,
        y - k * 0.36,
        -h,
        h * (1 - k * 0.2) + 0.12,
        { bevel: 0.05, jig: 0.02 },
      );
    for (let i = 0; i < 4; i++) {
      const H = G.turn(0, 0, (i * Math.PI) / 2);
      M.to(j, LIME).sheet(H, 5, 6, (u, v) => [
        mix(-h, h, u),
        mix(y, y + tall, v),
        h - noise3(u * 3 + i, v * 3, j) * 0.04,
        0.15 + 0.5 * smooth(0.25, 0, v),
      ]);
      window(j, H, 0, y + 0.95, h, 0.8, 1.15, 0);
      for (const k of [-1, 1])
        M.to(j, 'paint').block(H, k * h - 0.1, k * h + 0.1, y, y + tall, h - 0.1, h + 0.08, { col: DARK });
    }
    pagoda(j, G, h, y + tall + 0.32, 0.95, 0.5);
    pagoda(j, G, 0.12, y + tall + 1.75, h + 0.12, 1.45, { lift: 0.2 });
    finial(j, G, y + tall + 1.7, 0.55);
  }

  // ---------- chapels propped out over the drop on timbers, on faces the way never climbs
  const hall = (part, G, a, b, y, tall) => {
    // a x b half sizes, walls, windows and a hipped roof
    for (let i = 0; i < 4; i++) {
      const H = G.turn(0, 0, (i * Math.PI) / 2),
        w = i % 2 ? b : a,
        d = i % 2 ? a : b;
      if (i === 2) continue;
      M.to(part, LIME).sheet(H, Math.max(3, Math.round(w * 2.4)), 6, (u, v) => [
        mix(-w, w, u),
        mix(y, y + tall, v),
        d - noise3(u * w * 1.3 + i, v * 3, 4) * 0.05,
        0.12 + 0.6 * smooth(0.3, 0, v),
      ]);
      for (const k of [-1, 1])
        M.to(part, 'paint').block(H, k * w - 0.11, k * w + 0.11, y - 0.1, y + tall, d - 0.11, d + 0.09, {
          col: DARK,
        });
      for (const [h, t, c] of [
        [0, 0.2, DARK],
        [tall - 0.75, 0.62, RED],
        [tall - 0.13, 0.13, GILT],
      ])
        M.block(H, -w - 0.05, w + 0.05, y + h, y + h + t, d - 0.1, d + 0.1 + (h ? 0.02 : 0.05), { col: c });
      const m = Math.max(1, Math.round((w * 2) / 1.7));
      for (let k = 0; k < m; k++)
        window(part, H, mix(-w, w, (k + 0.5) / m), y + 0.85, d + 0.02, 0.85, Math.min(1.5, tall - 2.3), 0);
    }
    for (let i = 0; i < 4; i++) {
      const w = i % 2 ? b : a,
        d = i % 2 ? a : b,
        ia = Math.max(0.1, a - b),
        H = G.turn(0, 0, (i * Math.PI) / 2);
      eave(part, H, d, {
        s0: -w,
        s1: w,
        y: y + tall + 0.42,
        reach: 1.25,
        drop: 0.62,
        neat: true,
        hip0: true,
        hip1: true,
        lift: 0.5,
        bells: i < 2,
      });
      const s = i % 2 ? 0.1 : ia;
      eave(part, H, i % 2 ? ia : 0.1, {
        s0: -s,
        s1: s,
        y: y + tall + 0.42 + b * 0.95,
        reach: b - 0.02,
        drop: b * 0.95,
        neat: true,
        hip0: true,
        hip1: true,
        lift: 0.02,
        bells: false,
      });
    }
    M.to(part, 'paint').rod(
      G,
      [
        [-a + b - 0.35, y + tall + 0.62 + b * 0.95, 0, 0.1],
        [-a + b, y + tall + 0.5 + b * 0.95, 0, 0.13],
        [a - b, y + tall + 0.5 + b * 0.95, 0, 0.13],
        [a - b + 0.35, y + tall + 0.62 + b * 0.95, 0, 0.1],
      ],
      7,
      DARK,
    );
  };
  for (const j of [1, 2, 3, 4].filter(() => chance(0.6)).slice(0, 2)) {
    const q = j + (j === 1 ? 1 : pick([1, 2])),
      F = sideOf(q),
      lo = -E(j, q + 3),
      hi = E(j, q + 1),
      a = between(2.2, 3.1),
      b = between(1.35, 1.7),
      y = Y[j] + between(2.4, 3.2),
      s = mix(lo + a + 2, hi - a - 2, between(0.25, 0.75)),
      o = E(j, q) + b - 0.35,
      G = F.turn(s, o, 0),
      tall = between(3.0, 3.5);
    if (hi - lo < a * 2 + 5) continue;
    hall(j, G, a, b, y, tall);
    M.to(j, 'paint').block(G, -a - 0.25, a + 0.25, y - 0.22, y, -b, b + 0.3, { col: DARK });
    for (let x = -a + 0.2; x <= a; x += (a * 2 - 0.4) / 4) {
      M.to(j, 'paint').block(G, x - 0.11, x + 0.11, y - 0.46, y - 0.22, -b - 0.4, b + 0.45, { col: RED });
      M.beam(G, [x, y - 2.7, -b + 0.2], [x, y - 0.42, b - 0.1], 0.17, 0.2, DARK);
    }
  }

  // ---------- whitewashed stupas, where pilgrims stopped
  const stupa = (part, G, y, k) => {
    M.to(part, LIME);
    for (const [w, h0, h1] of [
      [1, -0.2, 0.28],
      [0.86, 0.28, 0.5],
      [0.72, 0.5, 0.7],
    ])
      M.block(G, -w * k, w * k, y + h0 * k, y + h1 * k, -w * k, w * k, {
        bevel: 0.03,
        jig: 0.015,
        wear: 0.25,
      });
    M.turned(
      G,
      0,
      y + 0.7 * k,
      0,
      [
        [0.5, 0],
        [0.62, 0.12],
        [0.68, 0.36],
        [0.6, 0.62],
        [0.36, 0.8],
        [0, 0.86],
      ].map(([r, h]) => [r * k, h * k]),
      20,
      [0.1],
    );
    M.block(G, -0.22 * k, 0.22 * k, y + 1.5 * k, y + 1.78 * k, -0.22 * k, 0.22 * k, { wear: 0.1 });
    M.to(part, 'paint').turned(
      G,
      0,
      y + 1.78 * k,
      0,
      Array.from({ length: 15 }, (_, i) => [(0.2 - i * 0.0105) * k * (i % 2 ? 1 : 0.8), i * 0.062 * k]),
      10,
      RED,
    );
    M.to(part, 'gold').turned(
      G,
      0,
      y + 2.65 * k,
      0,
      [
        [0.03, 0],
        [0.16, 0.05],
        [0.16, 0.08],
        [0.05, 0.1],
        [0.07, 0.2],
        [0.02, 0.38],
        [0, 0.4],
      ].map(([r, h]) => [r * k, h * k]),
      10,
    );
  };
  for (const { s, o, k } of plan.stupas) stupa('rock', side[0].turn(s, o, between(-0.2, 0.2)), 0, k);

  // ---------- the shrine at the summit
  const sh = plan.summit,
    SH = new Frame([sh.x, sh.z], side[0].S, side[0].O),
    TOP = 'top';
  {
    const h = sh.half;
    for (const a of [-1, 1]) for (const b of [-1, 1]) pillar(TOP, SH, a * h, sh.y, b * h, 3.4, 0.2);
    const four = [0, 1, 2, 3].map(i => SH.turn(0, 0, (i * Math.PI) / 2));
    for (const F of four) {
      M.to(TOP, 'paint').block(F, -h - 0.35, h + 0.35, sh.y + 3.62, sh.y + 3.9, h - 0.12, h + 0.12, {
        col: RED,
      });
      M.block(F, -h - 0.2, h + 0.2, sh.y + 3.9, sh.y + 4.0, h - 0.18, h + 0.18, { col: GILT });
      for (let s = -h; s <= h + 0.01; s += h / 3)
        M.block(F, s - 0.1, s + 0.1, sh.y + 4.0, sh.y + 4.24, h - 0.2, h + 0.42, { col: CREAM });
    }
    M.to(TOP, 'paint').slab(SH, -h, h, sh.y + 4.18, sh.y + 4.24, -h, h, DARK);
    for (const F of four) {
      eave(TOP, F, h * 0.62, {
        s0: -h * 0.62,
        s1: h * 0.62,
        y: sh.y + 5.35,
        reach: h * 0.38 + 1.75,
        drop: 1.15,
        neat: true,
        hip0: true,
        hip1: true,
        lift: 0.75,
      });
      const w = h * 0.56;
      M.to(TOP, 'paint').block(F, -w, w, sh.y + 5.2, sh.y + 6.15, w - 0.2, w, { col: VERMILION });
      for (let i = -2; i <= 2; i++)
        M.block(F, i * w * 0.4 - 0.05, i * w * 0.4 + 0.05, sh.y + 5.35, sh.y + 6.05, w, w + 0.05, {
          col: GILT,
        });
      eave(TOP, F, 0.16, {
        s0: -0.16,
        s1: 0.16,
        y: sh.y + 8.35,
        reach: w + 1.05,
        drop: 2.05,
        neat: true,
        hip0: true,
        hip1: true,
        lift: 0.6,
      });
    }
    finial(TOP, SH, sh.y + 8.2);
  }
  const bell = kit.hangBell(sh.x, sh.y + 4.15, sh.z);
  yield* M.build(mats, (m, part, mat) => {
    m.userData = { part, mat };
    shade(m);
  });

  yield* kit.layWalls();
  const coinMeshes = kit.hangCoins(coins);
  for (const c of checkpoints) if (c.lamp) kit.lantern(c, c.lamp.x, c.lamp.y, c.lamp.z);

  // ---------- pines where wind would leave soil: on the landing, the forecourt, the crag, and terraces nobody roofed
  const P = (q, s, y, o, size, grove) => {
    const p = at(q, s, y, o),
      away = at(q, 0, 0, 1);
    kit.pine(p.x, y, p.z, size, Math.atan2(away.z, away.x) + between(-0.9, 0.9), grove);
  };
  const isle = plan.islands.find(b => b.kind === 'landing'),
    court = plan.islands[0],
    pil = plan.islands.find(b => b.kind === 'pillar');
  P(0, isle.s0 + 1.1, isle.y, isle.o0 + 2.4, 1.5, 'a');
  P(0, isle.s1 - 1.2, isle.y, isle.o1 - 3.2, 1.8, 'a');
  P(0, plan.bays[0].s1 + 1.6, 0, court.o1 - 1.4, 1.55, 'a');
  P(0, pil.s0 + 0.5, pil.y, pil.o1 - 0.7, 0.9, 'a');
  for (const [f, dy, size] of [
    [1.62, 1.6, 1.5],
    [2.3, 1.9, 2.0],
    [2.62, 1.4, 1.3],
    [3.28, 1.8, 1.9],
  ]) {
    // find the crag's shoulder and stand a tree on it
    let best = null;
    for (let a = 0; a < Math.PI * 2; a += 0.02) {
      const [, g] = outline(Math.cos(a), Math.sin(a), 0);
      if (!best || Math.abs(g - f) < Math.abs(best[1] - f)) best = [a, g];
    }
    const a = best[0];
    let y = rockTop(f) - dy,
      r = crag(a, y)[0];
    const wall = outline(Math.cos(a), Math.sin(a), y)[0];
    if (r < wall + 0.5) continue;
    r = mix(wall, r, 0.6);
    while (y < Y[3] && crag(a, y)[0] > r) y += 0.1;
    kit.pine(Math.cos(a) * r, y - 0.15, Math.sin(a) * r, size, a + between(-0.4, 0.4), 'b');
  }
  for (const g of plan.galleries)
    if (!g.roof) P(g.q, g.s1 - 1.2, g.y, g.o1 - 0.7, between(0.95, 1.3), 'j' + (g.j >> 1));
  P(((K - 1) % 4) + 2, between(-3, 3), plan.summit.y, E(K - 1, ((K - 1) % 4) + 2) - 0.8, 0.95, 'top');
  kit.growPines();
  yield;
  const lawn = (q, s0, s1, o0, o1, y, grass) => ({ ...footprint(q, s0, s1, o0, o1), y1: y + 0.02, grass });
  kit.growGrass(
    plan.islands.map(b => lawn(0, b.s0, b.s1, b.o0, b.o1, b.y, b.kind === 'landing' ? 0.55 : 0.9)),
  );
  yield;
  for (const part of [
    [1, 2],
    [3, 4],
    [5, 6, 7],
  ]) {
    const areas = [];
    for (const l of part)
      for (let q = 0; q < 4; q++)
        for (const p of ring[l][q])
          if (E(l - 1, q) - E(l, q) > 1)
            areas.push(lawn(q, p.s0, p.s1, E(l, q), E(l - 1, q), p.top, p.kind === 'breach' ? 1.3 : 0.7));
    kit.growGrass(areas);
  }
  yield;

  // ---------- strings of flags from the finial down to the terraces and out to the landing
  const tip = V(plan.summit.x, plan.summit.y + 9.4, plan.summit.z);
  kit.string(tip, at(0, isle.s1 - 0.6, isle.y + 3.4, isle.o1 - 0.6), 11, 120);
  kit.string(tip, at(0, isle.s0 + 0.6, isle.y + 3.4, isle.o1 - 0.6), 13, 120);
  for (const l of [2, 4, 5])
    for (const q of [l, l + 1]) {
      const y = Y[l] + 2.8,
        a = at(q, -E(l - 1, q + 3), y, E(l - 1, q)),
        b = at(q, E(l - 1, q + 1), y - 1, E(l - 1, q));
      if (chance(0.6)) kit.string(a.lerp(tip, 0.02), b, 1.8, 26);
    }
  kit.hangCloth();
  for (const s of [isle.s0 + 0.6, isle.s1 - 0.6]) {
    const p = at(0, s, isle.y + 1.7, isle.o1 - 0.6);
    kit.cyl(0.05, 3.5, kit.wood, p);
  }
  yield;
  yield* kit.spires(0, 0, (a, d) => [0, Math.sin(a) > -0.35 ? -Math.sin(a) * d - d * 0.8 : 0], {
    tall: 0.68,
    each: 11,
  });
  return { bell, coinMeshes };
}
