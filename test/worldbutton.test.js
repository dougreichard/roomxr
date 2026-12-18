// node --test: RoomKit's world buttons (ray select and fingertip poke) and hideTagsBehindPanel.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { stubDom } from './helpers.js';

stubDom();
const { RoomKit } = await import('../src/kit.js');
const { TextTag } = await import('../src/label.js');
const { HeadTag } = await import('../src/headtag.js');

/** The parts of a RoomKit these methods use, on the real prototype, no WebXR. */
function fakeKit(o = {}) {
  const kit = Object.create(RoomKit.prototype);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  cam.position.set(0, 1.6, 0); cam.updateMatrixWorld(true); scene.add(cam);
  const ray = () => { const c = new THREE.Group(); scene.add(c); return c; };
  const tip = new THREE.Object3D(); scene.add(tip);
  Object.assign(kit, {
    o: { panelCanvas: { width: 1024, height: 900 }, onPanelClick: () => { kit.panelClicks++; }, ...o }, panelClicks: 0, pulses: 0,
    scene, raycaster: new THREE.Raycaster(), rays: [ray(), ray()], align: {},
    hands: [{ src: { handedness: 'left', hand: {} } }, { src: { handedness: 'right' } }], handObjs: [{ joints: { 'index-finger-tip': tip } }, {}],
    renderer: { xr: { getCamera: () => cam } },
    pulse() { this.pulses++; },
  });
  return { kit, scene, cam, tip };
}
const button = (scene, z = -1) => {
  const b = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.2), new THREE.MeshBasicMaterial());
  b.position.set(0, 1.4, z); scene.add(b); b.updateMatrixWorld(true);
  return b;
};

test('addWorldButton: a ray select presses the button it points at, once, with a buzz; the remover stops it', () => {
  const { kit, scene } = fakeKit();
  const b = button(scene), presses = [];
  const off = kit.addWorldButton(b, { press: (i) => presses.push(i), size: [0.4, 0.2] });
  assert.deepEqual(b.userData.size, [0.4, 0.2]);
  kit.rays[1].position.set(0, 1.4, 0); kit.rays[1].updateMatrixWorld(true);   // pointing down -z at the button
  kit.onSelect(1);
  assert.deepEqual(presses, [1]); assert.equal(kit.pulses, 1);
  kit.rays[0].position.set(2, 1.4, 0); kit.rays[0].updateMatrixWorld(true);
  kit.onSelect(0); assert.equal(presses.length, 1, 'pointing past it');
  b.visible = false; kit.onSelect(1); assert.equal(presses.length, 1, 'hidden buttons are not pressed');
  b.visible = true; off(); kit.onSelect(1); assert.equal(presses.length, 1, 'removed');
});

test('a ray that hits the panel is the panel\'s, not the button behind it', () => {
  const { kit, scene } = fakeKit();
  const b = button(scene, -2), presses = [];
  kit.addWorldButton(b, { press: () => presses.push(1) });
  kit.panel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial()); kit.panel.position.set(0, 1.4, -0.75); scene.add(kit.panel); kit.panel.updateMatrixWorld(true);
  kit.rays[0].position.set(0, 1.4, 0); kit.rays[0].updateMatrixWorld(true);
  kit.onSelect(0);
  assert.equal(kit.panelClicks, 1); assert.equal(presses.length, 0);
});

test('pokeWorldButtons: a fingertip coming through the face from the front presses it once; it must back out to press again', () => {
  const { kit, scene, tip } = fakeKit();
  const b = button(scene, -1), presses = [];
  kit.addWorldButton(b, { press: (i) => presses.push(i), size: [0.4, 0.2] });
  const at = (x, y, z) => { tip.position.set(x, y, z); scene.updateMatrixWorld(true); kit.pokeWorldButtons(); };
  at(0, 1.4, -0.9);   // 10 cm in front of it (the face is at z = -1, facing +z)
  assert.equal(presses.length, 0);
  at(0, 1.4, -0.99); at(0, 1.4, -1.02);
  assert.deepEqual(presses, [0], 'pressed once, buzzing hand 0');
  at(0, 1.4, -1.03); at(0, 1.4, -1.0);
  assert.equal(presses.length, 1, 'still the same press');
  at(0, 1.4, -0.8); at(0, 1.4, -1.02);
  assert.equal(presses.length, 2, 'backed out, poked again');
  at(0.5, 1.4, -0.8); at(0.5, 1.4, -1.02);
  assert.equal(presses.length, 2, 'beside it: no');
  at(0, 1.4, -1.5);
  assert.equal(presses.length, 2, 'coming from behind: no');
});

// ---- hideTagsBehindPanel ----
function tagAt(scene, x, y, z) {
  const t = new TextTag({ height: 0.09 }); t.set('Gizmo'); t.position.set(x, y, z); scene.add(t); t.updateMatrixWorld(true); return t;
}
function withPanel(kit, scene) {
  kit.panel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
  kit.panel.position.set(0, 1.6, -0.75); kit.panel.visible = true; scene.add(kit.panel); kit.panel.updateMatrixWorld(true);
}

test('hideTagsBehindPanel: a tag behind the open panel is hidden, one beside it is not, and it comes back when the panel closes', () => {
  const { kit, scene } = fakeKit();
  withPanel(kit, scene);
  const behind = tagAt(scene, 0, 1.6, -3), beside = tagAt(scene, 3, 1.6, -3), near = tagAt(scene, 0, 1.6, -0.5);
  kit.hideTagsBehindPanel();
  assert.equal(behind.material.visible, false);
  assert.equal(beside.material.visible, true);
  assert.equal(near.material.visible, true, 'in front of the panel is in front of it');
  kit.panel.visible = false; kit.hideTagsBehindPanel();
  assert.equal(behind.material.visible, true, 'back when the panel goes');
});

test('hideTagsBehindPanel: a HeadTag / HudCard (userData.hud) hides a tag behind it, and is never hidden itself', () => {
  const { kit, scene } = fakeKit();
  const cap = new HeadTag(kit); scene.add(cap); cap.set('Powder: grab it from the keg');
  cap.onBeforeRender(); cap.updateMatrixWorld(false);
  const p = new THREE.Vector3().setFromMatrixPosition(cap.matrixWorld);
  const behind = tagAt(scene, p.x * 2, 1.6 + (p.y - 1.6) * 2, p.z * 2);   // twice as far, straight behind its middle
  const far = tagAt(scene, 4, 1.6, -3);
  kit.hideTagsBehindPanel();
  assert.equal(behind.material.visible, false);
  assert.equal(far.material.visible, true);
  assert.equal(cap.material.visible, true);
});

test('hideTagsBehindPanel is on unless the kit is made with hideTagsBehindPanel: false', () => {
  assert.equal(typeof RoomKit.prototype.hideTagsBehindPanel, 'function');
  const k = new RoomKit({ hideTagsBehindPanel: false });
  assert.equal(k.o.hideTagsBehindPanel, false);
  assert.equal(new RoomKit().o.hideTagsBehindPanel, undefined, 'unset means on');
});
