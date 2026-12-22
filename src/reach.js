// The climber's own measurements, and the one test of whether a hand can get to a hold. The simulation and the route planner share both.
import { V } from './maths.js';

// A 1.78 m climber. SHOULDER is the height of the shoulder line, ARM is shoulder joint to grip with the arm straight,
// REACH adds what a shrugged, twisted shoulder gives the hand that is moving. LEG is hip joint to toe.
export const BODY = {
  SHOULDER: 1.42,
  HALF: 0.2,
  ARM: 0.72,
  REACH: 0.82,
  HIP: 0.47,
  LEG: 0.95,
  EYE: 1.66,
  LOCK: 0.13,
};
const { HALF, ARM, REACH, LOCK } = BODY;

// Where would the chest have to be for hand i to touch p while the other hand stays at `anchor`? Null if no human could.
export function chestFor(i, p, anchor, from, { right, slack = 0, spare = 0, give = 0.03, N, plane }) {
  const S = from.clone(),
    oi = right.clone().multiplyScalar(i ? HALF : -HALF),
    reach = REACH - spare,
    d = V();
  for (let k = 0; k < 9; k++) {
    d.copy(p).sub(S).sub(oi);
    let l = d.length();
    if (l > reach) S.addScaledVector(d, (l - reach) / l);
    if (anchor) {
      d.copy(anchor).sub(S).add(oi);
      l = d.length();
      if (l > ARM) S.addScaledVector(d, (l - ARM) / l);
      S.y = Math.min(S.y, anchor.y + LOCK);
    } else {
      d.copy(S).sub(from);
      l = d.length();
      if (l > slack) S.copy(from).addScaledVector(d, slack / l);
    }
    if (N) S.addScaledVector(N, Math.max(0, plane + 0.36 - S.dot(N)));
  }
  return d.copy(p).sub(S).sub(oi).length() <= reach + give ? S : null;
}
