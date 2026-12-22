// CineForge v25b: a blue-noise dither texture, made in code (void-and-cluster, Ulichney 1993), deterministic and cached.
// Use it where a per-pixel random offset must average out over a few temporal samples without leaving a pattern:
// white noise clumps into visible salt, interleaved gradient noise leaves an ordered diagonal lattice (FAILURE_MODES 345, 354);
// blue noise has no low frequencies, so what remains is a fine, even grain.
//   import { blueNoiseTexture } from './bluenoise.js';
//   uniforms.uBlue = { value: blueNoiseTexture() };           // 64 x 64, NearestFilter, RepeatWrapping, values in [0, 1)
//   float bn = texture(uBlue, (floor(gl_FragCoord.xy) + 0.5)/64.0).r;
//   float dith = fract(bn + uSample/uSampleN);              // stratified over the frame's temporal samples
import * as THREE from 'three';

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ranks[i] in 0..S*S-1: the order in which void-and-cluster fills pixel i (a dither array)
export function blueNoiseRanks(S = 64, sigma = 1.9, seed = 7) {
  const n = S * S; const G = new Float32Array(n);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const dx = Math.min(x, S - x), dy = Math.min(y, S - y); G[y * S + x] = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma)); }
  const add = (E, p, s) => { const px = p % S, py = (p / S) | 0; for (let y = 0; y < S; y++) { const gy = ((y - py + S) % S) * S, ey = y * S; for (let x = 0; x < S; x++) E[ey + x] += s * G[gy + ((x - px + S) % S)]; } };
  const argBest = (E, bits, want, max) => { let b = -1, bv = max ? -Infinity : Infinity; for (let i = 0; i < n; i++) if (bits[i] === want && (max ? E[i] > bv : E[i] < bv)) { bv = E[i]; b = i; } return b; };
  // initial pattern: 10 % ones at random, then relaxed until the tightest cluster is also the largest void
  const rnd = mulberry32(seed); const bits = new Uint8Array(n); const E = new Float32Array(n); const ones = Math.round(n * 0.1);
  for (let k = 0; k < ones;) { const p = Math.floor(rnd() * n); if (!bits[p]) { bits[p] = 1; add(E, p, 1); k++; } }
  for (let it = 0; it < 4 * n; it++) { const c = argBest(E, bits, 1, true); bits[c] = 0; add(E, c, -1); const v = argBest(E, bits, 0, false); bits[v] = 1; add(E, v, 1); if (v === c) break; }
  const ranks = new Int32Array(n);
  // phase 1: from the initial pattern, take ones away tightest-cluster first (ranks ones-1 .. 0)
  { const b1 = bits.slice(), E1 = E.slice(); for (let r = ones - 1; r >= 0; r--) { const c = argBest(E1, b1, 1, true); b1[c] = 0; add(E1, c, -1); ranks[c] = r; } }
  // phases 2 and 3: fill the largest void each time (with a toroidal kernel the zeros' tightest cluster is the ones' largest void)
  for (let r = ones; r < n; r++) { const v = argBest(E, bits, 0, false); bits[v] = 1; add(E, v, 1); ranks[v] = r; }
  return ranks;
}

let cached = null;
export function blueNoiseTexture() {
  if (cached) return cached;
  const S = 64, r = blueNoiseRanks(S); const d = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { const v = Math.floor((r[i] + 0.5) / (S * S) * 256); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Math.min(255, v); d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = false; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
  cached = t; return t;
}
