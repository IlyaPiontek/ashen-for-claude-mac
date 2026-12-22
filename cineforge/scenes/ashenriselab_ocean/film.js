// ASHEN RISING LAB — the ocean (engine/ocean.js). Look-dev bench: the film's camera situations over the storm sea, a dummy galleon
// hull with its wake, the risen ship's breach (choreo.ashAt) and a lightning frame. Sheet times: see SHEET below.
import * as THREE from 'three';
import { Stage, Film } from '../../engine/core.js';
import { createOcean, OCEAN_SKY_GLSL } from '../../engine/ocean.js';
import { SWELL, CHOP, WIND_TO, WIND_SPEED, KEY_DIR, KEY_COLOR, ASH, swellHeight, hullFrame } from '../ashenrise/layout.js';
import { RISE, ashAt, shipQuat, fleetAt, wakePath } from '../ashenrise/choreo.js';
import { BT, START, DUR } from '../ashenrise/beats.js';
import { FLEET, SHIP_LEN, SHIP_BEAM, SHIP_DRAFT } from '../ashenrise/layout.js';
import { addShots, STORM } from '../ashenrise/cams.js';
import * as LAY from '../ashenrise/layout.js';
// The hero wave: layout.swellDisp carries it (lead, v25). Until layout.js exports heroWave, the lab tests the machinery with a stand-in
// packet (12 m crest to trough, 90 m long, running with the wind ahead of the opening lens, gone after 7 s).
const TEST_HERO = !LAY.HERO;   /* layout.js has carried the hero wave since v25 */
function testHero(x0, z0, t, o) { const k = 2 * Math.PI / 90, w = Math.sqrt(9.81 * k), d = [WIND_TO.x, WIND_TO.z];
  const cx = STORM.x, cz = STORM.z0 - 45 + (-1) * (w / k) * t * 0.9; const s = (x0 - cx) * d[0] + (z0 - cz) * d[1], n = -(x0 - cx) * d[1] + (z0 - cz) * d[0];
  const env = Math.exp(-((s / 80) ** 2) - ((n / 140) ** 2)) * (1 - Math.min(1, Math.max(0, (t - 5) / 2)));
  const th = k * (d[0] * x0 + d[1] * z0) - w * t + 1.9; const A = 6.0 * env, q = 0.55 / k * env;
  o[0] = q * d[0] * Math.cos(th); o[1] = A * Math.sin(th); o[2] = q * d[1] * Math.cos(th); return o; }
const fullDisp = (x0, z0, t, o = [0, 0, 0]) => { LAY.swellDisp(x0, z0, t, o); if (TEST_HERO) { const h = testHero(x0, z0, t, [0, 0, 0]); o[0] += h[0]; o[1] += h[1]; o[2] += h[2]; } return o; };
const _r = [0, 0, 0];
const refHeight = TEST_HERO ? (x, z, t) => { let x0 = x, z0 = z; for (let i = 0; i < 4; i++) { fullDisp(x0, z0, t, _r); x0 = x - _r[0]; z0 = z - _r[2]; } return fullDisp(x0, z0, t, _r)[1]; } : LAY.swellHeight;
// the film's own cameras, collected without building the film
const FC = {}; addShots(null, (name, look, o) => { FC[name] = Object.assign({ name }, o); }, { SEA: {}, HERO: {}, DECK: {}, HIGH: {} });
const FILM_SHOTS = ['storm', 'deep', 'dread', 'breach', 'rise', 'flee'];

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
// The bow-up breach (lead, after the animatic review): tips b76/77/78, bow bursts out b80, ~27 deg bow-up by b82.5, holds, SLAMS down b86,
// settled by b92. Until choreo.ashAt has it (pitch at b84 > 0.3 rad), the lab uses this stand-in pose.
const ASH_NEW = ashAt(BT(84)).pitch > 0.3;
function ashStandIn(t) { const a = ashAt(t); const b = (t - BT(0)) / 0.5; if (b < 74) return a;
  const L = (x0, x1, u) => x0 + (x1 - x0) * Math.min(1, Math.max(0, u));
  let y, pitch;
  if (b < 76) { y = L(-64, -64.5, (b - 74) / 2); pitch = 0.2 * (b - 74) / 2; }
  else if (b < 80) { y = L(-64.5, -45, (b - 76) / 4); pitch = 0.2; }
  else if (b < 82.5) { const u = (b - 80) / 2.5, e = 1 - Math.pow(1 - u, 2.6); y = L(-45, 2.5, e); pitch = L(0.2, 0.47, e); }
  else if (b < 86) { y = 2.5 + 0.4 * Math.sin((b - 82.5) * 1.3); pitch = 0.47 + 0.02 * Math.sin((b - 82.5) * 1.7); }
  else { const tau = (b - 86) * 0.5; const k = Math.min(1, tau / 0.45); const kk = k * k;
    pitch = L(0.47, -0.08, kk) * (tau < 0.45 ? 1 : 1) + (tau >= 0.45 ? 0.08 * (1 - Math.exp(-(tau - 0.45) / 1.2)) - 0.08 * Math.exp(-(tau - 0.45) / 1.2) * Math.cos((tau - 0.45) * 2.6) + 0.08 : 0);
    y = tau < 0.45 ? L(2.5, -2.5, kk) : -2.5 * Math.exp(-(tau - 0.45) / 1.0) * Math.cos((tau - 0.45) * 2.2); }
  const quat = shipQuat(a.heading, pitch, a.roll * 0.3); const pos = a.pos.clone(); pos.y = y;
  return Object.assign({}, a, { pos, quat, y, pitch, emerge: Math.min(1, Math.max(0, (y + ASH.mast) / ASH.mast)), visible: true }); }
const ashPose = (t) => (ASH_NEW ? ashAt(t) : ashStandIn(t));
export const SHEET = [0.5, 1.5, 2.5, 3.5, 4.5, 6.5, 8.5, 10.5, 11.5, 12.6, 13.9, 14.3, 14.8, 15.6, 17.0, 19.15];
const FOG = { color: new THREE.Color(0.13, 0.145, 0.165), density: 0.00045 };
const KEY_I = 3.0;

function skyDome() {
  const U = { uKeyDir: { value: KEY_DIR.clone() }, uKeyCol: { value: new THREE.Color(KEY_COLOR) }, uKeyI: { value: KEY_I }, uFlashDir: { value: V(0, 0.3, -1).normalize() }, uFlashI: { value: 0 },
    uTime: { value: 0 }, uWind: { value: new THREE.Vector2(WIND_TO.x, WIND_TO.z) } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */`
      uniform vec3 uKeyDir, uKeyCol, uFlashDir; uniform float uKeyI, uFlashI, uTime; uniform vec2 uWind; varying vec3 vDir;
      ${OCEAN_SKY_GLSL}
      float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * n(p); p = p * 2.03 + vec2(3.1, 1.7); a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize(vDir); vec3 col = stormSkyBase(d, 0.0);
        if (d.y > -0.02) { vec2 q = d.xz / (max(d.y, 0.0) + 0.06) * 0.9 + uWind * uTime * 0.012;
          float c = fbm(q * 0.7) * 0.7 + fbm(q * 2.1 + 5.0) * 0.3; float scud = fbm(q * 1.6 + uWind * uTime * 0.03);
          float sd = max(dot(d, uKeyDir), 0.0); float nearKey = pow(sd, 6.0);
          col *= mix(1.0, 0.5, smoothstep(0.42, 0.72, c) * (1.0 - 0.7 * nearKey));       // heavy masses
          col += uKeyCol * uKeyI * 0.12 * nearKey * smoothstep(0.5, 0.75, c) * smoothstep(0.6, 0.3, scud); // lit rims near the break
          col = mix(col, col * 0.6 + vec3(0.03, 0.034, 0.04), smoothstep(0.55, 0.8, scud) * smoothstep(0.35, 0.02, d.y) * 0.6); }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 64, 32), mat); dome.frustumCulled = false; dome.renderOrder = -10; dome.userData.noBatch = true;
  dome.onBeforeRender = (r, s, cam) => { dome.position.copy(cam.position); dome.updateMatrixWorld(); };
  dome.userData.U = U; return dome;
}

export async function buildFilm({ width = 1920, height = 1080 } = {}) {
  const stage = new Stage({ width, height, toneMapping: THREE.AgXToneMapping, exposure: 1.0 });
  for (const c of [stage.camera, stage.prevCam]) { c.near = 0.05; c.far = 60000; }
  const film = new Film(stage, { fps: 30 });
  film.meta = { name: 'ashenriselab_ocean', version: 'v1', title: 'ASHEN RISING LAB ocean', size: [width, height], samples: 8, mbps: 16, fixShots: [], test: SHEET };
  const set = new THREE.Group();
  const quality = new URLSearchParams(globalThis.location ? location.search : '').get('quality') || 'final';
  const ocean = createOcean({ swell: SWELL, chop: CHOP, windTo: WIND_TO, windSpeed: WIND_SPEED, quality, swellDisp: fullDisp });
  set.add(ocean.mesh);
  const sky = skyDome(); set.add(sky);
  const key = new THREE.DirectionalLight(KEY_COLOR, 2.2); key.position.copy(KEY_DIR).multiplyScalar(500); set.add(key, key.target);
  set.add(new THREE.HemisphereLight(0x5a6470, 0x0b1416, 0.7));
  // the self-check: the drawn swell = layout.swellHeight
  const worst = ocean.selfCheck(refHeight); globalThis.__oceanCheck = { worst, info: ocean.info };
  console.log('ocean self-check: max |heightAt(swellOnly) - layout.swellHeight| =', worst.toExponential(2), 'm', JSON.stringify(ocean.info));
  if (!(worst < 1e-4)) throw new Error('ocean swell differs from layout.swellHeight by ' + worst);
  // dummy galleon hull (46 x 12 x 8 m) sailing at 5.6 m/s toward -z, riding hullFrame
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x2a221c, roughness: 0.75 });
  const hull = new THREE.Group(); const hb = new THREE.Mesh(new THREE.BoxGeometry(12, 8, 40), hullMat); hb.position.set(0, -0.8, 3); hull.add(hb);
  const bow = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 6 * 1.41, 6, 4, 1), hullMat); bow.rotation.set(-Math.PI / 2, Math.PI / 4, 0); bow.position.set(0, -0.8, -20); hull.add(bow);
  const mastG = new THREE.CylinderGeometry(0.35, 0.5, 40, 8); [-12, 2, 14].forEach((z, i) => { const m = new THREE.Mesh(mastG, hullMat); m.position.set(0, 20 - i * 2, z); hull.add(m); });
  set.add(hull);
  const HULL0 = { x: 30, z: -40, speed: 5.6, len: 46, beam: 12 };
  const hullAt = (t) => { const x = HULL0.x, z = HULL0.z - HULL0.speed * t; const f = hullFrame(x, z, 0, HULL0.len, HULL0.beam, t);
    return { pos: V(x, f.heave, z), quat: shipQuat(0, f.pitch, f.roll) }; };
  // dummy risen ship: a 67 m hull and three masts, riding choreo.ashAt
  const ashMat = new THREE.MeshStandardMaterial({ color: 0x3a3a38, roughness: 0.6, metalness: 0.0 });
  const ash = new THREE.Group(); const ab = new THREE.Mesh(new THREE.BoxGeometry(ASH.beam, 16, ASH.len * 0.86), ashMat); ab.position.y = 1; ash.add(ab);
  const abow = new THREE.Mesh(new THREE.CylinderGeometry(0.01, ASH.beam / 2 * 1.41, 10, 4, 1), ashMat); abow.rotation.set(-Math.PI / 2, Math.PI / 4, 0); abow.position.set(0, 1, -ASH.len * 0.43 - 4.5); ash.add(abow);
  const amG = new THREE.CylinderGeometry(0.4, 0.8, 1, 8); [[0.33, 0.9], [0.0, 1.0], [-0.34, 0.8]].forEach(([u, hh]) => { const m = new THREE.Mesh(amG, ashMat); m.scale.y = ASH.mast * hh; m.position.set(0, ASH.mast * hh / 2, -u * ASH.len / 2); ash.add(m); });
  set.add(ash);
  const fleet = FLEET.map((S) => { const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.BoxGeometry(SHIP_BEAM, 8, SHIP_LEN * 0.87), hullMat); b.position.set(0, -0.8, 3); g.add(b);
    const bw = new THREE.Mesh(new THREE.CylinderGeometry(0.01, SHIP_BEAM / 2 * 1.41, 6, 4, 1), hullMat); bw.rotation.set(-Math.PI / 2, Math.PI / 4, 0); bw.position.set(0, -0.8, -SHIP_LEN * 0.435); g.add(bw);
    [-12, 2, 14].forEach((z, i) => { const m = new THREE.Mesh(mastG, hullMat); m.position.set(0, 20 - i * 2, z); g.add(m); }); g.scale.setScalar(S.scale); set.add(g); return g; });
  film.addSet('lab', set);

  const T_ERUPT = BT(80);
  film.everyFrame((ctx) => {
    const { t, shot } = ctx; const tw = globalThis.__tune || {};
    sky.userData.U.uTime.value = t;
    const hs = hullAt(t); hull.position.copy(hs.pos); hull.quaternion.copy(hs.quat); hull.visible = shot.name === 'hull';
    const a = ashPose(t); ash.position.copy(a.pos); ash.quaternion.copy(a.quat); ash.visible = (shot.name === 'ash' || shot.name === 'down' || FILM_SHOTS.includes(shot.name)) && a.visible;
    const hulls = [], wakes = [];
    if (hull.visible) { hulls.push({ pos: hs.pos, quat: hs.quat, len: 46, beam: 12, draft: 4.8, speed: HULL0.speed, kind: 'ship' });
      const pts = []; for (let k = 0; k < 14; k++) pts.push([HULL0.x, HULL0.z - HULL0.speed * (t - k * 1.4), k * 1.4]); wakes.push({ pts, width: 12 }); }
    const filmShot = FILM_SHOTS.includes(shot.name); fleet.forEach((g) => { g.visible = filmShot; });
    if (filmShot) { const cp = stage.camera.position; const near = FLEET.map((S, i) => { const f = fleetAt(i, t); fleet[i].position.copy(f.pos); fleet[i].quaternion.copy(f.quat);
        return { i, f, d: Math.hypot(f.pos.x - cp.x, f.pos.z - cp.z) }; }).sort((a, b) => a.d - b.d);
      near.slice(0, 6).forEach(({ i, f }) => { hulls.push({ pos: f.pos, quat: f.quat, len: f.len, beam: f.beam, draft: SHIP_DRAFT * f.scale, speed: f.speed, kind: 'ship' });
        wakes.push({ pts: wakePath(i, t, 14, 1.4), width: 11 * f.scale }); }); }
    if (ash.visible) hulls.push({ pos: a.pos, quat: a.quat, len: ASH.len, beam: ASH.beam, draft: ASH.draft, speed: 0, kind: 'ash', y: a.y, emerge: a.emerge, erupt: T_ERUPT, slam: BT(86), mast: ASH.mast });
    const flashI = shot.flash ? shot.flash(ctx.lt) : 0; const fdir = V(0.35, 0.22, -1).normalize();
    sky.userData.U.uFlashI.value = flashI; sky.userData.U.uFlashDir.value.copy(fdir);
    ocean.update(t, { key: { dir: KEY_DIR, color: KEY_COLOR, intensity: KEY_I }, env: null, fog: FOG, flash: { dir: fdir, intensity: flashI }, hulls, wakes, tune: tw.ocean });
    key.intensity = 2.2 + flashI * 3;
  });

  const LOOK = { sets: ['lab'], background: new THREE.Color(0), exposure: 1.5, bloom: [0.12, 0.3, 1.6], mist: 0.03, breathe: 0, shutter: 0.5, aoStrength: 0, samples: 8, minSamples: 8,
    fog: new THREE.FogExp2(FOG.color.getHex(), FOG.density), grade: { grain: 0.02, vignette: 0.25, ca: 0.5, sat: 0.9, contrast: 1.06, lift: [0.004, 0.006, 0.008], soft: 0.5 } };
  const shot = (name, dur, t0, cam, o = {}) => film.shot(Object.assign({}, LOOK, { name, dur, clock: (lt) => t0 + lt, cam: (u, lt) => cam(t0 + lt) }, o));
  const H = (x, z, t) => ocean.heightAt(x, z, t);
  const cam = (pos, look, lens) => ({ pos, look, lens, roll: 0, focus: pos.distanceTo(look), aperture: 0 });
  // (1) in a trough, 1.8 m over the water, looking downwind at the crest ahead: the deepest point near the origin at t = 20
  let best = [0, 0, 1e9]; for (let i = -30; i <= 30; i++) for (let j = -30; j <= 30; j++) { const h = swellHeight(i * 2, j * 2, 20.5); if (h < best[2]) best = [i * 2, j * 2, h]; }
  const W2 = V(WIND_TO.x, 0, WIND_TO.z);
  shot('trough', 2, 19.5, (t) => { const p = V(best[0], 0, best[1]); p.y = H(p.x, p.z, t) + 1.8; return cam(p, p.clone().addScaledVector(W2, 40).add(V(0, 2.5, 0)), 28); });
  // (1b) the hero wave: the opening lens path (STORM), 1.5 m over the drawn water, looking at the crest ahead
  shot('hero', 4, 0.3, (t) => { const p = V(STORM.x, 0, STORM.z0 - STORM.speed * t); p.y = H(p.x, p.z, t) + 1.5;
    const a = V(p.x + 3, 0, p.z - 40); a.y = H(a.x, a.z, t) + 1.0; return cam(p, a, 22); });
  // (2a) low, 2.5 m, into the backlight; (2b) the same, upwind
  const KH = V(KEY_DIR.x, 0, KEY_DIR.z).normalize();
  shot('backlight', 2, 31, (t) => { const p = V(-60, 0, 20); p.y = H(p.x, p.z, t) + 2.5; return cam(p, p.clone().addScaledVector(KH, 60).add(V(0, -1.5, 0)), 35); });
  shot('upwind', 2, 31, (t) => { const p = V(-60, 0, 20); p.y = H(p.x, p.z, t) + 2.5; return cam(p, p.clone().addScaledVector(W2, -60).add(V(0, -2, 0)), 35); });
  // (3) 28 m up looking almost straight down
  // (the risen ship deep below, b67: its shadow slides in under the lens)
  const A67 = ashAt(BT(68)).pos;
  shot('down', 2, BT(67), (t) => { const lt = t - BT(67); const p = V(A67.x + 4, 28 + 42 * Math.max(0, Math.min(1, lt - 1)), A67.z - 6); return cam(p, p.clone().add(V(0.05, -1, -0.18)), 24); });
  // (4) high and wide: 120 m, 30 mm, the sea to the horizon
  shot('wide', 2, 15, (t) => { const p = V(40, 120, 200); return cam(p, p.clone().add(V(-0.15, -0.16, -1)), 30); });
  // (5) a galleon hull with its bow wave and wake, low from the bow quarter
  shot('hull', 2, 14, (t) => { const h = hullAt(t).pos; const p = V(h.x + 30, 0, h.z - 42); p.y = H(p.x, p.z, t) + 3.5; return cam(p, h.clone().add(V(0, 2, 6)), 28); });
  // (6) the ash breach b76-b90, low from 110 m
  shot('ash', BT(90) - BT(76), BT(76), (t) => { const p = V(RISE.x + 78, 0, RISE.z + 78); p.y = Math.max(H(p.x, p.z, t) + 5, 5); return cam(p, V(RISE.x, 16, RISE.z), 24); });
  // (7) a lightning flash over the wide sea
  shot('flash', 2, 24, (t) => { const p = V(-20, 40, 100); return cam(p, p.clone().add(V(0.3, -0.12, -1)), 28); },
    { flash: (lt) => { const d = lt - 0.1; return d < 0 ? 0 : Math.exp(-d / 0.09) + 0.55 * (d > 0.12 ? Math.exp(-(d - 0.12) / 0.06) : 0); } });
  // the film's shots at the film's times (bench shots above: 0-21 s; film shots from here on, each at its own film clock)
  for (const n of FILM_SHOTS) { const fs = FC[n]; const t0 = START[n];
    film.shot(Object.assign({}, LOOK, { name: n, dur: DUR[n], clock: (lt) => t0 + lt, cam: (u, lt, c) => fs.cam(u, lt, Object.assign({}, c, { t: t0 + lt, lt, u })) })); }
  globalThis.__ocean = ocean;
  return film;
}
