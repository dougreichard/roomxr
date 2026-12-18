# A HUD that stays with you

What a player has to know (the instruction, the time, their lives, the scores) belongs in the headset, where they can see it without opening the panel or taking the headset off. Four pieces, all optional:

| | |
|---|---|
| `HeadTag`, `vitals()` | A caption that stays in front of you at a fixed size and follows your gaze lazily. |
| `HudCard` | The same anchor, a title and a few rows on a card. |
| `WristCard` | A card on your forearm, readable at arm's length, either wrist. Sits next to `WristButton`. |
| `kit.addWorldButton(mesh)` | A mesh in the room that a ray select or a fingertip poke presses. |

`kit.hideTagsBehindPanel()` ties them together: it keeps name tags from drawing through the panel or a HUD card.

## HeadTag, vitals, HudCard

```js
import { HeadTag, HudCard, vitals, Follow } from 'roomxr';

const caption = new HeadTag(kit);                    // 1.3 m ahead, 16 degrees below the line of sight
caption.set('Powder: grab it from the keg');         // (TextTag's set(text, hex, bg); empty text hides it)
const vit = vitals(kit);                             // 1.15 m ahead, 11 degrees below eye level: hearts, air, time
vit.set('3 lives  2:10', '#fff4e0');
const card = new HudCard(kit, { side: -18 });        // 18 degrees to the right of the middle
card.set('Round 2 of 5', [{ text: 'You 12', hex: '#7fe3a8' }, { text: 'Gizmo 9' }]);
```

A tag fixed in the court is huge when you walk up to it and a blur from across the room; one stuck to the head is clipped at the edge of the frame on every head turn. These sit at a fixed distance and a fixed *apparent* size, so they read the same in every game and every room. They place themselves as they are drawn: add them to any group (or none that moves), their own position and parent do not matter. Call `.dispose()` when the game ends.

**Following.** A `Follow` waits until you have looked more than about 60% of `slack` degrees (default 22) away from where the HUD is, then glides over, and is never allowed further than `slack` from the middle of your view, so the HUD can't be turned away from. Looking straight up or down holds it still. A `HeadTag` or `HudCard` makes its own `Follow`; pass `{ follow }` to make several move as one. `followHead(kit, obj)` (follow.js) is the older, simpler way to float one object ahead of you.

**HeadTag options** `dist` (1.3 m), `below` (16 degrees), `side` (0, degrees to the left; negative to the right), `deg` (a line's height in degrees, 4.2; cap height is about half), `maxWidth` (36 degrees), `maxLines` (3), `slack` (22), `follow`, `hex`, `bg`, `renderOrder`. Long text wraps to `maxLines` lines at that size instead of shrinking; only text too long for that shrinks. The font is the tag font (`setTagFont`).

**HudCard options** `dist`, `below`, `side`, `maxWidth`, `slack`, `follow`, and the colours `bg`, `titleHex`, `rowHex`. A title 1.7 degrees tall and rows 1.4, at most 8 rows; the card is as wide as its longest row (shrunk to `maxWidth`).

Both carry `userData.hud = true`. Name tags (anything drawn as a depth-test-free sprite) hide while one of these is between them and your eye (below), and the HUD itself never hides.

## WristCard

```js
import { WristCard } from 'roomxr';

const watch = new WristCard(kit, { hand: 'left' });   // 'right', or a function asked every frame
watch.set({
  text: 'Dodge, duck, or grab it!',                  // the action line: what to do now
  round: 'Round 2 of 5',
  left: 74,                                           // seconds left (gold, red in the last 10); omit for no clock
  scores: [{ name: 'Gizmo', score: 12 }, { name: 'Doug', score: 9, me: true }],
  low: false,                                         // true when lower is better (golf)
});
watch.hand = 'right';                                 // the other wrist
watch.set(null);                                      // hide
```

The card is 0.30 m wide and rides up the forearm from the wrist joint of a tracked hand (or above a controller's grip), turned to face you with its top toward the top of *your* view. It is sized for a Quest 3 at about 0.4 m: the action line's cap height is about 2.4 degrees. The action line wraps to three lines and steps its type down a size before it would cut a line, so it never ends in an ellipsis unless it is absurdly long. The best three scores show, the leader with a medal, and yours (`me: true`, written `You`) is kept even when it is not in the top three.

`WristButton` sits on the back of the wrist; the card sits further up the arm, so both fit on one wrist.

Options: `hand`, `width` (metres), `font`, `you` (what to call the wearer in the scores), and `auto` (default `true`: it rides the wrist every frame by itself). With `auto: false` you call `watch.update(show)` from your own frame callback; it returns whether the card is on a wrist now, so a game can draw something else (a strip ahead of you, say) when the wrist is not tracked or the panel is up. `drawWristCard(g, info)` draws on any 720 x 560 canvas context if you want the card somewhere else.

## World buttons

```js
const ready = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.2), material);   // faces +Z
const off = kit.addWorldButton(ready, { size: [0.5, 0.2], press: (hand) => start() });
off();                                                // stop it being a button
```

A pinch or trigger aimed at the mesh presses it, and so does a tracked fingertip that goes through its face from the front. The panel comes first: a ray that hits the panel is the panel's. `press(hand)` gets the hand's index (0 or 1); the hand buzzes. `size` is the face's [width, height] in metres for the poke (default `[0.3, 0.12]`); a button must not be scaled. A poke counts once and must back out before it counts again; hidden meshes and meshes with no parent are ignored. You can also set `mesh.userData.press` and `mesh.userData.size` yourself. `kit.hitWorldButton(i)` tells you what controller `i`'s ray points at.

## Name tags behind the panel

Name tags and score tags are sprites drawn over everything. The floating panel is a quad layer composited by the headset, so a tag cannot be depth-tested against it and its text used to run over the panel's tabs and buttons (and a far player's name through a HUD card). With `hideTagsBehindPanel` on, a tag is hidden while the line from your eye to its middle crosses the open panel or a visible `HeadTag` / `HudCard` (with the tag's own size and a little spare), and comes back as soon as it is clear. The scene is re-scanned for tags every 30 frames, so a tag added mid-game is picked up within half a second; the check is a few vector operations per tag per frame.

It is **on by default**; `new RoomKit({ hideTagsBehindPanel: false })` turns it off. You can call `kit.hideTagsBehindPanel()` yourself from a frame callback if you build your own loop.

An example: [`examples/hud.html`](../examples/hud.html) (add `?peek=1` to see it without a headset).
