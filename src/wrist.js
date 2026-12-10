// A watch-style button on the back of a wrist: turn the wrist to look at it (as you'd check the time) and
// it lights up; poke it with the other hand's index finger. The hands-only stand-in for a menu button.
// The back of the wrist, not the palm side: Meta keeps "palm toward your face + pinch" for its system menu.
//
//   const wb = new WristButton(kit, { hand: 'left', label: '☰', onPress: () => kit.togglePanel() });
//
// With controllers it rides on the controller and a pull of the other trigger while touching it presses it,
// but the B / Y buttons do the same, so most games only need it for bare hands (the default).
import * as THREE from 'three';

export class WristButton {
  /**
   * @param {import('./kit.js').RoomKit} kit
   * @param {object} o
   * @param {'left'|'right'} [o.hand] which wrist wears it (default left)
   * @param {string} [o.label] a short label drawn on the button
   * @param {() => void} o.onPress
   * @param {boolean} [o.controllers] show it with controllers too (default false: hands only)
   */
  constructor(kit, o) {
    this.kit = kit;
    this.o = { hand: 'left', label: '☰', controllers: false, ...o };
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#1b2233'; g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill();
    g.lineWidth = 8; g.strokeStyle = '#ffd27a'; g.stroke();
    g.fillStyle = '#fff'; g.font = '700 64px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(this.o.label, 64, 68);
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.CircleGeometry(0.022, 32), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, opacity: 0.35, depthWrite: false }));
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
    kit.scene.add(this.mesh);
    this.armed = true;
    this.off = kit.onFrame(() => this.update());
  }

  index(side) { return this.kit.hands.findIndex(h => h.src?.handedness === side); }

  update() {
    const kit = this.kit, i = this.index(this.o.hand), other = this.index(this.o.hand === 'left' ? 'right' : 'left');
    const src = kit.hands[i]?.src;
    const wrist = src?.hand ? kit.handObjs[i]?.joints?.wrist : this.o.controllers && src ? kit.grips[i] : null;
    if (!wrist || wrist.visible === false) { this.mesh.visible = false; return; }
    // On the back of the wrist (+Y of the joint), 2.5 cm out, facing out.
    const q = wrist.getWorldQuaternion(new THREE.Quaternion()), p = wrist.getWorldPosition(new THREE.Vector3());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    this.mesh.position.copy(p).addScaledVector(up, 0.025).addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(q), 0.02);
    this.mesh.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
    // Looking at it?
    const head = kit.renderer.xr.getCamera().getWorldPosition(new THREE.Vector3());
    const facing = up.dot(head.clone().sub(this.mesh.position).normalize());
    this.mesh.visible = facing > 0.35;
    const lit = facing > 0.7;
    this.mesh.material.opacity = lit ? 1 : 0.35;
    if (!lit) { this.armed = true; return; }
    // Poked by the other index fingertip (or the other controller's grip with its trigger).
    const tip = kit.hands[other]?.src?.hand ? kit.handObjs[other]?.joints?.['index-finger-tip'] : kit.grips[other];
    const tp = tip && tip.visible !== false ? tip.getWorldPosition(new THREE.Vector3()) : null;
    const near = !!tp && tp.distanceTo(this.mesh.position) < (kit.hands[other]?.src?.hand ? 0.02 : 0.05);
    const press = near && (kit.hands[other]?.src?.hand || kit.hands[other]?.src?.gamepad?.buttons?.[0]?.pressed);
    if (press && this.armed) {
      this.armed = false;
      kit.pulse(other, 0.5, 30);
      this.o.onPress?.();
    } else if (!near) this.armed = true;
  }

  dispose() { this.off(); this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.tex.dispose(); }
}
