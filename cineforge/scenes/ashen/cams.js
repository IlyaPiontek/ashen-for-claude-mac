// ASHEN by Claude.ai v3 — the cameras (27 shots; the animatic's cameras are the final ones). Each returns { pos, look, lens, roll, focus }.
// Block frame: logo face at z = +5 facing +z; the black hole far ahead at +z.
// v3 (the producer: "better shots", "a perfect sync between the soundtrack and the movements of the camera"): every move starts and lands
// on a beat (seg(t, b0, b1)); the drive's kicks bump the lens (pulse, beats.js); arrivals, slabs, the burn, the fly-by, the jumps,
// the logo's pass and the shatter shake it (quake); every cut is on a beat (beats.js START).
import * as THREE from 'three';
import { BT, pulse } from './beats.js';
import { FACE_Z, BH, SHIPS, CRUST, SUN_DIR } from './layout.js';
import { shipAt, beamAt, logoAt, ENGRAVE_X, face, LOGO_KEYS, T_X } from './choreo.js';
import * as SHM from './shatter.js';   /* shardClock; shatterCam (the shatter shot's lens, designed with the stream) when it exists */
const shardClock = (t) => SHM.shardClock(t);
import { clamp, lerp, smoothstep as ss, ease } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const LV = (a, b, k) => V(...a).lerp(V(...b), k);
export const out = (pos, look, lens, o = {}) => Object.assign({ pos, look, lens, roll: 0, focus: pos.distanceTo(look), aperture: 0 }, o);
export const SHIP_LOCAL = { eye: V(0, 1.32, -3.1), muzzle: V(0, -0.55, -8.6) };
export const MASTER = { pos: V(-58, 24, 150), look: V(10, -3, 12), lens: 30 };   /* v3 r1: 21 degrees off the face, 8 up: the face, the top and the end at once (the producer: "very flat"); the ships stay in frame */
const shipXf = (i, t) => { const s = shipAt(i, t); return (p) => p.clone().applyQuaternion(s.quat).add(s.pos); };
const hitSmooth = (i, t, w = 0.12) => { const acc = V(); let n = 0; for (const d of [-w, -w / 2, 0, w / 2, w]) { const b = beamAt(i, t + d); if (b.on) { acc.add(b.to); n++; } } return n ? acc.divideScalar(n) : null; };
const herm = (keys, t) => { if (t <= keys[0][0]) return keys[0][1] + keys[0][2] * (t - keys[0][0]); const L = keys[keys.length - 1]; if (t >= L[0]) return L[1] + L[2] * (t - L[0]);
  let i = 0; while (t > keys[i + 1][0]) i++; const [t0, p0, m0] = keys[i], [t1, p1, m1] = keys[i + 1]; const h = t1 - t0, s = (t - t0) / h, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * h * m0 + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * h * m1; };
const dirYP = (y, p) => V(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p));
const yawOf = (d) => Math.atan2(d.x, d.z), pitchOf = (d) => Math.asin(clamp(d.clone().normalize().y, -1, 1));
// progress between two beats (a move starts on b0 and lands on b1)
export const seg = (t, b0, b1) => clamp((t - BT(b0)) / (BT(b1) - BT(b0)));
const io = ease.inOutSine;
const TAU = 2 * Math.PI;
const nz = (t, f, ph) => 0.62 * Math.sin(TAU * f * t + ph) + 0.38 * Math.sin(TAU * f * 1.37 * t + 2.1 * ph + 0.7);
// the hits the lens takes: [beat, strength, decay s]
const EVENTS = [[16, 0.7, 0.3], [28, 1.0, 0.35], [80.45, 1.0, 0.4], [42, 0.6, 0.3], [44, 0.9, 0.35], [56, 0.55, 0.3], [58, 0.45, 0.3], [59, 0.35, 0.3], [60, 0.45, 0.3],
  [85.25, 0.8, 0.5], [87, 0.8, 0.3], [87.5, 0.45, 0.25], [87.75, 0.45, 0.25], [88, 0.55, 0.3], [90.5, 0.6, 0.35], [92, 1.0, 0.55],
  [94, 0.35, 0.3], [95, 0.35, 0.3], [96, 0.35, 0.3], [97, 0.3, 0.3], [102, 0.7, 0.5],   /* the hero chunks past the lens (shatter.js HERO_PASSES), the emblem's death on the rim (T_EMBLEM) */
  [109, 0.35, 0.4], [112, 0.3, 0.45]];
export function quake(t) { let s = 0; for (const [b, a, d] of EVENTS) { const dt = t - BT(b); if (dt < -0.034 || dt > 5 * d) continue; s += a * (dt < 0 ? 1 + dt / 0.034 : Math.exp(-dt / d)); } return s; }
// a bump on every beat in [b0, b1] (the alarm)
const beatBump = (t, b0, b1, d = 0.1) => { let s = 0; for (let b = Math.ceil(b0); b <= b1; b++) { const dt = t - BT(b); if (dt >= 0 && dt < 5 * d) s += Math.exp(-dt / d); } return s; };
const UPV = V(0, 1, 0);
// shake (rad) and the kick bump: the look swings, the roll wobbles, the lens pushes in a few cm on each kick
function jolt(o, t, shake, kick, seed = 0) {
  if (!shake && !kick) return o;
  const d = o.look.clone().sub(o.pos); const dist = d.length(); d.divideScalar(dist);
  const r = d.clone().cross(UPV); if (r.lengthSq() < 1e-6) r.set(1, 0, 0); r.normalize(); const u = r.clone().cross(d);
  const yaw = shake * nz(t, 8.3, seed), pit = shake * nz(t, 10.9, seed + 1.9) - 0.0045 * kick;
  o.look = o.look.clone().addScaledVector(r, Math.tan(yaw) * dist).addScaledVector(u, Math.tan(pit) * dist);
  o.roll = (o.roll || 0) + 0.6 * shake * nz(t, 6.7, seed + 3.3) + 0.0025 * kick * Math.sin(seed * 7.1);
  o.pos = o.pos.clone().addScaledVector(d, 0.18 * kick); return o;
}
const SH = 0.018;                                   /* rad of shake per unit of quake */
const K = (t, b0 = 28, b1 = 79.5) => pulse(t, b0, b1);   /* the drive's kicks */

export function addShots(film, shot, L) {
  const { LOOK, COCKPIT, HERO, VOIDL } = L;
  // 1 crest (b0-8): out of black. Low behind the slab, the lens on the line to the sun: a black mass against the stars; on the
  // heartbeat at b4 the sun crests its top-back edge (a diamond flare), the edge burns, we rise into the light
  const CR_E = V(0, 15, -5), CR_N = V(0, 0.770, -0.638); const CR_B = CR_E.clone().addScaledVector(SUN_DIR, -82);
  const crestDir = SUN_DIR.clone().addScaledVector(CR_N, -0.13).normalize();
  shot('crest', VOIDL, { fadeIn: 1.4, cam: (u, lt, c) => { const t = c.t; const h = herm([[BT(0), -4.2, 0.9], [BT(3.6), -0.75, 1.9], [BT(4), 0, 1.6], [BT(8), 3.0, 0.5]], t);   /* hidden until the heartbeat on b4, then the sun bursts over the edge */
    const pos = CR_B.clone().addScaledVector(CR_N, h).add(V(lerp(-3, 3, u), 0, 0));
    return jolt(out(pos, pos.clone().addScaledVector(crestDir, 120), 30, { roll: -0.06 + 0.03 * u }), t, 0, pulse(t, 0, 7, 0.16) * 0.8, 1); } });
  // 2 charge (b8-16): it flies at us: a low three-quarter run from below its right end (front, bottom and end in view); it fills
  // the frame and its bottom edge wipes the lens on the hit (b16) — the cut lands on the hit
  const chZ = [[BT(8), 205, -27], [BT(12), 110, -36], [BT(15), 36, -66], [BT(16), 5.5, -62]];   /* distance along the face normal */
  shot('charge', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const z = herm(chZ, t);
    const pos = V(9 + 0.85 * z, -18.5 - 0.5 * z + 1.5 * ss(BT(14), BT(16), t), z);   /* a straight run at the block from below its right end: front 77%, bottom 14-17%, end 8% of its area (the producer: "3-dimensional"; Fable r2) */
    const k = ss(BT(13.5), BT(16), t); const look = V(4, lerp(-5, -2, u), 0).lerp(V(pos.x - 3, -13, z - 14), ease.inQuad(k));
    return jolt(out(pos, look, lerp(30, 19, ease.inQuad(ss(BT(12), BT(16), t))), { roll: lerp(0.13, 0.03, u) }), t, 0, pulse(t, 8, 15, 0.16) * 0.7, 2); } });
  // 3 skim (b16-22): on the hit, racing the 80 m face 2 m off the metal along its top strip, stencils streaking under the lens, the
  // sun raking the dents; off the far edge on b22
  shot('skim', LOOK, { objMotion: true, flashIn: 0.06, flashColor: 0xfff2e0, exposure: 0.9, cam: (u, lt, c) => { const t = c.t; const a = Math.pow(seg(t, 16, 22), 0.9);
    const pos = V(lerp(-52, 34, a), 12.6 + 0.6 * Math.sin(a * 5), 7.0 + 0.4 * ss(0.8, 1, a)); const look = pos.clone().add(V(24, -1.6, -2.6));   /* the far edge is in frame, racing at us, on the cut (b22) */
    return jolt(out(pos, look, 19, { roll: -0.05 + 0.04 * a }), t, SH * quake(t) * 0.4, 0, 3); } });
  // 4 canvas (b22-28): an accelerating arc and push on the MASTER angle; three warp glints flare far behind the block (b26-27)
  shot('canvas', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const q = seg(t, 22, 28); const qe = 1 - Math.pow(1 - q, 2.2);
    /* off the far edge and rolled back: close over the top-front corner of the block's end (three faces at once), then pulling away
       round it to 165 m, the block ending on the left third (Fable r1 major 4; the producer: "very flat") */
    const k = 1 - qe, B = [V(48, 18, 14), V(58, 21, 32), V(100, 26, 95), V(115, 28, 125)];
    const pos = B[0].clone().multiplyScalar(k * k * k).addScaledVector(B[1], 3 * k * k * qe).addScaledVector(B[2], 3 * k * qe * qe).addScaledVector(B[3], qe * qe * qe);
    const look = V(40, 13, 4).lerp(V(19.9, 0, -14), ease.inOutSine(q));
    return jolt(out(pos, look, lerp(19, 35, io(q)), { roll: 0.22 * (1 - ease.outCubic(ss(0, 0.6, q))) }), t, 0, pulse(t, 26, 27.9, 0.2) * 0.5, 4); } });
  // 5 arrive1 (b28-32): ship 1 drops out of warp beside the lens on the drive's first beat and brakes away into station; the lens
  // takes the hit and swings after it; on b30 it fans its scan across the face and the outline lights; push in, land on b32
  shot('arrive1', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const p = io(seg(t, 29.5, 32));
    const pos = V(30, 15, 146).lerp(V(14, 9, 128), p); const s = shipAt(0, t);
    const follow = s.visible ? s.pos.clone() : SHIPS[0].station.clone(); const k = ss(BT(28), BT(28.6), t) * (1 - io(seg(t, 29, 31)));
    return jolt(out(pos, V(-2, 0.5, 5).lerp(follow, 0.55 * k), lerp(30, 34, p)), t, SH * quake(t), K(t), 5); } });
  // 6 nose1 (b32-36): over ship 1's tail, down its beam to the top edge (it fires on b34), then forward through the glass (lands on b36)
  shot('nose1', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const X = shipXf(0, t); const a = io(seg(t, 32, 35.2)), b = ease.inQuad(seg(t, 35.2, 36));
    const lp = LV([8, 4.2, 17], [0.2, 2.9, 4.2], a).lerp(SHIP_LOCAL.eye.clone().add(V(0, 0.15, 0.25)), b); const h = hitSmooth(0, t, 0.2);
    const ahead = X(V(0, -1.5, -40)); return jolt(out(X(lp), h ? ahead.lerp(h, 0.65) : ahead, lerp(34, 23, b)), t, SH * quake(t) * 0.5, K(t), 6); } });
  // 7 pov1 (b36-40): inside ship 1: a slow strafe and bank, the beam down to the top edge, the kerf running; the cockpit rumbles on the kicks
  shot('pov1', COCKPIT, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const X = shipXf(0, t); const s = Math.sin(Math.PI * u);
    const eye = X(SHIP_LOCAL.eye.clone().add(V(0.22 * (u - 0.5), 0.04 * s, -0.35 * io(u))));   /* a slow push to the glass */ const fwd = X(SHIP_LOCAL.eye.clone().add(V(0, -0.9, -40))); const h = hitSmooth(0, t);
    return jolt(out(eye, h ? fwd.lerp(h, 0.4) : fwd, 22, { roll: 0.05 * Math.sin(Math.PI * (u - 0.2)) }), t, SH * quake(t), 1.6 * K(t), 7); } });
  // 8 kerf1 (b40-44): on the beam where it bites; on b42 the cut closes and the top slab tears free (the burst, the shake), the lens
  // pulls back and tilts after it; the cut to ship 2 lands on the strongest hit (b44)
  shot('kerf1', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const k = io(seg(t, 41.6, 44)); const h = hitSmooth(0, t, 0.2) || face(-40.6, CRUST.top);
    const slab = V(0, 12.6, 5).add(V(0, 2.6, -0.7).multiplyScalar(Math.max(0, t - BT(42)))); const look = h.clone().lerp(slab, ss(BT(41.8), BT(43.4), t));
    return jolt(out(LV([-14, 15.2, 26], [-26, 19.5, 47], k), look, lerp(52, 30, k)), t, SH * quake(t), K(t), 8); } });
  // 9 arrive2 (b44-48): ship 2 warps in nose-on at the lens out of the block's direction on the strongest hit and brakes 14 m off,
  // filling the frame; the lens recoils; on b46 it banks away onto the block and the lens eases after it
  shot('arrive2', LOOK, { objMotion: true, flashIn: 0.05, flashColor: 0xd8ecff, cam: (u, lt, c) => { const t = c.t; const s = shipAt(1, t); const d = Math.max(0, t - BT(44));
    const recoil = 1.6 * (1 - Math.exp(-d / 0.06)) * Math.exp(-d / 0.4);
    const pos = V(-38.5, 16.6, 80 + recoil).lerp(V(-31, 19, 86), io(seg(t, 46, 48))); const sp = s.visible ? s.pos : SHIPS[1].station;
    const look = V(-37.5, 15, 40).lerp(sp.clone().lerp(V(-20, 0, 5), 0.5), io(seg(t, 45.8, 47.6)));
    return jolt(out(pos, look, lerp(38, 30, io(seg(t, 46, 48)))), t, SH * quake(t), K(t), 9); } });
  // 10 near2 (b48-52): round ship 2 as it opens up on the bottom edge (b48), ending behind its pilot's shoulder (b52)
  shot('near2', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const X = shipXf(1, t); const k = io(seg(t, 48, 52));
    const p = k < 0.6 ? LV([-13, 3.2, 5], [-7, 3.6, 10], k / 0.6) : LV([-7, 3.6, 10], [0.8, 2.2, 1.1], io((k - 0.6) / 0.4));
    return jolt(out(X(p), X(V(0, 0.6, -8)), lerp(35, 28, k)), t, SH * quake(t) * 0.5, K(t), 10); } });
  // 11 pov2 (b52-56): over the pilot's shoulder: the bottom kerf, ship 1 at work across the block; on b55 the lens pulls up and back out
  // through the glass (lands on the cut to the MASTER, b56)
  shot('pov2', COCKPIT, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const X = shipXf(1, t); const o = ease.inCubic(seg(t, 54.9, 56)), oy = ease.outCubic(seg(t, 54.9, 55.9));
    const eye = X(V(lerp(0.55 - 0.1 * u, 0.4, o), lerp(1.66, 4.2, oy), lerp(-2.45, 6.5, o)));   /* up through the glass first, then back */ const fwd = X(V(-0.1, 0.4, -40)); const h = hitSmooth(1, t);
    return jolt(out(eye, h ? fwd.lerp(h, 0.3) : fwd, lerp(24, 30, o)), t, SH * quake(t), 1.6 * K(t), 11); } });
  // 12 master2 (b56-62): a 30 degree arc on the MASTER as the bottom, right and left slabs crash away on the kicks (b56, b58, b59), the
  // right one throwing its debris at the lens; on b60 ship 3 strafes across the foreground, the lens leans after it, settles on b62
  shot('master2', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const s = shipAt(2, t); const p = io(seg(t, 56, 62));
    const rel = MASTER.pos.clone().sub(MASTER.look).applyAxisAngle(V(0, 1, 0), lerp(-0.2, 0.32, p)).multiplyScalar(lerp(1.0, 0.86, p));
    const k = ss(BT(60), BT(60.6), t) * (1 - io(seg(t, 60.8, 62)));
    return jolt(out(MASTER.look.clone().add(rel), MASTER.look.clone().lerp(s.visible ? s.pos : SHIPS[2].station, 0.3 * k), lerp(35, 30, p)), t, SH * quake(t), K(t), 12); } });
  // 13 chase3 (b62-66): behind ship 3 as it banks onto the emblem and opens fire, closing in; on b64 the lens pushes through its canopy
  // and we are inside, looking up through the glass at the emblem being drawn in fire
  shot('chase3', LOOK, { objMotion: true, clip: [0.03, 40000], cam: (u, lt, c) => { const t = c.t; const X = shipXf(2, t); const a = io(seg(t, 62, 63.6)), b = ease.inOutCubic(seg(t, 63.4, 64.3));
    const lp = LV([3.0, 4.2, 18], [0.5, 2.4, 2.0], a).lerp(SHIP_LOCAL.eye, b); const h = hitSmooth(2, t, 0.15); const ahead = X(lp.clone().add(V(0, 6 * b, -40)));
    return jolt(out(X(lp), h ? ahead.lerp(h, 0.55 + 0.3 * b) : ahead, lerp(30, 21, b)), t, SH * quake(t) * 0.5, K(t) * (1 + 0.6 * b), 13); } });
  // 14 fury (b66-68): the emblem close: its counters punched out on the accents; the lens slides in from the first frame
  shot('fury', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const k = ease.outCubic(seg(t, 66, 68)); return jolt(out(LV([-19.5, -2.5, 27], [-25.9, 1.6, 27.5], k), LV([-22.1, -4.6, 5], [-26.25, 0, 5], k), 40),   /* on the beam that is cutting from the first frame */ t, SH * quake(t) * 0.5, K(t), 14); } });
  // 15 master3 (b68-72): the MASTER: the rough silhouette, pieces popping out on the accents, three beams converging; a slow arc
  shot('master3', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const p = io(seg(t, 68, 72)); const rel = MASTER.pos.clone().sub(MASTER.look).applyAxisAngle(V(0, 1, 0), lerp(0.06, -0.06, p)).multiplyScalar(lerp(1, 0.94, p));
    return jolt(out(MASTER.look.clone().add(rel), MASTER.look, MASTER.lens), t, SH * quake(t) * 0.5, K(t), 15); } });
  // 16 letter (b72-74): the A breaks free, piece by piece on the accents
  shot('letter', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const k = io(seg(t, 72, 74)); return jolt(out(LV([-8.6, 1.0, 31], [-9.3, 1.3, 26.5], k), V(-9.55, 1.4, 5), 40), t, SH * quake(t) * 0.5, K(t), 16); } });
  // 17 engrave (b74-78): level on the plinth; the hot spot writes "by Claude.ai" on the drum fill, the lens tracking it, bumping on
  // every half beat of the fill; the whole line holds, cooling, while the lens eases in
  shot('engrave', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const cx = (ENGRAVE_X[0] + ENGRAVE_X[1]) / 2; const x = lerp(ENGRAVE_X[0] + 3.5, cx, io(seg(t, 74, 76.3)));
    return jolt(out(V(x, -5.7, lerp(25.5, 23.5, io(seg(t, 76, 78)))), V(x, -5.85, 5), 35), t, 0, K(t, 74, 76.1) * 1.3, 17); } });
  // 18 sweep (b78-80): grazing along the faces from the right of the N: the polishing front races towards the lens on the swell;
  // the beams die half a beat before the chord
  shot('sweep', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const k = io(seg(t, 78, 80)); return jolt(out(LV([42, 5.5, 28], [37.5, 4.2, 23], k), LV([12, 1.8, 5], [17, 2.2, 5], k), 30), t, 0, K(t), 18); } });
  // 19 reveal (b80-84): the climax chord: a shockwave of dust and sparks blows off the finished logo and the lens is thrown back (b80-81),
  // then arcs round to the front while a light sweeps across it (b80.4-82.5) and the ships climb into formation above; scrap starts to
  // slide right and the logo shudders (b83)
  shot('reveal', HERO, { objMotion: true, flashIn: 0.05, flashColor: 0xfff0dc, cam: (u, lt, c) => { const t = c.t; const k = io(seg(t, 80.5, 83.5)); const a = lerp(-0.42, -0.04, k);
    const r = 56 + 38 * ease.outExpo(seg(t, 80.45, 81.3)) - 8 * io(seg(t, 81.3, 84));   /* held while the ring grows, thrown back when it hits (b80.45) */
    return jolt(out(V(r * Math.sin(a), lerp(-8, 3.5, k), FACE_Z + r * Math.cos(a)), V(0, lerp(0.5, 5.0, k), 5), 32), t, SH * (quake(t) + 0.25 * ss(BT(83), BT(84), t)), 0, 19); } });
  // 20 alarm (b84-85): inside ship 3, a crash zoom onto the centre screen: "GRAVITY WELL", red, flashing on every half beat
  shot('alarm', COCKPIT, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const X = shipXf(2, t);
    return jolt(out(X(V(0.08, 1.2, -3.12)), X(V(0, 0.98, -3.796)), lerp(24, 50, ease.outCubic(seg(t, 84, 84.45))), { roll: 0.04 }), t, SH * (0.3 + quake(t)), 1.5 * beatBump(t, 84, 84.9, 0.08), 20); } });
  // 21 burn (b85-86): low behind ship 1's engine pods as it finishes the wheel and the nozzles slam to full burn (b85.25), the hull
  // shaking, the world spinning behind it
  shot('burn', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const T0 = BT(85.25); const X = shipXf(0, Math.min(t, T0));
    const s = shipAt(0, t); const tied = X(V(0.1, -0.1, 2)); const look = t < T0 ? tied : s.pos.clone().lerp(tied, Math.exp(-(t - T0) / 0.12));
    return jolt(out(X(V(1.6, -1.1, 10.4)), look, 24), t, SH * (0.35 + quake(t)), 0, 21); } });
  // 22 ride (b86-87): riding off ship 1's left quarter as it flees at full burn over the logo, scrap tumbling past the other way, heavy shake
  shot('ride', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const X = shipXf(0, t);
    return jolt(out(X(V(7.5, -3.8, -21)), X(V(0, 0, -1)), 38, { roll: 0.06 }), t, SH * (0.7 + quake(t)), 0, 22); } });   /* low front three-quarter, the logo shrinking behind */
  // 23 jump (b87-88): under their path, looking down it: ship 1 blasts over the lens on the cut, ships 3 and 2 sweep in from the left,
  // and they jump one after another ahead of us (b87.5, 87.75, 88)
  shot('jump', LOOK, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const k = io(seg(t, 87, 88));
    return jolt(out(V(26, 11, -50 - 5 * k), V(-6, 58, -238).lerp(V(-18, 22, -238), ease.outCubic(k)), lerp(24, 28, k), { roll: 0.05 * (1 - k) }), t, SH * (0.35 + quake(t)), 0, 23); } });   /* ship 1 over the lens on the cut (the faster bolt) */
  // 24 turn (b88-92): near silence. Beside the logo's path, the lens watches it start to slide, then pans off it to what lies ahead and
  // lands on the black hole (b90): enormous, on the right third; it holds while the logo passes on our left and creeps into frame from
  // the left (b91.3), its face rolled round to us, cracking (b90-92)
  const TURN_C = V(-30, 8, 75);
  shot('turn', HERO, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const Lg = logoAt(t);
    const pos = TURN_C.clone().add(V(0, 0.6, 6).multiplyScalar(io(seg(t, 90, 92))));
    const dL = Lg.pos.clone().sub(pos).normalize(); const dB = BH.pos.clone().sub(pos).normalize();
    const k = ease.inOutCubic(seg(t, 88.5, 90)); const yT = yawOf(dB) + 0.18, pT = pitchOf(dB) + 0.02;
    return out(pos, pos.clone().addScaledVector(dirYP(lerp(yawOf(dL), yT, k), lerp(pitchOf(dL), pT, k)), 300), 35); } });
  // 25 shatter (b92-104): one shot. The dark hit: the tide rips the logo apart from the N end to the emblem (shatter.js), the shards
  // stream right into the hole on curved paths (slow motion for the first 0.75 s); the lens trucks right and rides after them, and the
  // hole comes to the centre as they whirl round the disk and die at its rim (b100-103)
  const PX = LOGO_KEYS.find((k) => Math.abs(k[0] - T_X) < 1e-6)[1];
  const CARRY = logoAt(T_X).pos.sub(logoAt(T_X - 0.01).pos).divideScalar(0.01);
  const C_S = PX.clone().add(V(-10, 7, -58));   /* the dark hit punches in: the logo fills the left, its N end in silhouette on the disk */
  shot('shatter', HERO, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const st = shardClock(t);
    if (SHM.shatterCam) { const sc = SHM.shatterCam(t); return jolt(out(sc.pos.clone(), sc.look.clone(), sc.lens, { roll: sc.roll || 0 }), t, SH * quake(t), 0, 25); }
    const pos = C_S.clone().addScaledVector(CARRY, 0.45 * 2.2 * Math.tanh(Math.max(0, st) / 2.2)).add(V(-30, 6, 0).multiplyScalar(io(seg(t, 92.5, 98))));   /* rides after the stream and eases out (no kink when it stops) */
    const dB = BH.pos.clone().sub(pos); const dL = PX.clone().addScaledVector(CARRY, 2.2 * Math.tanh(Math.max(0, st) / 2.2)).sub(pos);
    const k = io(seg(t, 93, 101)); const y = lerp(0.5 * (yawOf(dL) + yawOf(dB)), yawOf(dB) + 0.06, k), p = lerp(0.5 * (pitchOf(dL) + pitchOf(dB)), pitchOf(dB), k);
    return jolt(out(pos, pos.clone().addScaledVector(dirYP(y, p), 500), lerp(24, 34, io(seg(t, 93, 104)))), t, SH * quake(t), 0, 25); } });
  // 26 date (b104-112): a cut closer, the hole on the upper third: the date in steel flies in past the lens (b103.5) and brakes across
  // the disk band below the shadow on the cut (b104), holds, cracks (b108); its letters are torn off one by one into the hole
  // (b109-112), the middle first; the lens creeps in
  shot('date', HERO, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const pos = DATE_C.clone().addScaledVector(DATE_IN, 14 * io(u));
    return jolt(out(pos, BH.pos.clone().add(V(0, -DATE_DROP, 0)), lerp(26, 27.5, io(u))), t, SH * quake(t) * 0.5, 0, 26); } });
  // 27 end (b112-117): the hole alone; the last letter flashes on the horizon (b112); an accelerating push into its shadow: black by b114
  shot('end', HERO, { objMotion: true, cam: (u, lt, c) => { const t = c.t; const k = ease.inCubic(seg(t, 112, 114));
    const pos = DATE_C.clone().addScaledVector(DATE_IN, 14).lerp(BH.pos, 0.45 * k); return jolt(out(pos, BH.pos.clone().add(V(0, -DATE_DROP * (1 - k), 0)), lerp(27.5, 140, k)), t, SH * quake(t) * 0.4, 0, 27); } });
}
// where the shatter shot ends (after its truck), and where the date shot stands: half way from there to the hole, level with it,
// the hole on the upper third (look DATE_DROP below its centre); shatter.js places the steel date for this camera
const _PX = LOGO_KEYS.find((k) => Math.abs(k[0] - T_X) < 1e-6)[1];
export const SHAT_END = _PX.clone().add(V(-10, 7, -58)).add(V(-30, 6, 0)).addScaledVector(logoAt(T_X).pos.sub(logoAt(T_X - 0.01).pos).divideScalar(0.01), 0.45 * 2.2);
export const DATE_C = V(-173.3, -21.7, 763.7);   /* fixed (was 0.55 of the way from the hole to the v3 shatter end): the steel date is laid out for it */
export const DATE_IN = BH.pos.clone().sub(DATE_C).normalize();   /* the date shot creeps 14 m towards the hole */
export const DATE_DROP = 50;
export const FINALE_SHOTS = new Set(['turn', 'shatter', 'date', 'end']);
