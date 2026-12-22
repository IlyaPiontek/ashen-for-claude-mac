// SLAY RIDE — a reindeer, built in code: lofted barrel with a pale shaggy neck mane and a white rump, a long head with
// furred muzzle, big branching antlers (main beam + brow, bez and crown tines), jointed legs (front: upper arm, forearm,
// cannon; hind: thigh, gaskin, cannon) on cloven hooves, a red-leather-and-chrome harness with bells to match the sleigh.
// poseReindeer() runs a stylised flying gallop (rotary footfall order) from a phase: a pure function of time.
// Local frame: forward -z, up +y, origin at the centre of the barrel.
import * as THREE from 'three';
import { tex } from '../../engine/textures.js';
import { mat } from '../../engine/materials.js';
import { closedLoft, superSection, tube, lathe, rbox, displaceSmooth } from '../../engine/geometry.js';
import { rng, clamp, smoothstep, snoise1, TAU } from '../../engine/math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mesh = (g, m, { pos, rot, scl, cast = true } = {}) => { const o = new THREE.Mesh(g, m); if (pos) o.position.set(...pos); if (rot) o.rotation.set(...rot); if (scl) o.scale.set(...scl); o.castShadow = cast; o.receiveShadow = true; return o; };
const J = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
const limb = (r0, r1, len, m, seg = 18, k = 1) => { const P = []; const n = 5; for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI / 2; P.push([Math.max(1e-4, r1 * Math.cos(a)), -len + r1 * Math.sin(a)]); }
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; P.push([Math.max(1e-4, r0 * Math.cos(a)), r0 * Math.sin(a) * 0.6]); } const g = lathe(P, seg); if (k !== 1) g.scale(k, 1, 1); return mesh(g, m); };
// paint vertex colours from a function of the local position
function paint(g, f) { const P = g.attributes.position; const c = new Float32Array(P.count * 3); for (let i = 0; i < P.count; i++) { const col = f(P.getX(i), P.getY(i), P.getZ(i)); c.set(col, i * 3); } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; }
const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const hex = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
function shag(g, amp, seed) { // fur silhouette: smooth displacement along welded normals (engine displaceSmooth: no facets)
  return displaceSmooth(g, (x, y, z) => amp * (Math.sin(x * 61 + seed) * Math.sin(y * 47 + z * 23 + seed * 2) + 0.6 * Math.sin(z * 97 - x * 13))); }

let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  const fab = tex.fabric(); const nm = fab.normal.clone(); nm.repeat.set(18, 18); nm.needsUpdate = true;
  const fur = (o) => new THREE.MeshPhysicalMaterial(Object.assign({ roughness: 0.72, sheen: 0.3, sheenRoughness: 0.5, clearcoat: 0.08, clearcoatRoughness: 0.5, normalMap: nm, normalScale: new THREE.Vector2(0.6, 0.6) }, o)); // v15c: sleek dark coat with highlights (concept), not grey fuzz
  SHARED = {
    coat: fur({ color: 0xffffff, vertexColors: true, sheenColor: new THREE.Color(0x6a5040) }),
    leg: fur({ color: 0x140f0c, sheenColor: new THREE.Color(0x4a3a2c) }),
    mane: fur({ color: 0x4a3a2c, sheen: 0.35, sheenColor: new THREE.Color(0x8a7460), roughness: 0.9, clearcoat: 0 }),
    hoof: new THREE.MeshPhysicalMaterial({ color: 0x14110e, roughness: 0.35, clearcoat: 0.4 }),
    nose: new THREE.MeshPhysicalMaterial({ color: 0x1c1512, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.2 }),
    eye: new THREE.MeshPhysicalMaterial({ color: 0x1a0600, emissive: 0xff8a24, emissiveIntensity: 6, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.0 }), // glowing amber eyes (concept)
    antler: new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.55, clearcoat: 0.15 }),
    leather: new THREE.MeshPhysicalMaterial({ color: 0x5e0c12, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.3 }), enamel: new THREE.MeshPhysicalMaterial({ color: 0x9a0d14, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1, emissive: 0xff1208, emissiveIntensity: 0.9 }),
    chrome: mat.chrome(0.08), gold: mat.gold(),
  };
  return SHARED;
}

function antler(sx, r) {
  const geos = []; const k = r.range(0.92, 1.08);
  const beam = [V(0, 0, 0), V(sx * 0.07, 0.14, 0.07), V(sx * 0.17, 0.33, 0.1), V(sx * 0.23, 0.52, 0.0), V(sx * 0.2, 0.68, -0.13), V(sx * 0.14, 0.76, -0.2)].map((p) => p.multiplyScalar(k));
  const B = new THREE.CatmullRomCurve3(beam, false, 'centripetal'); geos.push(tube(B, (t) => 0.03 * (1 - t * 0.7), { tubular: 30, radial: 10 }));
  const tine = (u, dir, len, rad = 0.016) => { const p = B.getPointAt(u); const pts = [p.clone(), p.clone().add(V(dir[0] * len * 0.5, dir[1] * len * 0.5, dir[2] * len * 0.5)), p.clone().add(V(dir[0] * len, dir[1] * len + len * 0.25, dir[2] * len))];
    geos.push(tube(new THREE.CatmullRomCurve3(pts), (t) => rad * (1 - t * 0.75), { tubular: 12, radial: 8 })); };
  tine(0.06, [sx * 0.15, 0.25, -0.95], 0.2, 0.017);      // brow tine, forward over the face
  tine(0.14, [sx * 0.3, 0.3, -0.9], 0.17, 0.015);        // bez
  tine(0.45, [sx * 0.2, 0.4, -0.85], 0.16);              // rear tines
  tine(0.62, [sx * 0.45, 0.6, -0.5], 0.14);
  tine(0.78, [sx * 0.2, 0.7, -0.6], 0.13); tine(0.9, [sx * 0.6, 0.5, -0.3], 0.1, 0.012);
  const g = THREE.BufferGeometryUtils ? null : null;
  const merged = (() => { const list = geos.map((x) => x.index ? x.toNonIndexed() : x); let n = 0; list.forEach((x) => (n += x.attributes.position.count)); const P = new Float32Array(n * 3), N = new Float32Array(n * 3); let o = 0;
    list.forEach((x) => { P.set(x.attributes.position.array, o * 3); N.set(x.attributes.normal.array, o * 3); o += x.attributes.position.count; });
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.BufferAttribute(N, 3)); return G; })();
  return paint(merged, (x, y) => mix3(hex(0x4a3a2c), hex(0xd8c7a6), smoothstep(0.02, 0.5, y)));
}

export function buildReindeer(seed = 1) {
  const S = shared(); const r = rng(seed * 31 + 7);
  const root = new THREE.Group(); root.name = 'reindeer';
  const body = J(root); // pitch / bob
  const dark = hex(0x110b08), brown = hex(0x2a1c14), pale = hex(0x5c4a3a), belly = hex(0x3a2b22), white = hex(0x7c6c5a); // darker coats, after the concept
  const tone = r.range(0.85, 1.1);
  // barrel: haunch, tucked waist, deep ribcage, withers, chest (ellipse centres move so the top line and belly line read)
  const secs = [[0.76, 0.1, 0.13, 0.1], [0.66, 0.19, 0.24, 0.06], [0.48, 0.235, 0.3, 0.03], [0.24, 0.205, 0.26, 0.04], [0.02, 0.215, 0.29, 0.0], [-0.22, 0.23, 0.33, -0.02], [-0.44, 0.215, 0.34, 0.02], [-0.6, 0.18, 0.29, 0.0], [-0.7, 0.12, 0.2, 0.04], [-0.75, 0.06, 0.1, 0.08]];
  const bg = closedLoft(secs.map(([z, a, b, y]) => superSection(z, a, b, 2.15, 44, { yOff: y })));
  paint(bg, (x, y, z) => { let c = mix3(belly, brown, smoothstep(-0.24, 0.02, y)); c = mix3(c, pale, smoothstep(-0.4, -0.66, z) * smoothstep(-0.12, 0.18, y) * 0.65); c = mix3(c, white, smoothstep(0.66, 0.78, z) * smoothstep(-0.05, 0.12, y) * 0.75); c = mix3(c, dark, smoothstep(0.12, 0.3, y) * 0.25); return c.map((v) => v * tone); });
  body.add(mesh(shag(bg, 0.006, seed), S.coat));
  // shoulder and haunch masses: the legs grow out of the body, not from under it
  for (const sx of [-1, 1]) { const sh = closedLoft([[-0.62, 0.03, 0.05], [-0.55, 0.085, 0.14], [-0.46, 0.095, 0.18], [-0.35, 0.07, 0.13], [-0.29, 0.03, 0.05]].map(([z, a, b]) => superSection(z, a, b, 2, 24, { xOff: sx * 0.14, yOff: -0.08 })));
    paint(sh, (x, y) => mix3(dark, brown, smoothstep(-0.28, 0.05, y)).map((v) => v * tone)); body.add(mesh(shag(sh, 0.004, seed + sx), S.coat));
    const hh = closedLoft([[0.26, 0.03, 0.05], [0.36, 0.09, 0.15], [0.5, 0.105, 0.19], [0.62, 0.08, 0.14], [0.7, 0.03, 0.05]].map(([z, a, b]) => superSection(z, a, b, 2, 24, { xOff: sx * 0.135, yOff: -0.07 })));
    paint(hh, (x, y, z) => mix3(dark, brown, smoothstep(-0.3, 0.05, y)).map((v) => v * tone)); body.add(mesh(shag(hh, 0.004, seed + 2 * sx), S.coat)); }
  // neck + mane
  const neckC = new THREE.CatmullRomCurve3([V(0, 0.1, -0.5), V(0, 0.3, -0.72), V(0, 0.5, -0.88), V(0, 0.62, -0.96)]);
  const neckSecs = []; for (let i = 0; i <= 10; i++) { const t = i / 10; const p = neckC.getPointAt(t); const a = 0.13 - 0.05 * t, b = 0.17 - 0.07 * t; neckSecs.push(superSection(0, a, b, 2.2, 28).map((q) => { const T = neckC.getTangentAt(t); const qq = new THREE.Quaternion().setFromUnitVectors(V(0, 0, -1), T); return q.applyQuaternion(qq).add(p); })); }
  const ng = closedLoft(neckSecs); paint(ng, (x, y, z) => mix3(pale, brown, smoothstep(0.0, 0.12, y + z * 0.6 + 0.45) * 0.5).map((v) => v * tone)); body.add(mesh(shag(ng, 0.008, seed + 3), S.coat));
  const mane = []; for (let i = 0; i < 9; i++) { const t = 0.1 + i * 0.09; const p = neckC.getPointAt(t); mane.push(V(0, p.y - 0.12, p.z + 0.05)); }
  body.add(mesh(shag(tube(new THREE.CatmullRomCurve3(mane), (t) => 0.075 * (1 - t * 0.5), { tubular: 30, radial: 12 }).scale(1.0, 1.3, 1.0), 0.016, seed + 5), S.mane));
  // head (child of a neck-tip joint so it can bob and turn)
  const headJ = J(body, 0, 0.64, -0.98); const head = J(headJ);
  const hs = [[0.08, 0.07, 0.08, 0.02], [-0.02, 0.09, 0.1, 0.01], [-0.12, 0.085, 0.095, -0.01], [-0.24, 0.068, 0.075, -0.045], [-0.36, 0.066, 0.07, -0.07], [-0.43, 0.055, 0.058, -0.075], [-0.46, 0.03, 0.035, -0.075]];
  const hg = closedLoft(hs.map(([z, a, b, y]) => superSection(z, a, b, 2.2, 28, { yOff: y })));
  paint(hg, (x, y, z) => mix3(brown, dark, smoothstep(-0.1, -0.3, z)).map((v) => v * tone)); head.add(mesh(shag(hg, 0.003, seed + 7), S.coat));
  head.add(mesh(new THREE.SphereGeometry(0.05, 16, 12).scale(1.15, 0.85, 0.75), S.nose, { pos: [0, -0.07, -0.44] }));
  for (const sx of [-1, 1]) {
    head.add(mesh(new THREE.SphereGeometry(0.022, 14, 10), S.eye, { pos: [sx * 0.08, 0.035, -0.12], cast: false }));
    const ear = J(head, sx * 0.08, 0.08, 0.04); ear.rotation.set(0.5, sx * 0.4, sx * 1.15); ear.add(mesh(new THREE.SphereGeometry(0.05, 14, 10).scale(0.45, 1.25, 0.18).translate(0, 0.055, 0), S.coat)); root.userData['ear' + sx] = ear;
    head.add(mesh(antler(sx, r), S.antler, { pos: [sx * 0.04, 0.095, 0.03], scl: [1.1, 1.1, 1.1] }));
  }
  // bridle: noseband, cheek straps, a chrome rosette
  head.add(mesh(new THREE.TorusGeometry(0.075, 0.009, 8, 28).scale(1.0, 1.05, 1), S.leather, { pos: [0, -0.045, -0.27] }));
  for (const sx of [-1, 1]) { head.add(mesh(tube([V(sx * 0.076, -0.045, -0.27), V(sx * 0.094, 0.02, -0.1), V(sx * 0.085, 0.08, 0.04)], 0.008, { tubular: 12, radial: 6 }), S.leather)); head.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.006, 16).rotateZ(Math.PI / 2), S.chrome, { pos: [sx * 0.098, 0.0, -0.12] })); }
  // tail
  body.add(mesh(shag(new THREE.SphereGeometry(0.06, 12, 10).scale(0.7, 1.0, 1.3), 0.01, seed + 9), S.mane, { pos: [0, 0.1, 0.78] }));
  // harness: collar with chrome plate and bells, girth with a chrome saddle plate and side rings, breast straps
  // armoured collar (concept): red leather gorget between two chrome bands, studded, with a chrome-framed red enamel chest plate
  const collar = mesh(new THREE.TorusGeometry(0.158, 0.04, 12, 40).scale(0.95, 1.2, 1.25), S.leather, { pos: [0, 0.2, -0.62], rot: [-0.75, 0, 0] }); body.add(collar);
  for (const dz of [-0.035, 0.035]) body.add(mesh(new THREE.TorusGeometry(0.16, 0.009, 8, 40).scale(0.95, 1.2, 1), S.chrome, { pos: [0, 0.2 + dz * 0.6, -0.62 - dz * 0.75], rot: [-0.75, 0, 0] }));
  for (let k = 0; k < 14; k++) { const a = k / 14 * TAU; const p = V(Math.cos(a) * 0.152 * 0.95, Math.sin(a) * 0.152 * 1.2, 0).applyEuler(new THREE.Euler(-0.75, 0, 0)).add(V(0, 0.2, -0.62)); const n = p.clone().sub(V(0, 0.2, -0.62)).normalize(); body.add(mesh(new THREE.SphereGeometry(0.008, 6, 4), S.chrome, { pos: [p.x + n.x * 0.04, p.y + n.y * 0.04, p.z + n.z * 0.04], cast: false })); }
  body.add(mesh(rbox(0.19, 0.15, 0.03, 0.02), S.chrome, { pos: [0, 0.04, -0.75], rot: [-0.55, 0, 0] })); body.add(mesh(rbox(0.14, 0.1, 0.03, 0.015), S.enamel, { pos: [0, 0.042, -0.762], rot: [-0.55, 0, 0] }));
  const bells = []; for (let k = 0; k < 3; k++) { const b = J(body, (k - 1) * 0.075, 0.02 - Math.abs(k - 1) * 0.02, -0.73); b.add(mesh(new THREE.SphereGeometry(0.024, 14, 10), S.gold, { pos: [0, -0.03, 0] })); bells.push(b); }
  body.add(mesh(new THREE.TorusGeometry(0.02, 0.006, 6, 16), S.chrome, { pos: [0, 0.02, -0.735] }));
  const girth = mesh(superRing(0.238, 0.345, 0.022, 0.07), S.leather, { pos: [0, -0.012, -0.28] }); body.add(girth);
  body.add(mesh(rbox(0.3, 0.035, 0.26, 0.015), S.leather, { pos: [0, 0.33, -0.28] })); body.add(mesh(rbox(0.22, 0.02, 0.17, 0.01), S.chrome, { pos: [0, 0.352, -0.28] })); body.add(mesh(new THREE.SphereGeometry(0.03, 14, 8, 0, TAU, 0, Math.PI / 2), S.chrome, { pos: [0, 0.36, -0.28] }));
  for (const sx of [-1, 1]) body.add(mesh(rbox(0.03, 0.12, 0.09, 0.01), S.chrome, { pos: [sx * 0.24, 0.1, -0.28], rot: [0, 0, sx * 0.25] }));
  const rings = []; for (const sx of [-1, 1]) { const g = J(body, sx * 0.25, 0.0, -0.28); g.add(mesh(new THREE.TorusGeometry(0.03, 0.007, 8, 20).rotateY(Math.PI / 2), S.chrome)); rings.push(g);
    body.add(mesh(tube([V(sx * 0.13, 0.12, -0.7), V(sx * 0.215, 0.06, -0.52), V(sx * 0.245, 0.01, -0.3)], 0.012, { tubular: 14, radial: 6 }), S.leather)); }
  // legs
  const legs = [];
  const mkLeg = (sx, front) => {
    const hip = J(body, sx * 0.13, front ? -0.02 : 0.04, front ? -0.46 : 0.5);
    const L = front ? [0.36, 0.34, 0.3] : [0.42, 0.37, 0.34]; const R = front ? [0.125, 0.066, 0.038] : [0.165, 0.074, 0.04]; // v15c: muscled, not stick legs
    const s1 = J(hip); s1.add(front ? limb(R[0], R[1], L[0], S.coat, 16, 0.8) : limb(R[0], R[1], L[0], S.coat, 16, 0.75));
    s1.children[0].material = S.coat; paint(s1.children[0].geometry, (x, y) => mix3(dark, brown, smoothstep(-L[0], 0, y)).map((v) => v * tone));
    const j2 = J(s1, 0, -L[0], 0); const s2 = J(j2); s2.add(limb(R[1], R[2] * 1.15, L[1], S.leg, 14));
    const j3 = J(s2, 0, -L[1], 0); const s3 = J(j3); s3.add(limb(R[2], R[2] * 1.05, L[2], S.leg, 12));
    s3.add(mesh(new THREE.SphereGeometry(0.048, 12, 8).scale(1, 0.9, 1.15), S.leg, { pos: [0, -L[2] + 0.01, 0] })); // fetlock tuft
    { const kz = front ? -1 : 1; const cap = mesh(new THREE.CylinderGeometry(R[1] * 0.95, R[1] * 0.95, 0.014, 18).rotateX(Math.PI / 2), S.chrome, { pos: [0, 0, kz * (R[1] * 0.92)] }); j2.add(cap); // armoured knee / hock plate
      j2.add(mesh(new THREE.CylinderGeometry(R[1] * 0.42, R[1] * 0.42, 0.016, 14).rotateX(Math.PI / 2), S.enamel, { pos: [0, 0, kz * (R[1] * 0.92 + 0.004)], cast: false })); }
    const hoof = J(s3, 0, -L[2] - 0.02, 0); for (const hx of [-1, 1]) hoof.add(mesh(new THREE.SphereGeometry(0.034, 12, 8, 0, TAU, 0, Math.PI * 0.6).scale(0.75, 1.0, 1.35), S.hoof, { pos: [hx * 0.022, -0.012, -0.012], rot: [Math.PI, 0, 0] }));
    legs.push({ hip, s1, j2, s2, j3, s3, hoof, front, sx });
  };
  mkLeg(-1, true); mkLeg(1, true); mkLeg(-1, false); mkLeg(1, false);
  Object.assign(root.userData, { body, headJ, head, legs, bells, rings, collar, seed, phase0: r() });
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return root;
}
function superRing(a, b, r, w) { // an elliptical band (girth strap) as a lathe-like loft
  const pts = []; for (let i = 0; i < 48; i++) { const t = i / 48 * TAU; const c = Math.cos(t), s = Math.sin(t); pts.push(V(a * Math.sign(c) * Math.pow(Math.abs(c), 2 / 2.15), b * Math.sign(s) * Math.pow(Math.abs(s), 2 / 2.15), 0)); }
  const c = new THREE.CatmullRomCurve3(pts, true); const g = tube(c, r, { tubular: 64, radial: 8, closed: true, caps: false }); g.scale(1, 1, w / r / 2); return g;
}

// flying gallop. p: { phase (cycles), stretch (0..1, extended leap), effort (0..1), t, look (head yaw), earsBack }
export function poseReindeer(R, p) {
  const U = R.userData; const ph = (p.phase + U.phase0 * 0.15) * TAU; const st = p.stretch ?? 0.6; const ef = p.effort ?? 1;
  const offs = { hl: 0.0, hr: 0.12, fr: 0.5, fl: 0.62 };
  U.body.rotation.x = 0.12 * Math.sin(ph + 0.9) * ef; U.body.position.y = 0.09 * Math.sin(ph + 0.4) * ef + 0.025 * Math.sin(2 * ph + 0.5) * ef; // v15c: a bigger bound per stride (the producer: more up and down)
  for (const L of U.legs) {
    const key = (L.front ? 'f' : 'h') + (L.sx < 0 ? 'l' : 'r'); const q = ph + offs[key] * TAU; const s = Math.sin(q), c = Math.cos(q);
    if (L.front) { // reach forward on the stride, fold the knee on the recovery
      L.s1.rotation.x = 0.25 * st + 0.62 * s * ef; L.s2.rotation.x = -0.15 - 1.15 * Math.pow(Math.max(0, -c), 1.4) * ef; L.s3.rotation.x = 0.2 + 0.5 * Math.max(0, -c) * ef;
    } else { // push back, then swing through with hock folded
      L.s1.rotation.x = -0.25 * st + 0.55 * s * ef + 0.25; L.s2.rotation.x = -0.55 - 0.5 * Math.max(0, c) * ef; L.s3.rotation.x = 0.45 + 0.35 * Math.max(0, c) * ef;
    }
    L.hoof.rotation.x = L.front ? -0.3 * Math.max(0, -c) : 0.3 * Math.max(0, c);
  }
  U.headJ.rotation.set(-0.12 - 0.1 * Math.sin(ph + 0.9) * ef, (p.look || 0), 0); // the head counters the body's pitch
  U.head.rotation.set(0.15 + 0.05 * Math.sin(ph + 2.4), 0, 0);
  const eb = p.earsBack ?? 0.6; for (const sx of [-1, 1]) { const e = U['ear' + sx]; if (e) e.rotation.set(0.5 + 0.6 * eb, sx * 0.4, sx * (1.15 - 0.3 * eb) + 0.06 * Math.sin((p.t || 0) * 9 + sx)); }
  U.bells.forEach((b, i) => { b.rotation.x = 0.35 * Math.sin(ph * 2 + i); b.rotation.z = 0.25 * Math.sin(ph * 2 + 1.3 * i); });
}
