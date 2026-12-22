import * as THREE from 'three';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const mix = (a, b, t) => a + (b - a) * t;

// a may be the larger end, unlike in THREE.MathUtils.smoothstep
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const chances = random => ({
  between: (a, b) => mix(a, b, random()),
  chance: p => random() < p,
  pick: list => list[Math.floor(random() * list.length)],
});
