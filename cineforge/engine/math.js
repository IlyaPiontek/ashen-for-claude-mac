// CineForge — math utilities: seeded randomness, noise, easing, keyframe tracks.
// Everything here is deterministic: the same inputs give the same frame, every render.

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => clamp((x - a) / (b - a));
export const remap = (x, a, b, c, d) => lerp(c, d, invLerp(a, b, x));
export const smoothstep = (a, b, x) => { const t = invLerp(a, b, x); return t * t * (3 - 2 * t); };
export const smootherstep = (a, b, x) => { const t = invLerp(a, b, x); return t * t * t * (t * (t * 6 - 15) + 10); };
export const fract = (x) => x - Math.floor(x);
export const TAU = Math.PI * 2;
export const deg = (d) => d * Math.PI / 180;

// ---- seeded RNG (mulberry32) ----
export function rng(seed = 1) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f());
  f.sign = () => (f() < 0.5 ? -1 : 1);
  f.gauss = () => { let u = 0, v = 0; while (u === 0) u = f(); while (v === 0) v = f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); };
  return f;
}
// stateless hash -> [0,1)
export function hash1(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123; return s - Math.floor(s); }
export function hash3(x, y, z) { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123; return s - Math.floor(s); }

// ---- gradient noise (2D/3D simplex-ish via value-gradient) ----
const P = new Uint8Array(512);
{ const r = rng(1337); const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) P[i] = p[i & 255]; }
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function grad3(h, x, y, z) { const u = h < 8 ? x : y; const v = h < 4 ? y : (h === 12 || h === 14 ? x : z); return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); }
export function noise3(x, y, z) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
  x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
  const u = fade(x), v = fade(y), w = fade(z);
  const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z, B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
  return lerp(lerp(lerp(grad3(P[AA] & 15, x, y, z), grad3(P[BA] & 15, x - 1, y, z), u),
    lerp(grad3(P[AB] & 15, x, y - 1, z), grad3(P[BB] & 15, x - 1, y - 1, z), u), v),
    lerp(lerp(grad3(P[AA + 1] & 15, x, y, z - 1), grad3(P[BA + 1] & 15, x - 1, y, z - 1), u),
      lerp(grad3(P[AB + 1] & 15, x, y - 1, z - 1), grad3(P[BB + 1] & 15, x - 1, y - 1, z - 1), u), v), w);
}
export const noise2 = (x, y) => noise3(x, y, 0.5);
export function fbm3(x, y, z, oct = 5, lac = 2, gain = 0.5) {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise3(x * f, y * f, z * f); n += a; a *= gain; f *= lac; }
  return s / n;
}
export const fbm2 = (x, y, oct = 5, lac = 2, gain = 0.5) => fbm3(x, y, 0.37, oct, lac, gain);
// tileable 2D noise (on a torus) for seamless textures
export function tileNoise(u, v, scale, oct = 5, seed = 0) {
  const a = u * TAU, b = v * TAU, R = scale / TAU;
  let s = 0, amp = 0.5, n = 0, f = 1;
  for (let i = 0; i < oct; i++) {
    s += amp * noise3(Math.cos(a) * R * f + seed, Math.sin(a) * R * f + Math.cos(b) * R * f * 0.71, Math.sin(b) * R * f + seed * 0.37);
    n += amp; amp *= 0.5; f *= 2;
  }
  return s / n;
}

// ---- easing ----
export const ease = {
  linear: (t) => t,
  inQuad: (t) => t * t, outQuad: (t) => 1 - (1 - t) * (1 - t), inOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  inCubic: (t) => t * t * t, outCubic: (t) => 1 - Math.pow(1 - t, 3), inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  inQuart: (t) => t ** 4, outQuart: (t) => 1 - Math.pow(1 - t, 4), inOutQuart: (t) => (t < 0.5 ? 8 * t ** 4 : 1 - Math.pow(-2 * t + 2, 4) / 2),
  inExpo: (t) => (t === 0 ? 0 : Math.pow(2, 10 * t - 10)), outExpo: (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inOutExpo: (t) => (t === 0 ? 0 : t === 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2, outSine: (t) => Math.sin((t * Math.PI) / 2), inSine: (t) => 1 - Math.cos((t * Math.PI) / 2),
  outBack: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  outElastic: (t) => (t === 0 ? 0 : t === 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (TAU / 3)) + 1),
  // camera-operator ease: slow in, long glide, soft settle
  glide: (t) => { const k = 0.5 - 0.5 * Math.cos(Math.PI * t); return lerp(k, ease.outCubic(t), 0.35); },
};
export const getEase = (e) => (typeof e === 'function' ? e : ease[e || 'inOutCubic']);

// ---- keyframe tracks ----
// track([[t, value], ...], easing) -> f(t). value may be number or array.
export function track(keys, easing = 'inOutCubic') {
  const k = keys.slice().sort((a, b) => a[0] - b[0]);
  return (t) => {
    if (t <= k[0][0]) return k[0][1];
    if (t >= k[k.length - 1][0]) return k[k.length - 1][1];
    let i = 0; while (t > k[i + 1][0]) i++;
    const [t0, v0] = k[i], [t1, v1] = k[i + 1];
    const u = getEase(k[i + 1][2] || easing)((t - t0) / (t1 - t0));
    if (Array.isArray(v0)) return v0.map((x, j) => lerp(x, v1[j], u));
    return lerp(v0, v1, u);
  };
}
// a pulse envelope: rises over `a`, holds, decays over `d`
export function envelope(t, t0, a, hold, d) {
  if (t < t0) return 0;
  const x = t - t0;
  if (x < a) return smoothstep(0, a, x);
  if (x < a + hold) return 1;
  return Math.exp(-(x - a - hold) / Math.max(1e-4, d));
}
// smooth 1D noise for camera shake etc.
export const snoise1 = (t, seed = 0) => noise3(t, seed * 17.13, seed * 3.7);
