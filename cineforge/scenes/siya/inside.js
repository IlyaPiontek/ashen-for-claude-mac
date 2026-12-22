// SIYAYA DIGITAL — the inside of the website: the bright world Siya flies through after the laptop screen pulls him in.
// Film time 66.08 (bar 33) -> 84.96: a tunnel of streaming light in the ring logo's colours (66.1-70.1), a burst into an airy
// pearl-white world among giant app tiles (70.1-74.1), past glass dashboards of the four web platforms (74.1-78.1), then the
// dots of the Siyaya ring gather into a ring round a soft round platform where he lands (78.1-82.1), pull back for the title.
//
// Everything is a pure function of film time t (and the camera position, only to fade sprites that come close to the lens).
// Flight direction is -z (like the room: Siya looks down -z), right = +x. The ring's front faces +z, the side he arrives from.
import * as THREE from 'three';
import { Sprites } from '../../engine/fx.js';
import { rng, clamp, smoothstep as sm, TAU } from '../../engine/math.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BT } from './beats.js';
import { APPS, PLATFORMS } from './iconart.js';
import { toy } from './toy.js';

export const INSIDE_T0 = BT(132);   // 66.08  the tunnel shot starts, u = 0
export const INSIDE_T1 = BT(164);   // 82.09  the title shot starts, u = 1
const DUR = INSIDE_T1 - INSIDE_T0;
const T_RING = BT(156);             // 78.09  the ring shot: the dots start to gather
const U_LAND = 0.97;                // film time 81.6: he stands on the platform from here on
// the exit of the tunnel (v21 round 1 fix, FAILURE_MODES 236): a pinhole of light until T_OPEN0, then the mouth rushes open and the
// frame floods white by T_FLOOD (the burst into the pastel world on the drum hit)
const T_OPEN0 = 69.0, T_OPEN1 = 69.85, T_FLOOD_OUT0 = 69.95, T_FLOOD_OUT1 = 70.3;
const PASTEL = 0.22;                // the tunnel's ring colours are pulled this far towards their grey (about -25 % saturation after the gain)
const openK = (t) => clamp((t - T_OPEN0) / (T_OPEN1 - T_OPEN0));
const irisOf = (t) => 0.07 + 0.93 * Math.pow(openK(t), 2.2);   // the funnel's end radius as a fraction of the tunnel radius

// the mark's 16 dot colours (iconart.drawRingLogo), clockwise from the top
const RING16 = ['#2f6bff', '#4b5bff', '#6a4cff', '#8d3dff', '#b23be0', '#d43bb4', '#f03c86', '#ff4560', '#ff5a3c', '#ff7a2e', '#ff9a26', '#ffbe1f', '#d8cf2a', '#8fd14b', '#33c08a', '#1fa3c9'];
const RC = RING16.map((h) => new THREE.Color(h));
const ringRGB = (f, k = 1, o = [0, 0, 0]) => { const x = (((f % 1) + 1) % 1) * 16; const i = Math.floor(x), a = RC[i % 16], b = RC[(i + 1) % 16], m = x - i;
  o[0] = (a.r + (b.r - a.r) * m) * k; o[1] = (a.g + (b.g - a.g) * m) * k; o[2] = (a.b + (b.b - a.b) * m) * k; return o; };
const col = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);
const pastel = (o, k = PASTEL) => { const l = o[0] * 0.299 + o[1] * 0.587 + o[2] * 0.114; o[0] += (l - o[0]) * k; o[1] += (l - o[1]) * k; o[2] += (l - o[2]) * k; return o; };
const easeOutCubic = (x) => 1 - Math.pow(1 - clamp(x), 3);
const easeInOut = (x) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };

// ---------------------------------------------------------------------------------------------------------- the flight line
// waypoints [x, y, forward distance]; the world runs along -z. Landing = index LAND, one more point after it only to give the
// curve a flat tangent there.
const WP_RAW = [[0, 14.5, 0], [0, 14.55, 6], [-0.9, 14.9, 11], [1.1, 14.2, 18.5], [0.5, 13.7, 28],
  [-1.3, 12.9, 36.5], [-3.0, 11.3, 44], [-0.6, 9.8, 52], [2.6, 9.9, 59.5], [3.5, 8.9, 67],
  [1.0, 7.7, 74], [-2.6, 6.7, 81.5], [-2.0, 5.5, 89], [0.8, 4.6, 96],
  [0.2, 3.2, 101.5], [0, 1.6, 106], [0, 0.78, 109.4], [0, 0.43, 111.6], [0, 0.4, 113], [0, 0.4, 116]];
const WP_K = 0.76; // forward distances are scaled: the whole flight is ~95 m
const WP = WP_RAW.map(([x, y, f]) => [x, y, f * WP_K]);
const LAND = 18;
const SIYA_CENTER_H = 0.40; // height of his body centre above the platform top when he stands

// speed profile over u: a little faster in the tunnel, even through tiles and panels, easing to a stop on the platform
const speedW = (u) => (u >= U_LAND ? 0 : (1 + 0.15 * (1 - sm(0.2, 0.32, u))) * (1 - sm(0.86, U_LAND, u)));

function makePath() {
  const pts = WP.map(([x, y, f]) => new THREE.Vector3(x, y, -f));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal'); curve.arcLengthDivisions = 6000;
  const DIV = 9000; const sp = curve.getSpacedPoints(DIV); const total = curve.getLength();
  let best = 0, bd = 1e18; sp.forEach((p, i) => { const d = p.distanceToSquared(pts[LAND]); if (d < bd) { bd = d; best = i; } });
  const n = best + 1, ds = total / DIV, Lc = best * ds;
  const P = new Float64Array(n * 3); for (let i = 0; i < n; i++) { P[i * 3] = sp[i].x; P[i * 3 + 1] = sp[i].y; P[i * 3 + 2] = sp[i].z; }
  // tangents (central difference over ~0.8 m)
  const Lc0 = best * ds; const k = Math.max(1, Math.round(0.4 / ds)); const T = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - k), b = Math.min(n - 1, i + k); let x = P[b * 3] - P[a * 3], y = P[b * 3 + 1] - P[a * 3 + 1], z = P[b * 3 + 2] - P[a * 3 + 2]; const fl = 1 - sm(Lc0 - 4, Lc0, i * ds); y *= fl; const l = Math.hypot(x, y, z); T[i * 3] = x / l; T[i * 3 + 1] = y / l; T[i * 3 + 2] = z / l; }
  // horizontal curvature, smoothed over +-3 m -> bank angle (positive = left turn = lean left)
  const kap = new Float64Array(n); const kk = Math.max(1, Math.round(1.5 / ds));
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - kk), b = Math.min(n - 1, i + kk); const cy = T[a * 3 + 2] * T[b * 3] - T[a * 3] * T[b * 3 + 2]; kap[i] = cy / Math.max(1e-6, (b - a) * ds); }
  const bank = new Float64Array(n); const bw = Math.max(1, Math.round(3 / ds));
  { let acc = 0; const cum = new Float64Array(n + 1); for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + kap[i];
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - bw), b = Math.min(n, i + bw + 1); acc = (cum[b] - cum[a]) / (b - a); bank[i] = clamp(acc * 3.5, -0.3, 0.3) * (1 - sm(0.8 * Lc, Lc, i * ds)); } }
  // time -> distance
  const M = 4000; const cum = new Float64Array(M + 1); for (let i = 1; i <= M; i++) cum[i] = cum[i - 1] + 0.5 * (speedW((i - 1) / M) + speedW(i / M)) / M;
  const I = cum[M]; const dsdu0 = Lc * speedW(0) / I;
  const sOf = (u) => { if (u <= 0) return dsdu0 * u; if (u >= 1) return Lc; const x = u * M, i = Math.floor(x); return Lc * (cum[i] + (cum[i + 1] - cum[i]) * (x - i)) / I; };
  const uOfS = (s) => { if (s <= 0) return s / dsdu0; if (s >= Lc * cum[M] / I) return 1; let lo = 0, hi = M; const target = s / Lc * I; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] < target) lo = m; else hi = m; } return (lo + (target - cum[lo]) / (cum[hi] - cum[lo])) / M; };
  const T0v = new THREE.Vector3(T[0], T[1], T[2]), T1v = new THREE.Vector3(T[(n - 1) * 3], T[(n - 1) * 3 + 1], T[(n - 1) * 3 + 2]);
  const posS = (s, o = new THREE.Vector3()) => { if (s <= 0) return o.set(P[0] + T0v.x * s, P[1] + T0v.y * s, P[2] + T0v.z * s);
    if (s >= Lc) return o.set(P[(n - 1) * 3] + T1v.x * (s - Lc), P[(n - 1) * 3 + 1] + T1v.y * (s - Lc), P[(n - 1) * 3 + 2] + T1v.z * (s - Lc));
    const x = s / ds, i = Math.min(n - 2, Math.floor(x)), m = x - i; return o.set(P[i * 3] + (P[i * 3 + 3] - P[i * 3]) * m, P[i * 3 + 1] + (P[i * 3 + 4] - P[i * 3 + 1]) * m, P[i * 3 + 2] + (P[i * 3 + 5] - P[i * 3 + 2]) * m); };
  const frameS = (s) => { const t = new THREE.Vector3(); let b = 0;
    if (s <= 0) { t.copy(T0v); b = bank[0]; } else if (s >= Lc) { t.copy(T1v); b = bank[n - 1]; } else { const x = s / ds, i = Math.min(n - 2, Math.floor(x)), m = x - i;
      t.set(T[i * 3] + (T[i * 3 + 3] - T[i * 3]) * m, T[i * 3 + 1] + (T[i * 3 + 4] - T[i * 3 + 1]) * m, T[i * 3 + 2] + (T[i * 3 + 5] - T[i * 3 + 2]) * m).normalize(); b = bank[i] + (bank[i + 1] - bank[i]) * m; }
    const up0 = new THREE.Vector3(0, 1, 0).addScaledVector(t, -t.y).normalize(); const right0 = new THREE.Vector3().crossVectors(t, up0);
    const up = up0.clone().multiplyScalar(Math.cos(b)).addScaledVector(right0, -Math.sin(b)).normalize(); const side = new THREE.Vector3().crossVectors(t, up).normalize();
    return { tangent: t, up, side }; };
  return { length: Lc, sOf, uOfS, posS, frameS, pos: (u, o) => posS(sOf(u), o), frame: (u) => frameS(sOf(u)), speed: (u) => Lc * speedW(clamp(u, 0, 1)) / I / DUR };
}

// ---------------------------------------------------------------------------------------------------------- placeholders
const appCol = (id) => (APPS.find((a) => a.id === id) || PLATFORMS.find((a) => a.id === id) || { color: '#8899aa' }).color;
function placeholderTile(id, { size = 2 } = {}) {
  const g = new THREE.Group(); const c = new THREE.Color(appCol(id));
  const body = new THREE.Mesh(new RoundedBoxGeometry(size, size, size * 0.12, 6, size * 0.2), toy.plastic(c, { rough: 0.3, coat: 1 })); body.castShadow = body.receiveShadow = true; g.add(body);
  const face = new THREE.Mesh(new RoundedBoxGeometry(size * 0.62, size * 0.62, size * 0.03, 5, size * 0.1), toy.plastic(c.clone().lerp(new THREE.Color(1, 1, 1), 0.6), { rough: 0.25, coat: 1 })); face.position.z = size * 0.07; g.add(face); return g;
}
function placeholderPanel(id, { width = 3 } = {}) {
  const g = new THREE.Group(); const h = width / 1.5; const c = new THREE.Color(appCol(id));
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.12, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.7 });
  const body = new THREE.Mesh(new RoundedBoxGeometry(width, h, 0.06, 5, 0.12), glass); body.castShadow = body.receiveShadow = true; g.add(body);
  const bar = new THREE.Mesh(new RoundedBoxGeometry(width * 0.9, h * 0.12, 0.04, 4, 0.04), toy.plastic(c, { rough: 0.3 })); bar.position.set(0, h * 0.36, 0.05); g.add(bar);
  for (let i = 0; i < 3; i++) { const card = new THREE.Mesh(new RoundedBoxGeometry(width * 0.27, h * 0.5, 0.04, 4, 0.05), toy.plastic(c.clone().lerp(new THREE.Color(1, 1, 1), 0.7), { rough: 0.3 })); card.position.set((i - 1) * width * 0.3, -h * 0.1, 0.05); g.add(card); }
  return g;
}
function placeholderRing({ radius = 2.2, dot = 0.45 } = {}) {
  const g = new THREE.Group(); const dots = [];
  for (let i = 0; i < 16; i++) { const a = -Math.PI / 2 + (i / 16) * TAU; const dark = i === 10;
    const m = new THREE.Mesh(dark ? new RoundedBoxGeometry(dot, dot, dot, 4, dot * 0.25) : new THREE.SphereGeometry(dot / 2, 40, 24), dark ? toy.rubber(0x1d1d1f) : toy.plastic(RC[i].clone(), { rough: 0.3, coat: 1 }));
    m.position.set(Math.cos(a) * radius, -Math.sin(a) * radius, 0); m.castShadow = true; g.add(m); dots.push(m); }
  // ring local frame: x right, y up, the top dot first and clockwise: angle measured from the top
  dots.forEach((m, i) => { const a = (i / 16) * TAU; m.position.set(Math.sin(a) * radius, Math.cos(a) * radius, 0); });
  g.userData.dots = dots; return g;
}

// ---------------------------------------------------------------------------------------------------------- shaders
const GLSL_RING = /* glsl */`
uniform vec3 uCols[16];
vec3 ringCol(float f){ f = fract(f) * 16.0; int i = int(floor(f)); float m = f - float(i); return mix(uCols[i & 15], uCols[(i + 1) & 15], m); }
`;
const mkCols = () => RC.map((c) => c.clone());

// the sky dome: camera-centred, drawn behind everything. pearl white on top, peach horizon glow, lavender-blue below, and
// six huge soft glows in the ring colours drifting round it
function buildSky() {
  const blobs = [
    { c: '#3a6bff', d: [-0.34, 0.5, -0.8], s: 0.42, k: 0.6, w: 0.010 }, { c: '#8d3dff', d: [0.38, 0.62, -0.7], s: 0.46, k: 0.55, w: -0.008 },
    { c: '#f03c86', d: [0.62, -0.02, -0.78], s: 0.4, k: 0.5, w: 0.007 }, { c: '#ff8a2a', d: [-0.62, 0.0, -0.78], s: 0.4, k: 0.5, w: -0.009 },
    { c: '#1fa3c9', d: [0.1, -0.5, -0.86], s: 0.5, k: 0.5, w: 0.006 }, { c: '#ffbe1f', d: [-0.1, 0.85, 0.52], s: 0.5, k: 0.4, w: 0.011 }];
  const U = { uTime: { value: 0 }, uTop: { value: col(0xf2f0ff, 9.0) }, uMid: { value: col(0xd0d6ff, 5.2) }, uHor: { value: col(0xffc4b4, 5.8) }, uLow: { value: col(0x8296ff, 2.7) }, uNad: { value: col(0x6a7cf2, 2.0) },
    uBlobDir: { value: blobs.map((b) => new THREE.Vector3(...b.d).normalize()) }, uBlobCol: { value: blobs.map((b) => col(b.c, 2.4)) }, uBlobPar: { value: blobs.map((b) => new THREE.Vector2(b.s, b.k)) } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uTop, uMid, uHor, uLow, uNad; uniform vec3 uBlobDir[6]; uniform vec3 uBlobCol[6]; uniform vec2 uBlobPar[6]; varying vec3 vDir;
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        vec3 d = normalize(vDir); float y = d.y;
        vec3 c = mix(uHor, uMid, smoothstep(0.0, 0.3, y)); c = mix(c, uTop, smoothstep(0.2, 0.9, y));
        vec3 lo = mix(uHor, uLow, smoothstep(0.0, -0.5, y)); lo = mix(lo, uNad, smoothstep(-0.4, -0.95, y)); c = y < 0.0 ? lo : c;
        float ahead = max(dot(d, normalize(vec3(0.0, 0.02, -1.0))), 0.0);
        c += vec3(1.0, 0.82, 0.72) * (pow(ahead, 5.0) * 0.55 + pow(ahead, 40.0) * 0.5) * exp(-abs(y) * 2.5);
        for (int i = 0; i < 6; i++) { float a = acos(clamp(dot(d, uBlobDir[i]), -1.0, 1.0)); float g = exp(-a * a / (uBlobPar[i].x * uBlobPar[i].x)); c = mix(c, uBlobCol[i], clamp(g * uBlobPar[i].y, 0.0, 0.85)); }
        c += (h2(gl_FragCoord.xy) - 0.5) * 0.012;
        gl_FragColor = vec4(c, 1.0);
      }` });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 40, 20), mat); dome.frustumCulled = false; dome.renderOrder = -10; dome.userData.noBatch = true; dome.name = 'insideSky';
  dome.userData.blobs = blobs; return dome;
}

// the page's layout grid: a faint perspective field of dots far below, in the ring colours, fading into the haze
function buildGrid(floorY) {
  const U = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uCols: { value: mkCols() } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: GLSL_RING + /* glsl */`
      uniform float uTime; uniform vec3 uCam; varying vec3 vW;
      float dotLayer(vec2 p, float r){ vec2 g = fract(p) - 0.5; float d = length(g); float aa = max(fwidth(d) * 1.2, 1e-4); return 1.0 - smoothstep(r - aa, r + aa, d); }
      void main(){
        float dist = length(vW - uCam); vec2 p = vW.xz / 4.0;
        float a = dotLayer(p, 0.06);
        float major = dotLayer(p / 4.0 + 0.0, 0.05);
        float hue = vW.x * 0.0035 + vW.z * 0.0021 + uTime * 0.012; vec3 c = mix(vec3(7.0, 7.0, 7.6), ringCol(hue) * 7.0, 0.3);
        float wave = 0.7 + 0.3 * sin(length(vW.xz) * 0.06 - uTime * 0.9);
        float fade = exp(-dist / 130.0) * smoothstep(3.0, 16.0, dist);
        float al = clamp(a * 0.6 + major * 0.3, 0.0, 1.0) * fade * wave;
        if (al < 0.004) discard;
        gl_FragColor = vec4(c, al);
      }` });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), mat); m.frustumCulled = false; m.renderOrder = -6; m.userData.noBatch = true; m.name = 'insideGrid'; m.position.y = floorY; return m;
}

// the tunnel wall: a faint swirling tube in the ring colours, dark blue-violet at the entrance, brightening to a white opening
function buildTunnelWall(path, s0, s1, Lexit) {
  const step = 0.75, radial = 44, R = 1.62; const nS = Math.ceil((s1 - s0) / step) + 1;
  const pos = new Float32Array(nS * (radial + 1) * 3), cen = new Float32Array(nS * (radial + 1) * 3), aS = new Float32Array(nS * (radial + 1)), aA = new Float32Array(nS * (radial + 1)); const idx = [];
  for (let i = 0; i < nS; i++) { const s = s0 + i * step; const P = path.posS(s), F = path.frameS(s);
    for (let j = 0; j <= radial; j++) { const a = (j / radial) * TAU; const k = i * (radial + 1) + j; const ca = Math.cos(a) * R, sa = Math.sin(a) * R;
      pos[k * 3] = P.x + F.side.x * ca + F.up.x * sa; pos[k * 3 + 1] = P.y + F.side.y * ca + F.up.y * sa; pos[k * 3 + 2] = P.z + F.side.z * ca + F.up.z * sa; cen[k * 3] = P.x; cen[k * 3 + 1] = P.y; cen[k * 3 + 2] = P.z; aS[k] = s; aA[k] = a;
      if (i < nS - 1 && j < radial) { const q = k + radial + 1; idx.push(k, q, k + 1, k + 1, q, q + 1); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aC', new THREE.BufferAttribute(cen, 3)); g.setAttribute('aS', new THREE.BufferAttribute(aS, 1)); g.setAttribute('aA', new THREE.BufferAttribute(aA, 1)); g.setIndex(idx);
  const U = { uTime: { value: 0 }, uLexit: { value: Lexit }, uCols: { value: mkCols() }, uCam: { value: new THREE.Vector3() }, uOpen: { value: 0 }, uIris: { value: 0.07 } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    vertexShader: `attribute vec3 aC; attribute float aS; attribute float aA; uniform float uLexit; uniform float uIris; varying float vS; varying float vA; varying vec3 vW;
      void main(){ vS = aS; vA = aA; float pin = smoothstep(uLexit - 7.0, uLexit + 0.5, aS); vec3 p = aC + (position - aC) * mix(1.0, uIris, pin); /* the funnel: the mouth pinches to a point of light until it rushes open */
        vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: GLSL_RING + /* glsl */`
      uniform float uTime, uLexit, uOpen; varying float vS; varying float vA; varying vec3 vW;
      void main(){
        float exC = smoothstep(uLexit - 6.0, uLexit + 0.3, vS);
        float ex = smoothstep(uLexit - 3.4, uLexit + 0.3, vS) * smoothstep(0.5, 1.0, uOpen);
        float hue = vA / 6.2831853 + vS * 0.012 - uTime * 0.05;
        vec3 c = ringCol(hue); c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, ${(1 - PASTEL).toFixed(2)}); /* pastel: about -25 % saturation, still luminous */
        float bands = 0.5 + 0.5 * sin(vA * 11.0 + vS * 0.35 - uTime * 1.1);
        float pulse = exp(-pow(fract((vS - uTime * 9.0) / 5.5) - 0.5, 2.0) * 60.0);
        vec3 body = c * (0.24 + 0.30 * bands + 0.32 * pulse);
        body = mix(body, c * 1.6, exC * 0.65 * (1.0 - uOpen)); /* the funnel brightens in colour towards the pinhole, not to white */
        vec3 white = vec3(8.0, 7.6, 8.4);
        vec3 o = mix(body, mix(c * 1.1, white, 0.8), ex);
        float al = 1.0;
        al *= smoothstep(-15.0, -10.0, vS) * (1.0 - smoothstep(uLexit + 0.4, uLexit + 2.2, vS));
        gl_FragColor = vec4(o, al);
      }` });
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = -3; m.userData.noBatch = true; m.name = 'insideTunnel'; return m;
}

// the platform's belt of light: a ring-colour gradient running round its rim
function buildBelt(r, h) {
  const U = { uTime: { value: 0 }, uCols: { value: mkCols() } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, transparent: false, side: THREE.DoubleSide, fog: false,
    vertexShader: `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: GLSL_RING + `uniform float uTime; varying vec3 vP; void main(){ float a = atan(vP.x, vP.z) / 6.2831853; gl_FragColor = vec4(ringCol(a - uTime * 0.12) * 1.5 + 0.35, 1.0); }` });
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 96, 1, true), mat); m.userData.noBatch = true; m.userData.objectSpace = true; return m;
}

// a bright pearl environment for the glossy things to reflect: gradient + soft boxes + a few coloured glows
function envScene() {
  const s = new THREE.Scene();
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vD; void main(){ vec3 d = normalize(vD); float y = d.y;
      vec3 c = mix(vec3(1.9, 1.62, 1.55), vec3(1.7, 1.68, 1.95), smoothstep(0.0, 0.5, y)); c = mix(c, vec3(2.3, 2.3, 2.4), smoothstep(0.4, 1.0, y));
      vec3 lo = mix(vec3(1.5, 1.55, 2.0), vec3(0.95, 1.0, 1.55), smoothstep(0.0, -0.8, y)); c = y < 0.0 ? lo : c;
      c += vec3(3.6, 3.4, 3.2) * smoothstep(0.85, 0.96, dot(d, normalize(vec3(0.4, 0.8, 0.5))));
      c += vec3(2.2, 2.0, 1.9) * smoothstep(0.88, 0.97, dot(d, normalize(vec3(-0.7, 0.35, 0.5))));
      c += vec3(1.5, 1.7, 2.4) * smoothstep(0.9, 0.97, dot(d, normalize(vec3(0.0, 0.2, -1.0))));
      c = mix(c, vec3(0.25, 0.4, 1.4), 0.55 * smoothstep(0.82, 0.95, dot(d, normalize(vec3(-0.8, 0.3, -0.5)))));
      c = mix(c, vec3(1.5, 0.35, 0.9), 0.5 * smoothstep(0.82, 0.95, dot(d, normalize(vec3(0.8, 0.1, 0.4)))));
      c = mix(c, vec3(1.9, 0.9, 0.3), 0.45 * smoothstep(0.84, 0.95, dot(d, normalize(vec3(0.3, -0.2, 0.9)))));
      gl_FragColor = vec4(c * 0.45, 1.0); }` });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), m)); return s;
}

// ---------------------------------------------------------------------------------------------------------- the world
export function buildInside({ makeTile, makePanel, makeRing, gather = {} } = {}) {
  const mkTile = makeTile || placeholderTile, mkPanel = makePanel || placeholderPanel, mkRing = makeRing || placeholderRing;
  const group = new THREE.Group(); group.name = 'inside';
  const path = makePath(); const Lc = path.length;
  const R = rng(2131);
  const FLOOR_Y = -9;

  // where the ring and the platform are: the path ends standing on the platform, the ring is round him
  const landPos = path.pos(1); const landFrame = path.frame(1);
  const platTop = landPos.clone().add(new THREE.Vector3(0, -SIYA_CENTER_H, 0));
  const ringCenter = platTop.clone().add(new THREE.Vector3(0, 0.55, 0));
  const landing = { pos: landPos.clone(), normal: new THREE.Vector3(0, 1, 0), facing: landFrame.tangent.clone().setY(0).normalize(), floor: platTop.clone() };

  // the tunnel: from 14 m before the start to just past the exit (the end of the first quarter of the film time)
  const Lexit = path.sOf(0.25); const TUN_S0 = -14, TUN_S1 = Lexit + 6;

  // ---- sky, grid, tunnel wall
  const sky = buildSky(); group.add(sky);
  const grid = buildGrid(FLOOR_Y); group.add(grid);
  const wall = buildTunnelWall(path, TUN_S0, TUN_S1, Lexit); group.add(wall);

  // ---- sprite systems (additive light, normal-blend haze)
  const add = new Sprites(2600, { blending: THREE.AdditiveBlending, falloff: 1.6 }); add.userData.noBatch = true; add.renderOrder = 12; group.add(add);
  const streaksN = new Sprites(900, { blending: THREE.NormalBlending, falloff: 1.4 }); streaksN.userData.noBatch = true; streaksN.renderOrder = 9; group.add(streaksN);
  const haze = new Sprites(500, { blending: THREE.NormalBlending, falloff: 1.5 }); haze.userData.noBatch = true; haze.renderOrder = -2; group.add(haze);

  // ---- tunnel particles
  const NS = 360; const streaks = Array.from({ length: NS }, (_, i) => { const r = rng(900 + i); return { s0: r.range(0, 1), a: r.range(0, TAU), rad: r.range(0.58, 1.38), len: r.range(0.9, 3.6), flow: r.range(1.2, 3.8), c: r(), w: r.range(0.012, 0.03), br: r.range(0.9, 1.6) }; });
  const TSPAN = TUN_S1 + 8 - TUN_S0; const RING_N = 22, RING_R = 1.46;

  // ---- tiles
  // id, u (path time), radius round the flight line, angle (0 = straight up, clockwise towards his right), ahead, size
  const POL = (rho, deg) => [rho * Math.sin(deg * Math.PI / 180), rho * Math.cos(deg * Math.PI / 180)];
  const UB = (b) => (BT(b) - INSIDE_T0) / (INSIDE_T1 - INSIDE_T0); /* path u at which he is abreast of a thing passing on beat b (the tiles whoosh past on the beat) */
  const TILE_TABLE = [['steelx', UB(141), ...POL(4.4, 10), 0, 2.6], ['clockx', UB(142), ...POL(4.2, 190), 0, 2.2], ['ediscere', UB(143), ...POL(2.8, 80), 0, 2.2], ['periwise', UB(144), ...POL(4.8, 345), 0, 2.4],
    ['roadsafari', UB(145), ...POL(4.6, 165), 0, 2.6], ['thenagain', UB(146), ...POL(2.8, 270), 0, 2.2], ['snowglobe', UB(147), ...POL(4.4, 20), 0, 2.0]];
  const tiles = TILE_TABLE.map(([id, u, side, up, ahead, size], i) => {
    const F = path.frame(u); const P = path.pos(u); const base = P.clone().addScaledVector(F.side, side).addScaledVector(new THREE.Vector3(0, 1, 0), up).addScaledVector(F.tangent, ahead);
    const holder = new THREE.Group(); holder.name = 'tile_' + id; const obj = mkTile(id, { size }); holder.add(obj); group.add(holder);
    obj.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = true; } }); if (obj.userData && obj.userData.setGlow) obj.userData.setGlow(1.0);
    const look = path.pos(Math.max(0, u - 0.05)); const q = new THREE.Quaternion(); const tmp = new THREE.Object3D(); tmp.position.copy(base); tmp.lookAt(look); q.copy(tmp.quaternion);
    const r = rng(40 + i); return { id, base, holder, q, size, back: look.clone().sub(base).normalize().negate(), ph: [r.range(0, TAU), r.range(0, TAU), r.range(0, TAU), r.range(0, TAU)], bob: r.range(0.09, 0.16), sw: r.range(0.35, 0.55), halo: new THREE.Color(appCol(id)).lerp(new THREE.Color(1, 1, 1), 0.3), u };
  });

  // ---- panels
  const PANEL_TABLE = [['immobilienbutler', UB(149), ...POL(3.4, 342), 0], ['certx', UB(151), ...POL(3.4, 162), 0], ['steelxweb', UB(153), ...POL(3.5, 18), 0], ['workspace', UB(155), ...POL(3.4, 198), 0]];
  const PANEL_W = 3.0; const PANEL_HALO = { immobilienbutler: '#6a6aff', certx: '#12b39c', steelxweb: '#2f8fe8', workspace: '#a05cff' };
  const panels = PANEL_TABLE.map(([id, u, side, up, ahead], i) => {
    const F = path.frame(u); const P = path.pos(u); const base = P.clone().addScaledVector(F.side, side).addScaledVector(new THREE.Vector3(0, 1, 0), up).addScaledVector(F.tangent, ahead);
    const holder = new THREE.Group(); holder.name = 'panel_' + id; const obj = mkPanel(id, { width: PANEL_W }); holder.add(obj); group.add(holder);
    obj.traverse((m) => { if (m.isMesh) { m.receiveShadow = true; } }); if (obj.userData && obj.userData.setGlow) obj.userData.setGlow(1.35);
    const look = path.pos(Math.max(0, u - 0.045)); const tmp = new THREE.Object3D(); tmp.position.copy(base); tmp.lookAt(look);
    const r = rng(70 + i); return { id, base, holder, back: look.clone().sub(base).normalize().negate(), q: tmp.quaternion.clone(), ph: [r.range(0, TAU), r.range(0, TAU), r.range(0, TAU)], halo: new THREE.Color(PANEL_HALO[id] || appCol(id)), u };
  });

  // ---- ring + platform at the end of the path
  const ring = mkRing({ radius: 2.2, dot: 0.45 }); ring.position.copy(ringCenter); ring.name = 'siyayaRing'; group.add(ring);
  ring.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = false; } });
  ring.updateMatrixWorld(true); const ringInv = new THREE.Matrix4().copy(ring.matrixWorld).invert();
  const dotsM = ring.userData.dots || [];
  const GSTEP = gather.step ?? 0.125, GFLIGHT = gather.flight ?? 0.8, GT0 = gather.t0 ?? T_RING;
  const dots = dotsM.map((m, i) => {
    const rel = new THREE.Matrix4().copy(m.parent.matrixWorld).premultiply(ringInv); const relInv = new THREE.Matrix4().copy(rel).invert();
    const home = m.position.clone().applyMatrix4(rel); const arrive = GT0 + GSTEP * (i + 1);
    return { m, rel, relInv, home, homeQ: m.quaternion.clone(), homeS: m.scale.clone(), arrive, start: new THREE.Vector3(), ctrl: new THREE.Vector3(), axis: new THREE.Vector3(), color: RC[i % 16] };
  });
  // scattered starts (ring-local coordinates, +z towards where he comes from): keep every dot's whole flight 1.1 m away from him
  const sP = new THREE.Vector3(); const dotPoint = (d, t, o) => { const f = clamp((t - (d.arrive - GFLIGHT)) / GFLIGHT); const e = easeOutCubic(f); const a = 1 - e;
    return o.set(a * a * d.start.x + 2 * a * e * d.ctrl.x + e * e * d.home.x, a * a * d.start.y + 2 * a * e * d.ctrl.y + e * e * d.home.y, a * a * d.start.z + 2 * a * e * d.ctrl.z + e * e * d.home.z); };
  dots.forEach((d, i) => { const r = rng(300 + i); let ok = false;
    for (let tries = 0; tries < 60 && !ok; tries++) { const th = r.range(0, TAU), rad = r.range(4.5, 9.0);
      d.start.set(Math.cos(th) * rad, Math.sin(th) * rad * 0.9 + r.range(-0.5, 2.5), r.range(3.5, 11)); const mid = d.start.clone().lerp(d.home, 0.5);
      d.ctrl.copy(mid).add(new THREE.Vector3(-Math.sin(th), Math.cos(th), 0).multiplyScalar(r.range(2.0, 4.0) * (i % 2 ? 1 : -1))).add(new THREE.Vector3(0, 0, r.range(0.5, 2.5)));
      ok = true; for (let k = 0; k <= 48 && ok; k++) { const t = d.arrive - GFLIGHT - 1.2 + (k / 48) * (GFLIGHT + 2.4); const sp = path.pos(clamp((t - INSIDE_T0) / DUR)); const w = dotPoint(d, t, sP).applyMatrix4(ring.matrixWorld);
        if (w.distanceTo(sp) < 1.2) ok = false; } } });

  const platform = new THREE.Group(); platform.name = 'platform'; platform.position.copy(platTop);
  { const prof = []; const P2 = (r, y) => prof.push(new THREE.Vector2(r, y)); const H = 0.26, Rr = 0.7, f = 0.1, f2 = 0.08;
    P2(0.0001, -H); P2(Rr - f, -H); for (let i = 1; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; P2(Rr - f + Math.sin(a) * f, -H + f - Math.cos(a) * f); }
    P2(Rr, -f2); for (let i = 1; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; P2(Rr - f2 + Math.cos(a) * f2, -f2 + Math.sin(a) * f2); }
    P2(0.55, 0.0); P2(0.35, 0.012); P2(0.0001, 0.018);
    const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 96), toy.plastic(0xf5f1ee, { rough: 0.3, coat: 1, coatRough: 0.06 })); body.castShadow = true; body.receiveShadow = true; platform.add(body); }
  const belt = buildBelt(0.712, 0.045); belt.position.y = -0.135; platform.add(belt); group.add(platform);

  // ---- lights
  const key = new THREE.DirectionalLight(0xfff0de, 4.4); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.012;
  Object.assign(key.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -3.5, near: 0.5, far: 40 }); key.position.set(4, 9, 7).add(landPos); key.target.position.copy(landPos); group.add(key, key.target);
  const hemi = new THREE.HemisphereLight(0xf6f2ff, 0xb9a9f0, 0.35); group.add(hemi);
  const pl = [new THREE.PointLight(0xff9f78, 14, 0, 2), new THREE.PointLight(0x8d7dff, 12, 0, 2), new THREE.PointLight(0x4fb4ff, 14, 0, 2)]; pl.forEach((l) => { l.castShadow = false; group.add(l); });
  const lights = { key, hemi, points: pl };

  // ---- ambient depth: haze puffs, sparkles, confetti, halos
  const rim = (s) => { const P = path.posS(s), F = path.frameS(s); return { P, F }; };
  const puffs = []; { const r = rng(5150);
    for (let i = 0; i < 170; i++) { const s = r.range(Lexit - 4, Lc + 16); const { P, F } = rim(s); const far = i >= 120; const a = r.range(0, TAU), d = far ? r.range(40, 85) : r.range(7.5, 26);
      const p = P.clone().addScaledVector(F.side, Math.cos(a) * d).add(new THREE.Vector3(0, Math.sin(a) * d * 0.8 + r.range(-3, 3), 0));
      const pal = [[0.55, 0.55, 1.5], [1.7, 0.75, 0.62], [0.42, 0.85, 1.9], [1.6, 0.5, 0.95], [0.7, 0.5, 1.6]][r.int(0, 4)];
      puffs.push({ p, size: far ? r.range(10, 18) : r.range(3, 8), c: pal, a: far ? r.range(0.12, 0.22) : r.range(0.08, 0.2), ph: r.range(0, TAU), dr: r.range(0.5, 1.6) }); } }
  const sparkles = []; { const r = rng(7771);
    for (let i = 0; i < 300; i++) { const s = r.range(Lexit - 4, Lc + 14); const { P, F } = rim(s); const a = r.range(0, TAU), d = r.range(3, 24);
      sparkles.push({ p: P.clone().addScaledVector(F.side, Math.cos(a) * d).add(new THREE.Vector3(0, Math.sin(a) * d * 0.8, 0)), size: r.range(0.05, 0.14), ph: r.range(0, TAU), sp: r.range(0.6, 2.0), c: r() }); } }
  const confetti = []; { const r = rng(9091);
    for (let i = 0; i < 90; i++) { const s = r.range(Lexit + 2, Lc + 10); const { P, F } = rim(s); const a = r.range(0, TAU), d = r.range(3.4, 20);
      confetti.push({ p: P.clone().addScaledVector(F.side, Math.cos(a) * d).add(new THREE.Vector3(0, Math.sin(a) * d * 0.8, 0)), size: r.range(0.05, 0.13), ph: r.range(0, TAU), c: r() }); } }

  // ---- anchors
  const anchors = { tunnelStart: path.posS(0), tunnelEnd: path.posS(Lexit), tunnelLength: Lexit, tiles: tiles.map((t) => ({ id: t.id, pos: t.base.clone(), size: t.size })), panels: panels.map((p) => ({ id: p.id, pos: p.base.clone(), width: PANEL_W })),
    ringCenter: ringCenter.clone(), platform: platTop.clone(), dotTimes: dots.map((d) => d.arrive), floorY: FLOOR_Y };

  // ------------------------------------------------------------------------------------------------------------------- update
  const camL = new THREE.Vector3(); const WUP = new THREE.Vector3(0, 1, 0); const tq = new THREE.Quaternion(), tq2 = new THREE.Quaternion(), eul = new THREE.Euler(); const tmpV = new THREE.Vector3(), tmpW = new THREE.Vector3();
  const colA = [0, 0, 0];
  const sfar = (d) => 1 - sm(70, 150, d);

  // the path distance nearest to a point (search window round a hint): tells whether the camera is still inside the tunnel
  const nearestS = (p, hint) => { let bs = hint, bd = 1e18; for (let k = -16; k <= 16; k++) { const s = hint + k; const d = path.posS(s, tmpW).distanceToSquared(p); if (d < bd) { bd = d; bs = s; } }
    for (let k = -9; k <= 9; k++) { const s = bs + k * 0.1; const d = path.posS(s, tmpW).distanceToSquared(p); if (d < bd) { bd = d; bs = s; } } return bs; };

  function update({ t, cam } = {}) {
    group.updateWorldMatrix(true, false);
    const u = clamp((t - INSIDE_T0) / DUR); const sS = path.sOf(u); const Sp = path.posS(sS); const SF = path.frameS(sS);
    if (cam) camL.copy(cam).applyMatrix4(new THREE.Matrix4().copy(group.matrixWorld).invert()); else camL.copy(Sp).addScaledVector(SF.tangent, -2.5);
    sky.position.copy(camL); sky.userData.blobs.forEach((b, i) => { const dir = sky.material.uniforms.uBlobDir.value[i]; const w = b.w * t; dir.set(b.d[0], b.d[1], b.d[2]).normalize(); dir.applyAxisAngle(WUP, w * TAU * 0.5).y += 0.06 * Math.sin(t * 0.3 + i); dir.normalize(); });
    sky.material.uniforms.uTime.value = t;
    grid.position.set(camL.x, FLOOR_Y, camL.z); grid.material.uniforms.uTime.value = t; grid.material.uniforms.uCam.value.copy(camL);
    wall.material.uniforms.uTime.value = t; wall.material.uniforms.uOpen.value = openK(t); wall.material.uniforms.uIris.value = irisOf(t); wall.visible = sS < Lexit + 14;
    const iris = irisOf(t), oK = openK(t); const funnel = (s) => 1 - (1 - iris) * sm(Lexit - 7.0, Lexit + 0.5, s); /* the same pinch for the particles, so nothing floats outside the funnel */

    // lights follow him
    key.position.set(4.5, 9, 7).add(Sp); key.target.position.copy(Sp); key.target.updateMatrixWorld();
    pl[0].position.copy(Sp).addScaledVector(SF.side, -2.6).addScaledVector(SF.up, 1.3).addScaledVector(SF.tangent, 1.8);
    pl[1].position.copy(Sp).addScaledVector(SF.side, 2.8).addScaledVector(SF.up, -0.6).addScaledVector(SF.tangent, -0.8);
    pl[2].position.copy(ringCenter).add(tmpV.set(0.4, -1.4, 2.4)); pl[2].intensity = 14 * (0.15 + 0.85 * sm(0.55, 0.9, u)); pl[0].intensity = 14 - 5 * sm(0.5, 0.9, u);

    // the world's ambient sprites only exist outside the tunnel: they fade in while the camera comes up to the white opening
    const sCam = nearestS(camL, sS - 2.5); const worldVis = sm(Lexit - 7, Lexit + 3, sCam);
    add.begin(); streaksN.begin(); haze.begin();

    // ---- tunnel streaks and rings of dots (only while the tunnel is in view)
    if (sS < Lexit + 14) {
      const exitW = (s) => sm(Lexit - 14, Lexit + 1, s);
      for (let i = 0; i < NS; i++) { const k = streaks[i]; const s = TUN_S0 + ((k.s0 * TSPAN + k.flow * t) % TSPAN + TSPAN) % TSPAN; if (s > TUN_S1 + 6) continue;
        const grow = 1 + 1.9 * sm(Lexit - 1, Lexit + 8, s); const env = sm(TUN_S0, TUN_S0 + 4, s) * (1 - sm(Lexit + 1, Lexit + 8, s));
        const a = k.a; const rad = k.rad * grow * funnel(s);
        const Pf = path.posS(s); const Ff = path.frameS(s); const hx = Pf.x + (Ff.side.x * Math.cos(a) + Ff.up.x * Math.sin(a)) * rad, hy = Pf.y + (Ff.side.y * Math.cos(a) + Ff.up.y * Math.sin(a)) * rad, hz = Pf.z + (Ff.side.z * Math.cos(a) + Ff.up.z * Math.sin(a)) * rad;
        const s2 = s - k.len * (1 + 0.8 * sm(Lexit - 6, Lexit, s)); const Pt = path.posS(s2); const Ft = path.frameS(s2); const tr = k.rad * (1 + 1.9 * sm(Lexit - 1, Lexit + 8, s2)) * funnel(s2);
        const tx = Pt.x + (Ft.side.x * Math.cos(a) + Ft.up.x * Math.sin(a)) * tr, ty = Pt.y + (Ft.side.y * Math.cos(a) + Ft.up.y * Math.sin(a)) * tr, tz = Pt.z + (Ft.side.z * Math.cos(a) + Ft.up.z * Math.sin(a)) * tr;
        const d = Math.min(camL.distanceTo(tmpV.set(hx, hy, hz)), camL.distanceTo(tmpW.set(tx, ty, tz)), camL.distanceTo(tmpV.set((hx + tx) / 2, (hy + ty) / 2, (hz + tz) / 2)));
        const al = env * sm(0.5, 1.7, d) * (1 - 0.55 * exitW(s)); if (al < 0.01) continue;
        ringRGB(k.c + 0.1 * Math.sin(t * 0.5), k.br, colA); pastel(colA);
        add.push(hx, hy, hz, tx, ty, tz, k.w * (1 + 0.5 * sm(Lexit - 5, Lexit + 4, s)), colA[0] * 1.5, colA[1] * 1.5, colA[2] * 1.5, 0.85 * al);
        add.push(hx, hy, hz, tx, ty, tz, k.w * 0.35, 2.4, 2.4, 2.6, 0.7 * al); }
      const shift = (t * 3.0) % 1.0;
      for (let kq = -16; kq < Math.ceil(Lexit + 8); kq++) { const s = kq + shift; if (s < TUN_S0 + 2 || s > Lexit + 3) continue; const env = sm(TUN_S0, TUN_S0 + 6, s) * (1 - sm(Lexit - 8, Lexit + 2, s)); if (env < 0.02) continue;
        const Pf = path.posS(s), Ff = path.frameS(s); const tw = s * 0.11 + t * 0.25;
        for (let j = 0; j < RING_N; j++) { const a = (j / RING_N) * TAU + tw; const RR = RING_R * funnel(s); const px = Pf.x + (Ff.side.x * Math.cos(a) + Ff.up.x * Math.sin(a)) * RR, py = Pf.y + (Ff.side.y * Math.cos(a) + Ff.up.y * Math.sin(a)) * RR, pz = Pf.z + (Ff.side.z * Math.cos(a) + Ff.up.z * Math.sin(a)) * RR;
          const al = env * sm(0.4, 1.6, camL.distanceTo(tmpV.set(px, py, pz))); if (al < 0.01) continue; ringRGB(j / RING_N, 1.7, colA); pastel(colA);
          add.push(px, py, pz, px, py, pz, 0.052, colA[0], colA[1], colA[2], 0.7 * al); } }
      // the white opening
      // a point of light (not a disc) at the end of the funnel until T_OPEN0; then the mouth rushes open and a white flood fills the frame
      // (full from ~69.6 to 69.95, gone by 70.3: the next shot is the pearl-white world itself)
      const Pe = path.posS(Lexit + 1.0); const dE = camL.distanceTo(Pe); const eg = sm(1.5, 7.0, dE); const o2 = oK * oK;
      add.push(Pe.x, Pe.y, Pe.z, Pe.x, Pe.y, Pe.z, 0.16 + 3.0 * o2, 7, 6.6, 7.4, eg * (0.9 - 0.2 * oK));
      add.push(Pe.x, Pe.y, Pe.z, Pe.x, Pe.y, Pe.z, 0.7 + 8.0 * o2, 2.6, 2.4, 2.9, eg * 0.5);
      const flood = sm(0.6, 0.97, oK) * (1 - sm(T_FLOOD_OUT0, T_FLOOD_OUT1, t)); if (flood > 0.003) add.push(Pe.x, Pe.y, Pe.z, Pe.x, Pe.y, Pe.z, 2 + 70 * oK * oK * oK * oK, 8, 7.6, 8.4, flood);
    }

    // ---- tiles and panels
    tiles.forEach((o, i) => { const ph = o.ph; const w = o.holder;
      w.position.set(o.base.x + 0.12 * Math.sin(0.5 * t + ph[0]), o.base.y + o.bob * Math.sin(0.8 * t + ph[1]), o.base.z + 0.12 * Math.cos(0.45 * t + ph[2]));
      // on the beat he passes it, the tile flips round (half a turn about its own up axis, a little overshoot) to watch him go: its face stays to the camera
      const tp = INSIDE_T0 + o.u * (INSIDE_T1 - INSIDE_T0); const fk = clamp((t - (tp - 0.1)) / 0.42); const flip = Math.PI * (1 + 1.62 * Math.pow(fk - 1, 3) + 0.62 * Math.pow(fk - 1, 2));
      eul.set(0.10 * Math.sin(0.7 * t + ph[3]), o.sw * Math.sin(0.55 * t + ph[0]) + flip, 0.07 * Math.sin(0.43 * t + ph[2]), 'YXZ'); tq2.setFromEuler(eul); w.quaternion.copy(o.q).multiply(tq2);
 });
    panels.forEach((o, i) => { const ph = o.ph; const w = o.holder;
      w.position.set(o.base.x + 0.3 * Math.sin(0.35 * t + ph[0]), o.base.y + 0.22 * Math.sin(0.5 * t + ph[1]), o.base.z + 0.25 * Math.cos(0.3 * t + ph[2]));
      eul.set(0.04 * Math.sin(0.5 * t + ph[0]), 0.12 * Math.sin(0.4 * t + ph[1]), 0.03 * Math.sin(0.33 * t + ph[2]), 'YXZ'); tq2.setFromEuler(eul); w.quaternion.copy(o.q).multiply(tq2);
 });

    // ---- the ring's dots gather
    dots.forEach((d, i) => { const f = (t - (d.arrive - GFLIGHT)) / GFLIGHT; const m = d.m; const appear = sm(d.arrive - GFLIGHT - 0.9, d.arrive - GFLIGHT - 0.2, t);
      if (appear < 0.01) { m.visible = false; return; } m.visible = true;
      dotPoint(d, t, tmpV); const e = easeOutCubic(f); const flying = f > 0 && f < 1;
      const bobY = 0.12 * Math.sin(1.3 * t + i) * (1 - clamp(f)); tmpV.y += bobY; m.position.copy(tmpV).applyMatrix4(d.relInv);
      const pop = f >= 1 ? 1 + 0.16 * Math.exp(-(t - d.arrive) * 7) * Math.sin(clamp((t - d.arrive) * 12, 0, Math.PI)) : 1; const grow = (0.55 + 0.45 * appear) * (f < 0 ? 1 : 1);
      m.scale.copy(d.homeS).multiplyScalar(grow * pop);
      eul.set((1 - clamp(e)) * 7 + i, (1 - clamp(e)) * 9, 0); tq.setFromEuler(eul); m.quaternion.copy(d.homeQ).multiply(tq.slerp(tq2.identity(), clamp(e)));
      if (flying) { const w1 = dotPoint(d, t, tmpW).applyMatrix4(ring.matrixWorld).clone(); const w0 = dotPoint(d, t - 0.11, tmpV).applyMatrix4(ring.matrixWorld);
        const c = d.color; add.push(w1.x, w1.y, w1.z, w0.x, w0.y, w0.z, d.homeS.x * 0.22 * 0.45 + 0.04, c.r * 1.4, c.g * 1.4, c.b * 1.4, 0.85 * sm(0.3, 1.2, camL.distanceTo(w1))); } });

    // ---- haze puffs, sparkles, confetti, halo behind the ring, glow under the platform
    for (let i = 0; i < puffs.length; i++) { const p = puffs[i]; const x = p.p.x + p.dr * Math.sin(0.11 * t + p.ph), y = p.p.y + 0.6 * p.dr * Math.sin(0.15 * t + p.ph * 1.7), z = p.p.z + p.dr * Math.cos(0.09 * t + p.ph);
      const d = camL.distanceTo(tmpV.set(x, y, z)); const al = p.a * worldVis * sm(p.size * 0.5, p.size * 1.6, d) * sfar(d); if (al < 0.006) continue; haze.push(x, y, z, x, y, z, p.size, p.c[0], p.c[1], p.c[2], al); }
    for (let i = 0; i < sparkles.length; i++) { const p = sparkles[i]; const tw = 0.5 + 0.5 * Math.sin(t * p.sp * 2 + p.ph); const d = camL.distanceTo(p.p); const al = (0.2 + 0.8 * tw) * worldVis * sm(0.5, 2.0, d) * sfar(d); if (al < 0.02) continue;
      ringRGB(p.c, 0.5, colA); add.push(p.p.x, p.p.y + 0.15 * Math.sin(0.4 * t + p.ph), p.p.z, p.p.x, p.p.y + 0.15 * Math.sin(0.4 * t + p.ph), p.p.z, p.size * (0.8 + 0.5 * tw), 1.3 + colA[0] * 0.4, 1.3 + colA[1] * 0.4, 1.4 + colA[2] * 0.4, 0.8 * al); }
    for (let i = 0; i < confetti.length; i++) { const p = confetti[i]; const x = p.p.x + 0.35 * Math.sin(0.3 * t + p.ph), y = p.p.y + 0.45 * Math.sin(0.4 * t + p.ph * 1.3), z = p.p.z + 0.35 * Math.cos(0.27 * t + p.ph);
      const d = camL.distanceTo(tmpV.set(x, y, z)); const al = 0.85 * worldVis * sm(0.6, 2.2, d) * sfar(d); if (al < 0.02) continue; ringRGB(p.c, 1.0, colA); streaksN.push(x, y, z, x, y, z, p.size, colA[0], colA[1], colA[2], al * 0.9); }
    { const gp = ringCenter; const d = camL.distanceTo(gp); haze.push(gp.x, gp.y, gp.z - 2.8, gp.x, gp.y, gp.z - 2.8, 8.0, 1.0, 0.88, 0.84, 0.42 * worldVis * sm(2, 8, d) * sm(0.45, 0.8, u)); }
    // landing: a flash and a ripple of ring-coloured light running out over the platform
    { const tl = t - (INSIDE_T0 + U_LAND * DUR); if (tl > -0.05 && tl < 1.8) { const k = clamp(tl / 1.8); const fl = Math.exp(-Math.max(0, tl) * 5.5) * sm(-0.05, 0.05, tl);
        add.push(platTop.x, platTop.y + 0.05, platTop.z, platTop.x, platTop.y + 0.05, platTop.z, 1.7, 12, 11, 12.5, 0.6 * fl);
        const rr = 0.78 + 3.4 * easeOutCubic(k); const al = Math.pow(1 - k, 1.6) * sm(0, 0.06, tl);
        for (let j = 0; j < 56; j++) { const a = (j / 56) * TAU; ringRGB(j / 56, 1.0, colA); const x = platTop.x + Math.sin(a) * rr, z = platTop.z + Math.cos(a) * rr;
          streaksN.push(x, platTop.y + 0.03, z, x, platTop.y + 0.03, z, 0.13 * (1 - 0.4 * k), colA[0], colA[1], colA[2], 0.95 * al * sm(0.4, 1.5, camL.distanceTo(tmpV.set(x, platTop.y, z)))); } } }
    belt.material.uniforms.uTime.value = t;
    add.end(); streaksN.end(); haze.end();
  }

  // a fresh environment scene every call: stage.envFromScene disposes what it bakes
  return { group, path, landing, update, envScene, fog: new THREE.Fog(col(0xc9d0fb, 4.2), 24, 190), lights, anchors,
    constants: { T0: INSIDE_T0, T1: INSIDE_T1, TRING: T_RING, ULAND: U_LAND, FLOOR_Y, SIYA_CENTER_H, ringNormal: new THREE.Vector3(0, 0, 1), dotStep: GSTEP, dotFlight: GFLIGHT } };
}
