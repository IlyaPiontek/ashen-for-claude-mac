// ASHEN by Claude.ai — blocking shapes for the animatic (v22 step 0): flat colours, final positions and sizes.
// The detailed modules (monolith.js, ship.js, the black hole in engine/space.js) replace these one by one.
import * as THREE from 'three';
import { Sprites } from '../../engine/fx.js';
import { LETTERS, PLINTH_POLY, EMBLEM, triPts, ENGRAVE, BH, SHIPS, CRUST } from './layout.js';
import { CRUST_PIECES, INNER, DISK_N } from './choreo.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const std = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.7, metalness: 0.1 }, o));
const glow = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false });
const noBatch = (o) => { o.traverse((c) => { c.userData.noBatch = true; }); return o; };

// stars: a camera-centred shell of points (the detailed sky replaces it)
export function starfield(n = 7000, R = 20000) {
  const p = new Float32Array(n * 3), c = new Float32Array(n * 3); let s = 7;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < n; i++) { const z = 2 * rnd() - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z); p.set([R * r * Math.cos(a), R * z, R * r * Math.sin(a)], i * 3);
    const b = Math.pow(rnd(), 6) * 3 + 0.15; const w = rnd(); c.set([b * (0.8 + 0.2 * w), b * 0.9, b * (1.1 - 0.3 * w)], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, toneMapped: false, depthWrite: false }));
  pts.frustumCulled = false; pts.renderOrder = -10; pts.onBeforeRender = (r, sc, cam) => { pts.position.copy(cam.position); pts.updateMatrixWorld(true); };
  return noBatch(pts);
}

// the logo as a flat stencil (light on dark), drawn on the face; the inner blocking pieces sit over the dark parts
export function logoCanvas(pxPerM = 40, { u0 = CRUST.left, u1 = CRUST.right, v0 = CRUST.bottom, v1 = CRUST.top } = {}) {
  const W = Math.round((u1 - u0) * pxPerM), H = Math.round((v1 - v0) * pxPerM); const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const X = (u) => (u - u0) * pxPerM, Y = (v) => (v1 - v) * pxPerM;
  const poly = (pts) => { g.moveTo(X(pts[0][0]), Y(pts[0][1])); for (const p of pts.slice(1)) g.lineTo(X(p[0]), Y(p[1])); g.closePath(); };
  g.clearRect(0, 0, W, H); g.fillStyle = '#fff';
  for (const L of LETTERS) { g.beginPath(); poly(L.outer); for (const h of L.holes) poly(h); g.fill('evenodd'); }
  g.beginPath(); poly(PLINTH_POLY); g.fill();
  const E = EMBLEM; g.beginPath(); g.arc(X(E.cx), Y(E.cy), E.rOut * pxPerM, 0, Math.PI * 2); g.arc(X(E.cx), Y(E.cy), E.rIn * pxPerM, 0, Math.PI * 2, true); g.fill('evenodd');
  g.beginPath(); poly(triPts(E.triOut)); poly(triPts(E.triIn).reverse()); g.fill('evenodd');
  g.fillStyle = '#555'; g.font = `700 ${Math.round(ENGRAVE.height * pxPerM)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ENGRAVE.text, X(ENGRAVE.cx), Y(ENGRAVE.cy));
  return { canvas: c, u0, u1, v0, v1 };
}

export function blockingBlock() {
  const group = new THREE.Group(); group.name = 'blockingBlock';
  const crustMat = std(0x5d6066, { roughness: 0.8 }), innerMat = std(0x4b4e54, { roughness: 0.8 });
  const pieces = [];
  const mk = (p, mat, depth = 10) => { const [u0, u1, v0, v1] = p.rect; const m = new THREE.Mesh(new THREE.BoxGeometry(u1 - u0, v1 - v0, depth), mat); const c = V((u0 + u1) / 2, (v0 + v1) / 2, 0); m.position.copy(c); m.userData.rest = c.clone(); group.add(m); pieces.push({ def: p, mesh: m, centre: c }); };
  CRUST_PIECES.forEach((p, i) => { p.seed = i + 1; p.big = true; mk(p, crustMat); });
  INNER.forEach((p, i) => { p.seed = 100 + i; mk(p, innerMat, 9.9); });
  // the logo: a stencil plane on the face (front) inside its own group (the pull moves the group)
  const L = logoCanvas(); const tex = new THREE.CanvasTexture(L.canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const logo = new THREE.Group(); logo.name = 'logo';
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(L.u1 - L.u0, L.v1 - L.v0), new THREE.MeshStandardMaterial({ map: tex, color: 0xd8dde4, roughness: 0.35, metalness: 0.2, alphaTest: 0.5, side: THREE.DoubleSide }));
  plane.position.set((L.u0 + L.u1) / 2, (L.v0 + L.v1) / 2, 5.05); logo.add(plane);
  return { group, pieces, logo };
}

export function blockingShip(i) {
  const S = SHIPS[i]; const g = new THREE.Group(); g.name = 'blockingShip' + i;
  const hullM = std(0x7a808a, { metalness: 0.3, roughness: 0.5 }), acc = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: S.accent, emissiveIntensity: 1.6 });
  const add = (geo, mat, p, r) => { const m = new THREE.Mesh(geo, mat); m.position.set(...p); if (r) m.rotation.set(...r); g.add(m); return m; };
  add(new THREE.BoxGeometry(2.6, 1.6, 11), hullM, [0, 0, 0.5]);
  add(new THREE.ConeGeometry(1.35, 5, 4).rotateY(Math.PI / 4), hullM, [0, 0, -7.5], [-Math.PI / 2, 0, 0]);
  add(new THREE.BoxGeometry(11.5, 0.35, 3.4), hullM, [0, -0.25, 2.2]);
  add(new THREE.BoxGeometry(0.4, 0.12, 9), acc, [0, 0.86, 0.5]);
  // cockpit: a canopy frame round the eye and a dashboard under it
  const frameM = std(0x15171a, { roughness: 0.6 }); const eye = V(0, 1.32, -3.1);
  add(new THREE.BoxGeometry(1.9, 0.07, 0.07), frameM, [0, 2.0, -4.3]);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.07, 1.25, 0.07), frameM, [sx * 0.95, 1.38, -4.3], [0.35, 0, 0]);
  add(new THREE.BoxGeometry(0.07, 0.07, 2.0), frameM, [0, 2.1, -3.2]);
  add(new THREE.BoxGeometry(1.7, 0.36, 0.7), std(0x0d0e10), [0, 0.82, -4.0]);
  add(new THREE.BoxGeometry(1.2, 0.02, 0.4), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.9, 0.6), toneMapped: false }), [0, 1.01, -4.1]);
  const helmet = add(new THREE.SphereGeometry(0.2, 12, 8), std(0x30343a), [0, eye.y + 0.05, eye.z + 0.12]); helmet.name = 'helmet';
  // engine glow
  for (const sx of [-0.7, 0.7]) add(new THREE.CircleGeometry(0.5, 16), glow(0.6, 0.8, 2.5), [sx, 0, 6.05]);
  const muzzle = add(new THREE.SphereGeometry(0.35, 12, 8), glow(3, 1.6, 0.8), [0, -0.55, -8.6]); muzzle.name = 'muzzle';
  g.userData.muzzle = V(0, -0.55, -8.6); g.userData.eye = eye; g.userData.helmet = helmet; g.userData.muzzleMesh = muzzle;
  return g;
}

// a beam: an additive cylinder from a to b (core) inside a wider faint sheath
export function beamMesh() {
  const g = new THREE.Group(); const mk = (r, col) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 10, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(...col), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); m.frustumCulled = false; g.add(m); return m; };
  mk(0.09, [6, 4.5, 3]); mk(0.35, [1.2, 0.45, 0.12]);
  g.userData.set = (a, b) => { const d = b.clone().sub(a); const L = d.length(); g.position.copy(a); g.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); g.scale.set(1, L, 1); g.visible = true; };
  return noBatch(g);
}

export function blockingBH() {
  const g = new THREE.Group(); g.name = 'blockingBH'; g.position.copy(BH.pos); const rs = BH.rs;
  const sh = new THREE.Mesh(new THREE.SphereGeometry(2.6 * rs, 48, 24), new THREE.MeshBasicMaterial({ color: 0x000000 })); g.add(sh);
  const c = document.createElement('canvas'); c.width = 512; c.height = 4; const x = c.getContext('2d'); const gr = x.createLinearGradient(0, 0, 512, 0);
  gr.addColorStop(0, '#fff6e0'); gr.addColorStop(0.15, '#ffc070'); gr.addColorStop(0.5, '#d0602a'); gr.addColorStop(1, 'rgba(80,20,5,0)'); x.fillStyle = gr; x.fillRect(0, 0, 512, 4);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const ring = new THREE.RingGeometry(BH.diskIn * rs, BH.diskOut * rs, 160, 1); const uv = ring.attributes.uv, pos = ring.attributes.position;
  for (let i = 0; i < pos.count; i++) { const r = Math.hypot(pos.getX(i), pos.getY(i)); uv.setXY(i, (r - BH.diskIn * rs) / ((BH.diskOut - BH.diskIn) * rs), 0.5); }
  const disk = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.6, 1.4, 1.2), side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  disk.quaternion.setFromUnitVectors(V(0, 0, 1), DISK_N); g.add(disk);
  const pr = new THREE.Mesh(new THREE.RingGeometry(2.6 * rs, 2.75 * rs, 160, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.4, 1.6), side: THREE.DoubleSide, toneMapped: false })); pr.position.z = -1; g.add(pr);
  return noBatch(g);
}

export function dateCard(text) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 256; const x = c.getContext('2d'); x.clearRect(0, 0, 2048, 256);
  x.fillStyle = '#fff'; x.font = '300 150px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 1024, 128);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(8, 1), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(3, 2.6, 2.1), transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  m.renderOrder = 20; return noBatch(m);
}
