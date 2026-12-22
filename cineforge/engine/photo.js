// CineForge — photographic surface library. Scanned CC0 PBR sets (diffuse / roughness / OpenGL normal) are loaded once,
// before the sets are built, so material code can ask for them synchronously. In Nick's ASHEN tests photographic surface
// art carried 32-45% of the pixels that read as "real"; procedural maps stay as the fallback when a set is missing.
import * as THREE from 'three';

const LIB = {};
const loader = new THREE.TextureLoader();
const load = (url, srgb) => loader.loadAsync(url).then((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t; }).catch(() => null);

// register sets: { name: baseUrl } where baseUrl + '_diff.jpg' / '_rough.jpg' / '_nor.jpg' exist
export async function loadPhotoSets(sets) {
  await Promise.all(Object.entries(sets).map(async ([name, base]) => {
    const [map, rough, normal] = await Promise.all([load(base + '_diff.jpg', true), load(base + '_rough.jpg', false), load(base + '_nor.jpg', false)]);
    if (map || rough || normal) LIB[name] = { map, rough, normal };
  }));
  return LIB;
}
export const hasPhoto = (name) => !!LIB[name];
// cloned maps with their own repeat/rotation; null entries when the set is missing
export function photo(name, rx = 1, ry = rx, rot = 0) {
  const s = LIB[name]; if (!s) return { map: null, rough: null, normal: null };
  const c = (t) => { if (!t) return null; const k = t.clone(); k.repeat.set(rx, ry); k.rotation = rot; k.needsUpdate = true; return k; };
  return { map: c(s.map), rough: c(s.rough), normal: c(s.normal) };
}
// dress an existing material with a photo set (keeps its colour as a multiplier unless keepMap)
export function dress(m, name, { repeat = [1, 1], useMap = true, normalScale = 1, roughMul = 1 } = {}) {
  const p = photo(name, repeat[0], repeat[1]); if (!p.normal && !p.map) return m;
  if (useMap && p.map) m.map = p.map;
  if (p.rough) { m.roughnessMap = p.rough; m.roughness = roughMul; }
  if (p.normal) { m.normalMap = p.normal; m.normalScale = new THREE.Vector2(normalScale, normalScale); }
  m.needsUpdate = true; return m;
}
