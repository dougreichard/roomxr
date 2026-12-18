// Stand-ins so the browser-only parts can run under node: a canvas for text tags, and a kit with just enough of RoomKit.
import * as THREE from 'three';
import { HandSystem } from '../src/handsys.js';

/** `char`: pixels a character is wide for measureText (default: every string is 40 px wide). Returns the context: `g.texts` lists what fillText drew. */
export function stubDom(char = 0) {
  const texts = [];
  const g = { texts, measureText: (s) => ({ width: char ? String(s).length * char : 40 }), clearRect() {}, beginPath() {}, roundRect() {}, fill() {}, stroke() {}, fillText(t) { texts.push(t); }, set font(v) {}, set fillStyle(v) {}, set strokeStyle(v) {}, set lineWidth(v) {}, set textAlign(v) {}, set textBaseline(v) {} };
  globalThis.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => g }) };
  return g;
}

/** A kit with a court, two controllers' grips and the hand system, no WebXR. */
export function fakeKit() {
  stubDom();
  const scene = new THREE.Scene(), court = new THREE.Group();
  scene.add(court);
  const grips = [0, 1].map(() => { const g = new THREE.Group(); scene.add(g); return g; });
  const kit = {
    scene, court, grips, handObjs: [{}, {}], showModels: undefined, handsForControllers: true,
    hands: ['left', 'right'].map(h => ({ src: { handedness: h, gamepad: { buttons: [] } }, ok: true, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), hist: [] })),
    throwVel: () => new THREE.Vector3(1, 2, 3),
    listeners: new Set(), onFrame(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
    headFlat: () => ({ head: new THREE.Vector3(0, 1.6, 0), fwd: new THREE.Vector3(0, 0, -1) }),
  };
  kit.handsys = new HandSystem(kit); kit.handsys.init();
  kit.hold = (i, o, p, x) => kit.handsys.hold(i, o, p, x);
  kit.release = (i, x) => kit.handsys.release(i, x);
  kit.holding = (i) => { const h = kit.hands[i].holding; return h ? { obj: h.obj, pose: h.pose, id: h.id } : null; };
  kit.handShape = (i) => kit.handsys.shape(i);
  /** Move controller i and run a frame. */
  kit.put = (i, pos, quat = new THREE.Quaternion(), dt = 0.016) => {
    kit.grips[i].position.copy(pos); kit.grips[i].quaternion.copy(quat); kit.grips[i].visible = true; kit.grips[i].updateMatrixWorld(true);
    kit.hands[i].pos.copy(court.worldToLocal(pos.clone()));
    kit.handsys.update(dt);
  };
  return kit;
}
