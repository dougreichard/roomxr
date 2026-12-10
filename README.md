# roomxr

Shared-room WebXR for [three.js](https://threejs.org). Several headsets in one real room share one play area, games work with bare hands, avatars move like the people wearing the headsets, and menu panels stay sharp on Meta Quest.

roomxr is a set of plain ES modules on top of three.js. It doesn't use an engine, an ECS, React or a build step. You keep your own scene and game loop.

![Two mannequins driven by RigDriver: one reaching up and out, one crouching with bent knees and a turned head](docs/avatars.png)

It came out of a party-game server where 3+ Quests play together in a living room while others join on phones and a TV. Most WebXR libraries assume one player alone in a room. roomxr is built for a group sharing one.

## What's in it

| Module | What it does |
|---|---|
| `RoomKit` | One immersive session: **passthrough** when the headset has it, else a plain VR room. Includes:<ul><li>**The court**, a `THREE.Group` every headset agrees on: each player touches the same two tape marks on the real floor, so co-located players line up. **Quick setup** places it in front of you instead (solo or remote play).</li><li>**Room fit**: a game says how much floor it needs, and the court scales down to the wearer's Guardian boundary.</li><li>Palm positions and velocities in court coordinates, a throw velocity that forgives late releases, pinch/grip grabbing and haptics.</li><li>A floating **panel** from any canvas, drawn as a **WebXR quad layer** when available, so its text is sharp. It falls back to a textured plane.</li><li>Stick walking and snap turns, plus a performance meter (draw calls, triangles, live textures).</li></ul> |
| `Actions` | Name actions, not buttons. Each one binds controller buttons **and** a hand gesture (pinch, fist, point, slam, flick, palmUp), so every game also plays hands-only. |
| `WristButton` | A watch-style button on the back of the wrist. Look at it and poke it. It is the hands-only menu button. |
| `RigDriver` | Drives a rigged avatar from the streamed pose (head + two palms): body under the head, turning when the head turns far enough, crouching, head look, and **two-bone arm IK**. Works with Unreal/Synty, Mixamo and VRM bone names, or a map you pass. |
| `mannequin()` | A jointed figure built in code, with no model file or licence to worry about. Use it as a default avatar, or a stand-in until a real model loads. |
| `TextTag`, `tag` | Text sprites for name tags, scores and HUDs. `TextTag.set(text)` only redraws when the text changes and reuses its texture, so it doesn't leak. |
| `posePump`, `poseMsg` | Stream `{ h, l, r }` (head pose, left and right palm) 20× a second, rounded to the millimetre. Palms go by handedness. |
| `mergeStatic` | Merges static scenery that shares a material into one mesh per material, so hundreds of small pieces become a handful of draw calls. |
| `tone`, `noise` | Synth sound effects on one shared AudioContext with one volume. |

## Quick start

```html
<script type="importmap">{ "imports": { "three": "https://unpkg.com/three@0.187.0/build/three.module.js" } }</script>
<script type="module">
import * as THREE from 'three';
import { RoomKit, Actions, WristButton, RigDriver, mannequin, posePump } from 'https://unpkg.com/roomxr/src/index.js';

const kit = new RoomKit();
enterButton.onclick = async () => {
  await kit.start();                       // passthrough if the headset has it
  kit.placeQuick();                        // the court in front of you (or let players mark floor tapes)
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

The demo in [`examples/index.html`](examples/index.html) has a figure that copies how you move, balls to grab and throw, a canvas panel and the wrist button. Open it with `?peek=1` to see it without a headset. Serve the repo folder (for example `npx serve .`) and open `/examples/`.

## The court and co-location

Every headset has its own idea of where the floor origin is. To share one room, put two pieces of tape on the floor about 2 m apart. Each player calls `kit.startMarking()` and touches tape 1, then tape 2, with a fingertip or controller (pinch or trigger). The court's origin is then halfway between the tapes, with +x pointing from tape 1 to tape 2, on every headset. Anything you place in `kit.court`, and every pose from `kit.headPose()` or `kit.hands[i].pos`, is in that shared frame. A server can check hits against streamed poses directly.

Without tapes, `kit.placeQuick(side)` puts the court in front of the wearer. Side 0 or 1 says which half they stand on.

## Notes on Meta Quest

- **The panel button:** Quest Browser may keep the left ☰ button for itself. B / Y always reach the page, and the wrist button covers bare hands.
- **Reserved gesture:** Meta keeps "palm toward your face + pinch" for its system menu. None of the built-in gestures use it.
- **Avatars:** Meta's own Avatars SDK is native-only (Unity and Unreal). On the web, bring a rigged glTF, or use `mannequin()`.
- **Refresh rate:** `kit.start({ frameRate: 90 })` asks for 90 Hz when the headset allows it. three.js already applies full fixed foveation by default; `kit.start({ foveation })` changes it.
- **Seated play:** `kit.setSeated(true)` measures the seated head and lifts the view to standing eye height by offsetting the reference space, so the scene needs no changes. It returns the lift; pass it back as `kit.start({ seated })` next session. `kit.setSeated(false)` stands you back up.

## Status

roomxr 0.1 is extracted from a 25-game shared-headset party server. That code passes in Meta's IWER emulator, but on-headset testing is only starting. The avatar driver and actions are new in this package, and only the avatar driver has unit tests. Expect rough edges on real hardware. Planned next:

- a headless test harness: an emulated Quest in headless Chrome with scripted wearers, for CI
- persistent anchors, so the floor-tape alignment survives a restart
- plane detection, so tabletop games snap to a real table
- cylinder layers for curved panels
- a sitting mode with height calibration

Issues and pull requests are welcome.

## Licence

MIT. See [LICENSE](LICENSE). three.js is a peer dependency (MIT).
