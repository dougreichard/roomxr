// node --test: other players drawn from pose messages; the computer's swing.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { stubDom } from './helpers.js';
import { Presence, Swing } from '../src/presence.js';
import { shapeCode, HAND_SHAPES } from '../src/hand.js';

stubDom();
const msg = (extra = {}) => ({ h: [0, 1.6, 0, 0, 0, 0, 1], l: [-0.25, 1.0, -0.3], r: [0.25, 1.1, -0.3], ...extra });
const bag = () => new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.1));

test('a figure appears for a pose, follows it, and goes when asked', () => {
  const court = new THREE.Group(), people = new Presence(court, { handPath: null });
  people.set('a', msg(), { name: 'Gus', colour: 0xff6b6b });
  assert.ok(people.has('a') && court.children.length === 1);
  for (let i = 0; i < 30; i++) people.frame(0.05);
  const f = people.figs.get('a');
  assert.ok(f.model.position.distanceTo(new THREE.Vector3(0, 0, 0)) < 0.4, 'standing near the head');
  people.set('a', msg({ h: [1, 1.6, 0, 0, 0, 0, 1] }));
  for (let i = 0; i < 60; i++) people.frame(0.05);
  assert.ok(Math.abs(f.model.position.x - 1) < 0.2, 'walked to where the head is now');
  people.keep(['b']);
  assert.equal(people.has('a'), false);
  assert.equal(court.children.length, 0);
});

test('what a player holds is drawn in that hand, and put away when they let go', () => {
  const court = new THREE.Group(), people = new Presence(court, { handPath: null, held: { bag: { make: bag, grip: 'palm' } } });
  people.set('a', msg({ holding: { r: 'bag' }, hs: { r: shapeCode(HAND_SHAPES.palm) } }));
  people.frame(0.05);
  const f = people.figs.get('a');
  assert.ok(f.held[1], 'a bag in the right hand');
  assert.equal(f.held[0], null);
  assert.equal(f.held[1].parent, f.hands[1].holder);
  people.set('a', msg());
  people.frame(0.05);
  assert.equal(f.held[1], null, 'put away');
});

test('an old client message (head and palms only) is drawn with open hands and nothing held', () => {
  const people = new Presence(new THREE.Group(), { handPath: null, held: { bag: { make: bag } } });
  people.set('old', { h: [0, 1.6, 0, 0, 0, 0, 1], l: null, r: [0.2, 1, -0.2] });
  people.frame(0.05);
  const f = people.figs.get('old');
  assert.equal(f.hands[0].holder.visible, false, 'no left hand sent: not drawn');
  assert.equal(f.hands[1].holder.visible, true);
});

test('a computer swing winds back, swings forward, lets go once, and comes home', () => {
  const rest = [0.22, 0.98, -0.18], sw = Swing.toward(rest, [0.22, 0.2, -4]);
  assert.equal(sw.update(0.1).phase, 'idle');
  sw.start();
  let t = 0, releases = 0, maxBack = 0, minZ = 0, last;
  for (; t < 1.6; t += 0.02) {
    last = sw.update(0.02);
    maxBack = Math.max(maxBack, last.pos[2]); minZ = Math.min(minZ, last.pos[2]);
    if (last.justReleased) { releases++; assert.ok(t >= 0.6 && t < 0.7, `lets go near ${t.toFixed(2)} s`); }
  }
  assert.equal(releases, 1);
  assert.ok(maxBack > rest[2] + 0.3, 'drew back');
  assert.ok(minZ < rest[2] - 0.3, 'reached toward the target (-Z)');
  assert.deepEqual(last.pos, rest);
  assert.equal(last.active, false);
});

test('computer(): holds the thing until the swing lets go, and says so in the message', () => {
  const rest = [0.22, 0.98, -0.18], sw = Swing.toward(rest, [0, 0.2, -4]).start();
  let m = Presence.computer({ at: [0, 0], swing: sw, holding: 'bag', dt: 0.02 });
  assert.deepEqual(m.holding, { r: 'bag' });
  assert.equal(m.hs.r, shapeCode(HAND_SHAPES.palm));
  for (let i = 0; i < 40; i++) m = Presence.computer({ at: [0, 0], swing: sw, holding: 'bag', dt: 0.02 });
  assert.equal(m.holding, undefined, 'let go');
  assert.equal(m.h.length, 7);
  const people = new Presence(new THREE.Group(), { handPath: null, held: { bag: { make: bag } } });
  people.set('cpu', m, { name: 'Computer' });
  people.frame(0.05);
  assert.ok(people.has('cpu'));
});

test('a figure that goes frees what it was holding (the held table\'s dispose)', () => {
  const freed = [];
  const court = new THREE.Group(), people = new Presence(court, { handPath: null, held: { bag: { make: bag, grip: 'palm', dispose: (o) => freed.push(o) } } });
  people.set('a', msg({ holding: { r: 'bag' } }));
  people.frame(0.05);
  const obj = people.figs.get('a').held[1];
  assert.ok(obj);
  people.remove('a');
  assert.deepEqual(freed, [obj]);
  assert.equal(obj.parent, null);
});
