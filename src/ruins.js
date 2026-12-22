// The ruins: a causeway, a wall run, poles and spires on the way to the bell tower.
// Everything the player can stand on is an axis-aligned box; everything they can grip is a "hold".
import * as THREE from 'three';
import {
  boxes,
  holds,
  walls,
  checkpoints,
  coins,
  tips,
  addBox as B,
  addHold as hold,
  layFace as face,
  addLedges,
} from './world.js';
import { rockMaterial } from './gfx.js';
import { rng } from './noise.js';
import { rockBox, makeKit, lathe } from './kit.js';
import { V } from './maths.js';

const BELL = V(48.5, 47.2, -24);
// Where the title camera drifts and looks, what the birds circle, and how tall the climb is.
export const view = {
  height: 44,
  drop: Infinity,
  steps: 28,
  birds: V(48, 14, -14),
  look: V(54, 16, -14),
  focus: V(44, 8, -8),
  shadow: 30,
  eye: a => V(26 + Math.sin(a) * 5, 8.5 + Math.sin(a * 0.8) * 1.2, 23 - Math.sin(a) * 3),
};

export function layout() {
  // 1. The causeway
  B(-8, 7, -6, 6, 0, { mat: 'stone', slab: 1.6, ledges: 'E', grass: 0.6 });
  B(9.6, 17, -3, 3, 0, { ledges: 'WE' });
  B(19.8, 27.6, -2.6, 2.6, 0.4, { mat: 'stone', slab: 1.4, ledges: 'WE', grass: 0.5 });
  B(24.7, 25.8, -2.6, 2.6, 3.0, { bottom: 1.5, mat: 'stone', grass: 0, lintel: true, ledges: 'W' });
  B(30, 42, -8, 6, 1, { ledges: 'W' });
  // 2. First wall
  const WALL1 = B(30, 42, -20, -8, 10, { face: 0, brick: 'SEW', ledges: 'SE' });
  // 3. Wall run and poles
  B(43.6, 77, -19, -16, 17.5, { face: 7, relief: 0.5 });
  B(53, 62, -16, -9, 9, { ledges: 'WE' });
  B(78, 90, -14.8, -4, 10, { ledges: 'WS' });
  // 4. The crimp face
  const WALL2 = B(78, 90, -16, -14.8, 17.5, { face: 9, brick: 'S', ledges: 'S', grass: 0 });
  const WALL3 = B(78, 90, -30, -16, 26, { face: 9, brick: 'SW', ledges: 'SW' });
  // 5. Stepping spires and the bell tower
  B(70, 73.6, -26, -22.4, 26.5, { ledges: 'NESW' });
  B(62, 65.6, -27.6, -24, 27.2, { ledges: 'NESW' });
  B(55, 57.6, -28, -20, 28, { ledges: 'E' });
  const TOWER = B(43, 55, -30, -18, 44, { face: 27, brick: 'ES', ledges: 'E' });

  // ---- holds
  face(WALL1, 'S', 0.7, [
    [36, 2.8, 's'],
    [36.5, 3.4, 'e'],
    [35.9, 4, 's'],
    [36.5, 4.6, 'e'],
    [36, 5.2, 's'],
    [36.6, 5.8, 'e'],
    [36.1, 6.4, 's'],
    [36.7, 7, 'e'],
    [36.2, 7.6, 'e'],
    [36.8, 8.2, 's'],
    [36.3, 8.8, 'e'],
    [36.9, 9.4, 'e'],
    [32.7, 2.8, 'e'],
    [33.2, 3.4, 'c'],
    [32.7, 4, 'e'],
    [33.2, 4.6, 'k'],
    [32.7, 5.2, 'e'],
    [33.2, 5.8, 'p'],
    [32.8, 6.4, 'e'],
    [33.3, 7, 'c'],
    [32.8, 7.6, 'e'],
    [33.3, 8.2, 'n'],
    [32.8, 8.8, 'e'],
    [33.3, 9.4, 'c'],
  ]);
  face(WALL2, 'S', 9.7, [
    [84, 11.8, 'e'],
    [84.5, 12.4, 'e'],
    [83.7, 13, 'p'],
    [84.4, 13.6, 'e'],
    [83.4, 14.2, 'k'],
    [84.4, 14.8, 'n'],
    [83.8, 15.4, 'e'],
    [84.6, 16, 't'],
    [83.8, 16.6, 'e'],
    [84.5, 16.9, 'e'],
    [80, 11.8, 's'],
    [80.6, 12.4, 'e'],
    [80, 13, 's'],
    [80.6, 13.6, 'e'],
    [80, 14.2, 's'],
    [80.6, 14.8, 'e'],
    [80, 15.4, 's'],
    [80.6, 16, 'e'],
    [80, 16.6, 's'],
    [80.8, 16.9, 'e'],
  ]);
  face(WALL3, 'S', 17.2, [
    [88, 19.4, 'e'],
    [87.4, 20, 'e'],
    [87.9, 20.3, 'c'],
    [86.9, 20.3, 'c'],
    [87.3, 20.6, 'c'],
    [86.3, 20.3, 'e'],
    [86.8, 20.9, 'c'],
    [85.7, 20.6, 'c'],
    [86.2, 21.2, 'c'],
    [85.2, 21.2, 'e', 1],
    [85.7, 21.8, 'c', 1],
    [85.1, 22.4, 'e'],
    [85.6, 22.7, 'c'],
    [85, 23, 's'],
    [85, 24.5, 's'],
    [85.5, 25.1, 'e'],
    [85, 25.4, 'e'],
  ]);
  face(TOWER, 'E', 26.6, [
    [-24, 29.9, 'e'],
    [-24.5, 30.5, 'c'],
    [-23.9, 31.1, 'e'],
    [-24.4, 31.7, 'k'],
    [-23.7, 32.3, 'e'],
    [-24.1, 32.6, 'c'],
    [-23, 32.6, 'c'],
    [-23.5, 33.2, 'e'],
    [-22.6, 33.2, 's'],
    [-23.1, 33.8, 'c', 1],
    [-22.5, 34.4, 'e', 1],
    [-23.1, 35, 'p'],
    [-22.6, 35.6, 'e'],
    [-23.2, 36.2, 'n'],
    [-22.8, 36.8, 's'],
    [-23, 38.3, 's'],
    [-23.6, 38.9, 't'],
    [-23, 39.5, 'e'],
    [-23.6, 40.1, 'e', 1],
    [-23.1, 40.7, 'k'],
    [-23.7, 41.3, 'e'],
    [-23.2, 41.9, 'p'],
    [-23.8, 42.5, 'e'],
    [-23.3, 43.1, 'n'],
    [-23.9, 43.4, 'e'],
  ]);
  // the other faces are laid the same way, with no marked route
  face(WALL1, 'E', 0.4);
  face(WALL1, 'W', 0.4);
  face(WALL3, 'W', 9.4);
  face(TOWER, 'S', 26.6);
  for (const x of [65.6, 70, 74.4]) hold(V(x, 12.3, -12.9), V(0, 0, 0), 'bar', { t: V(0, 0, 1), hw: 2.4 });
  hold(V(48.5, 45.55, -24), V(0, 0, 0), 'bell', { t: V(0, 1, 0), hw: 0.3 });
  addLedges();

  const E = -Math.PI / 2,
    W = Math.PI / 2;
  checkpoints.push(
    { p: V(-4, 0, 0), yaw: E, r: 0, name: 'The causeway' },
    { p: V(34, 1, -2), yaw: -0.5, r: 5, name: 'First wall' },
    { p: V(39.5, 10, -13), yaw: E, r: 4.5, name: 'The long wall' },
    { p: V(80.5, 10, -10), yaw: -0.6, r: 5, name: 'Crimp face' },
    { p: V(87.6, 17.5, -15.4), yaw: 0, r: 2.6, name: 'The traverse' },
    { p: V(81, 26, -23.5), yaw: W, r: 5, name: 'Stepping spires' },
    { p: V(56.6, 28, -24), yaw: W, r: 2.4, name: 'Bell tower' },
  );
  coins.push(
    V(13.3, 2.2, 0),
    V(25.2, 1.1, 0),
    V(33.3, 9.3, -7.3),
    V(48.5, 11.9, -15.4),
    V(67.8, 12.9, -12.9),
    V(80.1, 15.6, -14.1),
    V(85.7, 21.4, -15.3),
    V(67.8, 28.9, -25),
    V(55.8, 38.6, -23),
  );
  // [min corner, max corner, tip id]
  tips.push(
    [V(-9, -1, -7), V(3, 4, 7), 'move'],
    [V(3, -1, -7), V(19, 5, 7), 'jump'],
    [V(19, -1, -4), V(28, 5, 4), 'slide'],
    [V(30, 0, -9), V(42, 3.4, 6), 'grip'],
    [V(30, 3.4, -9), V(42, 9.9, -6), 'climb'],
    [V(36, 9.8, -21), V(45, 13, -7), 'wallrun'],
    [V(53, 8.8, -17), V(63, 12, -8), 'swing'],
    [V(78, 9.5, -15), V(91, 12, -3), 'strength'],
    [V(78, 17.4, -16.5), V(91, 19, -14.5), 'traverse'],
    [V(83, 21, -16.5), V(86, 24, -14.5), 'dyno'],
    [V(76, 25.8, -31), V(91, 29, -16), 'spires'],
    [V(43, 43.8, -31), V(55, 48, -17), 'bell'],
  );
}

// Generator: yields between steps so the loading bar can move and the tab never freezes.
export function* build(scene) {
  const kit = makeKit(scene, rng(11)),
    { rock, stone, wood, iron, gold, tiles, shade, cyl, column, solid, block, arch, banner, string, pine } =
      kit;
  for (const b of boxes) {
    b.mesh = shade(
      new THREE.Mesh(
        rockBox(b),
        b.brick
          ? rockMaterial({ brick: true, top: b.y1, base: b.face + 0.5 })
          : b.mat === 'stone'
            ? stone
            : rock,
      ),
    );
    yield;
  }

  for (const h of holds) if (h.box) h.surface = h.box.mesh;
  yield* kit.layWalls();

  // poles
  for (const h of holds)
    if (h.type === 'bar') {
      const mid = h.p.clone();
      mid.z -= 0.4;
      cyl(0.035, 6.1, wood, mid, 'z');
      for (const z of [-15.6, -10.45]) cyl(0.055, 0.12, iron, V(h.p.x, h.p.y, z), 'z');
      const wrap = cyl(
        0.039,
        0.7,
        new THREE.MeshStandardMaterial({ color: 0xe8e2d8, roughness: 1 }),
        h.p.clone(),
        'z',
      );
      wrap.castShadow = false;
    }

  for (const [x, z, h] of [
    [-6, -4.6, 5],
    [-2, -4.6, 5],
    [2, -4.6, 2.3],
    [-6, 4.6, 5],
    [-2, 4.6, 3.1],
    [2, 4.6, 5],
  ])
    column(x, 0, z, h);
  block(-4, 4.97, -4.6, 5, 0.5, 1.05);
  arch(5.4, 0, 0, 3.2, 2.7, 0.9);
  block(3.6, 0, -4.3, 0.9, 0.5, 0.7, 0.5);
  block(0.3, 0, 5.1, 1.1, 0.45, 0.6, -0.3);
  for (const z of [-2.2, 2.2]) {
    block(25.25, 0.4, z, 1.0, 1.1, 0.8);
    solid(25.25, z, 0.4, 1.5, 0.45);
  }
  column(40.8, 1, 4.6, 4);
  column(37, 1, 4.6, 4);
  block(38.9, 4.97, 4.6, 5, 0.5, 1.05);
  column(33, 1, 4.6, 1.8);
  for (const z of [-28, -26, -20.2]) column(88.6, 26, z, z === -26 ? 2 : 4.2);
  column(88.7, 10, -5.2, 3.8);
  column(88.7, 10, -8.6, 2.2);
  yield;

  // summit temple and bell
  const tx = BELL.x,
    tz = BELL.z;
  for (const a of [-1, 1]) for (const b of [-1, 1]) column(tx + a * 2.5, 44, tz + b * 2.5, 4.4);
  block(tx, 48.35, tz, 6.3, 0.45, 6.3);
  const roof = (y, w, h) => {
    const n = 40,
      g = new THREE.PlaneGeometry(2, 2, n, n),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        z = p.getY(i),
        m = Math.max(Math.abs(x), Math.abs(z)),
        c = Math.min(Math.abs(x), Math.abs(z));
      const u = Math.abs(x) > Math.abs(z) ? z : x;
      p.setXYZ(
        i,
        x * w,
        y + h * Math.pow(1 - m, 1.7) + 0.35 * Math.pow(m * c, 3) + 0.035 * Math.sin(u * w * 16),
        -z * w,
      );
    }
    g.computeVertexNormals();
    const r = shade(new THREE.Mesh(g, tiles));
    r.position.set(tx, 0, tz);
  };
  roof(48.6, 4.4, 1.9);
  block(tx, 50, tz, 2.6, 0.9, 2.6);
  roof(50.8, 2.4, 2.2);
  const fin = shade(
    new THREE.Mesh(
      lathe(
        [
          [0, 0],
          [0.22, 0],
          [0.1, 0.2],
          [0.26, 0.45],
          [0.08, 0.7],
          [0.12, 0.85],
          [0.02, 1.6],
          [0, 1.6],
        ],
        20,
      ),
      gold,
    ),
  );
  fin.position.set(tx, 52.8, tz);
  const bell = kit.hangBell(tx, 48.2, tz);
  yield;

  banner(39.6, 9.2, -7.5, 1.3, 5.5, 0);
  banner(31.1, 9.2, -7.5, 1, 4.2, 0);
  banner(47, 16.4, -15.8, 1.5, 6, 0);
  banner(76, 16.6, -15.8, 1.2, 6, 0);
  banner(88.9, 25, -15.5, 1.2, 4.6, 0);
  banner(55.55, 42.6, -28.4, 1.5, 9, Math.PI / 2);
  banner(55.55, 42.6, -19.6, 1.5, 9, Math.PI / 2);
  banner(82, -1, -3.75, 2, 8, 0);
  string(V(2, 5, 4.6), V(37, 5, 4.6), 3, 46);
  string(V(-6, 5, -4.6), V(-6, 5, 4.6), 1.2, 14);
  string(V(41.5, 10.2, -9), V(53.5, 9.2, -9.4), 2, 20);
  string(V(88.6, 30, -20.2), V(tx + 3, 48.6, tz + 3), 6, 60);
  string(V(40.8, 5, 4.6), V(88.7, 13.6, -5.2), 6, 64);
  kit.hangCloth();
  yield;

  // lantern shrines mark checkpoints
  checkpoints.forEach((c, i) => {
    if (!i) return;
    const off = { 1: [-3, 1.6], 2: [1.7, 3.6], 3: [-1.6, 4.6], 4: [1.9, 0.2], 5: [-2, 5], 6: [0.4, -3.4] }[i];
    kit.lantern(c, c.p.x + off[0], c.p.y, c.p.z + off[1]);
  });
  const coinMeshes = kit.hangCoins(coins);

  pine(-7, 0, 5.2, 1.5, 0.4);
  pine(15.9, 0, -2.2, 1.05, -0.6);
  pine(31, 1, 3.6, 1.25, 2.6);
  pine(41, 10, -18.6, 1.6, -0.2);
  pine(31.5, 10, -10, 1.3, 2);
  pine(61, 9, -10, 1.1, 0.7);
  pine(88.8, 10, -12.6, 1.3, 0.3);
  pine(79.3, 26, -29, 1.7, 2.6);
  pine(87, 26, -28.8, 1.4, 0.2);
  pine(44.4, 44, -19.2, 1.4, 1.6);
  pine(44.2, 44, -29, 1.2, 3.4);
  pine(71, 17.4, -17.6, 1.5, 1);
  kit.growPines();
  yield;
  kit.growGrass(boxes.filter(b => !b.hidden && b.grass));
  yield;
  yield* kit.spires(40, -12, a => [Math.cos(a) > 0.4 && Math.sin(a) > 0 ? 90 : 0, 0]);
  return { bell, coinMeshes };
}
