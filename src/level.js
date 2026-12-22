// Picks the course and seed, and hands the rest of the game one registry whichever course filled it.
import * as ruins from './ruins.js';
import * as tower from './tower.js';
import { buildTemple } from './temple.js';
import { store } from './store.js';
import { clearWorld } from './world.js';

export { boxes, holds, holdsNear, loose, walls, checkpoints, coins, tips } from './world.js';

// Order: the test, the address (#ruins or #tower-amber-crane), the last choice, a fresh tower.
const address = () => {
  const hash = globalThis.location?.hash ?? '';
  try {
    return decodeURIComponent(hash);
  } catch {
    return hash;
  }
};
const [, name, words] = /^#?(ruins|tower)-?(.*)$/.exec(address()) ?? [],
  asked = globalThis.chalkline ?? {};
const id = asked.course ?? name ?? (store.get('course') === 'ruins' ? 'ruins' : 'tower');
const seed =
  id === 'tower'
    ? tower.clean(asked.seed ?? words) || tower.clean(store.get('seed')) || tower.freshSeed()
    : '';

// A few names lead the planner into a corner. The next attempt is the same on every machine, so the name still means one tower.
function layTower(attempt = 0) {
  clearWorld();
  try {
    tower.layout(seed, attempt);
  } catch (e) {
    if (attempt === 9) throw e;
    layTower(attempt + 1);
  }
}

if (id === 'tower') layTower();
else ruins.layout();
// `key` is where this course keeps its saved run and best time.
export const course = {
  id,
  seed,
  key: k => (id === 'tower' ? `${k}.tower${tower.GENERATION}-${seed}` : k),
  ...(id === 'tower' ? tower.view : ruins.view),
};
export const plan = tower.plan;
export const buildLevel = scene => (id === 'tower' ? buildTemple(scene, plan) : ruins.build(scene));
