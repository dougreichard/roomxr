// node --test: the head-anchored HUD: Follow (lazy gaze follow), HeadTag (wrapping caption), vitals, HudCard.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { stubDom } from './helpers.js';

const g = stubDom(10);   // 10 px a character
const { Follow, HeadTag, HudCard, vitals } = await import('../src/headtag.js');

const DEG = Math.PI / 180;
/** A kit whose headset is at (0, 1.6, 0) looking along yaw (radians, 0 = down -z... the default camera look). */
function rig() {
  const cam = new THREE.PerspectiveCamera(); cam.position.set(0, 1.6, 0); cam.updateMatrixWorld(true);
  const kit = { renderer: { xr: { getCamera: () => cam } } };
  const turn = (yaw, pitch = 0) => { cam.rotation.set(pitch, yaw, 0, 'YXZ'); cam.updateMatrixWorld(true); };
  return { cam, kit, turn };
}

test('Follow: starts where you look, holds still for a small glance, glides after a big turn, never lags past slack', () => {
  const { kit, turn } = rig();
  const f = new Follow(kit, { slack: 22 });
  assert.equal(f.yaw, null);
  f.step(0);
  const look0 = f.yaw;
  assert.ok(Math.abs(Math.abs(look0) - Math.PI) < 1e-6, 'the default camera looks down -z');
  turn(8 * DEG); f.step(100);
  assert.ok(Math.abs(f.yaw - look0) < 1e-9 || Math.abs(Math.abs(f.yaw - look0) - 2 * Math.PI) < 1e-9, 'a small glance leaves it where it was');
  turn(90 * DEG);
  for (let t = 200; t < 4000; t += 16) f.step(t);
  const want = Math.atan2(Math.sin(90 * DEG + Math.PI), Math.cos(90 * DEG + Math.PI));
  assert.ok(Math.abs(Math.atan2(Math.sin(f.yaw - want), Math.cos(f.yaw - want))) < 0.02, 'it has glided to the new heading');
  // a snap turn: never more than slack off the middle of the view, even on the very next step
  turn(-150 * DEG); f.step(5000);
  const off = Math.atan2(Math.sin(-150 * DEG + Math.PI - f.yaw), Math.cos(-150 * DEG + Math.PI - f.yaw));
  assert.ok(Math.abs(off) <= 22 * DEG + 1e-9, `off ${off / DEG}`);
});

test('Follow: looking straight up or down holds it still; one step per frame however many eyes ask', () => {
  const { kit, turn } = rig();
  const f = new Follow(kit);
  f.step(0); const y = f.yaw;
  turn(2, -Math.PI / 2 + 0.05); f.step(100);
  assert.equal(f.yaw, y);
  turn(0.5); f.step(200); const y2 = f.yaw; f.step(201); f.step(202);
  assert.equal(f.yaw, y2, 'a second eye within 3 ms changes nothing');
});

test('Follow.place: dist metres out, below degrees under eye level, side to the left', () => {
  const { kit } = rig();
  const f = new Follow(kit); f.step(0);
  const out = f.place(new THREE.Vector3(), 1.3, 16);
  assert.ok(Math.abs(out.y - (1.6 - 1.3 * Math.sin(16 * DEG))) < 1e-9);
  assert.ok(Math.abs(out.distanceTo(f.head) - 1.3) < 1e-9);
  assert.ok(Math.abs(out.z - -1.3 * Math.cos(16 * DEG)) < 1e-6, 'straight ahead');
  const left = f.place(new THREE.Vector3(), 1.3, 0, 20);
  assert.ok(left.x < 0, 'the camera looks down -z, so its left is -x');
});

test('HeadTag: wraps to lines at a fixed angular size, shrinks only past maxLines, hides when empty', () => {
  const { kit } = rig();
  const t = new HeadTag(kit);
  assert.equal(t.userData.hud, true);
  t.set('Powder: grab it from the keg');
  assert.equal(t.visible, true); assert.equal(t.nLines, 1);
  t.onBeforeRender();
  const e = t.matrixWorld.elements, lineH = 2 * 1.3 * Math.tan(4.2 * DEG / 2);
  assert.ok(Math.abs(Math.hypot(e[4], e[5], e[6]) - lineH) < 1e-9, 'one line is deg degrees tall');
  assert.ok(Math.abs(new THREE.Vector3(e[12], e[13], e[14]).distanceTo(new THREE.Vector3(0, 1.6, 0)) - 1.3) < 1e-6, 'dist ahead');
  const words = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ');   // 240 chars: three lines at 10 px a char
  t.set(words); assert.ok(t.nLines > 1 && t.nLines <= 3, `${t.nLines} lines`);
  t.onBeforeRender();
  assert.ok(Math.abs(Math.hypot(...Array.from(t.matrixWorld.elements.slice(4, 7))) - lineH * t.nLines) < 1e-6, 'still deg a line at 3 lines');
  t.set(words + ' ' + words + ' ' + words);   // too long for 3 lines: the whole shrinks, never more lines
  assert.equal(t.nLines, 3); t.onBeforeRender();
  assert.ok(Math.hypot(...Array.from(t.matrixWorld.elements.slice(4, 7))) < lineH * 3);
  t.set(''); assert.equal(t.visible, false);
});

test('vitals: lower defaults, a HeadTag; tags can share one Follow', () => {
  const { kit } = rig();
  const v = vitals(kit); assert.ok(v instanceof HeadTag);
  assert.equal(v.o.below, 11); assert.equal(v.o.dist, 1.15);
  const f = new Follow(kit), a = new HeadTag(kit, { follow: f }), b = new HudCard(kit, { follow: f });
  assert.equal(a.follow, b.follow);
  a.dispose(); b.dispose();
});

test('HudCard: a title and rows make a card of fixed apparent size; empty hides it; the colours are options', () => {
  const { kit } = rig();
  const c = new HudCard(kit, { side: -18, titleHex: '#abc' });
  c.set(''); assert.equal(c.visible, false);
  c.set('Round 2 of 5', [{ text: 'You 12', hex: '#7fe3a8' }, { text: 'Gizmo 9' }]);
  assert.equal(c.visible, true); assert.ok(g.texts.includes('Round 2 of 5'));
  const h = c.hdeg;
  c.set('Round 2 of 5', Array.from({ length: 12 }, (_, i) => ({ text: `Player ${i} ${i}` })));
  assert.ok(c.hdeg > h, 'taller with more rows');
  assert.ok(g.texts.filter(t => t.startsWith('Player')).length === 8, 'at most 8 rows');
  c.onBeforeRender();
  const e = c.matrixWorld.elements;
  assert.ok(Math.abs(Math.hypot(e[4], e[5], e[6]) - c.hdeg * 2 * 1.3 * Math.tan(DEG / 2)) < 1e-9);
  const p = new THREE.Vector3(e[12], e[13], e[14]);
  assert.ok(p.x > 0, 'side -18: to the right (+x for a camera looking down -z)');
  c.dispose();
});
