// FLOWER SEASON — the girl's choreography: one pure function of story time -> full pose (root, hips, spine, head, foot and
// wrist targets in root space, fingers, face). Locomotion is procedural (walk / skip / run with feet that stay planted:
// the stance foot moves back in root space exactly as fast as the body moves forward); everything else is keyed.
// Between acts the film cuts (an ellipsis), so each act places her where its set is.
import * as THREE from 'three';
import { defaultPose, DIM } from './girl.js';
import { groundH, pathZ } from './park.js';
import { SLIDE, MGR, SEESAW, PICNIC, FALL, seesawSeat } from './props.js';
import { clamp, lerp, smoothstep, TAU } from '../../engine/math.js';

const ss = (a, b, x) => smoothstep(a, b, x);
const mix3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
export const onPath = (x) => [x, groundH(x, pathZ(x)), pathZ(x)];
export const yawPath = (x) => Math.atan2(1, (pathZ(x + 0.05) - pathZ(x - 0.05)) / 0.1);   // facing +x along the path

// ---------------------------------------------------------------- story beats (seconds, story time)
// v18: story seconds. Film time comes from engine/timewarp.js (slow-motion windows on the jump, the slide and the gust);
// every hard change of place (a teleport between sets) must fall on a cut: film.js checks it at build.
export const T = {
  skip0: 0.0, kick: 11.25, skip1: 14.6, walk1: 17.28,          // out of the forest, skipping between the fences, the kick, the squirrel
  fall: 17.95, hes0: 19.3, run0: 20.25, jump0: 21.3, clip: 21.757, jump1: 22.05, stum1: 22.75, land1: 23.688, // the fall, the hesitation, the leap, the stumble
  ladder0: 23.688, climb0: 24.55, top: 27.9, slide0: 29.11, slide1: 31.06, slideEnd: 31.345,
  merry0: 31.345, hopOn: 31.95, spin0: 32.56, spin1: 35.16, merryEnd: 35.36,
  see0: 35.36, sit0: 36.26, gust0: 37.06, float0: 37.56, float1: 39.36, land2: 39.96, off0: 40.56, seeEnd: 41.43,
  walk3: 41.43, sitB0: 43.76, sitB1: 45.06, beam0: 46.36, end: 53.96,
};
export const SKIP = { x0: -25.0 - (12.8 / 11.6) * 3.0, x1: -12.2 }; export const WALK = { x1: -9.6 }; // v18: she skips from t = 0 at the same pace, deep in the forest, and comes out of it

// ---------------------------------------------------------------- gait
// kind: 'walk' | 'skip' | 'run'; dist: metres along the way since the segment start; P root at the body position.
const GAITS = { walk: { stride: 0.44, duty: 0.58, lift: 0.04, bob: 0.008, arm: 0.07, knee: 0.35, sink: 0.028 }, skip: { stride: 1.1, duty: 0.42, lift: 0.12, bob: 0.0, arm: 0.14, knee: 1.0, sink: 0.03 },
  run: { stride: 0.8, duty: 0.32, lift: 0.09, bob: 0.02, arm: 0.13, knee: 0.8, sink: 0.04 } }; /* v19: strides the 0.25 m legs can make (40% of foot samples were out of reach) */
// v19 skip, from a filmed reference (step-hop): each foot lands, hops once on itself while the other knee drives up to a
// level thigh, lands again and pushes off; two short flights per step; arms bent at the elbow, swinging opposite the legs.
// Keys per foot over one full cycle f: [f, z (m, forward of the hip), y above the ankle's rest height, pitch]. Contacts are
// linear in z at the body's speed (stride 1.1 m per cycle: 0.55 m per step), so a planted foot does not slide.
// v19b skip (Fable B1, the producer's reference clip): per side a step, a hop on the same foot while the free thigh drives up
// to level (knee ~95 degrees), a landing, a transfer onto the other foot; support leg extended at push-off; torso upright; elbows
// held at ~90 degrees swinging opposite the legs. Keys per foot [phase, z (fwd of the root), y (ankle lift above standing), pitch];
// contacts are linear in z at exactly the body's speed (1.1 m per cycle), so planted feet never slide. One cycle = 1.1 m: at her
// 1.1 m/s that is 0.5 s per side, the reference's 0.67 s scaled to her 0.25 m legs (Froude: period ~ sqrt(leg length)).
// v19b pass 2 (Fable): no back-kick: after the hop landing the free foot peels up and comes straight FORWARD-up, the knee
// drives to thigh-level with the foot at the support knee's height at the apex (0.72)
const SKIPK = [[0.00, 0.08, 0, 0.05], [0.14, -0.074, 0.012, -0.3], [0.2, -0.05, 0.012, -0.4], [0.26, 0.0, 0, 0.05], [0.34, -0.088, 0.012, -0.3], [0.42, -0.115, 0.06, -0.55],
  [0.5, -0.05, 0.11, -0.5], [0.58, 0.04, 0.15, -0.4], [0.66, 0.1, 0.17, -0.3], [0.72, 0.115, 0.175, -0.25], [0.8, 0.14, 0.15, -0.12], [0.88, 0.142, 0.075, 0.02], [0.95, 0.108, 0.02, 0.08]];
const CONTACT = [[0, 0.14], [0.26, 0.34]];
function cyc(K, f, k) { const n = K.length; let i = n - 1; for (let a = 0; a < n; a++) if (K[a][0] <= f) i = a; const P = (m) => K[((m % n) + n) % n]; const t0 = P(i)[0], t1 = i + 1 < n ? P(i + 1)[0] : 1;
  const u = (f - t0) / Math.max(1e-6, t1 - t0); const p0 = P(i - 1)[k], p1 = P(i)[k], p2 = P(i + 1)[k], p3 = P(i + 2)[k];
  return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u); } // Catmull-Rom, periodic
const inContact = (f) => CONTACT.some(([a, b]) => f >= a && f <= b);
function skipFoot(f) { let z = cyc(SKIPK, f, 1), y = Math.max(0, cyc(SKIPK, f, 2)); let pitch = cyc(SKIPK, f, 3);
  for (const [a, b] of CONTACT) if (f >= a && f <= b) { const za = SKIPK.find((k) => k[0] === a)[1], zb = SKIPK.find((k) => k[0] === b)[1]; const u = (f - a) / (b - a); z = lerp(za, zb, u); y = 0.012 * ss(0.6, 1, u); pitch = lerp(0.05, -0.3, ss(0.55, 1, u)); }
  return { z, y, pitch }; }
// the body: four flights per cycle (the hop after each step, the transfer after each hop landing), a soft dip at every contact
const flight = (f) => { const w = (a, b, h) => (f > a && f < b ? h * 4 * ((f - a) / (b - a)) * (1 - (f - a) / (b - a)) : 0); return w(0.14, 0.26, 0.03) + w(0.34, 0.5, 0.036) + w(0.64, 0.76, 0.03) + w(0.84, 1.0, 0.036); };
const squat = (f) => { const w = (a, b, h) => (f > a && f < b ? h * Math.sin(Math.PI * (f - a) / (b - a)) : 0); return w(0, 0.14, 0.014) + w(0.26, 0.34, 0.01) + w(0.5, 0.64, 0.014) + w(0.76, 0.84, 0.01); };
function skipGait(P, dist, amt, flowerUp) {
  P.hemLift = amt; const ph = dist / 1.1; const fL = ((ph % 1) + 1) % 1, fR = (fL + 0.5) % 1; const air = flight(fL) * amt, dip = squat(fL) * amt;
  for (const [sd, f, sx] of [['L', fL, 1], ['R', fR, -1]]) { const k = skipFoot(f); const free = !inContact(f); P.feet[sd] = { p: [sx * 0.058, DIM.ankle + k.y * amt + (free ? air - dip : 0), k.z * amt], pitch: k.pitch * amt, yaw: sx * 0.03 }; }
  P.hips.y = DIM.hipY - 0.018 * amt + air - dip; P.hips.pitch = 0.015 * amt; P.spine.pitch = 0.0;
  const sw = Math.cos(TAU * (fL - 0.22)); /* +1: left arm forward while the right knee is up */
  P.hips.yaw = -0.07 * sw * amt; P.hips.roll = 0.03 * Math.sin(TAU * fL * 2) * amt; P.spine.yaw = 0.11 * sw * amt; P.head.yaw += -0.04 * sw * amt; P.head.pitch += -0.3 * air;
  // arms: upper arm swings +-35 degrees from the shoulder, elbow held at ~90 degrees (forearm level when forward, down-forward when back)
  const shY = P.hips.y + DIM.waist + DIM.shoulderY; const arm = (sx, s) => { const th = 0.61 * s * amt; const ez = 0.094 * Math.sin(th), ey = -0.094 * Math.cos(th); const fa = th + Math.PI / 2 * 0.92;
    return [sx * 0.128, shY + ey + 0.08 * -Math.cos(fa), ez + 0.08 * Math.sin(fa)]; };
  P.hands.L = { p: arm(1, sw), roll: 0, bend: 0.2, pole: [0.5, -0.2, -1] };
  const hr = arm(-1, -sw); P.hands.R = { p: [lerp(hr[0], -0.13, 0.25 * flowerUp), hr[1], hr[2]], roll: lerp(0.3, 0.9, flowerUp), bend: 0.3, pole: [-0.5, -0.2, -1] };
  return ph; }
export function gait(P, dist, kind = 'walk', { amt = 1, flowerUp = 1 } = {}) {
  if (kind === 'skip') return skipGait(P, dist, amt, flowerUp); if (kind === 'walk') P.hemLift = amt;
  const G = GAITS[kind]; const ph = dist / G.stride; const D = G.duty; let hop = 0; const feet = {};
  for (const [sd, off, sx] of [['L', 0, 1], ['R', 0.5, -1]]) { const f = ((ph + off) % 1 + 1) % 1; let z, y = DIM.ankle, pitch = 0;
    if (f < D) { const s = f / D; z = G.stride * D * (0.5 - s); if (kind === 'skip') { const hp = Math.sin(clamp((s - 0.42) / 0.3) * Math.PI); y += 0.035 * hp; pitch = -0.25 * hp; } // the hop: same foot leaves and lands
      pitch += (s > 0.75 ? -0.35 * ss(0.75, 1, s) : 0) + (s < 0.12 ? 0.18 * (1 - s / 0.12) : 0); }
    else { const s = (f - D) / (1 - D); z = G.stride * D * (-0.5 + s) + 0.02 * Math.sin(s * Math.PI); const lift = Math.sin(s * Math.PI); y += G.lift * lift * (kind === 'skip' ? (0.6 + 0.8 * Math.sin(clamp(s * 1.3) * Math.PI)) : 1);
      z += (kind === 'skip' ? 0.06 * lift : 0); pitch = -0.35 * (1 - s) + 0.25 * Math.sin(s * Math.PI); }
    feet[sd] = { p: [sx * 0.056, y, z * amt], pitch: pitch * amt, yaw: sx * 0.04 }; }
  // root height: skipping flies twice per stride (after each step-hop), walking bobs at heel-strike
  const hp = ((ph % 0.5) + 0.5) % 0.5 / 0.5; if (kind === 'skip') hop = 0.11 * Math.pow(Math.max(0, Math.sin(clamp((hp - 0.3) / 0.62) * Math.PI)), 0.9); else hop = G.bob * Math.abs(Math.sin(ph * TAU));
  P.feet.L = feet.L; P.feet.R = feet.R; P.hips.y = DIM.hipY - G.sink * amt + hop * amt; P.hips.pitch = 0.05 * amt; P.hips.yaw = 0.12 * Math.sin(ph * TAU) * amt; P.hips.roll = 0.04 * Math.sin(ph * TAU) * amt;
  P.spine.pitch = (kind === 'run' ? 0.12 : 0.03) * amt; P.spine.yaw = -0.14 * Math.sin(ph * TAU) * amt; P.head.yaw += 0.06 * Math.sin(ph * TAU) * amt;
  // arms: counter-swing; the right fist keeps the poppy up in front (elbow bent)
  const sw = Math.sin(ph * TAU) * G.arm * amt * 1.6;
  P.hands.L = { p: [0.155, 0.41 + 0.04 * Math.abs(sw) + (kind === 'skip' ? 0.06 : 0) * amt, -sw * 0.9 + 0.01], roll: 0 };
  const up = flowerUp; P.hands.R = { p: [lerp(-0.16, -0.12, up), lerp(0.39, 0.47, up) + 0.02 * Math.abs(sw), lerp(sw * 0.9, 0.12 + sw * 0.35, up)], roll: lerp(0, 0.9, up), pole: [-0.5, -0.3, -1] };
  return ph;
}

// ---------------------------------------------------------------- helpers
const face = (P, t) => { const bt = ((t + 0.7) % 3.7); P.blink = bt < 0.14 ? Math.sin(bt / 0.14 * Math.PI) : 0; };
const place = (P, pos, yaw) => { P.pos = pos; P.yaw = yaw; };
const lookYaw = (P, yaw, k = 1) => { P.head.yaw += yaw * 0.7 * k; P.spine.yaw += yaw * 0.3 * k; };
const keys = (t, K) => { if (t <= K[0][0]) return K[0][1]; for (let i = 0; i < K.length - 1; i++) { const [a, va] = K[i], [b, vb] = K[i + 1]; if (t <= b) { const u = ss(0, 1, (t - a) / (b - a)); return Array.isArray(va) ? va.map((x, j) => lerp(x, vb[j], u)) : lerp(va, vb, u); } } return K[K.length - 1][1]; };

// ---------------------------------------------------------------- the whole performance
// v18b: the poppy goes behind her right ear for the climb and the slide (both hands free, nothing over her face), and back
// into her hand as she walks to the merry-go-round. Each move is a hand-to-ear gesture; the flower switches at the gesture's peak.
const EAR = [-0.19, 0.84, -0.01], TUCK = [T.ladder0 - 0.02, T.ladder0 + 0.5], UNTUCK = [T.merry0 + 0.0, T.merry0 + 0.52];
const LEG = DIM.thigh + DIM.shin - 0.004;
function reach(P) { /* v19 (FAILURE_MODES 183): every ankle target within the leg's length, so knees bend and planted feet stay planted */
  const hip = (sx) => [sx * DIM.hipX + (P.hips.x || 0), P.hips.y, P.hips.z || 0];
  if (P.seatY == null) { let need = P.hips.y; for (const [sd, sx] of [['L', 1], ['R', -1]]) { const f = P.feet[sd].p, h = hip(sx); const dh2 = (f[0] - h[0]) ** 2 + (f[2] - h[2]) ** 2;
      if (dh2 < LEG * LEG) need = Math.min(need, f[1] + Math.sqrt(LEG * LEG - dh2)); } P.hips.y = Math.max(P.hips.y - 0.09, need); }
  for (const [sd, sx] of [['L', 1], ['R', -1]]) { const f = P.feet[sd].p, h = hip(sx); const d = Math.hypot(f[0] - h[0], f[1] - h[1], f[2] - h[2]);
    if (d > LEG) { const k = LEG / d; P.feet[sd].p = [h[0] + (f[0] - h[0]) * k, h[1] + (f[1] - h[1]) * k, h[2] + (f[2] - h[2]) * k]; } }
  return P; }
export function rawPose(t) { const P = reach(rawPose0(t));
  const g = (w) => Math.sin(Math.PI * clamp((t - w[0]) / (w[1] - w[0]))); const k = Math.max(g(TUCK), g(UNTUCK));
  const inHair = t >= (TUCK[0] + TUCK[1]) / 2 && t < (UNTUCK[0] + UNTUCK[1]) / 2; if (inHair) P.flower = 'hair';
  if (k > 0) { P.hands.R = { p: mix3(P.hands.R.p, EAR, k), roll: lerp(P.hands.R.roll ?? 0.9, 0.4, k), bend: 0.2 * k, pole: [-1, 0.3, -0.4] }; P.head.roll = (P.head.roll ?? 0) - 0.12 * k; }
  { const env = ss(T.slide0 - 0.3, T.slide0 + 0.2, t) * (1 - ss(T.slide1 + 0.3, T.merry0 + 1.1, t)); if (env > 0) P.hairGain = Math.max(P.hairGain ?? 1, 1 + 0.6 * env); }
  { const ts = T.slide1 - 0.02, tau = t - ts; if (tau > 0 && tau < 2.0) P.hairToss = 0.17 * Math.exp(-3 * tau) * Math.sin(TAU * 1.4 * tau) * ss(0, 0.05, tau); } /* v18b: as she stops, the hair swings forward past her cheeks (~14 cm), back past rest, settles */ /* the slide's loose hair fades out slowly: the overshoot after the stop keeps its swing */
  if (inHair && !(t >= T.climb0 && t < T.top)) P.fingers.R = { curl: t >= T.slide0 && t < T.slide1 ? 0.08 : 0.35, thumb: 0.3, spread: t >= T.slide0 && t < T.slide1 ? 0.8 : 0.2 };
  return P; }
function rawPose0(t) {
  const P = defaultPose(); P.flower = true; face(P, t); P.hairGain = 1; P.skirtGain = 1; P.hemLift = 0;
  if (t < T.skip1) { // ---- skipping along the path between the fences (from 3 s; before that she is still out of frame up the path)
    const tt = Math.max(t, T.skip0); const x = lerp(SKIP.x0, SKIP.x1, (tt - T.skip0) / (T.skip1 - T.skip0)); place(P, onPath(x), yawPath(x));
    gait(P, x - SKIP.x0, 'skip', { amt: 1 }); // v18: no start switch (it was a pop)
    P.hemLift *= 1 - 0.65 * ss(10.1, 10.38, t) * (1 - ss(12.61, 12.9, t)); /* v19d (tools/lenscheck.mjs): the ankle-height feet shot looked up under the lifted hem at the top of the frame */
    // the kick: the right foot swings through at the pebble (a quick flick added on top of the gait)
    const k = Math.exp(-(((t - T.kick) / 0.12) ** 2)); if (k > 1e-6) { P.feet.R.p[2] += 0.07 * k; P.feet.R.p[1] = lerp(P.feet.R.p[1], DIM.ankle + 0.004, k); P.feet.R.pitch = lerp(P.feet.R.pitch, -0.12, k); P.spine.pitch -= 0.06 * k; const kd = Math.exp(-(((t - T.kick) / 0.2) ** 2)); P.hips.y -= 0.11 * kd; for (const sd of ['L', 'R']) if (sd === 'L') P.feet.L.p[1] = lerp(P.feet.L.p[1], DIM.ankle, kd); } /* v19d (Fable M4, measured with tools/kickcheck.mjs): the skip's flight held the swing foot 12 cm over the stone; she sinks into the kick and the support foot is down */ /* v19b (M7): the toe sweeps LOW through the stone (it passed 10 cm over it) */
    P.mouth = 0; P.head.pitch = -0.04;
    return P; }
  if (t < T.walk1) { // ---- walking, watching the squirrel on the fence (her right side, -z ... the fence is at +z: her right when facing +x)
    const u = (t - T.skip1) / (T.walk1 - T.skip1); const x = lerp(SKIP.x1, WALK.x1, u); place(P, onPath(x), yawPath(x));
    const ph = gait(P, x - SKIP.x1 + 0.3, 'walk', { amt: 1 - ss(0.9, 1, u) * 0.6 }); lookYaw(P, -0.75 * ss(0.0, 0.25, u) * (1 - ss(0.8, 1, u))); P.head.pitch = 0.08; P.mouth = u > 0.3 && u < 0.7 ? 0.6 : 0;
    void ph; return P; }
  if (t < T.ladder0) { // ---- the falling tree: she watches it fall, flinches, hesitates, gathers herself, runs, leaps, clips the bark, stumbles, laughs
    const xs = -0.6, xb = xs - 0.14, xr = 1.45, xl = 2.95, log = FALL.x;
    if (t < T.hes0) { place(P, onPath(xs), yawPath(xs)); const k = ss(T.fall - 0.2, T.fall + 0.3, t);
      P.hips.y = DIM.hipY - 0.025 * k; P.spine.pitch = -0.08 * k; P.head.pitch = -0.12 * k + 0.25 * ss(T.fall + 0.6, T.fall + 1.2, t); lookYaw(P, -0.45 * k * (1 - ss(T.fall + 0.8, T.fall + 1.3, t)));
      P.hands.L.p = mix3(P.hands.L.p, [0.15, 0.53, 0.09], k); P.hands.R.p = mix3([-0.12, 0.47, 0.12], [-0.14, 0.56, 0.1], k); P.hands.R.roll = 0.9; P.hands.R.pole = [-0.5, -0.3, -1];
      P.fingers.L = { curl: lerp(0.3, 0.05, k), thumb: 0.2, spread: 0.6 * k }; P.mouthShape = k > 0.5 ? 'oh' : 'smile'; P.eyeShape = k > 0.5 ? 'wide' : 'dot'; P.feet.L.p[2] = -0.02 * k; P.feet.R.p[2] = 0.03 * k; return P; }
    if (t < T.run0) { // the thud: she flinches back a step with her arms up, then lowers them, looks at the trunk, breathes, nods: she will do it
      const u = (t - T.hes0) / (T.run0 - T.hes0); const back = ss(0.0, 0.18, u); const x = lerp(xs, xb, back); place(P, onPath(x), yawPath(x));
      const flinch = ss(0.0, 0.1, u) * (1 - ss(0.3, 0.55, u)); const breath = Math.sin(clamp((u - 0.55) / 0.3) * Math.PI); const ready = ss(0.8, 1.0, u);
      P.hips.y = DIM.hipY - 0.03 * flinch - 0.05 * ready; P.spine.pitch = -0.12 * flinch - 0.06 * breath + 0.16 * ready; P.head.pitch = 0.18 * (1 - flinch) * (1 - ready) - 0.1 * flinch + 0.12 * Math.sin(clamp((u - 0.82) / 0.12) * Math.PI) /* the nod */;
      P.feet.L = { p: [0.07, DIM.ankle + 0.05 * Math.sin(clamp(u / 0.18) * Math.PI), -0.1 * back], pitch: 0, yaw: 0.05 }; P.feet.R = { p: [-0.07, DIM.ankle, 0.04 - 0.02 * back + 0.06 * ready], pitch: 0, yaw: -0.05 };
      P.hands.L = { p: mix3(mix3([0.155, 0.4, 0.02], [0.13, 0.62, 0.12], flinch), [0.16, 0.36, -0.08], ready), roll: 0 }; P.hands.R = { p: mix3(mix3([-0.12, 0.47, 0.12], [-0.12, 0.64, 0.14], flinch), [-0.15, 0.4, 0.06], ready), roll: 0.9, pole: [-0.5, -0.3, -1] };
      P.fingers.L = { curl: lerp(0.05, 0.75, ready), thumb: 0.3, spread: 0.5 * flinch };
      P.mouthShape = u < 0.3 ? 'oh' : 'flat'; P.eyeShape = u < 0.3 ? 'wide' : 'dot'; return P; }
    if (t < T.jump0) { // the run-up: she accelerates, the last stride a deep crouch, arms swing back
      const u = (t - T.run0) / (T.jump0 - T.run0); const x = lerp(xb, xr, u * u * 0.45 + u * 0.55); place(P, onPath(x), yawPath(x)); gait(P, x - xb, 'run', { amt: ss(0, 0.3, u), flowerUp: 1 - 0.6 * ss(0.6, 1, u) });
      const cr = ss(0.7, 1, u); P.hips.y -= 0.09 * cr; P.spine.pitch += 0.26 * cr; P.hands.L.p = mix3(P.hands.L.p, [0.17, 0.33, -0.16], cr); P.hands.R.p = mix3(P.hands.R.p, [-0.17, 0.34, -0.12], cr); P.head.pitch += 0.12 * cr;
      P.mouthShape = 'flat'; P.eyeShape = u > 0.85 ? 'squeeze' : 'dot'; return P; }
    if (t < T.jump1) { // the leap: low and hard-won; the lead leg reaches, the trailing toe drags over the bark (clip), the body pitches forward
      // v19b (Fable B5): a real tuck (knees to the chest), the whole body pitched ~25 degrees into it, arms reaching for the far side,
      // peak 0.3 m (head well under the fence line); blended in from the crouch and out into the landing (no pose pop: the pop blur
      // had smeared the tuck into a rigid hang)
      const u = (t - T.jump0) / (T.jump1 - T.jump0); const x = lerp(xr, xl, u); const pos = onPath(x); const wv = clamp((u - 0.06) / 0.8); const H = 0.3 * 4 * wv * (1 - wv); /* v19b pass 2: a ballistic arc (the skewed sine held her at the top ~1 s in the slow motion) */ place(P, [pos[0], pos[1] + H, pos[2]], yawPath(x)); /* v18b: a real airborne phase, peak 0.42 m early, falling onto the far side */
      const uc = (T.clip - T.jump0) / (T.jump1 - T.jump0); const drag = Math.exp(-(((u - uc) / 0.09) ** 2)); const after = ss(uc, 1, u);
      const tuck = Math.sin(clamp(u * 1.2) * Math.PI); P.hips.y = DIM.hipY - 0.02 - 0.05 * tuck * (1 - drag); P.spine.pitch = 0.22 + 0.2 * after; P.hips.pitch = 0.32 * tuck;
      P.feet.L = { p: [0.07, DIM.ankle + 0.1 * tuck, 0.2 * tuck + 0.08 * u], pitch: -0.35 * tuck, yaw: 0.05 }; /* v19d (Fable M6): the lead leg REACHES forward out from under the hem (tucked up inside the bell skirt she read legless) */                          // lead leg reaches for the far side
      P.feet.R = { p: [-0.07, DIM.ankle + 0.17 * tuck * (1 - 0.3 * drag) + 0.068 * drag, /* v19d (Fable M6, tools/footcheck.mjs): the toe grazes the bark (it went 13 cm into the trunk) */ -0.16 * tuck + 0.02 - 0.05 * drag + 0.14 * after], pitch: 0.4 * tuck - 0.6 * drag, yaw: -0.05 }; /* tucked in the air, dropped straight down at the clip: the toe meets the bark */ // trailing leg hangs low: the toe catches
      const flail = after * Math.sin((u - uc) * 22); const pre = 1 - after; /* v18b: asymmetric effort: the arm opposite the lead leg drives forward-down, the other swings up and back; after the clip both windmill */
      const cir = ss(0, 0.2, u) * (1 - 0.5 * after), ca = u * 15; /* v19d (Fable M6): the paddle keeps going until the windmill takes over (it decayed to a held pose at the clip) */ /* pass 3: the arms paddle in the air (a held pose read as a freeze in the slow motion) */
      P.hands.L = { p: mix3([0.2 + 0.03 * cir * Math.cos(ca), 0.56 + 0.09 * cir * Math.sin(ca), 0.26 + 0.07 * cir * Math.cos(ca)], [0.24 + 0.04 * flail, 0.58 + 0.06 * flail, 0.18], after), roll: 0 }; P.hands.R = { p: mix3([-0.18 - 0.03 * cir * Math.cos(ca + 2), 0.52 + 0.09 * cir * Math.sin(ca + 2), 0.28 + 0.07 * cir * Math.cos(ca + 2)], [-0.23 - 0.03 * flail, 0.66 - 0.05 * flail, 0.02], after), roll: 0.45, pole: [-0.6, -0.3, -1] }; P.head.yaw = 0.12 * Math.sin(u * 9); P.head.pitch = -0.22 * tuck; void pre;
      P.fingers.L = { curl: 0.05, thumb: 0.2, spread: 0.9 }; P.mouthShape = 'oh'; P.eyeShape = u < 0.12 ? 'wide' : u < uc ? 'squeeze' : u < uc + 0.08 ? 'dot' : 'wide'; if (u >= uc && u < uc + 0.08) P.blink = 1 - (u - uc) / 0.08; /* v19d: squeezed -> lids sweep open -> wide (~6 frames of the slow motion; the chevron-to-dot switch was a one-frame snap) */ P.hemLift = 0.85 * tuck; P.hairGain = 1.15; /* v19e (Fable): the raised lead knee carries the hem up, the shin and sandal come out below it (the hem had stretched down the shin like a sock) */ /* squeezed eyes + an open 'oh': effort (the gritted line read as a smile) */ P.skirtGain = 1.1;
      const kIn = ss(0, 0.16, u); if (kIn < 1) return avgPose([[P, kIn], [rawPose0(T.jump0 - 1e-4), 1 - kIn]]); return P; }
    if (t < T.stum1) { // the stumble: the lead foot lands, she pitches forward, two quick catching steps, arms windmilling
      const u = (t - T.jump1) / (T.stum1 - T.jump1); const x = xl + 0.62 * (1 - (1 - u) * (1 - u)); place(P, onPath(x), yawPath(x)); gait(P, (x - xl) * 1.6 + 0.25, 'run', { amt: 1 - ss(0.75, 1, u) });
      const pitch = 0.42 * Math.sin(clamp(u * 1.3) * Math.PI * 0.5 + 0.3) * (1 - ss(0.6, 1, u)); P.spine.pitch = pitch; P.hips.pitch = 0.45 * pitch; /* v19b (M12): the whole body pitches (~30 degrees with the spine), not just the chest */ P.hips.y -= 0.07 * (1 - u); P.head.pitch = -0.1 * (1 - u);
      const ph = u * TAU * 1.6; P.hands.L = { p: [0.22, 0.48 + 0.1 * Math.cos(ph), 0.08 + 0.14 * Math.sin(ph)], roll: 0 }; P.hands.R = { p: [-0.22, 0.48 + 0.1 * Math.cos(ph + 2.2), 0.09 + 0.14 * Math.sin(ph + 2.2)], roll: 0.45, pole: [-0.6, -0.3, -1] }; /* pass 3: lower and wider: the poppy hand no longer sweeps through her hair */
      P.fingers.L = { curl: 0.05, thumb: 0.2, spread: 0.9 }; P.mouthShape = 'oh'; P.eyeShape = 'wide'; P.hairGain = 1.2; P.skirtGain = 1.2;
      const kk = ss(0, 0.22, u); if (kk < 1) return avgPose([[P, kk], [rawPose0(T.jump1 - 1e-4), 1 - kk]]); return P; }
    { // she made it: straightens up, a little bounce, laughs, skips on
      const u = (t - T.stum1) / (T.land1 - T.stum1); const x = xl + 0.62 + 0.75 * ss(0.35, 1, u); place(P, onPath(x), yawPath(x)); gait(P, x - xl - 0.62, 'skip', { amt: ss(0.3, 0.7, u) }); P.hemLift *= 0.3; /* v19d (Fable B1): the stumble camera is in front of her: the knee drive must not open the hem */
      const bounce = Math.sin(clamp(u / 0.3) * Math.PI); P.hips.y += 0.03 * bounce; P.head.pitch = -0.08 * bounce; P.hands.L.p = mix3([0.2, 0.62, 0.12], P.hands.L.p, ss(0.2, 0.6, u));
      P.mouthShape = 'open'; P.eyeShape = u < 0.6 ? 'happy' : 'dot'; return P; }
  }
  if (t < T.merry0) { // ---- the slide: walk in, climb the ladder, sit at the top, slide, land
    const S = SLIDE; const g0 = groundH(S.x, S.z); const lb = S.x + 0.3 + S.ladderX + 0.12; const yawL = -Math.PI / 2; // facing -x (up the ladder)
    if (t < T.climb0) { const u = (t - T.ladder0) / (T.climb0 - T.ladder0); const x = lerp(lb + 1.0, lb + 0.05, ss(0, 0.8, u)); place(P, [x, g0, S.z], yawL); gait(P, (lb + 1.0 - x) + 3, 'walk', { amt: 1 - ss(0.55, 0.85, u) });
      P.head.pitch = -0.3 * ss(0.3, 0.9, u); const r = ss(0.62, 1, u); const L = ladderHolds(P, x, g0); // she reaches up for the third rung
      P.hands.L = { p: mix3(P.hands.L.p, L.hand(3, 1), r), roll: lerp(0, -1.2, r), bend: 0.3 * r, pole: [0.6, -0.4, -0.6] }; P.hands.R = { p: mix3(P.hands.R.p, L.hand(3, -1), r), roll: lerp(0.9, -0.4, r), bend: 0.3 * r, pole: [-0.6, -0.4, -0.6] };
      P.fingers.L = { curl: lerp(0.3, 0.85, ss(0.85, 1, u)), thumb: 0.8 }; return P; }
    if (t < T.top) return climbPose(P, (t - T.climb0) / (T.top - T.climb0), g0);
    if (t < T.slide0) { // on the platform: turn and sit at the head of the chute (facing -x, legs on the chute)
      const u = (t - T.top) / (T.slide0 - T.top); const top = [S.x - 0.12, g0 + S.h, S.z]; place(P, mix3([S.x + 0.18, g0 + S.h, S.z], top, ss(0, 0.6, u)), yawL);
      const sit = ss(0.3, 0.85, u); P.hips.y = lerp(DIM.hipY, 0.1, sit); P.hips.pitch = -0.1 * sit; P.spine.pitch = lerp(0.1, -0.05, sit); P.seatY = 0.04 * sit + 0.0;
      P.feet.L = { p: [0.06, lerp(DIM.ankle, 0.06, sit), lerp(0, 0.28, sit)], pitch: -0.6 * sit, yaw: 0 }; P.feet.R = { p: [-0.06, lerp(DIM.ankle, 0.06, sit), lerp(0, 0.28, sit)], pitch: -0.6 * sit, yaw: 0 };
      P.hands.L = { p: [0.16, lerp(0.45, 0.14, sit), lerp(0, 0.03, sit)], roll: 0, bend: 0.6 * sit }; P.hands.R = { p: [-0.16, lerp(0.47, 0.17, sit), lerp(0.12, 0.05, sit)], roll: 0.9, pole: [-0.5, -0.3, -1] }; P.fingers.L = { curl: 0.2, thumb: 0.2, spread: 0.4 };
      P.mouth = u > 0.8 ? 0.7 : 0; P.head.pitch = 0.15; return P; }
    if (t < T.slide1) { // whoosh: along the chute, accelerating, leaning back, arms up
      const u = (t - T.slide0) / (T.slide1 - T.slide0); const s = u * (0.55 + 0.45 * u); const c = SLIDE_RUN(s); /* moving from the first frame of the shot (cut 3: still at the top 0.7 s in) */ const tan = SLIDE_RUN(Math.min(1, s + 0.02)).sub(SLIDE_RUN(Math.max(0, s - 0.02)));
      const pitch = Math.atan2(-tan.y, Math.abs(tan.x)); place(P, [S.x + c.x - 0.0, g0 + c.y + 0.0, S.z], yawL);
      P.hips.y = 0.1; P.hips.pitch = pitch * 0.85 - 0.1; P.spine.pitch = -0.25 * ss(0.1, 0.4, u); P.seatY = 0.04;
      P.feet.L = { p: [0.06, 0.06 - 0.28 * Math.sin(pitch), 0.28 * Math.cos(pitch)], pitch: -0.7, yaw: 0 }; P.feet.R = { p: [-0.06, 0.06 - 0.28 * Math.sin(pitch), 0.28 * Math.cos(pitch)], pitch: -0.7, yaw: 0 };
      const arms = ss(0.15, 0.4, u); P.hands.L = { p: [lerp(0.2, 0.36, arms), lerp(0.14, 0.6, arms), lerp(0.03, 0.12, arms)], roll: 0, pole: [1, 0, -0.3] }; P.hands.R = { p: [lerp(-0.2, -0.36, arms), lerp(0.17, 0.6, arms), lerp(0.05, 0.12, arms)], roll: 0.3, pole: [-1, 0, -0.3] }; /* v18b: a wide V at 45 degrees, hands clear of her face */ /* reachable: a V of arms, not fists at the shoulders */
      P.fingers.L = { curl: 0.05, thumb: 0.15, spread: 0.8 }; P.mouth = 1; P.head.pitch = -0.1; P.hairGain = 1.6; P.skirtGain = 1.3;
      /* v19b (M1): alive inside the slow motion: the arms keep rising, the head turns with the circling lens, a blink */ const up = ss(0.4, 0.9, u); P.hands.L.p[1] += 0.07 * up; P.hands.R.p[1] += 0.07 * up; P.head.yaw = 0.28 * Math.sin(u * TAU * 0.85); P.blink = Math.max(P.blink || 0, Math.exp(-(((u - 0.58) / 0.035) ** 2))); return P; }
    { const u = (t - T.slide1) / (T.slideEnd - T.slide1); const e = SLIDE_RUN(1); place(P, [S.x + e.x - 0.25 * ss(0, 0.5, u), g0, S.z], yawL); const st = ss(0, 0.45, u); P.hips.y = lerp(0.22, DIM.hipY, st); P.spine.pitch = 0.12 * (1 - st);
      P.feet.L.p = [0.07, DIM.ankle, 0.05]; P.feet.R.p = [-0.07, DIM.ankle, 0.0]; P.hands.L = { p: [0.27, 0.68, 0.1], roll: 0, pole: [1, 0, -0.3] }; P.hands.R = { p: [-0.27, 0.7, 0.12], roll: 0.9, pole: [-1, 0, -0.3] }; P.fingers.L = { curl: 0.05, thumb: 0.15, spread: 0.9 };
      P.mouth = 1; P.head.pitch = -0.15; return P; }
  }
  if (t < T.see0) { // ---- merry-go-round: hop on, grab a bar, ride (her root rides the deck's rotation)
    const R = MGR; const g0 = groundH(R.x, R.z); const ang = merryAngle(t); const rad = 0.62; const a0 = Math.PI * 0.62; // where she stands on the deck (deck angle)
    const onDeck = (a) => [R.x + Math.cos(a) * rad, g0 + R.deck, R.z + Math.sin(a) * rad];
    if (t < T.hopOn) { const u = (t - T.merry0) / (T.hopOn - T.merry0); const p0 = [R.x + Math.cos(a0) * 1.55, g0, R.z + Math.sin(a0) * 1.55]; place(P, mix3(p0, [R.x + Math.cos(a0) * 1.2, g0, R.z + Math.sin(a0) * 1.2], u), Math.atan2(-Math.cos(a0), -Math.sin(a0)));
      gait(P, u * 0.5 + 7, 'walk'); return P; }
    if (t < T.spin0) { const u = (t - T.hopOn) / (T.spin0 - T.hopOn); const pa = [R.x + Math.cos(a0) * 1.2, g0, R.z + Math.sin(a0) * 1.2]; const H = 0.12 * Math.sin(u * Math.PI);
      const pb = onDeck(a0 + ang); place(P, [lerp(pa[0], pb[0], u), lerp(pa[1], pb[1], ss(0, 0.6, u)) + H, lerp(pa[2], pb[2], u)], Math.atan2(-Math.cos(a0), -Math.sin(a0)) + 0.0);
      P.feet.L.p = [0.06, DIM.ankle + 0.05 * Math.sin(u * Math.PI), 0.02]; P.feet.R.p = [-0.06, DIM.ankle + 0.07 * Math.sin(u * Math.PI), 0.06];
      P.hands.L = { p: [0.16, 0.6, 0.25 * u], roll: 0 }; P.mouth = 0.8; return P; }
    { // riding: stand on the deck facing the centre post, left hand on the bar, leaning out as it speeds up
      const a = a0 + ang; place(P, onDeck(a), Math.atan2(-Math.cos(a), -Math.sin(a)) - 0.5); const sp = merrySpeed(t); const lean = clamp(sp * 0.09, 0, 0.32);
      P.hips.roll = -lean * 0.6; P.spine.roll = -lean; P.hips.y = DIM.hipY - 0.01; P.head.roll = -lean * 0.5; P.head.yaw = 0.3; P.head.pitch = -0.28 * clamp(sp / 2.2, 0, 1); P.spine.pitch = -0.08 * clamp(sp / 2.2, 0, 1); P.feet.L.p = [0.08, DIM.ankle, 0.03]; P.feet.R.p = [-0.1, DIM.ankle, -0.03];
      P.hands.L = { p: [0.08, 0.51, 0.28], roll: -1.4, bend: 0.2, pole: [1, -0.3, -0.4] }; P.fingers.L = { curl: 0.9, thumb: 0.85 }; P.eyeShape = sp > 1.3 ? 'happy' : 'dot'; P.mouthShape = sp > 1.3 ? 'open' : undefined; /* she laughs at speed */
      P.hands.R = { p: [-0.3, 0.44, 0.1], roll: 0.9, pole: [-1, -0.2, -0.3] }; /* v19b: the poppy hand low and out (at 0.62 the flower sat at her mouth) */ P.mouth = sp > 1.5 ? 1 : 0.6; P.hairGain = 1 + sp * 0.25; P.skirtGain = 1 + sp * 0.2; return P; }
  }
  if (t < T.walk3) { // ---- the seesaw: walk to the low (-x) end, sit, the gust lifts her end and her, she floats, lands, climbs off
    const S = SEESAW; const g0 = groundH(S.x, S.z); const tilt = seesawTilt(t); const seat = seesawSeat(tilt, -1); const yawS = Math.PI / 2; // facing +x (toward the pivot)
    const sx0 = S.x - S.len / 2 + 0.2;
    if (t < T.sit0) { const u = (t - T.see0) / (T.sit0 - T.see0); const x = lerp(sx0 - 1.0, sx0 - 0.05, u); place(P, [x, g0, S.z + 0.32 * (1 - u)], yawS); gait(P, u * 0.9 + 11, 'walk', { amt: 1 - ss(0.75, 1, u) }); return P; }
    const sit = ss(T.sit0, T.sit0 + 0.9, t) * (1 - ss(T.off0, T.off0 + 0.8, t));
    // v19b (Fable B6): one continuous arc off the seat, up 0.45 s, a 0.35 s hang, down 0.55 s, at most 0.32 m over the seat (the seat
    // itself rises ~0.5 m with the seesaw); she is back on the seat at float0 + 1.35 and rides it down (v19 hovered 1.2 m up, 1.6 s)
    const fa = t - T.float0; const arcU = clamp(fa / 1.35); const fl = ss(T.float0 - 0.05, T.float0 + 0.3, t) * (1 - ss(T.float0 + 1.15, T.float0 + 1.45, t));
    const floatH = 0.32 * (fa < 0 ? 0 : fa < 0.45 ? Math.sin(Math.PI / 2 * fa / 0.45) : fa < 0.8 ? 1 - 0.04 * Math.sin((fa - 0.45) / 0.35 * Math.PI) : fa < 1.35 ? Math.cos(Math.PI / 2 * (fa - 0.8) / 0.55) : 0) * (fa < 0 ? 0 : 1); void arcU;
    const seatW = [S.x + seat.x, g0 + seat.y, S.z]; const standW = [sx0 - 0.15, g0, S.z]; const off = ss(T.off0, T.seeEnd, t);
    place(P, [lerp(lerp(standW[0], seatW[0], sit), sx0 - 0.5, off) - 0.15 * fl, lerp(standW[1], seatW[1], sit) + floatH, S.z + 0.25 * off + 0.1 * fl], yawS + 0.6 * off - 1.1 * fl); // lifted, she turns to face us
    P.hips.y = lerp(DIM.hipY, 0.06, sit); P.hips.pitch = -0.05 * sit - tilt * 0.6 * sit; P.seatY = sit > 0.5 ? 0.0 : null;
    const fy = (k) => lerp(DIM.ankle, DIM.ankle - (seatW[1] - g0) + 0.0, sit); // feet: on the ground in front while sitting low; dangling when lifted
    const dang = ss(0.15, 0.5, seatW[1] - g0 - 0.15 + floatH);
    P.feet.L = { p: [0.07, lerp(fy(), 0.05 - 0.18, dang), lerp(0.26, 0.16, dang) * sit], pitch: -0.3 * sit, yaw: 0.1 }; P.feet.R = { p: [-0.07, lerp(fy(), 0.05 - 0.16, dang), lerp(0.24, 0.12, dang) * sit], pitch: -0.3 * sit, yaw: -0.1 };
    const hold = sit * (1 - fl); P.hands.L = { p: [lerp(0.16, 0.11, hold), lerp(0.42, 0.28, hold) + 0.3 * fl, lerp(0.0, 0.28, hold)], roll: -1.2 * hold, bend: 0.2, pole: [1, -0.4, -0.5] };
    P.hands.R = { p: [lerp(-0.12, -0.11, hold), lerp(0.47, 0.28, hold) + 0.35 * fl, lerp(0.12, 0.28, hold)], roll: lerp(0.9, -0.4, hold), pole: [-1, -0.4, -0.5] }; P.fingers.L = { curl: lerp(0.3, 0.9, hold), thumb: 0.8 * hold, spread: 0.6 * fl };
    P.spine.pitch = -0.1 * fl; P.head.pitch = -0.12 * fl; if (fl > 1e-5) { const st = fl; P.hips.y = lerp(P.hips.y, DIM.hipY, st); P.feet.L = { p: [lerp(0.07, 0.085, st), lerp(P.feet.L.p[1], DIM.ankle + 0.04, st), lerp(P.feet.L.p[2], 0.05, st)], pitch: -0.4, yaw: 0.15 }; P.feet.R = { p: [lerp(-0.07, -0.085, st), lerp(P.feet.R.p[1], DIM.ankle + 0.07, st), lerp(P.feet.R.p[2], -0.04, st)], pitch: -0.4, yaw: -0.15 }; /* v19d (Fable B2): knees together in the air (spread legs opened the skirt to the lens) */
      const fw = Math.sin((t - T.float0) * 17), fw2 = Math.sin((t - T.float0) * 14.5 + 1.3); /* flailing: arms windmill, legs kick */
      P.hands.L = { p: mix3(P.hands.L.p, [0.3 + 0.06 * fw, 0.64 + 0.16 * fw, 0.06 + 0.14 * fw2], st), roll: 0, pole: [0.3, -1, -0.3] }; P.hands.R = { p: mix3(P.hands.R.p, [-0.3 - 0.06 * fw2, 0.48 + 0.14 * fw2, 0.12 + 0.13 * fw], st), roll: 0.4 * st, pole: [-0.3, -1, -0.3] }; /* the poppy hand stays low and out: never over her face */
      P.feet.L.p[1] += 0.04 * fw2 * st; P.feet.L.p[2] += 0.07 * fw * st; P.feet.R.p[1] += 0.04 * fw * st; P.feet.R.p[2] -= 0.06 * fw2 * st; /* forward-back kicks, not scissors */
      P.fingers.L = { curl: 0.05, thumb: 0.1, spread: 0.9 }; P.mouthShape = 'oh'; P.eyeShape = 'wide'; } // the star: arms and legs out, startled
    P.mouth = fl > 0.2 || (t > T.gust0 && t < T.land2 + 0.3) ? 1 : 0; P.hairGain = 1 + 0.9 * gustAmt(t); P.skirtGain = 1 + 0.3 * gustAmt(t); /* v19b: streams, but at 2.5x the locks stretched into spikes */ /* these ran inside the comment before (FAILURE_MODES 151); the skirt gain is capped: at 1 + 1.4 the hem flipped to her waist */
    if (t > T.land2 && t < T.off0) P.head.pitch = 0.05; return P; }
  // ---- the picnic: walk up the knoll to the blanket, sit down, look up as the clouds part, the sunbeam finds her
  const pc = [PICNIC.x, groundH(PICNIC.x, PICNIC.z), PICNIC.z]; const yawB = Math.PI / 2 + 0.1; const start = onPath(PICNIC.x - 3.4);
  if (t < T.sitB0) { const u = (t - T.walk3) / (T.sitB0 - T.walk3); let x, z, yaw;
    if (u < 0.72) { x = lerp(start[0], pc[0] - 0.55, u / 0.72); z = pathZ(x); yaw = yawPath(x); } else { const v = (u - 0.72) / 0.28; x = lerp(pc[0] - 0.55, pc[0] - 0.35, v); z = lerp(pathZ(pc[0] - 0.55), pc[2] - 0.05, v); yaw = lerp(yawPath(x), Math.atan2(0.2, pc[2] - pathZ(pc[0] - 0.55)), ss(0, 0.6, v)); } // along the path, then a step onto the blanket
    place(P, [x, groundH(x, z), z], yaw); gait(P, u * 3.4 + 13, 'walk', { amt: 1 - ss(0.88, 1, u) }); P.head.pitch = -0.25 * ss(0.2, 0.5, u) * (1 - ss(0.65, 0.85, u)); return P; }
  // v19b (Fable M8): a real sit: knees bend and she leans over her feet, her left hand goes down to the blanket, she plops (a small
  // bounce), then settles back upright and her legs slide out in front
  const sv = clamp((t - T.sitB0) / (T.sitB1 - T.sitB0)); const sit = ss(T.sitB0, T.sitB1, t); const look = ss(T.beam0 - 0.8, T.beam0 + 0.6, t); const glow = ss(T.beam0 + 2.1, T.beam0 + 2.7, t); /* the light reaches her at beam0 + 2.4 (the pool arrives in the sunbeam shot) */
  const hipK = keys(sv, [[0, DIM.hipY], [0.25, 0.28], [0.5, 0.17], [0.68, 0.075], [0.76, 0.064], [0.86, 0.077], [1, 0.075]]), /* pass 2: a 0.9 s descent, not 8 frames */ lean = keys(sv, [[0, 0], [0.38, 0.3], [0.62, 0.12], [1, 0]]), out2 = ss(0.55, 1, sv), hand = ss(0.12, 0.45, sv);
  place(P, [pc[0] - 0.35 + 0.15 * sit, pc[1] + 0.012, pc[2] - 0.05], lerp(Math.atan2(0.2, pc[2] - pathZ(pc[0] - 0.55)), yawB, ss(0, 0.6, sit)));
  P.hips.y = hipK; P.hips.pitch = -0.08 * sit + 0.25 * lean; P.seatY = sv > 0.55 ? -0.06 : null; P.spine.pitch = lerp(0, -0.05, sit) + 0.2 * lean - 0.12 * look;
  P.feet.L = { p: [lerp(0.056, 0.1, sit), DIM.ankle - 0.012 * out2, lerp(0, 0.31, out2)], pitch: -0.9 * out2, yaw: 0.25 * sit, knee: 0.5 * sit };
  P.feet.R = { p: [lerp(-0.056, -0.08, sit), DIM.ankle - 0.012 * out2, lerp(0, 0.35, out2)], /* shins and sandals out in front of the hem */ pitch: -1.0 * out2, yaw: -0.2 * sit, knee: -0.3 * sit };
  P.hands.L = { p: [lerp(0.155, 0.19, hand), lerp(0.42, 0.11, hand), lerp(0, -0.02, hand)], roll: 0, bend: 0.9 * hand, pole: [1, -0.3, -0.6] }; /* on the blanket beside her hip, in reach (an unreachable target folded the arm across her chest) */ P.fingers.L = { curl: 0.2, thumb: 0.2, spread: 0.4 + 0.4 * hand };
  P.hands.R = { p: [lerp(-0.12, -0.07, sit), lerp(0.47, 0.33 + 0.05 * glow, sit), lerp(0.12, 0.2, sit)], roll: 0.9, pole: [-0.7, -0.4, -0.6] }; // the poppy held at her chest, lifted a little to the light
  const hold = ss(T.sitB1, T.sitB1 + 0.3, t) * (1 - look); P.head.yaw = (P.head.yaw || 0) + 0.42 * hold * Math.sin((t - T.sitB1) * 1.5); P.spine.pitch += 0.07 * hold * Math.sin((t - T.sitB1) * 2.6); P.head.roll = (P.head.roll || 0) + 0.1 * hold * Math.sin((t - T.sitB1) * 1.1); /* the hold breathes, she looks round */
  P.head.pitch = lerp(0.05 * sit, -0.42, look); P.mouth = glow > 0.4 ? 0.75 : 0; if (glow > 0.3 && t > T.beam0 + 2.5 && t < T.beam0 + 4.9) P.blink = 1; P.hairGain = 1.05; /* the pre-storm breeze moves her hair in the hold */
  return P;
}

// ---------------------------------------------------------------- set motions shared with the film (same clock)
export const SLIDE_RUN = (s) => { const S = SLIDE; return new THREE.Vector3(-0.3 - s * S.chuteLen * 0.92, 0.2 + (S.h - 0.2) * (1 - smoothstep(0.0, 0.9, s)) + 0.03, 0); };
export const merrySpeed = (t) => 2.6 * ss(T.spin0 - 0.3, T.spin0 + 1.6, t) * (1 - ss(T.spin1 - 0.6, T.merryEnd + 1.0, t));          // rad/s
export function merryAngle(t) { // integral of merrySpeed (sampled, pure)
  const t0 = T.spin0 - 0.3; if (t <= t0) return 0; const n = Math.ceil((t - t0) / 0.02); const dt = (t - t0) / n; let a = 0; for (let i = 0; i < n; i++) a += merrySpeed(t0 + (i + 0.5) * dt) * dt; return a; }
export const gustAmt = (t) => ss(T.gust0 - 0.4, T.gust0 + 0.5, t) * (1 - ss(T.float1, T.land2 + 0.8, t));
export function seesawTilt(t) { // + raises the -x end (hers). Resting: her end down (she is heavier than the empty end)
  const rest = -0.19; const lift = ss(T.gust0 + 0.1, T.float0 + 0.4, t) * (1 - ss(T.float1 - 0.1, T.land2, t)); const bounce = t > T.land2 ? -0.05 * Math.exp(-(t - T.land2) * 4) * Math.sin((t - T.land2) * 16) : 0;
  return rest + 0.42 * lift + bounce + (t < T.sit0 ? 0 : 0); }
export const fallT = (t) => t - T.fall;                           // the tree's local fall clock
export const PEBBLE = { x: -15.35 };                              // lies on the path where the kick lands (set from SKIP pace)

// ---------------------------------------------------------------- the ladder (v18): contralateral climbing, every hold on a rung
// Ladder of the slide (props.js): rails from x = 0.3 + ladderX at the ground to x = 0.3 at h + 0.55, rungs k = 1..5 at
// y = k h / 5.3. She faces -x. Feet stand on the rungs (ball of the foot), hands grip the rungs; the body rises with the feet.
function ladderHolds(P, rootX, g0) {
  const S = SLIDE, lb = 0.3 + S.ladderX; const lx = (y) => S.x + lb - (lb - 0.3) * (y / (S.h + 0.55)); const ry = (k) => k * S.h / 5.3;
  const W = { foot: (k, sx) => k === 0 ? [S.x + lb + 0.17, g0 + DIM.ankle, S.z + sx * 0.075] : k === 6 ? [S.x + 0.14, g0 + S.h + DIM.ankle, S.z + sx * 0.075] : [lx(ry(k)) + 0.05, g0 + ry(k) + 0.022 + DIM.ankle * 0.92, S.z + sx * 0.085],
    hand: (k, sx) => k === 7 ? [S.x + 0.32, g0 + S.h + 0.46, S.z + sx * 0.17] /* v18b: on the post tops, close together (at +-0.29 her arms went out in a T) */ : [lx(ry(k)) + 0.012, g0 + ry(k) + 0.03, S.z + sx * 0.165] };
  const toLocal = (w) => [w[2] - P.pos[2], w[1] - P.pos[1], rootX - w[0]]; // yaw -pi/2: local x = world z, local z = -world x
  return { W, lx, ry, hand: (k, sx) => toLocal(W.hand(k, sx)), foot: (k, sx) => toLocal(W.foot(k, sx)), toLocal };
}
function climbPose(P, u, g0) {
  const S = SLIDE; const yawL = -Math.PI / 2;
  // [limb, from hold, to hold, u0, u1]: L foot 0 -> 1 -> 3 -> deck, R foot 0 -> 2 -> 4 -> deck; hands climb a step ahead, the rails at the top
  const plan = { fL: [[0, 1, 0.03, 0.14], [1, 3, 0.36, 0.49], [3, 6, 0.78, 0.9]], fR: [[0, 2, 0.19, 0.31], [2, 4, 0.56, 0.69], [4, 6, 0.88, 1.0]],
    hR: [[3, 4, 0.0, 0.11], [4, 6, 0.4, 0.51], [6, 7, 0.71, 0.82]], hL: [[3, 5, 0.25, 0.37], [5, 7, 0.63, 0.74]] }; /* v18b: hands a rung higher: the reaching hand goes to brow height (at shoulder height it read as an escalator) */
  const at = (list) => { let h = list[0][0], s = 0, mv = 0; for (const [a, b, u0, u1] of list) { if (u >= u1) { h = b; s = 0; } else if (u > u0) { mv = ss(u0, u1, u); return { a, b, s: mv, moving: true }; } else break; } return { a: h, b: h, s: 0, moving: false }; };
  const H = ladderHolds(P, 0, g0); const W = H.W; const lerp3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
  const limb = (list, kind, sx) => { const st = at(list); const A = W[kind](st.a, sx), B = W[kind](st.b, sx); const p = lerp3(A, B, st.s); const arc = Math.sin(st.s * Math.PI);
    p[0] += arc * (kind === 'foot' ? 0.07 : 0.05); p[1] += arc * (kind === 'foot' ? 0.05 : 0.02); return { p, moving: st.moving, s: st.s }; };
  const fL = limb(plan.fL, 'foot', 1), fR = limb(plan.fR, 'foot', -1), hL = limb(plan.hL, 'hand', 1), hR = limb(plan.hR, 'hand', -1);
  // the body: supported by the feet, hips behind the ladder plane, pulled up by the hands; on the deck at the end
  const sup = Math.min(fL.p[1], fR.p[1]) * 0.6 + Math.max(fL.p[1], fR.p[1]) * 0.4 - DIM.ankle; const top = ss(0.82, 1.0, u);
  const ySup = lerp(sup, g0 + S.h, top); const x = lerp(H.lx(ySup - g0 + 0.35) + 0.2, S.x + 0.18, top);
  const plantL = fR.moving ? 1 : 0, plantR = fL.moving ? 1 : 0; const sway = 0.03 * (plantL * Math.sin(fR.s * Math.PI) - plantR * Math.sin(fL.s * Math.PI)) * (1 - top); /* weight over the planted foot */
  const dip = -0.025 * (Math.sin(clamp(fL.s / 0.35) * Math.PI) * (fL.moving ? 1 : 0) + Math.sin(clamp(fR.s / 0.35) * Math.PI) * (fR.moving ? 1 : 0)) * (1 - top); /* a dip before each push */
  place(P, [x, ySup + dip, S.z + sway * 2.5], yawL); const Hl = ladderHolds(P, x, g0);
  const spread = Math.abs(fL.p[1] - fR.p[1]); P.hips.y = lerp(DIM.hipY - 0.03 - 0.12 * clamp(spread / 0.5), DIM.hipY, top); P.hips.pitch = 0.1 * (1 - top);
  const reach = Math.max(hL.moving ? Math.sin(hL.s * Math.PI) : 0, hR.moving ? Math.sin(hR.s * Math.PI) : 0); P.spine.pitch = lerp(0.3, 0.04, top) - 0.07 * reach; /* chest leans into the ladder */ P.spine.roll = 0.06 * (hL.moving ? Math.sin(hL.s * Math.PI) : 0) - 0.06 * (hR.moving ? Math.sin(hR.s * Math.PI) : 0); P.head.pitch = lerp(-0.34, -0.05, top) - 0.16 * reach; lookYaw(P, 0.12 * Math.sin(u * TAU * 2)); /* she looks up at the next hold as she reaches; the body stretches and leans to the reaching side */
  P.feet.L = { p: Hl.toLocal(fL.p), pitch: fL.moving ? -0.3 * Math.sin(fL.s * Math.PI) : 0.12, yaw: 0.04 }; P.feet.R = { p: Hl.toLocal(fR.p), pitch: fR.moving ? -0.3 * Math.sin(fR.s * Math.PI) : 0.12, yaw: -0.04 };
  const pull = ss(0.7, 0.86, u) * (1 - top); /* pulling up over the top: elbows bent, shoulders rise between the posts */
  P.hands.L = { p: Hl.toLocal(hL.p), roll: -1.2, bend: 0.3 + 0.5 * pull, pole: [0.8, -0.6, -0.2] }; P.hands.R = { p: Hl.toLocal(hR.p), roll: -0.4, bend: 0.3 + 0.5 * pull, pole: [-0.8, -0.6, -0.2] };
  if (top > 0) { /* on the deck: the right hand stays on its post, the left lets go and points down the chute; she looks at it, not at us */
    P.hands.L = { p: mix3(P.hands.L.p, [0.1, 0.64, 0.3], top), roll: lerp(-1.2, 0, top), bend: 0.2, pole: [0.6, -0.3, -0.6] }; P.fingers.L = { curl: lerp(0.88, 0.2, top), thumb: 0.3, spread: 0.1 }; P.head.pitch = lerp(P.head.pitch, 0.22, top); lookYaw(P, 0.2 * top); P.spine.yaw = 0.25 * top; }
  else P.fingers.L = { curl: hL.moving ? lerp(0.85, 0.25, Math.sin(hL.s * Math.PI)) : 0.88, thumb: 0.8 };
  P.flower = true; P.mouthShape = u > 0.86 ? 'open' : u > 0.7 ? 'oh' : 'flat'; P.mouth = u > 0.86 ? 0.85 : 0; P.eyeShape = u > 0.9 ? 'happy' : 'dot';
  return P;
}

// ---------------------------------------------------------------- fluid joins (v18)
// The performance is built in segments; where one segment hands over to the next the pose can jump (a C0 pop). At load we
// scan the raw pose at 240 Hz, find every pop (a key point jumping > 4 mm in one sample, > 250 m/s^2) and blend a Gaussian-weighted
// average of nearby poses into a 0.3 s window round each one. Teleports between sets (> 0.3 m in 1/240 s) are left
// alone: they must sit on a cut (film.js checks). Pure: the pop list depends only on the choreography.
const avgPose = (list) => { // list: [[P, w]] (weights sum to 1); numbers average, arrays element-wise, the rest from the first (centre) pose
  const mixv = (vals) => { const v0 = vals[0][0]; if (typeof v0 === 'number') return vals.reduce((a, [v, w]) => a + (typeof v === 'number' ? v : v0) * w, 0);
    if (Array.isArray(v0)) return v0.map((_, i) => vals.reduce((a, [v, w]) => a + ((v && typeof v[i] === 'number') ? v[i] : v0[i]) * w, 0));
    if (v0 && typeof v0 === 'object') { const o = {}; for (const k of Object.keys(v0)) o[k] = mixv(vals.map(([v, w]) => [v ? v[k] : undefined, w]).map(([v, w]) => [v === undefined ? v0[k] : v, w])); return o; } return v0; };
  const y0 = list[0][0].yaw; for (const [P] of list) { while (P.yaw - y0 > Math.PI) P.yaw -= TAU; while (P.yaw - y0 < -Math.PI) P.yaw += TAU; }
  return mixv(list); };
const keyPts = (P) => { const c = Math.cos(P.yaw), s = Math.sin(P.yaw); const w = (p) => [P.pos[0] + c * p[0] + s * p[2], P.pos[1] + p[1], P.pos[2] - s * p[0] + c * p[2]];
  return [P.pos, w(P.hands.L.p), w(P.hands.R.p), w(P.feet.L.p), w(P.feet.R.p), [0, P.hips.y, 0]]; };
export const POPS = [], TELEPORTS = [];
// v19b: a pop is a C0 jump: it shows as TWO consecutive second-difference spikes of opposite sign. A single spike is a velocity
// kink (a foot landing, the bob turning at a contact) and is left alone (v19: every skip contact was flagged, and the 0.3 s pop
// blur smeared the whole skip: the high knee never showed; FAILURE_MODES 190)
{ const dt = 1 / 240; let a = keyPts(rawPose(0)), b = keyPts(rawPose(dt)); let prevDD = null;
  for (let t = dt; t < T.end + 2; t += dt) { const c = keyPts(rawPose(t + dt)); let acc = 0, jump = 0; const dd = [];
    for (let i = 0; i < c.length; i++) { const v = [c[i][0] - 2 * b[i][0] + a[i][0], c[i][1] - 2 * b[i][1] + a[i][1], c[i][2] - 2 * b[i][2] + a[i][2]]; dd.push(v); const d2 = Math.hypot(...v) / (dt * dt);
      const q = prevDD && prevDD[i]; const opp = q && (q[0] * v[0] + q[1] * v[1] + q[2] * v[2]) < 0 && Math.hypot(...q) / (dt * dt) > 250; if (opp) acc = Math.max(acc, d2); }
    prevDD = dd;
    jump = Math.hypot(c[0][0] - b[0][0], c[0][1] - b[0][1], c[0][2] - b[0][2]);
    if (jump > 0.3) { let lo = t, hi = t + dt; const p0 = b[0]; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2, q = rawPose(m).pos; if (Math.hypot(q[0] - p0[0], q[1] - p0[1], q[2] - p0[2]) > jump / 2) hi = m; else lo = m; } TELEPORTS.push((lo + hi) / 2); } /* v18b: the exact segment boundary (a time rounded to the 240 Hz grid let the average mix both sides for 2 ms after a cut) */ else if (acc > 250) { const tp = +t.toFixed(4); /* > 4 mm in one 1/240 s step: a C0 pop, not a gait kink */ if (!POPS.length || tp - POPS[POPS.length - 1] > 0.05) POPS.push(tp); }
    a = b; b = c; } }
// a Gaussian-weighted average of the raw pose round t (never across a teleport); dense sampling so the average itself is smooth
function smoothAt(t, sig, n) { const P0 = rawPose(t); const list = [[P0, 1]]; let wsum = 1; const h = (2.6 * sig) / n;
  for (let k = -n; k <= n; k++) { if (k === 0) continue; const tk = t + k * h; if (TELEPORTS.some((x) => (x - t) * (x - tk) < 0)) continue; const w = Math.exp(-0.5 * ((k * h) / sig) ** 2); list.push([rawPose(tk), w]); wsum += w; }
  for (const e of list) e[1] /= wsum; return avgPose(list); }
export function girlPose(t) {
  let dmin = 1e9; for (const p of POPS) { const d = Math.abs(t - p); if (d < dmin) dmin = d; }
  const Pg = smoothAt(t, 0.022, 5); // everywhere: takes the corners off gait kinks (foot plants move < 1 mm)
  if (dmin > 0.24) return Pg;
  const Pm = smoothAt(t, 0.065, 20); const b = 1 - ss(0.12, 0.24, dmin); // round a pop: a 0.3 s blend
  return b >= 0.999 ? Pm : avgPose([[Pg, 1 - b], [Pm, b]]);
}
