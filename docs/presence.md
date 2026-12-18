# Other players: presence

![Another player: head, arms, both hands posed as theirs are, a bag in one, a putter in the other](img/presence.png)

`RigDriver` moves a body from a pose message. `Presence` is the rest of "somebody else is in the room": their hands (the hand mesh, shaped as theirs are, turned as theirs are), what they hold, a name tag, and a figure for each player kept in step with the messages.

```js
import { Presence, poseMsg, posePump } from 'roomxr';

// Sending (every headset): poseMsg() now also carries the hand frames, shapes and what each hand holds.
const send = posePump(kit, (type, msg) => socket.emit(type, msg));

// Receiving (every other screen):
const people = new Presence(kit.court, {
  kit,                                                    // finds the hand mesh path from `models`
  model: (id, info) => myRiggedFigure(info),              // optional: default is mannequin() in info.colour
  held: {                                                 // what the `holding` ids mean
    bag:   { make: () => bagMesh(), grip: 'palm' },
    putter: { make: () => putterMesh(), grip: 'fist', offset: [0, 0.02, 0] },
  },
});
socket.on('pose', ({ id, msg }) => people.set(id, msg, { name: names[id], colour: colours[id], hex: '#ffd34d' }));
kit.onFrame((dt) => { send(dt); people.frame(dt); });
players.onLeave(id => people.remove(id));                 // or people.keep(idsStillHere)
```

## The pose message

`poseMsg(kit, extra)` builds `{ h: head [x,y,z,qx,qy,qz,qw], l, r: palm [x,y,z] | null }` as before, and since 0.2 adds, when there is something to say:

| field | |
|---|---|
| `lq`, `rq` | hand orientation `[qx,qy,qz,qw]` in court coordinates (the hand frame, [hands.md](hands.md)) |
| `hs` | `{ l, r }` each hand's shape as a six-character code (four finger curls, thumb over the fingers, thumb pinched; each 0 to 9), from the drawn hand, or estimated from tracked joints |
| `holding` | `{ l?, r? }` the `id` each hand holds (`kit.hold(i, obj, pose, { id })`; without an id the object's `name`, or the grip) |

Every one is optional. A receiver that does not know them (an older roomxr, a TV page) ignores them; a sender that does not send them (an older client) gets open hands holding nothing. If your server relays pose messages by copying named fields, add these, or have it pass the whole message through. A message is about 70 bytes bigger at 20 Hz.

`Presence.set(id, msg, info)`: the figure is made the first time (`info`: `name`, `colour`, `hex` for the name tag, `skin`); later calls only update the pose. Drawn poses ease toward the latest message (`smooth`, default 18 per second), so 20 Hz messages look smooth. Hands are drawn when `hands` is not `false` and a hand mesh path is known (`kit` with `models`, or `handPath`); otherwise a small sphere stands in. The figure's own hand meshes are hidden when it is a `mannequin()`; for a rigged model the hand mesh is drawn over its hand.

## The computer's players

A computer player has no headset to read a pose from. `Presence.computer()` makes the same message from a position and a `Swing`:

```js
const swing = Swing.toward([x + 0.22, 0.98, -0.18], boardCentre);   // rest hand, aim: draws back 0.4 m, reaches 0.37 m toward the target
...
// when the server says it is about to throw:
swing.start();
// every frame:
const msg = Presence.computer({ at: [x, 0], swing, hand: 'r', holding: 'bag', grip: 'palm', t, dt });
people.set('cpu1', msg, { name: 'Computer' });
if (msg.swing.justReleased) spawnTheThrow();       // the hand lets go here (0.65 s after start by default)
```

The hand winds back (0.35 s), swings (to 0.65 s), lets go (the held object disappears from the hand and the hand opens) and follows through (to 1.2 s). `Swing` takes `windup`, `hit` and `end` to change the timing, and `draw` and `reach` (metres) in `Swing.toward`; or `new Swing({ rest, back, fwd })` with your own points. `at` is `[x, z]` and `yaw` turns the figure (0 faces -Z).
