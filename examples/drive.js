// Scripted wearer for the demo (examples/index.html):
//   npx roomxr-check http://localhost:4391/examples/ --drive=examples/drive.js
// Grabs a ball with the grip and throws it, hides and shows the panel with B, and walks with the left stick.
(async () => {
  const steps = [], ok = (name, v, note = '') => steps.push(`${name}: ${v ? 'ok' : 'NO'}${note ? ' ' + note : ''}`);
  const fin = (extra = {}) => ({ pass: !H.err && steps.every(s => s.includes(': ok')), done: true, steps, err: H.err, ...extra });
  H.result = () => ({ pass: false, why: 'still running', steps });
  try {
    // Grab: hand on the ball, grip, carry it 30 cm to the right; then swing and let go.
    const ball = demo.balls[2], from = ball.position.clone();
    H.handTo(1, from); await H.wait(300);
    H.press(1, 'squeeze'); await H.wait(200);
    for (let k = 1; k <= 10; k++) { H.handTo(1, from.clone().add(H.V(0.03 * k, 0, 0))); await H.wait(30); }
    ok('the ball follows the hand', ball.position.distanceTo(from) > 0.2, ball.position.distanceTo(from).toFixed(2));
    for (let k = 1; k <= 6; k++) { H.handTo(1, from.clone().add(H.V(0.3, 0.05 * k, -0.08 * k))); await H.wait(16); }
    H.release(1, 'squeeze'); await H.wait(50);
    ok('let go throws it', ball.userData.v.length() > 1, ball.userData.v.length().toFixed(1) + ' m/s');

    // Panel: B hides it and shows it again.
    const was = H.kit.panelOpen;
    await H.click(1, 'b-button'); const hid = H.kit.panelOpen !== was;
    await H.click(1, 'b-button');
    ok('B toggles the panel', hid && H.kit.panelOpen === was);

    // Walk: left stick forward for half a second moves the court past you. Point the controller at the floor
    // first: on the panel the stick scrolls it instead.
    const lc = H.d.controllers.left.position;
    H.aim(0, H.toLocal(H.V(lc.x, 0, lc.z - 0.3))); await H.wait(100);
    const c0 = H.kit.court.position.clone();
    H.stick(0, 0, -1); await H.wait(500); H.stick(0, 0, 0);
    ok('left stick walks', H.kit.court.position.distanceTo(c0) > 0.2, H.kit.court.position.distanceTo(c0).toFixed(2) + ' m');
  } catch (e) { H.err = String(e?.message || e); }
  H.result = () => fin();
})();
