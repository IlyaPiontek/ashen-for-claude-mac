// ASHEN RISING — loose water: every airborne and falling drop, sheet, rope and wisp of mist (the sea surface itself, its foam, the
// boil and the ring waves are engine/ocean.js). Bow slams through the fleet, green water over F0's bow, the mast tips and yards
// bursting up through the surface, the eruption (the skirt of water lifted with the hull, cascades off every rail, port, yard and
// sail, the mist cloud blown downwind) and the long drain afterwards (scuppers, drips, spindrift).
//
// One model for all of it: a FLOW is a lip (a line or ring on a body or on the sea) that launches water parcels over a window of
// emission times te with an amount flow(te). A parcel's whole flight is closed-form (drag toward the gale's wind, gravity), so every
// sheet vertex, drop, spray streak and mist puff is a pure function of (its te, its random stream, t) (FAILURE_MODES 89). Bodies
// (the risen ship, the fleet) are read from memoized pose tables (1/60 s, filled on demand: memoized pure functions, not state).
//   sheets: one mesh, a grid per flow: across the lip x emission time. Each vertex is the parcel launched from that lip point at
//           that te, seen now. The texture rides the parcel id (te), so the streaks fall with the water; the sheet thins with age
//           (breakup) and opens into ropes and streaks, then only the drops remain. Lit as water: dark transmissive core, Fresnel
//           sky rim, green backlit transmission, white where aerated.
//   drops:  instanced streak quads (heavy drops: clear, dark core, bright rim; spray: aerated, soft), a minimum on-screen width
//           with energy-conserving alpha (no sub-pixel aliasing), faded near the lens and when huge (FAILURE_MODES 68, 105, 24).
//   mist:   lit noise puffs (a precomputed tileable noise texture: cheap fill), forward-scattering toward the key (backlit glow).
import * as THREE from 'three';
import { BT, FILM_END } from './beats.js';
import { ASH, FLEET, SHIP_LEN, SHIP_BEAM, WIND_TO, WIND_SPEED, KEY_DIR, KEY_COLOR, swellHeight, swellDisp } from './layout.js';
import { fleetAt, ashAt, RISE, RISE_SHIP } from './choreo.js';
import { GALLEON, KEEL_Y } from './galleon.js';
import { clamp, smoothstep as ss, tileNoise } from '../../engine/math.js';

const G = 9.81, TAU = Math.PI * 2;
const WX = WIND_TO.x * WIND_SPEED, WZ = WIND_TO.z * WIND_SPEED;
const PDT = 1 / 60, SEG = 60;

// ---------------------------------------------------------------- poses: memoized tables (pure in t), quaternion transforms
function poseTable(fn, dt = PDT) {
  const segs = new Map();
  const seg = (s) => { let a = segs.get(s); if (a) return a; a = new Float64Array((SEG + 1) * 7);
    for (let k = 0; k <= SEG; k++) { const st = fn((s * SEG + k) * dt); a[k * 7] = st.pos.x; a[k * 7 + 1] = st.pos.y; a[k * 7 + 2] = st.pos.z;
      let qx = st.quat.x, qy = st.quat.y, qz = st.quat.z, qw = st.quat.w; if (k > 0 && qx * a[k * 7 - 4] + qy * a[k * 7 - 3] + qz * a[k * 7 - 2] + qw * a[k * 7 - 1] < 0) { qx = -qx; qy = -qy; qz = -qz; qw = -qw; }
      a[k * 7 + 3] = qx; a[k * 7 + 4] = qy; a[k * 7 + 5] = qz; a[k * 7 + 6] = qw; }
    segs.set(s, a); return a; };
  return (t, out) => {
    const u = t / dt; const k = Math.floor(u), f = u - k; const s = Math.floor(k / SEG), kk = k - s * SEG; const a = seg(s), o = kk * 7;
    let sg = 1; if (a[o + 3] * a[o + 10] + a[o + 4] * a[o + 11] + a[o + 5] * a[o + 12] + a[o + 6] * a[o + 13] < 0) sg = -1;
    for (let c = 0; c < 3; c++) out[c] = a[o + c] + (a[o + 7 + c] - a[o + c]) * f;
    let n = 0; for (let c = 3; c < 7; c++) { out[c] = a[o + c] + (sg * a[o + 7 + c] - a[o + c]) * f; n += out[c] * out[c]; }
    n = 1 / Math.sqrt(n); for (let c = 3; c < 7; c++) out[c] *= n; return out;
  };
}
// local (x, y, z) -> world through pose P (position + quaternion), into out[o..o+2]
function xform(P, x, y, z, out, o = 0, withPos = 1) {
  const qx = P[3], qy = P[4], qz = P[5], qw = P[6];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  out[o] = x + qw * tx + (qy * tz - qz * ty) + P[0] * withPos; out[o + 1] = y + qw * ty + (qz * tx - qx * tz) + P[1] * withPos; out[o + 2] = z + qw * tz + (qx * ty - qy * tx) + P[2] * withPos;
}
// a parcel launched at p with velocity v, drag k (1/s) toward the wind (wx, 0, wz), gravity: position after age a
function fly(p, v, k, wx, wz, a, out, o = 0) {
  const e = Math.exp(-k * a), f = (1 - e) / k, gk = G / k;
  out[o] = p[0] + wx * a + (v[0] - wx) * f; out[o + 1] = p[1] + v[1] * f - gk * (a - f); out[o + 2] = p[2] + wz * a + (v[2] - wz) * f;
}
// sea height along a moving point, memoized at 1/20 s (pure)
function seaTrack(xzAt) { const m = new Map(); const q = (k) => { let v = m.get(k); if (v === undefined) { const [x, z] = xzAt(k / 20); v = swellHeight(x, z, k / 20); m.set(k, v); } return v; };
  return (t) => { const u = t * 20, k = Math.floor(u), f = u - k; return q(k) + (q(k + 1) - q(k)) * f; }; }
const hsh = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
// an allocation-free random stream (mulberry32, as engine/math.js rng): seed it per particle, then draw
let RS = 0;
const rseed = (s) => { RS = s >>> 0; };
const rnd = () => { RS = (RS + 0x6D2B79F5) >>> 0; let t = RS; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rgauss = () => { const u = rnd() + 1e-9, v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); };

// ---------------------------------------------------------------- shaders
const GL_LIGHT = /* glsl */`
uniform vec3 uKey, uKeyC, uAmb, uFlashDir, uFogC; uniform float uFlashK, uFogD, uAdd, uRes, uNear, uGain, uClear, uDbg, uDbgK;
// checks only (window.__wfxDbg, never set in a render): 1/2 the layer's coverage in white/black, 3/4 the same at full alpha; uDbgK the kinds (1 sheets, 2 mist, 4 drops)
vec4 dbgOut(vec4 o, float kind){ if (uDbg < 0.5) return o; if (mod(floor(uDbgK / kind + 0.01), 2.0) < 0.5) discard; float a = uDbg > 2.5 ? 1.0 : o.a; return vec4(vec3(mod(uDbg, 2.0) > 0.5 ? a : 0.0), a); }
float hgp(float mu, float g){ float g2 = g * g; return (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * mu, 1e-3), 1.5); }
vec3 skyL(){ return uAmb * (1.0 + 2.5 * uFlashK); }
// aerated (white) water scatters many times: bright when lit from the front, a silver glow against the backlight
vec3 foamL(vec3 V){ float ph = min(hgp(dot(V, uKey), 0.55), 4.0); float pf = min(hgp(dot(V, uFlashDir), 0.5), 4.0);
  return skyL() * 0.85 + uKeyC * (0.16 + 0.24 * ph) + vec3(0.75, 0.82, 1.0) * uFlashK * (0.5 + 0.45 * pf); }
vec3 fogMix(vec3 c, float d){ float f = 1.0 - exp(-uFogD * uFogD * d * d); return mix(c, uFogC * (1.0 + 1.5 * uFlashK), f); }
`;
const DROP_VS = /* glsl */`
attribute vec2 corner; attribute vec3 head; attribute vec3 tail; attribute vec4 aS;   // size, white, alpha, kind
uniform float uRes, uNear;
varying vec4 vC; varying vec3 vQ; varying float vS; varying vec3 vW; varying float vF; varying float vSeed;
void main(){
  vec4 hv0 = viewMatrix * vec4(head, 1.0); float dist = max(-hv0.z, 0.01);
  vSeed = fract(sin(float(gl_InstanceID) * 12.9898 + 4.1) * 43758.5453);
  vec4 h = hv0; vec4 tl = viewMatrix * vec4(tail, 1.0); float pxm = uRes * projectionMatrix[1][1] * 0.5 / dist;          // pixels per metre at the drop
  float spr = smoothstep(0.5, 0.8, aS.y); float nearL = 1.0 - smoothstep(2.0, 6.0, dist);        // v25d: spray / near the lens
  float s = aS.x * mix(1.0, 0.55, spr) * mix(1.0, 0.35, nearL); float minS = 0.85 / pxm; float thin = 1.0; if (s < minS) { thin = s / minS; s = minS; }   // never thinner than a pixel: fainter instead
  float capS = 5.0 * uRes / 1080.0 / pxm, nr = 1.0 - smoothstep(8.0, 10.0, dist);                       // v25j (Fable r5 B1): near the lens no card:
  if (s > capS && nr > 0.0) { float k = mix(1.0, capS / s, nr); s *= k; thin *= k * k; }                 // at most 5 px (1080 lines), alpha x (cap/size)^2
  thin *= mix(1.0, 0.4, nr);   // near drops sweep across the frame between temporal samples: fainter, so their copies do not stack into hatched chips
  vec2 d = tl.xy - h.xy; float L = length(d); vec2 dir = L > 1e-6 ? d / L : vec2(0.0, -1.0); vec2 perp = vec2(-dir.y, dir.x);
  float Lc = 6.0 * capS; if (L > Lc && nr > 0.0) { float k = mix(1.0, Lc / L, nr); L *= k; thin *= mix(1.0, k, 0.5); }   // v25j: and no bar: a near streak <= 30 px
  float Lm = max(L, s * mix(0.35 + 0.5 * vSeed * vSeed, 0.0, spr));                                      // v25d: a drop smears only slightly; spray stays round
  vec3 tl2 = vec3(h.xy + dir * Lm, tl.z); L = Lm;
  vec3 p = mix(h.xyz, tl2, corner.x); float ext = (corner.x * 2.0 - 1.0) * s; p.xy += dir * ext + perp * corner.y * s;
  vQ = vec3(mix(0.0, L, corner.x) + ext, corner.y * s, L); vS = s; vC = aS;
  float big = s * pxm / uRes;                                                                   // its size as a fraction of the frame
  vF = thin * smoothstep(uNear * 0.3, uNear, dist) * (1.0 - smoothstep(0.03, 0.12, big));       // fade at the lens and before it fills it
  vW = mix(head, tail, corner.x);
  gl_Position = projectionMatrix * vec4(p, 1.0);
}`;
const DROP_FS = /* glsl */`
${GL_LIGHT}
varying vec4 vC; varying vec3 vQ; varying float vS; varying vec3 vW; varying float vF; varying float vSeed;
void main(){
  float ft = clamp(vQ.x / max(vQ.z, 1e-4), 0.0, 1.0); float wv = vQ.x / vS;
  float white = vC.y; float spr = smoothstep(0.5, 0.8, white);
  float ax = max(0.0, max(-vQ.x, vQ.x - vQ.z)); float d = length(vec2(ax, vQ.y / mix(1.0, 0.75, ft * (1.0 - spr)))) / vS; if (d > 1.0) discard; vec3 V = normalize(vW - cameraPosition); float dist = length(vW - cameraPosition);
  float rim = smoothstep(0.3, 0.92, abs(vQ.y) / vS);                                  // across the drop: the Fresnel edge
  float ph = min(hgp(dot(V, uKey), 0.6), 5.0);
  vec3 clear = skyL() * (0.12 + 0.95 * rim) + uKeyC * (0.03 + ph * (0.05 + 0.2 * rim)) + vec3(0.7, 0.8, 1.0) * uFlashK * (0.2 + rim);
  vec3 c = mix(clear, foamL(V), white) * uGain;
  float soft = 1.0 - smoothstep(1.5, 9.0, dist);                                    // close to the lens: out of focus
  float body = 1.0 - smoothstep(mix(0.45, -0.4, soft), 1.0, d);
  body = mix(body, exp(-d * d * 4.0) * (1.0 - smoothstep(0.85, 1.0, d)), spr);                // spray: a soft gaussian puff, never a flake
  c *= 1.0 + (1.0 - spr) * 0.6 * exp(-d * d * 10.0);                                          // a drop: a small bright core
  float a = min(vC.z, 0.9) * body * vF * mix(0.6 + 0.4 * rim, 0.5, spr) * (1.0 - 0.55 * soft); if (a < 0.002) discard;
  c = fogMix(c, dist);
  gl_FragColor = dbgOut(vec4(c * a, a * (1.0 - uAdd)), 4.0);
}`;
const PUFF_VS = /* glsl */`
attribute vec2 corner; attribute vec4 aP; attribute vec4 aD; attribute vec4 aC;   // pos + radius; rot, age, seed, shade; alpha, white
uniform float uNear, uClear;
varying vec2 vQ; varying vec4 vD; varying vec4 vC; varying float vF; varying vec3 vW;
void main(){
  vec4 vp = viewMatrix * vec4(aP.xyz, 1.0); float s = aP.w; float dist = length(vp.xyz);
  float c = cos(aD.x), sn = sin(aD.x); vec2 q = vec2(c * corner.x - sn * corner.y, sn * corner.x + c * corner.y);
  vec3 toCam = -vp.xyz / max(dist, 1e-4); float push = min(s * 0.7, max(dist - s * 0.35 - 0.06, 0.0));
  vp.xyz += toCam * push; vp.xy += q * s;
  vF = smoothstep(s * 0.6, s * 2.4, dist) * smoothstep(uClear * 0.35, uClear, dist - s * 0.5);   // a puff fades well before the lens is inside it
  vQ = corner; vD = aD; vC = aC; vW = aP.xyz; gl_Position = projectionMatrix * vp;
}`;
const PUFF_FS = /* glsl */`
${GL_LIGHT}
uniform sampler2D uNoise;
varying vec2 vQ; varying vec4 vD; varying vec4 vC; varying float vF; varying vec3 vW;
void main(){
  float r = length(vQ); if (r > 1.0) discard;
  vec2 uv = vQ * 0.5 + vD.z;
  float n = texture2D(uNoise, uv * 0.55 + vec2(vD.y * 0.045, 0.0)).r, n2 = texture2D(uNoise, uv * 1.6 - vec2(0.0, vD.y * 0.1) + 0.37).r;
  float shape = 1.0 - smoothstep(0.1, 1.0, r + (n - 0.5) * 1.0 + (n2 - 0.5) * 0.4);
  float dens = shape * shape * min(vC.x, 0.95) * vF; if (dens < 0.002) discard;
  vec3 V = normalize(vW - cameraPosition);
  vec3 c = foamL(V) * mix(1.0, 0.72, smoothstep(0.3, 1.0, shape) * vD.w) * uGain;              // a little self-shadow in the dense middle
  c = fogMix(c, length(vW - cameraPosition));
  gl_FragColor = dbgOut(vec4(c * dens, dens * (1.0 - uAdd * 0.5)), 2.0);
}`;
const SHEET_VS = /* glsl */`
attribute vec4 aA; attribute vec4 aB;   // across (m), parcel id (te), across 0..1, alpha; white, breakup, seed, age at the lip / tear (99: no tear)
uniform float uNear;
varying vec4 vA; varying vec4 vB; varying vec3 vW; varying float vF;
void main(){ vA = aA; vB = aB; vW = position; vec4 vp = viewMatrix * vec4(position, 1.0); vF = smoothstep(uNear, 2.2 * uNear, length(vp.xyz)); gl_Position = projectionMatrix * vp; }`;   // v25i (Fable r4 1a): radial, so the fade shell is no half-disc
const SHEET_FS = /* glsl */`
${GL_LIGHT}
uniform sampler2D uNoise;
varying vec4 vA; varying vec4 vB; varying vec3 vW; varying float vF;
void main(){
  vec3 N = normalize(cross(dFdx(vW), dFdy(vW))); vec3 V = normalize(vW - cameraPosition); if (dot(N, V) > 0.0) N = -N; N = normalize(mix(N, -V, 0.4));   // soften the facets
  float dist = length(vW - cameraPosition);
  // the streaks ride the water: across (m) x parcel id (te); ropes (coarse) and fine flow lines
  vec2 q = vec2(vA.x * 0.5 + vB.z * 7.31, vA.y * 1.7);
  q.x += (texture2D(uNoise, vec2(q.x * 0.05, q.y * 0.07) + 0.19).r - 0.5) * 6.0;                  // v25c: the streams wander
  float rope = texture2D(uNoise, vec2(q.x * 0.22, q.y * 0.09)).r * 0.6 + texture2D(uNoise, vec2(q.x * 0.8, q.y * 0.3) + 0.31).r * 0.4;
  float fine = texture2D(uNoise, vec2(q.x * 2.6, q.y * 0.9) + 0.71).r;
  float holes = smoothstep(0.32, 0.68, texture2D(uNoise, vec2(q.x * 0.45, q.y * 0.35) + 0.53).r);
  float br = clamp(vB.y * 0.85 + 0.22, 0.0, 1.2);                                                   // never a whole pane: always partly torn
  float keep = smoothstep(br - 0.22, br + 0.22, rope) * (0.35 + 0.65 * holes);
  float e = smoothstep(0.0, 0.28 + 0.25 * fine, vA.z) * smoothstep(1.0, 0.72 - 0.25 * fine, vA.z);   // soft, ragged sides
  // v25f (Fable r2): a torn lip. Water leaves a spar or a sail foot in streams, and the sheet only closes once it has fallen a
  // while, so its top is ragged and broken (no ruler-straight edge along the lip). Per parcel line: the age (x tear) at which it
  // shows varies along the lip (metres) and slowly in time; the streams pour straight from the lip.
  float lipN = texture2D(uNoise, vec2(vA.x * 0.09 + vB.z * 3.1, vA.y * 0.13) + 0.07).r, lipF = texture2D(uNoise, vec2(vA.x * 0.31 + vB.z * 5.7, vA.y * 0.21) + 0.61).r;
  float stream = smoothstep(0.6, 0.74, lipF) * smoothstep(0.25, 0.5, lipN);
  float thr = clamp(smoothstep(0.34, 0.66, lipN) + 0.3 * (lipF - 0.5), 0.0, 1.0) * (1.0 - stream);
  float lip = smoothstep(thr, thr + 0.18, vB.w);
  float a = vA.w * keep * e * vF * lip; if (a < 0.003) discard;
  float white = clamp(vB.x + 0.3 * smoothstep(0.55, 0.85, fine) + 0.35 * (1.0 - smoothstep(br + 0.02, br + 0.2, rope)) + 0.3 * (1.0 - lip), 0.0, 1.0);   // aerated at the tearing edges and the torn lip
  float cv = abs(dot(N, V)); float fr = 0.03 + 0.97 * pow(1.0 - cv, 5.0);
  vec3 Rf = reflect(V, N); float spec = pow(max(dot(Rf, uKey), 0.0), 30.0) * 1.0;
  float ph = min(hgp(dot(V, uKey), 0.6), 5.0);
  vec3 refl = skyL() * 1.25 + uKeyC * spec + vec3(0.75, 0.82, 1.0) * uFlashK * 1.5;
  vec3 trans = vec3(0.025, 0.055, 0.055) + uKeyC * vec3(0.45, 0.8, 0.72) * ph * 0.09;     // green light through the sheet, toward the key
  vec3 c = mix(mix(trans, refl * 0.45, fr), foamL(V), white) * (0.9 + 0.2 * fine) * uGain;
  float al = a * mix(0.1 + 0.25 * fr, 0.75, white * white);                                       // v25d: clear water barely veils her; thick water is white                                                  // translucent: the hull reads through
  c = fogMix(c, dist);
  gl_FragColor = dbgOut(vec4(c * al, al), 1.0);
}`;

function premult(m) { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor; return m; }
function noiseTexture(N = 256) {
  const d = new Uint8Array(N * N * 4); const v = new Float32Array(N * N); let lo = 1e9, hi = -1e9;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const n = tileNoise(x / N, y / N, 7, 5, 3.3); v[y * N + x] = n; lo = Math.min(lo, n); hi = Math.max(hi, n); }
  for (let i = 0; i < N * N; i++) { const n = Math.round(255 * (v[i] - lo) / (hi - lo)); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = n; d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
function setFog(U, scene, renderer) {
  const f = scene && scene.fog; if (f && f.isFogExp2) { U.uFogC.value.copy(f.color); U.uFogD.value = f.density; } else if (!U._fogSet) { U.uFogD.value = 0; }
  const rt = renderer.getRenderTarget(); U.uRes.value = rt ? rt.height : renderer.domElement.height;
}

// ---------------------------------------------------------------- sinks
function quadGeo() { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(new Array(12).fill(0), 3)); return g; }
function dynAttr(g, name, n, max) { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * n), n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a.array; }
class Drops extends THREE.Mesh {
  constructor(max, U) {
    const g = quadGeo(); g.setAttribute('corner', new THREE.Float32BufferAttribute([0, -1, 0, 1, 1, -1, 1, 1], 2)); g.setIndex([0, 2, 1, 2, 3, 1]);
    const H = dynAttr(g, 'head', 3, max), T = dynAttr(g, 'tail', 3, max), S = dynAttr(g, 'aS', 4, max); g.instanceCount = 0;
    super(g, premult(new THREE.ShaderMaterial({ uniforms: U, vertexShader: DROP_VS, fragmentShader: DROP_FS, transparent: true, depthWrite: false })));
    Object.assign(this, { H, T, S, max, n: 0, frustumCulled: false, renderOrder: 12, name: 'waterDrops' }); this.userData.noBatch = true;
    this.onBeforeRender = (r, s) => setFog(U, s, r);
  }
  push(hx, hy, hz, tx, ty, tz, size, white, alpha) { if (this.n >= this.max || alpha < 0.004) return; const i = this.n++, H = this.H, T = this.T, S = this.S;
    H[i * 3] = hx; H[i * 3 + 1] = hy; H[i * 3 + 2] = hz; T[i * 3] = tx; T[i * 3 + 1] = ty; T[i * 3 + 2] = tz; S[i * 4] = size; S[i * 4 + 1] = white; S[i * 4 + 2] = alpha; S[i * 4 + 3] = 0; }
  end() { const A = this.geometry.attributes; for (const k of ['head', 'tail', 'aS']) A[k].needsUpdate = true; this.geometry.instanceCount = this.n; this.visible = this.n > 0; }
}
class Mist extends THREE.Mesh {
  constructor(max, U) {
    const g = quadGeo(); g.setAttribute('corner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const P = dynAttr(g, 'aP', 4, max), D = dynAttr(g, 'aD', 4, max), C = dynAttr(g, 'aC', 4, max); g.instanceCount = 0;
    super(g, premult(new THREE.ShaderMaterial({ uniforms: U, vertexShader: PUFF_VS, fragmentShader: PUFF_FS, transparent: true, depthWrite: false })));
    Object.assign(this, { P, D, C, max, n: 0, frustumCulled: false, renderOrder: 11, name: 'waterMist' }); this.userData.noBatch = true;
    this.onBeforeRender = (r, s) => setFog(U, s, r);
  }
  push(x, y, z, size, rot, age, seed, shade, alpha) { if (this.n >= this.max || alpha < 0.004 || size <= 0) return; const i = this.n++ * 4;
    this.P[i] = x; this.P[i + 1] = y; this.P[i + 2] = z; this.P[i + 3] = size; this.D[i] = rot; this.D[i + 1] = age; this.D[i + 2] = seed; this.D[i + 3] = shade; this.C[i] = alpha; this.C[i + 1] = 1; }
  end() { const A = this.geometry.attributes; for (const k of ['aP', 'aD', 'aC']) A[k].needsUpdate = true; this.geometry.instanceCount = this.n; this.visible = this.n > 0; }
}
class Sheets extends THREE.Mesh {
  constructor(maxV, maxQ, U) {
    const g = new THREE.BufferGeometry(); const mk = (n) => { const a = new THREE.BufferAttribute(new Float32Array(maxV * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('position', mk(3)); g.setAttribute('aA', mk(4)); g.setAttribute('aB', mk(4));
    const idx = new THREE.BufferAttribute(new Uint32Array(maxQ * 6), 1); idx.setUsage(THREE.DynamicDrawUsage); g.setIndex(idx);
    super(g, premult(new THREE.ShaderMaterial({ uniforms: U, vertexShader: SHEET_VS, fragmentShader: SHEET_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide })));
    Object.assign(this, { maxV, maxQ, nv: 0, ni: 0, frustumCulled: false, renderOrder: 10, name: 'waterSheets' }); this.userData.noBatch = true;
    this.X = g.attributes.position.array; this.A = g.attributes.aA.array; this.B = g.attributes.aB.array; this.I = idx.array;
    this.onBeforeRender = (r, s) => setFog(U, s, r);
  }
  alloc(nx, ny) { if (this.nv + nx * ny > this.maxV || this.ni + (nx - 1) * (ny - 1) * 6 > this.maxQ * 6) return -1; const b = this.nv; this.nv += nx * ny; const I = this.I;
    for (let k = 0; k < ny - 1; k++) for (let i = 0; i < nx - 1; i++) { const a = b + k * nx + i, c = a + nx; I[this.ni++] = a; I[this.ni++] = c; I[this.ni++] = a + 1; I[this.ni++] = a + 1; I[this.ni++] = c; I[this.ni++] = c + 1; }
    return b; }
  end() { const g = this.geometry; for (const k of ['position', 'aA', 'aB']) g.attributes[k].needsUpdate = true; g.index.needsUpdate = true; g.setDrawRange(0, this.ni); this.visible = this.ni > 0; }
}

// ---------------------------------------------------------------- the hero beats (the lead tunes these to the cut)
export const WATER_BEATS = {
  slams: [[8, 0.75], [10, 0.8], [12, 1.25], [50, 1.5]],   // F0's bow slams (beat, strength): the bow shot, the deck shot's plunge
  green: 50,                                               // green water over F0's bow (beat)
  noAutoF0: [[6, 15], [47, 53]],                           // no automatic F0 slams in these beat ranges (the hero slams own them)
  erupt: [78.5, 93],                                       // the skirt (lifted with the hull, the slam back) is read from the hull's speed in this window (v25h: from b78.5, the sea heaving over her as she rises: the breach end's white water on free paths)
  boil: [74, 80.5],                                        // mist over the boil before the eruption (v25d: from b74, so the dread shot's shadow reads)
};
// the default anchors, in a fleet galleon's local metres (bow toward -z, waterline y 0; scenes/ashenrise/blocking.js proportions).
// galleon.js may provide its own (same format) as group.userData.waterAnchors: pass them as waterFX({ anchors }).
// the anchors traced on galleon.js's own lines (fleet units): rails at the sheer by deck break, the gun ports, the yards, the sails
// (foot, head), the trucks, the decks. Same format as blockingAnchors(); galleon.js may later export its own as userData.waterAnchors.
export function defaultAnchors() {
  const Gl = GALLEON; if (!Gl || !Gl.hbAt) return blockingAnchors();
  const zAt = (t, y) => Gl.zStem(y) + (Gl.zStern(y) - Gl.zStem(y)) * t, tAt = (z, y) => (z - Gl.zStem(y)) / (Gl.zStern(y) - Gl.zStem(y));
  const side = (z, y) => Gl.hbAt(tAt(z, y), y);
  const rise = (z) => 0.0036 * z * z + 0.05 * Math.max(0, z - 8);
  const rails = [], ports = [];
  const segs = [[-19.0, -12.4], [-11.6, -4.5], [-4.5, 2.6], [3.4, 13.6], [14.4, 19.8]];
  for (const s of [-1, 1]) {
    for (const [za, zb] of segs) { const ya = Gl.sheerTop(za) - 0.3, yb = Gl.sheerTop(zb) - 0.3;
      rails.push([s * side(za, ya), ya, za, s * side(zb, yb), yb, zb, s, 0.25, za < -16 ? -0.4 : 0]); }
    for (const z of [-13.2, -9.1, -5.0, -0.9, 3.2, 7.3, 11.4]) { const y = 1.78 + rise(z); ports.push([s * (side(z, y) + 0.05), y, z, s, 0, 0]); }
    for (const z of [5.2, 7.9]) { const y = Gl.deckAt(z) + 0.62; ports.push([s * (side(z, y) + 0.05), y, z, s, 0, 0]); }
  }
  { const z = Gl.zStern(10.5) - 0.2; rails.push([-4.6, 10.9, z, 4.6, 10.9, z, 0, 0.25, 1]); }   // over the taffrail
  const M = Gl.MASTS, yards = [], sails = [], masts = [];
  for (const k of ['fore', 'main']) { const m = M[k];
    for (const [yk, foot] of [['yard', m.foot], ['ts', m.lowerTop], ['tgy', m.top2]]) { const [y, len] = m[yk]; yards.push([y - 0.3, m.z, len / 2]);
      sails.push([foot + 0.4, y - 0.4, m.z - 0.5, len * 0.47, len * 0.08]); }
    masts.push([m.z, m.tg]); }
  masts.push([M.miz.z, 28.5]); yards.push([20.5, M.miz.z + 3, 8]); sails.push([12.6, 24, M.miz.z + 3, 6.5, 0.4]);
  return { rails, ports, yards, sails, masts, deck: Gl.deckAt(-4), fore: [Gl.deckAt(-16), -21, Gl.DECK_Z.FC_Z], stem: Gl.zStem(0), hull: { hbAt: Gl.hbAt, zAt, sheerTop: Gl.sheerTop, deckAt: Gl.deckAt, keel: KEEL_Y } };
}
// the blocking ship's proportions (scenes/ashenrise/blocking.js), the fallback
export function blockingAnchors() {
  const L = SHIP_LEN, B = SHIP_BEAM, H = 44; const rails = [], ports = [], yards = [], sails = [];
  for (const s of [-1, 1]) {
    rails.push([s * B / 2, 4.7, -13.0, s * B / 2, 4.7, 0.5, s, 0.25, 0], [s * B / 2, 4.7, 0.5, s * B / 2, 4.7, 13.6, s, 0.25, 0],
      [s * B * 0.4, 7.5, -19.6, s * B * 0.4, 7.5, -13.4, s, 0.25, 0], [s * B * 0.475, 10.5, 14.0, s * B * 0.475, 10.5, 22.9, s, 0.25, 0],
      [s * 0.6, 4.7, -L * 0.545, s * B * 0.42, 4.7, -L * 0.45, s * 0.8, 0.25, -0.6]);
    for (const z of [-10.5, -7, -3.5, 0, 3.5, 7, 10.5]) ports.push([s * (B / 2 + 0.05), 1.9, z, s, 0, 0]);
  }
  rails.push([-B * 0.47, 10.5, L * 0.5 + 0.1, B * 0.47, 10.5, L * 0.5 + 0.1, 0, 0.25, 1]);
  const masts = [[-L * 0.27, H * 0.86], [L * 0.02, H], [L * 0.28, H * 0.72]];
  masts.forEach(([z, h], mi) => { const tiers = mi === 2 ? 1 : 3;
    for (let k = 0; k < tiers; k++) { const y0 = 12 + k * (h - 14) / tiers, y1 = y0 + (h - 14) / tiers * 0.9; const w = (mi === 1 ? 2.1 : 1.8) * B * (1 - 0.18 * k) * (mi === 2 ? 0.6 : 1);
      yards.push([y1 - 0.3, z, w * 0.525]); sails.push([(y0 + y1) / 2 - (y1 - y0) * 0.46, (y0 + y1) / 2 + (y1 - y0) * 0.46, z - 0.4, w * 0.48, w * 0.09]); } });
  return { rails, ports, yards, sails, masts, deck: 4.7, fore: [7.5, -19.8, -13.3], stem: -L * 0.53 };
}

// ---------------------------------------------------------------- particle kinds (per flow: rate at flow 1, life, drag, look)
const DROP = (o) => Object.assign({ k: 'drop', rate: 100, life: 3.5, drag: 0.22, size: 0.03, white: 0.2, alpha: 0.7, spread: 0.8, vj: 0.25, detach: 0.5 }, o);
const SPRAY = (o) => Object.assign({ k: 'spray', rate: 220, life: 2.4, drag: 1.7, size: 0.16, white: 0.9, alpha: 0.13, spread: 1.6, vj: 0.35, detach: 0.25 }, o);
const MIST = (o) => Object.assign({ k: 'mist', rate: 6, life: 4.5, drag: 1.4, s0: 1.2, s1: 5, grow: 1.2, alpha: 0.16, vk: 0.6, spread: 1.0, rise: 0.4, detach: 0.2 }, o);
const ease1 = (te, t0, a1, k1, a2, k2) => { const d = te - t0; return d < 0 ? 0 : ss(0, 0.25, d) * (a1 * Math.exp(-d / k1) + a2 * Math.exp(-d / k2)); };

// ---------------------------------------------------------------- hull-side slap spray (v25g, the producer: "more spray when the water hits the side")
// Stations along both sides at the design waterline; the sea height relative to each station, sampled at 20 Hz in 1 s segments
// (memoized per ship and segment: pure in t). A burst fires where the relative rise speed up-crosses SLAP.vT while the water is at
// the side; its strength is the peak speed over the next 0.25 s minus 0.75 vT, x the weather side (the side facing the wind) and
// x toward the bow. Each segment owns the crossings whose later sample falls inside it, so no event is found twice.
export const SLAP = { dt: 1 / 12, seg: 1, vT: 0.4, vTn: 0.2, vB: 0.7, vBn: 0.15, s0: 0.06, sN: 0.4, st: 7, stDense: 8, life: 1.1, range: 150, near: 80, ships: 5, pxMin: 4, pxFar: 16 };
// v25i (Fable r4 note 4): the ships are picked by their size on screen, pxm = pixels per metre at 1080 lines (pxMin and up, at most
// SLAP.ships), so an 85 mm lens on the fleet 300-550 m away still gets bursts; below pxFar a burst is drawn at far detail (a low mist
// puff at the waterline, <= 2.4 m, and ~40 coarse spray streaks).
// v25h: vT / vB the rise / bow-impact speeds that fire a burst anywhere; vTn / vBn the lower ones for a hull within SLAP.near of the
// lens (the producer: "more spray when the water hits the side"), whose bursts are also 1.5x. Bow impact: the ship's speed through the
// water x the slope of the sea rising ahead of a station in her forward third (a crest meeting the flare, even when she rides it).   // vT, s0: m/s; a burst's size Sn = strength / sN (0.1 .. 1.6)   // vT, s0 (m/s); Sn = strength / sN
// the wind-sea chop the eye sees on top of the swell: engine/ocean.js's vertex chop waves rebuilt with its seed and formula (rng 7,
// 24 waves 16 m .. 1.2 m, steepness 0.058 each), keeping the 11 longer than 5 m (they slap a hull); height at the rest point.
const CHOPW = (() => { let a = 7; const R = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const wAng = Math.atan2(WIND_TO.z, WIND_TO.x), NC = 24, out = [];
  for (let i = 0; i < NC; i++) { const L = 16 * Math.pow(1.2 / 16, i / (NC - 1)) * (0.94 + 0.12 * R()); const k = TAU / L; const sg = R() < 0.5 ? -1 : 1; const ang = wAng + sg * 1.15 * Math.pow(R(), 1.4);
    const kA = 0.058 * (0.8 + 0.4 * R()) * Math.sqrt(24 / NC); out.push({ dx: Math.cos(ang), dz: Math.sin(ang), k, A: kA / k, w: Math.sqrt(G * k + 0.074e-3 * k * k * k), ph: R() * TAU, L }); }
  return out.filter((w) => w.L > 5); })();
function chopAt(x, z, t) { let h = 0; for (const w of CHOPW) h += w.A * Math.sin(w.k * (w.dx * x + w.dz * z) - w.w * t + w.ph); return h; }
function makeSlap(Hh, poseOf, scaleOf) {
  const memo = new Map(); const P = new Float64Array(7), H2 = new Float64Array(7), w = [0, 0, 0], n = [0, 0, 0], dsp = [0, 0, 0], hd = [0, 0, 0];
  const NK = Math.round(SLAP.seg / SLAP.dt), O = 2, K1 = NK + 5, NA = K1 + O + 1;
  const H = new Float64Array(NA), V = new Float64Array(NA), X = new Float64Array(NA), Z = new Float64Array(NA), SL = new Float64Array(NA), HX = new Float64Array(NA), HZ = new Float64Array(NA), B = new Float64Array(NA);
  const sea = (x, z, t) => { swellDisp(x, z, t, dsp); return dsp[1] + chopAt(x, z, t); };   // the height at the rest point: a rate, not a contact (9x cheaper)
  function seg(id, s, dense) { const key = ((id + 2) * 100000 + s) * 3 + (dense === 'far' ? 2 : dense ? 1 : 0); let E = memo.get(key); if (E) return E; E = [];
    const far = dense === 'far', body = poseOf(id), scl = scaleOf(id), T0 = s * SLAP.seg, NS = far ? 3 : dense ? (id < 0 ? 13 : SLAP.stDense) : SLAP.st;   // her: 13 a side   // far: 3 stations a side, no bow driver
    const push = (tc, st, sd, tt, lx, lz, h, S, near, kind, k) => { body(tc, P); xform(P, lx, 0, lz, w);
      E.push({ t: tc, ship: id, side: sd, station: tt, strength: S, near, kind, h: clamp(h, -1.2, 1.5), lx, lz, pos: [w[0], swellHeight(w[0], w[2], tc), w[2]], k: st * 64 + k + (kind === 'bow' ? 32 : 0), P: Float64Array.from(P) }); };
    for (let st = 0; st < NS * 2; st++) { const sd = st < NS ? 1 : -1, tt = 0.05 + (st % NS) * (0.9 / (NS - 1)), bow = !far && tt < 0.37;
      const lx = sd * (Hh.hbAt(tt, 0) * scl + 0.1), lz = Hh.zAt(tt, 0) * scl;
      for (let k = -O; k <= K1; k++) { const tk = T0 + k * SLAP.dt; body(tk, P); xform(P, lx, 0, lz, w); const h0 = sea(w[0], w[2], tk); H[k + O] = h0 - w[1];
        if (bow) { xform(P, 0, 0, -1, hd, 0, 0); const hn = Math.hypot(hd[0], hd[2]) || 1; HX[k + O] = hd[0] / hn; HZ[k + O] = hd[2] / hn; X[k + O] = w[0]; Z[k + O] = w[2];
          SL[k + O] = (sea(w[0] + 2 * HX[k + O], w[2] + 2 * HZ[k + O], tk) - h0) / 2; } }
      for (let k = 1 - O; k <= K1; k++) { V[k + O] = (H[k + O] - H[k + O - 1]) / SLAP.dt;
        if (bow) { const U = Math.max(0, ((X[k + O] - X[k + O - 1]) * HX[k + O] + (Z[k + O] - Z[k + O - 1]) * HZ[k + O]) / SLAP.dt); B[k + O] = U * Math.max(0, SL[k + O]); } }
      body(T0 + 0.5 * SLAP.seg, P); xform(P, sd, 0, 0, n, 0, 0); const wf = 0.8 + 0.45 * ss(0.2, -0.3, n[0] * WIND_TO.x + n[2] * WIND_TO.z), bf = 1.35 - 0.7 * tt;   // the weather side; toward the bow
      // a burst at each peak of the driver above its threshold (a crest passing the station), timed a little before the peak
      for (let k = 0; k < NK; k++) { const h = H[k + O]; if (h < -2.2 || h > 1.8) continue;
        { const v = V[k + O]; if (v >= SLAP.vTn && v > V[k - 1 + O] && v >= V[k + 1 + O]) {   // the sea rising against the side
            const S = (v - 0.75 * SLAP.vTn) * wf * bf; if (S >= SLAP.s0 * 0.5) push(T0 + (k - 0.6) * SLAP.dt, st, sd, tt, lx, lz, h, S, v < SLAP.vT || S < SLAP.s0, 'rise', k); } }
        if (bow) { const b = B[k + O]; if (b >= SLAP.vBn && b > B[k - 1 + O] && b >= B[k + 1 + O]) {   // a crest meeting the flare as she drives through it
            const S = (b - 0.75 * SLAP.vBn) * 0.6 * wf * bf; push(T0 + (k - 0.6) * SLAP.dt, st, sd, tt, lx, lz, h, S, b < SLAP.vB, 'bow', k); } } } }
    if (id >= 0) {   // v25i (Fable r4 note 4): quarter wash on both quarters every ~1.5 s (side phases differ per ship)
      for (const sd of [1, -1]) { const ph = hsh(id * 13 + (sd > 0 ? 3 : 7)) * 1.5, tt = 0.86, lx = sd * (Hh.hbAt(tt, 0) * scl + 0.1), lz = Hh.zAt(tt, 0) * scl;
        for (let tq = Math.ceil((T0 - ph) / 1.5) * 1.5 + ph; tq < T0 + SLAP.seg; tq += 1.5) { body(tq, P); xform(P, lx, 0, lz, w); const h = clamp(sea(w[0], w[2], tq) - w[1], -1, 1);
          push(tq, 200 + (sd > 0 ? 0 : 1), sd, tt, lx, lz, h, 0.45 + 0.2 * hsh(tq * 7 + id), false, 'quarter', Math.round(tq * 10) % 64); } } }
    if (id === RISE_SHIP) {   // v25i: a wall of white along F11's side toward her as the ring lifts her (b84-85) and again at b86
      for (const [b0, b1] of [[84, 85], [86, 86.5]]) for (let tq = BT(b0); tq < BT(b1); tq += 0.2) { if (tq < T0 || tq >= T0 + SLAP.seg) continue;
        body(tq, P); poseOf(-1)(tq, H2); xform(P, 1, 0, 0, n, 0, 0); const sd = n[0] * (H2[0] - P[0]) + n[2] * (H2[2] - P[2]) > 0 ? 1 : -1;
        for (let q = 0; q < 5; q++) { const tt = 0.12 + q * 0.18, lx = sd * (Hh.hbAt(tt, 0) * scl + 0.1), lz = Hh.zAt(tt, 0) * scl; xform(P, lx, 0, lz, w); const h = clamp(sea(w[0], w[2], tq) - w[1], -1, 1.2);
          push(tq + 0.03 * q, 300 + q, sd, tt, lx, lz, h, 1.4, false, 'wall', Math.round((tq - BT(b0)) * 5) % 64); } } }
    E.sort((a, b) => a.t - b.t); memo.set(key, E); return E; }
  function events(id, t0, t1, dense = false) { const out = []; for (let s = Math.floor(t0 / SLAP.seg); s <= Math.floor(t1 / SLAP.seg); s++) for (const e of seg(id, s, dense)) if (e.t >= t0 && e.t < t1) out.push(e); return out; }
  return { seg, events };
}
let _slapDefault = null;
// the bursts in [t0, t1) for the sound mix: { t, ship (fleet index, -1 = her, from b80), side (+1 starboard), station (0 stem .. 1 stern),
// strength (m/s over the threshold, weighted), kind ('rise' | 'bow'), near (drawn only when that hull is within SLAP.near of the lens),
// pos (world, at the sea) }. Pure; o.ships limits the ships, o.min the strength, o.near: false leaves the near-only bursts out.
export function slapEvents(t0, t1, o = {}) {
  if (!_slapDefault) { const A = defaultAnchors(); if (!A.hull) return []; const poses = new Map(); const ashP = poseTable(ashAt);
    _slapDefault = makeSlap(A.hull, (id) => { if (id < 0) return ashP; let p = poses.get(id); if (!p) { p = poseTable((tt) => fleetAt(id, tt), SLAP.dt); poses.set(id, p); } return p; }, (id) => (id < 0 ? ASH.scale : FLEET[id].scale)); }
  const ships = o.ships || [...FLEET.keys(), -1]; const out = [];
  for (const id of ships) for (const e of _slapDefault.events(id, id < 0 ? Math.max(t0, BT(80)) : t0, t1)) if (e.strength >= (o.min ?? 0) && (o.near !== false || !e.near)) out.push({ t: +e.t.toFixed(4), ship: id, side: e.side, station: +e.station.toFixed(3), strength: +e.strength.toFixed(3), kind: e.kind, near: e.near, pos: e.pos.map((v) => +v.toFixed(2)) });
  return out.sort((a, b) => a.t - b.t);
}

export function waterFX(opts = {}) {
  const A = opts.anchors || defaultAnchors();
  const U = { uKey: { value: KEY_DIR.clone() }, uKeyC: { value: new THREE.Color(KEY_COLOR).multiplyScalar(2.4) }, uAmb: { value: new THREE.Color(0.27, 0.31, 0.35) },
    uFlashDir: { value: new THREE.Vector3(0, 0.3, -1) }, uFlashK: { value: 0 }, uFogC: { value: new THREE.Color(0x56636d) }, uFogD: { value: 0.0011 }, uAdd: { value: 0.25 },
    uRes: { value: 1080 }, uNear: { value: opts.near ?? 2.2 }, uClear: { value: opts.clear ?? 16 }, uGain: { value: opts.gain ?? 1 }, uDbg: { value: 0 }, uDbgK: { value: 7 }, uNoise: { value: noiseTexture() } };
  const drops = new Drops(opts.maxDrops || 24000, U), mist = new Mist(opts.maxMist || 3000, U), sheets = new Sheets(opts.maxVerts || 24000, opts.maxQuads || 22000, U);
  const group = new THREE.Group(); group.name = 'waterFX'; group.add(sheets, mist, drops); group.userData.noBatch = true;
  const flows = [];
  const _P = new Float64Array(7), _Q = new Float64Array(7), _w = [0, 0, 0], _w2 = [0, 0, 0];
  // v25g (the producer: "water gushing through the sails"): her sail cloth catches falling water. A parcel of her rig's flows inside a sail's
  // slab (inside the leeches, head to foot, within SAIL_BAND of the bellied cloth) or below the yard it lands on is not drawn: the
  // cloth takes it (galleon.js draws the drainage on the canvas). Design units; her pose now.
  const SAIL_BAND = 2.5, _CQ = new Float64Array(7), _cl = [0, 0, 0];
  function inSail(lx, ly, lz) { for (const S of A.sails) { if (ly < S[0] - 0.2 || ly > S[1] + 0.7) continue; const u = lx / S[3]; if (u * u > 1.06) continue;
    if (Math.abs(lz - (S[2] - S[4] * (1 - Math.min(1, u * u)))) < SAIL_BAND) return true; } return false; }
  function caught(F, Pn, x, y, z) { _CQ[3] = -Pn[3]; _CQ[4] = -Pn[4]; _CQ[5] = -Pn[5]; _CQ[6] = Pn[6]; xform(_CQ, x - Pn[0], y - Pn[1], z - Pn[2], _cl, 0, 0);
    if (F.floorY != null && _cl[1] < F.floorY) return true; return inSail(_cl[0] / sc, _cl[1] / sc, _cl[2] / sc); }

  // ---------------------------------------------------------------- the risen ship
  const ashPose = poseTable(ashAt); const sc = ASH.scale;
  const ashSea = seaTrack((tt) => { ashPose(tt, _Q); return [_Q[0], _Q[2]]; });
  // every time the local point (scaled) comes up out of the sea, after having been under it (the rise; the re-emergence after the slam)
  function emerge(lx, ly, lz) { const P = new Float64Array(7), w = [0, 0, 0]; const above = (tt) => { ashPose(tt, P); xform(P, lx, ly, lz, w); return w[1] > swellHeight(w[0], w[2], tt) + 0.05; };
    const out = []; let prev = above(BT(62)); for (let tt = BT(62) + 0.05; tt < FILM_END && out.length < 2; tt += 0.05) { const a = above(tt);
      if (a && !prev) { let lo = tt - 0.05, hi = tt; for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (above(m)) hi = m; else lo = m; } out.push(hi); } prev = a; }
    return out; }
  const ashFlow = (o) => flows.push(Object.assign({ body: ashPose, w1: FILM_END + 0.5, inherit: 1, capUp: 5, seed: flows.length + 1, lodR: 260, sea: ashSea, centre: ashPose, sailCull: true }, o));
  const fade = (te) => 1 - ss(FILM_END - 1, FILM_END + 0.5, te);
  const titleClear = (t) => 1 - ss(BT(106.5), BT(107.9), t);   // v25e: no spindrift puffs over the words in the title (b108-117; drawn time, so the old puffs go too)
  const pulses = (tEs, a1, k1, a2, k2) => (te) => { let f = 0; for (const t0 of tEs) f = Math.max(f, ease1(te, t0, a1, k1, a2, k2)); return f * fade(te); };
  // rails: the decks drain over them (a broad sheet, ropes, then drops)
  for (const r of A.rails) { const mid = [(r[0] + r[3]) / 2 * sc, (r[1] + r[4]) / 2 * sc, (r[2] + r[5]) / 2 * sc]; const tE = emerge(...mid); if (!tE.length) continue;
    const len = Math.hypot(r[3] - r[0], r[5] - r[2]) * sc;
    ashFlow({ name: 'rail', w0: tE[0], width: len, flow: pulses(tE, 1.25, 2.2, 0.25, 6),
      lipL: (i, j, o) => { o[0] = (r[0] + (r[3] - r[0]) * i) * sc; o[1] = (r[1] + (r[4] - r[1]) * i) * sc; o[2] = (r[2] + (r[5] - r[2]) * i) * sc; },
      velL: (i, j, te, o) => { const k = 1.1 + 0.5 * hsh(i * 31 + 2); o[0] = r[6] * k; o[1] = r[7] + 0.2; o[2] = r[8] * k; },
      sheet: { nx: Math.max(6, Math.min(16, Math.round(len / 1.2))), ny: 18, tauMax: 3.4, alpha: 0.62, white0: 0.22, breakAt: 1.25, k: 0.35, tear: 0.45 },
      parts: [DROP({ rate: 190, streak: 0.06, sizePow: 3 }), SPRAY({ rate: 200, streak: 0.11, sizePow: 2.5 })] }); }   // v25e: no mist puffs (gun smoke, Fable r1): falling streaks; v25g: +35 % (the water moved off the rig)
  // gunports and scuppers: narrow arcing spouts, the longest drain
  for (const p of A.ports) { const tE = emerge(p[0] * sc, p[1] * sc, p[2] * sc); if (!tE.length) continue;
    ashFlow({ name: 'port', w0: tE[0], width: 0.9 * sc, flow: pulses(tE, 0.9, 3.5, 0.4, 10),
      lipL: (i, j, o) => { o[0] = p[0] * sc; o[1] = p[1] * sc; o[2] = (p[2] + (i - 0.5) * 0.7) * sc; },
      velL: (i, j, te, o) => { const k = 1.9 + 0.8 * hsh(p[2] * 7 + p[0]); o[0] = p[3] * k; o[1] = 0.3; o[2] = 0; },
      sheet: { nx: 3, ny: 14, tauMax: 2.4, alpha: 0.85, white0: 0.15, breakAt: 1.1, k: 0.3 }, parts: [DROP({ rate: 55, size: 0.04, streak: 0.06, sizePow: 3 }), SPRAY({ rate: 60, streak: 0.11 })] }); }
  // yards: water lifted on the spars runs off them as the masts rise; then they drip. v25g (the producer: "water gushing through the sails"):
  // only from the yardarms outboard of the sail's leeches (each side its own flow), and an upper yardarm's water stops at the yard
  // below, which it lands on; the rest of the spar drains down the canvas (galleon.js). The count moves to the yardarms.
  A.yards.forEach((y, yk) => { const tE = emerge(0, y[0] * sc, y[1] * sc); if (!tE.length) return;
    // v25c: the fore topsail yard (choreo ASH_YARD_FTS, ash-local (0, 42.63, -21.03)) is the first of her to break the surface (b78): a hero burst
    const hero = Math.abs(y[1] * sc + 21.03) < 0.6 && Math.abs(y[0] * sc - 42.4) < 1.5; const H = hero ? 1 : 0;
    let sHalf = 0; for (const s2 of A.sails) if (Math.abs(s2[2] - y[1]) < 2 && s2[1] < y[0] + 0.8 && s2[1] > y[0] - 2.5) sHalf = Math.max(sHalf, s2[3]);   // the sail bent to this yard
    let below = -1e9; for (const y2 of A.yards) if (Math.abs(y2[1] - y[1]) < 1 && y2[0] < y[0] - 0.5) below = Math.max(below, y2[0]);
    for (const sd of [-1, 1]) { const x0 = sd * Math.min(y[2] - 0.2, sHalf + 0.25), x1 = sd * (y[2] + 0.1);
      ashFlow({ name: hero ? 'yardHero' : 'yard', w0: tE[0], width: Math.abs(x1 - x0) * sc, flow: hero ? pulses(tE, 1.5, 1.6, 0.35, 8) : pulses(tE, 0.8, 1.2, 0.14, 8), capUp: hero ? 2 : 5,
        sailCull: true, floorY: below > -1e8 ? (below + 0.2) * sc : null,
        lipL: (i, j, o) => { o[0] = (x0 + (x1 - x0) * i) * sc; o[1] = y[0] * sc; o[2] = y[1] * sc + 0.2 * Math.sin(i * 9 + sd); },
        velL: (i, j, te, o) => { o[0] = sd * (0.25 + 0.35 * i); o[1] = -0.3; o[2] = 0.3 * Math.sin(i * 23 + y[0]); },
        sheet: { nx: 4, ny: hero ? 20 : 16, tauMax: 3.0, alpha: 0.7, white0: 0.4, breakAt: hero ? 0.9 : 0.6, k: 0.45, tear: hero ? 0.4 : 0.3 },
        parts: [DROP({ rate: hero ? 720 : 400, life: 4.5, detach: 0.3, streak: 0.06, sizePow: 3, spread: 0.5 }), SPRAY({ rate: hero ? 480 : 200, streak: 0.1, spread: 1.0 })] }); }
    // the line burst where the yard breaks the surface (the hero yard: a long sheet thrown up along the spar, held ~1.2 s as it lifts)
    const t0 = tE[0], tb = hero ? 1.3 : 0.5;
    flows.push({ name: hero ? 'yardburstHero' : 'yardburst', body: ashPose, sea: ashSea, centre: ashPose, w0: t0 - 0.05, w1: t0 + tb, width: y[2] * 2 * sc, seed: flows.length + 1, lodR: 260, sailCull: true,
      flow: (te) => ss(t0 - 0.05, t0 + 0.03, te) * (1 - ss(t0 + 0.1 + 0.4 * H, t0 + tb, te)) * (1 + 0.4 * H),
      lipW: (i, j, te, PA, o) => { const s = ashSea(te); xform(PA, (i * 2 - 1) * y[2] * sc, s - PA[1], y[1] * sc, o); o[1] = s; },
      velW: (i, j, te, PA, PB, o) => { const vy = (PA[1] - PB[1]) / PDT; o[0] = 0.6 * Math.sin(i * 51); o[1] = (5 + 0.35 * vy + 2.5 * H) * (1 + 0.2 * Math.sin(i * 29 + y[0]) + 0.12 * H * Math.sin(i * 71)); o[2] = 1.6 * Math.sin(i * 37 + 1); },
      sheet: { nx: hero ? 22 : 14, ny: hero ? 18 : 12, tauMax: 2.2, alpha: hero ? 0.7 : 0.6, white0: 0.5, breakAt: hero ? 0.7 : 0.5, k: 0.5 },
      parts: [DROP({ rate: hero ? 600 : 260, life: 2.6 }), SPRAY({ rate: hero ? 900 : 500 }), MIST({ rate: hero ? 20 : 14, s1: 4.5 })] }); });
  // sail feet: the canvas comes up full of water, which pours off the foot; then drips; spindrift torn off the wet canvas in the gale
  for (const s of A.sails) { const tE = emerge(0, s[0] * sc, s[2] * sc); if (!tE.length) continue;
    const foot = (i, o) => { o[0] = (i * 2 - 1) * s[3] * sc; o[1] = s[0] * sc; o[2] = (s[2] - s[4] * 0.7 * (1 - (i * 2 - 1) ** 2)) * sc; };
    const lowest = !A.sails.some((s2) => s2 !== s && Math.abs(s2[2] - s[2]) < 2 && s2[1] < s[0] + 1);   // v25g: nothing hangs below its foot
    if (lowest) ashFlow({ name: 'sail', w0: tE[0], width: s[3] * 2 * sc, flow: pulses(tE, 1.0, 2.4, 0.18, 9), lipL: (i, j, o) => foot(i, o), sailCull: true,
      velL: (i, j, te, o) => { o[0] = 0; o[1] = -0.2; o[2] = -0.7; },
      sheet: { nx: 14, ny: 18, tauMax: 3.0, alpha: 0.62, white0: 0.25, breakAt: 0.75, k: 0.45, tear: 0.4 }, parts: [DROP({ rate: 320, life: 4.5, detach: 0.35, streak: 0.06, sizePow: 3 }), SPRAY({ rate: 220, streak: 0.1 })] });   // v25f: a torn lip (Fable r2: the glass pane by her stem); v25g: the upper sails' water pours here
    const t1 = tE[0] + 1.5;
    ashFlow({ name: 'spindrift', w0: t1, width: s[3] * 2 * sc, flow: (te) => ss(t1, t1 + 2, te) * (0.3 + 0.7 * Math.exp(-(te - t1) / 10)) * fade(te), vis: titleClear, sailCull: true,
      lipL: (i, j, o) => { o[0] = (i * 2 - 1) * s[3] * sc; o[1] = (s[0] + (s[1] - s[0]) * j) * sc; o[2] = (s[2] - s[4] * (1 - (i * 2 - 1) ** 2)) * sc; },
      velL: (i, j, te, o) => { o[0] = 0; o[1] = 0; o[2] = -0.5; }, inherit: 1, capUp: 2,
      parts: [SPRAY({ rate: 70, life: 1.6, drag: 2.5, alpha: 0.06, size: 0.14, sizePow: 2, streak: 0.12, detach: 0 })] }); }   // v25f (Fable r2): wind-torn streaks, no puffs (round puffs aloft read as flak)
  // the mast tips: each punches up through the surface throwing a column of water, which keeps fountaining round the rising mast
  for (const [mz, h] of A.masts) { const tE = emerge(0, h * sc, mz * sc); if (!tE.length) continue; const t0 = tE[0];
    ashPose(t0, _P); ashPose(t0 - PDT, _Q); const vp = Math.max(2, (_P[1] - _Q[1]) / PDT);   // how fast it punches through
    const sea = seaTrack((tt) => { ashPose(tt, _Q); xform(_Q, 0, 0, mz * sc, _w2); return [_w2[0], _w2[2]]; }); const tEnd = BT(79.5) + 1.2;   /* v25h: as before the skirt moved to b78.5 */
    flows.push({ name: 'column', body: ashPose, sea, centre: ashPose, w0: t0 - 0.04, w1: tEnd, width: 9, seed: flows.length + 1, lodR: 260, sailCull: true,
      flow: (te) => ss(t0 - 0.04, t0 + 0.05, te) * (0.35 + 0.65 * Math.exp(-(te - t0) / 0.7)) * (1 - ss(tEnd - 1, tEnd, te)),
      lipW: (i, j, te, PA, o) => { const s = sea(te); xform(PA, 0, s - PA[1], mz * sc, o); const a = i * TAU; o[0] += 2.0 * Math.cos(a); o[1] = s; o[2] += 2.0 * Math.sin(a); },
      velW: (i, j, te, PA, PB, o) => { const a = i * TAU, d = te - t0; const up = (3.0 + (1.5 + 0.5 * vp) * Math.exp(-Math.max(0, d) / 0.45)) * (1 + 0.16 * Math.sin(a * 5 + mz) + 0.08 * Math.sin(a * 11));   /* v25c: slower than the mast */
        const out = 2.2 + 2.2 * hsh(Math.floor(i * 16) + mz) + 0.18 * up; o[0] = Math.cos(a) * out; o[1] = up; o[2] = Math.sin(a) * out; },
      sheet: { nx: 16, ny: 20, tauMax: 3.2, alpha: 0.38, white0: 0.5, breakAt: 0.45, k: 0.45 },
      parts: [DROP({ rate: 520, life: 3.4, spread: 1.2 }), SPRAY({ rate: 700, spread: 2.2 }), MIST({ rate: 12, s0: 0.8, s1: 4, alpha: 0.1 })] }); }
  // the boil: mist rising off the water over her before she breaks out
  { const [b0, b1] = WATER_BEATS.boil; const w0 = BT(b0), w1 = BT(b1);
    flows.push({ name: 'boil', body: ashPose, sea: ashSea, centre: ashPose, w0, w1, width: 40, seed: 991, lodR: 400, flow: (te) => ss(w0, w0 + 3, te) * (1 - ss(w1 - 1, w1, te)),
      lipW: (i, j, te, PA, o) => { const a = i * TAU, r = 30 * Math.sqrt(j); o[0] = PA[0] + Math.cos(a) * r * 0.45; o[2] = PA[2] + Math.sin(a) * r; o[1] = ashSea(te) + 0.5; },
      velW: (i, j, te, PA, PB, o) => { o[0] = 0; o[1] = 1.5; o[2] = 0; },
      parts: [MIST({ rate: 34, life: 6, drag: 0.35, s0: 2.5, s1: 9, grow: 2.5, alpha: 0.08, vk: 1, detach: 0, rise: 0.6 })] }); }
  // the eruption skirt: water lifted with the hull where it cuts the sea (and thrown out again when she slams back). The ring is traced
  // on the hull's own lines (A.hull) where the pitched, rolled hull meets the swell, memoized per pose sample (1/60 s: pure); a
  // station whose hull is clear of the sea (the forefoot at 27 degrees) has no water. Each point launches at its own speed through
  // the surface. A dense white collar of foam and mist churns at the root; the sheets are seen only above it. 6 arcs.
  { const [b0, b1] = WATER_BEATS.erupt; const w0 = BT(b0), w1 = BT(b1); const NR = 72, HALF = NR / 2; const Hh = A.hull; const ringMemo = new Map(); const RP = new Float64Array(7);
    const hl = ASH.len * 0.5, hb = ASH.beam * 0.5;
    // per station n: world x, y(sea), z; local x, y, z; outward normal (world x, z); weight
    function ring(k) { let r = ringMemo.get(k); if (r) return r; r = new Float32Array(NR * 9); const t = k * PDT; ashPose(t, RP); const sea = ashSea(t);
      const qx = RP[3], qy = RP[4], qz = RP[5], qw = RP[6]; const R10 = 2 * (qx * qy + qw * qz), R11 = 1 - 2 * (qx * qx + qz * qz), R12 = 2 * (qy * qz - qw * qx);
      for (let n = 0; n < NR; n++) { const sd = n < HALF ? 1 : -1; const tt = sd > 0 ? (n + 0.5) / HALF : 1 - (n - HALF + 0.5) / HALF; let x, y, z, yd = 0, wgt = 1;
        if (Hh) { for (let it = 0; it < 4; it++) { x = sd * Hh.hbAt(tt, yd) * sc; z = Hh.zAt(tt, yd) * sc; y = (sea - RP[1] - R10 * x - R12 * z) / R11; yd = y / sc; }
          const top = Hh.sheerTop(z / sc); wgt = ss(Hh.keel + 0.2, Hh.keel + 1.6, yd); yd = clamp(yd, Hh.keel, top); x = sd * Hh.hbAt(tt, yd) * sc; z = Hh.zAt(tt, yd) * sc; y = yd * sc; }
        else { const a = (n + 0.5) / NR * TAU; x = hb * Math.cos(a); z = hl * Math.sin(a); y = (sea - RP[1] - R10 * x - R12 * z) / R11; }
        xform(RP, x, y, z, r, n * 9); r[n * 9 + 1] = sea; r[n * 9 + 3] = x; r[n * 9 + 4] = y; r[n * 9 + 5] = z;
        let nx = x / hb, nz = z / hl; const nn = Math.hypot(nx, nz) || 1; nx /= nn; nz /= nn; xform(RP, nx, 0, nz, _w2, 0, 0); const nh = Math.hypot(_w2[0], _w2[2]) || 1;
        r[n * 9 + 6] = _w2[0] / nh; r[n * 9 + 7] = _w2[2] / nh; r[n * 9 + 8] = wgt; }
      ringMemo.set(k, r); return r; }
    const RS9 = new Float64Array(9);
    const ringAt = (a, te) => { const u = te / PDT, k = Math.floor(u), f = u - k; const p = a * NR - 0.5, n0 = Math.floor(p), g = p - n0; const na = (n0 % NR + NR) % NR, nb = (na + 1) % NR;
      const r0 = ring(k), r1 = ring(k + 1); for (let c = 0; c < 9; c++) { const A0 = r0[na * 9 + c] + (r0[nb * 9 + c] - r0[na * 9 + c]) * g, A1 = r1[na * 9 + c] + (r1[nb * 9 + c] - r1[na * 9 + c]) * g; RS9[c] = A0 + (A1 - A0) * f; } return RS9; };
    const vbuf = new Float64Array(7);
    const fl = (te) => { ashPose(te, _Q); ashPose(te - PDT, vbuf); const v = Math.abs(_Q[1] - vbuf[1]) / PDT + 18 * Math.abs(Math.asin(clamp(2 * (_Q[6] * _Q[3] - _Q[4] * _Q[5]), -1, 1)) - Math.asin(clamp(2 * (vbuf[6] * vbuf[3] - vbuf[4] * vbuf[5]), -1, 1))) / PDT;
      return clamp((v - 2) / 16) * ss(w0, w0 + 0.3, te) * (1 - ss(w1 - 1.5, w1, te)); };
    for (let k = 0; k < 6; k++) {
      flows.push({ name: 'skirt', body: ashPose, sea: ashSea, centre: ashPose, sailCull: true, w0, w1, width: 2 * Math.PI * Math.sqrt((hl * hl + hb * hb) / 2) / 6, seed: 500 + k, lodR: 320, flow: fl,
        lipW: (i, j, te, PA, o) => { const r = ringAt((k + i) / 6, te); o[0] = r[0]; o[1] = r[1]; o[2] = r[2]; o[3] = r[8]; },
        velW: (i, j, te, PA, PB, o) => { const r = ringAt((k + i) / 6, te); xform(PA, r[3], r[4], r[5], _w2); xform(PB, r[3], r[4], r[5], _w);
          const vy = (_w2[1] - _w[1]) / PDT, vr = Math.abs(vy); const a = (k + i) / 6 * TAU;
          const wob = 1 + 0.22 * Math.sin(a * 9 + k) + 0.12 * Math.sin(a * 23); const down = vy < 0 ? 1.7 : 1;    // the slam back throws the water out wider
          const out = (3.5 + 0.2 * vr * down) * wob, up = Math.min(0.5 * vr + 3, 30) * wob * (vy < 0 ? 0.75 : 1);
          o[0] = r[6] * out + (_w2[0] - _w[0]) / PDT * 0.5; o[1] = up; o[2] = r[7] * out + (_w2[2] - _w[2]) / PDT * 0.5; },
        sheet: { nx: 12, ny: 26, tauMax: 6.5, alpha: 0.5, white0: 0.7, breakAt: 0.8, k: 0.32, root: 0.32 },
        parts: [MIST({ rate: 90, life: 1.0, drag: 2.6, s0: 1.0, s1: 2.6, grow: 0.6, alpha: 0.16, vk: 0.1, rise: 0.3, spread: 0.6, detach: 0, shade: 0.8, prio: 1 }),   // the foam collar at the root (v25e: lower, thinner: her hull reads)
          DROP({ rate: 320, life: 6.5, drag: 0.18, size: 0.05, spread: 1.5, streak: 0.05, sizePow: 3 }), SPRAY({ rate: 460, life: 3.6, size: 0.16, spread: 2.5, streak: 0.06, sizePow: 2.5 }),
          MIST({ rate: 40, life: 6.5, drag: 0.7, s0: 3, s1: 13, grow: 2.2, alpha: 0.03, vk: 0.75 })] }); } }

  // ---------------------------------------------------------------- the fleet: bow slams (found once from the choreography), F0's hero slams
  const fleetPoses = new Map(); const fpose = (i) => { let p = fleetPoses.get(i); if (!p) { p = poseTable((tt) => fleetAt(i, tt)); fleetPoses.set(i, p); } return p; };
  function slam(i, t0, str, ly = 0.3) { const S = FLEET[i]; const len = SHIP_LEN * S.scale, beam = SHIP_BEAM * S.scale; const body = fpose(i);
    const zs = (A.hull ? A.stem : -SHIP_LEN * 0.5) * S.scale; const sea = seaTrack((tt) => { body(tt, _Q); xform(_Q, 0, 0, zs, _w2); return [_w2[0], _w2[2]]; });
    for (const s of [-1, 1]) flows.push({ name: i === 0 ? 'heroSlam' : 'slam', body, sea, centre: body, w0: t0 - 0.06, w1: t0 + 0.6, width: len * 0.25, seed: 2000 + flows.length, lodR: 160, inherit: 1, capUp: 3, uPow: 2.4,
      flow: (te) => str * ss(t0 - 0.06, t0 + 0.04, te) * (1 - ss(t0 + 0.12, t0 + 0.6, te)),
      lipL: (u, j, o) => { const H = A.hull; if (H) { const tt = 0.2 * u; o[0] = s * H.hbAt(tt, ly) * S.scale; o[1] = ly * S.scale; o[2] = H.zAt(tt, ly) * S.scale; return; } o[0] = s * 0.42 * beam * u; o[1] = ly; o[2] = -len * (0.53 - 0.2 * u); },
      velL: (u, j, te, o) => { const k = (1 + 0.14 * Math.sin(u * 23 + i + t0) + 0.07 * Math.sin(u * 57 + t0)) * (1 - 0.45 * u); o[0] = s * (2.5 + 4.5 * str) * (0.7 + 0.3 * u) * k; o[1] = (5 + 8.5 * str) * (1 - 0.4 * u) * k; o[2] = -(1.5 + 2.5 * str) * (1 - u); },   // v25e: the cutwater throws hardest
      sheet: { nx: 10, ny: 14, tauMax: 2.8, alpha: 0.75, white0: 0.4, breakAt: 0.55 + 0.25 * str, k: 0.5 },
      parts: [DROP({ rate: 650, life: 2.8, spread: 0.8, sizePow: 3 }), SPRAY({ rate: 1300, spread: 1.4, size: 0.1, sizePow: 2.5 }), DROP({ rate: 30 + 30 * str, life: 2.4, drag: 0.12, size: 0.08, sizePow: 1.5, spread: 1.0, alpha: 0.8 }),   // v25e: many fine, a few big
        i === 0 ? MIST({ rate: 40, life: 3.5, drag: 2.2, s0: 0.6, s1: Math.min(2.2, 2 + 3 * str), alpha: 0.1 }) : MIST({ rate: 70, life: 3.5, drag: 2.2, s0: 0.7, s1: 2 + 3 * str, alpha: 0.2 })] }); }   // v25i (Fable r4 1b): no cloud round the lens at F0's bow
  const slams = [];
  for (const [b, k] of WATER_BEATS.slams) { slam(0, BT(b), k); slams.push([0, BT(b), k]); }
  if (opts.autoSlams !== false) FLEET.forEach((S, i) => { const len = SHIP_LEN * S.scale; let prev = null, last = -9; const bow = new THREE.Vector3();
    for (let t = 0; t < FILM_END; t += 1 / 15) { const st = fleetAt(i, t); bow.set(0, 0, (A.hull ? A.stem : -SHIP_LEN * 0.5) * S.scale).applyQuaternion(st.quat).add(st.pos); const d = swellHeight(bow.x, bow.z, t) - bow.y;
      if (prev !== null) { const rate = (d - prev) * 15; const b = (t - BT(0)) / 0.5;
        if (prev < 0.45 && d >= 0.45 && rate > 0.7 && t - last > 1.6 && !(i === 0 && WATER_BEATS.noAutoF0.some(([a, c]) => b > a && b < c))) { const k = clamp((rate - 0.3) / 2.6, 0.25, 1); slam(i, t, k, 0.4); slams.push([i, t, k]); last = t; } }
      prev = d; } });
  // green water over F0's bow (simulated in her deck's frame: it slides aft along the deck), then out of the scuppers
  { const S0 = FLEET[0].scale, body = fpose(0), tg = BT(WATER_BEATS.green); const D = A.deck * S0, [fy, fz0, fz1] = A.fore.map((v) => v * S0);
    const floor = A.hull && A.hull.deckAt ? (x, z) => (A.hull.deckAt(z / S0) + 0.1) * S0 : (x, z) => (z > fz0 && z < fz1 ? fy : D);   // the planking, with its sheer
    // v25i (Fable r4 2A, M1): low over the forecastle (under the fore course's foot), stopped at the foremast and the forecastle break
    // (a burst there), then a cascade into the waist that runs aft on the planks to the scuppers. Aerated, not a pane.
    const FCZ = (A.fore ? A.fore[2] : -12) * S0, FCY = (A.fore ? A.fore[0] : 7.6) * S0, tArr = tg - 0.24 + ((FCZ - 1.5 * S0) - (-21.0 * S0)) / 14;
    flows.push({ name: 'green', local: true, body, centre: body, sea: (tt) => -99, w0: tg - 0.3, w1: tg + 1.1, width: 6 * S0, seed: 77, floor, xMax: 5.5 * S0, zMax: FCZ - 1.2 * S0,
      flow: (te) => 1.3 * ss(tg - 0.3, tg - 0.24, te) * (1 - ss(tg + 0.45, tg + 1.1, te)),   // a wall of water: the front arrives whole
      lipL: (u, j, o) => { o[0] = (u * 2 - 1) * 3.6 * S0; o[1] = 8.9 * S0; o[2] = -21.0 * S0; },
      velL: (u, j, te, o) => { const k = 0.9 + 0.2 * Math.sin(u * 19 + 1.3); o[0] = (u * 2 - 1) * 3.0; o[1] = 2.0 * k; o[2] = 14 * k; },
      sheet: { nx: 16, ny: 28, tauMax: 3.6, alpha: 0.8, white0: 0.45, breakAt: 0.5, k: 0.12, tear: 0.25 },   // v25j (Fable r5 n4): torn and laned, not a white panel
      parts: [SPRAY({ rate: 700, life: 1.8, drag: 1.5, spread: 2.2, alpha: 0.2 }), DROP({ rate: 260, life: 1.6 }), MIST({ rate: 40, life: 2, drag: 2, s0: 0.8, s1: 2.8, alpha: 0.3, vk: 0.5, rise: 0.3, detach: 0.1, prio: 1 })] });
    // the burst where it meets the foremast and the break: ~400 spray, ~150 drops in 0.25 s
    flows.push({ name: 'greenBurst', local: true, body, centre: body, sea: (tt) => -99, w0: tArr, w1: tArr + 0.25, width: 6 * S0, seed: 78, floor, xMax: 5.5 * S0,
      flow: (te) => ss(tArr, tArr + 0.04, te) * (1 - ss(tArr + 0.12, tArr + 0.25, te)),
      lipL: (u, j, o) => { o[0] = (u * 2 - 1) * 3.2 * S0; o[1] = FCY + 0.4; o[2] = FCZ - 1.3 * S0 + 0.5 * Math.sin(u * 11); },
      velL: (u, j, te, o) => { const k = 0.8 + 0.4 * hsh(u * 37); o[0] = (u * 2 - 1) * 2.2; o[1] = (3 + 3 * k) * (1 - 0.5 * Math.abs(u * 2 - 1)); o[2] = 2 + 2 * k; },
      sheet: { nx: 12, ny: 8, tauMax: 0.8, alpha: 0.7, white0: 0.8, breakAt: 0.35, k: 0.5, tear: 0.12 },
      parts: [SPRAY({ rate: 2000, life: 1.4, drag: 1.6, spread: 1.8, alpha: 0.18, streak: 0.07, sizePow: 2.5 }), DROP({ rate: 750, life: 1.4, streak: 0.05, sizePow: 3 })] });
    // the cascade over the break into the waist (2.7 m), running aft on the planks
    const tFall = tArr - 0.2;   // v25j (Fable r5 n4): 0.2 s earlier and poured down, so it is on the planks before the cut (b52)
    flows.push({ name: 'greenFall', local: true, body, centre: body, sea: (tt) => -99, w0: tFall, w1: tFall + 1.3, width: 6.4 * S0, seed: 79, floor, xMax: 5.5 * S0,
      flow: (te) => ss(tFall, tFall + 0.1, te) * (0.35 + 0.65 * Math.exp(-(te - tFall) / 0.5)) * (1 - ss(tFall + 0.8, tFall + 1.3, te)),
      lipL: (u, j, o) => { o[0] = (u * 2 - 1) * 3.2 * S0; o[1] = FCY + 0.15; o[2] = FCZ + 0.1; },
      velL: (u, j, te, o) => { const k = 0.85 + 0.3 * hsh(u * 53 + 1); o[0] = (u * 2 - 1) * 0.6; o[1] = -1.2; o[2] = 3.2 * k; },
      sheet: { nx: 12, ny: 16, tauMax: 2.0, alpha: 0.75, white0: 0.5, breakAt: 0.7, k: 0.25, tear: 0.2 },
      parts: [SPRAY({ rate: 260, life: 1.2, drag: 1.5, alpha: 0.15, streak: 0.07 }), DROP({ rate: 220, life: 1.5, streak: 0.05, sizePow: 3 })] });
    for (const s of [-1, 1]) for (const z of [-10, -5, 0]) { const t1 = tg + 0.9;
      flows.push({ name: 'scupper', body, sea: seaTrack((tt) => { body(tt, _Q); return [_Q[0], _Q[2]]; }), centre: body, w0: t1, w1: t1 + 4, width: 0.6 * S0, seed: 90 + flows.length, inherit: 1, capUp: 3,
        flow: (te) => 0.8 * ss(t1, t1 + 0.5, te) * (1 - ss(t1 + 1.5, t1 + 4, te)),
        lipL: (u, j, o) => { o[0] = s * (A.hull ? A.hull.hbAt(A.hull.zAt ? (z + 20.8) / 42.2 : 0.5, A.deck) + 0.1 : 6.3) * S0; o[1] = (A.deck + 0.2) * S0; o[2] = (z + (u - 0.5) * 0.6) * S0; },
        velL: (u, j, te, o) => { o[0] = s * 1.8; o[1] = -0.2; o[2] = 0; },
        sheet: { nx: 3, ny: 12, tauMax: 1.6, alpha: 0.75, white0: 0.3, breakAt: 0.9, k: 0.4 }, parts: [DROP({ rate: 25 })] }); } }
  for (const F of flows) F.maxLife = Math.max(F.sheet ? F.sheet.tauMax : 0, ...F.parts.map((q) => q.life));

  // ---------------------------------------------------------------- hull-side slap spray (v25g): the bursts (makeSlap) as short flows
  // A burst: a torn sheet that climbs the planking and opens into streak drops and wind-blown spray (no mist puffs, FAILURE_MODES
  // 358). Strength Sn (0.1..1.6) sets the width along the side, the climb speed, the emission time and the amount (count ~ Sn^2),
  // so the many weak crossings throw a little and the few strong ones a lot. Not inherited from the hull: the water is the sea's.
  const HULL = A.hull || defaultAnchors().hull;   // galleon.js's waterAnchors carry no hull lines: take them from GALLEON
  // poses for the detector at its own rate (fleetAt costs ~14 us: a 60 Hz table for every ship would cost ~2 ms a frame), and 1 Hz
  // positions to pick the ships near the lens
  const slapPoses = new Map(), slapNear = new Map();
  const slapPose = (id) => { if (id < 0) return ashPose; let p = slapPoses.get(id); if (!p) { p = poseTable((tt) => fleetAt(id, tt), SLAP.dt); slapPoses.set(id, p); } return p; };
  const nearPose = (id) => { let p = slapNear.get(id); if (!p) { p = poseTable((tt) => fleetAt(id, tt), 1); slapNear.set(id, p); } return p; };
  const slapDet = HULL && opts.slap !== false ? makeSlap(HULL, slapPose, (id) => (id < 0 ? sc : FLEET[id].scale)) : null;
  const slapFlows = new WeakMap(), _sP = new Float64Array(7);
  function slapFlow(e, tier) { let FF = slapFlows.get(e); if (!FF) { FF = [null, null, null]; slapFlows.set(e, FF); } let F = FF[tier]; if (F) return F;
    if (tier === 2) {   // far detail: a low mist puff at the waterline and ~40 coarse spray streaks
      const Sn = clamp(e.strength / SLAP.sN, 0.3, 1.7), body = (tq, out) => { out.set(e.P); return out; }, sd = e.side, t0 = e.t, half = 1.5 + 1.5 * Sn, w1 = t0 + 0.25;
      F = { name: 'slap', body, centre: body, w0: t0 - 0.01, w1, width: 2 * half, seed: 31013 + (e.ship + 2) * 977 + Math.round(t0 * 40) * 31 + e.k, inherit: 0, sea: () => e.pos[1],
        flow: (te) => (0.6 + 0.4 * Math.min(1, Sn)) * ss(t0 - 0.01, t0 + 0.04, te) * (1 - ss(t0 + 0.12, w1, te)),
        lipL: (u, j, o) => { o[0] = e.lx + sd * 0.3; o[1] = e.h + 0.2; o[2] = e.lz + (u - 0.5) * 2 * half; },
        velL: (u, j, te, o) => { o[0] = sd * (1 + Sn); o[1] = 3 + 4 * Sn; o[2] = 0; },
        parts: [SPRAY({ rate: 180, life: 1.2, drag: 2.0, size: 0.3, sizePow: 2, streak: 0.1, spread: 1.2, alpha: 0.35, detach: 0.05 }),
          MIST({ rate: 24, life: 1.4, drag: 2.2, s0: 0.8, s1: 2.4, grow: 0.5, alpha: 0.3, vk: 0.25, rise: 0.15, spread: 0.6, detach: 0, prio: 1 })] };
      F.maxLife = 1.4; FF[2] = F; return F; }
    const Sn = clamp(e.strength / SLAP.sN * (tier ? (e.ship < 0 ? 1.5 : 1.35) : 1) * (e.ship < 0 ? 1.3 : 1), 0.1, 1.7), body = (tq, out) => { out.set(e.P); return out; }, sd = e.side, half = (0.7 + 1.3 * Sn) * (e.ship < 0 ? 1.8 : 1), t0 = e.t, amp = clamp(0.4 + 0.6 * Sn, 0.4, 1.4);
    const w1 = t0 + 0.08 + 0.16 * Sn, G = e.ship < 0 ? 1.8 : 1;   // her: 1.8x the size
    F = { name: 'slap', body, centre: body, sailCull: e.ship < 0, w0: t0 - 0.01, w1, width: 2 * half, seed: 30011 + (e.ship + 2) * 977 + Math.round(t0 * 40) * 31 + e.k, inherit: 0,
      sea: () => e.pos[1],
      flow: (te) => amp * ss(t0 - 0.01, t0 + 0.03, te) * (1 - ss(t0 + 0.03 + 0.06 * Sn, w1, te)),
      lipL: (u, j, o) => { o[0] = e.lx + sd * 0.15; o[1] = e.h + 0.3 * j; o[2] = e.lz + (u - 0.5) * 2 * half; },
      velL: (u, j, te, o) => { const k = 1 + 0.3 * Math.sin(u * 19 + t0 * 7), c = 1 - 0.45 * Math.abs(u * 2 - 1); o[0] = sd * (0.5 + 1.3 * Sn) * k * G; o[1] = (2.2 + 6 * Sn) * k * c * (G > 1 ? 1.3 : 1); o[2] = -0.4 * Sn; },
      sheet: null,   // v25j (Fable r5 B1): no coarse torn sheet (it tore into cards): fine drops, fine spray and a few low puffs instead
      // v25j (Fable r5 B1): fine water only: drops 1.0-2.2 cm half-width (a few up to 2x), 3x as many in place of the sheet; fine spray
      parts: [DROP({ rate: (e.ship < 0 ? 1400 : tier ? 1200 : 900) * G, life: 1.1, drag: 0.6, size: 0.010 + 0.008 * Math.min(1.5, Sn), white: 0.5, sizePow: 2, streak: 0.02, mb: true, spread: (0.4 + 0.5 * Sn) * G, detach: 0.1 }),
        SPRAY({ rate: (tier ? 1000 : 700) * G, life: 0.9, drag: 2.4, size: 0.03 + 0.02 * Math.min(1.5, Sn), sizePow: 2, streak: 0.035, mb: true, spread: (0.7 + 0.7 * Sn) * G, detach: 0.06, alpha: 0.18 })] };   // no mist near the lens: it piled into soft white clouds
    F.maxLife = 1.1; FF[tier] = F; return F; }
  // the bursts drawn at t: the SLAP.ships fleet ships nearest the lens within SLAP.range (faded over its last quarter), and her from b80
  const _sl = [];
  function slapActive(t, cam, fpx) { const out = []; if (!slapDet) return out; _sl.length = 0; const fp = fpx || 900;
    for (let i = 0; i < FLEET.length; i++) { const P = nearPose(i)(t, _sP); const d = cam ? Math.max(1, Math.hypot(P[0] - cam.x, P[1] - cam.y, P[2] - cam.z)) : 1; const pm = fp / d; if (pm >= SLAP.pxMin) _sl.push([d, i, pm]); }
    _sl.sort((a, b) => b[2] - a[2]); if (_sl.length > SLAP.ships) _sl.length = SLAP.ships;
    if (t >= BT(80)) { const P = ashPose(t, _sP); const d = cam ? Math.max(1, Math.hypot(P[0] - cam.x, P[1] - cam.y, P[2] - cam.z)) : 1; _sl.push([d, -1, Math.max(SLAP.pxFar, fp / d)]); }   // her, at any distance, never at far detail
    for (const [d, id, pm] of _sl) { const k = ss(SLAP.pxMin, SLAP.pxMin * 1.5, pm) * (id < 0 ? ss(BT(80), BT(80.5), t) : 1); if (k <= 0.004) continue;
      const nk = id < 0 ? 1 : 1 - ss(SLAP.near - 10, SLAP.near + 10, d), tier = nk > 0.5 ? 1 : pm < SLAP.pxFar ? 2 : 0;   // v25h: the hull next to the lens: more and bigger bursts; v25i: far detail
      for (const e of slapDet.events(id, t - SLAP.life - 0.3, t + 0.02, tier === 1 ? true : tier === 2 ? 'far' : false)) { if (e.near && nk <= 0.004) continue; const F = slapFlow(e, tier); F.vk = k * (e.near ? nk : 1); out.push(F); } }
    return out; }

  // ---------------------------------------------------------------- evaluation
  const _PA = new Float64Array(7), _PB = new Float64Array(7), _RA = new Float64Array(7), _RB = new Float64Array(7), _Pn = new Float64Array(7), _l = [0, 0, 0], _v = [0, 0, 0], _p = [0, 0, 0, 1], _H = [0, 0, 0], _T = [0, 0, 0];
  const STREAK = opts.streak ?? 1 / 60; const FR = new Float32Array(64);
  const SH = 0.5 / 30;   // v25c (Fable r5 B1): the film's 180-degree shutter at 30 fps; a part with mb: its streak is the drop's path over ONE temporal sample, so
  // the frame's N copies of it join into the true path seen from the moving lens. Its own streak over the whole shutter, copied N times
  // along the lens's sweep, stacked into flat parallelogram cards (flank, bow at 20-24 samples).
  // the launch state of the parcel (i across, j a second free parameter) emitted at te; PA, PB: the body's pose at te and te - 1/60
  function parcel(F, i, j, te, oP, oV) { oP[3] = 1; if (F.local) { F.lipL(i, j, oP); F.velL(i, j, te, oV); return; } parcelP(F, i, j, te, F.body(te, _PA), F.body(te - PDT, _PB), oP, oV); }
  function parcelP(F, i, j, te, PA, PB, oP, oV) {
    oP[3] = 1;
    if (F.local) { F.lipL(i, j, oP); F.velL(i, j, te, oV); return; }
    if (F.lipW) { F.lipW(i, j, te, PA, oP); F.velW(i, j, te, PA, PB, oV); return; }
    F.lipL(i, j, _l); xform(PA, _l[0], _l[1], _l[2], oP); F.velL(i, j, te, _v); xform(PA, _v[0], _v[1], _v[2], oV, 0, 0);
    if (F.inherit) { xform(PB, _l[0], _l[1], _l[2], _w);
      oV[0] += (oP[0] - _w[0]) / PDT * F.inherit; oV[1] += clamp((oP[1] - _w[1]) / PDT, -4, F.capUp ?? 5) * F.inherit; oV[2] += (oP[2] - _w[2]) / PDT * F.inherit; }
  }
  // sheets: nx x ny of the flow's grid at full size; far away the grid coarsens with its size on screen (texture coordinates are in
  // metres and parcel time, so the pattern does not change, only the smoothness of the surface)
  function evalSheet(F, t, seaRef, Pn, pxm, gV, fmax, vis = 1) {
    const S = F.sheet; const tA = Math.max(F.w0, t - S.tauMax), tB = Math.min(F.w1, t); if (tB - tA < 0.02) return;
    const rr = (pxm > 0 ? clamp(pxm * F.width / (16 * (S.nx - 1)), 0.2, 1) : 1) * gV, rf = clamp(fmax * 1.6, 0.35, 1);   // thin, far or many: coarser
    const nx = Math.max(3, Math.round((S.nx - 1) * rr) + 1), ny = Math.max(5, Math.round((S.ny - 1) * Math.max(rr, 0.4) * rf) + 1); let any = false;
    for (let k = 0; k < ny; k++) { FR[k] = F.flow(tB - (tB - tA) * k / (ny - 1)); if (FR[k] > 0.01) any = true; }
    if (!any) return; const b = sheets.alloc(nx, ny); if (b < 0) return; const X = sheets.X, AA = sheets.A, BB = sheets.B; const sd = (F.seed * 0.1373) % 1;
    for (let k = 0; k < ny; k++) { const te = tB - (tB - tA) * k / (ny - 1), a = t - te, f = FR[k];
      const al = S.alpha * vis * clamp(f * 1.8) * (1 - ss(S.tauMax * 0.7, S.tauMax, a)) * (S.root ? ss(0.04, S.root, a) : 1); const br = clamp(0.55 * (1 - clamp(f)) + a / S.breakAt); const wh = clamp(S.white0 + 0.55 * br);
      const PA = F.body(te, _RA), PB = F.body(te - PDT, _RB);
      for (let i = 0; i < nx; i++) { const u = i / (nx - 1), v = b + k * nx + i, o = v * 3; parcelP(F, u, 0.5, te, PA, PB, _p, _v); let fl = 0;
        let zc = 1; if (F.local) { fly(_p, _v, S.k, 0, 0, a, _H); if (Math.abs(_H[0]) > F.xMax) _H[0] = Math.sign(_H[0]) * F.xMax; const fy = F.floor(_H[0], _H[2]) + 0.06; if (_H[1] < fy) { _H[1] = fy; fl = 1; } if (F.zMax != null && _H[2] > F.zMax) zc = 0; xform(Pn, _H[0], _H[1], _H[2], X, o); }
        else { fly(_p, _v, S.k, WX, WZ, a, X, o); if (X[o + 1] < seaRef - 2) X[o + 1] = seaRef - 2; }
        const cut = zc * (F.sailCull && caught(F, Pn, X[o], X[o + 1], X[o + 2]) ? 0 : 1);   // v25g: the sail cloth takes it
        AA[v * 4] = u * F.width; AA[v * 4 + 1] = te; AA[v * 4 + 2] = u; AA[v * 4 + 3] = al * _p[3] * cut; BB[v * 4] = clamp(wh + 0.3 * fl); BB[v * 4 + 1] = br; BB[v * 4 + 2] = sd; BB[v * 4 + 3] = S.tear ? a / S.tear : 99; } }
  }
  // particles of one kind of one flow. keep (0..1]: the share drawn (budget x on-screen size), alpha scaled up to conserve the light.
  // Thinning is monotone: particle j has a threshold u_j uniform in (0, 1], built from its index's trailing zeros and its hash, and is
  // drawn while u_j < keep x flow(te); so only indices that are multiples of 2^L can pass when keep is small, and the loop steps over
  // the rest (the cost follows what is drawn, not the emission rate), and a change of keep fades particles in or out one at a time.
  function evalParts(F, Q, qi, t, seaRef, Pn, wl, keep, fmax, vis) {
    const tA = Math.max(F.w0, t - Q.life), tB = Math.min(F.w1, t); if (tB <= tA) return; const R = Q.rate;
    const acc = Math.min(1, fmax * keep); if (acc <= 1e-4) return;
    const j0 = Math.max(0, Math.floor((tA - F.w0) * R)), j1 = Math.floor((tB - F.w0) * R); const wx = F.local ? wl[0] : WX, wz = F.local ? wl[2] : WZ;
    const L = Math.min(20, Math.max(0, Math.floor(Math.log2(1 / acc)) - 1)), step = 1 << L; const comp = Math.min(1 / keep, Q.k === 'mist' ? 1.7 : Q.k === 'spray' ? 2.5 : 5);
    for (let j = Math.ceil(j0 / step) * step; j <= j1; j += step) {
      rseed(F.seed * 7919 + qi * 1000003 + j * 104729); const r = rnd; const tz = j === 0 ? 24 : 31 - Math.clz32(j & -j); const u0 = Math.pow(2, -tz - 1) * (1 + r());
      if (u0 >= acc) continue;
      const te = F.w0 + (j + r()) / R, a = t - te; if (a < 0 || a > Q.life) continue;
      const f = F.flow(te); if (u0 >= Math.min(1, f) * keep) continue;
      const ui = r(); parcel(F, F.uPow ? Math.pow(ui, F.uPow) : ui, r(), te, _p, _v); /* uPow: crowded toward the lip's start (the cutwater) */ if (_p[3] < 1 && r() > _p[3]) continue; const jt = 1 + (r() - 0.5) * 2 * (Q.vj || 0); const vk = Q.vk || 1;
      _v[0] = (_v[0] * jt + rgauss() * Q.spread) * vk; _v[1] = (_v[1] * jt + rgauss() * Q.spread) * vk; _v[2] = (_v[2] * jt + rgauss() * Q.spread) * vk;
      const det = Q.detach * r();
      if (Q.k === 'mist') { fly(_p, _v, Q.drag, wx, wz, a, _H); _H[1] += Q.rise * a; const sz = (Q.s0 + (Q.s1 - Q.s0) * (1 - Math.exp(-a / Q.grow))) * (0.75 + 0.5 * r()) * (1 + 0.3 * (comp - 1));
        const al = Q.alpha * vis * comp * ss(det, det + (Q.prio ? 0.08 : 0.4), a) * (1 - ss(0.35 * Q.life, Q.life, a)) * (0.6 + 0.4 * r()); if (_H[1] < seaRef - sz * 0.5) continue;
        if (F.local && F.zMax != null && _H[2] > F.zMax) continue;
        if (F.local) { xform(Pn, _H[0], _H[1], _H[2], _T); _H[0] = _T[0]; _H[1] = _T[1]; _H[2] = _T[2]; }
        if (F.sailCull && caught(F, Pn, _H[0], _H[1], _H[2])) continue;
        mist.push(_H[0], _H[1], _H[2], sz, r() * TAU + a * (r() - 0.5) * 0.4, a + r() * 20, r() * 40, Q.shade ?? 0.5, al); continue; }
      fly(_p, _v, Q.drag, wx, wz, a, _H); if (_H[1] < seaRef - 0.6) continue; if (F.local && (_H[1] < F.floor(_H[0], _H[2]) || (F.zMax != null && _H[2] > F.zMax))) continue;
      const skQ = Q.streak ?? STREAK, nS = globalThis.__cfSamples || 1, sk = Q.mb && nS > 1 ? Math.min(skQ, SH / nS) : skQ;
      fly(_p, _v, Q.drag, wx, wz, Math.max(0, a - sk), _T);   // streak: the drop's path over that time (falling cascades: long streaks)
      const spray = Q.k === 'spray', rs = r(); const sz = Q.size * (Q.sizePow ? Math.min(2, 0.3 + 2.4 * Math.pow(rs, Q.sizePow)) : 0.6 + 0.8 * rs) * (spray ? 1 + 0.6 * a : 1);   // sizePow: many fine, a few big (v25j: at most 2x)
      const al = Q.alpha * vis * comp * ss(det, det + 0.12, a) * (1 - ss(spray ? 0.15 * Q.life : 0.75 * Q.life, spray ? 0.7 * Q.life : Q.life, a));   // spray thins into the mist
      if (F.local) { xform(Pn, _H[0], _H[1], _H[2], _H); xform(Pn, _T[0], _T[1], _T[2], _T); }
      if (F.sailCull && caught(F, Pn, _H[0], _H[1], _H[2])) continue;   // v25g: the sail cloth takes it
      drops.push(_H[0], _H[1], _H[2], _T[0], _T[1], _T[2], sz, clamp(Q.white + 0.2 * r()), al);
    }
  }
  const stats = { ms: 0, drops: 0, mist: 0, verts: 0, quads: 0, flows: 0, gD: 1, gM: 1 };
  const BUD_D = opts.budgetDrops ?? 3900, BUD_M = opts.budgetMist ?? 380, BUD_V = opts.budgetVerts ?? 3600;   // v25g: + the slap bursts and the water the sail cloth takes
  const _c = new THREE.Color(); const ACT = [];
  function update(t, o = {}) {
    const t0 = performance.now();
    if (o.key) { if (o.key.dir) U.uKey.value.copy(o.key.dir).normalize(); if (o.key.color !== undefined) { _c.set(o.key.color); U.uKeyC.value.copy(_c).multiplyScalar(o.key.intensity ?? 2.4); } }
    const fl = o.flash; if (typeof fl === 'number') U.uFlashK.value = fl; else if (fl) { U.uFlashK.value = fl.intensity ?? fl.k ?? 0; if (fl.dir) U.uFlashDir.value.copy(fl.dir); } else U.uFlashK.value = 0;
    if (o.fog) { U.uFogC.value.copy(o.fog.color); U.uFogD.value = o.fog.density; }
    const DB = typeof window !== 'undefined' && window.__wfxDbg; U.uDbg.value = DB ? DB[0] : 0; U.uDbgK.value = DB ? DB[1] ?? 7 : 7;   // checks only
    if (o.amb) U.uAmb.value.set(o.amb); U.uNear.value = o.near ?? opts.near ?? 2.2; U.uClear.value = o.clear ?? opts.clear ?? 16;
    const C = o.camera; const cam = C ? (C.pos || C.position) : null;
    // the focal length in pixels at 1080 lines (LOD is resolution independent): a lens in mm (24 mm gate) or a THREE camera's fov
    const fpx = !C ? 0 : C.lens ? 45 * C.lens : C.fov ? 540 / Math.tan(C.fov * Math.PI / 360) : 0;
    drops.n = 0; mist.n = 0; sheets.nv = 0; sheets.ni = 0;
    // pass 1: what is active, how big it is on screen, its flow bound, what its particles would cost
    let estD = 0, estM = 0, estV = 0, nA = 0;
    const ONLY = DB && DB[2];   // checks only: draw only the flows with these names
    const SLF = slapActive(t, cam, fpx); const ALL = SLF.length ? flows.concat(SLF) : flows;
    for (const F of ALL) {
      if (t < F.w0 || t > F.w1 + F.maxLife) continue; if (ONLY && !ONLY.includes(F.name)) continue; if ((F.vis ? F.vis(t) : 1) * (F.vk ?? 1) <= 0.004) continue;
      const Pn = F.body(t, F._Pn || (F._Pn = new Float64Array(7))); let pxm = 0;
      if (cam) { const d = Math.max(1, Math.hypot(Pn[0] - cam.x, Pn[1] - cam.y, Pn[2] - cam.z)); if (d > 3000) continue; pxm = fpx / d; }
      const tA = Math.max(F.w0, t - F.maxLife), tB = Math.min(F.w1, t); let fmax = 0; for (let k = 0; k <= 12; k++) fmax = Math.max(fmax, F.flow(tA + (tB - tA) * k / 12));
      fmax = Math.min(1, fmax * 1.3 + 0.02); if (fmax <= 0.021 && t > F.w1 + (F.sheet ? F.sheet.tauMax : 0)) continue;
      const A2 = ACT[nA++] || (ACT[nA - 1] = { keep: [] }); A2.F = F; A2.pxm = pxm; A2.fmax = fmax;
      if (F.sheet) { const rr = pxm > 0 ? clamp(pxm * F.width / (16 * (F.sheet.nx - 1)), 0.2, 1) : 1; estV += Math.max(3, (F.sheet.nx - 1) * rr + 1) * Math.max(5, (F.sheet.ny - 1) * Math.max(rr, 0.4) * clamp(fmax * 1.6, 0.35, 1) + 1); }
      F.parts.forEach((Q, qi) => { const sk = Q.k === 'mist' || !pxm ? 1 : clamp(Q.size * pxm / 0.85, 0.1, 1); A2.keep[qi] = sk;
        const n = Q.rate * Math.max(0, Math.min(tB, t) - Math.max(F.w0, t - Q.life)) * fmax * sk; if (Q.k === 'mist') { if (!Q.prio) estM += n; } else estD += n; });
    }
    const gD = Math.min(1, BUD_D / Math.max(1, estD)), gM = Math.min(1, BUD_M / Math.max(1, estM)), gV = Math.min(1, Math.sqrt(BUD_V / Math.max(1, estV)));
    // pass 2
    for (let n = 0; n < nA; n++) { const { F, pxm, fmax, keep } = ACT[n]; const Pn = F._Pn; const seaRef = F.sea(t);
      let wl = null; if (F.local) { F.body(t - PDT, _PB); const vx = (Pn[0] - _PB[0]) / PDT, vz = (Pn[2] - _PB[2]) / PDT;
        const q = [0, 0, 0, -Pn[3], -Pn[4], -Pn[5], Pn[6]]; wl = [0, 0, 0]; xform(q, WX - vx, 0, WZ - vz, wl, 0, 0); }
      const vis = (F.vis ? F.vis(t) : 1) * (F.vk ?? 1);
      if (F.sheet) evalSheet(F, t, seaRef, Pn, pxm, gV, fmax, vis);
      F.parts.forEach((Q, qi) => evalParts(F, Q, qi, t, seaRef, Pn, wl, keep[qi] * (Q.k === 'mist' ? (Q.prio ? 1 : gM) : gD), fmax, vis));
    }
    drops.end(); mist.end(); sheets.end();
    Object.assign(stats, { ms: performance.now() - t0, drops: drops.n, mist: mist.n, verts: sheets.nv, quads: sheets.ni / 6, flows: nA, gD, gM, gV, slaps: SLF.length });
    return stats;
  }
  const api = { group, update, stats, flows, slams, anchors: A, uniforms: U, sinks: { drops, mist, sheets }, slapEvents, slapActive, inSail };
  if (typeof window !== 'undefined') { window.__wfx = api; window.__slapCues = slapEvents; }   // debug handle for still-server variants (checks only); the slap cues for the mix
  return api;
}
