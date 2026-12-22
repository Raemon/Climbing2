// Seeded randomness. Every named tower depends on these exact numbers: changing them changes them all.
import { mix } from './maths.js';

export function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hash = (x, y, z) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export function noise3(x, y, z) {
  const X = Math.floor(x),
    Y = Math.floor(y),
    Z = Math.floor(z);
  let u = x - X,
    v = y - Y,
    w = z - Z;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  w = w * w * (3 - 2 * w);
  return mix(
    mix(mix(hash(X, Y, Z), hash(X + 1, Y, Z), u), mix(hash(X, Y + 1, Z), hash(X + 1, Y + 1, Z), u), v),
    mix(
      mix(hash(X, Y, Z + 1), hash(X + 1, Y, Z + 1), u),
      mix(hash(X, Y + 1, Z + 1), hash(X + 1, Y + 1, Z + 1), u),
      v,
    ),
    w,
  );
}

export const fbm = (x, y, z) =>
  noise3(x, y, z) * 0.55 +
  noise3(x * 2.1, y * 2.1, z * 2.1) * 0.28 +
  noise3(x * 4.3, y * 4.3, z * 4.3) * 0.17;
