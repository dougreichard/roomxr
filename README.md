# roomxr

Shared-room WebXR for [three.js](https://threejs.org). Several headsets in one real room share one play area, games work with bare hands, avatars move like the people wearing the headsets, and menu panels stay sharp on Meta Quest.

roomxr is a set of plain ES modules on top of three.js. It doesn't use an engine, an ECS, React or a build step. You keep your own scene and game loop.

![Two mannequins driven by RigDriver: one reaching up and out, one crouching with bent knees and a turned head](https://raw.githubusercontent.com/dougreichard/roomxr/main/docs/avatars.png)

It came out of a party-game server where 3+ Quests play together in a living room while others join on phones and a TV. Most WebXR libraries assume one player alone in a room. roomxr is built for a group sharing one.

## What's in it

| Module | What it does |
|---|---|
| `RoomKit` | One immersive session: **passthrough** when the headset has it, else a plain VR room. Includes:<ul><li>**The court**, a `THREE.Group` every headset agrees on: each player touches the same two tape marks on the real floor, so co-located players line up. **Quick setup** places it in front of you instead (solo or remote play).</li><li>**Room fit**: a game says how much floor it needs, and the court scales down to the wearer's Guardian boundary.</li><li>Palm positions and velocities in court coordinates, a throw velocity that forgives late releases, pinch, fist or grip grabbing (`kit.grabbing(i)`) and haptics (`kit.pulse(i)`, which flashes a bare hand instead, so hand-tracking players get the feedback too).</li><li>A floating **panel** from any canvas, drawn as a **WebXR quad layer** when available, so its text is sharp. It falls back to a textured plane.</li><li>Stick walking and snap turns, plus a performance meter (draw calls, triangles, live textures).</li></ul> |
| Hands (`kit.hold`, `HandRig`) | **A hand on every controller**: the generic hand mesh, posed from the gamepad (open, fist on squeeze, pointing with the trigger finger up, thumb up). **`kit.hold(i, obj, 'palm' \| 'fingers' \| 'pinch' \| 'fist' \| 'two')`** puts an object in a hand: it turns with the wrist, the hand takes the grip's shape, and `kit.release(i)` gives it back with the same throw velocity as before (plus spin). Works with bare hands too. See [docs/hands.md](docs/hands.md). |
| `kit.podium` | A results podium in the room: gold, silver and bronze blocks, a figure and a name and score on each, confetti, a headline sign, facing the wearer. [docs/podium.md](docs/podium.md) |
| `Presence`, `Swing` | Other players: head, arms, **hands posed as theirs are, and what they hold**, from the pose messages; a computer player's wind-up and swing. [docs/presence.md](docs/presence.md) |
| `kit.spatial` | **Positional sound**: play a sample from a place, loop one on an object, or hand a panner to the sample player you already have. [docs/sound.md](docs/sound.md) |
| `Actions` | Name actions, not buttons. Each one binds controller buttons **and** a hand gesture (pinch, fist, point, slam, flick, palmUp), so every game also plays hands-only. |
| `WristButton` | A watch-style button on the back of the wrist. Look at it and poke it. It is the hands-only menu button. |
| `HeadTag`, `vitals`, `HudCard` | **A HUD that stays with you**: a caption, a vitals line or a score card at a fixed apparent size, ahead of you and a little below eye level, following your gaze lazily (`Follow`), wrapping long text to three lines. [docs/hud.md](docs/hud.md) |
| `WristCard` | **A card on your forearm** (either wrist) readable at arm's length: the action line wrapped to three lines without an ellipsis, the clock, the round and the scores. Sits up the arm from `WristButton`. [docs/hud.md](docs/hud.md#wristcard) |
| `kit.addWorldButton(mesh)` | A button anywhere in the room: a mesh a pinch or trigger aims at, or a fingertip pokes. [docs/hud.md](docs/hud.md#world-buttons) |
| `kit.hideTagsBehindPanel()` | Name tags hide while the panel or a HUD card is between them and your eye (a quad layer can't be depth tested). On by default. [docs/hud.md](docs/hud.md#name-tags-behind-the-panel) |
| `RigDriver` | Drives a rigged avatar from the streamed pose (head + two palms): body under the head, turning when the head turns far enough, crouching, head look, and **two-bone arm IK**. Works with Unreal/Synty, Mixamo and VRM bone names, or a map you pass. |
| `mannequin()` | A jointed figure built in code, with no model file or licence to worry about. Use it as a default avatar, or a stand-in until a real model loads. |
| `TextTag`, `tag` | Text sprites for name tags, scores and HUDs. `TextTag.set(text)` only redraws when the text changes and reuses its texture, so it doesn't leak. `tagMinSize(rad)` keeps tags readable from afar in a headset. |
| `posePump`, `poseMsg` | Stream `{ h, l, r }` (head pose, left and right palm) 20× a second, rounded to the millimetre. Palms go by handedness. |
| `mergeStatic` | Merges static scenery that shares a material into one mesh per material, so hundreds of small pieces become a handful of draw calls. |
| `tone`, `noise` | Synth sound effects on one shared AudioContext with one volume. |
| `followHead` | Keeps a sign readable wherever the game is: it floats ahead of you and turns with you, lazily, so it doesn't swim with every glance. |
| `clearOfEyes` | A factor for an effect's opacity that fades smoke and bursts out as they reach the wearer's face, instead of filling the view. |
| `Vignette` | Comfort: darkens the edges of the view while the sticks slide or turn you. On by default (`comfort: false` turns it off). |
| `CourtAnchor`, `RoomPlanes` | The real room: a persistent anchor that brings the court back on the floor tapes next session, and detected planes for putting a game on a real table. RoomKit uses both; see [The court](#the-court-and-co-location). |
| `roomxr/testing`, `roomxr-check` | **CI for WebXR:** a headless emulated Quest 3 (Meta's IWER in headless Chrome, driven over DevTools) and scripted wearers that move the head and hands and press buttons. See [Testing](#testing). |

## Quick start

```html
<script type="importmap">{ "imports": { "three": "https://unpkg.com/three@0.187.0/build/three.module.js" } }</script>
<script type="module">
import * as THREE from 'three';
import { RoomKit, Actions, WristButton, RigDriver, mannequin, posePump } from 'https://unpkg.com/roomxr/src/index.js';

const kit = new RoomKit();
enterButton.onclick = async () => {
  await kit.start();                       // passthrough if the headset has it
  kit.placeFor({ depth: 1.5 });            // the court in front of you (or let players mark floor tapes)
  kit.court.add(myGameObjects);            // build your game in court coordinates

  const act = new Actions(kit, { jump: { buttons: ['a', 'x'], gesture: 'flick' } });
  new WristButton(kit, { onPress: () => kit.togglePanel() });

  const send = posePump(kit, (type, msg) => socket.emit(type, msg));
  kit.onFrame((dt) => {
    if (act.pressed('jump')) jump();
    send(dt);                              // others draw you from this
  });
};

// On every other screen (headset or TV): one avatar per remote player.
const body = mannequin({ color: 0xf08c3c });
court.add(body);
const rig = new RigDriver(body);
socket.on('pose', (msg) => rig.update(msg, 0.05));
</script>
```

Or with npm: `npm install roomxr three`, then `import { RoomKit } from 'roomxr'`.

```js
kit.hold(1, bag, 'palm', { id: 'bag' });                 // a bean bag in the right hand: cupped, turns with the wrist
const r = kit.release(1);  bag.userData.v.copy(r.vel);   // let go: the throw velocity is what it always was, plus r.angVel
kit.podium.show({ headline: 'Cornhole', places: [{ name: 'Doug', score: '21', colour: 0x4dabf7 }, { name: 'Gus', score: '14' }] });
kit.spatial.play(thudBuffer, bag.position);              // a sound from where the bag landed
```

The demo in [`examples/index.html`](https://github.com/dougreichard/roomxr/blob/main/examples/index.html) has a figure that copies how you move, balls to grab and throw, a canvas panel and the wrist button. Open it with `?peek=1` to see it without a headset. Serve the repo folder (`node examples/serve.js 8080`, or `npx serve .`) and open `/examples/`. [`examples/hold.html`](https://github.com/dougreichard/roomxr/blob/main/examples/hold.html) is a table of things to pick up with each grip (and a figure across from you that holds what you hold; `?peek=1&podium=1` shows the podium), and [`examples/hands.html`](https://github.com/dougreichard/roomxr/blob/main/examples/hands.html) is a gallery of the hand's shapes and grips. [`examples/hud.html`](https://github.com/dougreichard/roomxr/blob/main/examples/hud.html) is the head-anchored HUD, a wrist card and a button in the room.

## The court and co-location

Every headset has its own idea of where the floor origin is. To share one room, put two pieces of tape on the floor about 2 m apart. Each player calls `kit.startMarking()` and touches tape 1, then tape 2, with a fingertip or controller (pinch or trigger). The court's origin is then halfway between the tapes, with +x pointing from tape 1 to tape 2, on every headset. Anything you place in `kit.court`, and every pose from `kit.headPose()` or `kit.hands[i].pos`, is in that shared frame. A server can check hits against streamed poses directly.

**Remembered settings.** Seated lift, floor fix, comfort, room fit, real tables and the tapes are kept in localStorage under `storageKey` (default `'roomxr'`). Override `kit.key(name)` to use keys your app already has.

**Controllers and hands.** `new RoomKit({ models: true })` shows a hand that bends with your fingers for tracked hands, and a hand on each controller (posed from the gamepad: [docs/hands.md](docs/hands.md)), in place of the palm spheres (which stay as hit zones; `kit.palms`). Serve the `dist/profiles` folder of [`@webxr-input-profiles/assets`](https://www.npmjs.com/package/@webxr-input-profiles/assets) (MIT) at `/xrprofiles`, or pass the path as `models`; only its `generic-hand` folder is needed (a copy is in `examples/xrprofiles`). Hand models are tinted toward `kit.setPalmColor(hex)`. `kit.showModels = false` hides them, for a game that draws its own hands. `kit.handsForControllers = false` shows the controllers' own models instead (those need the whole profiles folder).

**Games ending.** Call `kit.resetGame()` when a game ends: it puts back what the game changed on the kit (grab mode, walking, the palm colour, fog and sky, a court the game placed itself, room fit, table). A game can change anything else for its own time with `kit.scoped(obj, key, value)`, or darken the plain VR room with `kit.dimWorld(0.2, 0x05060f)`, and `resetGame()` undoes those too. `HeadVeil` gives blinks, hit flashes and fades.

**Remembered tapes.** After marking, the kit anchors the court with a persistent anchor (`anchors: true`, the default). Next session on the same headset it comes back on the tapes with no marking, and `kit.alignNote` says so. `kit.useQuickSetup()` sets the tapes aside and `kit.backToTapes()` puts the court on them again without marking (`kit.hasTapes` says whether there are any); marking again replaces them, and `kit.forgetTapes()` deletes them. A game that moves the court itself while it runs (a cockpit seated around the player's head, zero-G drifting) asks for that with `kit.placeFor({ own })` (see below), and the tapes stop pulling the court back.

**Real tables.** Start with `new RoomKit({ planes: true })` and call `kit.setTableTop(0.75)` from a table game (0.75 m being the height the game draws its tabletop at). In passthrough with quick setup, the court moves onto the nearest detected table, preferring one near that height, and up or down so the game's top meets the real one. `kit.table` says which table, or null. The room scan can settle a few seconds in and move every plane; the kit finds the table again when that happens. With no boundary (stationary mode, `kit.stationary`) only a table within 1 m of the player's head counts, since they won't walk to it. `kit.setRealTable(false)` keeps the game's own table (remembered); `kit.realTable` reads it, for a settings switch. Quest asks the player to allow spatial data the first time, so only ask for planes in games that use a table.

**Docked panel.** `kit.panelDock = 0.6` floats the panel 0.6 rad to the left (negative: right), 1 m off and a little lower, while your game needs the middle of the view (a results podium, a board); `kit.panelDock = 0` brings it back. `kit.panelScale` shrinks or grows it. A docked panel stays put in the room while you turn to read it, and follows only once you turn well away.

**Curved panel.** `panelCurve: true` bends the panel round your head, so its edges are as near as its middle. It's a WebXR cylinder layer where the headset has them, and a textured arc elsewhere; rays hit the arc either way.

**Placement.** The kit alone moves the court, and only when something asks: entering VR, `kit.placeFor(request)`, quick setup, a recenter (the headset's reset event), a new room size or table setting, or tapes marked or found. Turning, walking about or the room scan updating never move it. Tell it once what your game wants and it keeps applying that:

- `kit.placeFor({ side, depth, x })`: the court's origin `depth` court-metres in front of the wearer (default `kit.quickDepth` or 1.1), with them on side 0 (the +z half) or 1 (the -z half), `x` along the court.
- `kit.placeFor({ stand: { x, z }, yaw })`: the wearer stands on that court spot (a lane, a seat), the court turned by `yaw`.
- `kit.placeFor({ own: fn })`: your game places the court itself in `fn` (a cockpit around the head, zero-G). The tapes wait, and `fn` runs again on a recenter.
- Any request can add `onPlaced()`, called after each placing (on the tapes too).

Floor tapes win over everything but `own`. A game that fits the room (`setFitArea`) is centred in the boundary, but only when the wearer stands inside it. A table game goes onto the real table. Each placing is logged in `kit.placeLog` (`{ why, rule, at }`), so you can see what moved the court and why. `kit.place(why)` places it again by the current request. `placeQuick(side)` and `quickPlace(side, depth)` still work as short forms.

## Testing

`roomxr-check` opens your page in a headless emulated Quest 3, presses your Enter VR button, and passes when the session runs, frames keep coming and the page throws nothing. Add a driver script to play it:

```sh
npm i -D iwer            # Meta's WebXR emulator (optional peer dependency)
npx roomxr-check http://localhost:8080/ --drive=test/drive.js --shot=view.png
```

The driver runs in the page with `H`, a scripted wearer. It works in the kit's court frame:

```js
(async () => {
  H.handTo(1, ball.position);                  // right hand onto the ball
  H.press(1, 'squeeze'); await H.wait(200);
  H.handTo(1, H.V(0.4, 1.2, -0.5));
  H.release(1, 'squeeze');
  await H.click(1, 'b-button');                // B hides the panel
  H.stick(0, 0, -1); await H.wait(500); H.stick(0, 0, 0);   // walk forward
  H.result = () => ({ pass: H.kit.panelOpen === false, done: true });
})();
```

`H` also has `headTo`, `face`, `aim`, `head()` and `loop(fn)`. [examples/drive.js](https://github.com/dougreichard/roomxr/blob/main/examples/drive.js) tests the demo (`npm run check:demo`). It prints one `ROOMXR PASS|FAIL {json}` line, including draw calls and triangles, and exits 0 or 1. Options: `--mode=vr` (a headset without passthrough), `--room=sunlit_living_room` (a furnished passthrough room; needs `@iwer/sem` and `esbuild`), `--head`, `--look`, `--secs`, `--start="expression"`, `--show`. From Node, `import { launch } from 'roomxr/testing'` gives the same headset to your own test runner.

The emulator checks logic, input and rendering, not comfort or frame timing: test those on a headset.

## Notes on Meta Quest

- **The panel button:** Quest Browser may keep the left ☰ button for itself. B / Y always reach the page, and the wrist button covers bare hands.
- **Reserved gesture:** Meta keeps "palm toward your face + pinch" for its system menu. None of the built-in gestures use it.
- **Avatars:** Meta's own Avatars SDK is native-only (Unity and Unreal). On the web, bring a rigged glTF, or use `mannequin()`.
- **Refresh rate:** `kit.start({ frameRate: 90 })` asks for 90 Hz when the headset allows it (`kit.setFrameRate(hz)` any time; save `'hz'` with `kit.save` and start uses it next time). three.js already applies full fixed foveation by default; `kit.start({ foveation })` changes it.
- **Seated play:** `kit.setSeated(true)` measures the seated head and lifts the view to standing eye height by offsetting the reference space, so the scene needs no changes. It returns the lift and remembers it on this headset, so the next `kit.start()` is seated too. `kit.setSeated(false)` stands you back up. In passthrough the lift would sink a floor-standing scene into the real floor, so there it applies only while `kit.seatable` is true (a cockpit, a tabletop); set it and call `kit.syncSeat()`. In VR it always applies, except on floor tapes, where only a `seatable` game lifts you (the others share the real floor with everyone).
- **Floor fix:** if the headset's floor is off (the scene sinks below the real floor or floats over it), `kit.startFloorFix()` and one touch of the floor with a controller or fingertip, then the trigger or a pinch, moves the view so the touched floor is height 0. It adds to the seated lift and is remembered on the headset; `kit.setFloorFix(0)` goes back to the headset's floor. Offer it beside Seated.
- **Hands and the panel:** bare hands get a pointer ray while the panel is up, and a dot marks where any ray meets it. Pinch (or pull the trigger) and drag up or down to scroll it through `onPanelScroll`; a press lands where the pinch began, because pinching jerks the ray. Quest Browser never sends `squeeze` for tracked hands, so a fist can't open the panel: use a `WristButton`.
- **Comfort:** `kit.setComfort('off' | 'light' | 'on')` (or a strength 0..1) changes the vignette while playing. Offer it as a setting. `kit.setTurn(30 | 45 | 90)` sets the right stick's snap turn; `kit.turn` reads it. Both are remembered.

## Status

roomxr 0.2 adds hands on controllers, holding, the podium, presence and positional sound (tested in the emulator; not yet on a real Quest). roomxr 0.1 was extracted from a 25-game shared-headset party server. That code passes in Meta's IWER emulator, but on-headset testing is only starting. The avatar driver and actions are new in this package. The avatar driver and merging have unit tests, and the demo passes scripted emulator checks: grab, throw, panel and walking; remembered tapes and tables in a furnished room; the curved panel. Expect rough edges on real hardware. Planned next:

- testing anchors, tables and the cylinder layer on a real Quest (the emulator has anchors and planes, but no layers)

Issues and pull requests are welcome.

## Licence

MIT. See [LICENSE](LICENSE). three.js is a peer dependency (MIT).
