// ASHEN lab: the space effects (scenes/ashen/spacefx.js) on a stand-in block and ships. Nine short shots.
// Film time of each shot start (s): beamWide 0, beamClose 3.5, macro 6.5, kerf 9, warpInWide 14, warpIn30 15.8, warpOut 17.6, dust 19.8, rock 22.8, then (v24) flare 25.8, scan 28.3, burst 31.3, pull 34.3, horizon 37.3, closePass 38.7 (end 40.7).
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { FACE_Z, SPEED, SUN_DIR, SHIPS, BH } from '../ashen/layout.js';
import { DISK_N } from '../ashen/choreo.js';
import { spaceSky } from '../../engine/space.js';
import { starfield, blockingShip } from '../ashen/blocking.js';
import { makeFX } from '../ashen/spacefx.js';
import { clamp, lerp, smoothstep as ss } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0), _m = new THREE.Matrix4();
export const META = { name: 'ashenlab_fx', version: 'v1', title: 'ASHEN lab: space effects', size: [960, 540], samples: 1, mbps: 8, fixShots: [] };
export const SHOTS = [['beamWide', 3.5], ['beamClose', 3.0], ['macro', 2.5], ['kerf', 5.0], ['warpInWide', 1.8], ['warpIn30', 1.8], ['warpOut', 2.2], ['dust', 3.0], ['rock', 3.0],
  ['flare', 2.5], ['scan', 3.0], ['burst', 3.0], ['pull', 3.0], ['horizon', 1.4], ['closePass', 2.0]];
const START = {}; { let s = 0; for (const [n, d] of SHOTS) { START[n] = s; s += d; } }
export const LAB_START = START;

export async function buildFilm({ width = 960, height = 540 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  stage.camera.near = 0.1; stage.camera.far = 40000; stage.prevCam.near = 0.1; stage.prevCam.far = 40000;
  const film = new Film(stage, { fps: 30 }); film.meta = Object.assign({}, META, { size: [width, height] }); film.mbPerSample = false;
  const world = new THREE.Group(); film.addSet('world', world);
  const sun = new THREE.DirectionalLight(0xfff3e4, 3.2); sun.position.copy(SUN_DIR).multiplyScalar(500); world.add(sun); world.add(sun.target);
  world.add(new THREE.HemisphereLight(0x2a3550, 0x050608, 0.22)); const stars = starfield(); world.add(stars);
  const sky = spaceSky({ sunDir: SUN_DIR }); world.add(sky); sky.visible = false;
  const sunSrc = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(60, 56, 48), toneMapped: false })); sunSrc.userData.noBatch = true; sunSrc.visible = false; world.add(sunSrc);
  const block = new THREE.Mesh(new THREE.BoxGeometry(80, 30, 10), new THREE.MeshStandardMaterial({ color: 0x5d6066, roughness: 0.75, metalness: 0.15 })); block.userData.noBatch = true; world.add(block);
  const ships = SHIPS.map((s, i) => { const g = blockingShip(i); g.visible = false; g.traverse((c) => { c.userData.noBatch = true; }); world.add(g); return g; });
  const fx = makeFX({ maxSprites: 12000 }); world.add(fx.group);
  const spot = new THREE.PointLight(0xffa860, 0, 40, 2); spot.userData.noBatch = true; world.add(spot);
  film.debug = { fx, ships, spot };

  const face = (u, v, dz = 0) => V(u, v, FACE_Z + dz);
  const out = (pos, look, lens) => ({ pos, look, lens, roll: 0, focus: pos.distanceTo(look), aperture: 0 });
  const aim = (i, pos, target) => { const g = ships[i]; g.visible = true; g.position.copy(pos); _m.lookAt(pos, target, UP); g.quaternion.setFromRotationMatrix(_m); return g; };
  const muzzle = (g) => g.userData.muzzle.clone().applyQuaternion(g.quaternion).add(g.position);

  /* a cut along the top edge by ship i: beam, impact, kerf; returns the hit point */
  const KERF_CACHE = new Map();
  function cut(c, { ship = 0, tB0, tOff = 1e9, u0 = 36, speed = 20, v = 10.2, power = 1, cam }) {
    const t = c.t; const te = Math.min(t, tOff); const u = u0 - speed * Math.max(0, te - tB0); const hit = face(u, v, -0.02); const on = t >= tB0 && t < tOff;
    const g = aim(ship, SHIPS[ship].station, hit); const from = muzzle(g);
    const D = globalThis.__fxoff || {};
    if (on && !D.beam) fx.beam(from, hit, { t, power, seed: ship + 1, cam });
    const key = [u0, speed, v].join(); let K = KERF_CACHE.get(key);
    if (!K) { const pts = [], ct = []; for (let uu = u0; uu >= -40; uu -= 0.5) { pts.push([uu, v, FACE_Z + 0.0]); ct.push((u0 - uu) / speed); } K = { pts, ct }; KERF_CACHE.set(key, K); }
    if (!D.kerf) fx.kerf(K.pts, K.ct.map((x) => x + tB0), t, { normal: [0, 0, 1], seed: 3, cam });
    let res = null;
    if (t >= tB0 && t < tOff + 2.2) {
      const dir = hit.clone().sub(from).normalize();
      if (D.impact) return hit;
      res = fx.impact(hit.clone().setZ(FACE_Z), [0, 0, 1], { t, power, seed: 7, cam, vel: on ? [-speed, 0, 0] : [0, 0, 0], dir: dir.toArray(), tOn: tB0, tOff });
      spot.position.fromArray(res.light.pos); spot.color.set(res.light.color); spot.intensity = res.light.intensity; spot.distance = res.light.distance; spot.decay = res.light.decay;
    }
    return hit;
  }

  const BIG = fx.rocks.list.reduce((a, b) => (b.size > a.size ? b : a));
  const lab = {
    beamWide: { cam: (u, lt, c) => out(V(-10 + 4 * u, 25, 92 - 3 * u), V(12, 13, 35), 35), fx(c, cam) { cut(c, { tB0: c.t - c.lt, cam }); } },
    beamClose: { cam: (u, lt, c) => { const t = c.t; const tB0 = t - lt - 0.6; const uu = 30 - 20 * (t - tB0); return out(V(uu - 6.5, 7.4, 10.5 + 2 * u), V(uu + 1, 10.2, FACE_Z), 40); }, fx(c, cam) { cut(c, { tB0: c.t - c.lt - 0.6, u0: 30, cam }); } },
    macro: { cam: (u, lt, c) => { const tB0 = c.t - lt - 0.5; const uu = 24 - 8 * (c.t - tB0); return out(V(uu - 2.4, 9.2 + 0.2 * u, FACE_Z + 2.4 - 0.4 * u), V(uu + 0.2, 10.2, FACE_Z), 70); }, fx(c, cam) { cut(c, { tB0: c.t - c.lt - 0.5, u0: 24, speed: 8, cam }); } },
    kerf: { cam: (u, lt, c) => out(V(6 + 4 * u, 14.5, 19 - 2 * u), V(11, 10, FACE_Z), 38), fx(c, cam) { cut(c, { tB0: c.t - c.lt + 0.2, tOff: c.t - c.lt + 1.7, u0: 28, cam }); } },
    warpInWide: { cam: (u, lt, c) => out(V(64 - 4 * u, 4, 100), V(-75, -14, 108), 18), fx(c, cam) { const S = SHIPS[1]; const tau = c.t - (c.t - c.lt + 0.6); fx.warpIn(S.station, S.from, tau, { accent: S.accent, drop: 42, seed: 2, cam });
      if (tau >= 0) { const p = S.station.clone().addScaledVector(S.from, 42 * Math.exp(-tau / 0.22)); aim(1, p, face(-10, 0)); } } },
    warpIn30: { cam: (u, lt, c) => { const S = SHIPS[2]; return out(S.station.clone().add(V(24 - 3 * u, 10, 4)), S.station.clone().addScaledVector(S.from, 18), 35); }, fx(c, cam) { const S = SHIPS[2]; const tau = c.t - (c.t - c.lt + 0.6); fx.warpIn(S.station, S.from, tau, { accent: S.accent, drop: 42, seed: 3, cam });
      if (tau >= 0) { const p = S.station.clone().addScaledVector(S.from, 42 * Math.exp(-tau / 0.22)); aim(2, p, face(-6, -10)); } } },
    warpOut: { cam: (u, lt, c) => { const S = SHIPS[0]; return out(S.station.clone().add(V(-34 + 4 * u, 8, 34)), S.station.clone().add(V(6, 5, 0)), 35); }, fx(c, cam) { const S = SHIPS[0]; const tau = c.t - (c.t - c.lt + 0.5); const away = V(0.55, 0.6, 0.58).normalize();
      if (tau < 0.02) aim(0, S.station.clone().addScaledVector(away, 0.5 * Math.max(0, tau + 0.5)), face(0, 0)); fx.warpOut(S.station, away, tau, { accent: S.accent, cam }); } },
    dust: { cam: (u, lt, c) => out(V(-30 + 60 * u, 12, 20), V(-30 + 60 * u + 14, 26, 70), 28), fx(c, cam, vel) { fx.dust(c.t, cam.pos, vel); } },
    rock: { clock: (lt) => film.rockT0 + lt, cam: (u, lt, c) => { const o = BIG; const dx = Math.cos(o.az), dy = Math.sin(o.az); return out(V(dx * (o.R - 45), dy * (o.R - 45), 60), V(dx * o.R, dy * o.R, 6), 35); }, fx() {} },
    flare: { cam: (u, lt, c) => out(V(30, 6, 120), V(-5, 4, 60), 35),
      src(c) { const k = ss(0, 1, c.u); return [lerp(0.95, -0.35, k), lerp(0.38, 0.12, k)]; },
      fx(c, cam) { const [xs, ys] = lab.flare.src(c); const f = V(-35, -2, -60).normalize(), r = V().crossVectors(f, UP).normalize(), u = V().crossVectors(r, f); const P = f.clone().addScaledVector(r, (12 / 35) * (16 / 9) * xs).addScaledVector(u, (12 / 35) * ys).normalize().multiplyScalar(5000).add(cam.pos);
        sunSrc.visible = true; sunSrc.position.copy(P); sunSrc.scale.setScalar(14); fx.flare(P, 1.0, { cam: { pos: cam.pos, look: cam.look }, lens: 35, t: c.t }); } },
    scan: { cam: (u, lt, c) => out(V(26 - 6 * u, 14, 62), V(2, 4, 5), 30), fx(c, cam) { const uc = 22 - 20 * ss(0, 1, c.u); const a = face(uc - 10, 8, 0.03), b = face(uc + 10, 8, 0.03); const g = aim(1, SHIPS[0].station.clone().add(V(8, 4, -10)), a.clone().lerp(b, 0.5)); fx.scanFan(muzzle(g), a, b, c.t, { cam, alpha: 1 }); } },
    burst: { cam: (u, lt, c) => out(V(22 - 4 * u, 18, 44 - 4 * u), V(22, 9, FACE_Z + 4), 32), fx(c, cam) { const tau = c.lt - 0.25; const a = face(10, 10.2, 0.02), b = face(34, 10.2, 0.02); fx.burst(a, b, [0, 0, 1], tau, { cam, size: 1.4, seed: 4 }); } },
    pull: { clock: (lt) => film.rockT0 + lt, cam: (u, lt, c) => { const p1 = fx.rocks.pos(BIG.k, film.rockT0 + 1.0); return out(p1.clone().add(V(-70, 12 + 4 * u, 10)), p1.clone().add(V(0, 0, 25)), 28); },
      fx(c, cam, vel) { const k = ss(0.2, 2.4, c.lt); const pull = { k, to: BH.pos, t0: c.t - c.lt + 0.2 }; fx.dust(c.t, cam.pos, vel, { pull }); fx.rocks.update(c.t, { pull }); fx.rocks.pullDone = true; } },
    horizon: { cam: (u, lt, c) => out(BH.pos.clone().add(V(110 - 14 * u, 50, -500)), BH.pos.clone().add(V(0, 0, 0)), 24), sky: true,
      fx(c, cam) { const a = 2.2; const P = BH.pos.clone().add(V(BH.rs * 1.04 * Math.cos(a), BH.rs * 1.04 * Math.sin(a) * 0.4, 0)); fx.horizonFlash(P, c.lt - 0.35, { cam, size: 14 }); } },
    closePass: { cam: (u, lt, c) => { const S = SHIPS[0]; return out(S.station.clone().addScaledVector(S.from, 55).add(V(7, 1.5, 0)), S.station.clone().add(V(-4, -1, 0)), 35); },
      fx(c, cam) { const S = SHIPS[0]; const tau = c.lt - 0.75; fx.warpIn(S.station, S.from, tau, { accent: S.accent, drop: 42, seed: 5, cam, ring: 'none', closePass: true, side: 'right', lens: 35 });
        if (tau >= 0) { const p = S.station.clone().addScaledVector(S.from, 42 * Math.exp(-tau / 0.22)); aim(0, p, face(0, 0)); } } },
  };
  film.rockT0 = fx.rocks.passTime(BIG.k, 8, 8) - 1.7;

  film.everyFrame((c) => {
    const s = c.shot; const L = lab[s.name]; if (!L) return; ships.forEach((g) => { g.visible = false; }); spot.intensity = 0; sunSrc.visible = false; sky.visible = !!L.sky; stars.visible = !L.sky; block.visible = !L.sky;
    if (L.sky) sky.userData.setBlackHole({ enabled: true, time: c.t, pos: BH.pos, rs: BH.rs, diskIn: BH.diskIn, diskOut: BH.diskOut, diskNormal: DISK_N, spin: 1.2, diskGain: 2.5 });
    const cam = L.cam(c.u, c.lt, c); const c2 = { ...c, lt: c.lt + 0.02, u: clamp((c.lt + 0.02) / s.dur), t: c.t + 0.02 }; const vel = L.cam(c2.u, c2.lt, c2).pos.clone().sub(cam.pos).multiplyScalar(50);
    fx.begin({ cam: { pos: cam.pos, look: cam.look } }); L.fx(c, cam, vel); if (!fx.rocks.pullDone) fx.rocks.update(c.t); fx.rocks.pullDone = false; fx.end();
  });

  const base = { env: null, exposure: 1.0, bloom: [0.35, 0.45, 0.85], mist: 0.02, aoStrength: 0, grade: { grain: 0.008, vignette: 0.22, ca: 0.3, sat: 1.0, contrast: 1.04, lift: [0, 0, 0], soft: 0.4 } };
  for (const [name, dur] of SHOTS) film.shot(Object.assign({ sets: ['world'], breathe: 0, shutter: 0, minSamples: 1 }, base, { name, dur, cam: lab[name].cam, clock: lab[name].clock }));
  return film;
}
