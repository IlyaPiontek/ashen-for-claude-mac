// CineForge — the storm sea (v25, ASHEN RISING). A reusable, camera-centred ocean drawn entirely in code.
//
//   const ocean = createOcean({ swell: SWELL, chop: CHOP, windTo: WIND_TO, windSpeed: 21, quality: 'final' })
//   scene.add(ocean.mesh)
//   ocean.update(t, { key: { dir, color, intensity }, env, envIntensity, fog: { color, density }, flash: { dir, intensity },
//                     hulls: [{ pos, quat, len, beam, draft, speed, kind: 'ship' | 'ash', y, emerge, erupt, mast }],
//                     wakes: [{ pts: [[x, z, age], ...] (newest first), width }] })
//   ocean.heightAt(x, z, t)                     // swell + vertex chop (what the eye sees, < 1 mm)
//   ocean.heightAt(x, z, t, { swellOnly: true })  // exactly layout.swellHeight (the same Gerstner formula)
//
// Layers (all a pure function of t and the camera; nothing kept between frames):
//  - geometry: a polar grid around the camera (512 x ~880 rings, spacing 1.2 % of the distance: ~1 cm under the lens, 12 cm at
//    10 m, 12 m at 1 km, out to 40 km), displaced in the vertex shader by the 8 swell components EXACTLY as layout.js
//    (Gerstner, horizontal amplitude CHOP / (k N)) plus 24 chop components (16 m .. 1.2 m, wind-aligned, a saturation spectrum,
//    choppy horizontal displacement summing to 0.22 of folding). Components shorter than ~3 vertex spacings fade out (no
//    geometric aliasing at the horizon). Phases are computed in double precision on the CPU relative to the camera.
//  - per-pixel normals: the same 32 components analytically + 40 short waves (1.4 m .. 4 cm) + capillary noise, each filtered by
//    the pixel footprint; the filtered-out slope variance becomes roughness (no shimmer, the far sea goes satin, not noisy).
//  - whitecaps from the Jacobian of the displacement (folding crests) at the surface particle, evaluated at 6 jittered lags so
//    the foam lingers behind each breaking crest and drifts downwind; gale streaks (long wind-aligned lanes); lacy foam with a
//    bubble-cell texture up close.
//  - shading: Fresnel reflection of the env (PMREM) or of a storm-sky fallback (OCEAN_SKY_GLSL), GGX glints of the key,
//    sub-surface glow in backlit crest lips, a dark slate-teal body, haze into the fog and the sky's horizon, lightning.
//  - hulls: white water at the waterline, bow hump + Kelvin arms (vertex) with foam, stern wash; wakes as foam trails that
//    widen and fade with age (and a calmer slick inside). kind 'ash': a ship-shaped shadow under the surface while deep,
//    foam round the mast tips, a mound and boil before the breach, the push-out dome and ring waves + foam rings after `erupt`.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const G = 9.81;
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const MAX_HULLS = 24, MAX_WAKES = 6, WAKE_PTS = 16;   // v25i: 24 hulls (every ship of the fleet can carry its own wake)
// her rig for the shadow (v25g), per mast in h.tips order (fore, main, mizzen): yards [height as a share of the truck's height above her deck
// line, half-length as a share of her length], the fighting top [height share, radius share]. scenes/ashenrise/galleon.js proportions;
// a hull entry may pass its own as h.rig (same format), or rig: false.
const RIG_DEF = [{ yards: [[0.49, 0.207], [0.78, 0.142]], top: [0.51, 0.048] }, { yards: [[0.48, 0.246], [0.77, 0.167]], top: [0.55, 0.057] }, { yards: [[0.72, 0.174]], top: [0.67, 0.035] }];
const NRS = 12, NRD = 6;
const MAST_DEF = [[0.33, 0.9], [0.0, 1.0], [-0.34, 0.8]];

// ---------------------------------------------------------------- the storm sky (fallback radiance, linear HDR)
// Shared by the ocean's reflections and a lab's dome so the horizon meets the haze. Needs uKeyDir, uKeyCol, uKeyI, uFlashDir, uFlashI.
export const OCEAN_SKY_GLSL = /* glsl */`
vec3 stormSkyBase(vec3 d, float rough){
  float el = d.y;
  vec3 zen = vec3(0.026, 0.031, 0.040), hor = vec3(0.135, 0.150, 0.170);
  vec3 col = mix(hor, zen, pow(clamp(el, 0.0, 1.0), 0.5));
  vec2 kh = normalize(uKeyDir.xz + 1e-5); vec2 dh = d.xz / max(length(d.xz), 1e-4);
  float caz = dot(dh, kh); float az = acos(clamp(caz, -1.0, 1.0)); float kel = uKeyDir.y;
  float w = 1.0 + rough * 5.0;                                   // a rough mirror sees a wider, dimmer break
  float slot = exp(-pow(az / (0.50 * w), 2.0)) * exp(-pow((el - kel) / (0.06 * w), 2.0));   // the long pale slot in the overcast
  float core = exp(-pow(az / (0.17 * w), 2.0)) * exp(-pow((el - kel) / (0.028 * w), 2.0));
  float under = exp(-pow(az / (0.9 * w), 2.0)) * smoothstep(kel + 0.02, 0.0, el) * smoothstep(-0.05, 0.02, el); // the lit band below it
  float glow = pow(max(caz, 0.0), 3.0) * exp(-max(el, 0.0) * 4.0);
  col += uKeyCol * uKeyI * (slot * 0.55 + core * 1.1 / w + under * 0.12 + glow * 0.09);
  col += vec3(0.75, 0.8, 1.0) * uFlashI * (0.35 + 1.4 * pow(max(dot(d, uFlashDir), 0.0), 4.0)) * smoothstep(-0.1, 0.1, el);
  return mix(col, hor * 0.8, smoothstep(0.0, -0.1, el));
}`;

const NOISE_GLSL = /* glsl */`
// gradient noise with analytic derivatives (quintic fade), hashed on integer cells mod 1024 (exactly periodic: the CPU wraps the
// camera offset in double precision, so the GPU never sees large coordinates)
float hU(ivec2 c){ uvec2 q = uvec2(c & ivec2(1023)); uint h = (q.x * 0x8da6b343u) ^ (q.y * 0xd8163841u); h = (h ^ (h >> 15u)) * 0x2c1b3c6du;
  h = (h ^ (h >> 12u)) * 0x297a2d39u; h ^= h >> 15u; return float(h) * (1.0 / 4294967296.0); }
vec2 gG(ivec2 c){ float a = 6.2831853 * hU(c); return vec2(cos(a), sin(a)); }
vec3 gnd(vec2 p){ vec2 fl = floor(p); ivec2 i = ivec2(fl); vec2 f = p - fl;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 ga = gG(i), gb = gG(i + ivec2(1, 0)), gc = gG(i + ivec2(0, 1)), gd = gG(i + ivec2(1, 1));
  float va = dot(ga, f), vb = dot(gb, f - vec2(1.0, 0.0)), vc = dot(gc, f - vec2(0.0, 1.0)), vd = dot(gd, f - vec2(1.0, 1.0)); float k = va - vb - vc + vd;
  vec2 d = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd) + du * (u.yx * k + vec2(vb, vc) - va);
  return vec3(va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k, d); }
// v25h: fbm of gradient noise, octaves rotated, each falling to the mean below the pixel footprint (fpc: footprint in base cells); ~[0, 1], mean 0.5
float gfbm3(vec2 p, float fpc){ float s = 0.0, a = 1.0, n = 0.0;
  for (int i = 0; i < 3; i++) { s += a * (1.0 - smoothstep(0.25, 0.6, fpc)) * gnd(p).x; n += a; p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.03 + vec2(1.7, 9.2); a *= 0.5; fpc *= 2.03; }
  return 0.5 + 1.3 * s / n; }
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
// value noise with its gradient
vec3 vnd(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = h21(i), b = h21(i + vec2(1, 0)), c = h21(i + vec2(0, 1)), d = h21(i + vec2(1, 1));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y, du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx)); }
// fbm whose octaves finer than the pixel footprint fall to their mean (no shimmer)
float fbmF(vec2 p, float fpCells){ float s = 0.0, a = 0.5, n = 0.0; for (int i = 0; i < 5; i++) { float keep = 1.0 - smoothstep(0.25, 0.6, fpCells);
  if (keep <= 0.0) { s += 0.5 * (2.0 * a); n += 2.0 * a; break; }
  s += a * mix(0.5, vn(p), keep); n += a; p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; fpCells *= 2.03; } return s / n; }
float fbm3(vec2 p, float fpCells){ float s = 0.0, a = 0.5, n = 0.0; for (int i = 0; i < 3; i++) { float keep = 1.0 - smoothstep(0.25, 0.6, fpCells);
  s += a * mix(0.5, vn(p), keep); n += a; p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; fpCells *= 2.03; } return s / n; }
// quantiles of the marbled foam mask M (ash breakup), measured on 2e5 samples: MQ(p) = the value below which a fraction p lies
const float MQT[11] = float[11](0.0, 0.576, 0.642, 0.690, 0.730, 0.766, 0.799, 0.831, 0.863, 0.898, 1.085);
float MQ(float p){ float x = clamp(p, 0.0, 1.0) * 10.0; int i = int(min(floor(x), 9.0)); return mix(MQT[i], MQT[i + 1], x - float(i)); }
vec2 voro(vec2 p){ vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)); vec2 o = h22(i + g); vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
  return vec2(sqrt(d1), sqrt(d2)); }
`;

const HULL_GLSL = /* glsl */`
uniform int uNH; uniform vec4 uHa[${MAX_HULLS}], uHb[${MAX_HULLS}], uHc[${MAX_HULLS}], uHd[${MAX_HULLS}], uHe[${MAX_HULLS}]; uniform vec4 uTp[${MAX_HULLS * 3}];
// signed distance (m) to a hull's waterplane: full amidships, pointed at bow and stern. q = (along toward the bow, to starboard)
float hullD(vec2 q, float hl, float hb){
  float uu = clamp(q.x / hl, -1.0, 1.0); float bw = hb * sqrt(max(1.0 - (uu > 0.0 ? pow(uu, 1.7) : pow(-uu, 3.0)), 0.0));   // fine entry, full run
  float ox = abs(q.x) - hl, oy = abs(q.y) - bw;
  if (ox < 0.0 && oy < 0.0) return max(ox, oy);
  return length(vec2(max(ox, 0.0), max(oy, 0.0)));
}
// the shadow's plan-form (v25g): a long pointed bow (full beam ~14 m aft of the stem, a near point at the stem), straight sides,
// a square transom. The distance across the tapered sides is measured square to them, so the edge keeps its width round the bow.
float hullSD(vec2 q, float hl, float hb){
  float Lb = min(14.0, 0.45 * hl); float s = hl - q.x; float t = clamp(s / Lb, 0.0, 1.0);
  float w = hb * (s < Lb ? 0.62 * t + 0.38 * t * t * (3.0 - 2.0 * t) : mix(1.0, 0.9, clamp((s - Lb) / max(2.0 * hl - Lb, 1.0), 0.0, 1.0)));   // a point (22 deg a side), then the full beam
  float m = s < Lb ? hb * (0.62 + 2.28 * t * (1.0 - t)) / Lb : 0.1 * hb / max(2.0 * hl - Lb, 1.0);
  float oy = (abs(q.y) - w) / sqrt(1.0 + m * m), ox = max(q.x - hl, -hl - q.x);
  if (ox < 0.0 && oy < 0.0) return max(ox, oy);
  return length(vec2(max(ox, 0.0), max(oy, 0.0)));
}
vec2 hullQ(vec2 rel, int i){ vec4 a = uHa[i]; vec2 r = rel - a.xy; return vec2(dot(r, a.zw), dot(r, vec2(-a.w, a.z))); }
`;

// ---------------------------------------------------------------- vertex shader
const VS = /* glsl */`
uniform vec3 uCam; uniform vec4 uW[NV]; uniform vec3 uWx[NV]; uniform vec2 uWind; uniform float uDrift, uT, uRingA;
uniform vec2 uFoamJ;
uniform sampler2D uHeroTex; uniform vec4 uHeroBox; uniform float uHeroOn;   // the hero wave: displacement on a world-aligned grid (rel. camera origin, cell m, N)
${HULL_GLSL}
varying vec2 vL; varying vec3 vP; varying float vFoam, vCap, vLead, vH, vHw, vCrest, vSp; varying vec3 vSw;
float wrapP(float x){ return x - 6.2831853 * floor(x * 0.15915494 + 0.5); }   // phase to [-pi, pi): sin/cos stay on the fast path
float fadeV(float k, float sp){ return smoothstep(2.5 * sp, 5.0 * sp, 6.2831853 / k); }
float h21v(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnv(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21v(i), h21v(i + vec2(1, 0)), u.x), mix(h21v(i + vec2(0, 1)), h21v(i + vec2(1, 1)), u.x), u.y); }
// folding of the surface at the rest point l, 'lag' seconds ago (1 = flat, 0 = the crest curls over)
float jacAt(vec2 l, float lag, float sp){
  float dxx = 0.0, dzz = 0.0, dxz = 0.0;
  for (int i = 0; i < NJ; i++) { vec4 W = uW[i]; vec3 X = uWx[i]; float f = fadeV(W.z, sp);
    float s = sin(wrapP(X.y + W.z * dot(W.xy, l) + X.z * lag)); float qk = X.x * W.z * s * f;
    dxx -= qk * W.x * W.x; dzz -= qk * W.y * W.y; dxz -= qk * W.x * W.y; }
  return (1.0 + dxx) * (1.0 + dzz) - dxz * dxz;
}
float wcap(float J){ return smoothstep(uFoamJ.x, uFoamJ.y, J); }
// the sea over and round the risen ship (q in her frame): the heave before the eruption (b80), the push-out dome (v25h: 2.4 m, broken into
// 2-3 lobes round her), the slam's surge (b86), two ring waves from each, and the wash piled against her sides once she floats
float ashH(vec2 q, int i, float hl, float hb){
  vec4 c = uHc[i]; float tau = c.z, tsl = uHd[i].x; float dp = max(hullD(q, hl * 1.05, hb * 1.15), 0.0); float h = 0.0;
  float pre = smoothstep(-2.5, -0.2, tau) * (1.0 - smoothstep(0.2, 1.0, tau));
  h += 2.2 * pre * exp(-pow(dp / (hb * 1.3), 2.0)) * (0.85 + 0.15 * sin(uT * 3.1 + q.x * 0.2));
  if (tau > 0.0) { vec2 dir = normalize(vec2(q.x / hl, q.y / hb) + vec2(1e-4, 0.0));
    float lob = 0.7 + 0.3 * smoothstep(0.25, 0.75, vnv(dir * 0.85 + vec2(3.7, 1.3) + float(i) * 1.9));   // 2-3 lobes round her
    float rr = hb * 0.8 + 5.0 * tau;
    h += 2.4 * lob * exp(-tau / 1.1) * smoothstep(0.0, 0.3, tau) * exp(-pow(dp / (rr * (0.85 + 0.3 * lob)), 2.0)); }
  if (tsl > 0.0) h += 4.5 * exp(-tsl / 0.9) * smoothstep(0.0, 0.15, tsl) * exp(-pow(max(dp - 5.0 * tsl, 0.0) / (hb * 0.6 + 3.0 * tsl), 2.0));
  for (int e = 0; e < 2; e++) { float te = e == 0 ? tau : tsl; if (te <= 0.0) continue; float ke = e == 0 ? 1.0 : 1.4;
    for (int k = 0; k < 2; k++) { float cs = k == 0 ? 11.0 : 6.8; float front = 2.0 + cs * te; float w = 4.5 + 1.1 * te;
      float x = dp - front; float A = uRingA * ke * (k == 0 ? 1.0 : 0.7) * exp(-te / 7.0) * (35.0 / (35.0 + front)) * smoothstep(0.0, 0.4, te);
      h += A * exp(-pow(x / w, 2.0)) * cos(x * 0.33); } }
  // v25c: once she floats, the sea piles up against her sides and slaps along them (a wash that hides the keel and carries the contact line)
  { float wk = smoothstep(0.0, 2.0, max(tau - 6.0, tsl)); vec4 we = uHe[i];
    if (wk > 0.0 && we.z > 0.5) { float dS = hullD(q - vec2(we.x, 0.0), max(we.y, 1.0), hb);
      h += wk * (1.1 + 0.45 * sin(uT * 1.7 + q.x * 0.15)) * smoothstep(-0.5 * hb, -0.2 * hb, dS) * exp(-pow(max(dS, 0.0) / 3.0, 2.0)); } }
  return h;
}
vec3 heroTap(ivec2 i){ return texelFetch(uHeroTex, clamp(i, ivec2(0), ivec2(int(uHeroBox.w) - 1)), 0).xyz; }
vec3 heroAt(vec2 l){ vec2 g = (l - uHeroBox.xy) / uHeroBox.z; float n = uHeroBox.w - 1.0;
  if (g.x < 0.0 || g.y < 0.0 || g.x > n || g.y > n) return vec3(0.0);
  ivec2 i = ivec2(floor(g)); vec2 f = g - floor(g);
  vec3 a = mix(heroTap(i), heroTap(i + ivec2(1, 0)), f.x), b = mix(heroTap(i + ivec2(0, 1)), heroTap(i + ivec2(1, 1)), f.x);
  float edge = smoothstep(0.0, 6.0, min(min(g.x, g.y), min(n - g.x, n - g.y)));    // never a step at the grid's border
  return mix(a, b, f.y) * edge; }
void main(){
  vec2 l = position.xz; float sp = position.y;
  vec3 D = vec3(0.0); float dxx = 0.0, dzz = 0.0, dxz = 0.0; vec3 sw = vec3(0.0);
  for (int i = 0; i < NV; i++) { vec4 W = uW[i]; vec3 X = uWx[i]; float f = fadeV(W.z, sp);
    float th = wrapP(X.y + W.z * dot(W.xy, l)); float c = cos(th), s = sin(th);
    { float kA = W.z * W.w; float wv = i < NS ? 1.0 : smoothstep(6.0 * sp, 10.0 * sp, 6.2831853 / W.z);   /* the mesh resolves it: its slope comes from here */
      sw += vec3(W.x * kA * c, X.x * W.z * s, W.y * kA * c) * f * wv; }
    D.x += X.x * W.x * c * f; D.z += X.x * W.y * c * f; D.y += W.w * s * f;
    float qk = X.x * W.z * s * f; dxx -= qk * W.x * W.x; dzz -= qk * W.y * W.y; dxz -= qk * W.x * W.y; }
  if (uHeroOn > 0.5) { float e = uHeroBox.z; vec3 h0 = heroAt(l), hx = heroAt(l + vec2(e, 0.0)), hz = heroAt(l + vec2(0.0, e));
    vec3 ddx = (hx - h0) / e, ddz = (hz - h0) / e;
    D += h0; dxx += ddx.x; dzz += ddz.z; dxz += 0.5 * (ddz.x + ddx.z); sw += vec3(ddx.y, -(ddx.x + ddz.z), ddz.y); }
  float J = (1.0 + dxx) * (1.0 + dzz) - dxz * dxz;
  // foam: the whitecap now, plus what earlier crests left at this particle (drifting downwind), at jittered lags
  float r = length(l); float cap = wcap(J); float foam = 0.0, lead = 0.0;
  if (r < 2500.0) {
    lead = cap * (1.0 - wcap(jacAt(l + uWind * 1.6, 0.0, sp)));   /* the crest line: the cap's downwind (leading) edge */
    float jit = vnv((uCam.xz + l) * 0.21);   /* smooth in space (v25c): a per-cell hash here gave every 0.6 m cell its own lags -> blocks */
    for (int k = 1; k <= NLAG; k++) { float lag = (float(k) - 0.5 + jit) * 1.05;
      foam += wcap(jacAt(l - uWind * uDrift * lag, lag, sp)) * exp(-lag / 3.2) * 0.75; }
  }
  // hulls: bow hump and Kelvin arms; the risen ship's mound, push-out dome and ring waves
  float hdy = 0.0;
  for (int i = 0; i < ${MAX_HULLS}; i++) { if (i >= uNH) break;
    vec2 q = hullQ(l, i); vec4 b = uHb[i]; vec4 c = uHc[i]; float hl = b.x, hb = b.y;
    if (b.w < 0.5) {
      if (dot(q, q) > pow(2.5 * hl + 30.0, 2.0)) continue;                     // v25i: nothing of this ship's hump or arms reaches here
      float d = hullD(q, hl, hb); float spn = clamp(b.z / 6.0, 0.0, 1.6); float dp = max(d, 0.0);
      hdy += 0.65 * spn * exp(-pow((q.x - hl * 0.82) / (hl * 0.2), 2.0)) * exp(-pow(dp / 3.0, 2.0));
      hdy -= 0.3 * spn * exp(-pow((q.x + hl * 0.05) / (hl * 0.35), 2.0)) * exp(-pow(dp / 4.5, 2.0));
      float s = hl - q.x; if (s > 0.0) { float arm = abs(q.y) - (hb * 0.55 + 0.36 * s);
        hdy += 0.4 * spn * exp(-pow(arm / (1.2 + 0.05 * s), 2.0)) * exp(-s / (hl * 1.8)) * smoothstep(0.0, hl * 0.3, s); }
    } else {
      // v25h: the risen ship's sea is one function of q (ashH), evaluated three times near her so its slope reaches the shading normal:
      // the dome, its lobes and the ring waves are lit and shaded, not painted on
      float h0 = ashH(q, i, hl, hb); hdy += h0;
      float tau = c.z, tsl = uHd[i].x; float te = max(max(tau, tsl), 0.0);
      if (tau > -2.6 && hullD(q, hl, hb) < 30.0 + 12.0 * min(te, 12.0)) {
        float e = max(0.35, 1.5 * sp);
        float gx = (ashH(q + vec2(e, 0.0), i, hl, hb) - h0) / e, gy = (ashH(q + vec2(0.0, e), i, hl, hb) - h0) / e;
        vec4 ha = uHa[i]; sw.x += gx * ha.z - gy * ha.w; sw.z += gx * ha.w + gy * ha.z; }
    }
  }
  vec3 P = vec3(uCam.x + l.x + D.x, D.y + hdy, uCam.z + l.y + D.z);
  vL = l; vP = P; vSw = sw; vSp = sp; vFoam = foam; vCap = cap; vLead = lead; vH = D.y + hdy; vHw = D.y; vCrest = 1.0 - J;
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
}`;

// ---------------------------------------------------------------- fragment shader
const FS = /* glsl */`
uniform vec3 uCam; uniform vec4 uW[NV]; uniform vec3 uWx[NV]; uniform vec4 uND[ND]; uniform vec2 uNDo[ND];
uniform vec2 uWind; uniform float uDrift, uT, uHmean;
uniform vec3 uKeyDir, uKeyCol; uniform float uKeyI; uniform vec3 uFlashDir; uniform float uFlashI;
uniform vec3 uFogCol; uniform float uFogD, uFogSky, uSpray; uniform vec3 uDeep, uSSS, uAmb; uniform float uEnvI, uGlint, uFoamK, uStreakK;
uniform int uNWk; uniform vec4 uWkI[${MAX_WAKES}], uWkB[${MAX_WAKES}]; uniform vec3 uWk[${MAX_WAKES * WAKE_PTS}];
uniform int uRSn, uRDn; uniform float uRk, uTanH; uniform vec4 uRS[NRS], uRSy[NRS], uRD[NRD];
#ifdef OCEAN_ENV_CUBEUV
uniform sampler2D envMap;
#include <cube_uv_reflection_fragment>
#endif
#ifdef OCEAN_ENV_CUBE
uniform samplerCube envMap;
#endif
${HULL_GLSL}
${NOISE_GLSL}
${OCEAN_SKY_GLSL}
varying vec2 vL; varying vec3 vP; varying float vFoam, vCap, vLead, vH, vHw, vCrest, vSp; varying vec3 vSw;
float wrapP(float x){ return x - 6.2831853 * floor(x * 0.15915494 + 0.5); }   // phase to [-pi, pi): sin/cos stay on the fast path
vec3 skyR(vec3 R, float rough){
#ifdef OCEAN_ENV_CUBEUV
  return textureCubeUV(envMap, R, clamp(rough, 0.0, 1.0)).rgb * uEnvI + vec3(0.75, 0.8, 1.0) * uFlashI * (0.35 + 1.4 * pow(max(dot(R, uFlashDir), 0.0), 4.0));
#elif defined(OCEAN_ENV_CUBE)
  return textureCube(envMap, vec3(-R.x, R.yz)).rgb * uEnvI + vec3(0.75, 0.8, 1.0) * uFlashI * (0.35 + 1.4 * pow(max(dot(R, uFlashDir), 0.0), 4.0));
#else
  return stormSkyBase(R, rough);
#endif
}
// the horizon haze toward d: engine/stormsky.js's own hazeCol + the veiled key's glow (read from the dome in the scene), so the far sea
// meets the sky without a seam; without a storm dome: the fog colour leaning toward the env / fallback sky at the horizon
uniform vec3 uHaze, uHazeKey, uHzKey, uHzKeyCol; uniform vec2 uHazeKeyH; uniform float uHazeOn;
vec3 hazeAt(vec3 d){
  if (uHazeOn > 0.5) { float k = max(dot(d.xz, uHazeKeyH), 0.0); float g = max(dot(d, uHzKey), 0.0);
    return uHaze + uHazeKey * (0.55 * pow(k, 3.0) + 0.9 * pow(k, 14.0) + 1.1 * pow(k, 6.0) * exp(-max(d.y, 0.0) * 40.0))
      + uHzKeyCol * (0.07 * pow(g, 4.0) + 0.24 * pow(g, 14.0) + 0.34 * pow(g, 50.0)); }
  return mix(uFogCol, skyR(normalize(d + vec3(0.0, 0.004, 0.0)), 0.25), uFogSky);
}
float segD(vec2 p, vec2 a, vec2 b, out float h){ vec2 pa = p - a, ba = b - a; h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0); return length(pa - ba * h); }
void main(){
  vec2 l = vL; vec2 wp = uCam.xz + l;                    // rest point: relative to the camera / world
  float fp = max(max(length(dFdx(l)), length(dFdy(l))), 1e-4);   // metres per pixel on the water
  vec3 V = normalize(cameraPosition - vP); float dist = length(cameraPosition - vP);
  // ---- hulls and wakes first: they whiten the water and calm the fine waves (a wake is a slick)
  float laneK = 0.0;   // v25f: open dark lanes in the eruption's marble (no veil, no trail over them)
  float foamH = 0.0, shadow = 0.0, calm = 0.0, capThin = 1.0, tipB = 0.0, churnK = 0.0, wakeF = 0.0;
  float turb = -1.0;   // the churn texture, computed once, only if some hull reaches this pixel
  for (int i = 0; i < ${MAX_HULLS}; i++) { if (i >= uNH) break;
    vec2 q = hullQ(l, i); vec4 b = uHb[i]; vec4 c = uHc[i]; float hl = b.x, hb = b.y;
    float reach = b.w < 0.5 ? hl + 110.0 : hl + 60.0 + 12.0 * clamp(max(c.z, uHd[i].x), 0.0, 14.0);
    if (length(q) > reach) continue;                                   // nothing of this hull reaches this pixel
    if (b.w < 0.5 && (q.x > hl + 30.0 || abs(q.y) > hb + 25.0 + 0.4 * max(hl - q.x, 0.0) || q.x < -hl - 140.0)) continue;
    if (turb < 0.0) { float n1 = gnd(wp * 0.9 + vec2(uT * 0.7, 0.0)).x, n2 = gnd(wp * 3.1 - vec2(0.0, uT * 1.3)).x * (1.0 - smoothstep(0.05, 0.12, fp));
      turb = 0.55 + 0.45 * clamp(0.5 + 0.8 * (n1 * 0.6 + n2 * 0.4) / 0.216 * 0.17, 0.0, 1.0); }   /* v25h: gradient noise (no square blocks) */
    if (b.w < 0.5) {
      float d = hullD(q, hl, hb); float dp = max(d, 0.0); float spn = clamp(b.z / 6.0, 0.0, 1.6);
      float hm = smoothstep(0.32, 0.7, fbm3(vec2(q.x / 7.0, q.y / 1.6) + vec2(-uT * 0.8, 0.0) + float(i) * 3.1, fp / 1.6));   /* v25e: lanes in the bow foam */
      foamH += exp(-dp / (1.8 + 1.2 * spn)) * (0.6 + 0.9 * smoothstep(-hl * 0.3, hl, q.x)) * turb * 1.6 * (0.35 + 0.8 * hm);
      foamH += exp(-pow((q.x - hl) / 5.0, 2.0)) * exp(-dp / 3.0) * 0.9 * spn * turb;
      float s = hl - q.x; if (s > 0.0) { float arm = abs(q.y) - (hb * 0.55 + 0.36 * s);
        foamH += 0.75 * spn * exp(-pow(arm / (0.7 + 0.04 * s), 2.0)) * exp(-s / 28.0) * smoothstep(0.0, 6.0, s) * turb; }
      // v25i: everything astern (the stern wash, the quarter band, the churned wake, the quarter waves) is summed apart and capped at 1
      // (the sum of four terms clipped to solid white: powerboat trails, FAILURE_MODES 333), times her wake gain (h.wake)
      float wk = 0.0;
      float sb = -q.x - hl * 0.85; if (sb > 0.0) { float wv = abs(q.y) / (hb * 0.65 + 0.12 * sb);
        wk += 1.3 * exp(-wv * wv) * exp(-sb / 45.0) * turb * spn; calm += 0.6 * exp(-wv * wv * 0.5); }
      // v25h: the run and the counter: churned white water hugging her quarters aft of amidships, boiling under the counter, the churned
      // wake behind the rudder and the quarter waves rolling out on both sides into the wake path
      { float spq = max(spn, 0.6), aft = -q.x;
        float ch = clamp(0.5 + 0.8 * (0.65 * gnd(wp * 0.7 + vec2(0.0, uT * 0.4) + float(i) * 5.3).x + 0.35 * gnd(wp * 2.2 - vec2(uT * 0.6, 0.0)).x * (1.0 - smoothstep(0.08, 0.2, fp))) / 0.216 * 0.17, 0.0, 1.0);
        float qa = smoothstep(-0.1 * hl, 0.75 * hl, aft) * (1.0 - smoothstep(hl + 6.0, hl + 60.0, aft));
        wk += 1.0 * spq * qa * exp(-dp / (1.2 + 4.0 * smoothstep(0.0, hl, aft))) * (0.35 + 0.9 * ch);
        float sb2 = aft - hl;
        if (sb2 > -4.0) { float sp2 = max(sb2, 0.0); float hw = hb * 0.6 + 0.08 * sp2;
          wk += 1.0 * spq * exp(-pow(q.y / hw, 2.0) * 1.2) * exp(-sp2 / 25.0) * smoothstep(-4.0, 1.0, sb2) * (0.3 + 0.9 * ch);   // e-fold 25 m (was 55)
          float arm2 = abs(q.y) - (hb * 1.05 + 0.4 * sp2);
          wk += 0.7 * spq * exp(-pow(arm2 / (1.2 + 0.06 * sp2), 2.0)) * exp(-sp2 / 18.0) * smoothstep(-2.0, 2.0, sb2) * (0.3 + 0.9 * ch); } }
      wakeF += min(wk, 1.0) * uHd[i].z;
    } else {
      float y = c.x, tau = c.z, tsl = uHd[i].x; float d = hullD(q, hl, hb); float dp = max(d, 0.0);
      // the shadow: a ship-shaped darkness under the sea (a cinematic cheat: readable from far down; y only ramps it darker and
      // sharper as it rises; uHd.y >= 0 overrides the strength). Gone once the hull is at the surface.
      // v25c: a hull plan-form (the leading 8 m taper to a point), depth per station along the pitched hull (shallower = darker and
      // sharper), and a ramp across the beam instead of a flat clipped core; whitecaps thin over it, most over the leading 15 m
      // v25g: a ship seen from above, deep down: the hull's plan crisp (blur 0.18 m + 0.4 % of the depth, was 1.2 m + 3 %) and fainter than
      // her rig, which is shallower (the yards, tops and masts are drawn after this loop, darker and sharper)
      float yl = y + q.x * uHe[i].w; float depth = max(-(yl + 6.0), 0.0);
      float blur = (0.3 + 0.011 * depth) * mix(1.0, 0.55, smoothstep(hl - 16.0, hl - 2.0, q.x));   // sharpest at the stem, so the bow reads as a point (v25c lead: softer with depth, a shape under deep water, not a decal)
      float sd = hullSD(q, hl, hb);
      float sk = (uHd[i].y >= 0.0 ? uHd[i].y / 0.85 : 1.0) * mix(0.52, 0.8, smoothstep(-95.0, -30.0, yl));
      sk *= 1.0 - smoothstep(-14.0, -2.0, y);
      float foot = 1.0 - smoothstep(-blur, blur, sd);
      shadow = max(shadow, sk * foot * (0.85 + 0.15 * smoothstep(0.0, 0.6 * hb, -sd)));
      if (sk > 0.0) capThin = min(capThin, 1.0 - foot * min(sk * 1.6, 1.0) * (0.55 + 0.4 * smoothstep(hl - 17.0, hl - 13.0, q.x)));
      // the mast tips punching through: water sheeting off each spar, a splash ring that widens as it rises (pure in the tip's height)
      float tipF = 0.0;
      if (tau < 5.0) { for (int m = 0; m < 3; m++) { vec4 tp = uTp[i * 3 + m]; if (tp.z < -1.5 || tp.z > 40.0) continue;
        float dm = length(l - tp.xy); float rise = max(tp.z, 0.0);
        float core = exp(-pow(dm / (1.2 + 0.07 * rise), 2.0)) * (1.0 - smoothstep(10.0, 40.0, rise));
        float ring = exp(-pow((dm - (1.5 + 0.9 * rise)) / (0.7 + 0.1 * rise), 2.0)) * exp(-rise / 12.0);
        float brkR = smoothstep(0.35, 0.75, vn(vec2(atan(l.y - tp.y, l.x - tp.x) * 5.0, dm * 0.4) + float(m) * 7.0));   /* the ring torn into arcs */
        tipF += (2.2 * core * (0.6 + 0.6 * turb) + 1.5 * ring * brkR) * turb * smoothstep(-1.5, 0.0, tp.z);
        float chn = vn(wp * 0.55 + vec2(uT * 1.1, float(m) * 3.0)) * 0.6 + vn(wp * 1.9 - vec2(0.0, uT * 1.7)) * 0.4;   /* churn */
        float tb = exp(-pow(dm * (0.8 + 0.5 * chn) / (4.5 + 0.25 * rise), 2.0)) * smoothstep(-6.0, 0.0, tp.z) * (1.0 - smoothstep(10.0, 40.0, rise));
        tipF += tb * smoothstep(0.42, 0.68, chn) * 1.9;                    // white rafts boiling up round the spar (marbled below, v25e)
        tipB = max(tipB, tb * (0.45 + 0.55 * chn)); } }
      float pre = smoothstep(-2.5, -0.2, tau);
      float boil = pre * (1.0 - smoothstep(0.0, 14.0, tau)) * exp(-pow(dp / (hb * 0.9), 2.0));
      float pat = (pre > 0.0 || tsl > 0.0) ? fbmF(wp * 0.35 + vec2(0.0, uT * 0.9), fp * 0.35) : 0.5;
      float af = smoothstep(1.0 - boil * 1.1, 1.0 - boil * 1.1 + 0.25, pat) * 2.0 + tipF, ar = 0.0;
      // after the eruption (b80) and the slam (b86) the white field breaks up (v25c): from ~1 s after the slam it is cut by a marbled
      // mask (lanes, streaks and patches along the wind, dark water between) whose coverage falls to ~1/3 by 3.6 s; a thin bright
      // contact line where the hull meets the water and a short wake astern stay whole
      churnK = max(churnK, smoothstep(-0.6, 0.2, tau) * exp(-max(tau, 0.0) / 5.0) * exp(-dp / 28.0));   // v25d: the eruption's churn
      if (tau > 0.0) {
        af += 1.7 * exp(-tau / 3.0) * exp(-pow(dp / (hb * 0.7 + 3.0 * tau), 2.0)) * turb;     // the dome bursting white (v25h: less, shorter)
        vec4 we = uHe[i]; float dw = we.z > 0.5 ? max(hullD(q - vec2(we.x, 0.0), max(we.y, 1.0), hb), 0.0) : 1e3;   /* where the pitched hull really meets the water */
        af += exp(-dw / (5.0 + 1.5 * min(tau, 6.0))) * (0.5 + 1.7 * exp(-tau / 6.0)) * turb * 1.8 + exp(-dp / 20.0) * 1.0 * exp(-tau / 7.0) * (0.3 + pat);   // water pouring off the hull, the churned field round it
        float dws = we.z > 0.5 ? hullD(q - vec2(we.x, 0.0), max(we.y, 1.0), hb) : 1e3;          /* signed: the waterline beam is narrower than hb (tumblehome) */
        foamH += smoothstep(-0.5 * hb, -0.15 * hb, dws) * (exp(-max(dws, 0.0) / 0.7) * 1.8 * (0.7 + 0.3 * turb) + exp(-max(dws, 0.0) / 2.2) * 0.4 * turb * turb);   // the contact line: thin, bright, always whole
        for (int k = 0; k < 2; k++) { float cs = k == 0 ? 11.0 : 6.8; float front = 2.0 + cs * tau; float w = 2.5 + 0.6 * tau;
          ar += (k == 0 ? 1.2 : 1.5) * exp(-tau / 6.0) * exp(-pow((dp - front * 0.94) / w, 2.0)) * (0.4 + 0.6 * pat); }
        calm += 0.5 * exp(-dp / 30.0) * exp(-tau / 12.0);
      }
      if (tsl > 0.0) {   // the slam (b86): the hull smashes back down, a white wall thrown out and a splash ring
        af += 2.8 * exp(-tsl / 4.5) * exp(-pow(max(dp - 5.0 * tsl, 0.0) / (hb * 0.8 + 2.5 * tsl), 2.0)) * turb + 0.9 * exp(-dp / 24.0) * exp(-tsl / 7.0) * (0.3 + pat);
        for (int k = 0; k < 2; k++) { float cs = k == 0 ? 11.0 : 6.8; float front = 2.0 + cs * tsl; float w = 3.0 + 0.6 * tsl;
          ar += 1.5 * exp(-tsl / 6.0) * exp(-pow((dp - front * 0.94) / w, 2.0)) * (0.4 + 0.6 * pat); }
        calm += 0.6 * exp(-dp / 35.0) * exp(-tsl / 12.0);
        // the short wake: a churned trail astern (in her frame), streaked along its length
        float sb = -q.x - hl * 0.8; if (sb > 0.0) { float wv = abs(q.y) / (hb * 0.7 + 0.1 * sb); float sn = vn(vec2(sb / 6.0, q.y / 1.1) + 3.0);
          foamH += 0.9 * exp(-wv * wv) * exp(-sb / 22.0) * (0.45 + 0.75 * sn) * smoothstep(0.0, 1.5, tsl); }
      }
      float brk = smoothstep(0.6, 3.6, tsl) + 0.25 * smoothstep(4.0, 12.0, tsl);   // 0 to b87, ~1 by b93, 1.25 by b110
      vec4 weK = uHe[i]; float dW = weK.z > 0.5 ? abs(hullD(q - vec2(weK.x, 0.0), max(weK.y, 1.0), hb)) : dp;   // v25e: from where she pierces the surface, not her plan footprint
      float eK = smoothstep(-1.8, -0.9, tau) * smoothstep(0.8, 3.0, dW);   // v25h: the dome marbled from its first frame            // from the breach (b78) dark lanes, also over her submerged hull
      if ((brk > 0.0 || tau > -1.8) && af + ar > 0.01) {
        vec2 aw = vec2(dot(wp, uWind) - uT * uDrift * 1.6, dot(wp, vec2(-uWind.y, uWind.x)));
        vec2 g = aw + (vec2(vn(wp * 0.04 + 1.3), vn(wp * 0.04 + 7.9)) - 0.5) * 26.0;               // the big meander
        g += (vec2(vn(wp * 0.16), vn(wp * 0.16 + 4.4)) - 0.5) * 5.0;                               // and a finer one: marble
        float lane = 1.0 - abs(2.0 * fbm3(vec2(g.x / 30.0, g.y / 6.5), fp / 6.5) - 1.0);           // ridges: lanes along the wind
        float ptch = fbm3(g / 13.0 + 3.7, fp / 13.0);                                              // patches
        float strk = vn(vec2(g.x / 10.0, g.y / 0.8) + 2.0);                                         // fine streaks
        float M = max(lane * 0.85 + 0.15 * strk, ptch * 1.25 - 0.12);
        // M's quantiles (tools: measured on 2e5 samples): the threshold for coverage c is about MQ(1 - c)
        float c = clamp(1.0 - 0.72 * min(brk, 1.0) - 0.1 * max(brk - 1.0, 0.0) - 0.12 * smoothstep(25.0, 90.0, dp) * min(brk, 1.0), 0.05, 1.0);
        c = min(c, 1.0 - 0.68 * eK);                                                    // the eruption: half white beyond ~20 m
        c = max(c, (1.0 - smoothstep(0.5, 1.5, dW)) * mix(0.5, 0.45, smoothstep(1.5, 7.0, tsl)));  // white at her hull, with dark pockets; then breaking up
        float qv = MQ(1.0 - c);
        float m = smoothstep(qv - 0.035, qv + 0.035, M);
        float act = max(max(min(brk, 1.0), eK), smoothstep(-1.8, -0.9, tau));
        af = min(af, 2.6) * mix(1.0, m * (0.7 + 0.45 * smoothstep(qv, qv + 0.2, M)), act);   // v25e: lanes not saturated flat
        ar *= mix(1.0, 0.25 + 0.75 * m, act);
        laneK = max(laneK, act * (1.0 - smoothstep(qv - 0.08, qv + 0.02, M)) * smoothstep(1.5, 4.0, dW));
      }
      foamH += af + ar;
    }
  }
  // v25g: her rig in the shadow: the yards as crossbars, the fighting tops and trucks as dots, the masts as short lines (dots when she is
  // upright). Each is as dark and sharp as it is shallow: the rig is shallower than the hull, so it reads darkest and crispest.
  if (uRSn + uRDn > 0 && uRk > 0.0) { float rs = 0.0;
    for (int k = 0; k < NRS; k++) { if (k >= uRSn) break; vec4 sg = uRS[k], sy = uRSy[k]; float hh; float d = segD(l, sg.xy, sg.zw, hh);
      float bl = 0.2 + 0.009 * max(-sy.x, 0.0); float kk = sy.z * mix(0.6, 1.0, smoothstep(-90.0, -20.0, sy.x)) * (1.0 - smoothstep(-8.0, -1.5, sy.x));
      rs = max(rs, kk * (1.0 - smoothstep(sy.y - bl, sy.y + bl, d))); }
    for (int k = 0; k < NRD; k++) { if (k >= uRDn) break; vec4 dt = uRD[k]; float d = length(l - dt.xy);
      float bl = 0.2 + 0.009 * max(-dt.w, 0.0); float kk = mix(0.6, 1.0, smoothstep(-90.0, -20.0, dt.w)) * (1.0 - smoothstep(-8.0, -1.5, dt.w));
      rs = max(rs, kk * (1.0 - smoothstep(dt.z - bl, dt.z + bl, d))); }
    shadow = max(shadow, rs * uRk * 0.85); }   // never crushed to black: a bar stays ~0.4x the water round it
  float wt1 = -1.0, wt2 = 0.0;
  for (int i = 0; i < ${MAX_WAKES}; i++) { if (i >= uNWk) break;
    vec4 I = uWkI[i]; vec4 B = uWkB[i]; if (l.x < B.x || l.y < B.y || l.x > B.z || l.y > B.w) continue;
    int o = int(I.x), n = int(I.y); float wd = I.z; float best = 1e9, bage = 0.0;
    for (int j = 0; j < ${WAKE_PTS - 1}; j++) { if (j >= n - 1) break; vec3 a = uWk[o + j], bb = uWk[o + j + 1]; float h;
      float dd = segD(l, a.xy, bb.xy, h); if (dd < best) { best = dd; bage = mix(a.z, bb.z, h); } }
    float w = wd * (0.55 + 0.085 * bage); float k = best / w; if (k > 2.6) continue;
    if (wt1 < 0.0) { wt1 = clamp(0.5 + 0.63 * gnd(wp * 0.6 + vec2(uT * 0.3, 0.0)).x / 0.216 * 0.27, 0.0, 1.0); wt2 = clamp(0.5 + 0.63 * gnd(wp * 2.3 + 5.0).x / 0.216 * 0.27 * (1.0 - smoothstep(0.06, 0.15, fp)), 0.0, 1.0); } float t1 = wt1, t2 = wt2;
    float core = exp(-k * k * 1.3) * (0.3 + 0.7 * exp(-bage / 5.0)) * exp(-bage / 22.0);
    float edge = exp(-pow((best - w) / (0.8 + 0.06 * bage), 2.0)) * exp(-bage / 12.0) * 0.6;
    wakeF += min(core * (0.5 + 0.9 * t1 * t2) * 1.6 + edge * t1, 1.0);
    calm += exp(-k * k * 0.6) * exp(-bage / 30.0) * 0.7;
  }
  // v25i: all wake foam capped at 1 before the coverage lanes (x1.25), half from a lens above 40 m; with a long lens (narrower than ~50 mm)
  // it fades within 50-110 m of the lens, where it is large, defocused and fogged: a pale blob, not a wake (Fable r5 B2)
  float teleK = 1.0 - smoothstep(0.16, 0.26, uTanH);
  foamH += min(wakeF, 1.0) * 1.25 * mix(1.0, 0.5, smoothstep(30.0, 50.0, cameraPosition.y)) * mix(1.0, smoothstep(50.0, 110.0, dist), teleK);
  calm = clamp(calm, 0.0, 0.85);
  // ---- the normal: 32 swell + chop components + 40 short waves + capillary noise, each filtered by the pixel footprint
  float gust = smoothstep(0.25, 0.75, vn(wp * 0.018 + uWind * uT * 0.004)) * 0.6 + 0.6 * vn(wp * 0.06 - uWind * uT * 0.02);
  vec2 lw = l + (vec2(vn(wp * 0.11 + 2.3), vn(wp * 0.11 + 8.9)) - 0.5) * 1.4 + (vec2(vn(wp * 0.37), vn(wp * 0.37 + 5.1)) - 0.5) * 0.35;   // v25e: warped, so no two detail waves lock into a weave
  float sx = vSw.x, sy = vSw.y, sz = vSw.z, varL = 0.0;   // the swell's slope comes from the vertex stage (>= 18 m waves)
  for (int i = NS; i < NV; i++) { vec4 W = uW[i]; vec3 X = uWx[i]; float wf = 1.0 - smoothstep(6.0 * vSp, 10.0 * vSp, 6.2831853 / W.z);
    float npx = 6.2831853 / (W.z * fp); float f = smoothstep(4.0, 10.0, npx) * wf;   /* v25e: no sinusoid under ~7 px (the woven lattice) */
    if (f <= 0.0) { for (int j = i; j < NV; j++) { float kA = uW[j].z * uW[j].w; varL += 0.5 * kA * kA; } break; }
    float th = wrapP(X.y + W.z * dot(W.xy, lw)); float c = cos(th), s = sin(th); float kA = W.z * W.w;
    sx += W.x * kA * c * f; sz += W.y * kA * c * f; sy += X.x * W.z * s * f; varL += (1.0 - f * f) * 0.5 * kA * kA; }
  float fineA = (0.55 + 0.75 * gust) * (1.0 - calm);
  // v25f: the fine detail (1.6 m .. 3 cm) as rotated, wind-stretched gradient noise, one octave per halving: a continuum, not a few
  // wave trains, so no weave at any resolution; each octave fades out under ~3-6 px and its slope variance becomes roughness
  for (int o = 0; o < ND; o++) { vec4 D = uND[o]; float f = smoothstep(3.0, 6.0, 1.0 / (D.z * fp));
    float so = D.w * 0.70 * D.z * fineA;
    if (f <= 0.0) { for (int j = o; j < ND; j++) { float sj = uND[j].w * 0.70 * uND[j].z * fineA; varL += sj * sj; } break; }
    vec2 e1 = D.xy, e2 = vec2(-D.y, D.x);
    vec3 n = gnd(vec2(dot(e1, lw), 0.5 * dot(e2, lw)) * D.z + uNDo[o]);
    vec2 g = (e1 * n.y + e2 * (0.5 * n.z)) * (D.z * D.w * fineA);
    sx += g.x * f; sz += g.y * f; varL += (1.0 - f * f) * so * so; }
  vec3 N = normalize(vec3(-sx, 1.0 - sy, -sz));
  float a2 = clamp(0.0015 + 2.0 * varL, 0.0, 0.35);      // GGX alpha^2 from the slope variance the pixel could not resolve
  float NdV = dot(N, V); if (NdV < 0.02) { N = normalize(N + V * (0.02 - NdV)); NdV = 0.02; }
  // ---- foam: whitecaps (+ what they left), gale streaks, hulls and wakes; lacy coverage, bubble cells up close
  float along = dot(wp, uWind) - uT * uDrift * 1.6, across = dot(wp, vec2(-uWind.y, uWind.x));
  float acrossM = across + (vn(vec2(along / 70.0, across / 30.0)) - 0.5) * 14.0 + (vn(vec2(along / 18.0, across / 6.0)) - 0.5) * 2.5;  // lanes meander
  float lanes = fbm3(vec2(along / 40.0, acrossM / 0.6), fp / 0.6);
  float lanePatch = smoothstep(0.3, 0.75, vn(wp * 0.011 + 7.0)) * (0.5 + 0.5 * vn(vec2(along / 120.0, across / 9.0)));
  float streak = smoothstep(0.6, 0.85, lanes) * lanePatch * (0.4 + 0.6 * lanePatch) * uStreakK;
  // broad lanes: long bands of old foam (2-8 m wide, 60-200 m long, meandering, broken along their length): what a gale shows from above
  float acrossB = across + (vn(vec2(along / 160.0, across / 60.0)) - 0.5) * 40.0;
  float lanesB = fbm3(vec2(along / 80.0, acrossB / 1.6), fp / 1.6);
  float brk = smoothstep(0.35, 0.65, vn(vec2(along / 45.0, acrossB / 12.0)));
  streak = max(streak, smoothstep(0.6, 0.8, lanesB) * (0.35 + 0.65 * brk) * (0.4 + 0.6 * lanePatch) * 0.75 * uStreakK);
  float crest = smoothstep(0.2, 2.2, vHw - uHmean);
  // whitecaps (v25c): the breaking crest now (vCap) and what earlier crests left behind (vFoam), each cut by a wind-stretched fractal
  // edge field, so a cap has a broken edge, a brighter crest line and a translucent grey-green trail combed into streaks downwind
  vec2 ew = vec2(along * 0.4, across * 1.1) + (vec2(vn(wp * 0.07), vn(wp * 0.07 + 4.1)) - 0.5) * 7.0;   // v25d: stretched along the wind
  float E = gfbm3(ew * 0.24 + 11.0, fp * 0.24) * 0.75 + gfbm3(ew * 1.9 + 4.0, fp * 1.9) * 0.25;   // 4 m .. 0.13 m (v25h: gradient noise: no square blocks near the lens)
  float Eb = vn(wp * 0.021 + 3.3);                                             // some crests break harder than others: varied sizes
  // v25d: break every cap into wind-aligned pieces (about 14 x 4 m cells): no floe wider than ~15 m, lanes between
  // v25h: every gate of the caps on gradient noise (round, organic contours: value-noise thresholds drew square blocks next to the lens
  // and a regular comb from above). The streaks wander (4 m), a second field 25 degrees off the wind and an isotropic one break the
  // parallels and the spacing; each fades to its mean coverage once its cells fall under ~3 px
  float gk = 1.0 - smoothstep(0.12, 0.35, fp), kC = 1.0 - smoothstep(0.4, 1.0, fp), kP = 1.0 - smoothstep(0.5, 1.4, fp);
  vec2 aw2 = vec2(along, across) + vec2(gnd(wp * 0.11 + 3.1).x, gnd(wp * 0.11 + 7.7).x) * 4.0 * kP;
  vec2 ro25 = vec2(0.906 * along + 0.423 * across, -0.423 * along + 0.906 * across);
  float gA = gk * gnd(vec2(aw2.x / 6.0, aw2.y / 0.9) + 4.4).x, gB = gk * gnd(vec2(ro25.x / 2.4, ro25.y / 1.2) + 2.2).x, gC = kC * gnd(wp * 0.55 + 9.1).x;
  float pz = kP * (0.7 * gnd(vec2(aw2.x / 10.0, aw2.y / 3.0) + 1.7).x + 0.3 * gk * gnd(vec2(aw2.x / 4.0, aw2.y / 1.2) + 6.1).x) / 0.165;
  float piece = smoothstep(-1.2, 0.7, pz);
  float strk = clamp(0.5 + 0.8 * gA, 0.0, 1.0);
  float capD = vCap * (0.6 + 0.5 * crest) * (0.55 + 0.9 * Eb) * uFoamK * 0.55 * capThin * (0.3 + 0.7 * piece) * (0.4 + 0.8 * strk);
  float capX = capD + (E - 0.5) * 1.25 - 0.22 * smoothstep(0.12, 0.6, fp);   // far away: fewer, smaller caps
  float sgS = 0.216 * sqrt(gk * gk * 1.1525 + kC * kC * 0.1225) + 1e-4;
  float sgW = 0.25 + clamp(fp * 4.0, 0.0, 0.8);                              // the edge, in standard deviations (wider far away)
  float sg = mix(0.35, smoothstep(0.385 - sgW, 0.385 + sgW, (0.95 * gA + 0.5 * gB + 0.35 * gC) / sgS), max(gk, kC));   // ~35 % kept
  float por = smoothstep(0.3, 0.68, gfbm3(vec2(aw2.x * 0.45, aw2.y * 1.8) + 3.0, fp * 1.8));   // the body: porous foam combed downwind
  float fw0 = clamp(fp * 0.3, 0.0, 0.22); float capB = smoothstep(0.26 - fw0, 0.46 + fw0, capX);   // feathered more with distance
  // v25f: a cap is a bundle of wind streaks (about 7 x 0.8 m), not a sheet: gaps open between the streaks, the crest line is broken into
  // segments (about 5 x 1.8 m), and every edge widens with the pixel footprint (never a hard edge, at least ~3 px of feather)
  float cg = mix(0.5, smoothstep(-0.4 - sgW, 0.75 + sgW, gk * gnd(vec2(aw2.x / 5.0, aw2.y / 1.8) + 8.1).x / 0.216), max(gk, kC));
  float capCov = capB * sg * clamp(0.1 + 0.68 * por + 0.2 * smoothstep(0.8, 1.2, capX), 0.0, 0.85);
  float capCore = smoothstep(0.25 - fw0, 0.6 + fw0, vLead * (0.55 + 0.9 * Eb) + (E - 0.5) * 0.7) * capB * cg * mix(0.5, 1.0, sg);   // the crest line, broken
  float tS = gfbm3(vec2(aw2.x / 6.0, aw2.y / 0.45) + 5.0, fp / 0.45);          // combed downwind (gradient noise, wandering)
  float trD = vFoam * uFoamK * 0.8 * (0.6 + 0.6 * Eb) * capThin;
  float trailCov = smoothstep(0.45, 0.95, trD * (0.35 + 0.65 * piece) * (0.3 + 0.9 * sg) + (E - 0.5) * 0.5 + (tS - 0.5) * 1.1) * 0.3;   // v25f: thin streaks, never a slab or a comb
  float fa = streak * 0.7 * capThin + foamH;
  // marbled foam (hulls, wakes, streaks): a network of bubble rafts (Voronoi edges, warped, stretched downwind) whose strands thicken
  // with density until they close into solid white; below the pixel footprint it falls to its mean coverage (no sparkle at distance)
  float fd = clamp(fa, 0.0, 2.0); float cov = 0.0, bub = 1.0, lace = 1.0;
  if (fd + trD + capD > 0.004) {
    float netM = clamp(fd * 0.55, 0.0, 1.0);
    if (fp < 0.35) { vec2 fw = vec2(along * 0.55, across) * 2.6; fw += (vec2(vn(wp * 0.7), vn(wp * 0.7 + 9.1)) - 0.5) * 2.2;
      vec2 vc = voro(fw); float edge = vc.y - vc.x; float near = 1.0 - smoothstep(0.12, 0.35, fp);
      float net = 1.0 - smoothstep(-0.04, 0.08 + 0.5 * fd * fd, edge);
      if (fp < 0.05) { vec2 vc2 = voro(fw * 3.1 + 4.0); net = max(net, (1.0 - smoothstep(0.0, 0.04 + 0.4 * fd * fd, vc2.y - vc2.x)) * 0.8 * (1.0 - smoothstep(0.025, 0.05, fp))); }
      float veil = clamp(fd * 0.55, 0.0, 1.0) * (0.55 + 0.72 * gnd(fw * 0.9).x + 0.36 * gnd(fw * 2.3).x);   /* v25h: gradient noise */
      netM = mix(netM, mix(veil, net, smoothstep(0.55, 1.3, fd)), near);   // thin foam: a soft veil; dense foam: rafts with holes
      lace = mix(1.0, 0.6 + 0.4 * (1.0 - smoothstep(0.0, 0.3, edge)), 1.0 - smoothstep(0.02, 0.06, fp)); }   // the trail up close: strands of a bubble net
    float pat = gfbm3(wp * 0.45 + vec2(2.0, 7.0), fp * 0.45);
    cov = netM * smoothstep(0.05, 0.45, fd + (pat - 0.5) * 0.6);
    cov = max(cov, smoothstep(1.2, 2.2, fa + (pat - 0.5) * 0.8));
    cov *= 0.28 + 0.72 * smoothstep(0.35, 1.3, fa);             // thin foam is translucent, a breaking crest opaque
    if (fp < 0.04) { vec2 b1 = voro(wp * 22.0); bub = mix(1.0, 0.7 + 0.3 * smoothstep(0.02, 0.18, b1.y - b1.x), 1.0 - smoothstep(0.015, 0.04, fp));
      if (fp < 0.016) { vec2 b2 = voro(wp * 55.0 + 7.0); bub *= mix(1.0, 0.8 + 0.2 * smoothstep(0.02, 0.2, b2.y - b2.x), 1.0 - smoothstep(0.006, 0.016, fp)); } }
  }
  trailCov *= lace * (1.0 - laneK);
  cov *= 1.0 - 0.85 * laneK;
  // v25f: dense foam is never flat at any distance: bubble rafts (warped Voronoi rims, 0.25-0.6 m), wind streaks and holes (0.1-1 m),
  // darker aerated patches; each scale fades out once it falls under ~2 px, so nothing aliases
  float denseK = smoothstep(0.35, 0.85, cov);
  float albF = 1.0;
  if (denseK > 0.0) {
    float kMid = 1.0 - smoothstep(0.12, 0.45, fp), kFine = 1.0 - smoothstep(0.04, 0.14, fp);
    vec2 rw = wp + (vec2(vn(wp * 0.9 + 3.1), vn(wp * 0.9 + 7.7)) - 0.5) * 0.8 + uWind * uT * 0.35;
    vec2 rv = voro(vec2(dot(rw, uWind) * 1.6, dot(rw, vec2(-uWind.y, uWind.x)) * 2.6));      // rafts ~0.6 x 0.4 m
    float rim = 1.0 - smoothstep(0.0, 0.16, rv.y - rv.x);
    float hole = smoothstep(0.42, 0.62, rv.x);                                                  // cell centres: gaps of darker water
    float st = clamp(0.5 + 0.8 * gnd(vec2(dot(rw, uWind) * 0.7, dot(rw, vec2(-uWind.y, uWind.x)) * 6.0)).x, 0.0, 1.0);   // streaks ~1.4 x 0.17 m (v25h: gradient noise)
    float fin = fbmF(rw * 7.0, fp * 7.0);                                                       // 0.14 m .. 1 cm
    float patchA = fbm3(rw * 0.55 + 9.0, fp * 0.55);                                            // 1.8 m aerated patches
    albF = 1.0 + denseK * (kMid * (0.22 * rim - 0.30 * hole + 0.22 * (st - 0.5) * 2.0 + 0.35 * (patchA - 0.5) * 2.0) + kFine * 0.25 * (fin - 0.5) * 2.0);
    cov *= 1.0 - denseK * kMid * 0.45 * hole * smoothstep(0.45, 0.25, patchA);               // holes open where the patch is thin
  }
  // ---- light
  vec3 L = normalize(uKeyDir); vec3 H = normalize(V + L);
  float NdL = max(dot(N, L), 0.0), NdH = max(dot(N, H), 0.0), VdH = max(dot(V, H), 0.0);
  vec3 R = reflect(-V, N); float under = 1.0; if (R.y < 0.0) { R = normalize(vec3(R.x, -R.y * 0.3, R.z)); under = 0.55; }
  float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0); F *= 1.0 / (1.0 + 3.0 * sqrt(a2) * (1.0 - NdV));
  vec3 refl = skyR(R, sqrt(sqrt(a2)) * 0.8) * under;
  float ka2 = a2 + 0.004; float Dg = ka2 / (3.14159 * pow(NdH * NdH * (ka2 - 1.0) + 1.0, 2.0));
  float Vis = 0.5 / (NdL * sqrt(NdV * NdV * (1.0 - ka2) + ka2) + NdV * sqrt(NdL * NdL * (1.0 - ka2) + ka2) + 1e-5);
  float Fh = 0.02 + 0.98 * pow(1.0 - VdH, 5.0);
  vec3 glint = uKeyCol * uKeyI * Dg * Vis * NdL * Fh * uGlint * smoothstep(-0.02, 0.06, L.y);
  // the body of the water: dark slate-teal, lit by the overcast; light through thin backlit crests (sub-surface)
  vec3 body = uDeep * (uAmb * 1.4 + uKeyCol * uKeyI * 0.10 * (0.4 + 0.6 * max(N.y, 0.0))) * (1.0 + 2.2 * NdV * NdV);
  { vec3 Nsw = normalize(vec3(-vSw.x, 1.0 - vSw.y, -vSw.z));                // v25f: on the swell's normal (the fine one quilted it)
    body += uSSS * uKeyI * 0.11 * smoothstep(0.45, 0.95, max(dot(Nsw, V), 0.0)); }   // v25e: looking down, the water column glows faintly green
  vec2 vh = normalize(-V.xz + 1e-5); float back = pow(max(dot(vh, normalize(L.xz + 1e-5)), 0.0), 3.0);
  float thin = smoothstep(0.4, 3.0, vHw - uHmean) * (0.6 + 0.4 * smoothstep(0.1, 0.5, vCrest));   // v25h: the waves' own height
  float sssK = back * thin * (0.3 + 0.7 * pow(1.0 - NdV, 2.0)) * clamp(dot(N, -normalize(vec3(L.x, 0.0, L.z))) * 1.5 + 0.3, 0.0, 1.0);
  vec3 sss = uSSS * uKeyI * sssK;
  shadow *= 1.0 - tipB;                                  // churned water round a breaking truck is pale, never a hole
  sss *= 1.0 - shadow * 0.8;
  body *= 1.0 - shadow * 0.6;
  body += vec3(0.6, 0.75, 0.85) * uFlashI * 0.04 * uDeep * 40.0;
  vec3 water = mix(body + sss, refl, F) + glint;
  water = mix(water, uSSS * uKeyI * 1.1 + uAmb * 0.6 + body, churnK * 0.45);   // aerated green water in the pockets of the eruption
  water = mix(water, uSSS * uKeyI * 1.3 + uAmb * 1.5 + body, tipB * 0.55);   // aerated white-green water over the boil
  water = mix(water, water * 0.3 + body * 0.06, shadow * 0.72);  // v25d: acts on the reflection too (grazing views); ~0.45x at most
  // foam is lit by the swell under it (v25c): the swell's own normal (wrapped key) and the trough's shade, so the swell reads through it
  vec3 Ns = normalize(vec3(-vSw.x, 1.0 - vSw.y, -vSw.z));
  float fsw = clamp(dot(Ns, L) * 0.9 + 0.35, 0.0, 1.0) * (0.78 + 0.22 * smoothstep(-2.5, 2.5, vH - uHmean));
  float lump = (churnK > 0.01 || cov > 0.3) ? gfbm3(wp * 0.42 + vec2(uT * 0.7, -uT * 0.45), fp * 0.42) * 0.6 + gfbm3(wp * 1.4 + vec2(-uT * 0.5, uT * 0.3), fp * 1.4) * 0.4 : 0.5;
  float lumpK = max(churnK, 0.6 * smoothstep(0.3, 0.9, cov));                // v25e: dense foam is never flat: lumps, rafts, shade
  float lumpF = mix(1.0, 0.58 + 0.7 * smoothstep(0.32, 0.68, lump), lumpK);
  vec3 foamCol = vec3(0.86, 0.9, 0.92) * (uAmb * (1.2 + 1.2 * fsw) + uKeyCol * uKeyI * (0.12 + 0.18 * NdL) * (0.35 + 0.65 * fsw) + vec3(0.7, 0.75, 0.9) * uFlashI * 0.5);
  foamCol += vec3(0.5, 0.56, 0.6) * uKeyI * back * 0.06 * (1.0 - cov * 0.5);   // backlit thin foam glows a little
  vec3 col = mix(water, mix(water, foamCol, 0.75) * vec3(0.80, 0.92, 0.90) * bub, trailCov);   // trailing foam: translucent, grey-green
  col = mix(col, foamCol * bub * lumpF * max(albF, 0.35), cov * 0.94);
  col = mix(col, foamCol * bub * (1.0 + 0.18 * capCore), clamp(max(capCov * 0.9, capCore * 0.8), 0.0, 1.0));
  col *= 1.0 - shadow * 0.38;   // v25d: the mass under her dims the foam and streaks over it too, so it reads at any view angle
  // spindrift: spray torn off the breaking crests, a translucent streaked veil blowing downwind over the lip
  float sprayN = vn(vec2(along * 0.35 - uT * 9.0, across * 2.2)) * 0.6 + vn(vec2(along * 0.9 - uT * 14.0, across * 5.0)) * 0.4;
  float spray = smoothstep(0.38, 0.62, vCrest) * smoothstep(0.6, 2.4, vHw - uHmean) * smoothstep(0.35, 0.75, sprayN) * uSpray;
  col = mix(col, foamCol * 0.95 + vec3(0.5, 0.56, 0.6) * uKeyI * back * 0.05, clamp(spray, 0.0, 0.55));
  // ---- haze: into the fog colour, warmed toward the sky's horizon in this direction so the sea meets the sky
  float fogF = 1.0 - exp(-pow(uFogD * dist, 2.0));
  if (fogF > 0.003) { vec3 hd = normalize(vec3(-V.x, 0.0, -V.z)); col = mix(col, hazeAt(hd), fogF); }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ---------------------------------------------------------------- the polar grid (camera-centred, no holes to the horizon)
function polarGrid(nTheta, a, rMax) {
  const c = 0.012 / a;                             // first ring ~1.2 cm out
  const rings = []; for (let i = 0; ; i++) { const r = c * (Math.exp(a * i) - 1); rings.push(r); if (r > rMax) break; }
  const nr = rings.length; const pos = new Float32Array((1 + (nr - 1) * nTheta) * 3);
  pos[0] = 0; pos[1] = 0.01; pos[2] = 0; let o = 3;
  for (let i = 1; i < nr; i++) { const r = rings[i], sp = Math.max(rings[i] - rings[i - 1], (TAU * r) / nTheta);
    const off = (i % 2) * 0.5;                     // stagger alternate rings: near-equilateral triangles
    for (let j = 0; j < nTheta; j++) { const th = ((j + off) / nTheta) * TAU; pos[o++] = r * Math.cos(th); pos[o++] = sp; pos[o++] = r * Math.sin(th); } }
  const idx = []; for (let j = 0; j < nTheta; j++) idx.push(0, 1 + ((j + 1) % nTheta), 1 + j);
  for (let i = 1; i < nr - 1; i++) { const A = 1 + (i - 1) * nTheta, B = 1 + i * nTheta; const odd = i % 2;
    for (let j = 0; j < nTheta; j++) { const j1 = (j + 1) % nTheta;
      if (!odd) { idx.push(A + j, A + j1, B + j); idx.push(A + j1, B + j1, B + j); }
      else { idx.push(A + j, B + j1, B + j); idx.push(A + j, A + j1, B + j1); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7); return { geometry: g, rings: nr, verts: pos.length / 3 };
}

// ---------------------------------------------------------------- createOcean
export function createOcean({ swell, chop = 0.78, windTo = [0, -1], windSpeed = 21, quality = 'final', seed = 7,
  swellDisp = null, hero = null, heroGrid = { size: 480, n: 128 }, look = {} } = {}) {
  const fin = quality !== 'animatic';
  const wt = Array.isArray(windTo) ? new THREE.Vector2(windTo[0], windTo[1]) : new THREE.Vector2(windTo.x, windTo.z);
  wt.normalize(); const wAng = Math.atan2(wt.y, wt.x);
  const NS = swell.length, R = rng(seed);
  // vertex waves: the swell EXACTLY as layout.js (horizontal amplitude chop / (k N)), then the chop (wind-sea shorter than the swell)
  const waves = swell.map((w) => { const k = w.k ?? TAU / w.L; let dx = w.dx, dz = w.dz;
    if (dx == null) { const c = Math.cos(w.dir), s = Math.sin(w.dir); dx = wt.x * c - wt.y * s; dz = wt.x * s + wt.y * c; }
    return { dx, dz, k, A: w.A, q: chop / (k * NS), w: w.w ?? Math.sqrt(G * k), ph: w.ph }; });
  const NC = fin ? 24 : 12; const chopW = [];
  let sumKA = 0;
  for (let i = 0; i < NC; i++) { const L = 16 * Math.pow(1.2 / 16, i / (NC - 1)) * (0.94 + 0.12 * R()); const k = TAU / L;
    const sg = R() < 0.5 ? -1 : 1; const ang = wAng + sg * 1.15 * Math.pow(R(), 1.4); const kA = 0.058 * (0.8 + 0.4 * R()) * Math.sqrt(24 / NC);
    chopW.push({ dx: Math.cos(ang), dz: Math.sin(ang), k, A: kA / k, w: Math.sqrt(G * k + 0.074e-3 * k * k * k), ph: R() * TAU }); sumKA += kA; }
  const lam = 0.22 / sumKA; chopW.forEach((w) => { w.q = lam * w.A; });
  const VW = waves.concat(chopW); const NV = VW.length;
  const NF = fin ? 28 : 12; const fineW = [];
  for (let i = 0; i < NF; i++) { const L = 1.4 * Math.pow(0.04 / 1.4, i / (NF - 1)) * (0.92 + 0.16 * R()); const k = TAU / L;
    const sg = R() < 0.5 ? -1 : 1; const ang = wAng + sg * 1.5 * Math.pow(R(), 1.1); const kA = 0.045 * (0.75 + 0.5 * R()) * Math.sqrt(40 / NF) * (L < 0.1 ? 0.7 : 1) * 0.92;
    fineW.push({ dx: Math.cos(ang), dz: Math.sin(ang), k, A: kA / k, w: Math.sqrt(G * k + 0.074e-3 * k * k * k), ph: R() * TAU }); }
  // the fine-detail octaves (v25f): axis = the wind + a jitter, lambda halving (x 0.525), height amplitude 0.12 lambda
  const ND = fin ? 7 : 4; const ndJ = [0.0, 0.55, -0.6, 0.35, -0.3, 0.8, -0.75];
  const NDO = Array.from({ length: ND }, (_, o) => { const L = 1.6 * Math.pow(0.525, o), a = wAng + ndJ[o];
    return { c: Math.cos(a), s: Math.sin(a), L, A: 0.12 * L * (L < 0.1 ? 0.75 : 1), cph: Math.sqrt(G * L / TAU) }; });
  // geometry
  const grid = fin ? polarGrid(512, 0.0123, 40000) : polarGrid(192, 0.033, 40000);
  const env0 = null;
  const U = {
    uCam: { value: new THREE.Vector3() }, uT: { value: 0 }, uWind: { value: wt.clone() }, uDrift: { value: 0.03 * windSpeed }, uHmean: { value: 0 },
    uW: { value: VW.map((w) => new THREE.Vector4(w.dx, w.dz, w.k, w.A)) }, uWx: { value: VW.map(() => new THREE.Vector3()) },
    uND: { value: NDO.map((d) => new THREE.Vector4(d.c, d.s, 1 / d.L, d.A)) }, uNDo: { value: NDO.map(() => new THREE.Vector2()) },
    uFoamJ: { value: new THREE.Vector2(...(look.foamJ || [0.76, 0.55])) }, uFoamK: { value: look.foamK ?? 1.9 }, uStreakK: { value: look.streakK ?? 1.0 }, uRingA: { value: look.ringA ?? 1.8 }, uSpray: { value: look.spray ?? 1.0 },
    uKeyDir: { value: new THREE.Vector3(0, 0.26, -1).normalize() }, uKeyCol: { value: new THREE.Color(0xdfe6ee) }, uKeyI: { value: 3 },
    uFlashDir: { value: new THREE.Vector3(0, 0.3, -1).normalize() }, uFlashI: { value: 0 },
    uFogCol: { value: new THREE.Color(0.13, 0.145, 0.165) }, uFogD: { value: 0.00035 }, uFogSky: { value: look.fogSky ?? 0.6 },
    uDeep: { value: new THREE.Color(...(look.deep || [0.012, 0.027, 0.031])) }, uSSS: { value: new THREE.Color(...(look.sss || [0.012, 0.055, 0.045])) },
    uAmb: { value: new THREE.Color(...(look.amb || [0.075, 0.085, 0.1])) }, uEnvI: { value: 1 }, uGlint: { value: look.glint ?? 0.6 },
    uNH: { value: 0 }, uHa: { value: Array.from({ length: MAX_HULLS }, () => new THREE.Vector4()) }, uHb: { value: Array.from({ length: MAX_HULLS }, () => new THREE.Vector4()) },
    uHc: { value: Array.from({ length: MAX_HULLS }, () => new THREE.Vector4()) }, uHd: { value: Array.from({ length: MAX_HULLS }, () => new THREE.Vector4()) }, uHe: { value: Array.from({ length: MAX_HULLS }, () => new THREE.Vector4()) },
    uTp: { value: Array.from({ length: MAX_HULLS * 3 }, () => new THREE.Vector4(0, 0, -99, 0)) },
    uTanH: { value: 0.4 }, uRSn: { value: 0 }, uRDn: { value: 0 }, uRk: { value: 0 }, uRS: { value: Array.from({ length: NRS }, () => new THREE.Vector4()) }, uRSy: { value: Array.from({ length: NRS }, () => new THREE.Vector4()) }, uRD: { value: Array.from({ length: NRD }, () => new THREE.Vector4()) },
    uNWk: { value: 0 }, uWkI: { value: Array.from({ length: MAX_WAKES }, () => new THREE.Vector4()) }, uWkB: { value: Array.from({ length: MAX_WAKES }, () => new THREE.Vector4()) }, uWk: { value: Array.from({ length: MAX_WAKES * WAKE_PTS }, () => new THREE.Vector3()) },
    envMap: { value: env0 }, uHaze: { value: new THREE.Vector3() }, uHazeKey: { value: new THREE.Vector3() }, uHazeKeyH: { value: new THREE.Vector2(0, -1) }, uHzKey: { value: new THREE.Vector3(0, 0, -1) }, uHzKeyCol: { value: new THREE.Vector3() }, uHazeOn: { value: 0 }, uHeroTex: { value: null }, uHeroBox: { value: new THREE.Vector4(0, 0, 1, 2) }, uHeroOn: { value: 0 },
  };
  const baseDefines = { NV, ND, NS, NRS, NRD, NJ: fin ? 16 : 8, NLAG: fin ? 6 : 2 };
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: FS, defines: Object.assign({}, baseDefines), fog: false, lights: false });
  mat.extensions = { derivatives: true };
  const mesh = new THREE.Mesh(grid.geometry, mat); mesh.frustumCulled = false; mesh.name = 'ocean';
  mesh.userData.noBatch = true; mesh.receiveShadow = false; mesh.castShadow = false;
  // mean surface height (for the crest-lip glow): zero for Gerstner
  let envKind = 'none';
  function setEnv(env) {
    let kind = 'none';
    if (env && env.isCubeTexture) kind = 'cube'; else if (env && env.mapping === THREE.CubeUVReflectionMapping) kind = 'cubeuv';
    U.envMap.value = kind === 'none' ? null : env;
    const key = kind + (kind === 'cubeuv' ? env.image.height : '');
    if (key === envKind) return; envKind = key;
    const d = Object.assign({}, baseDefines);
    if (kind === 'cube') d.OCEAN_ENV_CUBE = '';
    if (kind === 'cubeuv') { const h = env.image.height; const maxMip = Math.log2(h) - 2; d.OCEAN_ENV_CUBEUV = ''; d.ENVMAP_TYPE_CUBE_UV = '';
      d.CUBEUV_TEXEL_HEIGHT = (1 / h).toFixed(9); d.CUBEUV_TEXEL_WIDTH = (1 / (3 * Math.max(Math.pow(2, maxMip), 7 * 16))).toFixed(9); d.CUBEUV_MAX_MIP = maxMip.toFixed(1); }
    mat.defines = d; mat.needsUpdate = true;
  }
  // per frame (pure): store t and the light/hull/wake state; the camera-relative phases are set when the mesh is drawn
  let T = 0; let state = { hulls: [], wakes: [] }; let domeScene = null, dome = null;
  const tmpF = new THREE.Vector3();
  const _rq = new THREE.Quaternion(), _rqi = new THREE.Quaternion(), _rp = new THREE.Vector3(), _rl = new THREE.Vector3(), _ra = new THREE.Vector3(), _rb = new THREE.Vector3(), _rm = new THREE.Vector3();
  function update(t, o = {}) {
    T = t; U.uT.value = t; state = { hulls: o.hulls || [], wakes: o.wakes || [], haze: o.haze || null };
    if (o.key) { if (o.key.dir) U.uKeyDir.value.copy(o.key.dir).normalize(); if (o.key.color != null) U.uKeyCol.value.set(o.key.color); if (o.key.intensity != null) U.uKeyI.value = o.key.intensity; }
    if (o.fog) { if (o.fog.color != null) U.uFogCol.value.set(o.fog.color); if (o.fog.density != null) U.uFogD.value = o.fog.density; }
    const fl = o.flash || {}; U.uFlashI.value = fl.intensity || 0; if (fl.dir) U.uFlashDir.value.copy(fl.dir).normalize();
    U.uEnvI.value = o.envIntensity ?? 1; setEnv(o.env || null);
    if (o.tune) applyTune(o.tune);
  }
  function applyTune(tw) { for (const [k, v] of Object.entries(tw)) { const u = U[k]; if (!u) continue; if (u.value && u.value.set && Array.isArray(v)) u.value.set(...v); else u.value = v; } }
  // ---- the hero wave (layout.js): any term beyond the 8 Gerstner components. hero(x0, z0, t) -> [dx, dy, dz] at the rest point, or
  // swellDisp (layout's full function): the hero is then swellDisp minus our own swell, so whatever layout adds is drawn exactly.
  // Evaluated on a world-aligned grid round the camera (no swimming), cached on (t, grid origin), read in the vertex shader.
  const _s = [0, 0, 0], _f = [0, 0, 0];
  const heroFn = hero ? (x, z, t, o) => { const r = hero(x, z, t, o); if (r && r !== o) { o[0] = r[0]; o[1] = r[1]; o[2] = r[2]; } return o; }
    : swellDisp ? (x, z, t, o) => { swellDisp(x, z, t, _f); dispAt(waves, x, z, t, _s); o[0] = _f[0] - _s[0]; o[1] = _f[1] - _s[1]; o[2] = _f[2] - _s[2]; return o; } : null;
  const HN = heroGrid.n, HC = heroGrid.size / (HN - 1);
  const heroData = heroFn ? new Float32Array(HN * HN * 4) : null;
  const heroTex = heroFn ? new THREE.DataTexture(heroData, HN, HN, THREE.RGBAFormat, THREE.FloatType) : null;
  if (heroTex) { heroTex.minFilter = heroTex.magFilter = THREE.NearestFilter; heroTex.generateMipmaps = false; U.uHeroTex.value = heroTex; }
  let heroKey = '';
  function heroUpdate(t, X, Z) {
    if (!heroFn) { U.uHeroOn.value = 0; return; }
    const ox = Math.floor((X - heroGrid.size / 2) / HC) * HC, oz = Math.floor((Z - heroGrid.size / 2) / HC) * HC; const key = t + '|' + ox + '|' + oz;
    if (key !== heroKey) { heroKey = key; const o = [0, 0, 0];
      let mx = 0; for (let j = 0; j < HN; j += 12) for (let i = 0; i < HN; i += 12) { heroFn(ox + i * HC, oz + j * HC, t, o); mx = Math.max(mx, Math.abs(o[0]), Math.abs(o[1]), Math.abs(o[2])); }
      heroActive = mx > 1e-4;
      if (heroActive) { for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) { heroFn(ox + i * HC, oz + j * HC, t, o); const k = (j * HN + i) * 4; heroData[k] = o[0]; heroData[k + 1] = o[1]; heroData[k + 2] = o[2]; }
        heroTex.needsUpdate = true; } }
    U.uHeroOn.value = heroActive ? 1 : 0; U.uHeroBox.value.set(ox - X, oz - Z, HC, HN);
  }
  let heroActive = false;
  // camera-relative phases in double precision (k x reaches 10^5 rad on the fine waves: never in float32 on the GPU)
  mesh.onBeforeRender = (renderer, scene, camera) => {
    const cx = camera.position.x, cz = camera.position.z; // camera's world position (it has no parent in the films)
    camera.getWorldPosition(tmpF); const X = tmpF.x, Z = tmpF.z; U.uCam.value.set(X, 0, Z);
    U.uTanH.value = camera.isPerspectiveCamera ? Math.tan(camera.fov * Math.PI / 360) / (camera.zoom || 1) : 1;   // the lens's half-height tangent
    heroUpdate(T, X, Z);
    // the storm dome (engine/stormsky.js) in this scene: its horizon haze is the far sea's colour (or opts.haze: { color, keyColor, keyDir })
    if (state.haze) { const h = state.haze; U.uHazeOn.value = 1; U.uHaze.value.set(...h.color); U.uHazeKey.value.set(...h.keyColor); const kd = new THREE.Vector3(...h.keyDir).normalize();
      U.uHzKey.value.copy(kd); U.uHazeKeyH.value.set(kd.x, kd.z).normalize(); U.uHzKeyCol.value.set(0, 0, 0); }
    else { if (domeScene !== scene) { domeScene = scene; dome = scene.getObjectByName('stormSky') || null; }
      const du = dome && dome.userData.uniforms; U.uHazeOn.value = du ? 1 : 0;
      if (du) { const ex = du.uExposure.value; U.uHaze.value.copy(du.uHaze.value).multiplyScalar(ex); U.uHazeKey.value.copy(du.uHazeKey.value).multiplyScalar(ex);
        U.uHazeKeyH.value.copy(du.uKeyH.value); U.uHzKey.value.copy(du.uKey.value); U.uHzKeyCol.value.copy(du.uKeyCol.value).multiplyScalar(du.uSun.value * ex); } }
    for (let i = 0; i < NV; i++) { const w = VW[i]; const th = w.k * (w.dx * X + w.dz * Z) - w.w * T + w.ph; U.uWx.value[i].set(w.q, th % TAU, w.w); }
    const wrap = (v) => ((v % 1024) + 1024) % 1024;   // the noise hash is periodic in 1024 cells: wrap in double precision here
    NDO.forEach((d, o) => { U.uNDo.value[o].set(wrap((d.c * X + d.s * Z - d.cph * T) / d.L), wrap(0.5 * (-d.s * X + d.c * Z) / d.L)); });
    // hulls (camera-relative centre, bow direction)
    const H = state.hulls.slice(0, MAX_HULLS); U.uNH.value = H.length;
    H.forEach((h, i) => { const p = h.pos; const px = p.x ?? p[0], pz = p.z ?? p[2]; const q = h.quat; const qq = q.isQuaternion ? q : new THREE.Quaternion(...q);
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(qq); const fl = Math.hypot(f.x, f.z) || 1;
      U.uHa.value[i].set(px - X, pz - Z, f.x / fl, f.z / fl);
      U.uHb.value[i].set(h.len / 2 * fl, h.beam / 2, h.speed || 0, h.kind === 'ash' ? 1 : 0);    // the waterplane seen from above shortens with pitch
      // the wetted part of the keel: sections whose keel is below the sea (bow-up: the stern half; bow-down: the bow), along-offset in xz
      { const hl = h.len / 2, sp = f.y, cp = fl, py = (p.y ?? p[1]), dr = h.draft ?? hl * 0.2; let a = -hl, b = hl;
        if (Math.abs(sp) > 0.02) { const uw = (dr * cp - py) / sp; if (sp > 0) b = Math.min(hl, uw); else a = Math.max(-hl, uw); }
        else if (py - dr > 0) { a = 0; b = 0; }
        const wet = b > a ? 1 : 0; U.uHe.value[i].set((a + b) / 2 * cp, Math.max(b - a, 0) / 2 * cp, wet, sp / Math.max(cp, 0.05)); }
      const y = h.y ?? (p.y ?? p[1]); const mast = h.mast ?? h.len * 0.95; U.uHc.value[i].set(y, h.emerge ?? 1, h.erupt != null ? T - h.erupt : -1e4, mast);
      U.uHd.value[i].set(h.slam != null ? T - h.slam : -1e4, h.shadow ?? -1, h.wake ?? 1, 0);   // z: her wake gain (v25i)
      // mast tips (world [x, y, z]; default: three masts on the centreline at 0.33 / 0 / -0.34 of the half length, 0.9 / 1 / 0.8 of mast)
      const tips = h.tips || (h.kind === 'ash' ? MAST_DEF.map(([u, k]) => { const v = new THREE.Vector3(0, mast * k, -u * h.len / 2).applyQuaternion(qq); return [px + v.x, (p.y ?? p[1]) + v.y, pz + v.z]; }) : []);
      for (let m = 0; m < 3; m++) { const tp = tips[m]; if (!tp) { U.uTp.value[i * 3 + m].set(0, 0, -99, 0); continue; }
        U.uTp.value[i * 3 + m].set(tp[0] - X, tp[2] - Z, tp[1] - heightAt(tp[0], tp[2], T, { swellOnly: true }), 0); } });
    // her rig (v25g): from her pose and her trucks (h.tips); positions relative to the camera in double precision, depths below the swell
    { let rsn = 0, rdn = 0; U.uRk.value = 0; const A = H.find((h) => h.kind === 'ash' && h.tips && h.rig !== false);
      if (A) { const p = A.pos, px = p.x ?? p[0], py = p.y ?? p[1], pz = p.z ?? p[2]; const qq = A.quat.isQuaternion ? A.quat : _rq.set(...A.quat);
        _rqi.copy(qq).invert(); const rig = A.rig || RIG_DEF, L = A.len;
        const toW = (lx, ly, lz, out) => out.set(lx, ly, lz).applyQuaternion(qq).add(_rp.set(px, py, pz));
        const depthAt = (v) => v.y - heightAt(v.x, v.z, T, { swellOnly: true });
        const seg = (a, b, half, k) => { if (rsn >= NRS) return; U.uRS.value[rsn].set(a.x - X, a.z - Z, b.x - X, b.z - Z);
          U.uRSy.value[rsn].set(depthAt(_rm.copy(a).add(b).multiplyScalar(0.5)), half, k, 0); rsn++; };
        const dot = (c, r) => { if (rdn >= NRD) return; U.uRD.value[rdn].set(c.x - X, c.z - Z, r, depthAt(c)); rdn++; };
        for (let m = 0; m < 3; m++) { const tp = A.tips[m], R = rig[m]; if (!tp || !R) continue;
          const loc = _rl.set(tp[0] - px, tp[1] - py, tp[2] - pz).applyQuaternion(_rqi); const lx = loc.x, ly = loc.y, lz = loc.z;
          for (const [f, hf] of R.yards) { toW(lx - hf * L, f * ly, lz, _ra); toW(lx + hf * L, f * ly, lz, _rb); seg(_ra, _rb, 0.55, 1); }
          toW(lx, 0, lz, _ra); _rb.set(tp[0], tp[1], tp[2]); seg(_ra, _rb, 0.45, 0.9);
          if (R.top) { toW(lx, R.top[0] * ly, lz, _ra); dot(_ra, R.top[1] * L); }
          dot(_rb.set(tp[0], tp[1], tp[2]), 0.9); }
        U.uRk.value = A.shadow != null && A.shadow >= 0 ? A.shadow / 0.85 : 1; }
      U.uRSn.value = rsn; U.uRDn.value = rdn; }
    const Wk = state.wakes.slice(0, MAX_WAKES); U.uNWk.value = Wk.length; let o = 0;
    Wk.forEach((w, i) => { const all = w.pts.slice(0, 2 * WAKE_PTS); const pts = all.length > 8 ? all.filter((p, j) => j % 2 === 0 || j === all.length - 1).slice(0, 8) : all;   /* 8 points: the trail is smooth, the loop short */ U.uWkI.value[i].set(o, pts.length, w.width || 10, 0);
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, amax = 0; pts.forEach((p, j) => { U.uWk.value[o + j].set(p[0] - X, p[1] - Z, p[2]); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); amax = Math.max(amax, p[2]); });
      const m = (w.width || 10) * (0.55 + 0.085 * amax) * 2.2 + 6; U.uWkB.value[i].set(x0 - m - X, z0 - m - Z, x1 + m - X, z1 + m - Z); o += pts.length; });
  };
  // ---- CPU: the surface height (swell exactly as layout.js; + the vertex chop unless swellOnly)
  const dispAt = (W, x0, z0, t, out) => { let X = 0, Y = 0, Z = 0; for (let i = 0; i < W.length; i++) { const w = W[i]; const th = w.k * (w.dx * x0 + w.dz * z0) - w.w * t + w.ph; const c = Math.cos(th), s = Math.sin(th);
    X += w.q * w.dx * c; Z += w.q * w.dz * c; Y += w.A * s; } out[0] = X; out[1] = Y; out[2] = Z; return out; };
  const _d = [0, 0, 0];
  const _h = [0, 0, 0];
  const fullAt = (W, x0, z0, t, out) => { dispAt(W, x0, z0, t, out); if (heroFn) { heroFn(x0, z0, t, _h); out[0] += _h[0]; out[1] += _h[1]; out[2] += _h[2]; } return out; };
  // swellOnly: swell + hero (== layout.swellHeight); otherwise + the vertex chop (what is drawn)
  function heightAt(x, z, t, { swellOnly = false } = {}) {
    const W = swellOnly ? waves : VW; let x0 = x, z0 = z;
    for (let it = 0; it < 8; it++) { fullAt(W, x0, z0, t, _d); x0 = x - _d[0]; z0 = z - _d[2]; }
    fullAt(W, x0, z0, t, _d); return _d[1];
  }
  // self-check against a reference (layout.swellHeight): max |difference| over n deterministic points
  function selfCheck(ref, n = 400) { const r = rng(99); let worst = 0;
    for (let i = 0; i < n; i++) { const near = i % 2 === 0; const x = (r() - 0.5) * (near ? 600 : 3000), z = (r() - 0.5) * (near ? 600 : 3000), t = near ? r() * 8 : r() * 60; worst = Math.max(worst, Math.abs(heightAt(x, z, t, { swellOnly: true }) - ref(x, z, t))); }
    return worst; }
  return { mesh, update, heightAt, selfCheck, uniforms: U, info: { verts: grid.verts, rings: grid.rings, NV, NF, quality }, waves: VW, fine: fineW };
}
