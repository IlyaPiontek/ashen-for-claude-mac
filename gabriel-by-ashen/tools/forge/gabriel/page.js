// Gabriel by Ashen: one film of CineForge in a page that nobody sees. core/forge.py opens it and asks it things:
//
//   GAB.about()                                   how long, how large, which shots
//   GAB.look({ at, size, quick, view, set })      a picture, as base64 of a JPEG
//   GAB.camera({ at })                            where the camera of the film is at this second
//   GAB.where({ at, spot, view, set })            the place in the world under a spot of the picture
//   GAB.pick({ at, spot })                        what is under a spot
//   GAB.render({ from, to, size, samples, mbps, set })   frames from..to as H.264, which go to the server piece by piece
//
// What somebody put on the set by hand (core/stage.py: camera, lamps, weather, wind, fog, smoke) lies on top of the film.
// The film itself is never changed. Everything stays a function of time, so any frame can be drawn alone.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { Sprites } from '../engine/fx.js';
import { Puffs } from '../engine/volfx.js';
import { freezeFilm } from '../engine/batch.js';
import { Muxer, StreamTarget } from '../lib/mp4-muxer.mjs';

const V = THREE.Vector3, UP = new V(0, 1, 0), DEG = Math.PI / 180;
const NOTHING = { camera: [], lamps: [], weather: { kind: 'own', amount: 1, speed: 1 }, wind: null, fog: null, smoke: [] };
let film, stage, size, put = NOTHING, putKey = JSON.stringify(NOTHING), view = null, group = null;
const errors = [];
window.addEventListener('error', (e) => errors.push(e.message));

// ---------------------------------------------------------------- opening
async function open(scene, { short = 1080, shadow = 2048, quick = false } = {}) {
  await Promise.all(['200 20px "DejaVu Sans"', '400 20px "DejaVu Sans"', '700 20px "DejaVu Sans"', '700 20px "DejaVu Sans Condensed"', '500 20px "DejaVu Sans Mono"'].map((f) => document.fonts.load(f).catch(() => null)));
  globalThis.__knobs = { envScale: quick ? 1 : 2 };
  const made = await import(scene);
  if (!made.buildFilm) throw new Error('film.js has to export buildFilm');
  size = made.META?.size || [1920, 1080];
  const [w, h] = frame(short);
  film = await made.buildFilm({ width: w, height: h });
  stage = film.stage;
  if (!(film.duration > 0 && film.duration < 36000)) throw new Error('This film has no length. It needs at least one shot.');
  if (!quick) stage.scene.traverse((l) => { if (l.isLight && l.shadow) { const m = l.isPointLight ? Math.min(shadow, 2048) : shadow; if (l.shadow.mapSize.x < m) { l.shadow.mapSize.set(m, m); l.shadow.map?.dispose(); l.shadow.map = null; } } });
  const own = film.evaluate.bind(film);
  film.evaluate = (t, f) => {
    const at = own(t, f);
    if (!globalThis.__cfScan) dressed(at, t);
    return at;
  };
  if (quick) lights();                                      // ready before the first picture, so that a lamp costs no time later
  stage.renderer.domElement.addEventListener('webglcontextlost', () => errors.push('The graphics chip ran out of memory.'));
  return about();
}
function frame(short) { const k = short / Math.min(...size); return size.map((x) => 2 * Math.round(x * k / 2)); }
function about() {
  return { fps: film.fps, frames: Math.round(film.duration * film.fps), seconds: film.duration, size, samples: film.meta?.samples || 6, title: film.meta?.title || null,
    shots: film.shots.map((s) => ({ name: s.name, start: s.start, seconds: s.dur })), things: [] };
}
// The film was built for one size and can be looked at in another
function resize(w, h) {
  if (stage.width === w && stage.height === h) return;
  stage.width = w; stage.height = h;
  stage.renderer.setSize(w, h, false);
  stage.camera.clearViewOffset(); stage.camera.aspect = w / h; stage.camera.updateProjectionMatrix();
  for (const rt of [stage.sceneRT, stage.accRT, stage.mbRT]) rt?.setSize(w, h);
  stage.composer.setSize(w, h);
  for (const p of stage.composer.passes) p.uniforms?.uRes?.value?.set?.(w, h);
}

// ---------------------------------------------------------------- what was put on the set by hand
function pathAt(keys, t) {                                  // the same as path_at in core/stage.py, with Y up
  const ball = (k) => { const d = k[1].map((e, i) => e - k[2][i]), r = Math.hypot(...d) || 1e-6; return [Math.log(r), Math.atan2(d[2], d[0]), Math.asin(Math.max(-1, Math.min(1, d[1] / r)))]; };
  const n = keys.length;
  if (n === 1 || t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  const rows = []; let last = null;
  for (const k of keys) { const r = ball(k); if (last !== null) r[1] += 2 * Math.PI * Math.round((last - r[1]) / (2 * Math.PI)); last = r[1]; rows.push([...r, ...k[2], k[3], k[4]]); }
  let i = 0; while (keys[i + 1][0] <= t) i++;
  const h = keys[i + 1][0] - keys[i][0], f = (t - keys[i][0]) / h;
  const slope = (m, c) => { if (m <= 0 || m >= n - 1) return 0; const a = (rows[m][c] - rows[m - 1][c]) / (keys[m][0] - keys[m - 1][0]), b = (rows[m + 1][c] - rows[m][c]) / (keys[m + 1][0] - keys[m][0]); return a * b <= 0 ? 0 : 2 * a * b / (a + b); };
  const o = rows[0].map((_, c) => (2 * f ** 3 - 3 * f * f + 1) * rows[i][c] + (f ** 3 - 2 * f * f + f) * slope(i, c) * h + (3 * f * f - 2 * f ** 3) * rows[i + 1][c] + (f ** 3 - f * f) * slope(i + 1, c) * h);
  const r = Math.exp(o[0]), target = o.slice(3, 6);
  return [[target[0] + r * Math.cos(o[2]) * Math.cos(o[1]), target[1] + r * Math.sin(o[2]), target[2] + r * Math.cos(o[2]) * Math.sin(o[1])], target, o[6], o[7]];
}
function place([eye, target, fov, roll], shot) {
  const c = stage.camera, far = Math.hypot(...eye.map((e, i) => e - target[i]));
  c.position.set(...eye); c.up.copy(UP); c.lookAt(...target); if (roll) c.rotateZ(-roll * DEG);
  c.fov = fov; c.updateProjectionMatrix();
  if (stage.dof.enabled) stage.setDOF(far, stage.dof.uniforms.uAperture.value, stage.dof.uniforms.uMaxCoC.value);
  if (stage.ao.enabled && shot.ao == null) stage.setAO(Math.min(0.6, Math.max(0.006, far * 0.06)), shot.aoStrength);
  stage.setMotionBlur(null);
}
const FogOfHand = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uMuch: { value: 0 } },
  // the light in the air is what the picture shows on average, looked at in 64 places
  vertexShader: `uniform sampler2D tDiffuse; varying vec2 vUv; varying vec3 vAir; void main(){ vUv=uv; vec3 s=vec3(0.0); for(int i=0;i<8;i++) for(int j=0;j<8;j++) s+=min(texture2D(tDiffuse,(vec2(float(i),float(j))+0.5)/8.0).rgb,vec3(4.0)); vAir=s/64.0; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse,tDepth; uniform mat4 uInv; uniform float uMuch; varying vec2 vUv; varying vec3 vAir;
    void main(){ vec4 c=texture2D(tDiffuse,vUv); float d=texture2D(tDepth,vUv).x; vec4 p=uInv*vec4(vUv*2.0-1.0,d*2.0-1.0,1.0); float far=length(p.xyz/p.w); float k=1.0-exp(-uMuch*min(far,400.0));
      vec3 air=mix(vec3(dot(vAir,vec3(0.2126,0.7152,0.0722))),vAir,0.6)*1.35+0.015; gl_FragColor=vec4(mix(c.rgb,air,k),c.a); }` };
const FALL = { rain: 9.8, storm: 10.8, snow: 1.42 }, MANY = { rain: 3200, storm: 5000, snow: 4200 };
const RISES = { steam: [[0.93, 0.95, 1], 0.5, 0.38, 0.38], dust: [[0.58, 0.47, 0.35], 0.6, 0.5, 2], smoke: [[0.4, 0.41, 0.43], 1, 1.75, 8.8] };
const chance = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// Every new light means new programs for all materials, which can take many seconds. So a few wait dark on the set from the beginning.
let pool = null;
function lights() {
  if (pool) return pool;
  // a material may read sixteen pictures at most, and every shadow is one of them
  const maps = (m) => Object.values(m).filter((v) => v?.isTexture).length; let most = 0, casting = 0, area = 0;
  stage.scene.traverse((o) => { if (o.isLight) { if (o.castShadow) casting++; if (o.isRectAreaLight) area = 2; } for (const m of [].concat(o.material || [])) if (m && !m.isShaderMaterial) most = Math.max(most, maps(m)); });
  const shadows = Math.max(0, Math.min(2, 15 - most - 1 - casting - area));
  pool = { group: new THREE.Group(), spots: [], bulbs: [] }; pool.group.userData.byHand = true;
  for (let i = 0; i < 4; i++) {
    const l = new THREE.SpotLight(0xffffff, 0, 0, 0.5, 0.6, 2);
    if (i < shadows) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.0005; l.shadow.radius = 4; l.shadow.autoUpdate = false; }
    pool.spots.push(l); pool.group.add(l, l.target);
  }
  for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffffff, 0, 0, 2); pool.bulbs.push(l); pool.group.add(l); }
  stage.scene.add(pool.group);
  return pool;
}

function dress(given) {
  const key = JSON.stringify(given || NOTHING);
  if (key === putKey) return;
  putKey = key; put = { ...NOTHING, ...(given || {}) };
  if (group) { stage.scene.remove(group); group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); o.shadow?.map?.dispose(); }); group = null; }
  film.adaptive = !put.camera.length;
  group = new THREE.Group(); group.userData.byHand = true;
  if (put.lamps.length) lights();
  let spot = 0, bulb = 0;
  for (const l of pool ? [...pool.spots, ...pool.bulbs] : []) { l.intensity = 0; if (l.shadow) l.shadow.autoUpdate = false; }
  for (const l of put.lamps) {
    const color = new THREE.Color(l.color);
    let light = l.aim ? pool.spots[spot++] : pool.bulbs[bulb++];
    if (!light) { light = l.aim ? new THREE.SpotLight(0xffffff, 1, 0, 0.5, 0.6, 2) : new THREE.PointLight(0xffffff, 1, 0, 2); group.add(light); if (l.aim) group.add(light.target); }
    light.color.copy(color); light.intensity = l.power; light.position.set(...l.position);
    if (l.aim) {
      light.angle = Math.min(1.5, l.spread / 2 * DEG); light.target.position.set(...l.aim);
      if (light.castShadow) { const far = Math.hypot(...l.aim.map((a, i) => a - l.position[i])); light.shadow.camera.near = Math.max(0.01, far * 0.02); light.shadow.camera.far = far * 8; light.shadow.autoUpdate = true; light.shadow.needsUpdate = true; }
    }
    if (l.show) { const m = new THREE.Mesh(new THREE.SphereGeometry(l.radius, 24, 16), new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(Math.min(24, Math.max(1.5, l.power / Math.max(1e-4, l.radius * l.radius) * 0.02))) })); m.position.set(...l.position); m.userData.noBatch = true; group.add(m); }
  }
  if (FALL[put.weather.kind]) { group.rain = new Sprites(12000, { blending: THREE.NormalBlending, falloff: put.weather.kind === 'snow' ? 1.2 : 0.8 }); group.add(group.rain); }
  if (put.smoke.length) { group.puffs = new Puffs(put.smoke.length * 90, { kind: 'smoke' }); group.puffs.material.uniforms.uAmb.value.setScalar(0.5); group.add(group.puffs); }
  stage.scene.add(group);
  if (put.fog && !stage.handFog) {
    const p = stage.handFog = new ShaderPass(FogOfHand); p.material.depthTest = p.material.depthWrite = false;
    stage.composer.insertPass(p, stage.composer.passes.indexOf(stage.air) + 1);
  }
}
let reach = null;
function scaleOfFilm() {                                    // how far the camera usually is from what it shows: rain in a toy box has small drops
  if (reach) return reach;
  const far = film.shots.map((s) => { try { return s.cam(0.5, s.dur / 2, { t: s.start + s.dur / 2, lt: s.dur / 2, u: 0.5, shot: s, film, stage }).focus; } catch { return null; } }).filter((x) => x > 0).sort((a, b) => a - b);
  return reach = Math.min(12, Math.max(0.2, far[far.length >> 1] || 4));
}
function lightAt(p) {                                       // roughly how much light there is at a place, for smoke and drops
  const o = new V(), sum = new THREE.Color(0, 0, 0), k = stage.scene.environment ? 0.32 * stage.scene.environmentIntensity : 0.02; sum.setScalar(k);
  stage.scene.traverseVisible((l) => { if (!l.isLight || !l.intensity) return; const c = l.color;
    if (l.isAmbientLight || l.isHemisphereLight) { sum.r += c.r * l.intensity * 0.3; sum.g += c.g * l.intensity * 0.3; sum.b += c.b * l.intensity * 0.3; return; }
    let e = l.intensity * 0.25; if (!l.isDirectionalLight) { l.getWorldPosition(o); e /= Math.max(0.05, o.distanceToSquared(p)); if (l.distance > 0 && o.distanceTo(p) > l.distance) return; } e = Math.min(e, 2);
    sum.r += c.r * e; sum.g += c.g * e; sum.b += c.b * e; });
  return [Math.min(1.6, sum.r), Math.min(1.6, sum.g), Math.min(1.6, sum.b)];
}
function dressed(at, t) {
  const from = view || (put.camera.length ? pathAt(put.camera, t) : null);
  if (from) place(from, at.shot);
  if (stage.handFog) { const p = stage.handFog, c = stage.camera; p.enabled = put.fog > 0; c.updateMatrixWorld(true); p.uniforms.uMuch.value = put.fog || 0; p.uniforms.tDepth.value = stage.sceneRT.depthTexture; p.uniforms.uInv.value.copy(c.projectionMatrixInverse); }
  if (!group) return;
  const eye = stage.camera.position, wind = put.wind || [0, 0], S = scaleOfFilm(), w = put.weather;
  if (group.rain) {
    const snow = w.kind === 'snow', box = S * 3.2, k = Math.sqrt(S / 4), fall = FALL[w.kind] * w.speed * k, n = Math.min(12000, Math.round(MANY[w.kind] * w.amount)), s = group.rain.begin();
    const dx = wind[0] * k, dz = wind[1] * k, long = snow ? 0 : 1 / 45, thick = S * (snow ? 0.0038 : 0.0007), c = lightAt(eye), g = snow ? 1.9 : 1.1;
    const wrap = (x, e) => e + ((((x - e) / box + 0.5) % 1) + 1) % 1 * box - box / 2;
    for (let i = 0; i < n; i++) {
      const a = chance(i), b = chance(i + 7000.5), d = chance(i + 15000.25), v = 0.8 + 0.4 * chance(i + 23000.75);
      const x = wrap(a * box + dx * t * v + (snow ? 0.05 * S * Math.sin(t * 1.3 * w.speed + i) : 0), eye.x), y = wrap(b * box - fall * t * v, eye.y), z = wrap(d * box + dz * t * v + (snow ? 0.05 * S * Math.cos(t * 1.1 * w.speed + i * 1.7) : 0), eye.z);
      const far = Math.hypot(x - eye.x, y - eye.y, z - eye.z); if (far < S * 0.1) continue;
      s.push(x, y, z, x - dx * v * long, y + fall * v * long, z - dz * v * long, thick * (0.7 + 0.6 * a), c[0] * g, c[1] * g, c[2] * g * 1.05, (snow ? 0.9 : 0.4) * Math.min(1, (far / S - 0.1) * 3));
    }
    s.end();
  }
  if (group.puffs) {
    const q = group.puffs.begin();
    put.smoke.forEach((m, j) => {
      const [color, much, up, base] = RISES[m.kind] || RISES.smoke, life = m.height / (up * Math.sqrt(m.height / base)), lit = lightAt(new V(m.position[0], m.position[1] + m.height * 0.3, m.position[2])), N = 90;
      for (let i = 0; i < N; i++) {
        const age = ((t / life + i / N) % 1 + 1) % 1, born = Math.floor(t / life + i / N), r = (k) => chance(i * 13.7 + born * 91.3 + j * 517 + k * 3.1);
        const wide = m.radius * (0.35 + 1.5 * age), a = r(1) * 6.283, off = m.radius * Math.sqrt(r(2)) * (0.5 + 1.3 * age), carry = age * age * life * 0.7;
        const x = m.position[0] + Math.cos(a) * off + wind[0] * carry, y = m.position[1] + m.height * (1 - (1 - age) ** 1.25), z = m.position[2] + Math.sin(a) * off + wind[1] * carry;
        const thin = Math.min(1, age * 7) * (1 - age) ** 1.4;
        q.push(x, y, z, wide * (0.8 + 0.5 * r(3)), r(4) * 6.283 + t * 0.2 * (r(5) - 0.5), age * life * 0.35, r(6) * 40, 0, color[0] * lit[0], color[1] * lit[1], color[2] * lit[2], Math.min(0.9, 0.26 * m.density * much * thin));
      }
    });
    q.end();
  }
}

// ---------------------------------------------------------------- pictures
function draw(at, { samples = 1, from = null, set } = {}) {
  dress(set); view = from ? [from.eye, from.target, from.fov, from.roll || 0] : null;
  const was = film.minSamples, shot = film.shotAt(at), own = shot.samples, by = shot.samplesAt; film.minSamples = samples; if (samples === 1) { shot.samples = 1; shot.samplesAt = null; }
  try { film.renderAt(at); } finally { film.minSamples = was; shot.samples = own; shot.samplesAt = by; }
  if (errors.length) throw new Error(errors.splice(0)[0]);
}
const second = (at) => Math.max(0, Math.min(film.duration - 0.5 / film.fps, at));
async function look({ at = 0, size: want, quick = false, view: from, set, quality = 0.9, type = 'image/jpeg' }) {
  resize(...want);
  draw(second(at), { samples: quick ? 1 : 6, from, set }); view = null;
  const blob = await new Promise((r) => stage.renderer.domElement.toBlob(r, type, quality)), b = new Uint8Array(await blob.arrayBuffer());
  let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return { jpeg: btoa(s), width: want[0], height: want[1] };
}
function camera({ at = 0 }) {
  dress(null); view = null; film._mbDt = undefined; film.evaluate(second(at));
  const c = stage.camera; c.updateMatrixWorld(true);
  const e = c.matrixWorld.elements, right = new V(e[0], e[1], e[2]), ahead = new V(-e[8], -e[9], -e[10]), level = new V().crossVectors(ahead, UP); if (level.lengthSq() < 1e-12) level.set(1, 0, 0); level.normalize();
  const high = new V().crossVectors(level, ahead), far = stage.dof.enabled ? stage.dof.uniforms.uFocus.value : seen(0.5, 0.5, true);
  const d = far > 0 && far < 190 ? far : scaleOfFilm(), target = c.position.clone().addScaledVector(ahead, d);
  return { eye: c.position.toArray(), target: target.toArray(), fov: c.fov, roll: -Math.atan2(right.dot(high), right.dot(level)) / DEG, seconds: film.duration };
}
let probe = null;
function seen(x, y, now = false) {                          // how far one sees at a spot of the picture that was drawn last
  if (now) stage.renderScene();
  if (!probe) probe = { rt: new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false }), quad: new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tDepth: { value: null }, uAt: { value: new THREE.Vector2() }, uInv: { value: new THREE.Matrix4() } },
    vertexShader: 'void main(){ gl_Position=vec4(position.xy,0.0,1.0); }', fragmentShader: 'uniform sampler2D tDepth; uniform vec2 uAt; uniform mat4 uInv; void main(){ float d=texture2D(tDepth,uAt).x; vec4 p=uInv*vec4(uAt*2.0-1.0,d*2.0-1.0,1.0); gl_FragColor=vec4(p.xyz/p.w,d); }' })) };
  const u = probe.quad.material.uniforms, r = stage.renderer; u.tDepth.value = stage.sceneRT.depthTexture; u.uAt.value.set(x, 1 - y); u.uInv.value.copy(stage.camera.projectionMatrixInverse);
  r.setRenderTarget(probe.rt); probe.quad.render(r); r.setRenderTarget(null);
  const o = new Float32Array(4); r.readRenderTargetPixels(probe.rt, 0, 0, 1, 1, o);
  probe.last = o; return o[3] >= 0.99999 ? Infinity : Math.hypot(o[0], o[1], o[2]);
}
function where({ at = 0, spot, view: from, set }) {
  resize(...frame(540)); draw(second(at), { from, set });
  const far = seen(...spot), hit = Number.isFinite(far); stage.camera.updateMatrixWorld(true); view = null;
  const p = hit ? new V(probe.last[0], probe.last[1], probe.last[2]).applyMatrix4(stage.camera.matrixWorld) : new V(spot[0] * 2 - 1, 1 - spot[1] * 2, 0.5).unproject(stage.camera).sub(stage.camera.position).setLength(from ? Math.hypot(...from.eye.map((e, i) => e - from.target[i])) : scaleOfFilm()).add(stage.camera.position);
  return { at: p.toArray(), hit };
}
function pick({ at = 0, spot }) {
  resize(...frame(540)); draw(second(at)); stage.camera.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(); ray.layers.enableAll(); ray.setFromCamera(new THREE.Vector2(spot[0] * 2 - 1, 1 - spot[1] * 2), stage.camera);
  const all = []; stage.scene.traverseVisible((o) => { if (o.isMesh && o.geometry?.attributes?.position && !o.userData.byHand && !(o instanceof Sprites) && !(o instanceof Puffs)) all.push(o); });
  const hits = []; for (const o of all) { try { ray.intersectObject(o, false, hits); } catch { /* a mesh that only its shader understands */ } }
  const hit = hits.sort((a, b) => a.distance - b.distance).find((h) => { const m = [].concat(h.object.material)[0]; return m && m.visible !== false && m.colorWrite !== false && m.blending !== THREE.AdditiveBlending && !(m.transparent && (m.opacity < 0.2 || !m.depthWrite && m.isShaderMaterial)); }), shot = film.shotAt(second(at)).name;
  if (!hit) return { thing: null, surface: null, shot };
  const names = []; for (let o = hit.object; o && o !== stage.scene; o = o.parent) { const n = o.name || Object.entries(film.sets).find(([, v]) => v === o)?.[0]; if (n) names.push(n); }
  const m = [].concat(hit.object.material)[0], says = [m.name, m.color && `colour #${m.color.getHexString()}`, m.metalness > 0.5 && 'metal', m.roughness !== undefined && `roughness ${(+m.roughness).toFixed(2)}`, m.transmission > 0.1 && 'glass'].filter(Boolean);
  return { thing: names[0] || shot, surface: says.join(', ') || null, inside: names.slice(1), shot, at: hit.point.toArray() };
}

// ---------------------------------------------------------------- frames for the cut
const pause = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
const rest = (ms) => new Promise((r) => setTimeout(r, ms));
async function codec(width, height, bitrate, framerate) {
  for (const name of ['avc1.640033', 'avc1.640034', 'avc1.64003c', 'avc1.4d0033']) for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) {
    const c = { codec: name, width, height, bitrate, framerate, hardwareAcceleration, latencyMode: 'quality', avc: { format: 'avc' } };
    if ((await VideoEncoder.isConfigSupported(c).catch(() => null))?.supported) return c;
  }
  throw new Error('This Chrome cannot write H.264.');
}
async function render({ from, to, size: want, samples, mbps, set, tell, limit, sink }) {
  resize(...want); dress(null); view = null; film.minSamples = samples;
  if (!film.frozen) { tell({ event: 'stage', name: 'Setting up' }); await pause(); film.frozen = true; try { freezeFilm(film); } catch (e) { console.warn('not batched', e); } }
  dress(set);
  const fps = film.fps, [w, h] = want, config = await codec(w, h, mbps * 1e6, fps);
  let wrong = null, sending = Promise.resolve(), waiting = 0;
  // the file goes to the disk while it grows, so a long film needs no memory
  const target = new StreamTarget({ chunked: true, chunkSize: 4 << 20, onData: (data, position) => { const d = data.slice(); waiting++; sending = sending.then(async () => { const r = await fetch(`${sink}?at=${position}`, { method: 'POST', body: d }); waiting--; if (!r.ok) throw new Error('The movie could not be written.'); }).catch((e) => { wrong ||= e; }); } });
  const muxer = new Muxer({ target, video: { codec: 'avc', width: w, height: h, frameRate: fps }, fastStart: false });
  const encoder = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { wrong ||= e; } });
  encoder.configure(config);
  const canvas = stage.renderer.domElement, began = performance.now(); let share = await limit(), asked = began, shown = 0;
  tell({ event: 'stage', name: 'Picture', total: to - from });
  for (let f = from; f < to; f++) {
    const t0 = performance.now();
    await film.renderAtAsync(f / fps);
    const v = new VideoFrame(canvas, { timestamp: Math.round((f - from) * 1e6 / fps), duration: Math.round(1e6 / fps) });
    encoder.encode(v, { keyFrame: (f - from) % 6 === 0 }); v.close();
    while (encoder.encodeQueueSize > 3 && !wrong) await new Promise((r) => { encoder.addEventListener('dequeue', r, { once: true }); setTimeout(r, 200); });
    while (waiting > 8 && !wrong) await rest(5);
    if (errors.length) wrong ||= new Error(errors.splice(0)[0]);
    if (wrong) throw wrong;
    const now = performance.now(), n = f - from + 1;
    if (now - asked > 700) { asked = now; share = await limit(); }
    if (share < 100) await rest(Math.min(4000, (now - t0) * (100 / share - 1))); else await pause();
    if (now - shown > 900 || n === to - from) {
      shown = now;
      const small = await createImageBitmap(canvas, { resizeWidth: 480, resizeHeight: Math.round(480 * h / w) }), c = new OffscreenCanvas(small.width, small.height); c.getContext('2d').drawImage(small, 0, 0); small.close();
      await fetch(`${sink}.jpg`, { method: 'POST', body: await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 }) }); tell({ event: 'picture' });
    }
    tell({ event: 'progress', done: n, left: (performance.now() - began) / n * (to - from - n) / 1000 });
  }
  await encoder.flush(); encoder.close(); muxer.finalize(); await sending; if (wrong) throw wrong;
  return { frames: to - from, fps, width: w, height: h, ms: (performance.now() - began) / (to - from) };
}
// How many triangles stand on the set, those of other shots too
function count() {
  let n = 0;
  stage.scene.traverse((m) => {
    const g = m.geometry;
    if (!g || !(m.isMesh || m.isBatchedMesh)) return;
    const corners = g.index ? g.index.count : g.attributes.position?.count || 0;
    n += Math.floor(Math.min(corners, g.drawRange.count) / 3) * (m.isInstancedMesh ? m.count : Number.isFinite(g.instanceCount) ? g.instanceCount : 1);
  });
  return n;
}

window.GAB = { open, about, count, look, camera, where, pick, render, get film() { return film; } };
window.GAB_READY = true;
