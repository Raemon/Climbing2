// Lets Node resolve the same bare specifiers the page's import map provides.
import { register } from 'node:module';
const base = new URL('../node_modules/three/', import.meta.url).href;
register(
  'data:text/javascript,' +
    encodeURIComponent(`export async function resolve(s, c, n) {
  if (s === 'three') return { url: '${base}build/three.module.js', shortCircuit: true };
  if (s.startsWith('three/addons/')) return { url: '${base}examples/jsm/' + s.slice(13), shortCircuit: true };
  return n(s, c);
}`),
);
