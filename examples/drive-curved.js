// The curved panel (?curved): a ray at its right-hand edge lands near u = 1, and its edges are as far from
// the eyes as its middle. Whether it became a cylinder layer is reported, not checked: IWER has no layers,
// so that part needs a real headset.
//   npx roomxr-check "http://localhost:4391/examples/?curved" --drive=examples/drive-curved.js
(async () => {
  const steps = [], ok = (name, v, note = '') => steps.push(`${name}: ${v ? 'ok' : 'NO'}${note ? ' ' + note : ''}`);
  H.result = () => ({ pass: false, why: 'still running', steps });
  const k = H.kit;
  try {
    await H.wait(300);
    H.layer = k.layered ? k.quad?.constructor?.name : 'none (textured arc)';
    // Aim the right controller, held at the eyes, at a point on the arc 90% of the way to its right edge.
    const r = k.curveR, w = k.panel.geometry.boundingBox ?? (k.panel.geometry.computeBoundingBox(), k.panel.geometry.boundingBox);
    const half = (w.max.x - w.min.x) / 2;   // the arc's chord half-width
    const a = Math.asin(half / r) * 0.9, local = H.V(r * Math.sin(a), 0, r * (1 - Math.cos(a)));
    const world = k.panel.localToWorld(local);
    const eye = k.renderer.xr.getCamera().getWorldPosition(H.V());
    H.d.controllers.right.position.set(eye.x, eye.y - 0.05, eye.z);
    H.aim(1, H.toLocal(world)); await H.wait(150);
    const hit = k.hitPanel(1);
    ok('ray hits the arc near its edge', !!hit && hit.uv.x > 0.9 && hit.uv.x < 0.99, hit ? `u ${hit.uv.x.toFixed(3)}` : 'missed');
    ok('every point of it as far from the eyes', Math.abs(eye.distanceTo(world) - eye.distanceTo(k.panel.position)) < 0.08,
      `${eye.distanceTo(world).toFixed(2)} vs ${eye.distanceTo(k.panel.position).toFixed(2)} m`);
  } catch (e) { H.err = String(e?.message || e); }
  H.result = () => ({ pass: !H.err && steps.every(s => s.includes(': ok')), done: true, steps, layer: H.layer, err: H.err });
})();
