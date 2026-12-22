// SLAY RIDE — the fleeing starfighters, v16: an ORIGINAL used-future interceptor (not any film's ship). The producer: "too
// modern". So no smooth jet: a faceted armoured cockpit pod with a framed greenhouse canopy, a greebled machinery spine,
// two fat ribbed turbine nacelles on pylons, short straight wings with long wingtip cannons, an offset dorsal fin and an
// antenna mast. Chipped off-white paint over dark metal, faded squadron red, carbon scoring at the guns and exhausts,
// mismatched replacement panels, per-ship battle damage. Every part is merged per material (8 draw calls a ship).
// Local frame: forward -z, up +y.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mat } from '../../engine/materials.js';
import { closedLoft, boxUV } from '../../engine/geometry.js';
import { rng } from '../../engine/math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- weathered paint maps (colour, roughness, metalness)
function paintMaps() {
  const N = 1024; const r = rng(91);
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return [c, c.getContext('2d')]; };
  const [cc, x] = mk(); const [mc, m] = mk(); // m: chip mask (white = bare metal)
  x.fillStyle = '#9aa09c'; x.fillRect(0, 0, N, N); m.fillStyle = '#000'; m.fillRect(0, 0, N, N);
  // replacement panels in slightly different whites and greys
  for (let i = 0; i < 70; i++) { const w = 60 + r() * 300, h = 40 + r() * 200, v = 132 + r() * 40, wv = r() * 8 - 4; x.fillStyle = `rgb(${v + wv - 4},${v + 2},${v - 2 - r() * 6})`; x.fillRect(Math.floor(r() * 8) * 128, Math.floor(r() * 8) * 128, w, h); }
  // panel lines on a 128 px grid with random splits, rivet rows
  x.strokeStyle = 'rgba(38,36,34,0.9)'; x.lineWidth = 2.2;
  for (let k = 0; k <= 8; k++) { x.beginPath(); x.moveTo(0, k * 128 + 0.5); x.lineTo(N, k * 128 + 0.5); x.stroke(); }
  for (let k = 0; k < 40; k++) { const y0 = Math.floor(r() * 8) * 128, xx = Math.floor(r() * 16) * 64; x.beginPath(); x.moveTo(xx, y0); x.lineTo(xx, y0 + 128); x.stroke(); }
  x.fillStyle = 'rgba(30,28,26,0.75)'; for (let k = 0; k < 8; k++) for (let i = 0; i < 128; i++) { x.beginPath(); x.arc(i * 8 + 4, k * 128 + 7, 1.3, 0, TAU); x.fill(); }
  // chips: irregular blobs of bare metal, clustered along panel edges
  for (let i = 0; i < 420; i++) {
    const edge = r() < 0.88; let cx = r() * N, cy = r() * N; if (edge) { if (r() < 0.5) cy = Math.round(cy / 128) * 128 + (r() - 0.5) * 18; else cx = Math.round(cx / 64) * 64 + (r() - 0.5) * 18; }
    const R = 1 + Math.pow(r(), 3) * 9; m.fillStyle = '#fff'; m.beginPath();
    for (let a = 0; a < 10; a++) { const ang = a / 10 * TAU, rr = R * (0.5 + r() * 0.8); a ? m.lineTo(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr) : m.moveTo(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr); } m.fill();
  }
  // scratches
  m.strokeStyle = 'rgba(255,255,255,0.8)'; m.lineWidth = 1; for (let i = 0; i < 90; i++) { const a = r() * N, b = r() * N, L = 8 + r() * 60, ang = r() * TAU; m.beginPath(); m.moveTo(a, b); m.lineTo(a + Math.cos(ang) * L, b + Math.sin(ang) * L); m.stroke(); }
  // compose chips into the colour map as dark worn metal with a faint primer rim
  const ci = x.getImageData(0, 0, N, N), mi = m.getImageData(0, 0, N, N);
  for (let p = 0; p < N * N; p++) { const k = mi.data[p * 4] / 255; if (!k) continue; const o = p * 4; const metal = [96, 95, 97]; for (let c = 0; c < 3; c++) ci.data[o + c] = ci.data[o + c] * (1 - k) + metal[c] * k; }
  x.putImageData(ci, 0, 0);
  // grime: streaks running "down" the panels, oil runs, soot speckle
  for (let i = 0; i < 260; i++) { const xx = r() * N, yy = r() * N, L = 20 + r() * 160; const g = x.createLinearGradient(xx, yy, xx, yy + L); const a = 0.12 + r() * 0.25; g.addColorStop(0, `rgba(58,48,38,${a})`); g.addColorStop(1, 'rgba(58,48,38,0)'); x.fillStyle = g; x.fillRect(xx, yy, 1 + r() * 7, L); }
  for (let i = 0; i < 1500; i++) { x.fillStyle = `rgba(20,18,16,${0.03 + r() * 0.08})`; x.fillRect(r() * N, r() * N, 1 + r() * 2.5, 1 + r() * 2.5); }
  for (let i = 0; i < 8; i++) { const xx = r() * N, yy = r() * N, R = 20 + r() * 70; const g = x.createRadialGradient(xx, yy, 0, xx, yy, R); g.addColorStop(0, 'rgba(22,20,18,0.3)'); g.addColorStop(1, 'rgba(22,20,18,0)'); x.fillStyle = g; x.fillRect(xx - R, yy - R, 2 * R, 2 * R); }
  // roughness (paint rough, chips smoother) and metalness (chips metal) from the mask
  const [rc, rx] = mk(); const ri = rx.createImageData(N, N); const [hc, hx] = mk(); const hi = hx.createImageData(N, N);
  for (let p = 0; p < N * N; p++) { const k = mi.data[p * 4] / 255; const n = (Math.sin(p * 12.9898) * 43758.5453) % 1; const rough = 215 - 120 * k + 18 * n; const o = p * 4; ri.data[o] = ri.data[o + 1] = ri.data[o + 2] = rough; ri.data[o + 3] = 255; hi.data[o] = hi.data[o + 1] = hi.data[o + 2] = 40 + 215 * k; hi.data[o + 3] = 255; }
  rx.putImageData(ri, 0, 0); hx.putImageData(hi, 0, 0);
  const T = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { color: T(cc, true), rough: T(rc), metal: T(hc) };
}

// exhaust jet: additive, brightest at the nozzle, fading along the jet (uv.y) and toward the silhouette rim (view angle)
function plumeMat(col) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, uniforms: { uCol: { value: new THREE.Vector3(...col) } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'uniform vec3 uCol; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float along=pow(clamp(vUv.y,0.0,1.0),1.8); float edge=pow(abs(dot(normalize(vN),normalize(vV))),1.6); float band=0.82+0.18*sin(vUv.y*38.0); gl_FragColor=vec4(uCol*along*edge*band,1.0); }' });
}
let MATS = null;
export function fighterMaterials() {
  if (MATS) return MATS;
  const P = paintMaps();
  const painted = (color) => new THREE.MeshPhysicalMaterial({ color, map: P.color, roughnessMap: P.rough, metalnessMap: P.metal, roughness: 1, metalness: 1, vertexColors: true, envMapIntensity: 0.7 });
  const g = (o) => new THREE.MeshPhysicalMaterial({ vertexColors: true, ...o });
  MATS = {
    hull: painted(0xffffff), // off-white over dark metal (the map carries the colour)
    red: painted(0xc79a3a), // v16b: faded mustard squadron bands (no red-on-white: that livery belongs to a famous film fighter)
    dark: g({ color: 0x3a3c40, map: P.color, roughnessMap: P.rough, roughness: 0.9, metalness: 0.75, envMapIntensity: 0.8 }), // machinery greebles
    soot: g({ color: 0x1a1816, roughness: 0.92, metalness: 0.35, side: THREE.DoubleSide }),
    frame: g({ color: 0x2c2e31, roughness: 0.55, metalness: 0.8 }),
    canopy: new THREE.MeshPhysicalMaterial({ color: 0x24343c, roughness: 0.06, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.6, transparent: true, opacity: 0.5, depthWrite: false }), // v16b: glass, the pilot shows through
    pilot: new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: 0.6, metalness: 0.2 }), dash: mat.emissive(0xffa040, 1.2),
    glow: mat.emissive(0x4f8cff, 10),
    plumeCore: plumeMat([2.2, 2.6, 3.2]), plumeSheath: plumeMat([0.22, 0.45, 1.5]), // v16b: additive, fading along the jet and at its rim (they read as solid cones)
    nav: mat.emissive(0xffa030, 1.4), navG: mat.emissive(0xffa030, 1.4), // dim amber formation lights
  };
  return MATS;
}

// ---------------------------------------------------------------- part collector: transform, metric UVs, tint, merge per material
class Parts {
  constructor() { this.by = {}; }
  add(key, geo, { pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1], tint = [1, 1, 1], flat = false } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    const m = new THREE.Matrix4().compose(V(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), V(...scl)); g.applyMatrix4(m);
    if (flat || !g.attributes.normal) { g.deleteAttribute('normal'); g.computeVertexNormals(); }
    g = boxUV(g, 0.35); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const n = g.attributes.position.count; const col = new Float32Array(n * 3); for (let i = 0; i < n; i++) col.set(tint, i * 3); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    (this.by[key] ||= []).push(g); return g;
  }
  build(M, { darken = [] } = {}) {
    const grp = new THREE.Group();
    for (const [k, list] of Object.entries(this.by)) {
      const g = mergeGeometries(list); const P = g.attributes.position, C = g.attributes.color; // soot / battle damage: darken around points
      for (let i = 0; i < P.count; i++) { let d = 1; for (const [p, R, a] of darken) { const dx = P.getX(i) - p[0], dy = P.getY(i) - p[1], dz = P.getZ(i) - p[2]; d *= 1 - a * Math.exp(-(dx * dx + dy * dy + dz * dz) / (R * R)); } if (d < 1) C.setXYZ(i, C.getX(i) * d, C.getY(i) * d, C.getZ(i) * d); }
      const o = new THREE.Mesh(g, M[k]); o.castShadow = true; o.receiveShadow = true; grp.add(o);
    }
    return grp;
  }
}
// chamfered-rectangle ring (8 points, flat top) at depth z
const oct = (z, w, h, c, y = 0) => [V(w, y + h - c, z), V(w - c, y + h, z), V(-w + c, y + h, z), V(-w, y + h - c, z), V(-w, y - h + c, z), V(-w + c, y - h, z), V(w - c, y - h, z), V(w, y - h + c, z)];
const cylZ = (r0, r1, L, seg = 16) => new THREE.CylinderGeometry(r0, r1, L, seg).rotateX(-Math.PI / 2); // r0 at the -z end (front), r1 at +z
const latheZ = (prof, seg = 28) => new THREE.LatheGeometry(prof.map(([r, z]) => new THREE.Vector2(r, z)), seg).rotateX(Math.PI / 2); // profile [r, z]
function polyTube(pts, r, seg = 6) { const path = new THREE.CurvePath(); for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1])); return new THREE.TubeGeometry(path, (pts.length - 1) * 4, r, seg, false); }
const slab = (sx, sy, sz) => new THREE.BoxGeometry(sx, sy, sz);

export function buildFighter(seed = 1) {
  const M = fighterMaterials(); const r = rng(1000 + seed * 77); const P = new Parts();
  const root = new THREE.Group(); root.name = 'fighter'; const body = new THREE.Group(); root.add(body);
  const tint = (s = 0.14) => { const v = 1 - s + r() * s; return [v, v * (0.985 + r() * 0.03), v * (0.96 + r() * 0.04)]; };

  // fuselage: faceted armoured cockpit pod running into the machinery body
  const FUS = [[-5.95, 0.36, 0.2, 0.08, -0.02], [-5.75, 0.46, 0.33, 0.13, -0.02], [-5.0, 0.6, 0.48, 0.19, 0], [-3.8, 0.72, 0.58, 0.23, 0], [-2.4, 0.8, 0.64, 0.25, 0], [-1.0, 0.86, 0.68, 0.27, 0], [0.6, 0.94, 0.7, 0.3, 0], [2.6, 0.9, 0.66, 0.3, 0], [4.2, 0.7, 0.54, 0.24, 0], [4.9, 0.48, 0.4, 0.16, 0]];
  P.add('hull', closedLoft(FUS.map(([z, w, h, c, y]) => oct(z, w, h, c, y))), { flat: true });
  P.add('red', closedLoft([oct(-5.52, 0.535, 0.43, 0.17, -0.02), oct(-5.2, 0.585, 0.47, 0.185, -0.005)]), { flat: true }); // nose band
  P.add('dark', slab(0.62, 0.16, 0.5), { pos: [0, -0.42, -5.45] }); for (let i = 0; i < 5; i++) P.add('frame', slab(0.6, 0.02, 0.06), { pos: [0, -0.42 + (i - 2) * 0.03, -5.71] }); // chin intake (v16b: blunt chisel nose)
  P.add('dark', slab(0.34, 0.24, 1.2), { pos: [0, -0.5, -4.4] }); P.add('dark', cylZ(0.055, 0.055, 1.2, 10), { pos: [0, -0.62, -5.4] }); P.add('soot', cylZ(0.085, 0.075, 0.22, 10), { pos: [0, -0.62, -6.1] }); // chin gun
  for (const sx of [-1, 1]) {
    P.add('dark', slab(0.05, 0.34, 1.1), { pos: [sx * 0.85, -0.08, -1.7] }); for (let i = 0; i < 6; i++) P.add('frame', slab(0.07, 0.03, 0.9), { pos: [sx * 0.87, -0.22 + i * 0.055, -1.7] }); // intake grille
    P.add('hull', slab(0.04, 0.42, 1.3), { pos: [sx * 0.73, 0.02, -4.1], rot: [0, sx * 0.06, 0], tint: tint() }); // armour plates
    P.add('hull', slab(0.04, 0.36, 0.9), { pos: [sx * 0.79, 0.04, -2.9], tint: tint(0.22) });
  }
  // greenhouse canopy: tinted glass under a heavy frame
  const CS = [[-4.7, 0.3, 0.12, 0.04, 0.5], [-4.3, 0.42, 0.2, 0.26, 0.53], [-3.6, 0.5, 0.26, 0.42, 0.58], [-2.8, 0.52, 0.28, 0.44, 0.62], [-2.1, 0.5, 0.26, 0.3, 0.64]];
  const ring = ([z, wB, wT, hh, y0], s = 1, dy = 0) => [V(wB * s, y0, z), V(wB * 0.9 * s, y0 + hh * 0.6 + dy, z), V(wT * s, y0 + hh + dy, z), V(-wT * s, y0 + hh + dy, z), V(-wB * 0.9 * s, y0 + hh * 0.6 + dy, z), V(-wB * s, y0, z)];
  P.add('canopy', closedLoft(CS.map((c) => ring(c))), { flat: true });
  { const helm = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), M.pilot); helm.position.set(0, 0.92, -3.25); body.add(helm); const torso = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.3), M.pilot); torso.position.set(0, 0.68, -3.05); body.add(torso);
    const dash = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.12), M.dash); dash.position.set(0, 0.74, -3.85); body.add(dash); } // a pilot and a dim instrument glow behind the glass
  for (const c of CS.slice(1, 4)) P.add('frame', polyTube(ring(c, 1.03, 0.012).slice(0, 6), 0.035));
  for (const k of [1, 2, 3, 4]) P.add('frame', polyTube(CS.map((c) => ring(c, 1.03, 0.012)[k]), 0.03));
  P.add('hull', closedLoft([oct(-2.15, 0.5, 0.12, 0.06, 0.8), oct(-1.0, 0.56, 0.16, 0.07, 0.78)]), { flat: true, tint: tint() }); // armour hood behind the canopy
  // dorsal machinery spine
  P.add('dark', slab(0.72, 0.14, 5.4), { pos: [0, 0.74, 1.3] });
  for (const sx of [-1, 1]) { P.add('frame', polyTube([V(sx * 0.3, 0.86, -1.3), V(sx * 0.3, 0.86, 3.7), V(sx * 0.52, 0.62, 4.4)], 0.05)); for (let z = -1.0; z < 3.6; z += 0.5) P.add('dark', new THREE.TorusGeometry(0.065, 0.018, 5, 10), { pos: [sx * 0.3, 0.86, z] }); }
  for (const z of [0.1, 2.3]) P.add('hull', new THREE.CapsuleGeometry(0.15, 0.8, 4, 12).rotateX(Math.PI / 2), { pos: [0, 0.98, z], tint: tint(0.25) });
  for (let i = 0; i < 18; i++) { const w = 0.06 + r() * 0.22, h = 0.04 + r() * 0.12, d = 0.08 + r() * 0.4; P.add(r() < 0.65 ? 'dark' : 'hull', slab(w, h, d), { pos: [(r() - 0.5) * 0.5, 0.81 + h / 2, -1.2 + r() * 5], tint: tint(0.3) }); }
  P.add('frame', cylZ(0.022, 0.022, 1.3, 6), { pos: [0.4, 1.4, 3.4], rot: [Math.PI / 2, 0, 0] }); for (const y of [1.6, 1.85]) P.add('frame', slab(0.42, 0.025, 0.025), { pos: [0.4, y, 3.4] }); // antenna mast
  P.add('dark', new THREE.SphereGeometry(0.2, 12, 8, 0, TAU, 0, Math.PI / 2), { pos: [-0.32, 0.81, 3.7] }); // sensor dome
  // offset dorsal fin and its red cap
  { const fin = new THREE.ExtrudeGeometry(new THREE.Shape([[0, 0], [1.7, 0], [2.25, 1.55], [1.55, 1.6]].map(([a, b]) => new THREE.Vector2(a, b))), { depth: 0.1, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 }).rotateY(-Math.PI / 2);
    P.add('hull', fin, { pos: [0.22, 0.78, 2.7], flat: true, tint: tint() }); P.add('red', slab(0.15, 0.3, 0.75), { pos: [0.17, 2.2, 4.55], rot: [0.34, 0, 0] }); }
  // rear-facing ventral tail turret: the fleeing ships shoot back (the bolts come from here)
  P.add('dark', new THREE.SphereGeometry(0.34, 16, 12), { pos: [0, -0.62, 4.1] }); P.add('frame', new THREE.TorusGeometry(0.35, 0.03, 6, 20).rotateX(Math.PI / 2), { pos: [0, -0.6, 4.1] });
  for (const sx of [-1, 1]) { P.add('dark', cylZ(0.05, 0.05, 1.7, 8), { pos: [sx * 0.13, -0.66, 5.0] }); P.add('soot', cylZ(0.075, 0.07, 0.24, 8), { pos: [sx * 0.13, -0.66, 5.86] }); }
  // under-belly boxes
  for (let i = 0; i < 10; i++) { const w = 0.15 + r() * 0.4, d = 0.2 + r() * 0.7; P.add('dark', slab(w, 0.08, d), { pos: [(r() - 0.5) * 0.9, -0.71, -3 + r() * 6.5] }); }

  // turbine nacelles on pylons
  const NX = 1.95, NY = -0.05; const guns = [], engines = [];
  for (const sx of [-1, 1]) {
    const nx = sx * NX;
    P.add('hull', slab(0.8, 0.28, 3.0), { pos: [sx * 1.25, NY, 2.0], tint: tint() }); P.add('frame', polyTube([V(sx * 0.9, -0.3, 0.8), V(sx * 1.5, -0.4, 1.6)], 0.05));
    P.add('hull', latheZ([[0.46, -0.95], [0.6, -0.9], [0.68, -0.75], [0.68, -0.45], [0.66, -0.3], [0.66, 3.9], [0.62, 4.3], [0.6, 4.5], [0.56, 4.6], [0.56, 5.1], [0.5, 5.2]]), { pos: [nx, NY, 0], tint: tint(0.1) });
    P.add('red', latheZ([[0.686, -0.42], [0.686, 0.05]]), { pos: [nx, NY, 0] }); P.add('red', latheZ([[0.686, 0.22], [0.686, 0.34]]), { pos: [nx, NY, 0] });
    P.add('dark', new THREE.CircleGeometry(0.48, 24).rotateY(Math.PI), { pos: [nx, NY, -0.62] }); P.add('frame', cylZ(0.03, 0.22, 0.42, 12), { pos: [nx, NY, -0.78] }); // intake + spinner
    for (let i = 0; i < 12; i++) P.add('frame', slab(0.025, 0.42, 0.05), { pos: [nx, NY, -0.66], rot: [0, 0, i / 12 * TAU] }); // compressor vanes (radial, through the hub)
    for (const z of [0.6, 1.3, 2.0, 2.7, 3.4]) P.add('dark', new THREE.TorusGeometry(0.672, 0.032, 6, 28), { pos: [nx, NY, z] });
    for (let i = -2; i <= 2; i++) { const a = Math.PI / 2 + i * 0.22; P.add('dark', slab(0.025, 0.2, 1.8), { pos: [nx + Math.cos(a) * 0.72, NY + Math.sin(a) * 0.72, 2.0], rot: [0, 0, a - Math.PI / 2] }); } // heat-sink fins
    P.add('frame', polyTube([V(nx + sx * 0.7, NY - 0.15, -0.2), V(nx + sx * 0.72, NY - 0.15, 3.6), V(nx + sx * 0.5, NY - 0.4, 4.3)], 0.045));
    for (let i = 0; i < 14; i++) { const a = i / 14 * TAU; const g = slab(0.022, 0.22, 0.55).rotateY(-0.17).translate(0.5, 0, 0).rotateZ(a); P.add('soot', g, { pos: [nx, NY, 5.38] }); } // exhaust petals
    P.add('soot', latheZ([[0.3, 4.9], [0.44, 5.05], [0.52, 5.25]]), { pos: [nx, NY, 0] });
    { const fin = new THREE.ExtrudeGeometry(new THREE.Shape([[0, 0], [1.4, 0], [1.75, -0.85], [1.2, -0.9]].map(([a, b]) => new THREE.Vector2(a, b))), { depth: 0.08, bevelEnabled: false }).rotateY(-Math.PI / 2);
      P.add('hull', fin, { pos: [nx + 0.04, NY - 0.6, 3.3], flat: true, tint: tint() }); }
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), M.glow); glow.position.set(nx, NY, 5.0); body.add(glow); (root.userData.glowMeshes ||= []).push(glow);
    const plume = new THREE.Group(); plume.position.set(nx, NY, 5.25); body.add(plume); for (const [m, r0, r1, L] of [[M.plumeSheath, 0.42, 0.08, 3.8], [M.plumeCore, 0.2, 0.02, 1.6]]) { const o = new THREE.Mesh(cylZ(r0, r1, L, 20).translate(0, 0, L / 2), m); o.renderOrder = 13; o.frustumCulled = false; plume.add(o); } root.userData['plume' + sx] = plume;
    engines.push(V(nx, NY, 5.3));

    // v16b gull wing: the inner panel rises from the nacelle, the outer panel droops (directors: break the head-on read of
    // straight wings with tip cannons); the guns sit under the nacelles. Built in each panel's own frame (x outward).
    const A1 = 0.3, A2 = -0.16, L1 = 1.5; const k1 = [Math.cos(A1) * L1, Math.sin(A1) * L1];
    const Wi = (g, lx, ly, lz) => g.translate(sx * lx, ly, lz).rotateZ(sx * A1).translate(sx * 2.3, NY, 0);
    const W = (g, lx, ly, lz) => g.translate(sx * lx, ly, lz).rotateZ(sx * A2).translate(sx * (2.3 + k1[0]), NY + k1[1], 0);
    const panel = (pts) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(sx * a, b))), { depth: 0.18, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.04, bevelSegments: 1 }).rotateX(Math.PI / 2).translate(0, 0.09, 0);
    P.add('hull', Wi(panel([[0, 0.4], [L1, 0.85], [L1, 3.64], [0, 3.8]]), 0, 0, 0), { flat: true, tint: tint(0.06) });
    P.add('hull', W(panel([[-0.05, 0.85], [2.3, 1.6], [2.3, 3.35], [-0.05, 3.64]]), 0, 0, 0), { flat: true, tint: tint(0.06) });
    P.add('dark', W(cylZ(0.12, 0.12, 0.5, 10).rotateZ(0), -0.02, 0, 2.2), {}); // the crank hinge
    for (let i = 0; i < 4; i++) { const w = 0.35 + r() * 0.6, d = 0.3 + r() * 0.7, lx = 0.2 + r() * 1.7, lz = 1.6 + r() * 1.3; P.add(r() < 0.3 ? 'dark' : 'hull', W(slab(w, 0.03, d), lx, 0.12, lz), { tint: tint(0.3) }); } // access panels
    if (sx > 0) P.add('red', W(slab(0.55, 0.012, 1.7), 1.2, 0.135, 2.5)); else P.add('red', Wi(slab(0.42, 0.012, 2.6), 0.75, 0.135, 2.3)); // one asymmetric band per wing
    P.add('hull', W(slab(0.22, 0.14, 1.4), 2.25, 0, 2.5), { tint: tint() }); // wingtip fairing
    // twin cannons slung under each nacelle
    const gy = NY - 0.78; P.add('hull', slab(0.34, 0.26, 2.0), { pos: [nx, gy + 0.08, 0.2], tint: tint() }); P.add('dark', cylZ(0.07, 0.07, 3.0, 10), { pos: [nx, gy, -1.6] });
    P.add('dark', cylZ(0.105, 0.105, 1.1, 10), { pos: [nx, gy, -1.2] }); for (let k = 0; k < 4; k++) P.add('frame', new THREE.TorusGeometry(0.11, 0.016, 5, 12), { pos: [nx, gy, -1.6 + k * 0.25] });
    P.add('soot', cylZ(0.115, 0.095, 0.34, 10), { pos: [nx, gy, -3.15] }); guns.push([nx, gy, -3.4]);
    const nav = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), M.nav); const np = W(new THREE.BufferGeometry().setFromPoints([V(0, 0, 0)]), 2.3, 0.05, 3.2).attributes.position.array; nav.position.set(np[0], np[1], np[2]); body.add(nav);
  }
  // soot at the exhausts and the guns, plus this ship's battle damage
  const dmg = [[[-NX, NY, 4.9], 0.9, 0.55], [[NX, NY, 4.9], 0.9, 0.55], [[guns[0][0], guns[0][1], guns[0][2] + 0.6], 0.55, 0.75], [[guns[1][0], guns[1][1], guns[1][2] + 0.6], 0.55, 0.75]];
  for (let i = 0; i < 3; i++) dmg.push([[(r() - 0.5) * 4.5, 0.3 + r() * 0.4, -3 + r() * 7], 0.35 + r() * 0.45, 0.6 + r() * 0.3]);
  body.add(P.build(M, { darken: dmg }));
  root.userData.body = body; root.userData.guns = guns.map((g) => V(g[0], g[1], g[2])); root.userData.engines = engines; root.userData.tailGuns = [V(-0.13, -0.66, 6.0), V(0.13, -0.66, 6.0)];
  return root;
}

// the candy-cane projectile: a J of striped sugar, 1.4 m long (giant, as fired from the launcher)
export function buildCane(caneMaterial, scale = 1) {
  const pts = []; const L = 1.1, R = 0.22; for (let i = 0; i <= 10; i++) pts.push(V(0, -L + L * i / 10, 0));
  for (let i = 1; i <= 16; i++) { const a = Math.PI * i / 16; pts.push(V(R - R * Math.cos(a), Math.sin(a) * R, 0)); }
  pts.push(V(2 * R, -0.12, 0));
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'); const g = new THREE.TubeGeometry(c, 80, 0.055, 14, false);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i) * 9);
  const m = new THREE.Mesh(g, caneMaterial); m.scale.setScalar(scale); m.castShadow = false;
  const grp = new THREE.Group(); grp.add(m); m.position.set(-R, L * 0.4, 0); return grp;
}
