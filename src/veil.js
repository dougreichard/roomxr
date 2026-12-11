// A veil: a sphere around the wearer's head, seen from inside, for a blink (a snap turn), a red flash (a hit)
// or a fade to black (a fall). Drawn over everything; invisible at opacity 0.
//
//   const blink = new HeadVeil(kit, { color: 0x000000 });
//   blink.set(a);        // each frame, 0..1 (and a colour if it changes): follows the head while it shows
//   blink.dispose();     // when the game ends
import * as THREE from 'three';

export class HeadVeil {
  /**
   * @param {{ scene: THREE.Scene, renderer: THREE.WebGLRenderer }} kit
   * @param {object} [o]
   * @param {number} [o.color] default black
   * @param {number} [o.r] radius in metres (default 0.3)
   * @param {number} [o.order] renderOrder (default 30: over the game, under the panel)
   */
  constructor(kit, o = {}) {
    this.kit = kit;
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(o.r ?? 0.3, 16, 12),
      new THREE.MeshBasicMaterial({ color: o.color ?? 0x000000, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false }));
    this.mesh.renderOrder = o.order ?? 30;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    kit.scene.add(this.mesh);
  }
  /** Opacity 0..1, and a new colour if given (it follows the head while it shows). */
  set(a, color) {
    const m = this.mesh;
    if (color != null) m.material.color.set(color);
    m.material.opacity = a;
    m.visible = a > 0.01;
    if (m.visible) this.kit.renderer?.xr.getCamera().getWorldPosition(m.position);
  }
  get opacity() { return this.mesh.material.opacity; }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
