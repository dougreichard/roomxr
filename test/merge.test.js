// node --test: mergeStatic merges by material, keeps world positions, and leaves skipped things alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeStatic } from '../src/merge.js';

test('merges same-material meshes, keeps positions, skips what it should', () => {
  const root = new THREE.Group(); root.position.set(5, 0, 0); root.rotation.y = 1; root.scale.setScalar(2);
  const a = new THREE.MeshStandardMaterial(), b = new THREE.MeshBasicMaterial();
  const box = new THREE.BoxGeometry(1, 1, 1), sph = new THREE.SphereGeometry(0.5, 8, 6);
  const sub = new THREE.Group(); sub.position.set(0, 3, 0); root.add(sub);
  for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(i % 2 ? box : sph, a); m.position.set(i, 0, 0); (i < 5 ? root : sub).add(m); }
  const lone = new THREE.Mesh(box, b); root.add(lone);
  const moving = new THREE.Group(); root.add(moving); moving.add(new THREE.Mesh(box, a), new THREE.Mesh(box, a));
  const hidden = new THREE.Mesh(box, a); hidden.visible = false; root.add(hidden);
  root.updateMatrixWorld(true);
  const worldTop = new THREE.Box3().setFromObject(sub).max.y;
  const r = mergeStatic(root, { skip: [moving] });
  assert.deepEqual(r, { before: 10, after: 1 });
  const merged = root.children.find(c => c.name.startsWith('merged:'));
  assert.equal(merged.material, a);
  assert.equal(sub.children.length, 0);
  assert.equal(moving.children.length, 2);
  assert.ok(hidden.parent === root && lone.parent === root);
  root.updateMatrixWorld(true);
  assert.ok(Math.abs(new THREE.Box3().setFromObject(merged).max.y - worldTop) < 1e-4);
});
