# Positional sound

Sound that comes from where the thing is: a bag landing on the board, a cannon, a rival's bell. A `PannerNode` per sound on the shared AudioContext, the listener following the headset, a falloff made for a room (full volume within 1.5 m, half at 3 m, a quarter at 4.5 m).

```js
const sp = kit.spatial;                                   // lazily made, hooked to the kit's frame
sp.resolve = (name) => buffers.get(name);                 // optional: so play('thud', at) works with your sample names

sp.play(thudBuffer, bag.position, { vol: 0.8, rate: 1.1 });          // court coordinates (Vector3, [x,y,z] or an Object3D)
const hum = sp.attach(cannon, 'hum', { vol: 0.5 });                  // a loop that follows an object
hum.stop();
```

`play(buffer | name, at, opts)` returns `{ stop(), position(p), volume(v), source, panner }`, or `null` when the sample isn't there yet or the volume is 0. Options: `vol`, `rate`, `loop`, `delay`, `follow` (with an Object3D), and per sound `ref`, `rolloff`, `max`, `space` (`'court'` or `'world'`).

## Switching a game over: one line

A game that plays samples through its own player (its own gain, variants, rates) keeps all of that and only routes the output. If the player takes an `out` node, ask the kit for one:

```js
playSample('impact', { vol, rate, out: kit.spatial.node(bag.position) });     // was: playSample('impact', { vol, rate })
```

`node(at)` is a `PannerNode` already connected to the output, freed after `life` seconds (default 8). Or let `snd(name, { at })` do it:

```js
export function snd(name, { vol = 1, rate = 1, fallback, at } = {}) {
  ...playSample(name, { vol: vol * sfxVolume(), rate, out: at ? kit.spatial.node(at) : null })
}
```

## The context, volume and mute

By default sound goes through roomxr's own context and master gain (the one `tone`, `noise` and `setSfxVolume` use), so the global volume and `setSfxMuted(true)` cover positional sounds too. A game with its own context passes it: `new SpatialAudio(kit, { context, out: yourFxGain, volume: () => yourVolume })` (`volume` is multiplied into every sound, and 0 skips playing). `kit.spatial` uses the defaults; make your own instance for anything else.

The listener is set from the headset camera each frame once the kit is running. Without a kit (a TV page, a test): `new SpatialAudio(null, { context })` and `sp.listen(position, forward, up)`.

Browsers start an AudioContext suspended until a user gesture: the first `play` after Enter VR resumes it.
