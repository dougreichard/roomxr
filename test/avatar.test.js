// node --test: the avatar driver reaches the palms, turns with the head and crouches.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { RigDriver, elbowPoint, findBones } from '../src/avatar.js';
import { mannequin } from '../src/mannequin.js';

const q = (yaw, pitch = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')).toArray();
const wp = (o) => o.getWorldPosition(new THREE.Vector3());

function setup() {
  const court = new THREE.Group();
  court.position.set(2, 0, -1); court.rotation.y = 0.7; court.updateMatrixWorld(true);
  const m = mannequin();
  court.add(m);
  return { court, m, rig: new RigDriver(m) };
}

test('finds the mannequin bones', () => {
  const b = findBones(mannequin());
  assert.ok(b && b.head && b.lUpper && b.rHand);
});

test('elbow point keeps both bone lengths', () => {
  const S = new THREE.Vector3(0, 1.4, 0), T = new THREE.Vector3(0.3, 1.1, 0.3);
  const E = elbowPoint(S, T, 0.28, 0.25, new THREE.Vector3(0, -1, 0));
  assert.ok(Math.abs(E.distanceTo(S) - 0.28) < 1e-6);
  assert.ok(Math.abs(E.distanceTo(T) - 0.25) < 1e-6);
});

test('hands reach the palms (wrist a palm-width short), in court coordinates', () => {
  const { court, m, rig } = setup();
  // Standing at (0, 1.62, 0) in the court, facing court -z (the camera default), hands out in front.
  const L = [0.25, 1.3, -0.35], R = [-0.2, 1.5, -0.3];
  // Head faces -z: the model turns to face -z too (yaw pi); its left is then -x... so put "l" on its left.
  const pose = { h: [0, 1.62, 0, ...q(0)], l: [-L[0], L[1], L[2]], r: [-R[0], R[1], R[2]] };
  for (let i = 0; i < 5; i++) rig.update(pose, 0.05);
  for (const [side, p] of [['l', pose.l], ['r', pose.r]]) {
    const hand = wp(m.bones[`hand_${side}`]), target = court.localToWorld(new THREE.Vector3(...p));
    const d = hand.distanceTo(target);
    assert.ok(d > 0.05 && d < 0.09, `${side} hand ${d.toFixed(3)} m from the palm`);
  }
});

test('out of reach: the arm points straight at the palm', () => {
  const { court, m, rig } = setup();
  const far = [-0.3, 1.4, -1.5];
  rig.update({ h: [0, 1.62, 0, ...q(0)], l: far, r: null }, 0.05);
  const S = wp(m.bones.upperarm_l), H = wp(m.bones.hand_l), T = court.localToWorld(new THREE.Vector3(...far));
  const dir = H.clone().sub(S).normalize(), want = T.clone().sub(S).normalize();
  assert.ok(dir.dot(want) > 0.999);
});

test('the body follows a big head turn, the head a small one', () => {
  const { rig } = setup();
  rig.update({ h: [0, 1.62, 0, ...q(0)] }, 0.05);
  const y0 = rig.yaw;
  rig.update({ h: [0, 1.62, 0, ...q(0.3)] }, 0.0);   // 17°: the head turns, the body stays
  assert.ok(Math.abs(rig.yaw - y0) < 1e-6);
  rig.update({ h: [0, 1.62, 0, ...q(1.5)] }, 0.0);   // 86°: the body comes round to within the turn limit
  assert.ok(Math.abs(Math.atan2(Math.sin(rig.yaw - y0), Math.cos(rig.yaw - y0)) - (1.5 - 0.5)) < 1e-6);
});

test('a lower head crouches the body', () => {
  const { m, rig } = setup();
  rig.update({ h: [0, 1.62, 0, ...q(0)] }, 0.05);
  assert.equal(m.position.y, 0);
  rig.update({ h: [0, 1.1, 0, ...q(0)] }, 0.05);
  assert.ok(Math.abs(m.position.y - (1.1 - 1.62)) < 1e-6);
});

test('crouching bends the knees and keeps the feet on the floor', () => {
  const { court, m, rig } = setup();
  rig.update({ h: [0, 1.62, 0, ...q(0)] }, 0.05);
  const before = ['l', 'r'].map(s => wp(m.bones[`foot_${s}`]));
  rig.update({ h: [0, 1.25, 0, ...q(0)] }, 0.05);
  ['l', 'r'].forEach((s, i) => {
    const now = wp(m.bones[`foot_${s}`]);
    assert.ok(now.distanceTo(before[i]) < 0.02, `${s} foot moved ${now.distanceTo(before[i]).toFixed(3)} m`);
  });
  const knee = wp(m.bones.calf_l), hip = wp(m.bones.thigh_l), foot = wp(m.bones.foot_l);
  const fwd = court.localToWorld(new THREE.Vector3(0, 0, -1)).sub(court.localToWorld(new THREE.Vector3()));   // the wearer faces court -z
  assert.ok(knee.clone().sub(hip.clone().add(foot).multiplyScalar(0.5)).dot(fwd) > 0.05, 'knees bend forward');
});
