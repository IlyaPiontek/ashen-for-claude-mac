// CineForge — static batching (v14, after Nick's ASHEN renderer: the whole static world is one vertex buffer drawn in a
// handful of calls; we drew ~1,900 meshes per sample).
//
// 1. scanStatic(film): evaluate the film at every frame WITHOUT rendering and mark every node whose local transform,
//    visibility, material or geometry ever changes ("dynamic"); also every material whose look changes over time.
// 2. batchStatic(film, scan): a static, always-visible mesh is rigid relative to its nearest dynamic ancestor (its
//    anchor: a set root that shows per shot, a door that swings, the body that rocks). Meshes under one anchor that
//    share a material and render flags become ONE mesh in the anchor's space. Materials that are identical in every
//    parameter are shared first; materials that differ only in colour become one material with per-vertex colour
//    (ASHEN's per-vertex "tint").
// Originals stay in the scene graph (code may still read their transforms) but leave every layer, so nothing draws them
// twice, neither the camera nor the shadow maps. The path tracer skips them (userData.batchedOrig).
// Not batched: transparent/additive/transmissive materials (they sort per object), custom shaders that read object-space
// positions (userData.objectSpace), meshes with their own onBeforeRender (Reflector), skinned/instanced/morphing meshes,
// material arrays, draw ranges, interleaved buffers, anything flagged userData.noBatch.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const DEFAULT_OBR = THREE.Object3D.prototype.onBeforeRender;
const DEFAULT_OBC = THREE.Material.prototype.onBeforeCompile;

// ---------------------------------------------------------------- 1. what never moves
export function scanStatic(film, { fps = film.fps, from = 0, to = film.duration } = {}) {
  const t0 = performance.now(); const scene = film.stage.scene; globalThis.__cfScan = true; // expensive rebuilds (marching-cubes gloves) skip while scanning; they are noBatch
  film.evaluate(from);
  const nodes = []; scene.traverse((o) => nodes.push(o)); const n = nodes.length;
  const M0 = new Float64Array(n * 16), V0 = new Uint8Array(n), mat0 = new Array(n), geo0 = new Array(n), ver0 = new Int32Array(n), dyn = new Uint8Array(n);
  const mats = new Map(); // material -> index
  for (const o of nodes) if (o.isMesh) for (const m of [].concat(o.material)) if (m && !mats.has(m)) mats.set(m, mats.size);
  const matList = [...mats.keys()]; const NM = matList.length, MP = 14; const P0 = new Float64Array(NM * MP), Pmap0 = new Array(NM), dynMat = new Uint8Array(NM);
  const readMat = (m, out, k) => { const c = m.color, e = m.emissive; out[k] = c ? c.r : 0; out[k + 1] = c ? c.g : 0; out[k + 2] = c ? c.b : 0; out[k + 3] = e ? e.r : 0; out[k + 4] = e ? e.g : 0; out[k + 5] = e ? e.b : 0;
    out[k + 6] = m.emissiveIntensity ?? 0; out[k + 7] = m.opacity ?? 1; out[k + 8] = m.roughness ?? 0; out[k + 9] = m.metalness ?? 0; out[k + 10] = m.envMapIntensity ?? 1; out[k + 11] = m.clearcoat ?? 0; out[k + 12] = m.visible ? 1 : 0; out[k + 13] = m.transparent ? 1 : 0; };
  const geoVer = (o) => (o.geometry && o.geometry.attributes && o.geometry.attributes.position ? o.geometry.attributes.position.version : -1);
  for (let i = 0; i < n; i++) { const o = nodes[i]; if (o.matrixAutoUpdate) o.updateMatrix(); M0.set(o.matrix.elements, i * 16); V0[i] = o.visible ? 1 : 0; mat0[i] = o.material; geo0[i] = o.geometry; ver0[i] = geoVer(o); }
  for (let j = 0; j < NM; j++) { readMat(matList[j], P0, j * MP); Pmap0[j] = matList[j].map || null; }
  const tmp = new Float64Array(MP); let samples = 0;
  const f0 = Math.round(from * fps), f1 = Math.floor(to * fps - 1e-6);
  for (let f = f0; f <= f1; f++) {
    film.evaluate(f / fps, f); samples++;
    for (let i = 0; i < n; i++) {
      if (dyn[i]) continue; const o = nodes[i];
      if ((o.visible ? 1 : 0) !== V0[i] || o.material !== mat0[i] || o.geometry !== geo0[i] || geoVer(o) !== ver0[i]) { dyn[i] = 1; continue; }
      if (o.matrixAutoUpdate) o.updateMatrix(); const e = o.matrix.elements, k = i * 16;
      for (let j = 0; j < 16; j++) if (Math.abs(e[j] - M0[k + j]) > 1e-7) { dyn[i] = 1; break; }
    }
    for (let j = 0; j < NM; j++) { if (dynMat[j]) continue; const m = matList[j]; readMat(m, tmp, 0); if ((m.map || null) !== Pmap0[j]) { dynMat[j] = 1; continue; }
      for (let q = 0; q < MP; q++) if (Math.abs(tmp[q] - P0[j * MP + q]) > 1e-7) { dynMat[j] = 1; break; } }
  }
  globalThis.__cfScan = false; film.evaluate(from);
  const index = new Map(nodes.map((o, i) => [o, i]));
  return { nodes, index, dyn, mats, dynMat, samples, ms: performance.now() - t0, dynamicNodes: dyn.reduce((a, b) => a + b, 0), dynamicMaterials: dynMat.reduce((a, b) => a + b, 0) };
}

// ---------------------------------------------------------------- 2. merge it
const _invCache = new WeakMap(); const _invA = (a) => { let m = _invCache.get(a); if (!m) { m = a.matrixWorld.clone().invert(); _invCache.set(a, m); } return m; };
const r6 = (x) => (typeof x === 'number' ? Math.round(x * 1e6) / 1e6 : x);
function texKey(t) {
  if (!t) return '-';
  return [t.source ? t.source.uuid : t.uuid, t.repeat.x, t.repeat.y, t.offset.x, t.offset.y, t.rotation, t.center.x, t.center.y, t.wrapS, t.wrapT, t.magFilter, t.minFilter, t.anisotropy, t.colorSpace, t.flipY, t.channel].map(r6).join(',');
}
const TEX = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'bumpMap', 'displacementMap', 'alphaMap', 'lightMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap', 'specularIntensityMap', 'specularColorMap', 'anisotropyMap', 'iridescenceMap', 'iridescenceThicknessMap', 'thicknessMap', 'transmissionMap', 'envMap'];
const NUM = ['roughness', 'metalness', 'emissiveIntensity', 'opacity', 'envMapIntensity', 'clearcoat', 'clearcoatRoughness', 'sheen', 'sheenRoughness', 'anisotropy', 'anisotropyRotation', 'iridescence', 'iridescenceIOR', 'transmission', 'thickness', 'attenuationDistance', 'ior', 'specularIntensity', 'reflectivity', 'aoMapIntensity', 'lightMapIntensity', 'bumpScale', 'displacementScale', 'displacementBias', 'alphaTest', 'side', 'blending', 'flatShading', 'vertexColors', 'transparent', 'depthWrite', 'depthTest', 'toneMapped', 'fog', 'wireframe', 'polygonOffset', 'polygonOffsetFactor', 'polygonOffsetUnits', 'dithering', 'shadowSide', 'colorWrite', 'premultipliedAlpha', 'alphaToCoverage'];
const COL = ['emissive', 'sheenColor', 'specularColor', 'attenuationColor'];
const VEC = ['normalScale', 'clearcoatNormalScale'];
// a material's look, optionally without its base colour (colour can move to the vertices)
function matKey(m, withColor) {
  const k = [m.type];
  if (withColor) k.push(m.color ? m.color.getHexString() + ':' + r6(m.color.r) + ',' + r6(m.color.g) + ',' + r6(m.color.b) : '-');
  for (const p of NUM) k.push(r6(m[p]));
  for (const p of COL) k.push(m[p] && m[p].isColor ? [m[p].r, m[p].g, m[p].b].map(r6).join(',') : '-');
  for (const p of VEC) k.push(m[p] && m[p].isVector2 ? r6(m[p].x) + ',' + r6(m[p].y) : '-');
  for (const p of TEX) k.push(texKey(m[p]));
  if (m.iridescenceThicknessRange) k.push(m.iridescenceThicknessRange.join(','));
  k.push(m.userData.wearSig || '-', r6(m.userData.grimeK ?? 1), m.userData.rectK ? 'rk' : '-', JSON.stringify(m.defines || {}));
  return k.join('|');
}
const knownPatch = (m) => m.onBeforeCompile === DEFAULT_OBC || !!(m.userData.wearSig || m.userData.rectK);
function attrSig(g) { return Object.keys(g.attributes).sort().map((a) => { const at = g.attributes[a]; return `${a}:${at.itemSize}:${at.normalized ? 1 : 0}:${at.array.constructor.name}`; }).join(',') + (g.morphAttributes && Object.keys(g.morphAttributes).length ? '|morph' : ''); }

export function eligible(o) {
  if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.userData.noBatch || o.userData.batch) return false;
  if (Array.isArray(o.material) || !o.material || !o.geometry || !o.geometry.attributes.position) return false;
  if (o.onBeforeRender !== DEFAULT_OBR || o.customDepthMaterial || o.customDistanceMaterial || o.morphTargetInfluences) return false;
  const m = o.material, g = o.geometry;
  if (m.isShaderMaterial || m.isRawShaderMaterial || m.isPointsMaterial || m.isLineBasicMaterial) return false;
  if (m.transparent || m.opacity < 1 || m.blending !== THREE.NormalBlending || (m.transmission ?? 0) > 0 || m.depthWrite === false || m.userData.objectSpace || m.userData.noBatch) return false;
  if (!knownPatch(m)) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity || (g.morphAttributes && Object.keys(g.morphAttributes).length)) return false;
  for (const a of Object.values(g.attributes)) if (a.isInterleavedBufferAttribute || a.isInstancedBufferAttribute) return false;
  return true;
}

export function batchStatic(film, scan, { dedupe = true, fold = false, minGroup = 2, cell = 0, dry = false, log = null } = {}) {
  // cell > 0: also split each batch into cubes of `cell` metres (anchor space), so frustum culling still drops the parts
  // of a big set that are off screen or outside a shadow camera (v14b: one batch per material was slower on the M5)
  const t0 = performance.now(); const scene = film.stage.scene; scene.updateMatrixWorld(true);
  const { index, dyn, mats, dynMat } = scan;
  const isDynMat = (m) => { const j = mats.get(m); return j === undefined || !!dynMat[j]; };
  // anchors
  const items = [];
  scene.traverse((o) => {
    if (!eligible(o)) return; const i = index.get(o); if (i === undefined || dyn[i] || !o.visible) return;
    let p = o.parent, ok = true;
    while (p) { const pi = index.get(p); if (pi === undefined) { ok = false; break; } if (dyn[pi] || p === scene) break; if (!p.visible) { ok = false; break; } p = p.parent; }
    if (!ok || !p) return; items.push({ o, anchor: p });
  });
  // shared looks: identical materials collapse onto one; materials that differ only in colour fold into a tinted one
  const rep = new Map(), tinted = new Map(); let shared = 0, folded = 0;
  for (const it of items) {
    const m = it.o.material; it.mat = m; it.tint = null;
    if (isDynMat(m)) continue;
    if (dedupe) { const k = matKey(m, true); if (!rep.has(k)) rep.set(k, m); else if (rep.get(k) !== m) shared++; it.mat = rep.get(k); }
    if (fold && m.color && !m.vertexColors) { const k = matKey(m, false); it.foldKey = k; }
  }
  if (fold) { // fold only where it saves draws: a fold key that spans more than one exact material under one anchor
    const span = new Map(); for (const it of items) if (it.foldKey) { const k = it.anchor.id + '#' + it.foldKey; if (!span.has(k)) span.set(k, new Set()); span.get(k).add(it.mat); }
    for (const it of items) { if (!it.foldKey) continue; const k = it.anchor.id + '#' + it.foldKey; if (span.get(k).size < 2) continue;
      if (!tinted.has(it.foldKey)) { const src = it.mat; const fm = src.clone(); fm.color.setRGB(1, 1, 1); fm.vertexColors = true; fm.onBeforeCompile = src.onBeforeCompile; fm.customProgramCacheKey = src.customProgramCacheKey; fm.userData = { ...src.userData, tinted: true }; fm.name = (src.name || src.type) + ' (tint)'; tinted.set(it.foldKey, fm); }
      it.tint = it.mat.color.clone(); it.mat = tinted.get(it.foldKey); folded++; }
  }
  // groups
  const groups = new Map();
  for (const it of items) {
    const o = it.o; const g = o.geometry;
    let cellKey = '';
    if (cell > 0) { if (!g.boundingSphere) g.computeBoundingSphere(); const c = g.boundingSphere.center.clone().applyMatrix4(o.matrixWorld).applyMatrix4(_invA(it.anchor));
      cellKey = [Math.floor(c.x / cell), Math.floor(c.y / cell), Math.floor(c.z / cell)].join(','); }
    const key = [it.anchor.id, it.mat.uuid, o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0, o.renderOrder, o.frustumCulled ? 1 : 0, o.layers.mask, attrSig(g) + (it.tint ? '+tint' : ''), cellKey].join('|');
    if (!groups.has(key)) groups.set(key, []); groups.get(key).push(it);
  }
  const inv = new THREE.Matrix4(), rel = new THREE.Matrix4(); let batches = 0, merged = 0, tris = 0;
  for (const list of groups.values()) {
    if (list.length < minGroup) continue; // a lone mesh gains nothing
    if (dry) { batches++; merged += list.length; continue; }
    const anchor = list[0].anchor; inv.copy(anchor.matrixWorld).invert(); const geos = [];
    for (const it of list) {
      const g = it.o.geometry.clone(); rel.multiplyMatrices(inv, it.o.matrixWorld); g.applyMatrix4(rel);
      if (!g.index) { const c = g.attributes.position.count; const idx = new (c > 65535 ? Uint32Array : Uint16Array)(c); for (let q = 0; q < c; q++) idx[q] = q; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
      if (rel.determinant() < 0) { const a = g.index.array; for (let q = 0; q + 2 < a.length; q += 3) { const s = a[q + 1]; a[q + 1] = a[q + 2]; a[q + 2] = s; } }
      if (it.tint) { const c = g.attributes.position.count, arr = new Float32Array(c * 3); for (let q = 0; q < c; q++) { arr[q * 3] = it.tint.r; arr[q * 3 + 1] = it.tint.g; arr[q * 3 + 2] = it.tint.b; } g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); }
      for (const k of Object.keys(g.attributes)) if (!list[0].o.geometry.attributes[k] && !(k === 'color' && it.tint)) g.deleteAttribute(k);
      g.groups = []; geos.push(g);
    }
    const mg = mergeGeometries(geos, false); geos.forEach((g) => g.dispose()); if (!mg) { log && log('merge failed for', list.length, 'meshes'); continue; }
    mg.computeBoundingSphere(); mg.computeBoundingBox();
    const o0 = list[0].o; const b = new THREE.Mesh(mg, list[0].mat);
    b.castShadow = o0.castShadow; b.receiveShadow = o0.receiveShadow; b.renderOrder = o0.renderOrder; b.frustumCulled = o0.frustumCulled; b.layers.mask = o0.layers.mask;
    b.name = `batch:${list.length}:${list[0].mat.name || list[0].mat.type}`; b.userData.batch = { count: list.length };
    anchor.add(b); b.updateMatrixWorld(true);
    for (const it of list) { it.o.layers.disableAll(); it.o.userData.batchedOrig = true; }
    batches++; merged += list.length; tris += (mg.index ? mg.index.count : mg.attributes.position.count) / 3;
  }
  const stats = { candidates: items.length, merged, batches, sharedMaterials: shared, foldedMeshes: folded, tintedMaterials: tinted.size, triangles: Math.round(tris), ms: Math.round(performance.now() - t0) };
  log && log('batch', JSON.stringify(stats));
  return stats;
}

// one call: scan the timeline, merge, report
export function freezeFilm(film, opts = {}) {
  const scan = scanStatic(film, opts);
  const stats = batchStatic(film, scan, opts);
  stats.scanMs = Math.round(scan.ms); stats.samples = scan.samples; stats.dynamicNodes = scan.dynamicNodes; stats.nodes = scan.nodes.length; stats.dynamicMaterials = scan.dynamicMaterials;
  film.batchStats = stats; return stats;
}
