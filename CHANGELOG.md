# Changelog

## 0.2.1

Fixes, and three small options.

- **Leaks fixed.** `HandRig.dispose()` frees each hand's bone texture (`skeleton.dispose()`), so every hand that came and went (a controller hand, another player's figure) no longer left one in GPU memory. A `Presence` figure that goes (`remove`, `keep`, `dispose`) now lets go of what its hands held through the held table's `dispose(obj)`, as a hand change already did.
- **Relaxed hands at rest.** A controller hand with nothing pressed or touched is now softly bent (`HAND_SHAPES.relaxed`) instead of flat open. `new RoomKit({ idleHand: 'open' })`, or `controllerShape(gp, { idle: 'open' })`, keeps the old look.
- **`kit.panelDock` and `kit.panelScale`.** `panelDock` (radians, + to the left) floats the panel off to one side, further and lower, so a podium or a game's own board can have the middle of the view; `panelScale` shrinks or grows it. Both ease, and can change any frame; the quad layer follows the scale. `panelDockDist` (1 m) and `panelDockDrop` (0.22 m) tune the dock.
- **Readable tags at any distance.** `tagMinSize(rad)` (or `new TextTag({ minRad })`): in a headset a tag grows with distance just enough to stay that tall as seen, from up to 5 m and at most 3x; 0.046 rad reads well on a Quest 3. Off by default. `growToMin(obj, camera, rad)` does the same for your own sprites or planes; `tagMin.peek = true` for a screenshot view that draws what a headset would.

## 0.2.0

New, all optional and backwards compatible (a game that changes nothing sees the same behaviour, except that a controller now shows a hand: `kit.handsForControllers = false` brings the controller models back).

- **Hands on controllers.** The generic hand mesh is drawn on each controller and posed from the gamepad: open at rest, a fist on squeeze, pointing when the trigger finger is up (where the gamepad reports touch), the thumb on the buttons or up. Same skin tint and pulse flash as bare hands. `kit.handsForControllers` (default `true`). `HandRig`, `HAND_SHAPES`, `controllerShape`.
- **`kit.hold(i, obj, pose, opts)` / `kit.release(i)` / `kit.holding(i)` / `kit.handShape(i)`.** Grips `palm`, `fingers`, `pinch`, `fist`, `two`; the object turns with the wrist and the hand takes the grip's shape. `release` returns `{ obj, pos, quat, vel, angVel, pose, id }`; `vel` is `kit.throwVel(i)`, unchanged. Bare hands too (the object snaps to the tracked joints). `kit.resetGame()` lets go.
- **`kit.podium`** (`Podium`): the results podium (blocks, figures, names, scores, confetti, a headline, a fanfare hook).
- **`Presence`, `Swing`**: other players drawn from pose messages, with hands and what they hold; a computer player's swing.
- **`poseMsg`** adds `lq`, `rq` (hand orientation), `hs` (hand shape) and `holding` (ids), all optional and ignored by older receivers.
- **`kit.spatial`** (`SpatialAudio`): positional sound (`play`, `attach`, `node`), through the shared context and master volume. `setSfxMuted()`, `sfxMuted()`, `sfxOutput()` in `sfx.js`.
- Controller models are now loaded only when hands for controllers are off or their mesh can't load.
- `testing`: headless Chrome runs with `--mute-audio`.
- Examples: `hold.html`, `hands.html`, `serve.js`; `index.html` picks up balls with `kit.hold`; a copy of the generic-hand mesh in `examples/xrprofiles` (MIT, from @webxr-input-profiles/assets).

## 0.1.9

`bin` path without `./`.
