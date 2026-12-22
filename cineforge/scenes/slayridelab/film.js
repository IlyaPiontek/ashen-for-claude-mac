// look-dev bench for SLAY RIDE characters (inspection plates): neutral night studio, DOF off
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { buildSleigh, poseSleigh } from '../slayride/sleigh.js';
import { buildSanta, poseSanta } from '../slayride/santa.js';
import { buildReindeer, poseReindeer } from '../slayride/reindeer.js';
import { buildFighter, buildCane } from '../slayride/fighter.js';
function env() { const s = new THREE.Scene(); const m = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 vD; void main(){ vD=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: 'varying vec3 vD; void main(){ vec3 d=normalize(vD); vec3 c=mix(vec3(0.08,0.07,0.07),vec3(0.03,0.04,0.08),smoothstep(-0.2,0.7,d.y)); c+=vec3(1.2,0.9,0.7)*smoothstep(0.85,0.95,dot(d,normalize(vec3(0.5,0.6,-0.6)))); c+=vec3(0.4,0.6,1.0)*smoothstep(0.9,0.97,dot(d,normalize(vec3(-0.7,0.3,0.5)))); gl_FragColor=vec4(c,1.0);}' });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), m)); return s; }
export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height }); const film = new Film(stage, { fps: 30 });
  stage.camera.near = 0.02; stage.camera.far = 400; stage.envFromScene('lab', env(), { size: 256 });
  const set = film.addSet('lab', new THREE.Group());
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.7 })); floor.receiveShadow = true; set.add(floor);
  const key = new THREE.DirectionalLight(0xffe2c8, 2.2); key.position.set(6, 9, -6); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 40 }); set.add(key, key.target);
  const rim = new THREE.DirectionalLight(0x8fb4ff, 1.2); rim.position.set(-6, 4, 8); set.add(rim);
  set.add(new THREE.HemisphereLight(0x2a3550, 0x201810, 0.5));
  const sleigh = buildSleigh(); set.add(sleigh);
  const santa = buildSanta(); santa.position.copy(sleigh.userData.seat); sleigh.add(santa);
  const deer = [0, 1, 2, 3].map((i) => { const d = buildReindeer(i + 1); d.position.set(i % 2 ? 0.62 : -0.62, 1.38, -5.6 - Math.floor(i / 2) * 2.7); set.add(d); return d; });
  const fighter = buildFighter(1); fighter.position.set(9, 2.5, -2); fighter.rotation.y = 0.6; set.add(fighter);
  const cane = buildCane(sleigh.userData.caneM, 1); cane.position.set(-2.4, 1.6, 0.5); cane.rotation.z = 0.4; set.add(cane);
  globalThis.__lab = { sleigh, santa, deer, fighter, cane };
  film.everyFrame(({ t }) => {
    const L = globalThis.__labPose || {};
    poseSleigh(sleigh, { t, deploy: L.deploy ?? 1, pitch: 0.1, recoil: [0, 0], flash: [0, 0] });
    poseSanta(santa, { t, lean: 0, laugh: L.laugh ?? 0, look: { yaw: 0, pitch: 0 }, handL: new THREE.Vector3(-0.18, 0.4, -0.45), handR: new THREE.Vector3(0.22, 0.38, -0.5), wind: 1 });
    deer.forEach((d, i) => poseReindeer(d, { phase: (L.phase ?? t * 2.2) + i * 0.1, t }));
  });
  const V = (a) => new THREE.Vector3(...a);
  film.shot({ name: 'plate', dur: 10, sets: ['lab'], env: 'lab', envIntensity: 1, cam: () => { const L = globalThis.__look || { pos: [4, 2.5, 4], look: [0, 1, 0], lens: 35 }; return { pos: V(L.pos), look: V(L.look), lens: L.lens, roll: 0, focus: 5, aperture: 0 }; }, bloom: [0.2, 0.3, 1.0], ao: 0.15 });
  return film;
}
