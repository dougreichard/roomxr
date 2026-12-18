# Changelog

## 0.3.1

Found on a Quest 3 in passthrough: the court sat well below the real floor, and the docked panel hung off to the side wherever you looked.

### Added
- Floor fix: kit.startFloorFix() makes the next trigger pull or pinch (off the panel) measure the real floor where a controller's bottom or a fingertip touches it, and moves the view so that is height 0, in VR and passthrough, together with the seated lift. kit.floorFixing and kit.floorNote say what is happening; kit.setFloorFix(m) sets it, setFloorFix(0) goes back to the headset's floor, cancelFloorFix() stops waiting. Remembered on the headset like the seated lift; start({ floorFix }) overrides it. A touch more than FLOOR_FIX_MAX (0.75 m) from the floor is refused.
- kit.touchLow(i): the lowest point of a hand now (a fingertip, the controller model's bottom, or the grip less 5 cm).

### Fixed
- A docked panel (kit.panelDock) followed your head, so it stayed off to the side however you turned and you could not face it. It now stays put in the room while it is within about 75 degrees of where you look, so you can turn to read it and aim at it, and moves again only once you turn well away, walk off, change panelDock, or recenter.

## 0.3.0

Five pieces every VR game ends up writing, moved in from a game: a HUD that stays with you, a wrist card, buttons in the room, and name tags that keep out from behind the panel. 0.x: a minor version may change behaviour; the one change is below, with its opt-out.

### Added

- **`HeadTag`, `vitals(kit)`, `HudCard`** (`roomxr/headtag`; docs/hud.md): a caption, a vitals line (a status arc ahead of you, 11 degrees below eye level) and a multi-line card kept at a fixed apparent size in front of the wearer. `HeadTag` extends `TextTag` and wraps long text to up to three lines at that size before it shrinks; both place themselves as they are drawn, so wherever they were added does not matter. Options for distance, angles, size, colours; `{ follow }` shares one anchor. They carry `userData.hud`.
- **`Follow`** (`roomxr/follow`, next to `followHead`, which is unchanged): the lazy gaze-follow they share, now a public class: it waits until you look well away, glides over, and never lags more than `slack` degrees.
- **`WristCard`, `drawWristCard`, `WRIST`** (`roomxr/wristcard`): a card on the forearm of either wrist, readable at arm's length: an action line that wraps to three lines and steps its type down before it would cut one (no ellipsis), a clock, the round, the scores best first with yours marked. Rides up the arm from a tracked hand's wrist joint or a controller's grip, facing the wearer. `hand` (or a function), `width`, `font`, `you`; `auto: false` lets a game drive `update(show)` and use its result to show something else when the wrist isn't tracked. Fits next to `WristButton`.
- **`kit.addWorldButton(mesh, { press, size })`, `kit.hitWorldButton(i)`, `kit.pokeWorldButtons()`**: a mesh in the scene pressed by a ray select (pinch or trigger) or a fingertip poke through its face. `addWorldButton` returns its remover. The panel still wins a ray that hits both. The poke check runs every frame by itself (nothing to do when no buttons exist).
- **`kit.hideTagsBehindPanel()`**: the mechanism for the change below, callable from your own loop.
- `tagFont()` in `label.js` (the family `setTagFont` set), used by the HUD pieces.
- `examples/hud.html`.

### Changed

- **Name tags now hide while the panel, a `HeadTag` or a `HudCard` is between them and the eye.** On by default, because a quad layer can't be depth-tested and every game that has name tags and the panel hit text running over the panel's buttons; the cost is a scene scan every 30 frames and a few vector operations per tag per frame. A sprite with `depthTest: false` that you want visible through the panel can't opt out one by one; turn the whole thing off with `new RoomKit({ hideTagsBehindPanel: false })`.
- `RoomKit.onSelect` looks at world buttons after the panel and before floor-tape marking. Nothing changes unless you added a world button.

## 0.2.1

Tagged on GitHub only, never published to npm: every fix here ships in 0.3.0.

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
