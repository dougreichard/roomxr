// node --test: the wrist button lights when you look at it and a poke from the other index finger presses it once.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WristButton } from '../src/wrist.js';

// No DOM under node: a canvas that takes the label drawing and does nothing.
globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }) };

function setup() {
  const scene = new THREE.Scene(), head = new THREE.Object3D();
  head.position.set(0, 1.6, 0); scene.add(head);
  const joint = () => { const o = new THREE.Object3D(); scene.add(o); return o; };
  const wrist = joint(), tip = joint();
  // The left wrist 35 cm ahead and below the eyes, its back (+Y) turned up to face them.
  wrist.position.set(0, 1.25, -0.35);
  wrist.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), head.position.clone().sub(wrist.position).normalize());
  scene.updateMatrixWorld(true);
  const frames = [];
  let pulses = 0;
  const kit = {
    scene,
    hands: [{ src: { handedness: 'left', hand: {} } }, { src: { handedness: 'right', hand: {} } }],
    handObjs: [{ joints: { wrist } }, { joints: { 'index-finger-tip': tip } }],
    grips: [], renderer: { xr: { getCamera: () => head } },
    onFrame: (fn) => { frames.push(fn); return () => {}; },
    pulse: () => { pulses++; },
  };
  let presses = 0;
  const wb = new WristButton(kit, { onPress: () => presses++ });
  const step = () => { scene.updateMatrixWorld(true); frames.forEach(f => f(1 / 72)); };
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(wrist.quaternion);
  const tipAt = (h, across = 0) => { step(); tip.position.copy(wb.mesh.position).addScaledVector(up, h).add(new THREE.Vector3(across, 0, 0)); step(); };
  return { wb, step, tipAt, presses: () => presses, pulses: () => pulses };
}

test('shows and lights up when you look at it', () => {
  const s = setup();
  s.tipAt(0.3);
  assert.equal(s.wb.mesh.visible, true);
  assert.equal(s.wb.mesh.material.opacity, 1);
});

test('a poke that goes through the button presses it once; moving away arms it again', () => {
  const s = setup();
  s.tipAt(0.2); assert.equal(s.presses(), 0);
  s.tipAt(0.01); assert.equal(s.presses(), 1, 'touching the face');
  s.tipAt(-0.02); assert.equal(s.presses(), 1, 'pushing through it is still the same press');
  s.tipAt(0.04); assert.equal(s.presses(), 1, 'hovering close does not re-arm');
  s.tipAt(0.2); s.tipAt(-0.015, 0.02); assert.equal(s.presses(), 2, 'a second poke, off-centre and a little deep');
  assert.equal(s.pulses(), 2);
});

test('a finger passing beside it does not press it', () => {
  const s = setup();
  s.tipAt(0.0, 0.06);
  assert.equal(s.presses(), 0);
});
