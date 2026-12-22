// SIYAYA DIGITAL — choreography. Everything that moves is a pure function of film time t (FAILURE_MODES 89): Siya's body,
// face, gloves and boots, the laptop's lid, power button and screen, the seven app icons, the four platform panels, the
// floatplane and the firework. Beats come from beats.js (E(shot, beats) = film time of a beat inside a shot).
import * as THREE from 'three';
import { BT, E } from './beats.js';
import { SIYA_SEAT, SIYA_YAW, SIYA, DESK, LAPTOP, HINGE, CHAIR } from './layout.js';
import { FACE0, GLOVE, bodyMatrix } from './siya.js';
import { springLag } from '../../engine/characters/rig.js';
import { clamp, lerp, smoothstep as ss, track, ease } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
export const bump = (t, a, b, e = 0.15) => ss(a, a + e, t) * (1 - ss(b - e, b, t));
const pulse = (t, t0, a = 0.06, d = 0.25) => (t < t0 ? 0 : t < t0 + a ? ss(t0, t0 + a, t) : Math.exp(-(t - t0 - a) / d));
const TOP = DESK.top + LAPTOP.base; // the laptop deck
export const INSIDE_T0 = E('tunnel', 0); // film time Siya arrives inside the website (a teleport: always on a cut)
export const TELEPORTS = [INSIDE_T0];

// ---------------------------------------------------------------- the laptop
export const lidOpen = track([[0, 0], [14.3, 0], [15.25, 1, 'inOutCubic']]);
export const T_POWER = 16.56; // the fingertip lands on the button (the score's riser has begun; the dots fill the swell; the hit blooms)
export const powerPress = (t) => bump(t, T_POWER - 0.02, T_POWER + 0.22, 0.06);
const SCROLL_KEYS = []; // filled by initChoreo from the website's anchors
let scrollF = () => 0;
export function screenAt(t) {
  const on = ss(T_POWER + 0.02, T_POWER + 0.3, t);
  const boot = clamp((t - (T_POWER + 0.08)) / (BT(35) - (T_POWER + 0.08))) * 0.85 + 0.15 * ss(BT(35) - 0.02, BT(35) + 0.08, t);
  const desktop = ss(BT(36) - 0.02, BT(36) + 0.12, t);
  const win = ss(BT(40) + 0.02, BT(40) + 0.55, t);
  const game = ss(E('click', 1.05), E('click', 2.05), t);
  const swirl = ss(E('pull', 0), E('sucked', 1.7), t) ** 1.4;
  const flash = pulse(t, BT(35), 0.03, 0.22) * 1.2;
  return { on, boot: t < BT(36) + 0.15 ? boot : 0, desktop, win, scroll: scrollF(t), game, swirl, bright: 1 + flash + 1.6 * swirl, time: t };
}

// ---------------------------------------------------------------- the body (seated phase), in film time
// chair yaw (rad, + turns him toward his left / world -x), lean (+ forward), roll (+ toward his right), hop (m), squash
const chairBase = track([[0, 0.3], [E('turn', 1.2), 0.3], [E('turn', 2.25), -0.06, 'outCubic'], [E('turn', 2.85), 0.0, 'inOutSine']]);
const leanK = track([[0, -0.13], [6.2, -0.13], [6.6, -0.17], [7.4, -0.12], [E('turn', 1.2), -0.12], [E('turn', 2.4), 0.1, 'inOutCubic'], [E('turn', 4.3), 0.16], [E('turn', 6.6), 0.08],
  [BT(33), 0.15], [BT(35), 0.22], [BT(36), 0.02, 'outBack'], [BT(37), 0.08], [E('pop', 0.05), 0.08], [E('pop', 0.35), -0.16, 'outCubic'], [E('pop', 2), -0.06], [E('pop2', 3), -0.12], [E('pop2', 3.6), -0.24, 'outBack'],
  [E('aura', 1), -0.1], [E('glass', 1), -0.12], [E('glass', 3), -0.28], [E('wide', 0.5), -0.05], [E('wide', 2), 0.1], [E('click', 2), 0.16], [E('takeoff', 0), 0.12], [E('takeoff', 0.6), 0.12], [E('takeoff', 1.8), -0.1, 'outCubic'], /* leans back as soon as the plane appears (his head clears the takeoff frame) */
  [E('burst', 1.0), -0.12], [E('burst', 1.3), -0.32, 'outCubic'], /* he leans back as the plane grows out at him */ [E('burst', 3), -0.18], [E('chase', 0), -0.15], [BT(120), -0.2], [BT(120.5), -0.36, 'outBack'], [E('glitter', 0), -0.3],
  [E('glitter', 3.5), -0.15], [E('pull', 0.6), 0.05], [E('pull', 1.6), 0.2], [E('sucked', 0.6), 0.32]]);
const rollK = track([[0, 0.03], [5.5, 0.03], [6.4, 0.09], [9.5, 0.06], [E('turn', 1), 0.0], [BT(36), 0], [E('aura', 0), 0], [E('aura', 2), 0.08], [E('aura', 4), -0.06], [E('aura', 7), 0.04], [E('glass', 0), 0]]);
// the flight: the stool swivels so he keeps the plane in view (filled by initChoreo from the plane's path)
let followYaw = () => 0;
const followK = (t) => ss(E('burst', 1.6), E('burst', 3.0), t) * (1 - ss(E('pull', 0.05), E('pull', 1.1), t)); /* holds through the quiet bar; the vortex yanks him round */
export const chairYaw = (t) => chairBase(t) + followK(t) * followYaw(t);
// a little hop on the seat (squash on the beat while the music plays)
function beatBounce(t, a = 0.025) { // squash dips on every beat between the drop and the breakdown, and in the peak
  const on = bump(t, BT(36) - 0.1, BT(64), 0.2) + bump(t, BT(84), BT(124), 0.2) * 0.8;
  if (on < 0.01) return 0; const n = Math.floor((t - BT(0)) / (BT(1) - BT(0))); const ph = t - BT(n); return on * a * Math.exp(-ph / 0.11) * (ph >= 0 ? 1 : 0);
}
const hopK = (t) => 0.035 * pulse(t, E('turn', 2.2), 0.12, 0.12) + 0.05 * pulse(t, BT(36), 0.1, 0.14) + 0.04 * pulse(t, E('pop2', 3.1), 0.12, 0.18) + 0.045 * pulse(t, E('burst', 1.0), 0.08, 0.2)
  + 0.03 * (Math.max(0, Math.sin((t - E('cheer', 0)) * Math.PI * 2 / (BT(1) - BT(0)))) * bump(t, E('cheer', 0), E('cheer', 4), 0.2));
const squashK = (t) => 1 + 0.006 * Math.sin(t * Math.PI * 2 / 4.2) - beatBounce(t) - 0.06 * pulse(t, E('turn', 2.12), 0.06, 0.1) + 0.04 * pulse(t, E('turn', 2.3), 0.08, 0.14)
  - 0.08 * pulse(t, BT(36) - 0.04, 0.05, 0.1) + 0.05 * pulse(t, BT(36) + 0.12, 0.08, 0.16) - 0.03 * pulse(t, 6.45, 0.4, 0.8) /* the sigh */;

// the suck-in (bar 32): grips the desk, stretches toward the screen, is pulled in and gone
export const T_LETGO = E('sucked', 0.45), T_GONE = E('sucked', 1.75);
let screenCenter = () => V(0, 0.53, -1.06), screenNormal = () => V(0, 0.27, 0.96).normalize();
function suckAt(t) { // 0 seated .. 1 inside the screen
  return clamp((t - T_LETGO) / (T_GONE - T_LETGO)); }

// ---------------------------------------------------------------- inside the website (bars 33-41)
// inside.js: the path's u runs linearly over film time INSIDE_T0 .. BT(164); he slows and stands on the platform at u = ULAND
let inside = null; // { path: { pos(u), frame(u) }, landing: { pos (his centre), normal, facing, floor }, constants }
const IN_T1 = BT(164);
export const T_IN0 = INSIDE_T0;
export let T_IN1 = IN_T1 - 0.03 * (IN_T1 - INSIDE_T0); // the landing (set from inside.constants.ULAND by initChoreo)
const tumbleK = (t) => 1 - ss(E('tunnel', 5.6), E('tunnel', 7.4), t);
const _Mb = new THREE.Matrix4();
function insideBody(t) {
  const uL = inside.constants ? inside.constants.ULAND : 0.97; const u = Math.min(clamp((t - T_IN0) / (IN_T1 - T_IN0)), uL);
  const P = inside.path.pos(u), F = inside.path.frame(u); const fwd = F.tangent.clone().normalize(), up0 = F.up.clone().normalize();
  const tb = tumbleK(t); const spin = (t - T_IN0) * 4.2 * tb;
  // flying: leaning into the flight, arms out; tumbling in the tunnel; his centre rides the path (body origin = centre - 0.25 up)
  const qFly = Q().setFromRotationMatrix(_Mb.makeBasis(V().crossVectors(up0, fwd).normalize(), up0, fwd));
  const lean = Q().setFromAxisAngle(V(1, 0, 0), 0.5 + 0.12 * Math.sin(t * 2.1));
  const tumble = Q().setFromEuler(new THREE.Euler(spin * 0.9, spin * 0.35, spin * 1.3));
  const q = qFly.clone().multiply(lean).multiply(tumble);
  const pos = P.clone().addScaledVector(up0, -0.25);
  // landing: upright on the platform, then a hop-turn to face the title camera (+z)
  const L = inside.landing; const land = ss(T_IN1 - 0.5, T_IN1, t);
  if (land > 0 && L) { const stand = L.floor.clone().add(V(0, 0.30, 0)); pos.lerp(stand, land);
    const yawIn = Math.atan2(L.facing.x, L.facing.z), turn = ease.inOutCubic(clamp((t - (T_IN1 + 0.12)) / 0.55)); const yaw = yawIn + (Math.PI - 0.15) * turn; /* turns round to the camera */
    q.slerp(Q().setFromAxisAngle(V(0, 1, 0), yaw), land); pos.y += 0.09 * Math.sin(Math.PI * clamp((t - (T_IN1 + 0.12)) / 0.55)); }
  const TH = E('title', 2.45); const jk = clamp((t - TH) / 0.42); if (land > 0 && jk > 0 && jk < 1) pos.y += 0.15 * Math.sin(Math.PI * jk); /* a jump on the last hit */
  const squash = 1 - 0.13 * pulse(t, T_IN1, 0.05, 0.12) + 0.06 * pulse(t, T_IN1 + 0.14, 0.08, 0.18) - 0.06 * pulse(t, T_IN1 + 0.67, 0.05, 0.12) - 0.07 * pulse(t, TH - 0.06, 0.05, 0.08) + 0.05 * pulse(t, TH + 0.1, 0.06, 0.16) - 0.08 * pulse(t, TH + 0.42, 0.04, 0.14);
  return { pos, quat: q, squash, scale: 1, flying: 1 - land, tumble: tb };
}

// ---------------------------------------------------------------- body
const _qy = Q(), _qx = Q(), _qz = Q();
export function bodyAt(t) {
  if (t >= INSIDE_T0 && inside) return insideBody(t);
  const yaw = SIYA_YAW + chairYaw(t); _qy.setFromAxisAngle(V(0, 1, 0), yaw); _qx.setFromAxisAngle(V(1, 0, 0), leanK(t)); _qz.setFromAxisAngle(V(0, 0, 1), rollK(t));
  const quat = _qy.clone().multiply(_qx).multiply(_qz);
  const pos = SIYA_SEAT.clone(); pos.y += hopK(t);
  let squash = squashK(t), scale = 1, stretch = null;
  // pulled toward the screen (64.1-65.1: he holds on, the stretch grows), let go, zip into the screen
  const pull = ss(E('pull', 0.3), T_LETGO, t); const s = suckAt(t);
  if (pull > 0 || s > 0) {
    const c = screenCenter(), n = screenNormal(); const head = pos.clone().add(V(0, 0.25, 0)); const dir = c.clone().sub(head).normalize();
    const k = 1 + 0.18 * pull + 1.6 * Math.sin(Math.PI * Math.min(1, s * 1.15)) * (s < 0.87 ? 1 : 0);
    stretch = { dir, k, center: head };
    if (s > 0) { const e = ease.inCubic(s); const tgt = c.clone().addScaledVector(n, -0.06); pos.lerp(tgt.clone().add(V(0, -0.25 * (1 - e), 0)), e); scale = lerp(1, 0.06, ease.inQuad(s)); }
  }
  return { pos, quat, squash, scale, stretch, flying: 0, tumble: 0 };
}
export function bodyMatrixAt(t) { const b = bodyAt(t); return bodyMatrix(b, new THREE.Matrix4()); }

// ---------------------------------------------------------------- face
const blinks = [2.6, 5.35, 8.95, 11.6, 13.95, 19.45, 23.1, 25.9, 33.3, 35.8, 38.9, 43.2, 47.2, 53.0, 57.3, 63.1];
const blinkK = (t) => { let b = 0; for (const s of blinks) { const x = (t - s) / 0.17; if (x > -0.05 && x < 1.05) b = Math.max(b, Math.sin(Math.PI * clamp(x))); } return b; };
const F = {
  lookX: track([[0, 0.28], [8.3, 0.28], [9.8, -0.05], [E('turn', 0.6), 0.0], [E('turn', 0.8), -0.05], [E('turn', 7.0), 0], [E('aura', 0.5), 0.0], [E('aura', 2), 0.75], [E('aura', 4.2), -0.75], [E('aura', 6), 0.4], [E('aura', 8), 0], [E('glass', 2), -0.3], [E('glass', 5), 0.35], [E('glass', 8), 0]]),
  lookY: track([[0, 0.62], [8.3, 0.62], [9.9, 0.08], [10.9, 0.08], [11.3, -0.5], [E('turn', 0.6), -0.5], [E('turn', 0.8), -0.62] /* his eyes drop to the sleep light before he turns */, [E('turn', 7), -0.4], [BT(36), -0.2], [E('pop', 0), -0.2], [E('pop', 0.5), 0.3], [E('pop2', 3.5), 0.55], [E('aura', 1), 0.35],
    [E('glass', 1), 0.45], [E('glass', 3), 0.85], [E('wide', 1), -0.3], [E('fun', 0), -0.35], [E('takeoff', 0), -0.3], [E('burst', 1), 0.15], [BT(120), 0.8], [E('boom', 1), 0.95], [E('glitter', 0), 0.7], [E('glitter', 3), 0.1], [E('pull', 0), -0.2]]),
  happy: track([[0, 0], [BT(36) + 0.12, 0], [BT(36) + 0.3, 1], [BT(37) + 0.35, 1], [BT(38), 0], [E('pop', 1.5), 0], [E('pop', 2), 1], [E('pop', 3.6), 1], [E('pop2', 0), 0], [E('pop2', 3), 0], [E('pop2', 3.4), 1], [E('pop2', 4), 1], [E('aura', 0), 0],
    [E('cheer', 0), 0], [E('cheer', 0.4), 1], [E('cheer', 3.6), 1], [E('cheer', 4), 0], [E('glitter', 1.5), 0], [E('glitter', 2), 0.9], [E('glitter', 3.4), 0.9], [E('glitter', 4), 0]]),
  wide: track([[0, 0], [E('turn', 7), 0], [E('turn', 7.6), 0.35], [BT(35), 0.7], [BT(36) + 0.1, 1], [BT(36) + 0.3, 0.2], [E('pop', 0.05), 0.2], [E('pop', 0.2), 1], [E('pop', 1.5), 0.6], [E('pop2', 3.4), 1], [E('aura', 1), 0.5], [E('glass', 2), 0.9], [E('glass', 6), 0.5],
    [E('wide', 2), 0.2], [E('takeoff', 0), 0.6], [E('burst', 1), 1], [E('topdown', 0), 0.9], [E('cheer', 0), 0.5], [E('roll', 0), 0.8], [BT(120), 1], [E('glitter', 1), 0.4], [E('pull', 0), 0.7], [E('pull', 1.5), 1]]),
  sad: track([[0, 0.55], [6.3, 0.55], [6.6, 0.7], [9.4, 0.55], [E('turn', 0.6), 0.3], [E('turn', 1.5), 0], [100, 0]]),
  open: track([[0, 0.0], [E('turn', 3), 0.0], [E('turn', 7.5), 0.25], [BT(35), 0.35], [BT(36), 0.95], [BT(37), 0.75], [E('enter', 0), 0.55], [E('pop', 0.15), 0.9], [E('aura', 0), 0.6], [E('glass', 2), 0.85], [E('wide', 2), 0.5],
    [E('takeoff', 0), 0.3], [E('burst', 1), 0.95], [E('chase', 0), 0.85], [E('cheer', 0), 1], [E('roll', 0), 0.8], [BT(120), 1], [E('glitter', 1), 0.55], [E('pull', 0), 0.5], [E('pull', 1.2), 0.9]]),
  smile: track([[0, -0.25], [6.4, -0.35], [9.5, -0.2], [E('turn', 1.5), 0.1], [E('turn', 7), 0.4], [BT(36), 1], [E('pop', 0.15), 0.5], [E('pop', 1.5), 1], [E('pull', 0), 0.4], [E('pull', 1), -0.1]]),
  oh: track([[0, 0], [E('turn', 6.6), 0], [E('turn', 7.4), 0.6], [BT(35), 0.8], [BT(36), 0], [E('pop', 0.05), 0], [E('pop', 0.2), 1], [E('pop', 1.2), 0], [E('takeoff', 1), 0], [E('takeoff', 2), 1], [E('burst', 1.6), 0], [E('pull', 1), 0], [E('pull', 1.5), 1]]),
  sparkle: track([[0, 0], [BT(37), 0], [BT(37.5), 0.9], [BT(39), 0], [E('aura', 0), 0.6], [E('aura', 7), 0.8], [E('glass', 8), 0.3], [E('topdown', 0), 0.6], [E('roll', 4), 0.4], [BT(120), 1], [E('glitter', 4), 1], [E('pull', 0), 0]]),
  glow: track([[0, 0.75], [T_POWER, 0.75], [BT(36), 1.0]]),
};
let planeLocal = null; // set by initChoreo: (t) -> plane position for the eye line during the flight
export function faceAt(t, body) {
  const f = {}; for (const k of Object.keys(FACE0)) f[k] = F[k] ? F[k](t) : FACE0[k];
  f.blink = blinkK(t) * (f.happy > 0.5 ? 0 : 1);
  f.tongue = 1; f.width = 1 + 0.15 * f.happy;
  // inside: joy all the way (tumbling: wow, then flying: happy; landing: big smile)
  if (t >= INSIDE_T0) { const tb = tumbleK(t); Object.assign(f, { lookX: 0, lookY: 0.1, happy: tb > 0.5 ? 0 : (bump(t, E('apps', 3), E('apps', 6.5), 0.3) + bump(t, E('ring', 6.8), E('title', 6), 0.25)), wide: tb > 0.5 ? 1 : 0.4, oh: tb > 0.5 ? 1 : 0, open: 0.95, smile: 1, sparkle: 0.7, sad: 0 }); }
  // flight: his eyes follow the plane (the stool turns him; the pupils do the rest)
  if (planeLocal && t > E('burst', 1.0) && t < E('glitter', 0)) { const p = planeLocal(t); const M = bodyMatrix(body, new THREE.Matrix4()); const loc = p.clone().applyMatrix4(M.clone().invert()).sub(V(0, 0.27, 0)); const k = ss(E('burst', 1.0), E('burst', 1.6), t);
    f.lookX = lerp(f.lookX, clamp(loc.x / Math.max(0.2, loc.z) * 0.9, -1, 1), k); f.lookY = lerp(f.lookY, clamp(loc.y / Math.max(0.25, Math.hypot(loc.x, loc.z)) * 0.8, -0.6, 1), k); }
  return f;
}

// ---------------------------------------------------------------- hands
// a hand key: { t, f: 'w' world | 'b' body, p, aim, back, g, tip? (place the wrist so this glove-local point lands on p) }
// world points for the props
export const LIDEDGE = (side, k) => { const a = k * LAPTOP.openAngle; const x = side * 0.105; return HINGE.clone().add(V(x, LAPTOP.lidT + Math.sin(a) * LAPTOP.d, Math.cos(a) * LAPTOP.d)); };
const PAD = V(LAPTOP.trackpad.x, TOP + 0.003, LAPTOP.trackpad.z), POWER = V(LAPTOP.power.x, TOP + 0.004, LAPTOP.power.z);
const TIP_INDEX_R = V(-0.031, 0.183, -0.004), TIP_TWO_R = V(-0.0155, 0.186, -0.006); // glove-local fingertip points (right glove; x mirrored for the left)
const GL = 1.12; // glove scale (siya.js)
export function hq(aim, back) { const y = aim.clone().normalize(); const z = back.clone().addScaledVector(y, -back.dot(y)).normalize(); const x = V().crossVectors(y, z); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); }
const swipePhase = (t, beats) => { let off = 0, lift = 0; for (const b of beats) { const x = (t - BT(b)) / 0.26; if (x >= -0.2 && x <= 1.6) { if (x < 1) off = Math.max(off, ease.inOutSine(clamp(x))); else off = Math.max(off, 1 - ease.inOutSine(clamp((x - 1) / 0.6))); if (x > 0.95) lift = Math.max(lift, Math.sin(Math.PI * clamp((x - 0.95) / 0.65))); } } return { off, lift }; };
export const SWIPES = [49, 50, 51, 52, 53, 54, 55, 82, 83, 84, 85, 86, 87]; // beats with a two-finger swipe up (scrolls the page)
export const TAPS = [40, 89]; // clicks: open the browser; Play Alpenglow
let iconPos = null; // (i, t) -> world position (set by initChoreo) for the touch
function handTarget(side, key, t, body, M) { // -> { p, q, g }
  const s = side === 'L' ? 1 : -1; // body-local x sign
  if (typeof key.fn === 'function') return key.fn(t, body, M, s);
  let p, q;
  if (key.f === 'b') { const R = Q().setFromRotationMatrix(new THREE.Matrix4().extractRotation(M)); p = V(s * key.p[0], key.p[1], key.p[2]).applyMatrix4(M); q = R.multiply(hq(V(s * key.aim[0], key.aim[1], key.aim[2]), V(s * key.back[0], key.back[1], key.back[2]))); }
  else { p = V(...key.p); q = hq(V(...key.aim), V(...key.back)); }
  return { p, q, g: GLOVE[key.g] || key.g || GLOVE.relax };
}
// world rest spots and dynamic targets
const DESKREST = { L: { f: 'w', p: [-0.205, DESK.top + 0.03, -0.875], aim: [0.3, -0.25, -1], back: [0, 1, 0.15], g: 'relax' }, R: { f: 'w', p: [0.205, DESK.top + 0.03, -0.875], aim: [-0.3, -0.25, -1], back: [0, 1, 0.15], g: 'relax' } };
const LID = (side) => ({ fn: (t) => { const k = lidOpen(t); const e = LIDEDGE(side === 'L' ? -1 : 1, k); const a = k * LAPTOP.openAngle; const aim = V(0, -Math.cos(a) * 0.8 - 0.2, Math.sin(a) * 0.9 - 0.6).normalize(); /* fingers over the edge */
  const q = hq(aim, V(0, 0.6, 0.8)); const tip = TIP_TWO_R.clone(); if (side === 'L') tip.x *= -1; const p = e.clone().sub(tip.multiplyScalar(GL * 0.85).applyQuaternion(q)).add(V(0, 0.012, 0.012)); return { p, q, g: GLOVE.grip }; } });
const PADK = (side, beatsList = SWIPES) => ({ fn: (t) => { const sw = swipePhase(t, beatsList); const tap = TAPS.reduce((a, b) => Math.max(a, bump(t, BT(b) - 0.06, BT(b) + 0.1, 0.05)), 0);
  const q = hq(V(-0.12, -0.42, -1), V(0, 1, 0.35)); const tip = TIP_TWO_R.clone().multiplyScalar(GL).applyQuaternion(q);
  const target = PAD.clone().add(V(-0.015, -0.0042 + 0.012 * sw.lift - 0.0065 * tap, -0.0032 - 0.030 * sw.off)); /* measured on the mesh (v21): the real fingertips sit 15 mm right and 18 mm nearer him than TIP_TWO_R says; the stroke now runs over the pad's middle */ return { p: target.sub(tip), q, g: GLOVE.swipe }; } });
const POWERK = (press) => ({ fn: (t) => { const q = hq(V(-0.05, -0.55, -1), V(0, 1, 0.25)); const tip = TIP_INDEX_R.clone().multiplyScalar(GL).applyQuaternion(q);
  const target = POWER.clone().add(V(0.0083, 0.022 * (1 - press) + 0.001 - 0.0015 * powerPress(t) - 0.0114, -0.0231)); /* measured on the mesh (v21): the real index tip sat 23 mm nearer him and 17 mm higher than TIP_INDEX_R says */ return { p: target.sub(tip), q, g: GLOVE.point }; } });
const B = (p, aim, back, g) => ({ f: 'b', p, aim, back, g });
const WONDER = B([0.43, 0.24, 0.1], [0.42, 0.85, 0.22], [0, 0.2, -1], 'open') /* out to the sides: a 3/4 camera still sees his face */, CHEER = B([0.43, 0.68, 0.05], [0.3, 1, 0.05], [0, 0, -1], 'open'), CHEERF = B([0.42, 0.7, 0.05], [0.25, 1, 0.1], [0, 0.1, -1], 'fist');
const LAP = B([0.3, 0.035, 0.12], [0.05, -0.9, 0.45], [1, 0, 0], 'relax'), SEATGRIP = B([0.27, 0.02, 0.02], [0.2, -1, 0.1], [1, 0, 0], 'grip');
const FLINCH = B([0.41, 0.17, 0.02], [0.5, 0.85, 0.1], [0, 0.3, -1], 'open') /* palms out beside his head, not over his face */, AWE = B([0.4, 0.5, 0.18], [0.45, 0.9, 0.3], [0, -0.5, -1], 'open');
const CATCH = { L: LAP, R: B([0.25, 0.12, 0.34], [-0.3, 0.22, 1], [0, -1, 0], 'cup') };
const DESKGRIP = { L: { f: 'w', p: [-0.27, DESK.top + 0.02, -0.785], aim: [0.1, -0.8, -0.6], back: [0, 0.5, 0.9], g: 'grip' }, R: { f: 'w', p: [0.27, DESK.top + 0.02, -0.785], aim: [-0.1, -0.8, -0.6], back: [0, 0.5, 0.9], g: 'grip' } };
const REACH = (side) => ({ fn: (t, body) => { const c = screenCenter(); const n = screenNormal(); const p = c.clone().addScaledVector(n, 0.16).add(V(side === 'L' ? -0.12 : 0.12, 0.05, 0)); const q = hq(n.clone().negate(), V(0, 1, 0)); return { p, q, g: GLOVE.open }; } });
const TOUCH = (i) => ({ fn: (t, body, M, s) => { const p = iconPos ? iconPos(i, t).clone().add(V(-0.03 * s, -0.12, 0.08)) : V(0, 1, 0); const aim = (iconPos ? iconPos(i, t) : V(0, 1.2, 0)).clone().sub(p).normalize(); return { p, q: hq(aim, V(0, 0, 1)), g: GLOVE.point }; } });
const FLY = B([0.5, 0.25, -0.05], [1, 0.12, -0.1], [0, 1, -0.2], 'flat'), TUMBLE = B([0.42, 0.5, 0.1], [0.5, 1, 0.3], [0, 0.2, -1], 'open'), WAVE = B([0.44, 0.66, 0.08], [0.25, 1, 0.1], [0, 0, -1], 'open');
// key lists per hand: [t, key]; between keys the hand eases (world positions computed at t from both keys)
const HANDS = {
  L: [[0, DESKREST.L], [E('turn', 3.0), DESKREST.L], [E('turn', 4.4), LID('L')], [14.95, LID('L')], [15.35, DESKREST.L], [E('pop', 0.0), DESKREST.L], [E('pop', 0.3), FLINCH], [E('pop', 1.2), WONDER], [E('pop2', 2.8), WONDER], [E('pop2', 3.2), CHEER], [E('pop2', 4), CHEER],
    [E('aura', 1), LAP], [E('aura', 4.4), LAP], [E('aura', 5.2), TOUCH(3)], [E('aura', 5.9), TOUCH(3)], [E('aura', 6.8), LAP], [E('wide', 3.2), LAP], [E('wide', 3.9), DESKREST.L], [E('takeoff', 0), DESKREST.L],
    [E('takeoff', 0.7), LAP], [E('takeoff', 2.3), LAP], [E('takeoff', 3.0), WONDER], [E('burst', 0.85), WONDER], [E('burst', 1.2), SEATGRIP], [E('burst', 2.6), SEATGRIP], [E('cheer', 0), SEATGRIP], [E('cheer', 0.5), CHEER], [E('cheer', 3.5), CHEER], [E('roll', 0.5), SEATGRIP], [BT(120), SEATGRIP], [BT(120.6), AWE], [E('glitter', 1), AWE], [E('glitter', 2.5), LAP],
    [E('pull', 0.1), LAP], [E('pull', 0.7), DESKGRIP.L], [T_LETGO, DESKGRIP.L], [T_LETGO + 0.18, REACH('L')], [T_GONE, REACH('L')],
    [INSIDE_T0, TUMBLE], [E('tunnel', 6), TUMBLE], [E('tunnel', 7.6), FLY], [E('ring', 5.5), FLY], [E('ring', 6.8), WONDER], [E('ring', 7.6), LAP], [E('title', 1.0), LAP], [E('title', 1.6), WAVE]],
  R: [[0, DESKREST.R], [E('turn', 3.0), DESKREST.R], [E('turn', 4.4), LID('R')], [14.95, LID('R')], [15.35, DESKREST.R], [T_POWER - 0.42, DESKREST.R], [T_POWER - 0.17, POWERK(0)], [T_POWER - 0.03, POWERK(1)], [T_POWER + 0.2, POWERK(1)], [T_POWER + 0.33, POWERK(0)], [T_POWER + 0.56, DESKREST.R], /* the fingertip lands on the key (FAILURE_MODES 87) */
    [BT(38.5), DESKREST.R], [BT(39.4), PADK('R')], [E('pop', 0.0), PADK('R')], [E('pop', 0.3), FLINCH], [E('pop', 1.2), WONDER], [E('pop2', 2.8), WONDER], [E('pop2', 3.2), CHEER], [E('pop2', 4), CHEER], [E('aura', 1), LAP], [E('glass', 2.5), LAP],
    [E('glass', 3.2), B([0.3, 0.6, 0.3], [0.2, 1, 0.6], [0, 0.4, -1], 'point')], [E('glass', 5.5), B([0.3, 0.6, 0.3], [0.2, 1, 0.6], [0, 0.4, -1], 'point')], [E('glass', 6.5), LAP], [E('wide', 0.6), LAP], [E('wide', 1.6), PADK('R')], [E('click', 3), PADK('R')], [E('click', 3.8), DESKREST.R],
    [E('takeoff', 0), DESKREST.R], [E('takeoff', 0.7), LAP], [E('burst', 0.85), LAP], [E('burst', 1.2), SEATGRIP], /* the near hand stays low: the takeoff camera is on his right */ [E('burst', 2.6), B([0.32, 0.4, 0.3], [0.1, 0.6, 1], [0, 1, -0.2], 'point')], [E('loop', 3.5), B([0.32, 0.45, 0.3], [0.1, 0.7, 1], [0, 1, -0.2], 'point')],
    [E('cheer', 0), CHEERF], [E('cheer', 3.5), CHEERF], [E('roll', 0.5), SEATGRIP], [BT(120), SEATGRIP], [BT(120.6), AWE], [E('glitter', 0.6), AWE], [E('glitter', 1.5), CATCH.R], [E('glitter', 3.6), CATCH.R],
    [E('pull', 0.1), CATCH.R], [E('pull', 0.7), DESKGRIP.R], [T_LETGO, DESKGRIP.R], [T_LETGO + 0.18, REACH('R')], [T_GONE, REACH('R')],
    [INSIDE_T0, TUMBLE], [E('tunnel', 6), TUMBLE], [E('tunnel', 7.6), FLY], [E('ring', 5.5), FLY], [E('ring', 6.8), WONDER], [E('ring', 7.6), CHEER], [E('title', 1.0), CHEER], [E('title', 4), CHEER]],
};
const _qa = Q();
function mixGlove(a, b, w) { return { c: a.c.map((x, i) => lerp(x, b.c[i], w)), t: lerp(a.t, b.t, w), s: lerp(a.s, b.s, w) }; }
export function handsAt(t, body, M) {
  const out = {};
  for (const side of ['L', 'R']) {
    const K = HANDS[side]; let i = 0; while (i < K.length - 2 && t >= K[i + 1][0]) i++;
    const [t0, k0] = K[i], [t1, k1] = K[i + 1]; const w = t <= t0 ? 0 : t >= t1 ? 1 : ease.inOutSine((t - t0) / Math.max(1e-4, t1 - t0));
    const A = handTarget(side, k0, t, body, M), Bt = handTarget(side, k1, t, body, M);
    const p = A.p.clone().lerp(Bt.p, w); const q = A.q.clone().slerp(Bt.q, w);
    // a little life: beat pumps while cheering, a wave
    if (k1 === CHEER || k1 === CHEERF || k0 === CHEER) p.y += 0.025 * Math.max(0, Math.sin((t - BT(0)) * Math.PI * 2 / (BT(1) - BT(0)))) * w;
    if (k0 === WAVE && k1 === WAVE) { const R = Q().setFromRotationMatrix(new THREE.Matrix4().extractRotation(M)); q.multiply(_qa.setFromAxisAngle(V(0, 0, 1), 0.35 * Math.sin(t * 9))); void R; }
    out[side] = { p, q, g: mixGlove(A.g, Bt.g, w) };
  }
  return out;
}

// ---------------------------------------------------------------- feet
const swingAmp = track([[0, 0.12], [E('turn', 2), 0.12], [BT(36), 0.35], [E('aura', 0), 0.18], [E('fun', 0), 0.3], [E('cheer', 0), 0.7], [E('cheer', 4), 0.3], [E('glitter', 0), 0.12], [E('pull', 0.5), 0.0]]);
export function feetAt(t, body, M) {
  const out = {}; const flying = body.flying || 0;
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1; const ph = side === 'L' ? 0 : Math.PI;
    const beatSwing = t > BT(36) ? Math.sin((t - BT(0)) * Math.PI / (BT(1) - BT(0)) + ph) : Math.sin(t * 2.1 + ph);
    const a = swingAmp(t) * beatSwing; // radians about the leg root's x axis (+ toes forward/up)
    let local;
    if (t >= INSIDE_T0) {
      if (flying > 0.02) { const k = flying; local = V(s * 0.1, -0.12 - 0.02 * Math.sin(t * 5 + ph), lerp(0.02, -0.11, k)); const st = V(s * 0.098, -0.15, 0.02); local.lerp(st, 1 - k); }
      else local = V(s * 0.098, -0.135, 0.0);
    } else local = V(s * 0.098, -0.128 * Math.cos(a) + 0.01, 0.05 + 0.13 * Math.sin(a));
    const p = local.applyMatrix4(M); const R = Q().setFromRotationMatrix(new THREE.Matrix4().extractRotation(M));
    const pitch = t >= INSIDE_T0 ? (flying > 0.02 ? -1.1 * flying : 0) : -0.25 + a * 0.8; /* dangling boots droop at the toe */
    const q = R.multiply(Q().setFromAxisAngle(V(1, 0, 0), -pitch)).multiply(Q().setFromAxisAngle(V(0, 1, 0), s * 0.12));
    out[side] = { p, q };
  }
  return out;
}

// ---------------------------------------------------------------- the antenna: spring follow-through of the head's motion
const TIPL = V(SIYA.antenna.root[0] + 0.11, SIYA.antenna.root[1] + 0.19, SIYA.antenna.root[2] - 0.005);
const tipCache = new Map(); const DT = 1 / 40;
function tipRest(i) { let v = tipCache.get(i); if (!v) { v = TIPL.clone().applyMatrix4(bodyMatrixAt(i * DT)); if (tipCache.size > 20000) tipCache.clear(); tipCache.set(i, v); } return v; }
export function tipLag(t) {
  const seg = TELEPORTS.filter((x) => x <= t).length; const lo = seg ? TELEPORTS[seg - 1] : -1e9, hi = seg < TELEPORTS.length ? TELEPORTS[seg] : 1e9; // never across a teleport (FAILURE_MODES 217)
  const xAt = (i) => tipRest(Math.min(Math.max(i, Math.ceil(lo / DT)), Math.floor((hi - 1e-3) / DT)));
  const lag = springLag(xAt, t, { freq: 2.2, zeta: 0.28, dt: DT, span: 1.4, max: 0.07 });
  const droop = V(0, -0.028 * bump(t, 6.3, 9.6, 0.8), 0); return lag.add(droop);
}

// ---------------------------------------------------------------- everything Siya needs for poseSiya()
export function siyaPose(t, { faceT = null } = {}) {
  const body = bodyAt(t); const M = bodyMatrix(body, new THREE.Matrix4());
  const night = 1 - ss(T_POWER, BT(37), t);
  return { pos: body.pos, quat: body.quat, squash: body.squash, scale: body.scale, stretch: body.stretch, body,
    face: faceT === null ? faceAt(t, body) : faceAt(faceT, bodyAt(faceT)), /* one face per frame (the canvas redraw and upload is the costly part) */ hands: handsAt(t, body, M), feet: feetAt(t, body, M), tip: tipLag(t),
    starSpin: 0.25 * Math.sin(t * 0.7) + (t >= INSIDE_T0 ? (t - INSIDE_T0) * 2 * tumbleK(t) : 0) + 6.283 * ss(E('title', 2.4), E('title', 3.6), t),
    starScale: 1 + 0.35 * pulse(t, E('title', 2.45), 0.05, 0.35),
    glow: { face: F.glow(t), star: 1 + 0.8 * night + 1.2 * pulse(t, E('title', 2.45), 0.05, 0.4), led: 1, starLight: 0.05 * night } };
}

// ---------------------------------------------------------------- the app icons (7): out of the screen on the beat, then orbit him
export const ICON_IDS = ['steelx', 'clockx', 'ediscere', 'periwise', 'roadsafari', 'thenagain', 'snowglobe'];
export const ICON_T = ICON_IDS.map((_, i) => BT(56 + i)); // one per beat from the first pop
const ORBIT = [ [0.62, 0.9, 0.55, 0.0], [0.58, 1.06, -0.48, 1.1], [0.7, 0.8, 0.42, 2.2], [0.55, 0.98, 0.5, 3.1], [0.68, 1.12, -0.4, 4.0], [0.6, 0.86, -0.52, 5.0], [0.72, 0.96, 0.46, 5.8] ]; // [radius, height, rad/s, phase]
const ORBIT_C = V(0, 0, -0.42);
let spawnAt = (i) => screenCenter().clone(); // set by initChoreo: where icon i leaves the screen
const liftK = (t) => ss(E('burst', 0.2), E('burst', 2.6), t) * (1 - ss(E('glitter', 0.5), E('glitter', 3.2), t)); // during the flight they rise into a halo above him (the plane flies below them)
function orbitPos(i, t) { const [r, h, w, ph] = ORBIT[i]; const a = ph + w * (t - ICON_T[0]) - Math.PI / 2; const bob = 0.03 * Math.sin(t * 1.7 + i * 1.3); const L = liftK(t);
  const R = r * (1 + 0.06 * Math.sin(t * 0.6 + i)) * (1 + 0.32 * L); return V(ORBIT_C.x + R * Math.cos(a), h + bob + (0.78 + 0.05 * (i % 3)) * L, ORBIT_C.z + R * Math.sin(a) * 0.85); }
export const T_SUCK0 = E('pull', 0.1); // things start streaming into the screen
export function iconAt(i, t) {
  const t0 = ICON_T[i]; if (t < t0 - 0.02) return { visible: false };
  const fly = ease.outCubic(clamp((t - t0) / 0.75)); const S = spawnAt(i), n = screenNormal();
  const out = orbitPos(i, t); const mid = S.clone().addScaledVector(n, 0.35).add(V(0, 0.12, 0));
  const p = fly < 1 ? S.clone().lerp(mid, Math.min(1, fly * 1.6)).lerp(out, ss(0.3, 1, fly)) : out;
  let scale = 0.25 + 0.75 * ease.outBack(clamp((t - t0) / 0.42)); // pops: small at the screen, overshoots, settles
  // sucked back into the screen at the pull (one after another)
  const ts = T_SUCK0 + i * 0.07; const k = ease.inCubic(clamp((t - ts) / 0.55)); if (k > 0) { p.lerp(screenCenter(), k); scale *= 1 - 0.92 * k; }
  // face roughly toward Siya / the camera side, with a playful tumble during the flight out
  const look = V(0, 0.75, -0.55); const q = Q().setFromRotationMatrix(new THREE.Matrix4().lookAt(p, look.clone().add(V(0, 0, 1.6)), V(0, 1, 0)));
  const spin = (1 - fly) * 1.9 + 0.25 * Math.sin(t * 1.3 + i); /* 6.3 rad in 0.75 s strobed (FAILURE_MODES 221) */ q.multiply(Q().setFromAxisAngle(V(0, 1, 0), spin)).multiply(Q().setFromAxisAngle(V(1, 0, 0), 0.15 * Math.sin(t * 1.1 + i * 2)));
  const light = ss(t0, t0 + 0.35, t) * (1 - k) * (0.8 + 0.2 * Math.sin(t * 2.3 + i));
  return { visible: k < 0.98, p, q, scale, light, pop: pulse(t, t0, 0.04, 0.4) };
}
iconPos = (i, t) => { const s = iconAt(i, t); return s.visible ? s.p : V(0, 1.2, -0.5); };

// ---------------------------------------------------------------- the four web platforms: glass windows unfold out of the screen (breakdown)
export const PANEL_T = [E('glass', 1), E('glass', 3), E('glass', 5), E('glass', 7)].map((x) => x - 0.5);
const PANEL_SLOT = [V(-0.97, 1.27, -0.96), V(-0.34, 1.58, -1.08), V(0.34, 1.58, -1.08), V(0.97, 1.27, -0.96)]; /* a lower arc for 0.6 m panels */
export function panelAt(i, t) {
  const t0 = PANEL_T[i]; if (t < t0) return { visible: false };
  const k = ease.outBack(clamp((t - t0) / 1.1)); const S = screenCenter().clone().addScaledVector(screenNormal(), 0.03); const slot = PANEL_SLOT[i].clone().add(V(0, 0.025 * Math.sin(t * 0.9 + i * 1.7), 0));
  const p = S.clone().lerp(slot, ss(0, 1, clamp((t - t0) / 1.1)) * 1.0); const scale = 0.12 + 0.88 * k;
  const ts = T_SUCK0 + 0.5 + i * 0.08; const kk = ease.inCubic(clamp((t - ts) / 0.5)); if (kk > 0) p.lerp(screenCenter(), kk);
  const q = Q().setFromRotationMatrix(new THREE.Matrix4().lookAt(p, V(0, 0.78, -0.35).add(V(0, 0, 0)), V(0, 1, 0))); q.multiply(Q().setFromAxisAngle(V(0, 1, 0), Math.PI)); /* the panel's front (+z) faces him */
  q.multiply(Q().setFromAxisAngle(V(1, 0, 0), (1 - ss(t0, t0 + 1.1, t)) * -1.2)); /* unfolds from flat against the screen */
  return { visible: kk < 0.98, p, q, scale: scale * (1 - 0.9 * kk), glow: ss(t0, t0 + 0.6, t) * (1 - kk) };
}

// ---------------------------------------------------------------- the floatplane: out of the screen, round the room, a loop, a roll, the firework
export const T_PLANE0 = E('takeoff', 1.0), T_POP = E('burst', 1.0), T_BOOM = BT(120); /* the boom shot starts a beat earlier (119) so the plane is seen climbing in */
let PLANE_KEYS = null; // [[t, Vector3]] built by initChoreo (needs the screen)
function hermite(keys, t) { // time-based Catmull-Rom (C1 in time)
  if (t <= keys[0][0]) return keys[0][1].clone(); const n = keys.length; if (t >= keys[n - 1][0]) return keys[n - 1][1].clone();
  let i = 0; while (t > keys[i + 1][0]) i++;
  const [t0, p0] = keys[i], [t1, p1] = keys[i + 1]; const pm = keys[Math.max(0, i - 1)], pp = keys[Math.min(n - 1, i + 2)];
  const m0 = p1.clone().sub(pm[1]).multiplyScalar((t1 - t0) / Math.max(1e-4, t1 - pm[0])); const m1 = pp[1].clone().sub(p0).multiplyScalar((t1 - t0) / Math.max(1e-4, pp[0] - t0));
  const u = (t - t0) / (t1 - t0), u2 = u * u, u3 = u2 * u;
  return p0.clone().multiplyScalar(2 * u3 - 3 * u2 + 1).addScaledVector(m0, u3 - 2 * u2 + u).addScaledVector(p1, -2 * u3 + 3 * u2).addScaledVector(m1, u3 - u2);
}
const PRE0 = () => T_PLANE0 - 0.3; // the plane appears in the game, tiny, at the glass, and grows out of it towards him
const preScale = (t) => lerp(0.03, 0.42, ease.inOutSine(clamp((t - PRE0()) / (T_POP - 0.1 - PRE0()))));
function prePop(t) { const c = screenCenter(), n = screenNormal(); const sc = preScale(t); const R = V().crossVectors(V(0, 1, 0), n).normalize(); const U = V().crossVectors(n, R).normalize();
  return c.clone().addScaledVector(n, 0.16 * sc + 0.004).addScaledVector(R, 0.012 * Math.sin(2.3 * t) * (1 - sc)).addScaledVector(U, 0.008 * Math.sin(5 * t)); } /* tail always in front of the glass (FAILURE_MODES 237) */
function buildPlaneKeys() {
  const K = []; const at = (t, x, y, z) => K.push([t, V(x, y, z)]);
  K.push([T_POP - 0.1, prePop(T_POP - 0.1)], [T_POP, prePop(T_POP)]);
  at(T_POP + 0.28, -0.06, 1.02, -0.86); at(T_POP + 0.62, -0.2, 1.42, -0.58); at(T_POP + 1.0, -0.6, 1.42, -0.05); // up past his face, over his head
  at(E('chase', 0), -0.7, 1.38, 0.3); at(E('chase', 1), -0.3, 1.32, 0.7); at(E('chase', 2), 0.35, 1.3, 0.65); at(E('chase', 3), 0.8, 1.32, 0.05); at(E('chase', 4), 0.62, 1.36, -0.55); // a bank round the room, ~1 m from him
  at(E('topdown', 1), 0.2, 1.5, -0.35); at(E('topdown', 2), -0.45, 1.42, -0.3); at(E('topdown', 3), -0.75, 1.3, 0.1); at(E('topdown', 4), -0.62, 1.05, 0.5); // right over his head (the panels by the window stay clear), past his left, down to the loop
  const L0 = E('loop', 0.5), L1 = E('loop', 3.5), cz = 0.82, cy = 1.42, R = 0.5; for (let k = 0; k <= 8; k++) { const a = (k / 8) * Math.PI * 2; at(lerp(L0, L1, k / 8), -0.62, cy - R * Math.cos(a), cz + R * Math.sin(a)); } // the loop over three beats
  at(E('cheer', 0.2), -0.45, 1.18, 1.32); at(E('cheer', 0.9), 0.35, 1.34, 1.42); at(E('cheer', 1.5), 0.95, 1.26, 0.55); at(E('cheer', 2), 0.12, 1.02, -0.12); at(E('cheer', 2.6), -0.75, 1.25, -0.25); at(E('cheer', 3.6), -0.95, 1.42, 0.55); // round the back of the room, then the buzz past his face on beat 114
  at(E('roll', 0.6), -0.5, 1.48, 1.25); at(E('roll', 1.8), 0.45, 1.5, 1.25); at(E('roll', 2.6), 0.85, 1.46, 0.6); // the aileron roll across the back of the room
  at(BT(119.4), 0.35, 1.5, 0.42); at(T_BOOM, -0.35, 1.62, 0.2); at(T_BOOM + 0.3, -0.3, 1.8, 0.05); // climbs into the middle of the room and bursts on beat 120
  return K;
}
export function planeAt(t) {
  if (!PLANE_KEYS || t < PRE0() || t > T_BOOM + 0.02) return { visible: false };
  const p = t < T_POP ? prePop(t) : hermite(PLANE_KEYS, t); const dt = 0.02; const a = hermite(PLANE_KEYS, t - dt), b = hermite(PLANE_KEYS, t + dt);
  let fwd = b.clone().sub(a); if (t < T_POP - 0.05) fwd = screenNormal().clone(); fwd.normalize();
  const acc = b.clone().add(a).addScaledVector(p, -2).multiplyScalar(1 / (dt * dt)); const lat = acc.clone().addScaledVector(fwd, -acc.dot(fwd));
  const up = lat.multiplyScalar(0.12).add(V(0, 1.2, 0)); up.addScaledVector(fwd, -up.dot(fwd)).normalize();
  const x = V().crossVectors(up, fwd).normalize(); const q = Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, V().crossVectors(fwd, x), fwd));
  q.multiply(Q().setFromAxisAngle(V(0, 0, 1), -Math.PI * 2 * ease.inOutSine(clamp((t - E('roll', 1.0)) / (E('roll', 2.2) - E('roll', 1.0)))))); // aileron roll
  if (t < T_POP) q.multiply(Q().setFromAxisAngle(V(0, 0, 1), 0.08 * Math.sin(t * 13))); // wriggling out of the screen
  const scale = t < T_POP ? preScale(t) : lerp(0.42, 1, ease.outBack(clamp((t - T_POP) / 0.45)));
  return { visible: true, p, q, scale, spin: 1, prop: t * 2 * Math.PI * 22 };
}

// ---------------------------------------------------------------- set up (needs the built laptop and site, the inside world)
export function initChoreo({ laptop, site, insideWorld }) {
  if (laptop) {
    laptop.setOpen(1); laptop.group.updateMatrixWorld(true);
    const R = laptop.screen.pageRect(); const c = R.center.clone(), n = R.normal.clone();
    screenCenter = () => c; screenNormal = () => n;
    laptop.setOpen(0); laptop.group.updateMatrixWorld(true);
  }
  if (site && site.anchors) { // scroll keys from the page's anchors (css px), cut to the beats of the swipes
    const A = site.anchors; const pageH = 764.44; /* the visible page: 430 x 764.44 css px (laptop.js) */ const cards = A.cards || []; const fun = A.fun ? A.fun.y - 40 : (A.alpenglow ? A.alpenglow.y - 190 : 3000); /* lands with 40 px over the Fun. heading */
    const prod = A.products ? A.products.y - 20 : 1500; const dock = A.dock ? A.dock.y - pageH * 0.45 : 700;
    const c0 = cards[0] ? cards[0].y - 40 : prod + 300, c2 = cards[2] ? cards[2].y - 40 : c0 + 330, c4 = cards[4] ? cards[4].y - 40 : c2 + 330, c6 = cards[6] ? cards[6].y - 60 : c4 + 330;
    const plat = A.platforms ? A.platforms.y - 30 : fun - 900;
    const sk = [[0, 0], [BT(49), 0], [BT(49.7), dock], /* the headline holds half a second before the first swipe */ [BT(50.7), (dock + prod) / 2], [BT(51.7), prod], [BT(52.7), c0 - 120], [BT(53.7), c0], [BT(54.7), c2 - 140], [BT(55.7), c2 - 40],
      [BT(57), c2], [BT(63), c4], [BT(82.7), c4 + 60], [BT(83.7), c6], [BT(84.7), plat], [BT(85.7), (plat + fun) / 2], [BT(86.7), fun - 60], [BT(87.4), fun]];
    scrollF = track(sk, 'outCubic'); SCROLL_KEYS.push(...sk);
    // the icons leave the screen where their cards are (at the scroll of the moment), else spread over the page area
    const SPAWN = ICON_T.map((t, i) => { const card = cards[i]; if (!(laptop && card && laptop.screen.pageToWorld)) return screenCenter().clone().add(V((i - 3) * 0.02, 0, 0));
      const y = Math.min(Math.max(card.y + card.h * 0.45 - scrollF(t), 80), pageH - 80); laptop.setOpen(1); laptop.group.updateMatrixWorld(true);
      const w = laptop.screen.pageToWorld(card.x + card.w / 2, y, true).clone().addScaledVector(screenNormal(), 0.01); laptop.setOpen(0); laptop.group.updateMatrixWorld(true); return w; });
    spawnAt = (i) => SPAWN[i]; /* precomputed once: the spawn never touches the laptop during a frame */
  }
  if (insideWorld) { inside = insideWorld; if (inside.constants && inside.constants.ULAND) T_IN1 = T_IN0 + inside.constants.ULAND * (IN_T1 - T_IN0); }
  PLANE_KEYS = buildPlaneKeys();
  // the stool follows the plane: its bearing from his seat, unwrapped, smoothed and late by a beat's fraction
  const tab = []; const t0 = T_POP - 0.2, t1 = E('pull', 1.0); let prev = null;
  for (let t = t0; t <= t1 + 1e-6; t += 1 / 60) { const s = planeAt(Math.min(t, T_BOOM)); const p = s.visible ? s.p : V(0, 1.9, 0.2); let a = Math.atan2(-(p.x - SIYA_SEAT.x), -(p.z - SIYA_SEAT.z)); /* facing -z = 0 */
    if (prev !== null) { while (a - prev > Math.PI) a -= Math.PI * 2; while (a - prev < -Math.PI) a += Math.PI * 2; } tab.push(a); prev = a; }
  const sm = tab.map((_, i) => { let s = 0, w = 0; for (let k = -20; k <= 20; k++) { const j = Math.min(tab.length - 1, Math.max(0, i + k)); const ww = Math.exp(-(k * k) / 160); s += tab[j] * ww; w += ww; } return s / w; });
  const lagS = 0.18; followYaw = (t) => { const x = (t - lagS - t0) * 60; if (x <= 0) return sm[0]; if (x >= sm.length - 1) return Math.round(sm[sm.length - 1] / (Math.PI * 2)) * Math.PI * 2 * 0 + sm[sm.length - 1]; const i = Math.floor(x), f = x - i; return lerp(sm[i], sm[i + 1], f); };
  // after the firework the stool turns back to face the laptop the short way round (to the nearest whole turn)
  const end = sm[sm.length - 1]; const home = Math.round(end / (Math.PI * 2)) * Math.PI * 2;
  const ff = followYaw; followYaw = (t) => { const k = ss(E('pull', 0.05), E('pull', 1.0), t); return lerp(ff(t), home, k) / Math.max(1e-3, 1); };
  planeLocal = (t) => { const s = planeAt(Math.min(t, T_BOOM)); return s.visible ? s.p : V(0, 1.9, 0.2); };
  tipCache.clear();
}
export const debug = { scrollKeys: SCROLL_KEYS, hands: () => HANDS };
