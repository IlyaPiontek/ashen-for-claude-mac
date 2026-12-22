// SIYA lab: look-dev bench for the SIYAYA DIGITAL parts. One page, any part: ?part=<name> loads scenes/siyalab/parts/<name>.js
// A part module exports  async function buildPart({ set, stage, film, THREE, studio }) -> { update?(t), views: [{ pos, look, lens }], light?: 'studio'|'own' }
// The film shows view i during [i, i+1) seconds, so a contact sheet of every view is one command:
//   node tools/variants.mjs scenes/siyalab --q "part=room" --t 0.5,1.5,2.5,3.5 --w 540 --h 960 --out /tmp/lab_room
// (portrait 9:16 like the film; pass --w 960 --h 540 for a landscape plate). Extra query values reach the part as `q`.
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';

function studioEnv() { const s = new THREE.Scene(); const m = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 vD; void main(){ vD=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: 'varying vec3 vD; void main(){ vec3 d=normalize(vD); vec3 c=mix(vec3(0.42,0.41,0.40),vec3(0.62,0.63,0.66),smoothstep(-0.3,0.8,d.y)); c+=vec3(2.6,2.4,2.2)*smoothstep(0.88,0.95,dot(d,normalize(vec3(0.6,0.7,0.5)))); c+=vec3(1.0,1.1,1.3)*smoothstep(0.9,0.97,dot(d,normalize(vec3(-0.7,0.4,-0.4)))); gl_FragColor=vec4(c,1.0);}' });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), m)); return s; }

export async function buildFilm({ width = 540, height = 960 } = {}) {
  const q = new URLSearchParams(location.search); const part = q.get('part') || 'siya';
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 }); const film = new Film(stage, { fps: 30 });
  stage.camera.near = 0.005; stage.camera.far = 400; stage.prevCam.near = 0.005; stage.prevCam.far = 400;
  stage.envFromScene('studio', studioEnv(), { size: 256 });
  const set = film.addSet('lab', new THREE.Group());
  const studio = new THREE.Group(); set.add(studio);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xbdbcbc, roughness: 0.8 })); floor.receiveShadow = true; studio.add(floor);
  const key = new THREE.DirectionalLight(0xfff1e2, 2.4); key.position.set(3, 5, 4); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.01;
  Object.assign(key.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 0.5, far: 20 }); studio.add(key, key.target);
  const rim = new THREE.DirectionalLight(0xcfe0ff, 1.1); rim.position.set(-3, 3, -4); studio.add(rim);
  studio.add(new THREE.HemisphereLight(0xdfe6f2, 0x8a7f74, 0.9));
  const mod = await import(`./parts/${part}.js`);
  const lab = await mod.buildPart({ set, stage, film, THREE, studio, q });
  if (lab.light === 'own') studio.visible = false;
  const views = lab.views && lab.views.length ? lab.views : [{ pos: [1.2, 0.8, 1.6], look: [0, 0.4, 0], lens: 50 }];
  film.everyFrame(({ t }) => { if (lab.update) lab.update(t); });
  const V = (a) => new THREE.Vector3(...a);
  film.shot({ name: 'plate', dur: views.length, sets: ['lab'], env: lab.env || 'studio', envIntensity: lab.envIntensity ?? 1, bloom: lab.bloom || [0.12, 0.3, 1.0], ao: 0.05, aoStrength: 0.5, mist: 0.0,
    exposure: lab.exposure ?? 1, breathe: 0, grade: { grain: 0, vignette: 0.1, ca: 0, sat: 1, contrast: 1, lift: [0, 0, 0], soft: 0.3 },
    cam: (u, lt) => { const v = views[Math.min(views.length - 1, Math.floor(lt + 1e-6))]; const f = typeof v === 'function' ? v(lt) : v; return { pos: V(f.pos), look: V(f.look), lens: f.lens || 50, roll: 0, focus: V(f.pos).distanceTo(V(f.look)), aperture: 0 }; } });
  film.meta = { name: 'siyalab', version: 'v21', title: 'SIYA lab', size: [width, height], samples: 4, mbps: 8, fixShots: [], test: [0, 1] };
  return film;
}
