// node --test: tags keep a minimum apparent size in a headset.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { stubDom } from './helpers.js';
import { growToMin } from '../src/label.js';

stubDom();

test('growToMin: a far tag grows to the minimum angle, a near one is left alone, never past 3x', () => {
  const cam = new THREE.PerspectiveCamera(); cam.updateMatrixWorld();
  const s = new THREE.Object3D(); s.scale.set(0.3, 0.09, 1);
  s.position.set(0, 0, -3); s.updateMatrix();
  const k = growToMin(s, cam, 0.046);
  assert.ok(Math.abs(k - 0.046 * 3 / 0.09) < 1e-6, `grew ${k}`);
  assert.ok(Math.abs(Math.hypot(...s.matrixWorld.elements.slice(4, 7)) - 0.138) < 1e-6, 'its height is now 0.046 rad at 3 m');
  s.position.set(0, 0, -0.5); s.updateMatrix();
  assert.equal(growToMin(s, cam, 0.046), 1, 'near: unchanged');
  s.scale.set(0.03, 0.01, 1); s.position.set(0, 0, -5); s.updateMatrix();
  assert.equal(growToMin(s, cam, 0.046), 3, 'capped at 3x');
  assert.equal(growToMin(s, cam, 0), 1, 'off with 0');
});
