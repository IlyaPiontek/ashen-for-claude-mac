// CineForge characters (moved out of scenes/ignition in v14 so every film can use them): the driver rig: body, walk cycle, arm IK, palm aim, foot grounding, two-bone seat-leg IK.
// v10: the driver. A deliberately detail-free figure (long coat, flat cap) built from rounded primitives on a jointed rig,
// driven procedurally: walk cycle along a path, reach (switch, door handle), step-in and seated pose. Dark cloth, so it reads
// as a silhouette against the dawn shafts and the open doorway, and as a shape (not a hole) once the tubes are on.
import * as THREE from 'three';
import { lathe } from '../geometry.js';
import { clamp, lerp, smoothstep, TAU } from '../math.js';
import { buildHand, buildShoe, poseHand, mixPose, POSES } from './actors.js';

const cap = (r, len, m) => { const g = new THREE.CapsuleGeometry(r, len, 6, 16); g.translate(0, -len / 2 - r * 0.2, 0); const o = new THREE.Mesh(g, m); o.castShadow = true; return o; }; // hangs down from its joint
// v11b: tapered limb, rounded at both ends, hanging from its joint (lathe, points bottom -> top so normals face out).
// Replaces the uniform capsules that read as pipes in the cab close-ups. open: no bottom cap (a trouser hem, r1 at the hem).
const limb = (r0, r1, len, m, { open = false, top = 0.6, n = 7 } = {}) => { const P = [];
  if (!open) for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (i / n) * (Math.PI / 2); P.push(new THREE.Vector2(Math.max(1e-4, r1 * Math.cos(a)), -len + r1 * Math.sin(a))); }
  else P.push(new THREE.Vector2(r1, -len));
  for (let i = 0; i <= n; i++) { const a = (i / n) * (Math.PI / 2); P.push(new THREE.Vector2(Math.max(1e-4, r0 * Math.cos(a)), r0 * Math.sin(a) * top)); }
  const o = new THREE.Mesh(new THREE.LatheGeometry(P, 28), m); o.castShadow = true; return o; };
const M = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; return o; };
const J = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

export function buildFigure() {
  const cloth = new THREE.MeshPhysicalMaterial({ color: 0x101113, roughness: 0.95, metalness: 0, specularIntensity: 0.3 }); cloth.userData.noWear = true; cloth.side = THREE.DoubleSide;
  const skin = new THREE.MeshPhysicalMaterial({ color: 0x0c0b0b, roughness: 0.7, specularIntensity: 0.3 }); skin.userData.noWear = true; // gloves / face in shadow
  const root = new THREE.Group(); root.name = 'figure';
  const pelvis = J(root, 0, 0.95, 0);
  pelvis.add(M(new THREE.SphereGeometry(0.15, 20, 12).scale(1.15, 0.7, 0.85), cloth));
  const spine = J(pelvis, 0, 0.02, 0);
  { const t = cap(0.155, 0.32, cloth); t.position.y = 0.52; t.scale.set(1.2, 1, 0.78); spine.add(t); } // chest/torso
  // long coat: a lathed shell from the shoulders to below the knee, flared, open at the bottom
  const coat = new THREE.Mesh(lathe([[0.0, 0.64], [0.07, 0.635], [0.2, 0.6], [0.215, 0.52], [0.19, 0.3], [0.175, 0.1], [0.185, -0.1], [0.205, -0.32], [0.215, -0.47], [0.21, -0.49]], 40), new THREE.MeshPhysicalMaterial({ color: 0x0e0f11, roughness: 0.97, side: THREE.DoubleSide, specularIntensity: 0.3 }));
  coat.scale.set(1.12, 1, 0.74); coat.castShadow = true; spine.add(coat); coat.material.userData.noWear = true;
  const neck = J(spine, 0, 0.6, 0.0); neck.add(M(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 12), skin));
  const head = J(neck, 0, 0.07, 0.01);
  head.add(M(new THREE.SphereGeometry(0.1, 24, 16).scale(0.85, 1.08, 0.98), skin, 0, 0.07, 0));
  // flat cap: crown + short brim, pulled low
  const capM = new THREE.Mesh(new THREE.SphereGeometry(0.108, 24, 10, 0, TAU, 0, Math.PI / 2).scale(1.0, 0.45, 1.12), cloth); capM.position.set(0, 0.125, 0.012); capM.rotation.x = 0.12; capM.castShadow = true; head.add(capM);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.008, 20, 1, false, -Math.PI / 2, Math.PI), cloth); brim.position.set(0, 0.112, 0.085); brim.rotation.x = 0.22; head.add(brim);
  // v11b: tapered coat sleeves (shoulder 58 mm -> cuff 43 mm) and real gloves (the key-hand glove, mirrored for the left)
  // instead of capsule tubes ending in mitten blobs. The glove follows the forearm; aimPalm() rolls it to face a contact.
  const arm = (sx) => { const sh = J(spine, sx * 0.2, 0.5, 0); sh.add(limb(0.058, 0.049, 0.3, cloth)); const el = J(sh, 0, -0.3, 0); el.add(limb(0.05, 0.049, 0.29, cloth, { top: 0.9, open: true })); /* v11b: an open coat cuff over the glove's (the glove cuff showed as a pale band) */
    const wr = J(el, 0, -0.27, 0); const glove = buildHand({ res: 88, sleeve: false }); glove.rotation.set(Math.PI / 2, sx * Math.PI / 2, 0, 'YXZ'); if (sx > 0) glove.scale.x = -1; wr.add(glove);
    glove.userData.roll0 = sx * Math.PI / 2; return { sh, el, wr, glove }; };
  // v11 (AD #4): one man, not two: grey-blue wool trousers and chestnut shoes, as in the pedal close-up (not black rods and boxes)
  const trouser = new THREE.MeshPhysicalMaterial({ color: 0x1f232b, roughness: 0.92, specularIntensity: 0.3 }); trouser.userData.noWear = true; trouser.side = THREE.DoubleSide; /* the open hem shows its inside */
  const shoeM = new THREE.MeshPhysicalMaterial({ color: 0x2a1409, roughness: 0.42, specularIntensity: 0.6, clearcoat: 0.15, clearcoatRoughness: 0.5 }); shoeM.userData.noWear = true;
  // v11b: tapered thigh, straight trouser leg ending in an open hem over a sock, and the pedal close-up's Oxford on each
  // foot (pitched so heel and ball sit level; ankle point on the joint). The capsule 'shoes' read as grey boards.
  const sockM = new THREE.MeshPhysicalMaterial({ color: 0x0d0e10, roughness: 0.9, specularIntensity: 0.2 }); sockM.userData.noWear = true;
  const leg = (sx) => { const hp = J(pelvis, sx * 0.095, -0.03, 0); hp.add(limb(0.088, 0.066, 0.44, trouser)); const kn = J(hp, 0, -0.44, 0); kn.add(limb(0.066, 0.069, 0.428, trouser, { open: true, top: 0.9 })); /* hem breaks on the shoe */
    kn.add(M(new THREE.CylinderGeometry(0.043, 0.046, 0.12, 20, 1, true), sockM, 0, -0.42, 0.005));
    const an = J(kn, 0, -0.44, 0); const shoe = buildShoe(); shoe.userData.leg.visible = false; const al = 0.097; shoe.rotation.x = al; shoe.position.set(0, -(0.092 * Math.cos(al) - 0.045 * Math.sin(al)), -(0.092 * Math.sin(al) + 0.045 * Math.cos(al)));
    shoe.traverse((o) => { if (o.isMesh) o.castShadow = true; }); an.add(shoe); return { hp, kn, an, shoe }; };
  for (const m of [cloth, skin, coat.material]) m.envMapIntensity = 0.3; // v10b: wool and shadowed skin barely mirror the room (sheen set per frame: setSheen)
  root.userData = { pelvis, spine, neck, head, coat, L: { arm: arm(1), leg: leg(1) }, R: { arm: arm(-1), leg: leg(-1) }, mats: [...new Set([cloth, skin, coat.material, brim.material, trouser])] };
  // v11b: the gloves catch the room like the cloth does (full env reflection turned the leather grey-white in the bright shop)
  for (const sd of ['L', 'R']) root.userData[sd].arm.glove.traverse((o) => { if (o.isMesh && o.material && 'envMapIntensity' in o.material && !root.userData.mats.includes(o.material)) root.userData.mats.push(o.material); });
  // v10b: how much of the room's light the figure catches. Replaces a lights-chunk shader injection that crashed the GL
  // context (SwiftShader) whenever he shared a frame with the cab: plain uniforms only, no custom program.
  // v11b: glove poses. The marching-cubes skin is rebuilt only when a side's (quantised) pose changes, so a held grip costs nothing.
  const handKey = { L: '', R: '' };
  root.userData.resetHands = () => { handKey.L = ''; handKey.R = ''; };
  root.userData.setHand = (side, name, k = 1) => { const q = Math.round(clamp(k) * 4) / 4; const key = q === 0 ? 'relaxed' : name + q; if (handKey[side] === key) return;
    handKey[side] = key; const g = root.userData[side].arm.glove; poseHand(g, q === 0 ? POSES.relaxed : mixPose(POSES.relaxed, POSES[name], q)); g.userData.rebuild(); };
  root.userData.setCatch = (k) => { for (const m of root.userData.mats) { m.specularIntensity = 0.3 * k; m.envMapIntensity = 0.3 * k; } };
  root.userData.setHand('L', 'grip', 0); root.userData.setHand('R', 'grip', 0);
  return root;
}

// pose: { x, y, z, yaw, walk (0..1 blend), phase, seat (0..1), duck (0..1), reachR: {pitch, yaw, elbow} | null, reachL, look }
export function poseFigure(F, P) {
  const u = F.userData; const ph = P.phase || 0, w = P.walk || 0, st = P.seat || 0, dk = P.duck || 0;
  F.position.set(P.x, P.y || 0, P.z); F.rotation.set(0, P.yaw || 0, P.roll || 0);
  // walk cycle (thigh pitch, knee flex in swing, ankle keeps the sole near flat), pelvis bob and counter-rotation
  const legPose = (side, phase) => { const th = -0.42 * Math.sin(phase), kn = 0.08 + 0.85 * Math.max(0, Math.cos(phase)) ** 2; return { th, kn, an: -0.6 * (th + kn) + 0.15 * Math.max(0, -Math.cos(phase)) }; };
  const Lw = legPose(1, ph), Rw = legPose(-1, ph + Math.PI);
  const seatL = { th: -1.42, kn: 1.38, an: 0.0 }, seatR = { th: -1.38, kn: 1.32, an: 0.05 };
  const mixP = (a, b, k) => ({ th: lerp(a.th, b.th, k), kn: lerp(a.kn, b.kn, k), an: lerp(a.an, b.an, k) });
  const stand = { th: 0, kn: 0.05, an: -0.05 }; /* v11e (Fable): take the knee pitch out at the ankle */
  const Lp = mixP(mixP(stand, Lw, w), seatL, st), Rp = mixP(mixP(stand, Rw, w), seatR, st);
  // v11: per-leg overrides (stepping onto the running board, swinging the legs in over the sill): P.legL / P.legR =
  // { th, kn, an, yaw, abd, k }, blended over the walk/seat pose by k. yaw turns the thigh about the vertical (legs swing
  // across the body), abd lifts it sideways.
  for (const [S, p, o, sx] of [[u.L, Lp, P.legL, 1], [u.R, Rp, P.legR, -1]]) { const k = o ? clamp(o.k ?? 1) : 0;
    S.leg.hp.rotation.set(lerp(p.th, o?.th ?? p.th, k), k * (o?.yaw ?? 0), k * sx * (o?.abd ?? 0));
    S.leg.kn.rotation.x = lerp(p.kn, o?.kn ?? p.kn, k); S.leg.an.rotation.x = lerp(p.an, o?.an ?? p.an, k); }
  u.pelvis.position.y = lerp(1.022 + w * (0.022 * Math.cos(2 * ph) - 0.012), P.seatY ?? 0.47, st); /* v11b: 1.022 = hip 0.88 + ankle-to-sole 0.111 + hip offset (real shoes stand on the floor) */
  u.spine.rotation.set(lerp(0.04 * w, -0.12, st) + 0.55 * dk + (P.lean ?? 0), 0.07 * w * Math.sin(ph) + (P.twist ?? 0), P.side ?? 0); /* v11: lean (fwd/back), twist (torso yaw over the hips), side (toward the door pull) */
  u.head.rotation.set(-0.25 * dk + (P.lookPitch || 0), P.lookYaw || 0, P.headRoll || 0); /* v12b: head roll (rides the car's rock) */
  u.coat.rotation.x = lerp(0, -0.12, st) + 0.04 * w * Math.sin(ph * 2); u.coat.scale.y = lerp(1, 0.7, st); /* v11e (client: 'the hump on his back'): the squashed, tipped-back skirt bulged behind him */ // the coat rides up when seated
  // arms: swing opposite to the legs; reaches override per side; seated hands on the wheel
  const armDefault = (sx) => ({ pitch: 0.32 * w * Math.sin(ph) * sx + lerp(0, -0.95, st), abd: 0.08, elbow: 0.22 + 0.12 * w + st * 0.55, twist: 0 });
  for (const [S, sx, key] of [[u.L, 1, 'reachL'], [u.R, -1, 'reachR']]) {
    const d = armDefault(sx), r = P[key]; const k = r ? clamp(r.k ?? 1) : 0;
    const pitch = lerp(d.pitch, r ? r.pitch : 0, k), abd = lerp(d.abd, r ? r.abd ?? 0.1 : 0, k), elbow = lerp(d.elbow, r ? r.elbow : 0, k);
    S.arm.sh.rotation.set(pitch, 0, sx * abd); S.arm.el.rotation.set(-elbow, 0, 0);
  }
}

// path helper: polyline in XZ with arc-length lookup; returns position + heading (yaw so +z of the figure points along the path)
export function walkPath(pts) {
  const seg = []; let L = 0; for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); L += d; }
  const at = (s) => { s = clamp(s, 0, L); let i = 0; while (i < seg.length - 1 && s > seg[i]) { s -= seg[i]; i++; } const a = pts[i], b = pts[i + 1], f = seg[i] ? s / seg[i] : 0;
    return { x: lerp(a[0], b[0], f), z: lerp(a[1], b[1], f), yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) }; };
  return { length: L, at };
}
// smooth heading so corners turn over ~0.4 m instead of snapping
export function smoothYaw(path, s, win = 0.35) { const a = path.at(s - win), b = path.at(s + win); return Math.atan2(b.x - a.x, b.z - a.z); }
export const STRIDE = 0.74; // m per step (two steps per cycle)
export const angLerp = (a, b, k) => { let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * k; };
export { smoothstep };

// v11: arm IK. Puts the hand (0.05 below the wrist joint) on a world point by solving shoulder pitch/twist/abduction and
// the elbow flex, numerically (a few damped Gauss-Newton steps from last frame's answer, so motion stays continuous).
// k blends from the posed arm (0) to the reach (1). Returns the residual distance (m): > 0 means out of reach.
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _m = new THREE.Matrix4();
export function armIK(F, side, target, k = 1, { L1 = 0.3, L2 = 0.32 } = {}) {
  if (k <= 0) return 0; const S = side === 'L' ? F.userData.L : F.userData.R; const sx = side === 'L' ? 1 : -1; const sh = S.arm.sh, el = S.arm.el;
  F.updateMatrixWorld(true); const par = sh.parent; _m.copy(par.matrixWorld).invert(); const v = _v.copy(target).applyMatrix4(_m).sub(sh.position);
  let d = v.length(); const dmax = L1 + L2 - 0.004, dmin = Math.abs(L1 - L2) + 0.02; const miss = Math.max(0, d - dmax); d = Math.min(dmax, Math.max(dmin, d));
  const e = Math.PI - Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1)); // elbow flex
  const w0 = new THREE.Vector3(0, -L1 - L2 * Math.cos(e), L2 * Math.sin(e)); // wrist+hand in shoulder space before the shoulder turns
  const goal = v.clone().setLength(d);
  const st = S.arm.ik || (S.arm.ik = [-0.6, 0, sx * 0.2]);
  const f = (p) => { _q.setFromEuler(_e.set(p[0], p[1], p[2])); const w = w0.clone().applyQuaternion(_q); return [w.x - goal.x, w.y - goal.y, w.z - goal.z]; };
  const reg = (p) => [0.08 * p[1], 0.05 * (p[2] - sx * 0.15)]; // twist small, abduction near natural (elbow out and down)
  for (let it = 0; it < 12; it++) { const r0 = [...f(st), ...reg(st)]; const J = [];
    for (let j = 0; j < 3; j++) { const p = [...st]; p[j] += 1e-3; const r1 = [...f(p), ...reg(p)]; J.push(r1.map((x, i) => (x - r0[i]) / 1e-3)); }
    // normal equations (3x3), damped
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
    for (let i = 0; i < r0.length; i++) for (let a = 0; a < 3; a++) { b[a] -= J[a][i] * r0[i]; for (let c = 0; c < 3; c++) A[a][c] += J[a][i] * J[c][i]; }
    for (let a = 0; a < 3; a++) A[a][a] += 1e-4;
    const det = (M) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    const D = det(A); if (Math.abs(D) < 1e-12) break; const dx = [0, 1, 2].map((c) => { const M = A.map((row) => [...row]); for (let r = 0; r < 3; r++) M[r][c] = b[r]; return det(M) / D; });
    for (let a = 0; a < 3; a++) st[a] += clamp(dx[a], -0.5, 0.5); if (Math.hypot(...dx) < 1e-5) break; }
  const p0 = sh.rotation.clone(), e0 = el.rotation.x; const kk = clamp(k);
  sh.rotation.set(lerp(p0.x, st[0], kk), lerp(p0.y, st[1], kk), lerp(p0.z, st[2], kk)); el.rotation.x = lerp(e0, -e, kk);
  return miss;
}

// v11b: roll a glove about its forearm so the palm faces a world direction n (k blends from the rest roll). Call after armIK.
const _qw = new THREE.Quaternion(), _n = new THREE.Vector3();
export function aimPalm(F, side, n, k = 1) { const g = F.userData[side].arm.glove; const r0 = g.userData.roll0; if (k <= 0 || !n) { g.rotation.y = r0; return; }
  const wr = F.userData[side].arm.wr; wr.updateMatrixWorld(true); wr.getWorldQuaternion(_qw); _n.copy(n).normalize().applyQuaternion(_qw.invert());
  const r = Math.atan2(-_n.x, -_n.z); let d = ((r - r0 + Math.PI) % TAU + TAU) % TAU - Math.PI; g.rotation.y = r0 + d * clamp(k); }

// v11e (client: "feet go through the floor"): ground contact. After poseFigure, (1) pitch each ankle so the heel and the
// ball of the shoe sit level when that foot is near the floor (the walk cycle's ankle formula left the toe 3-5 cm low in
// stance), then (2) move the whole figure vertically so the lowest sole point is exactly on the floor. k blends it in
// (0 while seated or stepping up). Returns the vertical correction (m).
// sole probe points from the shoe's real profile (Fable v11 review): heel back, heel front, ball, toe tip (shoe space)
const SOLE = [new THREE.Vector3(0, -0.02, 0.0), new THREE.Vector3(0, -0.02, 0.0735), new THREE.Vector3(0, -0.001, 0.21), new THREE.Vector3(0, 0.004, 0.3)];
const _a = new THREE.Vector3(), _b2 = new THREE.Vector3(), _s = new THREE.Vector3();
export function soleLow(S) { let m = 1e9; for (const P of SOLE) { _s.copy(P).applyMatrix4(S.leg.shoe.matrixWorld); m = Math.min(m, _s.y); } return m; } // own temp: it used to clobber the heel point (Fable)
export function groundFeet(F, { floor = 0, k = 1 } = {}) {
  if (k <= 0) return 0; const u = F.userData; F.updateMatrixWorld(true);
  for (const S of [u.L, u.R]) for (let it = 0; it < 2; it++) {
    const lowest = Math.min(soleLow(u.L), soleLow(u.R));
    _a.copy(SOLE[1]).applyMatrix4(S.leg.shoe.matrixWorld); _b2.copy(SOLE[3]).applyMatrix4(S.leg.shoe.matrixWorld); // heel front vs toe tip
    const rel = Math.min(_a.y, _b2.y) - lowest; // this foot's height over the lower foot
    const w = k * (1 - smoothstep(0.025, 0.07, rel)); if (w <= 0.001) break;
    const p = Math.atan2(_a.y - _b2.y, Math.hypot(_b2.x - _a.x, _b2.z - _a.z)); // > 0: heel above the ball (toe down)
    S.leg.an.rotation.x -= p * w; F.updateMatrixWorld(true); }
  const dy = (floor - Math.min(soleLow(u.L), soleLow(u.R))) * k; F.position.y += dy; F.updateMatrixWorld(true); return dy;
}

// v12b (client: "where did the legs disappear to?"): seated, the default leg angles put the soles ~27 cm under the cab
// floor. seatFeet() solves each leg as a two-bone chain (thigh 0.44, shin 0.44) onto a target pose for its shoe:
// targets { L, R } are world matrices of the shoe (the same Oxford as the pedal close-up's), w { L, R } blend weights.
// The ankle goes where the target shoe's ankle is; the foot takes the target's attitude (flat on the floor, up on the
// toe board, or on the throttle pad).
const _sA = new THREE.Vector3(), _sM = new THREE.Matrix4(), _sQ = new THREE.Quaternion(), _sQ2 = new THREE.Quaternion(), _sP = new THREE.Vector3(), _sS = new THREE.Vector3();
export function seatFeet(F, targets, w) {
  const u = F.userData, L1 = 0.44, L2 = 0.44;
  for (const [S, key] of [[u.L, 'L'], [u.R, 'R']]) {
    const k = w[key] || 0, M = targets[key]; if (k <= 0.001 || !M) continue;
    const base = { th: S.leg.hp.rotation.x, kn: S.leg.kn.rotation.x }, qBase = S.leg.an.quaternion.clone();
    S.leg.shoe.updateMatrix(); _sM.copy(S.leg.shoe.matrix).invert().premultiply(M); // desired ankle-joint world matrix = M * inverse(shoe-in-ankle)
    _sM.decompose(_sP, _sQ, _sS); const aimW = _sP.clone();
    F.updateMatrixWorld(true);
    const a = S.leg.hp.parent.worldToLocal(_sA.copy(aimW)), h = S.leg.hp.position;
    const dy = a.y - h.y, dz = a.z - h.z, D = Math.min(Math.max(Math.hypot(dy, dz), 0.1), L1 + L2 - 0.002);
    const phi = Math.atan2(-dz, -dy);
    const al = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D))));
    const ga = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2))));
    S.leg.hp.rotation.x = base.th + (phi - al - base.th) * k; S.leg.kn.rotation.x = base.kn + (Math.PI - ga - base.kn) * k;
    F.updateMatrixWorld(true);
    S.leg.kn.getWorldQuaternion(_sQ2); const qT = _sQ2.invert().multiply(_sQ); // ankle local rotation that gives the target attitude
    S.leg.an.quaternion.copy(qBase).slerp(qT, k); F.updateMatrixWorld(true);
  }
}
