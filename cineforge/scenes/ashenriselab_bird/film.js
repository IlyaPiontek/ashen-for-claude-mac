// ASHEN RISING lab: the wandering albatross (scenes/ashenrise/albatross.js). A grey storm dome with the bright break low ahead (KEY_DIR),
// a dark flat sea, the pale key from the break (a backlight) and a cool fill. Every shot is 2 s; the still to judge is at its middle
// (t = 1, 3, 5, ...). Shot index -> still time: t = 2 * index + 1 (the list is printed to the console and in globalThis.__shots).
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { KEY_DIR, KEY_COLOR } from '../ashenrise/layout.js';
import { birdAt } from '../ashenrise/choreo.js';
import { buildAlbatross } from '../ashenrise/albatross.js';
import { lerp, ease } from '../../engine/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const SHOTS = [];

function domeMesh() {
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uKey: { value: KEY_DIR.clone() } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; }',
    fragmentShader: `varying vec3 vD; uniform vec3 uKey;
      void main(){ vec3 d = normalize(vD); float up = clamp(d.y, 0.0, 1.0);
        vec3 hor = vec3(0.30,0.325,0.35), zen = vec3(0.07,0.08,0.095), sea = vec3(0.045,0.055,0.065);
        vec3 c = mix(hor, zen, pow(up, 0.45)); if (d.y < 0.0) c = mix(hor*0.7, sea, clamp(-d.y*8.0,0.0,1.0));
        float k = max(dot(d, normalize(uKey)), 0.0); c += vec3(1.0,0.97,0.9) * (0.30*pow(k, 260.0) + 0.07*pow(k, 18.0) + 0.04*pow(k, 3.0));
        float band = exp(-pow((d.y - 0.12) / 0.08, 2.0)); c *= 1.0 - 0.25 * band * (0.5 + 0.5 * sin(d.x * 9.0 + d.z * 5.0));
        gl_FragColor = vec4(c, 1.0); }` });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), m); mesh.frustumCulled = false; mesh.renderOrder = -10; mesh.userData.noBatch = true; return mesh;
}

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  stage.camera.near = 0.05; stage.camera.far = 20000; stage.prevCam.near = 0.05; stage.prevCam.far = 20000;
  const film = new Film(stage, { fps: 30 }); film.meta = { name: 'ashenriselab_bird', size: [width, height] }; film.mbPerSample = false;
  const envScene = new THREE.Scene(); envScene.add(domeMesh()); stage.envFromScene('storm', envScene, { size: 256, pos: [0, 0, 0], near: 1, far: 8000 });
  const world = new THREE.Group(); film.addSet('lab', world);
  world.add(domeMesh());
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0b1014, roughness: 0.35, metalness: 0.0 })); sea.position.y = -16; world.add(sea);
  const key = new THREE.DirectionalLight(KEY_COLOR, 3.2); key.position.copy(KEY_DIR).multiplyScalar(500); world.add(key); world.add(key.target);
  const fill = new THREE.DirectionalLight(0x8fa6c4, 0.55); fill.position.copy(KEY_DIR).multiplyScalar(-400).add(V(0, 300, 0)); world.add(fill); world.add(fill.target);
  world.add(new THREE.HemisphereLight(0x7f8d9c, 0x1a2128, 0.35));
  const birdNear = buildAlbatross(); world.add(birdNear); const birdFar = buildAlbatross({ lod: 'far' }); world.add(birdFar);
  console.log('albatross stats', JSON.stringify(birdNear.userData.stats), JSON.stringify(birdFar.userData.stats));
  globalThis.__lab = { birdNear, birdFar, key, fill, film };

  // st: { pos, quat | yaw/pitch/bank, flap, bank, glide, tAnim (animation time; default the film time) }
  const shot = (name, st, cam, opt = {}) => { SHOTS.push(name);
    film.shot({ name, dur: 2, sets: ['lab'], env: 'storm', envIntensity: opt.envI ?? 1, exposure: opt.exposure ?? 1.0, bloom: [0.25, 0.4, 0.9], mist: 0.0, aoStrength: 0, breathe: 0, shutter: 0.5,
      grade: { grain: 0.008, vignette: 0.2, ca: 0.2, sat: 0.95, contrast: 1.04, lift: [0.01, 0.012, 0.016], soft: 0.4 },
      update: (ctx) => { const s = typeof st === 'function' ? st(ctx) : st; const bird = s.far ? birdFar : birdNear; (s.far ? birdNear : birdFar).visible = false; bird.visible = true; fill.intensity = opt.fill ?? 0.55; bird.userData.trans.value = s.trans ?? 0.8;
        if (s.bird) { const b = birdAt(s.bird.t0 + ctx.lt); bird.position.copy(b.pos); bird.quaternion.copy(b.quat); s.flap = b.flap; s.bank = b.bank; } else { bird.position.copy(s.pos || V()); bird.quaternion.setFromEuler(new THREE.Euler(s.pitch || 0, s.yaw || 0, -(s.bank || 0), 'YXZ')); }
        bird.userData.update(s.tAnim ?? ctx.t, { flap: s.flap ?? 0, bank: s.bank ?? 0, glide: s.glide ?? 1 }); },
      cam: (u, lt, c) => { const o = cam(u, lt, c); return Object.assign({ roll: 0, aperture: 0, focus: o.pos.distanceTo(o.look) }, o); } }); };
  const C = (pos, look, lens) => () => ({ pos: V(...pos), look: V(...look), lens });
  const ring = (az, el, d, lens, look = [0, 0.05, 0]) => { const a = az * Math.PI / 180, e = el * Math.PI / 180; return C([d * Math.sin(a) * Math.cos(e), d * Math.sin(e), -d * Math.cos(a) * Math.cos(e)], look, lens); };
  // 0-7: turnaround at 7 m, 35 mm (front, front-right, right side, rear-right, rear, rear-left, left side, front-left), 12 degrees up
  [0, 45, 90, 135, 180, 225, 270, 315].forEach((az) => shot('turn' + az, { pos: V(), tAnim: 0.3 }, ring(az, 12, 7, 35)));
  // 8-10: the film's 'glide' shot matched on birdAt (b16-24): alongside at 7.5 m, a slow orbit; three moments
  const glideCam = (T0) => (u, lt, c) => { const tt = T0 + lt; const bd = birdAt(tt); const uu = (tt - 16) / 8; const fwd = bd.vel.clone().normalize(); const side = V(-fwd.z, 0, fwd.x).normalize();
    const a = lerp(-0.5, 0.6, ease.inOutSine(uu)); const off = side.clone().multiplyScalar(Math.cos(a) * 7.5).addScaledVector(fwd, Math.sin(a) * 7.5).add(V(0, 0.8 - 1.2 * uu, 0));
    return { pos: bd.pos.clone().add(off), look: bd.pos.clone().addScaledVector(fwd, 2.5), lens: lerp(40, 32, uu), roll: -bd.bank * 0.35 }; };
  [16.6, 19.4, 22.8].forEach((T0, k) => shot('glide' + k, { bird: { t0: T0 } }, glideCam(T0)));
  // 11-12: backlit against the bright break (camera opposite the light, bird flying across the view), and the same from below
  const toward = KEY_DIR.clone(); const camBack = toward.clone().multiplyScalar(-8);
  shot('backlit', { pos: V(), yaw: 0.0, bank: 0.2, tAnim: 0.2 }, () => ({ pos: camBack.clone().add(V(0, 0.4, 0)), look: V(0, 0.2, 0), lens: 35 }), { envI: 0.45, fill: 0.0 });
  shot('backlitLow', { pos: V(), yaw: 0.15, bank: -0.1, tAnim: 0.2 }, () => ({ pos: camBack.clone().add(V(0, -2.6, 0)), look: V(0, 0.3, 0), lens: 35 }), { envI: 0.45, fill: 0.0 });
  // 13-14: far: 60 m (35 mm) and 25 m (50 mm) across the sea
  shot('far60', { pos: V(), yaw: Math.PI / 2 - 0.4, bank: 0.3, tAnim: 0.2 }, C([0, 3, -60], [0, 0, 0], 35));
  shot('far25', { pos: V(), yaw: Math.PI / 2 - 0.4, bank: 0.3, tAnim: 0.2 }, C([0, 3, -25], [0, 0, 0], 50));
  // 15-20: a flap cycle (0.9 s) in six steps, three-quarter front at 6 m, 35 mm
  for (let k = 0; k < 6; k++) shot('flap' + k, { pos: V(), flap: 1, tAnim: k * 0.9 / 6, bank: 0 }, ring(60, 10, 6, 35));
  // 21-24: close-ups: the head (1.2 m, 85 mm), a wing tip (2.5 m, 50 mm), the underwing from below, the tail and feet from behind
  shot('head', { pos: V(), tAnim: 0.3 }, C([-0.75, 0.25, -1.2], [0, 0.09, -0.5], 85));
  shot('tip', { pos: V(), tAnim: 0.3 }, C([1.6, 0.9, 1.7], [1.35, 0.05, 0.05], 50));
  shot('below', { pos: V(), tAnim: 0.3, bank: 0.1 }, C([1.5, -3.5, -2.5], [0, 0.0, 0], 35));
  shot('tail', { pos: V(), tAnim: 0.3 }, C([0.8, 0.6, 2.5], [0, 0.05, 0.5], 60));
  // 25-30: pass 2: far LOD at 60 m / 25 m / 7 m (turn 45), the near model at 25 m for comparison, the backlit view with transmission off and on, a body close-up
  shot('lodFar60', { pos: V(), far: true, yaw: Math.PI / 2 - 0.4, bank: 0.3, tAnim: 0.2 }, C([0, 3, -60], [0, 0, 0], 35));
  shot('lodFar25', { pos: V(), far: true, yaw: Math.PI / 2 - 0.4, bank: 0.3, tAnim: 0.2 }, C([0, 3, -25], [0, 0, 0], 50));
  shot('lodFar7', { pos: V(), far: true, tAnim: 0.3 }, ring(45, 12, 7, 35));
  shot('trans0', { pos: V(), yaw: 0.15, bank: -0.1, tAnim: 0.2, trans: 0 }, () => ({ pos: camBack.clone().add(V(0, -2.6, 0)), look: V(0, 0.2, 0), lens: 35 }), { envI: 0.45, fill: 0.0 });
  shot('trans1', { pos: V(), yaw: 0.15, bank: -0.1, tAnim: 0.2, trans: 0.8 }, () => ({ pos: camBack.clone().add(V(0, -2.6, 0)), look: V(0, 0.2, 0), lens: 35 }), { envI: 0.45, fill: 0.0 });
  shot('body', { pos: V(), tAnim: 0.3 }, C([1.4, 0.5, -1.4], [0, 0.0, 0.0], 50));
  shot('top34', { pos: V(), tAnim: 0.3 }, C([3.5, 5.5, -3.5], [0.2, 0, 0], 35));
  globalThis.__shots = film.shots.map((s) => ({ name: s.name, start: s.start, dur: s.dur })); console.log('SHOTS', JSON.stringify(globalThis.__shots.map((s) => s.name + '@' + (s.start + s.dur / 2))));
  return film;
}
