// SLAY RIDE — the sleigh, v2: remodelled in code to follow the producer's concept closely.
//  * a long faceted arrowhead prow in scratched dark gunmetal: chrome on every chine, recessed panel insets with chrome
//    borders, a stepped chrome strake down each flank, red light slits
//  * an open machine bay recessed into the prow (v15c: no canopy cage): brass and copper pipework, valves, gears, pistons
//    and two barred lantern boxes glowing amber; the candy-cane launcher's twin barrels ride the frame's top rail
//  * a lit footwell with a grated deck, an orange light strip and outboard grated step plates
//  * a tall throne-like seat shell: side plates whose tops sweep up into backward-flaring fins, a raked back, deep red
//    channel-tufted velvet, a big ornate silver snowflake crest on each side, a chrome rod with a brass ring, red slits
//  * thick steel runners with sickle curls (red slot lights) on I-beam struts
// Local frame: forward -z, up +y, runner soles at y = 0.
import * as THREE from 'three';
import { mat } from '../../engine/materials.js';
import { tex } from '../../engine/textures.js';
import { closedLoft, tube, lathe, rbox, mergeGeometries, transformSafe } from '../../engine/geometry.js';
import { rng, clamp, smoothstep, TAU } from '../../engine/math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const flat = (g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('normal'); n.computeVertexNormals(); return n; };
const mesh = (g, m, { pos, rot, scl, cast = true, name } = {}) => { const o = new THREE.Mesh(g, m); if (pos) o.position.set(...pos); if (rot) o.rotation.set(...rot); if (scl) o.scale.set(...scl); o.castShadow = cast; o.receiveShadow = true; if (name) o.name = name; return o; };
const poly = (pts, closed = false) => { const c = new THREE.CurvePath(); const P = closed ? [...pts, pts[0]] : pts; for (let i = 0; i < P.length - 1; i++) c.add(new THREE.LineCurve3(P[i], P[i + 1])); return c; };
const trim = (pts, r, m, { closed = false, n = null } = {}) => mesh(tube(poly(pts, closed), r, { tubular: n || Math.max(8, pts.length * 6), radial: 8, caps: !closed }), m, { cast: false });
// a shape drawn in the side (z, y) plane, extruded 'depth' across x, outer face at x = xFace (its sign picks the side)
function sidePlate(pts, xFace, depth, m, bevel = 0.012) {
  const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))); const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 24 });
  const sx = Math.sign(xFace); transformSafe(g, new THREE.Matrix4().set(0, 0, sx, xFace - sx * depth, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1)); return mesh(flat(g), m);
}
// a shape in the (z, y) plane extruded along x from -w/2 to w/2
function acrossX(pts, w, m, bevel = 0.015) {
  const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))); const g = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 40 });
  g.translate(0, 0, -w / 2); transformSafe(g, new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1)); return mesh(flat(g), m);
}

// ---------------------------------------------------------------- prow stations (faceted hexagonal section)
const PROW = [ // z, ridge y, shoulder (w,y), chine (w,y), lower chine (w,y), keel (w,y)
  [-3.25, 0.44, [0.012, 0.44], [0.016, 0.425], [0.014, 0.405], [0.01, 0.39]],
  [-2.7, 0.66, [0.1, 0.645], [0.22, 0.57], [0.2, 0.45], [0.1, 0.37]],
  [-2.05, 0.9, [0.2, 0.88], [0.41, 0.66], [0.4, 0.49], [0.2, 0.35]],
  [-1.3, 1.0, [0.29, 0.985], [0.53, 0.72], [0.5, 0.51], [0.26, 0.34]],
  [-0.46, 1.02, [0.33, 1.005], [0.58, 0.74], [0.55, 0.51], [0.28, 0.34]],
];
function prowStation([z, yR, S, C, L, K]) { // closed loop: ridge, right side down, keel, left side up
  const half = [[0, yR], S, C, L, K]; const pts = half.map(([x, y]) => V(x, y, z)); pts.push(V(0, K[1] - 0.03, z)); for (let i = half.length - 1; i >= 1; i--) pts.push(V(-half[i][0], half[i][1], z)); return pts;
}
const PV = (row, idx, sx = 1) => { const r = PROW[row]; const p = [[0, r[1]], r[2], r[3], r[4], r[5]][idx]; return V(sx * p[0], p[1], r[0]); };

function scratchTex() { // scratched gunmetal: thin random strokes, lighter and smoother than the paint around them, frost speckle
  const c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d'); const r = rng(77);
  x.fillStyle = '#7a7a7a'; x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 2600; i++) { const px = r() * 1024, py = r() * 1024, a = r() * TAU, L = 6 + r() * 70 * (r() < 0.1 ? 3 : 1); const v = r() < 0.5 ? 200 : 40; x.strokeStyle = `rgba(${v},${v},${v},${0.08 + r() * 0.25})`; x.lineWidth = 0.5 + r() * 1.4; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * L, py + Math.sin(a) * L); x.stroke(); }
  for (let i = 0; i < 400; i++) { x.fillStyle = `rgba(230,230,230,${0.05 + r() * 0.15})`; x.beginPath(); x.arc(r() * 1024, r() * 1024, 0.6 + r() * 2.2, 0, TAU); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

function snowflake(size = 0.28, depth = 0.016) {
  const geos = []; const bar = (len, wid, ang, ox = 0, oy = 0, d = depth) => { const g = new THREE.BoxGeometry(len, wid, d); g.translate(len / 2, 0, 0); g.rotateZ(ang); g.translate(ox, oy, 0); geos.push(g.toNonIndexed()); };
  const gem = (r, x, y, d = depth * 1.4) => { const g = new THREE.OctahedronGeometry(r); g.scale(0.7, 1, d / r); g.rotateZ(Math.atan2(y, x) - Math.PI / 2); g.translate(x, y, 0); geos.push(g.toNonIndexed()); };
  for (let k = 0; k < 6; k++) { const a = k * TAU / 6, ux = Math.cos(a), uy = Math.sin(a);
    bar(size, size * 0.085, a, 0, 0, depth * 1.3);
    for (const [f, l, w] of [[0.3, 0.26, 0.05], [0.52, 0.34, 0.05], [0.74, 0.24, 0.045]]) for (const s of [-1, 1]) { bar(size * l, size * w, a + s * 0.8, ux * size * f, uy * size * f);
      gem(size * 0.03, ux * size * f + Math.cos(a + s * 0.8) * size * l, uy * size * f + Math.sin(a + s * 0.8) * size * l); }
    gem(size * 0.09, ux * size * 1.02, uy * size * 1.02); gem(size * 0.05, ux * size * 0.42, uy * size * 0.42); }
  const hub = new THREE.CylinderGeometry(size * 0.15, size * 0.15, depth * 2.2, 6); hub.rotateX(Math.PI / 2); geos.push(hub.toNonIndexed());
  const hub2 = new THREE.CylinderGeometry(size * 0.08, size * 0.08, depth * 3, 6); hub2.rotateX(Math.PI / 2); hub2.rotateZ(Math.PI / 6); geos.push(hub2.toNonIndexed());
  return mergeGeometries(geos.map((g) => { g.deleteAttribute('uv'); return g; }));
}

// steel runner: rectangular bar along a (z, y) path, tapering towards the end of the curl
function runnerGeo(pts, x, w, h, taper = () => 1, n = 220) {
  const c = new THREE.CatmullRomCurve3(pts.map(([z, y]) => V(x, y, z)), false, 'centripetal'); const S = V(1, 0, 0); const pos = [], idx = [];
  for (let i = 0; i <= n; i++) { const u = i / n; const p = c.getPointAt(u), T = c.getTangentAt(u); const P = V().crossVectors(T, S).normalize(); const k = taper(u);
    for (const [a, b] of [[-w / 2, -h / 2 * k], [w / 2, -h / 2 * k], [w / 2, h / 2 * k], [-w / 2, h / 2 * k]]) pos.push(p.x + S.x * a + P.x * b, p.y + S.y * a + P.y * b, p.z + S.z * a + P.z * b); }
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + (k + 1) % 4, cc = a + 4, d = b + 4; idx.push(a, b, cc, b, d, cc); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); const f = flat(g);
  const P = f.attributes.position; const uv = new Float32Array(P.count * 2); for (let i = 0; i < P.count; i++) { uv[i * 2] = P.getZ(i) * 0.5; uv[i * 2 + 1] = P.getY(i) * 0.5; } f.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return { geo: f, curve: c };
}

export function buildSleigh() {
  const root = new THREE.Group(); root.name = 'sleigh';
  const body = new THREE.Group(); root.add(body);
  const scr = scratchTex(); const scrR = scr.clone(); scrR.repeat.set(3, 3); scrR.needsUpdate = true;
  const hullM = new THREE.MeshPhysicalMaterial({ color: 0x4a4e55, metalness: 0.65, roughness: 0.5, roughnessMap: scrR, map: scrR, clearcoat: 0.08, clearcoatRoughness: 0.6, envMapIntensity: 0.8 }); // v15c: worn, matte gunmetal
  const insetM = new THREE.MeshPhysicalMaterial({ color: 0x33363c, metalness: 0.65, roughness: 0.55, roughnessMap: scrR, map: scrR, clearcoat: 0.05, clearcoatRoughness: 0.6 });
  const chrome = mat.chrome(0.16); chrome.envMapIntensity = 0.7; chrome.color.set(0x9a9ea4); /* brushed, tinted: no neon outlines */ const darkChrome = mat.darkChrome();
  const steel = new THREE.MeshPhysicalMaterial({ color: 0xb8bcc2, metalness: 1, roughness: 0.38, roughnessMap: scrR, envMapIntensity: 1.0 });
  const brass = mat.brass(); brass.roughness = 0.32; brass.color.set(0xdc9c42); /* warmer: under the teal sky plain brass read olive */ const copper = mat.copper(); copper.roughness = 0.36; const oldBrass = new THREE.MeshPhysicalMaterial({ color: 0x8a6a2e, metalness: 1, roughness: 0.45, roughnessMap: scrR });
  const fab = tex.fabric(); const fn = fab.normal.clone(); fn.repeat.set(12, 12); fn.needsUpdate = true;
  const velvet = new THREE.MeshPhysicalMaterial({ color: 0x4a0711, roughness: 0.8, metalness: 0, sheen: 1, sheenColor: new THREE.Color(0xff2436), sheenRoughness: 0.38, normalMap: fn, normalScale: new THREE.Vector2(0.45, 0.45) });
  const redLed = mat.emissive(0xff1408, 9); const amber = mat.emissive(0xffa040, 9); const orangeLed = mat.emissive(0xff8a30, 7);
  const dark = new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.55, metalness: 0.3 });
  const M = { hullM, chrome, brass, copper, velvet, redLed, amber, dark, steel };

  // ================================================================ PROW
  body.add(mesh(flat(closedLoft(PROW.map(prowStation))), hullM, { name: 'prow' }));
  for (const sx of [-1, 1]) {
    for (const idx of [1, 2, 3]) body.add(trim(PROW.map((_, r) => PV(r, idx, sx).add(V(sx * 0.004, 0.004, 0))), idx === 2 ? 0.013 : 0.008, chrome)); // chrome on every chine
    // recessed panel insets with chrome borders on the flank facets
    for (const [ra, rb, ia, ib, mg] of [[1, 2, 2, 3, 0.18], [2, 3, 2, 3, 0.12], [3, 4, 2, 3, 0.14], [2, 3, 1, 2, 0.16], [3, 4, 1, 2, 0.12], [1, 2, 1, 2, 0.24]]) {
      const A0 = PV(ra, ia, sx), A1 = PV(ra, ib, sx), B1 = PV(rb, ib, sx), B0 = PV(rb, ia, sx); const c = A0.clone().add(A1).add(B1).add(B0).multiplyScalar(0.25);
      const n = V().subVectors(B0, A0).cross(V().subVectors(A1, A0)).normalize(); if (n.x * sx < 0) n.negate();
      const q = [A0, A1, B1, B0].map((p) => p.clone().lerp(c, mg).addScaledVector(n, 0.006));
      let tri = [q[0], q[1], q[2], q[0], q[2], q[3]]; const nn = V().subVectors(q[1], q[0]).cross(V().subVectors(q[2], q[0])); if (nn.dot(n) < 0) tri = [q[0], q[2], q[1], q[0], q[3], q[2]];
      const g = new THREE.BufferGeometry().setFromPoints(tri); g.computeVertexNormals(); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
      body.add(mesh(g, insetM)); body.add(trim(q, 0.006, chrome, { closed: true, n: 40 }));
    }
    // the stepped chrome strake: along the lower chine from the tip, then a diagonal step up to the chine by the footwell
    const strake = [PV(0, 3, sx), PV(1, 3, sx), PV(2, 3, sx), PV(3, 3, sx), V(sx * 0.535, 0.52, -0.95), V(sx * 0.575, 0.73, -0.62), V(sx * 0.585, 0.74, -0.46), V(sx * 0.585, 0.86, -0.46)].map((p) => p.add(V(sx * 0.012, 0, 0)));
    body.add(trim(strake, 0.024, chrome, { n: 120 }));
    // short recessed red light slits on the upper flank
    for (const [row, f, y, L] of [[1, 0.25, 0.6, 0.16], [1, 0.55, 0.62, 0.1], [3, 0.45, 0.86, 0.15], [3, 0.7, 0.875, 0.09]]) {
      const a = PV(row, 1, sx).lerp(PV(row, 2, sx), 0.5), b = PV(row + 1, 1, sx).lerp(PV(row + 1, 2, sx), 0.5); const p = a.clone().lerp(b, f); const n = V(sx, 0.55, 0).normalize();
      const o = mesh(new THREE.BoxGeometry(0.012, 0.02, L), redLed, { cast: false }); o.position.copy(p).addScaledVector(n, 0.004); o.lookAt(o.position.clone().add(V().subVectors(b, a).normalize())); o.rotateZ(-sx * 0.45); body.add(o); }
  }
  body.add(trim(PROW.map((_, r) => PV(r, 0).add(V(0, 0.006, 0))), 0.012, chrome)); // ridge

  // ================================================================ MACHINE BAY on the prow
  const bay = new THREE.Group(); bay.name = 'bay'; body.add(bay);
  for (const sx of [-1, 1]) {
    bay.add(sidePlate([[-2.1, 0.9], [-2.0, 1.12], [-0.55, 1.22], [-0.48, 1.02], [-0.48, 0.98], [-2.1, 0.86]], sx * 0.36, 0.05, hullM)); // raised bay walls
    bay.add(trim([V(sx * 0.345, 1.13, -2.0), V(sx * 0.345, 1.225, -0.55)], 0.012, chrome));
    // v15c (art director): no roll cage over the bay; the bay is a recess in the wedge, its rim a chrome-edged lip
  }
  bay.add(mesh(new THREE.BoxGeometry(0.74, 0.05, 0.16), hullM, { pos: [0, 1.24, -0.95] })); /* turret beam across the bay rim */
  bay.add(trim([V(-0.37, 1.268, -0.95), V(0.37, 1.268, -0.95)], 0.007, chrome));
  bay.add(mesh(new THREE.BoxGeometry(0.66, 0.02, 1.6), dark, { pos: [0, 1.01, -1.3] }));
  // lantern boxes with glowing vertical bars behind brass slats
  const lantern = (w, h, d, bars, pos, dome) => { const g = new THREE.Group(); g.position.set(...pos); bay.add(g);
    g.add(mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: 0x1a0d04, emissive: 0xff8a20, emissiveIntensity: 1.2, roughness: 0.6 })));
    for (const [fx, fz, fw] of [[0, -1, w], [1, 0, d], [-1, 0, d]]) for (let k = 0; k < bars; k++) { const u = (k + 0.5) / bars - 0.5;
      const b = mesh(new THREE.BoxGeometry(fz ? fw / bars * 0.5 : 0.006, h * 0.8, fz ? 0.006 : fw / bars * 0.5), amber, { cast: false }); b.position.set(fx * (w / 2 + 0.004) + (fz ? u * fw : 0), 0, fz * (d / 2 + 0.004) + (fx ? u * fw : 0)); g.add(b);
      const s = mesh(new THREE.BoxGeometry(fz ? 0.012 : 0.014, h * 0.86, fz ? 0.014 : 0.012), brass); s.position.set(fx * (w / 2 + 0.008) + (fz ? (u + 0.5 / bars) * fw : 0), 0, fz * (d / 2 + 0.008) + (fx ? (u + 0.5 / bars) * fw : 0)); g.add(s); }
    for (const y of [-h / 2, h / 2]) g.add(mesh(rbox(w + 0.04, 0.03, d + 0.04, 0.008), brass, { pos: [0, y, 0] }));
    for (const [cx, cz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.add(mesh(new THREE.BoxGeometry(0.024, h, 0.024), brass, { pos: [cx * w / 2, 0, cz * d / 2] }));
    if (dome) { g.add(mesh(new THREE.SphereGeometry(w * 0.45, 20, 10, 0, TAU, 0, Math.PI / 2), brass, { pos: [0, h / 2 + 0.015, 0] })); g.add(mesh(new THREE.SphereGeometry(0.022, 12, 8), brass, { pos: [0, h / 2 + w * 0.45 + 0.02, 0] })); }
    return g; };
  lantern(0.22, 0.24, 0.2, 5, [-0.14, 1.11, -1.6], true); lantern(0.34, 0.17, 0.19, 7, [0.1, 1.11, -1.2], false);
  // engine: pistons, gears, valves and winding pipes
  for (let k = 0; k < 3; k++) { const x = -0.2 + k * 0.17; bay.add(mesh(lathe([[0.0, 0], [0.06, 0], [0.065, 0.02], [0.055, 0.04], [0.055, 0.2], [0.07, 0.22], [0.07, 0.25], [0.0, 0.26]], 20), k === 1 ? copper : brass, { pos: [x, 1.0, -0.64] })); bay.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8), steel, { pos: [x, 1.3, -0.64] })); }
  const gear = (R, teeth, w, pos, m) => { const s = new THREE.Shape(); for (let i = 0; i <= teeth * 4; i++) { const a = i / (teeth * 4) * TAU; const r = (i % 4 < 2) ? R : R * 0.86; i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
    s.holes.push(new THREE.Path().absarc(0, 0, R * 0.25, 0, TAU, true)); const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }); g.translate(0, 0, -w / 2);
    const o = new THREE.Group(); o.position.set(...pos); o.rotation.y = Math.PI / 2; const gm = mesh(g, m); o.add(gm); bay.add(o); return gm; };
  const gears = [gear(0.11, 16, 0.025, [0.26, 1.18, -0.95], brass), gear(0.07, 11, 0.025, [0.26, 1.33, -1.05], copper), gear(0.09, 14, 0.02, [-0.27, 1.16, -1.05], oldBrass)];
  const pipe = (pts, r, m) => bay.add(mesh(tube(new THREE.CatmullRomCurve3(pts.map((p) => V(...p)), false, 'centripetal'), r, { tubular: 40, radial: 10 }), m));
  pipe([[-0.25, 1.05, -1.9], [-0.25, 1.24, -1.85], [-0.1, 1.3, -1.75], [0.05, 1.27, -1.45], [0.12, 1.22, -1.25]], 0.022, copper);
  pipe([[0.25, 1.05, -1.85], [0.27, 1.28, -1.6], [0.2, 1.36, -1.35], [0.0, 1.33, -1.1], [-0.12, 1.3, -0.8]], 0.018, brass);
  pipe([[-0.3, 1.1, -1.3], [-0.3, 1.32, -1.25], [-0.18, 1.38, -1.0], [-0.05, 1.33, -0.75]], 0.015, copper);
  pipe([[0.06, 1.06, -0.62], [0.1, 1.25, -0.66], [0.25, 1.32, -0.8], [0.3, 1.2, -1.2], [0.3, 1.1, -1.5]], 0.014, oldBrass);
  for (const [x, y, z] of [[-0.1, 1.3, -1.75], [0.2, 1.36, -1.35], [-0.3, 1.32, -1.25]]) { bay.add(mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 16), brass, { pos: [x, y + 0.06, z], rot: [Math.PI / 2, 0, 0] })); bay.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 6), brass, { pos: [x, y + 0.03, z] })); }
  for (const [x, z] of [[0.2, -1.62], [-0.27, -0.72]]) { const dg = new THREE.Group(); dg.position.set(x, 1.27, z); dg.rotation.x = 0.9; bay.add(dg); dg.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 20), brass)); dg.add(mesh(new THREE.CircleGeometry(0.04, 20), mat.emissive(0xffd9a0, 1.4), { pos: [0, 0.016, 0], rot: [-Math.PI / 2, 0, 0], cast: false })); }
  const cowlLight = new THREE.PointLight(0xffa050, 0, 3.5, 2); cowlLight.position.set(0, 1.45, -1.25); body.add(cowlLight);

  // ================================================================ LAUNCHER: twin brass barrels on the canopy's top rail
  const stripes = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#f3ece2'; x.fillRect(0, 0, 64, 256); x.fillStyle = '#b00d14';
    for (let k = -4; k < 12; k++) { x.beginPath(); x.moveTo(0, k * 32); x.lineTo(64, k * 32 + 40); x.lineTo(64, k * 32 + 56); x.lineTo(0, k * 32 + 16); x.fill(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; })();
  const caneM = new THREE.MeshPhysicalMaterial({ map: stripes, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08, emissive: 0xffffff, emissiveMap: stripes, emissiveIntensity: 0.45 });
  const turret = new THREE.Group(); turret.name = 'turret'; turret.position.set(0, 1.29, -0.95); bay.add(turret);
  const BEAM = 1.265; bay.add(mesh(lathe([[0.0, 0], [0.12, 0], [0.12, 0.012], [0.095, 0.03], [0.0, 0.03]], 28), brass, { pos: [0, BEAM, -0.95] })); // collar bolted to the beam
  for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; bay.add(mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 6), darkChrome, { pos: [Math.cos(a) * 0.105, BEAM + 0.016, -0.95 + Math.sin(a) * 0.105], cast: false })); }
  const stand = []; for (const [r, m] of [[0.075, steel], [0.058, chrome]]) { const o = mesh(new THREE.CylinderGeometry(r, r, 1, 24).translate(0, 0.5, 0), m); o.position.set(0, BEAM + 0.02, -0.95); o.userData.noBatch = true; bay.add(o); stand.push(o); }
  const rams = []; for (const sx of [-1, 1]) { const g = new THREE.Group(); g.position.set(sx * 0.2, BEAM + 0.02, -0.95); bay.add(g); g.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.06, 10).translate(0, 0.03, 0), brass));
    const rod = mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 8).translate(0, 0.5, 0), chrome); rod.userData.noBatch = true; g.add(rod); rams.push({ g, rod, sx }); bay.add(mesh(new THREE.BoxGeometry(0.05, 0.03, 0.06), darkChrome, { pos: [sx * 0.2, BEAM - 0.005, -0.95] })); }
  turret.add(mesh(lathe([[0.0, 0], [0.13, 0], [0.14, 0.03], [0.11, 0.06], [0.0, 0.06]], 28), brass));
  const cradle = new THREE.Group(); cradle.position.set(0, 0.12, 0); turret.add(cradle);
  cradle.add(mesh(rbox(0.26, 0.13, 0.3, 0.025), brass)); cradle.add(mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.3, 20).rotateZ(Math.PI / 2), copper, { pos: [0, -0.02, 0.06] }));
  const barrels = []; for (const sx of [-1, 1]) { const b = new THREE.Group(); b.position.set(sx * 0.085, 0.02, -0.08); cradle.add(b);
    b.add(mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.95, 20).rotateX(Math.PI / 2), brass, { pos: [0, 0, -0.45] }));
    for (const z of [-0.2, -0.5, -0.75]) b.add(mesh(new THREE.TorusGeometry(0.047, 0.008, 6, 20), oldBrass, { pos: [0, 0, z] }));
    b.add(mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.13, 20, 1, true).rotateX(Math.PI / 2), caneM, { pos: [0, 0, -0.9] }));
    b.add(mesh(new THREE.TorusGeometry(0.048, 0.011, 8, 24), brass, { pos: [0, 0, -0.97] }));
    b.add(mesh(new THREE.CircleGeometry(0.038, 20), dark, { pos: [0, 0, -0.968], rot: [Math.PI, 0, 0], cast: false }));
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8).scale(1, 1, 2.2), mat.basicGlow(0xffc8b0, 0)); flash.position.set(0, 0, -1.12); b.add(flash); b.userData.flash = flash; barrels.push(b); }
  // ammo drum: six candy canes visible in its chambers, a feed pawl and a breech block
  const drum = new THREE.Group(); drum.position.set(0, 0.12, 0.1); cradle.add(drum);
  drum.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.2, 20, 1, true).rotateZ(Math.PI / 2), brass)); for (const x of [-0.1, 0.1]) drum.add(mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.012, 20).rotateZ(Math.PI / 2), brass, { pos: [x, 0, 0] }));
  for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; const y = Math.cos(a) * 0.075, z = Math.sin(a) * 0.075;
    drum.add(mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.26, 12).rotateZ(Math.PI / 2), caneM, { pos: [0, y, z], cast: false }));
    const hook = new THREE.CatmullRomCurve3([V(0.12, 0, 0), V(0.19, 0, 0), V(0.235, 0.025 * Math.cos(a), 0.025 * Math.sin(a)), V(0.23, 0.06 * Math.cos(a), 0.06 * Math.sin(a)), V(0.2, 0.072 * Math.cos(a), 0.072 * Math.sin(a))]);
    drum.add(mesh(tube(hook, 0.022, { tubular: 20, radial: 10, normUV: true }), caneM, { pos: [0, y, z], cast: false })); }
  cradle.add(mesh(rbox(0.05, 0.05, 0.07, 0.01), steel, { pos: [0.125, 0.13, 0.1] })); cradle.add(mesh(new THREE.BoxGeometry(0.24, 0.05, 0.08), oldBrass, { pos: [0, 0.03, 0.22] }));

  // ================================================================ FOOTWELL + STEPS
  body.add(mesh(new THREE.BoxGeometry(1.16, 0.36, 0.92), hullM, { pos: [0, 0.54, 0] }));
  for (let k = 0; k < 15; k++) body.add(mesh(new THREE.BoxGeometry(1.06, 0.012, 0.03), steel, { pos: [0, 0.728, -0.4 + k * 0.057], cast: false })); // grating
  body.add(mesh(new THREE.BoxGeometry(1.06, 0.006, 0.86), dark, { pos: [0, 0.716, 0] }));
  for (const sx of [-1, 1]) { body.add(sidePlate([[-0.48, 0.36], [-0.48, 0.86], [0.46, 0.86], [0.46, 0.36]], sx * 0.62, 0.06, hullM)); body.add(trim([V(sx * 0.625, 0.86, -0.46), V(sx * 0.625, 0.86, 0.46)], 0.018, chrome));
    const st = new THREE.Group(); st.position.set(sx * 0.82, 0.5, -0.02); body.add(st); // outboard grated step on a chrome frame
    st.add(mesh(rbox(0.34, 0.045, 0.62, 0.012), steel)); for (let k = 0; k < 9; k++) st.add(mesh(new THREE.BoxGeometry(0.3, 0.012, 0.022), dark, { pos: [0, 0.024, -0.26 + k * 0.065], cast: false }));
    st.add(trim([V(-0.17, 0.03, -0.31), V(0.17, 0.03, -0.31), V(0.17, 0.03, 0.31), V(-0.17, 0.03, 0.31)], 0.012, chrome, { closed: true }));
    st.add(mesh(new THREE.BoxGeometry(0.06, 0.16, 0.06), steel, { pos: [-sx * 0.15, 0.08, -0.22] })); st.add(mesh(new THREE.BoxGeometry(0.06, 0.16, 0.06), steel, { pos: [-sx * 0.15, 0.08, 0.22] })); }
  body.add(mesh(new THREE.BoxGeometry(1.0, 0.025, 0.02), orangeLed, { pos: [0, 0.79, 0.47], cast: false }));
  const footLight = new THREE.PointLight(0xff9040, 0.6, 1.6, 2); footLight.position.set(0, 0.85, 0.3); body.add(footLight);

  // ================================================================ SEAT SHELL
  body.add(mesh(new THREE.BoxGeometry(1.5, 0.5, 1.85), hullM, { pos: [0, 0.6, 1.38] }));
  for (const sx of [-1, 1]) body.add(mesh(new THREE.BoxGeometry(0.3, 0.2, 1.7), hullM, { pos: [sx * 0.62, 0.4, 1.38], rot: [0, 0, sx * 0.5] }));
  const SIDE = [[0.46, 0.62], [0.62, 0.42], [2.22, 0.42], [2.32, 0.56], [2.32, 1.36], [2.25, 1.5], [2.25, 2.12], [2.16, 2.36], [2.04, 2.33], [1.94, 2.1], [1.8, 1.82], [1.6, 1.56], [1.42, 1.45], [0.6, 1.42], [0.46, 1.33]];
  for (const sx of [-1, 1]) {
    body.add(sidePlate(SIDE, sx * 0.9, 0.07, hullM));
    const rim = [[0.46, 0.62], [0.46, 1.33], [0.6, 1.42], [1.42, 1.45], [1.6, 1.56], [1.8, 1.82], [1.94, 2.1], [2.04, 2.33], [2.16, 2.36], [2.25, 2.12], [2.25, 1.5], [2.32, 1.36], [2.32, 0.56]].map(([z, y]) => V(sx * 0.905, y, z));
    body.add(trim(rim, 0.022, chrome, { n: 160 })); body.add(trim(rim.map((p) => p.clone().setX(sx * 0.83)), 0.014, chrome, { n: 160 }));
    for (const q of [[[0.75, 0.52], [1.62, 0.52], [1.62, 1.28], [0.75, 1.28]], [[1.72, 0.52], [2.2, 0.52], [2.2, 1.0], [1.72, 1.0]], [[1.72, 1.08], [2.2, 1.08], [2.2, 1.3], [1.72, 1.3]]]) {
      body.add(trim(q.map(([z, y]) => V(sx * 0.912, y, z)), 0.008, chrome, { closed: true, n: 48 }));
      const cz = (q[0][0] + q[1][0]) / 2, cy = (q[0][1] + q[2][1]) / 2; body.add(sidePlate(q.map(([z, y]) => [cz + (z - cz) * 0.95, cy + (y - cy) * 0.9]), sx * 0.915, 0.006, insetM, 0)); }
    body.add(mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.03, 6).rotateZ(Math.PI / 2), darkChrome, { pos: [sx * 0.93, 0.9, 1.18] }));
    body.add(mesh(snowflake(0.3), chrome, { pos: [sx * 0.955, 0.9, 1.18], rot: [0, sx * Math.PI / 2, 0] }));
    for (const [z, y] of [[1.86, 1.2], [2.05, 1.2]]) body.add(mesh(new THREE.BoxGeometry(0.01, 0.02, 0.13), redLed, { pos: [sx * 0.918, y, z], cast: false }));
    body.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.2, 12).rotateX(Math.PI / 2), chrome, { pos: [sx * 0.97, 1.05, 2.05] }));
    body.add(mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.1, 14).rotateX(Math.PI / 2), brass, { pos: [sx * 0.97, 1.05, 2.68] }));
    for (const z of [1.55, 2.3]) body.add(mesh(new THREE.BoxGeometry(0.06, 0.05, 0.05), darkChrome, { pos: [sx * 0.94, 1.05, z] }));
    for (let k = 0; k < 9; k++) body.add(mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 6).rotateZ(Math.PI / 2), darkChrome, { pos: [sx * 0.913, 0.47, 0.75 + k * 0.17], cast: false }));
  }
  const BACK = [[1.5, 0.98], [1.58, 1.3], [1.72, 1.66], [1.88, 1.98], [2.02, 2.28], [2.12, 2.3], [2.0, 2.02], [1.86, 1.7], [1.72, 1.34], [1.64, 0.98]];
  body.add(acrossX(BACK, 1.72, hullM));
  body.add(trim([V(-0.86, 2.31, 2.07), V(0.86, 2.31, 2.07)], 0.022, chrome));
  for (const [y0, y1] of [[1.05, 1.6], [1.68, 2.18]]) for (const sx of [-1, 1]) { // inset panels on the back of the shell, following its rake
    const zAt = (y) => 1.64 + (y - 0.98) * (2.12 - 1.64) / (2.3 - 0.98) + 0.012; const q = [V(sx * 0.1, y0, zAt(y0)), V(sx * 0.78, y0, zAt(y0)), V(sx * 0.78, y1, zAt(y1)), V(sx * 0.1, y1, zAt(y1))];
    body.add(trim(q, 0.007, chrome, { closed: true, n: 40 })); }
  for (const sx of [-1, 1]) body.add(mesh(new THREE.BoxGeometry(0.16, 0.02, 0.01), redLed, { pos: [sx * 0.45, 1.86, 2.03], rot: [-0.35, 0, 0], cast: false }));
  const backCurve = new THREE.CatmullRomCurve3([[1.46, 1.0], [1.53, 1.3], [1.67, 1.66], [1.83, 1.98], [1.95, 2.2]].map(([z, y]) => V(0, y, z)), false, 'centripetal');
  for (let k = 0; k < 10; k++) { const x = -0.72 + 1.44 * k / 9; const pts = []; for (let i = 0; i <= 20; i++) { const p = backCurve.getPointAt(i / 20); pts.push(V(x, p.y, p.z)); }
    body.add(mesh(tube(new THREE.CatmullRomCurve3(pts), (t) => 0.074 * (0.82 + 0.18 * Math.sin(Math.PI * Math.min(1, 0.1 + t * 1.2))) * (1 - 0.16 * Math.exp(-((((t * 7) % 1 - 0.5) / 0.07) ** 2))), { tubular: 120, radial: 14 }), velvet)); }
  for (let k = 0; k < 9; k++) body.add(mesh(new THREE.CapsuleGeometry(0.085, 0.82, 6, 14).rotateX(Math.PI / 2), velvet, { pos: [-0.7 + 1.4 * k / 8, 1.04, 1.0] }));
  body.add(mesh(new THREE.CapsuleGeometry(0.075, 1.42, 6, 16).rotateZ(Math.PI / 2), velvet, { pos: [0, 1.02, 0.52] }));
  for (let k = 0; k < 12; k++) body.add(mesh(new THREE.CapsuleGeometry(0.045, 0.16, 4, 10), velvet, { pos: [-0.72 + 1.44 * k / 11, 0.88, 0.5] }));
  body.add(mesh(new THREE.BoxGeometry(1.58, 0.12, 1.05), dark, { pos: [0, 0.92, 1.0] }));
  for (const sx of [-1, 1]) body.add(mesh(new THREE.CapsuleGeometry(0.07, 0.75, 6, 12).rotateX(Math.PI / 2), velvet, { pos: [sx * 0.77, 1.28, 0.95], scl: [0.8, 1.6, 1] }));

  // ================================================================ RUNNERS + STRUTS
  const RP = [[2.82, 0.34], [2.66, 0.14], [2.4, 0.045], [1.6, 0.0], [-1.5, 0.0], [-2.55, 0.0], [-2.98, 0.05], [-3.28, 0.22], [-3.44, 0.5], [-3.4, 0.82], [-3.24, 1.05], [-3.02, 1.17]];
  for (const sx of [-1, 1]) {
    const { geo, curve } = runnerGeo(RP, sx * 0.74, 0.13, 0.14, (u) => (u < 0.64 ? 1 : (1 + 1.6 * Math.pow(Math.sin(Math.PI * clamp((u - 0.64) / 0.3, 0, 1)), 0.8)) * (1 - 0.92 * smoothstep(0.86, 1, u))), 320); /* flat blade; the curl swells into a crescent and ends in a point */
    body.add(mesh(geo, steel, { name: 'runner' }));
    const slot = []; for (let i = 0; i <= 12; i++) slot.push(curve.getPointAt(0.7 + i * 0.012).add(V(-sx * 0.068, 0, 0))); body.add(trim(slot, 0.011, redLed, { n: 30 }));
    const slot2 = []; for (let i = 0; i <= 10; i++) slot2.push(curve.getPointAt(0.53 + i * 0.008).add(V(sx * 0.068, 0.004, 0))); body.add(trim(slot2, 0.009, redLed, { n: 24 }));
    for (const [zb, zt, xt, yt] of [[-2.15, -1.92, 0.42, 0.5], [-0.25, 0.0, 0.5, 0.42], [1.5, 1.75, 0.66, 0.36]]) { // I-beam struts leaning back
      const a = V(sx * 0.74, 0.07, zb), b = V(sx * xt, yt, zt); const L = a.distanceTo(b); const g = new THREE.Group(); g.position.copy(a).add(b).multiplyScalar(0.5); g.quaternion.setFromUnitVectors(V(0, 1, 0), V().subVectors(b, a).normalize()); body.add(g);
      for (const fz of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.06, L, 0.045), steel, { pos: [0, 0, fz * 0.085] }));
      g.add(mesh(new THREE.BoxGeometry(0.03, L * 0.92, 0.13), dark)); for (const e of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.075, 0.05, 0.22), steel, { pos: [0, e * (L / 2 - 0.03), 0] })); }
  }
  for (const z of [-1.95, 1.62]) body.add(mesh(new THREE.BoxGeometry(1.0, 0.05, 0.08), steel, { pos: [0, 0.34, z] }));

  // ================================================================ CONSOLE (joystick + arming lever) by the right knee
  const console_ = new THREE.Group(); console_.position.set(0.06, 0.73, 0.66); body.add(console_); /* reach-checked from the right shoulder */
  console_.add(mesh(lathe([[0.0, 0], [0.07, 0], [0.075, 0.03], [0.045, 0.06], [0.04, 0.48], [0.06, 0.5], [0.06, 0.54], [0.0, 0.55]], 20), brass));
  const stick = new THREE.Group(); stick.position.set(0, 0.55, 0); console_.add(stick);
  stick.add(mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.12, 12).translate(0, 0.06, 0), darkChrome)); stick.add(mesh(new THREE.CapsuleGeometry(0.022, 0.07, 4, 12).translate(0, 0.15, 0), dark));
  const fireBtn = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.012, 12), mat.emissive(0xff2010, 2.5), { pos: [0, 0.2, -0.01] }); stick.add(fireBtn);
  const lever = new THREE.Group(); lever.position.set(0.09, 0.47, 0); console_.add(lever);
  lever.add(mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.2, 10).translate(0, 0.1, 0), chrome)); lever.add(mesh(new THREE.SphereGeometry(0.026, 14, 10), mat.emissive(0xb00d14, 0.6), { pos: [0, 0.205, 0] }));
  console_.add(mesh(new THREE.BoxGeometry(0.05, 0.02, 0.14), brass, { pos: [0.09, 0.47, 0] }));

  // ================================================================ chain anchors (brass eyes) + the sack of presents
  root.userData.anchors = [V(-0.3, 0.9, -2.14), V(0.3, 0.9, -2.14)];
  for (const sx of [-1, 1]) { body.add(mesh(new THREE.TorusGeometry(0.035, 0.011, 8, 18), brass, { pos: [sx * 0.31, 0.9, -2.12], rot: [0, Math.PI / 2, 0] })); body.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.04, 10).rotateZ(Math.PI / 2), brass, { pos: [sx * 0.29, 0.9, -2.1] })); }
  const sack = buildSack(); sack.position.set(0.42, 1.1, 1.0); body.add(sack);
  Object.assign(root.userData, { stand, rams, body, turret, cradle, barrels, cowlLight, sack, materials: M, caneM, stripes, seat: V(-0.28, 1.11, 1.02), stick, lever, fireBtn, console: console_, drum, gears });
  return root;
}

// the sack: an open velvet bag with a rolled lip and a drawstring; the presents sit INSIDE its mouth (their footprints, even
// tilted by the jostle, stay within the lip's radius: they ride and rattle, they never poke through the cloth)
function buildSack() {
  const g = new THREE.Group(); const r = rng(9);
  const prof = []; for (let i = 0; i <= 24; i++) { const t = i / 24; const y = t * 0.6; const rad = 0.29 * Math.sin(Math.min(1, t / 0.82) * Math.PI * 0.6 + 0.28) + 0.02; prof.push([Math.max(rad, 0.03), y]); }
  const geo = lathe(prof, 48); const P = geo.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); const a = Math.atan2(z, x); const k = 1 + (0.06 * Math.sin(a * 5 + y * 9) + 0.035 * Math.sin(a * 11 - y * 17) + 0.02 * Math.sin(a * 23 + y * 31)) * smoothstep(0.05, 0.3, y) * (1 - 0.6 * smoothstep(0.5, 0.6, y)); P.setXYZ(i, x * k, y, z * k * 0.9); } geo.computeVertexNormals();
  const fab = tex.fabric(); const fn = fab.normal.clone(); fn.repeat.set(6, 3); fn.needsUpdate = true;
  const cloth = new THREE.MeshPhysicalMaterial({ color: 0x7a0c12, roughness: 0.85, sheen: 0.9, sheenColor: new THREE.Color(0xff4a40), sheenRoughness: 0.45, normalMap: fn, normalScale: new THREE.Vector2(0.6, 0.6), side: THREE.DoubleSide });
  g.add(mesh(geo, cloth));
  const lipR = prof[prof.length - 1][0]; g.add(mesh(new THREE.TorusGeometry(lipR, 0.028, 10, 40).rotateX(Math.PI / 2).scale(1, 1, 0.9), cloth, { pos: [0, 0.6, 0] })); // rolled lip
  g.add(mesh(new THREE.TorusGeometry(lipR + 0.02, 0.009, 6, 40).rotateX(Math.PI / 2).scale(1, 1, 0.9), mat.gold(), { pos: [0, 0.57, 0] })); // drawstring
  for (const a of [0.4, 0.75]) { const cord = new THREE.CatmullRomCurve3([V(Math.cos(a) * (lipR + 0.02), 0.57, Math.sin(a) * (lipR + 0.02) * 0.9), V(Math.cos(a) * 0.34, 0.45, Math.sin(a) * 0.3), V(Math.cos(a) * 0.36, 0.3, Math.sin(a) * 0.32)]); g.add(mesh(tube(cord, 0.008, { tubular: 16, radial: 6 }), mat.gold())); g.add(mesh(new THREE.SphereGeometry(0.02, 10, 8), mat.gold(), { pos: [Math.cos(a) * 0.36, 0.29, Math.sin(a) * 0.32] })); }
  const paper = (c1, c2, kind) => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = c1; x.fillRect(0, 0, 128, 128); x.fillStyle = c2;
    if (kind === 0) for (let k = 0; k < 8; k++) { x.beginPath(); x.moveTo(k * 32 - 64, 0); x.lineTo(k * 32 - 48, 0); x.lineTo(k * 32 + 80, 128); x.lineTo(k * 32 + 64, 128); x.fill(); }
    else if (kind === 1) for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { x.beginPath(); x.arc(i * 22 + (j % 2) * 11 + 6, j * 22 + 6, 4, 0, TAU); x.fill(); }
    else for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const cx = i * 32 + 16, cy = j * 32 + 16; x.save(); x.translate(cx, cy); for (let k = 0; k < 6; k++) { x.rotate(TAU / 6); x.fillRect(-1, 0, 2, 10); } x.restore(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  const gifts = [];
  for (const [w, h, d, x, y, z, ry, c1, c2, kind] of [[0.18, 0.16, 0.16, 0.03, 0.5, 0.08, 0.3, '#1e6b3a', '#e8d9a0', 0], [0.15, 0.13, 0.14, -0.08, 0.63, -0.07, 0.8, '#d4b060', '#8a1418', 1], [0.12, 0.16, 0.12, 0.1, 0.6, -0.08, -0.4, '#2a4a9a', '#e8e2d6', 2], [0.11, 0.1, 0.11, 0.04, 0.64, 0.09, 1.2, '#e8e2d6', '#b8121a', 0]]) {
    const box = new THREE.Group(); box.position.set(x, y, z); box.rotation.y = ry; g.add(box); const pm = new THREE.MeshPhysicalMaterial({ map: paper(c1, c2, kind), roughness: 0.4, clearcoat: 0.6 });
    box.add(mesh(rbox(w, h, d, 0.01), pm)); box.add(mesh(new THREE.BoxGeometry(w * 1.02, h * 1.02, Math.min(w, d) * 0.16), mat.gold())); box.add(mesh(new THREE.BoxGeometry(Math.min(w, d) * 0.16, h * 1.02, d * 1.02), mat.gold()));
    for (const s of [-1, 1]) box.add(mesh(new THREE.TorusGeometry(0.026, 0.008, 8, 18).scale(1, 0.6, 1), mat.gold(), { pos: [s * 0.022, h / 2 + 0.012, 0], rot: [0, 0, s * 0.5] })); // bow
    gifts.push({ box, y, rx: 0, rz: 0, ph: gifts.length * 1.9 }); }
  g.userData.gifts = gifts; return g;
}

// state of the sleigh at time t: launcher deployment (0..1), barrel recoil/flash, lever, stick, drum, gears
export function poseSleigh(S, { deploy = 0, pitch = 0, recoil = [0, 0], flash = [0, 0], glow = 1, lever = 0, stick = [0, 0], press = 0, drum = 0, t = 0 }) {
  const U = S.userData; const k = smoothstep(0, 1, deploy);
  U.lever.rotation.x = -0.6 + 1.1 * lever; /* pulled back towards Santa */ U.stick.rotation.set(stick[0], 0, stick[1]); U.fireBtn.position.y = 0.2 - 0.005 * press; U.drum.rotation.x = drum;
  U.turret.position.y = 1.29 + 0.29 * k; /* stowed low in the bay; muzzles at y 1.72 when deployed (film: MUZ) */
  { const top = U.turret.position.y - 1.285; U.stand[0].scale.y = Math.max(0.01, Math.min(top, 0.06 + 0.5 * top)); U.stand[1].scale.y = Math.max(0.01, top); // sleeves telescope under the turret base
    for (const r of U.rams) { const a = new THREE.Vector3(r.sx * 0.2, 1.285, -0.95), b = new THREE.Vector3(r.sx * 0.12, U.turret.position.y + 0.02, -0.95); const d = b.clone().sub(a); r.g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()); r.rod.scale.y = Math.max(0.01, d.length()); } } U.cradle.rotation.x = -0.02 + pitch * k;
  U.barrels.forEach((b, i) => { b.position.z = -0.08 + 0.12 * recoil[i]; b.userData.flash.material.opacity = flash[i]; b.userData.flash.scale.setScalar(0.6 + flash[i]); b.userData.flash.visible = flash[i] > 0.01; });
  U.gears.forEach((g, i) => { g.rotation.z = t * (i === 1 ? -2.3 : 1.6) * (0.4 + 0.6 * k); });
  U.cowlLight.intensity = 1.6 * glow;
  for (const G of U.sack.userData.gifts) { const j = Math.sin(t * TAU * 4.7 + G.ph); G.box.position.y = G.y + 0.012 * Math.abs(Math.sin(t * TAU * 2.35 + G.ph)); G.box.rotation.x = 0.05 * j; G.box.rotation.z = 0.05 * Math.sin(t * TAU * 3.1 + G.ph * 1.3); } // presents rattle with the gallop, inside the lip
}
