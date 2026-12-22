// ASHEN RISING lab: the galleon (scenes/ashenrise/galleon.js). A grey-blue storm dome, the pale key low ahead (KEY_DIR, a
// backlight) with shadows, a dim cool fill, a flat dark sea at y 0, haze. Every shot is 2 s; judge the still at its middle (t = 2i + 1).
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { KEY_DIR, KEY_COLOR, FLEET, WIND_TO } from '../ashenrise/layout.js';
import { buildGalleon, galleonStats } from '../ashenrise/galleon.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const SHOTS = [];
function dome() {
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uKey: { value: KEY_DIR.clone() } },
    vertexShader: 'varying vec3 vD; void main(){ vD=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position.z=gl_Position.w*0.99999; }',
    fragmentShader: `uniform vec3 uKey; varying vec3 vD;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      void main(){ vec3 d=normalize(vD); float y=d.y;
        vec3 zen=vec3(0.075,0.09,0.11), hor=vec3(0.30,0.34,0.38), low=vec3(0.12,0.14,0.16);
        vec3 c=mix(hor, zen, smoothstep(0.0,0.6,y)); c=mix(c, low, smoothstep(0.0,-0.2,y));
        vec2 q=d.xz/max(0.08,d.y+0.15)*1.6; float cl=n(q)*0.6+n(q*2.3)*0.3+n(q*5.1)*0.1; c*=0.75+0.45*cl*smoothstep(-0.05,0.3,y);
        float k=max(0.0,dot(d,normalize(uKey))); c+=vec3(0.75,0.8,0.86)*pow(k,18.0)*1.4+vec3(0.35,0.38,0.42)*pow(k,4.0)*0.6;
        gl_FragColor=vec4(c,1.0); }` });
  const s = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 24), m); s.frustumCulled = false; s.renderOrder = -10; s.userData.noBatch = true; return s;
}
export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  stage.camera.near = 0.1; stage.camera.far = 9000; stage.prevCam.near = 0.1; stage.prevCam.far = 9000;
  const film = new Film(stage, { fps: 30 }); film.meta = { name: 'ashenriselab_ship', size: [width, height] }; film.mbPerSample = false;
  const envScene = new THREE.Scene(); envScene.add(dome()); stage.envFromScene('storm', envScene, { size: 256, pos: [0, 10, 0], near: 1, far: 9000 });
  const world = new THREE.Group(); film.addSet('lab', world); world.add(dome());
  const key = new THREE.DirectionalLight(KEY_COLOR, 2.4); key.position.copy(KEY_DIR).multiplyScalar(400).add(V(0, 20, 0)); key.target.position.set(0, 20, 0);
  key.castShadow = true; key.shadow.mapSize.set(4096, 4096); const sc = key.shadow.camera; sc.left = -80; sc.right = 80; sc.top = 80; sc.bottom = -80; sc.near = 50; sc.far = 900; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.04;
  world.add(key); world.add(key.target);
  world.add(new THREE.HemisphereLight(0x8d9bab, 0x1a2026, 0.55));
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshStandardMaterial({ color: 0x0c171d, roughness: 0.3, metalness: 0 })); sea.rotation.x = -Math.PI / 2; sea.receiveShadow = true; world.add(sea);
  // the ships: the hero (F0), the ash ship, a group of mid and far ships at the fleet's positions
  const t0 = performance.now();
  const hero = buildGalleon({ variant: 'fleet', seed: 11, lod: 'hero' }); world.add(hero);
  const ash = buildGalleon({ variant: 'ash', seed: 3, lod: 'hero' }); world.add(ash);
  const group = FLEET.slice(1, 14).map((f, i) => { const g = buildGalleon({ variant: 'fleet', seed: f.seed, lod: i < 5 ? 'mid' : 'far' }); g.position.set(f.x0, 0, f.z0); g.rotation.y = f.heading; g.scale.setScalar(f.scale); world.add(g); return g; });
  const tb = performance.now() - t0;
  const midS = galleonStats(group[0]), farS = galleonStats(group[6]);
  console.log('galleon stats', JSON.stringify({ build_ms: Math.round(tb), hero: galleonStats(hero), ash: galleonStats(ash), mid: midS, far: farS, dims: hero.userData.dims, ashDims: ash.userData.dims }));
  globalThis.__lab = { hero, ash, group };
  const wind = WIND_TO.clone().multiplyScalar(15.4);
  const shot = (name, st, cam) => { SHOTS.push(name);
    film.shot({ name, dur: 2, sets: ['lab'], env: 'storm', envIntensity: 0.9, exposure: 1.0, bloom: [0.22, 0.4, 0.9], mist: 0.0, aoStrength: 0.5, breathe: 0, shutter: 0.5,
      fog: new THREE.FogExp2(0x5d6670, st.fog ?? 0.0016),
      grade: { grain: 0.01, vignette: 0.22, ca: 0.25, sat: 0.95, contrast: 1.05, lift: [0, 0, 0], soft: 0.4 },
      update: ({ t }) => { const vis = st.ships || ['hero'];
        hero.visible = vis.includes('hero'); ash.visible = vis.includes('ash'); group.forEach((g) => { g.visible = vis.includes('group'); });
        ash.position.set(0, st.ashY || 0, 0); ash.rotation.set(st.ashPitch || 0, 0, 0);
        for (const g of [hero, ash, ...group]) if (g.visible) g.userData.update(t, { windWorld: wind, gust: 0.4, flash: st.flash || 0, wet: g === ash ? 0.75 : 0.3, emerge: 1 });
        const nr = st.near || 0.1; stage.camera.near = nr; stage.prevCam.near = nr; },
      cam: (u, lt, c) => { const o = cam(u, lt, c); return Object.assign({ roll: 0, aperture: 0, focus: o.pos.distanceTo(o.look) }, o); } }); };
  const C = (pos, look, lens) => () => ({ pos: V(...pos), look: V(...look), lens });
  // 0-7: the fleet hero, 8 views
  shot('front', {}, C([0, 10, -100], [0, 17, 0], 35));
  shot('front34', {}, C([62, 12, -72], [0, 17, 0], 35));
  shot('side', {}, C([105, 9, 4], [0, 17, 0], 32));
  shot('rear34', {}, C([62, 14, 75], [0, 15, 0], 35));
  shot('stern', {}, C([0, 12, 100], [0, 15, 0], 35));
  shot('rearPort34', {}, C([-62, 14, 75], [0, 15, 0], 35));
  shot('portSide', {}, C([-105, 7, 0], [0, 17, 0], 32));
  shot('high', {}, C([-55, 70, -70], [0, 8, 0], 35));
  // 8-12: the film's close cameras on F0
  shot('bowLow', {}, C([9, 2.6, -55], [0, 10, -8.3], 26));
  shot('rigging', { near: 0.05 }, C([3.2, 6.4, 2.6], [-1.5, 36, -4], 17));
  shot('sternClose', {}, C([-7.5, 9.5, 43], [0, 8.5, 20.7], 38));
  shot('deck', { near: 0.05 }, C([-2.6, 9.2, 13], [0.5, 5.5, -25.3], 22));
  shot('flank', {}, C([14, 2.2, 0], [2, 5, -38], 20));
  // 13: a group of mid and far ships
  shot('group', { ships: ['hero', 'group'] }, C([-70, 55, 110], [20, 0, -260], 30));
  // 14-20: the ash ship (built at 1.45)
  shot('ashAhead', { ships: ['ash'] }, C([12, 44, -150], [0, 34, -5], 34));
  shot('ashLetters', { ships: ['ash'] }, C([4, 34, -80], [0, 34, -18], 35));
  shot('ash34', { ships: ['ash'] }, C([78, 24, -78], [0, 24, 0], 30));
  shot('ashSide', { ships: ['ash'] }, C([125, 14, 10], [0, 24, 0], 30));
  shot('ashStern', { ships: ['ash'] }, C([-38, 20, 105], [0, 18, 10], 32));
  shot('ashHull', { ships: ['ash'] }, C([24, 2.5, -26], [9.5, 0.2, -12], 30));
  shot('ashBowUp', { ships: ['ash'], ashPitch: 0.47, ashY: 5 }, C([42, 3, -62], [0, 4, -26], 28));
  shot('ashFlash', { ships: ['ash'], flash: { dir: V(0.1, 0.35, 1).normalize(), intensity: 2.5 } }, C([4, 34, -80], [0, 34, -18], 35));
  return film;
}
