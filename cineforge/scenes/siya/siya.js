// SIYA — the Siyaya Digital mascot, built in code from his six-view turnaround (Siya_Mascot_Six-View_Turnaround_Sheet).
// A cream ceramic-plastic TV-shaped head-body (squircle front, pill-round back) with a black glass screen for a face,
// charcoal rubber-hose arms and legs, cream cartoon gloves (three fingers and a thumb, skinned to finger bones), chunky
// cream boots with a cuff and a charcoal sole, a curved charcoal antenna with a gold four-point star, an amber LED on his
// left side. Every surface is one smooth field meshed once (engine/sdfmesh.js); limbs are rubber hoses (engine/characters/
// hose.js) swept along a curve every frame; the face is drawn on a canvas (eyes, pupils, lids, mouth) and glows a little.
//
// Local frame: origin at the bottom centre of the head-body, +y up, +z = the screen side (where he looks), +x = his LEFT.
import * as THREE from 'three';
import { surfaceNets, smin, smax, sdCapsule, sdEllipsoid, gradient } from '../../engine/sdfmesh.js';
import { Hose } from '../../engine/characters/hose.js';
import { toy, COL } from './toy.js';
import { SIYA } from './layout.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const HW = SIYA.W / 2, HH = SIYA.H / 2, HD = SIYA.D / 2;

// ---------------------------------------------------------------- the head-body field
// front view: a squircle (|x/a|^n + |y/b|^n = 1); side view: a flat front with a small rounding and a pill-round back
function headSdf(p) {
  const n = 4.4, ax = Math.abs(p.x) / HW, ay = Math.abs(p.y - HH) / HH;
  const d2 = (Math.pow(Math.pow(ax, n) + Math.pow(ay, n), 1 / n) - 1) * 0.262;
  const rz = p.z > 0 ? 0.058 : 0.125, qx = d2 + rz, qz = Math.abs(p.z) - HD + rz;
  let d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - rz;
  // the screen recess (a rounded rectangle, SIYA.screen.inset deep): the cream bezel stands round the glass
  const S = SIYA.screen; const rx = Math.abs(p.x) - (S.w / 2 - S.r), ry = Math.abs(p.y - S.cy) - (S.h / 2 - S.r);
  const dRect = Math.hypot(Math.max(rx, 0), Math.max(ry, 0)) + Math.min(Math.max(rx, ry), 0) - S.r;
  d = smax(d, -Math.max(dRect, -(p.z - (HD - S.inset))), 0.005);
  return d;
}
// the glass: a gently domed rounded rectangle in the recess (a grid mapped onto a superellipse so the dome has vertices)
function screenGeometry() {
  const S = SIYA.screen, a = S.w / 2 - 0.0035, b = S.h / 2 - 0.0035, n = 5.0, N = 72, M = 64, bulge = 0.0065;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) {
    const u = (i / N) * 2 - 1, v = (j / M) * 2 - 1; const ang = Math.atan2(v * b, u * a); const cs = Math.cos(ang), sn = Math.sin(ang);
    const rSq = 1 / Math.max(Math.abs(cs) / a, Math.abs(sn) / b); const rSe = 1 / Math.pow(Math.pow(Math.abs(cs) / a, n) + Math.pow(Math.abs(sn) / b, n), 1 / n);
    const k = Math.max(Math.abs(u), Math.abs(v)); const r = k * rSe; const x = cs * r, y = sn * r; void rSq;
    const z = HD - S.inset + 0.0015 + bulge * (1 - (x / a) ** 2) * (1 - (y / b) ** 2);
    pos.push(x, S.cy + y, z); uv.push(0.5 + x / (2 * a), 0.5 + y / (2 * b));
  }
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const q = j * (N + 1) + i; idx.push(q, q + 1, q + N + 1, q + 1, q + N + 2, q + N + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

// ---------------------------------------------------------------- the face (canvas)
// F: lookX/lookY (-1..1), blink 0..1, happy 0..1 (^ ^ eyes), wide 0..1 (surprise), sad 0..1 (lids tilt), squint 0..1,
//    mouth: open 0..1, smile -1..1, oh 0..1 (round 'o'), width 0.6..1.4, tongue 0..1; sparkle 0..1 (stars in the pupils)
export const FACE0 = { lookX: 0, lookY: 0, blink: 0, happy: 0, wide: 0, sad: 0, squint: 0, open: 0.55, smile: 0.7, oh: 0, width: 1, tongue: 1, sparkle: 0, glow: 1, tint: 0 };
function drawFace(g, W, H, F) {
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const bg = g.createRadialGradient(W * 0.5, H * 0.42, W * 0.05, W * 0.5, H * 0.5, W * 0.72); bg.addColorStop(0, '#0c0e16'); bg.addColorStop(1, '#000000'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const lx = F.lookX, ly = F.lookY;
  for (const side of [-1, 1]) {
    const cx = W * (0.5 + side * 0.172) + lx * W * 0.018, cy = H * 0.44 - ly * H * 0.02;
    const s = 1 + 0.16 * F.wide; const rx = W * 0.098 * s, ry = H * 0.158 * s * (1 - 0.18 * F.squint);
    g.save();
    if (F.happy > 0.5) { // closed happy eyes: a thick upturned arc  ^  (FAILURE_MODES 182: never during an effort)
      const k = (F.happy - 0.5) * 2; g.strokeStyle = '#f6f3ea'; g.lineCap = 'round'; g.lineWidth = W * 0.042;
      g.beginPath(); g.ellipse(cx, cy + ry * 0.35, rx * 0.95, ry * (0.55 + 0.25 * k), 0, Math.PI * 1.12, Math.PI * 1.88); g.stroke(); g.restore(); continue; }
    // eye white, clipped by the lid (blink from the top; sad tilts the lid line down toward the outside)
    const lid = Math.max(F.blink, F.happy * 1.6 * (F.happy < 0.5 ? 1 : 0), 0.32 * F.sad, 0.25 * F.squint);
    g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.clip();
    if (lid > 0.001) { const top = cy - ry + 2 * ry * Math.min(1, lid); const tilt = F.sad * ry * 0.35 * side; g.beginPath(); g.moveTo(cx - rx * 1.2, top - tilt); g.lineTo(cx + rx * 1.2, top + tilt); g.lineTo(cx + rx * 1.2, cy + ry * 1.2); g.lineTo(cx - rx * 1.2, cy + ry * 1.2); g.closePath(); g.clip(); }
    if (lid < 0.985) {
      const wg = g.createRadialGradient(cx - rx * 0.3, cy - ry * 0.35, rx * 0.1, cx, cy, ry * 1.1); wg.addColorStop(0, '#ffffff'); wg.addColorStop(1, '#e9e4d8'); g.fillStyle = wg; g.fillRect(cx - rx * 1.3, cy - ry * 1.3, rx * 2.6, ry * 2.6);
      // pupil
      const pr = rx * (0.6 - 0.1 * F.wide), px = cx + lx * rx * 0.42, py = cy - ly * ry * 0.42;
      g.fillStyle = '#0b0b0d'; g.beginPath(); g.ellipse(px, py, pr, pr * 1.12, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(px - pr * 0.34, py - pr * 0.42, pr * 0.32, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(px + pr * 0.32, py + pr * 0.3, pr * 0.13, 0, Math.PI * 2); g.fill();
      if (F.sparkle > 0.01) { g.globalAlpha = F.sparkle; g.fillStyle = '#ffe9a8'; star4(g, px + pr * 0.25, py - pr * 0.05, pr * 0.42); g.globalAlpha = 1; }
      if (lid > 0.001) { const top = cy - ry + 2 * ry * Math.min(1, lid); const tilt = F.sad * ry * 0.35 * side; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.lineWidth = W * 0.012; g.beginPath(); g.moveTo(cx - rx * 1.2, top - tilt); g.lineTo(cx + rx * 1.2, top + tilt); g.stroke(); }
    }
    g.restore();
  }
  // mouth: an open 'D' (flat top, round bottom) that becomes a smile line when closed, a frown when sad, an 'o' for wow
  const mx = W * 0.5 + lx * W * 0.012, my = H * 0.735 - ly * H * 0.012; const mw = W * 0.125 * F.width * (1 - 0.35 * F.oh);
  const open = Math.max(0, Math.min(1, F.open)), oh = F.oh, sm = F.smile;
  g.save();
  if (open < 0.06 && oh < 0.05) { // closed: a curved line
    g.strokeStyle = '#f2eee4'; g.lineCap = 'round'; g.lineWidth = W * 0.016; g.beginPath(); g.moveTo(mx - mw * 0.8, my - sm * H * 0.025); g.quadraticCurveTo(mx, my + sm * H * 0.05, mx + mw * 0.8, my - sm * H * 0.025); g.stroke();
  } else {
    const mh = H * (0.03 + 0.13 * open + 0.06 * oh); const top = my - mh * 0.35 - sm * H * 0.012;
    g.beginPath();
    if (oh > 0.5) g.ellipse(mx, my, mw * 0.75, mh * 0.6, 0, 0, Math.PI * 2);
    else { g.moveTo(mx - mw, top + (sm < 0 ? -sm * mh * 0.5 : 0)); g.quadraticCurveTo(mx, top - Math.max(0, -sm) * mh * 0.3 + Math.max(0, sm) * mh * 0.12, mx + mw, top + (sm < 0 ? -sm * mh * 0.5 : 0));
      g.bezierCurveTo(mx + mw * 0.95, top + mh * (0.55 + 0.4 * Math.max(0, sm)), mx + mw * 0.45, top + mh * (1.05 + 0.2 * sm), mx, top + mh * (1.08 + 0.2 * sm));
      g.bezierCurveTo(mx - mw * 0.45, top + mh * (1.05 + 0.2 * sm), mx - mw * 0.95, top + mh * (0.55 + 0.4 * Math.max(0, sm)), mx - mw, top + (sm < 0 ? -sm * mh * 0.5 : 0)); }
    g.closePath(); g.fillStyle = '#5a1418'; g.fill(); g.clip();
    if (F.tongue > 0.01) { g.fillStyle = '#f07766'; g.beginPath(); g.ellipse(mx + mw * 0.06, top + mh * 1.0, mw * 0.62, mh * 0.42 * F.tongue, 0, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = W * 0.006; g.stroke();
  }
  g.restore();
}
function star4(g, x, y, r) { g.beginPath(); for (let i = 0; i < 8; i++) { const a = -Math.PI / 2 + i * Math.PI / 4; const rr = i % 2 ? r * 0.28 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.closePath(); g.fill(); }

// ---------------------------------------------------------------- gloves: one field in the bind pose, skinned to finger bones
// right glove, local: wrist at the origin, fingers along +y, back of the hand +z, palm -z, thumb at -x. Mirrored for the left.
const FINGERS = [ // [base x, base y, spread (rad), proximal len, distal len, radius]
  [-0.031, 0.083, -0.16, 0.032, 0.031, 0.0158], [0.0, 0.088, 0.0, 0.034, 0.032, 0.0162], [0.031, 0.083, 0.16, 0.031, 0.029, 0.0155]];
const THUMB = { base: [-0.043, 0.036, -0.006], dir: V(-0.72, 0.62, -0.3).normalize(), l0: 0.03, l1: 0.028, r: 0.017 };
function fingerSegs(f) { const [bx, by, sp, l0, l1] = f; const d = V(Math.sin(sp), Math.cos(sp), 0); const a = V(bx, by, 0), b = a.clone().addScaledVector(d, l0), c = b.clone().addScaledVector(d, l1); return [a, b, c]; }
function gloveParts() {
  const parts = [{ kind: 'palm' }];
  FINGERS.forEach((f, i) => { const [a, b, c] = fingerSegs(f); parts.push({ kind: 'f', i, seg: 0, a, b, r: f[5] }, { kind: 'f', i, seg: 1, a: b, b: c, r: f[5] * 0.97 }); });
  const t0 = V(...THUMB.base), t1 = t0.clone().addScaledVector(THUMB.dir, THUMB.l0), t2 = t1.clone().addScaledVector(THUMB.dir, THUMB.l1);
  parts.push({ kind: 't', seg: 0, a: t0, b: t1, r: THUMB.r }, { kind: 't', seg: 1, a: t1, b: t2, r: THUMB.r * 0.95 });
  return parts;
}
const PARTS = gloveParts();
function partDist(p, q) { if (q.kind === 'palm') return smin(sdEllipsoid(p, [0, 0.047, 0.0], [0.05, 0.05, 0.027]), sdCapsule(p, [0, -0.004, 0], [0, 0.03, 0], 0.028, 0.03), 0.018);
  return sdCapsule(p, q.a.toArray(), q.b.toArray(), q.r, q.r); }
function gloveSdf(p) { let d = partDist(p, PARTS[0]); for (let k = 1; k < PARTS.length; k++) d = smin(d, partDist(p, PARTS[k]), k % 2 ? 0.014 : 0.004); return d; }
// bone index per part: 0 palm, 1..6 fingers (i*2 + seg + 1), 7..8 thumb
const partBone = (q) => (q.kind === 'palm' ? 0 : q.kind === 'f' ? 1 + q.i * 2 + q.seg : 7 + q.seg);
function buildGloveMesh(material, mirror) {
  let g = surfaceNets(gloveSdf, [-0.085, -0.012, -0.04], [0.07, 0.165, 0.04], 0.0019);
  const P = g.attributes.position, N = g.attributes.normal, n = P.count; const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4); const q = V();
  for (let v = 0; v < n; v++) { q.fromBufferAttribute(P, v); const w = PARTS.map((pt) => ({ b: partBone(pt), w: Math.exp(-Math.max(0, partDist(q, pt) + 0.002) / 0.0042) }));
    const acc = new Map(); for (const x of w) acc.set(x.b, (acc.get(x.b) || 0) + x.w); const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4); const s = top.reduce((a, x) => a + x[1], 0) || 1;
    top.forEach(([b, ww], k) => { si[v * 4 + k] = b; sw[v * 4 + k] = ww / s; }); }
  if (mirror) { for (let v = 0; v < n; v++) { P.setX(v, -P.getX(v)); N.setX(v, -N.getX(v)); } const I = g.index.array; for (let k = 0; k < I.length; k += 3) { const t = I[k + 1]; I[k + 1] = I[k + 2]; I[k + 2] = t; } }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  // bones
  const sx = mirror ? -1 : 1; const bones = []; const root = new THREE.Bone(); bones.push(root);
  FINGERS.forEach((f) => { const [a, b] = fingerSegs(f); const b0 = new THREE.Bone(); b0.position.set(a.x * sx, a.y, a.z); root.add(b0); const b1 = new THREE.Bone(); b1.position.set((b.x - a.x) * sx, b.y - a.y, b.z - a.z); b0.add(b1); bones.push(b0, b1); });
  const t0 = V(...THUMB.base), t1 = t0.clone().addScaledVector(THUMB.dir, THUMB.l0); const tb0 = new THREE.Bone(); tb0.position.set(t0.x * sx, t0.y, t0.z); root.add(tb0); const tb1 = new THREE.Bone(); tb1.position.set((t1.x - t0.x) * sx, t1.y - t0.y, t1.z - t0.z); tb0.add(tb1); bones.push(tb0, tb1);
  const mesh = new THREE.SkinnedMesh(g, material); mesh.add(root); mesh.bind(new THREE.Skeleton(bones)); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.userData.noBatch = true;
  mesh.userData.bones = bones; mesh.userData.mirror = mirror; return mesh;
}
// glove pose: curl per finger (0 straight .. 1 fist), thumb curl, spread (-0.3..1)
export const GLOVE = { relax: { c: [0.28, 0.32, 0.38], t: 0.25, s: 0.1 }, open: { c: [0.02, 0.0, 0.04], t: 0.0, s: 0.9 }, point: { c: [0.0, 0.92, 0.95], t: 0.7, s: 0.1 },
  grip: { c: [0.62, 0.66, 0.7], t: 0.55, s: 0.0 }, swipe: { c: [0.08, 0.1, 0.85], t: 0.6, s: -0.15 }, fist: { c: [1, 1, 1], t: 0.85, s: 0 }, flat: { c: [0.05, 0.05, 0.06], t: 0.15, s: 0.15 }, cup: { c: [0.35, 0.35, 0.35], t: 0.3, s: 0.2 } };
const _qa = new THREE.Quaternion(), _ax = V();
function poseGlove(mesh, gp) {
  const B = mesh.userData.bones, sx = mesh.userData.mirror ? -1 : 1;
  FINGERS.forEach((f, i) => { const c = gp.c[i]; const sp = f[2] * (1 + 0.8 * gp.s) - f[2];
    B[1 + i * 2].quaternion.setFromAxisAngle(_ax.set(0, 0, 1), -sp * sx).multiply(_qa.setFromAxisAngle(V(1, 0, 0), -1.25 * c)); /* curl toward the palm (-z) */
    B[2 + i * 2].quaternion.setFromAxisAngle(_ax.set(1, 0, 0), -1.45 * c); });
  const tc = gp.t; const tAxis = V(0.5 * sx, 0.25, 0.9).normalize(); B[7].quaternion.setFromAxisAngle(tAxis, 0.9 * tc * sx); B[8].quaternion.setFromAxisAngle(V(1, 0, 0), -0.9 * tc);
}

// ---------------------------------------------------------------- boots (one field; the sole is coloured charcoal)
// local: origin at the ankle (where the leg enters the shaft), +z toe, -y down; the sole's bottom at y = -SIYA.boot.h
function bootSdf(p) {
  const h = SIYA.boot.h;
  const shaft = sdCapsule(p, [0, -0.012, -0.024], [0, -0.1, -0.016], 0.066, 0.07);
  const cuff = (() => { const r = Math.hypot(p.x, p.z + 0.024) - 0.073; const y = Math.abs(p.y + 0.016) - 0.016; return Math.hypot(Math.max(r, 0), Math.max(y, 0)) + Math.min(Math.max(r, y), 0) - 0.007; })();
  const foot = sdEllipsoid(p, [0, -h + 0.056, 0.038], [0.088, 0.06, 0.122]);
  let d = smin(smin(shaft, foot, 0.05), cuff, 0.006);
  d = smax(d, -h - p.y, 0.008); /* flat sole with a rounded edge */
  d = smax(d, p.y - 0.0015, 0.006); /* open, flat top at the ankle: the leg hose enters there */
  return d;
}
function buildBoot(mirror) {
  const h = SIYA.boot.h; let g = surfaceNets(bootSdf, [-0.1, -h - 0.004, -0.11], [0.1, 0.01, 0.175], 0.0026);
  const P = g.attributes.position, n = P.count; const col = new Float32Array(n * 3); const cream = new THREE.Color(COL.cream), dark = new THREE.Color(COL.charcoal), band = new THREE.Color(COL.creamShade);
  for (let v = 0; v < n; v++) { const y = P.getY(v); const c = y < -h + 0.022 ? dark : (y > -0.036 ? band.clone().lerp(cream, 0.4) : cream); col.set([c.r, c.g, c.b], v * 3); if (mirror) P.setX(v, -P.getX(v)); }
  if (mirror) { const N = g.attributes.normal; for (let v = 0; v < n; v++) N.setX(v, -N.getX(v)); const I = g.index.array; for (let k = 0; k < I.length; k += 3) { const t = I[k + 1]; I[k + 1] = I[k + 2]; I[k + 2] = t; } }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = toy.plastic(0xffffff, { rough: 0.36 }); m.vertexColors = true; const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; return mesh;
}

// ---------------------------------------------------------------- the star: a 3D four-point sparkle (an astroid superellipsoid)
function starGeometry(r) {
  const q = 0.7; const f = (p) => Math.pow(Math.pow(Math.abs(p.x) + 1e-9, q) + Math.pow(Math.abs(p.y) + 1e-9, q) + Math.pow(Math.abs(p.z) * 1.9 + 1e-9, q), 1 / q) - r;
  return surfaceNets((p) => smax(f(p), -1, 0) - 0.0025, [-r - 0.01, -r - 0.01, -r * 0.7], [r + 0.01, r + 0.01, r * 0.7], r / 46);
}

// ---------------------------------------------------------------- build
export function buildSiya() {
  const root = new THREE.Group(); root.name = 'siya';
  const body = new THREE.Group(); body.matrixAutoUpdate = false; root.add(body); // body.matrix is written by poseSiya (squash/stretch included)
  const cream = toy.plastic(COL.cream, { rough: 0.34, coat: 0.8, coatRough: 0.08 });
  const head = new THREE.Mesh(surfaceNets(headSdf, [-HW - 0.012, -0.012, -HD - 0.012], [HW + 0.012, SIYA.H + 0.012, HD + 0.012], 0.0042), cream); head.castShadow = head.receiveShadow = true; body.add(head);
  // face screen
  const FW = 1024, FH = Math.round(1024 * SIYA.screen.h / SIYA.screen.w); const faceCanvas = document.createElement('canvas'); faceCanvas.width = FW; faceCanvas.height = FH; const fg = faceCanvas.getContext('2d');
  const faceTex = new THREE.CanvasTexture(faceCanvas); faceTex.colorSpace = THREE.SRGBColorSpace; faceTex.anisotropy = 8;
  const glassM = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: faceTex, emissive: 0xffffff, emissiveMap: faceTex, emissiveIntensity: 0.6, roughness: 0.07, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.025, envMapIntensity: 1.0 });
  const screen = new THREE.Mesh(screenGeometry(), glassM); screen.receiveShadow = true; screen.userData.noBatch = true; body.add(screen);
  // LED (his left side), antenna base
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 20, 14), new THREE.MeshStandardMaterial({ color: 0x331a00, emissive: COL.amber, emissiveIntensity: 3.2, roughness: 0.2 })); led.position.set(SIYA.led[0], SIYA.led[1], SIYA.led[2]); led.scale.set(0.55, 1, 1); body.add(led);
  const rubber = toy.rubber(COL.charcoal);
  const abase = new THREE.Mesh(new THREE.SphereGeometry(0.024, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), rubber); abase.position.set(...SIYA.antenna.root); abase.scale.set(1, 0.6, 1); abase.castShadow = true; body.add(abase);
  // antenna stalk (a hose in world space) and the star
  const stalk = new Hose(SIYA.antenna.r, rubber, { segs: 26, radial: 12, taper: 0.78 }); root.add(stalk.mesh);
  const star = new THREE.Mesh(starGeometry(SIYA.antenna.star * 0.62), toy.gold()); star.castShadow = true; root.add(star);
  const starHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex(), color: 0xffb54a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); starHalo.scale.setScalar(0.22); root.add(starHalo);
  const starLight = new THREE.PointLight(0xffb04a, 0, 1.6, 2); root.add(starLight);
  // limbs
  const armL = new Hose(SIYA.armR, rubber, { segs: 30, radial: 14 }), armR = new Hose(SIYA.armR, rubber, { segs: 30, radial: 14 });
  const legL = new Hose(SIYA.legR, rubber, { segs: 22, radial: 14 }), legR = new Hose(SIYA.legR, rubber, { segs: 22, radial: 14 });
  [armL, armR, legL, legR].forEach((h) => root.add(h.mesh));
  const gloveM = toy.plastic(COL.cream, { rough: 0.4, coat: 0.6, coatRough: 0.14 });
  const handR = new THREE.Group(), handL = new THREE.Group(); const gloveR = buildGloveMesh(gloveM, false), gloveL = buildGloveMesh(gloveM, true); handR.add(gloveR); handL.add(gloveL); root.add(handR, handL);
  const bootR = buildBoot(false), bootL = buildBoot(true); root.add(bootR, bootL);
  const S = { root, body, head, screen, faceTex, faceCanvas, fg, FW, FH, faceKey: '', led, abase, stalk, star, starHalo, starLight, armL, armR, legL, legR, handL, handR, gloveL, gloveR, bootL, bootR };
  return S;
}
function haloTex() { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(0.18, 'rgba(255,235,190,0.45)'); r.addColorStop(0.5, 'rgba(255,190,110,0.12)'); r.addColorStop(1, 'rgba(255,170,80,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }

// ---------------------------------------------------------------- pose
// P = { pos: Vector3 (body origin, world), quat: Quaternion (body orientation, world), squash (vertical scale, volume kept),
//       stretch: { dir: Vector3 world, k } (optional, the suck-in), scale (overall), face: FACE0-like, hands: { L, R: { p: wrist
//       world, q: Quaternion world (glove frame: +y fingers, +z back of the hand), g: GLOVE pose (or a mix) } }, feet: { L, R: { p:
//       ankle world, q: boot orientation } }, tip: Vector3 world offset of the antenna tip (spring lag), starSpin, glow: { face, star, led } }
const _m = new THREE.Matrix4(), _s = new THREE.Matrix4(), _r = new THREE.Matrix4(), _ri = new THREE.Matrix4(), _p0 = V(), _p3 = V(), _d0 = V(), _d3 = V(), _bend = V(), _t = V(), _q = new THREE.Quaternion(), _sc = V();
const _q2 = new THREE.Quaternion(), _m2 = new THREE.Matrix4(), _z = V(0, 0, 1);
export function bodyMatrix(P, out = new THREE.Matrix4()) {
  const sq = P.squash ?? 1, sc = P.scale ?? 1; out.compose(P.pos, P.quat, _sc.set(sc / Math.sqrt(sq), sc * sq, sc / Math.sqrt(sq)));
  if (P.stretch && P.stretch.k && Math.abs(P.stretch.k - 1) > 1e-4) { /* the suck-in: scale by k along a world direction through a centre, volume kept */
    const d = _t.copy(P.stretch.dir).normalize(); const c = P.stretch.center || P.pos; const k = P.stretch.k, w = 1 / Math.sqrt(k);
    _q2.setFromUnitVectors(_z, d); _r.makeRotationFromQuaternion(_q2); _ri.copy(_r).transpose(); _s.makeScale(w, w, k);
    _m.makeTranslation(c.x, c.y, c.z).multiply(_r).multiply(_s).multiply(_ri).multiply(_m2.makeTranslation(-c.x, -c.y, -c.z)); out.premultiply(_m); }
  return out;
}
export function local2world(M, x, y, z, out = V()) { return out.set(x, y, z).applyMatrix4(M); }
export function poseSiya(S, P) {
  const M = bodyMatrix(P, S.body.matrix); S.body.matrixWorldNeedsUpdate = true; const sc = (P.scale ?? 1);
  // face
  const F = Object.assign({}, FACE0, P.face || {}); const key = Object.keys(FACE0).map((k) => Math.round(F[k] * 60)).join(',');
  if (key !== S.faceKey) { drawFace(S.fg, S.FW, S.FH, F); S.faceTex.needsUpdate = true; S.faceKey = key; }
  const gl = P.glow || {}; S.screen.material.emissiveIntensity = 0.55 * (gl.face ?? 1); S.led.material.emissiveIntensity = 3.2 * (gl.led ?? 1);
  // antenna: rest curve in body space, the tip pushed by the spring lag (world)
  const ar = SIYA.antenna.root; const a0 = local2world(M, ar[0], ar[1] + 0.006, ar[2], V()); const up = V(0, 1, 0).transformDirection(M), side = V(1, 0, 0).transformDirection(M);
  const tipRest = local2world(M, ar[0] + 0.11, ar[1] + 0.19, ar[2] - 0.005, V()); const lag = P.tip || V(); const tip = tipRest.clone().add(lag);
  const c1 = a0.clone().addScaledVector(up, 0.09 * sc), c2 = local2world(M, ar[0] + 0.058, ar[1] + 0.175, ar[2], V()).addScaledVector(lag, 0.55);
  S.stalk.setCurve(a0, c1, c2, tip, sc);
  const tdir = tip.clone().sub(c2).normalize(); S.star.position.copy(tip).addScaledVector(tdir, 0.012 * sc); S.star.quaternion.copy(P.quat).multiply(_q.setFromAxisAngle(V(0, 0, 1), -0.35 + (P.starSpin || 0))); S.star.scale.setScalar(sc * (P.starScale ?? 1));
  S.starHalo.position.copy(S.star.position); S.starHalo.material.opacity = Math.min(1, 0.22 * (gl.star ?? 1) * (P.haloK ?? 1)); S.starHalo.scale.setScalar(0.16 * sc * (0.85 + 0.3 * (gl.star ?? 1))); S.star.material.emissiveIntensity = 0.35 + 0.5 * (gl.star ?? 1);
  S.starLight.position.copy(S.star.position); S.starLight.intensity = (gl.starLight ?? 0);
  // arms: from the side sockets to the wrists
  for (const [sd, hose, hand, glove] of [['L', S.armL, S.handL, S.gloveL], ['R', S.armR, S.handR, S.gloveR]]) {
    const s = sd === 'L' ? 1 : -1; const H = P.hands[sd];
    local2world(M, s * (SIYA.armRoot[0] - 0.03), SIYA.armRoot[1], SIYA.armRoot[2], _p0);
    _d0.set(s * 1, -0.35, 0.2).transformDirection(M).normalize();
    hand.position.copy(H.p); hand.quaternion.copy(H.q); hand.scale.setScalar(sc * 1.12); hand.updateMatrixWorld(true);
    _d3.set(0, 1, 0).applyQuaternion(H.q); _p3.copy(H.p).addScaledVector(_d3, 0.008 * sc); /* arrives along the glove's +y and ends just inside its wrist */
    _bend.set(0, -1, 0).addScaledVector(V(0, 0, -1).transformDirection(M), 0.4).normalize();
    hose.setLimb(_p0, _d0, _p3, _d3, SIYA.armLen * sc, _bend, sc);
    poseGlove(glove, H.g || GLOVE.relax);
  }
  // legs: from under the body to the boots
  for (const [sd, hose, boot] of [['L', S.legL, S.bootL], ['R', S.legR, S.bootR]]) {
    const s = sd === 'L' ? 1 : -1; const Ft = P.feet[sd];
    local2world(M, s * SIYA.legRoot[0], SIYA.legRoot[1] + 0.03, SIYA.legRoot[2], _p0); _d0.set(0, -1, 0).transformDirection(M).normalize();
    boot.position.copy(Ft.p); boot.quaternion.copy(Ft.q); boot.scale.setScalar(sc);
    _d3.set(0, -1, 0).applyQuaternion(Ft.q); _p3.copy(Ft.p).addScaledVector(_d3, 0.012 * sc); /* arrives going down into the boot shaft */
    _bend.set(0, 0, 1).transformDirection(M);
    hose.setLimb(_p0, _d0, _p3, _d3, SIYA.legLen * sc, _bend, sc);
  }
}
export { drawFace };
