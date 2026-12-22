// ASHEN RISING LAB — sky: look-dev bench for engine/stormsky.js (the storm dome, lightning, rain, mist, the environment bake).
// Every shot is 1 s with a fixed camera (render stills at 0.5, 1.5, ...); `tF` is the film time it shows (cloud drift, flashes).
// The film's own cameras (cams.js) where they matter: the opening, the armada, the rigging, the final pull-back.
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { stormSky, bakeStormEnv, stormFlashLight, lightningBolt, placeBolt, rain, seaMist, flashDir } from '../../engine/stormsky.js';
import { KEY_DIR, WIND_TO, WIND_SPEED, KEY_COLOR } from '../ashenrise/layout.js';
import { flashAt } from '../ashenrise/choreo.js';
import { addShots } from '../ashenrise/cams.js';
import { START, DUR, BT } from '../ashenrise/beats.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = {}; addShots(null, (name, set, o) => { C[name] = Object.assign({ name, dur: DUR[name], start: START[name] }, o); }, { SEA: {}, HERO: {}, DECK: {}, HIGH: {} });
const filmCam = (name, t) => { const s = C[name]; const lt = t - s.start, u = lt / s.dur; const c = s.cam(u, lt, { t, lt, u, shot: s }); return { pos: c.pos.clone(), look: c.look.clone(), lens: c.lens, roll: c.roll || 0, focus: 1e4, aperture: 0 }; };
const fixed = (pos, look, lens, roll = 0) => ({ pos, look, lens, roll, focus: 1e4, aperture: 0 });
// the lead's strikes (pass 2: b32 lowered to el 0.12 so the armada camera sees the bolt; b112 behind the risen ship, az 3.0) until choreo.js has them
const STRIKE = { 32: { az: -0.2, el: 0.12 }, 112: { az: 3.0, el: 0.18 } };
const strikeAt = (t) => { const f = flashAt(t); if (!(f.k > 0)) return null; const s = STRIKE[f.b] || f; return { intensity: f.k, az: s.az, el: s.el, b: f.b, age: t - BT(f.b) }; };

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  stage.camera.near = 0.1; stage.camera.far = 60000; stage.prevCam.near = 0.1; stage.prevCam.far = 60000;
  const film = new Film(stage, { fps: 30 });
  film.meta = { name: 'ashenriselab_sky', version: 'v1', title: 'ASHEN RISING LAB sky', size: [width, height], samples: 8, mbps: 12, fixShots: [], test: [0.5] };
  const set = new THREE.Group();
  const opts = { keyDir: KEY_DIR, windTo: WIND_TO, windSpeed: WIND_SPEED };
  const sky = stormSky(opts); set.add(sky);
  const t0 = performance.now(); bakeStormEnv(stage, sky, { name: 'storm', at: [0, 4, 0], time: 20 }); console.log('stormsky noise ms', sky.userData.uniforms.uNoise.value.userData.ms.toFixed(0), 'env bake ms', (performance.now() - t0).toFixed(0));
  const key = new THREE.DirectionalLight(KEY_COLOR, 1.6); key.position.copy(KEY_DIR).multiplyScalar(1000); set.add(key, key.target);
  const fl = stormFlashLight(); set.add(fl, fl.target);
  const hemi = new THREE.HemisphereLight(0x5a6470, 0x0a0e12, 0.35); set.add(hemi);
  // the sea: a dark slate dielectric mirror (the real ocean is engine/ocean.js)
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(120000, 120000), new THREE.MeshStandardMaterial({ color: 0x070b0e, roughness: 0.14, metalness: 0 }));
  sea.rotation.x = -Math.PI / 2; set.add(sea);
  // a test hull: a dark box (rim light, reflection, fog)
  const hull = new THREE.Mesh(new THREE.BoxGeometry(12, 8, 46), new THREE.MeshStandardMaterial({ color: 0x2a2520, roughness: 0.45 })); hull.position.set(-40, 3, -400); set.add(hull);
  const bolt = lightningBolt({ seed: 7 }); set.add(bolt);
  const drops = rain({ windTo: WIND_TO, windSpeed: WIND_SPEED, keyDir: KEY_DIR }); set.add(drops);
  const mist = seaMist({ windTo: WIND_TO, windSpeed: WIND_SPEED }); set.add(mist);
  film.addSet('lab', set);
  globalThis.__storm = sky;
  const fog = new THREE.FogExp2(sky.userData.fogColor.clone(), 0.00033);

  film.everyFrame(({ t, shot }) => {
    const tF = shot.tF ?? t; const tw = globalThis.__tune || {};
    const f = shot.flash === false ? null : strikeAt(tF);
    const fd = f ? flashDir(f.az, f.el) : null;
    sky.userData.set(Object.assign({ time: tF, flash: f ? { dir: fd, intensity: f.intensity } : null }, tw.sky || {}));
    fl.userData.set(f ? { dir: fd, intensity: f.intensity } : null, shot.camPos);
    drops.userData.set({ time: tF, flash: f ? f.intensity : 0, intensity: shot.rain ?? 1 }); mist.userData.set({ time: tF, flash: f ? f.intensity : 0, intensity: shot.mist ?? 1 });
    if (f && shot.bolt !== false) { placeBolt(bolt, { camPos: shot.camPos, dir: fd, yaw: f.b }); bolt.userData.set({ intensity: f.intensity, age: f.age }); } else bolt.userData.set({ intensity: 0 });
    stage.scene.environmentIntensity = 1 + 0.6 * (f ? f.intensity : 0);
  });
  const LOOK = { sets: ['lab'], env: 'storm', envIntensity: 1, fog, exposure: 1.0, bloom: [0.3, 0.35, 1.4], mist: 0.03, breathe: 0, shutter: 0, aoStrength: 0, samples: 8, minSamples: 8, objMotion: true,
    grade: { grain: 0.012, vignette: 0.24, ca: 0.4, sat: 0.92, contrast: 1.06, lift: [0.006, 0.007, 0.009], soft: 0.5 } };
  const shot = (name, cam, tF, o = {}) => film.shot(Object.assign({}, LOOK, { name, dur: 1, tF, camPos: cam.pos.clone(), cam: () => cam }, o));
  const O = V(0, 2, 0);
  shot('open_film', filmCam('storm', 2.4), 2.4);                                                 // 0.5 the opening (film cam, no flash)
  shot('down_wind', fixed(O, V(-10, 6, -100), 22), 3.0);                                        // 1.5 low, downwind toward the break
  shot('up_wind', fixed(O, V(10, 9, 100), 22), 3.0);                                             // 2.5 looking upwind (darkest)
  shot('armada', filmCam('armada', 18.5), 18.5);                                                 // 3.5 high wide (film cam)
  shot('up60', fixed(V(0, 6, 0), V(0, 6 + 86.6, -50), 17), 9.0);                                // 4.5 up the masts, 60 degrees
  shot('rigging', filmCam('rigging', BT(15)), BT(15));                                           // 5.5 film rigging cam
  const sc = fixed(O, V(100 * Math.sin(-0.2), 14, -100 * Math.cos(-0.2)), 24);
  for (const [i, dt] of [0.02, 0.1, 0.2, 0.36].entries()) shot('strike32_' + i, sc, BT(32) + dt); // 6.5-9.5 the b32 strike, 4 frames over 0.36 s
  shot('armada_flash', filmCam('armada', BT(32) + 0.02), BT(32) + 0.02);                         // 10.5 the armada cam on the b32 strike
  shot('final_pre', filmCam('sails', BT(111.6)), BT(111.6));                                     // 11.5 the final pull-back before the strike
  shot('final_hit', filmCam('sails', BT(112) + 0.03), BT(112) + 0.03);                           // 12.5 the b112 strike behind (az 3.0)
  shot('final_ring', filmCam('sails', BT(112) + 0.3), BT(112) + 0.3);                            // 13.5 its after-flicker
  shot('sea_down', fixed(V(0, 28, 0), V(2, 0, -10), 24), 34);                                   // 14.5 looking down at the sea (reflection)
  shot('horizon_side', fixed(O, V(-100, 3, 0), 35), 25);                                         // 15.5 side-on, the horizon band and rain shafts
  return film;
}
