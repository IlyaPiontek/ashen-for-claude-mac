// ASHEN RISING — choreography: every ship, the risen ship, the albatross and the lightning as pure functions of film time.
// Ships ride the CPU swell (layout.js hullFrame: heave, pitch, roll over the hull's footprint) and heel to leeward in the gale.
// v1b (Fable round 0): the risen ship approaches under F11's wake (the deep shot), slides past her starboard side (dread), its mast
// tips break the surface on b74 / b76 / b78, the bow bursts out on b80 to 27 degrees bow-up, holds, and the hull slams down on b86;
// the eruption's ring waves throw the nearest ships aside (surge). F0 digs her bow in on the beats the music hits (b8, b10, b12, b50).
import * as THREE from 'three';
import { BT } from './beats.js';
import { FLEET, SHIP_LEN, SHIP_BEAM, ASH, RISE_REL, RISE_BEATS, WIND_TO, swellHeight, hullFrame } from './layout.js';
import { clamp, lerp, smoothstep as ss, ease } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const E = new THREE.Euler();
// orientation from heading (yaw, 0 = bow toward -z), pitch (bow up +), roll (port up +), in that order (yaw, then pitch, then roll)
export function shipQuat(heading, pitch, roll, out = new THREE.Quaternion()) { E.set(pitch, heading, -roll, 'YXZ'); return out.setFromEuler(E); }
const beatOf = (t) => (t - BT(0)) / (BT(1) - BT(0));

// monotone cubic (Fritsch-Carlson) through keys [[x, y], ...]: no overshoot between keys; flat at local extrema
function monotone(keys) {
  const n = keys.length, X = keys.map((k) => k[0]), Y = keys.map((k) => k[1]); const d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((Y[i + 1] - Y[i]) / (X[i + 1] - X[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) { if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i]; const h = a * a + b * b; if (h > 9) { const k = 3 / Math.sqrt(h); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; } }
  return (x) => {
    if (x <= X[0]) return Y[0]; if (x >= X[n - 1]) return Y[n - 1];
    let i = 0; while (x > X[i + 1]) i++; const h = X[i + 1] - X[i], u = (x - X[i]) / h; const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * Y[i] + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * Y[i + 1] + (u3 - u2) * h * m[i + 1];
  };
}
// Catmull-Rom through points P[i] at parameters K[i] (non-uniform: tangents from the neighbours' finite differences); optional velocity
function spline3(K, P) {
  const n = K.length; const T = P.map((p, i) => { if (i === 0) return P[1].clone().sub(P[0]).divideScalar(K[1] - K[0]); if (i === n - 1) return P[n - 1].clone().sub(P[n - 2]).divideScalar(K[n - 1] - K[n - 2]);
    return P[i + 1].clone().sub(P[i - 1]).divideScalar(K[i + 1] - K[i - 1]); });
  return (x, out = V(), vel = null) => {
    if (x <= K[0]) { out.copy(P[0]).addScaledVector(T[0], x - K[0]); if (vel) vel.copy(T[0]); return out; }
    if (x >= K[n - 1]) { out.copy(P[n - 1]).addScaledVector(T[n - 1], x - K[n - 1]); if (vel) vel.copy(T[n - 1]); return out; }
    let i = 0; while (x > K[i + 1]) i++; const h = K[i + 1] - K[i], u = (x - K[i]) / h, u2 = u * u, u3 = u2 * u;
    out.set(0, 0, 0).addScaledVector(P[i], 2 * u3 - 3 * u2 + 1).addScaledVector(T[i], (u3 - 2 * u2 + u) * h).addScaledVector(P[i + 1], -2 * u3 + 3 * u2).addScaledVector(T[i + 1], (u3 - u2) * h);
    if (vel) vel.set(0, 0, 0).addScaledVector(P[i], (6 * u2 - 6 * u) / h).addScaledVector(T[i], 3 * u2 - 4 * u + 1).addScaledVector(P[i + 1], (-6 * u2 + 6 * u) / h).addScaledVector(T[i + 1], 3 * u2 - 2 * u);
    return out;
  };
}

// ---------------------------------------------------------------- the fleet
const T_RISE = BT(RISE_BEATS.erupt);
const courseAt = (S, t) => S.heading + 0.035 * Math.sin(0.11 * t + S.seed) + 0.02 * Math.sin(0.27 * t + 2.1 * S.seed);
// Tracks are integrated once at load in fine steps (pure: the same table every run) and interpolated. Until the rise every ship
// holds its (wandering) course; from the eruption each ship within ESC_R of the risen ship steers away from it (turn rate limited,
// reacting later the farther it is), cracks on more sail (+25%) and lies over as the wind comes on the beam.
const T0 = -30, T1 = 75, DT = 0.05, NT = Math.ceil((T1 - T0) / DT) + 1, ESC_R = 420, TURN = 0.21, I0 = Math.round(-T0 / DT);
// pass 1: the course alone (what every ship does until the rise; the risen ship's approach is laid out against F11's)
function courseTable(S) {
  const a = new Float64Array(NT * 4); let x = S.x0, z = S.z0, h = courseAt(S, 0), esc = 0; a.set([x, z, h, 0], I0 * 4);
  for (let k = I0; k > 0; k--) { const tm = T0 + (k - 0.5) * DT; const hh = courseAt(S, tm); x -= -Math.sin(hh) * S.speed * DT; z -= -Math.cos(hh) * S.speed * DT; a.set([x, z, courseAt(S, T0 + (k - 1) * DT), 0], (k - 1) * 4); }
  x = S.x0; z = S.z0;
  for (let k = I0; k < NT - 1; k++) { const tm = T0 + (k + 0.5) * DT; const want = courseAt(S, tm) + esc;
    let dh = want - h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); const rate = clamp(dh / 1.2, -TURN, TURN); h += rate * DT; esc = h - courseAt(S, tm);
    x += -Math.sin(h) * S.speed * DT; z += -Math.cos(h) * S.speed * DT; a.set([x, z, h, rate], (k + 1) * 4); }
  return a;
}
function tabM(a, t) {
  const u = clamp((t - T0) / DT, 0, NT - 1.0001); const k = Math.floor(u), f = u - k, o = k * 4;
  let dh = a[o + 6] - a[o + 2]; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  return { x: a[o] + (a[o + 4] - a[o]) * f, z: a[o + 1] + (a[o + 5] - a[o + 1]) * f, h: a[o + 2] + dh * f, rate: a[o + 3] + (a[o + 7] - a[o + 3]) * f };
}
const COURSE = FLEET.map(courseTable);
// a point given in a ship's yaw frame on its course (x starboard, z astern) to world x, z
function courseRel(i, t, rx, rz) { const p = tabM(COURSE[i], t); const c = Math.cos(p.h), s = Math.sin(p.h); return [p.x + rx * c + rz * s, p.z - rx * s + rz * c, p.h]; }

// ---------------------------------------------------------------- where the risen ship comes up: beside F11 (RISE_REL in her frame at b80)
const [RX, RZ] = courseRel(RISE_REL.ship, T_RISE, RISE_REL.x, RISE_REL.z);
export const RISE = { x: RX, z: RZ };
export const RISE_SHIP = RISE_REL.ship;

// ---------------------------------------------------------------- the risen ship's rise: waterline height and pitch by beat
// mast trucks of the ash ship (local, galleon.js at ASH.scale): fore, main, mizzen; the stem head
export const ASH_TIPS = [V(0, 54.69, -22.04), V(0, 63.97, -2.71), V(0, 41.33, 16.18)];
export const ASH_STEM = V(0, 12.3, -36.0);
const tipLift = (P, p) => P.y * Math.cos(p) - P.z * Math.sin(p);        // a local point's height above the origin at bow-up pitch p
// the fore topsail yard's centre (galleon.js MASTS.fore.ts: 29.4 m up the foremast at z -14.5, design units, x1.45)
export const ASH_YARD_FTS = V(0, 42.63, -21.03);
// the beats things break the surface: the main truck b74, the fore truck b76, the fore topsail yard b78 (v1d, Fable r0c: the b78
// accent must be seen; the mizzen truck came up behind her own canvas), the stem on b80: solve the origin's height there
const P_AT = { 74: 0.06, 76: 0.10, 78: 0.12, 80: 0.30 };
const Y74 = -tipLift(ASH_TIPS[1], P_AT[74]), Y76 = -tipLift(ASH_TIPS[0], P_AT[76]), Y78 = -tipLift(ASH_YARD_FTS, P_AT[78]), Y80 = -tipLift(ASH_STEM, P_AT[80]);
/* v25c (Fable r4 3.6): she topped out like a lift (34 m/s^2, then a 0.9 s hold at -1 m with the bow held at 27 degrees). Now ballistic from
   b80 (20 m/s, 10 m/s^2: the top at b84), the pitch-over already under way from b83 */
const BAL = (b) => Y80 + 20 * (b - 80) * 0.5 - 5 * ((b - 80) * 0.5) ** 2;
const ASH_Y = monotone([[52, -98], [64, -95], [70, -80], [74, Y74], [76, Y76], [78, Y78], [80, Y80], [81, BAL(81)], [82, BAL(82)], [83, BAL(83)], [84, BAL(84)], [84.6, -2.2], [85.3, -0.6], [86, 1.1], [87, 0.5], [88.5, -0.35], [90, 0.2], [92, 0.0]]);
const ASH_P = monotone([[52, 0], [64, 0], [70, 0.02], [74, P_AT[74]], [76, P_AT[76]], [78, P_AT[78]], [80, P_AT[80]], [81.5, 0.43], [82.6, 0.465], [83.5, 0.445], [84.1, 0.42], [84.6, 0.375], [86, -0.10], [87, 0.05], [88.5, -0.025], [90, 0.01], [92, 0]]);
// its approach: relative to F11 on her course (x starboard, z astern) until b74, then onto the rise point; a lunge forward as it bursts
const ASH_REL = [[50, 16, 230], [56, 15, 180], [60, 15, 138], [64, 23, 96.6], [70, 25, 54.6], [72, 27, 40], [74, 40, 24]];   /* 14 m/s under F11 in the deep shot (b64-70), faster after; v1d (Fable r0c): 23-25 m to starboard, clear of her wake */
const ASH_PATH = (() => { const K = [], P = [];
  for (const [b, rx, rz] of ASH_REL) { const [x, z] = courseRel(RISE_SHIP, BT(b), rx, rz); K.push(b); P.push(V(x, 0, z)); }
  K.push(76); P.push(V(RISE.x - 4, 0, RISE.z + 4)); K.push(80); P.push(V(RISE.x, 0, RISE.z)); K.push(83); P.push(V(RISE.x + 0.5, 0, RISE.z - 5.5)); K.push(88); P.push(V(RISE.x + 1, 0, RISE.z - 12));
  return spline3(K, P); })();
const DRIFT_V = 2.2;   // m/s forward once she is afloat (b88 on)
export function ashAt(t) {
  const b = beatOf(t);
  let y = ASH_Y(b); const pr = ASH_P(b);
  const p = b < 88 ? ASH_PATH(b) : ASH_PATH(88).add(V(0.12 * (t - BT(88)), 0, -DRIFT_V * (t - BT(88))));
  const x = p.x, z = p.z;
  const fl = hullFrame(x, z, ASH.heading, ASH.len, ASH.beam, t); const afloat = ss(BT(85.5), BT(92), t);
  y += fl.heave * afloat;
  const pitch = pr + fl.pitch * 0.8 * afloat;
  const d = Math.max(0, b - 80);
  const roll = 0.07 * Math.exp(-d / 3.5) * Math.sin(d * 1.25) * ss(79.5, 80.5, b) + 0.05 * Math.exp(-Math.max(0, b - 86) / 2.5) * Math.sin(Math.max(0, b - 86) * 1.6) + (fl.roll * 0.8 - 0.05) * afloat;
  const heading = ASH.heading + 0.03 * Math.sin(0.09 * t);
  // how much of it is out of the water (0 = all under, 1 = floating): drives the cascades, the wet look and the shadow
  const top = y + tipLift(ASH_TIPS[1], pitch);
  const emerge = clamp(top / ASH.mast);
  return { pos: V(x, y, z), quat: shipQuat(heading, pitch, roll), heading, pitch, roll, y, emerge, visible: b >= 52, scale: ASH.scale, len: ASH.len, beam: ASH.beam };
}
// the shadow's strength override for the sea: none before the deep hit (b64: the reveal), up over b64-66, then the sea's own (depth) rule
export function ashShadowK(t) { const k = ss(BT(64), BT(66), t); return k >= 1 ? -1 : 0.85 * k; }
// the depth of its highest point below the surface (m; negative once the tips are out): the shadow's darkness and the boil
export function ashTipDepth(t) { const a = ashAt(t); return -(a.y + tipLift(ASH_TIPS[1], a.pitch)); }
// a local point of the risen ship to world at time t
export function ashPoint(t, P) { const a = ashAt(t); return P.clone().applyQuaternion(a.quat).add(a.pos); }

// ---------------------------------------------------------------- the escape tracks (pass 2: the course until the rise, then away)
const ashXZ = (t) => { const a = ashAt(t); return [a.pos.x, a.pos.z]; };
const TRACK = FLEET.map((S, i) => {
  const a = new Float64Array(COURSE[i]); const kR = Math.floor((T_RISE - T0) / DT);
  let x = a[kR * 4], z = a[kR * 4 + 1], h = a[kR * 4 + 2]; let esc = h - courseAt(S, T0 + kR * DT), react = -1, rate = a[kR * 4 + 3], racc = 0;
  for (let k = kR; k < NT - 1; k++) {
    const tm = T0 + (k + 0.5) * DT; let want = courseAt(S, tm) + esc; let sp = S.speed;
    if (tm > T_RISE) { const [ax, az] = ashXZ(tm); const dx = x - ax, dz = z - az, d = Math.hypot(dx, dz);
      if (react < 0 && d < ESC_R) react = T_RISE + 0.6 + 1.6 * clamp((d - 120) / (ESC_R - 120));   /* the nearest react first */
      if (react >= 0 && tm > react) { const k2 = clamp(1 - (d - 140) / (ESC_R + 120 - 140)); const ux = dx / d, uz = dz / d;
        const cx = -Math.sin(courseAt(S, tm)), cz = -Math.cos(courseAt(S, tm)); const fx = cx * (1 - k2) * 0.6 + ux * (0.4 + 0.6 * k2), fz = cz * (1 - k2) * 0.6 + uz * (0.4 + 0.6 * k2);
        const c0 = courseAt(S, tm); let rel = Math.atan2(-fx, -fz) - c0; rel = Math.atan2(Math.sin(rel), Math.cos(rel));
        want = c0 + clamp(rel, -1.6, 1.6);   /* a square rigger cannot claw upwind: at most a broad reach away (about 92 degrees off the run) */ sp = S.speed * (1 + 0.6 * clamp((tm - react) / 4)); } }   /* v1f (Fable r1): a broad reach in a gale, every rag set: +60 % */
    let dh = want - h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); const TR = tm > T_RISE ? 0.3 : TURN; const rt = clamp(dh / 1.2, -TR, TR);
    /* v25c: the helm goes over smoothly, not in one step (r4) nor at one constant rate (r5 n1): the turn's acceleration itself ramps (8 rad/s^3,
       at most 1.5 rad/s^2), so the turn and its heel build and settle in an S over about 0.4 s */
    const accW = clamp((rt - rate) / 0.15, -1.5, 1.5); racc += clamp(accW - racc, -8 * DT, 8 * DT); rate += racc * DT;
    h += rate * DT; esc = h - courseAt(S, tm);   /* v1f: they put the helm hard over (0.3 rad/s) */
    x += -Math.sin(h) * sp * DT; z += -Math.cos(h) * sp * DT; a.set([x, z, h, rate], (k + 1) * 4);
  }
  return a;
});
const trackM = (i, t) => tabM(TRACK[i], t);

// ---------------------------------------------------------------- the surge: the eruption (b80) and the slam (b86) throw ring waves
// A ring runs out at SURGE_C; where it meets a ship it heaves her up and throws her over, masts away from the risen ship, ringing down.
const SURGE_C = 26, SURGES = [{ b: 80, A: 0.36 }, { b: 86, A: 0.24 }];
const SURGE_O = SURGES.map((S) => ashXZ(BT(S.b)));
function surgeAt(sx, sz, heading, t) {
  let roll = 0, heave = 0, pitch = 0;
  SURGES.forEach((S, k) => { const te = BT(S.b); if (t < te) return; const o = SURGE_O[k]; const dx = sx - o[0], dz = sz - o[1]; const d = Math.hypot(dx, dz); if (d > 320) return; const far = 1 - ss(250, 320, d);   /* v25c: faded out, not cut, at 320 m */
    const ta = te + Math.max(0, d - 20) / SURGE_C; const u = t - ta; if (u < -0.4) return;
    const env = far * S.A * Math.sqrt(40 / Math.max(40, d)) * (u < 0 ? ss(-0.4, 0, u) : Math.exp(-u / 2.6)); const w = u < 0 ? 1 : Math.cos(Math.min(u, 30) * 2.1);
    const rx = Math.cos(heading), rz = -Math.sin(heading), fx = -Math.sin(heading), fz = -Math.cos(heading);   /* starboard, bow */
    const side = Math.tanh(((o[0] - sx) * rx + (o[1] - sz) * rz) / 15);   /* +1: the risen ship lies to starboard (v25c: tanh, not sign: a ship turning across the line to her rolled 2x in one frame) */
    const along = (dx * fx + dz * fz) / Math.max(d, 1);
    roll += side * env * w;                 /* port up + : with the risen ship to starboard the starboard side lifts first: masts away to port */
    pitch += -0.35 * along * env * w; heave += 3.2 * (env / S.A) * 0.5 * (w + Math.sqrt(w * w + 0.04)) * (0.5 + 0.5 * ss(-0.3, 0.3, u)) * S.A / 0.36; });   /* v25c: the heave stepped 0.5 -> 1 as the ring arrived (a 1.3 m jump in one frame) and kinked where it clipped at 0 */
  return { roll, heave, pitch };
}
// F0's bow digs into the seas on the music: [beat, pitch (rad, bow down), width (s)]
const DIGS = [[8, 0.085, 0.30], [10, 0.06, 0.26], [12, 0.075, 0.28], [50, 0.20, 0.5, 1.5]];   /* v25c (Fable r4 M1, r5 B3): b50 deeper and longer than v2 (0.17 rad, 0.42 s) but she sinks less with it (heave 1.5 x A, not 4.7): at 0.25 the sea stood over her waist deck */
function digAt(t) { let p = 0, h = 0; for (const [b, A, w, hk = 4.7] of DIGS) { const d = t - BT(b); if (d < -2.5 * w || d > 5 * w) continue;
  const g = d < 0 ? Math.exp(-(d / w) * (d / w)) : Math.exp(-(d / (1.6 * w)) * (d / (1.6 * w))) - 0.18 * Math.sin(Math.min(d / w, 6) * 1.2) * Math.exp(-d / (2 * w)); p -= A * g; h -= hk * A * g; } return { p, h }; }

export function fleetAt(i, t) {
  const S = FLEET[i]; const p = trackM(i, t); const heading = p.h;
  const len = SHIP_LEN * S.scale, beam = SHIP_BEAM * S.scale; const f = hullFrame(p.x, p.z, heading, len, beam, t);
  // running before the gale with the wind on the quarter: a steady heel to leeward; the escape turn puts the wind on the beam
  /* v25c (the producer: "the movement is not always fluid"): the wind side was a sign(), so a ship whose heading crossed dead downwind in
     the escape turn flipped its heel in one frame (up to 36 degrees per frame^2); now it passes smoothly through upright */
  const windSide = Math.tanh((WIND_TO.x * Math.cos(heading) - WIND_TO.z * Math.sin(heading)) / 0.12);
  const heel = -windSide * (0.07 + 0.02 * Math.sin(0.4 * t + S.seed) + 0.9 * Math.sqrt(p.rate * p.rate + 1e-5));
  const sg = t > T_RISE ? surgeAt(p.x, p.z, heading, t) : { roll: 0, heave: 0, pitch: 0 };
  const dg = i === 0 ? digAt(t) : { p: 0, h: 0 };
  const pitch = f.pitch * 1.4 + sg.pitch + dg.p, roll = f.roll * 0.9 + heel + sg.roll;
  const pos = V(p.x, f.heave - 0.15 * Math.abs(heel) + sg.heave + dg.h, p.z);
  return { pos, quat: shipQuat(heading, pitch, roll), heading, pitch, roll, heel, scale: S.scale, len, beam, speed: S.speed, visible: true, turn: p.rate, surge: sg.roll };
}
// a ship's recent path (newest first) for its wake: [x, z, age] every `dt` seconds back to `n` points
export function wakePath(i, t, n = 14, dt = 1.4) { const pts = []; for (let k = 0; k < n; k++) { const p = trackM(i, t - k * dt); pts.push([p.x, p.z, k * dt]); } return pts; }
// a fleet ship's local point (galleon design units at scale 1; scaled by the ship's scale) to world
export function shipPoint(i, t, P) { const s = fleetAt(i, t); return P.clone().multiplyScalar(s.scale).applyQuaternion(s.quat).add(s.pos); }

// ---------------------------------------------------------------- the albatross
// v1b: one spline through the film. It soars downwind faster than the fleet, threading the gap between F0 and F1 (b16-24), climbs
// over the fleet so the armada camera overtakes it (b36-42); a second path (from the deep cut on) sends it across the flee frame.
// Heading from the velocity; bank from the turn (lateral acceleration), capped at 35 degrees; wing beats while it climbs.
const BIRD = (() => {
  const K = [], P = []; const add = (b, i, rx, ry, rz) => { const [x, z] = courseRel(i, BT(b), rx, rz); K.push(BT(b)); P.push(V(x, ry, z)); };
  add(4, 0, -26, 20, 180); add(10, 0, -32, 15, 130); add(16, 0, -36, 12, 52); add(18, 0, -36, 10, 26);
  add(20, 0, -36, 9.5, 0);                                    /* in the gap between F0 and F1, abeam of both */
  add(22, 0, -36, 11, -26); add(24, 0, -34, 15, -52); add(30, 0, -28, 26, -150); add(36, 0, -26, 40, -232); add(42, 0, -20, 34, -300);
  add(50, 0, -40, 22, -410); add(60, 0, 40, 30, -540);
  return spline3(K, P); })();
// its late pass: low across the flee shot's frame, ~70 m in front of the lens, between it and the risen ship (b89-93)
const BIRD_LATE = (() => { const K = [], P = [];
  for (const [b, rx, ry, rz] of [[84, -110, 28, -300], [89, -12, 21, -305], [91, 7, 20.5, -307], [93, 26, 21, -309], [98, 130, 28, -315]]) { K.push(BT(b)); P.push(ashPoint(BT(b), V(rx, ry, rz)).setY(ry)); }
  return spline3(K, P); })();
const BIRD_SWITCH = BT(64) - 0.5 / 30;   // the cut to the deep shot: the bird is elsewhere from then on (off screen at the switch)
export function birdAt(t) {
  const late = t >= BIRD_SWITCH; const path = late ? BIRD_LATE : BIRD;
  const vel = V(); const pos = path(t, V(), vel);
  // bank from the lateral acceleration, a coordinated turn capped at 35 degrees. v25c (Fable r4 3.5): averaged over +-0.8 s with a
  // smooth (Hann) kernel: the 0.1 s finite difference of the C1 spline snapped 9-16 degrees at every knot (and the glide lens with it)
  const fwd = vel.clone().normalize(); const right = V(-fwd.z, 0, fwd.x).normalize(); let lat = 0, wsum = 0;
  for (let j = -8; j <= 8; j++) { const ta = t + j * 0.1; const w = 0.5 + 0.5 * Math.cos(Math.PI * j / 9); if (late !== (ta >= BIRD_SWITCH) && j !== 0) continue;
    const va = V(), vb = V(); path(ta - 0.05, V(), va); path(ta + 0.05, V(), vb); lat += w * vb.sub(va).divideScalar(0.1).dot(right); wsum += w; }
  const bank = 0.61 * Math.tanh(Math.atan2(lat / wsum, 9.81) / 0.61);   /* v25c (Fable r5 n2): a soft limit: the hard clamp at 35 degrees kicked off it */
  const heading = Math.atan2(-fwd.x, -fwd.z); const pitch = Math.asin(clamp(fwd.y, -1, 1)) * 0.8;
  const climb = clamp(vel.y / 4, -1, 1); const flap = ss(0.35, 0.8, climb);
  pos.y = Math.max(pos.y, swellHeight(pos.x, pos.z, t) + 2.5);
  return { pos, quat: shipQuat(heading, pitch, -bank), heading, pitch, bank: -bank, flap, vel };
}

// ---------------------------------------------------------------- lightning: on the hits (beats), with where it strikes (azimuth from -z, rad)
// v1b: b32 moved off the key's azimuth into the armada frame (az 0.45, el 0.12); b112 behind the lettered sails (az 3.0: the final
// camera looks aft toward +z)
export const LIGHTNING = [
  { b: 0, az: 0.35, el: 0.22, k: 1.0 }, { b: 9.5, az: -0.9, el: 0.18, k: 0.45 }, { b: 21.5, az: 0.8, el: 0.2, k: 0.55 }, { b: 32, az: 0.45, el: 0.12, k: 1.0 },
  { b: 46.5, az: 1.4, el: 0.2, k: 0.5 }, { b: 64, az: 0.1, el: 0.3, k: 0.9 }, { b: 80, az: -0.3, el: 0.25, k: 1.0 }, { b: 92, az: 0.9, el: 0.2, k: 0.7 },
  { b: 100, az: -1.1, el: 0.22, k: 0.6 }, { b: 112, az: 3.0, el: 0.18, k: 1.0 },
];
// the flash's light at time t: a 2-3 flicker burst over ~0.35 s from each strike
export function flashAt(t) {
  let best = { k: 0, az: 0, el: 0.2, age: 9, b: null, seed: 0 };
  for (const L of LIGHTNING) { const d = t - BT(L.b); if (d < -0.02 || d > 0.6) continue;
    const env = d < 0 ? 0 : Math.exp(-d / 0.09) + 0.55 * Math.exp(-Math.max(0, d - 0.12) / 0.06) * (d > 0.12 ? 1 : 0) + 0.3 * Math.exp(-Math.max(0, d - 0.27) / 0.08) * (d > 0.27 ? 1 : 0);
    const k = L.k * env; if (k > best.k) best = { k, az: L.az, el: L.el, b: L.b, age: d, seed: L.b * 7 + 3 }; }
  return best;
}
