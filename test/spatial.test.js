// node --test: positional sound, against a stand-in AudioContext.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SpatialAudio } from '../src/spatial.js';
import { fakeKit } from './helpers.js';

const param = () => ({ value: 0, setValueAtTime(v) { this.value = v; } });
function fakeContext() {
  const made = [];
  const node = (extra = {}) => ({ connect(n) { this.to = n; return n; }, disconnect() { this.gone = true; }, ...extra });
  const ctx = {
    currentTime: 0, state: 'running', destination: node({ name: 'destination' }), made,
    listener: { positionX: param(), positionY: param(), positionZ: param(), forwardX: param(), forwardY: param(), forwardZ: param(), upX: param(), upY: param(), upZ: param() },
    createPanner() { const p = node({ positionX: param(), positionY: param(), positionZ: param() }); made.push(p); return p; },
    createGain() { return node({ gain: param() }); },
    createBufferSource() { const s = node({ playbackRate: param(), start(t) { this.startedAt = t; }, stop() { this.stopped = true; } }); made.push(s); return s; },
  };
  return ctx;
}
const buf = { duration: 0.4 };

test('a sound plays from a court position, in world coordinates', () => {
  const kit = fakeKit(), ctx = fakeContext(), out = ctx.destination;
  kit.court.position.set(2, 0, 1); kit.court.rotation.y = Math.PI / 2; kit.court.updateMatrixWorld(true);
  const sp = new SpatialAudio(kit, { context: ctx, out });
  const h = sp.play(buf, new THREE.Vector3(1, 0.5, 0), { vol: 0.7, rate: 1.2 });
  const panner = ctx.made[0];
  // court (1, .5, 0) turned a quarter turn and moved by (2, 0, 1): world (2, .5, 0)
  assert.ok(Math.abs(panner.positionX.value - 2) < 1e-9 && Math.abs(panner.positionY.value - 0.5) < 1e-9 && Math.abs(panner.positionZ.value - 0) < 1e-9, [panner.positionX.value, panner.positionZ.value].join());
  assert.equal(panner.distanceModel, 'inverse');
  assert.equal(panner.refDistance, 1.5);
  assert.equal(panner.to, out, 'the panner feeds the output');
  assert.equal(ctx.made[1].playbackRate.value, 1.2);
  assert.equal(ctx.made[1].startedAt, 0);
  assert.ok(h.stop);
  sp.dispose();
});

test('volume zero plays nothing; names go through resolve()', () => {
  const kit = fakeKit(), ctx = fakeContext();
  let vol = 0;
  const sp = new SpatialAudio(kit, { context: ctx, out: ctx.destination, volume: () => vol, resolve: (n) => n === 'thud' ? buf : null });
  assert.equal(sp.play('thud', [0, 0, 0]), null, 'muted');
  vol = 1;
  assert.equal(sp.play('nope', [0, 0, 0]), null, 'unknown name');
  assert.ok(sp.play('thud', [0, 0, 0]));
  sp.dispose();
});

test('the listener follows the head; an attached loop follows its object', () => {
  const kit = fakeKit(), ctx = fakeContext();
  const cam = new THREE.PerspectiveCamera(); cam.position.set(1, 1.6, 2); cam.rotation.y = Math.PI / 2; cam.updateMatrixWorld(true);
  kit.renderer = { xr: { getCamera: () => cam } };
  const sp = new SpatialAudio(kit, { context: ctx, out: ctx.destination });
  const cannon = new THREE.Object3D(); kit.court.add(cannon); cannon.position.set(0, 1, -3); cannon.updateMatrixWorld(true);
  const h = sp.attach(cannon, buf);
  sp.update();
  assert.deepEqual([ctx.listener.positionX.value, ctx.listener.positionY.value, ctx.listener.positionZ.value], [1, 1.6, 2]);
  assert.ok(Math.abs(ctx.listener.forwardX.value + 1) < 1e-9, 'looking down -X after a quarter turn');
  assert.equal(ctx.made[1].loop, true);
  cannon.position.set(3, 1, -3); cannon.updateMatrixWorld(true);
  sp.update();
  assert.equal(ctx.made[0].positionX.value, 3, 'the sound moved with it');
  h.stop(); sp.dispose();
});

test('node() hands back a panner for a game that plays its own samples (playSample out:)', () => {
  const kit = fakeKit(), ctx = fakeContext(), sp = new SpatialAudio(kit, { context: ctx, out: ctx.destination });
  const p = sp.node([0, 1, -2], { ref: 3, life: 0.01 });
  assert.equal(p.refDistance, 3);
  assert.equal(p.positionZ.value, -2);
  assert.equal(p.to, ctx.destination);
  sp.dispose();
});
