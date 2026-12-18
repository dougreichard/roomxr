// node --test: the results podium.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { fakeKit } from './helpers.js';
import { Podium, podiumSlots } from '../src/podium.js';

const places = [{ name: 'Doug', score: 21, colour: 0x4dabf7 }, { name: 'Gus', score: 14 }, { name: 'Nana', score: 9 }, { name: 'Computer', score: 3 }];

test('slots: winner in the middle on the highest block, then left, then right, the rest on the floor in front', () => {
  const s = podiumSlots(5);
  assert.ok(s[0].x === 0 && s[1].x < 0 && s[2].x > 0);
  assert.ok(s[0].top > s[1].top && s[1].top > s[2].top && s[2].top > s[3].top);
  assert.ok(s[3].x > s[2].x && s[4].x > s[3].x);
});

test('show: stands the wearer-distance ahead, faces them, fills in every place, then hide() takes it all away', () => {
  const kit = fakeKit(), p = new Podium(kit);
  const calls = [];
  p.show({ places, headline: 'Cornhole', sub: 'Doug takes it' }, { fanfare: (k, i) => calls.push(k + i) });
  const g = p.g;
  assert.equal(g.parent, kit.scene);
  assert.ok(Math.abs(g.position.z + 3) < 1e-9 && Math.abs(g.position.x) < 1e-9, 'three metres ahead');
  assert.ok(Math.abs(g.rotation.y) < 1e-9, 'facing back at the wearer (+Z when they look down -Z)');
  assert.equal(p.figs.length, 4);
  for (let t = 0; t < 6; t += 0.05) for (const fn of kit.listeners) fn(0.05);
  assert.ok(p.figs.every(f => f.grp.visible), 'everyone revealed');
  assert.ok(p.blocks.every(b => Math.abs(b.scale.y - 1) < 1e-6), 'blocks fully risen');
  assert.ok(calls.includes('start-1') && calls.includes('winner0') && calls.includes('place2'), calls.join());
  assert.ok(p.conf.count > 0, 'confetti in the air');
  p.hide();
  assert.equal(g.parent, null);
  assert.equal(kit.listeners.size, 0, 'no frame hook left');
});

test('options: distance, a fixed spot in the court, silence', () => {
  const kit = fakeKit(), p = new Podium(kit);
  p.show({ places: places.slice(0, 2), headline: 'x' }, { distance: 4.5, fanfare: false, confetti: false });
  assert.ok(Math.abs(p.g.position.z + 4.5) < 1e-9);
  assert.equal(p.conf, undefined);
  p.show({ places: places.slice(0, 3) }, { parent: kit.court, position: new THREE.Vector3(1, 0, -2), yaw: Math.PI, reveal: false, fanfare: false });
  assert.equal(p.g.parent, kit.court);
  assert.deepEqual(p.g.position.toArray(), [1, 0, -2]);
  for (const fn of kit.listeners) fn(0.05);
  assert.ok(p.figs.every(f => f.grp.visible), 'reveal: false shows everyone at once');
  assert.equal(kit.listeners.size, 1, 'one hook after showing again');
  p.dispose();
});

test('your own figures: a model per place is used as given, and left alone when the podium goes', () => {
  const kit = fakeKit(), p = new Podium(kit), mine = new THREE.Group(), geo = new THREE.BoxGeometry(0.2, 1.6, 0.2);
  mine.add(new THREE.Mesh(geo));
  p.show({ places: [{ name: 'A', model: mine }, { name: 'B' }] }, { fanfare: false });
  assert.equal(mine.parent, p.figs[0].grp);
  p.hide();
  assert.equal(geo.disposeCalled, undefined);
  assert.ok(mine.children.length === 1);
});
