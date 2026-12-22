// ASHEN LAB — the block: look-dev bench for scenes/ashen/monolith.js (the carved slab and the logo).
// Every shot is 1 s and freezes film time at one moment of the carving (tFilm), under the film's space light (engine/space.js: sky,
// hard sun with shadows, the space env). Render stills at 0.5, 1.5, 2.5, ... A few shots move the camera or a light with the
// shot's own local time (lt, 0..1 s) while film time stays frozen: render them at x.2 / x.5 / x.8 to see the highlight travel.
// The monolith is driven exactly as film.js drives it (pieceMotion about each piece's centre, logoAt, the carved -> clean swap at b80,
// the finale's disk key / star rim / lens fill and the 'spaceBH' env). Thin beams and a hot spot at beamAt(i, t) stand in for the ships.
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { Sprites } from '../../engine/fx.js';
import { spaceSky, bakeSpaceEnv, sunLight } from '../../engine/space.js';
import { SUN_DIR, SHIPS, BH } from '../ashen/layout.js';
import { beamAt, shipAt, logoAt, pieceMotion, DISK_N } from '../ashen/choreo.js';
import { addShots, SHIP_LOCAL } from '../ashen/cams.js';
import { START, DUR, BT } from '../ashen/beats.js';
import { buildMonolith } from '../ashen/monolith.js';
import { beamMesh } from '../ashen/blocking.js';
import { spaceEnvScene } from '../ashen/ship.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const ss = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
// the film's cameras: collect the shot definitions without building the film
const C = {}; addShots(null, (name, look, o) => { C[name] = Object.assign({ name, dur: DUR[name], start: START[name] }, o); }, { LOOK: {}, COCKPIT: {}, HERO: {}, VOIDL: {} });
const filmCamAt = (name, t) => { const s = C[name]; const lt = Math.min(Math.max(t - s.start, 0), s.dur); const u = lt / s.dur; return s.cam(u, lt, { t, lt, u, shot: s }); };
const fixed = (pos, look, lens) => ({ pos, look, lens, roll: 0, focus: pos.distanceTo(look), aperture: 0 });
export const SCAN_T = [BT(30), BT(31.5)];   /* the lead's targeting scan (film.js sets M.U.uScanT to the same) */

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  stage.camera.near = 0.1; stage.camera.far = 40000; stage.prevCam.near = 0.1; stage.prevCam.far = 40000;
  const film = new Film(stage, { fps: 30 });
  film.meta = { name: 'ashenlab_block', version: 'v3', title: 'ASHEN LAB block', size: [width, height], samples: 6, mbps: 12, fixShots: [], test: [0.5, 12.5] };
  const set = new THREE.Group();
  const sky = spaceSky({ sunDir: SUN_DIR }); set.add(sky);
  const sun = sunLight({ sunDir: SUN_DIR, intensity: 3.4 }); sun.castShadow = true;
  const sc = sun.shadow.camera; sc.left = -62; sc.right = 62; sc.top = 46; sc.bottom = -46; sc.near = 1; sc.far = 1200; sc.updateProjectionMatrix();
  sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  set.add(sun, sun.target);
  bakeSpaceEnv(stage, { name: 'space' });
  bakeSpaceEnv(stage, { name: 'spaceBH', blackHole: { pos: BH.pos, rs: BH.rs, diskIn: BH.diskIn, diskOut: BH.diskOut, diskNormal: DISK_N, at: [-20, 15, 220] } });
  set.add(new THREE.HemisphereLight(0x1e2a3c, 0x161c26, 0.08));   /* the film's faint fill (<= 3% of the sun, Fable r1) */
  // the finale's lights (film.js): warm key from the disk, cool star rim, cool lens fill; and the reveal's light sweep (lead: left to right, ~1.5 s)
  const diskKey = new THREE.DirectionalLight(0xffc89a, 0), starRim = new THREE.DirectionalLight(0x9db6ff, 0), camFill = new THREE.DirectionalLight(0xa8bcff, 0), heroRim = new THREE.DirectionalLight(0xdfe8ff, 0);
  for (const l of [diskKey, starRim, camFill, heroRim]) { l.castShadow = false; set.add(l, l.target); }
  const sweep = new THREE.PointLight(0xffffff, 0, 0, 2); sweep.castShadow = false; set.add(sweep);
  let envMap = null;
  if (/blockenv/.test(location.search)) { const envSc = spaceEnvScene(); envSc.add(spaceSky({ sunDir: SUN_DIR, sun: 0, sunGlow: 0.3, stars: 0.15 })); envMap = stage.envFromScene('blockEnv', envSc, { size: 512, pos: [0, 0, 0], near: 0.1, far: 400 }); }
  const tB = performance.now();
  const M = await buildMonolith({ envMap }); set.add(M.group); set.add(M.logo); set.add(M.cleanLogo);
  M.U.uScanT.value.set(SCAN_T[0], SCAN_T[1]);
  const buildMs = Math.round(performance.now() - tB);
  for (const o of [M.group, M.logo, M.cleanLogo]) o.traverse((m) => { if (m.isMesh) m.userData.noBatch = true; });
  const beams = SHIPS.map(() => { const b = beamMesh(); set.add(b); return b; });
  const fx = new Sprites(64, { falloff: 1.6, tailFade: 0.3 }); fx.userData.noBatch = true; set.add(fx);
  film.addSet('lab', set);
  globalThis.__mono = M; globalThis.__monoBuildMs = buildMs;

  film.everyFrame(({ t: tAbs, shot }) => {
    const tw = globalThis.__tune || {};
    const t = tw.t != null ? tw.t : shot.tFilm;   /* frozen film time */
    const lt = Math.min(Math.max(tAbs - shot.start, 0), 1);
    M.U.uTime.value = t; const L = logoAt(t); M.U.uLogoHeat.value = tw.heat != null ? tw.heat : (shot.heat != null ? shot.heat : L.heat);
    for (const p of M.pieces) { const m = pieceMotion(p.def, t, p.centre); p.mesh.quaternion.copy(m.quat); p.mesh.position.copy(p.centre).add(m.pos).sub(p.centre.clone().applyQuaternion(m.quat));
      p.mesh.visible = !shot.logoOnly; }
    const clean = tw.clean != null ? tw.clean : t >= BT(80);   /* film.js swaps carved -> clean on the cut at b80 */
    M.logo.visible = !clean; M.cleanLogo.visible = clean;
    for (const g of [M.logo, M.cleanLogo]) { if (shot.logoFixed) { g.position.set(0, 0, 0); g.quaternion.identity(); g.scale.set(1, 1, 1); } else { g.position.copy(L.pos); g.quaternion.copy(L.quat); g.scale.copy(L.scale).multiplyScalar(L.fade ?? 1); } }
    const LP = shot.logoFixed ? V() : L.pos;
    sun.target.position.copy(LP); sun.position.copy(LP).addScaledVector(SUN_DIR, 500); sun.target.updateMatrixWorld();
    // the finale's lights, as film.js sets them (fin = 1 once the camera has turned)
    const fin = shot.finale ? 1 : 0; const toBH = BH.pos.clone().sub(LP).normalize(); const cam = shot.camAt(lt);
    diskKey.intensity = 4.2 * fin; diskKey.position.copy(LP).addScaledVector(toBH, 400); diskKey.target.position.copy(LP); diskKey.target.updateMatrixWorld();
    const toCam = cam.pos.clone().sub(LP).normalize(); camFill.intensity = 0.3 * fin; camFill.position.copy(LP).addScaledVector(toCam, 400); camFill.target.position.copy(LP); camFill.target.updateMatrixWorld();
    starRim.intensity = 1.1 * fin; starRim.position.copy(LP).addScaledVector(V(-0.75, 0.55, 0).normalize(), 400); starRim.target.position.copy(LP); starRim.target.updateMatrixWorld();
    heroRim.intensity = shot.reveal ? 2.6 : 0; heroRim.position.copy(LP).addScaledVector(V(-0.35, 0.62, -0.7).normalize(), 400); heroRim.target.position.copy(LP); heroRim.target.updateMatrixWorld();
    sky.userData.setBlackHole({ enabled: !!shot.finale, time: t, pos: BH.pos, rs: BH.rs, diskIn: BH.diskIn, diskOut: BH.diskOut, diskNormal: DISK_N, spin: 1.2, diskGain: 2.5 });
    // the reveal's light sweep: a bright point light crossing the logo left to right in front of it (x -55 -> +55 over the shot)
    sweep.intensity = shot.sweep ? shot.sweep : 0; sweep.color.setHex(0xffffff); if (shot.sweep) sweep.position.set(-55 + 110 * ss(0.05, 0.95, lt), 7, 32);
    // the film's reveal sweep (lead, v3b): PointLight 0xe4ecff, decay 2, x -62 -> +62 at y -4, z 14 over BT(80)..BT(82.5) (linear here)
    if (shot.revealLight) { const k = Math.min(Math.max((t - BT(80)) / (BT(82.5) - BT(80)), 0), 1); sweep.intensity = tw.revealI ?? shot.revealLight; sweep.color.setHex(0xe4ecff); sweep.position.set(-62 + 124 * k, -4, 14); }
    fx.begin();
    SHIPS.forEach((S, i) => { const b = beamAt(i, t); beams[i].visible = false; if (!b.on || tw.noBeams || shot.logoOnly) return;
      const s = shipAt(i, t); const from = SHIP_LOCAL.muzzle.clone().applyQuaternion(s.quat).add(s.pos);
      if (s.visible) { beams[i].userData.set(from, b.to); beams[i].scale.x = beams[i].scale.z = 0.35; }
      fx.push(b.to.x, b.to.y, b.to.z + 0.15, b.to.x, b.to.y, b.to.z + 0.15, 0.5, 3, 1.6, 0.6, 1); });
    fx.end();
  });
  const LOOK = { sets: ['lab'], env: 'space', envIntensity: 1, background: new THREE.Color(0), exposure: 1.0, bloom: [0.4, 0.25, 1.8], mist: 0.012, breathe: 0, shutter: 0,
    aoStrength: 0.35, samples: 6, minSamples: 6, grade: { grain: 0.008, vignette: 0.22, ca: 0.3, sat: 1.0, contrast: 1.04, lift: [0, 0, 0], soft: 0.4 } };
  const HERO = { bloom: [0.16, 0.3, 3.0] };
  // camf(lt) -> camera; a fixed camera is a constant
  const shot = (name, tFilm, camf, o = {}) => { const cf = typeof camf === 'function' ? camf : () => camf; film.shot(Object.assign({}, LOOK, { name, dur: 1, tFilm, camAt: cf, cam: (u, lt) => cf(lt) }, o)); };
  const fc = (label, filmShot, beat, o) => { const t = BT(beat); shot(label, t, filmCamAt(filmShot, t), o); };
  const lerpV = (a, b, k) => a.clone().lerp(b, k);
  // ---- v3 look-dev shots (the brief's six)
  /* 0 a grazing raking-light pass 2 m off the raw face, travelling +x (towards the sun's side) */
  shot('rake+x', BT(20), (lt) => { const p = lerpV(V(-34, 3, 7), V(-26, 3.6, 7), lt); return fixed(p, p.clone().add(V(22, -1.2, -1.9)), 30); });
  /* 1 the same pass travelling -x (away from the sun's side), over the bottom crust stencils */
  shot('rake-x', BT(20), (lt) => { const p = lerpV(V(24, -11, 7), V(16, -11.4, 7), lt); return fixed(p, p.clone().add(V(-22, -1.0, -1.9)), 30); });
  /* 2 the MASTER angle, the raw block */
  shot('master', BT(26), fixed(V(-20, 9, 152), V(4, 2, 5), 35));
  /* 3 the scan mid-sweep (MASTER angle) */
  shot('scanMid', (SCAN_T[0] + SCAN_T[1]) / 2, fixed(V(-20, 9, 152), V(4, 2, 5), 35));
  /* 4 just after the sweep: the outlines glowing, fading */
  shot('scanAfter', SCAN_T[1] + 0.35, fixed(V(-20, 9, 152), V(4, 2, 5), 35));
  /* 5 the scan, closer: the line crossing the emblem */
  shot('scanClose', SCAN_T[0] + 0.3 * (SCAN_T[1] - SCAN_T[0]), fixed(V(-6, 3, 48), V(-22, 0, 5), 35));
  /* 6 a close kerf during the top cut (the brief's b38) */
  shot('kerf38', BT(38), fixed(V(-12, 15.5, 27), V(-30, 10.2, 5), 35));
  /* 7 the same camera when the beam has just passed the look point (b41.3) */
  shot('kerf41.3', BT(41.3), fixed(V(-12, 15.5, 27), V(-30, 10.2, 5), 35));
  /* 8 the clean logo hero, a bright light sweeping across it (render at 8.2, 8.5, 8.8) */
  shot('heroSweep', BT(84), fixed(V(0, 0.2, 83), V(0, -0.6, 5), 32), Object.assign({ logoFixed: true, logoOnly: true, sweep: 3500, reveal: true }, HERO));
  /* 9 the clean logo under the finale's warm disk key (env 'spaceBH', star rim, lens fill), the film's own camera */
  shot('finale94', BT(94), filmCamAt('shatter', BT(94)), { finale: true, logoOnly: true, env: 'spaceBH', grade: Object.assign({}, LOOK.grade, { ca: 0 }) });
  /* 10 the finale, a fixed 3/4 on the clean logo under the same lights */
  shot('finaleFix', BT(93), () => { const L = logoAt(BT(93)); return fixed(L.pos.clone().add(V(14, 4, 70).applyQuaternion(L.quat)), L.pos.clone().add(V(0, -1, 0).applyQuaternion(L.quat)), 32); }, { finale: true, logoOnly: true, env: 'spaceBH', grade: Object.assign({}, LOOK.grade, { ca: 0 }) });
  // ---- the carving story through the film's own cameras, and checks
  fc('glide20', 'skim', 20);            /* 11 raw face, skimming */
  fc('kerf41', 'kerf1', 41);             /* 12 the top crust cut, the beam biting */
  fc('kerf42.6', 'kerf1', 42.6);         /* 13 the top slab lets go */
  fc('warp58.5', 'master2', 58.5);         /* 14 the trimmed blank, slabs falling away */
  fc('master70', 'master3', 70);         /* 15 the rough silhouette */
  fc('engrave75.5', 'engrave', 75.5);    /* 16 "by Claude.ai" written in fire */
  fc('sweep78', 'sweep', 78);            /* 17 the polishing sweep */
  fc('reveal81', 'reveal', 81, Object.assign({ reveal: true }, HERO));   /* 18 the logo */
  shot('wall43.5', BT(43.5), fixed(V(-21, 14.5, 15), V(-27, 10.2, 2.5), 35));            /* 19 a fresh cut wall, 3/4 close (the top cut) */
  shot('edge', BT(30), fixed(V(52, 22, 30), V(38, 13, 4), 35));                           /* 20 the slab's corner, side and top stencils */
  shot('front0', BT(10), fixed(V(0, 0, 150), V(0, 0, 0), 35));                            /* 21 the raw face, straight on */
  shot('back75', BT(75), fixed(V(10, 6, -110), V(0, 0, 0), 35));                          /* 22 from behind */
  shot('cleanTag', BT(84), fixed(V(4, -9, 22), V(9, -5.8, 5), 30), { logoFixed: true });   /* 23 the clean logo's tagline, low 3/4 */
  shot('top', BT(26), fixed(V(-10, 40, 30), V(0, 15, 0), 35));                            /* 24 the top face stencils */
  // ---- v3b
  shot('master13', 13, fixed(V(-20, 9, 152), V(4, 2, 5), 35));                            /* 25 the MASTER at t 13 s */
  shot('graze34', 13, (lt) => fixed(lerpV(V(-74, 5, 26), V(-66, 5, 34), lt), V(8, 0, 5), 35));   /* 26 a 3/4 grazing view, moving (26.2 / 26.8: the band moves) */
  shot('masterMove', 13, (lt) => fixed(lerpV(V(-40, 9, 152), V(0, 9, 152), lt), V(4, 2, 5), 35));   /* 27 the MASTER trucking 40 m (27.2 / 27.8) */
  const revCam = (t) => { const k = ss(BT(80.5), BT(83.5), t); return fixed(lerpV(V(-47, -12, 88), V(-3.4, 3.5, 91), k), lerpV(V(0, 1, 5), V(0, 5, 5), k), 32); };
  for (const b of [80.6, 81.2, 81.8, 82.4]) shot('revSweep' + b, BT(b), revCam(BT(b)), Object.assign({ logoOnly: true, reveal: true, revealLight: 520 }, HERO));   /* 28-31 the film's reveal light sweep */
  return film;
}
