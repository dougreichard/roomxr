// A card on the wearer's forearm: what a game wants a player to be able to check at a glance without opening the panel or taking the
// headset off. The action line (what to do now) wraps to up to three lines and never ends in an ellipsis (the type steps down a size before
// a line is cut), then the clock and the round, then the scores best first.
//
//   const card = new WristCard(kit, { hand: 'left' });
//   card.set({ text: 'Dodge, duck, or grab it!', round: 'Round 2 of 5', left: 74, scores: [{ name: 'Gizmo', score: 12 }, { name: 'Doug', score: 9, me: true }] });
//   (card.hand = 'right' moves it to the other wrist; card.dispose() when done)
//
// Sized for a Quest 3 held at about 0.4 m: the card is 0.30 m wide, so a canvas pixel is 0.42 mm, and the action line's 56 px type has a cap
// height of about 40 px = 17 mm = 2.4 degrees at 0.4 m (the floor is 1.2 degrees). It rides up the forearm from the wrist joint of tracked
// hands (a little further off the controller's grip) and is turned to face the wearer, its top toward the top of THEIR view.
//
// Fits alongside WristButton (wrist.js), which sits on the back of the wrist, just down the arm from the card.
import * as THREE from 'three';
import { tagFont } from './label.js';

/** Canvas size in pixels (w, h) and the card's width in metres (m). */
export const WRIST = { w: 720, h: 560, m: 0.30 };

/** The text broken into at most n lines of width w (the canvas context's current font); null if it needs more. */
function wrapLines(g, s, w, n) {
  const out = []; let cur = '';
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const t = cur ? `${cur} ${word}` : word;
    if (cur && g.measureText(t).width > w) { out.push(cur); cur = word; } else cur = t;
    if (g.measureText(cur).width > w) return null;   // one word wider than the card
  }
  if (cur) out.push(cur);
  return out.length <= n ? out : null;
}

/**
 * Draw the card on a canvas context of size WRIST.w x WRIST.h (a WristCard does this for you).
 * @param {CanvasRenderingContext2D} g
 * @param {object} info
 * @param {string} [info.text] the action line: what to do now
 * @param {string} [info.round] a short round label ("Round 2 of 5")
 * @param {number} [info.left] seconds left; negative or missing: no clock (gold, red in the last 10 s)
 * @param {{name:string, score:number|string, me?:boolean}[]} [info.scores] the best three and yours, best first (the leader gets a medal)
 * @param {boolean} [info.low] lower is better (golf): sorts the other way
 * @param {object} [o]
 * @param {string} [o.font] font family (default the tag font, setTagFont())
 * @param {string} [o.you] what to call the wearer in the scores (default 'You')
 */
export function drawWristCard(g, info, o = {}) {
  const { w: W, h: H } = WRIST, pad = 28, inner = W - pad * 2, FONT = o.font ?? tagFont(), you = o.you ?? 'You';
  const scores = info.scores ?? [], left = info.left ?? -1;
  g.clearRect(0, 0, W, H);
  g.fillStyle = 'rgba(8,14,32,.9)'; g.beginPath(); g.roundRect(4, 4, W - 8, H - 8, 46); g.fill();
  g.strokeStyle = 'rgba(255,211,107,.6)'; g.lineWidth = 6; g.stroke();
  g.textBaseline = 'middle'; g.textAlign = 'left';
  const clock = left >= 0 ? `\u23F1 ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
  const sc = [...scores].sort((a, b) => ((Number(b.score) || 0) - (Number(a.score) || 0)) * (info.low ? -1 : 1));
  const shown = sc.slice(0, 3); const mine = sc.find(s => s.me); if (mine && !shown.includes(mine)) shown.push(mine);
  // The action line: the biggest size that fits in three lines (no ellipsis unless it is absurdly long: then the smallest size cut at 3 lines).
  const text = info.text || info.round || ' ';
  let size = 58, lines = null;
  for (; size >= 40 && !lines; size -= 6) { g.font = `800 ${size}px ${FONT}`; lines = wrapLines(g, text, inner, 3); }
  if (!lines) {
    size = 40; g.font = `800 ${size}px ${FONT}`;
    lines = wrapLines(g, text, inner, 99)?.slice(0, 3) ?? text.split(/\s+/).slice(0, 3);
    let l = lines[lines.length - 1]; while (l.length > 1 && g.measureText(`${l}\u2026`).width > inner) l = l.slice(0, -1);
    lines[lines.length - 1] = `${l}\u2026`;
  } else size += 6;
  g.font = `800 ${size}px ${FONT}`;
  const lh = size * 1.12;
  let y = pad + lh / 2;
  g.fillStyle = '#fff';
  for (const l of lines) { g.fillText(l, pad, y); y += lh; }
  y += 10;
  // The clock (big, gold, red when short) and the round, on one row.
  g.font = `800 56px ${FONT}`;
  let x = pad;
  if (clock) { g.fillStyle = left <= 10 ? '#ff6b5a' : '#ffd36b'; g.fillText(clock, x, y + 28); x += g.measureText(clock).width + 34; }
  if (info.text && info.round) {
    g.font = `700 44px ${FONT}`; g.fillStyle = '#a3add0';
    let r = info.round; while (r.length > 1 && x + g.measureText(r).width > W - pad) r = r.slice(0, -1);   // (a round label is short; this only guards a freak one)
    g.fillText(r, x, y + 28);
  }
  y += 70;
  // The scores, best first, yours marked: as many per row as fit, up to the bottom of the card.
  g.font = `700 46px ${FONT}`;
  const bits = shown.map((s, k) => ({ s: `${sc.indexOf(s) === 0 && sc.length > 1 ? '\u{1F947} ' : ''}${s.me ? you : s.name} ${s.score}`, c: s.me ? '#7fe3a8' : k === 0 ? '#ffd36b' : '#e8ecf7' }));
  let cx = pad;
  for (const b of bits) {
    const bw = g.measureText(b.s).width;
    if (cx > pad && cx + bw > W - pad) { cx = pad; y += 56; }
    if (y + 28 > H - 14) break;
    g.fillStyle = b.c; g.fillText(b.s, cx, y + 28); cx += bw + 36;
  }
}

/** A wrist card: a mesh that rides one forearm, drawn by drawWristCard. */
export class WristCard {
  /**
   * @param {import('./kit.js').RoomKit} kit
   * @param {object} [o]
   * @param {'left'|'right'|(() => 'left'|'right')} [o.hand] which wrist wears it (default 'left'); a function is asked every frame
   * @param {number} [o.width] the card's width in metres (default WRIST.m, 0.30)
   * @param {boolean} [o.auto] ride the wrist every frame by itself (default true). false: call update(show) from your own frame callback,
   *   for a game that decides when the card shows and what stands in for it when there is no wrist
   * @param {string} [o.font] font family (default the tag font)
   * @param {string} [o.you] what to call the wearer in the scores (default 'You')
   */
  constructor(kit, o = {}) {
    this.kit = kit;
    this.o = { hand: 'left', width: WRIST.m, auto: true, ...o };
    this.cv = document.createElement('canvas'); this.cv.width = WRIST.w; this.cv.height = WRIST.h;
    this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace;
    const w = this.o.width;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, w * WRIST.h / WRIST.w), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false }));
    this.mesh.renderOrder = 40; this.mesh.visible = false;
    kit.scene.add(this.mesh);
    this.info = null; this.key = ''; this.shown = true;
    this._q = new THREE.Quaternion(); this._head = new THREE.Vector3(); this._p = new THREE.Vector3(); this._off = new THREE.Vector3();
    this.off = this.o.auto ? kit.onFrame(() => this.update(this.shown)) : null;
  }
  /** The wrist that wears it now. */
  get hand() { const h = this.o.hand; return (typeof h === 'function' ? h() : h) === 'right' ? 'right' : 'left'; }
  set hand(v) { this.o.hand = v; }
  /** Set what it shows (see drawWristCard for `info`); redraws only when something changed. null hides it (auto mode). */
  set(info) {
    this.info = info;
    this.shown = !!info;
    if (!info) return this;
    const key = JSON.stringify([info.text, info.round, info.left, info.scores, info.low]);
    if (key === this.key) return this;
    this.key = key;
    drawWristCard(this.cv.getContext('2d'), info, { font: this.o.font, you: this.o.you });
    this.tex.needsUpdate = true;
    return this;
  }
  /** Where the card goes: up the forearm from the wrist joint (the joint's +Z runs toward the elbow, +Y out of the back of the hand), or above
   *  the controller's grip. null: that wrist isn't tracked. A fresh vector each call. */
  wristAt() {
    const k = this.kit, side = this.hand;
    const i = k.hands?.findIndex(h => h.src?.handedness === side);
    if (i == null || i < 0 || !k.hands[i].ok) return null;
    const src = k.hands[i].src;
    const j = src.hand ? k.handObjs?.[i]?.joints?.wrist : k.grips?.[i];
    if (!j || j.visible === false) return null;
    const p = j.getWorldPosition(new THREE.Vector3()), q = j.getWorldQuaternion(this._q);
    const off = src.hand ? this._off.set(0, 0.05, 0.15) : this._off.set(0, 0.09, 0.1);
    return p.add(off.applyQuaternion(q));
  }
  /**
   * Put the card on the wrist, turned to face the wearer (its top toward the top of THEIR view, not world up: looking down at a wrist it
   * would lie tilted at 60 degrees). Call every frame when `auto` is false.
   * @param {boolean} [show] false hides it
   * @returns {boolean} whether it is on a wrist now (false: hidden or that wrist isn't tracked, so show something else)
   */
  update(show = true) {
    const cam = this.kit.renderer?.xr.getCamera();
    const at = show && this.info && cam ? this.wristAt() : null;
    this.mesh.visible = !!at;
    if (!at) return false;
    cam.getWorldPosition(this._head);
    this.mesh.position.copy(at);
    this.mesh.up.set(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(this._q));
    this.mesh.lookAt(this._head);
    return true;
  }
  /** Take it out of the scene and free its texture and material. */
  dispose() { this.off?.(); this.mesh.removeFromParent(); this.tex.dispose(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
