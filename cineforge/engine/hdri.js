// CineForge — captured light. Loads equirectangular HDR images and composites them into environment scenes,
// so reflections carry the irregular, low-frequency structure of a real place under the sharp procedural softboxes.
import * as THREE from 'three';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const cache = {};
export async function loadHDRI(url) {
  const L = /\.hdr(\?|$)/i.test(url) ? new RGBELoader() : new EXRLoader();
  if (!cache[url]) cache[url] = L.setDataType(THREE.HalfFloatType).loadAsync(url).then((t) => { t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace; return t; });
  return cache[url];
}
// a large inverted sphere showing the HDRI (scaled), for use inside an env scene that is baked with Stage.envFromScene
export function hdriDome(texture, { intensity = 0.35, rotY = 0, radius = 60, tint = [1, 1, 1], y = 0 } = {}) {
  const m = new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide, color: new THREE.Color(tint[0] * intensity, tint[1] * intensity, tint[2] * intensity), depthWrite: false, toneMapped: false });
  const tx = texture.clone(); tx.mapping = THREE.UVMapping; tx.needsUpdate = true; m.map = tx;
  const d = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 32), m); d.rotation.y = rotY; d.position.y = y; d.renderOrder = -10; return d;
}
// soft-edged rectangle (feathered) for softboxes and light walls; value = radiance multiplier
export function softbox(w, h, value, { feather = 0.2, gradient = null, color = [1, 1, 1] } = {}) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d'); const img = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const u = (x + 0.5) / 128, v = (y + 0.5) / 128; const e = Math.min(u, 1 - u, v, 1 - v);
    let k = Math.min(1, e / (feather * 0.5)); k = k * k * (3 - 2 * k);
    if (gradient === 'vertical') k *= 0.25 + 0.75 * (1 - v); // bright at the top edge, falling towards the floor
    const i = (y * 128 + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(255 * k); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(color[0] * value, color[1] * value, color[2] * value), side: THREE.DoubleSide, toneMapped: false }));
}
