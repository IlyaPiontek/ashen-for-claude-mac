// ASHEN by Claude.ai v3 — choreography. Every function here is a pure function of film time (FAILURE_MODES 89).
// The cut plan says which ship traces which line when, and which pieces of the block come free on which beat (v3: every
// release on a kick or a half-beat hit). The ships fly attack passes round their stations (two-bar cycles, so they move with
// the music), climb into formation above the finished logo, get the alarm, wheel round and flee at full burn, and jump.
// The black hole's tide drags the logo past the lens and rolls its face to us; on the dark hit it shatters (shatter.js owns the
// shards); the date follows.
import * as THREE from 'three';
import { BT, BEAT, beatPhase, ACCENTS } from './beats.js';
import { FACE_Z, SHIPS, BH, CRUST, LOGO_BOX, ENGRAVE } from './layout.js';
import { clamp, lerp, smoothstep as ss, ease, rng } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
export const face = (u, v, dz = 0) => V(u, v, FACE_Z + dz);
const halfUp = (b) => Math.ceil((b + 0.15) * 2) / 2;   /* the next half beat at least 0.15 beats after b: releases land on the grid */
/* a piece pops on the first accent of the score (>= 0.4) within a beat after its cut closes, else on the next half beat */
const popAt = (b) => { const a = ACCENTS.find(([ab, k]) => k >= 0.4 && ab >= b + 0.15 && ab <= b + 1.0); return a ? a[0] : halfUp(b); };

// ---------------------------------------------------------------- the cut plan
// A cut is a beam path on the face, traced by one ship between beats b0 and b1 (constant speed along the path).
export const CUTS_PLAN = [
  // ship 1: the top slab (right to left), then the line between emblem and wordmark, then the right slab
  { id: 'topCut', ship: 0, b0: 34, b1: 42, path: [[40.6, CRUST.top], [-40.6, CRUST.top]] },
  { id: 'midCut', ship: 0, b0: 44.5, b1: 51.5, path: [[-15.6, CRUST.top], [-15.6, CRUST.bottom]] },
  { id: 'rightCut', ship: 0, b0: 52.5, b1: 57.4, path: [[CRUST.right, CRUST.top], [CRUST.right, CRUST.bottom]] },
  // ship 2: the bottom slab (right to left), then the left slab
  { id: 'bottomCut', ship: 1, b0: 48, b1: 55.8, path: [[40.6, CRUST.bottom], [-40.6, CRUST.bottom]] },
  { id: 'leftCut', ship: 1, b0: 56.3, b1: 58.6, path: [[CRUST.left, CRUST.top], [CRUST.left, CRUST.bottom]] },
];
// the outer slabs: name, rect [u0,u1,v0,v1], beat it comes free (v3: on the kicks 42, 56, 58 and the hit on 59), drift, spin
export const CRUST_PIECES = [
  { name: 'top', rect: [-40, 40, CRUST.top, 15], rel: 42, vel: [0, 2.6, -0.7], spin: [0.05, 0.004, -0.01] },
  { name: 'bottom', rect: [-40, 40, -15, CRUST.bottom], rel: 56, vel: [0, -2.7, -0.7], spin: [-0.055, -0.006, 0.012] },
  { name: 'right', rect: [CRUST.right, 40, CRUST.bottom, CRUST.top], rel: 58, vel: [5.4, 0.3, -1.6], spin: [0.01, -0.065, 0.03] },
  { name: 'left', rect: [-40, CRUST.left, CRUST.bottom, CRUST.top], rel: 59, vel: [-5.4, -0.2, -1.6], spin: [-0.012, 0.065, -0.025] },
];
// inner pieces: owner ship, the beats over which it cuts round the piece; it comes free on the next half beat (v3)
export const INNER = [
  ['emTL', 2, 62.5, 63.5, [-37, -30.4, 4.6, 10.2]], ['emTR', 2, 63.6, 64.6, [-22.1, -15.6, 4.6, 10.2]],
  ['emBL', 2, 64.7, 65.6, [-37, -30.4, -10.2, -4.6]], ['emBR', 2, 65.7, 66.6, [-22.1, -15.6, -10.2, -4.6]],
  ['emC0', 2, 66.7, 67.4, [-32.4, -29.0, 1.4, 4.6]], ['emC1', 2, 67.5, 68.2, [-23.5, -20.1, 1.4, 4.6]], ['emC2', 2, 68.3, 69.0, [-28.0, -24.5, -6.2, -4.2]],
  ['emTri', 2, 69.1, 69.8, [-27.6, -24.9, -1.2, 1.7]],
  ['gAS', 1, 61.5, 62.8, [-4.7, -3.1, -4, 7]], ['sUR', 1, 62.9, 64.2, [-1.0, 5.3, 2.6, 4.9]], ['sLL', 1, 64.3, 65.6, [-3.0, 3.3, -1.9, 0.4]],
  ['gSH', 1, 65.7, 66.9, [5.4, 7.0, -4, 7]], ['upL', 1, 67.0, 68.6, [-15.6, 6.0, 7.05, 10.15]], ['loL', 1, 68.7, 70.3, [-15.6, 10.0, -10.15, -7.05]],
  ['gEA', 1, 70.4, 71.9, [-16.9, -14.4, -4, 7]],
  ['aSide', 1, 72.1, 72.6, [-14.3, -12.6, 1.5, 7]], ['aTri', 1, 72.7, 73.2, [-11.4, -9.2, 0.6, 3.1]], ['aLow', 1, 73.3, 73.8, [-11.3, -7.8, -4, -1.6]],
  ['hUp', 0, 61.0, 62.1, [9.1, 13.4, 2.6, 7]], ['hLo', 0, 62.2, 63.3, [9.1, 13.4, -4, 0.4]], ['gHE', 0, 63.4, 64.4, [15.5, 17.1, -4, 7]],
  ['eUR', 0, 64.5, 65.6, [19.2, 24.9, 2.6, 4.9]], ['eLR', 0, 65.7, 66.8, [19.2, 24.9, -1.9, 0.4]], ['gEN', 0, 66.9, 67.9, [25.0, 26.6, -4, 7]],
  ['nTR', 0, 68.0, 69.1, [30.5, 32.9, 3.4, 6.9]], ['nBL', 0, 69.2, 70.3, [28.7, 31.0, -3.9, -0.4]], ['gNR', 0, 70.4, 71.3, [35.1, 37, -4, 7]],
  ['upR', 0, 71.4, 72.6, [6.0, 37, 7.05, 10.15]], ['loR', 0, 72.7, 73.9, [10.0, 37, -10.15, -7.05]],
].map(([name, ship, b0, b1, rect]) => ({ name, ship, b0, b1, rel: popAt(b1), rect }));
// the engraving: ship 2 writes "by Claude.ai" along the plinth, left to right, on the drum fill (b74-76)
export const ENGRAVE_PLAN = { ship: 1, b0: 74, b1: 76 };
export let ENGRAVE_X = [3.3, 17.4];
export function setEngraveSpan(x0, x1) { ENGRAVE_X = [x0, x1]; }
// the polishing sweep: ships 1 and 3, on the held swell (b76-79.5); the beams die half a beat before the chord
export const SWEEP_PLAN = { ships: [0, 2], b0: 76, b1: 79.5, u0: -35.6, u1: 35.6 };
export const T_BEAMS_OFF = BT(79.5);
export const sweepU = (t) => lerp(SWEEP_PLAN.u0, SWEEP_PLAN.u1, clamp((t - BT(SWEEP_PLAN.b0)) / (BT(SWEEP_PLAN.b1) - BT(SWEEP_PLAN.b0))));
// ship 1's targeting scan across the raw face (monolith.js uScanT; spacefx scanFan), on the accent at b30
export const SCAN = { ship: 0, b0: 30, b1: 31.5 };
export const T_PULL = BT(92);

const PIECE_PATHS = {};
export function setPiecePaths(map) { Object.assign(PIECE_PATHS, map); }
const rectPath = ([u0, u1, v0, v1]) => [[u0, v1], [u1, v1], [u1, v0], [u0, v0], [u0, v1]];
export const allCuts = () => [...CUTS_PLAN, ...INNER.map((p) => ({ id: 'cut_' + p.name, ship: p.ship, b0: p.b0, b1: p.b1, path: PIECE_PATHS[p.name] || rectPath(p.rect), piece: p.name }))];

const lens = new WeakMap();
export function along(path, f) {
  let L = lens.get(path); if (!L) { L = [0]; for (let i = 1; i < path.length; i++) L.push(L[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1])); lens.set(path, L); }
  const s = clamp(f) * L[L.length - 1]; let i = 1; while (i < L.length - 1 && L[i] < s) i++;
  const k = (s - L[i - 1]) / Math.max(1e-9, L[i] - L[i - 1]); return [lerp(path[i - 1][0], path[i][0], k), lerp(path[i - 1][1], path[i][1], k)];
}
export const pathLength = (path) => { along(path, 0); const L = lens.get(path); return L[L.length - 1]; };

let CUT_CACHE = null;
function cutsOf(ship) { if (!CUT_CACHE) { CUT_CACHE = [[], [], []]; for (const c of allCuts()) CUT_CACHE[c.ship].push(c); CUT_CACHE.forEach((l) => l.sort((a, b) => a.b0 - b.b0)); } return CUT_CACHE[ship]; }
export function invalidateCuts() { CUT_CACHE = null; }
export function beamJob(ship, t) {
  if (t >= T_BEAMS_OFF) return { on: false };
  for (const c of cutsOf(ship)) { const t0 = BT(c.b0), t1 = BT(c.b1); if (t >= t0 && t <= t1) return { on: true, kind: 'cut', cut: c, f: (t - t0) / (t1 - t0), uv: along(c.path, (t - t0) / (t1 - t0)) }; }
  if (ship === ENGRAVE_PLAN.ship) { const t0 = BT(ENGRAVE_PLAN.b0), t1 = BT(ENGRAVE_PLAN.b1); if (t >= t0 && t <= t1) { const f = (t - t0) / (t1 - t0); return { on: true, kind: 'engrave', f, uv: engravePoint(f) }; } }
  if (SWEEP_PLAN.ships.includes(ship)) { const t0 = BT(SWEEP_PLAN.b0), t1 = BT(SWEEP_PLAN.b1); if (t >= t0 && t <= t1) { const f = (t - t0) / (t1 - t0); return { on: true, kind: 'sweep', f, uv: sweepPoint(ship, f) }; } }
  return { on: false };
}
export function engravePoint(f) { const x = lerp(ENGRAVE_X[0], ENGRAVE_X[1], f); return [x, ENGRAVE.cy + 0.9 * Math.sin(f * 260)]; }
export function sweepPoint(ship, f) { const x = lerp(SWEEP_PLAN.u0, SWEEP_PLAN.u1, f) + 0.6 * Math.sin(f * 90 + ship); const y = ship === 0 ? 4.5 + 4.5 * Math.sin(f * 70) : -3.5 + 4.5 * Math.sin(f * 70 + 1.7); return [x, y]; }

// ---------------------------------------------------------------- ships
// The drop out of warp: until `arrive` the ship is a streak far up its line; it appears `drop` m up the line and brakes into
// station with time constant `brake` (ship 3's long brake is its strafing run across the face).
export function warpState(i, t) {
  const S = SHIPS[i]; const ta = BT(S.arrive); const tau = t - ta;
  return { tau, pre: ss(-1.0, 0, tau) * (tau < 0 ? 1 : 0), flash: tau >= 0 ? Math.exp(-tau / 0.16) : 0, streak: tau > -0.22 && tau < 0.12 ? 1 - Math.abs(tau + 0.05) / 0.17 : 0, arrived: tau >= 0 };
}
const _m = new THREE.Matrix4();
const UP = V(0, 1, 0);
function aimAt(i, t) {
  const j = beamJob(i, t); if (j.on) return face(j.uv[0], j.uv[1]);
  let prev = null, next = null;
  for (const c of cutsOf(i)) { if (BT(c.b1) <= t) prev = c; else if (!next && BT(c.b0) > t) next = c; }
  const P = prev ? face(...along(prev.path, 1)) : face(0, 0); const N = next ? face(...along(next.path, 0)) : face(0, 0);
  const t0 = prev ? BT(prev.b1) : t - 1, t1 = next ? BT(next.b0) : t + 1; return P.lerp(N, ss(t0, t1, t));
}
// after the sweep: formation above the finished logo, noses to the lens of the reveal (heroic), then the bolt
export const FORM = [V(16, 15.5, 30), V(-22, 17, 26), V(-2, 19.5, 40)];   /* just above the logo, in front of it: in the reveal's frame */
export const T_FORM = [BT(79.6), BT(82.5)];                  // climb into formation (on the chord)
export const T_ALARM = BT(84);                              // the HUD screams (on the beat; flashes on every half beat)
export const T_WHEEL = [BT(84.5), BT(85.25)];               // they wheel round on the alarm; the burners slam on b85.25 (the 'burn' shot)
export const T_JUMP = [BT(87.5), BT(87.75), BT(88)];        // ship i jumps (the last on the cut into the silence)
export function boostAt(i, t) {
  const S = SHIPS[i]; const tau = t - BT(S.arrive);
  const strafe = i === 2 ? 0.55 * ss(-0.1, 0.1, tau) * (1 - ss(0.9, 2.0, tau)) : 0;
  const climb = 0.35 * ss(T_FORM[0], T_FORM[0] + 0.4, t) * (1 - ss(T_FORM[1] - 0.6, T_FORM[1], t)) + 0.15 * ss(T_FORM[1] - 0.6, T_FORM[1], t);   /* idling engines glow in formation (Fable: ships brighter) */
  const bolt = ss(BT(85.25) - 0.02, BT(85.5), t);
  return Math.max(strafe, climb, bolt);
}
export const alarmAt = (t) => ss(T_ALARM - 0.04, T_ALARM, t) * (1 - ss(T_JUMP[2] - 0.1, T_JUMP[2], t));   /* full on the alarm's first frame (Fable r0) */
export const alarmPhase = (t) => { const b = 2 * (t - BT(0)) / BEAT; return b - Math.floor(b); };   /* a flash on every half beat: the four klaxon cues */
// the bolt: away from the hole (-z, over the logo), accelerating hard; distance travelled since the burners lit
const boltDist = (tau) => tau <= 0 ? 0 : 60 * tau * tau + 50 * tau * tau * tau;   /* v3 r1: a lunge on ignition (half size in ~8 frames from the burn camera) */
const ESC = [V(0.18, 0.05, -1), V(-0.2, 0.12, -1), V(0.02, -0.04, -1)].map((v) => v.normalize());
export function shipAt(i, t) {
  const S = SHIPS[i]; const w = warpState(i, t);
  if (!w.arrived) return { visible: false, warp: w, pos: S.station.clone().addScaledVector(S.from, S.drop || 42), quat: Q(), boost: 0 };
  const tau = w.tau;
  // attack passes: a slow two-bar figure-of-eight round the station (period 8 beats), plus the arrival's brake
  const ph = (t - BT(S.arrive)) / (8 * BEAT) * 2 * Math.PI;
  const amp = ss(0.3, 2.5, tau);
  const pass = V(4.2 * Math.sin(ph + i * 2.1), 1.6 * Math.sin(2 * ph + i * 1.3), 2.4 * Math.sin(ph + 0.9 + i * 0.7)).multiplyScalar(amp);
  const pos = S.station.clone().add(pass).addScaledVector(S.from, (S.drop || 42) * Math.exp(-tau / (S.brake || 0.22)));
  // formation: climb off the work into a line above the logo, facing the lens of the reveal
  const kf = ease.inOutSine(ss(T_FORM[0] + i * 0.08, T_FORM[1] + i * 0.08, t));
  if (kf > 0) pos.lerp(FORM[i].clone().add(V(0.6 * Math.sin(t * 0.9 + i), 0.4 * Math.sin(t * 1.3 + i * 2), 0)), kf);
  // the bolt: wheel round (T_WHEEL), then away along ESC at full burn
  const tb = t - BT(85.25); pos.addScaledVector(ESC[i], boltDist(tb));   /* full burn from b85.25: over the lens at b87, the jumps b87.5-88 */
  // orientation: arrival line -> beam target -> formation (nose +z, to the lens) -> wheeled round (nose along ESC)
  const target = aimAt(i, t);
  if (i === 2) { const d = target.clone().sub(pos); const hz = Math.hypot(d.x, d.z); const p = Math.atan2(d.y, hz); const pc = Math.min(p, 0.3); target.copy(pos).add(V(d.x, Math.tan(pc) * hz, d.z)); }
  _m.lookAt(pos, target, UP); const qAim = Q().setFromRotationMatrix(_m);
  _m.lookAt(pos, pos.clone().sub(S.from), UP); const qIn = Q().setFromRotationMatrix(_m);
  _m.lookAt(pos, pos.clone().add(V(0.05 * (i - 1), -0.08, 1)), UP); const qForm = Q().setFromRotationMatrix(_m);
  _m.lookAt(pos, pos.clone().add(ESC[i]), UP); const qEsc = Q().setFromRotationMatrix(_m);
  const kw = ease.inOutCubic(ss(T_WHEEL[0] + i * 0.05, T_WHEEL[1] + i * 0.05, t));
  const aimK = i === 1 ? ss(1.0, 1.9, tau) : ss(0.05, 0.95, tau);   /* ship 2 holds nose-on to the lens, then banks away on b46 */
  const quat = qIn.clone().slerp(qAim, aimK).slerp(qForm, kf).slerp(qEsc, kw);
  // bank: into the strafe, the settle after the drop, the formation hover, the hard wheel (roll through it)
  const roll = 0.35 * Math.exp(-tau / 0.5) * Math.sin(tau * 5) + (i === 2 ? -0.7 * ss(0, 0.4, tau) * (1 - ss(0.8, 2.2, tau)) : 0) + (i === 1 ? 0.9 * Math.sin(Math.PI * ss(1.0, 1.9, tau)) : 0)
    + 0.18 * Math.sin(ph * 2 + i) * amp * (1 - kf) + (i === 1 ? -1 : 1) * 1.1 * Math.sin(Math.PI * kw);
  quat.multiply(Q().setFromAxisAngle(V(0, 0, 1), roll));
  const out = T_JUMP[i];
  return { visible: t < out + 0.02, warp: w, pos, quat, leaving: Math.max(0, t - T_WHEEL[1]), jumpOut: out, jumpFlash: t >= out ? Math.exp(-(t - out) / 0.18) : 0, boost: boostAt(i, t) };
}
export function beamAt(i, t) { const j = beamJob(i, t); if (!j.on) return { on: false }; return { on: true, kind: j.kind, to: face(j.uv[0], j.uv[1], j.kind === 'cut' ? -0.02 : 0.0), uv: j.uv, cut: j.cut, f: j.f }; }

// ---------------------------------------------------------------- freed pieces
const BHdir = BH.pos.clone().normalize();
export const pullK = (t) => ss(BT(83), BT(92), t);           /* the tide: debris starts to stream towards the hole (fx.dust pull) */
export function pullOffset(t, seed, k = 1) {
  const r = rng(9000 + seed * 31); const early = r() < 0.3; const t0 = early ? BT(86) + r() * 2.0 : BT(88.5) + r() * 1.5 * k; const tau = Math.max(0, t - t0);
  const a = (early ? 30 + r() * 30 : 120 + r() * 120) / k; return BHdir.clone().multiplyScalar(0.5 * a * tau * tau);
}
export function pieceMotion(p, t, centre) {
  const tr = BT(p.rel); if (t < tr) return { attached: true, pos: V(), quat: Q(), age: 0 };
  const tau = t - tr; const r = rng(500 + p.seed);
  const sp0 = tau - 0.35 * (1 - Math.exp(-tau / 0.35));
  let pos;
  if (p.vel) pos = V(...p.vel).multiplyScalar(sp0);
  else { const back = 3.6 + r() * 2.4; const clear = 11 / back; const out = V(centre.x / 36, centre.y / 12, 0).multiplyScalar(1.2 + r() * 1.4).add(V(r() - 0.5, r() - 0.5, 0).multiplyScalar(0.8));
    const so = Math.max(0, tau - clear); pos = V(0, 0, -back * sp0 - 0.7 * so * so).addScaledVector(out, so * so / (so + 1.2)); }
  pos.add(pullOffset(t, p.seed, p.big ? 2.2 : 1));
  const sp = p.spin ? V(...p.spin) : V(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.5);
  const spin = p.vel ? 1 : ss(0.5, 3.0, tau);
  const ang = sp.length() * (p.vel ? tau : Math.max(0, tau - 0.6) * spin); const quat = ang > 0 ? Q().setFromAxisAngle(sp.clone().normalize(), ang) : Q();
  return { attached: false, pos, quat, age: tau };
}

// ---------------------------------------------------------------- the logo: the tide takes it (shatter.js takes over at T_X)
// It holds through the reveal; creeps from the alarm; on the turn it is dragged towards the hole, past the lens on the right
// (b90.6-91), rolls its face round to us (the tide), and hangs silhouetted against the disk, ~130 m off, when it breaks (b92).
const diskN = V(0, Math.cos(BH.tilt), -Math.sin(BH.tilt)).normalize();
export const DISK_N = diskN;
export const T_X = BT(92);
export const LOGO_KEYS = [[BT(80), V(0, 0, 0)], [BT(84), V(0, 0, 0)], [BT(86), V(0, 0.2, 1.2)], [BT(88), V(0.4, 0.6, 5)], [BT(89), V(0, 1.0, 18)],
  [BT(90), V(-2, 1.3, 52)], [BT(91), V(-6, 1.2, 110)], [BT(92), V(-12, 0.6, 195)], [BT(93), V(-24, -1, 300)]];   /* v3 r0: it passes the lens on its left (b90.5) while the lens holds on the hole, and creeps in from the frame's left */
function keyed(K, t) { if (t <= K[0][0]) return K[0][1].clone(); const n = K.length; if (t >= K[n - 1][0]) return K[n - 1][1].clone();
  let i = 0; while (t > K[i + 1][0]) i++; const slope = (j) => { const a = K[Math.max(0, j - 1)], b = K[Math.min(n - 1, j + 1)]; return b[1].clone().sub(a[1]).divideScalar(b[0] - a[0]); };
  const [t0, p0] = K[i], [t1, p1] = K[i + 1]; const m0 = i === 0 ? V() : slope(i), m1 = slope(i + 1); const h = t1 - t0, u = (t - t0) / h, u2 = u * u, u3 = u2 * u;
  return p0.clone().multiplyScalar(2 * u3 - 3 * u2 + 1).addScaledVector(m0, (u3 - 2 * u2 + u) * h).addScaledVector(p1, -2 * u3 + 3 * u2).addScaledVector(m1, (u3 - u2) * h); }
export function logoAt(t) {
  const tr = ss(BT(83), BT(88), t);   // the tremor grows from the alarm
  const shake = new THREE.Euler(0.01 * tr * Math.sin(t * 47), 0.007 * tr * Math.sin(t * 39 + 1), 0.009 * tr * Math.sin(t * 61 + 2));
  const pos = keyed(LOGO_KEYS, t);
  const yaw = -Math.PI * ease.inOutSine(ss(BT(89.6), BT(91.8), t)) - 0.22 * ss(BT(90.5), BT(92), t);   // the tide turns its face round to the lens behind it; the N end swings towards the hole
  const tilt = 0.08 * ss(BT(89), BT(92), t);
  const q = Q().setFromEuler(new THREE.Euler(shake.x + tilt, yaw + shake.y, shake.z - 0.5 * tilt));
  const strain = ss(BT(90), BT(92), t);   // shatter.js draws the cracks from this
  return { visible: t < T_X + 0.001, pos, quat: q, scale: V(1, 1, 1), stretch: 0, glow: 0, heat: 0, strain, phase: t < BT(88) ? 0 : 1 };
}

// ---------------------------------------------------------------- the date (shatter.js shatterDate breaks it at tX)
export const DATE = { text: '22. December 2026', tIn: BT(103.5), tFull: BT(104), tCrack: BT(108), tX: BT(109), tGone: BT(112) };   /* v3 r0: steel letters past the lens, braking on b104 */
export function dateAt(t) {
  if (t < DATE.tIn - 0.01 || t > DATE.tX + 0.001) return { visible: false };
  return { visible: true, alpha: ss(DATE.tIn, DATE.tFull, t), strain: ss(DATE.tCrack, DATE.tX, t) };
}

// ---------------------------------------------------------------- what tools/framing.mjs measures (boxes in each object's own frame)
export function framingTargets(t) {
  const L = logoAt(t); const out = [{ name: 'logo', visible: L.visible, pos: L.pos, quat: L.quat, scale: L.scale, half: [35.55, 9.3, 5] }];
  const tg = V((ENGRAVE_X[0] + ENGRAVE_X[1]) / 2, ENGRAVE.cy, FACE_Z).multiply(L.scale).applyQuaternion(L.quat).add(L.pos);
  out.push({ name: 'tagline', visible: L.visible, pos: tg, quat: L.quat, scale: L.scale, half: [(ENGRAVE_X[1] - ENGRAVE_X[0]) / 2, ENGRAVE.height / 2, 0.1] });
  out.push({ name: 'hole', visible: true, pos: BH.pos, quat: Q(), scale: V(1, 1, 1), half: [BH.diskOut * BH.rs, BH.diskOut * BH.rs * 0.35, BH.diskOut * BH.rs] });
  SHIPS.forEach((S, i) => { const s = shipAt(i, t); out.push({ name: 'ship' + (i + 1), visible: !!s.visible, pos: s.pos, quat: s.quat, scale: V(1, 1, 1), half: [6.5, 1.6, 8] }); });
  return out;
}
