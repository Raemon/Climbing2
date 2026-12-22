// A climber without a GPU: enough of ClimberBody for the pose solver to run in Node.
import fs from 'fs';
import * as THREE from 'three';
export async function makePose() {
  const { parseClimber } = await import('../src/body.js');
  const { Pose } = await import('../src/pose.js');
  const b = Buffer.from(
      JSON.parse(fs.readFileSync(new URL('../assets/climber.json', import.meta.url))).data,
      'base64',
    ),
    { head } = parseClimber(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)),
    V = p => new THREE.Vector3(...p);
  const body = {
    head,
    rest: Object.fromEntries(head.bones.map(([n, p]) => [n, V(p)])),
    joint: Object.fromEntries(Object.entries(head.joints).map(([n, p]) => [n, V(p)])),
    index: Object.fromEntries(head.bones.map((x, i) => [x[0], i])),
    bones: head.bones.map(() => new THREE.Object3D()),
    act: new Float32Array(head.groups.length),
    group: Object.fromEntries(head.groups.map((n, i) => [n, i])),
    u: {
      uPump: { value: new THREE.Vector2() },
      uChalk: { value: new THREE.Vector2() },
      uSweat: { value: 0 },
    },
    one: V([1, 1, 1]),
    set(n, p, q) {
      const i = this.index[n];
      if (![p.x, p.y, p.z, q.x, q.y, q.z, q.w].every(Number.isFinite)) throw new Error('NaN in ' + n);
      this.bones[i].matrixWorld.compose(p, q, this.one);
    },
  };
  return new Pose(body);
}
