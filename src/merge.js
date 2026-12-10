// Fewer draw calls for scenery that never moves: merge the meshes under a root that share a material into
// one mesh per material. A scene built from many small pieces (wall blocks, fence posts, tree tiers) can
// drop from hundreds of draw calls to a handful, which matters on a standalone headset drawing two eyes.
//
//   buildScenery(root);
//   const { before, after } = mergeStatic(root, { skip: [movingThings] });
//
// Only merge what stays put and stays visible: a merged piece can't move, hide or change colour alone.
// Skipped: skinned and instanced meshes, multi-material meshes, meshes with children, hidden ones, ones
// with a renderOrder or a mirrored (negative-scale) transform, and anything under a `skip` object.
import * as THREE from 'three';

/** Join geometries with the same attributes (all indexed or none) into one. No add-on import, so a page
 *  needs only "three" in its import map. */
function joinGeometries(geos) {
  const out = new THREE.BufferGeometry(), names = Object.keys(geos[0].attributes);
  for (const n of names) {
    const a0 = geos[0].attributes[n], size = a0.itemSize;
    if (geos.some(g => g.attributes[n].itemSize !== size || g.attributes[n].isInterleavedBufferAttribute)) return null;
    const arr = new a0.array.constructor(geos.reduce((t, g) => t + g.attributes[n].count * size, 0));
    let off = 0;
    for (const g of geos) { const a = g.attributes[n]; arr.set(a.array.subarray(0, a.count * size), off); off += a.count * size; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, size, a0.normalized));
  }
  if (geos[0].index) {
    const total = geos.reduce((t, g) => t + g.index.count, 0), verts = geos.reduce((t, g) => t + g.attributes.position.count, 0);
    const idx = verts > 65535 ? new Uint32Array(total) : new Uint16Array(total);
    let off = 0, base = 0;
    for (const g of geos) { for (let i = 0; i < g.index.count; i++) idx[off + i] = g.index.getX(i) + base; off += g.index.count; base += g.attributes.position.count; }
    out.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  return out;
}

/**
 * @param {THREE.Object3D} root
 * @param {object} [o]
 * @param {THREE.Object3D[]} [o.skip] subtrees to leave alone
 * @param {(m: THREE.Mesh) => boolean} [o.only] merge only meshes this accepts
 * @param {number} [o.minCount] merge a material's meshes only when there are at least this many (default 2)
 * @returns {{ before: number, after: number }} mesh counts merged from, and merged meshes made
 */
export function mergeStatic(root, o = {}) {
  const skip = new Set(o.skip ?? []), minCount = o.minCount ?? 2;
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const byMat = new Map();
  const walk = (obj) => {
    for (const c of obj.children) {
      if (skip.has(c) || c.visible === false) continue;
      if (c.isMesh && !c.isSkinnedMesh && !c.isInstancedMesh && !Array.isArray(c.material) && !c.children.length
        && !c.renderOrder && !c.morphTargetInfluences && c.matrixWorld.determinant() > 0 && (!o.only || o.only(c))) {
        if (!byMat.has(c.material)) byMat.set(c.material, []);
        byMat.get(c.material).push(c);
      }
      walk(c);
    }
  };
  walk(root);
  let before = 0, after = 0;
  for (const [material, meshes] of byMat) {
    if (meshes.length < minCount) continue;
    const names = meshes.map(m => Object.keys(m.geometry.attributes));
    const common = names[0].filter(n => names.every(a => a.includes(n)));
    if (!common.includes('position')) continue;
    const mixed = meshes.some(m => m.geometry.index) && meshes.some(m => !m.geometry.index);
    const geos = meshes.map(m => {
      let g = m.geometry.clone();
      for (const n of Object.keys(g.attributes)) if (!common.includes(n)) g.deleteAttribute(n);
      for (const n of Object.keys(g.morphAttributes)) delete g.morphAttributes[n];
      if (mixed && g.index) { const ng = g.toNonIndexed(); g.dispose(); g = ng; }
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      return g;
    });
    const merged = joinGeometries(geos);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = `merged:${material.name || material.type}`;
    mesh.castShadow = meshes.some(m => m.castShadow);
    mesh.receiveShadow = meshes.some(m => m.receiveShadow);
    root.add(mesh);
    for (const m of meshes) m.removeFromParent();   // their geometries may be shared, so they aren't disposed here
    before += meshes.length; after++;
  }
  return { before, after };
}
