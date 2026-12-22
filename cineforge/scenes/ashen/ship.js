// ASHEN by Claude.ai — the sculptor ship (v23). An ORIGINAL laser-carving craft (no famous film/game silhouette): a long
// faceted graphite wedge whose nose IS the tool, a big lens emitter (dark housing, concentric titanium rings, a crystal
// core that runs white-hot with an accent ring when firing, a collar of heat-sink fins behind it); a forward armoured
// canopy with a pilot; swept delta wings carrying two octagonal engine pods with bell nozzles; drooping wing-tip fins;
// dark ceramic radiator tiles; brushed titanium panels; RCS quads; antennas; hull number decals; nav lights and strobes.
// Every exterior part is merged per material (~11 draw calls). Local frame: forward -z, up +y, origin ~ centre of mass.
//   buildShip(i) -> THREE.Group, userData: { muzzle, eye, setState({ t, firing, warp, leaving }), helmet, canopy, cockpit, muzzleMesh }
//   spaceEnvScene() -> a small scene to bake with stage.envFromScene (warm sun softbox, dim cool fills, black elsewhere)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { closedLoft, boxUV } from '../../engine/geometry.js';
import { tex } from '../../engine/textures.js';
import { rng } from '../../engine/math.js';
import { SHIPS, LETTERS, EMBLEM, triPts, SUN_DIR } from './layout.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
export const EY = -0.28;                          /* emitter axis height */
export const EYE = V(0, 1.34, -3.1);              /* pilot eye */
export const MUZZLE = V(0, EY, -8.78);            /* beam exit: the crystal tip, between the prongs */
export const POV_DIR = V(0, -0.06, -1).normalize();

// ---------------------------------------------------------------- canvas helpers
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const ctex = (c, srgb, rep = true) => { const t = new THREE.CanvasTexture(c); if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t; };
function normalFromCanvas(hc, strength = 3) {
  const N = hc.width; const src = hc.getContext('2d').getImageData(0, 0, N, N).data; const [nc, nx] = canvas(N, N); const img = nx.createImageData(N, N);
  const h = (x, y) => src[(((y + N) % N) * N + ((x + N) % N)) * 4] / 255;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1); const a = -dx * strength, b = dy * strength; const l = Math.hypot(a, b, 1);
    const o = (y * N + x) * 4; img.data[o] = (a / l * 0.5 + 0.5) * 255; img.data[o + 1] = (b / l * 0.5 + 0.5) * 255; img.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[o + 3] = 255; }
  nx.putImageData(img, 0, 0); return ctex(nc, false);
}
const rep = (t, x, y = x) => { const c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.repeat.set(x, y); c.needsUpdate = true; return c; };

// ---------------------------------------------------------------- graphite paint: colour, roughness, metalness, panel-line normal
let MAPS = null;
function hullMaps() {
  if (MAPS) return MAPS; const N = 2048, K = N / 1024; const r = rng(4711);      /* drawn in 1024 units (ctx scaled by K): 2048 px = 5.9 m of hull, ~350 px/m for the 4 m close-ups */
  const [cc, x] = canvas(N, N), [hc, h] = canvas(N, N), [mc, m] = canvas(N, N);
  for (const c of [x, h, m]) c.scale(K, K);
  x.fillStyle = 'rgb(120,124,130)'; x.fillRect(0, 0, 1024, 1024);   /* v3c: lighter graphite (Fable: flat near-black in near2) */ h.fillStyle = '#fff'; h.fillRect(0, 0, 1024, 1024); m.fillStyle = '#000'; m.fillRect(0, 0, 1024, 1024);
  // every 128 x 64 cell in its own grey (+-6%, a touch warmer or cooler), a soft light-to-dark gradient on each, plus a few larger replaced panels
  for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) { const v = 120 * (1 + (r() - 0.5) * 0.16), t = (r() - 0.5) * 5; x.fillStyle = `rgb(${v + t},${v + 3},${v + 8 - t})`; x.fillRect(i * 128, j * 64, 128, 64);
    const g = x.createLinearGradient(i * 128, j * 64, i * 128 + 128, j * 64 + 64); g.addColorStop(0, 'rgba(255,255,255,0.035)'); g.addColorStop(1, 'rgba(0,0,0,0.06)'); x.fillStyle = g; x.fillRect(i * 128, j * 64, 128, 64); }
  for (let i = 0; i < 22; i++) { const gx = Math.floor(r() * 8) * 128, gy = Math.floor(r() * 16) * 64, w = 128 * (1 + Math.floor(r() * 2)), hh = 64 * (1 + Math.floor(r() * 3)); const v = 120 * (1 + (r() - 0.5) * 0.2), t = (r() - 0.5) * 8; x.fillStyle = `rgb(${v + t},${v + 3},${v + 8 - t})`; x.fillRect(gx, gy, w, hh); }
  // brushed grain along both axes (colour and height): faint, long
  for (let i = 0; i < 700; i++) { const a = r() * 1024, b = r() * 1024, L = 60 + r() * 320, hz = r() < 0.5, c = r() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.045)';
    x.strokeStyle = c; x.lineWidth = 0.5 + r() * 0.8; x.beginPath(); x.moveTo(a, b); x.lineTo(hz ? a + L : a, hz ? b : b + L); x.stroke();
    h.strokeStyle = 'rgba(0,0,0,0.05)'; h.lineWidth = 0.6; h.beginPath(); h.moveTo(a, b); h.lineTo(hz ? a + L : a, hz ? b : b + L); h.stroke(); }
  // panel lines: soft AO band, dark seam with a catch-light on its lit side, groove in the height map; rivet rows
  const line = (x0, y0, x1, y1, hz) => { x.strokeStyle = 'rgba(10,10,12,0.10)'; x.lineWidth = 8; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke();
    for (const [c, col, w] of [[x, 'rgba(22,23,26,0.96)', 2.4], [h, '#000', 2.8]]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }
    x.strokeStyle = 'rgba(200,205,214,0.17)'; x.lineWidth = 1; x.beginPath(); x.moveTo(x0 + (hz ? 0 : 1.9), y0 + (hz ? 1.9 : 0)); x.lineTo(x1 + (hz ? 0 : 1.9), y1 + (hz ? 1.9 : 0)); x.stroke(); };
  const seamsH = [], seamsV = [];
  for (let k = 0; k <= 16; k++) for (let j = 0; j < 8; j++) if (k % 2 === 0 || r() < 0.55) { line(j * 128, k * 64 + 0.5, (j + 1) * 128, k * 64 + 0.5, true); seamsH.push([j * 128, (j + 1) * 128, k * 64]); }
  for (let k = 0; k <= 8; k++) for (let j = 0; j < 16; j++) if (r() < 0.8) { line(k * 128 + 0.5, j * 64, k * 128 + 0.5, (j + 1) * 64, false); seamsV.push([j * 64, (j + 1) * 64, k * 128]); }
  for (let k = 0; k <= 16; k += 2) for (let i = 0; i < 128; i++) { for (const [c, col] of [[x, 'rgba(34,35,38,0.8)'], [h, 'rgba(0,0,0,0.6)']]) { c.fillStyle = col; c.beginPath(); c.arc(i * 8 + 4, k * 64 + 6, 1.4, 0, TAU); c.fill(); }
    x.fillStyle = 'rgba(210,215,222,0.2)'; x.beginPath(); x.arc(i * 8 + 3.6, k * 64 + 5.5, 0.6, 0, TAU); x.fill(); }
  // recessed access hatches: a sunk panel, bevel (dark top-left, bright bottom-right), four screws, a pull handle; some with a vent grille
  for (let i = 0; i < 30; i++) { const gx = Math.floor(r() * 8) * 128 + 14, gy = Math.floor(r() * 16) * 64 + 10, w = 34 + r() * 70, hh = 22 + r() * 28; const vent = r() < 0.4;
    x.fillStyle = 'rgba(26,27,30,0.5)'; x.fillRect(gx, gy, w, hh); h.fillStyle = vent ? '#4a4a4a' : '#9a9a9a'; h.fillRect(gx, gy, w, hh);
    for (const [c, col] of [[x, 'rgba(18,18,21,0.95)'], [h, '#000']]) { c.strokeStyle = col; c.lineWidth = 1.8; c.strokeRect(gx, gy, w, hh); }
    x.strokeStyle = 'rgba(205,210,218,0.22)'; x.lineWidth = 1; x.beginPath(); x.moveTo(gx + 1.5, gy + hh + 1.4); x.lineTo(gx + w + 1.4, gy + hh + 1.4); x.lineTo(gx + w + 1.4, gy + 1); x.stroke();
    if (vent) { const n = 5 + Math.floor(r() * 5); for (let q = 0; q < n; q++) { const yy = gy + 4 + q * (hh - 8) / n; x.fillStyle = 'rgba(6,6,8,0.9)'; x.fillRect(gx + 4, yy, w - 8, 1.7); h.fillStyle = '#000'; h.fillRect(gx + 4, yy, w - 8, 1.9); x.fillStyle = 'rgba(200,205,214,0.14)'; x.fillRect(gx + 4, yy + 2, w - 8, 0.6); } }
    else { for (const [sx, sy] of [[3.5, 3.5], [w - 3.5, 3.5], [3.5, hh - 3.5], [w - 3.5, hh - 3.5]]) { x.fillStyle = 'rgba(12,12,14,0.9)'; x.beginPath(); x.arc(gx + sx, gy + sy, 1.3, 0, TAU); x.fill(); x.fillStyle = 'rgba(200,205,214,0.35)'; x.beginPath(); x.arc(gx + sx - 0.3, gy + sy - 0.3, 0.5, 0, TAU); x.fill(); }
      x.fillStyle = 'rgba(170,174,182,0.6)'; x.fillRect(gx + w / 2 - 6, gy + hh / 2 - 1.2, 12, 2.4); h.fillStyle = '#fff'; h.fillRect(gx + w / 2 - 6, gy + hh / 2 - 1.2, 12, 2.4); } }
  // edge wear: bright titanium showing through along the seams (dashes either side) and in clusters at the panel corners; chips elsewhere; scratches
  const wear = (cx, cy, R) => { m.fillStyle = '#fff'; m.beginPath(); for (let a = 0; a < 9; a++) { const an = a / 9 * TAU, rr = R * (0.5 + r() * 0.8); a ? m.lineTo(cx + Math.cos(an) * rr, cy + Math.sin(an) * rr) : m.moveTo(cx + Math.cos(an) * rr, cy + Math.sin(an) * rr); } m.fill(); };
  for (const [a0, a1, c] of seamsH) for (let p = a0; p < a1; p += 1.6) if (r() < 0.13) { const o = (r() < 0.5 ? -1 : 1) * (1.4 + r() * 2.4), L = 1 + r() * 5; m.fillStyle = `rgba(255,255,255,${0.5 + r() * 0.5})`; m.fillRect(p, c + o - 0.4, L, 0.8 + r() * 1.2); }
  for (const [a0, a1, c] of seamsV) for (let p = a0; p < a1; p += 1.6) if (r() < 0.13) { const o = (r() < 0.5 ? -1 : 1) * (1.4 + r() * 2.4), L = 1 + r() * 5; m.fillStyle = `rgba(255,255,255,${0.5 + r() * 0.5})`; m.fillRect(c + o - 0.4, p, 0.8 + r() * 1.2, L); }
  for (let j = 0; j <= 16; j++) for (let i = 0; i <= 8; i++) if (r() < 0.4) { const n = 2 + Math.floor(r() * 4); for (let q = 0; q < n; q++) wear(i * 128 + (r() - 0.5) * 12, j * 64 + (r() - 0.5) * 10, 0.6 + Math.pow(r(), 2) * 2.6); }
  for (let i = 0; i < 240; i++) { let cx = r() * 1024, cy = r() * 1024; if (r() < 0.85) { if (r() < 0.5) cy = Math.round(cy / 64) * 64 + (r() - 0.5) * 10; else cx = Math.round(cx / 128) * 128 + (r() - 0.5) * 10; } wear(cx, cy, 0.8 + Math.pow(r(), 3) * 6); }
  m.lineCap = 'round'; for (let i = 0; i < 230; i++) { const a = r() * 1024, b = r() * 1024, L = 14 + r() * (r() < 0.2 ? 330 : 90), hz = r() < 0.5, jit = (r() - 0.5) * 0.05;
    m.strokeStyle = `rgba(255,255,255,${0.16 + r() * 0.4})`; m.lineWidth = 0.35 + r() * 0.5; m.beginPath(); m.moveTo(a, b); m.lineTo(hz ? a + L : a + L * jit, hz ? b + L * jit : b + L); m.stroke(); }   /* long fine scratches along both hull axes */
  m.strokeStyle = 'rgba(255,255,255,0.7)'; m.lineWidth = 0.8; for (let i = 0; i < 90; i++) { const a = r() * 1024, b = r() * 1024, L = 6 + r() * 40, an = r() * TAU; m.beginPath(); m.moveTo(a, b); m.lineTo(a + Math.cos(an) * L, b + Math.sin(an) * L); m.stroke(); }
  const ci = x.getImageData(0, 0, N, N), mi = m.getImageData(0, 0, N, N);
  for (let p = 0; p < N * N; p++) { const k = mi.data[p * 4] / 255; if (!k) continue; const o = p * 4; ci.data[o] = ci.data[o] * (1 - k) + 188 * k; ci.data[o + 1] = ci.data[o + 1] * (1 - k) + 186 * k; ci.data[o + 2] = ci.data[o + 2] * (1 - k) + 180 * k; }
  x.putImageData(ci, 0, 0);
  // grime: streaks aft (canvas +x is +z in box UVs on the flanks), soot speckle, faint water-spot blotches, dark runs under the seams
  for (let i = 0; i < 260; i++) { const xx = r() * 1024, yy = r() * 1024, L = 30 + r() * 180; const g = x.createLinearGradient(xx, yy, xx + L, yy); const a = 0.06 + r() * 0.14; g.addColorStop(0, `rgba(30,28,26,${a})`); g.addColorStop(1, 'rgba(30,28,26,0)'); x.fillStyle = g; x.fillRect(xx, yy, L, 1 + r() * 5); }
  for (let i = 0; i < 2200; i++) { x.fillStyle = `rgba(18,18,20,${0.04 + r() * 0.08})`; x.fillRect(r() * 1024, r() * 1024, 0.7 + r() * 1.6, 0.7 + r() * 1.6); }
  for (let i = 0; i < 16; i++) { const xx = r() * 1024, yy = r() * 1024, R = 30 + r() * 90; const g = x.createRadialGradient(xx, yy, 0, xx, yy, R); g.addColorStop(0, 'rgba(20,20,22,0.22)'); g.addColorStop(1, 'rgba(20,20,22,0)'); x.fillStyle = g; x.fillRect(xx - R, yy - R, 2 * R, 2 * R); }
  // roughness (satin paint ~0.5 with mottling, worn edges smoother) and metalness (metallic paint 0.45, worn metal 1)
  const rq = rng(777); const cellR = []; for (let q = 0; q < 128; q++) cellR.push((rq() - 0.5) * 70);   /* v3c: every panel its own roughness (+-0.14): the panels catch the sun one by one */
  const [rc, rx] = canvas(N, N); const ri = rx.createImageData(N, N); const [tc, tx] = canvas(N, N); const ti = tx.createImageData(N, N); const hd = h.getImageData(0, 0, N, N).data;
  for (let p = 0; p < N * N; p++) { const k = mi.data[p * 4] / 255; const n = (Math.sin(p * 12.9898) * 43758.5453) % 1; const px = (p % N) / K, py = ((p / N) | 0) / K; const mot = Math.sin(px * 0.031 + Math.sin(py * 0.023) * 3) * Math.sin(py * 0.027 + px * 0.011);
    const groove = 1 - hd[p * 4] / 255; const rough = 122 + cellR[(Math.min(15, (py / 64) | 0)) * 8 + Math.min(7, (px / 128) | 0)] + 22 * mot + 10 * n - 50 * k + 60 * groove; const o = p * 4; ri.data[o] = ri.data[o + 1] = ri.data[o + 2] = Math.max(30, Math.min(255, rough)); ri.data[o + 3] = 255;
    ti.data[o] = ti.data[o + 1] = ti.data[o + 2] = 48 + 207 * k - 30 * groove;   /* v3c: paint metalness 0.19 (more diffuse: it reads from the shadow side), worn metal 1 */ ti.data[o + 3] = 255; }
  rx.putImageData(ri, 0, 0); tx.putImageData(ti, 0, 0);
  MAPS = { color: ctex(cc, true), rough: ctex(rc, false), metal: ctex(tc, false), normal: normalFromCanvas(hc, 2.2 * K), radiator: radiatorMaps() };
  return MAPS;
}
// dark ceramic radiator tiles (16 x 16 tiles per texture; the texture spans 1.92 m: 12 cm tiles)
function radiatorMaps() {
  const N = 512, T = 32; const r = rng(99); const [cc, x] = canvas(N, N), [hc, h] = canvas(N, N);
  x.fillStyle = '#0c0c0d'; x.fillRect(0, 0, N, N); h.fillStyle = '#000'; h.fillRect(0, 0, N, N);
  for (let j = 0; j < N / T; j++) for (let i = 0; i < N / T; i++) { const v = 46 + r() * 16, w = r() < 0.06 ? 10 : 0; x.fillStyle = `rgb(${v + w + 2},${v + 1},${v - w})`; x.fillRect(i * T + 1.5, j * T + 1.5, T - 3, T - 3);
    const g = x.createLinearGradient(i * T, j * T, i * T + T, j * T + T); g.addColorStop(0, 'rgba(255,255,255,0.035)'); g.addColorStop(1, 'rgba(0,0,0,0.08)'); x.fillStyle = g; x.fillRect(i * T + 1.5, j * T + 1.5, T - 3, T - 3);
    h.fillStyle = '#fff'; h.fillRect(i * T + 2, j * T + 2, T - 4, T - 4); }
  for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${r() < 0.5 ? '90,88,84' : '10,10,10'},${0.1 + r() * 0.2})`; x.fillRect(r() * N, r() * N, 1, 1); }
  return { color: ctex(cc, true), normal: normalFromCanvas(hc, 1.6) };
}

// ---------------------------------------------------------------- decal atlas (white stencils on transparent; tinted per part)
// regions in px of the 1024 x 512 canvas -> uv rect [u0, v0, u1, v1]
const DW = 1024, DH = 512; const reg = (x, y, w, h) => [x / DW, 1 - (y + h) / DH, (x + w) / DW, 1 - y / DH];
const DEC = { num: reg(0, 0, 512, 256), stripe: reg(520, 4, 496, 52), chev: reg(520, 72, 496, 80), warn: reg(520, 168, 496, 56), nostep: reg(520, 240, 240, 60), rcs: reg(776, 240, 240, 60), id: reg(0, 272, 512, 72), arrow: reg(0, 360, 512, 80) };
function decalAtlas(i) {
  const [c, x] = canvas(DW * 2, DH * 2); x.scale(2, 2); const r = rng(300 + i); x.clearRect(0, 0, DW, DH);   /* drawn at 2x for crisp stencils in the 4 m close-ups */ x.fillStyle = '#fff'; x.strokeStyle = '#fff'; x.textBaseline = 'middle'; x.textAlign = 'center';
  // hull number: stencil digits (bridges cut through the counters)
  x.font = '700 236px "DejaVu Sans", Arial, sans-serif'; x.fillText('0' + (i + 1), 256, 132);
  x.globalCompositeOperation = 'destination-out'; x.fillRect(0, 124, 512, 9); x.globalCompositeOperation = 'source-over';
  x.fillRect(520, 4, 496, 30); x.fillRect(520, 42, 496, 8);                                    /* stripe: bar + pinline */
  for (let k = 0; k < 9; k++) { const x0 = 528 + k * 55; x.beginPath(); x.moveTo(x0, 72); x.lineTo(x0 + 26, 72); x.lineTo(x0 + 48, 112); x.lineTo(x0 + 26, 152); x.lineTo(x0, 152); x.lineTo(x0 + 22, 112); x.closePath(); x.fill(); }
  x.font = '700 40px "DejaVu Sans", Arial, sans-serif'; x.fillText('LASER APERTURE · KEEP CLEAR', 768, 196);
  x.font = '700 44px "DejaVu Sans", Arial, sans-serif'; x.fillText('NO STEP', 640, 270); x.fillText('RCS', 896, 270);
  x.strokeRect(526, 244, 228, 52); x.strokeRect(782, 244, 228, 52);
  x.font = '600 46px "DejaVu Sans Mono", Menlo, monospace'; x.fillText(`SCL-${7 + i * 3}  ·  0${i + 1}  ·  SCULPT`, 256, 308);
  x.beginPath(); x.moveTo(20, 400); x.lineTo(400, 400); x.lineTo(400, 370); x.lineTo(490, 400); x.lineTo(400, 430); x.lineTo(400, 400); x.fill(); x.fillRect(20, 392, 380, 16);
  // wear: speckle and scuffs eaten out of the stencils
  x.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 2600; k++) { x.fillStyle = `rgba(0,0,0,${0.5 + r() * 0.5})`; const s = 1 + r() * 3.2; x.fillRect(r() * DW, r() * DH, s, s); }
  for (let k = 0; k < 40; k++) { x.strokeStyle = 'rgba(0,0,0,0.8)'; x.lineWidth = 1 + r() * 2; const a = r() * DW, b = r() * DH; x.beginPath(); x.moveTo(a, b); x.lineTo(a + (r() - 0.5) * 120, b + (r() - 0.5) * 20); x.stroke(); }
  x.globalCompositeOperation = 'source-over';
  return ctex(c, true, false);
}

// ---------------------------------------------------------------- cockpit screens (one atlas per ship: left systems, centre cut path, right nav)
const SW = 1024, SH = 256; export const SCR = { L: [0, 0, 312, 256], C: [320, 0, 384, 256], R: [712, 0, 312, 256] };
const css = (hex) => '#' + new THREE.Color(hex).getHexString();
function screenAtlas(i) {
  const [c, x] = canvas(SW, SH); const A = css(SHIPS[i].accent); const ui = '#c8eef2', dim = 'rgba(140,200,210,0.32)', amber = '#ffc04a';
  x.fillStyle = '#03070a'; x.fillRect(0, 0, SW, SH);
  const panel = ([px, py, w, h]) => { const g = x.createLinearGradient(px, py, px, py + h); g.addColorStop(0, '#0a1a20'); g.addColorStop(1, '#040a0d'); x.fillStyle = g; x.fillRect(px + 2, py + 2, w - 4, h - 4); x.strokeStyle = dim; x.lineWidth = 1.5; x.strokeRect(px + 6, py + 6, w - 12, h - 12); };
  Object.values(SCR).forEach(panel); x.textBaseline = 'middle';
  const txt = (s, px, py, size = 18, col = ui, al = 'left', w = 600) => { x.font = `${w} ${size}px "DejaVu Sans Mono", Menlo, monospace`; x.fillStyle = col; x.textAlign = al; x.fillText(s, px, py); };
  // left: systems
  txt('SYS', 18, 24, 16, dim); txt(`SCULPT 0${i + 1}`, 294, 24, 16, A, 'right');
  const bars = [['BEAM', 98, A], ['HEAT', 41, amber], ['PWR', 87, ui], ['COOL', 64, ui]];
  bars.forEach(([n, v, col], k) => { const y = 62 + k * 44; txt(n, 18, y, 17, ui); txt(v + '%', 294, y, 17, col, 'right'); x.fillStyle = 'rgba(140,200,210,0.15)'; x.fillRect(18, y + 13, 276, 9); x.fillStyle = col; x.fillRect(18, y + 13, 2.76 * v, 9); });
  // centre: the block, the logo's outline, the cut path
  const [cx0, , cw] = SCR.C; txt(`SCULPT 0${i + 1} · CUT PATH`, cx0 + 18, 24, 15, ui); txt('PASS 2/5', cx0 + cw - 18, 24, 15, A, 'right');
  const k = 4.3, ox = cx0 + cw / 2, oy = 140; const P = (u, v) => [ox + u * k, oy - v * k];
  x.strokeStyle = ui; x.lineWidth = 1.6; x.strokeRect(...P(-40, 15), 80 * k, 30 * k);
  x.strokeStyle = dim; x.lineWidth = 1.2; for (const L of LETTERS) { x.beginPath(); L.outer.forEach(([u, v], j) => (j ? x.lineTo(...P(u, v)) : x.moveTo(...P(u, v)))); x.closePath(); x.stroke(); }
  x.beginPath(); x.arc(...P(EMBLEM.cx, EMBLEM.cy), EMBLEM.rOut * k, 0, TAU); x.stroke(); x.beginPath(); triPts(EMBLEM.triOut).forEach(([u, v], j) => (j ? x.lineTo(...P(u, v)) : x.moveTo(...P(u, v)))); x.closePath(); x.stroke();
  x.strokeStyle = A; x.lineWidth = 2.4; x.setLineDash([7, 5]); x.strokeRect(...P(-37, 10.2), 74 * k, 20.4 * k); x.setLineDash([]);
  x.lineWidth = 3.2; x.beginPath(); x.moveTo(...P(-37, 10.2)); x.lineTo(...P(12, 10.2)); x.stroke();
  txt('RNG 060.4 M', cx0 + 18, 232, 14, dim); txt('KERF 0.42', cx0 + cw - 18, 232, 14, dim, 'right');
  // right: attitude / station keeping
  const [rx0, , rw] = SCR.R; const hx = rx0 + rw / 2, hy = 120; txt('NAV', rx0 + 18, 24, 16, dim); txt('STN HOLD', rx0 + rw - 18, 24, 16, A, 'right');
  x.strokeStyle = ui; x.lineWidth = 1.5; x.beginPath(); x.arc(hx, hy, 70, 0, TAU); x.stroke(); x.beginPath(); x.moveTo(hx - 70, hy + 8); x.lineTo(hx + 70, hy - 4); x.stroke();
  for (let p = -2; p <= 2; p++) if (p) { x.beginPath(); x.moveTo(hx - 24, hy + p * 22); x.lineTo(hx + 24, hy + p * 22); x.strokeStyle = dim; x.stroke(); }
  x.strokeStyle = A; x.lineWidth = 2.5; x.beginPath(); x.moveTo(hx - 40, hy); x.lineTo(hx - 12, hy); x.lineTo(hx, hy + 10); x.lineTo(hx + 12, hy); x.lineTo(hx + 40, hy); x.stroke();
  txt(`SHIP 0${i + 1}`, rx0 + 18, 222, 15, ui); txt('Δv 0.02', rx0 + rw - 18, 222, 15, dim, 'right');
  return ctex(c, true, false);
}
// HUD reticle (white on transparent; the shader tints it with the accent)
function hudCanvas(i) {
  const N = 512; const [c, x] = canvas(N, N); x.clearRect(0, 0, N, N); x.strokeStyle = '#fff'; x.fillStyle = '#fff'; const m = N / 2;
  x.lineWidth = 3; x.beginPath(); for (let k = 0; k < 4; k++) x.arc(m, m, 62, k * TAU / 4 + 0.25, (k + 1) * TAU / 4 - 0.25); x.stroke();
  x.beginPath(); x.arc(m, m, 4, 0, TAU); x.fill();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { x.beginPath(); x.moveTo(m + dx * 76, m + dy * 76); x.lineTo(m + dx * 104, m + dy * 104); x.stroke(); }
  x.lineWidth = 2; for (let p = -3; p <= 3; p++) if (p) { const y = m + p * 52; x.beginPath(); x.moveTo(m - 210, y); x.lineTo(m - 150, y); x.lineTo(m - 150, y + (p > 0 ? -8 : 8)); x.moveTo(m + 210, y); x.lineTo(m + 150, y); x.lineTo(m + 150, y + (p > 0 ? -8 : 8)); x.stroke(); }
  x.lineWidth = 2; x.beginPath(); x.moveTo(m - 120, 40); x.lineTo(m + 120, 40); x.stroke(); for (let k = -6; k <= 6; k++) { x.beginPath(); x.moveTo(m + k * 20, 40); x.lineTo(m + k * 20, k % 3 ? 48 : 56); x.stroke(); }
  x.font = '600 22px "DejaVu Sans Mono", Menlo, monospace'; x.textAlign = 'left'; x.fillText(`SCULPT 0${i + 1}`, 40, N - 70); x.fillText('BEAM 98%', 40, N - 42);
  x.textAlign = 'right'; x.fillText('RNG 060', N - 40, N - 70); x.fillText('KERF ARMED', N - 40, N - 42);
  return ctex(c, false, false);
}
// alarm mode (v3): the same three-panel atlas in red; the centre screen carries the big warning
function alarmAtlas(i) {
  const [c, x] = canvas(SW, SH); const R = '#ff4a3a', hi = '#ffd6cc', dim = 'rgba(255,90,70,0.40)', amb = '#ffb04a';
  x.fillStyle = '#080102'; x.fillRect(0, 0, SW, SH);
  const panel = ([px, py, w, h]) => { const g = x.createLinearGradient(px, py, px, py + h); g.addColorStop(0, '#34060a'); g.addColorStop(1, '#10030a'); x.fillStyle = g; x.fillRect(px + 2, py + 2, w - 4, h - 4); x.strokeStyle = dim; x.lineWidth = 1.5; x.strokeRect(px + 6, py + 6, w - 12, h - 12); };
  Object.values(SCR).forEach(panel); x.textBaseline = 'middle';
  const txt = (s, px, py, size = 18, col = hi, al = 'left', w = 700) => { x.font = `${w} ${size}px "DejaVu Sans Mono", Menlo, monospace`; x.fillStyle = col; x.textAlign = al; x.fillText(s, px, py); };
  txt('WARN', 18, 24, 16, hi); txt(`SCULPT 0${i + 1}`, 294, 24, 16, R, 'right');
  [['GRAV', 'CRIT', R, 96], ['HULL', 'STRESS', amb, 71], ['NAV', 'PULLED', R, 88], ['BEAM', 'SAFE', hi, 12]].forEach(([n, v, col, p], k) => { const y = 62 + k * 44; txt(n, 18, y, 17, hi); txt(v, 294, y, 17, col, 'right'); x.fillStyle = 'rgba(255,120,100,0.18)'; x.fillRect(18, y + 13, 276, 9); x.fillStyle = col; x.fillRect(18, y + 13, 2.76 * p, 9); });
  const [cx0, , cw] = SCR.C; const mid = cx0 + cw / 2;
  txt('ALERT', cx0 + 18, 24, 15, hi); txt('PRIORITY 1', cx0 + cw - 18, 24, 15, R, 'right');
  x.fillStyle = R; x.beginPath(); x.moveTo(mid, 36); x.lineTo(mid + 50, 118); x.lineTo(mid - 50, 118); x.closePath(); x.fill();
  x.fillStyle = '#1a0306'; x.beginPath(); x.moveTo(mid, 54); x.lineTo(mid + 36, 108); x.lineTo(mid - 36, 108); x.closePath(); x.fill();
  txt('!', mid, 90, 46, R, 'center', 800); x.fillRect(mid - 3, 66, 0, 0);
  txt('GRAVITY WELL', mid, 146, 38, hi, 'center', 800); txt('PULL 4.2 G', mid, 196, 56, R, 'center', 800); txt('BREAK OFF · FULL BURN', mid, 234, 14, amb, 'center');
  const [rx0, , rw] = SCR.R; const hx = rx0 + rw / 2, hy = 120; txt('NAV', rx0 + 18, 24, 16, hi); txt('ALERT', rx0 + rw - 18, 24, 16, R, 'right');
  x.strokeStyle = R; x.lineWidth = 1.8; x.beginPath(); x.arc(hx, hy, 70, 0, TAU); x.stroke(); x.beginPath(); x.moveTo(hx - 70, hy + 22); x.lineTo(hx + 70, hy - 18); x.stroke();
  for (let p = -2; p <= 2; p++) if (p) { x.beginPath(); x.moveTo(hx - 24, hy + p * 22); x.lineTo(hx + 24, hy + p * 22); x.strokeStyle = dim; x.stroke(); }
  x.strokeStyle = amb; x.lineWidth = 2.5; x.beginPath(); x.moveTo(hx - 40, hy); x.lineTo(hx - 12, hy); x.lineTo(hx, hy + 10); x.lineTo(hx + 12, hy); x.lineTo(hx + 40, hy); x.stroke();
  txt(`SHIP 0${i + 1}`, rx0 + 18, 222, 15, hi); txt('Δv 4.2 G', rx0 + rw - 18, 222, 15, R, 'right');
  return ctex(c, true, false);
}
// the HUD warning banner: R channel = the red text and graphics, G channel = a dark backing plate (the shader reads both)
function hudAlarmCanvas() {
  const W = 1024, H = 512; const [c, x] = canvas(W, H); x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#0f0'; x.fillRect(6, 6, W - 12, H - 12);
  x.fillStyle = '#f00'; x.strokeStyle = '#f00'; x.textBaseline = 'middle'; x.textAlign = 'center';
  x.lineWidth = 10; for (const [px, py, dx, dy] of [[16, 16, 1, 1], [W - 16, 16, -1, 1], [16, H - 16, 1, -1], [W - 16, H - 16, -1, -1]]) { x.beginPath(); x.moveTo(px + dx * 90, py); x.lineTo(px, py); x.lineTo(px, py + dy * 90); x.stroke(); }
  x.beginPath(); x.moveTo(110, 168); x.lineTo(110 + 150, 168 - 0); x.lineTo(110 + 75, 38); x.closePath(); x.fill();                 /* warning triangle */
  x.fillStyle = '#0f0'; x.beginPath(); x.moveTo(140, 152); x.lineTo(230, 152); x.lineTo(185, 76); x.closePath(); x.fill();
  x.fillStyle = '#f00'; x.font = '900 82px "DejaVu Sans", Arial, sans-serif'; x.fillText('!', 185, 128);
  const fit = (s, wpx, wt) => { x.font = `${wt} 100px "DejaVu Sans", Arial, sans-serif`; return 100 * wpx / x.measureText(s).width; };
  const s1 = 'GRAVITY WELL'; x.font = `800 ${fit(s1, 700, 800)}px "DejaVu Sans", Arial, sans-serif`; x.fillText(s1, 640, 104);
  x.fillRect(60, 190, W - 120, 6);
  const s2 = 'PULL 4.2 G'; x.font = `800 ${Math.min(215, fit(s2, 900, 800))}px "DejaVu Sans", Arial, sans-serif`; x.fillText(s2, 512, 332);
  for (let k = 0; k < 14; k++) x.fillRect(70 + k * 66, 456, 36, 14);
  return ctex(c, false, false);
}
function glowTex() { const [c, x] = canvas(128, 128); const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,0.55)'); g.addColorStop(0.5, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return ctex(c, false, false); }

// ---------------------------------------------------------------- afterburner plume (v3): ONE additive mesh for both nozzles. The shape is computed in the vertex shader from
// (boost-driven length, width, t), so the geometry never changes: layers 0 sheath (orange to violet), 1 inner sheath, 2 blue-white core with shock diamonds, 3 camera-facing
// glare (soft disc + anamorphic streak) for the view from astern. pa = (s along the jet 0..1, angle, layer, nozzle x); for layer 3 pa.xy is the quad corner.
const NOZ_Z = 7.3, NOZ_PY = -0.06, AB_LEN = 20;
function abGeometry(nxs, R = 56, A = 18) {
  const pos = [], pa = [], idx = []; let base = 0;
  for (const nx of nxs) {
    for (let layer = 0; layer < 18; layer++) {   /* 3 layers x 6 nested shells: soft falloff from any angle, also dead astern */
      for (let a = 0; a <= A; a++) for (let q = 0; q <= R; q++) { const s = Math.pow(q / R, 1.5), ang = a / A * TAU; pos.push(nx + 0.8 * Math.cos(ang), NOZ_PY + 0.8 * Math.sin(ang), NOZ_Z + s * AB_LEN); pa.push(s, ang, Math.floor(layer / 6) + (layer % 6) * 0.125, nx); }
      for (let a = 0; a < A; a++) for (let q = 0; q < R; q++) { const k = base + a * (R + 1) + q; idx.push(k, k + 1, k + R + 1, k + 1, k + R + 2, k + R + 1); }
      base += (A + 1) * (R + 1);
    }
    for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(nx, NOZ_PY, NOZ_Z + 0.1); pa.push(cx, cy, 3, nx); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3); base += 4;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('pa', new THREE.Float32BufferAttribute(pa, 4)); g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(V(0, 0, NOZ_Z + AB_LEN / 2), AB_LEN / 2 + 4); g.boundingBox = new THREE.Box3(V(-4, -1.5, NOZ_Z - 1), V(4, 1.5, NOZ_Z + AB_LEN)); return g;
}
const AB_VERT = `uniform float uLen; uniform float uWid; uniform float uT; uniform float uBoost; attribute vec4 pa;
varying float vS; varying float vL; varying float vAng; varying vec3 vN; varying vec3 vV; varying vec2 vC; varying float vAx; varying float vSh;
const float PI = 3.14159265;
void main(){
  float s = pa.x; float ang = pa.y; float layer = floor(pa.z + 0.001); float shell = floor(fract(pa.z + 0.001) * 8.0); float rs = 1.0 - 0.16 * shell; float nx = pa.w; vL = layer; vS = s; vAng = ang; vC = pa.xy; vSh = shell;
  if (layer > 2.5) {
    vec4 mvb = modelViewMatrix * vec4(nx, ${NOZ_PY.toFixed(2)}, ${NOZ_Z.toFixed(2)} + 0.1, 1.0);
    mvb.xy += pa.xy * (0.7 + 2.3 * uBoost); mvb.z += 0.3; vN = vec3(0.0, 0.0, 1.0); vV = vec3(0.0, 0.0, 1.0); vAx = 0.0; gl_Position = projectionMatrix * mvb; return;
  }
  float z = ${NOZ_Z.toFixed(2)} + s * uLen; float r;
  if (layer < 0.5) r = 0.5 * uWid * (1.0 + 0.75 * sin(PI * pow(s, 0.55))) * (1.0 - 0.7 * pow(s, 2.5));
  else if (layer < 1.5) r = 0.4 * uWid * (1.0 + 0.5 * sin(PI * pow(s, 0.6))) * (1.0 - 0.85 * pow(s, 1.5));
  else { float dia = smoothstep(0.36, 0.06, s); float sp = 0.9 + 0.8 * uBoost; r = 0.27 * uWid * (1.0 + 0.3 * dia * cos(6.28318 * s * uLen / sp)) * (1.0 - 0.9 * pow(s, 0.9)); }
  r *= rs * (1.0 + 0.05 * s * sin(ang * 3.0 + s * 9.0 - uT * 40.0));
  vec3 p = vec3(nx + r * cos(ang), ${NOZ_PY.toFixed(2)} + r * sin(ang), z); vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * vec3(cos(ang), sin(ang), 0.0)); vV = -mv.xyz; vAx = abs(dot(normalize((modelViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz), normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;
const AB_FRAG = `uniform float uK; uniform float uT; uniform float uLen; uniform float uBoost;
varying float vS; varying float vL; varying float vAng; varying vec3 vN; varying vec3 vV; varying vec2 vC; varying float vAx; varying float vSh;
void main(){
  if (vL > 2.5) { float d = length(vC); float disc = exp(-d * d * 16.0) + pow(max(0.0, 1.0 - d), 3.0) * 0.05; float streak = exp(-abs(vC.y) * 34.0) * exp(-abs(vC.x) * 1.4) * 0.3;
    gl_FragColor = vec4(vec3(0.7, 0.85, 1.6) * (disc + streak) * uBoost * uK * 0.45, 1.0); return; }
  float s = vS; float L = uLen; float f = abs(dot(normalize(vN), normalize(vV))); float e = smoothstep(0.0, 0.8, f); e *= e; float edge = mix(e, 1.0, smoothstep(0.5, 0.95, vAx)) * 0.17 * (1.0 + 0.3 * vSh);   /* 6 nested shells, the inner ones a little stronger */
  float band = 0.88 + 0.12 * sin(s * L * 2.6 - uT * 66.0); float fl = 0.9 + 0.1 * sin(uT * 91.0 + vAng * 3.0 + s * L) * sin(uT * 37.0); vec3 col;
  if (vL < 0.5) { vec3 c = mix(vec3(1.0, 0.42, 0.10), vec3(0.5, 0.14, 1.0), smoothstep(0.08, 0.65, s)); float st = 0.8 + 0.2 * sin(vAng * 9.0 + s * L * 0.6 - uT * 23.0); col = c * exp(-2.4 * s) * pow(1.0 - s, 1.3) * 0.5 * st; }
  else if (vL < 1.5) { vec3 c = mix(vec3(1.0, 0.78, 0.45), vec3(1.0, 0.35, 0.55), smoothstep(0.05, 0.6, s)); col = c * exp(-1.7 * s) * pow(1.0 - s, 1.4) * 0.6; }
  else { float dia = smoothstep(0.36, 0.06, s); float sp = 0.9 + 0.8 * uBoost; float knot = pow(max(0.0, -cos(6.28318 * s * L / sp)), 5.0) * dia;
    vec3 c = mix(vec3(1.25, 1.3, 1.5), vec3(0.4, 0.65, 1.7), smoothstep(0.0, 0.2, s)); col = c * pow(1.0 - s, 1.2) * 0.9 * (1.0 + 3.0 * knot); }
  gl_FragColor = vec4(col * uK * edge * band * fl * smoothstep(0.0, 0.02, s), 1.0);
}`;
// running lights and strobes: camera-facing glows (small bright core, halo, and a cross on the strobes). hd = (channel, half-size m, cross amount, -), cor = quad corner, uH = per-channel level
const HALO_VERT = `uniform float uH[16]; attribute vec3 hc; attribute vec4 hd; attribute vec2 cor; varying vec2 vC; varying vec3 vCol; varying float vCr;
void main(){ vCol = hc * uH[int(hd.x + 0.5)]; vCr = hd.z; vC = cor; vec4 mv = modelViewMatrix * vec4(position, 1.0); mv.xy += cor * hd.y; mv.z += 0.05 + 0.06 * hd.y; gl_Position = projectionMatrix * mv; }`;
const HALO_FRAG = `varying vec2 vC; varying vec3 vCol; varying float vCr;
void main(){ float d = length(vC); float core = exp(-d * d * 18.0); float halo = exp(-d * d * 4.5) * 0.3; float cr = vCr * (exp(-abs(vC.x) * 20.0) * exp(-abs(vC.y) * 2.2) + exp(-abs(vC.y) * 20.0) * exp(-abs(vC.x) * 2.2)) * 0.55;
  gl_FragColor = vec4(vCol * (core + halo + cr) * (1.0 - smoothstep(0.8, 1.0, d)), 1.0); }`;
function haloGeometry(list) { // [{ p: Vector3, col, chan, size, cross }]
  const pos = [], hc = [], hd = [], cor = [], idx = []; let b = 0;
  for (const l of list) { for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(l.p.x, l.p.y, l.p.z); hc.push(...l.col); hd.push(l.chan, l.size, l.cross || 0, 0); cor.push(cx, cy); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); b += 4; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('hc', new THREE.Float32BufferAttribute(hc, 3)); g.setAttribute('hd', new THREE.Float32BufferAttribute(hd, 4)); g.setAttribute('cor', new THREE.Float32BufferAttribute(cor, 2)); g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(V(0, 0.3, 0), 9); return g;
}

// ---------------------------------------------------------------- materials (texture units: hull 5 incl. env; nothing near the 16-unit limit)
function shipMaterials(i) {
  const P = hullMaps(); const acc = SHIPS[i].accent; const B = tex.brushed();
  const phys = (o) => new THREE.MeshPhysicalMaterial(Object.assign({ vertexColors: true, envMapIntensity: 1 }, o));
  const M = {
    hull: phys({ map: P.color, roughnessMap: P.rough, metalnessMap: P.metal, normalMap: P.normal, normalScale: new THREE.Vector2(0.85, 0.85), roughness: 1, metalness: 1, clearcoat: 0.18, clearcoatRoughness: 0.4, envMapIntensity: 1.3 }),
    stripe: phys({ color: acc, roughnessMap: P.rough, normalMap: P.normal, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.85, metalness: 0.15, clearcoat: 0.25, clearcoatRoughness: 0.4 }),
    ti: phys({ color: 0xb4b0a8, metalness: 0.72, roughness: 0.44, roughnessMap: rep(B.rough, 3, 0.6), normalMap: rep(B.normal, 3, 0.6), normalScale: new THREE.Vector2(0.3, 0.3), envMapIntensity: 1.1 }),
    dark: phys({ color: 0x4a4e54, metalness: 0.85, roughness: 0.45, roughnessMap: P.rough }),
    /* canopy frame: dark anodised metal (not black): a satin coat over a brushed normal so the sun, the HUD and the beam catch it as glints */
    frame: phys({ color: 0x3f4651, metalness: 0.5, roughness: 0.42, roughnessMap: rep(B.rough, 2, 0.5), normalMap: rep(B.normal, 2, 0.5), normalScale: new THREE.Vector2(0.18, 0.18), clearcoat: 0.3, clearcoatRoughness: 0.3, envMapIntensity: 1.6 }),
    fins: phys({ color: 0x5c5f63, metalness: 0.9, roughness: 0.38, emissive: new THREE.Color(1.0, 0.32, 0.1), emissiveIntensity: 0 }),
    radiator: new THREE.MeshStandardMaterial({ vertexColors: true, map: rep(P.radiator.color, 1 / 1.92), normalMap: rep(P.radiator.normal, 1 / 1.92), normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.82, metalness: 0.05 }),
    decal: new THREE.MeshStandardMaterial({ vertexColors: true, map: decalAtlas(i), alphaTest: 0.5, roughness: 0.6, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    // one-pass glass: out = reflection + background * (1 - opacity): reflections are not dimmed by the tint (DoubleSide in one pass)
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1014, metalness: 0, roughness: 0.03, roughnessMap: rep(tex.smudge(512, 8), 1.4), envMapIntensity: 1.5, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }),
    helmet: phys({ color: 0xd4d6d8, metalness: 0, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.3 }),
    visor: new THREE.MeshPhysicalMaterial({ color: 0x6a5434, metalness: 1, roughness: 0.07, envMapIntensity: 1.3 }),
    suit: (() => { const f = tex.fabric(); return new THREE.MeshPhysicalMaterial({ color: 0x353a30, metalness: 0, roughness: 0.88, normalMap: rep(f.normal, 3), normalScale: new THREE.Vector2(0.35, 0.35), sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x4a5046) }); })(),
    screens: new THREE.MeshBasicMaterial({ map: screenAtlas(i), color: new THREE.Color(1.3, 1.3, 1.3) }),
    cursor: new THREE.MeshBasicMaterial({ color: new THREE.Color(acc).multiplyScalar(3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    glow: new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uK: { value: new Float32Array(16) } },
      vertexShader: 'attribute vec3 gcol; attribute float chan; uniform float uK[16]; varying vec3 vC; void main(){ vC = gcol * uK[int(chan + 0.5)]; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.0); }' }),
    // exhaust: additive, brightest at the nozzle, fading along the jet (uv.y) and toward the silhouette rim; per-vertex colour (core/sheath)
    plume: new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uK: { value: 1 }, uT: { value: 0 } },
      vertexShader: 'attribute vec3 pcol; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vC; void main(){ vUv=uv; vC=pcol; vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
      /* soft vacuum plume: s = 0 at the bell, 1 at the tip; exponential fade that reaches zero at the tip, rim fades to nothing (no silhouette), faint travelling banding */
      fragmentShader: 'uniform float uK; uniform float uT; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec3 vC; void main(){ float s=clamp(1.0-vUv.y,0.0,1.0); float along=exp(-3.4*s)*pow(1.0-s,1.6)*smoothstep(0.0,0.05,s+0.04); float f=abs(dot(normalize(vN),normalize(vV))); float edge=smoothstep(0.0,0.85,f); edge*=edge; float band=0.9+0.1*sin(s*34.0-uT*38.0); gl_FragColor=vec4(vC*uK*along*edge*band,1.0); }' }),
    // drop out of warp: a white-blue streak skin over the hull (additive), striped round the axis, brightest at the nose
    skin: new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uW: { value: 0 } },
      vertexShader: 'uniform float uW; varying vec3 vP; varying float vF; void main(){ vP=position; vec3 p=position+normal*0.07*uW; vec4 mv=modelViewMatrix*vec4(p,1.0); vec3 n=normalize(normalMatrix*normal); vF=1.0-abs(dot(n,normalize(-mv.xyz))); gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'uniform float uW; varying vec3 vP; varying float vF; float h(float n){ return fract(sin(n*127.1)*43758.5453); } void main(){ float a=atan(vP.y-0.1,vP.x); float s=floor(a*26.0+vP.x*2.0); float st=0.3+0.7*h(s); float along=0.35+0.65*smoothstep(7.5,-9.0,vP.z); vec3 c=vec3(0.7,0.85,1.6)*(0.3+0.7*vF)*st*along*uW*3.2; gl_FragColor=vec4(c,1.0); }' }),
    hud: new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { map: { value: hudCanvas(i) }, uCol: { value: new THREE.Color(acc) }, uK: { value: 1 }, uEye: { value: EYE.clone() } },
      vertexShader: 'uniform vec3 uEye; varying vec2 vUv; varying float vVis; void main(){ vUv=uv; vec3 e=(modelMatrix*vec4(uEye,1.0)).xyz; vVis=1.0-smoothstep(0.35,0.9,distance(cameraPosition,e)); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform sampler2D map; uniform vec3 uCol; uniform float uK; varying vec2 vUv; varying float vVis; void main(){ float a=texture2D(map,vUv).a; gl_FragColor=vec4(uCol*a*uK*vVis,1.0); }' }),
    flare: new THREE.SpriteMaterial({ map: glowTex(), color: new THREE.Color(acc).lerp(new THREE.Color(1, 1, 1), 0.55).multiplyScalar(1.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
  };
  M.hud.userData.objectSpace = true;
  // v3: afterburner plume, running-light glows, the red alarm overlays (screens + HUD banner)
  M.plumeAB = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uK: { value: 1 }, uT: { value: 0 }, uLen: { value: 3 }, uWid: { value: 0.7 }, uBoost: { value: 0 } }, vertexShader: AB_VERT, fragmentShader: AB_FRAG });
  M.halo = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uH: { value: new Float32Array(16) } }, vertexShader: HALO_VERT, fragmentShader: HALO_FRAG });
  M.screensAlarm = new THREE.MeshBasicMaterial({ map: alarmAtlas(i), color: new THREE.Color(1.4, 1.4, 1.4), transparent: true, opacity: 0, depthWrite: false });
  M.hudAlarm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    uniforms: { map: { value: hudAlarmCanvas() }, uCol: { value: new THREE.Color(1.0, 0.07, 0.04) }, uK: { value: 1 }, uB: { value: 1 }, uEye: { value: EYE.clone() } },
    vertexShader: M.hud.vertexShader, fragmentShader: 'uniform sampler2D map; uniform vec3 uCol; uniform float uK; uniform float uB; varying vec2 vUv; varying float vVis; void main(){ vec2 m = texture2D(map, vUv).rg; float tx = smoothstep(0.35, 0.65, m.r); float bk = m.g * (1.0 - tx); gl_FragColor = vec4(uCol * tx * uK * vVis + vec3(0.07, 0.0, 0.0) * bk * uB * vVis, clamp((tx + bk * 0.55 * uB) * vVis, 0.0, 1.0)); }' });
  M.hudAlarm.userData.objectSpace = true; return M;
}

// ---------------------------------------------------------------- part collectors
const STRIP = ['position', 'normal', 'uv'];
function orient(label, g, flatNormals) { // winding vs outward (face - centroid) and vs the stored normals (FAILURE_MODES 3, 13, 183)
  const P = g.attributes.position, N = g.attributes.normal; g.computeBoundingBox(); const c = g.boundingBox.getCenter(V()); const a = V(), b = V(), d = V(), n = V(), m = V(), s = V();
  let out = 0, tot = 0, agree = 0, nn = 0;
  for (let k = 0; k < P.count; k += 3) { a.fromBufferAttribute(P, k); b.fromBufferAttribute(P, k + 1); d.fromBufferAttribute(P, k + 2); n.subVectors(b, a).cross(m.subVectors(d, a)); const ar = n.length(); if (ar < 1e-9) continue;
    s.copy(a).add(b).add(d).multiplyScalar(1 / 3).sub(c); tot += ar; if (n.dot(s) > 0) out += ar;
    if (N && !flatNormals) { m.fromBufferAttribute(N, k).add(s.fromBufferAttribute(N, k + 1)).add(s.fromBufferAttribute(N, k + 2)); nn += ar; if (m.dot(n) > 0) agree += ar; } }
  const fo = tot ? out / tot : 1, fa = nn ? agree / nn : 1; if (fo < 0.45 || fa < 0.6) console.warn(`[ship winding] ${label}: outward ${fo.toFixed(2)} normals-agree ${fa.toFixed(2)}`);
}
class Parts {
  constructor(name) { this.name = name; this.by = {}; }
  add(key, geo, { pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1], tint = [1, 1, 1], flat = false, uv = 0.17, check = true, label = key } = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(new THREE.Matrix4().compose(V(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), V(...scl)));
    if (flat || !g.attributes.normal) { g.deleteAttribute('normal'); g.computeVertexNormals(); }
    if (uv !== 'keep') g = boxUV(g, uv); else if (!g.attributes.uv) g = boxUV(g, 0.3);
    for (const k of Object.keys(g.attributes)) if (!STRIP.includes(k)) g.deleteAttribute(k);
    if (check) orient(`${this.name}/${label}`, g, flat);
    const n = g.attributes.position.count; const col = new Float32Array(n * 3); for (let k = 0; k < n; k++) col.set(tint, k * 3); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    (this.by[key] ||= []).push(g); return g;
  }
  build(M, { darken = [], scorch = [] } = {}) {
    const grp = new THREE.Group(); grp.name = this.name; const meshes = {};
    for (const [k, list] of Object.entries(this.by)) {
      const g = mergeGeometries(list); const P = g.attributes.position, C = g.attributes.color;
      for (let q = 0; q < P.count; q++) { let d = 1, tr = 1, tg = 1, tb = 1; for (const [p, R, a] of darken) { const dx = P.getX(q) - p[0], dy = P.getY(q) - p[1], dz = P.getZ(q) - p[2]; d *= 1 - a * Math.exp(-(dx * dx + dy * dy + dz * dz) / (R * R)); }
        for (const [p, R, a, t] of scorch) { const dx = P.getX(q) - p[0], dy = P.getY(q) - p[1], dz = P.getZ(q) - p[2]; const w = a * Math.exp(-(dx * dx + dy * dy + dz * dz) / (R * R)); tr *= 1 + (t[0] - 1) * w; tg *= 1 + (t[1] - 1) * w; tb *= 1 + (t[2] - 1) * w; }   /* heat staining: brown-gold near the bells, blued titanium round them */
        if (d < 1 || tr < 1 || tg < 1 || tb < 1) C.setXYZ(q, C.getX(q) * d * tr, C.getY(q) * d * tg, C.getZ(q) * d * tb); }
      const o = new THREE.Mesh(g, M[k]); o.name = this.name + ':' + k; o.castShadow = k !== 'glass'; o.receiveShadow = true; grp.add(o); meshes[k] = o;
    }
    return { group: grp, meshes };
  }
}
// emissive parts: one ShaderMaterial, colour per vertex, intensity per channel (0 steady lights, 1 crystal, 2 emitter ring,
// 3 engine glow, 4 nav, 5 strobe, 6 beacon)
class Glow {
  constructor() { this.list = []; }
  add(geo, { pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1], col = [1, 1, 1], chan = 0, facets = 0, seed = 1 } = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone(); g.applyMatrix4(new THREE.Matrix4().compose(V(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), V(...scl)));
    for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
    const n = g.attributes.position.count; const c = new Float32Array(n * 3), ch = new Float32Array(n).fill(chan); const r = rng(seed);
    for (let k = 0; k < n; k += 3) { const f = facets ? 1 - facets * r() : 1; for (let j = 0; j < 3; j++) c.set([col[0] * f, col[1] * f, col[2] * f], (k + j) * 3); }
    g.setAttribute('gcol', new THREE.BufferAttribute(c, 3)); g.setAttribute('chan', new THREE.BufferAttribute(ch, 1)); this.list.push(g);
  }
  build(mat) { const m = new THREE.Mesh(mergeGeometries(this.list), mat); m.name = 'glow'; return m; }
}

// ---------------------------------------------------------------- geometry helpers
const slab = (sx, sy, sz) => new THREE.BoxGeometry(sx, sy, sz);
const cylZ = (r0, r1, L, seg = 16) => new THREE.CylinderGeometry(r0, r1, L, seg).rotateX(-Math.PI / 2); /* r0 at the -z end */
const latheZ = (prof, seg = 40) => new THREE.LatheGeometry(prof.map(([r, z]) => new THREE.Vector2(r, z)), seg).rotateX(Math.PI / 2); /* profile [r, z], z rising = outward faces */
function polyTube(pts, r, seg = 6) { const path = new THREE.CurvePath(); for (let k = 0; k < pts.length - 1; k++) path.add(new THREE.LineCurve3(pts[k], pts[k + 1])); return new THREE.TubeGeometry(path, (pts.length - 1) * 4, r, seg, false); }
const oct = (z, w, h, c, x = 0, y = 0) => [V(x + w, y - h + c, z), V(x + w, y + h - c, z), V(x + w - c, y + h, z), V(x - w + c, y + h, z), V(x - w, y + h - c, z), V(x - w, y - h + c, z), V(x - w + c, y - h, z), V(x + w - c, y - h, z)];
const rect = (z, hw, y0, y1, x = 0) => [V(x + hw, y0, z), V(x + hw, y1, z), V(x - hw, y1, z), V(x - hw, y0, z)];
function limb(a, b, r) { const d = b.clone().sub(a); const g = new THREE.CapsuleGeometry(r, Math.max(0.001, d.length()), 4, 10); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return g; }
// mirror a geometry across x = 0 (positions and normals negated in x, triangle order reversed: winding stays outward)
function mirrorX(geo) { const g = geo.index ? geo.toNonIndexed() : geo.clone(); for (const k of ['position', 'normal']) { const A = g.attributes[k]; if (!A) continue; for (let q = 0; q < A.count; q++) A.setX(q, -A.getX(q)); }
  for (const A of Object.values(g.attributes)) { const s = A.itemSize, arr = A.array; for (let q = 0; q < A.count; q += 3) for (let j = 0; j < s; j++) { const t = arr[(q + 1) * s + j]; arr[(q + 1) * s + j] = arr[(q + 2) * s + j]; arr[(q + 2) * s + j] = t; } } return g; }
const both = (P, key, geo, o = {}) => { P.add(key, geo, o); P.add(key, mirrorX(geo.index ? geo.toNonIndexed() : geo), Object.assign({}, o, { label: (o.label || key) + 'L' })); };
// a flat quad (keeps its own uv rect), lifted `off` along its normal; outHint picks the facing
function quadGeo(p00, p10, p11, p01, uvr = [0, 0, 1, 1], off = 0.006, outHint = null) {
  const n = p10.clone().sub(p00).cross(p01.clone().sub(p00)).normalize(); let flip = false; if (outHint && n.dot(outHint) < 0) { flip = true; n.negate(); }
  const Q = [p00, p10, p11, p01].map((p) => p.clone().addScaledVector(n, off)); const [u0, v0, u1, v1] = uvr; const UV = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  const pos = [], uv = []; for (const k of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { pos.push(Q[k].x, Q[k].y, Q[k].z); uv.push(...UV[k]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals(); return g;
}

// steel/titanium heat tint by heat h (0 cool .. 1 hottest): bare, straw, bronze, purple, blue, dark blue-grey (a vertex-colour multiplier)
const TEMPER = [[0, [0.95, 0.95, 0.95]], [0.22, [1.1, 0.93, 0.6]], [0.42, [1.0, 0.64, 0.38]], [0.6, [0.72, 0.44, 0.82]], [0.78, [0.4, 0.55, 1.05]], [1, [0.3, 0.33, 0.45]]];
function temper(h) { let k = 0; while (k < TEMPER.length - 2 && TEMPER[k + 1][0] < h) k++; const [h0, a] = TEMPER[k], [h1, b] = TEMPER[k + 1]; const f = Math.min(1, Math.max(0, (h - h0) / (h1 - h0))); return [0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * f); }
// ---------------------------------------------------------------- the hull: a faceted wedge (8-point sections, counter-clockwise seen from +z, z rising)
// [z, chine w, chine y, shoulder w, shoulder y, top w, top y, keel w, keel y]
const HS = [
  [-6.9, 0.60, EY, 0.42, EY + 0.42, 0.18, EY + 0.55, 0.42, EY - 0.44],
  [-5.6, 1.00, -0.30, 0.82, 0.40, 0.34, 0.60, 0.62, -0.95],
  [-4.6, 1.30, -0.25, 1.05, 0.62, 0.50, 0.80, 0.75, -1.00],
  [-2.4, 1.55, -0.20, 1.20, 0.70, 0.60, 0.84, 0.85, -1.05],
  [-0.6, 1.70, -0.15, 1.30, 0.80, 0.62, 1.02, 0.90, -1.05],
  [2.2, 1.75, -0.10, 1.35, 0.82, 0.62, 1.05, 0.90, -1.00],
  [4.8, 1.60, -0.10, 1.20, 0.72, 0.55, 0.92, 0.85, -0.92],
  [6.6, 1.30, -0.10, 1.00, 0.55, 0.45, 0.72, 0.70, -0.78],
];
const hsec = ([z, cw, cy, sw, sy, tw, ty, bw, by], s = 1) => [V(cw * s, cy, z), V(sw * s, sy, z), V(tw * s, ty, z), V(-tw * s, ty, z), V(-sw * s, sy, z), V(-cw * s, cy, z), V(-bw * s, by, z), V(bw * s, by, z)];
const HSEC = HS.map((h) => hsec(h));
// a point on the hull surface: on the facet between section points k0 and k1 (fraction u), at depth z
function facetPt(z, k0, k1, u) { let s = 0; while (s < HS.length - 2 && HS[s + 1][0] < z) s++; const f = (z - HS[s][0]) / (HS[s + 1][0] - HS[s][0]);
  const A = HSEC[s][k0].clone().lerp(HSEC[s + 1][k0], f), B = HSEC[s][k1].clone().lerp(HSEC[s + 1][k1], f); return A.lerp(B, u); }
// a decal / panel quad on a facet strip: z0 < z1 inside one loft span; e0..e1 across the strip; `fwd`: u runs toward the nose
function facetQuad(z0, z1, k0, k1, e0, e1, uvr, off = 0.008, fwd = true) {
  const a = fwd ? z1 : z0, b = fwd ? z0 : z1; const p00 = facetPt(a, k0, k1, e0), p10 = facetPt(b, k0, k1, e0), p11 = facetPt(b, k0, k1, e1), p01 = facetPt(a, k0, k1, e1);
  const c = p00.clone().add(p11).multiplyScalar(0.5); return quadGeo(p00, p10, p11, p01, uvr, off, c.clone().sub(V(0, 0.1, c.z)));
}
// canopy: 6-point sections (sill, shoulder, roof; right to left), [z, sill w, sill y, shoulder w, shoulder y, roof w, roof y]
const CS = [
  [-5.25, 0.42, 0.66, 0.36, 0.75, 0.20, 0.79],
  [-4.45, 0.80, 0.74, 0.74, 1.30, 0.40, 1.70],
  [-3.30, 0.86, 0.76, 0.80, 1.42, 0.40, 1.84],
  [-2.10, 0.84, 0.78, 0.76, 1.38, 0.37, 1.78],
  [-1.70, 0.82, 0.80, 0.74, 1.34, 0.35, 1.72],
];
const csec = ([z, sw, sy, hw, hy, rw, ry], s = 1, dy = 0) => [V(sw * s, sy, z), V(hw * s, hy + dy, z), V(rw * s, ry + dy, z), V(-rw * s, ry + dy, z), V(-hw * s, hy + dy, z), V(-sw * s, sy, z)];
function canopyGlass() { // open faceted shell (no floor), flat panes, front tip closed by a fan
  const S = CS.map((c) => csec(c)); const pos = [];
  const tri = (a, b, c) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  for (let s = 0; s < S.length - 1; s++) for (let j = 0; j < 5; j++) { const a = S[s][j], b = S[s][j + 1], c = S[s + 1][j + 1], d = S[s + 1][j]; tri(a, d, b); tri(b, d, c); }
  const f = S[0], fc = f.reduce((acc, p) => acc.add(p), V()).multiplyScalar(1 / 6); for (let j = 0; j < 5; j++) tri(fc, f[j + 1], f[j]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}

// ---------------------------------------------------------------- the ship
export function buildShip(i = 0) {
  const S = SHIPS[i]; const M = shipMaterials(i); const r = rng(500 + i * 31); const ACC = lin(S.accent);
  const root = new THREE.Group(); root.name = 'sculptor' + i;
  const body = new THREE.Group(); body.name = 'body'; root.add(body);                        /* warp stretches this along z */
  const P = new Parts('ship' + i), G = new Glow();
  const tint = (s = 0.1) => { const v = 1 - s + r() * s; return [v, v * (0.99 + r() * 0.02), v * (0.98 + r() * 0.03)]; };
  const GREY = [0.72, 0.74, 0.75];

  // hull, chine rub strips, canopy fairing, dorsal titanium spine
  P.add('hull', closedLoft(HSEC), { flat: true, label: 'hull' });
  for (const k of [0, 5]) P.add('ti', polyTube(HSEC.slice(1).map((s) => s[k]), 0.03, 6), { check: false });
  P.add('hull', closedLoft([[-1.72, 0.80, 0.84, 0.72, 1.32, 0.34, 1.69], [-0.4, 0.66, 0.95, 0.56, 1.22, 0.28, 1.42], [1.8, 0.40, 1.02, 0.34, 1.12, 0.18, 1.18]].map((c) => csec(c))), { flat: true, label: 'fairing' });
  const trap = (z, bw, tw, y0, y1) => [V(bw, y0, z), V(tw, y1, z), V(-tw, y1, z), V(-bw, y0, z)];
  P.add('ti', closedLoft([trap(-0.3, 0.14, 0.08, 0.98, 1.05), trap(0.8, 0.2, 0.12, 0.98, 1.22), trap(5.5, 0.2, 0.12, 0.8, 1.2), trap(6.45, 0.14, 0.08, 0.7, 0.8)]), { flat: true, label: 'spine' });
  for (const z of [1.9, 3.1, 4.3]) P.add('dark', slab(0.3, 0.035, 0.07), { pos: [0, 1.215, z] });

  /* v3c: worn edges: thin titanium strips along the shoulder and keel edges (they catch the sun as lines on the dark side); raised
     panels (1.2 cm proud, each its own shade) on the flank and shoulder facets, so the hull reads as plated, not as flat polygons */
  for (const k of [1, 4, 6, 7]) P.add('ti', polyTube(HSEC.slice(1).map((s) => s[k]), 0.018, 6), { check: false, tint: [0.72, 0.71, 0.69] });
  const PAN = [[0, 1, -4.4, -2.6, 0.12, 0.88], [0, 1, -2.25, -0.8, 0.12, 0.88], [0, 1, 1.35, 2.1, 0.12, 0.88], [0, 1, 4.95, 6.45, 0.15, 0.85],
    [1, 2, -0.4, 0.9, 0.2, 0.55], [1, 2, 1.0, 2.1, 0.2, 0.55], [1, 2, 2.4, 3.5, 0.2, 0.8], [1, 2, 3.6, 4.65, 0.2, 0.8], [1, 2, 4.95, 6.45, 0.2, 0.8],
    [6, 7, -4.4, -2.6, 0.1, 0.9], [6, 7, 4.95, 6.45, 0.1, 0.9]];
  const MIR = [5, 4, 3, 2, 1, 0, 7, 6]; const rp = rng(900 + i);
  for (const [k0, k1, z0, z1, e0, e1] of PAN) for (const [a, b, fwd] of k0 === 6 ? [[k0, k1, true]] : [[k0, k1, true], [MIR[k0], MIR[k1], false]]) {
    const sh = 0.86 + rp() * 0.26; P.add('hull', facetQuad(z0, z1, a, b, e0, e1, [0, 0, 1, 1], 0.012, fwd), { check: false, tint: [sh, sh, sh * 1.01] }); }

  // canopy: faceted glass, a heavy windscreen arch, a second arch, sill rails, shoulder bows, roof rails
  P.add('glass', canopyGlass(), { check: false, uv: 0.5 });
  const CSS = CS.map((c) => csec(c, 1.02, 0.012));
  P.add('frame', polyTube(CSS[1], 0.05, 8), { check: false }); P.add('frame', polyTube(CSS[3], 0.04, 8), { check: false });
  for (const k of [0, 5]) P.add('frame', polyTube(CSS.map((s) => s[k]), 0.05, 8), { check: false });
  for (const k of [1, 4]) P.add('frame', polyTube(CSS.slice(1).map((s) => s[k]), 0.026, 6), { check: false }); /* bows only aft of the arch: the windscreen stays one clear pane */
  for (const k of [2, 3]) P.add('frame', polyTube(CSS.slice(1).map((s) => s[k]), 0.022, 6), { check: false });

  // the emitter: housing, bowl, titanium rings, crystal core, accent ring, crystal mounts, prongs, heat-sink fin collar
  P.add('dark', latheZ([[0.52, -8.70], [0.64, -8.66], [0.71, -8.56], [0.72, -8.30], [0.66, -8.20], [0.60, -8.12], [0.60, -7.55], [0.645, -7.50], [0.645, -6.40], [0.56, -6.0], [0.5, -5.6]], 56), { pos: [0, EY, 0], label: 'housing' });
  P.add('dark', latheZ([[0.10, -8.40], [0.22, -8.44], [0.34, -8.50], [0.45, -8.58], [0.52, -8.70]], 56), { pos: [0, EY, 0], tint: [0.5, 0.5, 0.52], check: false });
  P.add('ti', latheZ([[0.726, -8.44], [0.726, -8.25]], 56), { pos: [0, EY, 0], check: false });
  for (const z of [-7.95, -7.7]) P.add('ti', new THREE.TorusGeometry(0.62, 0.024, 8, 56), { pos: [0, EY, z] });
  for (const [R, z, tr] of [[0.475, -8.62, 0.02], [0.37, -8.535, 0.017]]) P.add('ti', new THREE.TorusGeometry(R, tr, 8, 56), { pos: [0, EY, z] });
  G.add(new THREE.TorusGeometry(0.27, 0.016, 8, 56), { pos: [0, EY, -8.485], col: ACC, chan: 2 });
  G.add(new THREE.IcosahedronGeometry(0.14, 0), { pos: [0, EY, -8.47], scl: [1, 1, 2.2], col: [1, 0.97, 0.92], chan: 1, facets: 0.5, seed: 3 + i });
  for (let k = 0; k < 3; k++) { const a = k / 3 * TAU + Math.PI / 2; P.add('dark', polyTube([V(Math.cos(a) * 0.40, EY + Math.sin(a) * 0.40, -8.56), V(Math.cos(a) * 0.12, EY + Math.sin(a) * 0.12, -8.44)], 0.012, 5), { check: false }); }
  for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; const R = V(Math.cos(a), Math.sin(a), 0), T = V(-Math.sin(a), Math.cos(a), 0);
    const sec = (z, rc, dr, dt) => [[1, -1], [1, 1], [-1, 1], [-1, -1]].map(([p, q]) => R.clone().multiplyScalar(rc + p * dr).addScaledVector(T, q * dt).add(V(0, EY, z)));
    P.add('dark', closedLoft([sec(-9.06, 0.55, 0.03, 0.028), sec(-8.86, 0.60, 0.05, 0.045), sec(-8.40, 0.70, 0.07, 0.06), sec(-8.05, 0.66, 0.05, 0.06)]), { flat: true, label: 'prong' });
    const tip = R.clone().multiplyScalar(0.56).add(V(0, EY, -9.0)); G.add(slab(0.03, 0.03, 0.05), { pos: [tip.x, tip.y, tip.z], rot: [0, 0, a], col: ACC, chan: 2 }); }
  for (let k = 0; k < 16; k++) { const a = k / 16 * TAU + 0.1; P.add('fins', slab(0.022, 0.35, 0.86).translate(0, 0.765, 0), { pos: [0, EY, -7.45], rot: [0, 0, a], label: 'fin' }); }
  for (const z of [-7.88, -7.02]) P.add('ti', new THREE.TorusGeometry(0.93, 0.024, 6, 56), { pos: [0, EY, z] });
  P.add('dark', new THREE.SphereGeometry(0.28, 20, 10, 0, TAU, 0, Math.PI / 2), { pos: [0, -0.96, -4.2], rot: [Math.PI, 0, 0], scl: [1, 0.6, 1.4], check: false }); /* chin sensor blister */

  // wings (swept delta) with titanium leading edges, radiator tiles, drooping tip fins, nav lights and strobes
  const wing = new THREE.ExtrudeGeometry(new THREE.Shape([[1.45, -1.6], [5.25, 3.0], [5.5, 3.05], [5.5, 5.0], [1.45, 6.0]].map(([a, b]) => new THREE.Vector2(a, b))), { depth: 0.14, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.03, bevelSegments: 1 }).rotateX(Math.PI / 2).translate(0, -0.03, 0);
  both(P, 'hull', wing, { flat: true, label: 'wing' });
  both(P, 'ti', polyTube([V(1.7, -0.1, -1.29), V(5.25, -0.1, 3.0)], 0.035, 6), { check: false });
  const rad = new THREE.ExtrudeGeometry(new THREE.Shape([[3.55, 1.35], [5.0, 3.1], [5.0, 4.75], [3.55, 4.95]].map(([a, b]) => new THREE.Vector2(a, b))), { depth: 0.025, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, 0.016, 0);
  both(P, 'radiator', rad, { uv: 'keep', check: false });
  const finG = new THREE.ExtrudeGeometry(new THREE.Shape([[3.15, 0], [5.05, 0], [5.6, -1.25], [4.85, -1.3]].map(([a, b]) => new THREE.Vector2(a, b))), { depth: 0.07, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.015, bevelSegments: 1 });
  const finTf = (g) => g.rotateY(-Math.PI / 2).translate(0.035, 0, 0).rotateZ(0.35).translate(5.42, -0.1, 0);
  both(P, 'hull', finTf(finG), { flat: true, label: 'tipfin' });
  const sb = finTf(new THREE.BufferGeometry().setFromPoints([V(5.55, -1.27, 0)])).attributes.position; const strobeP = V(sb.getX(0) + 0.03, sb.getY(0) - 0.02, sb.getZ(0));
  for (const sx of [-1, 1]) {
    G.add(new THREE.SphereGeometry(0.055, 10, 8), { pos: [sx * 5.52, -0.1, 3.06], col: sx < 0 ? [1, 0.04, 0.02] : [0.05, 1, 0.25], chan: 4 });
    G.add(new THREE.SphereGeometry(0.05, 10, 8), { pos: [sx * strobeP.x, strobeP.y, strobeP.z], col: [1, 1, 1], chan: 5 });
  }

  // engine pods: octagonal nacelles, accent band, titanium band, intakes with spinners, bell nozzles, glow, plumes
  const PX = 2.75, PY = -0.06; const POD = [[0.4, 0.46, 0.40, 0.16], [1.0, 0.62, 0.55, 0.22], [5.6, 0.62, 0.55, 0.22], [6.45, 0.54, 0.48, 0.19]];
  const plumes = [];
  for (const sx of [-1, 1]) { const x = sx * PX;
    P.add('hull', closedLoft(POD.map(([z, w, h, c]) => oct(z, w, h, c, x, PY))), { flat: true, tint: tint(), label: 'pod' });
    P.add('stripe', closedLoft([oct(1.25, 0.628, 0.558, 0.223, x, PY), oct(1.55, 0.628, 0.558, 0.223, x, PY)]), { flat: true, label: 'podStripe' });
    P.add('ti', closedLoft([oct(3.0, 0.625, 0.555, 0.222, x, PY), oct(4.7, 0.625, 0.555, 0.222, x, PY)]), { flat: true, uv: 0.6, label: 'podTi' });
    P.add('ti', new THREE.TorusGeometry(0.37, 0.04, 8, 32), { pos: [x, PY, 0.37] });
    P.add('dark', new THREE.CircleGeometry(0.35, 32).rotateY(Math.PI), { pos: [x, PY, 0.36], tint: [0.4, 0.4, 0.42], check: false });
    P.add('dark', new THREE.ConeGeometry(0.1, 0.26, 20).rotateX(-Math.PI / 2), { pos: [x, PY, 0.24] });
    for (let k = 0; k < 10; k++) P.add('dark', slab(0.012, 0.25, 0.03).translate(0, 0.17, 0), { pos: [x, PY, 0.33], rot: [0, 0, k / 10 * TAU], tint: [0.6, 0.6, 0.62], check: false });
    P.add('dark', latheZ([[0.46, 6.40], [0.48, 6.70], [0.50, 7.00], [0.52, 7.30], [0.505, 7.37]], 40), { pos: [x, PY, 0], label: 'bell' });
    P.add('dark', latheZ([[0.495, 7.36], [0.44, 7.10], [0.37, 6.86], [0.30, 6.78]], 40), { pos: [x, PY, 0], tint: [0.42, 0.4, 0.4], check: false });
    P.add('dark', new THREE.TorusGeometry(0.5, 0.013, 6, 40), { pos: [x, PY, 7.365] });
    /* nozzle core: small, hot, recessed in the bell (hidden from the side by the bell wall), white centre grading to blue; no plug, no big disc */
    G.add(new THREE.CircleGeometry(0.115, 28), { pos: [x, PY, 6.9], col: [0.9, 0.96, 1.0], chan: 3 });
    G.add(new THREE.RingGeometry(0.115, 0.19, 28, 1), { pos: [x, PY, 6.9], col: [0.42, 0.62, 1.0], chan: 3 });
    G.add(new THREE.RingGeometry(0.19, 0.29, 28, 1), { pos: [x, PY, 6.9], col: [0.09, 0.2, 0.7], chan: 3 });
    G.add(new THREE.TorusGeometry(0.468, 0.012, 6, 40), { pos: [x, PY, 6.42], col: ACC, chan: 0 });
    /* afterburner (v3): the bell's inner wall runs white-hot to orange (chan 8), the rim and an outer band glow (chan 9); both are dark at boost 0 */
    for (const [r0, z0, r1, z1, c] of [[0.285, 6.80, 0.345, 6.97, [1, 0.96, 0.88]], [0.345, 6.97, 0.405, 7.15, [1, 0.68, 0.28]], [0.405, 7.15, 0.462, 7.34, [1, 0.34, 0.07]]]) G.add(latheZ([[r0, z0], [r1, z1]], 28), { pos: [x, PY, 0], col: c, chan: 8 });
    G.add(new THREE.TorusGeometry(0.507, 0.016, 8, 44), { pos: [x, PY, 7.372], col: [1, 0.62, 0.3], chan: 9 });
    G.add(latheZ([[0.512, 7.12], [0.522, 7.25]], 40), { pos: [x, PY, 0], col: [0.35, 0.07, 0.02], chan: 9 });
    G.add(latheZ([[0.522, 7.25], [0.525, 7.30], [0.514, 7.37]], 40), { pos: [x, PY, 0], col: [1, 0.36, 0.08], chan: 9 });
    for (let k = 0; k < 8; k++) P.add('dark', slab(0.03, 0.05, 0.7).translate(0, 0.5, 0), { pos: [x, PY, 6.85], rot: [0, 0, k / 8 * TAU + 0.39], label: 'bellRib' });
    /* v3c nozzle shroud: a titanium collar round the bell with heat temper rings (bare -> straw -> bronze -> purple -> blue -> dark blue-grey
       toward the hot end), its aft lip an annulus seen from astern; four gimbal rams outside it */
    const SPR = []; for (let q = 0; q <= 10; q++) SPR.push([q === 0 ? 0.55 : 0.58, 6.45 + q * 0.05]); SPR.push([0.572, 6.965], [0.555, 6.978], [0.535, 6.988], [0.515, 6.995], [0.503, 7.0]);
    const shg = P.add('ti', latheZ(SPR, 40), { pos: [x, PY, 0], check: false, label: 'shroud' }); const SP = shg.attributes.position, SC = shg.attributes.color;
    for (let q = 0; q < SP.count; q++) { const z = SP.getZ(q), rr = Math.hypot(SP.getX(q) - x, SP.getY(q) - PY); const h = Math.min(1, Math.max(0, (z - 6.45) / 0.5)) * 0.72 + (z > 6.955 ? 0.28 * Math.min(1, Math.max(0, (0.58 - rr) / 0.077)) : 0); const c = temper(h); SC.setXYZ(q, c[0], c[1], c[2]); }
    for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2, cx = x + Math.cos(a) * 0.61, cy = PY + Math.sin(a) * 0.6;
      P.add('ti', new THREE.CylinderGeometry(0.03, 0.03, 0.34, 10).rotateX(Math.PI / 2), { pos: [cx, cy, 6.42], tint: [0.62, 0.62, 0.62], label: 'ram' });
      P.add('dark', new THREE.CylinderGeometry(0.016, 0.016, 0.36, 8).rotateX(Math.PI / 2), { pos: [cx, cy, 6.75], tint: [0.8, 0.8, 0.82], label: 'ramRod' });
      P.add('dark', slab(0.07, 0.07, 0.05), { pos: [cx, cy, 6.94], rot: [0, 0, a], tint: [0.5, 0.5, 0.52], label: 'ramEye' }); }
    /* three soft layers (vacuum plume: it widens and thins): a wide faint halo, the blue sheath, a short bright-blue core; all fade to zero */
    const pg = [[0.46, 0.80, 1.4, [0.05, 0.09, 0.3]], [0.36, 0.52, 2.8, [0.12, 0.28, 1.2]], [0.19, 0.07, 1.3, [0.55, 0.78, 1.6]]].map(([r0, r1, L, c]) => { const g = new THREE.CylinderGeometry(r0, r1, L, 28, 1, true).rotateX(-Math.PI / 2).translate(0, 0, L / 2);
      const n = g.attributes.position.count; const a = new Float32Array(n * 3); for (let q = 0; q < n; q++) a.set(c, q * 3); g.setAttribute('pcol', new THREE.BufferAttribute(a, 3)); return g; });
    const pl = new THREE.Mesh(mergeGeometries(pg), M.plume); pl.position.set(x, PY, 7.3); pl.renderOrder = 13; pl.frustumCulled = false; pl.name = 'plume'; body.add(pl); plumes.push(pl);
    // decals on the pod: an arrow pointing at the nose (outer side), NO STEP on top
    const ox = x + sx * 0.626; const pz0 = 1.9, pz1 = 3.5, py0 = PY - 0.13, py1 = PY + 0.13;
    P.add('decal', quadGeo(V(ox, py0, pz1), V(ox, py0, pz0), V(ox, py1, pz0), V(ox, py1, pz1), DEC.arrow, 0.004, V(sx, 0, 0)), { uv: 'keep', check: false, tint: GREY }); /* both arrows point at the nose */
    const ty = PY + 0.556; P.add('decal', quadGeo(V(x - 0.28, ty, 5.0), V(x + 0.28, ty, 5.0), V(x + 0.28, ty, 4.86), V(x - 0.28, ty, 4.86), DEC.nostep, 0.004, V(0, 1, 0)), { uv: 'keep', check: false, tint: GREY });
  }

  // hull decals: numbers, ID, accent stripes along the shoulders, chevrons on the nose, the aperture warning
  for (const [k0, k1, fwd] of [[0, 1, true], [5, 4, false]]) {
    P.add('decal', facetQuad(-0.1, 1.15, k0, k1, 0.26, 0.84, DEC.num, 0.008, fwd), { uv: 'keep', check: false, tint: GREY });
    P.add('decal', facetQuad(0.0, 1.1, k0, k1, 0.1, 0.22, DEC.id, 0.008, fwd), { uv: 'keep', check: false, tint: GREY });
    P.add('decal', facetQuad(-5.55, -4.65, k0, k1, 0.40, 0.52, DEC.warn, 0.008, fwd), { uv: 'keep', check: false, tint: GREY });
    const [s0, s1] = k0 === 0 ? [1, 2] : [4, 3];
    for (let s = 1; s < 6; s++) P.add('decal', facetQuad(HS[s][0] + 0.002, HS[s + 1][0] - 0.002, s0, s1, 0.05, 0.13, DEC.stripe, 0.008, fwd), { uv: 'keep', check: false, tint: ACC });
    // radiator tiles on the aft flanks, titanium panels on the top and the keel
    P.add('radiator', facetQuad(2.6, 4.5, k0, k1, 0.14, 0.86, [0, 0, 1.9, 0.72], 0.012, fwd), { uv: 'keep', check: false });
  }
  P.add('decal', facetQuad(-6.75, -5.75, 2, 3, 0.12, 0.88, DEC.chev, 0.008, true), { uv: 'keep', check: false, tint: ACC });
  for (const [e0, e1] of [[0.05, 0.34], [0.66, 0.95]]) P.add('ti', facetQuad(2.5, 4.6, 2, 3, e0, e1, [0, 0, 2.1, 0.3], 0.01, true), { uv: 'keep', check: false });
  for (const [z0, z1] of [[-2.2, -0.8], [-0.4, 2.0], [2.5, 4.5]]) P.add('radiator', facetQuad(z0, z1, 6, 7, 0.08, 0.92, [0, 0, z1 - z0, 1.5], 0.01, true), { uv: 'keep', check: false }); /* ceramic belly tiles */
  for (let k = 0; k < 9; k++) { const z = -3.5 + r() * 9, w = 0.15 + r() * 0.5, d = 0.2 + r() * 0.7, xx = (r() - 0.5) * 1.1; const ky = facetPt(z, 6, 7, 0.5).y; P.add('hull', slab(w, 0.07, d), { pos: [xx, ky - 0.02, z], tint: tint(0.3) }); }

  // RCS quads (block + four flared nozzles), antennas, aft vent
  const rcs = (p, out) => { P.add('dark', slab(0.2, 0.2, 0.2), { pos: [p.x, p.y, p.z], label: 'rcs' });
    for (const d of [V(0, 1, 0), V(0, -1, 0), V(out, 0, 0), V(0, 0, -1)]) { const g = new THREE.CylinderGeometry(0.05, 0.03, 0.09, 12).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d)); g.translate(p.x + d.x * 0.14, p.y + d.y * 0.14, p.z + d.z * 0.14); P.add('dark', g, { tint: [0.55, 0.53, 0.5], label: 'rcsN' }); } };
  const rcsP = []; for (const sx of [-1, 1]) for (const p of [V(sx * 0.84, 0.0, -6.1), V(sx * 5.2, 0.12, 4.3), V(sx * 1.0, 0.42, 6.55)]) { rcs(p, sx); rcsP.push(p); }
  const blade = new THREE.ExtrudeGeometry(new THREE.Shape([[0, 0], [0.5, 0], [0.36, 0.38], [0.14, 0.38]].map(([a, b]) => new THREE.Vector2(a, b))), { depth: 0.025, bevelEnabled: false }).rotateY(-Math.PI / 2);
  P.add('dark', blade, { pos: [0.0125, 1.2, 1.35], flat: true, label: 'blade' });
  P.add('dark', new THREE.CylinderGeometry(0.008, 0.012, 1.3, 6), { pos: [0.26, 1.45, 5.1], rot: [0.55, 0, 0], label: 'whip' });
  P.add('dark', new THREE.CylinderGeometry(0.02, 0.025, 0.5, 8), { pos: [0, 1.45, 5.3] }); for (const y of [1.55, 1.67]) P.add('dark', slab(0.34, 0.02, 0.02), { pos: [0, y, 5.3] });
  /* v3c aft vent (Fable: "a grey box with a white louvre"): a recessed dark grille: housing, near-black back plate, a dim warm glow that
     brightens with the engines (chan 3), eleven angled dark slats, two dividers, a raised frame */
  P.add('dark', slab(1.2, 0.55, 0.1), { pos: [0, 0.08, 6.62], tint: [0.55, 0.55, 0.57] });
  P.add('dark', slab(1.12, 0.47, 0.01), { pos: [0, 0.08, 6.672], tint: [0.07, 0.07, 0.075], check: false });
  G.add(new THREE.PlaneGeometry(1.1, 0.45), { pos: [0, 0.08, 6.679], col: [0.07, 0.022, 0.005], chan: 3 });
  for (let k = 0; k < 11; k++) P.add('dark', slab(1.1, 0.045, 0.008), { pos: [0, -0.125 + k * 0.041, 6.705], rot: [-0.85, 0, 0], tint: [0.3, 0.3, 0.32], label: 'slat' });
  for (const sx of [-1, 1]) P.add('dark', slab(0.025, 0.47, 0.075), { pos: [sx * 0.37, 0.08, 6.71], tint: [0.4, 0.4, 0.42], label: 'divider' });
  for (const sy of [-1, 1]) P.add('dark', slab(1.28, 0.05, 0.11), { pos: [0, 0.08 + sy * 0.26, 6.7], tint: [0.62, 0.62, 0.64], label: 'grilleFrame' });
  for (const sx of [-1, 1]) P.add('dark', slab(0.05, 0.57, 0.11), { pos: [sx * 0.615, 0.08, 6.7], tint: [0.62, 0.62, 0.64], label: 'grilleFrame' });
  /* the aft cap: seams, a titanium rim, two hatches, two small vents, a conduit with clamps, two actuator housings, a sensor lens */
  { const zc = HS[HS.length - 1][0]; const rim = HSEC[HSEC.length - 1].map((p) => V(p.x * 0.965, -0.03 + (p.y + 0.03) * 0.955, zc + 0.012)); rim.push(rim[0].clone());
    P.add('ti', polyTube(rim, 0.02, 6), { check: false, tint: [0.75, 0.73, 0.7] });
    for (const [w, y] of [[1.6, 0.47], [1.9, -0.42]]) P.add('dark', slab(w, 0.018, 0.012), { pos: [0, y, zc + 0.006], tint: [0.22, 0.22, 0.24], check: false });
    for (const sx of [-1, 1]) {
      P.add('dark', slab(0.018, 0.89, 0.012), { pos: [sx * 0.78, 0.025, zc + 0.006], tint: [0.22, 0.22, 0.24], check: false });
      P.add('hull', slab(0.42, 0.2, 0.03), { pos: [sx * 0.42, 0.6, zc + 0.015], tint: [0.84, 0.84, 0.86], label: 'aftHatch' });
      P.add('ti', slab(0.12, 0.018, 0.02), { pos: [sx * 0.42, 0.6, zc + 0.04], tint: [0.8, 0.8, 0.8], label: 'aftHandle' });
      P.add('dark', slab(0.34, 0.15, 0.03), { pos: [sx * 0.38, -0.56, zc + 0.015], tint: [0.18, 0.18, 0.2], label: 'aftVent' });
      for (let k = 0; k < 4; k++) P.add('dark', slab(0.3, 0.012, 0.02), { pos: [sx * 0.38, -0.605 + k * 0.03, zc + 0.035], tint: [0.55, 0.55, 0.57], check: false });
      P.add('dark', new THREE.CylinderGeometry(0.06, 0.06, 0.12, 14).rotateX(Math.PI / 2), { pos: [sx * 0.95, 0.12, zc + 0.06], tint: [0.55, 0.55, 0.57], label: 'aftAct' });
      P.add('ti', new THREE.TorusGeometry(0.06, 0.012, 6, 16), { pos: [sx * 0.95, 0.12, zc + 0.12], tint: [0.7, 0.68, 0.64] });
      P.add('dark', slab(0.06, 0.08, 0.05), { pos: [sx * 0.5, -0.68, zc + 0.045], tint: [0.4, 0.4, 0.42], check: false }); }
    P.add('ti', polyTube([V(-0.98, -0.3, zc + 0.04), V(-0.72, -0.68, zc + 0.04), V(0.72, -0.68, zc + 0.04), V(0.98, -0.3, zc + 0.04)], 0.026, 8), { check: false, tint: [0.72, 0.7, 0.66] });
    P.add('dark', new THREE.CylinderGeometry(0.045, 0.05, 0.05, 16).rotateX(Math.PI / 2), { pos: [0, 0.6, zc + 0.025], tint: [0.3, 0.3, 0.32], label: 'aftLens' });
    G.add(new THREE.CircleGeometry(0.03, 16), { pos: [0, 0.6, zc + 0.051], col: [0.6, 0.25, 0.05], chan: 0 }); }
  // lights: accent formation strips on the lower flanks, beacons, tail strobe
  for (const [k0, k1, sx] of [[0, 7, 1], [5, 6, -1]]) { const p = facetPt(3.4, k0, k1, 0.07); G.add(slab(0.02, 0.035, 0.9), { pos: [p.x + sx * 0.012, p.y, p.z], col: ACC, chan: 0 }); }
  G.add(new THREE.SphereGeometry(0.05, 10, 8), { pos: [0, 1.25, 3.7], col: [1, 0.08, 0.03], chan: 6 });
  G.add(new THREE.SphereGeometry(0.05, 10, 8), { pos: [0, -1.04, 2.6], col: [1, 0.08, 0.03], chan: 6 });
  G.add(new THREE.SphereGeometry(0.045, 10, 8), { pos: [0, 0.84, 6.42], col: [1, 1, 1], chan: 7 });

  // ---------------------------------------------------------------- cockpit: coaming + instrument panel, screens, consoles, seat, sticks, the pilot
  const cockpit = new THREE.Group(); cockpit.name = 'cockpit'; body.add(cockpit);
  const C = new Parts('cockpit' + i);
  C.add('dark', closedLoft([rect(-4.45, 0.42, 0.74, 0.93), rect(-4.10, 0.47, 0.76, 1.07), rect(-3.88, 0.47, 0.78, 1.11), rect(-3.80, 0.46, 0.78, 1.10)]), { flat: true, tint: [0.55, 0.56, 0.58], label: 'coaming' });
  for (const sx of [-1, 1]) {
    C.add('dark', slab(0.26, 0.16, 1.25), { pos: [sx * 0.6, 0.88, -3.12], tint: [0.6, 0.6, 0.62], label: 'console' });
    for (let a = 0; a < 3; a++) for (let b = 0; b < 4; b++) G.add(slab(0.03, 0.008, 0.022), { pos: [sx * (0.53 + a * 0.06), 0.962, -3.55 + b * 0.1], col: (a + b + i) % 3 ? [0.9, 0.6, 0.15] : ACC, chan: 0 });
    C.add('dark', new THREE.CylinderGeometry(0.015, 0.018, 0.16, 8), { pos: [sx * 0.27, 0.86, -3.33], tint: [0.5, 0.5, 0.5] });
    C.add('dark', slab(0.045, 0.11, 0.05), { pos: [sx * 0.27, 0.96, -3.35], tint: [0.4, 0.4, 0.4], label: 'grip' });
  }
  C.add('dark', slab(0.52, 0.66, 0.09), { pos: [0, 1.05, -2.6], rot: [0.15, 0, 0], tint: [0.42, 0.43, 0.45], label: 'seatBack' });
  C.add('dark', slab(0.3, 0.22, 0.11), { pos: [0, 1.44, -2.72], rot: [0.15, 0, 0], tint: [0.42, 0.43, 0.45], label: 'headrest' });
  for (const sx of [-1, 1]) C.add('dark', slab(0.08, 0.42, 0.45), { pos: [sx * 0.3, 0.98, -2.78], tint: [0.42, 0.43, 0.45], label: 'bolster' });
  // the pilot (flight suit, harness, gloves on the sticks)
  C.add('suit', new THREE.CapsuleGeometry(0.16, 0.08, 6, 16).scale(1.3, 1, 0.8), { pos: [0, 0.96, -2.85], rot: [0.12, 0, 0], label: 'torso', uv: 6 });
  C.add('suit', limb(V(-0.18, 1.12, -2.87), V(0.18, 1.12, -2.87), 0.085), { label: 'shoulders', uv: 6 });
  for (const sx of [-1, 1]) { C.add('suit', limb(V(sx * 0.21, 1.09, -2.88), V(sx * 0.25, 0.93, -3.1), 0.058), { label: 'upperArm', uv: 6 }); C.add('suit', limb(V(sx * 0.25, 0.93, -3.1), V(sx * 0.27, 0.93, -3.32), 0.05), { label: 'foreArm', uv: 6 });
    C.add('dark', new THREE.CapsuleGeometry(0.036, 0.05, 4, 12).scale(1.15, 1, 1.4), { pos: [sx * 0.27, 0.975, -3.355], tint: [0.22, 0.21, 0.2], label: 'glove' });
    C.add('dark', limb(V(sx * 0.255, 1.015, -3.33), V(sx * 0.268, 1.035, -3.385), 0.015), { tint: [0.22, 0.21, 0.2], label: 'thumb' });
    C.add('dark', slab(0.05, 0.3, 0.02), { pos: [sx * 0.1, 1.0, -2.985], rot: [0.12, 0, 0], tint: [0.3, 0.31, 0.3], check: false }); }
  C.add('suit', limb(V(0, 1.12, -2.95), V(0, 1.24, -2.97), 0.052), { label: 'neck', uv: 6 });
  C.add('dark', new THREE.TorusGeometry(0.075, 0.022, 8, 24).rotateX(Math.PI / 2), { pos: [0, 1.15, -2.95], tint: [0.4, 0.4, 0.42] });
  C.add('ti', slab(0.08, 0.06, 0.025), { pos: [0, 0.96, -2.995], rot: [0.12, 0, 0] });
  const cp = C.build(M); cockpit.add(cp.group);
  // screens on the panel face, the moving kerf cursor, the HUD on the windscreen, the dash glow
  const sreg = ([x0, y0, w, h]) => [x0 / SW, 1 - (y0 + h) / SH, (x0 + w) / SW, 1 - y0 / SH];
  const scr = (cx, cy, w, h, region, z = -3.796) => quadGeo(V(cx - w / 2, cy - h / 2, z), V(cx + w / 2, cy - h / 2, z), V(cx + w / 2, cy + h / 2, z), V(cx - w / 2, cy + h / 2, z), sreg(region), 0, V(0, 0, 1));
  const screens = new THREE.Mesh(mergeGeometries([scr(0, 0.98, 0.3, 0.2, SCR.C), scr(-0.33, 0.97, 0.22, 0.18, SCR.L), scr(0.33, 0.97, 0.22, 0.18, SCR.R)]), M.screens); screens.name = 'screens'; cockpit.add(screens);
  const alarmScreens = new THREE.Mesh(mergeGeometries([scr(0, 0.98, 0.3, 0.2, SCR.C, -3.7942), scr(-0.33, 0.97, 0.22, 0.18, SCR.L, -3.7942), scr(0.33, 0.97, 0.22, 0.18, SCR.R, -3.7942)]), M.screensAlarm); alarmScreens.name = 'screensAlarm'; alarmScreens.renderOrder = 20; alarmScreens.visible = false; M.screensAlarm.polygonOffset = true; M.screensAlarm.polygonOffsetFactor = -2; M.screensAlarm.polygonOffsetUnits = -2; cockpit.add(alarmScreens);
  const cursor = new THREE.Mesh(new THREE.CircleGeometry(0.006, 12), M.cursor); cursor.position.set(0, 0.98, -3.792); cursor.renderOrder = 21; cockpit.add(cursor);
  const hudD = 1.72; const hud = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.56), M.hud); hud.position.copy(EYE).addScaledVector(POV_DIR, hudD); hud.rotation.x = -Math.atan(0.06); hud.updateMatrix(); M.hud.uniforms.uEye.value.copy(EYE).applyMatrix4(hud.matrix.clone().invert()); hud.renderOrder = 20; hud.name = 'hud'; cockpit.add(hud);
  const hudA = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.4), M.hudAlarm); hudA.position.copy(hud.position).add(V(0, 0.3, 0.002)); hudA.rotation.x = hud.rotation.x; hudA.updateMatrix(); M.hudAlarm.uniforms.uEye.value.copy(EYE).applyMatrix4(hudA.matrix.clone().invert()); hudA.renderOrder = 22; hudA.name = 'hudAlarm'; hudA.visible = false; cockpit.add(hudA);   /* GRAVITY WELL / PULL 4.2 G banner above the reticle */
  const dash = new THREE.PointLight(new THREE.Color(0.7, 0.9, 1.0), 0.2, 1.8, 2); dash.position.set(0, 0.93, -3.7); cockpit.add(dash);
  // the helmet (its own group: the head turns a little; the film may hide it in POV)
  const head = new THREE.Group(); head.name = 'helmet'; head.position.set(0, 1.2, -2.95); cockpit.add(head);
  const H = new Parts('helmet' + i); const hs = [1, 1.05, 1.12], hp = [0, 0.155, -0.04];
  H.add('helmet', new THREE.SphereGeometry(0.155, 32, 22), { pos: hp, scl: hs, label: 'shell' });
  /* accent stripe over the crown: two thin outward-only sphere lunes (a torus would show its inner faces to the POV eye inside the helmet) */
  for (const [ph0, th] of [[Math.PI / 2, 1.7], [1.5 * Math.PI, 0.98]]) H.add('helmet', new THREE.SphereGeometry(0.1575, 6, 16, ph0 - 0.09, 0.18, 0, th), { pos: hp, scl: hs, tint: ACC.map((c) => c * 1.15), check: false });
  H.add('visor', new THREE.SphereGeometry(0.163, 32, 14, 1.5 * Math.PI - 0.95, 1.9, 1.0, 0.92), { pos: hp, scl: hs, check: false });
  for (const sx of [-1, 1]) H.add('dark', new THREE.CylinderGeometry(0.05, 0.05, 0.03, 16).rotateZ(Math.PI / 2), { pos: [sx * 0.152, 0.14, -0.03], tint: [0.5, 0.5, 0.5] });
  H.add('dark', slab(0.06, 0.05, 0.05), { pos: [0, 0.03, -0.185], tint: [0.45, 0.45, 0.45] });
  H.add('dark', polyTube([V(0.02, 0.02, -0.18), V(0.06, -0.06, -0.16), V(0.09, -0.15, -0.09)], 0.016, 6), { check: false, tint: [0.3, 0.3, 0.3] });
  head.add(H.build(M).group);

  // ---------------------------------------------------------------- merge the exterior; soot at the nozzles, the emitter and the RCS; per-ship grime
  const dmg = [[[PX, PY, 7.3], 0.9, 0.5], [[-PX, PY, 7.3], 0.9, 0.5], [[0, EY, -8.8], 0.9, 0.35], [[0, 0.08, 6.7], 0.6, 0.4], [[0, -0.75, 6.6], 0.55, 0.3], [[0, 0.75, 6.4], 0.5, 0.2]];
  for (const p of rcsP) dmg.push([[p.x, p.y, p.z], 0.32, 0.45]);
  for (let k = 0; k < 5; k++) dmg.push([[(r() - 0.5) * 9, (r() - 0.5) * 1.6, -5 + r() * 11], 0.4 + r() * 0.6, 0.18 + r() * 0.22]);
  const scorch = [];   /* heat staining: brown-gold on the bells and aft pods, blued titanium round them, a warm scorch round the emitter and its housing, dark chimney above the vent */
  for (const sx of [-1, 1]) { scorch.push([[sx * PX, PY, 7.25], 0.6, 0.9, [0.7, 0.58, 0.46]], [[sx * PX, PY, 6.2], 0.9, 0.75, [0.62, 0.7, 0.92]], [[sx * PX, PY, 5.4], 0.8, 0.4, [0.8, 0.76, 0.7]]); }
  scorch.push([[0, EY, -8.6], 0.8, 0.95, [0.66, 0.58, 0.5]], [[0, EY, -7.9], 0.9, 0.7, [0.6, 0.66, 0.9]], [[0, 0.08, 6.7], 0.7, 0.5, [0.7, 0.66, 0.6]]);
  const ext = P.build(M, { darken: dmg, scorch }); body.add(ext.group);
  // v3 afterburner mesh (both nozzles, one draw call) and the running-light glows (one draw call)
  const abMesh = new THREE.Mesh(abGeometry([-PX, PX]), M.plumeAB); abMesh.name = 'afterburner'; abMesh.renderOrder = 15; abMesh.frustumCulled = false; abMesh.visible = false; body.add(abMesh);
  const HL = [];   /* { p, col, chan, size (half-width, m), cross } : chan 4 nav, 5 strobe, 6 beacon, 7 tail strobe, 10-14 chase along the spine, 15 intake rim */
  for (const sx of [-1, 1]) { HL.push({ p: V(sx * 5.52, -0.1, 3.06), col: sx < 0 ? [1, 0.12, 0.06] : [0.1, 1, 0.3], chan: 4, size: 0.34, cross: 0 }, { p: V(sx * strobeP.x, strobeP.y, strobeP.z), col: [1, 1, 1], chan: 5, size: 0.8, cross: 1 }); }
  HL.push({ p: V(0, 1.25, 3.7), col: [1, 0.1, 0.05], chan: 6, size: 0.4, cross: 0 }, { p: V(0, -1.04, 2.6), col: [1, 0.1, 0.05], chan: 6, size: 0.4, cross: 0 }, { p: V(0, 0.84, 6.42), col: [1, 1, 1], chan: 7, size: 0.8, cross: 1 });
  const CHASE = [0.9, 1.9, 3.1, 4.3, 5.3]; CHASE.forEach((z, k) => { HL.push({ p: V(0, 1.245, z), col: [1, 0.72, 0.28], chan: 10 + k, size: 0.2, cross: 0 }); G.add(new THREE.SphereGeometry(0.02, 8, 6), { pos: [0, 1.24, z], col: [1, 0.72, 0.28], chan: 10 + k }); });
  for (const sx of [-1, 1]) for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; HL.push({ p: V(sx * PX + Math.cos(a) * 0.43, PY + Math.sin(a) * 0.4, 0.3), col: [1, 0.62, 0.2], chan: 15, size: 0.12, cross: 0 }); G.add(new THREE.SphereGeometry(0.016, 8, 6), { pos: [sx * PX + Math.cos(a) * 0.43, PY + Math.sin(a) * 0.4, 0.3], col: [1, 0.62, 0.2], chan: 15 }); }
  const haloMesh = new THREE.Mesh(haloGeometry(HL), M.halo); haloMesh.name = 'lightGlows'; haloMesh.renderOrder = 16; haloMesh.frustumCulled = false; body.add(haloMesh);
  const glow = G.build(M.glow); body.add(glow);
  const skin = new THREE.Mesh(ext.meshes.hull.geometry, M.skin); skin.visible = false; skin.renderOrder = 12; skin.frustumCulled = false; skin.name = 'warpSkin'; body.add(skin);
  const flare = new THREE.Sprite(M.flare); flare.position.copy(MUZZLE).add(V(0, 0, -0.05)); flare.visible = false; flare.renderOrder = 14; flare.name = 'muzzleFlare'; body.add(flare);
  root.traverse((o) => { o.userData.noBatch = true; });

  // ---------------------------------------------------------------- per-frame state: a pure function of its inputs (no allocation)
  const K = M.glow.uniforms.uK.value; const ph = i * 0.37;
  const fr = (v) => v - Math.floor(v); const strobe = (t, p) => { const x = fr((t + p) / 1.4); return Math.exp(-(((x - 0.03) / 0.011) ** 2)) + Math.exp(-(((x - 0.13) / 0.011) ** 2)); };
  const c01 = (v) => Math.min(1, Math.max(0, v || 0));
  const [cx0, , cw] = SCR.C; const kerfX = (u) => ((cx0 + cw / 2 + u * 4.3 - cx0) / cw - 0.5) * 0.3, kerfY = (0.5 - (140 - 10.2 * 4.3) / 256) * 0.2 + 0.98;
  const accC = new THREE.Color(S.accent), RED = new THREE.Color(1.0, 0.1, 0.06); const Hh = M.halo.uniforms.uH.value; const AU = M.plumeAB.uniforms;
  const engGlow = { pos: V(0, PY, 8.6), intensity: 0, color: new THREE.Color(1, 0.62, 0.34) };   /* what the lead's engine PointLight reads (local frame) */
  root.userData.setState = ({ t = 0, firing = 0, warp = 0, leaving = 0, boost = 0, alarm = 0, alarmPhase = 0 } = {}) => {
    const f = c01(firing), w = c01(warp), l = c01(leaving), b = c01(boost) * (1 - w); const flick = 1 + 0.07 * Math.sin(t * 61.0 + i) * Math.sin(t * 13.7 + 0.4);
    K[0] = 1.8; K[1] = 0.45 + 7 * f * flick; K[2] = 0.35 + 5 * f; K[3] = 1.15 + 2.5 * l + 2 * w + 6 * b; K[4] = 2.6; K[5] = 45 * strobe(t, ph);
    K[6] = 0.25 + 6 * Math.pow(0.5 + 0.5 * Math.sin(TAU * 0.85 * t + i), 8); K[7] = 45 * strobe(t, ph + 0.7);
    K[8] = 0.2 * (1 - b) + 6 * b * (0.94 + 0.06 * flick);   /* v3c: the throat glows dim warm at idle */ K[9] = 2.4 * b * flick;                                          /* afterburner: bell inner wall, rim and outer band */
    for (let k = 0; k < 5; k++) K[10 + k] = 0.2 + 5 * Math.exp(-6 * fr(t * 0.9 - k * 0.11)); K[15] = 1.6;     /* chase lights along the spine (a pulse running aft), intake rim lights */
    Hh[4] = 0.5; Hh[5] = 1.15 * strobe(t, ph); Hh[6] = 0.12 + 0.88 * Math.pow(0.5 + 0.5 * Math.sin(TAU * 0.85 * t + i), 8); Hh[7] = 1.15 * strobe(t, ph + 0.7); Hh[15] = 0.3;
    for (let k = 0; k < 5; k++) Hh[10 + k] = 0.05 + 0.95 * Math.exp(-6 * fr(t * 0.9 - k * 0.11));
    M.fins.emissiveIntensity = 0.05 * f * (0.9 + 0.1 * flick);
    flare.visible = f > 0.01; flare.scale.setScalar((0.35 + 0.45 * f) * flick);
    body.scale.set(1, 1, 1 + 5 * w); skin.visible = w > 0.002; M.skin.uniforms.uW.value = w;
    M.plume.uniforms.uK.value = (0.75 + 1.4 * l) * (1 - 0.85 * w) * (1 - 0.8 * b) * flick; M.plume.uniforms.uT.value = t;
    for (const p of plumes) p.scale.set(1 + 0.2 * l, 1 + 0.2 * l, 0.8 + 1.2 * l);
    // afterburner: length 3 m at boost 0.2 up to 20 m at 1, pulsing a few percent; width follows; the shock diamonds are in the shader
    abMesh.visible = b > 0.01;
    if (abMesh.visible) { const lp = 1 + 0.045 * Math.sin(t * 23.0 + i) + 0.03 * Math.sin(t * 57.0 + 1.3) + 0.02 * Math.sin(t * 9.1 + i * 2);
      AU.uLen.value = (1 + 19 * Math.pow(b, 1.35)) * lp; AU.uWid.value = 0.62 + 0.38 * b; AU.uT.value = t; AU.uBoost.value = b; AU.uK.value = (0.22 + 0.62 * Math.pow(b, 0.6)) * Math.min(1, b / 0.08) * (0.94 + 0.06 * flick); }
    engGlow.intensity = b; engGlow.color.setRGB(1.0 - 0.25 * b, 0.55 + 0.25 * b, 0.32 + 0.68 * b);
    // alarm: the screens and HUD go red and flash on the beat (bright for the first quarter of the beat, dim after), the cabin light washes red
    const al = c01(alarm), ap = fr(alarmPhase || 0), fl = ap < 0.25 ? 1 - 0.3 * ap / 0.25 : 0.2;
    alarmScreens.visible = al > 0.01; M.screensAlarm.opacity = al; M.screensAlarm.color.setScalar(1.55 * fl + 0.1);
    const fn = (fl - 0.2) / 0.8;   /* 1 on the beat, 0 between beats */
    hudA.visible = al > 0.01; M.hudAlarm.uniforms.uK.value = al * (0.16 + 1.2 * fn); M.hudAlarm.uniforms.uB.value = al * (0.4 + 0.6 * fn);
    M.hud.uniforms.uCol.value.copy(accC).lerp(RED, al);
    M.screens.color.setScalar(1.3 * (0.97 + 0.03 * Math.sin(t * 47 + i * 2) * Math.sin(t * 3.1)));
    M.hud.uniforms.uK.value = (1.3 + 0.9 * f) * (0.96 + 0.04 * Math.sin(t * 29 + i)) * (1 - al + al * (0.3 + 1.1 * fl));
    cursor.visible = al < 0.5;
    dash.color.setRGB(0.7 + 0.3 * al, 0.9 - 0.8 * al, 1.0 - 0.95 * al); dash.intensity = 0.2 * (1 - al) + al * (0.25 + 3.6 * fn * fn + 0.5 * fn); dash.distance = 1.8 + 1.6 * al; dash.position.set(0, 0.93 + 0.37 * al, -3.7 + 0.2 * al);
    const u = -37 + fr((t + i * 3.3) / 16) * 49; cursor.position.x = kerfX(u); cursor.position.y = kerfY;
    head.rotation.set(0.035 * Math.sin(t * 0.41 + i), 0.08 * Math.sin(t * 0.27 + i * 1.7), 0.02 * Math.sin(t * 0.33 + i));
  };
  root.userData.setState({ t: 0 });
  Object.assign(root.userData, { engineGlow: () => engGlow, afterburner: abMesh, cabinLight: dash, muzzle: MUZZLE.clone(), eye: EYE.clone(), povDir: POV_DIR.clone(), helmet: head, canopy: ext.meshes.glass, cockpit, muzzleMesh: flare, body, accent: S.accent,
    stats: { exteriorDraws: ext.group.children.length + 1 + plumes.length + 2, cockpitDraws: cp.group.children.length + 3 + 2 + head.children[0].children.length } });
  return root;
}

// ---------------------------------------------------------------- reflections: bake with stage.envFromScene('space', spaceEnvScene(), { pos: [0, 0, 0], far: 400 })
export function spaceEnvScene() {
  const s = new THREE.Scene(); const C = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
  const panel = (w, h, dir, dist, col, map = null) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, map, transparent: !!map, blending: map ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: !map }));
    m.position.copy(dir).normalize().multiplyScalar(dist); m.lookAt(0, 0, 0); s.add(m); return m; };
  panel(14, 14, SUN_DIR, 120, C(5, 4.3, 3.5));                        /* the sun as a warm softbox */
  panel(120, 120, SUN_DIR, 150, C(0.14, 0.12, 0.1), glowTex());       /* its halo */
  panel(200, 80, V(-0.7, 0.25, -0.6), 160, C(0.06, 0.08, 0.13));     /* cool dim fills */
  panel(240, 90, V(0.1, 0.9, -0.3), 170, C(0.07, 0.085, 0.12));
  panel(260, 260, V(0.0, -1, 0.1), 180, C(0.03, 0.033, 0.04));
  panel(120, 18, V(-0.3, 0.05, 1), 150, C(0.12, 0.16, 0.26));         /* a thin cool rim strip behind */
  return s;
}
