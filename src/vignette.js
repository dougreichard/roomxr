// A comfort vignette: darkens the edges of the view while the world moves without you (stick walking, snap
// turns), which cuts the mismatch your inner ear notices. Fades in fast and out a little slower.
//
//   const v = new Vignette(kit);   // RoomKit does this itself for its own stick walking
//   v.kick(1);                     // each frame something moves you; v.update(dt) runs on the kit's frame loop
import * as THREE from 'three';

export class Vignette {
  /**
   * @param {{ scene: THREE.Scene, renderer: THREE.WebGLRenderer, onFrame: Function }} kit
   * @param {object} [o]
   * @param {number} [o.strength] how dark at full (0..1, default 0.85)
   * @param {number} [o.inner] the clear middle, as a fraction of the ring (default 0.45)
   */
  constructor(kit, o = {}) {
    this.kit = kit;
    this.strength = o.strength ?? 0.85;
    this.level = 0; this.want = 0;
    // A ring 0.25 m ahead of the eyes, clear in the middle and black at the rim (vertex alpha).
    const inner = 0.25 * Math.tan(0.6) * (o.inner ?? 0.45) / 0.45, outer = 0.6;
    const geo = new THREE.RingGeometry(inner, outer, 48, 4);
    const pos = geo.attributes.position, alpha = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i), pos.getY(i)), k = Math.min(1, (r - inner) / (inner * 0.8));
      alpha[i] = k * k * (3 - 2 * k);   // smoothstep: soft inner edge
    }
    geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { level: { value: 0 } },
      vertexShader: 'attribute float alpha; varying float vA; void main() { vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float level; varying float vA; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, vA * level); }',
      transparent: true, depthTest: false, depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.renderOrder = 1e6;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    kit.scene.add(this.mesh);
    this.off = kit.onFrame?.((dt) => this.update(dt));
  }

  /** Something moved the wearer this frame: amount 0..1 of full darkness wanted. */
  kick(amount = 1) { this.want = Math.max(this.want, amount); }

  update(dt) {
    const target = this.want * this.strength;
    this.want = 0;
    this.level += (target - this.level) * Math.min(1, dt * (target > this.level ? 12 : 4));
    if (this.level < 0.01) { this.level = 0; this.mesh.visible = false; return; }
    const cam = this.kit.renderer.xr.getCamera();
    cam.getWorldPosition(this.mesh.position);
    cam.getWorldQuaternion(this.mesh.quaternion);
    this.mesh.translateZ(-0.25);
    this.mat.uniforms.level.value = this.level;
    this.mesh.visible = true;
  }

  dispose() { this.off?.(); this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}
