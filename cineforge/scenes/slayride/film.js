// SLAY RIDE — a CineForge film (v15). Father Christmas chases a squadron of starfighters down a burning megacity trench
// and takes them out with candy canes. Camera grammar after the reference (sleigh-mounted cams that roll with it, low deck
// cams the team screams over, cams flying backwards ahead of the fighters, side chase cams, an aerial pull-out), story in
// four acts: the chase, arming, escalation, the last fighter against the moon.
//
// World model (pure functions of time): the chase runs in "chase space" (x across, y up, s = distance travelled). Every
// shot maps chase space onto the 2 km trench with its own base (z = -(s - base)), so a 9 km chase plays out inside the
// built set and every shot starts somewhere that looks right. Fires and gantries are trench-fixed; the team, fighters,
// canes, bolts and blasts live in chase space.
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { nightSky } from '../../engine/sky.js';
import { facadeMaterial } from '../../engine/greeble.js';
import { Puffs, Chunks, explode, burn } from '../../engine/volfx.js';
import { Sprites } from '../../engine/fx.js';
import { DynTube, rbox, boxUV } from '../../engine/geometry.js';
import { clamp, lerp, smoothstep, snoise1, rng, TAU } from '../../engine/math.js';
import { buildTrench, buildCity, TR } from './canyon.js';
import { buildSleigh, poseSleigh } from './sleigh.js';
import { buildSanta, poseSanta } from './santa.js';
import { buildReindeer, poseReindeer } from './reindeer.js';
import { buildFighter, buildCane, fighterMaterials } from './fighter.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const FPS = 30;
// ---------------------------------------------------------------- one film clock (v11 rule: every beat from here)
// v16: the whole cut sits on Invictus (Lennon Hutton): 134.99 BPM, first beat at 0.14 s. Every shot starts on a beat
// and the story's accents (launches, impacts, crashes, the firework, the title) sit on beats (PIPELINE v16 has the map).
export const BPM = 134.99, BEAT = 60 / BPM, BEAT0 = 0.14; export const BT = (n) => BEAT0 + n * BEAT;
export const SHOT_ORDER = ['open', 'floor', 'noseTeam', 'sideProfile', 'santaCU', 'fightersFront', 'lever', 'deploy', 'firstVolley', 'miss', 'tailGun', 'dodge', 'gantry', 'hit1', 'kill1', 'laugh',
  'formation', 'wallRun', 'pipes', 'twinShot', 'kill3', 'throughFire', 'debrisRun', 'fighterPOV', 'crossfire', 'magazine', 'hit2', 'debris', 'lastOne', 'climb', 'aerial', 'aim', 'duel', 'finalShot', 'firework', 'fireworkLow', 'moon', 'title'];
const CUT = { floor: 16, noseTeam: 24, sideProfile: 30, santaCU: 36, fightersFront: 45, lever: 53, deploy: 59, firstVolley: 67, miss: 76, tailGun: 84, dodge: 91, gantry: 99, hit1: 109, kill1: 115, laugh: 123,
  formation: 131, wallRun: 139, pipes: 149, twinShot: 158, kill3: 163, throughFire: 170, debrisRun: 176, fighterPOV: 185, crossfire: 193, magazine: 200, hit2: 207, debris: 217, lastOne: 226, climb: 233,
  aerial: 241, aim: 249, duel: 255, finalShot: 261, firework: 269, fireworkLow: 274, moon: 278, title: 284 }; // the beat each shot starts on ('open' starts at 0)
export const FILM_END = 137.2;
export const DUR = {}; SHOT_ORDER.forEach((n, i) => { const a = i ? BT(CUT[n]) : 0, b = i < SHOT_ORDER.length - 1 ? BT(CUT[SHOT_ORDER[i + 1]]) : FILM_END; DUR[n] = b - a; });
// strong accents of the track [film time, strength] (librosa onsets snapped to the eighth grid): the camera kicks on them
const MUSIC_HITS = [[30.809, 0.52], [31.253, 0.56], [33.92, 0.74], [34.365, 0.72], [34.809, 0.7], [36.587, 0.65], [37.032, 0.45], [37.476, 0.5], [37.921, 0.65], [38.365, 0.63], [40.587, 0.7], [41.032, 0.48], [41.476, 0.58], [41.921, 0.54], [47.699, 0.9], [49.033, 0.46], [50.366, 0.5], [50.81, 0.57], [52.144, 0.49], [52.588, 0.62], [54.811, 0.55], [56.144, 0.51], [57.922, 0.53], [58.367, 0.83], [58.811, 0.48], [59.255, 0.67], [59.7, 0.58], [60.589, 0.47], [63.256, 0.58], [63.923, 0.63], [64.589, 0.47], [65.034, 0.51], [66.367, 0.57], [66.812, 0.54], [67.478, 0.72], [68.59, 0.45], [69.034, 0.49], [69.923, 0.45], [70.367, 0.46], [71.701, 0.46], [73.034, 0.61], [73.479, 0.61], [73.923, 0.68], [75.257, 0.49], [78.368, 0.75], [83.702, 0.54], [86.369, 0.52], [89.035, 0.53], [89.924, 0.52], [90.813, 0.57], [94.369, 0.52], [96.147, 0.63], [97.036, 0.5], [97.925, 0.6], [99.703, 0.52], [103.259, 0.53], [105.037, 0.52], [108.592, 0.75], [110.37, 0.57], [113.926, 0.6], [115.704, 0.71], [117.482, 0.55], [121.038, 1.0], [121.482, 0.8], [121.927, 0.7], [122.371, 0.6], [126.149, 0.49], [126.372, 0.95], [127.261, 0.6], [127.705, 0.7]];
export const S = {}; { let a = 0; for (const n of SHOT_ORDER) { S[n] = a; a += DUR[n]; } S.END = a; }
export const E = (n, k) => S[n] + DUR[n] * k; // a beat at fraction k of shot n

// ---------------------------------------------------------------- the chase (chase space)
const bump = (t, a, b, r = 0.5) => smoothstep(a, a + r, t) * (1 - smoothstep(b - r, b, t));
const T_GANTRY = BT(107); // v16: the team dives under the low bridge on the drop after the silence
function speed(t) { let v = 84 + 6 * Math.sin(0.23 * t) + 4 * Math.sin(0.71 * t + 1);
  v = lerp(v, 62, smoothstep(S.lastOne, S.climb + 1, t)); v = lerp(v, 50, smoothstep(S.aerial, S.moon, t)); return v; }
const T0 = -6, HZ = 240; const NSMP = Math.ceil((S.END + 12 - T0) * HZ) + 2; const SA = new Float64Array(NSMP);
for (let i = 1; i < NSMP; i++) { const t = T0 + (i - 0.5) / HZ; SA[i] = SA[i - 1] + speed(t) / HZ; }
export function sOf(t) { const f = (t - T0) * HZ; const i = clamp(Math.floor(f), 0, NSMP - 2); const k = f - i; return SA[i] + (SA[i + 1] - SA[i]) * k; }
// kill3's fireball: when the team reaches it, and which way it swerves (away from the fireball's side)
const F3C = { t: 0, x: 0 }; // filled once the fighters exist (below)
const SWERVE = (t) => (F3C.t ? -Math.sign(F3C.x || 1) * 7.5 * Math.exp(-(((t - F3C.t) / 0.55) ** 2)) : 0);
export function xOf(t) {
  let x = 2.2 * Math.sin(0.33 * t + 0.4) + 1.3 * Math.sin(0.77 * t + 2.1) + 0.6 * Math.sin(1.7 * t);
  x += -6 * bump(t, S.dodge + 0.5, S.dodge + 3.6, 0.8);
  x += -9.5 * bump(t, S.wallRun - 0.7, S.wallRun + DUR.wallRun + 0.5, 0.9);
  x += 5 * bump(t, S.fighterPOV + 0.6, S.fighterPOV + 2.6, 0.7);
  x += 3.2 * Math.sin(2.1 * (t - S.debris)) * bump(t, S.debris - 0.3, S.debris + DUR.debris + 0.3, 0.6);
  x += 2.4 * Math.sin(2.6 * (t - S.debrisRun)) * bump(t, S.debrisRun - 0.4, S.debrisRun + DUR.debrisRun + 0.4, 0.6); // v16: slalom through the wreck field
  x += 1.4 * Math.sin(4.2 * (t - S.crossfire)) * bump(t, S.crossfire - 0.2, S.crossfire + DUR.crossfire + 0.2, 0.4); // jinking under fire
  x += SWERVE(t);
  x *= 1 - smoothstep(S.climb, S.aerial, t) * 0.5; return x;
}
export function yOf(t) {
  let y = 10.5 + 1.5 * Math.sin(0.41 * t + 1.0) + 0.8 * Math.sin(1.1 * t);
  const g = t - T_GANTRY; y += 5 * smoothstep(-3.4, -2.2, g) * (1 - smoothstep(-1.3, 0.0, g)) - 2.2 * Math.exp(-((g / 0.8) ** 2));
  y += -3 * bump(t, S.debris, S.debris + DUR.debris, 0.6) - 1.6 * bump(t, S.pipes - 0.3, S.pipes + DUR.pipes, 0.6);
  const c = clamp((t - (S.lastOne + 1.1)) / (S.climb + DUR.climb - (S.lastOne + 1.1))); y += 150 * Math.pow(smoothstep(0, 1, c), 1.25);
  y += 330 * smoothstep(S.aerial, E('moon', 0.3), t); return y; // high above the towers for the moon shots
}
export function rollScript(t) {
  let r = -TAU * smoothstep(S.dodge + 1.0, S.dodge + 2.4, t);
  r += 1.22 * bump(t, S.wallRun - 0.4, S.wallRun + DUR.wallRun + 0.2, 0.7);
  r += 0.35 * Math.sin(3 * (t - S.pipes)) * bump(t, S.pipes, S.pipes + DUR.pipes, 0.5);
  r += 0.5 * Math.sin(2.1 * (t - S.debris) + 0.8) * bump(t, S.debris - 0.3, S.debris + DUR.debris + 0.3, 0.6);
  r += 0.42 * Math.sin(2.6 * (t - S.debrisRun)) * bump(t, S.debrisRun - 0.4, S.debrisRun + DUR.debrisRun + 0.4, 0.6) + 0.25 * Math.sin(4.2 * (t - S.crossfire)) * bump(t, S.crossfire - 0.2, S.crossfire + DUR.crossfire + 0.2, 0.4);
  r += 0.075 * (SWERVE(t + 0.01) - SWERVE(t - 0.01)) / 0.02; // bank hard into the fireball dodge
  return r;
}
const d1 = (f, t, h = 1 / 30) => (f(t + h) - f(t - h)) / (2 * h);
// frame of the team's path at time tau (WORLD space for a given base): position, forward F, up U, right R, quaternion
export function frameAt(tau, base, out = {}) {
  const p = V(xOf(tau), yOf(tau), -(sOf(tau) - base)); const F = V(d1(xOf, tau), d1(yOf, tau), -d1(sOf, tau)).normalize();
  const R = V().crossVectors(F, V(0, 1, 0)); if (R.lengthSq() < 1e-6) R.set(1, 0, 0); R.normalize(); const U = V().crossVectors(R, F);
  const roll = rollScript(tau) + clamp(0.12 * d1(xOf, tau, 0.1), -0.45, 0.45); const c = Math.cos(roll), s = Math.sin(roll);
  const U2 = U.clone().multiplyScalar(c).addScaledVector(R, s); const R2 = V().crossVectors(F, U2).normalize();
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(R2, U2, F.clone().negate()));
  return Object.assign(out, { p, F, U: U2, R: R2, q, roll });
}
const local = (fr, x, y, z) => fr.p.clone().addScaledVector(fr.R, x).addScaledVector(fr.U, y).addScaledVector(fr.F, -z);

// ---------------------------------------------------------------- the squadron (ahead of the sleigh, chase space)
const FIGHTERS = [
  { id: 1, ahead: 165, x: 0, y: 15, ph: 0.0, hit: { t: BT(272), crash: BT(272), crashTo: 'air' } },
  { id: 2, ahead: 128, x: -6, y: 12, ph: 1.3, hit: { t: BT(211), crash: BT(213), crashTo: 'gantry' } },
  { id: 3, ahead: 98, x: 6, y: 13, ph: 2.6, hit: { t: BT(165), crash: BT(167), crashTo: 'floor' } },
  { id: 4, ahead: 72, x: -2, y: 10, ph: 3.9, hit: { t: E('kill1', 0.3), crash: E('kill1', 0.3) + 0.9, crashTo: 'wallR' } /* story time: kill1 runs its own clock */ },
];
const fid = (id) => FIGHTERS.find((f) => f.id === id);
// the team's wave: pair k (0 = next to the sleigh, 3 = leaders) rides a swell that travels from the leaders back to the sleigh
function TEAM_WAVE(t, k) { const ph = TAU * 0.95 * t + (3 - k) * 1.05; const a = 0.24 * (0.55 + 0.45 * k / 3); return { y: a * Math.sin(ph), pitch: 0.16 * Math.cos(ph) * (0.6 + 0.4 * k / 3) }; } // nose up while rising
// kill1 runs its own story clock: from 0.35 s before the hook at 0.4x, easing to real time for the crash
const KILL1_T0 = FIGHTERS[3].hit.t - 0.35;
function KILL1_CLOCK(lt) { const a = Math.min(lt, 1.45), b = clamp(lt - 1.45, 0, 0.4), c = Math.max(0, lt - 1.85); /* v16: the crash reaches the screen at lt 2.24 = beat 120 */ return KILL1_T0 + 0.4 * a + (0.4 * b + 0.75 * b * b) + c; }
// story time -> film time, for sound cues that fall inside a slow-motion shot
const SLOWED = [['kill1', (lt) => KILL1_CLOCK(lt)]]; // + debris (registered in buildFilm)
function toScreen(t) { for (const [n, fn] of SLOWED) { const a = fn(0), b = fn(DUR[n]); if (t < a || t > b) continue; let lo = 0, hi = DUR[n]; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (fn(m) < t) lo = m; else hi = m; } return S[n] + lo; } return t; }
function fAhead(f, t) { let a = f.ahead + 8 * Math.sin(0.27 * t + f.ph) + 4 * Math.sin(0.9 * t + f.ph * 2); a -= 18 * smoothstep(S.formation, S.hit2, t); // Santa gains on them
  if (f.id === 1) a = lerp(a, 95, smoothstep(S.lastOne, S.aerial, t)) - 25 * smoothstep(S.aim, S.firework, t);
  if (f.id === 2) a -= 84 * bump(t, S.fighterPOV - 0.4, S.fighterPOV + DUR.fighterPOV + 0.6, 0.9); // the team closes right up on it (fighterPOV)
  return a; }
function fX(f, t) { let x = f.x + 3.5 * Math.sin(0.5 * t + f.ph) + 1.5 * Math.sin(1.3 * t + f.ph * 1.7);
  x += (f.id - 2.5) * 3 * bump(t, S.firstVolley + 1.0, S.miss + 3, 0.8); x += (f.id === 4 ? 7 : 0) * bump(t, S.miss + 0.2, S.miss + 1.6, 0.5);
  return x * (1 - smoothstep(S.climb, S.aerial, t) * 0.6); }
function fY(f, t) { let y = f.y + 2.5 * Math.sin(0.6 * t + f.ph) + 1 * Math.sin(1.7 * t + f.ph);
  y += (f.id <= 2 ? 6 : -4) * bump(t, S.firstVolley + 1.0, S.miss + 3, 0.8); y += (f.id === 1 ? 9 : f.id === 2 ? -3 : -5) * bump(t, S.formation + 1.2, S.wallRun + 3, 0.9);
  if (f.id === 1) { const c = clamp((t - (S.lastOne + 0.2)) / (S.climb + 1.5 - (S.lastOne + 0.2))); y += 175 * Math.pow(smoothstep(0, 1, c), 1.15); y += 330 * smoothstep(S.aerial, E('moon', 0.3), t); y += 20 * smoothstep(S.aim, S.firework, t); } // v16: the leader climbs above the team: it bursts overhead, the team flies under the bloom
  return y; }
const fighterAlive = (f, t) => !f.hit || t < f.hit.crash;
{ const F = FIGHTERS[2]; const tc = F.hit.crash; const sc = sOf(tc) + fAhead(F, tc); let lo = tc, hi = tc + 6; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (sOf(m) < sc) lo = m; else hi = m; } F3C.t = lo; F3C.x = fX(F, tc); }
// speed ramps for the slow-motion dodges: story time = t0 + integral of a speed that dips to vMin around lt = at
const ramp = (t0, at, vMin, w) => (lt) => { let a = 0; const n = 64; for (let i = 0; i < n; i++) { const x = (i + 0.5) / n * lt; a += 1 - (1 - vMin) * Math.exp(-(((x - at) / w) ** 2)); } return t0 + a * lt / n; };
function crashPoint(f, base) { const tc = f.hit.crash; const s = sOf(tc) + fAhead(f, tc);
  if (f.hit.crashTo === 'wallR') return V(TR.BASE - 4.5, fY(f, tc) - 2, -(s - base));
  if (f.hit.crashTo === 'floor') return V(fX(f, tc), 2.0, -(s - base));
  if (f.hit.crashTo === 'gantry') return V(fX(f, tc) * 0.5, 31, -(s - base));
  return V(fX(f, tc), fY(f, tc), -(s - base)); }
// fighter frame in world space (with base). After a hit: spinning, dropping towards its crash point
function fighterFrame(f, t, base) {
  const P = (tt) => V(fX(f, tt) + xOf(tt) * 0.25, fY(f, tt), -(sOf(tt) + fAhead(f, tt) - base));
  let p = P(t); const F = P(t + 0.05).sub(P(t - 0.05)).normalize(); const roll = -0.06 * d1((tt) => fX(f, tt), t, 0.1);
  let spin = 0; const hit = f.hit && t > f.hit.t;
  if (hit) { const k = (t - f.hit.t) / Math.max(0.05, f.hit.crash - f.hit.t); spin = (t - f.hit.t) * 9; if (f.hit.crashTo !== 'air') p = p.lerp(crashPoint(f, base), smoothstep(0, 1, k)); }
  const R = V().crossVectors(F, V(0, 1, 0)).normalize(); const U = V().crossVectors(R, F); const r = roll + spin; const c = Math.cos(r), s = Math.sin(r);
  const U2 = U.clone().multiplyScalar(c).addScaledVector(R, s); const R2 = V().crossVectors(F, U2).normalize();
  if (hit) { const tq = new THREE.Quaternion().setFromAxisAngle(R2, (t - f.hit.t) * (f.hit.crashTo === 'floor' ? -3.5 : 0.8)); U2.applyQuaternion(tq); F.applyQuaternion(tq); R2.crossVectors(F, U2).normalize(); }
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(R2, U2, F.clone().negate()));
  return { p, F, U: U2, R: R2, q };
}

// ---------------------------------------------------------------- candy canes and blaster bolts
const CANES = [ // tl launch, ti impact, barrel, target: fighter id (miss offset or hit), or 'wallL' / 'air'. v16: launches and impacts on beats
  { tl: BT(68), ti: BT(72), b: 0, tgt: 3, miss: [7, 4] },
  { tl: BT(69), ti: BT(74), b: 1, tgt: 2, miss: [-6, 6] },
  { tl: BT(70), ti: BT(73), b: 0, tgt: 4, miss: [-5, -3] },
  { tl: BT(75), ti: BT(78), b: 1, tgt: 'wallL' },
  { tl: BT(112), ti: E('kill1', 0.3), b: 0, tgt: 4, hit: true },
  { tl: BT(113), ti: E('kill1', 0.12), b: 1, tgt: 'air' },
  { tl: BT(159), ti: BT(162), b: 1, tgt: 1, miss: [8, 5] },
  { tl: BT(160), ti: BT(165), b: 0, tgt: 3, hit: true },
  { tl: BT(208), ti: BT(211), b: 1, tgt: 2, hit: true },
  { tl: BT(264), ti: BT(272), b: 0, tgt: 1, hit: true, jumbo: true },
];
const BOLTS = []; // tail-gun bolts: from fighter f at tf, back past the team, into a wall at ti
{ const r = rng(404); const add = (fi, t0, n, dt, spread, hull = false) => { for (let i = 0; i < n; i++) { const tf = t0 + i * dt; const hs = hull && i % 2 === 0;
    BOLTS.push({ f: fi, tf, ti: tf + (hs ? 1.15 : 1.0 + r() * 0.35), side: r() < 0.5 ? -1 : 1, dx: r.range(-spread, spread), dy: r.range(-3, 4), seed: r.int(1, 9999), gun: i % 2, hitSleigh: hs, hx: hull === 'near' ? r.range(0.25, 0.75) : r.range(-0.6, 0.6), hy: r.range(0.5, 1.5), hz: r.range(-2.4, 0.4) }); } };
  const E8 = BEAT / 2; // v16: the guns fire on the eighth-note grid of the track
  add(4, BT(71), 4, E8, 6); add(4, BT(84.5), 8, E8, 4); add(4, BT(91.5), 9, E8, 3); add(3, BT(133), 4, BEAT * 0.75, 5); add(1, BT(141), 6, E8, 4);
  add(1, BT(177), 7, E8, 4); add(2, BT(186), 7, E8, 4); add(2, BT(193.5), 11, E8, 2, 'near'); add(2, BT(204), 4, E8, 4); add(1, BT(255), 10, E8, 3, true);
  // v16b (director: "no gunfight on screen"): every live ship fires a four-round burst every two bars, staggered, the whole chase
  for (const [fi, off] of [[4, 0], [3, 4], [2, 8], [1, 12]]) { const F = FIGHTERS.find((f) => f.id === fi); for (let n = 136 + off; n < 460; n += 16) { const tf0 = BT(n / 2); if (F.hit && tf0 + 1.6 > F.hit.t) break; add(fi, tf0, 4, E8, 7); } } }

// ---------------------------------------------------------------- environment
function envScene() {
  const s = new THREE.Scene();
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 vD; void main(){ vD=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 vD; void main(){ vec3 d=normalize(vD); float el=d.y;
      vec3 c=mix(vec3(0.06,0.055,0.065),vec3(0.03,0.07,0.1),smoothstep(-0.1,0.6,el));
      float az=atan(d.x,d.z); float cols=step(0.82,fract(az*9.0))*step(0.5,fract(az*3.7+0.3));
      c+=vec3(0.75,0.32,0.1)*exp(-abs(el)*6.0)*(0.45+0.55*smoothstep(0.3,-0.9,d.z))*(1.0+1.6*cols*step(-0.05,el)*step(el,0.25));
      c+=vec3(0.14,0.34,0.4)*exp(-abs(el-0.3)*3.0); /* v15c: teal sky band (reference split tone) */
      c+=vec3(0.9,0.95,1.0)*6.0*pow(max(dot(d,normalize(vec3(0.35,0.32,-0.88))),0.0),900.0);
      c+=vec3(0.16,0.1,0.07)*smoothstep(0.0,-0.5,el); gl_FragColor=vec4(c,1.0); }` });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 64, 32), m)); return s;
}
function titleTexture() {
  const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const x = c.getContext('2d'); x.clearRect(0, 0, 1920, 1080);
  x.textAlign = 'center'; x.fillStyle = '#f4efe6'; x.shadowColor = 'rgba(255,190,120,0.55)'; x.shadowBlur = 28;
  x.font = '600 150px "DejaVu Sans", Arial'; if ('letterSpacing' in x) x.letterSpacing = '38px'; x.fillText('SLAY RIDE', 960, 560);
  x.shadowBlur = 0; x.font = '400 30px "DejaVu Sans", Arial'; if ('letterSpacing' in x) x.letterSpacing = '14px'; x.fillStyle = 'rgba(230,220,205,0.8)'; x.fillText('MERRY CHRISTMAS', 960, 650);
  x.font = '500 30px "DejaVu Sans", Arial'; if ('letterSpacing' in x) x.letterSpacing = '8px'; x.fillStyle = 'rgba(225,215,200,0.85)'; x.fillText('MADE ENTIRELY IN CODE', 960, 118); // v15c: top of frame, clear of the moon
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// v16 (the producer: "the end explosion! more spectacular"): the leader goes up as a staged candy firework on the track's peak:
// a white flash and shock ring, the main peony, twin gold willows, a candy-cane ring, three crossettes and a strobe glitter
// rain, each stage one beat after the last. basis: side/up span the plane facing the firework camera, fwd points away from it.
const FW_STAGES = [ // [beats after the hit, offset (side, up, fwd) m, stars, speed m/s, palette, kind]
  [0, [0, 0, 0], 1500, 82, 'candy', 'peony'], [1, [-34, 10, 0], 300, 26, 'gold', 'willow'], [1, [34, 8, 0], 300, 26, 'gold', 'willow'],
  [2, [0, 4, 0], 320, 70, 'cane', 'ring'], [3, [-26, 30, 0], 220, 40, 'green', 'peony'], [3, [28, 26, 0], 220, 40, 'red', 'peony'], [3, [0, 44, 0], 240, 44, 'white', 'peony'],
  [4, [0, 12, 0], 600, 30, 'gold', 'strobe'], [5, [-44, -8, 0], 320, 46, 'red', 'peony'], [5, [44, -4, 0], 320, 46, 'green', 'peony'],
  [6, [0, 34, 0], 700, 64, 'candy', 'peony'], [7, [-18, 22, 0], 500, 30, 'gold', 'willow'], [7, [20, 20, 0], 260, 50, 'cane', 'ring']];
const PAL = { candy: [[4.2, 0.35, 0.3], [3.8, 3.7, 3.6], [0.5, 3.4, 0.8], [4.2, 3.0, 0.8]], gold: [[4.4, 2.6, 0.7]], cane: [[4.3, 0.3, 0.28], [3.9, 3.8, 3.7]], green: [[0.5, 3.6, 0.9], [2.4, 3.8, 1.4]], red: [[4.4, 0.4, 0.3]], white: [[3.9, 3.8, 3.7]] };
function fireworkShow(e, a, sparks, glows, B, halo) {
  const C = V(...e.p);
  if (a < 0.6) { const k = Math.exp(-a / 0.14); halo.push(C.x, C.y, C.z, C.x, C.y, C.z, 6 + 70 * a, 2.4 * k, 2.1 * k, 1.8 * k, 1); const c = Math.exp(-a / 0.06); glows.push(C.x, C.y, C.z, C.x, C.y, C.z, 3 + 18 * a, 8 * c, 7.6 * c, 7 * c, 1); } // the flash: a rimless halo that grows from nothing, and a white-hot core
  if (a < 0.4) for (let i = 0; i < 160; i++) { const r = rng(9901 + i * 13); const th = r() * TAU, uu = r() * 2 - 1, sq = Math.sqrt(1 - uu * uu); const d = V(sq * Math.cos(th), uu, sq * Math.sin(th)); // the blast front: a 3D starburst, gone in 0.4 s
    const rr = 70 * (1 - Math.exp(-a * 7)) * (0.85 + 0.3 * r()); const k = 0.7 * Math.exp(-a / 0.12); const H = C.clone().addScaledVector(d, rr), T = C.clone().addScaledVector(d, rr * 0.55); sparks.push(H.x, H.y, H.z, T.x, T.y, T.z, 0.08, 3.8 * k, 3.6 * k, 3.4 * k, k); }
  FW_STAGES.forEach(([db, off, n, sp0, pal, kind], si) => { const ag = a - db * BEAT; if (ag < 0) return; const P = PAL[pal];
    const c0 = C.clone().addScaledVector(B.side, off[0]).addScaledVector(B.up, off[1]).addScaledVector(B.fwd, off[2]);
    if (ag < 0.3) { const k = 3 * Math.exp(-ag / 0.1); glows.push(c0.x, c0.y, c0.z, c0.x, c0.y, c0.z, 6, 0.4 * k * P[0][0] / 4, 0.4 * k * P[0][1] / 4, 0.4 * k * P[0][2] / 4, 1); } // each shell's burst flash
    const willow = kind === 'willow', strobe = kind === 'strobe';
    for (let i = 0; i < n; i++) { const r = rng(e.seed * 7 + si * 7777 + i * 31); let th = r() * TAU, uu = r() * 2 - 1; if (kind === 'ring') { uu = (r() - 0.5) * 0.06; th = i / n * TAU; }
      const s = Math.sqrt(1 - uu * uu); const life = willow ? 3.6 + r() : strobe ? 2.2 + r() : 2.4 + r() * 1.2; if (ag > life) continue;
      const sp = sp0 * (kind === 'peony' && r() < 0.5 ? 0.62 : 1) * (strobe ? r() : 0.9 + 0.12 * r()); const drag = willow ? 1.1 : kind === 'peony' || kind === 'ring' ? 2.4 : 1.7, g = willow ? 4.2 : strobe ? 1.5 : 3.0;
      const dir = kind === 'ring' ? B.side.clone().multiplyScalar(Math.cos(th)).addScaledVector(B.up, Math.sin(th) * 0.9).addScaledVector(B.fwd, uu) : V(s * Math.cos(th), uu, s * Math.sin(th));
      const pos = (q) => { const f = (1 - Math.exp(-drag * q)) / drag; return c0.clone().addScaledVector(dir, sp * f).add(V(0, -0.5 * g * q * q, 0)); };
      const H = pos(ag), M2 = pos(Math.max(0, ag - 0.05)), T = pos(Math.max(0, ag - (willow ? 0.7 : strobe ? 0.02 : 0.3))); // a bright head and a fading tail
      let k = Math.pow(1 - ag / life, 1.2) * (0.75 + 0.25 * Math.sin(ag * 30 + i)); if (strobe) k *= (Math.sin(ag * 38 + i * 2.3) > 0.4 ? 1.6 : 0.04) * smoothstep(0.3, 0.6, ag);
      const c = kind === 'ring' ? P[i % 2] : P[Math.floor(r() * P.length)];
      const sz = willow ? 0.18 : strobe ? 0.3 : 0.24; sparks.push(H.x, H.y, H.z, M2.x, M2.y, M2.z, sz, c[0] * k * 1.3, c[1] * k * 1.3, c[2] * k * 1.3, k); if (!strobe) sparks.push(M2.x, M2.y, M2.z, T.x, T.y, T.z, sz * 0.85, c[0] * k * 0.45, c[1] * k * 0.45, c[2] * k * 0.45, k * 0.6); } });
}
const fwFlash = (a) => { let I = 0; const col = [0, 0, 0]; for (const [db, , , , pal] of FW_STAGES) { const ag = a - db * BEAT; if (ag < 0 || ag > 1.5) continue; const k = Math.exp(-ag / 0.35); I += k; const c = PAL[pal][0]; for (let j = 0; j < 3; j++) col[j] += c[j] * k; } return { I, col }; };

// ---------------------------------------------------------------- build
export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height, exposure: 1.0 });
  const film = new Film(stage, { fps: FPS, exposureScale: 1.0 });
  film.meta = { name: 'slayride', version: 'v16', title: 'SLAY RIDE', samples: 8, mbps: 14, fixShots: ['kill1', 'kill3', 'firework'], test: [119.5, 123.0] }; // read by web/index.html
  const cam = stage.camera; cam.near = 0.04; cam.far = 7000; cam.updateProjectionMatrix(); stage.prevCam.near = 0.04; stage.prevCam.far = 7000;
  const EK = (globalThis.__knobs || {}).envScale || 1;
  stage.envFromScene('night', envScene(), { size: 256 * EK, pos: [0, 0, 0], near: 0.1, far: 500 });
  const ARCH = facadeMaterial({ name: 'arch', wear: 1.7, dirt: 1.8, envMapIntensity: 0.6 }); // v15c (the producer): grimy, rough, battle-worn
  const world = film.addSet('world', new THREE.Group());
  const trench = buildTrench({ material: ARCH }); world.add(trench); const info = trench.userData.info;
  const city = buildCity({ material: ARCH }); world.add(city);
  [trench, city].forEach((g) => g.traverse((o) => { if (o.isMesh) o.userData.noBatch = true; })); // keep per-chunk frustum culling
  const sky = nightSky({ sun: [-0.2, -0.22, 0.95] }); world.add(sky); /* sun behind the viewer: a near-full moon */ const MOON = sky.userData.moonDirs[0].clone();
  // light: moon key (shadow box follows the team), warm fire-glow fills from both walls, cool sky
  const hemi = new THREE.HemisphereLight(0x3a7686, 0x2a1a10, 0.3); world.add(hemi);
  const moon = new THREE.DirectionalLight(0x8fd0e0, 0.72); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 260 }); moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.03; world.add(moon, moon.target);
  const warmL = new THREE.DirectionalLight(0xff9050, 0.3); warmL.position.set(-60, 18, -50); world.add(warmL, warmL.target);
  const warmR = new THREE.DirectionalLight(0xffa060, 0.16); warmR.position.set(60, 22, -70); world.add(warmR, warmR.target);
  const pool = Array.from({ length: 6 }, () => { const l = new THREE.PointLight(0xff7a2a, 0, 80, 1.7); world.add(l); return l; });
  const santaKey = new THREE.SpotLight(0xffd2a8, 0, 6, 0.6, 0.6, 1.5); world.add(santaKey, santaKey.target); // lantern-motivated face light
  // actors
  const sleigh = buildSleigh(); world.add(sleigh);
  const santa = buildSanta(); santa.position.copy(sleigh.userData.seat); sleigh.userData.body.add(santa);
  const deer = Array.from({ length: 8 }, (_, i) => { const d = buildReindeer(i + 1); world.add(d); return d; });
  const fighters = FIGHTERS.map((f) => { const m = buildFighter(f.id); world.add(m); return m; });
  // v16 wreck field (the producer: "more scenes flying through debris"): kill3's ship in pieces, tumbling and burning in the trench
  // air. Each piece is anchored where the team passes it (tp) so the slalom threads them; a quarter cross the lens side.
  const FM = fighterMaterials(); const white = (g0, v) => { const g = boxUV(g0, 0.35); const n = g.attributes.position.count; g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(v), 3)); return g; };
  const wreckGeo = [white(rbox(1.7, 0.08, 1.1, 0.03), 0.95), white(new THREE.CylinderGeometry(0.66, 0.66, 1.1, 16, 1, true, 0, 4.2), 0.85), white(rbox(0.28, 0.28, 2.6, 0.04), 0.55), white(rbox(2.4, 0.16, 0.9, 0.05), 0.9), white(rbox(0.5, 0.35, 0.6, 0.06), 1.0)];
  const HOTM = new THREE.MeshStandardMaterial({ color: 0x2a1c14, roughness: 0.8, metalness: 0.4, emissive: 0xff4a10, emissiveIntensity: 1.6 }); // glowing torn metal reads against the dark
  const WRECK = [], WK = wreckGeo.map((g, k) => { const m = new THREE.InstancedMesh(g, k === 4 ? HOTM : FM.hull, 40); m.count = 0; m.frustumCulled = false; m.castShadow = true; m.userData.noBatch = true; world.add(m); return m; });
  { const r = rng(777); const n = 170; for (let i = 0; i < n; i++) { const kind = i % 5; const fg = i % 4 === 1; const high = !fg && r() < 0.25; // a piece every ~3 m of trench
    const x = fg ? -r.range(2.6, 4.8) : high ? r.range(-6, 6) : r.range(2.6, 9); const y = high ? r.range(4.5, 10) : r.range(-1.6, 4.2);
    WRECK.push({ kind, tp: S.debrisRun - 0.6 + (DUR.debrisRun + 1.4) * (i + r()) / n, x, y, z: r.range(-1.5, 1.5), vy: -r.range(0.8, 3.5), w: [r.range(-4, 4), r.range(-4, 4), r.range(-4, 4)], s: r.range(0.6, 1.5), fire: r() < 0.14, fg, anchor: null }); } }
  const caneFly = sleigh.userData.caneM.clone(); caneFly.emissiveIntensity = 0.5; // canes in flight glow so they read at 60 m
  const canes = CANES.map((c) => { const m = buildCane(caneFly, c.jumbo ? 3.6 : 2.0); m.visible = false; world.add(m); return m; });
  // traces: chains of instanced links, reins as dynamic tubes
  const linkG = new THREE.TorusGeometry(0.034, 0.009, 6, 12).scale(1, 1.6, 1);
  const links = new THREE.InstancedMesh(linkG, sleigh.userData.materials.chrome, 1600); links.count = 0; links.frustumCulled = false; links.userData.noBatch = true; links.castShadow = true; world.add(links);
  const reinM = new THREE.MeshPhysicalMaterial({ color: 0x4a0b10, roughness: 0.5, clearcoat: 0.3 });
  const reins = [0, 1].map(() => { const tb = new DynTube(60, 6, () => 0.011); const m = new THREE.Mesh(tb.geometry, reinM); m.frustumCulled = false; m.userData.noBatch = true; m.castShadow = true; world.add(m); return { tb, m }; });
  // FX sinks
  const beams = new Chunks(40); const hot = new Chunks(500, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })); const fire = new Puffs(4000, { kind: 'fire', gain: 0.6 }), /* FAILURE_MODES: blasts were blown-out white blobs */ smoke = new Puffs(4000, { kind: 'smoke' }), sparks = new Sprites(20000), glows = new Sprites(400, { falloff: 1.6 }), halo = new Sprites(32, { falloff: 4.5 }), chunks = new Chunks(1800);
  world.add(fire, smoke, sparks, glows, chunks, beams, hot, halo); chunks.count = 0; beams.geometry = new THREE.BoxGeometry(1, 0.22, 0.28); // girders
  const fogT = new THREE.FogExp2(new THREE.Color(0.022, 0.045, 0.058), 0.0024), fogA = new THREE.FogExp2(new THREE.Color(0.016, 0.022, 0.045), 0.00045);
  const titleTex = titleTexture();
  // v15 subject-aware motion blur: the team's box rides with the sleigh (or a shot's own subject, e.g. a fighter it chases)
  film.mbPerSample = true;
  const boxOf = (f, c, h) => { const M = new THREE.Matrix4().compose(f.p, f.q, V(1, 1, 1)); const B = M.clone().multiply(new THREE.Matrix4().makeTranslation(...c)).multiply(new THREE.Matrix4().makeScale(...h)); return { matrix: M, boxInv: B.invert() }; };
  film.subject = (t, shot) => shot.subjectAt ? shot.subjectAt(t, shot.base, boxOf) : boxOf(frameAt(t, shot.base), [0, 1.6, -6], [2.4, 2.6, 9.5]);

  // ---- event state (all pure functions of t and the shot's base)
  const caneState = (c, t, base) => {
    if (t < c.tl || t > c.ti + (c.hit ? Math.max(0.25, fid(c.tgt).hit.crash - c.ti) : 0.02)) return null;
    const f0 = frameAt(c.tl, base); const muzzle = local(f0, c.b ? 0.085 : -0.085, 1.72, -2.0); // MUZ: the low canopy frame (v15c)
    let tgt;
    if (typeof c.tgt === 'number') { const ff = fighterFrame(fid(c.tgt), c.ti, base); tgt = ff.p.clone(); if (c.miss) tgt.add(V(c.miss[0], c.miss[1], -15)); }
    else if (c.tgt === 'air') tgt = local(frameAt(c.ti, base), 4, 9, -160);
    else { const fa = frameAt(c.ti, base); tgt = V(-(TR.BASE - 3.5), 9, fa.p.z - 60); }
    const u = clamp((t - c.tl) / (c.ti - c.tl)); const e = u * u * 0.35 + u * 0.65;
    const p = muzzle.clone().lerp(tgt, e); const dir = tgt.clone().sub(muzzle).normalize();
    const side = V().crossVectors(dir, V(0, 1, 0)).normalize(); const up = V().crossVectors(side, dir); const sw = (c.jumbo ? 1.6 : 0.9) * Math.sin(u * Math.PI); const a = t * 9 + c.tl;
    p.addScaledVector(side, Math.cos(a) * sw).addScaledVector(up, Math.sin(a) * sw);
    let hq = null; if (c.hit && t > c.ti) { const ff = fighterFrame(fid(c.tgt), t, base); p.copy(ff.p).addScaledVector(ff.R, -3.1).addScaledVector(ff.F, -1.9).addScaledVector(ff.U, -0.8); // hooked over the wing: the shaft hangs below it
      const X = ff.F.clone().negate(), Y = ff.U.clone(), Z = V().crossVectors(X, Y); hq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)); }
    return { p, dir, spin: (t - c.tl) * 17, u, hq };
  };
  const boltState = (b, t, base) => { if (t < b.tf || t > b.ti) return null; const F = fid(b.f); if (!fighterAlive(F, b.tf)) return null;
    const ff = fighterFrame(F, b.tf, base); const gun = ff.p.clone().addScaledVector(ff.R, b.gun ? 0.13 : -0.13).addScaledVector(ff.U, -0.66).addScaledVector(ff.F, -6.0); // v16: the ventral tail turret
    const fe = frameAt(b.ti, base); const end = b.hitSleigh ? local(fe, b.hx, b.hy, b.hz) : V(clamp(fe.p.x + b.dx + b.side * 7, -(TR.BASE - 3), TR.BASE - 3), Math.max(1.5, fe.p.y + b.dy), fe.p.z + 10);
    const u = (t - b.tf) / (b.ti - b.tf); return { p: gun.clone().lerp(end, u), dir: end.clone().sub(gun).normalize(), end }; };
  // blasts: candy misses into walls/air, fighter hits and crashes, bolt impacts
  const BL = [];
  for (const c of CANES) { if (c.hit) continue;
    if (c.tgt === 'wallL') BL.push({ t0: c.ti, pos: (base) => caneState(c, c.ti, base).p, R: 5.5, candy: true, seed: 11 });
    else BL.push({ t0: c.ti, pos: (base) => caneState(c, c.ti, base).p, R: c.tgt === 'air' ? 2.5 : 3.2, candy: true, seed: 20 + BL.length, small: c.tgt === 'air' }); }
  for (const f of FIGHTERS) { BL.push({ t0: f.hit.crash, fighterKill: f.id !== 1, pos: (base) => fighterFrame(f, f.hit.crash - 1e-3, base).p, R: f.id === 1 ? 14 : f.hit.crashTo === 'gantry' ? 10 : 8.5, candy: f.id === 1, seed: 50 + f.id, firework: f.id === 1, v: f.id === 1 ? [0, 0, 0] : [0, 0, -35] });
    if (f.id !== 1) BL.push({ t0: f.hit.t, pos: (base) => fighterFrame(f, f.hit.t, base).p, R: 2.2, candy: true, seed: 60 + f.id, small: true, v: [0, 0, -80] }); } // the hit flash rides with the fighter
  for (const b of BOLTS) BL.push({ t0: b.ti, pos: (base) => { const st = boltState(b, b.ti - 1e-4, base); return st ? st.end : null; }, R: b.hitSleigh ? 1.2 : 1.4, candy: false, seed: b.seed, small: true, hull: b.hitSleigh, v: b.hitSleigh ? [0, 0, -40] : null }); // hull hits: a spray of sparks shed off the plating
  film.blasts = BL;

  const fr = {}, tmpQ = new THREE.Quaternion();
  film.everyFrame((ctx) => {
    const { t, shot } = ctx; const base = shot.base || 0; const scan = !!globalThis.__cfScan;
    ARCH.userData.uniforms.uGTime.value = t; ARCH.userData.uniforms.uGLit.value = shot.lit ?? 1; smoke.material.uniforms.uGain.value = shot.smokeGain ?? 1; smoke.material.uniforms.uNear.value = fire.material.uniforms.uNear.value = shot.puffNear ?? 0; sky.material.uniforms.uTime.value = t; const md = shot.moonDir || MOON; sky.material.uniforms.uMoonDir.value[0].copy(md); sky.material.uniforms.uSunDir.value.copy(md).negate().add(V(0.18, 0.12, 0)).normalize(); // the moon is framed per shot, lit from behind the viewer (near full)
    const camNow = shot.cam(ctx.u, ctx.lt, ctx).pos;
    // ---- the team
    frameAt(t, base, fr); sleigh.position.copy(fr.p); sleigh.quaternion.copy(fr.q);
    const vNow = speed(t); const gal = t * 2.35;
    for (let k = 0; k < 4; k++) { const f = frameAt(t + (4.4 + k * 2.7) / vNow, base);
      const wv = TEAM_WAVE(t, k); // v15c (the producer): the team flies in a wave: a swell runs back down the column, each pair rising and pitching on it
      for (const sx of [-1, 1]) { const d = deer[k * 2 + (sx > 0 ? 1 : 0)]; d.position.copy(local(f, sx * 0.62, 1.38 + wv.y, 0)); d.quaternion.copy(f.q); tmpQ.setFromAxisAngle(V(1, 0, 0), wv.pitch); d.quaternion.multiply(tmpQ);
        poseReindeer(d, { phase: gal + k * 0.17 + (sx > 0 ? 0.09 : 0), t, stretch: 0.65, effort: 1, look: 0.05 * Math.sin(t * 0.7 + k), earsBack: 0.7 }); } }
    // sleigh: launcher, lever, stick, firing
    const deploy = smoothstep(E('deploy', 0.12), E('deploy', 0.62), t);
    const LV = clamp((t - E('lever', 0.35)) / (E('lever', 0.6) - E('lever', 0.35))) * 5; const leverK = (Math.min(4, Math.floor(LV)) + smoothstep(0, 0.35, LV - Math.min(4, Math.floor(LV)))) / 5; /* v16: ratcheted in five clicks */ const recoil = [0, 0], flash = [0, 0]; let press = 0;
    for (const c of CANES) { const a = t - c.tl; if (a >= -0.12 && a < 0.4) { if (a >= 0) { recoil[c.b] = Math.max(recoil[c.b], Math.exp(-a / 0.09)); flash[c.b] = Math.max(flash[c.b], Math.exp(-a / 0.07)); }
      press = Math.max(press, a < 0 ? smoothstep(-0.12, 0, a) : Math.exp(-a / 0.12)); } }
    const idx = (a) => { if (a <= 0) return 0; if (a >= 0.26) return 1; const x = a / 0.26 - 1; return 1 + 2.2 * x * x * x + 1.2 * x * x; }; // v16: the drum indexes a chamber with a detent overshoot, it does not jump
    const drum = (CANES.reduce((acc, c) => acc + idx(t - c.tl - 0.09), 0) + idx(t - E('magazine', 0.3)) + idx(t - E('magazine', 0.52))) * (TAU / 6);
    const leverK0 = leverK; poseSleigh(sleigh, { t, deploy, pitch: 0.06 + 0.1 * smoothstep(S.aim, E('aim', 0.6), t), recoil, flash, glow: 1 + 0.15 * Math.sin(t * 13), lever: leverK, stick: [0.15 * press, 0], press, drum });
    sleigh.userData.cowlLight.intensity = 1.6 * (1 + 0.15 * Math.sin(t * 13)) + 25 * Math.max(flash[0], flash[1]);
    // Santa
    const reinSnap = Math.exp(-(((t - E('santaCU', 0.55)) / 0.12) ** 2)) + Math.exp(-(((t - E('santaCU', 0.72)) / 0.1) ** 2)) * 0.7;
    const laugh = bump(t, E('laugh', 0.05), E('laugh', 0.95), 0.25) + 0.7 * bump(t, E('moon', 0.35), E('moon', 0.9), 0.3) + 0.5 * bump(t, E('kill1', 0.75), E('kill1', 1.0), 0.15) + 0.6 * bump(t, S.fireworkLow + 0.4, S.moon + 0.6, 0.3);
    const onLever = bump(t, E('lever', 0.1), E('lever', 0.95), 0.12);
    sleigh.updateMatrixWorld(true); santa.updateMatrixWorld(true); // contacts measured, not eyeballed: the glove goes to the real grip and the real knob
    const stickP = santa.worldToLocal(sleigh.userData.stick.localToWorld(V(0, 0.15, 0))).add(V(0, 0.035, 0.01)); const leverP = santa.worldToLocal(sleigh.userData.lever.localToWorld(V(0, 0.205, 0))).add(V(0, 0.035, 0.01));
    const handR = stickP.clone().lerp(leverP, onLever); handR.y += 0.015 * press;
    const handL = V(-0.14, 0.42 + 0.12 * reinSnap, -0.45 - 0.08 * reinSnap);
    const lookYaw = 0.3 * Math.sin(t * 0.4) * (1 - bump(t, S.aim, S.finalShot + 1, 0.3)) - 0.25 * bump(t, S.magazine, S.magazine + DUR.magazine, 0.3);
    poseSanta(santa, { t, lean: -0.3 * Math.sin(fr.roll) * (1 - bump(t, S.dodge + 0.9, S.dodge + 2.5, 0.3)) * (1 - 0.75 * bump(t, S.wallRun - 0.4, S.wallRun + DUR.wallRun + 0.2, 0.5)), /* wrapped: after the barrel roll the roll is -2pi (FAILURE_MODES) */ pitch: -0.05 + 0.08 * bump(t, S.aim, S.finalShot + 1, 0.3) + 0.2 * bump(t, S.crossfire, S.crossfire + DUR.crossfire, 0.25), twist: 0.08 * Math.sin(t * 0.6), laugh: clamp(laugh), look: { yaw: lookYaw, pitch: -0.05 - 0.15 * bump(t, S.lever, S.deploy, 0.3) + 0.3 * bump(t, S.fireworkLow - 0.3, S.moon, 0.3) }, handL, handR, wind: 1 });
    // fighters
    FIGHTERS.forEach((f, i) => { const m = fighters[i]; const alive = fighterAlive(f, t); m.visible = alive; if (!alive) return; const ff = fighterFrame(f, t, base); m.position.copy(ff.p); m.quaternion.copy(ff.q);
      const thr = 1 + 0.15 * Math.sin(t * 40 + i); m.userData['plume-1'].scale.set(1, 1, thr); m.userData['plume1'].scale.set(1, 1, thr);
      const dead = !!f.hit && t > f.hit.t + 0.08; m.userData.glowMeshes.forEach((g) => (g.visible = !dead)); m.userData['plume-1'].visible = m.userData['plume1'].visible = !dead; }); // v16: a hit ship's engines die (no bloom disc tumbling at the lens)
    // canes in flight
    CANES.forEach((c, i) => { const s = caneState(c, t, base); const m = canes[i]; m.visible = !!s && s.p.distanceTo(camNow) > (c.jumbo ? 16 : 12); if (!m.visible) return; /* v16b: no striped ring filling the lens at launch */ m.position.copy(s.p); m.scale.setScalar(s.hq ? 1.7 : 1); if (s.hq) { m.quaternion.copy(s.hq); return; } /* hooked: bigger, so the payoff reads */ m.quaternion.setFromUnitVectors(V(0, 1, 0), s.dir); tmpQ.setFromAxisAngle(V(0, 0, 1), s.spin); m.quaternion.multiply(tmpQ); });
    // moon shadow box follows the team; the face light rides with the sleigh
    moon.position.copy(fr.p).addScaledVector(MOON, 120); moon.target.position.copy(fr.p); moon.target.updateMatrixWorld();
    santaKey.position.copy(local(fr, 0.9, 2.5, -1.4)); santaKey.target.position.copy(local(fr, -0.28, 1.8, 0.98)); santaKey.target.updateMatrixWorld(); { const fw = fwFlash(t - fid(1).hit.t); const lit = shot.name === 'fireworkLow' || shot.name === 'firework'; santaKey.intensity = (shot.faceLight ?? 0) * (lit ? 0.5 + 2.2 * fw.I : 1);
      if (lit && fw.I > 0.02) santaKey.color.setRGB(fw.col[0] / fw.I / 4.4, fw.col[1] / fw.I / 4.4, fw.col[2] / fw.I / 4.4); else santaKey.color.set(0xffd2a8); }
    { const on = shot.name === 'debrisRun'; WK.forEach((m) => (m.count = 0)); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      for (const w of WRECK) { const a = t - w.tp; w.on = on && Math.abs(a) < 2.5; if (!w.on) continue; if (!w.anchor || w.anchor.base !== base) { const fa = frameAt(w.tp, base); w.anchor = { base, p: fa.p, F: fa.F, v: 0.86 * speed(w.tp) }; }
        w.p = w.anchor.p.clone().add(V(w.x, w.y + w.vy * a, w.z)).addScaledVector(w.anchor.F, w.anchor.v * a); /* the wreck still carries the dead ship's speed: it drifts past us, it does not flash past */ q.setFromEuler(e.set(w.w[0] * t, w.w[1] * t, w.w[2] * t)); if (w.p.distanceTo(camNow) < 4.5) continue; m4.compose(w.p, q, V(w.s, w.s, w.s)); const M = WK[w.kind]; M.setMatrixAt(M.count++, m4); }
      WK.forEach((m) => (m.instanceMatrix.needsUpdate = true)); }
    if (scan) { pool.forEach((l) => (l.intensity = 0)); return; } // the batcher's timeline scan: no traces, no FX (never batched)
    // reins: Santa's left fist to the lead pair's bridles
    santa.updateMatrixWorld(true); const fist = V(); santa.userData.arms.L.hand.getWorldPosition(fist);
    reins.forEach((r, i) => { const d = deer[6 + i]; d.updateMatrixWorld(true); const head = d.userData.head.localToWorld(V((i ? -1 : 1) * 0.09, -0.04, -0.27));
      const pts = []; for (let k = 0; k <= 12; k++) { const u = k / 12; pts.push(fist.clone().lerp(head, u).addScaledVector(fr.U, -Math.sin(u * Math.PI) * 0.35 * (1 - 0.6 * reinSnap))); } r.tb.update(pts); });
    // chains: sleigh nose anchors -> each column's harness rings (outer and inner chain per column)
    { let n = 0; const m4 = new THREE.Matrix4(), pa = V(), pb = V(), dir = V(), q = new THREE.Quaternion(), sc = V(1, 1, 1);
      sleigh.updateMatrixWorld(true); const anchors = sleigh.userData.anchors.map((a) => sleigh.localToWorld(a.clone()));
      for (const [ci, sx] of [[0, -1], [1, 1]]) { const rings = []; for (let k = 0; k < 4; k++) { const d = deer[k * 2 + (sx > 0 ? 1 : 0)]; d.updateMatrixWorld(true); rings.push(d.userData.rings.map((r) => r.getWorldPosition(V()))); }
        for (const pick of [0, 1]) { const line = [anchors[ci], ...rings.map((r) => r[pick])];
          for (let j = 0; j < line.length - 1; j++) { pa.copy(line[j]); pb.copy(line[j + 1]); const L = pa.distanceTo(pb); const nL = Math.max(2, Math.floor(L / 0.085));
            for (let i = 0; i < nL && n < 1600; i++) { const u = (i + 0.5) / nL, u2 = (i + 1) / nL; const p = pa.clone().lerp(pb, u).addScaledVector(fr.U, -Math.sin(u * Math.PI) * 0.04 * L); const p2 = pa.clone().lerp(pb, u2).addScaledVector(fr.U, -Math.sin(u2 * Math.PI) * 0.04 * L);
              dir.copy(p2).sub(p).normalize(); q.setFromUnitVectors(V(0, 1, 0), dir); tmpQ.setFromAxisAngle(V(0, 1, 0), (i % 2) * Math.PI / 2); q.multiply(tmpQ); m4.compose(p, q, sc); links.setMatrixAt(n++, m4); } } } }
      links.count = n; links.instanceMatrix.needsUpdate = true; }
    // ---- FX
    fire.begin(); smoke.begin(); sparks.begin(); glows.begin(); chunks.begin(); beams.begin(); hot.begin(); halo.begin();
    const sinks = { fire, smoke, sparks, chunks, hot }; const lights = [];
    for (const f of info.fires) { const fp = V(...f.p); const d = fp.distanceTo(camNow); if (d > 520) continue; const k = burn(f, t, sinks); lights.push({ p: V(f.p[0] - Math.sign(f.p[0]) * 2.5, f.p[1] + 1.5, f.p[2]), I: 420 * k, c: 0xff7a2a, d }); }
    for (const f of info.plumes) { const fp = V(...f.p); if (fp.distanceTo(camNow) > 1400) continue; burn(f, t, sinks, { rate: 7, smokeRate: 3 }); }
    { const F2 = fid(2); const tc = F2.hit.crash; const a = t - tc; if (a > 0 && a < 7) { const cp = crashPoint(F2, base); // the gantry comes down, burning
      for (let i = 0; i < 26; i++) { const r = rng(9100 + i * 17); const off = V(r.range(-11, 11), r.range(-7, 2), r.range(-6, 6)); const v = V(r.range(-4, 4), r.range(-11, 3), r.range(-4, 2)); // v15c: bigger, more, thrown down hard (they must cross the team's path in debris)
        const y0 = cp.y + off.y; let y = y0 + v.y * a - 4.9 * a * a; const land = y < 0.6; if (land) y = 0.6; const ae = land ? (v.y + Math.sqrt(v.y * v.y + 19.6 * (y0 - 0.6))) / 9.8 : a;
        const x = cp.x + off.x + v.x * ae, z = cp.z + off.z + v.z * ae; const sz = r.range(2.4, 5.5); const w = [r.range(-3, 3), r.range(-3, 3), r.range(-3, 3)];
        if (Math.hypot(x - camNow.x, y - camNow.y, z - camNow.z) < 4) continue; beams.push(x, y, z, sz, w[0] * ae + r() * 6, w[1] * ae, w[2] * ae + r() * 6, 0.16, 0.1, 0.07);
        if (i % 2 === 0 && a < 5) for (let k = 0; k < 3; k++) { const rr = rng(i * 131 + k * 7 + Math.floor(t * 20)); fire.push(x + rr.range(-0.6, 0.6), y + 0.4 + k * 0.4, z + rr.range(-0.6, 0.6), 0.7 + 0.3 * rr(), rr() * 6.3, 0.3, rr() * 40, 1.1, 1, 1, 1, 0.8 * (1 - a / 5)); } } } }
    { const F3 = fid(3); const a = t - F3.hit.crash; if (a > 0 && a < 6.5) { const cp = crashPoint(F3, base); const fade = 1 - smoothstep(4, 6.5, a); // v16b: a standing fireball, not a fog
      for (let i = 0; i < 40; i++) { const r = rng(7300 + i * 29); const life = 0.8 + 0.7 * r(); const q = a + r() * life; const ph = q % life, cyc = Math.floor(q / life); const rr = rng(7300 + i * 29 + cyc * 977); const u = ph / life;
        const x = cp.x + rr.range(-5, 5), z = cp.z + rr.range(-6, 6), y = 0.8 + u * (4 + 3 * rr()) + rr() * 2; const sz = (2.2 + 3.2 * rr()) * (0.6 + 0.9 * u); const al = smoothstep(0, 0.12, u) * (1 - u) * fade;
        if (Math.hypot(x - camNow.x, y - camNow.y, z - camNow.z) > 4) fire.push(x, y, z, sz, rr() * 6.3, ph, rr() * 40, 1.35 * (1 - 0.6 * u), 1, 1, 1, al); }
      for (let i = 0; i < 18; i++) { const r = rng(7700 + i * 31); const life = 2.4 + r(); const q = a + r() * life; const ph = q % life, cyc = Math.floor(q / life); const rr = rng(7700 + i * 31 + cyc * 613); const u = ph / life;
        smoke.push(cp.x + rr.range(-4, 4) + u * 3, 6 + u * 16, cp.z + rr.range(-5, 5) + u * 8, 4 + 7 * u, rr() * 6.3, ph, rr() * 50, 0.6 * (1 - u), 0.05, 0.048, 0.046, 0.65 * smoothstep(0, 0.15, u) * (1 - u) * fade); }
      lights.push({ p: cp.clone().add(V(0, 4, 0)), I: 2600 * fade * (0.85 + 0.15 * Math.sin(t * 23)), c: 0xff7a2a, d: 0 }); } }
    { const cz = camNow.z; for (let c = Math.floor((cz - 260) / 25); c <= Math.floor((cz + 40) / 25); c++) for (let i = 0; i < 7; i++) { const r = rng(c * 977 + i * 13 + 5); // ambient debris drifting in the trench air
      const yr = 40, y = 2 + ((r() * yr - t * r.range(0.6, 2.2)) % yr + yr) % yr; const x = r.range(-17, 17) + Math.sin(t * 0.3 + i) * 0.5, z = c * 25 + r() * 25; const sz = r.range(0.05, 0.32); const k = r.range(0.06, 0.2);
      chunks.push(x, y, z, sz, r() * 6 + t * r.range(-2, 2), r() * 6 + t * r.range(-2, 2), r() * 6, k, k * 0.95, k * 0.9); } }
    // v16 speed dust (the producer: "the effect of speed"): fine ash fixed in the trench air, each mote a short streak along the
    // flight line, so the camera tears through it (not above the city, not in shots that turn it off)
    if (shot.dust !== false && camNow.y < 80) { const cz = camNow.z, cy = camNow.y; for (let c = Math.floor((cz - 60) / 8); c <= Math.floor((cz + 16) / 8); c++) for (let yc = Math.floor((cy - 8) / 8); yc <= Math.floor((cy + 8) / 8); yc++) for (let i = 0; i < 16; i++) {
      const r = rng(c * 7919 + yc * 104729 + i * 31 + 17); const p = V(r.range(-TR.BASE + 1, TR.BASE - 1), yc * 8 + r() * 8, c * 8 + r() * 8); const d = p.distanceTo(camNow); if (d < 0.8 || d > 45) continue;
      const k = (0.05 + 0.1 * r()) * (shot.name === 'debrisRun' ? 2.2 : 1) * smoothstep(0.8, 2.5, d) * (1 - smoothstep(25, 45, d)); sparks.push(p.x, p.y, p.z, p.x, p.y, p.z + 0.5, 0.012 + 0.02 * r(), 0.55 * k, 0.62 * k, 0.7 * k, k); } }
    if (shot.name === 'debrisRun') for (let i = 0; i < 420; i++) { const r = rng(5150 + i * 37); const tp = S.debrisRun - 0.6 + (DUR.debrisRun + 1.4) * r(); const a = t - tp; if (Math.abs(a) > 2) continue; // shrapnel between the big pieces
      const fa = frameAt(tp, base).p; const side = r() < 0.3 ? -1 : 1; const x = fa.x + side * r.range(1.8, 9), y = fa.y + r.range(-2, 7) - 1.5 * a, z = fa.z + r.range(-2, 2) - 0.86 * speed(tp) * a; const sz = r.range(0.08, 0.45); const k = r.range(0.12, 0.3);
      chunks.push(x, y, z, sz, r() * 6 + t * r.range(-6, 6), r() * 6 + t * r.range(-6, 6), r() * 6, k, k * 0.97, k * 0.95); }
    for (const w of WRECK) { const dc = w.on ? w.p.distanceTo(camNow) : 1e9; if (dc > 70 || dc < 6) continue; /* no fire or smoke in front of the lens */ const p = w.p; // burning pieces: flames, a smoke trail, embers
      if (w.fire) for (let k = 0; k < 2; k++) { const rr = rng(Math.floor(w.tp * 1000) + k * 7 + Math.floor(t * 24) * 131); fire.push(p.x + rr.range(-0.5, 0.5), p.y + 0.3 + k * 0.35, p.z + rr.range(-0.5, 0.5), 0.6 + 0.4 * rr(), rr() * 6.3, 0.3, rr() * 40, 1.1, 1, 1, 1, 0.8); }
      for (let k = 0; k < 3; k++) { const rr = rng(Math.floor(w.tp * 977) + k * 13); const ag = (t * 1.3 + rr()) % 1.2; smoke.push(p.x, p.y + 0.6 + ag * 2.5, p.z + ag * 3, 0.9 + ag * 1.5, rr() * 6.3, ag, rr() * 50, (w.fire ? 0.5 : 0.1) * (1 - ag), 0.07, 0.066, 0.064, 0.28 * (1 - ag / 1.2)); }
      for (let k = 0; k < 10; k++) { const rr = rng(Math.floor(w.tp * 733) + k * 17); const ag = (t * 2 + rr()) % 1; const e0 = V(p.x + rr.range(-0.6, 0.6), p.y + ag * 3, p.z + ag * 5); const kk = (1 - ag) * 0.8; sparks.push(e0.x, e0.y, e0.z, e0.x, e0.y - 0.1, e0.z + 0.3, 0.035, 3.4 * kk, 1.4 * kk, 0.4 * kk, kk); } }
    for (const b of BL) { const a = t - b.t0; if (a < -0.01 || a > 7) continue; const p = b.pos(base); if (!p || p.distanceTo(camNow) > 900) continue;
      const e = { t0: b.t0, p: [p.x, p.y, p.z], R: b.R, seed: b.seed, candy: b.candy, v: b.v || [0, 0, 0], nFire: b.hull ? 2 : b.small ? 7 : b.firework ? 34 : 18, nSmoke: b.hull ? 1 : b.small ? 3 : b.firework ? 8 : 14, nSparks: b.hull ? 110 : b.firework ? 260 : b.small ? 24 : 90, nChunks: b.hull ? 4 : b.small ? 12 : b.firework ? 16 : b.fighterKill ? 90 : 40, nBig: b.fighterKill ? 14 : b.firework ? 3 : 0, tone: b.fighterKill || b.firework ? [0.42, 0.43, 0.45] : null, smoke: b.firework ? 0.15 : 1 };
      const I = explode(e, t, sinks); lights.push({ p, I: (b.small ? 500 : 1700) * I * (b.firework ? 3 : 1), c: b.candy ? 0xffb090 : 0x9fc8ff, d: p.distanceTo(camNow) * 0.5 });
      if (b.firework && a > 0) { fireworkShow(e, a, sparks, glows, FWB, halo); for (const [db, off, , , pal] of FW_STAGES) { const ag = a - db * BEAT; if (ag < 0 || ag > 1.5) continue; const c = PAL[pal][0]; // every shell lights the sky
        lights.push({ p: p.clone().addScaledVector(FWB.side, off[0]).addScaledVector(FWB.up, off[1]), I: 9000 * Math.exp(-ag / 0.35), c: new THREE.Color(c[0] / 4.4, c[1] / 4.4, c[2] / 4.4).getHex(), d: 0 }); } } }
    // cane trails: red/white glitter along the recent path; a soft glow on the cane
    for (const c of CANES) { if (t < c.tl || t > c.ti + 0.6) continue; const now = caneState(c, Math.min(t, c.ti), base); if (!now) continue;
      const nk = smoothstep(4, 14, now.p.distanceTo(camNow)); if (t < c.ti && nk > 0) glows.push(now.p.x, now.p.y, now.p.z, now.p.x, now.p.y, now.p.z, c.jumbo ? 1.4 : 1.1, 1.3 * nk, 0.45 * nk, 0.4 * nk, 0.7 * nk); /* v16b: smaller, the tracer carries it */
      if (t < c.ti) { const bk = caneState(c, Math.max(c.tl, t - 0.14), base); if (bk) { const d0 = Math.min(now.p.distanceTo(camNow), bk.p.distanceTo(camNow)), tk = smoothstep(4, 12, d0); const J = c.jumbo ? 1.7 : 1; // v16b tracer (director: "Santa's fire does not read as his")
          sparks.push(now.p.x, now.p.y, now.p.z, bk.p.x, bk.p.y, bk.p.z, 0.34 * J, 4.2 * tk, 0.45 * tk, 0.35 * tk, tk); sparks.push(now.p.x, now.p.y, now.p.z, bk.p.x, bk.p.y, bk.p.z, 0.12 * J, 4.6 * tk, 4.4 * tk, 4.2 * tk, tk); } }
      { const a = t - c.tl; if (a >= 0 && a < 0.09) { const m0 = caneState(c, c.tl, base); if (m0) { const k = 1 - a / 0.09; glows.push(m0.p.x, m0.p.y, m0.p.z, m0.p.x, m0.p.y, m0.p.z, c.jumbo ? 2.2 : 1.3, 4.5 * k, 2.8 * k, 1.2 * k, k); } } } // warm muzzle flash
      for (let i = 0; i < 70; i++) { const tb = t - i * 0.012; if (tb < c.tl || tb > c.ti) continue; const s2 = caneState(c, tb, base); if (!s2) continue; const age = t - tb; const r = rng(i * 97 + Math.floor(tb * 83) + c.tl * 1000);
        const k = 0.55 * Math.exp(-age / 0.25) * smoothstep(3, 9, s2.p.distanceTo(camNow)); const white = r() < 0.5; sparks.push(s2.p.x + r.range(-0.5, 0.5), s2.p.y + r.range(-0.5, 0.5) - age * 2, s2.p.z, s2.p.x, s2.p.y + 0.05, s2.p.z + 0.2, 0.09 + 0.07 * r(), (white ? 2.6 : 3.2) * k, (white ? 2.5 : 0.3) * k, (white ? 2.4 : 0.25) * k, k); } }
    // blaster bolts
    for (const b of BOLTS) { const s2 = boltState(b, t, base); if (!s2) continue; const tail = s2.p.clone().addScaledVector(s2.dir, -12); const core = s2.p.clone().addScaledVector(s2.dir, -5);
      const bk = smoothstep(1.5, 8, s2.p.distanceTo(camNow)); sparks.push(s2.p.x, s2.p.y, s2.p.z, tail.x, tail.y, tail.z, 0.3, 0.5 * bk, 1.4 * bk, 5.5 * bk, bk); sparks.push(s2.p.x, s2.p.y, s2.p.z, core.x, core.y, core.z, 0.1, 5 * bk, 5.6 * bk, 6 * bk, bk);
      { const a = t - b.tf; if (a < 0.07) { const ff = fighterFrame(fid(b.f), t, base); const q = ff.p.clone().addScaledVector(ff.R, b.gun ? 0.13 : -0.13).addScaledVector(ff.U, -0.66).addScaledVector(ff.F, -6.0); const k = 1 - a / 0.07; glows.push(q.x, q.y, q.z, q.x, q.y, q.z, 1.4, 1.5 * k, 2.4 * k, 4 * k, k); } } /* muzzle flash at the turret */ glows.push(s2.p.x, s2.p.y, s2.p.z, s2.p.x, s2.p.y, s2.p.z, 1.6, 0.25 * bk, 0.5 * bk, 1.1 * bk, 0.8 * bk); // no bolt glare right at the lens
      lights.push({ p: s2.p, I: 110, c: 0x6fb0ff, d: s2.p.distanceTo(camNow) * 2 }); } /* v16b: 110 (300 turned the antlers to neon) */
    // fighter engine glows
    FIGHTERS.forEach((f, i) => { if (!fighterAlive(f, t) || (f.hit && t > f.hit.t + 0.08)) return; const m = fighters[i]; m.updateMatrixWorld(true); for (const e of m.userData.engines) { const w = e.clone().applyMatrix4(m.matrixWorld); const gk = smoothstep(5, 16, w.distanceTo(camNow)); if (gk > 0) glows.push(w.x, w.y, w.z, w.x, w.y, w.z, 0.3, 0.2 * gk, 0.45 * gk, 1.6 * gk, 0.8 * gk); } }); // nozzle-sized blue cores (FAILURE_MODES 75; v15c a third the radius)
    // the team's magic: golden glitter shed from the runners and the hooves
    for (let i = 0; i < 160; i++) { const tb = t - i / 130; const r = rng(Math.floor(tb * 130) * 7 + 3); const age = t - tb; const f = frameAt(tb, base);
      const src = r() < 0.5 ? local(f, (r() < 0.5 ? -0.8 : 0.8), 0.05, r.range(-1.5, 2.2)) : local(f, r.range(-0.8, 0.8), 0.2, -r.range(4, 13)); const k = 0.5 * Math.exp(-age / 0.5) * (r() < 0.15 ? 2 : 1);
      src.add(V(r.range(-1, 1), -1.2 - r() * 1.5, r.range(-1, 1)).multiplyScalar(age));
      sparks.push(src.x, src.y, src.z, src.x, src.y + 0.04, src.z + 0.25 * (1 + age), 0.028 + 0.03 * r(), 2.6 * k, 1.9 * k, 0.9 * k, k); }
    fire.end(); smoke.end(); sparks.end(); glows.end(); chunks.end(); beams.end(); hot.end(); halo.end();
    lights.sort((a, b) => b.I / (1 + b.d * 0.02) - a.I / (1 + a.d * 0.02));
    pool.forEach((l, i) => { const L = lights[i]; if (!L) { l.intensity = 0; return; } l.position.copy(L.p); l.intensity = L.I; l.color.set(L.c); });
  });

  // ---------------------------------------------------------------- camera rigs
  const rollFor = (pos, look, up) => { const f = look.clone().sub(pos).normalize(); let r0 = V().crossVectors(f, V(0, 1, 0)); if (r0.lengthSq() < 1e-6) r0 = V(1, 0, 0); r0.normalize(); const u0 = V().crossVectors(r0, f); return Math.atan2(-up.dot(r0), up.dot(u0)); };
  const shake = (t, amp, seed = 1, f = 9) => V(snoise1(t * f, seed) + 0.5 * snoise1(t * f * 2.3, seed + 5), snoise1(t * f, seed + 1) + 0.5 * snoise1(t * f * 2.1, seed + 6), snoise1(t * f, seed + 2)).multiplyScalar(amp);
  const out = (pos, look, up, lens, focus, ap = 0) => ({ pos, look, lens, roll: up ? rollFor(pos, look, up) : 0, focus: focus ?? pos.distanceTo(look), aperture: ap });
  const tilt = (pos, look, r) => V(0, 1, 0).applyAxisAngle(look.clone().sub(pos).normalize(), r);
  // mounted on the sleigh: offsets in sleigh space (x right, y up, z back); the camera rolls with the sleigh
  const mount = (off, lookOff, lens, { roll = 0, sh = 0.012, shf = 9, focus = null, move = null } = {}) => (u, lt, ctx) => {
    const t = ctx.shot.clock ? ctx.shot.clock(lt) : S[ctx.shot.name] + lt; const f = frameAt(t, ctx.shot.base); const o = move ? move(u, off) : off;
    const pos = local(f, ...o).add(shake(t, sh, 3, shf)); const look = local(f, ...lookOff).add(shake(t, sh * 0.6, 7, shf)); const up = f.U.clone().applyAxisAngle(f.F, -roll);
    return out(pos, look, up, lens, typeof focus === 'function' ? focus(u) : focus); };
  // in world axes relative to the sleigh's position (does not roll with it)
  const chase = (offFn, lookFn, lens, { roll = () => 0, sh = 0.03 } = {}) => (u, lt, ctx) => { const t = S[ctx.shot.name] + lt; const f = frameAt(t, ctx.shot.base);
    const pos = f.p.clone().add(offFn(u, t, f)).add(shake(t, sh, 11, 6)); const look = lookFn(u, t, f); return out(pos, look, tilt(pos, look, roll(u)), lens, pos.distanceTo(f.p)); };

  // ---------------------------------------------------------------- shots
  const baseFor = (name, zStart) => sOf(S[name]) + zStart; // the sleigh starts the shot at trench z = zStart
  const LOOK = { fog: fogT, env: 'night', envIntensity: 0.55, exposure: 0.64, bloom: [0.32, 0.45, 0.9], mist: 0.045, shutter: 0.5, samples: 1, sets: ['world'], grade: { lift: [0.0, 0.012, 0.022], gain: [0.97, 1.0, 1.03], sat: 1.04, contrast: 1.2, vignette: 0.42, grain: 0.034 } }; // v15c: darker, harder // v15c: teal shadows and sky light, orange only from fire (FM 64)
  // v16 (the producer: "sync camera movement to the track"): on every strong accent of the music the camera kicks, a 4 % lens punch and
  // a small angular jolt that decays in ~90 ms; screen time, so slow-motion shots still kick on the beat. kick: 0 turns it off
  const kickAt = (tf) => { let a = 0; for (const [h, st] of MUSIC_HITS) { const d = tf - h; if (d >= 0 && d < 0.5) a = Math.max(a, st * Math.exp(-d / 0.09)); } return a; };
  const shot = (name, zStart, o) => { const cam0 = o.cam, kk = o.kick ?? 1; const cam = (u, lt, ctx) => { const c = cam0(u, lt, ctx); const tf = S[name] + lt; const a = kk * kickAt(tf); if (a < 0.01) return c;
      const d = c.pos.distanceTo(c.look); return Object.assign({}, c, { look: c.look.clone().add(shake(tf, 0.006 * a * d, 41, 24)), lens: c.lens * (1 + 0.04 * a) }); };
    return film.shot(Object.assign({}, LOOK, { name, dur: DUR[name], base: baseFor(name, zStart) }, o, { cam })); };

  // 1 open: high in the night above the trench, the moon; tilt and crane down into the canyon as the squadron screams past
  { const b = baseFor('open', -330); const fp = fighterFrame(fid(3), E('open', 0.78), b).p;
    shot('open', -330, { fadeIn: 1.2, cam: (u, lt) => { const t = S.open + lt; const k = smoothstep(0, 1, u); const kk = Math.pow(k, 1.4);
      const pos = V(lerp(6, 4, kk), lerp(95, 7, kk), fp.z + lerp(70, 28, k)).add(shake(t, 0.05, 2, 3)); const lk = V(lerp(30, 0, kk), lerp(120, 9, Math.pow(k, 0.8)), lerp(fp.z - 160, fp.z - 260, k));
      return out(pos, lk, tilt(pos, lk, 0.12 * (1 - k) - 0.05), lerp(28, 20, k)); } }); }
  // 2 floor: on the deck looking back up the trench; glitter on the horizon, the team roars over; whip after them
  { const b = baseFor('floor', -260); const tp = E('floor', 0.42); const fp = frameAt(tp, b).p; const cp = V(fp.x - 3.2, 0.9, fp.z);
    shot('floor', -260, { shutter: 0.25, cam: (u, lt) => { const t = S.floor + lt; const f = frameAt(t, b); const k = smoothstep(-6, 18, cp.z - f.p.z);
      const tgt = f.p.clone().add(V(0, 1.4, 0)); const pos = cp.clone().add(shake(t, 0.02 + 0.12 * Math.exp(-(((t - tp) / 0.25) ** 2)), 4, 14));
      return out(pos, tgt, tilt(pos, tgt, 0.15 * Math.sin(k * Math.PI)), lerp(32, 18, smoothstep(0.3, 0.55, u)), pos.distanceTo(tgt)); } }); }
  // 3 noseTeam: the hero cam on the nose, over the galloping team, the squadron ahead between the walls
  shot('noseTeam', -150, { cam: mount([0.0, 2.75, -2.7], [0.0, 1.5, -40], 22, { sh: 0.01 }), fstop: 8 });
  // 3b sideProfile (v16, the producer: "views of the sleigh from the side"): trucking beside the sleigh at runner height as it
  // overtakes us; the far wall tears past behind it
  shot('sideProfile', -420, { faceLight: 4, cam: chase((u) => V(6.0, 1.0 + 0.3 * u, 4.2 - 3.4 * u), (u, t, f) => f.p.clone().add(V(-0.4, 1.35, -0.9 - 0.8 * u)), 26, { roll: (u) => 0.06 - 0.1 * u, sh: 0.02 }), fstop: 4 });
  // 4 santaCU: on the traces looking back at him; a slow push; he snaps the reins
  shot('santaCU', -400, { faceLight: 8, cam: mount([0.2, 2.18, -1.55], [-0.28, 1.86, 0.98], 42, { sh: 0.006, move: (u, o) => [o[0] - 0.1 * u, o[1], o[2] + 0.35 * u] }), fstop: 2.8 });
  // 5 fightersFront: flying backwards ahead of the squadron; the four of them coming at us; the glitter far behind
  shot('fightersFront', -120, { cam: (u, lt, ctx) => { const t = S.fightersFront + lt; const f1 = fighterFrame(fid(1), t, ctx.shot.base);
    const pos = V(f1.p.x * 0.3 + 3, 13 + 2 * u, f1.p.z - 70 + 14 * u).add(shake(t, 0.05, 5, 4)); const lk = V(0, 11, f1.p.z + 55); return out(pos, lk, tilt(pos, lk, -0.1 + 0.18 * u), 80); }, fstop: 5.6 });
  // 6 lever: insert on Santa's glove pulling the arming lever
  shot('lever', -500, { faceLight: 6, dust: false, cam: mount([0.8, 1.6, 0.3], [0.14, 1.33, 0.68], 50, { sh: 0.003, focus: 0.78 }), fstop: 2.8 });
  // 7 deploy: low on the nose, looking back up at the cowl as the launcher rises, Santa behind it
  shot('deploy', -280, { faceLight: 6, exposure: 0.52, cam: mount([0.42, 1.2, -2.6], [0.0, 1.6, -0.9], 28, { sh: 0.006, move: (u, o) => [o[0] - 0.3 * u, o[1] + 0.08 * u, o[2]], focus: (u) => lerp(1.7, 3.75, smoothstep(0.55, 0.85, u)) }), fstop: 2.8 });
  // 8 firstVolley: over his shoulder; both barrels fire; canes corkscrew away; the squadron breaks
  shot('firstVolley', -180, { cam: mount([0.65, 2.55, 2.3], [0.0, 1.7, -30], 24, { sh: 0.014, focus: 30 }), fstop: 8 });
  // 9 miss: deck level, looking back; a cane rips past and blows the wall open; then the team through the sparks
  { const b = baseFor('miss', -420); const c3 = CANES[3]; const bp = BL.find((x) => x.t0 === c3.ti).pos(b);
    shot('miss', -420, { cam: (u, lt) => { const t = S.miss + lt; const pos = V(-bp.x * 0.2 + 6, 2.2, bp.z - 55 + 12 * u).add(shake(t, 0.04 + 0.25 * Math.exp(-(((t - c3.ti) / 0.3) ** 2)), 8, 12));
      const f = frameAt(t, b); const w = smoothstep(0.45, 0.9, u); const lk = V(lerp(bp.x * 0.6, f.p.x, w), lerp(8, f.p.y + 1, w), lerp(bp.z + 20, f.p.z, smoothstep(0.45, 0.95, u)));
      return out(pos, lk, tilt(pos, lk, -0.08), 22); } }); }
  // 10 tailGun: above and ahead of the rear fighter, looking back over its tail at the team; its tail gun opens up
  shot('tailGun', -200, { subjectAt: (t, b, box) => box(fighterFrame(fid(4), t, b), [0, 0, 0], [7.5, 2.5, 7.5]), cam: (u, lt, ctx) => { const t = S.tailGun + lt; const f4 = fighterFrame(fid(4), t, ctx.shot.base);
    const pos = f4.p.clone().add(V(1.5, 4.2, -9 + 2 * u)).add(shake(t, 0.04, 9, 7)); const lk = f4.p.clone().add(V(0, -1.5, 60)); return out(pos, lk, tilt(pos, lk, 0.12), 26); } });
  // 11 dodge: on the left runner, rolling with the sleigh as it barrel-rolls through the bolts
  shot('dodge', -330, { cam: mount([-1.5, 0.55, 0.4], [-0.4, 1.4, -14], 19, { sh: 0.015, focus: 14 }), fstop: 8 });
  // 12 gantry: hung under the low service bridge, looking back up the trench: the team dives under us
  { const gz = info.lowGantry.z; const zs = gz + (sOf(T_GANTRY) - sOf(S.gantry)); const b = baseFor('gantry', zs);
    shot('gantry', zs, { cam: (u, lt) => { const t = S.gantry + lt; const f = frameAt(t, b); const pos = V(-5.5, info.lowGantry.y - 0.9, gz - 3.0).add(shake(t, 0.02 + 0.15 * Math.exp(-(((t - T_GANTRY) / 0.2) ** 2)), 12, 14));
      const lk = f.p.clone().add(V(0, 1.3, 0)); return out(pos, lk, tilt(pos, lk, 0.05), lerp(30, 16, smoothstep(T_GANTRY - 1.6, T_GANTRY - 0.3, t)), pos.distanceTo(lk)); } }); }
  // 13 hit1: high nose cam; the hook catches the rear fighter's wing; it cartwheels into the wall
  shot('hit1', -160, { cam: (u, lt, ctx) => { const t = S.hit1 + lt; const f = frameAt(t, ctx.shot.base); const fp = fighterFrame(fid(4), t, ctx.shot.base).p;
    const pos = local(f, 0.35, 3.6, -1.4).add(shake(t, 0.012, 3, 9)); const lk = local(f, 0.2, 2.4, -40).lerp(fp, 0.85); return out(pos, lk, f.U, lerp(40, 62, smoothstep(0.2, 0.9, u)), pos.distanceTo(fp)); }, fstop: 8 });
  // 13b kill1 (v15c): we fly beside the rear fighter in slow motion; the cane hooks its wing and rides it, it cartwheels away
  // into the right wall. Story clock: 0.4x around the hook, back to real time for the impact (KILL1_CLOCK, also used for cues)
  { const F = fid(4); const b = baseFor('kill1', -260); const Fn = Object.assign({}, F, { hit: null }); const cp = crashPoint(F, b);
    shot('kill1', -260, { clock: KILL1_CLOCK, subjectAt: (t, bb, box) => box(fighterFrame(F, t, bb), [0, 0, 0], [7.5, 3, 7.5]), cam: (u, lt) => { const t = KILL1_CLOCK(lt); const k = smoothstep(F.hit.t, F.hit.crash, t);
      const pn = fighterFrame(Fn, t, b).p; const fp = fighterAlive(F, t) ? fighterFrame(F, t, b).p : cp;
      const pos = pn.clone().add(V(-12.5 - 3 * k, 2.2 + 1.5 * k, 3.5 + 6 * k)).add(shake(t, 0.015 + 0.25 * Math.exp(-(((t - F.hit.crash) / 0.2) ** 2)), 31, 12)); pos.x = clamp(pos.x, -(TR.BASE - 6), TR.BASE - 6);
      const lk = fp.clone().lerp(cp.clone().add(V(-2, 1, 0)), smoothstep(F.hit.crash - 0.1, F.hit.crash + 0.4, t)); return out(pos, lk, V(0, 1, 0), lerp(46, 32, k), pos.distanceTo(lk)); }, fstop: 5.6 }); }
  // 14 laugh: Santa, front-on, belly laugh
  shot('laugh', -600, { faceLight: 8, cam: mount([-0.95, 1.55, -0.45], [-0.28, 1.9, 1.0], 38, { sh: 0.005, move: (u, o) => [o[0] + 0.1 * u, o[1] + 0.05 * u, o[2]], focus: 1.62 }), fstop: 2.8 });
  // 15 formation: long lens from far ahead: the three survivors come at us, the sleigh behind them; they split
  shot('formation', -100, { cam: (u, lt, ctx) => { const t = S.formation + lt; const f1 = fighterFrame(fid(1), t, ctx.shot.base); const f = frameAt(t, ctx.shot.base);
    const pos = V(2, 8, f1.p.z - 240).add(shake(t, 0.08, 13, 3)); const lk = V(0, 11, lerp(f1.p.z, f.p.z, 0.45)); return out(pos, lk, V(0, 1, 0), 85, pos.distanceTo(lk)); }, fstop: 4 });
  // 16 wallRun: side chase as the sleigh banks onto its side along the left wall
  shot('wallRun', -300, { cam: chase((u) => V(8.5, 1.5 - 1.5 * u, 2.5 - 5 * u), (u, t, f) => f.p.clone().add(V(-1, 1, -4)), 24, { roll: (u) => -0.35 * Math.sin(u * Math.PI) }) });
  // 17 pipes: from above and behind, rolling, as the team threads under a pipe bridge
  { const pb = info.lowPipes; const zs = pb.z + (sOf(E('pipes', 0.55)) - sOf(S.pipes)); // the team threads under the low pipe bridge at 55 % of the shot
    shot('pipes', zs, { exposure: 1.05, cam: chase((u) => V(-2 + 4 * u, 9 - 2 * u, 13 - 4 * u), (u, t, f) => f.p.clone().add(V(0, 0.9, -5)), 30, { roll: (u) => 0.25 - 0.5 * u }) }); }
  // 18 twinShot: over the sack, both barrels; the middle fighter tumbles into the deck and goes up
  shot('twinShot', -170, { cam: mount([0.95, 2.05, 1.65], [0.1, 1.8, -40], 22, { sh: 0.013, focus: 40 }), fstop: 8 });
  // 18b kill3: on the deck far ahead, looking back: the middle fighter is hit, tumbles, ploughs into the deck; the fireball rolls at us
  { const F = fid(3); const b = baseFor('kill3', -240); const cp = crashPoint(F, b);
    shot('kill3', -240, { cam: (u, lt) => { const t = S.kill3 + lt; const pos = V(cp.x * 0.5 - 3, 1.1, cp.z - 27).add(shake(t, 0.02 + 0.3 * Math.exp(-(((t - F.hit.crash) / 0.3) ** 2)), 33, 12));
      const fp = fighterAlive(F, t) ? fighterFrame(F, t, b).p : cp; const lk = fp.clone().lerp(cp.clone().add(V(0, 4, 0)), smoothstep(F.hit.crash - 0.2, F.hit.crash + 0.5, t)); return out(pos, lk, tilt(pos, lk, 0.04), 24, pos.distanceTo(lk)); }, fstop: 5.6 }); }
  // 19 throughFire (v15c, the producer: "slow-mo where he dodges the explosion"): beside the team in bullet time as it banks hard
  // round kill3's fireball; shards tumble past, then the ramp snaps back to real time and they are gone
  { const clock = ramp(F3C.t - 1.05, 1.45, 0.18, 0.55); const SW = -Math.sign(F3C.x || 1);
    shot('throughFire', -240, { base: baseFor('kill3', -240), clock, faceLight: 7, mist: 0.02, smokeGain: 0.5, puffNear: 4, cam: (u, lt, ctx) => { const tS = clock(lt); const f = frameAt(tS, ctx.shot.base);
      const pos = f.p.clone().add(V(SW * 7, 2.4 + 1.6 * u, -5 + 3 * u)).add(shake(tS, 0.02, 35, 6)); pos.x = clamp(pos.x, -(TR.BASE - 7), TR.BASE - 7); /* never inside the wall greebles */ const lk = f.p.clone().add(V(-SW * 1.5, 1.3, -1.5)).lerp(crashPoint(fid(3), ctx.shot.base).add(V(0, 5, 0)), 0.3); return out(pos, lk, tilt(pos, lk, -SW * 0.08), 24, pos.distanceTo(f.p)); } }); }
  // 19b debrisRun (v16, the producer: "more scenes flying through debris"): side-on beside the team as it slaloms through kill3's
  // burning wreckage; pieces tumble past between us and the sleigh
  shot('debrisRun', -300, { mist: 0.03, smokeGain: 0.45, puffNear: 10, cam: (u, lt, ctx) => { const t = S.debrisRun + lt; const f = frameAt(t, ctx.shot.base); const sw = 2.4 * Math.sin(2.6 * (t - S.debrisRun));
    const pos = V(f.p.x - sw * 0.6 - 7.0 + 1.2 * u, f.p.y + 1.4 + 0.8 * Math.sin(u * 3), f.p.z + 3.0 - 6.5 * u).add(shake(t, 0.05, 43, 9)); const lk = f.p.clone().add(V(0.4, 1.3, -3.5));
    return out(pos, lk, tilt(pos, lk, -0.12 + 0.2 * u), 22, pos.distanceTo(f.p)); } });
  // 20 fighterPOV: behind a fighter's fin, looking back at the team gaining; tail gun; the sleigh slides aside
  shot('fighterPOV', -150, { subjectAt: (t, b, box) => box(fighterFrame(fid(2), t, b), [0, 0, 0], [7.5, 2.5, 7.5]), cam: (u, lt, ctx) => { const t = S.fighterPOV + lt; const f2 = fighterFrame(fid(2), t, ctx.shot.base);
    const fe = frameAt(t, ctx.shot.base); const pos = local(f2, -0.55, 2.5, -0.8).add(shake(t, 0.025, 15, 8)); /* v16: above the ship's tanks, left of its fin, looking back */ const lk = fe.p.clone().add(V(0, 1.2, 0)).lerp(local(f2, 0, 0.4, 60), 0.15); return out(pos, lk, f2.U, 44, pos.distanceTo(fe.p)); }, fstop: 8 });
  // 20b crossfire (v16, the producer: "the feeling of being in the middle of a tense gun fight"): long lens off the right side, low:
  // the ship ahead hoses the team, bolts ring off the cowl and runners in showers of sparks, the sleigh jinks, Santa ducks
  { const hits = BOLTS.filter((b) => b.hitSleigh && b.ti > S.crossfire && b.ti < S.crossfire + DUR.crossfire).map((b) => b.ti);
    shot('crossfire', -200, { faceLight: 5, cam: (u, lt, ctx) => { const t = S.crossfire + lt; const f = frameAt(t, ctx.shot.base); let j = 0; for (const h of hits) j += Math.exp(-(((t - h) / 0.07) ** 2)) * (t > h ? 1 : 0.3);
      const pos = f.p.clone().add(V(11 - 1.5 * u, 2.0, -5.5 + 2.0 * u)).add(shake(t, 0.04 + 0.1 * j, 45, 14)); const lk = f.p.clone().add(V(0, 1.2, -0.9)); return out(pos, lk, tilt(pos, lk, 0.04), 34, pos.distanceTo(f.p)); }, fstop: 4 }); } /* v16: the sleigh, where the bolts land, is the subject; from 25 deg ahead the bolts come past the lens */
  // 21 magazine: macro on the launcher: the drum indexes round, the jumbo cane goes in
  shot('magazine', -500, { faceLight: 5, dust: false, cam: mount([0.6, 1.98, -0.36], [0.05, 1.8, -0.9], 40, { sh: 0.003, move: (u, o) => [o[0] - 0.12 * u, o[1], o[2] - 0.06 * u], focus: 0.75 }), fstop: 2.8 });
  // 22 hit2: side chase alongside the second fighter; a cane spirals in, hooks the tail, it spins up into a gantry
  { const F = fid(2); const Fn = Object.assign({}, F, { hit: null });
    shot('hit2', -230, { subjectAt: (t, b, box) => box(fighterFrame(F, t, b), [0, 0, 0], [7.5, 2.5, 7.5]), cam: (u, lt, ctx) => { const t = S.hit2 + lt; const b = ctx.shot.base; const cp = crashPoint(F, b);
      const k = smoothstep(F.hit.t, F.hit.crash + 0.3, t); const pn = fighterFrame(Fn, t, b).p; const fp = fighterAlive(F, t) ? fighterFrame(F, t, b).p : cp;
      const pos = V(cp.x * 0.3 - 7 + 2 * u, 4.5, cp.z + 44 - 5 * u).add(shake(t, 0.03 + 0.25 * Math.exp(-(((t - F.hit.crash) / 0.25) ** 2)), 17, 9)); /* v16b: from the deck 44 m short of the gantry */
      const lk = fp.clone().lerp(cp.clone().add(V(0, -2, 0)), smoothstep(F.hit.crash - 0.4, F.hit.crash + 0.2, t)); return out(pos, lk, tilt(pos, lk, 0.04), lerp(34, 28, k), pos.distanceTo(lk)); } }); }
  // 23 debris: nose cam, wide, through the falling burning gantry
  { const clock = ramp(S.debris - 1.0, 0.9, 0.22, 0.55); SLOWED.push(['debris', clock]); // bullet time under the falling girders (starts 1 s back: the team reaches the gantry at lt ~0.9)
    shot('debris', -260, { clock, exposure: 0.8, cam: mount([0.0, 2.6, -2.2], [0.0, 16, -40], 18, { sh: 0.02, focus: 30 }), fstop: 8 }); }
  // 24 lastOne: low in the trench looking up: the leader pulls out of the canyon, the team after him
  shot('lastOne', -280, { exposure: 1.05, cam: (u, lt, ctx) => { const t = S.lastOne + lt; const f1 = fighterFrame(fid(1), t, ctx.shot.base); const f = frameAt(t, ctx.shot.base);
    const pos = V(4, 3, f.p.z - 48).add(shake(t, 0.03, 19, 5)); const lk = f1.p.clone().lerp(f.p, smoothstep(0.35, 0.9, u)).add(V(0, 2, 0)); return out(pos, lk, V(0, 1, 0), lerp(75, 30, smoothstep(0.2, 0.85, u))); } });
  // 25 climb: above the rim, looking down as the team rises out of the trench at us; the moon behind
  shot('climb', -350, { faceLight: 3, cam: (u, lt, ctx) => { const t = S.climb + lt; const f = frameAt(t, ctx.shot.base);
    const pos = V(-12, f.p.y * 0.4 + 70, f.p.z - 30).add(shake(t, 0.05, 21, 3)); const lk = f.p.clone().add(V(0, 1.5, 0)); return out(pos, lk, V(0, 1, 0), 32); } });
  // 26 aerial: the pull-out over the megacity; the trench a burning gash; the leader and the glitter trail
  shot('aerial', -500, { fog: fogA, dust: false, exposure: 1.15, lit: 3.4, cam: (u, lt, ctx) => { const t = S.aerial + lt; const f = frameAt(t, ctx.shot.base);
    const k = Math.pow(smoothstep(0, 1, u), 1.3); const pos = f.p.clone().add(V(-6 - 110 * k, 3 + 150 * k, 16 + 300 * k)); const lk = f.p.clone().add(V(0, 1 - 60 * k, -20 - 100 * k)); return out(pos, lk, tilt(pos, lk, 0.1 * (1 - k)), lerp(24, 30, k)); } });
  // 27 aim: profile on Santa taking aim along the barrels
  shot('aim', -500, { fog: fogA, dust: false, faceLight: 8, cam: mount([-1.55, 1.97, 0.45], [-0.3, 1.82, 0.95], 45, { sh: 0.005, move: (u, o) => [o[0] + 0.25 * u, o[1], o[2] - 0.1 * u], focus: 1.35 }), fstop: 2.8 });
  // 27b duel (v16b, director: "19 s without a shot fired"): over the sleigh's back, the leader above and ahead fires its
  // tail turret straight down the line at us; bolts streak past the lens and ring off the cowl
  shot('duel', -500, { fog: fogA, dust: false, faceLight: 6, cam: (u, lt, ctx) => { const t = S.duel + lt; const f = frameAt(t, ctx.shot.base); const f1 = fighterFrame(fid(1), t, ctx.shot.base);
    const pos = local(f, 0.9, 3.7, 4.2 - 1.2 * u).add(shake(t, 0.025, 49, 10)); const lk = local(f, 0, 2.0, -20).lerp(f1.p, 0.9); return out(pos, lk, f.U, lerp(50, 62, u), pos.distanceTo(f1.p)); }, fstop: 8 });
  // 28 finalShot: over the shoulder, long lens: the jumbo cane corkscrews at the leader against the big moon
  shot('finalShot', -500, { fog: fogA, dust: false, moonDir: V(0.1, 0.16, -0.98).normalize(), cam: (u, lt, ctx) => { const t = S.finalShot + lt; const f = frameAt(t, ctx.shot.base); const f1 = fighterFrame(fid(1), Math.min(t, fid(1).hit.t - 0.01), ctx.shot.base);
    const pos = local(f, 0.55, 2.4, 1.6).add(shake(t, 0.01, 3, 9)); const lk = local(f, 0, 1.95, -60).lerp(f1.p, 0.6); return out(pos, lk, f.U, 42, pos.distanceTo(f1.p)); }, fstop: 8 }); // v16b: the leader big and clear of the antlers, the cane tracer climbing to it
  // 29 firework: from far behind, the leader bursts into a giant candy firework in front of the moon
  const MOON2 = V(0.92, 0.34, -0.18).normalize(); // for the finale the moon hangs beside the flight line, so the team crosses it nose-first, climbing
  shot('firework', -500, { fog: fogA, dust: false, moonDir: MOON2, cam: (u, lt, ctx) => { const t = S.firework + lt; const tb = fid(1).hit.t; const fp = fighterFrame(fid(1), Math.min(t, tb), ctx.shot.base).p;
    const side = V().crossVectors(MOON2, V(0, 1, 0)).normalize(); const pos = fp.clone().addScaledVector(MOON2, -620).addScaledVector(side, 70).add(shake(t, 0.25 * Math.exp(-(((t - tb) / 0.4) ** 2)), 23, 10)); const dF = fp.clone().sub(pos).normalize(); const lk = pos.clone().add(dF.lerp(MOON2, 0.42)).add(V(0, 0.004 * u, 0)); return out(pos, lk, V(0, 1, 0), lerp(150, 185, u), pos.distanceTo(fp)); } }); // v15c: the burst sits beside the moon; v16: a slow push in
  const FWB = (() => { const fwd = MOON2.clone(); const side = V().crossVectors(fwd, V(0, 1, 0)).normalize(); const up = V().crossVectors(side, fwd); return { side, up, fwd }; })(); // the plane facing the firework camera
  // 29b fireworkLow (v16): under the team looking up past the sleigh: the sky blooms shell after shell, Santa lit by every
  // colour of it, glitter raining down past us
  { const bp = (b) => fighterFrame(fid(1), fid(1).hit.t - 1e-3, b).p;
    shot('fireworkLow', -500, { fog: fogA, moonDir: MOON2, faceLight: 9, dust: false, cam: (u, lt, ctx) => { const t = S.fireworkLow + lt; const c = bp(ctx.shot.base); const fw = fwFlash(t - fid(1).hit.t);
      const f = frameAt(t, ctx.shot.base); const pos = local(f, 2.2 - 0.6 * u, -1.6 - 0.9 * u, -15 + 12 * u).add(shake(t, 0.03 + 0.15 * Math.min(1, fw.I), 47, 9)); const lk = local(f, 0, 2.4 + 2.5 * u, 3); return out(pos, lk, f.U, 20, pos.distanceTo(local(f, 0, 1.6, 0))); }, fstop: 8 }); }
  // 30 moon: 300 mm from far away: the team crosses the moon in silhouette; ho ho ho
  shot('moon', -500, { fog: fogA, dust: false, moonDir: MOON2, cam: (u, lt, ctx) => { const fm = frameAt(E('moon', 0.55), ctx.shot.base); const pos = fm.p.clone().addScaledVector(MOON2, -400); return out(pos, pos.clone().add(MOON2), V(0, 1, 0), 300, 400); } }); // v16b: the team spans about two thirds of the moon
  // 31 title
  shot('title', -500, { fog: fogA, dust: false, moonDir: MOON2, fadeOut: 1.0, cam: (u, lt, ctx) => { const fm = frameAt(E('moon', 0.55), ctx.shot.base); const pos = fm.p.clone().addScaledVector(MOON2, -460); const lk = pos.clone().add(MOON2.clone().add(V(0, 0.062, 0))); /* v16b: the whole moon in frame, under the title */
    return out(pos, lk, V(0, 1, 0), 120, 460); }, overlay: (u) => ({ tex: titleTex, alpha: smoothstep(0.0, 0.035, u) }) }); // v16: the title slams in on the hit (beat 284)

  // ---------------------------------------------------------------- sound cues (tools/sfxmix.py)
  // v16 sound: the track is the bed; every mechanical action and every shot gets its own chunky effect (tools/sfxmix_slayride.py)
  film.cue(0, 'music', { until: S.END });
  for (const c of CANES) { film.cue(c.tl, 'launch', { jumbo: !!c.jumbo }); film.cue(c.tl + 0.09, 'index', {}); } // the breech slams, then the drum indexes the next chamber
  for (const b of BL) if (!b.small || b.candy || b.hull) film.cue(toScreen(b.t0), b.hull ? 'hullhit' : 'blast', { R: b.R, candy: b.candy, small: !!b.small, firework: !!b.firework, kill: !!b.fighterKill });
  for (const b of BOLTS) { film.cue(b.tf, 'zap', {}); if (!b.hitSleigh) film.cue(b.ti - 0.1, 'boltpass', {}); }
  for (const w of WRECK) if (w.fg && w.tp > S.debrisRun && w.tp < S.debrisRun + DUR.debrisRun) film.cue(w.tp - 0.05, 'whoosh', { what: 'debris' });
  film.cue(E('open', 0.72), 'flyby', { what: 'fighters' }); film.cue(E('floor', 0.3), 'flyby', { what: 'team' }); film.cue(T_GANTRY - 0.4, 'flyby', { what: 'team' }); film.cue(E('sideProfile', 0.45), 'flyby', { what: 'team' });
  film.cue(E('laugh', 0.1), 'hohoho', {}); film.cue(E('moon', 0.3), 'hohoho', {}); film.cue(E('santaCU', 0.55), 'reins', {});
  { const a = E('lever', 0.35), b = E('lever', 0.6); for (let k = 0; k < 5; k++) film.cue(a + (k + 0.05) / 5 * (b - a), 'ratchet', { k }); film.cue(b + 0.02, 'clunk', {}); }
  film.cue(E('deploy', 0.12), 'hydraulic', { dur: DUR.deploy * 0.5 }); film.cue(E('deploy', 0.62), 'clunk', {});
  film.cue(E('magazine', 0.3), 'index', { big: true }); film.cue(E('magazine', 0.52), 'index', { big: true }); film.cue(E('magazine', 0.75), 'clunk', {});
  for (const [db] of FW_STAGES.filter((x, i, a) => a.findIndex((y) => y[0] === x[0]) === i)) film.cue(fid(1).hit.t + db * BEAT, 'fwstage', { k: db });
  film.cue(S.title, 'title', {});
  return film;
}
