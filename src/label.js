// Text in the 3D scene: name tags, scoreboards and HUD lines, as camera-facing sprites.
// - tag(text): a one-off tag.
// - new TextTag(): a tag you keep and change with set(text): it redraws only when the text changes and
//   reuses its texture (rebuilding a sprite on every change leaves the old textures in GPU memory).
// - setTagFont(family): the font family for tags drawn after it (load the font first, or the canvas
//   falls back to the next family).
import * as THREE from 'three';

let FONT = 'system-ui, sans-serif';
/** e.g. setTagFont('"Atkinson Hyperlegible", system-ui, sans-serif'). */
export function setTagFont(family) { FONT = family; }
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

/** A name tag sprite, height metres tall (times tagScale). */
export function tag(text, hex = '#fff', height = 0.09) {
  const t = new TextTag({ height, hex });
  t.set(text);
  return t;
}

/** A tag that keeps its sprite and texture and only redraws when its text or colour changes. */
export class TextTag extends THREE.Sprite {
  constructor({ height = 0.09, hex = '#fff', bg = BG, renderOrder = 10 } = {}) {
    super(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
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
  /** Free the texture and material (the sprite can't be used after). */
  dispose() { this.removeFromParent(); this.material.map?.dispose(); this.material.dispose(); }
}
