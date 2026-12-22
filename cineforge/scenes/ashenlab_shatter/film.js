// ASHEN LAB — the shatter (v3 r1): look-dev bench for scenes/ashen/shatter.js through the film's OWN finale cameras (cams.js turn,
// shatter, date, end at their real film times), on the film's finale stage: the space sky with the black hole, the sun, the disk's
// warm key / lens fill / star rim (as film.js sets them), the spaceBH reflections, the clean logo on logoAt(t) until T_X, the cracks
// and shards (buildShatter with the film's camAt) and the horizon flashes drawn by spacefx.js as film.js draws them.
// A still at film time t here is the film's frame at t (minus the ships, the dust and the date).
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { spaceSky, bakeSpaceEnv, sunLight } from '../../engine/space.js';
import { SUN_DIR, BH } from '../ashen/layout.js';
import { BT, START, DUR } from '../ashen/beats.js';
import { logoAt, DISK_N, T_X } from '../ashen/choreo.js';
import { addShots } from '../ashen/cams.js';
import { buildMonolith } from '../ashen/monolith.js';
import { makeFX } from '../ashen/spacefx.js';
import { buildShatter, shardClock } from '../ashen/shatter.js';
import { clamp, smoothstep as ss } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const FIN = ['turn', 'shatter', 'date', 'end'];
const C = {}; addShots(null, (name, look, o) => { C[name] = Object.assign({}, o); }, { LOOK: {}, COCKPIT: {}, HERO: {}, VOIDL: {} });   /* the film's camera definitions */

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  stage.camera.near = 0.1; stage.camera.far = 40000; stage.prevCam.near = 0.1; stage.prevCam.far = 40000;
  const film = new Film(stage, { fps: 30 }); film.mbPerSample = false;
  film.meta = { name: 'ashenlab_shatter', version: 'v3r1', title: 'ASHEN LAB shatter', size: [width, height], samples: 6, mbps: 12, fixShots: [], test: [T_X - 0.3, T_X + 0.5] };
  const set = new THREE.Group();
  const sky = spaceSky({ sunDir: SUN_DIR }); set.add(sky);
  const sun = sunLight({ sunDir: SUN_DIR, intensity: 3.4 }); sun.castShadow = false; set.add(sun, sun.target);
  set.add(new THREE.HemisphereLight(0x1e2a3c, 0x161c26, 0.08));
  const diskKey = new THREE.DirectionalLight(0xffc89a, 0), starRim = new THREE.DirectionalLight(0x9db6ff, 0), camFill = new THREE.DirectionalLight(0xc8ccd4, 0);
  for (const l of [diskKey, starRim, camFill]) { l.castShadow = false; set.add(l, l.target); }
  bakeSpaceEnv(stage, { name: 'spaceBH', blackHole: { pos: BH.pos, rs: BH.rs, diskIn: BH.diskIn, diskOut: BH.diskOut, diskNormal: DISK_N, at: [-30, 5, 200] } });   /* as film.js */
  const M = await buildMonolith(); set.add(M.cleanLogo); M.cleanLogo.traverse((o) => { if (o.isMesh) o.userData.noBatch = true; });
  const fx = makeFX({ maxSprites: 12000 }); set.add(fx.group); if (fx.rocks && fx.rocks.mesh) fx.rocks.mesh.visible = false;
  film.addSet('lab', set);

  // the shots: a hold before the turn, then the film's four finale shots at their own start times
  const LOOK = { sets: ['lab'], env: 'spaceBH', envIntensity: 1, background: new THREE.Color(0), exposure: 1.0, bloom: [0.4, 0.25, 1.8], mist: 0.012, aoStrength: 0.35,
    breathe: 0.4, shutter: 0.5, minSamples: 4, samples: 6, grade: { grain: 0.012, vignette: 0.26, ca: 0, sat: 1.0, contrast: 1.06, lift: [0.004, 0.005, 0.008], gamma: [1, 1, 1], gain: [1.01, 1.0, 0.99], soft: 0.45 } };
  film.shot(Object.assign({}, LOOK, { name: 'pre', dur: START.turn, cam: () => C.turn.cam(0, 0, { t: START.turn, lt: 0, u: 0 }) }));
  for (const n of FIN) film.shot(Object.assign({}, LOOK, C[n], { name: n, dur: DUR[n] }));
  const camAt = (shot, t) => shot.cam(clamp((t - shot.start) / shot.dur), t - shot.start, { t, lt: t - shot.start, u: clamp((t - shot.start) / shot.dur), shot, film, stage });
  const filmCamAt = (tt) => { const sh = film.shots.find((x) => tt >= x.start && tt < x.start + x.dur) || film.shots[film.shots.length - 1]; return camAt(sh, tt); };
  const SHT = await buildShatter({ cleanLogo: M.cleanLogo, envMap: null, camAt: filmCamAt }); set.add(SHT.group);
  const LX = logoAt(T_X); const BHX = { pos: BH.pos, rs: BH.rs, diskN: DISK_N };
  film.debug = { SHT, M, filmCamAt, fx };
  const storyT = (t) => (t >= T_X ? T_X + shardClock(t) : t);

  film.everyFrame(({ t, shot }) => {
    const cam = camAt(shot, t); const camPos = cam.pos;
    const L = logoAt(t); M.U.uTime.value = t; M.U.uLogoHeat.value = 0;
    M.cleanLogo.visible = L.visible; M.cleanLogo.position.copy(L.pos); M.cleanLogo.quaternion.copy(L.quat); M.cleanLogo.scale.copy(L.scale);
    SHT.update(t, { logoXf: L, logoAtX: LX, cam: { pos: camPos, look: cam.look, lens: cam.lens, height }, bh: BHX });
    // the finale's lights, as film.js
    const kf = ss(BT(89.5), BT(91.5), t); const at = L.visible ? L.pos : V(-36, 0, 228); const toBH = BH.pos.clone().sub(at).normalize();
    diskKey.intensity = 4.2 * kf; diskKey.position.copy(at).addScaledVector(toBH, 400); diskKey.target.position.copy(at); diskKey.target.updateMatrixWorld();
    const toCam = camPos.clone().sub(at).normalize(); camFill.intensity = 0.45 * kf; camFill.position.copy(at).addScaledVector(toCam, 400); camFill.target.position.copy(at); camFill.target.updateMatrixWorld();
    starRim.intensity = 1.1 * kf; starRim.position.copy(at).addScaledVector(V(-0.75, 0.55, 0.0).normalize(), 400); starRim.target.position.copy(at); starRim.target.updateMatrixWorld();
    sun.target.position.copy(at); sun.position.copy(at).addScaledVector(SUN_DIR, 500); sun.target.updateMatrixWorld();
    // the horizon flashes, as film.js
    fx.begin({ cam: { pos: camPos, look: cam.look } });
    for (const F of SHT.flashes) { const tau = t - F.t; if (tau < -0.02 || tau > 0.6) continue; fx.horizonFlash(F.pos, tau, { cam: { pos: camPos, look: cam.look }, size: F.size || 10, ring: 0.2 }); }   /* film.js draws the shard flashes with ring 0.2 */
    fx.end();
    sky.userData.set({ stars: 0.95 });
    const gulp = SHT.flashes.reduce((a, F) => { const d = t - F.t; return d >= 0 && d < 0.5 ? Math.max(a, Math.exp(-d / 0.12)) : a; }, 0);
    sky.userData.setBlackHole({ enabled: shot.name !== 'pre' || t > BT(88), time: storyT(t), pos: BH.pos, rs: BH.rs, diskIn: BH.diskIn, diskOut: BH.diskOut, diskNormal: DISK_N, spin: 1.2, diskGain: 2.5 * (1 + 0.6 * gulp) });
  });
  return film;
}
