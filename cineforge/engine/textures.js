// CineForge — procedural textures. No image files: every map is computed from math.
import * as THREE from 'three';
import { tileNoise, rng, clamp, fract, TAU, lerp, smoothstep } from './math.js';

const cache = new Map();
const memo = (key, fn) => { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); };

export function dataTex(size, fill, { srgb = false, repeat = [1, 1] } = {}) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4; const v = fill(x / size, y / size, x, y);
    if (typeof v === 'number') { const c = clamp(v) * 255; data[i] = data[i + 1] = data[i + 2] = c; data[i + 3] = 255; }
    else { data[i] = clamp(v[0]) * 255; data[i + 1] = clamp(v[1]) * 255; data[i + 2] = clamp(v[2]) * 255; data[i + 3] = v.length > 3 ? clamp(v[3]) * 255 : 255; }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true; return t;
}

// height field (Float32Array size*size) -> tangent-space normal map
export function normalFromHeight(h, size, strength = 2, repeat = [1, 1]) {
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    let nx = -dx * strength, ny = dy * strength, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * size + x) * 4; data[i] = (nx * 0.5 + 0.5) * 255; data[i + 1] = (ny * 0.5 + 0.5) * 255; data[i + 2] = (nz * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
function heightField(size, fn) { const h = new Float32Array(size * size); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = fn(x / size, y / size, x, y); return h; }
function fromHeight(h, size, fn) { return dataTex(size, (u, v, x, y) => fn(h[y * size + x], u, v)); }

// tileable worley (cellular) noise: returns [F1, F2] distances
function worleyGrid(n, seed) { const r = rng(seed); const pts = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pts.push([(i + r()) / n, (j + r()) / n]); return pts; }
function worley(u, v, pts, n) {
  const ci = Math.floor(u * n), cj = Math.floor(v * n); let f1 = 9, f2 = 9;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const i = (ci + di + n) % n, j = (cj + dj + n) % n; const p = pts[j * n + i];
    // wrap-aware offset so the pattern tiles seamlessly
    const px = p[0] + ((ci + di) - i) / n, py = p[1] + ((cj + dj) - j) / n;
    const d = Math.hypot(u - px, v - py); if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  return [f1 * n, f2 * n];
}

// ---------------- library ----------------
export const tex = {
  // soft roughness/color variation
  grunge: (size = 512, scale = 6, seed = 0) => memo(`grunge${size}${scale}${seed}`, () => dataTex(size, (u, v) => 0.85 + 0.35 * tileNoise(u, v, scale, 5, seed))),

  leather: (size = 512) => memo('leather' + size, () => {
    const n = 48, pts = worleyGrid(n, 7);
    const h = heightField(size, (u, v) => { const [f1, f2] = worley(u, v, pts, n); const cell = smoothstep(0.0, 0.35, f2 - f1); return cell * 0.8 + 0.2 * tileNoise(u, v, 40, 3, 2); });
    return { normal: normalFromHeight(h, size, 1.6), rough: fromHeight(h, size, (x) => 0.55 + 0.25 * (1 - x)) };
  }),

  brushed: (size = 512) => memo('brushed' + size, () => {
    const r = rng(5); const rows = new Float32Array(size); for (let i = 0; i < size; i++) rows[i] = r();
    const h = heightField(size, (u, v, x, y) => { const k = rows[y] * 0.6 + rows[(y + 1) % size] * 0.4; return k * 0.7 + 0.3 * tileNoise(u * 0.02 + 0.5, v, 300, 2, 4); });
    return { normal: normalFromHeight(h, size, 0.6), rough: fromHeight(h, size, (x) => 0.28 + 0.12 * x) };
  }),

  castAlu: (size = 512) => memo('cast' + size, () => {
    const h = heightField(size, (u, v) => 0.6 * tileNoise(u, v, 90, 3, 9) + 0.4 * tileNoise(u, v, 20, 4, 3));
    return { normal: normalFromHeight(h, size, 1.2), rough: fromHeight(h, size, (x) => 0.45 + 0.25 * x) };
  }),

  carbon: (size = 512, cells = 16) => memo('carbon' + size + cells, () => {
    // 2x2 twill weave
    const hf = (u, v) => {
      const x = u * cells, y = v * cells; const ix = Math.floor(x), iy = Math.floor(y); const fx = fract(x), fy = fract(y);
      const warp = ((ix + iy) >> 1) % 2 === 0; // twill diagonal
      const along = warp ? fy : fx, across = warp ? fx : fy;
      const bulge = Math.sin(Math.PI * across) * (0.75 + 0.25 * Math.sin(Math.PI * along));
      return bulge * 0.8 + (warp ? 0.1 : 0);
    };
    const h = heightField(size, hf);
    const col = dataTex(size, (u, v) => { const x = u * cells, y = v * cells; const warp = ((Math.floor(x) + Math.floor(y)) >> 1) % 2 === 0; const f = warp ? fract(x) : fract(y); const s = 0.06 + 0.07 * Math.sin(Math.PI * f) + (warp ? 0.02 : 0); return [s, s, s * 1.05]; }, { srgb: true });
    return { map: col, normal: normalFromHeight(h, size, 2.5) };
  }),

  concrete: (size = 1024) => memo('concrete' + size, () => {
    const r = rng(11);
    const h = heightField(size, (u, v) => 0.5 + 0.5 * tileNoise(u, v, 8, 6, 1));
    const speck = new Float32Array(size * size); for (let i = 0; i < size * size * 0.004; i++) speck[(r() * size * size) | 0] = r();
    const map = dataTex(size, (u, v, x, y) => { const b = h[y * size + x]; const s = speck[y * size + x]; const c = 0.16 + 0.12 * b - s * 0.06 + 0.04 * tileNoise(u, v, 40, 2, 5); return [c, c * 0.985, c * 0.96]; }, { srgb: true });
    const rough = dataTex(size, (u, v, x, y) => 0.32 + 0.35 * tileNoise(u, v, 5, 4, 8) + 0.15 * h[y * size + x]);
    const nh = heightField(size, (u, v) => tileNoise(u, v, 120, 3, 2) * 0.6 + tileNoise(u, v, 30, 2, 6) * 0.4);
    return { map, rough, normal: normalFromHeight(nh, size, 0.5) };
  }),

  // polished/sealed floor concrete: low-contrast mottling, fine aggregate specks, gentle roughness patches
  concreteFloor: (size = 1024) => memo('concreteFloor' + size, () => {
    const r = rng(17);
    const h = heightField(size, (u, v) => 0.5 + 0.5 * tileNoise(u, v, 5, 5, 3));
    const speck = new Float32Array(size * size); for (let i = 0; i < size * size * 0.01; i++) speck[(r() * size * size) | 0] = r();
    const map = dataTex(size, (u, v, x, y) => { const b = h[y * size + x]; const s = speck[y * size + x]; const c = 0.215 + 0.028 * b - s * 0.035 + 0.012 * tileNoise(u, v, 60, 2, 9); return [c, c * 0.99, c * 0.975]; }, { srgb: true });
    const rough = dataTex(size, (u, v, x, y) => 0.42 + 0.22 * tileNoise(u, v, 4, 4, 12) + 0.08 * h[y * size + x]);
    const nh = heightField(size, (u, v) => tileNoise(u, v, 140, 3, 4) * 0.7 + tileNoise(u, v, 40, 2, 7) * 0.3);
    return { map, rough, normal: normalFromHeight(nh, size, 0.35) };
  }),
  carpet: (size = 512) => memo('carpet' + size, () => {
    const r = rng(3); const h = heightField(size, (u, v) => 0.5 + 0.5 * tileNoise(u, v, 160, 2, r() * 0 + 1));
    return { normal: normalFromHeight(h, size, 3.0), map: fromHeight(h, size, (x) => { const c = 0.03 + 0.03 * x; return [c, c, c * 1.04]; }) };
  }),

  fabric: (size = 512, cells = 64) => memo('fabric' + size + cells, () => {
    const h = heightField(size, (u, v) => { const x = u * cells, y = v * cells; const d = ((Math.floor(x) + Math.floor(y)) % 3 === 0) ? Math.sin(Math.PI * fract(x)) : Math.sin(Math.PI * fract(y)) * 0.8; return d * 0.7 + 0.3 * tileNoise(u, v, 50, 2, 3); });
    return { normal: normalFromHeight(h, size, 1.5) };
  }),

  // honed cylinder wall: fine cross-hatch at +/-30 degrees
  hone: (size = 512) => memo('hone' + size, () => {
    const r = rng(77); const ph = Array.from({ length: 4 }, () => r() * TAU);
    const h = heightField(size, (u, v) => { const a = Math.sin((u * 1.0 + v * 1.732) * TAU * 60 + ph[0] + 3 * tileNoise(u, v, 6, 2, 1)); const b = Math.sin((u * 1.0 - v * 1.732) * TAU * 60 + ph[1] + 3 * tileNoise(u, v, 6, 2, 7)); return 0.5 + 0.25 * Math.max(a, b) + 0.15 * tileNoise(u, v, 80, 2, 3); });
    return { normal: normalFromHeight(h, size, 0.8), rough: fromHeight(h, size, (x) => 0.18 + 0.15 * x) };
  }),
  rubber: (size = 256) => memo('rubber' + size, () => {
    const h = heightField(size, (u, v) => tileNoise(u, v, 60, 3, 12));
    return { normal: normalFromHeight(h, size, 0.8) };
  }),

  // clear-coat orange peel (soft low-amplitude ripple)
  orangePeel: (size = 512) => memo('peel' + size, () => normalFromHeight(heightField(size, (u, v) => 0.7 * tileNoise(u, v, 26, 2, 4) + 0.3 * tileNoise(u, v, 70, 1, 9)), size, 0.9)),
  // smudges / dust / wipe marks for roughness maps (0..1)
  smudge: (size = 512, seed = 3) => memo('smudge' + size + seed, () => {
    const r = rng(seed); const wipes = Array.from({ length: 7 }, () => [r(), r(), r() * Math.PI, 0.02 + r() * 0.05]);
    return dataTex(size, (u, v) => { let m = 0.25 + 0.35 * (0.5 + 0.5 * tileNoise(u, v, 3, 4, seed)) + 0.25 * Math.max(0, tileNoise(u, v, 18, 3, seed + 7));
      for (const [cx, cy, a, w] of wipes) { const dx = u - cx, dy = v - cy; const along = dx * Math.cos(a) + dy * Math.sin(a), across = -dx * Math.sin(a) + dy * Math.cos(a); if (Math.abs(along) < 0.18) m += 0.35 * Math.exp(-(across * across) / (w * w)) * (0.5 + 0.5 * Math.sin(along * 160)); }
      return Math.min(1, m); });
  }),
  // tiny bumps for metallic paint flake
  flakes: (size = 512) => memo('flakes' + size, () => {
    const r = rng(21); const data = new Float32Array(size * size); for (let i = 0; i < data.length; i++) data[i] = r();
    return normalFromHeight(data, size, 0.35, [40, 40]);
  }),

  // honeycomb grille mesh: alpha + normal
  honeycomb: (size = 512, cells = 10) => memo('honey' + size + cells, () => {
    const hex = (u, v) => {
      const x = u * cells, y = v * cells * 1.1547; // sqrt(4/3) keeps hexes regular on square tile (approx)
      const q = [x, y]; const sx = 1, sy = 1.7320508;
      const a = [((q[0] % sx) + sx) % sx - sx / 2, ((q[1] % sy) + sy) % sy - sy / 2];
      const b = [(((q[0] - sx / 2) % sx) + sx) % sx - sx / 2, (((q[1] - sy / 2) % sy) + sy) % sy - sy / 2];
      const d = (p) => { const ax = Math.abs(p[0]), ay = Math.abs(p[1]); return Math.max(ax * 0.866 + ay * 0.5, ay) ; };
      const da = Math.hypot(...a), db = Math.hypot(...b); const p = da < db ? a : b; return d([p[1], p[0]]);
    };
    const h = heightField(size, (u, v) => smoothstep(0.36, 0.42, hex(u, v)));
    return { alpha: fromHeight(h, size, (x) => x), normal: normalFromHeight(h, size, 2.0) };
  }),

  // radial gradient blob used as a soft contact shadow
  // light-guide strip: bright at the ends and along the centre line, individual LED hot spots, soft falloff to the edges
  lightGuide: (leds = 24, axis = 'x') => memo('lg' + leds + axis, () => { const W = 512, H = 32; const t = dataTex(W, (u, v) => {
      const across = Math.exp(-Math.pow((v - 0.5) / 0.22, 2)); const ends = 0.55 + 0.45 * Math.pow(Math.abs(u - 0.5) * 2, 3);
      const led = 0.75 + 0.25 * Math.pow(0.5 + 0.5 * Math.cos(u * leds * Math.PI * 2), 6); const k = Math.min(1, across * ends * led); return [k, k, k, 1]; }, { srgb: false });
    if (axis !== 'x') { t.rotation = Math.PI / 2; t.center.set(0.5, 0.5); } return t; }),
  shadowBlob: (size = 256, power = 1.6) => memo('blob' + size + power, () => {
    const t = dataTex(size, (u, v) => { const dx = (u - 0.5) * 2, dy = (v - 0.5) * 2; const d = Math.max(Math.abs(dx) ** 4 + Math.abs(dy) ** 4, 0) ** 0.25; const a = Math.pow(clamp(1 - d), power); return [0, 0, 0, a]; });
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  }),
  // soft round sprite for glows/particles
  glow: (size = 128, k = 2.2) => memo('glow' + size + k, () => {
    const t = dataTex(size, (u, v) => { const d = Math.hypot(u - 0.5, v - 0.5) * 2; const a = Math.pow(clamp(1 - d), k); return [1, 1, 1, a]; });
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  }),
};

// ---- 2D canvas helpers (gauges, labels) ----
export function canvasTex(w, h, draw, { srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true; return t;
}

// Analog gauge face. opts: {max, step, minor, label, redFrom, unit, start, sweep}
export function gaugeFace(opts, size = 1024) {
  const { max = 260, step = 20, minor = 4, label = '', redFrom = null, unit = '', start = 225, sweep = 270, numScale = 1, numR = 0.64, numSize = 0.066, labelFn = null, flat = false, needleTint = null } = opts;
  const draw = (g, W, H, glowOnly) => {
    const cx = W / 2, cy = H / 2, R = W * 0.47;
    if (!glowOnly) {
      if (flat) { g.fillStyle = '#0a0b0c'; g.fillRect(0, 0, W, H); } // printed face on the common cluster panel
      else { const bg = g.createRadialGradient(cx, cy * 0.8, R * 0.1, cx, cy, R); bg.addColorStop(0, '#16181b'); bg.addColorStop(1, '#050506');
      g.fillStyle = bg; g.beginPath(); g.arc(cx, cy, R * 1.05, 0, TAU); g.fill();
      // fine concentric machining rings
      for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(255,255,255,${0.008 + (i % 2) * 0.006})`; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, R * (0.25 + i * 0.012), 0, TAU); g.stroke(); } }
    } else { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); }
    const ang = (v) => ((start - (v / max) * sweep) * Math.PI) / 180;
    const nMaj = Math.round(max / step);
    for (let i = 0; i <= nMaj * minor; i++) {
      const v = (i / (nMaj * minor)) * max; const a = ang(v); const major = i % minor === 0;
      const r0 = R * (major ? 0.80 : 0.86), r1 = R * 0.93;
      const red = redFrom !== null && v >= redFrom;
      g.strokeStyle = red ? '#ff2a1a' : '#f2f2f2'; g.lineWidth = major ? W * 0.008 : W * 0.003;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy - Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy - Math.sin(a) * r1); g.stroke();
      if (major) {
        g.fillStyle = red ? '#ff3a28' : '#f1ede4'; g.font = `500 ${W * numSize}px "DejaVu Sans Condensed", "DejaVu Sans", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        const rr = R * numR; const txt = labelFn ? labelFn(v) : String(Math.round(v * numScale)); if (txt) g.fillText(txt, cx + Math.cos(a) * rr, cy - Math.sin(a) * rr);
      }
    }
    if (redFrom !== null) { g.strokeStyle = 'rgba(255,40,20,0.85)'; g.lineWidth = W * 0.018; g.beginPath(); g.arc(cx, cy, R * 0.955, -ang(redFrom), -ang(max), false); g.stroke(); }
    g.fillStyle = '#d8d8d8'; g.font = `400 ${W * 0.04}px "DejaVu Sans", Arial, sans-serif`; g.textAlign = 'center';
    g.fillText(label, cx, cy + R * 0.42); g.font = `400 ${W * 0.032}px "DejaVu Sans", Arial`; g.fillText(unit, cx, cy + R * 0.53);
  };
  const map = canvasTex(size, size, (g, W, H) => draw(g, W, H, false));
  const emissive = canvasTex(size, size, (g, W, H) => draw(g, W, H, true));
  return { map, emissive };
}

export function labelTex(text, { w = 1024, h = 256, font = '600 150px "DejaVu Sans", Arial', color = '#fff', bg = null, letter = 0 } = {}) {
  return canvasTex(w, h, (g) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    g.fillStyle = color; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
    if ('letterSpacing' in g) g.letterSpacing = `${letter}px`;
    g.fillText(text, w / 2, h / 2);
  });
}
