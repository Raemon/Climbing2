// Picks the course and seed, and hands the rest of the game one registry whichever course filled it.
import * as ruins from './ruins.js';
import * as tower from './tower.js';
import { buildTemple } from './temple.js';

export { boxes, holds, holdsNear, loose, walls, checkpoints, coins, tips } from './world.js';

// Asked for by the test, by the address (#ruins or #tower-amber-crane), or by the last choice on the title screen. Otherwise a tower no one has seen.
const kept = k => { try { return JSON.parse(localStorage.getItem('chalkline.' + k)); } catch { return null; } };
const [, name, words] = /^#?(ruins|tower)-?(.*)$/.exec(globalThis.location?.hash ?? '') ?? [], asked = globalThis.chalkline ?? {};
const id = asked.course ?? name ?? (kept('course') === 'ruins' ? 'ruins' : 'tower');
const seed = id === 'tower' ? tower.clean(asked.seed ?? words) || tower.clean(kept('seed')) || tower.freshSeed() : '';

if (id === 'tower') tower.layout(seed); else ruins.layout();
// `key` is where this course keeps its saved run and best time.
export const course = { id, seed, key: k => id === 'tower' ? `${k}.tower-${seed}` : k, ...(id === 'tower' ? tower.view : ruins.view) };
export const plan = tower.plan, BELL = id === 'tower' ? tower.BELL : ruins.BELL;
export const buildLevel = scene => id === 'tower' ? buildTemple(scene, plan) : ruins.build(scene);
