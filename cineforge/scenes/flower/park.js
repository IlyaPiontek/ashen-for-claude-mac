// FLOWER SEASON — the park: a winding gravel path through a meadow, white picket fences, round trees with perch branches,
// grass and wildflowers that move in the wind (a travelling gust wave in the vertex shader), rolling hills, and a
// mountain range on the horizon in aerial perspective. Everything painted for the watercolour pass: few values, soft masses.
// World: y up, the path runs along +x (z ~ 0), mountains to the north (-z), the sun in the south-west (behind the camera
// for the classic front-lit views across the path).
import * as THREE from 'three';
import { rng, noise3, fbm2, smoothstep, clamp, lerp, TAU } from '../../engine/math.js';
import { paint } from '../../engine/watercolor.js';
import { mergeGeometries } from '../../engine/geometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export const SUN_DIR = new THREE.Vector3(-0.42, 0.62, 0.66).normalize();
const PATH_PTS = [[-64, -7.0], [-50, -6.0], [-40, -4.9], [-30, -4.0], [-22, -3.2], [-14, -1.8], [-6, -0.5], [2, 0.2], [10, 0.6], [18, 0.2], [26, -0.6], [34, -0.4], [42, 0.8], [50, 2.0]];
export const path = new THREE.CatmullRomCurve3(PATH_PTS.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
// z of the path centre at x (the path is monotone in x): bisection on the curve parameter
const _pz = []; for (let i = 0; i <= 2000; i++) { const p = path.getPointAt(i / 2000); _pz.push([p.x, p.z]); }
export function pathZ(x) { if (x <= _pz[0][0]) return _pz[0][1]; if (x >= _pz[2000][0]) return _pz[2000][1]; let lo = 0, hi = 2000; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (_pz[m][0] < x) lo = m; else hi = m; }
  const a = _pz[lo], b = _pz[hi]; return lerp(a[1], b[1], (x - a[0]) / Math.max(1e-6, b[0] - a[0])); }
export const PATH_W = 0.85; // half-width of the gravel
// playground pad (sand), blanket knoll
export const PLAY = { x0: 9, x1: 33, zN: -7, zS: 6 };
// v18: the forest she comes out of, west of x = -25: density 0 at the edge, 1 deep inside
export const FOREST_X = -25.0;
export const forestK = (x, z) => smoothstep(FOREST_X + 1.5, FOREST_X - 6, x + 1.2 * noise3(z * 0.15, 4.1, 0.3)) * (1 - smoothstep(26, 34, Math.abs(z + 2)));

// ground height: flat park, a soft knoll for the picnic, rolling hills rising beyond ~70 m
export function groundH(x, z) {
  const r = Math.hypot((x - 8) * (x < 8 ? 0.5 : 1), z + 4); /* v19: hills start beyond the forest in the west (the path ran up an open hillside) */
  let h = 0.18 * fbm2(x * 0.05, z * 0.05, 3) + 0.05 * fbm2(x * 0.3, z * 0.3, 2);
  h += 0.45 * Math.exp(-((x - 45) ** 2 + (z - 4.2) ** 2) / 50);                                  // the picnic knoll beside the path
  h += smoothstep(55, 220, r) * (6 + 18 * (0.5 + 0.5 * fbm2(x * 0.006 + 3, z * 0.006, 4)));       // hills
  h -= 0.25 * Math.exp(-((z - pathZ(clamp(x, -63, 50))) ** 2) / 1.5) * (x > -63 && x < 50 ? 1 : 0); // the path sits a touch low (v18: on into the forest)
  return h;
}

// shared wind shader injection (grass, flowers): world-space sway with travelling waves, after instancing
export function windMaterial(base, { stiff = 1, heightRef = 0.3 } = {}) {
  const U = { uTime: { value: 0 }, uWind: { value: 0.25 }, uGust: { value: 0 }, uWindDir: { value: new THREE.Vector2(0.9, 0.42).normalize() }, uNear: { value: new THREE.Vector2(0.45, 1.0) } };
  base.userData.wind = U; base.userData.objectSpace = true;
  base.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'uniform float uTime, uWind, uGust; uniform vec2 uWindDir, uNear; attribute vec2 aBlade;\n' + sh.vertexShader.replace('#include <project_vertex>', THREE.ShaderChunk.project_vertex) /* v19f (FAILURE_MODES 220): onBeforeCompile sees '#include <project_vertex>', not its text: the replace below had never matched (no sway, no near-lens clearing since v18) */.replace('mvPosition = modelViewMatrix * mvPosition;', `
      vec4 wpos = modelMatrix * mvPosition;
      #ifdef USE_INSTANCING
        vec4 ip = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      #else
        vec4 ip = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      #endif
      float hh = clamp((wpos.y - ip.y) / ${heightRef.toFixed(3)}, 0.0, 1.6);
      // v18: every blade has its own phase, stiffness and direction (aBlade.x: a seed per blade; 0 for meshes without it)
      float bp = aBlade.x * 6.2831; float bk = 0.75 + 0.5 * fract(aBlade.x * 7.13);
      float ph = dot(ip.xz, uWindDir) * 0.45 - uTime * 1.9 + sin(ip.x * 1.7 + ip.z * 2.3) * 1.2 + bp * 0.55;
      float wave = 0.5 + 0.5 * sin(ph); float flick = sin(uTime * (6.3 + 2.5 * fract(aBlade.x * 3.7)) + ip.x * 13.1 + ip.z * 7.7 + bp * 3.0) * 0.18;
      float sway = bk * (uWind * (0.35 + 0.65 * wave) + uGust * (0.6 + 0.4 * sin(ph * 1.6 + uTime * 4.0)) + flick * (uWind + uGust)) / ${stiff.toFixed(2)};
      vec2 dirB = normalize(uWindDir + 0.35 * vec2(cos(bp), sin(bp)));
      vec2 off = dirB * sway * hh * hh * 0.22 + vec2(-dirB.y, dirB.x) * sin(uTime * 8.7 + bp * 5.0) * 0.012 * hh * hh * (0.4 + uWind + uGust);
      wpos.xz += off; wpos.y -= dot(off, off) * 1.8 * hh;
      { float dc = distance(ip.xyz, cameraPosition); float nk = smoothstep(uNear.x, uNear.y, dc); /* v19d: per shot (tracking dollies over the verge clear a wider ring) */ wpos.xyz = ip.xyz + (wpos.xyz - ip.xyz) * nk; } // v19b pass 3: tufts within ~1 m of the lens shrink to the ground (translucent blades ghosted through the tracking skip)
      mvPosition = viewMatrix * wpos;`);
  };
  base.customProgramCacheKey = () => 'wind2' + stiff + heightRef;
  base.userData.windCheck = 'nk = smoothstep(uNear.x'; /* tools: the compiled vertex shader must contain this */
  return base;
}

function vcolor(g, fn) { const P = g.attributes.position; const c = new Float32Array(P.count * 3); const col = new THREE.Color();
  for (let i = 0; i < P.count; i++) { col.setRGB(1, 1, 1); const ret = fn(P.getX(i), P.getY(i), P.getZ(i), col, i); if (ret && ret.isColor) col.copy(ret); c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; }
const C = (hex) => new THREE.Color(hex);

// ---------------------------------------------------------------- ground
function buildGround() {
  const xs = [], zs = [];
  for (let x = -900; x < -70; x += 30) xs.push(x); for (let x = -70; x < -40; x += 0.5) xs.push(x); for (let x = -40; x < 56; x += 0.22) xs.push(+x.toFixed(3)); for (let x = 56; x <= 900; x += 30) xs.push(x);
  for (let z = -900; z < -18; z += 30) zs.push(z); for (let z = -18; z < 16; z += 0.22) zs.push(+z.toFixed(3)); for (let z = 16; z <= 900; z += 30) zs.push(z);
  const nx = xs.length, nz = zs.length; const pos = new Float32Array(nx * nz * 3); const col = new Float32Array(nx * nz * 3); const c = new THREE.Color();
  const grassA = C(0xa0bd7c), grassB = C(0x86a96b), grassC = C(0xbccf94), gravel = C(0xe6d8b6), gravelD = C(0xcfbe9a), sand = C(0xeee2c2), hillA = C(0xa3ba8a), hillB = C(0x8ba67f);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = xs[i], z = zs[j], k = j * nx + i; const y = groundH(x, z); pos.set([x, y, z], k * 3);
    const m = fbm2(x * 0.12, z * 0.12, 3); const m2 = fbm2(x * 0.6 + 9, z * 0.6, 2);
    c.copy(grassA).lerp(grassB, smoothstep(-0.25, 0.3, m)).lerp(grassC, smoothstep(0.15, 0.5, m2) * 0.5);
    const far = smoothstep(60, 260, Math.hypot(x - 8, z + 4)); if (far > 0) c.lerp(hillA.clone().lerp(hillB, smoothstep(-0.2, 0.3, fbm2(x * 0.01, z * 0.01, 3))), far);
    // playground sand pad (rounded rectangle)
    const px = Math.max(PLAY.x0 - x, 0, x - PLAY.x1), pz = Math.max(PLAY.zN - z, 0, z - PLAY.zS); const pd = Math.hypot(px, pz) - 0.0; const inPlay = 1 - smoothstep(0.0, 0.9, pd + 0.4 * noise3(x * 0.8, z * 0.8, 3));
    if (x > PLAY.x0 - 2 && x < PLAY.x1 + 2) c.lerp(sand.clone().lerp(gravelD, 0.15 + 0.2 * m2), inPlay * 0.92);
    // the path: gravel with speckle, soft ragged edges with grass creeping in
    const fo = forestK(x, z); if (fo > 0) c.lerp(C(0x4c5c36).lerp(C(0x6a5a3e), 0.35 + 0.3 * m2), fo * 0.9); /* v19: a shaded forest floor */ // the forest floor: darker, leaf litter
    if (x > -64 && x < 51) { const d = Math.abs(z - pathZ(x)); const edge = PATH_W + 0.12 * noise3(x * 1.3, 0, z * 1.3) + 0.06 * noise3(x * 5, 1, z * 5);
      const g = 1 - smoothstep(edge - 0.12, edge + 0.1, d); const sp = noise3(x * 9.1, 2, z * 9.1); c.lerp(gravel.clone().lerp(gravelD, smoothstep(0.1, 0.5, sp) * 0.6 + 0.25 * smoothstep(0.3, 0.9, d / PATH_W)), g); }
    col.set([c.r, c.g, c.b], k * 3); }
  const idx = []; for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, cc = a + nx, d = cc + 1; idx.push(a, cc, b, b, cc, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, paint(0xffffff, { vertexColors: true })); m.receiveShadow = true; m.castShadow = false; m.name = 'ground'; return m;
}

// ---------------------------------------------------------------- grass tufts and wildflowers
function tuftGeometry(r) {
  const parts = []; const n = 5;
  for (let k = 0; k < n; k++) { const h = 0.07 + 0.09 * r(), w = 0.018 + 0.012 * r(), a = r() * TAU, lean = 0.3 + 0.4 * r(); const ox = (r() - 0.5) * 0.07, oz = (r() - 0.5) * 0.07;
    const pos = [], idx = []; const seg = 4;
    for (let s = 0; s <= seg; s++) { const u = s / seg; const ww = w * (1 - u * 0.92); const y = h * u; const bend = lean * h * u * u;
      for (const side of [-1, 1]) pos.push(ox + Math.cos(a) * (side * ww) + Math.sin(a) * bend, y, oz - Math.sin(a) * (side * ww) + Math.cos(a) * bend); }
    for (let s = 0; s < seg; s++) { const b = s * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    // normals point up-ish so the tuft shades like a soft mass, not like flickering cards
    const N = g.attributes.normal; for (let i = 0; i < N.count; i++) { const v = new THREE.Vector3(N.getX(i), N.getY(i), N.getZ(i)).lerp(new THREE.Vector3(0, 1, 0), 0.7).normalize(); N.setXYZ(i, v.x, v.y, v.z); }
    vcolor(g, (x, y) => C(0x86a86a).lerp(C(0xa7c486), smoothstep(0.0, 0.6, y / h)).lerp(C(0xc8d9a2), smoothstep(0.65, 1, y / h) * 0.5));
    const sb = r(); g.setAttribute('aBlade', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count * 2).fill(0).map((_, i) => (i % 2 ? h : sb)), 2)); parts.push(g); }
  return mergeGeometries(parts);
}
function flowerGeometry(kind) {
  const parts = []; const stemH = { daisy: 0.26, butter: 0.22, poppy: 0.34, corn: 0.3, clover: 0.12, lav: 0.28 }[kind];
  const stem = new THREE.CylinderGeometry(0.0022, 0.003, stemH, 4).translate(0, stemH / 2, 0); vcolor(stem, () => C(0x5c8a3a)); parts.push(stem);
  const head = new THREE.Group(); const add = (g, col) => { vcolor(g, () => C(col)); g.translate(0, stemH, 0); parts.push(g); };
  if (kind === 'daisy') { for (let k = 0; k < 10; k++) { const p = new THREE.SphereGeometry(1, 6, 4).scale(0.013, 0.003, 0.005).translate(0.014, 0, 0).rotateY(k / 10 * TAU); add(p, 0xfbfaf2); } add(new THREE.SphereGeometry(0.008, 8, 6).scale(1, 0.6, 1), 0xf2c032); }
  else if (kind === 'butter') { for (let k = 0; k < 5; k++) { const p = new THREE.SphereGeometry(1, 6, 4).scale(0.01, 0.004, 0.008).translate(0.009, 0.002, 0).rotateY(k / 5 * TAU); add(p, 0xf6d132); } }
  else if (kind === 'poppy') { for (let k = 0; k < 4; k++) { const p = new THREE.SphereGeometry(1, 8, 6).scale(0.022, 0.012, 0.018).translate(0.014, 0.008, 0).rotateZ(0.5).rotateY(k / 4 * TAU); add(p, 0xe2402c); } add(new THREE.SphereGeometry(0.006, 6, 4), 0x2a1a22); }
  else if (kind === 'corn') { for (let k = 0; k < 8; k++) { const p = new THREE.ConeGeometry(0.005, 0.016, 4).rotateZ(-1.2).translate(0.01, 0.004, 0).rotateY(k / 8 * TAU); add(p, 0x5a7fd8); } }
  else if (kind === 'clover') { add(new THREE.SphereGeometry(0.012, 8, 6).scale(1, 1.1, 1), 0xd99ac8); }
  else if (kind === 'lav') { for (let k = 0; k < 7; k++) add(new THREE.SphereGeometry(0.006, 6, 4).translate(0, -0.05 + k * 0.012, 0), 0x9b82d0); }
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { g.deleteAttribute('uv'); return g; }));
}

function scatter(r, n, accept, { x0 = -32, x1 = 52, z0 = -16, z1 = 15 } = {}) { const out = []; let tries = 0;
  while (out.length < n && tries < n * 30) { tries++; const x = x0 + (x1 - x0) * r(), z = z0 + (z1 - z0) * r(); const w = accept(x, z); if (w > 0 && r() < w) out.push([x, z]); } return out; }

function offPath(x, z, m = 0.3) { if (x < -31 || x > 51) return 1; return smoothstep(PATH_W + m, PATH_W + m + 0.5, Math.abs(z - pathZ(x))); }
function offPlay(x, z) { const px = Math.max(PLAY.x0 - x, 0, x - PLAY.x1), pz = Math.max(PLAY.zN - z, 0, z - PLAY.zS); return smoothstep(0.2, 1.2, Math.hypot(px, pz)); }

function buildGrass(r, keepOut) {
  const geos = [0, 1, 2].map(() => tuftGeometry(r)); const mat = windMaterial(paint(0xffffff, { vertexColors: true, side: THREE.DoubleSide }), { stiff: 1, heightRef: 0.3 });
  const group = new THREE.Group(); group.name = 'grass';
  const pts = scatter(r, 34000, (x, z) => offPath(x, z, 0.05) * offPlay(x, z) * keepOut(x, z) * (Math.abs(z) < 15 ? 1 : 0.3));
  const per = [[], [], []]; pts.forEach((p, i) => per[i % 3].push(p));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(); const col = new THREE.Color();
  per.forEach((P, gi) => { const im = new THREE.InstancedMesh(geos[gi], mat, P.length); im.castShadow = false; im.receiveShadow = true; im.frustumCulled = false; im.userData.noBatch = true;
    P.forEach(([x, z], i) => { const k = 0.8 + 0.6 * r() + 0.4 * smoothstep(0.5, 3, Math.abs(z - pathZ(clamp(x, -30, 50)))); q.setFromAxisAngle(v.set(0, 1, 0), r() * TAU); s.set(1, k, 1); m4.compose(v.set(x, groundH(x, z) - 0.01, z), q, s); im.setMatrixAt(i, m4);
      const t = fbm2(x * 0.15, z * 0.15, 2); const kind = r(); if (kind < 0.33) col.setRGB(1.04 + 0.1 * t, 1.0, 0.82); else if (kind < 0.66) col.setRGB(0.92, 1.0, 0.95 + 0.08 * t); else col.setRGB(0.86, 0.97, 1.08); col.multiplyScalar(0.94 + 0.12 * r()); im.setColorAt(i, col); });
    group.add(im); });
  return { group, mat };
}
function buildFlowers(r, keepOut) {
  const kinds = [['daisy', 0.3], ['butter', 0.22], ['poppy', 0.14], ['corn', 0.14], ['clover', 0.1], ['lav', 0.1]];
  const mat = windMaterial(paint(0xffffff, { vertexColors: true }), { stiff: 0.8, heightRef: 0.32 }); const group = new THREE.Group(); group.name = 'flowers';
  // patches: flowers gather in drifts along the path edges and in a few meadow pools
  const patch = (x, z) => { const n = fbm2(x * 0.18 + 4, z * 0.18 - 2, 3); const edge = Math.exp(-((Math.abs(z - pathZ(clamp(x, -30, 50))) - 1.6) ** 2) / 1.2); return clamp(smoothstep(0.0, 0.35, n) * 0.8 + edge * 0.6 * smoothstep(-0.2, 0.2, n)); };
  const pts = scatter(r, 7000, (x, z) => offPath(x, z, 0.2) * offPlay(x, z) * keepOut(x, z) * patch(x, z) * (Math.abs(z) < 14 ? 1 : 0.2));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
  const buckets = kinds.map(() => []); pts.forEach(([x, z]) => { const n = noise3(x * 0.25, z * 0.25, 7) * 0.5 + 0.5; let u = (n * 0.6 + r() * 0.4) % 1, k = 0; let acc = 0; for (; k < kinds.length - 1; k++) { acc += kinds[k][1]; if (u < acc) break; } buckets[k].push([x, z]); });
  kinds.forEach(([kind], ki) => { const P = buckets[ki]; if (!P.length) return; const im = new THREE.InstancedMesh(flowerGeometry(kind), mat, P.length); im.castShadow = false; im.receiveShadow = true; im.frustumCulled = false; im.userData.noBatch = true;
    P.forEach(([x, z], i) => { q.setFromEuler(new THREE.Euler((r() - 0.5) * 0.25, r() * TAU, (r() - 0.5) * 0.25)); const k = 0.75 + 0.5 * r(); s.set(k, k * (0.85 + 0.3 * r()), k); m4.compose(v.set(x, groundH(x, z) - 0.01, z), q, s); im.setMatrixAt(i, m4); });
    group.add(im); });
  return { group, mat };
}

// ---------------------------------------------------------------- picket fences
export function buildFence(segments, r) {
  const white = paint(0xf7f4ec); const parts = [];
  const picket = () => { const g = new THREE.BoxGeometry(0.075, 0.62, 0.022); g.translate(0, 0.31, 0); const tip = new THREE.ConeGeometry(0.053, 0.08, 4).rotateY(Math.PI / 4).scale(1, 1, 0.42).translate(0, 0.66, 0); return mergeGeometries([g.toNonIndexed(), tip.toNonIndexed()]); };
  const pg = picket(); const rails = []; const posts = []; const pickets = []; const ends = [];
  for (const seg of segments) { const { x0, x1, side, off = 1.45 } = seg; const n = Math.floor((x1 - x0) / 0.15);
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n; const z = pathZ(x) + side * off; const x2 = x + 0.02; const ang = -Math.atan2(pathZ(x2) - pathZ(x), 0.02); const y = groundH(x, z);
      pickets.push({ x, y: y - 0.03 + (r() - 0.5) * 0.01, z, ang, lean: (r() - 0.5) * 0.03 }); if (i % 13 === 0 || i === n) posts.push({ x, y, z, ang }); /* v18b: the rail runs on to the last picket */ }
    for (const [ex, dir] of [[x0, -1], [x1, 1]]) if (ex > -40) ends.push({ x: ex, side, dir, z: pathZ(ex) + side * off });
    // rails follow the ground between posts (two bars on the inside face)
    for (let i = 0; i < posts.length - 1; i++) { const a = posts[i], b = posts[i + 1]; if (Math.abs(a.x - b.x) > 3) continue; for (const h of [0.18, 0.48]) {
      const len = Math.hypot(b.x - a.x, b.z - a.z); const g = new THREE.BoxGeometry(len, 0.06, 0.03); g.rotateY(-Math.atan2(b.z - a.z, b.x - a.x)); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2 + h, (a.z + b.z) / 2 - side * 0.03); rails.push(g.toNonIndexed()); } }
    posts.length = 0; }
  const im = new THREE.InstancedMesh(pg, white, pickets.length); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  pickets.forEach((p, i) => { q.setFromEuler(e.set(p.lean, p.ang, 0)); m4.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(1, 1, 1)); im.setMatrixAt(i, m4); }); im.castShadow = true; im.receiveShadow = true;
  // v18b: every run ends on a square post with a ball cap; where a run stops in the open meadow a shrub takes it (FAILURE_MODES 167)
  const shrubs = []; for (const e of ends) { const y = groundH(e.x, e.z); const pg2 = new THREE.BoxGeometry(0.09, 0.82, 0.09); pg2.translate(e.x, y + 0.38, e.z); rails.push(pg2.toNonIndexed());
    const cap = new THREE.SphereGeometry(0.055, 12, 8); cap.translate(e.x, y + 0.84, e.z); rails.push(cap.toNonIndexed());
    if (!ends.some((o) => o !== e && o.side === e.side && Math.abs(o.x - e.x) < 4.2)) for (let k = 0; k < 4; k++) { const rr = 0.32 + 0.16 * r(); let g = new THREE.IcosahedronGeometry(rr, 3); const P = g.attributes.position; const sd = r() * 40;
      for (let i = 0; i < P.count; i++) { const d = 1 + 0.25 * noise3(P.getX(i) * 6 + sd, P.getY(i) * 6, P.getZ(i) * 6); P.setXYZ(i, P.getX(i) * d, P.getY(i) * d * 0.85, P.getZ(i) * d); }
      const bx = e.x + e.dir * (0.35 + 0.4 * k * 0.5 + 0.15 * r()), bz = e.z + (r() - 0.5) * 0.5 + e.side * 0.1 * k; g.translate(bx, groundH(bx, bz) + rr * 0.6, bz); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g, 1e-5); g.computeVertexNormals(); /* v19b (M4): smooth shrubs */ const P2 = g.attributes.position;
      const col = new Float32Array(P2.count * 3); const cc = new THREE.Color(0x6f9a52).lerp(new THREE.Color(0x9cbf72), r() * 0.6); for (let i = 0; i < P2.count; i++) { const sh = 0.8 + 0.25 * (P2.getY(i) - (groundH(bx, bz))) / (rr * 2); col.set([cc.r * sh, cc.g * sh, cc.b * sh], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(col, 3)); shrubs.push(g); } }
  const railM = new THREE.Mesh(mergeGeometries(rails), white); railM.castShadow = true; railM.receiveShadow = true;
  const g = new THREE.Group(); g.name = 'fence'; g.add(im, railM); if (shrubs.length) { const sm = new THREE.Mesh(mergeGeometries(shrubs), paint(0xffffff, { vertexColors: true })); sm.castShadow = true; sm.receiveShadow = true; g.add(sm); } return { group: g, railTop: (x, side, off = 1.45) => new THREE.Vector3(x, groundH(x, pathZ(x) + side * off) + 0.51, pathZ(x) + side * off - side * 0.03) };
}

// ---------------------------------------------------------------- leaves (v18)
// one leaf: a cupped, pointed oval from the stem (origin) along +y, normal +z; it flutters about its stem in the shader
const LEAF_GEO = (() => { const pos = [], col = [], nor = [], idx = []; const n = 7;
  for (let k = 0; k <= n; k++) { const y = k / n; const w = 0.42 * Math.pow(Math.sin(Math.PI * Math.min(0.999, y * 0.94 + 0.03)), 0.8) * (1 - 0.25 * y); const cup = -0.09 * (w / 0.42) ** 2;
    for (const sx of [-1, 0, 1]) { pos.push(sx * w, y, sx ? cup : 0); const c = (0.82 + 0.22 * y) * (sx ? 1 : 1.06); col.push(c, c, c); nor.push(-sx * 0.25, 0, 1); } }
  for (let k = 0; k < n; k++) { const a = k * 3; idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); return g; })();
export const LEAF_U = { uTime: { value: 0 }, uWind: { value: 0.3 }, uGust: { value: 0 } };
const LEAF_MAT = (() => { const m = paint(0xffffff, { vertexColors: true, side: THREE.DoubleSide }); m.userData.noBatch = true;
  m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, LEAF_U); sh.vertexShader = 'uniform float uTime, uWind, uGust;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      float lh = fract(sin(dot(instanceMatrix[3].xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      #else
      float lh = 0.5;
      #endif
      float amp = 0.2 + 0.5 * uWind + 1.1 * uGust;
      float ang = amp * (0.6 * sin(uTime * (3.0 + 2.6 * lh) + lh * 6.2831) + 0.4 * sin(uTime * (7.3 + 3.1 * lh) + lh * 17.0));
      float cs = cos(ang), sn = sin(ang); transformed.yz = vec2(cs * transformed.y - sn * transformed.z, sn * transformed.y + cs * transformed.z);
      float tw = 0.55 * ang; float c2 = cos(tw), s2 = sin(tw); transformed.xz = vec2(c2 * transformed.x - s2 * transformed.z, s2 * transformed.x + c2 * transformed.z);`); };
  m.customProgramCacheKey = () => 'leafwind'; return m; })();

// ---------------------------------------------------------------- trees
// A round picture-book tree: a gently curved trunk, a few limbs, a canopy of overlapping blobs, two bare perch twigs where
// birds can land (returned as world points). The canopy group sways with the wind (rotation about the trunk base).
export function buildTree(r, { x, z, h = 4.2, R = 1.7, tint = 0, perches = 2, perchAng = null, perchY = null, leafCount = null, twigs = 9, shade = 1, under = false, clearRay = null, perchReach = null, blobDetail = 5 } = {}) {
  const bark = paint(0x8a6a4e, { vertexColors: false }); const leaf = paint(0xffffff, { vertexColors: true });
  const root = new THREE.Group(); root.position.set(x, groundH(x, z) - 0.05, z); root.name = 'tree';
  const trunkPts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3((r() - 0.5) * 0.2, h * 0.35, (r() - 0.5) * 0.2), new THREE.Vector3((r() - 0.5) * 0.35, h * 0.7, (r() - 0.5) * 0.35), new THREE.Vector3((r() - 0.5) * 0.3, h * 0.9, (r() - 0.5) * 0.3)];
  const tc = new THREE.CatmullRomCurve3(trunkPts); const parts = [];
  const tubeR = (c, r0, r1, seg = 24) => { const g = new THREE.TubeGeometry(c, seg, 1, 10, false); const P = g.attributes.position; const N = g.attributes.normal; const pts = c.getSpacedPoints(seg);
    for (let i = 0; i <= seg; i++) for (let j = 0; j <= 10; j++) { const k = i * 11 + j; const rr = lerp(r0, r1, i / seg); P.setXYZ(k, pts[i].x + N.getX(k) * rr, pts[i].y + N.getY(k) * rr, pts[i].z + N.getZ(k) * rr); } g.computeVertexNormals(); return g; };
  parts.push(tubeR(tc, 0.17 * h / 4, 0.07 * h / 4)); { const flare = new THREE.CylinderGeometry(0.12 * h / 4, 0.26 * h / 4, 0.35, 12).translate(0, 0.15, 0); parts.push(flare.toNonIndexed ? flare : flare); }
  const canopy = new THREE.Group(); canopy.position.set(0, 0, 0); root.add(canopy); const perchPts = [];
  const limbs = 4 + Math.floor(r() * 3); const blobs = [];
  for (let k = 0; k < limbs; k++) { const a = k / limbs * TAU + r() * 0.6; const y0 = h * (0.5 + 0.25 * r()); const len = R * (0.6 + 0.3 * r());
    const p0 = tc.getPoint(y0 / h); const p1 = p0.clone().add(new THREE.Vector3(Math.cos(a) * len, len * (0.45 + 0.3 * r()), Math.sin(a) * len));
    parts.push(tubeR(new THREE.CatmullRomCurve3([p0, p0.clone().lerp(p1, 0.5).add(new THREE.Vector3(0, 0.15, 0)), p1]), 0.07 * h / 4, 0.025, 10)); blobs.push(p1); }
  const cc = tc.getPoint(0.95).add(new THREE.Vector3(0, R * 0.35, 0));
  const nb = 9 + Math.floor(r() * 5); const leafA = new THREE.Color(0x7ca663), leafB = new THREE.Color(0xadc98a), leafC = new THREE.Color(0x5f8a60);
  const lg = []; const blobList = [];
  for (let k = 0; k < nb; k++) { const p = k < blobs.length ? blobs[k].clone() : cc.clone().add(new THREE.Vector3((r() - 0.5) * R * 1.4, (r() - 0.35) * R * 0.9, (r() - 0.5) * R * 1.4));
    const br = R * (0.45 + 0.3 * r()); blobList.push({ p: p.clone(), br }); const g = new THREE.IcosahedronGeometry(br, blobDetail); const P = g.attributes.position; const sd = r() * 100;
    for (let i = 0; i < P.count; i++) { const vx = P.getX(i), vy = P.getY(i), vz = P.getZ(i); const d = 1 + 0.16 * noise3(vx * 1.4 + sd, vy * 1.4, vz * 1.4) + 0.06 * noise3(vx * 4 + sd, vy * 4, vz * 4); P.setXYZ(i, vx * d, vy * d * 0.85, vz * d); }
    g.translate(p.x, p.y, p.z); g.deleteAttribute('normal'); g.deleteAttribute('uv'); const gm = mergeVertices(g, 1e-4); gm.computeVertexNormals(); const g2 = gm.toNonIndexed(); /* smooth normals (FAILURE_MODES 97) */
    const hue = new THREE.Color(tint < 0.3 ? 0xd8e6c0 : tint < 0.6 ? 0xe6e8c4 : 0xc8e0d4); vcolor(g2, (vx, vy, vz) => { const up = smoothstep(-0.2, 1.0, (vy - p.y) / br); return leafA.clone().lerp(leafB, up * 0.7 + tint * 0.2).lerp(leafC, smoothstep(0.2, -0.8, (vy - p.y) / br) * 0.6).multiply(hue).multiplyScalar(1.12); }); lg.push(g2); }
  // perch twigs: bare, sticking out of the canopy toward the open side, near the top
  for (let k = 0; k < perches; k++) { const a = perchAng ? perchAng[k] : (k === 0 ? 0.6 : 2.4) + r() * 0.5; const base = perchY ? tc.getPoint(clamp((perchY[k] - 0.25) / h, 0, 1)).add(new THREE.Vector3(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08)) : cc.clone().add(new THREE.Vector3(Math.cos(a) * R * 0.5, R * (0.25 - 0.3 * k), Math.sin(a) * R * 0.5)); /* perchY: a low bare limb from the trunk, under the canopy */
    const reachK = perchReach ?? (perchY ? 0.95 : 0.55); const tip = base.clone().add(new THREE.Vector3(Math.cos(a) * R * reachK, perchY ? 0.3 : 0.06, Math.sin(a) * R * reachK)); /* top perches barely leave the canopy */ parts.push(tubeR(new THREE.CatmullRomCurve3([base, base.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, 0.05, 0)), tip]), 0.03, 0.012, 8));
    perchPts.push(base.clone().lerp(tip, 0.72).add(new THREE.Vector3(0, 0.022, 0)));
    { /* a leafy clump on the limb's end: a bare stick ending in mid-air read as a scratch across the sky (FAILURE_MODES 146) */ const br = perchY ? (h > 5.2 ? 0.2 : 0.34) : 0.36; /* v18b: small sprays on the tall forest trunks (big ones read as blobs stuck on) */ const pc2 = tip.clone().add(new THREE.Vector3(Math.cos(a) * 0.12, 0.05, Math.sin(a) * 0.12));
      const g = new THREE.IcosahedronGeometry(br, 4); const P = g.attributes.position; const sd = r() * 100; for (let i = 0; i < P.count; i++) { const vx = P.getX(i), vy = P.getY(i), vz = P.getZ(i); const d = 1 + 0.2 * noise3(vx * 5 + sd, vy * 5, vz * 5); P.setXYZ(i, vx * d * 1.2, vy * d * 0.8, vz * d * 1.2); }
      g.translate(pc2.x, pc2.y, pc2.z); g.deleteAttribute('normal'); g.deleteAttribute('uv'); const gm = mergeVertices(g, 1e-4); gm.computeVertexNormals(); const g2 = gm.toNonIndexed();
      vcolor(g2, (vx, vy) => leafA.clone().lerp(leafB, smoothstep(-0.2, 1.0, (vy - pc2.y) / br) * 0.7 + tint * 0.2).multiplyScalar(1.1)); lg.push(g2); } }
  // v18: twigs from inside the canopy out past its skin, forked, each ending in a spray of leaves; single leaves on the blobs
  const LV = []; const upV = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < twigs; k++) { const B = blobList[Math.floor(r() * blobList.length)]; const d = new THREE.Vector3(r() * 2 - 1, r() * 0.9 - 0.1, r() * 2 - 1).normalize();
    const a0 = B.p.clone().addScaledVector(d, B.br * 0.55), a1 = B.p.clone().addScaledVector(d, B.br * 1.16).add(new THREE.Vector3(0, 0.05, 0));
    parts.push(tubeR(new THREE.CatmullRomCurve3([a0, a0.clone().lerp(a1, 0.5).add(new THREE.Vector3((r() - 0.5) * 0.08, 0.04, (r() - 0.5) * 0.08)), a1]), 0.02, 0.005, 8));
    const f0 = a0.clone().lerp(a1, 0.72); const f1 = f0.clone().add(d.clone().applyAxisAngle(upV, (r() < 0.5 ? -1 : 1) * 0.75).multiplyScalar(0.2)).add(new THREE.Vector3(0, 0.07, 0));
    parts.push(tubeR(new THREE.CatmullRomCurve3([f0, f0.clone().lerp(f1, 0.5).add(new THREE.Vector3(0, 0.02, 0)), f1]), 0.009, 0.003, 6));
    for (const tip of [a1, f1]) for (let j = 0; j < 8; j++) { const dd = d.clone().add(new THREE.Vector3(r() - 0.5, r() * 0.7, r() - 0.5)).normalize(); LV.push({ p: tip.clone().addScaledVector(dd, 0.04 + 0.08 * r()), n: dd, s: 0.9 }); } }
  const nL = leafCount ?? Math.round(1700 * (R / 1.7) ** 2); const wsum = blobList.reduce((a, b) => a + b.br * b.br, 0); let tries = 0;
  while (LV.length < nL && tries++ < nL * 5) { let u = r() * wsum; let B = blobList[0]; for (const b of blobList) { u -= b.br * b.br; if (u <= 0) { B = b; break; } }
    const d = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); const l2 = d.lengthSq(); if (l2 > 1 || l2 < 0.02) continue; d.normalize(); if (d.y < (under ? -0.97 : -0.6)) continue; /* under: leaves under the canopy too (the sky pan looks up into tree 0) */
    const pnt = B.p.clone().addScaledVector(d, B.br * (0.94 + 0.12 * r())); if (perchPts.some((q) => q.distanceTo(pnt) < (perchY ? 1.0 : 0.55))) continue; /* keep the birds' perches clear (the birds' limb: a window of open air round them) */ let inside = false; for (const o of blobList) if (o !== B && pnt.distanceTo(o.p) < o.br * 0.9) { inside = true; break; } if (inside) continue;
    LV.push({ p: pnt, n: d, s: 1 }); }
  if (clearRay && perchPts.length > 1) { /* v18b: a clear line of sight from the birds shot's lens to the perches (foreground leaves filled 80% of the frame) */
    const mid = perchPts[0].clone().lerp(perchPts[1], 0.5), cam = mid.clone().add(new THREE.Vector3(...clearRay.off)), seg = new THREE.Line3(cam, mid), cp = new THREE.Vector3();
    for (let i = LV.length - 1; i >= 0; i--) { seg.closestPointToPoint(LV[i].p, true, cp); const k = seg.closestPointToPointParameter(LV[i].p, true); if (cp.distanceTo(LV[i].p) < clearRay.r * (0.35 + 0.65 * k)) LV.splice(i, 1); } }
  if (LV.length) { const lm = new THREE.InstancedMesh(LEAF_GEO, LEAF_MAT, LV.length); const M4 = new THREE.Matrix4(), Sv = new THREE.Vector3(), cc = new THREE.Color();
    LV.forEach((l, i) => { const n = l.n.clone().add(new THREE.Vector3(r() - 0.5, r() - 0.3, r() - 0.5).multiplyScalar(0.9)).normalize(); const ty = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).cross(n);
      if (ty.lengthSq() < 1e-6) ty.set(1, 0, 0); ty.normalize(); const tx = ty.clone().cross(n).normalize(); M4.makeBasis(tx, ty, n); const sc = (0.11 + 0.07 * r()) * l.s; M4.scale(Sv.set(sc, sc, sc)); M4.setPosition(l.p); lm.setMatrixAt(i, M4);
      const up = smoothstep(-0.3, 0.9, l.n.y); cc.copy(leafA).lerp(leafB, up * 0.75 + tint * 0.2 + (r() - 0.5) * 0.3).lerp(leafC, (1 - up) * 0.45).multiplyScalar(shade * (0.95 + 0.15 * r())); lm.setColorAt(i, cc); });
    lm.castShadow = true; lm.receiveShadow = true; lm.userData.noBatch = true; lm.frustumCulled = true; lm.computeBoundingSphere(); canopy.add(lm); }
  const trunk = new THREE.Mesh(mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g).map((g) => { if (g.attributes.uv) g.deleteAttribute('uv'); return g; })), bark); trunk.castShadow = true; trunk.receiveShadow = true;
  const leaves = new THREE.Mesh(mergeGeometries(lg.map((g) => { if (g.attributes.uv) g.deleteAttribute('uv'); return g; })), leaf); leaves.castShadow = true; leaves.receiveShadow = true;
  canopy.add(trunk, leaves);
  root.userData = { canopy, perches: perchPts.map((p) => p.clone()), h, R, seed: r() * 10 };
  root.updateMatrixWorld(true); root.userData.perchWorld = perchPts.map((p) => p.clone().applyMatrix4(root.matrixWorld));
  return root;
}
// sway: a small rotation of the whole tree about its base (pure function of time and wind)
export function swayTree(tree, t, wind, gust = 0) { const s = tree.userData.seed; const k = 0.012 * wind + 0.03 * gust;
  tree.userData.canopy.rotation.set(k * (0.6 + 0.4 * Math.sin(t * 1.3 + s)) * 0.5, 0, -k * (0.7 + 0.3 * Math.sin(t * 0.9 + s * 2)), 'XYZ'); }

// ---------------------------------------------------------------- distant world
function buildMountains(r) {
  const parts = []; const snow = new THREE.Color(0xf6f4f0), rockA = new THREE.Color(0x96a2c8), rockB = new THREE.Color(0x8290b8), green = new THREE.Color(0x8ba596);
  const peaks = [[-900, -1700, 620, 900], [-300, -2100, 820, 1100], [350, -1900, 700, 950], [900, -1600, 560, 820], [1500, -1300, 480, 700], [-1500, -1400, 520, 760], [100, -2500, 900, 1300], [-700, -2600, 760, 1200], [1200, -2400, 700, 1000]];
  for (const [px, pz, H, Rr] of peaks) { const g = new THREE.ConeGeometry(Rr, H, 96, 24, true); g.translate(0, H / 2, 0); const P = g.attributes.position; const sd = r() * 50;
    for (let i = 0; i < P.count; i++) { let x = P.getX(i), y = P.getY(i), z = P.getZ(i); const a = Math.atan2(z, x); const u = y / H;
      const ridge = 1 + 0.22 * noise3(Math.cos(a) * 2 + sd, Math.sin(a) * 2, u * 2) + 0.12 * noise3(Math.cos(a) * 6 + sd, Math.sin(a) * 6, u * 4);
      const k = ridge * (1 + 0.15 * (1 - u)); x *= k; z *= k; const yy = y * (1 + 0.08 * noise3(a * 3 + sd, u * 3, 1)); P.setXYZ(i, x + px, yy - 40, z + pz); }
    g.computeVertexNormals(); const gi = g.toNonIndexed();
    vcolor(gi, (x, y, z) => { const u = (y + 40) / H; const sn = smoothstep(0.66, 0.78, u + 0.08 * noise3(x * 0.01, y * 0.01, z * 0.01)); return green.clone().lerp(rockA, smoothstep(0.1, 0.4, u)).lerp(rockB, 0.3 * (0.5 + 0.5 * noise3(x * 0.004, y * 0.004, z * 0.004))).lerp(snow, sn); });
    parts.push(gi); }
  const m = new THREE.Mesh(mergeGeometries(parts.map((g) => { if (g.attributes.uv) g.deleteAttribute('uv'); return g; })), paint(0xffffff, { vertexColors: true })); m.name = 'mountains'; m.castShadow = false; m.receiveShadow = false; return m;
}
function buildTreeLines(r) { // distant woods on the hills: soft blobs, instanced
  let g = new THREE.IcosahedronGeometry(1, 3); { const P = g.attributes.position; for (let i = 0; i < P.count; i++) { const d = 1 + 0.15 * noise3(P.getX(i) * 2, P.getY(i) * 2, P.getZ(i) * 2); P.setXYZ(i, P.getX(i) * d, P.getY(i) * d * 0.9, P.getZ(i) * d); } } g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g, 1e-5); g.computeVertexNormals(); /* v19b (M4): smooth bushes */
  const pts = []; for (let k = 0; k < 900; k++) { const a = r() * TAU, d = 70 + 260 * Math.pow(r(), 0.8); const x = 8 + Math.cos(a) * d, z = -4 + Math.sin(a) * d; const cl = fbm2(x * 0.02, z * 0.02, 3); if (cl < 0.0 && r() > 0.15) continue; pts.push([x, z, 2.5 + 4 * r()]); }
  const im = new THREE.InstancedMesh(g, paint(0xffffff), pts.length); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  pts.forEach(([x, z, s], i) => { m4.compose(new THREE.Vector3(x, groundH(x, z) + s * 0.7, z), q, new THREE.Vector3(s, s * 1.1, s)); im.setMatrixAt(i, m4); c.setHex(0x7d9c70).lerp(new THREE.Color(0x9cb48c), r() * 0.6); im.setColorAt(i, c); });
  im.castShadow = false; im.receiveShadow = false; im.name = 'woods'; return im;
}

// ---------------------------------------------------------------- the park
export function buildPark({ seed = 7 } = {}) {
  const r = rng(seed); const group = new THREE.Group(); group.name = 'park';
  group.add(buildGround());
  // trees (keep the path, the fences, the playground pieces and the blanket clear)
  const treeSpots = [[-22.8, -8.2, 4.6, 1.9], [-13.5, 3.2, 4.0, 1.6], [-26, 4.5, 4.8, 2.0], [-8, -6.5, 5.0, 2.1], [-2.5, 5.5, 4.2, 1.7], [6, -6.2, 4.6, 1.9], [12.5, 8.0, 4.4, 1.8],
    [37.5, -9.5, 5.2, 2.2], [38, 9.5, 4.6, 1.9], [27, 9.5, 4.2, 1.7], [-18, 9.5, 5.2, 2.2], [-30, -9, 5.0, 2.0], [22, -12, 5.6, 2.3], [48, -7, 5.0, 2.1], [52, 8, 4.4, 1.8], [-4, -13, 5.8, 2.4], [15, -15, 5.0, 2.0], [-34, 2, 4.8, 2.0]];
  const trees = treeSpots.map(([x, z, h, R], i) => buildTree(rng(100 + i), { x, z, h, R, tint: (i % 3) / 3, perchAng: i === 1 ? [Math.PI + 0.95, Math.PI + 0.62] : null, perchY: i === 1 ? [2.15, 2.45] : null, leafCount: i === 1 ? 7000 : i === 0 ? 5000 : null, under: i <= 1, clearRay: null, twigs: i <= 1 ? 22 : 9, perchReach: i === 1 ? 1.45 : undefined, blobDetail: i <= 1 ? 7 : undefined })); /* v19b pass 2: tree 1's bird limbs reach out of the crown into open air */ /* v19b: the birds shot frames tree 1 from outside; finer crowns close up */ /* v18: the two trees the camera meets close get dense leaves and many twigs */ // tree 1: two low bare limbs reach toward the path (the birds' shot)
  trees.forEach((t) => group.add(t));
  // v18: the forest in the west. The path and both fences run into it; she skips out of it in the opening
  // v19: a real forest, many trees packed together (the producer: "a forest, not a hillside"). 3 depths: the edge rows
  // with limbs, twigs and leaves; the body of the wood; and a wall of crowns on rising ground behind, closing the path's
  // vanishing point. Beyond x = -62 the trees stand on the path's line too, so the path disappears INTO the wood.
  const forest = []; { const fr = rng(911); let tries = 0;
    while (forest.length < 230 && tries++ < 20000) { const fx = FOREST_X - 0.8 - Math.pow(fr(), 0.75) * 84, fz = -32 + fr() * 64; const k = forestK(fx, fz); if (fr() > k + 0.1) continue;
      const pd = Math.abs(fz - pathZ(fx)); if (fx > -62 && pd < 2.3 + 0.5 * fr()) continue; if (fx <= -62 && pd < 1.2 && fx > -70) continue;
      const sp = fx > FOREST_X - 10 ? 2.0 : 1.55; if (forest.some(([ax, az]) => Math.hypot(ax - fx, az - fz) < sp)) continue;
      const edge = fx > FOREST_X - 4; forest.push([fx, fz, edge ? 3.6 + fr() * 1.6 : 5.8 + fr() * 3.0, edge ? 1.3 + fr() * 0.5 : 1.6 + fr() * 0.9]); }
    forest.forEach(([fx, fz, fh, fR], fi) => { const front = fx > FOREST_X - 10, mid = fx > -58; const t = buildTree(rng(500 + fi), { x: fx, z: fz, h: fh, R: fR, tint: 0.15 + 0.5 * rng(fx * 13)(), perches: front ? 3 : mid ? 1 : 0, perchY: front ? [fh * 0.42, fh * 0.5, fh * 0.58] : mid ? [fh * 0.5] : null,
      leafCount: front ? 900 : mid ? 260 : 0, twigs: front ? 12 : mid ? 3 : 0, shade: front ? 0.86 : mid ? 0.78 : 0.7, blobDetail: front ? 4 : mid ? 3 : 2 }); group.add(t); trees.push(t); });
    // the wall of crowns: soft dark blobs on trunks, packed, on the rising ground behind the wood
    let bg = new THREE.IcosahedronGeometry(1, 3); { const P = bg.attributes.position; for (let i = 0; i < P.count; i++) { const d = 1 + 0.18 * noise3(P.getX(i) * 2.2, P.getY(i) * 2.2, P.getZ(i) * 2.2); P.setXYZ(i, P.getX(i) * d, P.getY(i) * d * 0.85, P.getZ(i) * d); } bg.deleteAttribute('normal'); bg.deleteAttribute('uv'); bg = mergeVertices(bg, 1e-5); bg.computeVertexNormals(); }
    const tg = new THREE.CylinderGeometry(0.12, 0.2, 1, 6).translate(0, 0.5, 0); const wall = []; for (let k = 0; k < 1400 && wall.length < 420; k++) { const x = -86 - fr() * 80, z = -55 + fr() * 110; if (Math.abs(z - pathZ(-64)) < 1 && x > -90) continue; wall.push([x, z, 2.2 + 1.6 * fr(), 6 + 4 * fr()]); }
    const cm = new THREE.InstancedMesh(bg, paint(0xffffff), wall.length * 2), tm = new THREE.InstancedMesh(tg, paint(0x5b4330), wall.length); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), cc = new THREE.Color();
    wall.forEach(([x, z, s, h], i) => { const y = groundH(x, z); m4.compose(new THREE.Vector3(x, y + h, z), q, new THREE.Vector3(s, s * 1.05, s)); cm.setMatrixAt(i * 2, m4); m4.compose(new THREE.Vector3(x + 0.6, y + h - s * 0.5, z + 0.3), q, new THREE.Vector3(s * 0.75, s * 0.7, s * 0.75)); cm.setMatrixAt(i * 2 + 1, m4);
      cc.setHex(0x4f7a46).lerp(new THREE.Color(0x76985c), fr() * 0.5); cm.setColorAt(i * 2, cc); cm.setColorAt(i * 2 + 1, cc.clone().multiplyScalar(0.9)); m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, h, 1)); tm.setMatrixAt(i, m4); });
    cm.castShadow = false; tm.castShadow = false; cm.name = 'forestWall'; group.add(cm, tm); }
  const keepOut = (x, z) => { let k = 1; for (const [tx, tz] of treeSpots) k *= smoothstep(0.35, 0.8, Math.hypot(x - tx, z - tz)); return k * smoothstep(1.0, 2.2, Math.hypot(x - 44.2, z - (pathZ(44.2) + 1.95))); };
  const grass = buildGrass(r, keepOut); group.add(grass.group);
  const flowers = buildFlowers(r, keepOut); group.add(flowers.group);
  const fence = buildFence([{ x0: -46, x1: -7.5, side: 1 }, { x0: -46, x1: -10, side: -1 }, /* v18: on into the forest, out of sight */ { x0: -5.2, x1: 0.6, side: 1 }, { x0: 4.2, x1: 8.5, side: 1 }, { x0: 34.5, x1: 41.0, side: -1 }], r); group.add(fence.group);
  group.add(buildTreeLines(r)); group.add(buildMountains(r));
  const update = ({ t, wind = 0.3, gust = 0, near = [0.45, 1.0] }) => { LEAF_U.uTime.value = t; LEAF_U.uWind.value = wind; LEAF_U.uGust.value = gust; for (const m of [grass.mat, flowers.mat]) { const U = m.userData.wind; U.uTime.value = t; U.uWind.value = wind; U.uGust.value = gust; U.uNear.value.set(near[0], near[1]); } for (const tr of trees) swayTree(tr, t, wind, gust); };
  return { group, trees, fence, grass, flowers, update };
}
