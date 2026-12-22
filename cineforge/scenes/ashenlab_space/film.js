// ASHEN LAB — space: look-dev bench for engine/space.js (the deep-space sky and the black hole). Every shot is 1 s with a fixed
// camera; render stills at 0.5, 1.5, 2.5, ... The black-hole shots use the film's own cameras (cams.js) at the film's times.
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { spaceSky, bakeSpaceEnv, sunLight } from '../../engine/space.js';
import { BH, SUN_DIR } from '../ashen/layout.js';
import { DISK_N } from '../ashen/choreo.js';
import { addShots } from '../ashen/cams.js';
import { START, DUR } from '../ashen/beats.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
// the film's cameras: collect the shot definitions without building the film
const C = {}; addShots(null, (name, look, o) => { C[name] = Object.assign({ name, dur: DUR[name], start: START[name] }, o); }, { LOOK: {}, COCKPIT: {}, HERO: {}, VOIDL: {} });
const filmCam = (name, u) => { const s = C[name]; const lt = u * s.dur; return Object.assign({ t: s.start + lt }, s.cam(u, lt, { t: s.start + lt, lt, u, shot: s })); };
const fixed = (pos, look, lens) => ({ pos, look, lens, roll: 0, focus: 1000, aperture: 0 });

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  stage.camera.near = 0.1; stage.camera.far = 40000; stage.prevCam.near = 0.1; stage.prevCam.far = 40000;
  const film = new Film(stage, { fps: 30 });
  film.meta = { name: 'ashenlab_space', version: 'v1', title: 'ASHEN LAB space', size: [width, height], samples: 6, mbps: 12, fixShots: [], test: [0.5, 10.5] };
  const set = new THREE.Group();
  const sky = spaceSky({ sunDir: SUN_DIR }); set.add(sky);
  const sun = sunLight({ sunDir: SUN_DIR }); set.add(sun, sun.target);
  // env test: a polished and a brushed metal ball (only in the 'metal' shot)
  bakeSpaceEnv(stage, { sunDir: SUN_DIR, blackHole: { pos: BH.pos, rs: BH.rs, diskIn: BH.diskIn, diskOut: BH.diskOut, diskNormal: DISK_N, time: 40, at: V(0, 0, 0) } });
  const balls = new THREE.Group(); balls.name = 'balls';
  const b1 = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 48), new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 1, roughness: 0.06 })); b1.position.set(-1.2, 0, 0);
  const b2 = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 48), new THREE.MeshStandardMaterial({ color: 0xb0b4ba, metalness: 1, roughness: 0.38 })); b2.position.set(1.2, 0, 0);
  balls.add(b1, b2); set.add(balls);
  film.addSet('lab', set);
  globalThis.__space = sky;

  const bhDef = { pos: BH.pos, rs: BH.rs, diskIn: BH.diskIn, diskOut: BH.diskOut, diskNormal: DISK_N };
  film.everyFrame(({ t, shot }) => {
    const tw = globalThis.__tune || {};
    sky.userData.setBlackHole(Object.assign({}, bhDef, { enabled: !!shot.bh, time: shot.tFilm != null ? shot.tFilm + (t - shot.start) : t }, tw.bh || {}));
    if (tw.sky) sky.userData.set(tw.sky);
    balls.visible = shot.name === 'metal';
  });
  const LOOK = { sets: ['lab'], background: new THREE.Color(0), exposure: 1.0, bloom: [0.4, 0.25, 1.8], mist: 0.012, breathe: 0, shutter: 0, aoStrength: 0, samples: 6, minSamples: 6,
    grade: { grain: 0.008, vignette: 0.22, ca: 0.3, sat: 1.0, contrast: 1.04, lift: [0, 0, 0], soft: 0.4 } };
  const shot = (name, cam, o = {}) => film.shot(Object.assign({}, LOOK, { name, dur: 1, cam: () => cam }, o));
  const O = V(0, 0, 0);
  // the plain sky: four directions at 24 mm, then the same at 200 mm (no black hole)
  const dirs = [['px', V(1, 0.1, 0)], ['nx', V(-1, -0.15, 0.1)], ['nz', V(0.1, 0.05, -1)], ['py', V(0.2, 1, 0.1)]];
  for (const [n, d] of dirs) shot('sky24_' + n, fixed(O, d, 24));
  for (const [n, d] of dirs) shot('sky200_' + n, fixed(O, d, 200));
  // along the Milky Way to its core; the sun (bloom)
  shot('mwcore', fixed(O, sky.userData.uniforms.uGalCentre.value.clone(), 24));
  shot('sun', fixed(O, SUN_DIR.clone().add(V(-0.12, -0.08, 0.05)), 35));
  // the black hole from the film's cameras, at the film's times
  /* the turn ends at b92, the shatter pulls back until b102, the date arrives at b104-106 */
  for (const [n, s, u] of [['turnEnd', 'turn', 0.999], ['pullStart', 'shatter', 0], ['pullEnd', 'shatter', 10 / 12], ['date', 'date', 0.25]]) {
    const c = filmCam(s, u); shot(n, c, { bh: true, tFilm: c.t });
  }
  // closer: 1,500 m from the black hole on the turn camera's line, 24 mm; and a 200 mm look at the shadow's edge
  const tc = filmCam('turn', 0.999); const dirBH = BH.pos.clone().sub(tc.pos).normalize();
  shot('close1500', fixed(BH.pos.clone().addScaledVector(dirBH, -1500), BH.pos.clone(), 24), { bh: true, tFilm: 50 });
  shot('ring200', fixed(tc.pos, BH.pos.clone().add(V(330, 40, 0)), 200), { bh: true, tFilm: tc.t, exposure: 0.35 });
  shot('metal', fixed(V(0, 0.6, -6.5), V(0, 0, 0), 50), { env: 'space', envIntensity: 1 });
  return film;
}
