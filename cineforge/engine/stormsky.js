// CineForge — storm sky (v25, ASHEN RISING): a camera-centred dome that draws a gale sky per pixel, plus lightning, rain and mist.
//  - the deck: a volumetric cloud slab on a curved shell (earth radius), raymarched through a tileable 3D noise texture built in code
//    at load (Perlin-Worley shapes, Worley erosion): dark heavy bases with lumpy, wispy undersides, lighter where thin, self-shadowed
//    toward the key (3 light samples), forward-scattering silver at the edges facing the light, aerial perspective into the haze
//  - the break: a ragged gap low over the horizon toward the key (camera-relative, so every shot frames it the same), where the deck
//    thins and lifts and towering cumulonimbus stand against a pale bright sky; the key itself is a veiled glow (no disc: FM 150/198)
//  - scud: two low ragged layers racing downwind (wind x t), dark grey, silvered toward the break
//  - rain shafts: three curtains at 7, 12 and 19 km hanging from the cloud base, streaked and leaning downwind, none in the break
//  - haze: the horizon band is hazeColorAt(dir) (exported for the ocean and the fog), brighter toward the break
//  - lightning: flash { dir, intensity } lights the cloud from inside (bright core, soft falloff through the volume), the air and the
//    rain round it; lightningBolt() draws a branching bolt (seeded, pure in (seed, age)); placeBolt() puts it under the flash
// Pure function of (time, flash, sample index): the raymarch dither rotates with the engine's temporal sample (globalThis.__cfSample),
// so N samples integrate it smoothly instead of sparkling. Fog off, depth write off (DOF treats it as infinity), noBatch.
import * as THREE from 'three';
import { blueNoiseTexture } from './bluenoise.js';

const V3 = (a) => (a && a.isVector3 ? a.clone() : new THREE.Vector3(...a));

// ---------------------------------------------------------------- the 3D noise (64^3 RGBA8, tileable), built once per page
// R: Perlin-Worley (cloud shapes), G: Worley fbm 6/12/24, B: Worley fbm 12/24/48 (erosion), A: Perlin fbm 8/16/32
let NOISE = null;
export function stormNoise(N = 64) {
  if (NOISE) return NOISE;
  const t0 = performance.now();
  const hash = (x, y, z, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(s + 1, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  const md = (a, P) => ((a % P) + P) % P;
  const GR = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10); const L = (a, b, t) => a + (b - a) * t;
  const gcache = new Map();
  const grads = (P, s) => { const k = P * 1000 + s; if (gcache.has(k)) return gcache.get(k); const g = new Uint8Array(P * P * P);
    for (let i = 0; i < P * P * P; i++) g[i] = Math.floor(hash(i % P, Math.floor(i / P) % P, Math.floor(i / (P * P)), s) * 12); gcache.set(k, g); return g; };
  function perlin(x, y, z, P, s) {
    const G = grads(P, s); const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = fade(xf), v = fade(yf), w = fade(zf);
    const g = (i, j, k) => { const q = GR[G[md(xi + i, P) + P * (md(yi + j, P) + P * md(zi + k, P))]]; return q[0] * (xf - i) + q[1] * (yf - j) + q[2] * (zf - k); };
    return L(L(L(g(0, 0, 0), g(1, 0, 0), u), L(g(0, 1, 0), g(1, 1, 0), u), v), L(L(g(0, 0, 1), g(1, 0, 1), u), L(g(0, 1, 1), g(1, 1, 1), u), v), w);
  }
  const fcache = new Map();
  const feats = (P, s) => { const k = P * 1000 + s; if (fcache.has(k)) return fcache.get(k); const f = new Float32Array(P * P * P * 3);
    for (let i = 0; i < P * P * P; i++) { const a = i % P, b = Math.floor(i / P) % P, c = Math.floor(i / (P * P)); f[i * 3] = hash(a, b, c, s); f[i * 3 + 1] = hash(a, b, c, s + 17); f[i * 3 + 2] = hash(a, b, c, s + 31); }
    fcache.set(k, f); return f; };
  function worley(x, y, z, P, s) {
    const F = feats(P, s); const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let m = 9;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const cx = xi + i, cy = yi + j, cz = zi + k; const o = (md(cx, P) + P * (md(cy, P) + P * md(cz, P))) * 3;
      const dx = cx + F[o] - x, dy = cy + F[o + 1] - y, dz = cz + F[o + 2] - z; const d = dx * dx + dy * dy + dz * dz; if (d < m) m = d; }
    return 1 - Math.min(1, Math.sqrt(m));
  }
  const n3 = N * N * N; const raw = new Float32Array(n3 * 4);
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, w = z / N; const i = (x + N * (y + N * z)) * 4;
    const pf = perlin(u * 4, v * 4, w * 4, 4, 1) * 0.5 + perlin(u * 8, v * 8, w * 8, 8, 2) * 0.25 + perlin(u * 16, v * 16, w * 16, 16, 3) * 0.125 + perlin(u * 32, v * 32, w * 32, 32, 4) * 0.0625;
    const p01 = Math.min(1, Math.max(0, pf * 0.85 + 0.5));
    const w1 = worley(u * 4, v * 4, w * 4, 4, 5) * 0.625 + worley(u * 8, v * 8, w * 8, 8, 6) * 0.25 + worley(u * 16, v * 16, w * 16, 16, 7) * 0.125;
    raw[i] = (p01 - w1 + 1) / (2 - w1) * 0.5 + w1 * 0.5;                          // Perlin-Worley: billowy masses with soft fbm edges
    raw[i + 1] = worley(u * 6, v * 6, w * 6, 6, 8) * 0.625 + worley(u * 12, v * 12, w * 12, 12, 9) * 0.25 + worley(u * 24, v * 24, w * 24, 24, 10) * 0.125;
    raw[i + 2] = worley(u * 12, v * 12, w * 12, 12, 11) * 0.625 + worley(u * 24, v * 24, w * 24, 24, 12) * 0.25 + worley(u * 48, v * 48, w * 48, 48, 13) * 0.125;
    raw[i + 3] = perlin(u * 8, v * 8, w * 8, 8, 14) * 0.5 + perlin(u * 16, v * 16, w * 16, 16, 15) * 0.25 + perlin(u * 32, v * 32, w * 32, 32, 16) * 0.125;
  }
  const data = new Uint8Array(n3 * 4);
  for (let c = 0; c < 4; c++) { let lo = 1e9, hi = -1e9; for (let i = c; i < n3 * 4; i += 4) { lo = Math.min(lo, raw[i]); hi = Math.max(hi, raw[i]); }
    for (let i = c; i < n3 * 4; i += 4) data[i] = Math.round(255 * (raw[i] - lo) / (hi - lo)); }
  const tex = new THREE.Data3DTexture(data, N, N, N); tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping; tex.generateMipmaps = false; tex.unpackAlignment = 1; tex.needsUpdate = true;
  NOISE = tex; NOISE.userData.ms = performance.now() - t0; return NOISE;
}

const VS = /* glsl */`varying vec3 vDir; void main(){ vDir = (modelMatrix * vec4(position, 0.0)).xyz; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;

const FS = /* glsl */`
precision highp float; precision highp sampler3D;
uniform sampler3D uNoise;
uniform vec3 uCam, uKey, uKeyCol, uWind, uScudWind, uHaze, uHazeKey, uZen, uSea, uAmb, uFlashDir, uFlashCol, uBaseCol;
uniform vec2 uKeyH;
uniform sampler2D uBlue; uniform vec2 uBlueOff; uniform float uSampleN;
uniform float uTime, uCover, uDark, uExposure, uBase, uTop, uBreak, uBreakFollow, uSample, uSteps, uFlash, uScud, uRain, uHazeDist, uTowers, uSigma, uSun, uFlashAlt, uVeil, uBanks;
varying vec3 vDir;
#define RE 6371000.0
float remap(float x, float a, float b, float c, float d){ return c + (x - a)/(b - a)*(d - c); }
float hgP(float c, float g){ float g2 = g*g; return (1.0 - g2)/pow(max(1.0 + g2 - 2.0*g*c, 1e-4), 1.5); }   /* HG normalised so that isotropic = 1 */
vec4 N3(vec3 p){ return texture(uNoise, p); }
/* the horizon haze: grey-blue, brighter and warmer toward the break (hazeColorAt in JS is the same formula) */
vec3 hazeCol(vec3 d){ float k = max(dot(d.xz, uKeyH), 0.0); return uHaze + uHazeKey*(0.55*pow(k, 3.0) + 0.9*pow(k, 14.0) + 1.1*pow(k, 6.0)*exp(-max(d.y, 0.0)*40.0)); }   /* k = cos(el) cos(daz): smooth at the zenith */
/* the sky behind the clouds: haze at the horizon to a grey-blue zenith; the veiled key: a burning core melting into a wide halo */
vec3 skyBg(vec3 d){ float el = max(d.y, 0.0); vec3 c = mix(hazeCol(d), uZen, smoothstep(0.0, 0.5, el));
  float k = max(dot(d, uKey), 0.0);
  c += uKeyCol*uSun*(0.07*pow(k, 4.0) + 0.24*pow(k, 14.0) + 0.34*pow(k, 50.0) + 0.3*pow(k, 260.0));   /* a bright region; the veil shapes it */
  return c; }
/* the break: 0 under the deck, 1 in the gap; s = distance along the key's heading (camera-relative), edge ragged along its length */
float breakS(vec2 xz){ vec2 r = xz - uCam.xz*uBreakFollow; float s = dot(r, uKeyH); float pr = dot(r, vec2(-uKeyH.y, uKeyH.x));
  float n = N3(vec3(pr/11000.0, 0.71, 0.29 + uTime*0.0004)).a; return s + (n - 0.5)*3600.0; }
float brkOf(float s){ return smoothstep(uBreak - 1200.0, uBreak + 3200.0, s); }
/* the gap is a window round the key's azimuth (about +-40 degrees), not a band across the whole forward sky */
float brkAt(vec2 xz, out float s){ s = breakS(xz); vec2 r = xz - uCam.xz*uBreakFollow; float pr = abs(dot(r, vec2(-uKeyH.y, uKeyH.x)));
  return brkOf(s)*smoothstep(0.95, 0.55, pr/max(s, 1.0)); }
/* the high veil: thin altostratus bands at 5.2 km crossing in front of the key, drifting across it; light through their ragged gaps,
   silver at their thin edges (no round shape survives: FM 150/198) */
vec4 veil(vec3 ro, vec3 d){
  if(uVeil <= 0.0) return vec4(0.0);
  float t = min((5200.0 - ro.y)/max(d.y, 0.03), 120000.0);
  vec2 bd = vec2(uKeyH.y, -uKeyH.x);
  vec2 xz = ro.xz*0.3 + d.xz*t - bd*uTime*14.0;
  vec2 a = vec2(dot(xz, bd)/24000.0, dot(xz, uKeyH)/10000.0);
  float lod = 1.0 - smoothstep(0.05, 0.2, length(fwidth(a))*3.0);
  float n = N3(vec3(a.x, 0.83, a.y)).r*0.66 + mix(0.5, N3(vec3(a.x*3.1 + 0.3, 0.27, a.y*2.6)).g, lod)*0.34;
  float op = smoothstep(0.42, 0.8, n)*uVeil*smoothstep(0.03, 0.14, d.y);
  float edge = op*(1.0 - op)*4.0;
  float k = max(dot(d, uKey), 0.0);
  vec3 c = uAmb*uBaseCol*0.55 + uKeyCol*uSun*(0.18*pow(k, 5.0) + 0.9*pow(k, 40.0))*(0.35 + 1.4*edge);
  return vec4(c, op*0.94);
}
/* distant cloud banks on the horizon (40-80 km): two layers in azimuth, lumpy tops silvered toward the key, hazed */
vec4 banks(vec3 ro, vec3 d, vec3 hz){
  if(uBanks <= 0.0 || d.y > 0.1 || d.y < -0.003) return vec4(0.0);
  float el = asin(d.y); float ph = atan(d.x, -d.z); float fe = max(fwidth(el), 1e-5);
  float kz = max(dot(normalize(d.xz + vec2(1e-6)), uKeyH), 0.0); vec4 acc = vec4(0.0);
  for(int k = 1; k >= 0; k--){
    float fk = float(k); float r = 2.2 + fk*1.6;
    vec3 cq = vec3(cos(ph)*r*0.5 + 0.5, 0.45 + 0.2*fk, sin(ph)*r*0.5 + 0.5);
    float n0 = N3(cq).r; float hTop = (0.004 + 0.05*n0*n0)*(fk > 0.5 ? 1.0 : 0.65) + (N3(vec3(cq.x*5.0, 0.11 + fk*0.3, cq.z*5.0)).g - 0.5)*0.007;
    float inside = smoothstep(hTop + fe, hTop - fe*1.5, el);
    if(inside <= 0.0) continue;
    float tex = N3(vec3(cos(ph)*r*4.0, el*18.0 + fk*0.5, sin(ph)*r*4.0)).r;
    float rim = exp(-max(hTop - el, 0.0)/0.003);
    vec3 c = mix(uBaseCol*uAmb*0.4, hz, 0.45 + 0.2*fk)*(0.75 + 0.5*tex) + uKeyCol*uSun*pow(kz, 10.0)*rim*(0.9 - 0.3*fk);
    float sx; float open = brkAt(ro.xz + normalize(d.xz + vec2(1e-6))*9000.0, sx);
    float a = inside*(0.35 + 0.6*open)*uBanks;
    acc.rgb = acc.rgb*(1.0 - a) + c*a; acc.a = acc.a + a*(1.0 - acc.a);
  }
  return acc;
}
/* cloud envelope at a column: x = coverage, y = top altitude, z = base altitude (rolls and sags of the base) */
vec3 envelope(vec2 w, float brk){
  vec4 tw = N3(vec3(w.x/30000.0, 0.53, w.y/30000.0));
  float tow = uTowers*smoothstep(0.3, 0.9, brk)*smoothstep(0.5, 0.85, tw.r);
  vec4 big = N3(vec3(w.x/9000.0, 0.17, w.y/9000.0));
  float cov = uCover*mix(0.62, 1.18, smoothstep(0.2, 0.8, big.a))*(1.0 - 0.58*brk);
  cov = max(cov, 0.78*smoothstep(0.0, 0.3, tow));
  vec2 wd = normalize(uWind.xz + vec2(1e-5)); float rl = dot(w, wd)/2300.0 + big.r*2.2;
  float base = uBase + (big.g - 0.5)*520.0 + (tw.a - 0.5)*300.0 + brk*350.0 + sin(rl*6.2831853)*120.0*(1.0 - brk);   /* rolls across the wind */
  float top = max(mix(uTop, base + 800.0, brk), base + sqrt(tow)*(5200.0 + 2400.0*tw.g));
  return vec3(cov, top, base); }
/* density at a point (alt above sea level, w = wind-shifted xz), detail erosion if det */
float dens(vec2 w, float alt, vec3 env, float det, out float hf){
  hf = clamp((alt - env.z)/(env.y - env.z), 0.0, 1.0);
  if(alt < env.z - 260.0 || alt > env.y) return 0.0;
  vec3 q = vec3(w.x, alt, w.y);
  vec4 n = N3(q/4600.0);
  float lump = (n.a - 0.5)*340.0 + (n.g - 0.5)*160.0;              /* lumpy, sagging base (no clean sheet) */
  float hg = smoothstep(-0.12, 0.08, (alt + lump - env.z)/max(env.y - env.z, 1.0))*smoothstep(1.0, 0.8, hf);
  float lowf = n.g*0.625 + n.b*0.25 + n.a*0.125;
  float b = remap(n.r, lowf - 1.0, 1.0, 0.0, 1.0)*hg;
  b = clamp(remap(b, 1.0 - env.x, 1.0, 0.0, 1.0), 0.0, 1.0)*env.x;
  if(b <= 0.002 || det < 0.5) return b;
  vec4 e = N3(q/720.0 + vec3(0.0, uTime*0.0011, 0.0));
  float de = e.b*0.65 + e.g*0.35;
  if(det > 1.5){ vec4 f = N3(q/210.0 + vec3(uTime*0.006, 0.0, 0.0)); de = de*0.68 + (f.b*0.6 + f.g*0.4)*0.32; }   /* the fine octave, near only */
  float m = mix(1.0 - de, de, clamp(hf*5.0, 0.0, 1.0));        /* wispy, torn bases; billowy tops */
  return clamp(remap(b, m*0.5, 1.0, 0.0, 1.0), 0.0, 1.0);
}
/* the cloud volume along the ray: rgb = in-scattered light (hazed), a = transmittance */
vec4 clouds(vec3 ro, vec3 d, float dith, vec3 hz, vec3 fpos){
  vec3 oc = vec3(0.0, RE + ro.y, 0.0); float b = dot(oc, d); float c0 = dot(oc, oc);
  float rb = RE + uBase - 560.0, rt = RE + max(uTop + 300.0, uBase + uTowers*7900.0);
  float t0 = -b + sqrt(max(b*b - c0 + rb*rb, 0.0)), t1 = -b + sqrt(max(b*b - c0 + rt*rt, 0.0));
  t1 = min(t1, t0 + 70000.0); t1 = min(t1, 150000.0);
  /* fixed per frame: a step count that varies with the view direction draws rings. v25b (Fable r3 N2): the dither is stratified over
     the frame's temporal samples, so a frame with few samples (a slow camera: 4) marches more steps, keeping steps x samples >= 8 x uSteps */
  float sN = floor(min(96.0, uSteps*max(1.0, 8.0/max(uSampleN, 1.0)))); int N = int(sN); float iN = 1.0/sN;
  vec3 col = vec3(0.0); float T = 1.0;
  float cth = dot(d, uKey); float ph = mix(hgP(cth, 0.6), hgP(cth, -0.2), 0.4)*0.3;
  /* steep rays (looking up) barely move in xz: the gap fields are interpolated between the ray's ends instead of fetched per step
     (blended in over d.y 0.3-0.4, so no ring where the method changes) */
  float steep = smoothstep(0.3, 0.4, d.y); float tm = min(t1, t0 + 6000.0); float sq;
  vec3 gA = vec3(0.0), gB = vec3(0.0);
  if(steep > 0.0){ vec2 xa = ro.xz + d.xz*t0, xb = ro.xz + d.xz*tm;
    gA = vec3(brkAt(xa, sq), brkAt(xa + uKeyH*2600.0, sq), brkAt(xa + uKeyH*4000.0, sq));
    gB = vec3(brkAt(xb, sq), brkAt(xb + uKeyH*2600.0, sq), brkAt(xb + uKeyH*4000.0, sq)); }
  for(int i = 0; i < 96; i++){
    if(i >= N) break;
    /* steps crowd toward the entry (the deck) and widen through the towers above: x^1.7 */
    float x0 = float(i)*iN, x1 = x0 + iN, xs = x0 + dith*iN;
    float t = t0 + (t1 - t0)*pow(xs, 1.7); float dt = (t1 - t0)*(pow(x1, 1.7) - pow(x0, 1.7));
    vec3 pe = oc + d*t; float alt = length(pe) - RE;
    vec2 xz = ro.xz + d.xz*t; vec2 w = xz - uWind.xz*uTime;
    vec3 g = mix(gA, gB, clamp((t - t0)/max(tm - t0, 1.0), 0.0, 1.0));
    float s; float brk = steep < 1.0 ? mix(brkAt(xz, s), g.x, steep) : g.x;
    vec3 env = envelope(w, brk);
    if(alt > env.y || alt < env.z - 260.0) continue;
    float hf; float den = dens(w, alt, env, t < 26000.0 ? (t < 4000.0 ? 2.0 : 1.0) : 0.0, hf);
    if(den <= 0.002) continue;
    float sig = den*uSigma;
    /* the key only reaches cloud near and in the gap (the deck shades the rest); thin edges facing it burn silver */
    float sk; float kv = steep < 1.0 ? mix(brkAt(xz + uKeyH*2600.0, sk), g.y, steep) : g.y;
    float keyVis = mix(0.02, 1.0, smoothstep(0.0, 0.85, kv));
    float gapAhead = steep < 1.0 ? mix(brkAt(xz + uKeyH*4000.0, sk), g.z, steep) : g.z;
    /* toward the key: three light samples (150, 450, 1100 m), skipped where the deck shades the key anyway */
    float Tl = 0.0;
    if(keyVis > 0.05){ float tl = 0.0; vec3 lk = uKey;
      for(int j = 0; j < 3; j++){ float dl = j == 0 ? 150.0 : (j == 1 ? 450.0 : 1100.0); float sl = j == 0 ? 300.0 : (j == 1 ? 450.0 : 800.0);
        float h2; tl += dens(w + lk.xz*dl, alt + lk.y*dl, env, 0.0, h2)*sl; }
      Tl = exp(-tl*uSigma*0.4); }
    /* skylight from above (thin parts glow, thick rolls stay dark) */
    float h3; float tu = dens(w, alt + 120.0, env, 1.0, h3)*260.0 + dens(w, alt + 600.0, env, 0.0, h3)*1100.0;
    float Tu = exp(-tu*uSigma*0.045);
    /* light from the gap under the deck: low and nearly level from the key's azimuth, lights the faces of the rolls that look at it */
    vec3 du = normalize(vec3(uKeyH.x, 0.06, uKeyH.y));
    float tb = dens(w + du.xz*120.0, alt + du.y*120.0, env, 1.0, h3)*240.0 + dens(w + du.xz*520.0, alt + du.y*520.0, env, 0.0, h3)*900.0;
    float Tb = exp(-tb*uSigma*0.13)*(1.0 - smoothstep(0.0, 0.5, hf));
    float powder = 1.0 - exp(-sig*900.0);
    vec3 Lk = uKeyCol*keyVis*(Tl*ph + 0.12*pow(Tl, 0.3))*mix(0.5, 1.0, powder);
    vec3 La = uAmb*((0.05 + 0.75*Tu*mix(0.3, 1.0, hf))*(1.0 - uDark*0.55) + 0.12*keyVis) + uHazeKey*Tb*(0.12 + 0.9*gapAhead);
    /* the flash: from inside the cloud */
    vec3 Lf = vec3(0.0);
    if(uFlash > 0.001){
      /* the flash lights the cloud's interior through the cloud itself (two shadow samples toward the channel), spreading along the
         layer rather than as a ball; thin, torn parts glow brightest; the channel under the base lights the bases round it */
      vec3 tf = fpos - vec3(xz.x, alt, xz.y); float dF = length(tf); vec3 df = tf/max(dF, 1.0);
      float dA = length(vec3(tf.x, tf.y*2.4, tf.z));
      float s1 = min(dF*0.3, 260.0), s2 = min(dF*0.7, 900.0);
      float tfd = dens(w + df.xz*s1, alt + df.y*s1, env, 1.0, h3)*s1*1.6 + dens(w + df.xz*s2, alt + df.y*s2, env, 0.0, h3)*(s2 - s1);
      float Tf = exp(-tfd*uSigma*0.08);
      Lf = uFlashCol*uFlash*((7.0*exp(-dA/900.0)*Tf + 1.3*exp(-dA/3400.0)*(0.25 + 0.75*Tf) + 0.12*exp(-dA/9000.0))*(0.3 + 1.4*(1.0 - den))
         + 2.6*exp(-length(tf.xz)/1900.0)*pow(1.0 - hf, 3.0)*(1.0 - smoothstep(0.0, 260.0, alt - env.z)));
    }
    vec3 L = (Lk + La)*uBaseCol + Lf;
    L = mix(L, hz, 1.0 - exp(-t/(uHazeDist*(1.0 + 1.5*brk))));
    float st = exp(-sig*dt);
    col += T*L*(1.0 - st); T *= st;
    if(T < 0.025) break;
  }
  return vec4(col, T);
}
/* rain shafts: three curtains hanging from the cloud base (7, 12, 19 km), streaked, leaning downwind; returns rgb, a */
vec4 rainShafts(vec3 ro, vec3 d, vec3 hz){
  if(uRain <= 0.0 || d.y < -0.004) return vec4(0.0);
  float ph = atan(d.x, -d.z); vec2 dh = normalize(d.xz + vec2(1e-5)); vec4 acc = vec4(0.0);
  float lean = dot(dh, vec2(-uWind.z, uWind.x))/max(length(uWind.xz), 1e-3);   /* screen-space lean of the streaks */
  for(int k = 0; k < 3; k++){
    float D = k == 0 ? 7000.0 : (k == 1 ? 12000.0 : 19000.0); float fk = float(k);
    float elB = atan((uBase - ro.y)/D); float el = asin(clamp(d.y, -1.0, 1.0));
    float v = el/elB; if(v > 1.08) continue;
    float sx; float brk = brkAt(ro.xz + dh*D, sx);
    float r = 1.6 + fk*0.9; float drift = uTime*0.0035*(1.0 + fk*0.3);
    vec3 cq = vec3(cos(ph + drift)*r*0.5 + 0.5, fk*0.31 + 0.1, sin(ph + drift)*r*0.5 + 0.5);
    float m = smoothstep(0.5, 0.72, N3(cq).a)*(1.0 - brk);
    if(m <= 0.0) continue;
    float a2 = ph + drift + (1.0 - v)*0.035*lean;
    float streak = N3(vec3(cos(a2)*r*6.0, v*0.25 + fk*0.2 - uTime*0.02, sin(a2)*r*6.0)).g;
    float den = m*smoothstep(1.06, 0.82, v)*(0.55 + 0.45*streak)*(0.75 + 0.25*(1.0 - v))*smoothstep(-0.25, 0.1, v);
    float a = clamp(den*0.62*uRain, 0.0, 0.85);
    vec3 c = mix(hz, uBaseCol*uAmb*0.55, 0.35 - 0.1*fk) + uFlashCol*uFlash*0.25*pow(max(dot(d, uFlashDir), 0.0), 6.0);
    c = mix(c, hz, 1.0 - exp(-D/uHazeDist));
    acc.rgb = acc.rgb*(1.0 - a) + c*a; acc.a = acc.a + a*(1.0 - acc.a);
  }
  return acc;
}
/* scud: two ragged low layers racing downwind; returns rgb, a */
vec4 scud(vec3 ro, vec3 d, vec3 hz, float brkHere){
  if(uScud <= 0.0 || d.y < 0.004) return vec4(0.0);
  vec4 acc = vec4(0.0);
  vec2 wd = normalize(uScudWind.xz + vec2(1e-5)); vec2 wp = vec2(-wd.y, wd.x);
  for(int k = 1; k >= 0; k--){
    float alt = k == 0 ? 360.0 : 560.0; float t = (alt - ro.y)/d.y; if(t > 30000.0) continue;
    vec2 xz = ro.xz + d.xz*t - uScudWind.xz*uTime*(k == 0 ? 1.0 : 0.8);
    vec2 a2 = vec2(dot(xz, wd)/3200.0, dot(xz, wp)/900.0);        /* streaked along the wind */
    float fp = length(fwidth(a2));
    float n = N3(vec3(a2.x, 0.13 + 0.4*float(k), a2.y)).r*0.6;
    float lod = 1.0 - smoothstep(0.12, 0.35, fp*3.0);
    n += (N3(vec3(a2.x*3.1, 0.61 + 0.3*float(k), a2.y*3.1)).b - 0.5)*0.4*lod + 0.2*0.4*(1.0 - lod) + 0.08;
    float cov = uScud*(1.0 - 0.7*brkHere);
    float den = smoothstep(1.0 - cov, 1.0 - cov + 0.38, n);
    float thin = 1.0 - smoothstep(1.0 - cov, 1.0 - cov + 0.45, n);
    vec3 c = uBaseCol*uAmb*(0.2 + 0.06*float(k))*(1.0 - uDark*0.4)*(0.8 + 0.5*thin);
    c += uKeyCol*pow(max(dot(d, uKey), 0.0), 6.0)*(0.25 + 1.6*thin)*0.55;
    c += uFlashCol*uFlash*(0.15 + 1.2*pow(max(dot(d, uFlashDir), 0.0), 8.0));
    c = mix(c, hz, 1.0 - exp(-t/(uHazeDist*0.8)));
    float a = den*0.72*exp(-t/26000.0)*smoothstep(0.004, 0.03, d.y);
    acc.rgb = acc.rgb*(1.0 - a) + c*a; acc.a = acc.a + a*(1.0 - acc.a);
  }
  return acc;
}
void main(){
  vec3 d = normalize(vDir); vec3 ro = uCam;
  vec3 hz = hazeCol(d);
  /* v25b (Fable r2): the march's dither is blue noise, fixed within the frame and stratified over the frame's temporal samples,
     so the N steps x the frame's samples act as one regular march of N*samples steps. What remains is an even fine grain:
     no lattice (interleaved gradient noise) and no salt (white noise): FAILURE_MODES 354 */
  float bn = texture(uBlue, (floor(gl_FragCoord.xy) + uBlueOff + 0.5)/64.0).r;
  float dith = fract(bn + uSample/max(uSampleN, 1.0));
  vec3 fdir = normalize(uFlashDir); vec3 fpos = ro + fdir*((uFlashAlt - ro.y)/max(fdir.y, 0.04));
  vec3 col;
  if(d.y > -0.002){
    vec4 cl = clouds(ro, d, dith, hz, fpos);
    vec3 bg = skyBg(d);
    vec4 vv = veil(ro, d); bg = bg*(1.0 - vv.a) + vv.rgb*vv.a;
    vec4 bk = banks(ro, d, hz); bg = bg*(1.0 - bk.a) + bk.rgb*bk.a;
    col = cl.rgb + cl.a*bg;
    /* the air lit by the flash, only where it is seen through (under the base, in the rain) */
    col += uFlashCol*uFlash*0.1*pow(max(dot(d, fdir), 0.0), 5.0)*cl.a*smoothstep(0.35, 0.0, d.y);
    vec4 rs = rainShafts(ro, d, hz); col = col*(1.0 - rs.a) + rs.rgb;
    float sx; vec4 sc = scud(ro, d, hz, brkAt(ro.xz + normalize(d.xz + vec2(1e-5))*4000.0, sx));
    col = col*(1.0 - sc.a) + sc.rgb;
    col = mix(col, hz, exp(-max(d.y, 0.0)*90.0)*0.85);            /* the last degree: the haze band the sea fades into */
  } else {
    col = mix(hz, uSea, smoothstep(0.0, 0.08, -d.y));               /* below the horizon (env bake only: the ocean covers it) */
  }
  col *= uExposure;
  if(any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
  gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(500.0)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const lin = (hexOrArr) => { if (Array.isArray(hexOrArr)) return new THREE.Vector3(...hexOrArr); const c = new THREE.Color(hexOrArr); return new THREE.Vector3(c.r, c.g, c.b); };
export const STORM_DEFAULTS = {
  keyDir: [-0.18, 0.26, -0.95], windTo: [0.22, 0, -1], windSpeed: 21,
  keyColor: [1.0, 0.97, 0.92], keyIntensity: 1.6, sun: 1,
  base: 950, top: 3100, coverage: 0.86, darkness: 0.55, breakDist: 3300, breakFollow: 1.0, towers: 0,
  steps: 26, sigma: 0.032, scud: 0.6, veil: 0.9, banks: 1, rain: 1, hazeDist: 14000,
  haze: [0.2, 0.22, 0.25], hazeKey: [0.36, 0.34, 0.31], zenith: [0.16, 0.18, 0.21], sea: [0.025, 0.035, 0.045],
  ambient: [0.45, 0.5, 0.58], baseColor: [0.62, 0.68, 0.76], flashColor: [0.78, 0.84, 1.0], flashAlt: 1350, exposure: 1,
};

// stormSky(opts) -> Mesh (camera-centred dome). opts: see STORM_DEFAULTS (vectors as arrays or Vector3, colours linear RGB).
// dome.userData.set({ time, flash: { dir, intensity } | null, coverage, darkness, scud, rain, exposure, sun, steps, keyDir })
// dome.userData.hazeColorAt(dir) -> THREE.Color (linear, pre-exposure): the horizon colour in that direction (the fog and the ocean's
// far colour); dome.userData.fogColor: the mean horizon colour; dome.userData.opts: the options (bakeStormEnv rebuilds from them)
export function stormSky(opts = {}) {
  const o = Object.assign({}, STORM_DEFAULTS, opts);
  const key = V3(o.keyDir).normalize(); const kh = new THREE.Vector2(key.x, key.z).normalize();
  const wt = V3(o.windTo).setY(0).normalize();
  const U = {
    uNoise: { value: stormNoise() }, uCam: { value: new THREE.Vector3() }, uKey: { value: key }, uKeyH: { value: kh },
    uKeyCol: { value: lin(o.keyColor).multiplyScalar(o.keyIntensity) }, uWind: { value: wt.clone().multiplyScalar(o.windSpeed * 0.6) }, uScudWind: { value: wt.clone().multiplyScalar(o.windSpeed * 1.3) },
    uHaze: { value: lin(o.haze) }, uHazeKey: { value: lin(o.hazeKey) }, uZen: { value: lin(o.zenith) }, uSea: { value: lin(o.sea) }, uAmb: { value: lin(o.ambient) }, uBaseCol: { value: lin(o.baseColor) },
    uFlashDir: { value: new THREE.Vector3(0, 0.3, -1).normalize() }, uFlashCol: { value: lin(o.flashColor) }, uFlash: { value: 0 }, uFlashAlt: { value: o.flashAlt },
    uTime: { value: 0 }, uCover: { value: o.coverage }, uDark: { value: o.darkness }, uExposure: { value: o.exposure }, uBase: { value: o.base }, uTop: { value: o.top },
    uBreak: { value: o.breakDist }, uBreakFollow: { value: o.breakFollow }, uSample: { value: 0 }, uSampleN: { value: 1 }, uBlue: { value: blueNoiseTexture() }, uBlueOff: { value: new THREE.Vector2() }, uSteps: { value: o.steps }, uScud: { value: o.scud }, uRain: { value: o.rain },
    uHazeDist: { value: o.hazeDist }, uTowers: { value: o.towers }, uSigma: { value: o.sigma }, uSun: { value: o.sun }, uVeil: { value: o.veil }, uBanks: { value: o.banks },
  };
  const m = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: FS, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), m);
  mesh.frustumCulled = false; mesh.renderOrder = -100; mesh.castShadow = mesh.receiveShadow = false; mesh.userData.noBatch = true; mesh.name = 'stormSky';
  const wp = new THREE.Vector3(); let camOverride = null;
  mesh.onBeforeRender = (r, s, cam) => { wp.setFromMatrixPosition(cam.matrixWorld); mesh.position.copy(wp); mesh.updateMatrixWorld(true); U.uCam.value.copy(camOverride || wp);
    U.uSample.value = (globalThis.__cfSample || 0) % 64; U.uSampleN.value = Math.max(1, globalThis.__cfSamples || 1);
    const f = globalThis.__cfFrame || 0; U.uBlueOff.value.set(Math.floor(((f * 0.7548776662) % 1) * 64), Math.floor(((f * 0.5698402910) % 1) * 64)); };   /* v25b: the grain moves per frame (R2 sequence), never within one */
  mesh.userData.uniforms = U; mesh.userData.opts = o;
  mesh.userData.setCamOverride = (p) => { camOverride = p ? V3(p) : null; };
  mesh.userData.set = (p = {}) => {
    if (p.time != null) U.uTime.value = p.time;
    if (p.flash !== undefined) { const f = p.flash; U.uFlash.value = f ? (f.intensity ?? f.k ?? 0) : 0; if (f && f.dir) U.uFlashDir.value.copy(V3(f.dir)).normalize(); else if (f && f.az != null) U.uFlashDir.value.copy(flashDir(f.az, f.el ?? 0.2)); }
    if (p.coverage != null) U.uCover.value = p.coverage; if (p.darkness != null) U.uDark.value = p.darkness; if (p.scud != null) U.uScud.value = p.scud; if (p.rain != null) U.uRain.value = p.rain;
    if (p.exposure != null) U.uExposure.value = p.exposure; if (p.sun != null) U.uSun.value = p.sun; if (p.steps != null) U.uSteps.value = p.steps; if (p.towers != null) U.uTowers.value = p.towers;
    if (p.breakDist != null) U.uBreak.value = p.breakDist; if (p.veil != null) U.uVeil.value = p.veil; if (p.banks != null) U.uBanks.value = p.banks;
    if (p.keyDir) { U.uKey.value.copy(V3(p.keyDir)).normalize(); U.uKeyH.value.set(U.uKey.value.x, U.uKey.value.z).normalize(); }
  };
  mesh.userData.hazeColorAt = (dir) => hazeColorAt(dir, o);
  mesh.userData.fogColor = hazeColorAt(new THREE.Vector3(-key.z, 0, key.x), o);    // side-on to the break: the mean horizon
  return mesh;
}

// azimuth from -z (positive toward +x) and elevation (rad) -> unit direction (the convention of choreo.js LIGHTNING)
export function flashDir(az, el) { return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)); }

// the horizon haze colour in a direction (linear, pre-exposure): same formula as the shader's hazeCol
export function hazeColorAt(dir, opts = {}) {
  const o = Object.assign({}, STORM_DEFAULTS, opts); const key = V3(o.keyDir).normalize(); const kh = new THREE.Vector2(key.x, key.z).normalize();
  const d = V3(dir).normalize(); const k = Math.max(d.x * kh.x + d.z * kh.y, 0); const w = 0.55 * Math.pow(k, 3) + 0.9 * Math.pow(k, 14) + 1.1 * Math.pow(k, 6) * Math.exp(-Math.max(d.y, 0) * 40);
  const a = o.haze, b = o.hazeKey; return new THREE.Color().setRGB(a[0] + b[0] * w, a[1] + b[1] * w, a[2] + b[2] * w, THREE.LinearSRGBColorSpace);
}

// bakeStormEnv(stage, dome, opts) -> env name. A twin of the dome (same options and current state) is rendered into a cube at `at` and
// prefiltered (PMREM) under `name`: water and hulls reflect the storm. opts: name 'storm', size 256, at [0, 4, 0], time, flash, steps 40.
// Static: bake once at load (~0.1-0.3 s). For a lightning flash, do not re-bake per frame: add stormFlashLight() and raise
// scene.environmentIntensity by (1 + 0.6 * flash) in the frame's evaluate (pure in t).
export function bakeStormEnv(stage, dome, opts = {}) {
  const o = Object.assign({ name: 'storm', size: 256, at: [0, 4, 0], steps: 40 }, opts);
  const twin = stormSky(dome.userData.opts); const U = twin.userData.uniforms, S = dome.userData.uniforms;
  for (const k of ['uTime', 'uCover', 'uDark', 'uScud', 'uRain', 'uSun', 'uTowers', 'uBreak', 'uFlash', 'uVeil', 'uBanks']) U[k].value = S[k].value;
  U.uKey.value.copy(S.uKey.value); U.uKeyH.value.copy(S.uKeyH.value); U.uFlashDir.value.copy(S.uFlashDir.value); U.uExposure.value = 1;
  twin.userData.set({ time: o.time, flash: o.flash === undefined ? undefined : o.flash, steps: o.steps });
  twin.userData.setCamOverride(o.at); twin.onBeforeRender = ((f) => (r, s, cam) => { f(r, s, cam); U.uSample.value = 0; U.uSampleN.value = 1; })(twin.onBeforeRender);
  const sc = new THREE.Scene(); sc.background = new THREE.Color(0); sc.add(twin);
  stage.envFromScene(o.name, sc, { size: o.size, pos: o.at, near: 0.5, far: 100 });
  return o.name;
}

// a DirectionalLight for the lightning (add light and light.target): light.userData.set(flash, camPos) aims it from the flash direction
export function stormFlashLight({ color = 0xc8d6ff, gain = 2.6 } = {}) {
  const l = new THREE.DirectionalLight(color, 0); l.name = 'stormFlash'; l.castShadow = false;
  l.userData.set = (f, at = new THREE.Vector3()) => { const k = f ? (f.intensity ?? f.k ?? 0) : 0; l.intensity = gain * k; l.visible = k > 1e-3;
    const d = f && f.dir ? V3(f.dir).normalize() : f && f.az != null ? flashDir(f.az, f.el ?? 0.2) : new THREE.Vector3(0, 1, 0);
    l.position.copy(V3(at)).addScaledVector(d, 1000); l.target.position.copy(V3(at)); l.target.updateMatrixWorld(); };
  return l;
}

// ---------------------------------------------------------------- lightning bolts
const rng = (seed) => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
function zigzag(a, b, levels, rough, R) {
  let pts = [a.clone(), b.clone()];
  for (let l = 0; l < levels; l++) { const np = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) { const p = pts[i], q = pts[i + 1]; const m = p.clone().add(q).multiplyScalar(0.5); const len = p.distanceTo(q);
      const dir = q.clone().sub(p).normalize(); const u = new THREE.Vector3(1, 0, 0).cross(dir); if (u.lengthSq() < 1e-4) u.set(0, 0, 1); u.normalize(); const v = dir.clone().cross(u);
      const ang = R() * Math.PI * 2, mag = (R() - 0.5) * 2 * rough * len; m.addScaledVector(u, Math.cos(ang) * mag).addScaledVector(v, Math.sin(ang) * mag); np.push(m, q); }
    pts = np; }
  return pts;
}
// lightningBolt({ seed, height, branches }) -> Mesh: a cloud-to-sea bolt in local space (top at the origin, down to y = -height),
// main channel + seeded branches, drawn as screen-space ribbons (core `width` px, a soft glow round it), additive HDR, fog off.
// bolt.userData.set({ intensity, age, atten }): intensity = the flash envelope (flashAt(t).k), age = s since the strike (the branches
// die after ~0.15 s, the return strokes keep the main channel), atten = haze over its distance (placeBolt sets it). Pure in its inputs.
export function lightningBolt({ seed = 1, height = 1400, branches = 9, levels = 7, width = 2.0, color = [0.8, 0.86, 1.0], gain = 10 } = {}) {
  const R = rng(seed); const H = height;
  const bot = new THREE.Vector3((R() - 0.5) * 0.5 * H, -H, (R() - 0.5) * 0.5 * H);
  const main = zigzag(new THREE.Vector3(0, 0, 0), bot, levels, 0.2, R);
  const segs = []; const push = (pts, w, k, order) => { for (let i = 0; i < pts.length - 1; i++) { const f = i / (pts.length - 1); segs.push([pts[i], pts[i + 1], w * (1 - 0.35 * f), k, order, -pts[i].y / H]); } };
  push(main, width, 1, 0);
  for (let b = 0; b < branches; b++) { const i0 = Math.floor((0.05 + 0.6 * R()) * (main.length - 1)); const p0 = main[i0];
    const len = H * (0.12 + 0.3 * R()); const az = R() * Math.PI * 2; const dir = new THREE.Vector3(Math.cos(az), -(0.9 + 0.8 * R()), Math.sin(az)).normalize();
    const p1 = p0.clone().addScaledVector(dir, len); if (p1.y < -H) p1.y = -H;
    const br = zigzag(p0, p1, levels - 2, 0.24, R); push(br, width * 0.55, 0.45 + 0.3 * R(), 1);
    if (R() < 0.6) { const j = Math.floor(br.length * (0.3 + 0.4 * R())); const q0 = br[j]; const dir2 = dir.clone().add(new THREE.Vector3((R() - 0.5) * 1.2, -0.3, (R() - 0.5) * 1.2)).normalize();
      push(zigzag(q0, q0.clone().addScaledVector(dir2, len * 0.45), levels - 3, 0.26, R), width * 0.35, 0.3, 2); } }
  const n = segs.length; const A = new Float32Array(n * 12), B = new Float32Array(n * 12), P = new Float32Array(n * 16), Q = new Float32Array(n * 8); const idx = new Uint32Array(n * 6);
  segs.forEach(([a, b, w, k, order, depth], s) => { for (let v = 0; v < 4; v++) { const i = s * 4 + v; A.set([a.x, a.y, a.z], i * 3); B.set([b.x, b.y, b.z], i * 3);
      P.set([v & 1 ? 1 : -1, v >> 1, w, k], i * 4); Q.set([order, depth], i * 2); }
    idx.set([s * 4, s * 4 + 1, s * 4 + 2, s * 4 + 2, s * 4 + 1, s * 4 + 3], s * 6); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(A, 3)); g.setAttribute('aB', new THREE.BufferAttribute(B, 3));
  g.setAttribute('aP', new THREE.BufferAttribute(P, 4)); g.setAttribute('aQ', new THREE.BufferAttribute(Q, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -H / 2, 0), H);
  const U = { uRes: { value: new THREE.Vector2(1920, 1080) }, uI: { value: 0 }, uAge: { value: 0 }, uAtten: { value: 1 }, uCol: { value: new THREE.Vector3(...color).multiplyScalar(gain) } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */`attribute vec3 aB; attribute vec4 aP; attribute vec2 aQ; uniform vec2 uRes; varying float vX, vI, vY; uniform float uAge;
      void main(){ vec4 ca = projectionMatrix*modelViewMatrix*vec4(position, 1.0), cb = projectionMatrix*modelViewMatrix*vec4(aB, 1.0);
        vec2 sa = ca.xy/ca.w, sb = cb.xy/cb.w; vec2 dr = (sb - sa)*uRes; dr = length(dr) > 1e-4 ? normalize(dr) : vec2(0.0, 1.0); vec2 nr = vec2(-dr.y, dr.x);
        vec4 c = aP.y > 0.5 ? cb : ca; float wpx = aP.z*5.0 + 6.0;
        c.xy += (nr*aP.x*wpx + dr*(aP.y*2.0 - 1.0)*aP.z*0.5)*2.0/uRes*c.w;
        float life = aQ.x < 0.5 ? 1.0 : exp(-max(uAge - 0.03*aQ.x, 0.0)/(0.12/aQ.x));
        vX = aP.x*wpx/max(aP.z, 0.3); vI = aP.w*life*smoothstep(0.0, 0.08, aQ.y); vY = aQ.y; gl_Position = c; }`,
    fragmentShader: /* glsl */`uniform vec3 uCol; uniform float uI, uAtten; varying float vX, vI, vY;
      void main(){ float x = vX; float core = exp(-x*x*1.4); float glow = exp(-abs(x)*0.45)*0.05;
        vec3 c = uCol*uI*uAtten*vI*(core + glow)*vec3(1.0, 1.0, 1.0 + 0.1*vY); gl_FragColor = vec4(c, 1.0); }` });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.userData.noBatch = true; mesh.renderOrder = 5; mesh.name = 'lightningBolt'; mesh.userData.height = H;
  mesh.onBeforeRender = (r) => { const t = r.getRenderTarget(); if (t) U.uRes.value.set(t.width, t.height); else r.getDrawingBufferSize(U.uRes.value); };
  mesh.userData.set = ({ intensity = 0, age = 0, atten } = {}) => { U.uI.value = intensity; U.uAge.value = age; if (atten != null) U.uAtten.value = atten; mesh.visible = intensity > 1e-3; };
  mesh.userData.uniforms = U; return mesh;
}
// placeBolt(bolt, { camPos, dir, base, hazeDist, yaw }): the bolt's top in the cloud base along `dir` from the camera, reaching the sea;
// returns the distance (m). The top 8% fades into the cloud (the dome is drawn behind everything, so it cannot hide the bolt itself).
export function placeBolt(bolt, { camPos, dir, base = STORM_DEFAULTS.base, hazeDist = STORM_DEFAULTS.hazeDist, yaw = 0 }) {
  const d = V3(dir).normalize(); const c = V3(camPos); const topY = base + 120; const dist = (topY - c.y) / Math.max(d.y, 0.03);
  const top = c.clone().addScaledVector(d, dist); bolt.position.copy(top); bolt.scale.setScalar(topY / bolt.userData.height); bolt.rotation.set(0, yaw, 0); bolt.updateMatrixWorld(true);
  bolt.userData.uniforms.uAtten.value = Math.exp(-dist / (hazeDist * 0.9)); return dist;
}

// ---------------------------------------------------------------- rain at the lens
// rain({ count, box, windTo, windSpeed, fall, streak, color, opacity }) -> Mesh of instanced streaks in a box round the camera, world-stable
// (each drop is at base + v t, wrapped into the box round the camera: pure in t and the camera). Streak length = v x streak (s);
// width at least 0.7 px with energy kept; drops fade in from 0.6 to 2.5 m from the lens (FM 68/105) and out at the box edge.
// rain.userData.set({ time, flash, intensity, keyDir })
export function rain({ count = 7000, box = 28, windTo = STORM_DEFAULTS.windTo, windSpeed = 21, fall = 8.5, streak = 1 / 60, color = [0.62, 0.66, 0.72], opacity = 0.32, keyDir = STORM_DEFAULTS.keyDir, seed = 3 } = {}) {
  const R = rng(seed); const quad = new THREE.PlaneGeometry(1, 1); quad.translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.instanceCount = count;
  const S = new Float32Array(count * 4); for (let i = 0; i < count; i++) S.set([R(), R(), R(), R()], i * 4); g.setAttribute('aS', new THREE.InstancedBufferAttribute(S, 4));
  const wt = V3(windTo).setY(0).normalize();
  const U = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: box }, uVel: { value: wt.clone().multiplyScalar(windSpeed * 0.8).setY(-fall) }, uStreak: { value: streak },
    uRes: { value: new THREE.Vector2(1920, 1080) }, uCol: { value: new THREE.Vector3(...color) }, uOp: { value: opacity }, uKey: { value: V3(keyDir).normalize() }, uFlash: { value: 0 }, uInt: { value: 1 } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, depthTest: true, fog: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */`attribute vec4 aS; uniform float uTime, uBox, uStreak; uniform vec3 uCam, uVel; uniform vec2 uRes; varying float vA, vX; varying vec3 vV;
      void main(){ vec3 v = uVel*(0.8 + 0.4*aS.w) + vec3(aS.w - 0.5, 0.0, aS.x - 0.5)*2.0;
        vec3 p = aS.xyz*uBox*7.31 + v*uTime; p = uCam + mod(p - uCam + 0.5*uBox, uBox) - 0.5*uBox;
        vec3 q = p - v*uStreak;
        vec4 ca = projectionMatrix*viewMatrix*vec4(p, 1.0), cb = projectionMatrix*viewMatrix*vec4(q, 1.0);
        float dist = length(p - uCam);
        float near = smoothstep(1.4, 4.0, dist)*(1.0 - smoothstep(0.32*uBox, 0.5*uBox, dist));
        if(ca.w < 0.3 || cb.w < 0.3 || near <= 0.0){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
        vec2 sa = ca.xy/ca.w*uRes*0.5, sb = cb.xy/cb.w*uRes*0.5; vec2 dr = sb - sa; float L = length(dr); dr = L > 1e-3 ? dr/L : vec2(0.0, 1.0); vec2 nr = vec2(-dr.y, dr.x);
        float wpx0 = 0.0016*uRes.y*projectionMatrix[1][1]*0.5/ca.w; float wpx = max(wpx0, 0.75);
        vec2 s = mix(sa, sb, position.y) + nr*position.x*wpx*2.0 + dr*(position.y*2.0 - 1.0)*wpx;
        float w = mix(ca.w, cb.w, position.y); gl_Position = vec4(s/(uRes*0.5)*w, mix(ca.z, cb.z, position.y), w);
        vA = near*min(wpx0/wpx, 1.0)*min(1.0, 6.0/max(L, 1.0) + 0.35)*(0.5 + aS.y); vX = position.x*2.0; vV = normalize(p - uCam); }`,
    fragmentShader: /* glsl */`uniform vec3 uCol, uKey; uniform float uOp, uFlash, uInt; varying float vA, vX; varying vec3 vV;
      void main(){ float prof = exp(-vX*vX*4.0); float glint = pow(max(dot(vV, uKey), 0.0), 5.0);
        vec3 c = uCol*(1.0 + 2.5*glint + 3.0*uFlash); gl_FragColor = vec4(c, clamp(vA*prof*uOp*uInt, 0.0, 1.0)); }` });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.userData.noBatch = true; mesh.renderOrder = 20; mesh.name = 'stormRain';
  const wp = new THREE.Vector3();
  mesh.onBeforeRender = (r, s, cam) => { wp.setFromMatrixPosition(cam.matrixWorld); U.uCam.value.copy(wp); const t = r.getRenderTarget(); if (t) U.uRes.value.set(t.width, t.height); else r.getDrawingBufferSize(U.uRes.value); };
  mesh.userData.set = ({ time, flash, intensity, keyDir } = {}) => { if (time != null) U.uTime.value = time; if (flash != null) U.uFlash.value = typeof flash === 'number' ? flash : (flash.intensity ?? flash.k ?? 0);
    if (intensity != null) { U.uInt.value = intensity; mesh.visible = intensity > 1e-3; } if (keyDir) U.uKey.value.copy(V3(keyDir)).normalize(); };
  mesh.userData.uniforms = U; return mesh;
}

// seaMist({ count, box, height, windTo, windSpeed, color, opacity }) -> Mesh: big soft blobs of blown spray and mist low over the water,
// drifting downwind, world-stable in a box round the camera; fade within 1.2 radii of the lens. mist.userData.set({ time, flash, intensity })
export function seaMist({ count = 90, box = 420, height = [1, 14], radius = [18, 46], windTo = STORM_DEFAULTS.windTo, windSpeed = 21, color = [0.42, 0.46, 0.5], opacity = 0.1, seed = 9 } = {}) {
  const R = rng(seed); const quad = new THREE.PlaneGeometry(2, 2);
  const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.instanceCount = count;
  const S = new Float32Array(count * 4); for (let i = 0; i < count; i++) S.set([R(), height[0] + (height[1] - height[0]) * R() * R(), R(), radius[0] + (radius[1] - radius[0]) * R()], i * 4);
  g.setAttribute('aS', new THREE.InstancedBufferAttribute(S, 4));
  const wt = V3(windTo).setY(0).normalize();
  const U = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: box }, uVel: { value: wt.clone().multiplyScalar(windSpeed * 0.7) }, uCol: { value: new THREE.Vector3(...color) }, uOp: { value: opacity }, uFlash: { value: 0 }, uInt: { value: 1 } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, depthTest: true, fog: false,
    vertexShader: /* glsl */`attribute vec4 aS; uniform float uTime, uBox; uniform vec3 uCam, uVel; varying vec2 vUv; varying float vA;
      void main(){ vec3 p = vec3(aS.x*uBox*5.7, aS.y, aS.z*uBox*5.7) + uVel*uTime; p.xz = uCam.xz + mod(p.xz - uCam.xz + 0.5*uBox, uBox) - 0.5*uBox;
        float dist = length(p - uCam); vA = smoothstep(aS.w*1.2, aS.w*2.4, dist)*(1.0 - smoothstep(0.35*uBox, 0.5*uBox, dist));
        vec4 mv = viewMatrix*vec4(p, 1.0); mv.xy += position.xy*aS.w*vec2(1.6, 0.55); vUv = position.xy; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: /* glsl */`uniform vec3 uCol; uniform float uOp, uFlash, uInt; varying vec2 vUv; varying float vA;
      void main(){ float r = dot(vUv, vUv); float a = exp(-r*3.0)*(1.0 - smoothstep(0.7, 1.0, r)); gl_FragColor = vec4(uCol*(1.0 + 2.0*uFlash), a*vA*uOp*uInt); }` });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.userData.noBatch = true; mesh.renderOrder = 15; mesh.name = 'seaMist';
  const wp = new THREE.Vector3(); mesh.onBeforeRender = (r, s, cam) => { wp.setFromMatrixPosition(cam.matrixWorld); U.uCam.value.copy(wp); };
  mesh.userData.set = ({ time, flash, intensity } = {}) => { if (time != null) U.uTime.value = time; if (flash != null) U.uFlash.value = typeof flash === 'number' ? flash : (flash.intensity ?? flash.k ?? 0);
    if (intensity != null) { U.uInt.value = intensity; mesh.visible = intensity > 1e-3; } };
  mesh.userData.uniforms = U; return mesh;
}
