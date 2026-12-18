// node --test: the wrist card: its text wraps to three lines without an ellipsis, it rides the chosen wrist facing the wearer.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { stubDom } from './helpers.js';

const g = stubDom(10);   // 10 px a character: the card's text is 664 px wide, so 66 characters a line
const { WristCard, drawWristCard, WRIST } = await import('../src/wristcard.js');

const words = (n) => Array.from({ length: n }, (_, i) => `w${i % 10}`).join(' ');   // "w0 w1 ..." 3 chars a word + space

test('drawWristCard: the action line wraps to up to three lines with no ellipsis', () => {
  g.texts.length = 0;
  drawWristCard(g, { text: words(50), round: 'Round 2', left: 74, scores: [] });   // ~200 characters
  const lines = g.texts.filter(t => /^w\d/.test(t));
  assert.ok(lines.length >= 2 && lines.length <= 3, `${lines.length} lines`);
  assert.ok(!g.texts.some(t => t.includes('\u2026')), 'no ellipsis');
  assert.ok(g.texts.includes('\u23F1 1:14'), 'the clock');
  assert.ok(g.texts.includes('Round 2'));
});

test('drawWristCard: only an absurdly long line is cut, and the cut ends in an ellipsis', () => {
  g.texts.length = 0;
  drawWristCard(g, { text: words(400), scores: [] });
  assert.equal(g.texts.filter(t => /^w\d/.test(t)).length, 3);
  assert.ok(g.texts.some(t => t.endsWith('\u2026')));
});

test('drawWristCard: scores best first, the leader medalled, yours as "You", yours kept when not in the top three; low sorts the other way', () => {
  g.texts.length = 0;
  const scores = [{ name: 'A', score: 5 }, { name: 'B', score: 9 }, { name: 'C', score: 7 }, { name: 'D', score: 8 }, { name: 'Me', score: 1, me: true }];
  drawWristCard(g, { text: 'Go', scores });
  const shown = g.texts.filter(t => / \d$/.test(t));
  assert.deepEqual(shown, ['\u{1F947} B 9', 'D 8', 'C 7', 'You 1']);
  g.texts.length = 0;
  drawWristCard(g, { text: 'Go', scores, low: true }, { you: 'Me' });
  assert.equal(g.texts.filter(t => / \d$/.test(t))[0], '\u{1F947} Me 1');
});

function setup(o = {}) {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  cam.position.set(0, 1.6, 0); scene.add(cam);
  const joint = () => { const x = new THREE.Object3D(); scene.add(x); return x; };
  const lw = joint(), rw = joint(), grip = joint();
  lw.position.set(-0.2, 1.2, -0.35); rw.position.set(0.2, 1.2, -0.35); grip.position.set(0.2, 1.2, -0.35);
  scene.updateMatrixWorld(true);
  const frames = [];
  const kit = {
    scene,
    hands: [{ ok: true, src: { handedness: 'left', hand: {} } }, { ok: true, src: { handedness: 'right' } }],
    handObjs: [{ joints: { wrist: lw } }, {}], grips: [joint(), grip],
    renderer: { xr: { getCamera: () => cam } },
    onFrame: (fn) => { frames.push(fn); return () => { frames.splice(frames.indexOf(fn), 1); }; },
  };
  const card = new WristCard(kit, o);
  return { kit, card, scene, frames, lw, grip, step: () => { scene.updateMatrixWorld(true); frames.forEach(f => f()); } };
}

test('WristCard rides the left wrist up the forearm, facing the wearer', () => {
  const s = setup();
  s.card.set({ text: 'Dodge!', scores: [] });
  s.step();
  assert.equal(s.card.mesh.visible, true);
  const m = s.card.mesh; m.updateMatrixWorld(true); const e = m.matrixWorld.elements;
  assert.ok(m.position.distanceTo(s.lw.position) < 0.2 && m.position.distanceTo(s.lw.position) > 0.1, 'about 15 cm from the wrist joint');
  const toHead = new THREE.Vector3(0, 1.6, 0).sub(m.position).normalize(), normal = new THREE.Vector3(e[8], e[9], e[10]).normalize();
  assert.ok(normal.dot(toHead) > 0.999, 'its face is toward the eyes');
  assert.ok(Math.abs(m.geometry.parameters.width - WRIST.m) < 1e-9);
});

test('WristCard: the other wrist (a function is asked every frame), controllers use the grip, no tracked wrist gives false', () => {
  let side = 'left';
  const s = setup({ hand: () => side });
  s.card.set({ text: 'Go' });
  s.step(); assert.equal(s.card.mesh.visible, true);
  side = 'right'; s.step();
  assert.equal(s.card.mesh.visible, true);
  assert.ok(s.card.mesh.position.x > 0, 'on the right');
  assert.ok(s.card.mesh.position.distanceTo(s.grip.position) < 0.2, 'riding the controller');
  s.kit.hands[1].ok = false; s.step();
  assert.equal(s.card.mesh.visible, false, 'not tracked');
  assert.equal(s.card.update(), false);
  s.card.hand = 'left'; s.kit.hands[1].ok = true; s.step();
  assert.equal(s.card.mesh.visible, true);
});

test('WristCard: set(null) hides it; auto:false leaves the frame to update(show), which says whether it is on a wrist', () => {
  const s = setup({ auto: false });
  assert.equal(s.frames.length, 0);
  s.card.set({ text: 'Go' });
  s.scene.updateMatrixWorld(true);
  assert.equal(s.card.update(true), true);
  assert.equal(s.card.update(false), false); assert.equal(s.card.mesh.visible, false);
  s.card.set(null); assert.equal(s.card.update(true), false);
  const a = setup(); a.card.dispose(); assert.equal(a.frames.length, 0, 'dispose stops following');
});

test('WristCard redraws only when something changed', () => {
  const s = setup();
  g.texts.length = 0;
  s.card.set({ text: 'Go', left: 5, scores: [] }); const n = g.texts.length;
  s.card.set({ text: 'Go', left: 5, scores: [] }); assert.equal(g.texts.length, n);
  s.card.set({ text: 'Go', left: 4, scores: [] }); assert.ok(g.texts.length > n);
});
