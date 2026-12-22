// The temple tower: a new one for every seed. This file decides where everything is; temple.js builds what you see.
// Nothing that places stone may use Math.random, trigonometry or **, whose results differ between browsers.
//
// The tower is seven storeys of masonry, each set back from the one below, so every storey stands behind a terrace. You arrive on a
// terrace, follow it round one side of the tower, turn the corner, and climb the next storey there: a spiral that uses all four faces.
import { rng } from './noise.js';
import { COURSE as C } from './brickwall.js';
import { BODY, chestFor } from './reach.js';
import {
  addBox,
  addHold,
  layFace,
  addLedges,
  holds,
  KINDS,
  isRecess,
  checkpoints,
  coins,
  tips,
} from './world.js';
import { V, clamp, chances } from './maths.js';

// Bump this whenever a change here, in brickwall.js or in noise.js moves a tower, so that old runs and best times are not mixed with new ones.
export const GENERATION = 1;

const STOREYS = 7;
const snap = v => Math.round(v / C) * C;

// ---------- seeds: two plain words, easy to read out to a friend. Anything typed in works too.
const FIRST =
  'amber ancient autumn brass bright broken burning calm carved cinder clear cloudy copper crimson dawn dusty early ember fallen far gilded golden green hidden high hollow honey iron ivory jade last leaning little lonely long lost misty mossy old open painted pale quiet red restless rising rough ruddy rusty salt sandy silent silver sleeping steep still stone sunlit tall thin twisted warm weathered white wild windy winter'.split(
    ' ',
  );
const SECOND =
  'arch banner bell bough bridge brook candle cedar cliff cloud court crane crow door dove dragon drum eagle falcon feather fern finch flame flute fox gate goat gong hawk heron hill kite ladder lamp lantern lark leopard lotus magpie monk moon moth mountain needle orchid owl peak pillar pine plum rain raven ridge river robin rook root shrine sky sparrow stair star step stork sun swallow swift thistle thread tiger tower wind wren'.split(
    ' ',
  );
const withoutAccents = s =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC');
export const clean = s =>
  withoutAccents(String(s ?? ''))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .slice(0, 32)
    .replace(/^-+|-+$/g, '');
export const freshSeed = (r = Math.random) =>
  `${FIRST[Math.floor(r() * FIRST.length)]}-${SECOND[Math.floor(r() * SECOND.length)]}`;
const shuffle = (a, R) => {
  for (let i = a.length - 1; i > 0; i--) {
    const k = Math.floor(R() * (i + 1));
    [a[i], a[k]] = [a[k], a[i]];
  }
  return a;
};
const number = s => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h ^ (h >>> 13);
};

// ---------- a line up a face, grown one move at a time
const { SHOULDER, HALF, ARM } = BODY;
// Rough drain per kind, for judging whether a line leaves enough strength.
const COST = { s: -0.1, e: 0.06, c: 0.17, p: 0.25, t: 0.31, k: 0.19, n: 0.15 };

// The same reach as in play, less the last few centimetres. Here x runs along the wall and z out of it; every hold is 5 cm proud.
const hold3 = h => h && V(h.x, h.y, 0.05),
  WALL = { right: V(1, 0, 0), N: V(0, 0, 1), plane: 0, slack: 0.08, spare: 0.05, give: 0.012 };
const reaches = (i, p, other, chest) => chestFor(i, hold3(p), hold3(other), V(...chest), WALL);

// Bricks of one face spoken for by its routes, in units across and courses up. A hold needs its brick, the one above it and, for the
// finicky kinds, a clear brick all round.
class Face {
  constructor(w, rows) {
    this.w = w;
    this.rows = rows;
    this.body = new Set();
    this.keep = new Set();
    this.route = [];
  }
  cells({ c, n, r, kind, crumble }, i) {
    const inset = isRecess(kind, i, crumble),
      body = [],
      keep = [],
      fine = 'ptkn'.includes(kind) ? 1 : 0;
    for (let a = c - fine; a < c + n + fine; a++)
      for (let q = r - fine; q <= r + 1; q++) {
        const own = a >= c && a < c + n && (q === r || (q === r + 1 && inset));
        (own ? body : keep).push(q * 100 + a);
      }
    return { body, keep };
  }
  fits(h) {
    if (h.c < 1 || h.c + h.n > this.w - 1 || h.r < 2 || h.r > this.rows - 2) return false;
    const { body, keep } = this.cells(h, this.route.length);
    return !body.some(q => this.body.has(q) || this.keep.has(q)) && !keep.some(q => this.body.has(q));
  }
  add(h) {
    const { body, keep } = this.cells(h, this.route.length);
    body.forEach(q => this.body.add(q));
    keep.forEach(q => this.keep.add(q));
    this.route.push(h);
  }
  fork() {
    const f = new Face(this.w, this.rows);
    f.body = new Set(this.body);
    f.keep = new Set(this.keep);
    f.route = [...this.route];
    return f;
  }
}

// Someone on the wall while the route is being invented: where the hands are, where that leaves the chest, how tired each arm is.
// Positions are metres from the face's start and foot; c and r count units and courses.
class Climber {
  constructor(R, face, x0, hard) {
    Object.assign(this, {
      R,
      face,
      hard,
      x: x0,
      moves: [],
      hand: [null, null],
      power: [1, 1],
      chest: [x0, SHOULDER, 0.45],
      next: R() < 0.5 ? 0 : 1,
      row: 0,
      tired: 0,
      loose: 0,
    });
  }
  kind() {
    const { hard: h, R } = this;
    if (this.tired > 8 - 2.5 * h || Math.min(...this.power) < 0.55) return 's';
    const w = {
      s: 0.34 - 0.26 * h,
      e: 0.5 - 0.2 * h,
      c: 0.06 + 0.16 * h,
      p: 0.17 * h,
      t: 0.13 * h,
      k: 0.13 * h,
      n: 0.13 * h,
    };
    let q = R() * (w.s + w.e + w.c + w.p + w.t + w.k + w.n);
    for (const k in w) if ((q -= w[k]) <= 0) return k;
    return 'e';
  }
  // Put hand i on a new hold near x = want, if the bricks are free and the body can get there.
  go(i, want, r, kind, flags = {}) {
    const n = KINDS[kind].units,
      h = { c: Math.round(want / C - n / 2), n, r, kind, hand: i, ...flags };
    return this.face.fits(h) && this.take(i, h) && (this.face.add(h), true);
  }
  // ... or on a hold the other hand is on, or has just left.
  follow(i, { c, n, r, kind, crumble }, at) {
    return !crumble && this.take(i, { c, n, r, kind, hand: i, at });
  }
  take(i, h) {
    // h.at: -1 or 1 for one end of a brick, to leave room for the other hand
    const { hand, power } = this,
      { c, n, r, kind } = h;
    const mid = (c + n / 2) * C,
      slack = 'pkn'.includes(kind) ? 0 : Math.max(0, (n * C) / 2 - 0.09),
      o = i ? HALF : -HALF,
      p = {
        x: h.at ? mid + h.at * slack * 0.8 : clamp(this.chest[0] + o, mid - slack, mid + slack),
        y: r * C,
        cost: COST[kind],
      },
      other = hand[1 - i];
    if (
      (other && (i ? 1 : -1) * (p.x - other.x) < 0.12) ||
      (other && (p.y < other.y - 0.35 || Math.abs(p.x - other.x) + 0.5 * Math.max(0, p.y - other.y) > 1.4))
    )
      return false; // hands do not cross, feel about below the chest, or stretch into a star
    if (
      !reaches(i, p, other, this.chest) ||
      (hand[i] && Math.abs(p.x - hand[i].x) < 0.05 && Math.abs(p.y - hand[i].y) < 0.2)
    )
      return false;
    const mine = kind === 's' ? Math.min(1, power[i] + 0.35) : Math.min(1, power[i] + 0.12) - p.cost * 0.9,
      theirs = kind === 's' ? 1 : power[1 - i] - (other ? Math.max(0, other.cost) * 0.9 : 0); // a deep ledge gives time to shake out
    if (Math.min(mine, theirs) < 0.35) return false;
    power[i] = mine;
    power[1 - i] = theirs;
    this.tired = kind === 's' ? 0 : this.tired + 1;
    hand[i] = p;
    const S = (this.chest = other
      ? [(p.x + other.x) / 2, Math.max(p.y, other.y) - 0.5, 0.44]
      : [p.x - o, p.y - 0.42, 0.44]);
    if (other) {
      const dx = other.x + o - S[0],
        dy = other.y - S[1],
        l = Math.sqrt(dx * dx + dy * dy + 0.15);
      if (l > ARM) {
        S[0] += (dx * (l - ARM)) / l;
        S[1] += (dy * (l - ARM)) / l;
      }
    }
    this.moves.push(h);
    this.row = r;
    this.next = 1 - i;
    return true;
  }
  try(n, f) {
    while (n--) if (f()) return true;
    return false;
  }
  up(goal, to, low, high) {
    const { R } = this,
      r0 = this.row,
      from = this.x;
    if (!this.moves.length) this.row = 3 + Math.floor(R() * 1.6); // the first hold is taken from the floor
    while (this.row < goal || !this.moves.length) {
      const left = goal - this.row,
        rise = !this.moves.length
          ? 2
          : left === 1
            ? 1
            : left === 3
              ? 1 + Math.floor(R() * 2)
              : R() < 0.78
                ? 2
                : 1,
        t = clamp((this.row - r0) / Math.max(1, goal - r0), 0, 1);
      this.x = clamp(this.x + clamp(from + (to - from) * t - this.x, -0.22, 0.22), low, high);
      const crumble = this.loose > 0 && left > rise,
        i = this.next;
      if (
        !this.try(14, () =>
          this.go(
            i,
            this.x + (i ? 1 : -1) * (0.24 + R() * 0.14) + (R() - 0.5) * 0.3,
            this.row + rise,
            crumble ? (R() < 0.6 ? 'e' : 'c') : this.kind(),
            { crumble },
          ),
        ) ||
        this.moves.length > 60
      )
        return false;
      if (crumble) this.loose--;
    }
    return true;
  }
  // Hand over hand: the leading hand reaches out, the other closes up behind it on a course just above or below. `climb` lets the line rise as it goes.
  across(stop, climb = true) {
    const { R, hand } = this,
      way = stop > this.x ? 1 : 0,
      sign = way ? 1 : -1;
    let k = 0;
    if (!hand[0] && !hand[1]) {
      if (
        !this.try(30, () => this.go(way, this.x + sign * (0.15 + R() * 0.2), 5 + Math.floor(R() * 2), 'e')) ||
        !this.try(30, () =>
          this.go(1 - way, hand[way].x - sign * (0.4 + R() * 0.3), 5 + Math.floor(R() * 3), 'e'),
        )
      )
        return false;
    } else if (!hand[way]) return false;
    else if (
      this.next !== way &&
      !this.try(20, () =>
        this.go(1 - way, hand[way].x - sign * (0.45 + R() * 0.2), this.row + 1 + Math.floor(R() * 2), 'e'),
      )
    )
      return false;
    const base = this.row,
      level = (r, k) =>
        climb
          ? base + Math.min(3, Math.floor(k / 3)) + Math.floor(R() * 4) - 1
          : clamp(r + Math.floor(R() * 4) - 1, 5, 7),
      lead = () => this.moves.findLast(m => m.hand === way);
    for (; sign * (stop - hand[way].x) > 0.35; k++) {
      const left = lead(),
        end = (left.c + left.n / 2) * C,
        rest = k % 3 === 2,
        crumble = this.loose > 0 && !rest,
        near = sign * (stop - hand[way].x) < 1.4,
        kind = () => (crumble || near ? 'e' : rest ? 's' : this.kind());
      if (
        !this.try(40, () => {
          const q = kind(),
            clear =
              ((left.n + KINDS[q].units) / 2) * C +
              ('ptkn'.includes(q) || 'ptkn'.includes(left.kind) ? C : 0);
          return this.go(way, end + sign * (clear + R() * 0.14), level(this.row, k), q, {
            crumble,
            at: 'se'.includes(q) ? sign : 0,
          });
        })
      )
        return false;
      if (crumble) this.loose--;
      // the other hand closes up: beside it on the same brick, onto a hold of its own, or onto the one just left
      const r = this.row,
        own = () =>
          this.try(12, () =>
            this.go(1 - way, hand[way].x - sign * (0.35 + R() * 0.25), level(r, k), near ? 'e' : this.kind()),
          ),
        share = () => lead().at && this.follow(1 - way, lead(), -sign);
      if (
        !(R() < 0.45
          ? own() || share()
          : R() < 0.5
            ? share() || own()
            : hand[way].x * sign - hand[1 - way].x * sign < 1.1 && this.follow(1 - way, left)) &&
        !share() &&
        !this.follow(1 - way, left)
      )
        return false;
    }
    this.x = (hand[0].x + hand[1].x) / 2;
    this.row = Math.max(...this.moves.slice(-2).map(m => m.r));
    return true;
  }
  // Two deep ledges, one above the other, with a jump between them.
  dyno(limit) {
    const { R, face } = this,
      i = this.next;
    if (
      !this.try(20, () =>
        this.go(i, this.x + (i ? 1 : -1) * 0.2 + (R() - 0.5) * 0.2, this.row + 1 + Math.floor(R() * 2), 's'),
      )
    )
      return false;
    const s = this.moves.at(-1),
      h = { c: s.c, n: s.n, r: s.r + 5, kind: 's', hand: 2, dyno: true };
    if (h.r > limit || !face.fits(h)) return false;
    face.add(h);
    this.moves.push(h);
    this.row = h.r;
    this.x = (h.c + h.n / 2) * C;
    this.hand = [-0.17, 0.17].map(o => ({ x: this.x + o, y: h.r * C, cost: 0 }));
    this.chest = [this.x, h.r * C - 0.5, 0.44];
    this.power = [1, 1];
    this.tired = 0;
    return true;
  }
}
// legs: ['up', share of the height], ['across', metres], ['dyno'], ['loose', how many bricks may fall out], ['along', where to stop].
// Returns the holds in climbing order, or null if this attempt painted itself into a corner.
function growLine(R, face, { x0, x1 = x0, legs, hard, low = 1.0, high = face.w * C - 1.0 }) {
  const c = new Climber(R, face, x0, hard),
    top = face.rows - 2;
  for (const [leg, amount] of legs) {
    if (leg === 'loose') c.loose = amount;
    else if (leg === 'along') return c.across(amount, false) ? c.moves : null;
    else if (
      !(leg === 'up'
        ? c.up(
            Math.min(top, Math.round(amount * top)),
            amount >= 1 ? x1 : clamp(c.x + (R() - 0.5) * 1.6, low, high),
            low,
            high,
          )
        : leg === 'across'
          ? c.across(clamp(c.x + amount, low, high))
          : c.dyno(top - 2))
    )
      return null;
  }
  return c.row === top ? c.moves : null;
}
// Eases off after 40 tries and again after 90, when a climb becomes a plain ladder. A cornice has no such fallback.
function line(R, face, want, tries = 90) {
  for (let i = 0; i < tries * 4; i++) {
    const f = face.fork(),
      plain = i >= tries && want.legs[0][0] === 'up',
      m = growLine(R, f, {
        ...want,
        hard: want.hard * (i < 40 ? 1 : i < tries ? 0.6 : 0.2),
        ...(plain && { x1: want.x0, legs: [['up', 1]] }),
      });
    if (m) {
      Object.assign(face, f);
      return m;
    }
    if (want.extra && i === 30) return null;
  }
  throw new Error('No line goes');
}

export const plan = {}; // what temple.js builds and the test climbs
export let view = null;

export function layout(name, attempt) {
  const R = rng(number(name + '~'.repeat(attempt))),
    { between, chance, pick } = chances(R);
  const dir = chance(0.5) ? 1 : -1;
  // Side q is counted along the way up: 0 is the sunny south, q + 1 is round the next corner. On each side s runs along the way, o outward.
  const OUT = [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ],
    turn = q => (dir > 0 ? q : -q) & 3,
    n = q => OUT[turn(q)],
    letter = q => 'SENW'[turn(q)];
  const at = (q, s, y, o) => {
    const [a, b] = n(q),
      [c, d] = n(q + 1);
    return V(a * o + c * s, y, b * o + d * s);
  };
  const yaw = (q, s, o) => {
    const v = at(q, s, 0, o);
    return Math.atan2(-v.x, -v.z);
  }; // facing along (s, o)
  const sides = { o: 0, f: 1, i: 2, b: 3 }; // outward, forward, inward, back
  const footprint = (q, s0, s1, o0, o1) => {
    const a = at(q, s0, 0, o0),
      b = at(q, s1, 0, o1);
    return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) };
  };
  const solid = (q, s0, s1, o0, o1, y0, y1, o = {}) => {
    const { x0, x1, z0, z1 } = footprint(q, s0, s1, o0, o1);
    return addBox(x0, x1, z0, z1, y1, {
      bottom: y0,
      ...o,
      ledges: [...(o.ledges ?? '')].map(k => letter(q + sides[k])).join(''),
      brick: o.brick && letter(q),
    });
  };

  // ---------- heights and outlines, from the summit down. Each storey is wider than the next by a terrace on the two sides the way uses.
  const Y = [0];
  for (let j = 0; j < STOREYS; j++) Y.push(snap(Y[j] + 12 - j * 0.42 + between(-0.6, 0.6)));
  const ext = Array.from({ length: STOREYS + 1 }),
    way = j => [(j + 3) % 4, j % 4];
  ext[STOREYS - 1] = [0, 1, 2, 3].map(() => between(4.7, 5.2));
  ext[STOREYS] = ext[STOREYS - 1].map((e, q) => e - (q === (STOREYS - 1) % 4 ? 2.4 : 0));
  for (let j = STOREYS - 1; j > 0; j--)
    ext[j - 1] = ext[j].map((e, q) => e + (way(j).includes(q) ? between(2.4, 2.8) : between(0.2, 0.6)));

  // The ring of masonry between storey j's face and the storey above, cut along s into pieces: floor, bay (a brick face to climb) or breach.
  const ring = ext.map((_, l) =>
    l
      ? [0, 1, 2, 3].map(q => [
          { s0: -ext[l - 1][(q + 3) % 4], s1: ext[l][(q + 1) % 4], top: Y[l], kind: 'floor' },
        ])
      : null,
  );
  const carve = (l, q, s0, s1, o) => {
    q &= 3;
    ring[l][q] = ring[l][q].flatMap(p =>
      s1 <= p.s0 + 1e-6 || s0 >= p.s1 - 1e-6
        ? [p]
        : [
            s0 > p.s0 && { ...p, s1: s0 },
            { ...p, s0: Math.max(s0, p.s0), s1: Math.min(s1, p.s1), ...o },
            s1 < p.s1 && { ...p, s0: s1 },
          ].filter(Boolean),
    );
  };

  Object.assign(plan, { used: {}, panels: [] });
  const beats = [],
    kerbs = [],
    stops = [],
    slabs = [],
    beams = [],
    bays = [],
    taught = {};
  const beat = (title, q, s, o, y, face, r = 1.6, lamp = null) => {
    checkpoints.push({ p: at(q, s, y, o), yaw: face, r: checkpoints.length ? r : 0, name: title, lamp });
    beats.push({ name: title, acts: [] });
  };
  const act = (...a) => beats.at(-1).acts.push(...a),
    xz = v => [v.x, v.z];
  const teach = (id, a, b, times = 1) => {
    if ((taught[id] = (taught[id] ?? 0) + 1) > times) return;
    tips.push([
      V(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.min(a.z, b.z)),
      V(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z)),
      id,
    ]);
  };

  // ---------- the brick bays, one per storey, each near the corner where the way arrives
  const climbs = ['straight', 'staged', 'dyno', 'traverse', 'loose', 'dyno', 'long'];
  climbs.splice(1, 4, ...shuffle(climbs.slice(1, 5), R));
  for (let j = 0; j < STOREYS; j++) {
    const q = j % 4,
      kind = climbs[j],
      corner = -ext[j][(q + 3) % 4],
      room = ext[j][(q + 1) % 4] - corner - (kind === 'staged' ? 2.8 : 1.6);
    const w = Math.round(
      Math.min(
        room,
        {
          straight: between(8.4, 9.6),
          staged: between(6, 7.2),
          dyno: between(5.4, 7.2),
          traverse: between(8.4, 9.9),
          loose: between(5.4, 7.2),
          long: between(7.2, 8.4),
        }[kind],
      ) / C,
    );
    const s0 = corner + (j ? between(0.8, 1.3) : between(2.4, 3.4)) + (kind === 'staged' ? 1.2 : 0);
    bays.push({
      j,
      q,
      kind,
      s0,
      s1: s0 + w * C,
      w,
      o: ext[j][q],
      y1: Y[j + 1],
      hard: j / (STOREYS - 1),
      floor: Y[j],
    });
  }

  // Lay one face, with routes given in the face's own units, and say which hand goes where on the main line.
  const lay = (q, box, s0, foot, face, main) => {
    const along = v => (n(q)[1] ? v.x : v.z),
      y = r => box.y1 - (face.rows - r) * C,
      key = h => [along(at(q, s0 + (h.c + h.n / 2) * C, 0, 0)), y(h.r)];
    const { lips } = layFace(
        box,
        letter(q),
        foot,
        face.route.map(h => [...key(h), h.kind, h.crumble ? 1 : 0]),
      ),
      found = new Set(lips.map(l => l.spec?.key.join()));
    // once in a few hundred towers the bricks around a hold leave it too short to grip; the lip beside it stands in
    for (const h of face.route) {
      const k = key(h),
        d = l => Math.abs(along(l.hold.p) - k[0]) + Math.abs(l.hold.p.y - k[1]);
      if (!found.has(k.join())) lips.filter(l => !l.spec).sort((a, b) => d(a) - d(b))[0].hold.key = k;
    }
    return main.map(m => ({
      key: key(m),
      hand: m.hand === 2 ? 2 : dir > 0 ? m.hand : 1 - m.hand,
      dyno: !!m.dyno,
      at: m.at ? m.at * dir * Math.max(0, (m.n * C) / 2 - 0.09) * 0.8 : 0,
    }));
  };
  const mid = m => (m.c + m.n / 2) * C;

  // ---------- 0. The causeway: straight at the tower, with the whole climb in view
  const B0 = bays[0],
    E0 = ext[0][0],
    sP = B0.s0 + 2.6,
    court = E0 + between(6.4, 7.4),
    islands = [];
  {
    const f = (s0, s1, o0, o1, y, kind) => {
      solid(0, s0, s1, o0, o1, -34, y, { ledges: 'o' });
      islands.push({ s0, s1, o0, o1, y, kind });
    };
    f(-ext[0][3] - between(1, 2.5), ext[0][1] + between(0.3, 0.9), E0, court, 0, 'court');
    const a = court + between(3, 3.4),
      b = a + between(8.2, 9),
      c = b + between(2.9, 3.3),
      d = c + between(4.2, 5),
      e = d + between(3, 3.4),
      sway = between(-1.4, 1.4),
      beam = a + between(3.4, 3.9);
    f(sP - 2.6, sP + 2.6, a, b, -0.6, 'causeway');
    f(sP + sway - 2.1, sP + sway + 2.1, c, d, -1.2, 'pillar');
    f(sP - 6, sP + 6, e, e + 12, -1.8, 'landing');
    beams.push({ q: 0, along: 'o', s0: sP - 2.6, s1: sP + 2.6, o0: beam, o1: beam + 1.1, y: -0.6 });
    solid(0, sP - 2.6, sP + 2.6, beam, beam + 1.1, 0.5, 2.0, { ledges: 'o', hidden: true });
    beat('The causeway', 0, sP, e + 8.4, -1.8, yaw(0, 0, -1));
    const p = (s, o) => xz(at(0, s, 0, o));
    act(
      { do: 'jump', from: p(sP + sway * 0.4, e + 0.25), to: p(sP + sway, c + 1.7) },
      { do: 'jump', from: p(sP + sway, c + 0.25), to: p(sP, b - 1.5) },
      { do: 'slide', from: p(sP, beam + 3), to: p(sP, a), past: p(sP, beam - 0.3) },
      { do: 'jump', from: p(sP, a + 0.25), to: p(sP, court - 2) },
      { do: 'run', to: p(sP, E0 + 2.6) },
    );
    teach('move', at(0, sP - 7, -3, d + 1), at(0, sP + 7, 4, e + 13));
    teach('jump', at(0, sP - 7, -3, b + 0.5), at(0, sP + 7, 4, d + 1));
    teach('slide', at(0, sP - 4, -2, a), at(0, sP + 4, 4, b + 0.5));
    coins.push(at(0, sP, 0.1, beam + 0.5), at(0, sP - sway * 1.4, 0.9, e - 1.5));
    plan.approach = { s: sP, court, beam, a, b, c, d, e };
  }

  // ---------- the storeys
  let floor = 0,
    base = sP,
    arrive = null;
  for (let j = 0; j < STOREYS; j++) {
    const b = bays[j],
      { q, hard } = b,
      D = ext[j][q],
      L = j + 1,
      title = [
        'First wall',
        'The old face',
        'The high face',
        'The banner wall',
        'The cold side',
        'The thin wall',
        'The last wall',
      ][j];
    carve(L, q, b.s0, b.s1, { kind: 'bay' });
    const standO = D + (j ? 1.25 : 2.6);
    beat(
      b.kind === 'traverse' ? 'The traverse' : title,
      q,
      clamp(base, b.s0 + 0.4, b.s1 - 0.4),
      standO,
      floor,
      yaw(q, 0, -1),
      j ? 1.7 : 4,
      j
        ? at(q, clamp(base, b.s0 + 0.4, b.s1 - 0.4) + 1.5, floor, ext[j - 1][q] - 0.6)
        : at(q, b.s0 - 1.1, 0, D + 1.2),
    );
    const box = solid(q, b.s0, b.s1, D - 0.6, D, Y[j] - 8, Y[L], { ledges: 'o', brick: true });
    let up = floor,
      from = base;
    if (b.kind === 'staged') {
      // first a buttress, then the wall behind it
      const w = 14,
        h = Math.min(Math.round(between(15, 18)), Math.round((Y[L] - floor) / C) - 12),
        s0 = clamp(snap(base - b.s0 - (w * C) / 2), 0, (b.w - w) * C) + b.s0,
        deep = 1.75,
        face = new Face(w, h),
        butt = solid(q, s0, s0 + w * C, D, D + deep, Y[j] - 0.5, floor + h * C, { ledges: 'o', brick: true });
      const m = line(R, face, {
        x0: clamp(base - s0, 1.2, w * C - 1.2),
        legs: [['up', 1]],
        hard: hard * 0.8,
      });
      const steps = lay(q, butt, s0, floor - C, face, m);
      b.butt = { s0, s1: s0 + w * C, o: D + deep, y1: floor + h * C, foot: floor };
      slabs.push(
        (b.butt.slab = {
          q,
          l: j,
          s0: s0 - 1.2,
          s1: s0 + w * C + 1.4,
          o0: ext[j - 1][q],
          o1: ext[j - 1][q] + 1.9,
          y: floor,
        }),
      );
      solid(q, s0 - 1.2, s0 + w * C + 1.4, ext[j - 1][q], ext[j - 1][q] + 1.9, floor - 0.5, floor);
      checkpoints.at(-1).p.copy(at(q, s0 + (w * C) / 2, floor, D + deep + 1.3));
      checkpoints.at(-1).lamp = at(q, s0 + w * C + 0.9, floor, D + deep + 1.9);
      arrive.to = xz(at(q, s0 - 0.6, 0, D + 1.3));
      beats
        .at(-2)
        .acts.push(
          { do: 'run', to: xz(at(q, s0 - 0.6, 0, D + deep + 1.3)) },
          { do: 'run', to: xz(checkpoints.at(-1).p) },
        );
      act(
        {
          do: 'climb',
          line: steps,
          wall: xz(at(q, s0 + mid(m[0]), 0, D + deep)),
          stand: xz(at(q, s0 + mid(m[0]), 0, D + deep + 0.7)),
        },
        { do: 'top', y: b.butt.y1, n: letter(q) },
      );
      kerbs.at(-1).s1 = s0 - 1.3;
      up = b.butt.y1;
      from = s0 + mid(m.at(-1));
      beat(
        'The buttress',
        q,
        clamp(from, s0 + 0.6, s0 + w * C - 0.6),
        D + 0.85,
        up,
        yaw(q, 0, -1),
        1.2,
        at(q, from > s0 + (w * C) / 2 ? s0 + 0.35 : s0 + w * C - 0.35, up, D + 0.4),
      );
    }
    const rows = Math.round((Y[L] - up) / C),
      face = new Face(b.w, rows),
      wide = b.w * C,
      x0 = clamp(from - b.s0, 1.2, wide - 1.2),
      far = x0 < wide / 2 ? wide - 1.4 : 1.4;
    const legs = {
      straight: [['up', 1]],
      staged: [['up', 1]],
      dyno: [['up', 0.45], ['dyno'], ['up', 1]],
      loose: [
        ['up', 0.35],
        ['loose', 3],
        ['up', 0.7],
        ['loose', 2],
        ['up', 1],
      ],
      traverse: [
        ['up', 0.3],
        ['across', far - x0],
        ['up', 1],
      ],
      long: [['up', 0.28], ['across', (far - x0) * 0.6], ['loose', 2], ['up', 0.62], ['dyno'], ['up', 1]],
    }[b.kind];
    const main = line(R, face, {
      x0,
      x1: b.kind === 'traverse' ? far : clamp(x0 + between(-1, 1), 1.2, wide - 1.2),
      legs,
      hard,
    });
    // a second way where there is room: harder than the main line on the two lowest storeys, easier above
    let other = null;
    const xs = main.map(mid),
      lo = Math.min(...xs),
      hi = Math.max(...xs),
      [g0, g1] = lo > wide - hi ? [1, lo - 0.9] : [hi + 0.9, wide - 1];
    if (g1 - g0 > 1.1)
      other = line(R, face, {
        x0: (g0 + g1) / 2,
        legs: [['up', 1]],
        hard: j < 2 ? 0.55 : 0.1,
        low: g0,
        high: g1,
        extra: true,
      });
    const steps = lay(q, box, b.s0, up - C * (j ? 1 : 2), face, main);
    b.up = up;
    b.line = main;
    b.other = other;
    const lead = main[0],
      end = b.s0 + mid(main.at(-1));
    act(
      {
        do: 'climb',
        line: steps,
        wall: xz(at(q, b.s0 + mid(lead), 0, D)),
        stand: xz(at(q, b.s0 + mid(lead), 0, D + 0.62)),
      },
      { do: 'top', y: Y[L], n: letter(q) },
    );
    if (j === 0) {
      teach('grip', at(q, b.s0 - 2, floor - 1, D - 1), at(q, b.s1 + 2, floor + 2.4, D + 8));
      teach('climb', at(q, b.s0 - 2, floor + 2.4, D - 1), at(q, b.s1 + 2, Y[L] - 0.1, D + 2));
    } else {
      teach('strength', at(q, b.s0 - 3, floor - 0.5, D - 1), at(q, b.s1 + 2, floor + 2.5, D + 4));
      if (b.kind === 'traverse')
        teach('traverse', at(q, b.s0 - 2, floor + 2, D - 1), at(q, b.s1 + 2, Y[L] - 1, D + 2));
    }
    for (const m of main)
      if (m.dyno)
        teach(
          'dyno',
          at(q, b.s0 + mid(m) - 2, up + (m.r - 6) * C - 1.6, D - 1),
          at(q, b.s0 + mid(m) + 2, up + m.r * C - 1.2, D + 2),
          2,
        );
    {
      const m = (other ?? main)[Math.floor((other ?? main).length * between(0.55, 0.8))],
        s = b.s0 + mid(m) + (other ? 0 : (mid(m) > wide / 2 ? -1 : 1) * 1.1);
      if (j !== 2 && j !== 5) coins.push(at(q, s, up + m.r * C - 0.3, D + 0.75));
    }

    // ---------- along the terrace to the next corner
    if (L === STOREYS) {
      base = end;
      break;
    }
    const inner = ext[L][q],
      outer = ext[j][q],
      corner = ext[L][(q + 1) % 4],
      mo = Math.min(outer - 1.1, inner + 1.25),
      p = (s, o = mo) => xz(at(q, s, 0, o));
    beat(
      null,
      q,
      end,
      mo,
      Y[L],
      yaw(q, 1, 0),
      1.5 + (other ? Math.abs(mid(other.at(-1)) - mid(main.at(-1))) : 0),
      at(q, Math.max(end - 1.7, 0.4 - ext[L][(q + 3) % 4]), Y[L], inner + 0.42),
    );
    const me = checkpoints.at(-1),
      T = [];
    let y = Y[L],
      s = end + 1.6;
    const room = corner - s;
    // a weighted draw that favours what this tower has used least. `tail` is the floor needed past the far edge.
    const used = plan.used,
      menu = [
        { id: 'poles', len: 16.2, n: 3, tail: 0.9 },
        { id: 'poles', len: 11.8, n: 2, tail: 0.9 },
        { id: 'wallrun', len: between(8.8, 10), tail: 0.6 },
        { id: 'stairs', len: 10.6, tail: 0.1 },
        { id: 'cornice', len: clamp(room - 2.8, 4.4, between(5.4, 7)), tail: 2.7 },
        { id: 'gaps', len: between(9.2, 10.2), tail: 0 },
        { id: 'gap', len: between(3.2, 3.9), tail: 0 },
        { id: 'slide', len: 4.6, tail: 0 },
      ];
    let left = room;
    const run = [],
      twins = [
        ['gap', 'gaps'],
        ['stairs', 'gaps'],
      ];
    for (let k = 0; k < 3; k++) {
      const can = menu.filter(
        m =>
          m.len + Math.min(m.tail, ...run.map(r => r.tail)) + (run.length ? 3.4 : 0) <= left &&
          !run.some(r => r.id === m.id || twins.some(t => t.includes(r.id) && t.includes(m.id))) &&
          !(m.id === 'slide' && j > 4),
      );
      if (!can.length) break;
      const w = can.map(
        m => ((m.len * Math.sqrt(m.len)) / (1 + 4 * (used[m.id] ?? 0))) * (k && m.len < 5 ? 2.5 : 1),
      );
      let t = R() * w.reduce((a, b) => a + b),
        i = 0;
      while ((t -= w[i]) > 0 && i < w.length - 1) i++;
      run.push(can[i]);
      used[can[i].id] = (used[can[i].id] ?? 0) + 1;
      left -= can[i].len + (run.length > 1 ? 3.4 : 0);
    }
    run.sort((a, b) => b.tail - a.tail || a.len - b.len);
    left -= run.at(-1)?.tail ?? 0;
    const names = {
      poles: 'The beams',
      wallrun: 'The long wall',
      stairs: 'The broken stair',
      cornice: 'The cornice',
      gaps: 'The fallen gallery',
      gap: 'The gap',
      slide: 'The low gate',
    };
    const star = [...run].sort((a, b) => b.len - a.len)[0];
    me.name = beats.at(-1).name = names[star?.id] ?? 'The terrace';
    if (run.length) left *= 0.7;
    s += left * between(0.1, 0.6);
    const fall = () => Y[L] - between(5.2, 6.6),
      breach = (a, z) => carve(L, q, a, z, { kind: 'breach', top: fall() }),
      lift = (a, z, top, kind = 'floor') => carve(L, q, a, z, { top, kind });
    const box3 = (a, z) => [at(q, a, Y[L] - 1, inner - 1), at(q, z, Y[L] + 4.5, outer + 1.5)];
    for (const r of run) {
      const end = s + r.len,
        lev = y - Y[L];
      if (r.id === 'gap') {
        const to = chance(0.4) && lev === 0 ? snap(pick([0.6, -0.6])) : lev;
        breach(s, end);
        y = Y[L] + to;
        act({ do: 'jump', from: p(s - 0.25), to: p(end + 1.3) });
        teach('spires', ...box3(s - 4, end), 2);
      } else if (r.id === 'gaps') {
        const g = (r.len - 2.7) / 2,
          h = snap(pick([0, 0.6, 0.9])),
          a = s + g,
          z = end - g;
        breach(s, end);
        const slab = chance(0.6),
          oo = mo + (slab ? 0.3 : 0);
        if (slab) {
          slabs.push({ q, l: L, s0: a, s1: z, o0: inner, o1: outer + 0.7, y: y + h });
          solid(q, a, z, inner, outer + 0.7, y + h - 0.5, y + h, { ledges: 'b' });
        } else {
          lift(a, z, y + h, 'stump');
        }
        act(
          { do: 'jump', from: p(s - 0.25), to: p((a + z) / 2, oo) },
          { do: 'jump', from: p(z - 0.25, oo), to: p(end + 1.3) },
        );
        teach('spires', ...box3(s - 4, end), 2);
        coins.push(at(q, (a + z) / 2, y + h + 1.15, outer + (slab ? 0.1 : -0.5)));
      } else if (r.id === 'wallrun') {
        breach(s, end);
        act({
          do: 'wallrun',
          run: p(s - 2.9, inner + 0.6),
          from: p(s - 0.3, inner + 0.45),
          aim: p(end + 9, inner + 0.4),
          leave: p(end - 4.4, inner + 0.4),
          to: p(end + 1.6),
        });
        teach('wallrun', ...box3(s - 5, end), 2);
        if (used.wallrun === 1) coins.push(at(q, (s + end) / 2 - 0.6, y + 3.1, inner + 0.8));
      } else if (r.id === 'poles') {
        breach(s, end);
        const bars = Array.from({ length: r.n }, (_, i) => s + 3.6 + 4.4 * i),
          len = outer + 0.5 - inner;
        for (const b of bars)
          addHold(at(q, b, y + 3.3, inner + len / 2), V(0, 0, 0), 'bar', {
            t: at(q, 0, 0, 1),
            hw: len / 2 - 0.1,
            len,
            q,
          });
        act({ do: 'poles', from: p(s - 0.3), bars: bars.map(b => p(b)), to: p(end + 1.2) });
        teach('swing', ...box3(s - 5, s + 2), 2);
        if (used.poles === 1) coins.push(at(q, bars[0] + 2.2, y + 4.1, mo));
      } else if (r.id === 'stairs') {
        breach(s, end);
        let a = s;
        const up = 0.9;
        for (let i = 0; i < 2; i++) {
          const z = a + 2.0,
            w = z + 2.6;
          y = snap(y + up);
          lift(z, w, y, 'stump');
          act({ do: 'jump', from: p(a - 0.25), to: p(z + 1.4) });
          a = w;
        }
        y = snap(y + up);
        act({ do: 'jump', from: p(a - 0.25), to: p(end + 1.3) });
        r.up = true;
      } else if (r.id === 'cornice') {
        breach(s, end);
        const s0 = s - 1.8,
          w = Math.round((r.len + 4.4) / C),
          high = 15,
          bx = solid(q, s0, s0 + w * C, inner - 1, inner, y - 1.8, y + high * C, { brick: true }),
          f = new Face(w, high);
        const m = line(R, f, { x0: 1.1, legs: [['along', w * C - 1.3]], hard: hard * 0.8 });
        const steps = lay(q, bx, s0, y - 1.5, f, m);
        plan.panels.push({ q, l: L, s0, s1: s0 + w * C, o: inner, y0: y - 1.5, y1: y + high * C });
        act(
          {
            do: 'climb',
            line: steps,
            wall: xz(at(q, s0 + mid(m[0]), 0, inner)),
            stand: xz(at(q, s0 + mid(m[0]), 0, inner + 0.62)),
          },
          { do: 'drop', to: p(end + 1.2, inner + 0.8) },
        );
        teach('traverse', ...box3(s - 3, end), 1);
      } else if (r.id === 'slide') {
        const z = s + 2.2;
        beams.push({ q, along: 's', s0: z, s1: z + 1.1, o0: inner, o1: outer + 0.25, y });
        solid(q, z, z + 1.1, inner, outer + 0.25, y + 1.1, y + 2.6, { ledges: 'b', hidden: true });
        act({ do: 'slide', from: p(z - 2.6), to: p(z + 3), past: p(z + 1.4) });
        if (chance(0.4)) coins.push(at(q, z + 0.5, y + 0.75, mo));
      }
      if (y !== Y[L]) lift(end, corner + 9, y);
      s = end + 3.4;
    }
    // Something to stop against at the corner, too tall to vault by accident, and kerbs along the drop, too low to vault at all.
    const wallTo = ext[j][(q + 1) % 4];
    stops.push({ q: q + 1, s0: -outer, s1: -inner - 0.1, o: wallTo, y, h: between(2.9, 3.4) });
    for (const [z0, z1, q1, o] of [
      [run.length ? s - 2.9 : end + 1.2, wallTo - 0.3, q, outer],
      [-inner + 0.2, bays[L].s1 + 0.8, q + 1, wallTo],
    ])
      kerbs.push({ q: q1, s0: z0, s1: z1, o, y });
    // the corner, and the foot of the next climb round it
    const nb = bays[L],
      nq = q + 1,
      back = -ext[L][q & 3],
      entry = -ext[j][q & 3];
    if (y !== Y[L]) carve(L, nq, entry - 1, nb.s0 + 5.2, { top: y });
    base = nb.s0 + between(1.6, 2.4);
    floor = y;
    act(
      { do: 'run', to: xz(at(nq, back - 1.2, 0, ext[L][nq & 3] + 1.25)) },
      (arrive = {
        do: 'run',
        to: xz(at(nq, clamp(base, nb.s0 + 0.4, nb.s1 - 0.4), 0, ext[L][nq & 3] + 1.25)),
      }),
    );
  }

  // ---------- the summit
  {
    const q = (STOREYS - 1) % 4,
      e = ext[STOREYS],
      y = Y[STOREYS],
      cx = at(q, (e[(q + 1) & 3] - e[(q + 3) & 3]) / 2, y, (e[q] + 2.4 - e[(q + 2) & 3]) / 2);
    plan.summit = { x: cx.x, z: cx.z, y };
    beat(
      'The shrine',
      q,
      base,
      ext[STOREYS - 1][q] - 1.3,
      y,
      Math.atan2(-(cx.x - at(q, base, 0, e[q] + 1.1).x), -(cx.z - at(q, base, 0, e[q] + 1.1).z)),
      1.6,
      at(q, base - 1.8 * Math.sign(base || 1), y, ext[STOREYS - 1][q] - 0.7),
    );
    addHold(V(cx.x, y + 1.55, cx.z), V(0, 0, 0), 'bell', { t: V(0, 1, 0), hw: 0.3 });
    act({ do: 'bell', at: [cx.x, cx.z], y: y + 1.6 });
    teach('bell', V(cx.x - 6, y - 0.3, cx.z - 6), V(cx.x + 6, y + 5, cx.z + 6));
  }

  // ---------- roofs, galleries and columns. Each storey has a character; no two neighbours share one
  const themes = ['foot', ...shuffle(['cloister', 'banners', 'timber', 'ruin', 'cloister'], R), 'sanctum'],
    eaves = [],
    galleries = [],
    posts = [];
  for (let i = 2; i < STOREYS; i++)
    if (themes[i] === themes[i - 1]) themes[i] = themes[i + 1] === 'banners' ? 'timber' : 'banners';
  const free = (from, to, cuts) =>
    cuts.reduce(
      (l, [a, b]) =>
        l.flatMap(([x, y]) =>
          b <= x || a >= y
            ? [[x, y]]
            : [
                [x, a],
                [b, y],
              ].filter(([m, n]) => n - m > 0.9),
        ),
      [[from, to]],
    );
  for (let j = 0; j < STOREYS; j++) {
    const L = j + 1,
      style = {
        foot: null,
        cloister: [2.2, 1.1],
        banners: chance(0.7) ? [1.6, 0.8] : null,
        timber: [2.6, 1.25],
        ruin: [1.9, 0.95],
        sanctum: [2.0, 1.0],
      }[themes[j]];
    if (!style && !(j && !eaves.some(e => e.j === j - 1))) continue;
    const k = 1.42 - j * 0.07,
      [reach, drop] = (style ?? [1.5, 0.75]).map(v => v * k),
      list = [0, 1, 2, 3].map(q => {
        const lo = -ext[j][(q + 3) % 4],
          hi = ext[j][(q + 1) % 4],
          b = bays[j],
          cuts = ring[L][q]
            .filter(p => p.kind === 'breach' || p.kind === 'stump')
            .map(p => [p.s0 - 0.35, p.s1 + 0.35]);
        if (b.q === q) cuts.push([b.s0 - 0.9, b.s1 + 0.9]);
        for (const w of slabs) if (w.l === L && (w.q & 3) === q) cuts.push([w.s0 - 0.3, w.s1 + 0.3]);
        if (themes[j] === 'ruin') {
          const m = between(lo, hi);
          cuts.push([m, m + between(1.5, 4)]);
        }
        return free(lo, hi, cuts).map(([s0, s1]) => ({
          j,
          q,
          s0,
          s1,
          reach,
          drop,
          y: Y[L] - 0.62,
          back: s0 === lo,
          front: s1 === hi,
        }));
      });
    for (let q = 0; q < 4; q++) {
      const a = list[q].find(e => e.front),
        b = list[(q + 1) % 4].find(e => e.back);
      if (a) a.hip1 = !!b;
      if (b) b.hip0 = !!a;
    }
    eaves.push(...list.flat());
  }
  for (const e of eaves) {
    const a = e.s0 - (e.hip0 ? e.reach * 0.6 : 0),
      b = e.s1 + (e.hip1 ? e.reach * 0.6 : 0),
      o = ext[e.j][e.q];
    solid(e.q, a, b, o, o + e.reach * 0.5, e.y - 0.8, e.y - e.drop * 0.42, { hidden: true });
    solid(e.q, a, b, o + e.reach * 0.5, o + e.reach * 0.95, e.y - e.drop * 0.8 - 0.4, e.y - e.drop * 0.8, {
      hidden: true,
    });
  }
  // Past the foot of each climb the terrace runs on to its far corner: a covered walk, or open floor for a tree.
  for (let j = 1; j < STOREYS; j++) {
    const b = bays[j],
      q = b.q,
      s0 = Math.max(b.s1 + 1.6, ...ring[j][q].filter(p => p.top !== Y[j]).map(p => p.s1 + 0.3)),
      s1 = ext[j][(q + 1) % 4] - 0.3;
    if (s1 - s0 < 3) continue;
    const g = {
        j,
        q,
        s0,
        s1,
        o0: ext[j][q],
        o1: ext[j - 1][q],
        y: Y[j],
        roof: themes[j] === 'cloister' || themes[j] === 'timber' || chance(0.35),
        at: [],
      },
      n = Math.max(1, Math.round((s1 - s0) / 2.5));
    galleries.push(g);
    if (g.roof)
      for (let i = 0; i <= n; i++) {
        const s = s0 + 0.25 + ((s1 - s0 - 0.5) * i) / n;
        g.at.push(s);
        posts.push([q, s, g.o1 - 0.42, Y[j], 3.0, 0.2]);
      }
    if (j % 2 && coins.length < 12) coins.push(at(q, s1 - 0.9, Y[j] + 1.1, (g.o0 + g.o1) / 2));
  }
  // prayer wheels line those walls, and stupas stand at the far end of the forecourt
  for (const g of galleries)
    if (g.s1 - g.s0 > 3.3) {
      g.wheels = [g.s0 + 0.5, g.s1 - 0.8];
      solid(g.q, g.wheels[0] - 0.3, g.wheels[1] + 0.1, g.o0, g.o0 + 0.5, g.y, g.y + 1.55, { hidden: true });
    }
  const stupas = [1.1, 0.8, 1.25]
    .map((k, i) => ({ s: ext[0][1] - 7.4 + i * 2.9, o: E0 + 1.9 + i * 0.35, k }))
    .filter(t => t.s - t.k > B0.s1 + 0.8);
  for (const { s, o, k } of stupas) solid(0, s - k, s + k, o - k, o + k, 0, k * 2.2, { hidden: true });
  const gate = { s: sP, o: plan.approach.b - 0.9, y: -0.6, half: 2.05 };
  for (const k of [-1, 1]) posts.push([0, sP + k * gate.half, gate.o, -0.6, 4.6, 0.24]);
  const shrine = plan.summit;
  shrine.half = Math.min(2.5, ext[STOREYS - 1][0] - 1.9);
  for (const a of [-1, 1])
    for (const b of [-1, 1])
      addBox(
        shrine.x + a * shrine.half - 0.24,
        shrine.x + a * shrine.half + 0.24,
        shrine.z + b * shrine.half - 0.24,
        shrine.z + b * shrine.half + 0.24,
        shrine.y + 3.6,
        { bottom: shrine.y, hidden: true },
      );
  for (const [q, s, o, y, h, r] of posts) solid(q, s - r, s + r, o - r, o + r, y, y + h, { hidden: true });

  // ---------- turn the plan into solid stone
  for (let l = 1; l <= STOREYS; l++) {
    const e = ext[l];
    solid(0, -e[3], e[1], -e[2], e[0], l === 1 ? -34 : Y[l - 1] - 0.5, Y[l]);
    for (let q = 0; q < 4; q++)
      if (ext[l - 1][q] - e[q] > 1e-6)
        ring[l][q].forEach((p, i, side) => {
          const farEdge = p.kind !== 'breach' && side[i - 1]?.kind === 'breach'; // the edge you reach for when a jump falls short
          solid(q, p.s0, p.s1, e[q], ext[l - 1][q], l === 1 ? -34 : Y[l - 1] - 0.5, p.top, {
            ledges: farEdge ? 'b' : '',
          });
        });
  }
  for (const k of kerbs)
    if (k.s1 - k.s0 > 0.4) solid(k.q, k.s0, k.s1, k.o - 0.28, k.o, k.y - 0.2, k.y + 0.24, { hidden: true });
  for (const w of stops) solid(w.q, w.s0, w.s1, w.o - 0.4, w.o, w.y - 0.5, w.y + w.h);
  addLedges();
  Object.assign(plan, {
    name,
    dir,
    Y,
    ext,
    ring,
    bays,
    beats,
    kerbs,
    stops,
    slabs,
    beams,
    islands,
    themes,
    eaves,
    galleries,
    stupas,
    gate,
    at,
    footprint,
    n,
    STOREYS,
  });
  const h = Y[STOREYS];
  view = {
    height: h,
    drop: 3.4,
    steps: 150,
    birds: V(0, h * 0.55, 0),
    look: V(-29, h * 0.45, 0),
    upright: V(0, h * 0.42, 0),
    focus: V(0, h * 0.45, 0),
    shadow: 46,
    eye: a => V(34 + Math.sin(a) * 6, h * 0.3 + Math.sin(a * 0.8) * 1.5, 92 - Math.sin(a) * 3),
  };
}
