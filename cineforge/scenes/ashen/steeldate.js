// ASHEN v3 — the steel date (Fable B4): '22. December 2026' as real brushed-steel letters.
//   GLYPHS: DejaVu Sans Bold outlines (three's TTFLoader -> Font shapes), extruded 0.17 em with a 4-ring rounded bevel, creased normals,
//     each glyph centred on its own box. All glyphs live in ONE merged geometry (one draw call); a per-vertex letter id picks the
//     letter's world matrix, normal matrix and state from uniform arrays (no textures: the program stays at the physical material's
//     own sampler count, FAILURE_MODES 71).
//   LOOK: MeshPhysicalMaterial, metal, anisotropic (brushed along the line of text: highlights stretch across it), a procedural brush
//     grain in roughness and tone, a travelling glint (a virtual point light, anisotropic Ward lobe, this material only), the crack mask
//     (Voronoi borders warped by noise, growing from one origin per letter, orange-white, HDR for the bloom) and the heat of the fall.
//   LAYOUT: solved at build time from the date shot's camera at b104: the row 175 m down the lens axis, on the disk band below the
//     shadow (screen y 0.535), parallel to the image plane, 70 % of the frame width.
//   MOTION (a pure function of film time; nothing is carried between frames, FAILURE_MODES 89):
//     b103.5-104 the letters come from behind the shatter shot's camera (staggered), pass its lens big and blurred, and slam into
//       their slots on b104 (a hard power-law brake, a two-frame overshoot-and-settle);
//     b104-108 a slow common drift towards the hole, a little sway per letter, a glint running along the row;
//     b108-109 hairline cracks light up and grow; the letters start to tremble;
//     b109-111.5 torn off one at a time, the letters nearest the hole on screen first; each jerks loose, tumbles, accelerates on a
//       curved path, stretches along its motion, heats, and dies at the disk's outer rim (far side, over the shadow): flashes[]. The
//       last flash is exactly BT(112).
// API: buildDate({ text, camAt, shatEnd, dateCam, bh: { pos, rs, diskN } }) -> { group, update(t, ctx), flashes, stats }
import * as THREE from 'three';
import { TTFLoader } from 'three/addons/loaders/TTFLoader.js';
import { Font } from 'three/addons/loaders/FontLoader.js';
import { toCreasedNormals, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BT } from './beats.js';
import { BH } from './layout.js';
import { DATE } from './choreo.js';
import { clamp, lerp, smoothstep as ss, rng } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const READY = true;
const FONT_URL = '../../assets/fonts/DejaVuSans-Bold.ttf';
const U = 100;                     /* geometry is built at 100 units per em (toCreasedNormals hashes positions at 0.01), then scaled to 1 em */
const DEPTH = 0.15, BEV_T = 0.045, BEV_S = 0.04, TRACK = 0.05;
const ROW = { depth: 175, sx: 0.5, sy: 0.535, share: 0.70 };
const SHUT = 0.5 / 30;
const FLY = { back: 6, vE: 160, rb: 0.022 };   /* the fly-in: from 6 m behind the shatter lens at a constant speed (~2.7 km/s), braking with a 22 ms time constant to 160 m/s on b104 */             /* the film's 180-degree shutter at 30 fps */
const T_IN = DATE.tIn, T_FULL = DATE.tFull, T_CRACK = DATE.tCrack, T_X = DATE.tX, T_LASTGO = BT(111.5), T_END = BT(112);

export async function buildDate({ text = DATE.text, camAt, shatEnd, dateCam, bh }) {
  const t0 = performance.now();
  const bhP = (bh && bh.pos ? bh.pos : BH.pos).clone(), rs = (bh && bh.rs) || BH.rs, diskN = (bh && bh.diskN ? bh.diskN : V(0, 1, 0)).clone().normalize();

  // ------------------------------------------------------------ glyphs
  const json = await new Promise((ok, no) => new TTFLoader().load(FONT_URL, ok, undefined, no));
  const font = new Font(json); const res = font.data.resolution;
  const chars = Array.from(text); const geos = []; const L = []; let pen = 0;
  chars.forEach((ch, ci) => {
    const gd = font.data.glyphs[ch]; const adv = gd ? gd.ha / res : 0.35;
    if (ch.trim()) {
      const shapes = font.generateShapes(ch, U);
      let g = new THREE.ExtrudeGeometry(shapes, { depth: DEPTH * U, bevelEnabled: true, bevelThickness: BEV_T * U, bevelSize: BEV_S * U, bevelOffset: -BEV_S * U, bevelSegments: 4, curveSegments: 8 });
      g.deleteAttribute('uv'); g = toCreasedNormals(g, 0.52); g.scale(1 / U, 1 / U, 1 / U); g.computeBoundingBox();
      const c = g.boundingBox.getCenter(V()); const sz = g.boundingBox.getSize(V()); g.translate(-c.x, -c.y, -c.z);
      const id = L.length; const n = g.attributes.position.count; const ids = new Float32Array(n).fill(id); g.setAttribute('aId', new THREE.BufferAttribute(ids, 1));
      // brushing tangent: the line of text (local x) projected into each face; walls that face along x take z
      const N = g.attributes.normal, T = new Float32Array(n * 4); const nv = V(), tv = V();
      for (let i = 0; i < n; i++) { nv.fromBufferAttribute(N, i); tv.set(1, 0, 0).addScaledVector(nv, -nv.x); if (tv.lengthSq() < 0.04) tv.set(0, 0, 1).addScaledVector(nv, -nv.z); tv.normalize(); T.set([tv.x, tv.y, tv.z, 1], i * 4); }
      g.setAttribute('tangent', new THREE.BufferAttribute(T, 4));
      geos.push(g); L.push({ ch, ci, x: pen + c.x, y: c.y, size: sz, adv });
    }
    pen += adv + (ci < chars.length - 1 ? TRACK : 0);
  });
  const width = pen; const capMid = 0.365;   /* DejaVu cap height 0.729 em */
  for (const l of L) { l.lx = l.x - width / 2; l.ly = l.y - capMid; }
  const geo = mergeGeometries(geos, false); geos.forEach((g) => g.dispose()); geo.computeBoundingSphere();
  const n = L.length;

  // ------------------------------------------------------------ the layout from the date shot's camera at b104
  const basis = (c) => { const f = c.look.clone().sub(c.pos).normalize(); const r = f.clone().cross(V(0, 1, 0)).normalize(); const u = r.clone().cross(f); return { f, r, u }; };
  const C4 = camAt(T_FULL + 1e-3); const B4 = basis(C4);
  const tanH = 18 / C4.lens, tanV = tanH * 9 / 16;
  const frameW = 2 * ROW.depth * tanH; const em = ROW.share * frameW / width;
  const rowC = C4.pos.clone().addScaledVector(B4.f, ROW.depth).addScaledVector(B4.r, (2 * ROW.sx - 1) * tanH * ROW.depth).addScaledVector(B4.u, (1 - 2 * ROW.sy) * tanV * ROW.depth);
  const qRow = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(B4.r, B4.u, B4.f.clone().negate()));
  for (const l of L) l.slot = rowC.clone().addScaledVector(B4.r, l.lx * em).addScaledVector(B4.u, l.ly * em);

  // the fly-in: from behind the shatter shot's camera, through the lens plane round the lens, straight into the slot
  const CS = camAt(T_IN + 0.12); const BS = basis(CS); const camS = (shatEnd || CS.pos).clone();
  const R = rng(2212); const order = L.map((l, i) => i).sort(() => R() - 0.5);
  order.forEach((i, k) => { const l = L[i]; const rr = rng(31 + i);
    l.tS = T_IN + 0.04 * k / (n - 1);
    const side = Math.abs(l.lx) < 0.3 ? (i % 2 ? 1 : -1) : Math.sign(l.lx);
    const off = BS.r.clone().multiplyScalar(side * (8.5 + 0.06 * Math.abs(l.lx) * em + 4 * rr())).addScaledVector(BS.u, (rr() - 0.5) * 12 + 0.25 * l.ly * em);
    const at = camS.clone().add(off); const dir = l.slot.clone().sub(at).normalize(); l.p0 = at.clone().addScaledVector(dir, -FLY.back); l.dIn = dir; l.len = l.p0.distanceTo(l.slot);
    { const r = T_FULL - l.tS; l.vC = FLY.vE + (l.len - FLY.vE * r) / (r - FLY.rb * (1 - Math.exp(-r / FLY.rb))); }
    l.spinAx = V(rr() - 0.5, rr() - 0.5, rr() - 0.5).normalize(); l.spin = (0.35 + 0.45 * rr()) * (rr() < 0.5 ? -1 : 1);
    l.sway = 2 * Math.PI * rr(); l.crack0 = 0.25 * rr(); l.seed = 1 + 37 * rr();
    l.origin = new THREE.Vector2((rr() - 0.5) * 0.6 * l.size.x, (rr() - 0.5) * 0.6 * l.size.y); });

  // the tear-off order: nearest the hole on screen first (the middle of the row, then outwards)
  const C9 = camAt(T_X); const pc = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 1e5); pc.filmGauge = 36;
  pc.position.copy(C9.pos); pc.up.set(0, 1, 0); pc.lookAt(C9.look); if (C9.roll) pc.rotateZ(C9.roll); pc.setFocalLength(C9.lens); pc.updateProjectionMatrix(); pc.updateMatrixWorld(true);
  const sc = (p) => { const q = p.clone().project(pc); return new THREE.Vector2((q.x + 1) / 2, (1 - q.y) / 2 * 9 / 16); };
  const hs = sc(bhP); L.forEach((l) => { l.scr = sc(l.slot); l.dHole = l.scr.distanceTo(hs); });
  const tear = L.map((l, i) => i).sort((a, b) => L[a].dHole - L[b].dHole);
  // the disk's frame: angle 0 is the near side (towards the camera), the far side (pi) lies over the shadow
  const rel = C9.pos.clone().sub(bhP); const e1 = rel.addScaledVector(diskN, -rel.dot(diskN)).normalize(); const e2 = diskN.clone().cross(e1).normalize();
  const rimR = 0.92 * BH.diskOut * rs; const flashes = [];
  tear.forEach((i, k) => { const l = L[i]; const rr = rng(77 + i); const f = n > 1 ? k / (n - 1) : 1;
    l.tX = lerp(T_X, T_LASTGO, f); l.tE = lerp(T_X + 0.7, T_END, f); l.rank = k;
    /* the death point: the rim's far wing on the letter's own side (right: ~105-120 deg, left: ~240-255 deg), out on the bright disk, never
       over the shadow (stats.shadowClear checks every path against the shadow on screen) */
    l.side = Math.abs(l.scr.x - 0.5) < 0.03 ? (k % 2 ? 1 : -1) : Math.sign(l.scr.x - 0.5);
    const a = Math.PI - l.side * (1.12 + 0.16 * clamp(Math.abs(l.scr.x - 0.5) / 0.35) + 0.05 * (rr() - 0.5)); l.ang = a;
    l.death = bhP.clone().addScaledVector(e1, rimR * Math.cos(a)).addScaledVector(e2, rimR * Math.sin(a));
    l.rimTan = e2.clone().multiplyScalar(Math.cos(a)).addScaledVector(e1, -Math.sin(a)).normalize();
    l.tumAx = V(rr() - 0.5, rr() - 0.5, rr() - 0.5).normalize(); l.tum = (2.5 + 3 * rr()) * (rr() < 0.5 ? -1 : 1);
    l.kickAx = V(rr() - 0.5, rr() - 0.5, rr() - 0.5).normalize(); l.kick = 0.12 + 0.1 * rr();
    flashes.push({ t: l.tE, pos: l.death.clone(), size: 0.62 * em, letter: l.ch }); });
  flashes.sort((a, b) => a.t - b.t);

  // the glint: a virtual point light in front of the row, sweeping left to right across it during the hold
  const toCam = C4.pos.clone().sub(rowC); const dCam = toCam.length(); toCam.normalize();
  const camUp = C4.pos.clone().sub(rowC).dot(B4.u); const dL = 0.45 * dCam;

  // ------------------------------------------------------------ the material
  const UNI = { uM: { value: L.map(() => new THREE.Matrix4()) }, uN: { value: L.map(() => new THREE.Matrix3()) }, uP: { value: L.map(() => new THREE.Vector4()) },
    uO: { value: L.map((l) => new THREE.Vector4(l.origin.x, l.origin.y, l.seed, 0)) }, uTime: { value: 0 }, uGlintPos: { value: V() }, uGlintCol: { value: V() } };
  const mat = steelMaterial(UNI, n);
  const mesh = new THREE.Mesh(geo, mat); mesh.name = 'steelDate'; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false; mesh.userData.noBatch = true; mesh.userData.objectSpace = true;
  const group = new THREE.Group(); group.name = 'steelDateGroup'; group.add(mesh); group.userData.noBatch = true; group.visible = false;

  // ------------------------------------------------------------ motion (pure functions of t)
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _p = V(), _d = V();
  const holdDrift = (t, out) => { const h = clamp(t - T_FULL, 0, 8); const k = ss(0, 4.5, h);
    return out.copy(B4.f).multiplyScalar(5 * k).addScaledVector(B4.u, -0.8 * k).addScaledVector(B4.r, 1.2 * Math.sin(0.35 * h)); };
  const tremble = (t, l) => ss(T_CRACK + 0.3, l.tX, t);
  // the held state of letter l at time t (slot + drift + sway + tremble): position, quaternion
  function heldAt(l, t, P, Q) {
    holdDrift(t, P).add(l.slot); const h = Math.max(0, t - T_FULL); const tr = tremble(t, l);
    P.addScaledVector(B4.u, 0.25 * Math.sin(0.9 * h + l.sway) * ss(0, 1.5, h));
    if (tr > 0) { const j = (a) => Math.sin(t * 53.1 + l.seed * a) * 0.6 + Math.sin(t * 81.7 + l.seed * 1.7 * a) * 0.4; P.addScaledVector(B4.r, 0.1 * tr * j(1)).addScaledVector(B4.u, 0.1 * tr * j(2.3)); }
    Q.copy(qRow); _q2.setFromEuler(new THREE.Euler(0.03 * Math.sin(0.7 * h + l.sway * 1.3) + (tr ? 0.012 * tr * Math.sin(t * 67 + l.seed) : 0), 0.05 * Math.sin(0.55 * h + l.sway), 0.015 * Math.sin(0.8 * h + 2 * l.sway)));
    Q.multiply(_q2); }
  // fly-in: s = 1 - (1-u)^1.3 (a hard brake), then an overshoot of the slot that settles within two frames
  function flyAt(l, t, P, Q) {
    if (t >= T_FULL) { heldAt(l, t, P, Q); const tau = t - T_FULL, T = 0.011; const o = 0.55 * (tau / T) * Math.exp(1 - tau / T); P.addScaledVector(l.dIn, o);
      _q2.setFromAxisAngle(B4.r, -0.05 * (tau / T) * Math.exp(1 - tau / T)); Q.multiply(_q2); return; }
    /* phase A: past the lens at a speed the temporal samples can join (FLY.vA); phase B: a Hermite rush to the slot that still arrives at
       FLY.vE (the slam), then the settle above */
    const r = Math.max(0, T_FULL - t); const x = l.len - (FLY.vE * r + (l.vC - FLY.vE) * (r - FLY.rb * (1 - Math.exp(-r / FLY.rb))));
    const s = clamp(x / l.len); P.copy(l.p0).lerp(l.slot, s); Q.copy(qRow); _q2.setFromAxisAngle(l.spinAx, l.spin * Math.pow(1 - s, 2)); Q.premultiply(_q2); }
  // the fall: a jerk, a cubic path (P0 held slot -> P3 rim) with an accelerating parameter, tumbling
  // the fall's path, fixed at build time: out along the band on the letter's side and back, curving up into the rim's wing
  for (const l of L) { l.P0 = V(); l.Q0 = new THREE.Quaternion(); heldAt(l, l.tX, l.P0, l.Q0); const D = l.death; const len = l.P0.distanceTo(D);
    const toH = bhP.clone().sub(l.P0).normalize(); l.d0 = toH.clone().multiplyScalar(0.8).addScaledVector(B4.r, 0.5 * l.side).addScaledVector(B4.u, 0.1).normalize();
    const t3 = l.rimTan.clone().multiplyScalar(l.ang < Math.PI ? 1 : -1).addScaledVector(bhP.clone().sub(D).normalize(), 0.25).normalize();
    l.P1 = l.P0.clone().addScaledVector(l.d0, 0.4 * len); l.P2 = D.clone().addScaledVector(t3, -0.25 * len); }
  function fallAt(l, t, P, Q) {
    const P0 = l.P0, Q0 = l.Q0, P1 = l.P1, P2 = l.P2, D = l.death, d0 = l.d0;
    const u = clamp((t - l.tX) / (l.tE - l.tX)); const s = 0.05 * u + 0.95 * Math.pow(u, 2.4); const a = 1 - s;
    P.copy(P0).multiplyScalar(a * a * a).addScaledVector(P1, 3 * a * a * s).addScaledVector(P2, 3 * a * s * s).addScaledVector(D, s * s * s);
    const tau = t - l.tX; P.addScaledVector(d0, 1.1 * (1 - Math.exp(-tau / 0.02)));   /* the jerk loose */
    Q.copy(Q0); _q2.setFromAxisAngle(l.kickAx, l.kick * (1 - Math.exp(-tau / 0.03))); Q.premultiply(_q2);
    _q2.setFromAxisAngle(l.tumAx, l.tum * Math.pow(u, 1.6)); Q.premultiply(_q2); }
  function poseAt(l, t, P, Q) { if (t < l.tX) flyAt(l, t, P, Q); else fallAt(l, t, P, Q); }
  // on-screen check: the fall paths against the shadow (an ellipse fitted to the date shot's stills: centre (0.505, 0.27), radii 0.18 x 0.19
  // of the frame); the letter's own on-screen radius is added. shadowClear = min over paths of (normalised ellipse distance - 1): > 0 is clear
  let shadowClear = 1e9, edgeX = 0; { const Pt = V(), Qt = new THREE.Quaternion();
    for (const l of L) for (let j = 0; j <= 40; j++) { const t = lerp(l.tX, l.tE - 1e-3, j / 40); const c = camAt(t);
      pc.position.copy(c.pos); pc.up.set(0, 1, 0); pc.lookAt(c.look); if (c.roll) pc.rotateZ(c.roll); pc.setFocalLength(c.lens); pc.updateProjectionMatrix(); pc.updateMatrixWorld(true);
      fallAt(l, t, Pt, Qt); const dist = Pt.distanceTo(c.pos); const q = Pt.clone().project(pc); const x = (q.x + 1) / 2, y = (1 - q.y) / 2; const rad = 0.45 * em / (2 * dist * 18 / c.lens);
      const e = Math.hypot((x - 0.505) / (0.18 + rad), (y - 0.27) / (0.19 + rad * 16 / 9)) - 1; if (e < shadowClear) { shadowClear = e; } if (j < 40) edgeX = Math.max(edgeX, Math.abs(x - 0.5) + rad); } }

  const stats = { glyphs: n, verts: geo.attributes.position.count, tris: geo.attributes.position.count / 3, drawCalls: 1, em: +em.toFixed(2), rowDepth: ROW.depth,
    rowWidth: +(width * em).toFixed(1), capHeight: +(0.729 * em).toFixed(2), buildMs: 0, updateMs: 0, rowCentre: rowC.toArray().map((x) => +x.toFixed(1)), shadowClear: +shadowClear.toFixed(3), fallMaxEdgeX: +(0.5 + edgeX).toFixed(3) };
  const Pa = V(), Pb = V(), Qa = new THREE.Quaternion(), Qb = new THREE.Quaternion(), S3 = new THREE.Matrix4();
  function update(t) {
    const u0 = performance.now();
    const on = t >= T_IN - 1e-4 && t < T_END; group.visible = on; if (!on) { stats.updateMs = +(performance.now() - u0).toFixed(3); return; }
    UNI.uTime.value = t;
    // the glint: one sweep across the row b104.3-107.8, a second fainter one during the cracking
    { const g1 = clamp((t - BT(104.3)) / (BT(107.8) - BT(104.3))), g2 = clamp((t - BT(107.6)) / (BT(109.2) - BT(107.6)));
      const x = lerp(-1.25, 1.25, g1 < 1 ? g1 : g2) * width * em / 2 * (dCam + dL) / dCam;
      const I = (g1 < 1 ? Math.sin(Math.PI * g1) : 0.6 * Math.sin(Math.PI * g2)) * ss(T_FULL, BT(104.5), t) * (1 - ss(T_X - 0.1, T_X + 0.3, t));
      holdDrift(t, UNI.uGlintPos.value).add(rowC).addScaledVector(toCam, dL).addScaledVector(B4.r, x).addScaledVector(B4.u, -camUp * dL / dCam);
      UNI.uGlintCol.value.set(1.0, 0.86, 0.68).multiplyScalar((0.12 + 2.2 * I) * ss(T_FULL - 0.3, T_FULL, t) * (1 - ss(T_X, T_X + 0.6, t))); }
    for (let i = 0; i < n; i++) { const l = L[i]; const M = UNI.uM.value[i], NM = UNI.uN.value[i], Pv = UNI.uP.value[i];
      if (t < l.tS || t >= l.tE) { M.makeScale(0, 0, 0); NM.identity(); Pv.set(0, 0, 0, 0); continue; }
      poseAt(l, t, Pa, Qa); const h = 1 / 240; poseAt(l, t + h, Pb, Qb); _d.copy(Pb).sub(Pa).divideScalar(h); const speed = _d.length();
      const fall = t >= l.tX ? clamp((t - l.tX) / (l.tE - l.tX)) : 0;
      // stretch along the motion: the shutter's own smear (so the temporal samples join) plus the tide's (spaghettification)
      _d.divideScalar(Math.max(speed, 1e-6)); _p.copy(_d).applyQuaternion(_q.copy(Qa).invert()); const ext = em * (Math.abs(_p.x) * l.size.x + Math.abs(_p.y) * l.size.y + Math.abs(_p.z) * (DEPTH + 2 * BEV_T)) / (Math.abs(_p.x) + Math.abs(_p.y) + Math.abs(_p.z) + 1e-6);
      const k = 1 + Math.min(150, 8.0 * speed * SHUT / 12 / ext) + 3.2 * Math.pow(fall, 2.2); const c = 1 / Math.sqrt(1 + 2.2 * Math.pow(fall, 2.2));
      _m.compose(Pa, Qa, _p.set(em, em, em));
      if (speed > 1e-3 && (k > 1.001 || c < 0.999)) { const dx = _d.x, dy = _d.y, dz = _d.z, a = k - c;
        S3.set(c + a * dx * dx, a * dx * dy, a * dx * dz, 0, a * dy * dx, c + a * dy * dy, a * dy * dz, 0, a * dz * dx, a * dz * dy, c + a * dz * dz, 0, 0, 0, 0, 1);
        const T = new THREE.Matrix4().makeTranslation(Pa.x, Pa.y, Pa.z), Ti = new THREE.Matrix4().makeTranslation(-Pa.x, -Pa.y, -Pa.z); M.copy(T).multiply(S3).multiply(Ti).multiply(_m); }
      else M.copy(_m);
      NM.getNormalMatrix(M);
      const crack = ss(T_CRACK + l.crack0, T_X - 0.05 + 0.5 * l.crack0, t);
      Pv.set(crack, Math.pow(fall, 1.4), ss(T_CRACK, T_CRACK + 0.12, t), 1 - ss(150, 900, speed)); }
    stats.updateMs = +(performance.now() - u0).toFixed(3);
  }
  stats.buildMs = Math.round(performance.now() - t0);
  console.log('steeldate', JSON.stringify(stats)); globalThis.__cfSteelDate = stats;   /* for the checks (stats.updateMs is live) */
  return { group, update, flashes, stats, letters: L, material: mat };
}

// ---------------------------------------------------------------- the steel: physical, anisotropic, brush grain, cracks, glint, heat
function steelMaterial(UNI, n) {
  const m = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.80, 0.81, 0.83), metalness: 1, roughness: 0.26, anisotropy: 0.75, anisotropyRotation: Math.PI / 2, envMapIntensity: 1.0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, UNI);
    sh.vertexShader = `#define CF_N ${n}
uniform mat4 uM[CF_N]; uniform mat3 uN[CF_N]; uniform vec4 uP[CF_N]; uniform vec4 uO[CF_N];
attribute float aId;
varying vec3 vLocal; flat varying vec4 vP; flat varying vec4 vO; flat varying float vId;
` + sh.vertexShader
      .replace('#include <beginnormal_vertex>', `int cfId = int(aId + 0.5);
vec3 objectNormal = uN[cfId] * normal;
#ifdef USE_TANGENT
vec3 objectTangent = mat3(uM[cfId]) * tangent.xyz;
#endif`)
      .replace('#include <begin_vertex>', `vec3 transformed = (uM[cfId] * vec4(position, 1.0)).xyz;
vLocal = position; vP = uP[cfId]; vO = uO[cfId]; vId = aId;`);
    sh.fragmentShader = `uniform float uTime; uniform vec3 uGlintPos; uniform vec3 uGlintCol;
varying vec3 vLocal; flat varying vec4 vP; flat varying vec4 vO; flat varying float vId;
float cfH1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float cfN1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(cfH1(i), cfH1(i + 1.0), f); }
vec2 cfH2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
float cfN2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cfH2(i).x, cfH2(i + vec2(1.0, 0.0)).x, f.x), mix(cfH2(i + vec2(0.0, 1.0)).x, cfH2(i + vec2(1.0, 1.0)).x, f.x), f.y); }
/* distance to the nearest Voronoi cell border (cell units) */
float cfVor(vec2 x) { vec2 n0 = floor(x), f = fract(x); vec2 mg = vec2(0.0), mr = vec2(0.0); float md = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(float(i), float(j)); vec2 r = g + cfH2(n0 + g) - f; float d = dot(r, r); if (d < md) { md = d; mr = r; mg = g; } }
  md = 8.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { vec2 g = mg + vec2(float(i), float(j)); vec2 r = g + cfH2(n0 + g) - f; vec2 dd = r - mr; if (dot(dd, dd) > 1e-5) md = min(md, dot(0.5 * (mr + r), normalize(dd))); }
  return md; }
/* brush grain across the line of text (lines run along local x) */
float cfBrush(vec3 lp) { float y = lp.y + 0.55 * lp.z + vId * 3.17; float fw = fwidth(y);
  float a1 = 1.0 - smoothstep(0.3, 0.9, fw * 70.0), a2 = 1.0 - smoothstep(0.3, 0.9, fw * 420.0);
  float s1 = cfN1(y * 70.0 + 9.0 * cfN1(lp.x * 2.3 + vId)), s2 = cfN1(y * 420.0 + 4.0 * cfN1(lp.x * 9.0 + vId * 1.7));
  return 0.5 + (s1 - 0.5) * a1 * 0.9 + (s2 - 0.5) * a2 * 0.7; }
/* the crack mask: rgb emission */
vec3 cfCrack(vec3 lp) {
  float grow = vP.x, heat = vP.y, on = vP.z; if (on <= 0.0 && heat <= 0.0) return vec3(0.0);
  vec2 q = lp.xy + lp.z * vec2(0.45, -0.3);
  vec2 w = q * 1.6 + vO.z * vec2(7.13, 3.71); w += 0.42 * vec2(cfN2(w * 2.2), cfN2(w * 2.2 + 5.3)) - 0.21;
  float e = cfVor(w); vec2 w2 = w * 2.3 + 11.0; float e2 = cfVor(w2);
  float px = max(length(fwidth(w)), 1e-4);
  float wid = 0.016 + 0.03 * heat; float wE = max(wid, 0.45 * px);
  float line = (1.0 - smoothstep(0.3 * wE, wE, e)) * min(1.0, wid / wE * 1.3);
  float wid2 = 0.6 * wid; float wE2 = max(wid2, 0.45 * px * 2.3);
  float line2 = (1.0 - smoothstep(0.3 * wE2, wE2, e2)) * min(1.0, wid2 / wE2 * 1.3);
  float r = length(q - vO.xy) + 0.18 * (cfN2(q * 5.0 + vO.z) - 0.5);
  float reach = grow * 1.25 + heat; float m1 = 1.0 - smoothstep(reach - 0.1, reach, r); float m2 = 1.0 - smoothstep(0.75 * reach - 0.1, 0.75 * reach, r);
  float halo = exp(-e / (1.5 * wE)) * 0.03;
  float c = (line + halo) * m1 + 0.3 * line2 * m2 * smoothstep(0.6, 1.0, grow + heat) * (1.0 - smoothstep(0.2, 0.9, length(q - vO.xy)));
  float flick = 0.9 + 0.1 * sin(uTime * 41.0 + vO.z * 3.0) * sin(uTime * 23.0 + vId);
  vec3 col = mix(vec3(1.0, 0.3, 0.05), vec3(1.0, 0.78, 0.5), clamp(line * (0.6 + heat) - 0.2, 0.0, 1.0));
  return col * c * (5.0 + 12.0 * heat) * flick * max(on, heat); }
` + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
float cfB = cfBrush(vLocal); diffuseColor.rgb *= 0.92 + 0.14 * cfB;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor * (0.78 + 0.5 * cfB), 0.06, 1.0);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += cfCrack(vLocal) + vec3(1.0, 0.3, 0.07) * 3.0 * vP.y * vP.y * vP.y;
{ /* the disk wraps round the steel: a warm fresnel rim on the bevels and walls (the hole lights the letters from behind) */
  float nvR = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0); float side = 0.45 + 0.55 * abs(normal.x) + 0.25 * max(-normal.y, 0.0);
  totalEmissiveRadiance += mix(vec3(1.0, 0.5, 0.2), vec3(1.0, 0.8, 0.6), clamp(-normal.x, 0.0, 1.0)) * 2.1 * pow(1.0 - nvR, 1.7) * side * (1.0 - vP.y) * vP.w; }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{ /* the travelling glint: a virtual point light, Ward anisotropic lobe (wide across the brushing, narrow along it) */
  vec3 gl = (viewMatrix * vec4(uGlintPos, 1.0)).xyz; vec3 gp = -vViewPosition; vec3 Lg = normalize(gl - gp); vec3 Vg = normalize(vViewPosition);
  vec3 Hg = normalize(Lg + Vg); float nl = max(dot(normal, Lg), 0.0), nv = max(dot(normal, Vg), 1e-3), nh = max(dot(normal, Hg), 1e-3);
  #ifdef USE_ANISOTROPY
  float ht = dot(Hg, material.anisotropyT) / 0.32, hb = dot(Hg, material.anisotropyB) / 0.06;
  #else
  float ht = 0.0, hb = 0.0;
  #endif
  float ward = exp(-(ht * ht + hb * hb) / (nh * nh)) / (12.566 * 0.32 * 0.06 * sqrt(max(nl * nv, 1e-3)));
  reflectedLight.directSpecular += material.specularColor * uGlintCol * min(ward, 40.0) * nl; }`);
  };
  m.customProgramCacheKey = () => 'ashen-steeldate-' + n;
  m.userData.objectSpace = true; m.userData.noBatch = true;
  return m;
}
