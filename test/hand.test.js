// node --test: the procedural hand bends, closes and pinches without breaking.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { HandRig, HAND_SHAPES, controllerShape, shapeCode, shapeFromCode } from '../src/hand.js';

const load = async (hand) => {
  const buf = fs.readFileSync(new URL(`../examples/xrprofiles/generic-hand/${hand}.glb`, import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  return new HandRig(clone(gltf.scene.children[0]), hand);
};
const at = (rig, n) => { rig.group.updateMatrixWorld(true); return rig.bones[n].getWorldPosition(new THREE.Vector3()); };

for (const side of ['left', 'right']) {
  test(`${side} hand: fist closes the fingers toward the palm side, open puts them back`, async () => {
    const rig = await load(side);
    rig.set('flat', true);
    const flat = at(rig, 'middle-finger-tip').clone();
    assert.ok(flat.z < -0.07, `fingers point -Z when flat (${flat.z})`);
    rig.set('fist', true);
    const fist = at(rig, 'middle-finger-tip');
    assert.ok(fist.z > flat.z + 0.05, 'the fingertip comes back toward the wrist');
    const palmSide = rig.sign;   // palm faces sign * X in the hand frame
    assert.ok(fist.x * palmSide > flat.x * palmSide + 0.03, `curls toward the palm (${flat.x} -> ${fist.x})`);
    rig.set('flat', true);
    assert.ok(at(rig, 'middle-finger-tip').distanceTo(flat) < 1e-5);
  });

  test(`${side} hand: pinch brings thumb and index tips together, fist and point differ`, async () => {
    const rig = await load(side);
    rig.set('pinch', true);
    assert.ok(at(rig, 'thumb-tip').distanceTo(at(rig, 'index-finger-tip')) < 0.015, 'pinch tips meet');
    rig.set('open', true);
    assert.ok(at(rig, 'thumb-tip').distanceTo(at(rig, 'index-finger-tip')) > 0.05, 'open: apart');
    rig.set('point', true);
    const p = at(rig, 'index-finger-tip'), m = at(rig, 'middle-finger-tip');
    assert.ok(p.z < m.z - 0.06, 'the index finger stays out past the curled middle finger');
  });

  test(`${side} hand: bone lengths never change`, async () => {
    const rig = await load(side);
    const len = () => ['index-finger-phalanx-proximal', 'middle-finger-phalanx-distal', 'thumb-phalanx-distal'].map(n => at(rig, n).distanceTo(at(rig, n.replace(/phalanx-\w+/, m => m === 'phalanx-proximal' ? 'phalanx-intermediate' : m === 'phalanx-distal' ? 'tip' : m))));
    rig.set('open', true); const a = len();
    for (const s of ['fist', 'pinch', 'point', 'palm']) { rig.set(s, true); len().forEach((v, i) => assert.ok(Math.abs(v - a[i]) < 1e-5, `${s} ${i}`)); }
  });
}

test('step eases toward a shape and stops', async () => {
  const rig = await load('right');
  rig.set('fist');
  let moved = 0; for (let i = 0; i < 90; i++) if (rig.step(1 / 60)) moved++;
  assert.ok(moved > 5 && moved < 90);
  assert.deepEqual(rig.state, { ...HAND_SHAPES.fist, c: [...HAND_SHAPES.fist.c] });
});

test('controller shape: relaxed at rest, squeeze closes, trigger untouched points, buttons rest the thumb', () => {
  const b = (o = {}) => ({ value: 0, pressed: false, touched: false, ...o });
  const gp = (btn) => ({ buttons: [b(), b(), b(), b(), b(), b(), ...[]].map((x, i) => btn[i] ? { ...x, ...btn[i] } : x) });
  const idle = controllerShape(gp({}));
  assert.ok(idle.c.every(v => v > 0.2 && v < 0.6), 'softly bent at rest (relaxed), not pointing');
  assert.ok(controllerShape(gp({}), { idle: 'open' }).c.every(v => v < 0.2), 'idle: open keeps the flat open hand');
  const squeeze = controllerShape(gp({ 1: { value: 1, pressed: true } }));
  assert.ok(squeeze.c[1] > 0.95 && squeeze.c[0] < 0.2, 'grip closes three fingers and the index points (trigger untouched)');
  assert.ok(squeeze.tw < 0.1, 'thumb up with no button touched');
  const holdTrig = controllerShape(gp({ 1: { value: 1 }, 0: { touched: true, value: 0.2 } }));
  assert.ok(holdTrig.c[0] > 0.3, 'finger on the trigger curls the index');
  const onBtn = controllerShape(gp({ 1: { value: 1 }, 4: { touched: true } }));
  assert.ok(onBtn.tw > 0.4, 'thumb on a button');
  const old = controllerShape({ buttons: [{ value: 0, pressed: false }, { value: 1, pressed: true }] });
  assert.ok(old.c[0] > 0.7, 'no touch data: the index follows the squeeze');
});

test('shape codes round trip', () => {
  const s = shapeFromCode(shapeCode(HAND_SHAPES.pinch));
  assert.ok(Math.abs(s.c[0] - 0.65) < 0.06 && s.tp === 1);
  assert.equal(shapeFromCode('x'), null);
});
