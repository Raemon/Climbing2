import * as THREE from 'three';
import * as gfx from './gfx.js';
import { buildLevel, holds, checkpoints, coins, tips, course } from './level.js';
import { clean, freshSeed } from './tower.js';
import { Player } from './player.js';
import { loadClimber, ClimberBody } from './body.js';
import { Pose } from './pose.js';
import { store } from './store.js';
import { V, clamp } from './maths.js';
import { sfx, startAudio, setVolume, audioFrame } from './audio.js';

const $ = id => document.getElementById(id);
const failWith = id => {
  $('load').hidden = true;
  $(id).hidden = false;
};
const TOUCH = matchMedia('(pointer: coarse)').matches,
  CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const progress = f => {
  $('load').style.setProperty('--p', f);
};
const breathe = () => new Promise(r => setTimeout(r));

const climberFiles = loadClimber('assets/');
climberFiles.catch(() => {}); // fetched while the level is being built, awaited below
let renderer;
try {
  renderer = gfx.makeRenderer($('view'));
} catch {
  failWith('noWebgl');
  throw new Error('WebGL2 unavailable');
}
const scene = new THREE.Scene(),
  camera = new THREE.PerspectiveCamera(78, 1, 0.04, 2600);
scene.fog = new THREE.Fog(0xffffff); // switches on the atmosphere patch in gfx.js
const sky = gfx.makeSky(),
  clouds = gfx.makeClouds();
scene.add(sky, clouds);
scene.environment = gfx.bakeEnvironment(renderer);
scene.environmentIntensity = 0.62;
const sun = new THREE.DirectionalLight(0xffc795, 5.2);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 190 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.035;
scene.add(sun, sun.target);
// A second, tight shadow map follows the climber so fingers, bricks and muscles cast crisp shadows. It adds no light of its own.
const near = new THREE.DirectionalLight(0xffffff, 0);
near.castShadow = true;
near.shadow.mapSize.set(2048, 2048);
Object.assign(near.shadow.camera, { left: -1.7, right: 1.7, top: 1.7, bottom: -1.7, near: 1, far: 60 });
near.shadow.bias = -0.0006;
near.shadow.normalBias = 0.006;
scene.add(near, near.target);
const post = gfx.makePost(renderer, scene, camera);

// ---------- build, in slices ----------
progress(0.35);
let level;
{
  const it = buildLevel(scene);
  let i = 0,
    r,
    last = performance.now();
  while (!(r = it.next()).done) {
    i++;
    if (performance.now() - last > 30) {
      progress(0.35 + Math.min(1, i / course.steps) * 0.4);
      await breathe();
      last = performance.now();
    }
  }
  level = r.value;
}
const climber = await climberFiles
    .then(d => new ClimberBody(d.data, d.skin, d.detail, !TOUCH))
    .catch(e => {
      failWith('offline');
      throw e;
    }),
  pose = new Pose(climber);
scene.add(climber.root);
progress(0.8);
await breathe();

// ---------- particles, dust and birds ----------
const N = 360,
  puff = { i: 0, p: new Float32Array(N * 3), v: new Float32Array(N * 3), a: new Float32Array(N * 4) };
const pg = new THREE.BufferGeometry();
pg.setAttribute('position', new THREE.BufferAttribute(puff.p, 3));
pg.setAttribute('a', new THREE.BufferAttribute(puff.a, 4));
const points = new THREE.Points(
  pg,
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { px: { value: 1 } },
    vertexShader:
      'attribute vec4 a;uniform float px;varying vec4 A;void main(){A=a;vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=a.y*(a.z>.5?1.:1.+(1.-a.x)*2.5)*px/max(.2,-p.z);gl_Position=a.x>0.?projectionMatrix*p:vec4(9.);}',
    fragmentShader:
      'varying vec4 A;void main(){float d=length(gl_PointCoord-.5)*2.;bool rock=A.z>.5;if(rock&&d>.8)discard;gl_FragColor=rock?vec4(.42,.2,.13,1.):vec4(1.25,1.12,1.,(1.-d)*(1.-d)*A.x*.34);}',
  }),
);
points.frustumCulled = false;
points.renderOrder = 9;
scene.add(points);
function burst(at, n, power, size, kind = 0) {
  for (let k = 0; k < n; k++) {
    const i = puff.i++ % N;
    puff.p.set(
      [at.x + (Math.random() - 0.5) * 0.16, at.y + Math.random() * 0.05, at.z + (Math.random() - 0.5) * 0.16],
      i * 3,
    );
    puff.v.set(
      [(Math.random() - 0.5) * power, Math.random() * power * 0.6, (Math.random() - 0.5) * power],
      i * 3,
    );
    puff.a.set([1, size * (0.5 + Math.random()), kind, 0.5 + Math.random() * 0.8], i * 4);
  }
}
const moteGeo = new THREE.BufferGeometry();
moteGeo.setAttribute(
  'position',
  new THREE.BufferAttribute(
    Float32Array.from({ length: 900 }, () => Math.random() * 24),
    3,
  ),
);
const motes = new THREE.Points(
  moteGeo,
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { t: gfx.time, px: points.material.uniforms.px },
    vertexShader:
      'uniform float t,px;varying float f;void main(){vec3 q=position+vec3(t*.7,sin(t*.5+position.x)*.6,t*.3);q=mod(q-cameraPosition,24.)-12.;f=smoothstep(12.,5.,length(q))*smoothstep(.4,1.5,length(q))*(.5+.5*sin(t*2.+position.y*9.));vec4 p=viewMatrix*vec4(q+cameraPosition,1.);gl_Position=projectionMatrix*p;gl_PointSize=clamp(.022*px/-p.z,1.,6.);}',
    fragmentShader:
      'varying float f;void main(){gl_FragColor=vec4(vec3(1.5,.95,.5)*f*smoothstep(.5,.0,length(gl_PointCoord-.5)),1.);}',
  }),
);
motes.frustumCulled = false;
motes.renderOrder = 8;
scene.add(motes);
const bg = new THREE.InstancedBufferGeometry();
bg.setAttribute(
  'position',
  new THREE.Float32BufferAttribute(
    [
      0, 0, 0.5, 0, 0, -0.45, 1, 0, -0.1, 0, 0, 0.5, -1, 0, -0.1, 0, 0, -0.45, 1, 0, -0.1, 0.25, 0, -0.3, 2,
      0, -0.55, -1, 0, -0.1, -2, 0, -0.55, -0.25, 0, -0.3,
    ],
    3,
  ),
);
bg.setAttribute(
  's',
  new THREE.InstancedBufferAttribute(
    Float32Array.from({ length: 34 * 4 }, () => Math.random()),
    4,
  ),
);
bg.instanceCount = 34;
const birds = new THREE.Mesh(
  bg,
  new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { t: gfx.time, at: { value: course.birds } },
    vertexShader:
      'attribute vec4 s;uniform float t;uniform vec3 at;void main(){float a=t*(.10+s.x*.03)+s.y*1.1+floor(s.z*3.)*2.1,r=26.+s.x*22.;vec3 p=position*.36;p.y+=abs(position.x)*sin(t*(6.+s.w*2.)+s.y*20.)*.16*smoothstep(-.3,.5,sin(t*.5+s.w*6.));float c=cos(a),n=sin(a);p=vec3(p.x*c-p.z*n,p.y,p.x*n+p.z*c);p+=at+vec3(c*r,s.w*26.+sin(t*.3+s.x*9.)*2.,n*r);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}',
    fragmentShader: 'void main(){gl_FragColor=vec4(.10,.075,.09,1.);}',
  }),
);
birds.frustumCulled = false;
scene.add(birds);
// ---------- settings ----------
const opt = {
  sens: 1,
  vol: 0.8,
  quality: 'auto',
  hold: false,
  invert: false,
  third: false,
  ...store.get('opt', {}),
};
let scale = TOUCH ? 0.8 : 1,
  tier = -1;
function applyQuality() {
  const q = opt.quality,
    t = q === 'low' ? 0 : q === 'high' ? 2 : TOUCH || scale < 0.72 ? 1 : 2;
  const dpr =
    Math.min(devicePixelRatio || 1, t === 2 ? 1.75 : t === 1 ? 1.25 : 0.8) * (q === 'auto' ? scale : 1);
  if (t !== tier) {
    tier = t;
    post.useAO = t > 0;
    post.setSamples(t === 2 ? 4 : t === 1 ? 2 : 0);
    const s = [1024, 1536, 3072][t],
      n2 = [1024, 1024, 2048][t];
    if (near.shadow.mapSize.x !== n2) {
      near.shadow.mapSize.set(n2, n2);
      near.shadow.map?.dispose();
      near.shadow.map = null;
    }
    if (sun.shadow.mapSize.x !== s) {
      sun.shadow.mapSize.set(s, s);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
  }
  const w = innerWidth,
    h = innerHeight;
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  post.setSize(Math.max(2, (w * dpr) | 0), Math.max(2, (h * dpr) | 0));
  camera.aspect = w / h;
  points.material.uniforms.px.value = h * dpr * 0.62;
}
addEventListener('resize', applyQuality);

// ---------- game state ----------
const S = {
  mode: 'title',
  time: 0,
  fade: 0,
  dead: 0,
  speed: 0,
  roll: 0,
  shake: 0,
  back: 0,
  boom: 1,
  beat: 0,
  bell: 0,
  bellV: 0,
  tip: '',
  toast: 0,
};
const player = new Player(event, course.drop),
  best = () => store.get(course.key('best'), null);
const clockText = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  S.toast = 2.8;
}
function event(e, d) {
  if (e === 'grab') {
    const small = d.hold.depth < 0.09;
    sfx.grab(small);
    burst(d.point, small ? 6 : 12, 0.9, 0.1);
    S.shake = 0.25;
    if (d.hold.type === 'bell') S.bellV = 3;
    navigator.vibrate?.(12);
  }
  if (e === 'release') {
    if (d.why === 'slip') {
      sfx.crumble();
      S.shake = 0.8;
    } else sfx.release();
    if (!opt.hold && d.why !== 'open') input.latch[d.hand] = d.why === 'leap';
  }
  if (e === 'leap' && !opt.hold) input.latch = [true, true]; // both hands reach for the next hold
  if (e === 'mantle') input.latch = [false, false];
  if (e === 'jump' || e === 'leap') sfx.jump();
  if (e === 'land') {
    sfx.land(d.v);
    pose.dip = Math.min(0.3, d.v * 0.021);
    if (d.v > 6) burst(player.pos, 10, 1.6, 0.16);
  }
  if (e === 'mantle') {
    sfx.mantle();
    burst(d.point, 6, 0.7, 0.1);
  }
  if (e === 'slide') {
    sfx.slide();
    burst(player.pos, 12, 1.4, 0.16);
  }
  if (e === 'crumble') {
    sfx.crumble();
    d.hold.mesh.visible = false;
    burst(d.hold.p, 26, 2.4, 0.05, 1);
    burst(d.hold.p, 14, 1.2, 0.2);
  }
  if (e === 'restore') {
    d.hold.mesh.visible = true;
  }
  if (e === 'checkpoint') {
    sfx.checkpoint();
    toast(checkpoints[d.i].name);
    light(d.i);
    save();
  }
  if (e === 'coin') {
    sfx.coin();
    level.coinMeshes[d.i].visible = false;
    burst(coins[d.i], 14, 1.6, 0.09);
  }
  if (e === 'fall' && !S.dead && S.mode === 'play') {
    S.dead = 1;
    sfx.fall();
  }
  if (e === 'finish') {
    sfx.finish();
    S.mode = 'won';
    setTimeout(win, 2600);
  }
}
const light = n =>
  checkpoints.forEach((c, i) =>
    c.flame?.material.color.setRGB(...(i <= n ? [7, 3.2, 1] : [0.09, 0.06, 0.05])),
  );
// The run is also kept in this browser, because Ctrl+W (crouch plus run) closes the tab on Windows and Linux.
const keepSeed = seed => {
  if (seed) store.set('seed', seed);
};
const save = () => {
  if (player.cp) {
    store.set(course.key('run'), { cp: player.cp, time: S.time, got: [...player.got] });
    store.set('course', course.id);
    keepSeed(course.seed);
  }
  snapshot();
}; // an unfinished tower is the one you come back to
function restore(d) {
  reset();
  player.cp = Math.max(0, Math.min(checkpoints.length - 1, d.cp | 0));
  player.got = new Set(d.got || []);
  toCheckpoint();
  S.time = +d.time || 0;
  light(player.cp);
  player.got.forEach(i => {
    if (level.coinMeshes[i]) level.coinMeshes[i].visible = false;
  });
}
addEventListener('beforeunload', e => {
  if (S.mode === 'play' && player.cp) e.preventDefault();
});
const snapshot = () =>
  window.claude?.hot?.snapshot?.(() => ({
    course: course.key(''),
    cp: player.cp,
    time: S.time,
    got: [...player.got],
    playing: S.mode === 'play' || S.mode === 'pause',
  }));
function win() {
  store.set(course.key('run'), null);
  if (course.seed) store.set('seed', null);
  const b = best(),
    t = S.time,
    rec = b === null || t < b;
  if (rec) store.set(course.key('best'), t);
  document.exitPointerLock?.();
  show('won');
  $('wtime').textContent = clockText(t);
  $('wcoins').textContent = `${player.got.size}/${coins.length}`;
  $('wbest').textContent = rec ? 'New' : clockText(b);
}
function toCheckpoint() {
  player.respawn();
  prev.copy(player.pos);
  input.latch = [false, false];
  pose.first = true;
}

function reset() {
  player.cp = 0;
  player.got.clear();
  player.done = false;
  toCheckpoint();
  S.time = 0;
  S.dead = 0;
  light(0);
  level.coinMeshes.forEach(m => (m.visible = true));
}
function show(id) {
  for (const k of ['title', 'pause', 'won']) $(k).hidden = k !== id;
  document.body.classList.toggle('playing', !id);
  if (id === 'pause' || id === 'title')
    (id === 'title' ? $('title') : $('pause')).querySelector('.opts').append($('opts'));
}
function play(fresh) {
  if (leaving) return; // the click that confirms a typed name also lands on Start
  if (fresh) {
    reset();
    store.set(course.key('run'), null);
  }
  startAudio();
  setVolume(opt.vol);
  S.mode = 'play';
  show(null);
  save();
  $('view').focus();
  if (!TOUCH) capture();
}
// Capturing the mouse recentres it, which browsers report as one huge movement. Ignore motion until that settles.
let settle = 0;
function capture() {
  settle = performance.now() + 350;
  try {
    $('view')
      .requestPointerLock()
      ?.catch?.(() => {});
  } catch {
    /* play on with a free cursor */
  }
}
function pause() {
  if (S.mode !== 'play') return;
  S.mode = 'pause';
  input.clear();
  input.kept = player.hands.map(h => opt.hold && !!h.hold);
  document.exitPointerLock?.();
  show('pause');
}

// ---------- input ----------
const keys = new Set();
// `kept`: hands left on the wall by a pause, which stay until their button is pressed again
const input = {
  kept: [false, false],
  mouse: [false, false],
  latch: [false, false],
  press: [false, false],
  arm: [0, 0],
  touch: { mx: 0, mz: 0, jump: false, slide: false, grip: [false, false] },
  jump: false,
  last: [false, false],
  unlocked: [0, 0],
  clear() {
    keys.clear();
    this.press = [false, false];
    this.mouse = [false, false];
    this.jump = false;
    Object.assign(this.touch, { mx: 0, mz: 0, slide: false, jump: false, grip: [false, false] });
  },
};
const turn = (dx, dy) => {
  const k = 0.0021 * opt.sens;
  player.yaw -= dx * k;
  player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch - dy * k * (opt.invert ? -1 : 1)));
};
addEventListener('keydown', e => {
  if (S.mode !== 'play') return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code) || e.ctrlKey)
    e.preventDefault();
  if (e.code === 'Space' && !e.repeat) input.jump = true;
  if (e.code === 'KeyQ' && !e.repeat) input.press[0] = true;
  if (e.code === 'KeyE' && !e.repeat) input.press[1] = true;
  if (e.code === 'KeyV' && !e.repeat) {
    opt.third = !opt.third;
    $('third').checked = opt.third;
    store.set('opt', opt);
  }
  if (e.code === 'KeyR' && !e.repeat) S.dead ||= 1;
  if (e.code === 'KeyP' || e.code === 'Escape') pause();
  keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => {
  input.clear();
  pause();
});
addEventListener('contextmenu', e => {
  if (e.target !== $('seed')) e.preventDefault();
});
$('view').addEventListener('mousedown', e => {
  if (S.mode !== 'play' || TOUCH) return;
  if (!document.pointerLockElement) capture();
  const i = e.button === 2 ? 1 : e.button === 0 ? 0 : -1;
  if (i >= 0) input.mouse[i] = input.press[i] = true;
  e.preventDefault();
});
addEventListener('mouseup', e => {
  if (e.button === 0) input.mouse[0] = false;
  if (e.button === 2) input.mouse[1] = false;
});
addEventListener('mousemove', e => {
  if (S.mode !== 'play' || TOUCH) return;
  if (performance.now() > settle && Math.max(Math.abs(e.movementX), Math.abs(e.movementY)) < 240)
    turn(e.movementX, e.movementY);
  const x = e.clientX / innerWidth,
    y = e.clientY / innerHeight;
  input.unlocked = document.pointerLockElement
    ? [0, 0]
    : [x < 0.06 ? -1 : x > 0.94 ? 1 : 0, y < 0.05 ? -1 : y > 0.95 ? 1 : 0];
});
let locked = false;
document.addEventListener('pointerlockchange', () => {
  if (locked && !document.pointerLockElement) pause();
  locked = !!document.pointerLockElement;
  if (locked) settle = performance.now() + 60;
});
// touch: left thumb moves, right side looks, buttons grip
if (TOUCH) {
  document.body.classList.add('touch');
  const T = new Map(),
    stick = $('stick');
  $('view').addEventListener('pointerdown', e => {
    if (S.mode !== 'play') return;
    const left = e.clientX < innerWidth * 0.42;
    T.set(e.pointerId, { left, x: e.clientX, y: e.clientY });
    if (left) {
      stick.style.cssText = `left:${e.clientX}px;top:${e.clientY}px;opacity:1`;
    }
    $('view').setPointerCapture(e.pointerId);
  });
  $('view').addEventListener('pointermove', e => {
    const t = T.get(e.pointerId);
    if (!t) return;
    if (t.left) {
      const x = (e.clientX - t.x) / 50,
        y = (e.clientY - t.y) / 50,
        l = Math.max(1, Math.hypot(x, y));
      input.touch.mx = x / l;
      input.touch.mz = -y / l;
      stick.firstElementChild.style.transform = `translate(${(x / l) * 34}px,${(y / l) * 34}px)`;
    } else {
      turn((e.clientX - t.x) * 2.6, (e.clientY - t.y) * 2.6);
      t.x = e.clientX;
      t.y = e.clientY;
    }
  });
  const up = e => {
    const t = T.get(e.pointerId);
    if (t?.left) {
      input.touch.mx = input.touch.mz = 0;
      stick.style.opacity = 0;
      stick.firstElementChild.style.transform = '';
    }
    T.delete(e.pointerId);
  };
  $('view').addEventListener('pointerup', up);
  $('view').addEventListener('pointercancel', up);
  const btn = (id, on, off) => {
    $(id).addEventListener('pointerdown', e => {
      e.preventDefault();
      on();
      $(id).classList.add('on');
    });
    for (const k of ['pointerup', 'pointercancel', 'pointerleave'])
      $(id).addEventListener(k, () => {
        off?.();
        $(id).classList.remove('on');
      });
  };
  btn(
    'bl',
    () => (input.touch.grip[0] = input.press[0] = true),
    () => (input.touch.grip[0] = false),
  );
  btn(
    'br',
    () => (input.touch.grip[1] = input.press[1] = true),
    () => (input.touch.grip[1] = false),
  );
  btn(
    'bj',
    () => {
      input.jump = true;
      input.touch.jump = true;
    },
    () => (input.touch.jump = false),
  );
  btn(
    'bs',
    () => (input.touch.slide = true),
    () => (input.touch.slide = false),
  );
}
$('bp').onclick = pause;
let padJump = false;
function readInput(dt) {
  const k = c => keys.has(c),
    t = input.touch;
  if (input.unlocked[0] || input.unlocked[1])
    turn(input.unlocked[0] * dt * 900, input.unlocked[1] * dt * 600);
  const ax = k('ArrowRight') - k('ArrowLeft'),
    ay = k('ArrowDown') - k('ArrowUp');
  if (ax || ay) {
    const y = player.yaw,
      q = player.pitch;
    player.yaw = y - ax * dt * 2.1 * opt.sens;
    player.pitch = Math.max(-1.45, Math.min(1.45, q - ay * dt * 1.5 * opt.sens));
  }
  let mx = k('KeyD') - k('KeyA') + t.mx,
    mz = k('KeyW') - k('KeyS') + t.mz;
  let raw = [input.mouse[0] || k('KeyQ') || t.grip[0], input.mouse[1] || k('KeyE') || t.grip[1]],
    slide = k('ControlLeft') || k('ControlRight') || k('KeyC') || t.slide,
    held = k('Space') || t.jump,
    walk = k('ShiftLeft') || k('ShiftRight');
  const g = [...(navigator.getGamepads?.() ?? [])].find(Boolean);
  if (g) {
    const dz = v => (Math.abs(v) < 0.16 ? 0 : v),
      b = i => g.buttons[i]?.pressed || g.buttons[i]?.value > 0.35;
    mx += dz(g.axes[0]);
    mz -= dz(g.axes[1]);
    turn(dz(g.axes[2]) * dt * 1300, dz(g.axes[3]) * dt * 950);
    raw = [raw[0] || b(6) || b(4), raw[1] || b(7) || b(5)];
    slide ||= b(1);
    if (b(0)) {
      held = true;
      if (!padJump) input.jump = true;
    }
    padJump = b(0);
  }
  raw.forEach((pressed, i) => {
    if (pressed || !player.hands[i].hold) input.kept[i] = false;
  });
  // Click to grip: a click puts that hand on the brick it is aimed at and it stays there. Click again to move it on.
  if (!opt.hold) {
    raw.forEach((r, i) => {
      const h = player.hands[i],
        other = player.hands[1 - i],
        press = input.press[i] || (r && !input.last[i]);
      if (press && h.hold) {
        if (h.target && h.strength > 0.08) player.go(i);
        else if (other.hold) {
          player.release(i);
          input.latch[i] = false;
        } // never drop off the wall by accident
      } else if (press) {
        input.latch[i] = true;
        input.arm[i] = 0.5;
        h.held = false;
      } else if (input.latch[i] && !r && !h.hold && player.ground && (input.arm[i] -= dt) <= 0)
        input.latch[i] = false;
      input.last[i] = r;
    });
    if (slide && player.climbing) {
      for (const i of [0, 1]) {
        player.release(i);
        input.latch[i] = false;
      }
    }
  }
  input.press = [false, false];
  const j = input.jump;
  input.jump = false;
  const cl = v => Math.max(-1, Math.min(1, v));
  return {
    mx: cl(mx),
    mz: cl(mz),
    jump: j,
    jumpHeld: held,
    sprint: !walk,
    slide,
    grip: opt.hold ? raw.map((pressed, i) => pressed || input.kept[i]) : input.latch.slice(),
    latched: !opt.hold,
    follow: true,
  };
}

// ---------- frame ----------
const prev = V(),
  cur = V(),
  cc = V(),
  sp = V(),
  rel = V();
let acc = 0,
  lastI = null;
function simulate(dt) {
  if (S.mode === 'play' && !S.dead) {
    const I = readInput(dt);
    acc += dt;
    while (acc >= 1 / 120) {
      prev.copy(player.pos);
      player.step(1 / 120, I);
      I.jump = false;
      acc -= 1 / 120;
      S.time += 1 / 120;
      if (S.mode !== 'play') break;
    }
    if (I.jump) input.jump = true;
    lastI = I;
  }
  if (S.dead) {
    S.fade = Math.min(1, S.fade + dt * 3.4);
    if (S.fade >= 1) {
      toCheckpoint();
      S.dead = 0;
    }
  } else S.fade = Math.max(0, S.fade - dt * 2);
}
function frame(dt) {
  gfx.time.value += dt;
  const t = gfx.time.value,
    live = S.mode !== 'title';
  simulate(dt);
  cur.lerpVectors(prev, player.pos, Math.min(1, acc * 120));
  if (prev.distanceToSquared(player.pos) > 4) cur.copy(player.pos);
  const v = player.vel,
    hs = Math.hypot(v.x, v.z),
    ground = player.ground && !player.climbing,
    run = ground ? Math.min(1, hs / 7) : 0;
  const total = S.mode === 'play' ? v.length() : 0;
  S.speed += (total - S.speed) * Math.min(1, dt * 6);
  if (S.mode === 'play') {
    const beat = Math.floor(pose.phase * 2 + 0.5) % 2;
    if (beat !== S.beat && ((ground && player.slide <= 0) || player.wall) && hs > 1) sfx.step();
    S.beat = beat;
  }
  S.shake *= Math.exp(-dt * 7);
  const rt = player.right(),
    rollT = player.wall
      ? player.wall.side * -0.2
      : player.climbing
        ? -v.dot(rt) * 0.03 - player.twist * 0.02
        : ground
          ? -v.dot(rt) * 0.004
          : 0;
  S.roll += (rollT - S.roll) * Math.min(1, dt * 9);
  if (live) {
    const eye = pose.update(dt, player, cur, { calm: CALM }),
      third = opt.third || S.mode === 'won';
    const pitchKick = CALM
      ? 0
      : Math.sin(t * 40) * S.shake * 0.006 +
        (player.mantle ? -Math.sin(Math.min(1, player.mantle.t) * Math.PI) * 0.1 : 0);
    S.back += ((third ? 1 : 0) - S.back) * Math.min(1, dt * 7);
    climber.u.uHide.value = S.back < 0.16 ? 1 : 0;
    camera.position.copy(eye);
    camera.rotation.set(
      player.pitch + pitchKick,
      player.yaw,
      (CALM ? 0.3 : 1) * S.roll * (1 - S.back * 0.6),
      'YXZ',
    );
    if (S.back > 0.002) {
      // over the shoulder, pulled in when a wall is behind
      const look = player.look(),
        want = V().copy(pose.S).addScaledVector(rt, 0.42).addScaledVector(look, -2.7);
      want.y += 0.28 - look.y * 0.4;
      let k = 1;
      for (let i = 2; i <= 10; i++) {
        const q = pose.S.clone().lerp(want, i / 10);
        if (player.blocked(q.x, q.y - 0.15, q.y + 0.15, q.z, 0.18)) {
          k = (i - 1.5) / 10;
          break;
        }
      }
      S.boom += (k - S.boom) * Math.min(1, dt * (k < S.boom ? 14 : 3));
      camera.position.lerp(pose.S.clone().lerp(want, S.boom), S.back);
    }
  } else {
    const a = t * 0.022;
    camera.position.copy(course.eye(a));
    camera.lookAt((camera.aspect < 1 && course.upright) || course.look);
  }
  const portrait = camera.aspect < 1,
    fov =
      (live ? 78 + (CALM ? 0 : Math.min(14, Math.max(0, S.speed - 5) * 1.7)) : 52) +
      (portrait ? 10 : 0) -
      S.back * 16;
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 7);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();

  climber.root.visible = live;

  // moving set dressing
  level.coinMeshes.forEach((m, i) => {
    m.rotation.y = t * 1.6 + i;
    m.position.y = coins[i].y + Math.sin(t * 1.8 + i) * 0.07;
  });
  for (const h of holds)
    if (h.crumble && h.active && h.mesh) {
      const k = h.timer * 0.012;
      h.mesh.position
        .copy(h.home)
        .add(rel.set(Math.sin(t * 71) * k, Math.sin(t * 83) * k - h.timer * 0.012, 0));
    }
  S.bellV += -S.bell * 9 * dt;
  S.bellV *= Math.exp(-dt * 0.45);
  S.bell += S.bellV * dt;
  level.bell.rotation.x = S.bell * 0.32;
  for (let i = 0; i < N; i++) {
    if (puff.a[i * 4] <= 0) continue;
    const heavy = puff.a[i * 4 + 2] > 0.5;
    puff.a[i * 4] -= (dt / puff.a[i * 4 + 3]) * (heavy ? 0.4 : 1);
    for (let k = 0; k < 3; k++) {
      const j = i * 3 + k;
      if (k === 1) puff.v[j] -= (heavy ? 14 : -0.15) * dt;
      if (!heavy) puff.v[j] *= Math.exp(-dt * 3);
      puff.p[j] += puff.v[j] * dt;
    }
  }
  pg.attributes.position.needsUpdate = pg.attributes.a.needsUpdate = true;
  clouds.position.set(
    Math.round(camera.position.x / 6) * 6,
    gfx.CLOUD_Y,
    Math.round(camera.position.z / 6) * 6,
  );

  // sun shadow follows the player in whole texels, so edges do not crawl
  const c = live ? cur : cc.copy(course.focus),
    half = live ? 30 : course.shadow,
    tx = (2 * half) / sun.shadow.mapSize.x,
    lx = V(0, 1, 0).cross(gfx.SUN).normalize(),
    ly = gfx.SUN.clone().cross(lx),
    snap = a => Math.round(c.dot(a) / tx) * tx;
  if (sun.shadow.camera.right !== half) {
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half });
    sun.shadow.camera.updateProjectionMatrix();
  }
  sun.target.position
    .copy(lx)
    .multiplyScalar(snap(lx))
    .addScaledVector(ly, snap(ly))
    .addScaledVector(gfx.SUN, c.dot(gfx.SUN));
  sun.position.copy(sun.target.position).addScaledVector(gfx.SUN, 95);
  const n2 = live ? pose.S : c,
    tn = 3.4 / near.shadow.mapSize.x,
    sn = a => Math.round((n2.dot(a) + (a === ly ? -0.28 : 0)) / tn) * tn;
  near.target.position
    .copy(lx)
    .multiplyScalar(sn(lx))
    .addScaledVector(ly, sn(ly))
    .addScaledVector(gfx.SUN, n2.dot(gfx.SUN));
  near.position.copy(near.target.position).addScaledVector(gfx.SUN, 30);

  const u = post.u;
  sp.copy(gfx.SUN).multiplyScalar(1000).add(camera.position).project(camera);
  const facing = camera.getWorldDirection(cc).dot(gfx.SUN);
  u.sun.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5, THREE.MathUtils.smoothstep(facing, 0.15, 0.6));
  u.speed.value = CALM ? 0 : THREE.MathUtils.smoothstep(S.speed, 7, 20);
  const weak = Math.min(...player.hands.map(h => (h.hold ? h.strength : 1)));
  u.strain.value += ((live ? Math.max(0, 1 - weak / 0.4) : 0) - u.strain.value) * Math.min(1, dt * 5);
  u.fade.value = S.fade * S.fade;
  hud(dt);
  audioFrame(S.speed, Math.max(0, camera.position.y));
}
const HOLD_NAMES = {
  jug: 'Jug',
  open: 'Edge',
  half: 'Crimp',
  full: 'Crimp',
  tips: 'Crevice',
  pocket: 'Pocket',
  crack: 'Crack',
  pinch: 'Pinch',
  ledge: 'Ledge',
  bar: 'Pole',
  bell: 'Rope',
};
const marks = [$('m0'), $('m1')],
  arcs = [$('a0'), $('a1')],
  labels = [$('t0'), $('t1')],
  mw = V();
const put = (el, k, v) => {
  if (el[k] !== v) el[k] = v;
};
function hud(dt) {
  if (S.toast > 0 && (S.toast -= dt) <= 0) $('toast').classList.remove('on');
  if (S.mode !== 'play') return;
  put($('clock'), 'textContent', clockText(S.time));
  put($('coins'), 'textContent', `${player.got.size}/${coins.length}`);
  put($('alt'), 'textContent', `${Math.max(0, Math.round(player.pos.y))} m`);
  $('gauge').style.setProperty('--h', Math.max(0, Math.min(1, player.pos.y / course.height)).toFixed(3));
  player.hands.forEach((h, i) => {
    const s = h.strength,
      busy = h.hold || s < 0.985;
    arcs[i].style.strokeDashoffset = (100 * (1 - s)).toFixed(1);
    arcs[i].parentNode.style.opacity = busy ? 1 : 0.28;
    arcs[i].classList.toggle('low', s < 0.3);
    put(
      labels[i],
      'textContent',
      !h.hold ? '' : h.hold.crumble ? 'Loose' : (HOLD_NAMES[h.hold.type] ?? HOLD_NAMES[h.hold.grip]),
    );
    const show = h.target && (!h.hold || !opt.hold) && !(player.ground && h.target.type === 'ledge'),
      m = marks[i];
    if (show) {
      mw.copy(h.tpoint).project(camera);
      const same =
        player.hands[1 - i].target === h.target &&
        !player.hands[1 - i].hold &&
        h.tpoint.distanceTo(player.hands[1 - i].tpoint) < 0.12;
      const w =
        { ledge: 46, bar: 46, bell: 34 }[h.target.type] ??
        Math.round(16 + Math.min(0.2, h.target.depth) * 150);
      m.style.transform = `translate(${((mw.x * 0.5 + 0.5) * innerWidth + (same ? (i ? 1 : -1) * 15 : 0)).toFixed(1)}px,${((-mw.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px)`;
      m.style.setProperty('--w', w + 'px');
    }
    m.classList.toggle('on', !!show && mw.z < 1);
  });
  const p = player.pos;
  let tip = '';
  for (const [a, b, id] of tips)
    if (p.x > a.x && p.x < b.x && p.y > a.y && p.y < b.y && p.z > a.z && p.z < b.z) tip = id;
  if (tip === 'grip' && player.climbing) tip = 'climb';
  if (tip !== S.tip) {
    S.tip = tip;
    $('tip').classList.toggle('on', !!tip);
    if (tip) for (const p of $('tip').children) p.hidden = p.dataset.tip !== tip;
  }
}

// ---------- menus ----------
const showGripMode = () => document.body.classList.toggle('holding', opt.hold);
showGripMode();
const bind = (id, k, get, after) => {
  const e = $(id);
  if (e.type === 'checkbox') e.checked = opt[k];
  else e.value = opt[k];
  e.addEventListener('input', () => {
    opt[k] = get(e);
    store.set('opt', opt);
    after?.();
  });
};
bind('sens', 'sens', e => +e.value);
bind(
  'vol',
  'vol',
  e => +e.value,
  () => setVolume(opt.vol),
);
bind(
  'quality',
  'quality',
  e => e.value,
  () => {
    scale = 1;
    applyQuality();
  },
);
bind(
  'gripHold',
  'hold',
  e => e.checked,
  () => {
    input.latch = [false, false];
    showGripMode();
  },
);
bind('invert', 'invert', e => e.checked);
bind('third', 'third', e => e.checked);
$('go').onclick = () => play(true);
$('cont').onclick = () => {
  restore(store.get(course.key('run'), {}));
  prev.copy(player.pos);
  play(false);
};
{
  const r = store.get(course.key('run'), null);
  if (r?.cp && checkpoints[r.cp]) {
    $('cont').hidden = false;
    $('go').classList.remove('main');
  }
}
// The course and the seed are chosen by loading the page again: the address carries them, so it can be shared, and storage does if the address cannot.
let leaving = false;
const travel = (id, seed) => {
  leaving = true;
  store.set('course', id);
  keepSeed(seed);
  try {
    location.hash = seed ? `${id}-${seed}` : id;
  } catch {
    /* a frame without an address */
  }
  location.reload();
};
{
  const tower = course.id === 'tower',
    name = $('seed'),
    another = () => travel('tower', freshSeed()),
    named = () => {
      const s = clean(name.value);
      if (s && s !== course.seed) travel('tower', s);
      else name.value = course.seed;
    };
  $('toTower').setAttribute('aria-pressed', tower);
  $('toRuins').setAttribute('aria-pressed', !tower);
  $('toTower').onclick = () => tower || travel('tower');
  $('toRuins').onclick = () => tower && travel('ruins');
  document.body.classList.toggle('tower', tower);
  for (const e of document.querySelectorAll('.another')) e.onclick = another;
  for (const e of document.querySelectorAll('.seed')) e.textContent = course.seed;
  name.value = course.seed;
  name.addEventListener('change', named);
  name.addEventListener('keydown', e => {
    if (e.key === 'Enter') name.blur();
  });
}
addEventListener('hashchange', () => {
  if (!leaving) location.reload();
});
$('resume').onclick = () => play(false);
$('restart').onclick = () => play(true);
$('again').onclick = () => play(true);
$('retry').onclick = () => {
  toCheckpoint();
  play(false);
};
if (best() !== null) {
  $('bestTime').textContent = clockText(best());
  $('best').hidden = false;
}

light(0);
applyQuality();
// compile every shader before the first visible frame, off the main thread where the browser can
camera.position.copy(course.eye(0));
camera.lookAt(course.look);
renderer.setRenderTarget(post.sceneRT);
progress(0.88);
await Promise.race([renderer.compileAsync(scene, camera), new Promise(r => setTimeout(r, 12000))]);
progress(0.97);
renderer.setRenderTarget(null);
frame(0.016);
post.render();
progress(1);
$('load').hidden = true;
$('go').disabled = false;
$('go').textContent = $('cont').hidden ? 'Start climbing' : 'Start over';
show('title');
await new Promise(r =>
  window.claude?.hot?.ready
    ? window.claude.hot.ready(d => {
        if (d?.playing && d.course === course.key('')) {
          restore(d);
          S.mode = 'pause';
          show('pause');
        }
        r();
      })
    : r(),
);

let then = performance.now(),
  slow = 0,
  seen = 0;
const loop = now => {
  requestAnimationFrame(loop); // first, so that one bad frame cannot end the game
  if (!window.game.manual) {
    const dt = Math.min(0.05, (now - then) / 1000),
      real = now - then;
    frame(Math.max(0, dt));
    post.render();
    // adaptive resolution: settle at whatever holds a smooth frame rate
    if (opt.quality === 'auto' && real < 200) {
      slow += real;
      if (++seen === 70) {
        const avg = slow / 70;
        if (avg > 21 && scale > 0.45) {
          scale *= avg > 32 ? 0.75 : 0.87;
          applyQuality();
        }
        slow = seen = 0;
      }
    }
  }
  then = now;
};
window.game = {
  S,
  player,
  pose,
  climber,
  scene,
  input,
  keys,
  frame,
  simulate,
  post,
  camera,
  renderer,
  play,
  pause,
  holds,
  opt,
  applyQuality,
  manual: false,
};
prev.copy(player.pos);
requestAnimationFrame(loop);
