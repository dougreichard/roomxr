// node --test: detected planes follow a pose shift even when the headset says the plane didn't change
// (Quest 3: the room scan settles a few seconds in and moves every plane, same lastChangedTime).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RoomPlanes } from '../src/room.js';

function setup() {
  let tick = null;
  const kit = { renderer: { xr: { getReferenceSpace: () => 'ref' } }, onFrame: (fn) => { tick = fn; return () => {}; } };
  const planes = new RoomPlanes(kit);
  const table = { semanticLabel: 'table', orientation: 'horizontal', lastChangedTime: 1, planeSpace: 'table',
    polygon: [{ x: -0.5, y: 0, z: -0.3 }, { x: 0.5, y: 0, z: -0.3 }, { x: 0.5, y: 0, z: 0.3 }, { x: -0.5, y: 0, z: 0.3 }] };
  let at = new THREE.Vector3(-2.3, 0.77, 2.4);
  const frame = {
    detectedPlanes: new Set([table]),
    getPose: () => ({ transform: { position: { x: at.x, y: at.y, z: at.z }, matrix: new THREE.Matrix4().makeTranslation(at.x, at.y, at.z).toArray() } }),
  };
  return { planes, table, run: (n) => { for (let i = 0; i < n; i++) tick(1 / 60, frame); }, move: (v) => { at = v; } };
}

test('a plane that moves with the same lastChangedTime is posed again within a second', () => {
  const s = setup();
  let changes = 0; s.planes.onChange = () => changes++;
  s.run(1);
  assert.equal(changes, 1);
  assert.ok(Math.abs(s.planes.list[0].center.z - 2.4) < 1e-6);
  const first = s.planes.list[0];
  s.run(59); assert.equal(changes, 1, 'nothing moved: no change');
  assert.equal(s.planes.list[0], first, 'the same object while it stays put');
  s.move(new THREE.Vector3(-2.88, 0.77, -0.96));
  s.run(60);
  assert.equal(changes, 2);
  assert.notEqual(s.planes.list[0], first, 'a new object, so a kit can tell its table moved');
  assert.ok(Math.abs(s.planes.list[0].center.z + 0.96) < 1e-6);
  assert.ok(s.planes.findTable(new THREE.Vector3(-2.5, 0, -0.5)), 'found at its new spot');
});
