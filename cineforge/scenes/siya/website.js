// SIYAYA DIGITAL — siyaya-digital.com rebuilt in code (mobile layout, 430 css px wide) as canvas textures, plus the
// Alpenglow game's opening view. Everything is deterministic (no Math.random): every tile redraws the same page, so tiles
// agree exactly where they overlap.
//
//   buildWebsite() -> { tiles, tileH, overlap, cssW, scale, cssH, anchors }
//     tile i holds page rows [i*tileH - overlap, (i+1)*tileH + overlap) (css px), drawn at `scale` px per css px, so the
//     texture is cssW*scale = 1075 px wide and (tileH + 2*overlap)*scale tall (< 8192). Row y of the page sits at
//     texture row (y - (i*tileH - overlap)) * scale from the top of tile i.
//   buildGameView() -> CanvasTexture 1080 x 1920 (9:16): the Alpenglow game as it starts, no plane.
import * as THREE from 'three';
import { APPS, PLATFORMS, drawIcon, drawRingLogo, FONT } from './iconart.js';

const CSS_W = 430, SCALE = 2.5, OVERLAP = 8;
const INK = '#1d1d1f', GREY = '#6e6e73', LGREY = '#86868b', BLUE = '#0071e3', SEC = '#f5f5f7', HAIR = '#d2d2d7';

// ---------------------------------------------------------------- tiny drawing kit
const rr = (g, x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
const fillRR = (g, x, y, w, h, r, c) => { rr(g, x, y, w, h, r); g.fillStyle = c; g.fill(); };
const font = (w, s) => `${w} ${s}px ${FONT}`;
// text with its cap-height centred on yMid
function T(g, s, x, yMid, { size = 16, w = 400, c = INK, a = 'left', ls = 0 } = {}) {
  g.font = font(w, size); g.fillStyle = c; g.textAlign = a; g.textBaseline = 'alphabetic'; if ('letterSpacing' in g) g.letterSpacing = `${ls}px`;
  g.fillText(s, x, yMid + size * 0.364); if ('letterSpacing' in g) g.letterSpacing = '0px';
}
function measure(g, s, size, w, ls = 0) { g.font = font(w, size); if ('letterSpacing' in g) g.letterSpacing = `${ls}px`; const m = g.measureText(s).width; if ('letterSpacing' in g) g.letterSpacing = '0px'; return m; }
function wrap(g, s, maxW, size, w, ls = 0) {
  const words = s.split(' '); const lines = []; let cur = '';
  for (const wd of words) { const t = cur ? cur + ' ' + wd : wd; if (cur && measure(g, t, size, w, ls) > maxW) { lines.push(cur); cur = wd; } else cur = t; }
  if (cur) lines.push(cur); return lines;
}
function wrapBalanced(g, s, maxW, size, w, ls = 0) { const n = wrap(g, s, maxW, size, w, ls).length; let lo = maxW * 0.4, hi = maxW; for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (wrap(g, s, mid, size, w, ls).length === n) hi = mid; else lo = mid; } return wrap(g, s, hi, size, w, ls); }
// draw lines top-aligned in line boxes of height lh, return the block height
function lines(g, ls_, x, top, lh, o) { ls_.forEach((l, i) => T(g, l, x, top + i * lh + lh / 2, o)); return ls_.length * lh; }
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
let seedState = 1; const seed = (s) => { seedState = s >>> 0 || 1; }; const rnd = () => { seedState = (seedState * 1664525 + 1013904223) >>> 0; return seedState / 4294967296; };
const lg = (g, x0, y0, x1, y1, stops) => { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([s, c]) => gr.addColorStop(s, c)); return gr; };
const rg = (g, x, y, r, stops) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([s, c]) => gr.addColorStop(s, c)); return gr; };

// ---------------------------------------------------------------- the Alpenglow painting (card and game view)
// o: hor (horizon, fraction of h), sunX (fraction of w), pines (scale), peak (mountain height as a fraction of the sky), stars
function alpine(g, x, y, w, h, o = {}) {
  const hor = o.hor ?? 0.7, hy = y + h * hor, sunX = x + w * (o.sunX ?? 0.5), peak = o.peak ?? 0.3, sky = hy - y;
  g.save(); rr(g, x, y, w, h, o.r || 0); g.clip();
  g.fillStyle = lg(g, 0, y, 0, hy, [[0, '#091129'], [0.26, '#16225a'], [0.48, '#4d3f8e'], [0.64, '#a4507f'], [0.78, '#f2784c'], [0.9, '#ffab4c'], [1, '#ffd68a']]); g.fillRect(x, y, w, sky + 1);
  seed(7); for (let i = 0; i < (o.stars ?? 26); i++) { const sx = x + rnd() * w, sy = y + rnd() * sky * 0.4, a = 0.25 + rnd() * 0.5; g.fillStyle = `rgba(255,255,255,${a})`; g.beginPath(); g.arc(sx, sy, 0.5 + rnd() * 0.9 * (o.starK ?? 1), 0, 7); g.fill(); }
  g.fillStyle = rg(g, sunX, hy, w * 0.95, [[0, 'rgba(255,214,130,0.95)'], [0.25, 'rgba(255,170,80,0.55)'], [0.6, 'rgba(255,110,90,0.16)'], [1, 'rgba(255,100,80,0)']]); g.fillRect(x, y, w, sky + 1);
  // thin streaky clouds catching the glow
  if (o.clouds) { seed(11); for (let i = 0; i < 7; i++) { const cx = x + w * (0.1 + rnd() * 0.8), cy = y + sky * (0.45 + rnd() * 0.4), cw = w * (0.18 + rnd() * 0.3); g.fillStyle = rg(g, cx, cy, cw, [[0, 'rgba(255,170,120,0.28)'], [1, 'rgba(255,170,120,0)']]); g.save(); g.translate(cx, cy); g.scale(1, 0.07); g.translate(-cx, -cy); g.fillRect(cx - cw, cy - cw, cw * 2, cw * 2); g.restore(); } }
  // three layers of blue-violet mountains (cones with a little noise), lit gold toward the horizon
  const layers = [
    { cones: [[0.06, 0.55, 1.3], [0.22, 0.8, 1.7], [0.42, 0.6, 1.4], [0.64, 0.95, 1.9], [0.86, 0.7, 1.5], [1.02, 0.5, 1.4]], top: '#8a6aa8', bot: '#e29a8a', k: 1.0 },
    { cones: [[-0.02, 0.8, 1.6], [0.16, 0.5, 1.3], [0.36, 0.75, 1.8], [0.55, 0.45, 1.3], [0.78, 0.7, 1.7], [0.98, 0.9, 1.9]], top: '#4a3f86', bot: '#b0608a', k: 0.8 },
    { cones: [[0.0, 0.5, 1.5], [0.2, 0.3, 1.2], [0.5, 0.35, 1.2], [0.72, 0.4, 1.3], [0.92, 0.6, 1.6]], top: '#262a66', bot: '#5a3f7a', k: 0.55 },
  ];
  const ridge = (L, u) => { let m = 0; for (const [c, hh, s] of L.cones) m = Math.max(m, hh - Math.abs(u - c) * s * 2.2); return Math.max(0, m); };
  const drawLayer = (L, i) => { seed(31 + i * 17); const jit = []; for (let k = 0; k <= 48; k++) jit.push((rnd() - 0.5) * 0.05); g.beginPath(); g.moveTo(x, hy + 2);
    for (let k = 0; k <= 48; k++) { const u = k / 48; g.lineTo(x + u * w, hy - sky * peak * L.k * (ridge(L, u) + jit[k]) * 1.0); } g.lineTo(x + w, hy + 2); g.closePath(); };
  layers.forEach((L, i) => { drawLayer(L, i); g.fillStyle = lg(g, 0, hy - sky * peak * L.k * 1.2, 0, hy, [[0, L.top], [1, L.bot]]); g.fill(); });
  // lake: the sky's gold mirrored, mountains reflected in it
  g.fillStyle = lg(g, 0, hy, 0, y + h, [[0, '#ffbe70'], [0.12, '#d9788a'], [0.4, '#5a4a8e'], [0.8, '#1a2760'], [1, '#0b1330']]); g.fillRect(x, hy, w, y + h - hy + 1);
  g.save(); g.beginPath(); g.rect(x, hy, w, y + h - hy); g.clip(); g.translate(0, 2 * hy); g.scale(1, -1); g.globalAlpha = 0.5; layers.forEach((L, i) => { drawLayer(L, i); g.fillStyle = lg(g, 0, hy - sky * peak * L.k * 1.2, 0, hy, [[0, L.top], [1, L.bot]]); g.fill(); }); g.restore();
  g.fillStyle = lg(g, 0, hy, 0, y + h, [[0, 'rgba(255,190,110,0.38)'], [0.35, 'rgba(255,150,110,0.1)'], [1, 'rgba(10,15,40,0.55)']]); g.fillRect(x, hy, w, y + h - hy);
  g.fillStyle = rg(g, sunX, hy, w * 0.5, [[0, 'rgba(255,214,140,0.65)'], [1, 'rgba(255,170,90,0)']]); g.save(); g.beginPath(); g.rect(x, hy, w, y + h - hy); g.clip(); g.translate(sunX, hy); g.scale(0.6, 1.0); g.translate(-sunX, -hy); g.fillRect(x - w, hy, w * 3, h); g.restore();
  g.fillStyle = lg(g, 0, hy - h * 0.03, 0, hy + h * 0.02, [[0, 'rgba(255,190,120,0)'], [0.55, 'rgba(255,190,120,0.3)'], [1, 'rgba(255,190,120,0)']]); g.fillRect(x, hy - h * 0.03, w, h * 0.05);
  // ripples and sun glints (short horizontal streaks, denser and brighter under the sun)
  seed(5); const lakeH = y + h - hy; for (let i = 0; i < (o.glints ?? 70); i++) { const t = rnd(); const ly = hy + 2 + Math.pow(t, 1.4) * (lakeH - 4); const spread = w * (0.1 + 0.3 * t); const lx = sunX + (rnd() + rnd() + rnd() - 1.5) * spread; const lw = w * (0.012 + 0.07 * rnd()) * (0.5 + t); const a = (0.55 - 0.3 * t) * (0.5 + 0.5 * rnd());
    g.fillStyle = `rgba(255,${200 + (rnd() * 40) | 0},${130 + (rnd() * 40) | 0},${a})`; g.fillRect(lx - lw / 2, ly, lw, Math.max(0.8, h * 0.0022 * (1 + t))); }
  // dark pines at the corners
  const pine = (cx, base, ph, pw) => { g.fillStyle = '#0a0f21'; for (let k = 0; k < 4; k++) { const tw = pw * (1 - k * 0.2), ty = base - ph * (0.18 + k * 0.22); g.beginPath(); g.moveTo(cx - tw / 2, ty + ph * 0.3); g.lineTo(cx, ty - ph * 0.28); g.lineTo(cx + tw / 2, ty + ph * 0.3); g.closePath(); g.fill(); } g.fillRect(cx - pw * 0.04, base - ph * 0.12, pw * 0.08, ph * 0.14); };
  const ps = o.pines ?? 1; if (ps > 0) { const b = y + h + 6 * ps; pine(x + w * 0.07, b, 108 * ps, 44 * ps); pine(x + w * 0.15, b + 8 * ps, 84 * ps, 34 * ps); pine(x + w * 0.025, b + 4 * ps, 78 * ps, 32 * ps); pine(x + w * 0.93, b, 118 * ps, 48 * ps); pine(x + w * 0.85, b + 10 * ps, 76 * ps, 30 * ps); pine(x + w * 0.975, b + 6 * ps, 86 * ps, 34 * ps); }
  g.restore();
}

// ---------------------------------------------------------------- phone mockups for the app cards
function appScreen(g, id, x, y, w, h) {
  const a = APPS.find((p) => p.id === id); g.save(); rr(g, x, y, w, h, 14); g.clip(); seed(id.length * 13 + 3);
  const dark = (c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  if (id === 'steelx') { dark('#0f2230'); fillRR(g, x + 8, y + 26, w - 16, 70, 10, '#2c4a5e'); // photo of tube ends
    for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) { const cx = x + 17 + c * 11.5 + (r % 2) * 5.5, cy = y + 36 + r * 14; if (cx > x + w - 14) continue; g.fillStyle = '#9db4c4'; g.beginPath(); g.arc(cx, cy, 5, 0, 7); g.fill(); g.fillStyle = '#0f2230'; g.beginPath(); g.arc(cx, cy, 2.6, 0, 7); g.fill(); g.fillStyle = '#7fd1ff'; g.beginPath(); g.arc(cx, cy, 0.9, 0, 7); g.fill(); }
    T(g, '128', x + w / 2, y + 120, { size: 30, w: 700, c: '#fff', a: 'center', ls: -1 }); T(g, 'tubes counted', x + w / 2, y + 140, { size: 9, c: '#8fb0c4', a: 'center' }); fillRR(g, x + 10, y + 154, w - 20, 22, 11, '#7fd1ff'); T(g, 'Save count', x + w / 2, y + 165, { size: 9, w: 600, c: '#0f2230', a: 'center' }); }
  else if (id === 'clockx') { dark('#0a1230'); g.strokeStyle = '#1e2d66'; g.lineWidth = 9; g.beginPath(); g.arc(x + w / 2, y + 74, 38, 0, 7); g.stroke(); g.strokeStyle = '#6f8bff'; g.lineCap = 'round'; g.beginPath(); g.arc(x + w / 2, y + 74, 38, -1.57, 2.7); g.stroke();
    T(g, '07:42', x + w / 2, y + 74, { size: 20, w: 700, c: '#fff', a: 'center', ls: -0.5 }); T(g, 'Today', x + w / 2, y + 100, { size: 8, c: '#8a98d4', a: 'center' });
    for (let i = 0; i < 3; i++) { fillRR(g, x + 8, y + 124 + i * 24, w - 16, 20, 8, '#16224f'); fillRR(g, x + 13, y + 130 + i * 24, 8, 8, 4, ['#6f8bff', '#38d1b0', '#ffb84d'][i]); fillRR(g, x + 28, y + 132 + i * 24, 32 + i * 10, 4, 2, '#3a4b8f'); } }
  else if (id === 'ediscere') { dark('#e6f3fc'); fillRR(g, x + 8, y + 28, w - 16, 84, 14, '#fff'); T(g, 'Guten Tag', x + w / 2, y + 62, { size: 16, w: 700, c: '#0b4f86', a: 'center', ls: -0.4 }); T(g, 'Good day', x + w / 2, y + 84, { size: 10, c: '#6a9cc2', a: 'center' });
    fillRR(g, x + 8, y + 18, w - 16, 5, 2.5, '#bcdcf2'); fillRR(g, x + 8, y + 18, (w - 16) * 0.6, 5, 2.5, '#1e88e5');
    ['Hello', 'Good day', 'Thanks'].forEach((s, i) => { fillRR(g, x + 8, y + 122 + i * 22, w - 16, 18, 9, i === 1 ? '#1e88e5' : '#fff'); T(g, s, x + w / 2, y + 131 + i * 22, { size: 9, w: 600, c: i === 1 ? '#fff' : '#1e5a8c', a: 'center' }); }); }
  else if (id === 'periwise') { dark('#f7f1e4'); T(g, 'This week', x + 10, y + 30, { size: 11, w: 700, c: '#4d5a36' }); fillRR(g, x + 8, y + 42, w - 16, 70, 12, '#fff');
    g.strokeStyle = '#8a9a6b'; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath(); [0.6, 0.45, 0.7, 0.3, 0.5, 0.2, 0.35].forEach((v, i) => { const px = x + 16 + i * ((w - 32) / 6), py = y + 50 + v * 54; i ? g.lineTo(px, py) : g.moveTo(px, py); }); g.stroke();
    ['#c9d4a8', '#e6b98a', '#a8c2a0', '#8a9a6b'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(x + 20 + i * 22, y + 132, 8, 0, 7); g.fill(); }); fillRR(g, x + 8, y + 150, w - 16, 26, 10, '#e6ecd2'); T(g, 'Log today', x + w / 2, y + 163, { size: 9, w: 600, c: '#4d5a36', a: 'center' }); }
  else if (id === 'roadsafari') { dark('#f1f4ff'); T(g, '12 / 48', x + w / 2, y + 32, { size: 17, w: 700, c: '#2f5ff0', a: 'center', ls: -0.4 }); const codes = ['D', 'F', 'NL', 'A', 'CH', 'I'];
    codes.forEach((s, i) => { const px = x + 8 + (i % 2) * ((w - 24) / 2 + 8), py = y + 48 + Math.floor(i / 2) * 34, pw = (w - 24) / 2; fillRR(g, px, py, pw, 26, 6, '#fff'); g.strokeStyle = i < 3 ? '#2f5ff0' : '#cdd6f5'; g.lineWidth = 1.4; rr(g, px, py, pw, 26, 6); g.stroke(); fillRR(g, px, py, 9, 26, 4, '#2f5ff0'); T(g, s + (i < 3 ? ' AB 12' : ' ???'), px + 13, py + 13, { size: 7, w: 700, c: i < 3 ? '#1d1d1f' : '#aab6e6' }); });
    fillRR(g, x + 8, y + 156, w - 16, 20, 10, '#3aa655'); T(g, 'Tap to collect', x + w / 2, y + 166, { size: 9, w: 600, c: '#fff', a: 'center' }); }
  else if (id === 'thenagain') { dark('#f7f1e4'); const px = x + 8, py = y + 24, pw = w - 16, ph = 118; g.save(); rr(g, px, py, pw, ph, 10); g.clip();
    g.fillStyle = lg(g, 0, py, 0, py + ph, [[0, '#b8a27a'], [1, '#6e5a3c']]); g.fillRect(px, py, pw / 2, ph); g.fillStyle = lg(g, 0, py, 0, py + ph, [[0, '#7ec8ff'], [0.6, '#cfe8c8'], [1, '#4f9a5a']]); g.fillRect(px + pw / 2, py, pw / 2, ph);
    g.fillStyle = 'rgba(40,30,20,0.55)'; g.fillRect(px + 14, py + 48, 22, 70); g.fillStyle = 'rgba(30,70,40,0.6)'; g.fillRect(px + pw / 2 + 14, py + 48, 22, 70); g.restore();
    g.fillStyle = '#fff'; g.fillRect(x + w / 2 - 1, py, 2, ph); g.beginPath(); g.arc(x + w / 2, py + ph / 2, 8, 0, 7); g.fill(); g.fillStyle = '#e0a526'; g.beginPath(); g.arc(x + w / 2, py + ph / 2, 4, 0, 7); g.fill();
    T(g, '1987', x + 14, py + ph + 14, { size: 9, w: 700, c: '#8a7452' }); T(g, 'Today', x + w - 14, py + ph + 14, { size: 9, w: 700, c: '#e0a526', a: 'right' }); fillRR(g, x + 8, y + 164, w - 16, 18, 9, '#e0a526'); }
  else if (id === 'snowglobe') { dark('#141b36'); const cx = x + w / 2, cy = y + 76; g.fillStyle = rg(g, cx, cy, 44, [[0, '#3f63b8'], [1, '#1d2f66']]); g.beginPath(); g.arc(cx, cy, 40, 0, 7); g.fill(); g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 1.5; g.stroke();
    for (let i = 0; i < 26; i++) { const ang = rnd() * 6.28, rd = Math.sqrt(rnd()) * 36; g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(cx + Math.cos(ang) * rd, cy + Math.sin(ang) * rd, 0.8 + rnd() * 1.2, 0, 7); g.fill(); }
    g.fillStyle = '#f4efe6'; g.beginPath(); g.moveTo(cx - 12, cy + 30); g.lineTo(cx - 12, cy + 16); g.lineTo(cx, cy + 6); g.lineTo(cx + 12, cy + 16); g.lineTo(cx + 12, cy + 30); g.closePath(); g.fill(); g.fillStyle = '#e0a526'; g.fillRect(cx - 3, cy + 20, 6, 10); fillRR(g, cx - 30, y + 112, 60, 8, 4, '#0d1430');
    T(g, '−2°', x + w / 2, y + 140, { size: 22, w: 700, c: '#fff', a: 'center', ls: -0.6 }); T(g, 'Light snow', x + w / 2, y + 160, { size: 9, c: '#8fa6dc', a: 'center' }); }
  else { dark(a.color); }
  g.restore();
}
function phone(g, id, cx, top, w, h) {
  const x = cx - w / 2; g.save(); g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 18; g.shadowOffsetY = 8; fillRR(g, x, top, w, h, 24, '#0c0c0e'); g.restore();
  g.strokeStyle = '#3a3a3e'; g.lineWidth = 1.2; rr(g, x + 0.6, top + 0.6, w - 1.2, h - 1.2, 23.5); g.stroke();
  appScreen(g, id, x + 5, top + 5, w - 10, h - 10); fillRR(g, cx - 14, top + 9, 28, 8, 4, '#000');
}

// ---------------------------------------------------------------- platform thumbnails (rounded rect with tiny UI)
function thumb(g, id, x, y, w, h, col) {
  g.save(); rr(g, x, y, w, h, 14); g.clip(); seed(id.length * 7 + 1);
  if (id === 'immobilienbutler') { g.fillStyle = '#f1f1fb'; g.fillRect(x, y, w, h); g.fillStyle = col; g.fillRect(x, y, 56, h); for (let i = 0; i < 5; i++) fillRR(g, x + 10, y + 14 + i * 16, 36, 7, 3.5, i === 0 ? '#fff' : 'rgba(255,255,255,0.4)');
    for (let i = 0; i < 4; i++) { const ry = y + 14 + i * 22; fillRR(g, x + 68, ry, w - 80, 17, 6, '#fff'); fillRR(g, x + 76, ry + 5, 7, 7, 3.5, col); fillRR(g, x + 90, ry + 6, 70 + i * 12, 5, 2.5, '#c9c9ea'); fillRR(g, x + w - 76, ry + 4, 56, 9, 4.5, i % 2 ? '#d7f2e3' : '#e5e5fb'); } }
  else if (id === 'certx') { g.fillStyle = '#eef8f6'; g.fillRect(x, y, w, h); fillRR(g, x + 12, y + 12, w * 0.4, h - 24, 8, '#fff'); g.strokeStyle = '#7fb7ae'; g.lineWidth = 1.4; g.beginPath(); g.arc(x + 12 + w * 0.2, y + h / 2, 22, 0, 7); g.stroke(); g.beginPath(); g.moveTo(x + 24, y + h / 2); g.lineTo(x + w * 0.4, y + h / 2); g.moveTo(x + 12 + w * 0.2, y + 22); g.lineTo(x + 12 + w * 0.2, y + h - 22); g.stroke();
    fillRR(g, x + w * 0.4 + 36, y + 12, w * 0.6 - 48, h - 24, 8, '#fff'); for (let i = 0; i < 4; i++) { const ry = y + 22 + i * 17; fillRR(g, x + w * 0.4 + 48, ry, 52, 5, 2.5, '#c7e3de'); fillRR(g, x + w - 46, ry - 2, 14, 9, 4.5, col); } g.fillStyle = col; g.beginPath(); g.moveTo(x + w * 0.4 + 6, y + h / 2); g.lineTo(x + w * 0.4 + 24, y + h / 2 - 7); g.lineTo(x + w * 0.4 + 24, y + h / 2 + 7); g.fill(); }
  else if (id === 'steelxweb') { g.fillStyle = '#eaf2fa'; g.fillRect(x, y, w, h); for (let r = 0; r < 5; r++) for (let c = 0; c < 13; c++) { const cx = x + 22 + c * 15 + (r % 2) * 7.5, cy = y + 16 + r * 14; if (cx > x + w * 0.62) continue; g.fillStyle = '#9fb4c8'; g.beginPath(); g.arc(cx, cy, 6.2, 0, 7); g.fill(); g.fillStyle = '#eaf2fa'; g.beginPath(); g.arc(cx, cy, 3.3, 0, 7); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(cx, cy, 1.2, 0, 7); g.fill(); }
    T(g, '128', x + w - 62, y + h / 2 - 6, { size: 30, w: 700, c: col, a: 'center', ls: -1 }); T(g, 'counted', x + w - 62, y + h / 2 + 18, { size: 10, c: '#6a8bab', a: 'center' }); }
  else { g.fillStyle = '#1d1d1f'; g.fillRect(x, y, w, h); const tiles = [[12, 12, 110, 40, '#2a2a2e'], [128, 12, 110, 40, '#5b5bd6'], [244, 12, 104, 40, '#2a2a2e'], [12, 58, 150, h - 70, '#2a2a2e'], [168, 58, 180, h - 70, '#2a2a2e']];
    tiles.forEach(([tx, ty, tw, th, c]) => fillRR(g, x + tx, y + ty, tw, th, 8, c)); for (let i = 0; i < 6; i++) fillRR(g, x + 22 + i * 14, y + h - 18 - (8 + ((i * 7) % 5) * 5), 8, 8 + ((i * 7) % 5) * 5, 2, '#8e8e93'); for (let i = 0; i < 3; i++) fillRR(g, x + 178, y + 70 + i * 11, 100 + (i * 23) % 60, 5, 2.5, '#48484c'); fillRR(g, x + 20, y + 22, 40, 6, 3, '#8e8e93'); fillRR(g, x + 136, y + 22, 50, 6, 3, '#fff'); }
  g.restore();
}

// ---------------------------------------------------------------- the page, section by section
function drawPage(g) {
  const A = { header: { y: 0, h: 64 }, dock: { icons: [] }, cards: [], platforms: { rows: [] } };
  let y = 0;
  // 1. header
  g.fillStyle = '#fff'; g.fillRect(0, 0, CSS_W, 4000);
  drawRingLogo(g, 36, 32, 9); T(g, 'Siyaya Digital', 54, 32, { size: 17, w: 600, ls: -0.3 });
  g.strokeStyle = INK; g.lineWidth = 1.8; g.lineCap = 'round'; g.beginPath(); g.moveTo(CSS_W - 46, 27); g.lineTo(CSS_W - 24, 27); g.moveTo(CSS_W - 46, 37); g.lineTo(CSS_W - 24, 37); g.stroke();
  g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, 63, CSS_W, 1); y = 64;
  // 2. hero
  const heroY = y; y += 58;
  const h1 = wrapBalanced(g, 'Software for companies.', 382, 46, 700, -1.6), h2 = wrapBalanced(g, 'And for the fun of it.', 382, 46, 700, -1.6);
  y += lines(g, h1, CSS_W / 2, y, 50, { size: 46, w: 700, c: INK, a: 'center', ls: -1.6 }); y += lines(g, h2, CSS_W / 2, y, 50, { size: 46, w: 700, c: LGREY, a: 'center', ls: -1.6 }); y += 22;
  y += lines(g, wrap(g, 'Custom systems and AI automation for businesses — and apps of our own, on the App Store.', 340, 18, 400), CSS_W / 2, y, 27, { size: 18, c: GREY, a: 'center', ls: -0.1 }) + 30;
  const bw = measure(g, 'Start a project', 17, 600, -0.2) + 52; fillRR(g, (CSS_W - bw) / 2, y, bw, 48, 24, '#000'); T(g, 'Start a project', CSS_W / 2, y + 24, { size: 17, w: 600, c: '#fff', a: 'center', ls: -0.2 }); y += 48 + 24;
  T(g, 'Explore our apps ›', CSS_W / 2, y + 12, { size: 17, w: 500, c: BLUE, a: 'center', ls: -0.2 }); y += 24 + 58; A.hero = { y: heroY, h: y - heroY };
  // 3. the dark demo panel
  const demoY = y; g.fillStyle = SEC; g.fillRect(0, y, CSS_W, 4000); y += 12;
  const px = 16, pw = CSS_W - 32, p0 = y; const panelH = 568; fillRR(g, px, p0, pw, panelH, 24, '#1c1c1e'); let py = p0 + 24;
  T(g, 'Inbound documents', px + 22, py + 13, { size: 16, w: 600, c: '#fff', ls: -0.2 }); { const cw = 112; fillRR(g, px + pw - 20 - cw, py, cw, 26, 13, 'rgba(48,209,88,0.16)'); g.fillStyle = '#30d158'; g.beginPath(); g.arc(px + pw - 20 - cw + 15, py + 13, 4, 0, 7); g.fill(); T(g, 'Local model', px + pw - 20 - cw + 27, py + 13, { size: 12, w: 600, c: '#30d158' }); }
  py += 46;
  const rows = [['PDF', '#ff453a', 'Delivery note 4711', 'Muster Stahl GmbH · 08:14'], ['PDF', '#ff453a', 'Mill certificate 3.1', 'Rohrwerk Nord · 08:09'], ['XLS', '#30d158', 'Price list Q4', 'Edelstahl Handel · 07:52'], ['@', '#0a84ff', 'Enquiry: 40 t tube 60.3 × 3.2', 'Kunde Müller AG · 07:31']];
  rows.forEach(([k, c, t, s], i) => { const ry = py + i * 60; fillRR(g, px + 14, ry, pw - 28, 52, 14, i === 0 ? 'rgba(10,132,255,0.2)' : 'rgba(255,255,255,0.07)'); if (i === 0) { g.strokeStyle = 'rgba(10,132,255,0.8)'; g.lineWidth = 1.2; rr(g, px + 14, ry, pw - 28, 52, 14); g.stroke(); }
    fillRR(g, px + 24, ry + 10, 32, 32, 9, c); T(g, k, px + 40, ry + 26, { size: k === '@' ? 17 : 10, w: 700, c: '#fff', a: 'center' }); T(g, t, px + 68, ry + 19, { size: 14, w: 600, c: '#fff', ls: -0.2 }); T(g, s, px + 68, ry + 37, { size: 12, c: '#98989d' }); });
  py += 4 * 60 + 8; // arrow
  g.strokeStyle = '#636366'; g.lineWidth = 1.6; g.lineCap = 'round'; g.beginPath(); g.moveTo(CSS_W / 2, py); g.lineTo(CSS_W / 2, py + 18); g.moveTo(CSS_W / 2 - 5, py + 13); g.lineTo(CSS_W / 2, py + 19); g.lineTo(CSS_W / 2 + 5, py + 13); g.stroke(); T(g, 'read and understood locally', CSS_W / 2 + 14, py + 10, { size: 11, c: '#8e8e93' }); py += 30;
  const cardX = px + 14, cardW = pw - 28; fillRR(g, cardX, py, cardW, 168, 14, '#fff'); T(g, 'LIEFERSCHEIN', cardX + 16, py + 24, { size: 12, w: 700, c: INK, ls: 2.2 }); T(g, 'Nr. 4711 · 14.10.2026', cardX + cardW - 16, py + 24, { size: 11, c: LGREY, a: 'right' });
  g.fillStyle = '#e5e5ea'; g.fillRect(cardX + 16, py + 40, cardW - 32, 1); const cols = [cardX + 16, cardX + 140, cardX + cardW - 16];
  T(g, 'ITEM', cols[0], py + 54, { size: 9.5, w: 600, c: LGREY, ls: 0.8 }); T(g, 'SIZE (MM)', cols[1], py + 54, { size: 9.5, w: 600, c: LGREY, ls: 0.8 }); T(g, 'QTY', cols[2], py + 54, { size: 9.5, w: 600, c: LGREY, ls: 0.8, a: 'right' });
  [['Rohr S355J2H', '48,3 × 3,2 × 6000', '24 Stk'], ['Rohr 1.4301', '60,3 × 2,9 × 6000', '12 Stk'], ['Rohr 1.4404', '88,9 × 3,2 × 6000', '8 Stk']].forEach(([a, b, c], i) => { const ry = py + 68 + i * 30; if (i) { g.fillStyle = '#f0f0f3'; g.fillRect(cardX + 16, ry - 2, cardW - 32, 1); }
    fillRR(g, cols[0] - 4, ry + 4, 106, 20, 6, 'rgba(0,113,227,0.1)'); T(g, a, cols[0], ry + 14, { size: 12.5, w: 600, c: INK }); fillRR(g, cols[1] - 4, ry + 4, 118, 20, 6, 'rgba(0,113,227,0.1)'); T(g, b, cols[1], ry + 14, { size: 12.5, c: '#3a3a3c' }); T(g, c, cols[2], ry + 14, { size: 12.5, w: 600, c: INK, a: 'right' }); });
  py += 168 + 16; { const label = 'Goods receipt posted'; const lw = measure(g, label, 13.5, 600, -0.1) + 54; fillRR(g, (CSS_W - lw) / 2, py, lw, 34, 17, 'rgba(48,209,88,0.18)'); const cx = (CSS_W - lw) / 2 + 20; g.strokeStyle = '#30d158'; g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(cx - 5, py + 17); g.lineTo(cx - 1.5, py + 20.5); g.lineTo(cx + 5, py + 13); g.stroke(); T(g, label, cx + 14, py + 17, { size: 13.5, w: 600, c: '#30d158', ls: -0.1 }); }
  y = p0 + panelH + 20; A.demo = { y: demoY, h: y - demoY, panel: { x: px, y: p0, w: pw, h: panelH } };
  // 4. the dock
  const dockY = y; g.fillStyle = lg(g, 0, y, 0, y + 150, [[0, SEC], [1, '#fff']]); g.fillRect(0, y, CSS_W, 4000);
  [[70, 70, 90, 'rgba(94,92,230,0.28)'], [215, 110, 110, 'rgba(255,149,0,0.26)'], [350, 70, 90, 'rgba(0,160,255,0.26)'], [140, 120, 70, 'rgba(255,45,120,0.2)']].forEach(([bx, by, r, c]) => { g.fillStyle = rg(g, bx, y + by, r, [[0, c], [1, 'rgba(255,255,255,0)']]); g.fillRect(bx - r, y + by - r, r * 2, r * 2); });
  { const n = APPS.length, ic = 44, gap = 9, padd = 14, dw = n * ic + (n - 1) * gap + padd * 2, dh = ic + padd * 2, dx = (CSS_W - dw) / 2, dy = y + 38;
    g.save(); g.shadowColor = 'rgba(0,0,0,0.14)'; g.shadowBlur = 28; g.shadowOffsetY = 10; fillRR(g, dx, dy, dw, dh, 28, 'rgba(255,255,255,0.62)'); g.restore(); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 1; rr(g, dx + 0.5, dy + 0.5, dw - 1, dh - 1, 27.5); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.06)'; rr(g, dx - 0.5, dy - 0.5, dw + 1, dh + 1, 28.5); g.stroke();
    APPS.forEach((a, i) => { const ix = dx + padd + i * (ic + gap), iy = dy + padd; drawIcon(g, a.id, ix, iy, ic); A.dock.icons.push({ id: a.id, x: ix, y: iy, size: ic }); }); A.dock.y = dockY; A.dock.h = 150; A.dock.rect = { x: dx, y: dy, w: dw, h: dh }; }
  y += 150;
  // 5. our own products
  const prodY = y; g.fillStyle = '#fff'; g.fillRect(0, y, CSS_W, 4000); y += 70;
  T(g, 'Our own products', CSS_W / 2, y + 10, { size: 15, w: 500, c: GREY, a: 'center' }); y += 32;
  y += lines(g, wrapBalanced(g, 'And for the fun of it.', 382, 34, 700, -1), CSS_W / 2, y, 40, { size: 34, w: 700, c: INK, a: 'center', ls: -1 }) + 14;
  y += lines(g, wrap(g, 'Six iOS apps, a Mac app and four web platforms — designed, built and supported by the same people who build for you.', 346, 17, 400), CSS_W / 2, y, 25, { size: 17, c: GREY, a: 'center', ls: -0.1 }) + 40;
  const cw = 195, ch = 300, gx = 10, x0 = (CSS_W - (cw * 2 + gx)) / 2, pitch = 384;
  APPS.forEach((a, i) => { const col = i % 2, row = (i / 2) | 0; const cx = i === 6 ? (CSS_W - cw) / 2 : x0 + col * (cw + gx), cy = y + row * pitch; const light = lum(a.card) > 0.62; const fg = light ? INK : '#fff';
    g.save(); rr(g, cx, cy, cw, ch, 22); g.clip(); g.fillStyle = a.card; g.fillRect(cx, cy, cw, ch); g.fillStyle = lg(g, 0, cy, 0, cy + ch, [[0, 'rgba(255,255,255,0.10)'], [0.5, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,0.12)']]); g.fillRect(cx, cy, cw, ch);
    T(g, a.tag.toUpperCase(), cx + 18, cy + 24, { size: 9.5, w: 600, c: light ? 'rgba(29,29,31,0.55)' : 'rgba(255,255,255,0.65)', ls: 0.9 });
    const hl = wrap(g, a.head, cw - 36, 20, 700, -0.5); lines(g, hl, cx + 18, cy + 40, 24, { size: 20, w: 700, c: fg, ls: -0.5 });
    phone(g, a.id, cx + cw / 2, cy + 128, 118, 214); g.restore();
    drawIcon(g, a.id, cx + 2, cy + ch + 14, 34); T(g, a.name, cx + 46, cy + ch + 24, { size: 15, w: 600, ls: -0.2 }); T(g, a.sub, cx + 46, cy + ch + 42, { size: 13, c: GREY });
    A.cards.push({ id: a.id, x: cx, y: cy, w: cw, h: ch }); });
  y += 4 * pitch + 28; A.products = { y: prodY, h: y - prodY };
  // 6. web platforms
  const platY = y; g.fillStyle = SEC; g.fillRect(0, y, CSS_W, 4000); y += 76; T(g, 'Web platforms.', CSS_W / 2, y + 20, { size: 34, w: 700, ls: -1, a: 'center' }); y += 60;
  const desc = { immobilienbutler: 'One workspace for private landlords: contracts, receipts, bank reconciliation, utility statements and the tax export.', certx: 'Reads your technical drawings and builds an audit-ready ISO inspection sheet. Minutes, not hours.', steelxweb: 'Photograph a bundle of steel tubes and it counts them automatically.', workspace: 'The business home of Siyaya — where business enquiries around our tools land.' };
  A.platforms.y = platY;
  PLATFORMS.forEach((p) => { const rx = 15, rw = CSS_W - 30; const dl = wrap(g, desc[p.id], rw - 44, 15, 400); const rh = 22 + 16 + 12 + 30 + 8 + dl.length * 22 + 16 + 108 + 22; fillRR(g, rx, y, rw, rh, 22, '#fff');
    let ty = y + 24; T(g, p.kind, rx + 22, ty + 7, { size: 13, c: LGREY }); ty += 22; T(g, p.name, rx + 22, ty + 15, { size: 24, w: 700, ls: -0.6 }); ty += 38; ty += lines(g, dl, rx + 22, ty, 22, { size: 15, c: GREY, ls: -0.1 }) + 16;
    thumb(g, p.id, rx + 22, ty, rw - 44, 108, p.color); A.platforms.rows.push({ id: p.id, y, h: rh }); y += rh + 14; });
  y += 62;
  // 7. fun + the Alpenglow card
  const funY = y; g.fillStyle = '#fff'; g.fillRect(0, y, CSS_W, 4000); y += 66; T(g, 'Fun.', CSS_W / 2, y + 30, { size: 56, w: 700, ls: -2.2, a: 'center' }); y += 82;
  const ax = 15, aw = CSS_W - 30, ah = 520, ay = y; g.save(); g.shadowColor = 'rgba(0,0,0,0.18)'; g.shadowBlur = 24; g.shadowOffsetY = 10; fillRR(g, ax, ay, aw, ah, 24, '#0b1230'); g.restore();
  alpine(g, ax, ay, aw, ah, { r: 24, hor: 0.7, sunX: 0.5, peak: 0.3, pines: 1 });
  T(g, 'New · Browser game', ax + 26, ay + 30, { size: 12, c: 'rgba(255,255,255,0.7)', ls: 0.2 }); T(g, 'ALPENGLOW', ax + 26, ay + 60, { size: 30, w: 300, c: '#fff', ls: 7.5 });
  lines(g, wrap(g, 'Fly a floatplane or a Van’s RV-6A over an alpine lake at golden hour — aileron roll, loop and Split-S included.', aw - 70, 13, 400), ax + 26, ay + 86, 19, { size: 13, c: 'rgba(255,255,255,0.8)' });
  { const bw2 = 206, bh = 48, bx = ax + (aw - bw2) / 2, by = ay + 440; g.save(); g.shadowColor = 'rgba(232,176,74,0.5)'; g.shadowBlur = 22; fillRR(g, bx, by, bw2, bh, 24, '#e8b04a'); g.restore(); T(g, 'Play Alpenglow ›', bx + bw2 / 2, by + bh / 2, { size: 16, w: 600, c: '#3a2a0a', a: 'center', ls: -0.2 }); A.play = { x: bx, y: by, w: bw2, h: bh }; }
  A.alpenglow = { x: ax, y: ay, w: aw, h: ah }; A.alpenglowPlane = { x: ax + aw / 2, y: ay + 218 }; A.fun = { y: funY };
  y = ay + ah + 70;
  // 8. footer
  const footY = y; g.fillStyle = SEC; g.fillRect(0, y, CSS_W, 4000); y += 70;
  y += lines(g, wrapBalanced(g, 'What would you stop doing by hand?', 340, 28, 700, -0.8), CSS_W / 2, y, 34, { size: 28, w: 700, a: 'center', ls: -0.8 }) + 22;
  { const label = 'info@siyaya-digital.com', lw = measure(g, label, 15, 600, -0.1) + 48; fillRR(g, (CSS_W - lw) / 2, y, lw, 46, 23, '#fff'); g.strokeStyle = HAIR; g.lineWidth = 1; rr(g, (CSS_W - lw) / 2 + 0.5, y + 0.5, lw - 1, 45, 22.5); g.stroke(); T(g, label, CSS_W / 2, y + 23, { size: 15, w: 600, a: 'center', ls: -0.1 }); y += 46 + 30; }
  T(g, '© 2026 IP Strategy UG (haftungsbeschränkt) · Neuss', CSS_W / 2, y + 6, { size: 12, c: LGREY, a: 'center' }); y += 12 + 52; A.footer = { y: footY, h: y - footY };
  A.cssH = y; return A;
}

export function buildWebsite() {
  const dry = document.createElement('canvas'); dry.width = 8; dry.height = 8; const A = drawPage(dry.getContext('2d')); const cssH = Math.ceil(A.cssH);
  const nTiles = Math.max(1, Math.ceil(cssH / 2700)); const tileH = Math.ceil(cssH / nTiles / 4) * 4; const tiles = [];
  for (let i = 0; i < nTiles; i++) {
    const c = document.createElement('canvas'); c.width = Math.round(CSS_W * SCALE); c.height = Math.round((tileH + 2 * OVERLAP) * SCALE); const g = c.getContext('2d');
    g.setTransform(SCALE, 0, 0, SCALE, 0, -(i * tileH - OVERLAP) * SCALE); drawPage(g);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; tiles.push(t);
  }
  const { cssH: _c, ...anchors } = A; return { tiles, tileH, overlap: OVERLAP, cssW: CSS_W, scale: SCALE, cssH, anchors };
}

export function buildGameView() {
  const W = 1080, H = 1920; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  alpine(g, 0, 0, W, H, { hor: 0.6, sunX: 0.5, peak: 0.24, pines: 2.6, glints: 150, stars: 70, starK: 1.4, clouds: true });
  // a wide soft sun halo for the big sky glow
  g.fillStyle = rg(g, W * 0.5, H * 0.6, W * 1.0, [[0, 'rgba(255,200,120,0.5)'], [0.5, 'rgba(255,130,90,0.14)'], [1, 'rgba(255,100,80,0)']]); g.fillRect(0, 0, W, H * 0.62);
  g.font = font(300, 46); g.fillStyle = 'rgba(255,255,255,0.9)'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; if ('letterSpacing' in g) g.letterSpacing = '20px'; g.fillText('ALPENGLOW', W / 2 + 10, 150); if ('letterSpacing' in g) g.letterSpacing = '0px';
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; return t;
}
