// Things that stay in front of the wearer at a fixed apparent size, wherever the game is: one shared lazy-follow anchor (follow.js).
//
//   const cap = new HeadTag(kit);                 // a caption: 1.3 m ahead, 16 degrees below the line of sight
//   cap.set('Powder: grab it from the keg');      // (TextTag's set(text, hex, bg); empty text hides it)
//   const vit = vitals(kit);                      // the vitals arc: 11 degrees below eye level, always in front: hearts, air, time
//   vit.set('3 lives  2:10', '#fff4e0');
//   const card = new HudCard(kit, { side: -18 }); // a few lines on a card, 18 degrees to the right
//   card.set('Round 2 of 5', [{ text: 'You 12', hex: '#7fe3a8' }, { text: 'Gizmo 9' }]);
//   (when the game ends: cap.dispose(), vit.dispose(), card.dispose())
//
// Why: a tag fixed in the court is huge when you walk up to it and a blur from across the room, and one stuck to the head is clipped at the
// frame edge on every head turn. These sit at a fixed distance and fixed angular size (so they read the same in every game), follow your
// gaze lazily (they wait until you've looked more than `slack` away, then glide over) and are never allowed further than `slack` from the
// middle of your view, so they can't be turned away from. Wide text shrinks to fit `maxWidth` degrees. They position themselves as they are
// drawn, whatever they were added to (their own position and parent don't matter), so a game can swap one in for a TextTag with one line.
//
// Both carry `userData.hud = true`: with `hideTagsBehindPanel` (RoomKit, on by default) name tags are hidden while one of these is between
// them and the eye, and the HUD itself is never hidden.
import * as THREE from 'three';
import { TextTag, tagFont } from './label.js';
import { Follow } from './follow.js';

export { Follow };

const DEG = Math.PI / 180;
const pos = new THREE.Vector3();

/**
 * A text tag anchored in front of the wearer.
 * Long text wraps to up to `maxLines` lines at that size rather than shrinking to fit the width (a caption was 0.7 degrees tall once it
 * was squeezed onto one line); only text too long for `maxLines` shrinks.
 */
export class HeadTag extends TextTag {
  /**
   * @param {object} kit RoomKit (anything with `renderer.xr.getCamera()`)
   * @param {object} [o]
   * @param {number} [o.dist] metres ahead (default 1.3)
   * @param {number} [o.below] degrees below the line of sight (default 16)
   * @param {number} [o.side] degrees to the left, negative to the right (default 0)
   * @param {number} [o.deg] one line's height in degrees; its cap height is about half of it (default 4.2)
   * @param {number} [o.maxWidth] widest, in degrees (default 36)
   * @param {number} [o.maxLines] wrap to this many lines before shrinking (default 3)
   * @param {number} [o.slack] degrees it may lag behind your gaze (default 22)
   * @param {Follow} [o.follow] share one anchor between several tags so they move as one
   * @param {string} [o.hex] text colour
   * @param {string} [o.bg] card colour
   * @param {number} [o.renderOrder] default 20 (over name tags)
   */
  constructor(kit, o = {}) {
    super({ height: 0.1, hex: o.hex, bg: o.bg, minRad: 0, renderOrder: o.renderOrder ?? 20 });
    this.kit = kit; this.o = { dist: 1.3, below: 16, side: 0, deg: 4.2, maxWidth: 36, maxLines: 3, ...o };
    this.follow = o.follow ?? new Follow(kit, { slack: o.slack ?? 22 });
    this.userData.hud = true;
    this.frustumCulled = false;   // (its matrix is made as it is drawn)
    this.nLines = 1;
  }
  /** Text (and colour); empty hides it. Wraps to the lines it needs, each at most maxWidth degrees wide at deg degrees a line. */
  set(text, hex = this.hex, bg = this.bg) {
    text = text == null ? '' : String(text);
    const key = text + '\u0000' + hex + '\u0000' + bg;
    if (key === this.key) return this;
    this.key = key; this.hex = hex; this.bg = bg;
    this.visible = !!text;
    if (!text) return this;
    const PX = 88, LH = 128, PAD = 36, g = this.canvas.getContext('2d'), font = `700 ${PX}px ${tagFont()}`;
    g.font = font;
    const limit = Math.max(300, Math.floor(this.o.maxWidth / this.o.deg * LH) - PAD * 2);   // text width that fits the view cone at this size
    const wrapTo = (w) => {
      const out = []; let cur = '';
      for (const word of text.split(/\s+/).filter(Boolean)) {
        const t = cur ? `${cur} ${word}` : word;
        if (cur && g.measureText(t).width > w) { out.push(cur); cur = word; } else cur = t;
      }
      if (cur) out.push(cur);
      return out;
    };
    let lines = wrapTo(limit);
    if (lines.length > this.o.maxLines) lines = wrapTo(limit * 1.3).slice(0, this.o.maxLines);   // too long: the lines run wider and onBeforeRender shrinks the whole to fit
    const w = Math.ceil(Math.max(...lines.map(l => g.measureText(l).width))) + PAD * 2;
    this.nLines = lines.length;
    const W = Math.ceil(w / 64) * 64, H = LH * lines.length;
    if (this.canvas.width !== W || this.canvas.height !== H || !this.material.map) {
      this.canvas.width = W; this.canvas.height = H;
      this.material.map?.dispose();
      const tex = new THREE.CanvasTexture(this.canvas); tex.colorSpace = THREE.SRGBColorSpace;
      this.material.map = tex; this.material.needsUpdate = true;
    }
    g.clearRect(0, 0, W, H);
    g.fillStyle = bg; g.beginPath(); g.roundRect((W - w) / 2, 0, w, H, 40); g.fill();
    g.font = font;
    g.fillStyle = hex; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((l, k) => g.fillText(l, W / 2, LH * k + LH / 2 + 4));
    this.material.map.needsUpdate = true;
    this.pw = w / LH;   // the card's width in lines' heights
    this.ph = lines.length;
    return this;
  }
  onBeforeRender() {
    const f = this.follow, o = this.o;
    f.step();
    if (f.yaw === null) return;
    f.place(pos, o.dist, o.below, o.side);
    const pw = this.pw ?? this.canvas.width / 128, n = this.ph ?? 1;
    let hh = 2 * o.dist * Math.tan(o.deg * DEG / 2);   // one line's height in metres
    const wide = (hh * pw) / (2 * o.dist * Math.tan(o.maxWidth * DEG / 2)), tall = (n * hh) / (2 * o.dist * Math.tan(30 * DEG));
    hh /= Math.max(1, wide, tall);   // still wider than the view cone (or taller than 30 degrees) after wrapping: shrink to fit
    this.matrixWorld.makeScale(hh * this.canvas.width / 128, hh * n, 1).setPosition(pos);
  }
}

/** The vitals arc: what a player must always be able to see (hearts, air, score, time) a little below eye level, in front, wherever they look. A HeadTag with those defaults. */
export function vitals(kit, o = {}) { return new HeadTag(kit, { dist: 1.15, below: 11, deg: 4.2, maxWidth: 40, ...o }); }

/**
 * A readable HUD card: a few lines (a title, then rows of text) on a dark rounded card that keeps a fixed apparent size in front of the wearer,
 * the same anchor as HeadTag. For a scoreboard or a round summary where a game would otherwise stack small tags.
 *   const card = new HudCard(kit, { side: -18 });                      // 18 degrees to the right of the middle, 16 below the line of sight
 *   card.set('Round 2 of 5', [{ text: 'You 12', hex: '#7fe3a8' }, { text: 'Gizmo 9' }, { text: 'Sprocket 7' }]);
 *   card.set('');                                                       // hide
 * Text is 1.7 degrees tall on the title and 1.4 on the rows (cap height about half), at most 8 rows, width fits the longest row.
 */
export class HudCard extends THREE.Mesh {
  /**
   * @param {object} kit RoomKit (anything with `renderer.xr.getCamera()`)
   * @param {object} [o]
   * @param {number} [o.dist] metres ahead (default 1.3)
   * @param {number} [o.below] degrees below the line of sight (default 16)
   * @param {number} [o.side] degrees to the left, negative to the right (default 0)
   * @param {number} [o.maxWidth] widest, in degrees; wider cards shrink (default 36)
   * @param {number} [o.slack] degrees it may lag behind your gaze (default 22)
   * @param {Follow} [o.follow] share one anchor with other HUD pieces
   * @param {string} [o.bg] card colour (default a dark navy)
   * @param {string} [o.titleHex] title colour (default gold)
   * @param {string} [o.rowHex] default row colour (default near white)
   */
  constructor(kit, o = {}) {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 512;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    super(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    this.cv = cv; this.tex = tex; this.kit = kit; this.o = { dist: 1.3, below: 16, side: 0, bg: 'rgba(8,14,32,.88)', titleHex: '#ffd36b', rowHex: '#e8ecf7', ...o };
    this.follow = o.follow ?? new Follow(kit, { slack: o.slack ?? 22 });
    this.renderOrder = 20; this.visible = false; this.frustumCulled = false; this.key = '';
    this.userData.hud = true;
    this.wdeg = 10; this.hdeg = 10;
    this._q = new THREE.Quaternion(); this._m = new THREE.Matrix4(); this._s = new THREE.Vector3();
  }
  /** title: a heading (empty with no rows hides the card); rows: [{ text, hex }]. */
  set(title, rows = []) {
    rows = rows.slice(0, 8);
    const key = JSON.stringify([title, rows]);
    if (key === this.key) return this;
    this.key = key; this.visible = !!(title || rows.length);
    if (!this.visible) return this;
    const font = tagFont(), P = 56, TH = 64, RH = 54, pad = 28, g = this.cv.getContext('2d');   // canvas px: title 56, rows 46
    g.font = `800 ${P}px ${font}`;
    let w = title ? g.measureText(title).width : 0;
    g.font = `700 46px ${font}`;
    for (const r of rows) w = Math.max(w, g.measureText(r.text).width);
    const W = Math.ceil(Math.min(1100, w + pad * 2)), H = pad * 2 + (title ? TH : 0) + rows.length * RH;
    this.cv.width = W; this.cv.height = H;
    g.clearRect(0, 0, W, H);
    g.fillStyle = this.o.bg; g.beginPath(); g.roundRect(2, 2, W - 4, H - 4, 30); g.fill();
    g.textBaseline = 'middle'; g.textAlign = 'left';
    let y = pad + (title ? TH / 2 : RH / 2);
    if (title) { g.font = `800 ${P}px ${font}`; g.fillStyle = this.o.titleHex; g.fillText(title, pad, y); y += TH / 2 + RH / 2; }
    g.font = `700 46px ${font}`;
    for (const r of rows) { g.fillStyle = r.hex || this.o.rowHex; g.fillText(r.text, pad, y); y += RH; }
    this.tex.dispose?.(); this.tex.needsUpdate = true; this.material.map = this.tex; this.material.needsUpdate = true;
    // Apparent size: a row is 1.4 degrees of text-height box (46 px of RH 54), so 54 px = 1.8 degrees.
    const degPerPx = 1.8 / RH;
    this.wdeg = W * degPerPx; this.hdeg = H * degPerPx;
    return this;
  }
  onBeforeRender() {
    const f = this.follow, o = this.o;
    f.step();
    if (f.yaw === null) return;
    f.place(pos, o.dist, o.below, o.side);
    const k = 2 * o.dist * Math.tan(DEG / 2);   // metres per degree at this distance
    const limit = o.maxWidth ?? 36;
    const shrink = this.wdeg > limit ? limit / this.wdeg : 1;
    this._q.setFromRotationMatrix(this._m.lookAt(f.head, pos, THREE.Object3D.DEFAULT_UP));
    this.matrixWorld.compose(pos, this._q, this._s.set(this.wdeg * k * shrink, this.hdeg * k * shrink, 1));
  }
  /** Free the texture, material and geometry (the card can't be used after). */
  dispose() { this.removeFromParent(); this.tex.dispose(); this.material.dispose(); this.geometry.dispose(); }
}
