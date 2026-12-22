// FLOWER LAB — look-dev bench for the girl: the turnaround (front, side, back) on paper, like the producer's reference sheet,
// then a wind test and a three-quarter close-up. Shots are 1 s each; render stills at 0.5, 1.5, 2.5, ...
import * as THREE from 'three';
import { Stage, Film, camPath } from '../../engine/core.js';
import { installPaintShading, addWatercolor } from '../../engine/watercolor.js';
import { buildGirl, poseGirl, defaultPose, DIM } from '../flower/girl.js';
import { V } from '../../engine/characters/rig.js';

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  installPaintShading();
  const stage = new Stage({ width, height, toneMapping: THREE.NeutralToneMapping, exposure: 1.0 });
  addWatercolor(stage, { radius: 6, sharp: 7, wobble: 1.6 });
  const film = new Film(stage, { fps: 30 });
  film.meta = { name: 'flowerlab', version: 'v1', title: 'FLOWER LAB', samples: 4, mbps: 12, fixShots: [], test: [0, 2] };
  const set = new THREE.Group();
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.2); sun.position.set(1.2, 2.6, 2.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -0.8, right: 0.8, top: 1.2, bottom: -0.3, near: 0.1, far: 8 }); sun.shadow.bias = -0.0004; sun.shadow.intensity = 0.6; sun.shadow.normalBias = 0.01; set.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xd6e4ff, 0xf0e2c4, 2.1); set.add(hemi);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xfbf7ee })); floor.receiveShadow = true; set.add(floor);
  const G = buildGirl(); set.add(G.root);
  film.addSet('lab', set);
  const W = () => (globalThis.__tune && globalThis.__tune.wind) || 0;
  const pose = (t) => { const P = defaultPose(); const tw = globalThis.__tune || {}; if (tw.pose) tw.pose(P, t); return P; };
  film.everyFrame(({ t, shot }) => { const P = pose(t); if (shot.yaw != null) P.yaw = shot.yaw; poseGirl(G, P, { t, poseAt: (tt) => { const Q = pose(tt); if (shot.yaw != null) Q.yaw = shot.yaw; return Q; }, wind: V(W(), 0, 0), groundY: 0 }); });
  const LOOK = { sets: ['lab'], background: new THREE.Color(0xfbf7ee), exposure: 1.0, bloom: [0.0, 0.2, 1.0], mist: 0.0, breathe: 0, shutter: 0, ao: 0.08, aoStrength: 0.5,
    grade: { grain: 0.0, vignette: 0.06, ca: 0.0, sat: 1.0, contrast: 1.0, lift: [0, 0, 0], soft: 0.3 } };
  const cam = (pos, look, lens) => camPath({ pos: [pos], look, lens });
  const L0 = () => (globalThis.__tune && globalThis.__tune.lens) || 100;
  for (const [name, yaw] of [['front', 0], ['side', -Math.PI / 2], ['back', Math.PI]]) film.shot(Object.assign({}, LOOK, { name, dur: 1, yaw, cam: (u) => ({ pos: V(0, 0.52, 3.2), look: V(0, 0.5, 0), lens: L0(), roll: 0, focus: 3.2, aperture: 0 }) }));
  film.shot(Object.assign({}, LOOK, { name: 'threeq', dur: 1, yaw: -0.6, cam: cam([0.35, 0.82, 1.25], [0, 0.72, 0], 50) }));
  film.shot(Object.assign({}, LOOK, { name: 'hands', dur: 1, yaw: -0.9, cam: cam([0.0, 0.45, 0.75], [-0.15, 0.36, 0], 50) }));
  return film;
}
