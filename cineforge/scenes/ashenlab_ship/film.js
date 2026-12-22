// ASHEN lab: the sculptor ship (scenes/ashen/ship.js). Space light like the film (one hard sun, faint blue fill, black sky
// with stars) plus a baked env for reflections. Every shot is 2 s; the still to judge is at its middle (t = 1, 3, 5, ...).
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { SUN_DIR } from '../ashen/layout.js';
import { starfield, beamMesh } from '../ashen/blocking.js';
import { buildShip, spaceEnvScene, EY } from '../ashen/ship.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const SHOTS = [];

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  stage.camera.near = 0.1; stage.camera.far = 40000; stage.prevCam.near = 0.1; stage.prevCam.far = 40000;
  const film = new Film(stage, { fps: 30 }); film.meta = { name: 'ashenlab_ship', size: [width, height] }; film.mbPerSample = false;
  stage.envFromScene('space', spaceEnvScene(), { size: 512, pos: [0, 0, 0], near: 1, far: 400 });
  const world = new THREE.Group(); film.addSet('lab', world);
  const sun = new THREE.DirectionalLight(0xfff3e4, 3.2); sun.position.copy(SUN_DIR).multiplyScalar(500); world.add(sun); world.add(sun.target);
  world.add(new THREE.HemisphereLight(0x2a3550, 0x050608, 0.22)); world.add(starfield());
  const ships = [0, 1, 2].map((i) => { const g = buildShip(i); world.add(g); return g; });
  console.log('ship stats', JSON.stringify(ships.map((s) => { let tris = 0; s.traverse((o) => { if (o.isMesh && o.geometry) { const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } }); return Object.assign({ tris: Math.round(tris) }, s.userData.stats); })));
  const block = new THREE.Mesh(new THREE.BoxGeometry(70, 26, 10), new THREE.MeshStandardMaterial({ color: 0x6a6d72, roughness: 0.75, metalness: 0.3 })); block.position.set(0, -2, -65); world.add(block);
  const beam = beamMesh(); world.add(beam); const hit = V(6, -4, -60);
  globalThis.__lab = { ships, block, beam };

  // st: { ship | ships + at, state, block, beam, near }
  const shot = (name, st, cam) => { SHOTS.push(name);
    film.shot({ name, dur: 2, sets: ['lab'], env: 'space', envIntensity: 1, exposure: 1.0, bloom: [0.35, 0.45, 0.85], mist: 0.02, aoStrength: 0, breathe: 0, shutter: 0.5,
      grade: { grain: 0.008, vignette: 0.22, ca: 0.3, sat: 1.0, contrast: 1.04, lift: [0, 0, 0], soft: 0.4 },
      update: ({ t }) => { const vis = st.ships || [st.ship ?? 0]; ships.forEach((g, k) => { const j = vis.indexOf(k); g.visible = j >= 0; g.position.copy(st.at ? st.at[j] || V() : V()); g.quaternion.identity();
          g.userData.setState(Object.assign({ t }, st.state || {})); });
        block.visible = !!st.block; beam.visible = false; if (st.beam) { const g = ships[st.ship ?? 0]; beam.userData.set(g.userData.muzzle.clone().add(g.position), hit); }
        const nr = st.near || 0.1; stage.camera.near = nr; stage.prevCam.near = nr; },
      cam: (u, lt, c) => { const o = cam(u, lt, c); return Object.assign({ roll: 0, aperture: 0, focus: o.pos.distanceTo(o.look) }, o); } }); };
  const C = (pos, look, lens) => () => ({ pos: V(...pos), look: V(...look), lens });
  // 8-view turntable (ship 1, idle)
  shot('front', { ship: 0 }, C([0, 1.5, -26], [0, 0.2, 0], 48));
  shot('front34', { ship: 0 }, C([-15, 5, -18], [0, 0, 0], 48));
  shot('side', { ship: 0 }, C([26, 1.2, 0], [0, 0, 0], 48));
  shot('rear34', { ship: 0 }, C([16, 6, 17], [0, 0, 0], 48));
  shot('rear', { ship: 0 }, C([0, 2.5, 26], [0, 0, 0], 48));
  shot('top', { ship: 0 }, C([0, 27, 3], [0, 0, 0], 48));
  shot('below', { ship: 0 }, C([2, -26, -3], [0, 0, 0], 48));
  shot('lowfront', { ship: 0 }, C([-5, -3.5, -15], [0, 0, -2], 28));
  // the emitter firing (ship 2), the canopy and the pilot from outside (ships 3 and 1), the POVs, the warp, burn, line-up
  shot('emitter', { ship: 1, state: { firing: 1 } }, C([2.6, 0.9, -11.6], [0, EY, -8.4], 40));
  shot('emitterIdle', { ship: 1, state: { firing: 0 } }, C([-2.2, 1.6, -12.0], [0, EY, -8.4], 40));
  shot('canopyA', { ship: 2 }, C([3.2, 2.3, -7.0], [0, 1.15, -2.6], 35));
  shot('canopyB', { ship: 2 }, C([1.3, 1.6, -4.4], [0, 1.15, -2.6], 35));
  shot('canopyFront', { ship: 0, state: { firing: 0.6 } }, C([0.4, 1.9, -8.5], [0, 1.25, -3.0], 35));
  const pov = (k, lerpHit) => () => { const g = ships[k]; const eye = g.userData.eye.clone(); const look = eye.clone().addScaledVector(g.userData.povDir, 60); if (lerpHit) look.lerp(hit, lerpHit); return { pos: eye, look, lens: 21 }; };
  shot('pov', { ship: 0, block: true, beam: true, state: { firing: 1 }, near: 0.03 }, pov(0, 0));
  shot('povHit', { ship: 1, block: true, beam: true, state: { firing: 1 }, near: 0.03 }, pov(1, 0.45));
  shot('warp03', { ship: 2, state: { warp: 0.3 } }, C([34, 9, 26], [0, 0, 4], 28));
  shot('warp10', { ship: 2, state: { warp: 1.0 } }, C([60, 14, 40], [0, 0, 10], 28));
  shot('burn', { ship: 1, state: { leaving: 1 } }, C([12, 5, 22], [0, 0, 3], 35));
  shot('lineup', { ships: [0, 1, 2], at: [V(-14, 0, 0), V(0, 0, 0), V(14, 0, 0)] }, C([10, 10, -40], [0, 0, 0], 35));
  // engines (v23 round 2): close rear three-quarter, side-on, and the leaving burn; the canopy bars seen from outside in sun
  shot('engineRear', { ship: 1 }, C([5.5, 1.2, 14], [2.75, -0.06, 7.4], 40));
  shot('engineSide', { ship: 1 }, C([14, 0.4, 7.4], [2.75, -0.06, 7.6], 32));
  shot('engineLeave', { ship: 1, state: { leaving: 1 } }, C([9, 1.6, 15], [2.75, -0.06, 8.5], 36));
  shot('canopySun', { ship: 2 }, C([-2.4, 3.2, -7.5], [0, 1.2, -3.3], 30));
  // v3 ships job: afterburners, alarm, hull close-ups (stills at t = 2 * index + 1; index 23 on)
  shot('abRear', { ship: 1, state: { boost: 1 } }, C([9, 3.2, 17], [2.0, -0.2, 13], 32));                    /* 23: 3/4 rear, boost 1 */
  shot('abRearWide', { ship: 1, state: { boost: 1 } }, C([15, 4.5, 30], [0, 0, 12], 30));                      /* 24 */
  shot('abSide', { ship: 0, state: { boost: 0.35 } }, C([8.5, 0.6, 7.6], [0, -0.1, 8.5], 36));                 /* 25: side at 8 m, boost 0.35 */
  shot('abSideFull', { ship: 0, state: { boost: 1 } }, C([20, 1.5, 13], [0, 0, 13], 30));                      /* 26: side, boost 1 */
  shot('abHead', { ship: 2, state: { boost: 1 } }, C([0.5, 0.8, 24], [0, -0.1, 7.5], 34));                     /* 27: dead astern, boost 1 */
  shot('alarmA', { ship: 0, state: { alarm: 1, alarmPhase: 0.1 }, near: 0.03 }, pov(0, 0));                    /* 28: pilot eye, flash on */
  shot('alarmB', { ship: 0, state: { alarm: 1, alarmPhase: 0.6 }, near: 0.03 }, pov(0, 0));                    /* 29: pilot eye, flash dim */
  const povDown = (k) => () => { const g = ships[k]; const eye = g.userData.eye.clone(); const look = eye.clone().add(V(0, -0.52, -0.85)); return { pos: eye, look, lens: 24 }; };
  shot('alarmPanel', { ship: 0, state: { alarm: 1, alarmPhase: 0.1 }, near: 0.03 }, povDown(0));              /* 30: looking down at the panel */
  shot('alarmOut', { ship: 2, state: { alarm: 1, alarmPhase: 0.1 } }, C([-2.6, 2.6, -7.2], [0, 1.2, -3.2], 30)); /* 31: from outside, red wash */
  shot('hullSun', { ship: 0 }, C([2.4, 3.4, -2.2], [0.9, 0.5, 0.4], 38));                                      /* 32: hull close-up, sun side, ~4 m */
  shot('hullNose', { ship: 0 }, C([-2.6, 2.2, -8.0], [0, 0.1, -4.8], 36));                                     /* 33: hull close-up, nose and chevrons */
  shot('hullBoost0', { ship: 1, state: { boost: 0 } }, C([8.5, 0.6, 7.6], [0, -0.1, 8.5], 36));               /* 34: boost 0 comparison */
  shot('hullPod', { ship: 0 }, C([5.8, 1.6, 3.4], [2.75, 0.1, 5.2], 34));                                      /* 35: pod + wing detail */
  return film;
}
