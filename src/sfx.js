// Synth sound effects: one AudioContext shared by everything (a page that makes one per game piles them up),
// behind one master gain so a single volume setting covers them all.
let actx = null, master = null;
let level = 1, muted = false;
try { level = Number(localStorage.getItem('roomxr:sfx') ?? 1); } catch {}

function ctx() {
  if (!actx) {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    master = actx.createGain();
    master.gain.value = muted ? 0 : level;
    master.connect(actx.destination);
  }
  if (actx.state === 'suspended') actx.resume().catch(() => {});
  return actx;
}

/** Sound effects volume, 0..1 (kept on this headset). */
export function setSfxVolume(v) {
  level = Math.max(0, Math.min(1, Number(v) || 0));
  try { localStorage.setItem('roomxr:sfx', String(level)); } catch {}
  if (master) master.gain.value = muted ? 0 : level;
}
export const sfxVolume = () => level;
/** Silence (or restore) every roomxr sound, positional ones too, without touching the remembered volume. */
export function setSfxMuted(on) { muted = !!on; if (master) master.gain.value = muted ? 0 : level; }
export const sfxMuted = () => muted;
/** The shared audio context and the master gain every roomxr sound goes through (made on first use; call from a user gesture). */
export function sfxOutput() { const context = ctx(); return { context, out: master }; }

/** A swept tone: freq Hz sliding to freq*to over dur seconds, starting delay seconds from now. */
export function tone(freq, dur, type = 'sine', vol = 0.15, to = 0.7, delay = 0) {
  try {
    const a = ctx(), t0 = a.currentTime + delay;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * to), t0 + dur);
    g.gain.setValueAtTime(0.0001, a.currentTime); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(master); o.start(a.currentTime); o.stop(t0 + dur);
  } catch {}
}

/** tone() with your own defaults for vol and to. */
export function toneWith({ vol = 0.15, to = 0.7 } = {}) {
  return (freq, dur, type = 'sine', v = vol, t = to, delay = 0) => tone(freq, dur, type, v, t, delay);
}

/** A burst of low-passed noise that fades out: crunches, thuds, splashes. */
export function noise(dur = 0.35, { vol = 0.3, lp = 900, delay = 0 } = {}) {
  try {
    const a = ctx(), n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = buf; f.type = 'lowpass'; f.frequency.value = lp; g.gain.value = vol;
    s.connect(f).connect(g).connect(master); s.start(a.currentTime + delay);
  } catch {}
}
