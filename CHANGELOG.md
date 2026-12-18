# Changelog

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
