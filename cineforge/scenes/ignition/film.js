// IGNITION — the film. Story: garage lights wake up -> into the cabin -> key -> the spark's journey ->
// combustion -> the engine lives -> follow the line to the pedal -> fuel -> roar.
import * as THREE from 'three';
import { Stage, Film, camPath } from '../../engine/core.js';
import { mat } from '../../engine/materials.js';
import { mesh, tube, curve, cyl, cyl as cylG, rbox, V3, hexBolt } from '../../engine/geometry.js';
import { Sprites, Emitter, pulseTube } from '../../engine/fx.js';
import { track, smoothstep, clamp, lerp, ease, TAU, deg, rng, snoise1 } from '../../engine/math.js';
import { canvasTex } from '../../engine/textures.js';
import { loadHDRI } from '../../engine/hdri.js';
import { loadPhotoSets } from '../../engine/photo.js';
import { bakeContactShadow } from '../../engine/bake.js';
import { applyWear, contactDecal } from '../../engine/wear.js';
import { buildVehicle, LAMP } from './vehicle.js';
import { ROOM, buildGarage, updateGarage, garageRoomEnv, studioEnvScene, cabinEnvScene, BATTENS, DAY, PDOOR, stripLevel } from './garage.js';
import { buildDust } from '../../engine/dust.js';
import { buildFigure, poseFigure, walkPath, smoothYaw, STRIDE, angLerp, armIK, aimPalm, groundFeet, soleLow, seatFeet } from './figure.js';
import { buildEngineBay, updateEngine } from './engine.js';
import { buildCabin, setGauge, setPedal, pedalAngle, IGN, ACCEL, HEEL, DASH_DY } from './cabin.js';
import { buildCylinder, updateCylinder, C as CYL, CYCLE, GAP_POINT } from './cylinder.js';
import { buildKey, buildHand, poseHand, mixPose, POSES, buildShoe } from './actors.js';

const CP = new THREE.Vector3(0, 0, -60); // cylinder macro set origin
const cp = (x, y, z) => [x + CP.x, y + CP.y, z + CP.z];

// ------------------------------------------------------------------ story clock
// v11: ONE table of shot lengths drives the whole film. Every story beat is defined relative to the start of the shot it
// lives in (S.<shot>), so a shot can be lengthened without hand-shifting dozens of absolute times (v10 used PRE offsets).
export const SHOT_ORDER = ['arrive', 'switch', 'reveal', 'boots', 'handle', 'swing', 'sit', 'thud', 'still', 'keysOut', 'reach', 'keyIn', 'seatHome', 'keyTurn', 'cluster', 'crank', 'crankCluster', 'current', 'coil', 'attempt1', 'turnover', 'holding', 'cough', 'spark', 'power', 'firing', 'alive', 'release', 'settle', 'line', 'pedal', 'fuel', 'exhaust', 'roar', 'title'];
export const DUR = { arrive: 4.8, switch: 2.2, reveal: 5.6, boots: 2.5, handle: 2.6, swing: 4.0, sit: 4.8, thud: 2.6, still: 2.6, keysOut: 2.4, reach: 2.0, keyIn: 2.0, seatHome: 1.4, keyTurn: 1.5, cluster: 3.6, crank: 1.4, crankCluster: 1.0, current: 3.0, coil: 3.0, attempt1: 4.0, turnover: 3.0, holding: 1.4, cough: 2.5, spark: 4.5, power: 4.2, firing: 3.6, alive: 4.5, release: 1.5, settle: 2.4, line: 4.0, pedal: 4.5, fuel: 4.0, exhaust: 4.0, roar: 9.0, title: 6.3 }; /* v11 act 4 (Fable D timeline) */
export const S = {}; { let t0 = 0; for (const n of SHOT_ORDER) { S[n] = t0; t0 += DUR[n]; } S.end = t0; }
export const R0 = S.roar; // start of the hero shot; the headlamps and the late revs are relative to it
export const T = {
  // v11 act 2 (Fable B): out of the dark, the reach, the search (one miss), the push home, I, II (the cluster wakes), III held while it cranks
  keyIn: [S.keyIn + 1.1, S.seatHome + 0.5], turnI: S.keyTurn + 0.45, turnII: S.keyTurn + 1.4, turnIII: S.crank + 0.25,
  sweepUp: [S.keyTurn + 1.75, S.keyTurn + 2.4], sweepDown: [S.keyTurn + 2.4, S.keyTurn + 3.0],
  alive: S.alive + 0.3, /* v10 (Fable C3): the 'alive' shot opens on 0.3 s of cranking, then the catch */ release: S.alive + 0.9, /* v11b: T.alive + 0.6; seen in the 'release' shot, whose story clock replays the catch */ /* v11 (Fable B6): III is held until the engine runs, then the key springs back */ revs: [[S.pedal + 0.8, S.pedal + 1.1, 0.6], [S.pedal + 1.7, S.pedal + 2.05, 0.72], [S.pedal + 2.65, S.pedal + 3.15, 0.88]], /* v11d (the producer): he revs it: stab, lift off, stab, lift off, stab (press, release, depth) */
  blip: [R0 + 2.2, R0 + 4.6], off: S.title + 2.5, /* v11: two blips in the hero (3600, then 4500); the switch-off on the title */
};
// v11d: the throttle as a function of time alone (rpmTrack is evaluated while the module loads)
const pedalProfile = (t) => { let v = 0; for (const [p, r, d] of T.revs) { if (t < p - 0.01 || t > r + 0.2) continue; const k = smoothstep(p, p + 0.09, t) * (1 - smoothstep(r, r + 0.11, t));
  v = Math.max(v, d * k * (1 + 0.05 * Math.exp(-Math.max(0, t - p - 0.09) * 12) * smoothstep(p + 0.05, p + 0.09, t))); } return clamp(v, 0, 1); };
T.press = [T.revs[0][0]];
// the revs: a first-order engine (fast to climb, slower to fall: flywheel and friction), the needle lags the foot by ~60 ms
const REV = (() => { const t0 = T.press[0] - 0.05, t1 = T.blip[0], dt = 0.002, n = Math.ceil((t1 - t0) / dt) + 2, a = new Float32Array(n); let r = 1080;
  for (let i = 0; i < n; i++) { const t = t0 + i * dt; const idle = lerp(1080, 950, smoothstep(T.press[0], T.press[0] + 9, t)); const tgt = idle + 4300 * pedalProfile(t - 0.06) ** 1.1; r += (tgt - r) * dt / (tgt > r ? 0.13 : 0.42); a[i] = r; }
  return (t) => a[Math.min(n - 1, Math.max(0, Math.round((t - t0) / dt)))]; })();
const rpmTrack = (t) => {
  if (t < T.turnIII) return 0;
  if (t < T.alive) return 210 + 38 * Math.sin(t * TAU * 7 + 0.8 * Math.sin(t * TAU * 1.1)) * (0.75 + 0.25 * snoise1(t * 3)); // starter: uneven compression strokes
  if (t < T.press[0]) { const tau = t - T.alive; // v7 cold catch: flare to ~1400 in 0.35 s, settle to a 1100 rpm cold idle by +1.5 s, then hunt slightly
    return tau < 0.35 ? 210 + 1190 * (1 - Math.exp(-tau / 0.09)) / (1 - Math.exp(-0.35 / 0.09)) : lerp(1400, 1100, ease.inOutSine(smoothstep(0.35, 1.5, tau))) + 14 * Math.sin(t * TAU * 0.7) + 6 * snoise1(t * 2.3); }
  const bump = (t0, pk) => (t < t0 ? 0 : (pk - 950) * smoothstep(t0, t0 + 0.28, t) * (1 - smoothstep(t0 + 0.32, t0 + 1.0, t)));
  if (t < T.off) return (t < T.blip[0] ? REV(t) : 950) + 8 * snoise1(t * 2.1) + bump(T.blip[0], 3600) + bump(T.blip[1], 4500) - 120 * smoothstep(R0 + 6.0, R0 + 8.0, t);
  return 830 * (1 - smoothstep(T.off, T.off + 0.7, t)) ** 1.5;
};
// integrate a *visual* crank angle (slowed so rotating parts read on camera rather than strobe)
const DT = 0.002, crankTable = []; { let a = 0; for (let t = 0; t <= S.end + 12; t += DT) { crankTable.push(a); const lump = t >= T.turnIII && t < T.alive ? 1 - 0.42 * Math.cos(2 * a) : 1; /* v11 (Fable C3): the starter labours through each compression, then the crank leaps */ a += rpmTrack(t) * 6 * DT * deg(1) * lump; } }
const crankVis = (t) => crankTable[Math.min(crankTable.length - 1, Math.max(0, Math.round(t / DT)))];
// ------------------------------------------------------------------ engine life (v7, Fable spec)
// Position is animated only for motion that 30 fps can show (< 10 Hz); faster motion (firing pulses) is evaluated
// at sub-frame time so the 16 temporal samples turn it into motion blur.
const LIFE = (() => {
  const DT = 0.001, N = Math.ceil((S.end + 6) / DT); const eSim = new Float32Array(N), bRoll = new Float32Array(N), tach = new Float32Array(N), phH = new Float32Array(N), phF = new Float32Array(N);
  const catchE = (t) => { const tau = t - T.alive; if (tau < 0) return 0; if (tau < 0.1) return 4.5 * Math.sin(Math.PI / 2 * tau / 0.1); /* v9 (Fable C1): a 4.5 deg kick the eye can catch */
    const w = TAU * 3.8, z = 0.12; return 4.5 * Math.exp(-z * w * (tau - 0.1)) * Math.cos(w * Math.sqrt(1 - z * z) * (tau - 0.1)); };
  const starterE = (t) => { const tau = t - T.turnIII; return tau < 0 ? 0 : 0.6 * Math.exp(-tau / 0.15) * Math.sin(TAU * 8 * tau) * Math.min(1, tau / 0.02); };
  const crankE = (t) => (t >= T.turnIII && t < T.alive ? 0.9 * Math.sin(2 * crankVis(t) + 0.6) /* v11: rocks with each compression it labours through */ * (0.7 + 0.3 * snoise1(t * 3)) * smoothstep(T.turnIII, T.turnIII + 0.15, t) : 0);
  const rate = (t) => (rpmTrack(t + 0.01) - rpmTrack(t - 0.01)) / 0.02;
  let e = 0, ev = 0, b = 0, bv = 0, k = 0, kv = 0, ph = 0, pf = 0;
  const we = TAU * 8, ze = 0.25, wb = TAU * 2.3, zb = 0.3, wk = TAU * 3, zk = 0.69;
  for (let i = 0; i < N; i++) { const t = i * DT; const r = rpmTrack(t);
    const u = t > T.alive + 1.6 ? 8 * clamp(rate(t - 0.08) / 8000, -0.35, 1) : 0; // free-revving torque reaction lags the pedal by 80 ms
    ev += (we * we * (u - e) - 2 * ze * we * ev) * DT; e += ev * DT; eSim[i] = e;
    const ub = 0.22 * (e + catchE(t)) + 0.35 * starterE(t);
    bv += (wb * wb * (ub - b) - 2 * zb * wb * bv) * DT; b += bv * DT; bRoll[i] = b;
    kv += (wk * wk * (r - k) - 2 * zk * wk * kv) * DT; k += kv * DT; tach[i] = k; // needle: ~150 ms lag, ~5 % overshoot
    ph += TAU * (r / 120) * DT; pf += TAU * (r / 15) * DT; phH[i] = ph; phF[i] = pf; }
  const at = (arr, t) => { const x = clamp(t / DT, 0, N - 1.001); const i = Math.floor(x), f = x - i; return arr[i] * (1 - f) + arr[i + 1] * f; };
  return (t) => { const r = rpmTrack(t); const run = t >= T.alive ? smoothstep(T.alive, T.alive + 0.3, t) : 0; const fH = r / 120; const lowPass = 1 - smoothstep(9.5, 11, fH);
    const coldA = t >= T.alive ? lerp(0.5, 0.3, smoothstep(T.alive + 0.3, T.alive + 1.5, t)) : 0.3; // cold idle: ±0.5° at first, ±0.3° once it settles
    const idleRoll = run * lowPass * (coldA * Math.sin(at(phH, t)) + 0.1 * snoise1(t * 1.9));
    const eRoll = catchE(t) + at(eSim, t) + idleRoll + crankE(t) + starterE(t); // degrees, about the crank axis, against crank rotation
    const fire = t >= T.alive ? 0.0005 * (0.6 + 0.4 * smoothstep(800, 3000, r)) : (t >= T.turnIII ? 0.0003 : 0); const pf = at(phF, t);
    const buzz = [fire * Math.sin(pf), fire * 0.7 * Math.sin(pf * 0.5 + 1.3)]; // > 10 Hz: becomes blur under the temporal samples
    const bodyRoll = at(bRoll, t) + run * lowPass * 0.03 * Math.sin(at(phH, t) + 0.6);
    const bounce = (t >= T.turnIII && t < T.alive ? 0.0005 * Math.sin(t * TAU * 7 + 0.4) : 0) + run * lowPass * 0.0003 * Math.sin(at(phH, t) + 1.1) + 0.0002 * Math.sin(pf) * run;
    return { rpm: r, tach: at(tach, t), eRoll, buzz, bodyRoll, bounce, cranking: t >= T.turnIII && t < T.alive, run }; };
})();
const keyAngle = (t) => { // v11: two frames of anticipation before I; III held through the cranking; spring-back after the catch
  const k = [[T.turnI - 0.32, 0], [T.turnI - 0.18, deg(-2), 'inOutQuad'], [T.turnI, deg(30), 'outQuad'], [T.turnII - 0.14, deg(30)], [T.turnII, deg(60), 'outQuad'], [T.turnIII - 0.2, deg(60)], [T.turnIII - 0.12, deg(57), 'inOutQuad'], [T.turnIII, deg(88), 'outQuad'], [T.release, deg(88)], [T.release + 0.12, deg(60), 'outBack']];
  return t < T.turnI - 0.32 ? 0 : track(k, 'inOutQuad')(t);
};
// v11 (Fable B3/B4): where the key is. Out of the dark and the reach are free flight in cabin space; at the lock it is
// tip 25 mm off the face, a touch 3 mm low and outboard (tick, recoil, freeze), a slide up with a 10 deg roll correction,
// the drop into the keyway, a hold, the fast push, the slower last 15 mm against the wafers, the shoulder seat and rebound.
const KEY_A = [IGN.x + 0.003, IGN.y - 0.003, IGN.z - 0.052 - 0.025]; // approach point (tip 25 mm out, off the slot)
const KEY_P0 = [0.150, 0.995 + DASH_DY, 0.46]; // v12b: start of the reach, outboard of the rim
const keyState = (t) => {
  const e = (a, b) => ease.inOutSine(smoothstep(a, b, t));
  if (t < S.reach) { // keys out of the dark: from the lap into the one shaft of light, the key selected, then toward the dash
    const r = e(S.keysOut + 0.35, S.keysOut + 1.4), o = e(S.keysOut + 1.9, S.keysOut + 2.4);
    // v12b (client: 'the key is behind the steering wheel, as if he is pushing through'): the key is chosen below and
    // behind the rim, then goes out past its right-hand side (sideways first, forward last) and on to the lock, which sits
    // outboard of the rim. Checked against the rim tube: >= 3.5 cm clear for key, glove and sleeve (scratch keyrim.py).
    const ox = e(S.keysOut + 1.75, S.keysOut + 2.2), oy = e(S.keysOut + 1.85, S.keysOut + 2.4), oz = e(S.keysOut + 1.95, S.keysOut + 2.4);
    const P = [lerp(lerp(0.30, 0.235, r), KEY_P0[0], ox), lerp(lerp(0.80, 0.93, r), KEY_P0[1], oy), lerp(lerp(0.10, 0.21, r), KEY_P0[2], oz)];
    const wob = 1 - r * 0.6; return { abs: P, rx: 0.5 * wob + 0.06 * Math.sin(t * 3.1), ry: -0.8 * wob + 0.05 * Math.sin(t * 2.3), rz: 0.6 * (1 - o) + 0.1, pinch: e(S.keysOut + 1.5, S.keysOut + 2.0) }; }
  if (t < S.keyIn) { // the reach: decelerating onto the approach point, the last 5 cm slow
    const k = ease.outCubic(smoothstep(S.reach + 0.2, S.reach + 1.6, t)); const P0 = KEY_P0;
    return { abs: [lerp(P0[0], KEY_A[0], k), lerp(P0[1], KEY_A[1], k), lerp(P0[2], KEY_A[2], k)], rx: lerp(0.15, 0.03, k), ry: lerp(-0.4, -0.04, k), rz: lerp(0.4, 0.17, k), pinch: 1 }; }
  // at the lock: offsets from the home position. ins = blade travel past the face (0 = tip touching, 0.052 = home)
  const lt = t - S.keyIn; let ins, dx, dy, rz, pinch = 1;
  if (t < S.seatHome) {
    const touch = smoothstep(0, 0.45, lt), recoil = lt > 0.45 && lt < 0.6 ? -0.0004 * Math.sin(Math.PI * (lt - 0.45) / 0.15) : 0;
    const slide = ease.inOutSine(smoothstep(0.6, 1.05, lt)), drop = ease.outQuad(smoothstep(1.05, 1.15, lt)), push = ease.inQuad(smoothstep(1.5, 2.0, lt));
    ins = lerp(-0.025, 0, ease.outCubic(touch)) + recoil + 0.002 * drop + 0.03 * push; dx = 0.003 * (1 - slide); dy = -0.003 * (1 - slide); rz = 0.17 * (1 - slide); pinch = 1 + 0.04 * smoothstep(1.15, 1.35, lt);
  } else { const ht = t - S.seatHome; const k = ease.outCubic(smoothstep(0, 0.5, ht)); ins = 0.032 + 0.02 * k + (ht > 0.5 ? 0.0005 * Math.sin(Math.PI * clamp((ht - 0.5) / 0.12)) : 0); dx = 0; dy = 0; rz = 0; pinch = 1.04 - 0.04 * smoothstep(0.6, 1.0, ht); }
  const cr = t >= T.turnIII && t < T.alive ? 1 : 0; // 7 Hz starter shake through key, glove and ring
  return { ins, dx: dx + 0.0003 * cr * Math.sin(t * TAU * 7.1), dy: dy + 0.0002 * cr * Math.sin(t * TAU * 6.7 + 1), rx: 0, ry: 0, rz, pinch };
};
const dash = (t) => smoothstep(T.turnII - 0.02, T.turnII + 0.25, t); // backlight
// v11d: the pedal follows the profile, with a live tremor while it is held
const pedalT = (t) => { const v = pedalProfile(t); return v > 0.005 ? clamp(v + (0.025 * snoise1(t * 5.1) + 0.008 * snoise1(t * 23.0)) * Math.min(1, v * 3), 0, 1) : 0; };
// v11d: between stabs the toes come up off the pad (heel stays planted), and come back down before the next one
const toeLift = (t) => { let L = 0.75 * (1 - smoothstep(T.press[0] - 0.7, T.press[0] - 0.08, t));
  T.revs.forEach(([p, r], i) => { const nx = T.revs[i + 1]; const up = smoothstep(r + 0.03, r + 0.2, t); const down = nx ? smoothstep(nx[0] - 0.24, nx[0] - 0.04, t) : smoothstep(r + 0.7, r + 1.3, t); L = Math.max(L, 0.5 * up * (1 - down)); });
  return L; };

function buildHarness(bay) {
  const g = new THREE.Group(); g.name = 'harness';
  // v11e (client: 'they should at least have a connector'): no free loop round the brake servo. The loom leaves the cab
  // through a rubber boot in the bulkhead, runs along the cowl to coil #1 and ends IN its plug (a boot where it enters).
  bay.updateMatrixWorld(true); const coil1 = bay.userData.banks.find((b) => b.side === 1).coils[0];
  const plugEnd = coil1.localToWorld(V3(-0.058, 0.008, 0.018)), plugIn = coil1.localToWorld(V3(-0.1, 0.014, 0.018));
  const path = curve([
    [IGN.x, IGN.y, IGN.z + 0.075], [0.16, 1.0, 0.79], [0.22, 0.965, 0.87], [0.3, 0.985, 0.93], [0.355, 1.04, 0.99], [0.362, 1.042, 1.025],
    [0.34, 1.025, 1.065], [0.295, 0.998, 1.105], [0.262, 0.982, 1.14], plugIn.toArray(), plugEnd.toArray(),
  ]);
  const wireMat = mat.hose(0x7a1410); wireMat.color.set(0x8a1a12);
  g.add(mesh(tube(path, 0.0035, { tubular: 600, radial: 10 }), wireMat));
  // fabric tape wraps + clips
  for (const u of [0.1, 0.22, 0.47, 0.62, 0.8]) { const p = path.getPointAt(u); const tg = path.getTangentAt(u); const w = mesh(cyl(0.008, 0.008, 0.024, 20), mat.blackPlastic(0.5, 0x101010)); w.position.copy(p); w.quaternion.setFromUnitVectors(V3(0, 1, 0), tg); g.add(w); }
  { // bulkhead boot where the loom leaves the cab (z ~ 1.0), and the strain-relief boot where it enters coil #1's plug
    const boot = mat.rubber(0x0b0b0c, 0.75); let u0 = 0; for (let u = 0; u <= 1; u += 0.002) if (path.getPointAt(u).z < 1.0) u0 = u;
    const put = (u, len, r0, r1) => { const p = path.getPointAt(u), tg = path.getTangentAt(u); const m = mesh(cyl(r1, r0, len, 28), boot); m.position.copy(p); m.quaternion.setFromUnitVectors(V3(0, 1, 0), tg); g.add(m); return m; };
    put(u0, 0.034, 0.016, 0.006); { const p = path.getPointAt(u0), tg = path.getTangentAt(u0); const f = mesh(cyl(0.024, 0.024, 0.004, 36), boot); f.position.copy(p).addScaledVector(tg, -0.016); f.quaternion.setFromUnitVectors(V3(0, 1, 0), tg); g.add(f); } // flange on the bulkhead
    put(0.985, 0.018, 0.0075, 0.0045); g.userData.u0 = u0; }
  const pulse = pulseTube(path, 0.0052, { color: 0x6aa8ff }); pulse.material.uniforms.uGain.value = 2.2; g.add(pulse);
  const light = new THREE.PointLight(0x88b8ff, 0, 0.6, 2); g.add(light);
  g.userData = { ...g.userData, path, pulse, light };
  return g;
}

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height, exposure: 1.0 });
  const film = new Film(stage, { fps: 30, exposureScale: 1.23 });
  // captured light (Poly Haven HDRIs via @pmndrs/assets, CC0) under procedural softboxes, baked at 1024 px
  const asset = (f) => new URL(`../../assets/hdri/${f}`, import.meta.url).href;
  const texAsset = (f) => new URL(`../../assets/tex/${f}`, import.meta.url).href;
  // 2K Poly Haven captures (CC0): a workshop hall for the car's reflections, a strip-softbox studio for the engine, a real garage for the cabin
  const [hHall, hStudio, hGarage] = await Promise.all([Promise.resolve(null), loadHDRI(asset('monochrome_studio_02_2k.hdr')), loadHDRI(asset('garage_2k.hdr')),
    loadPhotoSets({ concrete: texAsset('hangar_concrete_floor'), wall: texAsset('wall'), paint: texAsset('painted_concrete'), plate: texAsset('metal_plate'), leather: texAsset('brown_leather'), carpet: texAsset('carpet'), wool: texAsset('wool') })]);
  const EK = (globalThis.__knobs || {}).envScale || 1; /* GPU renders: sharper reflection captures */
  stage.envFromScene('garage', garageRoomEnv(), { pos: [0, 1.0, 0.3], size: 1024 * EK }); /* v9: the paint reflects this workshop, not a studio */ stage.envFromScene('studio', studioEnvScene(hStudio), { size: 512 * EK }); stage.envFromScene('cabin', cabinEnvScene(hGarage), { size: 512 * EK, pos: [0, 1.2, 0] });

  const garage = film.addSet('garage', buildGarage());
  // v10: modelled dust motes, denser where the lens passes (arrive, reveal, door, exhaust/roar positions)
  const dust = buildDust({ count: 24000, airUniforms: stage.air.uniforms, min: [-3.2, 0.05, -4.2], max: [5.5, 3.3, 7.6],
    hot: [{ c: [-1.2, 0.9, 4.5], r: 2.2 }, { c: [4.8, 0.7, 5.6], r: 2.2 }, { c: [4.3, 1.0, -1.3], r: 1.9 }, { c: [3.3, 0.85, 5.2], r: 2.0 }, { c: [1.3, 0.5, -2.6], r: 1.5 }] }); garage.add(dust);
  const vehicle = film.addSet('vehicle', buildVehicle());
  film.ptHide = [garage.userData.bounce]; // the tracer computes the real floor bounce
  garage.add(bakeContactShadow(stage.renderer, vehicle, { halfX: 2.6, halfZ: 3.5, cz: 0.24, kTight: 1.0, kWide: 0.6, size: 768 }) /* v9: room for the wide falloff, no dark mat */);
  const cabin = film.addSet('cabin', buildCabin());
  const bay = film.addSet('bay', buildEngineBay());
  const beams = [1, -1].map((sx) => { const b = new THREE.SpotLight(0xffe6c4, 0, 14, 0.42, 0.55, 1.4); /* halogen, ~3200 K */ b.position.set(sx * LAMP.x, LAMP.y, LAMP.z + 0.06); b.target.position.set(sx * 0.85, 0.0, 8.5); vehicle.userData.body.add(b, b.target); return b; });
  const bulbs = [1, -1].map((sx) => { const b = new THREE.PointLight(0xffd8a6, 0, 0.13, 2); b.position.set(sx * LAMP.x, LAMP.y, LAMP.z - 0.035); vehicle.userData.body.add(b); return b; }); // lights the reflector bowls (deep in the bowl: it must not light the bezel)
  // tyre contact: a tight dark patch where each tyre meets the concrete (the baked shadow is the soft ambient part)
  for (const w of vehicle.userData.wheels) { const d = contactDecal(0.34, 0.46, { opacity: 0.9, core: 0.22 }); d.position.set(w.position.x, 0.0042, w.position.z); vehicle.add(d); }
  const harness = film.addSet('harness', buildHarness(bay));
  const cyl = film.addSet('cylinder', buildCylinder()); cyl.position.copy(CP);
  // actors
  const key = buildKey(); cabin.add(key);
  const hand = buildHand(); key.add(hand); hand.position.set(-0.0647, 0.0275, -0.1334); hand.rotation.set(0.2736, 0.1162, 0.2796); /* v10: fitted by tools/handfit.mjs (lateral pinch, thumb pad and index on the two faces, no intersection) */
  const shoe = buildShoe(); cabin.add(shoe); cabin.add(shoe.userData.heelShadow);
  // throttle foot: heel planted on the mat, the foot pivots about it, the ball rests on the pad, the forefoot flexes to lie on it
  // v13 (client: 'part of the heel is missing, the foot is sliding into the floor'): the foot pivoted about a point on the
  // heel, so as the toes came up the back of the heel swung down through the mat. Now the shoe is lifted so its lowest
  // sole point never goes below the mat: the contact rolls back onto the heel edge, as a real heel does.
  const SOLE_PTS = (() => { const pts = []; for (const c of shoe.userData.parts) { const P = c.geometry.attributes.position; for (let i = 0; i < P.count; i += 3) { const y = P.getY(i); if (y < -0.008) pts.push(new THREE.Vector3(P.getX(i), y, P.getZ(i))); } }
    const step = Math.max(1, Math.floor(pts.length / 400)); return pts.filter((_, i) => i % step === 0); })();
  const SOLE_HEEL = SOLE_PTS.filter((p) => p.z < 0.12);
  const MAT_Y = HEEL.y;
  const pedalFoot = (() => {
    const P0 = new THREE.Vector3(ACCEL.x, ACCEL.y, ACCEL.z);
    const R = new THREE.Matrix4(), v = new THREE.Vector3(), S = new THREE.Vector3();
    const place = (H, psi) => { R.makeRotationX(-psi); v.copy(shoe.userData.heelPt).applyMatrix4(R); S.copy(H).sub(v); };
    const gap = (H, psi, w) => { place(H, psi); v.copy(shoe.userData.ballPt).applyMatrix4(R).add(S).sub(P0); return v.dot(w) + 0.012; }; // >0: ball behind the stud tops
    return (p, lift, hx = HEEL.x) => {
      const H = new THREE.Vector3(hx, HEEL.y, HEEL.z);
      const rx = Math.PI / 2 - pedalAngle(p); const w = new THREE.Vector3(0, -Math.sin(rx), Math.cos(rx));
      let lo = -0.2, hi = 1.4; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (gap(H, m, w) > 0) lo = m; else hi = m; }
      const psi = hi + lift * 0.3; place(H, psi);
      let minY = 1e9; for (const q of SOLE_HEEL) { v.copy(q).applyMatrix4(R); minY = Math.min(minY, v.y + S.y); }
      if (minY < MAT_Y + 0.0006) S.y += MAT_Y + 0.0006 - minY; // heel edge on the mat, never through it
      return { pos: S.clone(), psi, flex: clamp((pedalAngle(p) - hi) * (1 - lift), 0, 0.4), H };
    }; })();
  // the left foot rests heel on the mat and sole up on the toe board (solved once)
  const restFoot = (hx, hz) => { const H = new THREE.Vector3(hx, MAT_Y, hz), R = new THREE.Matrix4(), v = new THREE.Vector3(), S = new THREE.Vector3();
    const th = -Math.atan2(0.2, 0.28), n = new THREE.Vector3(0, Math.cos(th), Math.sin(th)), top = new THREE.Vector3(0, 0.645, 0.86).addScaledVector(n, 0.01);
    let psi = 0; for (; psi < 1.0; psi += 0.005) { R.makeRotationX(-psi); v.copy(shoe.userData.heelPt).applyMatrix4(R); S.copy(H).sub(v); let dmin = 1e9; for (const q of SOLE_PTS) { v.copy(q).applyMatrix4(R).add(S); dmin = Math.min(dmin, v.clone().sub(top).dot(n)); } if (dmin > 0.002) break; }
    let minY = 1e9; for (const q of SOLE_PTS) { v.copy(q).applyMatrix4(R); minY = Math.min(minY, v.y + S.y); } if (minY < MAT_Y + 0.0006) S.y += MAT_Y + 0.0006 - minY;
    return new THREE.Matrix4().compose(S, new THREE.Quaternion().setFromEuler(new THREE.Euler(-psi, 0, 0)), new THREE.Vector3(1, 1, 1)); };
  const footRig = (() => {
    const HIP = new THREE.Vector3(0.36, 0.95, -0.14), L1 = 0.47, L2 = 0.46; /* v13: the stand-in's hip follows the seat (10 cm forward, 3 cm down) */
    const R = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    return (p, lift) => {
      const F = pedalFoot(p, lift); const psi = F.psi, H = F.H; R.makeRotationX(-psi); const S = F.pos;
      shoe.position.copy(S); shoe.rotation.set(-psi, 0, 0);
      shoe.userData.flex(F.flex);
      shoe.userData.heelShadow.position.set(H.x, H.y + 0.0012, H.z + 0.035);
      // shin by two-bone IK from the hip, knee bending upward
      const A = shoe.userData.anklePt.clone().applyMatrix4(R).add(S); const d = Math.min(L1 + L2 - 1e-3, A.distanceTo(HIP));
      const u = HIP.clone().sub(A).normalize(); const n = up.clone().sub(u.clone().multiplyScalar(up.dot(u))).normalize();
      const ca = (L2 * L2 + d * d - L1 * L1) / (2 * L2 * d), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
      const shin = u.multiplyScalar(ca).add(n.multiplyScalar(sa)).normalize();
      q.setFromUnitVectors(up, shin); shoe.userData.leg.quaternion.copy(shoe.quaternion.clone().invert().multiply(q));
    };
  })();
  // contact gate (register #29): lowest shoe vertex vs the mat, and the ball-of-foot gap to the pad's stud tops, in cabin space
  window.__footCheck = (p) => { shoe.updateMatrix(); let minY = 1e9; const v = new THREE.Vector3();
    for (const c of shoe.userData.parts) { const P = c.geometry.attributes.position; for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(shoe.matrix); if (v.y < minY) minY = v.y; } }
    const rx = Math.PI / 2 - pedalAngle(p); const w = new THREE.Vector3(0, -Math.sin(rx), Math.cos(rx));
    const b = shoe.userData.ballPt.clone().applyMatrix4(shoe.matrix).sub(new THREE.Vector3(ACCEL.x, ACCEL.y, ACCEL.z));
    return { minY_mm: +((minY - HEEL.y) * 1000).toFixed(1), ballGap_mm: +(-(b.dot(w) + 0.012) * 1000).toFixed(1), heelY: shoe.userData.heelPt.clone().applyMatrix4(shoe.matrix).y.toFixed(4) }; };
  window.__pedalT = (t) => pedalT(t);
  // v9: area lights cast no shadows, so the workshop battens lit the whole cab THROUGH THE ROOF (flat, even interior; a pale
  // driver). Cabin materials get a multiplier on rect-area contributions, cut while the workshop is in shot.
  const rectK = { value: 1 };
  cabin.traverse((o) => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { if (!m || !m.isMeshStandardMaterial || m.userData.rectK) continue; m.userData.rectK = true;
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey.bind(m);
    m.onBeforeCompile = (sh, r) => { if (prev) prev.call(m, sh, r); sh.uniforms.uRectK = rectK;
      sh.fragmentShader = 'uniform float uRectK;\n' + sh.fragmentShader.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('rectAreaLight = rectAreaLights[ i ];', 'rectAreaLight = rectAreaLights[ i ]; rectAreaLight.color *= uRectK;')); };
    m.customProgramCacheKey = () => prevKey() + '|rectK'; m.needsUpdate = true; } });
  // ---------------------------------------------------------------- v10: the driver arrives (Nick: exterior observer -> first person)
  const figure = film.addSet('figure', buildFigure());
  // v11 (AD #1): the driver's door card swings with the door (it stayed in the opening and he walked through it)
  const dDoor = vehicle.userData.door; vehicle.updateMatrixWorld(true); cabin.updateMatrixWorld(true);
  const cardPivot = new THREE.Group(); cardPivot.position.copy(cabin.worldToLocal(dDoor.getWorldPosition(new THREE.Vector3()))); cabin.add(cardPivot); cabin.updateMatrixWorld(true);
  { const dc = cabin.getObjectByName('doorCardL'); if (dc) cardPivot.attach(dc); }
  const driverRim = new THREE.PointLight(0xa8c0ff, 0, 1.6, 2); driverRim.position.set(0.22, 1.62, -0.85); vehicle.userData.body.add(driverRim); /* v11 (Fable D1): a cool rim from the rear glass so his head and shoulders break the headrest */
  const spill = new THREE.PointLight(0xffa64a, 0, 0.45, 2); spill.position.set(0.3, 1.07 + DASH_DY, 0.6); cabin.add(spill); /* amber cluster spill (Fable B6) */
  const dome = new THREE.PointLight(0xffb46b, 0, 2.4, 2); dome.position.set(0.15, 1.78, -0.45); cabin.add(dome); /* 2800 K courtesy lamp, on while the door is open (AD) */
  // IK targets: points on the door (door space, so they move with it) and on the wheel rim (10 and 2 o'clock)
  const HANDLE_L = dDoor.worldToLocal(new THREE.Vector3(1.014, 1.068, -0.17)) /* v11e: the bar now stands 28 mm proud */, GRIP_L = dDoor.worldToLocal(new THREE.Vector3(0.955, 1.27, -0.14));
  const doorPt = (l) => dDoor.localToWorld(l.clone());
  const WHEEL_L = new THREE.Vector3(), WHEEL_R = new THREE.Vector3();
  const PALM = { handle: new THREE.Vector3(-0.8, 0.6, 0).normalize(), /* v11e (Fable): palm to the door, fingers up behind the bar */ doorGrip: new THREE.Vector3(1, 0.2, 0).normalize(), wheelL: new THREE.Vector3(-0.6, 0, 0.8), wheelR: new THREE.Vector3(0.6, 0, 0.8) }, PALM_SW = new THREE.Vector3(0.55, -0.83, 0).normalize(); // v11b: palm directions per contact
  const V0 = new THREE.Vector3(); const TUNE = window.__tune = { cam: {}, camPath, stage, THREE, garage, cabin, PALM, grip: { def: { along: 0.39, inset: 0.022 }, handle: { along: 0.37, inset: 0.014 } }, figure }; // v11e: live A/B hooks (tools/variants.mjs)
  { const wh = cabin.userData.wheel; wh.updateMatrixWorld(true); const a = wh.localToWorld(new THREE.Vector3(0.153, 0.088, 0)), b = wh.localToWorld(new THREE.Vector3(-0.153, 0.088, 0)); (a.x > b.x ? [a, b] : [b, a]).forEach((v, i) => (i ? WHEEL_R : WHEEL_L).copy(v)); }
  /* v10b: no shader injection on the figure (FAILURE_MODES #69); figure.userData.setCatch scales his sheen per frame */
  // ================================================================ ACT 1 (v11, Fable A + art director): walk-in and entry
  // Every contact is seen: the hand on the switch, on the handle; the door swings with weight; he steps up, sits, swings his
  // legs in, reaches out and pulls the door shut. Hands are placed by IK (figure.js armIK) on world points.
  const LIGHTS0 = S.switch + 1.25; // first batten flickers 0.15 s after the rocker goes over
  const garageTg = (t) => t - LIGHTS0 + 0.05;
  const pathA = walkPath([[7.3, PDOOR.z], [6.2, PDOOR.z], [5.2, PDOOR.z - 0.22]]);
  const pathC = walkPath([[5.2, PDOOR.z - 0.25], [4.4, -1.86], [3.1, -1.32], [2.2, -0.74], [1.42, -0.45]]); /* ends beside the handle, facing the door (Fable A #1) */
  const trap = (t, t0, t1, L, ramp = 0.45) => { if (t <= t0) return 0; if (t >= t1) return L; const D = t1 - t0, v = L / (D - ramp), tt = t - t0;
    if (tt < ramp) return 0.5 * v / ramp * tt * tt; if (tt > D - ramp) { const r = D - tt; return L - 0.5 * v / ramp * r * r; } return 0.5 * v * ramp + v * (tt - ramp); };
  const sA = (t) => trap(t, S.arrive + 1.5, S.arrive + 3.4, pathA.length), sC = (t) => trap(t, S.reveal + 2.3, S.boots + DUR.boots - 0.1, pathC.length, 0.8);
  const spd = (f, t) => (f(t + 0.02) - f(t - 0.02)) / 0.04;
  const SEAT = new THREE.Vector3(0.40, 0, -0.17); /* v13: 10 cm forward with the seat */
  const LEFT_REST = restFoot(SEAT.x + 0.095, 0.60); /* v13: left heel on the mat, sole up on the toe board (cabin coords) */
  const SWITCH = new THREE.Vector3(ROOM.x1 - 0.06, 1.25, PDOOR.z - PDOOR.w / 2 - 0.32); const SW_YAW = Math.atan2(SWITCH.x - 5.2, SWITCH.z - (PDOOR.z - 0.22));
  const SW_AIM = SWITCH.clone().add(new THREE.Vector3(-0.022, 0, -0.025)); /* v13 (client: 'the finger doesn't touch the light switch'): measured, the fingertip stopped 31 mm off the rocker, beside the box; this puts the pad on the rocker face */
  const pdoorOpen = (t) => ease.inOutSine(smoothstep(S.arrive + 0.4, S.arrive + 1.4, t));
  const switchOn = (t) => t >= S.switch + 1.1;
  const T_LATCH = S.handle + 1.15, T_GRAB = S.thud, T_SLAM = S.thud + 0.62, DOOR_OPEN = 0.62, DOOR_GRAB = 0.42;
  const doorAng = (t) => {
    if (t < T_LATCH) return 0;
    if (t < S.swing) return 0.10 * ease.inOutSine(smoothstep(T_LATCH, S.swing, t)); // latch pops, the hand draws it out 10 degrees
    if (t < T_GRAB) { const lt = t - S.swing; return 0.10 + (DOOR_OPEN - 0.10) * ease.outCubic(smoothstep(0, 1.3, lt)) + (lt > 1.1 ? 0.022 * Math.sin((lt - 1.1) * TAU * 1.6) * Math.exp(-(lt - 1.1) / 0.35) : 0); } // swings, checks on its strap
    const u = clamp((t - T_GRAB) / (T_SLAM - T_GRAB)); return DOOR_GRAB * (1 - u ** 2.2); // pulled shut, accelerating into the latch (the cut cheats 0.62 -> 0.42)
  };
  // seated body load: the truck dips 12 mm and rolls 0.6 deg toward his side as he drops in; the slam rocks it 0.4 deg at 6 Hz
  const T_DROP = S.sit + 1.55; /* v11e: he lands in the seat here (accelerating drop, then the cushion takes him) */
  const bodyLoad = (t) => { let y = 0, r = 0; if (t > T_DROP) { const s = t - T_DROP; const sp = 1 - Math.exp(-s / 0.12) * (Math.cos(s * TAU * 2.2) + 0.35 * Math.sin(s * TAU * 2.2)); y -= 0.012 * sp; r += 0.6 * sp; }
    if (t > T_SLAM) { const s = t - T_SLAM; r += -0.4 * Math.sin(s * TAU * 6) * Math.exp(-s / 0.13); y += -0.002 * Math.sin(s * TAU * 6) * Math.exp(-s / 0.13); } return { y, r }; };
  // v12b (client: "when the car jerks, the person inside jerks with the car"): the man is not bolted to the body. His
  // torso hangs on the hips like a damped pendulum (1.5 Hz, zeta 0.35): when the body rolls under engine torque the torso
  // first stays put in the world, then is dragged along and overshoots a little; his head does the same on the neck
  // (2.4 Hz), and he sinks into and floats off the cushion as the body bounces (3.2 Hz). High-frequency shake is filtered
  // out (the cab buzzes, he does not). Integrated once at build at 240 Hz; per frame it is a table lookup.
  const RIDE = (() => {
    const t0 = S.sit, HZ = 240, n = Math.ceil((S.end - t0) * HZ) + 2;
    const rho = new Float32Array(n), yb = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = t0 + i / HZ, L = LIFE(t), ld = bodyLoad(t); rho[i] = -deg(L.bodyRoll + ld.r); yb[i] = L.bounce + ld.y; }
    const out = { lean: new Float32Array(n), head: new Float32Array(n), dy: new Float32Array(n) };
    const spring = (inp, f, z) => { const W = TAU * f, o = new Float32Array(n); let x = inp[0], v = 0; const dt = 1 / HZ;
      for (let i = 0; i < n; i++) { const ind = (inp[Math.min(n - 1, i + 1)] - inp[Math.max(0, i - 1)]) * HZ / 2; v += (W * W * (inp[i] - x) + 2 * z * W * (ind - v)) * dt; x += v * dt; o[i] = x; } return o; };
    const th = spring(rho, 1.5, 0.35), hd = spring(th, 2.4, 0.3), yt = spring(yb, 3.2, 0.4);
    for (let i = 0; i < n; i++) { out.lean[i] = th[i] - rho[i]; out.head[i] = hd[i] - th[i]; out.dy[i] = yt[i] - yb[i]; }
    const at = (arr, t) => { const f = (t - t0) * HZ; if (f <= 0 || f >= n - 1) return 0; const i = Math.floor(f); return arr[i] + (arr[i + 1] - arr[i]) * (f - i); };
    return (t) => ({ lean: at(out.lean, t), head: at(out.head, t), dy: at(out.dy, t) });
  })();
  window.__ride = RIDE;
  const easeK = (t, a, b) => ease.inOutSine(smoothstep(a, b, t));
  const figureAt = (t) => {
    // W1: in through the personnel door, to the switch on the jamb, back round toward the truck
    if (t < S.reveal + 2.3) { const s = sA(t), p = pathA.at(s);
      const look = smoothstep(S.arrive + 3.5, S.arrive + 3.9, t) * (1 - smoothstep(S.arrive + 4.15, S.arrive + 4.5, t));
      const toSw = easeK(t, S.arrive + 4.3, S.switch + 0.4), back = easeK(t, S.reveal + 1.3, S.reveal + 2.3);
      const yaw = angLerp(angLerp(smoothYaw(pathA, s), SW_YAW, toSw), Math.atan2(4.4 - 5.2, -1.86 - (PDOOR.z - 0.25)), back);
      return { x: p.x, z: p.z, yaw, walk: clamp(spd(sA, t) / 1.1), phase: s / STRIDE * Math.PI, lookYaw: 0.55 * look,
        ikL: { target: SW_AIM, k: easeK(t, S.switch + 0.25, S.switch + 0.95) * (1 - easeK(t, S.reveal + 0.25, S.reveal + 0.95)) } }; }
    // W2: across the lit shop, slow and deliberate, to the handle
    if (t < S.handle) { const s = sC(t), p = pathC.at(s);
      return { x: p.x, z: p.z, yaw: angLerp(smoothYaw(pathC, s), -Math.PI / 2, smoothstep(S.boots + 1.6, S.boots + 2.4, t)), walk: clamp(spd(sC, t) / 0.85), phase: s / STRIDE * Math.PI }; }
    // H: hand on the handle, the door swings, he steps back with it, round its edge, turns forward, right hand to the wheel
    if (t < S.sit) { const lt = t - S.handle; const sw = t - S.swing;
      const back = easeK(sw, 0.1, 1.0), round = easeK(sw, 1.5, 2.7);
      const x = lerp(lerp(1.42, 1.62, back), 1.25, round), z = lerp(lerp(-0.45, -0.62, back), 0.04, round);
      const yaw = angLerp(-Math.PI / 2, 0, easeK(sw, 2.2, 3.2));
      const moving = Math.max(Math.sin(Math.PI * clamp((sw - 0.1) / 0.9)) * 0.5, Math.sin(Math.PI * clamp((sw - 1.5) / 1.2)));
      return { x, z, yaw, walk: sw > 0 ? moving : 0, phase: sw > 0 ? 2.4 * Math.PI * (back * 0.3 + round * 1.0) : 0,
        ikL: { target: 'handle', k: easeK(lt, 0.2, 0.9) * (1 - easeK(sw, 1.0, 1.35)) }, ikR: { target: 'wheelR', k: easeK(sw, 3.0, 3.8) } }; }
    // S: step up, drop in (head under the rail), legs swing in, settle, lean out and reach for the door
    if (t < S.thud) { const lt = t - S.sit;
      const inA = easeK(lt, 0.6, 1.9), inB = easeK(lt, 2.0, 3.0);
      const x = lerp(lerp(1.25, 0.62, inA), SEAT.x, inB), z = lerp(lerp(0.04, -0.18, inA), SEAT.z, inB);
      const yaw = lerp(0.5 * easeK(lt, 0.4, 1.2), 0, inB);
      const out = easeK(lt, 3.6, 4.4);
      const land = lt - 1.55, plop = land > 0 ? Math.sin(Math.min(1, land / 0.1) * Math.PI / 2) * Math.exp(-Math.max(0, land - 0.1) / 0.16) - 0.25 * Math.exp(-Math.max(0, land - 0.3) / 0.2) * smoothstep(0.25, 0.35, land) : 0; /* v11e (client: 'his weight'): drop, sink 22 mm into the cushion, a small rebound */
      return { x, z, y: 0.045 * easeK(lt, 0.1, 0.5) * (1 - easeK(lt, 0.9, 1.6)), yaw, seat: clamp((lt - 0.75) / 0.8) ** 1.7, seatY: 0.91 - 0.022 * plop, /* v13: seat 3 cm lower */
        duck: 0.75 * Math.sin(Math.PI * smoothstep(0.6, 2.0, lt)), lean: -0.06 * easeK(lt, 3.0, 3.6), side: -0.55 * out, follow: lt > 3.0,
        legR: { th: -1.38, kn: 1.55, an: 0.2, k: easeK(lt, 0.0, 0.45) * (1 - easeK(lt, 1.3, 2.0)) },
        legL: { th: -0.55, kn: 0.7, an: 0.1, abd: 0.22, k: easeK(lt, 1.3, 1.8) * (1 - easeK(lt, 2.2, 3.0)) },
        ikR: { target: 'wheelR', k: 1 }, ikL: { target: 'doorGrip', k: easeK(lt, 3.8, 4.6), side: out }, feet: easeK(lt, 1.6, 2.3) }; }
    // T, still and after: seated (follows the body); pulls the door, lets go before the latch, settles; hands to the wheel
    const lt = t - S.thud; const pull = 1 - easeK(lt, 0.42, 0.95);
    return { seat: 1, seatY: 0.91, follow: true, feet: 1, side: -0.55 * pull, lean: -0.06, lookYaw: 0.5 * easeK(t, R0 + 4.5, R0 + 5.2), /* v11 (Fable D): he turns his head to the lens */ breathe: t > S.still ? 0.02 * Math.sin((t - S.still) * TAU * 0.28) : 0,
      ikL: { target: lt < 0.9 ? 'doorGrip' : 'wheelL', k: lt < 0.9 ? pull : easeK(lt, 1.0, 1.8) * (1 - easeK(t, S.still + 1.6, S.still + 2.3)) }, ikR: { target: 'wheelR', k: 1 - easeK(t, S.still + 1.6, S.still + 2.3) * 0.0 } };
  };

  // v11e (client: "feet through the floor; dust when he walks"): soles planted on the floor while he walks and stands,
  // released as he steps up into the cab. Touchdowns are found once at build by posing the walk at 120 Hz; each one kicks
  // a low puff of floor dust that spreads, lifts a few centimetres and settles.
  const groundK = (P) => (1 - smoothstep(0.02, 0.15, P.seat || 0)) * (1 - Math.max(P.legL?.k ?? 0, P.legR?.k ?? 0)) * (P.y ? 1 - smoothstep(0.002, 0.02, P.y) : 1);
  const STRIKES = [];
  { const armed = { L: false, R: false };
    for (let t = 0.1; t < S.sit + 0.6; t += 1 / 120) { const P = figureAt(t); const gk = groundK(P); if (gk < 0.5) { armed.L = armed.R = false; continue; }
      poseFigure(figure, P); groundFeet(figure, { k: gk });
      for (const sd of ['L', 'R']) { const h = soleLow(figure.userData[sd]);
        if (h > 0.03) armed[sd] = true;
        else if (armed[sd] && h <= 0.012) { armed[sd] = false; const v = new THREE.Vector3(); figure.userData[sd].leg.shoe.getWorldPosition(v);
          STRIKES.push({ t, x: v.x, z: v.z, k: 0.45 + 0.55 * clamp(P.walk || 0), yaw: P.yaw || 0 }); } } } }
  window.__strikes = STRIKES;
  window.__feetTrace = (t0, t1, dt = 0.05) => { const o = []; for (let t = t0; t < t1; t += dt) { const P = figureAt(t); poseFigure(figure, P); groundFeet(figure, { k: groundK(P) }); o.push(t.toFixed(2) + ':' + (soleLow(figure.userData.L) * 1000).toFixed(0) + '/' + (soleLow(figure.userData.R) * 1000).toFixed(0)); } return o.join(' '); };
  const footDust = new Sprites(1400, { blending: THREE.NormalBlending, falloff: 1.4 }); footDust.frustumCulled = false; garage.add(footDust);
  const drawDust = (t) => { footDust.begin(); const lvl = 0.3 + 0.7 * garageLevel(garageTg(t));
    for (let si = 0; si < STRIKES.length; si++) { const s = STRIKES[si]; const age = t - s.t; if (age < 0 || age > 2.4) continue;
      const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
      for (let i = 0; i < 70; i++) { /* v12: finer and duller (v11e read as white blobs on the dark mat) */ const r = rng(si * 977 + i * 31 + 7); const life = 0.8 + 1.5 * r(); if (age > life) continue;
        const ang = r() * TAU, sp = (0.1 + 0.32 * r()) * s.k, f = 1 - Math.exp(-age / 0.28); // pushed out from under the sole, then drag
        const ox = Math.cos(ang) * (0.03 + sp * 0.45 * f) + fx * 0.06 * r(), oz = Math.sin(ang) * (0.03 + sp * 0.45 * f) + fz * 0.06 * r();
        const y = 0.002 + (0.012 + 0.055 * r() * r()) * s.k * f + 0.008 * age * r() - 0.01 * Math.max(0, age - 1.2) * r();
        const a = 0.11 * s.k * smoothstep(0, 0.05, age) * (1 - age / life) ** 1.4, sz = 0.002 + 0.005 * r() + 0.008 * f * r();
        const x = s.x + ox, z = s.z + oz; const c = 0.4 + 0.08 * r();
        footDust.push(x, Math.max(0.001, y), z, x, Math.max(0.001, y), z, sz, c * lvl, c * 0.95 * lvl, c * 0.88 * lvl, a); } }
    footDust.end(); };
  // exhaust vapour + cabin practical lights
  const vapour = new Sprites(600, { blending: THREE.NormalBlending, falloff: 1.4 }); vehicle.add(vapour);
  const matFill = new THREE.RectAreaLight(0xffc89a, 0, 0.3, 0.1); matFill.position.set(0.62, 0.6, 0.62); matFill.lookAt(0.27, 0.566, 0.7); cabin.add(matFill); // grazes the mat in front of the heel
  const footLight = new THREE.PointLight(0xffb46b, 0, 1.4, 2); footLight.position.set(0.5, 0.84, 0.6); // ~2700 K courtesy lamp on the door side: lifts the mat in front of the foot cabin.add(footLight);
  const cabinKey = new THREE.SpotLight(0xfff0e0, 0, 4, 0.5, 0.8, 1.5); cabinKey.position.set(-0.4, 1.7, -0.1); cabinKey.target.position.set(0.2, 1.0 + DASH_DY, 0.64); cabinKey.castShadow = true; cabinKey.shadow.mapSize.set(1024, 1024); cabinKey.shadow.bias = -0.0004; cabinKey.shadow.normalBias = 0.005; cabin.add(cabinKey, cabinKey.target);
  const cabinFill = new THREE.PointLight(0x9fb8ff, 0, 2.0, 2); cabinFill.position.set(0.6, 1.3, 0.2); cabin.add(cabinFill);
  const pedalKey = new THREE.SpotLight(0xffd2a0, 0, 2.5, 0.85, 1.0, 1.6); pedalKey.shadow.radius = 6; pedalKey.position.set(0.16, 0.76, 0.84); pedalKey.target.position.set(0.28, 0.6, 0.7); // footwell courtesy lamp under the dash, in front of the shin pedalKey.castShadow = true; pedalKey.shadow.mapSize.set(1024, 1024); pedalKey.shadow.bias = -0.0004; cabin.add(pedalKey, pedalKey.target);
  const bayKey = new THREE.SpotLight(0xe6eeff, 0, 6, 0.6, 0.75, 1.4); bayKey.position.set(-0.8, 2.8, 2.5); bayKey.target.position.set(0.05, 0.9, 1.45); bayKey.castShadow = true; bayKey.shadow.mapSize.set(2048, 2048); bayKey.shadow.bias = -0.0003; bayKey.shadow.normalBias = 0.006; bay.add(bayKey, bayKey.target);
  const bayRim = new THREE.SpotLight(0xc0d0ec, 0, 6, 0.7, 0.8, 1.4); bayRim.position.set(1.6, 1.8, 0.4); bayRim.target.position.set(0, 0.9, 1.6); bay.add(bayRim, bayRim.target);
  const bayWarm = new THREE.PointLight(0xffb070, 0, 3.2, 2); bayWarm.position.set(-0.5, 1.7, 1.8); bay.add(bayWarm); /* v7: work lamp hung from the bonnet, 0.6 m+ off the engine */
  const keyGlint = new THREE.PointLight(0xfff0dc, 0, 0.7, 2); keyGlint.position.set(0.27, 1.13 + DASH_DY, 0.48); cabin.add(keyGlint); // small practical so key nickel and barrel brass read as metal
  const lights = { pedalKey: [pedalKey, 0], cabinKey: [cabinKey, 0], cabinFill: [cabinFill, 0], footLight: [footLight, 0], matFill: [matFill, 0], bayKey: [bayKey, 0], bayRim: [bayRim, 0], bayWarm: [bayWarm, 0], keyGlint: [keyGlint, 0] };
  const setLights = (o) => { for (const [k, [l]] of Object.entries(lights)) l.intensity = o[k] || 0; };

  // title overlay
  const titleTex = canvasTex(1920, 1080, (g, W, H) => { g.clearRect(0, 0, W, H); g.fillStyle = '#f2f2f2'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '200 120px "DejaVu Sans", Arial'; if ('letterSpacing' in g) g.letterSpacing = '42px'; g.fillText('IGNITION', W / 2 + 21, H * 0.47); g.font = '300 36px "DejaVu Sans", Arial'; if ('letterSpacing' in g) g.letterSpacing = '12px'; g.fillStyle = 'rgba(236,236,236,0.92)'; g.fillText('FROM KEY TO COMBUSTION', W / 2 + 6, H * 0.47 + 84); });

  // ---------------------------------------------------------------- world state every frame
  film.everyFrame(({ t, shot, frame }) => {
    const rpm = rpmTrack(t); cabin.userData.underDash.visible = true; rectK.value = shot.sets.includes('garage') ? 0.15 : 1; if (typeof flow !== 'undefined') { flow.visible = false; camLamp.intensity = 0; }
    if (shot.sets.includes('garage')) { updateGarage(garage, shot.garageT ? shot.garageT(t) : 99, { lights: shot.garageLights ?? 1, door: pdoorOpen(t), switchOn: switchOn(t) }); if (shot.air) garage.userData.hazeMat.uniforms.uK.value = 0; } // the real air replaces the fake haze cones
    // vehicle: lights + body rock
    const L = vehicle.userData.lights; const d = dash(t);
    L.ring.emissiveIntensity = 0; /* v7: no LED light guides on a late-90s truck */ L.core.emissiveIntensity = 1.2 * d + 10 * smoothstep(R0 + 0.3, R0 + 0.7, t); /* main beams with the revs */ beams.forEach((b) => (b.intensity = 60 * smoothstep(R0 + 0.3, R0 + 0.7, t))); bulbs.forEach((b) => (b.intensity = 0.1 * d + 0.45 * smoothstep(R0 + 0.3, R0 + 0.7, t))); L.tail.emissiveIntensity = 4.0 * d;
    const life = LIFE(t); const body = vehicle.userData.body; // v7: torque reaction through the mounts, cranking judder, idle shake (see LIFE)
    { const ld = bodyLoad(t); body.rotation.z = -deg(life.bodyRoll + ld.r); body.position.y = life.bounce + ld.y; } /* v11: his weight and the slam */
    { const cu = cabin.userData.driverSeat?.userData.cushion; if (cu) { const d = t - T_DROP; cu.scale.y = d > 0 ? 1 - 0.11 * (1 - Math.exp(-d / 0.07)) - 0.05 * Math.exp(-d / 0.18) * Math.sin(Math.min(1, d / 0.1) * Math.PI / 2) : 1; } } /* v11e: the cushion takes his weight */
    if (shot.sets.includes('bay')) { bay.rotation.z = -deg(life.bodyRoll); bay.position.y = life.bounce; } else { bay.rotation.z = 0; bay.position.y = 0; }
    for (const ex of vehicle.userData.exhaustTips || []) { ex.position.copy(ex.userData.p0); ex.position.x += life.buzz[0] * 2.4; ex.position.y += life.buzz[1] * 2.4 + 0.0006 * Math.sin(t * TAU * 4.3) * life.run; }
    // window fade when the camera passes through
    dust.userData.setTime(t);
    { const gr = vehicle.userData.glassRefl; if (gr) { const hero = shot.name === 'roar' || shot.name === 'exhaust'; gr.envMapIntensity = hero ? 0.35 : 1.0; if ('specularIntensity' in gr) gr.specularIntensity = hero ? 0.3 : 1.0; gr.roughness = 0.05; } } // v10 (AD #7): the tube's star on the windscreen hid the driver
    { // v11: the driver, the doors (the driver's door card swings with the door; dome light while it is open)
      driverRim.intensity = 0; if (shot.sets.includes('garage')) drawDust(t); else footDust.visible = false;
      const da = (shot.sets.includes('garage') || shot.sets.includes('cabin')) ? doorAng(t) : 0; vehicle.userData.setDoor(da); cardPivot.rotation.y = -da; cabin.updateMatrixWorld(true);
      dome.intensity = 0.55 * smoothstep(0.01, 0.07, da);
      if (figure.visible) { const P = figureAt(t);
        if (P.follow) { const B = vehicle.userData.body; B.updateMatrixWorld(true); const w = B.localToWorld(SEAT.clone()); Object.assign(P, { x: w.x, z: w.z, y: w.y, roll: B.rotation.z }); if (P.yaw === undefined) P.yaw = 0;
          const rd = RIDE(t); P.side = (P.side || 0) + 1.2 * rd.lean; P.headRoll = 1.2 * rd.head; P.seatY = (P.seatY ?? 0.94) + rd.dy; } /* v12b: he rides the car, lagging and settling, not bolted to it */
        P.lean = (P.lean || 0) + (P.breathe || 0); poseFigure(figure, P); window.__gdy = groundFeet(figure, { k: groundK(P) }); /* v11e: soles on the floor */
        if (P.feet) { cabin.updateMatrixWorld(true); const pf = pedalFoot(pedalT(t), toeLift(t), SEAT.x - 0.095); figure.userData.R.leg.shoe.userData.flex?.(pf.flex * P.feet);
          const mR = cabin.matrixWorld.clone().multiply(new THREE.Matrix4().compose(pf.pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(-pf.psi, 0, 0)), new THREE.Vector3(1, 1, 1))), mL = cabin.matrixWorld.clone().multiply(LEFT_REST);
          seatFeet(figure, { L: mL, R: mR }, { L: P.feet * (1 - (P.legL?.k ?? 0)), R: P.feet * (1 - (P.legR?.k ?? 0)) }); } /* v13: right foot on the throttle (as in the pedal close-ups), left foot up on the toe board */
        else figure.userData.R.leg.shoe.userData.flex?.(0); /* v14: every frame sets the flex (the timeline scan found it leaking into the walk) */
        const tgt = (n) => (n && n.isVector3 ? n : n === 'handle' ? doorPt(HANDLE_L) : n === 'doorGrip' ? doorPt(GRIP_L) : n === 'wheelL' ? WHEEL_L : WHEEL_R);
        // v11b: gloves. Grips put the curled fingers (12 cm past the wrist, 2 cm palm-side) on the contact; the switch is pressed
        // with the index tip (18 cm). The palm turns to face each contact; the hand closes only as it arrives.
        const reach = (side, ik) => { if (!ik || ik.k <= 0) { figure.userData.setHand(side, 'grip', 0); aimPalm(figure, side, null, 0); return; }
          const sw = ik.target && ik.target.isVector3; const n = sw ? PALM_SW : PALM[ik.target]; const c = tgt(ik.target);
          const g = TUNE.grip[ik.target] || TUNE.grip.def; armIK(figure, side, sw ? c : c.clone().addScaledVector(n, -g.inset).add(g.off || V0), ik.k, { L1: 0.3, L2: sw ? 0.462 : g.along });
          figure.userData.setHand(side, sw ? 'press' : ik.target === 'handle' ? 'hook' : 'grip', smoothstep(0.55, 1, ik.k)); aimPalm(figure, side, n, ik.k); };
        reach('L', P.ikL); reach('R', P.ikR);
        figure.userData.setCatch(P.seat > 0.6 ? 0.25 : 1); } }
    const sg = vehicle.userData.sideGlass.frontL; sg.visible = false; /* v9: driver window wound down for the whole film, so the cut into the cabin cannot pop */ // closed glass except while the camera passes through (the open window read as an empty box)
    if (L.refl) L.refl.emissiveIntensity = 0.036 * 1.2 * d + 9 * smoothstep(R0 + 0.3, R0 + 0.7, t); { const on = smoothstep(R0 + 0.3, R0 + 0.7, t); (L.glasses || []).forEach((gm) => { gm.emissiveIntensity = 2.2 * on; gm.opacity = 0.14 + 0.5 * on; }); } /* v9 (Fable D): a lit halogen fills its whole bowl with light; the bulb alone read as 'off' */ /* warm, brightest at the bowl centre (emissive map) */
    // cabin instruments
    const G = cabin.userData.gauges;
    // starter draw dims the backlight ~30 % with a 7 Hz flicker while cranking; the alternator lifts it ~10 % after the catch
    const dimmed = d * (life.cranking ? 1 - (0.3 + 0.08 * Math.sin(t * TAU * 7)) * smoothstep(T.turnIII, T.turnIII + 0.06, t) - 0.1 * Math.exp(-(t - T.turnIII) / 0.12) : 1 + 0.1 * life.run);
    let sweep = 0; if (t >= T.sweepUp[0]) sweep = t < T.sweepUp[1] ? ease.inOutQuad(smoothstep(T.sweepUp[0], T.sweepUp[1], t)) : 1 - ease.inOutQuad(smoothstep(T.sweepDown[0], T.sweepDown[1], t));
    sweep = 0; /* v7 (Fable B1): a late-90s analog cluster does not sweep; the speedo rests on its pin */
    { const kf = ease.inOutSine(smoothstep(T.turnII + 0.1, T.turnII + 1.5, t)), kt = ease.inOutSine(smoothstep(T.turnII + 0.2, T.turnII + 1.3, t)); /* v11: dead at rest; fuel climbs to its reading over 1.4 s at II, temp lifts off the stop */
      G.speedo.userData.extras = [[G.temp, 6 * kt + 0.6 * Math.sin(t * TAU * 7.3) * (life.cranking ? 1 : 0.4 * life.run)], [G.fuel, 0.62 * kf + 0.004 * Math.sin(t * TAU * 6.1) * (life.cranking || life.run ? 1 : 0)]]; } // needles quiver on the shaking dash
    setGauge(G.speedo, 220 * sweep, dimmed); setGauge(G.tacho, (t >= T.turnIII ? Math.max(0, life.tach + (life.cranking ? 30 * Math.sin(t * TAU * 6.3) : 0)) : 0) / 1000, dimmed);
    G.infoMat.emissiveIntensity = 1.2 * dimmed;
    { const on = (t0, t1) => 2.0 * dimmed * smoothstep(t0, t0 + 0.04, t) * (1 - smoothstep(t1, t1 + 0.05, t)); // bulb check at II; ABS clears after its self-test; charge/oil/engine stay lit while cranking
      const tl = G.tell; const II = T.turnII; const f = 1 / 30; /* v11 (Fable B7): staggered bulb check, each lamp's filament rising over 3 frames */
      const onS = (t0, t1) => 2.0 * dimmed * smoothstep(t0, t0 + 3 * f, t) * (1 - smoothstep(t1, t1 + 0.05, t));
      tl.bat.emissiveIntensity = onS(II, T.alive + 0.3); tl.oil.emissiveIntensity = onS(II + f, T.alive + 0.6); tl.eng.emissiveIntensity = onS(II + 2 * f, T.alive + 1.2);
      tl.brk.emissiveIntensity = onS(II + 3 * f, 99); tl.belt.emissiveIntensity = onS(II + 5 * f, 99); tl.abs.emissiveIntensity = onS(II + 7 * f, II + 2.4); }
    cabin.userData.screenMat.emissiveIntensity = 0.9 * smoothstep(T.turnII + 0.5, T.turnII + 0.8, t) * (life.cranking ? 0.6 : 1); if (G.hvMat) G.hvMat.emissiveIntensity = 0.22 * dimmed;
    cabin.userData.ign.ringMat.emissiveIntensity = 0.6 * d;
    // key + hand
    { const K = keyState(t); const ang = keyAngle(t);
      if (K.abs) key.position.set(...K.abs); else key.position.set(IGN.x + K.dx, IGN.y + K.dy, IGN.z - 0.052 + K.ins);
      key.rotation.set(K.rx, K.ry, ang + K.rz); cabin.userData.ign.barrel.rotation.z = -ang;
      const open = K.abs ? 0 : smoothstep(-0.0005, 0.004, K.ins); cabin.userData.ign.leaves.forEach((lf) => (lf.rotation.y = lf.userData.sx * (0.35 + 1.05 * open))); // the blade pushes the shutter leaves in
      key.visible = t > S.keysOut - 0.05;
      poseHand(hand, mixPose(POSES.relaxed, POSES.pinch, clamp(K.pinch) * (1 - smoothstep(T.release + 0.1, T.release + 0.6, t))));
      hand.visible = key.visible && t < T.release + 0.7;
      if (hand.visible && shot.sets.includes('cabin')) { key.updateMatrixWorld(true); hand.userData.rebuild({ matrixWorld: key.matrixWorld, hx: 0.0055, hy: 0.0165, hz: 0.021, cz: -0.024 }); }
      spill.intensity = 0.05 * dash(t) * (life.cranking ? 0.7 + 0.15 * Math.sin(t * TAU * 7) : 1); } /* cluster light on the glove (Fable B6) */
    const ring = key.userData.ring; ring.visible = !hand.visible; /* never cuts through the glove */ const swing = (t0, a) => (t >= t0 ? a * Math.sin((t - t0) * TAU * 2.0) * Math.exp(-(t - t0) / 0.5) : 0); // 2 Hz pendulum kicked by each detent and the starter
    ring.rotation.x = deg(swing(T.turnI, 3) + swing(T.turnII, 3) + swing(T.turnIII, 8) + (life.cranking ? 0.5 * Math.sin(t * TAU * 7.1) : 0) + (life.run ? 0.4 * life.run * Math.sin(t * TAU * 9.2) : 0)); ring.rotation.z = -keyAngle(t) * 0.9;
    // pedal + shoe
    const p = pedalT(t); setPedal(cabin, p);
    const lift = toeLift(t);
    if (shot.sets.includes('cabin')) footRig(p, lift);
    shoe.visible = shoe.userData.heelShadow.visible = !figure.visible; /* v12 (client: 'an imaginary leg'): the pedal close-up's stand-in foot and trouser leg stood in the footwell in every shot with the driver */
    // engine
    updateEngine(bay, { crank: crankVis(t), rpm, t, roll: life.eRoll, buzz: life.buzz });
    // exhaust vapour (cold-start condensation)
    vapour.begin();
    if (t > T.alive) {
      const rate = 30 + rpm / 40;
      for (const sx of [0.55]) new Emitter(vapour, { /* v10: one exit, born inside the bore */ rate, count: 9000, t0: T.alive, life: [1.0, 2.0], seed: sx > 0 ? 3 : 4,
        spawn: (r) => ({ p: [sx + (r() - 0.5) * 0.035, 0.4 + (r() - 0.5) * 0.035, -1.948], v: [(r() - 0.5) * 0.15, 0.08 + r() * 0.1, -(0.6 + r() * 0.6 + rpm / 3000)] }),
        gravity: [0, 0.12, 0], drag: 1.4, size: (a) => 0.035 + a * 0.36, color: (a, r, age) => { const b = t - age; const chuff = 0.6 + 0.4 * Math.sin(b * TAU * 3.7 + 1.3 * Math.sin(b * TAU * 1.1)); /* v9 (Fable D): dense at the tip, in irregular chuffs, so it visibly leaves the pipe */
          return [0.62, 0.64, 0.67, (0.05 + 0.05 * smoothstep(800, 4000, rpm)) * Math.min(1, 0.55 + a * 40) * Math.pow(1 - a, 1.3) * chuff]; } }).emit(t); /* densest right at the tip, thins as it drifts */ /* grey, thin, thicker with the revs */
    }
    vapour.end();
  });

  film.camNudge = (camera, c, { t, shot }) => {
    if (!shot.sets.includes('cabin') || shot.sets.includes('garage')) return; const L = LIFE(t); const rpm = L.rpm;
    let px = L.cranking ? 0.6 : L.run * (0.25 + 0.55 * smoothstep(1500, 4000, rpm)); px += 3 * Math.exp(-Math.max(0, t - T.turnIII) / 0.13) * (t >= T.turnIII ? 1 : 0);
    if (px < 0.01) return; const k = px * 2 * Math.atan(18 / (c.lens || 35)) / 1920;
    const yaw = k * (Math.sin(t * TAU * 7.3) * 0.8 + 0.6 * snoise1(t * 9.1, 31)), pitch = k * (Math.sin(t * TAU * 8.9 + 1.1) * 0.8 + 0.6 * snoise1(t * 8.3, 32));
    camera.rotateY(yaw); camera.rotateX(pitch); camera.updateMatrixWorld(); };
  // v9 (Nick's Ashen air): dusty garage air lit by the strips as they strike, and by the headlamps in the roar
  const garageAir = (u, lt, ctx) => { const tg = ctx.shot.garageT ? ctx.shot.garageT(ctx.t) : 99, gl = ctx.shot.garageLights ?? 1; const lights = [];
    const hb = smoothstep(R0 + 0.3, R0 + 0.7, ctx.t); // headlamps first: they must never be the ones dropped
    if (hb > 0) for (const sx of [1, -1]) { const p = [sx * LAMP.x, LAMP.y, LAMP.z + 0.06], d = [sx * 0.85 - p[0], -p[1], 8.5 - p[2]]; lights.push({ type: 'spot', pos: p, dir: d, color: [1, 0.9, 0.77], intensity: 30 * hb, /* v11 (Fable D3): cones you can see in the haze */ cosOuter: Math.cos(0.42), cosInner: Math.cos(0.19), range: 14 }); }
    { const o = pdoorOpen(ctx.t); if (o > 0.01) lights.push({ type: 'spot', pos: [PDOOR.x + 6, 2.9, PDOOR.z + 0.5], dir: [-10, -2.9, -0.9], color: [0.78, 0.86, 1.0], intensity: 35 * o * gl, cosOuter: Math.cos(0.2), cosInner: Math.cos(0.1), range: 16 }); } // dawn through the open doorway
    for (const w of DAY.windows) { const p = [w.x - 3.6, w.y1 + 1.4, w.z - 0.4]; lights.push({ type: 'spot', pos: p, dir: [w.x + 2.0 - p[0], -p[1], w.z + 0.4 - p[2]], color: [0.72, 0.84, 1.0], intensity: 80 * gl, cosOuter: Math.cos(0.22), cosInner: Math.cos(0.12), range: 12 }); } // shafts land beside the truck: the air has no shadows, so a shaft through the body would light the air under it // dawn through the wired glass
    BATTENS.forEach((b, i) => lights.push({ type: 'tube', pos: [b.x, b.y - 0.03, b.z - 0.75], dir: [0, 0, 1], len: 1.5, color: [1, 0.96, 0.9], intensity: 6 * stripLevel(i, tg) * gl, k: 1.4 }));
    const hz = ctx.shot.name === 'roar' ? 0.5 : 1; /* v11 (Fable D7): halve the hero haze (milky blacks) */ return { density: 0.011 * hz, haze: [0.0006 * hz, 0.0007 * hz, 0.0009 * hz], noise: 1.35, wind: [0.05, 0.015, 0.03], floor: [0, 0.35], maxDist: 16, g: 0.6, speck: 0, clear: { min: [-0.9, 0.55, -1.75], max: [0.9, 1.95, 0.95], k: 0.85 }, lights }; };
  const garageLevel = (tg) => { if (tg > 50) return 1; let k = 0; BATTENS.forEach((b, i) => (k += stripLevel(i, tg))); return k / BATTENS.length; };
  const exterior = { sets: ['garage', 'vehicle', 'cabin', 'figure'], garageT: garageTg, env: 'garage', envIntensity: 1, fog: new THREE.FogExp2(0x07080a, 0.012), fstop: 5.6, maxCoC: 12, samples: 12, air: garageAir }; // f/5.6: car-scale depth of field, no miniature look
  const closeup = { sets: ['vehicle', 'cabin'], env: 'cabin', envIntensity: 0.55 }; // no mirror floor / garage spots in tight cabin shots
  // ================================================================ SHOTS
  // S1 — the garage wakes, the machine is revealed
  // ---------------------------------------------------------------- ACT 1 (v11): walk-in and entry, nine shots
  film.shot({ name: 'arrive', dur: DUR.arrive, ...exterior, exposure: 1.7, envIntensity: (u, lt, t) => 0.05 + 0.12 * pdoorOpen(t), /* the door opens on dawn; he stands in the slot of light, then steps in */
    cam: camPath({ pos: [[-1.35, 0.78, 4.7], [-0.95, 0.82, 4.15]], look: [[5.3, 1.15, -1.75], [5.3, 1.12, -1.85]], lens: [[0, 30], [1, 35]], ease: 'inOutSine' }), handheld: 0.15,
    update: () => setLights({}) });
  film.shot({ name: 'switch', dur: DUR.switch, ...exterior, exposure: 1.6, fstop: 2.8, envIntensity: 0.12, /* insert: the hand finds the rocker; the first tube flickers behind */
    cam: camPath({ pos: [[4.6, 1.37, -2.95], [4.64, 1.36, -2.9]], look: [[5.52, 1.24, -2.37], [5.52, 1.24, -2.37]], lens: 60, ease: 'linear' }), handheld: 0.25,
    update: () => setLights({}) });
  film.shot({ name: 'reveal', dur: DUR.reveal, ...exterior, envIntensity: (u, lt, t) => 0.15 + 0.85 * garageLevel(garageTg(t)), /* the tubes strike one by one; then he crosses the shop */
    cam: camPath({ pos: [[5.0, 0.42, 6.4], [4.6, 0.95, 3.8]], look: [[0.4, 0.8, 0.8], [1.4, 1.05, -0.7]], lens: [[0, 32], [1, 38]], ease: 'inOutSine' }),
    update: () => setLights({}) });
  film.shot({ name: 'boots', dur: DUR.boots, ...exterior, fstop: 3.5, /* low tracking: four footfalls, the last one stops at the door */
    cam: (u, lt, ctx) => { const P = figureAt(ctx.t); const k = ease.inOutSine(u); const pos = V3(lerp(3.9, 2.6, k), 0.16, lerp(0.2, 0.9, k)); const look = V3(P.x ?? 1.42, 0.13, P.z ?? -0.45);
      return { pos, look, lens: 50, focus: pos.distanceTo(look) }; }, handheld: 0.2,
    update: () => setLights({}) });
  film.shot({ name: 'handle', dur: DUR.handle, ...exterior, fstop: 5.6, /* first contact: the glove on the handle, the latch, the door drawn out */
    cam: camPath({ pos: [[1.5, 0.98, 0.35], [1.46, 0.97, 0.32]], look: [[1.01, 1.07, -0.17], [1.01, 1.07, -0.165]], lens: 65, ease: 'linear' }), handheld: 0.2, /* v11e (Fable): lower, so the fingers are seen going up behind the bar; f/5.6 keeps the hand sharp */
    update: () => setLights({ cabinKey: 0.2 }) });
  film.shot({ name: 'swing', dur: DUR.swing, ...exterior, /* front three-quarter: the door swings toward the lens; he steps round it and turns */
    cam: camPath({ pos: [[3.3, 1.3, 2.9], [3.0, 1.25, 2.6]], look: [[1.2, 1.1, 0.0], [1.15, 1.08, 0.0]], lens: 35, ease: 'inOutSine' }), handheld: 0.15,
    update: () => setLights({ cabinKey: 0.3 }) });
  film.shot({ name: 'sit', dur: DUR.sit, ...exterior, exposure: 1.3, /* v11e: from outside, rear three-quarter: steps up, ducks in, drops into the seat, swings his legs in, leans out */
    cam: ((c) => (u, lt) => (TUNE.cam.sit || c)(u, lt))(camPath({ pos: [[3.3, 1.55, -0.85], [3.1, 1.5, -0.78]], look: [[0.55, 1.1, 0.05], [0.5, 1.02, 0.08]], lens: 45, ease: 'inOutSine' })), handheld: 0.25, /* v12 (client: 'imaginary leg', 'the hump'): long lens from outside, rear three-quarter, framed by the open door and the B-pillar: he ducks in and drops into the seat */
    update: () => setLights({ cabinFill: 0.06 }) });
  film.shot({ name: 'thud', dur: DUR.thud, ...exterior, /* low rear three-quarter: the door accelerates shut, slam, the body rocks; then nothing moves */
    cam: (u, lt, ctx) => { const c = camPath({ pos: [[2.5, 0.85, -1.7], [2.45, 0.86, -1.66]], look: [[1.0, 1.05, 0.2], [1.0, 1.05, 0.2]], lens: 40, ease: 'linear' })(u, lt, ctx);
      const s = ctx.t - T_SLAM; if (s > 0) { const k = 0.006 * Math.exp(-s / 0.09) * Math.sin(s * TAU * 11); c.pos = c.pos.clone().add(V3(0, k, k * 0.5)); } return c; }, handheld: 0.1,
    update: () => setLights({}) });
  film.shot({ name: 'still', dur: DUR.still, ...exterior, exposure: 1.4, /* from the back seat: cap and shoulder black against the screen, one breath, then the hand drops to the pocket */
    cam: camPath({ pos: [[-0.06, 1.5, -0.95], [-0.04, 1.48, -0.88]], look: [[0.36, 1.2, 0.62], [0.36, 1.19, 0.62]], lens: 32, ease: 'inOutSine' }), handheld: 0.2, /* v11b: inboard of his seat back (it filled half the frame) */
    update: () => setLights({ cabinFill: 0.05 }), garageLights: 0.8 });
  // ---------------------------------------------------------------- ACT 2 (v11, Fable B): the key, eight shots
  const keyShot = { ...closeup, sets: ['vehicle', 'cabin'], garageLights: 0.3 };
  film.shot({ name: 'keysOut', objMotion: true, dur: DUR.keysOut, ...keyShot, exposure: 2.2, /* the keys come up out of the dark into one shaft of light; the key is chosen */
    cam: ((c) => (u, lt) => (TUNE.cam.keysOut || c)(u, lt))(camPath({ pos: [[-0.08, 1.18, 0.12], [-0.08, 1.17, 0.15]], look: [[0.235, 0.93, 0.21], [0.235, 0.935, 0.23]], lens: 45, /* v12b: from above the console onto the keys under the rim (the gear knob was in the way) */ aperture: 2.5, ease: 'linear' })), handheld: 0.4,
    update: () => setLights({ cabinKey: 1.1, cabinFill: 0.04, keyGlint: 0.03 }) });
  film.shot({ name: 'reach', objMotion: true, dur: DUR.reach, ...keyShot, exposure: 2.0, /* over the shoulder: the glove travels to the lock; the audience learns where it is */
    cam: ((c) => (u, lt) => (TUNE.cam.reach || c)(u, lt))(camPath({ pos: [[0.24, 1.45, -0.08], [0.225, 1.43, 0.0]], look: [[0.16, 1.15, 0.6], [0.16, 1.15, 0.62]], lens: [[0, 40], [1, 50]], aperture: 2, ease: 'inOutSine' }) /* v12b: over his right shoulder, so the lock reads outboard of the rim and the key goes past it */), handheld: 0.35,
    update: () => setLights({ cabinKey: 1.3, cabinFill: 0.08, keyGlint: 0.03 }) });
  film.shot({ name: 'keyIn', objMotion: true, dur: DUR.keyIn, ...keyShot, exposure: 2.4, focusSettle: 0.05, /* macro profile: the tip touches 3 mm off, slides, finds the slot, holds, pushes */
    cam: camPath({ pos: [[0.31, 1.13, 0.555], [0.305, 1.13, 0.56]], look: [[0.15, 1.142, 0.6], [0.15, 1.142, 0.605]], lens: 40, aperture: 2.5, ease: 'linear' }), handheld: 0.5,
    update: () => setLights({ cabinKey: 1.5, cabinFill: 0.1, footLight: 0.06, keyGlint: 0.03 }) });
  film.shot({ name: 'seatHome', objMotion: true, dur: DUR.seatHome, ...keyShot, exposure: 2.6, /* extreme insert: the last 20 mm, the bitting passing the lit slot, the shoulder lands */
    cam: camPath({ pos: [[0.255, 1.134, 0.578], [0.252, 1.135, 0.582]], look: [[IGN.x, IGN.y + 0.002, IGN.z - 0.02], [IGN.x, IGN.y + 0.002, IGN.z - 0.018]], lens: 62, /* v11c: down the keyIn sight line, closer (the shroud stays at frame left) */ aperture: 3, ease: 'linear' }), handheld: 0.3, /* v11b: side-on to the blade (the head hid the slot) */
    update: () => setLights({ cabinKey: 1.5, cabinFill: 0.1, keyGlint: 0.035 }) });
  film.shot({ name: 'keyTurn', objMotion: true, dur: DUR.keyTurn, ...keyShot, exposure: 2.2, /* anticipation, I, II: the cluster's light spills on the glove */
    cam: camPath({ pos: [[0.265, 1.265, 0.435], [0.26, 1.26, 0.45]], look: [[0.158, 1.148, 0.64], [0.158, 1.148, 0.64]], lens: 46, aperture: 4, ease: 'linear' }), handheld: 0.5, /* v13b: +2 cm z with the wheel (the eye sat inside the rim) */
    update: () => setLights({ cabinKey: 1.4, cabinFill: 0.1, footLight: 0.06, keyGlint: 0.025 }) });
  film.shot({ name: 'cluster', objMotion: true, dur: DUR.cluster, ...keyShot, exposure: 1.6, garageLights: 0.2, handheld: 0.4, focusSettle: 0.04, /* cut on II + 2 frames: the staggered bulb check, the fuel needle climbs, a held lit quiet beat */
    cam: camPath({ pos: [[0.40, 1.315, 0.25], [0.40, 1.305, 0.3]], look: [[0.40, 1.23, 0.627], [0.40, 1.23, 0.627]], lens: [[0, 28], [1, 34]], aperture: 3, ease: 'inOutSine' }),
    update: () => setLights({ cabinKey: 0.3, cabinFill: 0.25, footLight: 0.05 }) }); /* a little warm key stays as shadowless fill (grade continuity, Fable B10) */
  film.shot({ name: 'crank', objMotion: true, dur: DUR.crank, ...keyShot, exposure: 2.2, /* from below: the wrist rolls to III against the spring; everything shakes at 7 Hz */
    cam: camPath({ pos: [[0.3, 1.085, 0.47], [0.298, 1.087, 0.478]], look: [[IGN.x + 0.02, IGN.y, IGN.z - 0.02], [IGN.x + 0.02, IGN.y, IGN.z - 0.02]], lens: 42, aperture: 3, ease: 'linear' }), handheld: 0.4, /* v11b: wider (70 mm was all glove) */
    update: () => setLights({ cabinKey: 1.3, cabinFill: 0.1, keyGlint: 0.03 }) });
  film.shot({ name: 'crankCluster', objMotion: true, dur: DUR.crankCluster, ...keyShot, exposure: 1.6, garageLights: 0.2, /* the starter drags the cluster down; tach kicks */
    cam: camPath({ pos: [[0.40, 1.295, 0.31], [0.40, 1.293, 0.32]], look: [[0.40, 1.23, 0.627], [0.40, 1.23, 0.627]], lens: 36, aperture: 3, ease: 'linear' }), handheld: 0.5,
    update: () => setLights({ cabinKey: 0.3, cabinFill: 0.25, footLight: 0.05 }) });
  // ---------------------------------------------------------------- ACT 3 (v11, Fable C): three attempts
  // current -> coil -> attempt 1 (a kernel that dies) -> turning over (lumpy, from the engine front) -> still holding (cab)
  // -> attempt 2 (a cough) -> the spark (time nearly frozen, held arc, wrinkled shell) -> power stroke -> firing order
  // (four cylinders, one crank) -> catch -> release (the catch again, from the cab) -> settle.
  const H = harness.userData; const HLEN = H.path.getLength();
  const COIL = (() => { const end = H.path.getPointAt(1); bay.updateMatrixWorld(true); let best = null, bd = 1e9; const v = new THREE.Vector3();
    for (const b of bay.userData.banks) b.coils.forEach((c) => { c.getWorldPosition(v); const d = v.distanceTo(end); if (d < bd) { bd = d; best = c; } }); return best; })();
  const coilBox = new THREE.Box3().setFromObject(COIL);
  window.__COIL = () => { const o = {}; bay.updateMatrixWorld(true); o.end = H.path.getPointAt(1).toArray(); o.coils = []; for (const b of bay.userData.banks) b.coils.forEach((c, i) => { const v = new THREE.Vector3(); c.getWorldPosition(v); o.coils.push([b.side, i, ...v.toArray().map((x) => +x.toFixed(3))]); }); const out = []; bay.traverse((m) => { if (m.isMesh && m.material && m.material.transmission > 0) { const v = new THREE.Vector3(); m.getWorldPosition(v); out.push(v.toArray().map((x) => +x.toFixed(3))); } }); o.translucent = out.slice(0, 8); return o; }; const COILC = coilBox.getCenter(new THREE.Vector3()), COILTOP = V3(COILC.x, coilBox.max.y, COILC.z);
  // v11b: coil #1 flares through an additive glow shell (cloned coil materials rendered white)
  const coilGlow = new THREE.Mesh(rbox(0.054, 0.048, 0.078, 0.014), new THREE.MeshBasicMaterial({ color: 0x6f9fff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  coilGlow.name = 'coilGlow'; COIL.name = 'coil1';
  window.__COILDBG = { c: COILC.toArray(), top: COILTOP.toArray(), box: [coilBox.min.toArray(), coilBox.max.toArray()], end: H.path.getPointAt(1).toArray() };
  { const q = new THREE.Quaternion(); COIL.getWorldQuaternion(q); coilGlow.quaternion.copy(q); const c = new THREE.Vector3(); COIL.getWorldPosition(c); coilGlow.position.copy(c); harness.add(coilGlow); }
  coilGlow.visible = false; /* v11c: an additive shell read as a white plastic box: the flare is light, not a solid */
  const coilLight = new THREE.PointLight(0x7aa8ff, 0, 0.35, 2); coilLight.position.copy(COILTOP).add(V3(-0.02, 0.03, 0.02)); harness.add(coilLight);
  const coilFlash = (k) => { coilLight.intensity = 0.9 * k; };
  // the HT pulse: from the connector, down the coil's lit face, into the plug well
  const htCurve = (() => { const r = Math.max(coilBox.max.x - coilBox.min.x, coilBox.max.z - coilBox.min.z) * 0.5 + 0.003; const o = V3(0.62, 0, 0.78).normalize().multiplyScalar(r);
    return curve([[COILTOP.x, COILTOP.y + 0.004, COILTOP.z], [COILTOP.x + o.x * 0.7, COILTOP.y - 0.01, COILTOP.z + o.z * 0.7], [COILC.x + o.x, COILC.y, COILC.z + o.z], [COILC.x + o.x, coilBox.min.y + 0.006, COILC.z + o.z], [COILC.x, coilBox.min.y - 0.01, COILC.z]]); })();
  const ht = pulseTube(htCurve, 0.0026, { color: 0x7fb4ff }); ht.material.uniforms.uGain.value = 4.0; ht.material.uniforms.uLen.value = 0.35; harness.add(ht);
  const htLight = new THREE.PointLight(0x8ab8ff, 0, 0.35, 2); harness.add(htLight);
  const headU = (lt) => lerp(H.u0 - 0.03, 1.0, ease.inOutQuad(clamp(lt / 2.8))); // v11e: the pulse comes out of the bulkhead boot
  const bayLights = () => setLights({ bayKey: 4.6, bayRim: 2.0, bayWarm: 1.0 });
  const pulseAt = (u, gain = 5.5) => { const U = H.pulse.material.uniforms; U.uHead.value = u; U.uBase.value = 0.08; U.uGain.value = gain; H.light.position.copy(H.path.getPointAt(clamp(u))); };
  const hideHT = () => { ht.material.uniforms.uHead.value = -1; ht.material.uniforms.uGain.value = 0; htLight.intensity = 0; coilFlash(0); };
  // C1 — riding ahead of the pulse: through the firewall grommet, along the coil rail
  film.shot({ name: 'current', objMotion: true, dur: DUR.current, sets: ['bay', 'harness'], env: 'garage', envIntensity: 0.55, exposure: 1.5, bloom: [0.1, 0.3, 1.0], fstop: 2.2, handheld: 0.3,
    cam: (u, lt) => { const uh = headU(lt); const h = H.path.getPointAt(uh); const k = ease.inOutSine(u); /* v11c: high over the driver bank, the pulse comes through the grommet and runs to coil #1 (riding alongside hit the servo) */
      const pos = V3(lerp(0.56, 0.4, k), lerp(1.36, 1.2, k), lerp(1.66, 1.5, k)); const look = V3(lerp(0.4, 0.3, k), lerp(1.0, 0.95, k), lerp(1.1, 1.2, k)).lerp(h, 0.35); return { pos, look, lens: lerp(32, 40, k), focus: pos.distanceTo(h) }; },
    update: ({ lt }) => { bay.userData.radiator.visible = true; bay.userData.frontPanel.visible = true; cabin.userData.dash.visible = true; pulseAt(headU(lt), 8.0); H.light.intensity = 0.5; hideHT(); bayLights(); } });
  // C4 — coil #1: the current reaches the connector, the coil fires, a blue line races down the boot; dive after it to black
  film.shot({ name: 'coil', objMotion: true, dur: DUR.coil, sets: ['bay', 'harness'], env: 'garage', envIntensity: 0.5, exposure: 1.45, bloom: [0.12, 0.3, 1.0], flashOut: 0.3, flashColor: 0x000000, handheld: 0.25,
    cam: camPath({ pos: [[COILC.x - 0.06, COILTOP.y + 0.19, COILC.z + 0.09], [COILC.x - 0.05, COILTOP.y + 0.09, COILC.z + 0.08], [COILC.x - 0.045, coilBox.min.y + 0.015, COILC.z + 0.07]], /* v11c: from the engine side, the brake reservoir behind it */
      look: [[COILC.x, COILTOP.y, COILC.z], [COILC.x, COILC.y, COILC.z], [COILC.x, coilBox.min.y - 0.03, COILC.z]], lens: [[0, 50], [1, 40]], aperture: 3, ease: 'inOutCubic' }),
    update: ({ lt }) => { bay.userData.radiator.visible = true; bay.userData.frontPanel.visible = true; bayLights(); pulseAt(1.02, 5.5 * (1 - smoothstep(0.5, 0.9, lt)));
      H.light.intensity = 0.35 * (1 - smoothstep(0.55, 0.9, lt)); const fire = smoothstep(0.5, 0.58, lt) * Math.exp(-Math.max(0, lt - 0.58) / 0.35); coilFlash(1.6 * fire);
      const hu = lerp(-0.05, 1.05, smoothstep(0.85, 1.45, lt)); ht.material.uniforms.uHead.value = hu; ht.material.uniforms.uBase.value = 0.0; ht.material.uniforms.uGain.value = 4.0 * (1 - smoothstep(1.6, 2.2, lt));
      htLight.position.copy(htCurve.getPointAt(clamp(hu))); htLight.intensity = 0.18 * smoothstep(0.8, 0.9, lt) * (1 - smoothstep(1.5, 2.0, lt)) + 0.25 * fire; } });
  // cylinder shots share these
  const studio = cyl.userData.studio; const STUDIO0 = { kp: studio.key.position.clone(), kt: studio.key.target.position.clone(), ka: studio.key.angle };
  const bank = [cyl]; for (const dx of [2.45, 4.9, 7.35]) { const c = buildCylinder({ M: cyl.userData.M, studio: false, backdrop: false }); c.position.x = dx; c.visible = false; cyl.add(c); bank.push(c); }
  const FIRE_OFF = [0, 540, 180, 360]; // firing order 1-3-4-2 along the row
  const STUDIO_I = { key: studio.key.intensity, rim: studio.rim.intensity, low: studio.low.intensity, amb: studio.amb.intensity };
  const studioK = (k) => { for (const n of ['key', 'rim', 'low', 'amb']) studio[n].intensity = STUDIO_I[n] * k; };
  const single = () => { bank.slice(1).forEach((c) => (c.visible = false)); studio.key.position.copy(STUDIO0.kp); studio.key.target.position.copy(STUDIO0.kt); studio.key.angle = STUDIO0.ka; studioK(1); };
  const integ = (rate, phi0, dur) => { const tab = []; let a = phi0; for (let i = 0; i <= Math.ceil(dur * 100) + 1; i++) { tab.push(a); a += rate(i / 100) / 100; } return (lt) => { const x = clamp(lt * 100, 0, tab.length - 1.001); const i = Math.floor(x); return lerp(tab[i], tab[i + 1], x - i); }; };
  const cutaway = { objMotion: true, sets: ['cylinder'], env: 'studio', envIntensity: 0.4 };
  // C5 — attempt 1: the mixture is squeezed, one weak arc, a kernel the size of the gap swells, wobbles and dies
  const phiA1 = (lt) => 560 + 60 * lt;
  film.shot({ name: 'attempt1', ...cutaway, dur: DUR.attempt1, samples: 4, exposure: 0.5, flashIn: 0.25, flashColor: 0x000000, bloom: [0.25, 0.4, 1.6],
    cam: camPath({ pos: [cp(0.42, 2.26, 0.95), cp(0.25, 2.36, 0.6)], look: [cp(0.0, 2.43, -0.05), cp(0.0, 2.45, -0.03)], lens: 40, aperture: 8, ease: 'inOutSine' }),
    update: ({ lt, frame }) => { single(); updateCylinder(cyl, phiA1(lt), { frame, burn: 0.15, sparkGain: 0.6, embers: false }); } });
  // C3 — turning over: from the engine front, belt and pulleys turn in lumps (slow at each compression), the engine rocks
  film.shot({ name: 'turnover', objMotion: true, dur: DUR.turnover, sets: ['bay'], env: 'garage', envIntensity: 0.7, exposure: 2.1, samples: 6, handheld: 0.3,
    cam: camPath({ pos: [[0.45, 0.72, 2.27], [0.42, 0.71, 2.21]], look: [[0.0, 0.62, 1.95], [0.0, 0.62, 1.95]], lens: 35, aperture: 2.5, ease: 'inOutSine' }),
    update: () => { bay.userData.radiator.visible = false; bay.userData.frontPanel.visible = false; bayLights(); } });
  // still holding: the glove on the key at III, the cluster sagging with every compression
  film.shot({ name: 'holding', objMotion: true, dur: DUR.holding, ...keyShot, exposure: 2.0, garageLights: 0.2, handheld: 0.5,
    cam: camPath({ pos: [[0.27, 0.98 + DASH_DY, 0.38], [0.268, 0.985 + DASH_DY, 0.395]], look: [[0.23, 1.04 + DASH_DY, 0.63], [0.23, 1.04 + DASH_DY, 0.63]], lens: 30, aperture: 3, ease: 'linear' }), /* v13b: up with the dash, +2 cm z with the wheel (the eye sat inside his right knee) */
    update: () => setLights({ cabinKey: 1.0, cabinFill: 0.12, keyGlint: 0.03 }) });
  // C7 — attempt 2: from crown level looking up at the plug; a ragged half-front, then a shove on the crown
  const phiA2 = integ((lt) => (lt < 1.5 ? 90 : lt < 1.9 ? 200 : 70), 646, DUR.cough);
  film.shot({ name: 'cough', ...cutaway, dur: DUR.cough, samples: 5, exposure: 0.48, bloom: [0.28, 0.4, 1.6],
    cam: camPath({ pos: [cp(0.30, 2.33, 0.35), cp(0.28, 2.31, 0.33)], look: [cp(0.0, 2.47, 0.0), cp(0.0, 2.47, 0.0)], lens: 28, aperture: 8, ease: 'linear', shake: [[0, 0], [0.6, 0], [0.64, 0.012], [0.8, 0]], shakeFreq: 9 }),
    update: ({ lt, frame }) => { single(); updateCylinder(cyl, phiA2(lt), { frame, burn: 0.5, embers: false }); } });
  // C8 — the spark: time nearly frozen (6 deg/s). Dark, silent; the arc strikes and is held 14 frames; the shell grows
  const phiSp = (lt) => 694 + 6 * lt, cphiSp = (lt) => (lt < 1.0 ? phiSp(lt) : 700 + 3.5 * (lt - 1.0)); // the shell grows inside the frame (R ~0.3 by the cut)
  film.shot({ name: 'spark', ...cutaway, dur: DUR.spark, samples: 4, focusSettle: 0,
    exposure: (u, lt) => (lt < 0.95 ? 0.4 : lt < 1.5 ? 0.25 : lerp(0.25, 0.46, smoothstep(1.5, 3.2, lt))), bloom: (u, lt) => (lt > 0.95 && lt < 1.5 ? [0.12, 0.3, 1.6] : [0.3, 0.42, 1.6]),
    cam: camPath({ pos: [cp(0.10, 2.44, 0.22), cp(0.10, 2.44, 0.22), cp(0.17, 2.41, 0.46)], look: [cp(GAP_POINT.x, GAP_POINT.y, GAP_POINT.z), cp(GAP_POINT.x, GAP_POINT.y, GAP_POINT.z), cp(GAP_POINT.x, GAP_POINT.y - 0.03, GAP_POINT.z)], lens: [[0, 70], [0.35, 70], [1, 48]], aperture: 4, ease: 'inOutSine' }),
    update: ({ lt, frame }) => { single(); studioK(lt < 0.95 ? 0.3 : lt < 1.5 ? 0.05 : lerp(0.05, 0.55, smoothstep(1.5, 3.2, lt))); updateCylinder(cyl, phiSp(lt), { frame, cphi: cphiSp(lt), sparkHold: lt >= 1.0 && lt < 1.47 ? 1 : 0, sparkGain: 3.0, arcScale: 1.8, embers: false }); } });
  // C9 — power stroke: the shell reaches the bore and crown, the pressure flash, the crown is driven down; pull back to the crank
  const phiPw = integ((lt) => 15 + 385 * smoothstep(1.0, 4.2, lt) ** 1.6, 721, DUR.power);
  film.shot({ name: 'power', ...cutaway, dur: DUR.power, samples: 6, exposure: (u) => lerp(0.44, 0.5, smoothstep(0.2, 0.6, u)), bloom: [0.3, 0.45, 1.6],
    cam: camPath({ pos: [cp(0.085, 2.442, 0.18), cp(0.9, 2.2, 2.0), cp(2.0, 1.7, 3.6), cp(1.1, 1.3, 4.3)], look: [cp(0.0, 2.48, -0.02), cp(0.0, 2.1, -0.1), cp(0.0, 1.3, -0.2), cp(0, 1.15, -0.2)], lens: [[0, 60], [0.35, 30], [1, 28]], aperture: [[0, 8], [0.4, 3], [1, 2]], ease: 'inOutCubic', shake: [[0, 0.0], [0.27, 0.0], [0.29, 0.03], [0.42, 0.0]], shakeFreq: 9 }),
    update: ({ lt, frame }) => { single(); const p = phiPw(lt); updateCylinder(cyl, p, { frame, cphi: p - 9 }); } }); // continues the spark shot's shell
  // C10 — firing order: four cylinders on one crank, 1-3-4-2, the gaps between flashes shrinking until they strobe
  const phiF = integ((lt) => 300 + 2700 * smoothstep(0.0, 3.6, lt) ** 2, 760, DUR.firing);
  film.shot({ name: 'firing', ...cutaway, dur: DUR.firing, samples: 6, exposure: 0.5, bloom: [0.3, 0.45, 1.6],
    cam: camPath({ pos: [cp(-3.0, 2.7, 4.4), cp(-2.3, 2.25, 3.6)], look: [cp(3.4, 1.5, -0.3), cp(3.8, 1.45, -0.3)], lens: [[0, 26], [1, 31]], aperture: 2, ease: 'inOutSine' }),
    update: ({ lt, frame }) => { bank.forEach((c, i) => { c.visible = true; updateCylinder(c, phiF(lt) - FIRE_OFF[i], { frame: frame + i * 7 }); });
      studio.key.position.set(1.5, 7.0, 7.5); studio.key.target.position.set(3.7, 1.6, -0.3); studio.key.angle = 0.95; studioK(1); studio.key.intensity = 140; studio.rim.intensity = STUDIO_I.rim * 1.8; } });
  // C11 — catch: the locked-off bay, a little wider than v10 so the belt end is in frame
  film.shot({ name: 'alive', objMotion: true, dur: DUR.alive, samples: 3, sets: ['bay'], env: 'garage', envIntensity: 0.55, exposure: 1.4,
    cam: camPath({ pos: [[0.62, 1.78, 2.5], [0.6, 1.775, 2.485]], look: [[0.02, 0.95, 1.45], [0.02, 0.95, 1.45]], lens: 27, aperture: 1.5, ease: 'linear' }), breathe: 0.15,
    update: () => { bayLights(); bay.userData.radiator.visible = true; bay.userData.frontPanel.visible = true; } });
  // C12 — release: the same catch from the cab (story clock replays it): the tach jumps and overshoots, the key springs back
  film.shot({ name: 'release', objMotion: true, dur: DUR.release, ...keyShot, exposure: 1.9, garageLights: 0.2, handheld: 0.35, clock: (lt) => T.alive - 0.2 + lt,
    cam: camPath({ pos: [[0.12, 1.26, 0.4], [0.125, 1.255, 0.415]], look: [[0.25, 1.18, 0.63], [0.24, 1.175, 0.63]], lens: 32, aperture: 3, ease: 'inOutSine' }), /* v11b: inboard of the wheel rim (it filled the frame) */
    update: () => setLights({ cabinKey: 0.9, cabinFill: 0.2, footLight: 0.05, keyGlint: 0.03 }) });
  // C13 — settle: the idle hunts and steadies; a slow push to the fuel rail, which hands over to the line
  film.shot({ name: 'settle', objMotion: true, dur: DUR.settle, samples: 3, sets: ['bay'], env: 'garage', envIntensity: 0.55, exposure: 1.4,
    cam: camPath({ pos: [[0.55, 1.6, 2.3], [0.32, 1.2, 1.9]], look: [[0.05, 0.95, 1.5], [0.128, 0.92, 1.62]], lens: [[0, 40], [1, 55]], aperture: 2, ease: 'inOutSine' }),
    update: () => { bayLights(); bay.userData.radiator.visible = true; bay.userData.frontPanel.visible = true; } });
  // S10 — follow the line: fuel rail -> feed line -> firewall -> footwell -> pedal
  const lineCurve = curve([[0.128, 0.915, 1.66], [0.128, 0.915, 1.4], [0.128, 0.915, 1.14], [0.17, 0.93, 1.06], [0.24, 0.945, 1.03], [0.3, 0.95, 0.99], [0.31, 0.92, 0.95], [0.33, 0.8, 0.92], [0.34, 0.71, 0.87], [0.35, 0.64, 0.8], [0.348, 0.6, 0.765], [0.348, 0.572, 0.752]]);
  const lineMesh = mesh(tube(lineCurve.getPoints(200).slice(104), 0.0055, { tubular: 120, radial: 14 }), mat.brushed(0xb8bcc0, 30, 1)); cabin.add(lineMesh);
  { // v11e (client: 'the fuel line back into the chassis should at least have a connector'): a bulkhead union where the
    // line comes through into the footwell, and a floor grommet with a flare nut where it goes back down into the chassis
    const brass = mat.brushed(0x9a8350, 20, 1), rub = mat.rubber(0x0b0b0c, 0.75), steel = mat.brushed(0x8c9094, 30, 1);
    const at = (u) => ({ p: lineCurve.getPointAt(u), t: lineCurve.getTangentAt(u) });
    const along = (o, t) => { o.quaternion.setFromUnitVectors(V3(0, 1, 0), t); return o; };
    let ub = 0.5; for (let u = 0.45; u <= 0.75; u += 0.002) if (lineCurve.getPointAt(u).z > 0.97) ub = u; // bulkhead crossing (cab side)
    { const { p, t } = at(ub); cabin.add(along(mesh(cylG(0.022, 0.022, 0.004, 32), rub, { pos: p.toArray() }), t)); // grommet flange on the bulkhead
      const nut = along(mesh(hexBolt(0.0105, 0.012), brass), t); nut.position.copy(p).addScaledVector(t, 0.008); cabin.add(nut);
      cabin.add(along(mesh(cylG(0.0075, 0.0075, 0.02, 24), brass, { pos: p.clone().addScaledVector(t, 0.022).toArray() }), t)); }
    { const th = -Math.atan2(0.2, 0.28), n = V3(0, Math.cos(th), Math.sin(th)), top = V3(0, 0.645, 0.86).addScaledVector(n, 0.01); // toe-board top face (cabin.js)
      let uf = 1; for (let u = 0.8; u <= 1; u += 0.0005) if (lineCurve.getPointAt(u).sub(top).dot(n) < 0) { uf = u; break; }
      const pf = lineCurve.getPointAt(uf); pf.addScaledVector(n, -pf.clone().sub(top).dot(n));
      cabin.add(along(mesh(cylG(0.02, 0.022, 0.006, 32), rub, { pos: pf.clone().addScaledVector(n, 0.002).toArray() }), n)); // grommet in the toe board
      cabin.add(along(mesh(cylG(0.011, 0.012, 0.012, 24), rub, { pos: pf.clone().addScaledVector(n, 0.009).toArray() }), n));
      let un = uf; for (let u = uf; u > 0.8; u -= 0.0005) if (lineCurve.getPointAt(u).sub(top).dot(n) > 0.02) { un = u; break; }
      const nut = along(mesh(hexBolt(0.0095, 0.011), steel), lineCurve.getTangentAt(un)); nut.position.copy(lineCurve.getPointAt(un)); cabin.add(nut); } }
  const flow = pulseTube(lineCurve, 0.0072, { color: 0xffb040 }); flow.material.uniforms.uGain.value = 1.1; flow.material.uniforms.uLen.value = 0.12; flow.visible = false; stage.scene.add(flow);
  const camLamp = new THREE.PointLight(0xcfe0ff, 0, 0.9, 2); stage.scene.add(camLamp);
  film.shot({ name: 'line', dur: DUR.line, sets: ['bay', 'cabin'], env: 'garage', envIntensity: 0.55, exposure: 0.65, /* v10 (AD #2): it sat +167 % over alive */ flashOut: 0.04, flashColor: 0x000000,
    cam: (u, lt) => { const k = ease.inOutSine(u); const s = lerp(0.2, 0.52, k); const p = lineCurve.getPointAt(s); const tg = lineCurve.getTangentAt(s); /* v10 (Fable C): starts past the runners, a little higher */
      const pos = p.clone().add(V3(0.11, 0.16, 0)).addScaledVector(tg, -0.12); /* v7: rides above the new runners, not through them */ const look = lineCurve.getPointAt(Math.min(1, s + 0.12)).add(V3(0, -0.005, 0));
      return { pos, look, lens: 28, roll: 0, focus: pos.distanceTo(look), aperture: 3 }; },
    update: ({ u }) => { cabin.userData.dash.visible = true; bay.userData.radiator.visible = true; bay.userData.frontPanel.visible = true; setLights({ bayKey: 4.6, bayRim: 2.0, bayWarm: 1.0 });
      flow.visible = true; const k = ease.inOutSine(u); flow.material.uniforms.uHead.value = lerp(0.1, 0.48, k) + 0.12; camLamp.position.copy(stage.camera.position); camLamp.intensity = 0.25; } });
  // S11 — the foot presses the throttle
  film.shot({ name: 'pedal', objMotion: true, dur: DUR.pedal, sets: ['cabin', 'vehicle'], env: 'cabin', envIntensity: 0.6, exposure: 4.2,
    cam: camPath({ pos: [[0.84, 0.665, 0.57], [0.77, 0.65, 0.595]], look: [[0.27, 0.64, 0.735], [0.27, 0.636, 0.735]], lens: 26, aperture: 3.5, ease: 'outSine' }), handheld: 0.8, /* v9: a slow push toward the foot */
    update: () => { setLights({ footLight: 0.3, cabinFill: 0.08, pedalKey: 0.7, matFill: 1.3 }); cabin.userData.underDash.visible = false; }, garageLights: 0.2 });
  // S12 — fuel: injection, then the bigger blast
  const phi12 = track([[0, 598], [1.9, 668], [2.35, 699], [3.0, 760]], 'linear');
  film.shot({ name: 'fuel', objMotion: true, dur: DUR.fuel, samples: 5, sets: ['cylinder'], env: 'studio', envIntensity: 0.25, exposure: (u) => lerp(0.48, 0.42, smoothstep(0.75, 0.85, u)), bloom: [0.3, 0.45, 1.6], /* v9: hard cut in (no stale blue card) */
    cam: camPath({ pos: [cp(-0.05, 2.24, 0.7), cp(0.15, 2.18, 0.95), cp(0.7, 1.95, 2.2)], look: [cp(-0.32, 2.3, -0.05), cp(-0.18, 2.3, -0.1), cp(0, 2.0, -0.15)], lens: [[0, 40], [0.7, 36], [1, 30]], aperture: [[0, 9], [1, 3]], ease: track([[0, 0], [0.75, 0.32], [1, 1]], 'inOutCubic'), shake: [[0, 0], [0.78, 0], [0.82, 0.04], [1, 0.01]], shakeFreq: 10 }),
    update: ({ lt, frame }) => { cyl.userData.injBody.material = cyl.userData.injSatin; updateCylinder(cyl, phi12(lt), { frame, fuelBoost: 1.6, injWindow: [612, 668] }); } });
  // S13a — exhaust breathes out
  film.shot({ name: 'exhaust', dur: DUR.exhaust, ...exterior, handheld: 0.5, /* v11: 4 s: the burst, then chuffs at firing rate as the revs fall */
    cam: camPath({ pos: [[1.25, 0.32, -3.05], [1.4, 0.36, -2.78]], look: [[0.42, 0.46, -1.9], [0.46, 0.5, -1.9]], lens: 40, ease: 'linear', shake: 0.004, shakeFreq: 6 }),
    update: () => { setLights({}); driverRim.intensity = 0.6; } });
  // S13b — the roar: headlights, body rocks on its mounts, title
  film.shot({ name: 'roar', dur: DUR.roar, ...exterior, handheld: 0.2, /* v11 (Fable D): low at a dark lamp; it strikes; crane back and up as the cones grow; lock off for the blips; cut, no fade */
    cam: camPath({ pos: [[1.1, 0.55, 3.2], [2.6, 0.82, 5.0], [4.3, 1.05, 6.8], [4.3, 1.05, 6.8]], look: [[0.62, 0.86, 2.2], [0.4, 0.9, 1.4], [0.2, 0.95, 0.6], [0.2, 0.95, 0.6]], lens: [[0, 40], [0.5, 50], [1, 50]], ease: track([[0, 0], [0.5, 1], [1, 1]], 'inOutSine') }),
    update: () => { setLights({}); driverRim.intensity = 0.9; } });
  // S14 — title on black, then black (Nick: impact, then stillness; the film needs a tail)
  film.shot({ name: 'title', dur: DUR.title, sets: [], env: null, exposure: 1, samples: 1, cam: camPath({ pos: [[0, 1, 5]], look: [0, 1, 0], lens: 35 }),
    overlay: (u, lt) => ({ tex: titleTex, alpha: smoothstep(0.7, 1.5, lt) * (1 - smoothstep(4.5, 5.3, lt)) }) }); /* v11: black, title up, the engine is switched off under it (2.5 s), silence, fade, black */

  // ---------------------------------------------------------------- sound cue sheet (consumed by tools/audio.py)
  film.cue(LIGHTS0, 'lights', { n: 9, gap: 0.21 }); /* nine battens striking, motivated by his switch */
  film.cue(S.arrive + 0.4, 'pdoor', {}); film.cue(S.switch + 1.1, 'switch', {}); film.cue(T_LATCH, 'cardoor', { open: 1 }); film.cue(T_SLAM, 'cardoor', { open: 0 });
  { let prev = 0; for (let t = 0; t < S.handle; t += 0.004) { const inA = t < S.reveal + 2.3; const s = inA ? sA(t) : sC(t); const ph = Math.floor(s / STRIDE); const key = (inA ? 0 : 1000) + ph; if (key !== prev && s > 0.05) film.cue(t, 'step', { inside: t > S.arrive + 2.4 ? 1 : 0, k: ph % 2 }); prev = key; } }
  film.cue(T_DROP, 'seat', {});
  film.cue(S.keysOut + 0.4, 'jingle', {}); film.cue(S.keysOut + 1.6, 'jingle', { soft: 1 });
  film.cue(S.keyIn + 0.45, 'keytick', {}); film.cue(S.keyIn + 1.12, 'keytick', { soft: 1 }); film.cue(S.seatHome + 0.48, 'keyIn', {});
  [T.turnI, T.turnII, T.turnIII].forEach((t, i) => film.cue(t, 'detent', { i }));
  film.cue(T.turnII + 0.05, 'chime', {});
  // v11 act 3: the starter is loud in the cab and the bay, muffled inside the cylinder, gone for the frozen spark
  film.cue(T.turnIII, 'crank', { until: S.attempt1 }); film.cue(S.attempt1, 'crank_bg', { until: S.turnover }); film.cue(S.turnover, 'crank', { until: S.cough }); film.cue(S.cough, 'crank_bg', { until: S.spark });
  film.cue(S.power + 1.0, 'crank_bg', { until: T.alive });
  film.cue(S.current, 'zap', { len: 2.9 }); film.cue(S.coil + 0.5, 'spark_hit', { soft: 1 }); film.cue(S.coil + 1.0, 'whoosh', { len: 1.4, dir: 'down' });
  film.cue(S.attempt1 + 2.33, 'fizz', {}); film.cue(S.cough + 0.6, 'cough', {});
  film.cue(S.spark + 1.0, 'spark_hit', {}); film.cue(S.spark + 1.25, 'swell', { g: -9 }); film.cue(S.power + 1.2, 'boom', { big: 1 }); /* the pressure flash drives the crown down */
  film.cue(T.alive, 'catch', {});
  film.cue(S.line, 'whoosh', { len: 1.2, dir: 'through' }); film.cue(S.pedal, 'whoosh', { len: 0.8, dir: 'down' });
  T.revs.forEach(([p, r, d], i) => film.cue(p, 'rev', { i, release: r, depth: d })); film.cue(T.press[0], 'pedal', {}); film.cue(T.off, 'keyoff', {}); film.cue(T.blip[0], 'blip', { k: 0 }); film.cue(T.blip[1], 'blip', { k: 1 });
  film.cue(S.exhaust, 'impact', {});
  film.cue(S.title + 0.7, 'title', {}); film.cue(R0 + 0.3, 'relay', {}); /* v11e: the headlamp relay clicks as they strike */
  // combustion events inside the macro shots (each spark = a muffled boom)
  const shotStart = (n) => film.shots.find((s) => s.name === n).start;
  const addBooms = (name, phiFn, dur) => { let prev = phiFn(0); for (let lt = 0.01; lt < dur; lt += 0.01) { const p = phiFn(lt); if (Math.floor((p - CYCLE.spark) / 720) > Math.floor((prev - CYCLE.spark) / 720)) film.cue(shotStart(name) + lt, 'boom', { big: name === 'fuel' ? 1 : 0 }); prev = p; } };
  addBooms('power', phiPw, DUR.power); FIRE_OFF.forEach((o) => addBooms('firing', (lt) => phiF(lt) - o, DUR.firing)); addBooms('fuel', phi12, 3.0);
  film.cue(shotStart('fuel') + 1.9 * 0 + 0.55, 'inject', { len: 1.2 });
  // break the factory-new look: world-space roughness variation everywhere, dust on what faces up (bay most, cabin least)
  applyWear(vehicle, { rough: 0.07, dust: 0.05, grime: 0.25, grimeColor: 0x2a2622, grimeY: [0.25, 0.45] }); /* v10 (AD #3): road film only low down; it dulled the whole lower door */ /* v8: road film darkens, it does not turn black trim beige */ applyWear(cabin, { rough: 0.06, dust: 0.012 }); applyWear(bay, { rough: 0.12, dust: 0.14, grime: 0.55, grimeColor: 0x1d1a16, grimeY: [0.3, 0.85] });
  applyWear(harness, { rough: 0.08, dust: 0.04 }); applyWear(cyl, { scale: 0.1, rough: 0.08, dust: 0.0 }); applyWear(garage, { rough: 0.05, dust: 0.0 });
  window.__LIFE = LIFE;
  window.CF_EXTRA = { rpm: rpmTrack, ambience: (t) => { const s = film.shotAt(t); return s.name; } };
  film.curves = () => ({ rate: 100, rpm: Array.from({ length: Math.ceil(film.duration * 100) + 1 }, (_, i) => rpmTrack(i / 100)), shotAt: Array.from({ length: Math.ceil(film.duration * 100) + 1 }, (_, i) => film.shotAt(i / 100).name) });
  return film;
}
