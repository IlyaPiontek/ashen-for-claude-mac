// STARTER: the smallest complete CineForge film. Copy this folder and change it.
// A brass gyroscope spins up on a dark table. Two shots, eight seconds.
import * as THREE from 'three';
import { Stage, Film, camPath } from '../../engine/core.js';
import { mesh, group, torus, cyl, sphere, rbox } from '../../engine/geometry.js';
import { loadHDRI, hdriDome, softbox } from '../../engine/hdri.js';

export const META = { name: 'starter', version: 'v1', title: 'STARTER', size: [1920, 1080], samples: 6, mbps: 16, fixShots: [], test: [2, 3] };

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height });
  const film = new Film(stage, { fps: 30 });
  film.meta = { ...META, size: [width, height] };

  // 1. Light that surfaces reflect: a captured room plus two soft boxes, baked into an environment map
  const room = new THREE.Scene();
  room.add(hdriDome(await loadHDRI(new URL('../../assets/hdri/monochrome_studio_02_2k.hdr', import.meta.url).href), { intensity: 0.5 }));
  for (const [x, w, v] of [[-2.6, 1.2, 9], [2.8, 0.5, 5]]) { const s = softbox(w, 2.4, v); s.position.set(x, 1.6, 1.2); s.lookAt(0, 0.4, 0); room.add(s); }
  stage.envFromScene('studio', room, { pos: [0, 0.4, 0] });

  // 2. The set: everything the camera sees, in metres, y up
  const set = film.addSet('table', new THREE.Group());
  const brass = new THREE.MeshPhysicalMaterial({ color: 0xc79a4b, metalness: 1, roughness: 0.2, clearcoat: 0.3 });
  const steel = new THREE.MeshPhysicalMaterial({ color: 0xc9ccd0, metalness: 1, roughness: 0.14 });
  const table = new THREE.MeshPhysicalMaterial({ color: 0x0d0a08, roughness: 0.55, clearcoat: 0.15, clearcoatRoughness: 0.4 });
  set.add(mesh(rbox(8, 0.06, 8, 0.02), table, { pos: [0, -0.03, 0] }));
  set.add(mesh(cyl(0.11, 0.14, 0.03, 96), steel, { pos: [0, 0.015, 0] }), mesh(cyl(0.012, 0.02, 0.1, 48), steel, { pos: [0, 0.08, 0] }));
  const wheel = group([mesh(torus(0.105, 0.016, 32, 128).rotateX(Math.PI / 2), brass), mesh(cyl(0.007, 0.007, 0.3, 32), steel), mesh(sphere(0.018), brass)]);
  for (let i = 0; i < 6; i++) wheel.add(mesh(cyl(0.004, 0.004, 0.105, 16).rotateZ(Math.PI / 2).translate(0.052, 0, 0), steel, { rot: [0, i * Math.PI / 3, 0] }));
  const inner = group([wheel, mesh(torus(0.15, 0.006, 24, 160), steel)]);
  const outer = group([inner, mesh(torus(0.175, 0.007, 24, 160).rotateY(Math.PI / 2), brass)], { pos: [0, 0.312, 0] });
  set.add(outer);
  const key = new THREE.SpotLight(0xffe2bd, 14, 6, 0.42, 0.7, 2); key.position.set(-1.3, 1.9, 1.1); key.target.position.set(0, 0.25, 0); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004;
  set.add(key, key.target);

  // 3. Motion: a pure function of time. Set every moving value on every call; never add to the last frame
  film.everyFrame(({ t }) => {
    const spin = 1.6 * t * t;                      // the wheel speeds up
    wheel.rotation.y = spin; inner.rotation.x = 0.5 * Math.sin(0.7 * t); outer.rotation.y = 0.35 * t;
  });

  // 4. The shots, in order
  const look = { sets: ['table'], env: 'studio', envIntensity: 0.9, exposure: 1, bloom: [0.25, 0.6, 0.9], mist: 0.03, grade: { grain: 0.012, vignette: 0.25 } };
  film.shot({ ...look, name: 'reveal', dur: 4.5, fadeIn: 0.8, cam: camPath({ pos: [[1.15, 0.2, 1.05], [0.35, 0.42, 1.0]], look: [[0, 0.2, 0], [0, 0.3, 0]], lens: [[0, 40], [1, 50]], aperture: 0.012 }) });
  film.shot({ ...look, name: 'close', dur: 3.5, fadeOut: 0.8, cam: camPath({ pos: [[-0.42, 0.5, 0.34], [-0.3, 0.36, 0.5]], look: [0, 0.31, 0], lens: 60, aperture: 0.008 }) });
  return film;
}
