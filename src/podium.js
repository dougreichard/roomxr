// The results podium: gold, silver and bronze blocks with each place's figure on top, a name and score over every
// head, confetti and a headline sign, standing in the room facing the wearer. A game ends with
//   kit.podium.show({ headline: 'Cornhole', places: [{ name: 'Doug', score: '21 pts', colour: 0x4dabf7 }, ...] });
// and kit.podium.hide() when the next game starts. places come in rank order (first is the winner).
import * as THREE from 'three';
import { TextTag } from './label.js';
import { mannequin } from './mannequin.js';
import { RigDriver } from './avatar.js';
import { tone } from './sfx.js';

const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, ...o });
const BLOCKS = [
  { x: 0, h: 0.6, c: 0xf2c230, n: '1' },
  { x: -0.72, h: 0.42, c: 0xc3c9d2, n: '2' },
  { x: 0.72, h: 0.28, c: 0xc7843c, n: '3' },
];
const MEDAL = ['🥇', '🥈', '🥉'];
const CONFETTI = [0xffd34d, 0xff5a4f, 0x3dd68c, 0x5aa0ff, 0xff8ad8, 0xffffff];
const YAXIS = new THREE.Vector3(0, 1, 0);

/** Where each place's figure stands: x across the front, and the top of its block. */
export function podiumSlots(n, s = 1) {
  return Array.from({ length: n }, (_, i) => {
    const b = BLOCKS[i];
    return b ? { x: b.x * s, top: (0.06 + b.h) * s, block: i } : { x: (1.05 + (i - 3) * 0.55) * s, top: 0.06 * s, block: -1 };
  });
}

export class Podium {
  /** @param {import('./kit.js').RoomKit} kit */
  constructor(kit) {
    this.kit = kit; this.g = null; this.shown = false; this.stop = null;
    this.age = 0; this.own = []; this.figs = [];
  }

  /**
   * @param {{places: {name: string, score?: string|number, sub?: string, colour?: number, model?: THREE.Object3D|((p, i) => THREE.Object3D)}[], headline?: string, sub?: string}} d
   * @param {object} [o]
   * @param {number} [o.distance] metres in front of the wearer (default 3)
   * @param {number} [o.height] raise it off the floor (default 0)
   * @param {number} [o.scale] overall size (default 1: the winner's block is 0.66 m high)
   * @param {THREE.Object3D} [o.parent] where it lives (default the scene; pass kit.court for a podium every headset sees in the same spot)
   * @param {THREE.Vector3} [o.position] where, in the parent, instead of in front of the wearer
   * @param {number} [o.yaw] facing (radians about Y) with `position`; default faces the wearer
   * @param {boolean} [o.reveal] blocks rise third, second, first (default true)
   * @param {boolean|number} [o.confetti] bursts (default true; a number is seconds of it, default 6)
   * @param {boolean|((kind: 'place'|'winner', i: number) => void)} [o.fanfare] a hook for your own sound; default a short synth fanfare, false is silent
   * @param {(p, i) => THREE.Object3D} [o.model] a figure for each place (default: a mannequin in the place's colour)
   * @param {boolean} [o.pose] pose rigged figures cheering (winner) and standing proud (default true)
   * @param {() => void} [o.onDone] when the reveal has finished
   */
  show(d, o = {}) {
    this.hide();
    const kit = this.kit, s = o.scale ?? 1;
    this.o = o; this.age = 0; this.shown = true; this.revealed = 0; this.pops = 0;
    const g = this.g = new THREE.Group();
    const places = d.places ?? [];
    const slots = podiumSlots(places.length, s);
    // The stage and blocks.
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(1.5 * s, 1.55 * s, 0.06 * s, 28), std(0x7a2230, { roughness: 0.9 }));
    stage.position.y = 0.03 * s; this.own.push(stage); g.add(stage);
    this.blocks = [];
    BLOCKS.slice(0, Math.max(1, Math.min(3, places.length))).forEach((b, i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.62 * s, b.h * s, 0.62 * s), std(b.c, { metalness: 0.25 }));
      m.geometry.translate(0, b.h * s / 2, 0); m.position.set(b.x * s, 0.06 * s, 0);
      this.own.push(m); g.add(m); this.blocks[i] = m;
      const n = new TextTag({ height: 0.2 * s, renderOrder: 11 }); n.set(b.n, '#3a2a00', 'rgba(255,255,255,0)'); n.position.set(b.x * s, (0.06 + b.h / 2) * s, 0.33 * s); g.add(n); this.own.push(n);
      m.userData.n = n; m.userData.full = b.h;
    });
    // The people.
    this.figs = places.map((p, i) => {
      const slot = slots[i], col = p.colour ?? [0x5c7cfa, 0xf08c3c, 0x3dd68c, 0xd36bd9, 0xffd34d][i % 5];
      const grp = new THREE.Group(); grp.position.set(slot.x, slot.top, 0); g.add(grp);
      let model = typeof p.model === 'function' ? p.model(p, i) : p.model ?? (o.model ? o.model(p, i) : null), made = false;
      if (!model) { model = mannequin({ color: col }); made = true; }
      model.scale.multiplyScalar(s); grp.add(model);
      let rig = null;
      if (o.pose !== false) { try { rig = new RigDriver(model); } catch { rig = null; } }
      const head = (made || rig ? 1.9 : 1.7) * s + (i === 0 && rig ? 0.45 * s : 0);   // the winner's arms are up
      const t = new TextTag({ height: 0.11 * s, renderOrder: 12 });
      t.set(`${MEDAL[i] ? MEDAL[i] + ' ' : ''}${p.name ?? ''}`, '#' + new THREE.Color(col).getHexString()); t.position.set(0, head + 0.14 * s, 0); grp.add(t); this.own.push(t);
      const sc = new TextTag({ height: 0.1 * s, renderOrder: 12 });
      sc.set([p.score, p.sub].filter(v => v != null && v !== '').join('  ·  '), '#ffe7a0'); sc.position.set(0, head, 0); grp.add(sc); this.own.push(sc);
      if (made) model.traverse(m => { if (m.isMesh) this.own.push(m); });
      grp.visible = false;
      if (i === 0) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4 * s, 0.015 * s, 8, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd34d }));
        ring.position.set(slot.x, slot.top + 0.02 * s, 0); g.add(ring); this.own.push(ring); this.ring = ring;
      }
      return { grp, rig, model, made, i, slot, base: slot.top, rank: i };
    });
    // Signs.
    this.big = new TextTag({ height: 0.2 * s, renderOrder: 12 }); this.big.position.set(0, 3.5 * s, 0); g.add(this.big); this.big.set(d.headline ?? '', '#fff3c8');
    this.subTag = new TextTag({ height: 0.1 * s, renderOrder: 12 }); this.subTag.position.set(0, 3.32 * s, 0); g.add(this.subTag); this.subTag.set(d.sub ?? '', '#cfe6ff');
    this.own.push(this.big, this.subTag);
    // Confetti: one instanced mesh, a pool of falling bits.
    if (o.confetti !== false) {
      const N = 140;
      this.conf = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.045 * s, 0.028 * s), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), N);
      this.conf.frustumCulled = false; this.conf.count = 0;
      this.bits = Array.from({ length: N }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Vector3(), life: 0 }));
      this.confN = 0; this.confSecs = typeof o.confetti === 'number' ? o.confetti : 6;
      for (let k = 0; k < N; k++) this.conf.setColorAt(k, new THREE.Color(CONFETTI[k % CONFETTI.length]));
      g.add(this.conf); this.own.push(this.conf);
    }
    // Where it stands: in front of the wearer facing them, or where you say.
    const parent = o.parent ?? kit.scene;
    if (o.position) { parent.add(g); g.position.copy(o.position); g.rotation.y = o.yaw ?? 0; g.position.y += o.height ?? 0; }
    else {
      const { head, fwd } = kit.headFlat(), dist = o.distance ?? 3;
      kit.scene.add(g);
      g.position.copy(head).addScaledVector(fwd, dist); g.position.y = o.height ?? 0;
      g.rotation.y = Math.atan2(head.x - g.position.x, head.z - g.position.z);
      if (parent !== kit.scene) { kit.scene.updateMatrixWorld(true); parent.attach(g); }   // keeps where it stands
    }
    this.parent = parent; this.done = false;
    this.stop = kit.onFrame((dt) => this.frame(dt));
    this.fan('start', -1);
    return this;
  }

  fan(kind, i) {
    const f = this.o?.fanfare;
    if (f === false) return;
    if (typeof f === 'function') { try { f(kind, i); } catch (e) { console.error(e); } return; }
    if (kind === 'place') tone(440 + 110 * (2 - Math.min(2, i)), 0.18, 'triangle', 0.1, 1.05);
    else if (kind === 'winner') [523, 659, 784, 1047].forEach((fr, k) => tone(fr, 0.5, 'triangle', 0.1, 1.0, k * 0.11));
  }

  frame(dt) {
    if (!this.shown) return;
    this.age += dt;
    const s = this.o.scale ?? 1, n = this.figs.length, reveal = this.o.reveal ?? true;
    // Reveal: the last place first, the winner a beat later than the rest.
    const order = this.figs.map((_, i) => i).reverse();
    order.forEach((i, k) => {
      const f = this.figs[i], at = reveal ? 0.3 + k * 0.7 + (i === 0 ? 0.35 : 0) : 0, t = this.age - at;
      const b = this.blocks[i];
      if (t < 0) return;
      if (!f.shown) {
        f.shown = true; f.grp.visible = true;
        if (reveal) this.fan(i === 0 ? 'winner' : 'place', i);
        if (i === 0 && reveal) { this.burst(18); }
      }
      const e = reveal ? Math.min(1, t / 0.45) : 1, ease = 1 - Math.pow(1 - e, 3);
      if (b) b.scale.y = Math.max(0.001, ease);
      if (b?.userData.n) b.userData.n.visible = ease > 0.7;
      f.grp.position.y = f.base * (b ? ease : 1);
      if (f.rig) {
        const cheer = i === 0, bob = Math.sin(this.age * (cheer ? 7 : 2.2) + i) * (cheer ? 0.035 : 0.008);
        const eye = 1.62;
        const q = new THREE.Quaternion().setFromAxisAngle(YAXIS, Math.PI);   // a camera faces -Z; the figure faces +Z
        const w = Math.sin(this.age * 9 + i) * (cheer ? 0.1 : 0.0);
        const L = cheer ? [0.34, 2.15 + w, 0.08] : [0.3, 1.02, 0.02], R = cheer ? [-0.34, 2.15 - w, 0.08] : [-0.3, 1.02, 0.02];
        const sc = f.model.scale.y || 1;
        f.rig.update({ h: [0, (eye + bob) * sc, 0.02, q.x, q.y, q.z, q.w], l: L.map(v => v * sc), r: R.map(v => v * sc) }, dt);
      }
    });
    if (this.age > 0.3 + n * 0.7 + 0.8 && !this.done) { this.done = true; this.o.onDone?.(); }
    if (this.ring) { this.ring.rotation.y += dt; this.ring.position.y = (this.figs[0]?.grp.position.y ?? 0) + (0.02 + Math.sin(this.age * 3) * 0.012) * s; }
    if (this.conf) {
      if (this.age < this.confSecs && this.age > this.pops * 0.45 + 0.3) { this.pops++; this.burst(16); }
      this.stepConfetti(dt);
    }
  }

  burst(count) {
    if (!this.conf) return;
    const s = this.o.scale ?? 1;
    for (let k = 0; k < count; k++) {
      const b = this.bits.find(x => x.life <= 0); if (!b) return;
      b.p.set((Math.random() - 0.5) * 2.4 * s, (2.5 + Math.random() * 0.5) * s, (Math.random() - 0.5) * 0.9 * s);
      b.v.set((Math.random() - 0.5) * 0.9, 0.5 + Math.random() * 1.1, (Math.random() - 0.5) * 0.5);
      b.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      b.life = 3 + Math.random() * 1.5; b.spin = (Math.random() - 0.5) * 9;
    }
  }
  stepConfetti(dt) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1);
    let n = 0;
    this.bits.forEach((b, k) => {
      if (b.life > 0) {
        b.life -= dt; b.v.y -= 2.2 * dt; b.v.multiplyScalar(1 - 0.5 * dt);
        b.p.addScaledVector(b.v, dt); b.r.x += b.spin * dt; b.r.y += b.spin * 0.7 * dt;
        if (b.p.y < 0.03) b.life = 0;
      }
      if (b.life > 0) { m.compose(b.p, q.setFromEuler(e.set(b.r.x, b.r.y, b.r.z)), sc); this.conf.setMatrixAt(n, m); this.conf.setColorAt(n, new THREE.Color(CONFETTI[k % CONFETTI.length])); n++; }
    });
    this.conf.count = n; this.conf.instanceMatrix.needsUpdate = true; if (this.conf.instanceColor) this.conf.instanceColor.needsUpdate = true;
  }

  /** Take it away (the next game starts). */
  hide() {
    if (!this.g) return;
    this.stop?.(); this.stop = null;
    this.g.removeFromParent();
    for (const o of this.own) { if (o.dispose && !o.isMesh && !o.isInstancedMesh) o.dispose(); o.geometry?.dispose?.(); if (o.material && !Array.isArray(o.material)) { o.material.map?.dispose?.(); o.material.dispose?.(); } }
    this.g.traverse(o => { if (o.isInstancedMesh) o.dispose?.(); });
    this.own = []; this.figs = []; this.g = null; this.shown = false; this.ring = null; this.conf = null; this.done = false;
  }
  dispose() { this.hide(); }
}
