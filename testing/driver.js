// Scripted wearer: page-side helpers for the emulated headset (loaded by roomxr/testing's headset.drive()).
// They move the emulated head and controllers and press buttons, in the kit's court frame. A driver script runs
// after this with H in scope and sets H.result = () => ({ pass, ... }) (add done: true to stop waiting on a fail).
window.H = (() => {
  const kit = window.__roomkit, d = window.__xrdev;
  if (!kit || !d) throw new Error('driver: no RoomKit (window.__roomkit) or emulated headset (window.__xrdev)');
  const T = kit.court.position.constructor;   // THREE.Vector3, without importing three here
  const ctl = (i) => d.controllers[i ? 'right' : 'left'];
  const H = {
    kit, d, V: (x = 0, y = 0, z = 0) => new T(x, y, z),
    wait: (ms) => new Promise(r => setTimeout(r, ms)),
    toWorld: (p) => kit.court.localToWorld(new T(p.x ?? p[0], p.y ?? p[1], p.z ?? p[2])),
    toLocal: (w) => kit.court.worldToLocal(w.clone()),
    /** Head position, court frame. */
    head: () => H.toLocal(kit.renderer.xr.getCamera().getWorldPosition(new T())),
    /** Put the head at a court-frame point. */
    headTo(p) { const w = H.toWorld(p); d.position.set(w.x, w.y, w.z); },
    /** Face a court-frame point. */
    face(p) {
      const h = kit.renderer.xr.getCamera().getWorldPosition(new T()), w = H.toWorld(p);
      const yaw = Math.atan2(h.x - w.x, h.z - w.z), pitch = Math.atan2(w.y - h.y, Math.hypot(w.x - h.x, w.z - h.z));
      const y = yaw / 2, q = pitch / 2;
      d.quaternion.set(Math.cos(y) * Math.sin(q), Math.sin(y) * Math.cos(q), -Math.sin(y) * Math.sin(q), Math.cos(y) * Math.cos(q));
    },
    /** Move controller i (0 left, 1 right) to a court-frame point. */
    handTo(i, p) { const w = H.toWorld(p); ctl(i).position.set(w.x, w.y, w.z); },
    /** Aim controller i's ray at a court-frame point. */
    aim(i, p) {
      const c = ctl(i), w = H.toWorld(p), from = new T(c.position.x, c.position.y, c.position.z);
      const q = new kit.camera.quaternion.constructor().setFromUnitVectors(new T(0, 0, -1), w.clone().sub(from).normalize());
      c.quaternion.set(q.x, q.y, q.z, q.w);
    },
    /** Buttons: 'trigger', 'squeeze', 'thumbstick', 'a-button', 'b-button', 'x-button', 'y-button', 'menu'. */
    press(i, btn, v = 1) { ctl(i).updateButtonValue(btn, v); },
    release(i, btn) { ctl(i).updateButtonValue(btn, 0); },
    async click(i, btn = 'trigger', ms = 120) { H.press(i, btn); await H.wait(ms); H.release(i, btn); await H.wait(200); },
    /** Push controller i's thumbstick (x, y in -1..1). */
    stick(i, x, y) { ctl(i).updateAxes('thumbstick', x, y); },
    /** Run fn(dt) about 60 times a second; errors are kept in H.err. */
    loop(fn) {
      let last = performance.now();
      H.timer = setInterval(() => { const t = performance.now(); try { fn((t - last) / 1000); } catch (e) { H.err = String(e?.stack || e).slice(0, 300); } last = t; }, 16);
    },
    stop() { clearInterval(H.timer); },
    result: () => ({ pass: false, why: 'the driver set no result' }),
  };
  return H;
})();
