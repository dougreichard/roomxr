# Hands, and things in them

roomxr 0.2 draws a hand where each controller is, and lets a game put things in it.

![A hand on a controller: open at rest, pointing with the grip squeezed, the index finger curling with the trigger, a fist](img/hands-controller.png)

## A hand on every controller

`new RoomKit({ models: '/xrprofiles' })` already served the generic hand mesh for bare hands. With `kit.handsForControllers` (default `true`) the same mesh is drawn on each controller too, in place of the controller's own model, with its joints posed in code from the gamepad:

| Controller | Hand |
|---|---|
| nothing pressed | open and relaxed |
| grip (`squeeze`) | the middle, ring and little fingers curl |
| trigger touched / pulled | the index finger curls with it |
| grip squeezed, trigger **not touched** | the index finger stays out: pointing |
| a thumb button (A, B, X, Y, stick) touched | the thumb rests down on the buttons |
| grip squeezed, no thumb button touched | thumb up |
| holding something (`kit.hold`) | the shape of that grip (below) |

Touch data (`gamepad.buttons[i].touched`) is used where the browser reports it (Quest Browser does); without it the index finger follows the grip and the trigger. The fingers ease between shapes (about 60 ms), the hand is tinted like a bare hand (`kit.setPalmColor`), and `pulse()` flashes it the same way.

`kit.handsForControllers = false` keeps the controllers' own models (and loads them: they come from the same `models` path). They are also the fallback if the hand mesh fails to load. The controller ray stays, so pointing at the panel works as before.

![The shapes of the hand](img/hands-shapes.png)

## `kit.hold(i, obj, pose, opts)` and `kit.release(i)`

```js
kit.hold(1, bag, 'palm', { id: 'bag' });       // hand i (0 or 1, as kit.hands)
...
const r = kit.release(1);                        // { obj, pos, quat, vel, angVel, pose, id }, court coordinates
bag.userData.v.copy(r.vel);                      // r.vel is kit.throwVel(i): exactly what a throw used before
```

`hold` attaches the object to the hand, easing it into the grip over 0.09 s, and the hand takes the grip's shape. The object turns with the wrist, on controllers and on bare hands. `release` puts the object back under the parent it came from (or `opts.parent`), where it is, and returns where it is, how fast the hand was moving (`vel`, the same kit throw velocity as before: throw physics are unchanged) and how fast it was turning (`angVel`, radians per second about court axes: spin for a frisbee or a bottle flip). `kit.holding(i)` says what a hand holds (`{ obj, pose, id }` or `null`), and `kit.resetGame()` lets go of everything.

![Things held in a hand on a controller, turning with the wrist](img/hands-holding.png)

| Grip | Hand | For |
|---|---|---|
| `'palm'` | cupped, open | a bean bag, a ball, a puck |
| `'fingers'` | hooked | a horseshoe, a ring, a bola, a baton |
| `'pinch'` | thumb to index fingertip | a pong ball, a dart, a card, a coin |
| `'fist'` | closed round a handle | a bottle, a stick, a putter, a racket, a sword, a wand |
| `'two'` | fist on the main hand | a pool cue, a lance, a rifle |

`'two'`: the object points from the main hand toward the other hand (`opts.off` says which, default the other one; `opts.axis` is the object's own axis that points at it, default `[0, 0, -1]`), turning about that line with the main hand. The off hand is not moved onto the object: its own hand stays where the controller is, which is on the line anyway.

### Building the object

An object is held by its origin, and the frame is the hand's:

- **Origin** where the hand holds it: a putter's grip, a bottle's neck, a bag's middle, a dart's barrel.
- **Y** is toward the thumb, and **a fist closes round a handle that runs along Y** (the grip's long axis: shafts hang down -Y).
- **-Z** is toward the fingertips: a dart or a cue points down -Z.
- **X** points out of the palm on a left hand and out of the back of the hand on a right one: the thickness of a bag is along X.

Options: `offset: [n, y, z]` moves it (n is out from the palm, the right way on either hand), `rot: [x, y, z]` turns it (radians), `ease` (seconds, `0` snaps), `shape` another hand shape than the grip's (`'fist'`, `'open'`, `{ c: [index, middle, ring, pinky], tw, tp }`), `id` what it is (sent to other players, below), `parent` where release puts it back.

### Bare hands

Everything above works with tracked hands. The object snaps to a frame built from the joints (wrist, knuckles), the pinch grip sits between the real fingertips, and the hand's shape is left to tracking (your fingers do the holding). `kit.grabbing(i)` is unchanged and decides when a game calls `hold`/`release`.

![Bare hands: a dart held in a pinch, a bottle in a fist](img/hands-bare.png)

### The hand frame, and the controller grip

The same frame is used for a controller (its grip space turned a quarter turn about X), for tracked joints, and for other players' hands: origin where a handle lies in the hand, -Z toward the fingers, +Y toward the thumb. (Meta's grip space has its -Z along the handle and -Y toward the fingers; the offsets Meta's IWER emulator ships for the Touch controllers are what this was checked against. It has not been checked on a real Quest.) `kit.handsys.anchors[i]` is a scene object at that frame if you want to attach something else to a hand.

## Under it: `HandRig`

The posing is a plain class, usable on its own (examples/hands.html draws a gallery with it):

```js
import { HandRig, HAND_SHAPES } from 'roomxr';
const rig = await HandRig.load('/xrprofiles/generic-hand/', 'right');
scene.add(rig.group);
rig.set('fist');          // or { c: [0.2, 1, 1, 1], tw: 0, tp: 0 } (curls 0..1, thumb over the fingers, thumb pinched)
rig.step(dt);             // ease toward it
```

`HAND_SHAPES` has `open flat fist point thumbsup palm fingers pinch`. `controllerShape(gamepad)` is the controller mapping above.

## What is simplified

- Fingers bend as three hinges each (knuckle, middle, tip) about a fixed axis; there is no sideways spread beyond a fixed small splay that closes as the finger curls. The thumb is searched at load for the pose that reaches the index fingertip (pinch) or lies over the fingers (wrap); between those it blends. Fingers do not collide with the held object, so a very thick handle (wider than 4 cm) is overlapped, and a thin one (a dart) is held by the fingers' own shape.
- A hold takes the grip's fixed shape; it does not close the fingers to the object's width.
- The wrist end of the mesh is an open cylinder (as with bare hands); the avatar's arm covers it for other players.
- `'two'` does not draw the second hand on the object.
