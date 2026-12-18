// Positional sound: play a sample, or loop one on an object, from a place in the room. A PannerNode per sound on
// the shared AudioContext (roomxr's own, or yours), the listener following the headset, distance falloff tuned
// for a room: full volume within 1.5 m, half at 3 m, a quarter at 4.5 m.
//
//   const sp = kit.spatial;                                  // or new SpatialAudio(kit, { context, out })
//   sp.resolve = (name) => myBuffers.get(name);              // so sp.play('thud', at) works with your sample names
//   sp.play(buffer, bag.position, { vol: 0.8, rate: 1.1 });  // court coordinates by default
//   const hum = sp.attach(cannon, 'hum', { loop: true });    // follows the object; hum.stop() ends it
//
// A game that already plays samples itself (its own gain, rate, variants) can keep doing that and only route the
// output: playSample(name, { vol, rate, out: sp.node(at) }). node() returns the panner, connected to the output
// and cleaned up after `life` seconds (default 8).
import { sfxOutput, sfxVolume } from './sfx.js';
import * as THREE from 'three';

const tmpP = new THREE.Vector3(), tmpF = new THREE.Vector3(), tmpU = new THREE.Vector3(), tmpQ = new THREE.Quaternion();

export class SpatialAudio {
  /**
   * @param {object|null} [kit] a RoomKit: the listener follows its headset and 'court' positions resolve through its court
   * @param {object} [o]
   * @param {AudioContext} [o.context] the context your samples are decoded for (default: roomxr's shared one)
   * @param {AudioNode} [o.out] where sound goes (default: roomxr's master gain, which setSfxVolume() and setSfxMuted() control)
   * @param {() => number} [o.volume] a volume to multiply in (use with your own `out`: () => yourSfxVolume)
   * @param {'court'|'world'} [o.space] what a plain [x,y,z] or Vector3 means (default 'court' with a kit)
   * @param {number} [o.ref] metres of full volume (default 1.5)
   * @param {number} [o.rolloff] how fast it fades past that (default 1; 'inverse' model)
   * @param {number} [o.max] metres beyond which it is no longer heard (default 40)
   * @param {(name: string) => AudioBuffer|null} [o.resolve] name -> decoded buffer, for play('name', ...)
   */
  constructor(kit = null, o = {}) {
    this.kit = kit; this.o = { ref: 1.5, rolloff: 1, max: 40, ...o };
    this.space = o.space ?? (kit ? 'court' : 'world');
    this.resolve = o.resolve ?? null;
    this.live = new Set();
    this._ctx = o.context ?? null; this._out = o.out ?? null;
    this.stopFrame = null;
    this.lastListener = 0;
  }
  get context() { this.audio(); return this._ctx; }
  get out() { this.audio(); return this._out; }
  audio() {
    if (!this._ctx) { const a = sfxOutput(); this._ctx = a.context; this._out ??= a.out; }
    else if (!this._out) { this._out = this._ctx.destination; }
    if (this._ctx.state === 'suspended') this._ctx.resume?.().catch?.(() => {});
    return this._ctx;
  }

  /** A world position for `at`: a Vector3 or [x, y, z] (in this.space), an Object3D (where it is now) or { x, y, z }. */
  worldOf(at, out = new THREE.Vector3(), space = this.space) {
    if (!at) return out.set(0, 0, 0);
    if (at.isObject3D) return at.getWorldPosition(out);
    if (Array.isArray(at)) out.set(at[0], at[1], at[2]); else out.set(at.x, at.y, at.z);
    if (space === 'court' && this.kit?.court) this.kit.court.updateMatrixWorld(), this.kit.court.localToWorld(out);
    return out;
  }

  /** Put the listener at the headset (called every frame once a kit runs; call by hand without one). */
  listen(pos = null, fwd = null, up = null) {
    const L = this.context.listener;
    if (!pos) {
      const cam = this.kit?.renderer?.xr?.getCamera?.() ?? this.kit?.camera;
      if (!cam) return;
      cam.updateMatrixWorld?.();
      cam.getWorldPosition(tmpP); cam.getWorldQuaternion(tmpQ);
      tmpF.set(0, 0, -1).applyQuaternion(tmpQ); tmpU.set(0, 1, 0).applyQuaternion(tmpQ);
      pos = tmpP; fwd = tmpF; up = tmpU;
    }
    up ??= tmpU.set(0, 1, 0);
    if (L.positionX) {
      const t = this._ctx.currentTime;
      L.positionX.setValueAtTime(pos.x, t); L.positionY.setValueAtTime(pos.y, t); L.positionZ.setValueAtTime(pos.z, t);
      L.forwardX.setValueAtTime(fwd.x, t); L.forwardY.setValueAtTime(fwd.y, t); L.forwardZ.setValueAtTime(fwd.z, t);
      L.upX.setValueAtTime(up.x, t); L.upY.setValueAtTime(up.y, t); L.upZ.setValueAtTime(up.z, t);
    } else { L.setPosition?.(pos.x, pos.y, pos.z); L.setOrientation?.(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z); }
  }

  /** Every frame: the listener, and the sounds attached to objects. */
  update() {
    if (!this._ctx) return;
    this.listen();
    for (const h of this.live) if (h.follow) this.place(h.panner, this.worldOf(h.follow, tmpP));
  }
  hook() {   // follow the kit's frames, once
    if (this.stopFrame || !this.kit?.onFrame) return;
    this.stopFrame = this.kit.onFrame(() => this.update());
  }

  place(panner, w) {
    if (panner.positionX) { const t = this._ctx.currentTime; panner.positionX.setValueAtTime(w.x, t); panner.positionY.setValueAtTime(w.y, t); panner.positionZ.setValueAtTime(w.z, t); }
    else panner.setPosition?.(w.x, w.y, w.z);
  }

  /** A PannerNode at `at`, connected to the output and freed after `life` seconds: hand it to a sample player as its `out`. */
  node(at, o = {}) {
    const a = this.context; this.hook();
    const p = a.createPanner();
    p.panningModel = o.hrtf === false ? 'equalpower' : 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = o.ref ?? this.o.ref; p.rolloffFactor = o.rolloff ?? this.o.rolloff; p.maxDistance = o.max ?? this.o.max;
    this.place(p, this.worldOf(at, new THREE.Vector3(), o.space));
    const g = this.o.volume ? a.createGain() : null;
    if (g) { g.gain.value = this.o.volume(); p.connect(g); g.connect(this.out); } else p.connect(this.out);
    this.listen();
    const life = Math.min(o.life ?? 8, 86400) * 1000;
    const end = setTimeout(() => { try { p.disconnect(); g?.disconnect(); } catch {} }, life);
    end?.unref?.();
    p.release = () => { clearTimeout(end); try { p.disconnect(); g?.disconnect(); } catch {} };
    return p;
  }

  /**
   * Play a sample from a place.
   * @param {AudioBuffer|string} src a decoded buffer, or a name this.resolve() turns into one
   * @param {THREE.Vector3|THREE.Object3D|number[]} at
   * @param {object} [o]
   * @param {number} [o.vol] 0..1 (default 1)
   * @param {number} [o.rate] playback rate (default 1)
   * @param {boolean} [o.loop]
   * @param {number} [o.delay] seconds from now
   * @param {boolean} [o.follow] keep following `at` when it is an Object3D (attach() does this)
   * @param {number} [o.ref] [o.rolloff] [o.max] [o.space] per sound overrides
   * @returns {{stop: Function, source, panner, position: Function}|null} null when the sample can't be had yet
   */
  play(src, at, o = {}) {
    const buf = typeof src === 'string' ? this.resolve?.(src) : src;
    if (!buf) return null;
    if (this.o.volume && this.o.volume() <= 0) return null;
    if (!this.o.volume && !this.o.out && sfxVolume() <= 0) return null;
    const a = this.context, panner = this.node(at, { ...o, life: o.loop ? 86400 : buf.duration / (o.rate ?? 1) + (o.delay ?? 0) + 1 });
    const s = a.createBufferSource(), g = a.createGain();
    s.buffer = buf; s.playbackRate.value = o.rate ?? 1; s.loop = !!o.loop;
    g.gain.value = o.vol ?? 1;
    s.connect(g).connect(panner);
    const h = {
      source: s, panner, follow: o.follow && at?.isObject3D ? at : null,
      stop: (fade = 0.05) => { try { g.gain.setTargetAtTime(0, a.currentTime, fade / 3); s.stop(a.currentTime + fade + 0.02); } catch {} },
      position: (p) => this.place(panner, this.worldOf(p)),
      volume: (v) => { g.gain.value = v; },
    };
    this.live.add(h);
    s.onended = () => { this.live.delete(h); try { g.disconnect(); panner.release?.(); } catch {} };
    s.start(a.currentTime + (o.delay ?? 0));
    return h;
  }

  /** A loop on an object that follows it (a cannon's hum, a rival's bell, a ghost): returns the handle (stop() ends it). */
  attach(obj, src, o = {}) { return this.play(src, obj, { loop: true, ...o, follow: true }); }

  /** Stop everything. */
  stopAll() { for (const h of [...this.live]) h.stop(0.02); }
  dispose() { this.stopAll(); this.stopFrame?.(); this.stopFrame = null; }
}
