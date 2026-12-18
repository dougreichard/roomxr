// node --test: kit.hold() attaches an object to a hand frame that turns with the hand; release() hands it back with a throw.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fakeKit } from './helpers.js';
import { gripPlace, GRIPS } from '../src/hold.js';
import { poseMsg } from '../src/pose.js';
import { shapeFromCode } from '../src/hand.js';

const wp = (o) => o.getWorldPosition(new THREE.Vector3());
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

test('the grips are the five named ones, and an unknown one is refused', () => {
  assert.deepEqual(Object.keys(GRIPS).sort(), ['fingers', 'fist', 'palm', 'pinch', 'two']);
  const kit = fakeKit();
  assert.throws(() => kit.hold(1, new THREE.Object3D(), 'karate'), /no grip/);
});

test('palm offsets are out from the palm: the other way on each hand', () => {
  const r = gripPlace('palm', -1), l = gripPlace('palm', 1);
  assert.ok(r.pos.x < 0 && l.pos.x > 0 && Math.abs(r.pos.x + l.pos.x) < 1e-9);
  const o = gripPlace('fist', -1, { offset: [0.01, 0.02, 0.03], rot: [0, Math.PI, 0] });
  assert.ok(Math.abs(o.pos.x + 0.01) < 1e-9 && Math.abs(o.pos.y - 0.02) < 1e-9);
  assert.ok(Math.abs(o.quat.y - 1) < 1e-9);
});

test('a held object follows the hand and turns with the wrist', async () => {
  const kit = fakeKit(), bag = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.1));
  kit.court.add(bag); bag.position.set(0.5, 1, 0);
  kit.put(1, new THREE.Vector3(0.5, 1, 0));
  kit.hold(1, bag, 'palm', { id: 'bag', ease: 0 });
  assert.equal(bag.parent, kit.handsys.anchors[1], 'attached to the hand frame');
  assert.equal(kit.holding(1).id, 'bag');
  kit.put(1, new THREE.Vector3(0.5, 1, 0));
  const near = wp(bag).distanceTo(new THREE.Vector3(0.5, 1, 0));
  assert.ok(near < 0.07, `sits in the palm (${near.toFixed(3)} m from the grip)`);
  const q0 = bag.getWorldQuaternion(new THREE.Quaternion());
  kit.put(1, new THREE.Vector3(1, 1.5, -0.5), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)));
  const q1 = bag.getWorldQuaternion(new THREE.Quaternion());
  assert.ok(Math.abs(q0.angleTo(q1) - Math.PI / 2) < 1e-6, 'turned a quarter turn with the hand');
  assert.ok(wp(bag).distanceTo(new THREE.Vector3(1, 1.5, -0.5)) < 0.07, 'moved with it');
});

test('release hands the object back to the court where it is, with the throw velocity', async () => {
  const kit = fakeKit(), obj = new THREE.Object3D();
  kit.court.add(obj);
  kit.court.position.set(2, 0, 1); kit.court.rotation.y = 0.5; kit.court.updateMatrixWorld(true);
  kit.put(0, new THREE.Vector3(2, 1, 1));
  kit.hold(0, obj, 'fist', { id: 'putter' });
  for (let i = 0; i < 12; i++) { await sleep(10); kit.put(0, new THREE.Vector3(2, 1, 1), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.08 * i)); }
  const world = wp(obj);
  const r = kit.release(0);
  assert.equal(obj.parent, kit.court);
  assert.ok(wp(obj).distanceTo(world) < 1e-6, 'does not jump on release');
  assert.deepEqual(r.vel.toArray(), [1, 2, 3], 'the velocity is the kit throwVel(), unchanged');
  assert.ok(Math.abs(r.pos.distanceTo(kit.court.worldToLocal(world.clone()))) < 1e-6, 'pos is in court coordinates');
  assert.ok(r.angVel.y > 2 && r.angVel.y < 20, `turning about Y (${r.angVel.y.toFixed(1)} rad/s)`);
  assert.equal(r.id, 'putter'); assert.equal(r.pose, 'fist');
  assert.equal(kit.holding(0), null);
  assert.equal(kit.release(0), null, 'nothing more to release');
});

test('a new hold lets go of the old one, and releaseAll lets go of both', () => {
  const kit = fakeKit(), a = new THREE.Object3D(), b = new THREE.Object3D();
  kit.court.add(a, b);
  kit.put(1, new THREE.Vector3());
  kit.hold(1, a, 'fist');
  kit.hold(1, b, 'pinch');
  assert.equal(a.parent, kit.court);
  assert.equal(kit.holding(1).obj, b);
  kit.handsys.releaseAll();
  assert.equal(kit.holding(1), null);
});

test('pose messages carry the hand frame, shape and what is held (and omit them when there is nothing)', () => {
  const kit = fakeKit(), obj = new THREE.Object3D();
  kit.court.add(obj);
  kit.headPose = () => [0, 1.6, 0, 0, 0, 0, 1];
  kit.put(0, new THREE.Vector3(-0.2, 1, -0.2)); kit.put(1, new THREE.Vector3(0.2, 1, -0.2));
  let m = poseMsg(kit);
  assert.equal(m.holding, undefined);
  assert.ok(m.lq?.length === 4 && m.rq?.length === 4);
  assert.ok(shapeFromCode(m.hs.l) && shapeFromCode(m.hs.r));
  kit.hold(1, obj, 'palm', { id: 'bag' });
  m = poseMsg(kit, { extra: 1 });
  assert.deepEqual(m.holding, { r: 'bag' });
  assert.equal(m.extra, 1);
  assert.deepEqual(m.h.length, 7);
});
