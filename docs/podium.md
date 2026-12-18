# The results podium

![A podium with four players, confetti and a headline sign, standing 3 m in front of the wearer](img/podium.png)

A game ends with a list. `kit.podium` stands it in the room instead: gold, silver and bronze blocks, a figure on each (the winner with arms up), a name and score over every head, confetti, a headline sign, a short fanfare. It faces the wearer from a comfortable distance and never moves with their head.

```js
kit.podium.show({
  headline: 'Cornhole',
  sub: 'Doug takes the game',
  places: [                                   // in rank order: the first is the winner
    { name: 'Doug', score: '21', colour: 0x4dabf7 },
    { name: 'Gus',  score: '14', colour: 0xff6b6b, sub: '+2 cup' },
    { name: 'Nana', score: '9',  model: myHeroModel },     // your own figure
    { name: 'Computer', score: '3' },                         // places past third stand on the floor in front
  ],
}, { distance: 3, fanfare: (kind, i) => mySound(kind, i) });
...
kit.podium.hide();                           // the next game starts (resetGame() does this too)
```

`places[i]`: `name`, `score` (a string or number), `sub` (a small second line), `colour` (a mannequin's colour and the name's colour) and `model`, an `Object3D` or `(place, i) => Object3D`. Without a model the place gets a `mannequin()` in its colour, posed with `RigDriver` (arms up for first, hands at the sides for the rest). A rigged model of yours (a hero, Mixamo, Synty bones) is posed the same way when `RigDriver` finds its bones; any other model just stands there. Models you pass are not disposed of when the podium goes.

Options (second argument):

| | |
|---|---|
| `distance` | metres in front of the wearer (default 3) |
| `height` | raise it off the floor (default 0) |
| `scale` | overall size (default 1: the winner's block is 0.66 m high, the headline sign 3.5 m up) |
| `parent`, `position`, `yaw` | stand it somewhere fixed instead of in front of the wearer, for example `{ parent: kit.court, position: new THREE.Vector3(0, 0, -2), yaw: 0 }` so every headset in a shared room sees it in the same place |
| `reveal` | the blocks rise third, second, first (default `true`; `false` shows it all at once) |
| `confetti` | `true`, `false`, or the seconds it lasts (default 6) |
| `fanfare` | a hook, `(kind, i) => {}`, called with `'start'`, `'place'` (each block as it rises) and `'winner'`; play your own sounds. Default: a short synth fanfare (`tone`). `false` is silent |
| `model` | `(place, i) => Object3D` for every place |
| `pose` | `false` leaves rigged figures in their rest pose |
| `onDone` | when the reveal has finished |

`kit.podium.hide()` removes it and frees what it made; `show()` again replaces it. `new Podium(kit)` makes a second one. `podiumSlots(n, scale)` gives where each place stands, if you build your own.
