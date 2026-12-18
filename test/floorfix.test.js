// node --test: RoomKit's floor fix (touch the real floor) and the docked panel that stays put in the room.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { stubDom } from './helpers.js';

stubDom();
globalThis.XRRigidTransform ??= class { constructor(p) { this.position = p; } };
const { RoomKit, FLOOR_FIX_MAX } = await import('../src/kit.js');

/** A presenting RoomKit without WebXR: the reference space records the offsets it is given. */
function fakeKit({ ar = true } = {}) {
  const kit = Object.create(RoomKit.prototype);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  cam.position.set(0, 1.6, 0); scene.add(cam); cam.updateMatrixWorld(true);
  const base = { y: 0, getOffsetReferenceSpace(t) { return { y: t.position.y }; } };
  const xr = { isPresenting: true, space: base, getReferenceSpace() { return this.space; }, setReferenceSpace(s) { this.space = s; }, getCamera: () => cam };
  const grip = new THREE.Group(); scene.add(grip);
  const saved = {};
  Object.assign(kit, {
    o: {}, scene, ar, session: {}, renderer: { xr }, align: { mode: 'quick' }, seatWant: 0, seatable: false,
    hands: [{ src: {} }, { src: {} }], handObjs: [{}, {}], grips: [grip, new THREE.Group()], pulses: 0, notes: 0,
    pulse() { this.pulses++; }, onAlignChange() { this.notes++; },
    save(k, v) { saved[k] = v; }, load(k) { return saved[k] ?? null; },
  });
  return { kit, xr, grip, cam, saved };
}
/** The view's height offset now: how far the reference space origin was moved (metres, + = up). */
const shift = (xr) => xr.space.y;

test('a floor touch moves the view so the touched floor is height 0, and is remembered', () => {
  const { kit, xr, grip, saved } = fakeKit();
  kit.startFloorFix();
  assert.equal(kit.floorFixing, true); assert.match(kit.floorNote, /Touch the floor/);
  grip.position.set(0, 0.35, -0.4); grip.updateMatrixWorld(true);   // the real floor is 30 cm above the headset's (grip 5 cm above the bottom)
  kit.onSelect(0);
  assert.equal(kit.floorFixing, false);
  assert.ok(Math.abs(kit.floorFix - 0.3) < 1e-9);
  assert.ok(Math.abs(shift(xr) - 0.3) < 1e-9, 'the reference space origin moves up to the real floor');
  assert.equal(saved.floorfix, '0.300');
  assert.match(kit.floorNote, /30 cm above/); assert.equal(kit.pulses, 1);
  kit.setFloorFix(0);
  assert.equal(kit.floorFix, 0); assert.equal(saved.floorfix, null); assert.equal(xr.space.y, 0, 'back on the headset\'s floor');
});

test('a second touch corrects the first, and the seated lift adds to it in VR', () => {
  const { kit, xr, grip } = fakeKit({ ar: false });
  kit.setFloorFix(0.2);
  kit.seatWant = 0.4; kit.syncSeat();
  assert.ok(Math.abs(shift(xr) - (0.2 - 0.4)) < 1e-9, 'up to the real floor, then down by the lift');
  // In the moved space the real floor sits at the lift's height; a touch 5 cm above that leaves the fix alone.
  kit.startFloorFix();
  grip.position.set(0, 0.4 + 0.05 + 0.1, 0); grip.updateMatrixWorld(true);   // touched 10 cm above the floor in use
  kit.onSelect(0);
  assert.ok(Math.abs(kit.floorFix - 0.3) < 1e-9, 'the fix grows by the 10 cm the touch was off');
});

test('a touch far from any floor is refused and it keeps waiting', () => {
  const { kit, grip } = fakeKit();
  kit.startFloorFix();
  grip.position.set(0, 1.2, 0); grip.updateMatrixWorld(true);
  kit.onSelect(0);
  assert.equal(kit.floorFixing, true); assert.equal(kit.floorFix ?? 0, 0);
  assert.match(kit.floorNote, /above the floor/);
  assert.equal(kit.setFloorFix(5), FLOOR_FIX_MAX, 'set by hand it is kept within the limit');
});

test('a docked panel stays put while you turn toward it, and follows once you turn well away', () => {
  const { kit, cam } = fakeKit();
  kit.panel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1)); kit.panelOpen = true; kit.panelScale = 1;
  kit.panelDock = 0.62;
  kit.placePanel(true);
  const spot = kit.panel.position.clone();
  assert.ok(spot.x < -0.4, 'docked to the left');
  const look = (yaw) => { cam.rotation.set(0, yaw, 0); cam.updateMatrixWorld(true); };
  look(0.62); for (let i = 0; i < 60; i++) kit.placePanel(false, 1 / 60);   // turned to face it
  assert.ok(kit.panel.position.distanceTo(spot) < 1e-6, 'it waits where it was');
  look(-1.0); for (let i = 0; i < 240; i++) kit.placePanel(false, 1 / 60);  // turned far the other way
  assert.ok(kit.panel.position.distanceTo(spot) > 0.5, 'it came along');
  kit.panelDock = 0; kit.placePanel(true);
  assert.equal(kit._dockAt, null);
});
