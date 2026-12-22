// Scenery both courses are built from: weathered rock, columns, cloth, pines, grass and the spires on the horizon.
import * as THREE from 'three';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addBox, walls } from './world.js';
import { buildWall } from './brickwall.js';
import { rockMaterial, windMaterial } from './gfx.js';
import { noise3, fbm } from './noise.js';
import { V } from './maths.js';

// A box of rock, eroded into the cloud below `face`.
export function rockBox(b) {
  if (b.brick) {
    const k = s => (b.brick.includes(s) ? 0.35 : 0);
    b = { ...b, x0: b.x0 + k('W'), x1: b.x1 - k('E'), z0: b.z0 + k('N'), z1: b.z1 - k('S') };
  } // make room for the modelled bricks
  const sx = b.x1 - b.x0,
    sz = b.z1 - b.z0,
    low = b.y0 < -20 ? -31 : b.y0,
    sy = b.y1 - low;
  const step = b.face < b.y1 - 1.5 ? 0.46 : 0.62,
    n = v => Math.max(2, Math.min(90, Math.round(v / step)));
  let g = new THREE.BoxGeometry(sx, sy, sz, n(sx), n(sy), n(sz));
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position,
    cx = (b.x0 + b.x1) / 2,
    cz = (b.z0 + b.z1) / 2,
    r = 0.14;
  const hx = sx / 2,
    hz = sz / 2,
    slab = b.slab && b.y1 - b.slab;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i),
      y = p.getY(i) + (b.y1 + low) / 2,
      z = p.getZ(i);
    const top = y > b.y1 - 1e-3,
      side = Math.abs(x) > hx - 1e-3 || Math.abs(z) > hz - 1e-3;
    // round the corners
    const qx = Math.max(-hx + r, Math.min(hx - r, x)),
      qz = Math.max(-hz + r, Math.min(hz - r, z)),
      qy = Math.min(b.y1 - r, y);
    const dx = x - qx,
      dy = y - qy,
      dz = z - qz,
      l = Math.hypot(dx, dy, dz);
    if (l > 1e-4) {
      x = qx + (dx / l) * r;
      y = qy + (dy / l) * r;
      z = qz + (dz / l) * r;
    }
    const wx = x + cx,
      wz = z + cz;
    if (top && !side) y += (noise3(wx * 0.9, 5, wz * 0.9) - 0.5) * 0.05;
    if (side) {
      const strata = noise3(3, y * 1.7, 9) * 0.5 + noise3(wx * 0.5, y * 3.1, wz * 0.5) * 0.5;
      const lumps = fbm(wx * 0.55, y * 0.4, wz * 0.55);
      let inset = b.lintel
        ? strata * 0.06
        : (strata * 0.1 + lumps * 0.12 - 0.05) * Math.min(1, (b.y1 - y) * 2 + 0.15);
      if (b.brick && y > b.face) inset = strata * 0.015;
      else if (!b.lintel && !b.slab && y > b.face - 1) {
        // buttresses and fissures
        const u =
            noise3(wx * 0.42 + 7, y * 0.07, wz * 0.42) * 0.7 + noise3(wx * 1.3, y * 0.16 + 4, wz * 1.3) * 0.3,
          step = (Math.round(u * 5) / 5) * 0.6 + u * 0.4;
        inset +=
          Math.max(0, 0.62 - step) * (b.relief ?? 2.4) * Math.min(1, Math.max(0, (b.y1 - y - 0.25) / 1.4));
      }
      if (slab !== undefined && y > slab) inset = strata * 0.05;
      else if (y < b.face) {
        // eroded below the playable part
        const depth = b.face - y,
          reach = Math.min(hx, hz);
        inset +=
          Math.min(1, depth / 7) *
            reach *
            (0.62 * fbm(wx * 0.13, y * 0.09, wz * 0.13) + 0.22 * strata) *
            0.95 +
          (b.slab ? 0.35 : 0);
        inset -= Math.max(0, depth - 16) * 0.12;
      }
      const m = Math.max(Math.abs(x) / hx, Math.abs(z) / hz) || 1,
        ex = Math.abs(x) / hx >= m - 0.02,
        ez = Math.abs(z) / hz >= m - 0.02;
      if (ex) x -= Math.sign(x) * inset;
      if (ez) z -= Math.sign(z) * inset;
    }
    p.setXYZ(i, x + cx, y, z + cz);
  }
  g.computeVertexNormals();
  return g;
}

export const tube = (pts, r, seg = 24, rad = 8) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, rad);
export const lathe = (pts, n) =>
  new THREE.LatheGeometry(
    pts.map(a => new THREE.Vector2(...a)),
    n,
  );

export function makeKit(scene, R) {
  const rock = rockMaterial(),
    stone = rockMaterial({ blocks: true, moss: 0.75 }),
    brickwork = rockMaterial({ wall: true, moss: 0 }),
    plaster = rockMaterial({ moss: 0.4, tint: 0xfff1e2 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a4a2c, roughness: 0.65 }),
    iron = new THREE.MeshStandardMaterial({ color: 0x3b3230, roughness: 0.45, metalness: 0.8 });
  const gold = new THREE.MeshStandardMaterial({
      color: 0xffb648,
      roughness: 0.25,
      metalness: 1,
      emissive: 0x5a2c04,
    }),
    tiles = new THREE.MeshStandardMaterial({ color: 0xb5301c, roughness: 0.6, side: THREE.DoubleSide });
  const shade = m => {
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  const cyl = (r, l, m, p, axis) => {
    const c = shade(new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 16), m));
    c.position.copy(p);
    if (axis === 'z') c.rotation.x = Math.PI / 2;
    if (axis === 'x') c.rotation.z = Math.PI / 2;
    return c;
  };

  // columns, arches and broken masonry
  const colGeo = h => {
    const pts = [
        [0.52, 0],
        [0.52, 0.18],
        [0.44, 0.22],
        [0.46, 0.34],
        [0.36, 0.42],
      ],
      N = 10;
    for (let i = 0; i <= N; i++) pts.push([0.36 - 0.05 * (i / N) ** 1.6, 0.42 + (h - 1) * (i / N)]);
    pts.push([0.36, h - 0.5], [0.46, h - 0.32], [0.5, h - 0.3], [0.5, h - 0.02], [0, h]);
    const g = lathe(pts, 48),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < 0.44 || y > h - 0.55) continue;
      const a = Math.atan2(p.getZ(i), p.getX(i)),
        k = 1 - 0.07 * Math.abs(Math.sin(a * 8));
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    return g;
  };
  const solid = (x, z, y0, y1, w) => addBox(x - w, x + w, z - w, z + w, y1, { bottom: y0, hidden: true });
  const column = (x, y, z, h) => {
    const m = shade(new THREE.Mesh(colGeo(h), plaster));
    m.position.set(x, y - 0.03, z);
    solid(x, z, y, y + h, 0.38);
  };
  const block = (x, y, z, sx, sy, sz, ry = 0) => {
    const m = shade(new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz, 4, 4, 4), stone)),
      p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 1 - 0.05 * noise3(p.getX(i) * 9 + x, p.getY(i) * 9, p.getZ(i) * 9 + z);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    m.geometry.computeVertexNormals();
    m.position.set(x, y + sy / 2, z);
    m.rotation.y = ry;
    return m;
  };
  const arch = (x, y, z, w, h, d) => {
    const s = new THREE.Shape(),
      t = 0.55,
      r = w / 2;
    s.moveTo(-r - t, 0);
    s.lineTo(-r, 0);
    s.lineTo(-r, h);
    s.absarc(0, h, r, Math.PI, 0, true);
    s.lineTo(r, 0);
    s.lineTo(r + t, 0);
    s.lineTo(r + t, h + r + 0.55);
    s.lineTo(-r - t, h + r + 0.55);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, {
      depth: d,
      bevelEnabled: true,
      bevelSize: 0.04,
      bevelThickness: 0.04,
      bevelSegments: 1,
      curveSegments: 20,
    });
    g.translate(0, 0, -d / 2);
    g.rotateY(Math.PI / 2);
    const m = shade(new THREE.Mesh(g, stone));
    m.position.set(x, y, z);
    solid(x, z - r - t / 2, y, y + h, t / 2);
    solid(x, z + r + t / 2, y, y + h, t / 2);
  };

  // cloth: long banners and strings of pennants, vermilion against the stone
  const cloth = windMaterial(
    { color: 0xffffff, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide },
    'float sw=1.-uv.y;transformed+=normal*(sin(uT*2.1+position.y*1.6+modelMatrix[3].x)*.22+sin(uT*4.7+position.y*3.1+position.x*2.)*.07)*sw;',
  );
  const red = new THREE.Color(0xc4301a),
    cream = new THREE.Color(0xf1e3cb);
  const banner = (x, y, z, w, h, ry) => {
    const g = new THREE.PlaneGeometry(w, h, 8, 28);
    g.translate(0, -h / 2, 0);
    const p = g.attributes.position,
      c = [];
    for (let i = 0; i < p.count; i++) {
      const v = -p.getY(i) / h,
        u = (Math.abs(p.getX(i)) / w) * 2;
      if (v > 0.99) p.setY(i, p.getY(i) + (1 - u) * w * 0.4);
      const k =
        (v > 0.05 && v < 0.075) ||
        (Math.abs(v - 0.3) < 0.5 &&
          Math.hypot(u, (((v - 0.32) * h) / w) * 2) < 0.62 &&
          Math.hypot(u, (((v - 0.32) * h) / w) * 2) > 0.4)
          ? cream
          : red;
      c.push(k.r, k.g, k.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    const m = shade(new THREE.Mesh(g, cloth));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    const rod = shade(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, w + 0.3, 8), wood));
    rod.position.set(x, y, z);
    rod.rotation.set(0, ry, Math.PI / 2, 'YXZ');
  };
  const pennants = [],
    lines = [];
  const string = (a, b, sag, n) => {
    const at = t =>
      a
        .clone()
        .lerp(b, t)
        .add(V(0, -sag * 4 * t * (1 - t), 0));
    lines.push(
      tube(
        Array.from({ length: 9 }, (_, i) => at(i / 8)),
        0.012,
        24,
        4,
      ),
    );
    for (let i = 1; i < n; i++) {
      const p = at(i / n),
        d = at((i + 0.5) / n)
          .sub(p)
          .setLength(0.14),
        g = new THREE.BufferGeometry(),
        k = i % 3 ? red : cream;
      g.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          [p.x - d.x, p.y, p.z - d.z, p.x + d.x, p.y, p.z + d.z, p.x, p.y - 0.42, p.z],
          3,
        ),
      );
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0.5, 0], 2));
      g.setAttribute(
        'color',
        new THREE.Float32BufferAttribute([k.r, k.g, k.b, k.r, k.g, k.b, k.r, k.g, k.b], 3),
      );
      g.computeVertexNormals();
      pennants.push(g);
    }
  };
  const hangCloth = () => {
    shade(new THREE.Mesh(mergeGeometries(pennants), cloth));
    shade(new THREE.Mesh(mergeGeometries(lines), iron));
  };

  // a stone lantern; its flame is lit when the checkpoint is reached
  const stand = mergeGeometries([
    lathe(
      [
        [0, 0],
        [0.2, 0],
        [0.2, 0.08],
        [0.09, 0.14],
        [0.08, 0.5],
        [0.2, 0.58],
        [0.2, 0.62],
        [0, 0.62],
      ],
      6,
    ),
    lathe(
      [
        [0, 1.12],
        [0.05, 1.1],
        [0.08, 1],
        [0.3, 0.88],
        [0.28, 0.85],
        [0, 0.85],
      ],
      6,
    ),
  ]);
  const lantern = (c, x, y, z) => {
    shade(new THREE.Mesh(stand, plaster)).position.set(x, y, z);
    c.flame = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0x55443a }),
    );
    c.flame.position.set(x, y + 0.74, z);
    c.flame.scale.y = 1.3;
    scene.add(c.flame);
  };
  const coin = mergeGeometries([
    new THREE.TorusGeometry(0.17, 0.035, 10, 32),
    new THREE.SphereGeometry(0.07, 14, 10),
  ]);
  const hangCoins = coins =>
    coins.map(p => {
      const m = new THREE.Mesh(coin, gold);
      m.position.copy(p);
      m.castShadow = true;
      scene.add(m);
      return m;
    });

  function* layWalls() {
    for (const w of walls) {
      const { geometry, loose } = buildWall(w);
      shade(new THREE.Mesh(geometry, brickwork));
      for (const [{ hold: h }, g] of loose) {
        h.mesh = shade(new THREE.Mesh(g, brickwork));
        h.home = h.p.clone();
        h.mesh.position.copy(h.p);
      }
      yield;
    }
  }
  const hangBell = (x, y, z) => {
    const bell = new THREE.Group();
    bell.position.set(x, y, z);
    scene.add(bell);
    const bronze = new THREE.Mesh(
      lathe(
        [
          [0, -0.15],
          [0.18, -0.16],
          [0.34, -0.3],
          [0.4, -0.6],
          [0.44, -1],
          [0.62, -1.35],
          [0.66, -1.42],
          [0.58, -1.42],
          [0.36, -1],
          [0.3, -0.5],
          [0, -0.4],
        ],
        40,
      ),
      new THREE.MeshStandardMaterial({ color: 0xc08a3e, roughness: 0.32, metalness: 1 }),
    );
    const rope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.03, 2.2, 8),
      new THREE.MeshStandardMaterial({ color: 0xc63a22, roughness: 1 }),
    );
    rope.position.y = -1.9;
    bronze.castShadow = rope.castShadow = true;
    bell.add(bronze, rope);
    return bell;
  };

  // wind-shaped pines
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x4a2f24, roughness: 1 }),
    groves = new Map(); // one mesh per grove, so groves can be culled apart
  const pine = (x, y, z, s, lean, grove = '') => {
    if (!groves.has(grove)) groves.set(grove, [[], []]);
    const [trunks, tufts] = groves.get(grove);
    const dir = V(Math.cos(lean), 0, Math.sin(lean)),
      at = (h, o) =>
        V(x, y, z)
          .addScaledVector(dir, o * s)
          .add(V(0, h * s, 0));
    trunks.push(
      tube([at(-0.2, 0), at(0.7, 0.12), at(1.6, 0.02), at(2.4, 0.5), at(3.1, 0.8)], 0.11 * s, 20, 8),
    );
    for (const [h, o, w] of [
      [3.2, 0.85, 1],
      [2.55, 1.5, 0.85],
      [2.1, -0.55, 0.75],
      [1.6, 0.95, 0.6],
    ]) {
      const c = at(h, o);
      trunks.push(tube([at(h - 0.7, o * 0.3), at(h - 0.2, o * 0.7), c], 0.045 * s, 8, 6));
      for (let i = 0; i < 95; i++) {
        const a = R() * 6.28,
          r = Math.sqrt(R()) * w * s,
          q = V(
            c.x + Math.cos(a) * r,
            c.y + (R() * 0.34 * (1 - (r / w / s) ** 2) + 0.02) * s,
            c.z + Math.sin(a) * r,
          );
        tufts.push([q, (0.13 + R() * 0.13) * s, R()]);
      }
    }
  };
  const M = new THREE.Matrix4(),
    Q = new THREE.Quaternion(),
    EU = new THREE.Euler(),
    C = new THREE.Color();
  const growPines = () => {
    const leafMat = windMaterial(
      { roughness: 0.9, flatShading: false },
      'transformed.y+=sin(uT*1.7+instanceMatrix[3].x*2.+instanceMatrix[3].z)*.18;transformed.x+=sin(uT*2.3+instanceMatrix[3].z*2.)*.12;',
    );
    const spike = [];
    for (let i = 0; i < 9; i++) {
      const g = new THREE.ConeGeometry(0.16, 1.5, 3, 1, true);
      g.translate(0, 0.6, 0);
      g.rotateZ(i ? 0.95 : 0);
      g.rotateY(i * 0.785);
      spike.push(g);
    }
    const tuft = mergeGeometries(spike);
    for (const [trunks, tufts] of groves.values()) {
      shade(new THREE.Mesh(mergeGeometries(trunks), barkMat));
      const inst = shade(new THREE.InstancedMesh(tuft, leafMat, tufts.length));
      tufts.forEach(([p, s, r], i) => {
        Q.setFromAxisAngle(V(0, 1, 0), r * 6);
        inst.setMatrixAt(i, M.compose(p, Q, V(s, s * 0.8, s)));
        inst.setColorAt(i, C.setHSL(0.24 + r * 0.05, 0.36, 0.13 + r * 0.11));
      });
    }
  };

  // grass, thickest along edges and in drifts. areas: { x0, x1, z0, z1, y1, grass }
  const blade = new THREE.BufferGeometry();
  blade.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.34, 0.5, 0.1, 0.34, 0.5, 0.1, 0, 1, 0.42], 3),
  );
  blade.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute([0, 1, 0.2, 0, 1, 0.2, 0, 1, 0.2, 0, 1, 0.2, 0, 1, 0.2], 3),
  );
  blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  const grassMat = windMaterial(
    { roughness: 1, side: THREE.DoubleSide },
    'float gs=sin(uT*2.2+instanceMatrix[3].x*.9+instanceMatrix[3].z*.7)+.5*sin(uT*5.1+instanceMatrix[3].x*3.);transformed.z+=gs*.16*position.y*position.y;',
  );
  const growGrass = areas => {
    const spots = [];
    for (const b of areas) {
      const n = (b.x1 - b.x0) * (b.z1 - b.z0) * 95 * b.grass;
      for (let i = 0; i < n; i++) {
        const x = b.x0 + 0.1 + R() * (b.x1 - b.x0 - 0.2),
          z = b.z0 + 0.1 + R() * (b.z1 - b.z0 - 0.2);
        const e = Math.min(x - b.x0, b.x1 - x, z - b.z0, b.z1 - z),
          k = fbm(x * 0.5, 2, z * 0.5) + Math.max(0, 0.5 - e) * 0.3;
        if (k > 0.54 && R() < (k - 0.5) * 5) spots.push([x, (b.y ? b.y(x, z) : b.y1) - 0.02, z, k]);
      }
    }
    const grass = new THREE.InstancedMesh(blade, grassMat, spots.length);
    spots.forEach(([x, y, z, k], i) => {
      Q.setFromEuler(EU.set((R() - 0.5) * 0.5, R() * 6.28, (R() - 0.5) * 0.5));
      const s = 0.12 + R() * 0.2 + (k - 0.5) * 0.5;
      grass.setMatrixAt(i, M.compose(V(x, y, z), Q, V(0.022, s, s)));
      grass.setColorAt(i, C.setHSL(0.13 + R() * 0.07, 0.45, 0.22 + R() * 0.16));
    });
    grass.receiveShadow = true;
    scene.add(grass);
  };

  // distant spires, in five shapes. `aside` moves the near ones out of the way of the opening view
  function* spires(cx, cz, aside, { tall = 1, each = 13 } = {}) {
    for (let v = 0; v < 5; v++) {
      const g = new THREE.CylinderGeometry(1, 1, 1, 30, 58, false);
      g.deleteAttribute('uv');
      g.deleteAttribute('normal');
      const gm = mergeVertices(g, 1e-4),
        p = gm.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i) + 0.5,
          a = Math.atan2(p.getZ(i), p.getX(i)),
          r0 = Math.hypot(p.getX(i), p.getZ(i));
        const X = Math.cos(a),
          Z = Math.sin(a),
          n = fbm(X * 1.3 + v * 9, y * 4, Z * 1.3),
          s = noise3(v, y * 34, 1) * 0.6 + noise3(X * 2, y * 60, Z * 2) * 0.4;
        const cr = fbm(X * 5 + v, y * 2, Z * 5);
        const r =
          r0 *
          (0.62 + n * 0.75 - s * 0.12 - Math.abs(cr - 0.5) * 0.5) *
          (1 - 0.25 * y) *
          Math.min(1, Math.pow(Math.max(0, 1 - y) * 14, 0.5) + 0.32);
        p.setXYZ(i, X * r, y + (n - 0.5) * 0.05 * (y > 0.97 ? 1 : 0), Z * r);
      }
      gm.computeVertexNormals();
      const im = new THREE.InstancedMesh(gm, rock, each);
      for (let i = 0; i < each; i++) {
        const near = i < 3,
          a = R() * 6.28 + v,
          d = near ? 75 + R() * 60 : 140 + R() * R() * 900,
          w = near ? 7 + R() * 8 : 14 + R() * 34 + d * 0.02;
        const [mx, mz] = near ? aside(a, d) : [0, 0],
          x = cx + Math.cos(a) * d + mx,
          z = cz + Math.sin(a) * d + mz,
          h = ((near ? 45 : 60) + R() * (near ? 40 : 95)) * tall + d * 0.05;
        im.setMatrixAt(
          i,
          M.compose(V(x, -46, z), Q.setFromAxisAngle(V(0, 1, 0), R() * 6), V(w, h, w * (0.7 + R() * 0.5))),
        );
      }
      im.frustumCulled = false;
      scene.add(im);
      yield;
    }
  }
  return {
    rock,
    stone,
    wood,
    iron,
    gold,
    tiles,
    shade,
    cyl,
    column,
    solid,
    block,
    arch,
    banner,
    string,
    hangCloth,
    lantern,
    hangCoins,
    layWalls,
    hangBell,
    pine,
    growPines,
    growGrass,
    spires,
    cloth,
  };
}
