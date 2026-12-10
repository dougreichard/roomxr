// The real room, in the emulator (needs a furnished room and ?planes):
//   npx roomxr-check "http://localhost:4391/examples/?planes" --room=sunlit_living_room --drive=examples/drive-room.js --secs=60
// Floor tapes: mark two, leave VR, come back: the court is back on them without marking (a persistent anchor).
// Tables: ask for a tabletop at 0.75 m and the court moves onto the room's table, its top on the real one;
// with tapes down too, and back on the tapes after.
(async () => {
  const steps = [], ok = (name, v, note = '') => steps.push(`${name}: ${v ? 'ok' : 'NO'}${note ? ' ' + note : ''}`);
  H.result = () => ({ pass: false, why: 'still running', steps });
  const k = H.kit, go = document.getElementById('go');
  const until = async (f, ms = 8000) => { const t = Date.now() + ms; while (Date.now() < t) { if (f()) return true; await H.wait(100); } return false; };
  try {
    // Tables first (quick setup), then the tapes.
    ok('planes detected', await until(() => k.planes?.list.length > 0), String(k.planes?.list.length ?? 0));
    const tables = k.planes?.tables() ?? [];
    ok('found a table', tables.length > 0, tables.map(t => `${t.label ?? '?'} ${t.y.toFixed(2)}m ${t.w.toFixed(2)}x${t.d.toFixed(2)}`).join(', '));
    k.setTableTop(0.75);
    const t = k.table;
    ok('court on a table', !!t && Math.abs(k.court.position.y + 0.75 - t.y) < 0.01, t ? `top ${t.y.toFixed(2)}, court y ${k.court.position.y.toFixed(2)}` : '');
    k.setTableTop(null);
    ok('back to the floor', k.court.position.y === 0 && !k.table);

    // Tapes: mark them with the right controller on the floor, 1.4 m apart, 1 m ahead.
    k.startMarking();
    const head = k.renderer.xr.getCamera().getWorldPosition(H.V());
    const c = H.d.controllers.right;
    for (const x of [-0.7, 0.7]) { c.position.set(head.x + x, 0.1, head.z - 1); await H.wait(150); await H.click(1); }
    ok('tapes marked', k.aligned && k.align.mode === 'marks');
    const at = k.court.position.clone(), yaw = k.court.rotation.y;
    ok('anchor saved', await until(() => !!localStorage.getItem('roomxr:anchor')));

    // Leave and come back: no marking this time.
    k.end(); await until(() => !k.presenting);
    await H.wait(500);
    k.align = { mode: null, step: 0, m1: null };   // a fresh page would start like this
    go.click();
    ok('back in VR', await until(() => k.presenting && k.frames > 5));
    ok('tapes remembered', await until(() => k.align.mode === 'marks' && k.aligned), k.alignNote ?? '');
    ok('court on the tapes again', k.court.position.distanceTo(at) < 0.02 && Math.abs(k.court.rotation.y - yaw) < 0.01, `${k.court.position.distanceTo(at).toFixed(3)} m`);

    // A table game with tapes down: the court still goes on the table, and the anchor doesn't pull it back.
    k.setTableTop(0.75);
    const t2 = k.table; await H.wait(500);
    ok('table with tapes', !!t2 && Math.abs(k.court.position.y + 0.75 - t2.y) < 0.01, t2 ? `top ${t2.y.toFixed(2)}` : 'no table');
    ok('anchor leaves it there', !!t2 && k.court.position.distanceTo(at) > 0.05);
    k.setTableTop(null); await H.wait(300);
    ok('back on the tapes after', k.court.position.distanceTo(at) < 0.02 && k.court.position.y === 0, `${k.court.position.distanceTo(at).toFixed(3)} m`);
  } catch (e) { H.err = String(e?.message || e); }
  H.result = () => ({ pass: !H.err && steps.every(s => s.includes(': ok')), done: true, steps, err: H.err });
})();
