// Text in the 3D scene: name tags, scoreboards and HUD lines, as camera-facing sprites.
// - tag(text): a one-off tag.
// - new TextTag(): a tag you keep and change with set(text): it redraws only when the text changes and
//   reuses its texture (rebuilding a sprite on every change leaves the old textures in GPU memory).
// - setTagFont(family): the font family for tags drawn after it (load the font first, or the canvas
//   falls back to the next family).
// - tagMinSize(rad): readable at any distance in a headset. A fixed-size tag read from afar is a blur (a 9 cm tag at 3 m is under
//   2 degrees tall); with a minimum, a tag grows with distance just enough to stay rad radians tall as seen (from up to 5 m, at most 3x).
//   Only while a headset draws (an immersive session, or tagMin.peek for a screenshot scene), so TV and phone views keep exact sizes.
//   0.046 (about 2.6 degrees: cap height 1.3) reads well on a Quest 3. Off by default; per tag: new TextTag({ minRad }).
import * as THREE from 'three';

let FONT = 'system-ui, sans-serif';
/** e.g. setTagFont('"Atkinson Hyperlegible", system-ui, sans-serif'). */
export function setTagFont(family) { FONT = family; }
/** The font family tags are drawn in now (see setTagFont); HeadTag and HudCard use it too. */
export function tagFont() { return FONT; }
const PX = 88, H = 128, PAD = 36, R = 40;   // text size, canvas height, side padding, corner radius

let TAG_K = 1;
/** Tags made after this come out k times larger (e.g. 1.6 for a TV view read from across the room). */
export function tagScale(k) { TAG_K = k; }

function measure(g, text) { g.font = `700 ${PX}px ${FONT}`; return Math.ceil(g.measureText(text).width) + PAD * 2; }
function paint(g, W, w, text, hex, bg) {
  g.clearRect(0, 0, W, H);
  if (!text) return;
  const x = (W - w) / 2;
  g.font = `700 ${PX}px ${FONT}`;
  g.fillStyle = bg; g.beginPath(); g.roundRect(x, 0, w, H, R); g.fill();
  g.fillStyle = hex; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, W / 2, H / 2 + 4);
}

const BG = 'rgba(10,14,24,0.72)';

let MIN_RAD = 0;
const MIN_FAR = 5, MAX_GROW = 3;
/** The minimum apparent height (radians) of tags made after this; 0 turns it off. */
export function tagMinSize(rad) { MIN_RAD = rad; }
/** Set tagMin.peek = true where a non-immersive view draws what a headset would (screenshot rigs), so tags grow there too. */
export const tagMin = { peek: false };
const eye = new THREE.Vector3(), me = new THREE.Vector3();

/** Keep `o` (a sprite or plane in the scene) at least `minRad` tall as seen from the camera: call from onBeforeRender (once per eye).
 *  Re-derives its world matrix first, so it never compounds. Returns the growth factor. */
export function growToMin(o, camera, minRad) {
  if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix); else o.matrixWorld.copy(o.matrix);
  if (!(minRad > 0)) return 1;
  const e = o.matrixWorld.elements;
  me.set(e[12], e[13], e[14]);
  eye.setFromMatrixPosition(camera.matrixWorld);
  const d = Math.min(MIN_FAR, Math.max(0.2, me.distanceTo(eye)));
  const h = Math.hypot(e[4], e[5], e[6]);   // its height in the world now
  const k = Math.min(MAX_GROW, Math.max(1, minRad * d / Math.max(1e-4, h)));
  if (k > 1.02) { for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) e[i] *= k; return k; }
  return 1;
}

/** A name tag sprite, height metres tall (times tagScale). */
export function tag(text, hex = '#fff', height = 0.09) {
  const t = new TextTag({ height, hex });
  t.set(text);
  return t;
}

/** A tag that keeps its sprite and texture and only redraws when its text or colour changes. */
export class TextTag extends THREE.Sprite {
  constructor({ height = 0.09, hex = '#fff', bg = BG, renderOrder = 10, minRad } = {}) {
    super(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
    this.minRad = minRad ?? MIN_RAD;   // see tagMinSize()
    if (this.minRad > 0) this.frustumCulled = false;   // (its matrix changes as it is drawn)
    this.h = height * TAG_K; this.hex = hex; this.bg = bg;
    this.canvas = document.createElement('canvas');
    this.canvas.height = H; this.canvas.width = 256;
    this.renderOrder = renderOrder;
    this.key = null;
    this.visible = false;
  }
  /** Change the text (and colour). Empty text hides the tag. */
  set(text, hex = this.hex, bg = this.bg) {
    text = text == null ? '' : String(text);
    const key = text + '\u0000' + hex + '\u0000' + bg;
    if (key === this.key) return this;
    this.key = key; this.hex = hex; this.bg = bg;
    this.visible = !!text;
    const g = this.canvas.getContext('2d'), w = text ? measure(g, text) : 0;
    if (w > this.canvas.width || !this.material.map) {   // grow (never shrink): a new texture, the old one freed
      if (w > this.canvas.width) this.canvas.width = Math.ceil(w / 128) * 128;
      this.material.map?.dispose();
      const tex = new THREE.CanvasTexture(this.canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.material.map = tex; this.material.needsUpdate = true;
    }
    paint(g, this.canvas.width, w, text, hex, bg);
    this.material.map.needsUpdate = true;
    this.scale.set(this.h * (this.canvas.width / H), this.h, 1);
    return this;
  }
  onBeforeRender(renderer, scene, camera) { if (this.minRad > 0 && (renderer.xr.isPresenting || tagMin.peek)) growToMin(this, camera, this.minRad); }
  /** Free the texture and material (the sprite can't be used after). */
  dispose() { this.removeFromParent(); this.material.map?.dispose(); this.material.dispose(); }
}
