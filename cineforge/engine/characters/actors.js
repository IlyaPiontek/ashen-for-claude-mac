// CineForge characters (moved out of scenes/ignition in v14 so every film can use them): hands (marching-cubes glove + pose library), shoe with forefoot flex, car key.
// Actors: the key, a gloved right hand with a jointed rig, and a leather Oxford shoe with trouser leg.
import * as THREE from 'three';
import { dress, hasPhoto } from '../photo.js';
import { mat } from '../materials.js';
import { mesh, group, rbox, box, cyl, capsule, sphere, torus, tube, extrude, loft, superSection, V3, lathe } from '../geometry.js';
import { TAU, deg, lerp } from '../math.js';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';

// ---------------------------------------------------------------- SDF glove
// The glove is ONE implicit surface: capsules for phalanges and thumb, a rounded slab for the palm, a cuff,
// blended with a smooth-min, minus the key head (contact flattens the leather instead of intersecting it).
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
function capsuleSD(px, py, pz, c) {
  const bax = c.bx - c.ax, bay = c.by - c.ay, baz = c.bz - c.az, pax = px - c.ax, pay = py - c.ay, paz = pz - c.az;
  let h = (pax * bax + pay * bay + paz * baz) / c.ll; h = h < 0 ? 0 : h > 1 ? 1 : h;
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h; return Math.sqrt(dx * dx + dy * dy + dz * dz) - (c.ra + (c.rb - c.ra) * h);
}
function roundBoxSD(px, py, pz, hx, hy, hz, r) {
  const qx = Math.abs(px) - hx + r, qy = Math.abs(py) - hy + r, qz = Math.abs(pz) - hz + r;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, Math.max(qy, qz)), 0) - r;
}

// ---------------------------------------------------------------- key
// Key frame: blade along +Z (into the lock), blade flat in the YZ plane, head at negative Z.
export function buildKey() {
  const k = new THREE.Group(); k.name = 'key';
  const nickel = new THREE.MeshPhysicalMaterial({ color: 0xd4d6d8, metalness: 1, roughness: 0.3, envMapIntensity: 1.7 }); // nickel silver
  const prof = [[0, -0.0042], [0.052, -0.0042], [0.058, -0.0012], [0.058, 0.0016]];
  const notch = [[0.052, 0.0016], [0.048, -0.0004], [0.044, 0.0024], [0.04, 0.0002], [0.035, 0.0026], [0.031, -0.0006], [0.026, 0.0022], [0.021, 0.0006], [0.016, 0.0028], [0.011, 0.0004], [0.006, 0.0032], [0.0, 0.0042]];
  const g = extrude([...prof, ...notch], 0.0022, { bevel: 0.0003, bevelSeg: 1 }); g.rotateY(-Math.PI / 2);
  k.add(mesh(g, nickel));
  k.add(mesh(box(0.0006, 0.0018, 0.05), mat.matte(0x6a6c6e, 0.5, 0.9), { pos: [0.0012, -0.0005, 0.026], cast: false })); // milled groove
  k.add(mesh(rbox(0.0034, 0.012, 0.004, 0.001), nickel, { pos: [0, 0, -0.001] })); // shoulder stop
  const head = new THREE.Group(); head.position.z = -0.024; k.add(head);
  head.add(mesh(rbox(0.011, 0.033, 0.042, 0.0052, 4), mat.blackPlastic(0.4, 0x0d0d0e)));
  head.add(mesh(rbox(0.0118, 0.022, 0.026, 0.004, 3), mat.leather(0x2a1a12, 2, 0.4), { pos: [0, 0, -0.002] }));
  // v10 (Fable B7): chrome hoop removed: it poked through the glove and reflected as a disc
  // key ring + small tag
  const ring = new THREE.Group(); ring.position.set(0, -0.004, -0.024); head.add(ring); k.userData.ring = ring; ring.visible = false; // v10 (AD #4): the split ring stood rigid and the thumb passed through it; off until it can hang
  ring.add(mesh(torus(0.014, 0.0011, 8, 48), mat.steelPolished(), { pos: [0, -0.012, -0.004], rot: [0, 0, 0] }));
  const tag = mesh(rbox(0.003, 0.03, 0.018, 0.0015), mat.leather(0x4a2a16, 2, 0.3), { pos: [0, -0.04, -0.004] }); ring.add(tag);
  ring.add(mesh(cyl(0.0012, 0.0012, 0.004, 12).rotateZ(Math.PI / 2), mat.steelPolished(), { pos: [0, -0.027, -0.004] })); // tag eyelet
  { // a second key (house key, brass) hanging off the split ring
    const k2 = new THREE.Group(); k2.position.set(0.0025, -0.025, 0.004); k2.rotation.set(0.35, 0, 0.25); ring.add(k2);
    const brass = mat.brass(); brass.roughness = 0.36;
    const bl = extrude([[0, -0.0035], [0.032, -0.0035], [0.035, 0], [0.032, 0.002], [0.026, 0.0035], [0.022, 0.0015], [0.018, 0.0035], [0.012, 0.001], [0.008, 0.0035], [0, 0.0035]], 0.0018, { bevel: 0.0002, bevelSeg: 1 });
    bl.rotateZ(-Math.PI / 2); k2.add(mesh(bl, brass, { pos: [-0.0009, -0.022, 0] }));
    const hd = new THREE.Shape(); hd.absarc(0, 0, 0.011, 0, TAU, false); hd.holes.push(new THREE.Path().absarc(0, 0.005, 0.0022, 0, TAU, true));
    k2.add(mesh(extrude(hd, 0.0018, { bevel: 0.0003, bevelSeg: 1, curveSeg: 32 }).rotateY(Math.PI / 2), brass, { pos: [-0.0009, -0.01, 0] }));
  }
  return k;
}

// ---------------------------------------------------------------- hand
// Hand frame: wrist at origin, fingers along +Z, back of hand +Y, thumb on +X (right hand).
const FINGERS = [
  { name: 'index', x: 0.03, len: [0.046, 0.028, 0.022], r: 0.0098, z: 0.092 },
  { name: 'middle', x: 0.0095, len: [0.05, 0.032, 0.024], r: 0.0101, z: 0.096 },
  { name: 'ring', x: -0.011, len: [0.047, 0.03, 0.022], r: 0.0096, z: 0.092 },
  { name: 'pinky', x: -0.03, len: [0.037, 0.023, 0.019], r: 0.0086, z: 0.082 },
];
export function buildHand(opts = {}) { // v11: opts.res (marching-cubes grid), opts.sleeve=false (figure gloves: his own coat sleeve meets the cuff)
  const glove = mat.glove(0x1a1411); const seam = mat.matte(0x0a0807, 0.8);
  const h = new THREE.Group(); h.name = 'hand';
  const rig = { fingers: {}, thumb: null };
  // palm: lofted rounded slab for an organic silhouette
  const secs = [];
  const zs = [0.0, 0.02, 0.045, 0.07, 0.088];
  const ws = [0.032, 0.038, 0.043, 0.045, 0.043], hs = [0.017, 0.016, 0.0145, 0.013, 0.012];
  zs.forEach((z, i) => secs.push(superSection(z, ws[i], hs[i], 2.6, 40, { yOff: 0.0 })));
  h.add(mesh(loft(secs), glove));
  h.add(mesh(sphere(0.02, 32, 16), glove, { pos: [0, 0, 0.088], scale: [2.25, 0.62, 0.7] })); // knuckle ridge
  // back-of-hand glove points (3 seams)
  for (const x of [-0.016, 0.0, 0.016]) h.add(mesh(tube([[x * 0.8, 0.0128, 0.02], [x, 0.0126, 0.05], [x * 1.1, 0.0118, 0.08]], 0.0008, { tubular: 16, radial: 6 }), seam, { cast: false }));
  // fingers
  FINGERS.forEach((f) => {
    const base = new THREE.Group(); base.position.set(f.x, 0.0, f.z); h.add(base);
    const joints = []; let parent = base;
    f.len.forEach((L, i) => {
      const j = new THREE.Group(); if (i > 0) j.position.z = f.len[i - 1]; parent.add(j);
      const r = f.r * (1 - i * 0.09);
      const c = capsule(r, Math.max(0.001, L - r * 0.2), 10, 20); c.rotateX(Math.PI / 2); c.translate(0, 0, L / 2 - r * 0.15); c.scale(1.0, 0.86, 1.0);
      j.add(mesh(c, glove)); joints.push(j); parent = j;
      if (i < 2) { const k = new THREE.SphereGeometry(r * 1.04, 20, 12); k.scale(1, 0.9, 1); j.add(mesh(k, glove, { pos: [0, 0, L] })); }
    });
    rig.fingers[f.name] = { base, joints };
  });
  // thumb (metacarpal + 2 phalanges) emerging from the radial side of the palm
  const tb = new THREE.Group(); tb.position.set(0.036, -0.01, 0.012); h.add(tb);
  const tj = []; let tp = tb; const tl = [0.036, 0.032, 0.027], tr = [0.0135, 0.0112, 0.0104];
  tl.forEach((L, i) => { const j = new THREE.Group(); if (i > 0) j.position.z = tl[i - 1]; tp.add(j); const c = capsule(tr[i], L - tr[i] * 0.2, 10, 20); c.rotateX(Math.PI / 2); c.translate(0, 0, L / 2); c.scale(1, 0.88, 1); j.add(mesh(c, glove)); if (i > 0) j.add(mesh(new THREE.SphereGeometry(tr[i] * 1.03, 20, 12), glove)); tj.push(j); tp = j; });
  // thenar web between thumb and palm
  h.add(mesh(new THREE.SphereGeometry(0.024, 24, 16), glove, { pos: [0.026, -0.006, 0.035], scale: [0.85, 0.7, 1.35] }));
  rig.thumb = { base: tb, joints: tj };
  // cuff with snap + jacket sleeve
  h.add(mesh(cyl(0.041, 0.039, 0.035, 40).rotateX(Math.PI / 2), glove, { pos: [0, 0.0, -0.012], scale: [1.08, 0.62, 1] }));
  h.add(mesh(cyl(0.0045, 0.0045, 0.003, 24), mat.chrome(0.1), { pos: [-0.034, 0.012, -0.018], rot: [0, 0, -0.9] }));
  if (opts.sleeve !== false) { const sleeve = mesh(cyl(0.05, 0.056, 0.36, 48, true).rotateX(Math.PI / 2), mat.fabric(0x22252b, 14), { pos: [0, 0.0, -0.205], scale: [1.08, 0.82, 1] });
    h.add(sleeve);
    h.add(mesh(cyl(0.046, 0.046, 0.02, 48, true).rotateX(Math.PI / 2), mat.fabric(0xd8d8d4, 20), { pos: [0, 0, -0.03], scale: [1.06, 0.72, 1] })); }
  h.userData.rig = rig;
  // ---- smooth glove (marching cubes) replaces the visible capsule rig
  const RES = opts.res ?? 144, S = 0.27, C = new THREE.Vector3(0.0, -0.01, 0.075);
  const mc = new MarchingCubes(RES, glove, true, false, RES < 144 ? 150000 : 300000); mc.position.copy(C); mc.scale.setScalar(S / 2); mc.isolation = 80; mc.castShadow = true; mc.receiveShadow = true; mc.userData.noBatch = true; /* v14: rebuilt geometry, never batched */
  h.add(mc); h.userData.mc = mc;
  const rigMeshes = []; h.traverse((o) => { if (o.isMesh && o.material === glove && o !== mc) rigMeshes.push(o); });
  const inv = new THREE.Matrix4(), m = new THREE.Matrix4(), A = new THREE.Vector3(), B = new THREE.Vector3();
  let lastSig = null;
  h.userData.rebuild = (keyBox) => {
    rigMeshes.forEach((o) => (o.visible = false));
    h.updateMatrixWorld(true); inv.copy(h.matrixWorld).invert();
    const caps = [];
    const seg = (j, L, ra, rb) => { m.multiplyMatrices(inv, j.matrixWorld); A.set(0, 0, 0).applyMatrix4(m); B.set(0, 0, L).applyMatrix4(m);
      const c = { ax: A.x, ay: A.y, az: A.z, bx: B.x, by: B.y, bz: B.z, ra, rb }; c.ll = (c.bx - c.ax) ** 2 + (c.by - c.ay) ** 2 + (c.bz - c.az) ** 2 || 1e-9;
      const r = Math.max(ra, rb) + 0.008; c.min = [Math.min(c.ax, c.bx) - r, Math.min(c.ay, c.by) - r, Math.min(c.az, c.bz) - r]; c.max = [Math.max(c.ax, c.bx) + r, Math.max(c.ay, c.by) + r, Math.max(c.az, c.bz) + r]; caps.push(c); };
    FINGERS.forEach((f) => { const js = rig.fingers[f.name].joints; f.len.forEach((L, i) => { seg(js[i], L, f.r * (1 - i * 0.1) * 0.97, f.r * (1 - (i + 1) * 0.1) * (i === 2 ? 0.84 : 0.93)); caps[caps.length - 1].k = 0.0017; }); });
    const tl = [0.036, 0.032, 0.027], tr = [0.0145, 0.0118, 0.0102]; rig.thumb.joints.forEach((j, i) => { seg(j, tl[i], tr[i], i === 2 ? tr[i] * 0.85 : tr[i + 1] || tr[i]); caps[caps.length - 1].k = i === 0 ? 0.01 : 0.0035; });
    // key head box in hand space (for subtraction)
    let kb = null; if (keyBox) { const ki = new THREE.Matrix4().copy(inv).multiply(keyBox.matrixWorld); kb = { m: new THREE.Matrix4().copy(ki).invert(), hx: keyBox.hx, hy: keyBox.hy, hz: keyBox.hz, cz: keyBox.cz }; }
    // v14: the field (144^3 voxels, ~0.2 s in JS) is rebuilt only when the hand-space shape changes (finger pose, key in the
    // fingers, 0.1 mm steps). While the key is held the shape is constant, so the temporal sub-frames and most frames reuse it.
    const q = (v) => Math.round(v * 1e4); let sig = caps.map((c) => [c.ax, c.ay, c.az, c.bx, c.by, c.bz, c.ra, c.rb].map(q).join(',')).join(';');
    if (kb) sig += '|' + Array.from(kb.m.elements, q).join(',') + ',' + [kb.hx, kb.hy, kb.hz, kb.cz].map(q).join(',');
    if (globalThis.__cfScan || (sig === lastSig && !globalThis.__cfNoCache)) return; lastSig = sig; // __cfNoCache: benchmark the old behaviour
    mc.reset(); const f = mc.field; const P = new THREE.Vector3(); const K = 0.011;
    for (let z = 0; z < RES; z++) { const pz = C.z + ((z / RES) * 2 - 1) * S / 2;
      const zc = caps.filter((c) => pz > c.min[2] && pz < c.max[2]);
      for (let y = 0; y < RES; y++) { const py = C.y + ((y / RES) * 2 - 1) * S / 2;
        const yc = zc.filter((c) => py > c.min[1] && py < c.max[1]);
        for (let x = 0; x < RES; x++) { const px = C.x + ((x / RES) * 2 - 1) * S / 2;
          let d = 1;
          // palm slab (slightly tapered towards the wrist) + cuff
          const taper = 1 - Math.max(0, 0.03 - pz) * 1.2;
          d = roundBoxSD(px, py + 0.001, pz - 0.046, 0.041 * taper, 0.0135, 0.047, 0.0135);
          d = smin(d, roundBoxSD(px, py, pz + 0.02, 0.035, 0.021, 0.022, 0.0205), 0.014);
          let df = 1; for (const c of yc) { if (px < c.min[0] || px > c.max[0]) continue; df = smin(df, capsuleSD(px, py, pz, c), c.k); }
          d = smin(d, df, K);
          if (kb && d < 0.01) { P.set(px, py, pz).applyMatrix4(kb.m); const kd = roundBoxSD(P.x, P.y, P.z - kb.cz, kb.hx + 0.0006, kb.hy + 0.0006, kb.hz, 0.004); d = Math.max(d, -kd); }
          f[(z * RES + y) * RES + x] = 80 - d * 9000;
        }
      }
    }
    mc.update();
  };
  return h;
}
// pose: { curl: {index:[a,b,c],...}, splay: {index: rad,...}, thumb: {base:[x,y,z], j:[a,b]} }
export function poseHand(hand, p) {
  const rig = hand.userData.rig;
  for (const f of FINGERS) {
    const c = (p.curl && p.curl[f.name]) || [0, 0, 0]; const s = (p.splay && p.splay[f.name]) || 0;
    const { base, joints } = rig.fingers[f.name]; base.rotation.set(0, s, 0);
    joints.forEach((j, i) => { j.rotation.x = c[i]; });
  }
  const t = p.thumb || { base: [0, 0, 0], j: [0, 0] };
  rig.thumb.base.rotation.set(t.base[0], t.base[1], t.base[2], 'YXZ');
  rig.thumb.joints[1].rotation.x = t.j[0]; rig.thumb.joints[2].rotation.x = t.j[1];
}
export function mixPose(a, b, u) {
  const out = { curl: {}, splay: {}, thumb: { base: [0, 0, 0], j: [0, 0] } };
  for (const f of FINGERS) { const ca = a.curl[f.name], cb = b.curl[f.name]; out.curl[f.name] = ca.map((v, i) => lerp(v, cb[i], u)); out.splay[f.name] = lerp(a.splay?.[f.name] || 0, b.splay?.[f.name] || 0, u); }
  out.thumb.base = a.thumb.base.map((v, i) => lerp(v, b.thumb.base[i], u)); out.thumb.j = a.thumb.j.map((v, i) => lerp(v, b.thumb.j[i], u));
  return out;
}
export const POSES = {
  relaxed: { curl: { index: [0.35, 0.45, 0.25], middle: [0.45, 0.5, 0.3], ring: [0.55, 0.55, 0.35], pinky: [0.6, 0.55, 0.35] }, splay: { index: 0.05, pinky: -0.08 }, thumb: { base: [0.2, 0.35, -1.2], j: [0.15, 0.1] } },
  // pinch: key head held between thumb pad and the side of the index middle phalanx
  pinch: { curl: { index: [0.7435, 1.6358, 0.6198], middle: [1.35, 1.5, 0.9], ring: [1.45, 1.5, 0.9], pinky: [1.5, 1.4, 0.85] }, splay: { index: 0.08, middle: 0.0, ring: -0.05, pinky: -0.1 }, thumb: { base: [0.2382, 0.5169, -1.944], j: [0.2848, 0.1409] } }, // v10: tools/handfit.mjs
  // v11 (figure gloves): a closed grip around a bar or a wheel rim, and a pointing press (index out, the rest folded)
  grip: { curl: { index: [1.05, 1.15, 0.6], middle: [1.15, 1.2, 0.65], ring: [1.2, 1.25, 0.65], pinky: [1.25, 1.2, 0.6] }, splay: { index: 0.04, pinky: -0.06 }, thumb: { base: [0.35, 0.55, -1.5], j: [0.45, 0.35] } },
  // v11e (Fable): hooked behind a pull bar: knuckles straight, the middle joints closed, thumb resting outside
  hook: { curl: { index: [0.25, 1.35, 0.9], middle: [0.3, 1.4, 0.9], ring: [0.35, 1.4, 0.9], pinky: [0.4, 1.35, 0.85] }, splay: { index: 0.03, pinky: -0.05 }, thumb: { base: [0.15, 0.3, -1.0], j: [0.1, 0.1] } },
  press: { curl: { index: [0.12, 0.15, 0.08], middle: [1.5, 1.62, 1.0], ring: [1.55, 1.62, 1.0], pinky: [1.55, 1.5, 0.95] }, splay: { index: 0.0, pinky: -0.08 }, thumb: { base: [0.3, 0.5, -1.6], j: [0.4, 0.3] } },
};

// ---------------------------------------------------------------- shoe
// Shoe frame: heel bottom at origin, toe along +Z, sole bottom on y=0, width along X.
export function buildShoe() {
  const s = new THREE.Group(); s.name = 'shoe';
  const upper = mat.shoeLeather(0x3b1a0b); const soleM = new THREE.MeshStandardMaterial({ color: 0x15100c, roughness: 0.78 }); /* plain sole edge: no magnified procedural map */ const welt = mat.leather(0x2a170c, 6, 0.2); const lace = mat.matte(0x1c100a, 0.8);
  const st = [[0.0, 0.034, 0.05], [0.025, 0.04, 0.072], [0.06, 0.043, 0.082], [0.1, 0.045, 0.074], [0.14, 0.048, 0.062], [0.18, 0.05, 0.05], [0.215, 0.051, 0.041], [0.245, 0.047, 0.033], [0.27, 0.039, 0.026], [0.288, 0.026, 0.019], [0.297, 0.01, 0.012]];
  const secs = st.map(([z, a, b]) => superSection(z, a, b, 2.4, 48, { yOff: 0.014 + b * 0.42, bottomFlat: 0.55 }));
  s.add(mesh(loft(secs), upper));
  // sole (footprint outline) + heel block + welt
  const fp = []; const N = 40;
  for (let i = 0; i <= N; i++) { const t = i / N; const z = -0.003 + t * 0.303; const w = Math.max(0.004, (t < 0.1 ? 0.034 + t * 0.06 : t < 0.65 ? 0.04 + (t - 0.1) * 0.025 : 0.054 - (t - 0.65) ** 2 * 0.38)); fp.push([w, z]); }
  const outline = [...fp.map(([w, z]) => [w + 0.003, z]), ...fp.slice().reverse().map(([w, z]) => [-w - 0.003, z])];
  const soleG = extrude(outline, 0.012, { bevel: 0.002, bevelSeg: 2 }); soleG.rotateX(Math.PI / 2);
  s.add(mesh(soleG, soleM, { pos: [0, 0.007, 0] }));
  s.add(mesh(rbox(0.072, 0.024, 0.075, 0.008), soleM, { pos: [0, -0.008, 0.036] }));
  s.add(mesh(tube(fp.map(([w, z]) => [w + 0.0035, 0.0145, z]), 0.0016, { tubular: 80, radial: 8 }), welt, { cast: false }));
  s.add(mesh(tube(fp.map(([w, z]) => [-w - 0.0035, 0.0145, z]), 0.0016, { tubular: 80, radial: 8 }), welt, { cast: false }));
  // toe cap seam + lacing
  // (toe-cap seam is laid on the upper further down, once topY exists)
  // lacing: 5 eyelet pairs on the vamp, criss-crossed waxed laces, a bow with loops and tails at the top
  const laceM = mat.leather(0x2b1a10, 2, 0.4); laceM.roughness = 0.45;
  // surface height of the lofted upper at (x, z): sits the lacing ON the vamp instead of inside it
  const topY = (x, z) => { let k = 0; while (k < st.length - 2 && st[k + 1][0] < z) k++; const [z0, a0, b0] = st[k], [z1, a1, b1] = st[k + 1]; const t = Math.min(1, Math.max(0, (z - z0) / (z1 - z0)));
    const a = a0 + (a1 - a0) * t, b = b0 + (b1 - b0) * t; const r = Math.min(0.999, Math.abs(x) / a); return 0.014 + b * 0.42 + b * Math.pow(1 - Math.pow(r, 2.4), 1 / 2.4); };
  { const zc = 0.226, aa = 0.047; // toe-cap seam: a stitched line laid on the upper across the toe
    s.add(mesh(tube(Array.from({ length: 21 }, (_, i) => { const x = (-0.94 + 1.88 * i / 20) * aa; const z = zc + 0.012 * (1 - (x / aa) ** 2); return [x, topY(x, z) + 0.0009, z]; }), 0.0011, { tubular: 60, radial: 6 }), welt, { cast: false })); }
  s.add(mesh(rbox(0.032, 0.004, 0.05, 0.002), upper, { pos: [0, topY(0, 0.1) + 0.006, 0.098], rot: [0.32, 0, 0] })); // tongue
  const eye = (i) => { const z = 0.178 - i * 0.017, w = 0.0155 + i * 0.0009; return { z, y: topY(w, z) + 0.0012, w, yc: topY(0, z) }; };
  for (let i = 0; i < 5; i++) { const e = eye(i); for (const x of [-e.w, e.w]) s.add(mesh(torus(0.0027, 0.0009, 8, 18), mat.brass(), { pos: [x, e.y + 0.0005, e.z], rot: [Math.PI / 2 - 0.45, 0, 0] })); }
  for (let i = 0; i < 4; i++) { const a = eye(i), b = eye(i + 1);
    for (const sx of [1, -1]) s.add(mesh(tube([[sx * a.w, a.y + 0.0018, a.z], [0, (a.yc + b.yc) / 2 + 0.0024, (a.z + b.z) / 2], [-sx * b.w, b.y + 0.0018, b.z]], 0.0017, { tubular: 16, radial: 8 }), laceM, { cast: false })); }
  { const t = eye(4); const k = [0, t.yc + 0.004, t.z - 0.004];
    for (const sx of [1, -1]) {
      s.add(mesh(tube([k, [sx * 0.012, k[1] + 0.008, k[2] - 0.006], [sx * 0.022, k[1] + 0.004, k[2] + 0.002], [sx * 0.012, k[1] + 0.001, k[2] + 0.006], k], 0.0017, { tubular: 30, radial: 8 }), laceM, { cast: false })); // loop
      s.add(mesh(tube([k, [sx * 0.008, k[1] - 0.004, k[2] + 0.01], [sx * 0.014, k[1] - 0.016, k[2] + 0.02], [sx * 0.012, k[1] - 0.03, k[2] + 0.026]], 0.0016, { tubular: 24, radial: 8 }), laceM, { cast: false })); // tail
    }
    s.add(mesh(new THREE.SphereGeometry(0.0034, 12, 8), laceM, { pos: k })); }
  // bake every shoe part into shoe space so the forefoot can flex at the ball (metatarsal break) like real leather
  { const parts = s.children.filter((c) => c.isMesh); s.userData.parts = parts;
    for (const c of parts) { c.updateMatrix(); const g = c.geometry.clone(); g.applyMatrix4(c.matrix); c.geometry = g; c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.scale.set(1, 1, 1);
      const P = g.attributes.position; for (let k = 0; k < P.count; k++) { const z = P.getZ(k); if (z > 0.2) P.setY(k, P.getY(k) + 0.6 * (z - 0.2) ** 2); } // gentle toe spring
      c.userData.base = Float32Array.from(P.array); }
    let last = null;
    s.userData.flex = (k) => { // k > 0 lifts the toes about the ball joint (y 0.004, z 0.19)
      if (last !== null && Math.abs(k - last) < 1e-4) return; last = k;
      for (const c of parts) { const P = c.geometry.attributes.position, B = c.userData.base;
        for (let i = 0; i < P.count; i++) { const y = B[i * 3 + 1], z = B[i * 3 + 2]; const t = Math.min(1, Math.max(0, (z - 0.165) / 0.05)); const w = t * t * (3 - 2 * t);
          if (w === 0) { P.array[i * 3 + 1] = y; P.array[i * 3 + 2] = z; continue; }
          const a = k * w, ca = Math.cos(a), sa = Math.sin(a), dy = y - 0.004, dz = z - 0.19;
          P.array[i * 3 + 1] = 0.004 + dy * ca + dz * sa; P.array[i * 3 + 2] = 0.19 - dy * sa + dz * ca; }
        P.needsUpdate = true; c.geometry.computeVertexNormals(); c.geometry.computeBoundingSphere(); } };
    s.userData.heelPt = new THREE.Vector3(0, -0.02, 0.006); s.userData.ballPt = new THREE.Vector3(0, 0.001, 0.19); s.userData.anklePt = new THREE.Vector3(0, 0.092, 0.045); }
  // contact shadow under the heel (the mat is soft: the heel sits in it)
  { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); const sh = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.13), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    sh.rotation.x = -Math.PI / 2; sh.renderOrder = 2; s.userData.heelShadow = sh; }
  // trouser leg (shin rises from the ankle); pivot at the ankle
  const leg = new THREE.Group(); leg.position.set(0, 0.092, 0.045); s.add(leg); s.userData.leg = leg; // hem sits on the ankle, the lacing stays visible
  const legG = new THREE.CylinderGeometry(0.066, 0.056, 0.8, 72, 64, true); legG.translate(0, 0.4, 0);
  { const p = legG.attributes.position; for (let k = 0; k < p.count; k++) { const x = p.getX(k), y = p.getY(k), z = p.getZ(k); const a = Math.atan2(z, x);
      const fold = 1 + 0.07 * Math.exp(-Math.pow((y - 0.06) / 0.05, 2)) * (0.6 + 0.4 * Math.sin(a * 3 + 1)) + 0.03 * Math.exp(-Math.pow((y - 0.16) / 0.04, 2)) * Math.sin(a * 2 + 0.7) + 0.024 * Math.sin(a * 5 + y * 22) * Math.exp(-y * 3) + 0.012 * Math.sin(a * 2 - y * 9); // break folds above the hem
      p.setX(k, x * fold); p.setZ(k, z * fold); } legG.computeVertexNormals(); }
  { const wool = mat.fabric(0x1e2129, 26); if (hasPhoto('wool')) { dress(wool, 'wool', { repeat: [2, 2.5], normalScale: 0.8, roughMul: 1 }); wool.color.set(0x4a4f5c); } wool.side = THREE.DoubleSide; leg.add(mesh(legG, wool, { pos: [0, 0.018, 0], scale: [1, 1, 1.16] })); } // oval hem, hangs a little above the ankle
  leg.add(mesh(new THREE.CylinderGeometry(0.036, 0.034, 0.2, 40, 1, true).translate(0, 0.1, 0), mat.fabric(0x111214, 14), { pos: [0, -0.012, 0.004], scale: [1, 1, 1.15] })); // sock: the hem shows an ankle, not a hollow tube
  leg.add(mesh(torus(0.056, 0.0022, 8, 48), mat.fabric(0x1a1c22, 10), { pos: [0, 0.018, 0], rot: [Math.PI / 2, 0, 0], scale: [1, 1.16, 1] })); // turned hem
  leg.add(mesh(cyl(0.045, 0.048, 0.06, 32), mat.fabric(0x101114, 16), { pos: [0, 0.01, 0] })); // sock
  return s;
}
