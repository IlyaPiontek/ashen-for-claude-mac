// SIYAYA DIGITAL — the products as data + their icon art, drawn in code (canvas 2D, crisp at any size).
// Shared by the website texture (website.js), the 3D app tiles (products.js) and the inside world.
// Exports kept from the lead's stub: APPS, PLATFORMS, appById, FONT, drawIcon(g, id, x, y, size), drawRingLogo(g, cx, cy, r, opts).
// Added by the product worker: paintIcon (the same art, full-bleed and un-clipped: the 3D tile maps it itself), squirclePath,
// squirclePoints, ringColor / RING_DOT_COLORS / RING_SQUARE_INDEX (the 16 ring colours, shared with the 3D ring logo).
export const APPS = [ // the order of siyaya-digital.com ("Our own products")
  { id: 'steelx', name: 'Steel X', sub: 'Tube inventory', tag: 'For the steel yard', head: 'Count a bundle in seconds', color: '#3d5a73', card: '#1f3a4d' },
  { id: 'clockx', name: 'ClockX', sub: 'Time tracking', tag: 'For the working day', head: 'Your time, tracked.', color: '#1b2d6b', card: '#101b3f' },
  { id: 'ediscere', name: 'Ediscere', sub: 'Languages', tag: 'For learning', head: 'Your language, a little every day', color: '#1e88e5', card: '#2aa7e0' },
  { id: 'periwise', name: 'PeriWise', sub: 'Perimenopause', tag: 'For your health', head: 'Your perimenopause, gently tracked', color: '#8a9a6b', card: '#efe6d6' },
  { id: 'roadsafari', name: 'Road Safari', sub: 'Family game', tag: 'For the family car', head: 'Spot it. Tap it. Collect it.', color: '#3aa655', card: '#2f5ff0' },
  { id: 'thenagain', name: 'ThenAgain', sub: 'Then & now', tag: 'For your memories', head: 'Slide from then to now', color: '#e0a526', card: '#f1ece2' },
  { id: 'snowglobe', name: 'Snowglobe', sub: 'Mac weather', tag: 'For your Mac', head: 'Weather for your Mac’s desktop', color: '#2b4f9e', card: '#1a2340' },
];
export const PLATFORMS = [ // "Web platforms" (siyaya-digital.com/saas)
  { id: 'immobilienbutler', name: 'Immobilien Butler', kind: 'Property management', url: 'immobilien-butler.com', color: '#5b5bd6' },
  { id: 'certx', name: 'CertX', kind: 'Quality & ISO auditing', url: 'certx.app', color: '#0f9d8a' },
  { id: 'steelxweb', name: 'SteelX', kind: 'Inventory & counting', url: 'steelx.app', color: '#2f6fb0' },
  { id: 'workspace', name: 'Siyaya Workspace', kind: 'Business platform', url: 'siyaya-workspace.com', color: '#1d1d1f' },
];
export const appById = (id) => APPS.find((a) => a.id === id);
export const FONT = '"Inter", "Helvetica Neue", "DejaVu Sans", Arial, sans-serif';

const TAU = Math.PI * 2;
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
const lin = (g, x0, y0, x1, y1, stops) => { const gr = g.createLinearGradient(x0, y0, x1, y1); for (const [o, c] of stops) gr.addColorStop(o, c); return gr; };
const rad = (g, x0, y0, r0, x1, y1, r1, stops) => { const gr = g.createRadialGradient(x0, y0, r0, x1, y1, r1); for (const [o, c] of stops) gr.addColorStop(o, c); return gr; };
const disc = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, TAU); };
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hex2rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mixHex = (a, b, t) => { const A = hex2rgb(a), B = hex2rgb(b); return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`; };
const rampAt = (stops, s) => { for (let i = 1; i < stops.length; i++) if (s <= stops[i][0]) { const [o0, c0] = stops[i - 1], [o1, c1] = stops[i]; return mixHex(c0, c1, (s - o0) / (o1 - o0)); } return mixHex(stops[stops.length - 1][1], stops[stops.length - 1][1], 0); };
let K = 1; /* canvas px per design unit while painting: shadowBlur and filter px are NOT scaled by the transform */
let seed = 1; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// ---- the iOS squircle: superellipse |x|^n + |y|^n = 1 with n about 5 (not a rounded rectangle) ----
export function squirclePoints(n = 5, count = 256) {
  const pts = []; const e = 2 / n;
  for (let i = 0; i < count; i++) { const a = (i / count) * TAU, c = Math.cos(a), s = Math.sin(a); pts.push([Math.sign(c) * Math.pow(Math.abs(c), e), Math.sign(s) * Math.pow(Math.abs(s), e)]); }
  return pts;
}
export function squirclePath(g, x, y, size, n = 5, steps = 360) {
  const P = squirclePoints(n, steps); g.beginPath();
  P.forEach(([px, py], i) => { const X = x + size / 2 * (1 + px), Y = y + size / 2 * (1 + py); if (i) g.lineTo(X, Y); else g.moveTo(X, Y); });
  g.closePath();
}

// =====================================================================================================================
// the seven icons, painted in a 1024 x 1024 design space, full-bleed (the caller clips)
// =====================================================================================================================
export function tubeEnd(g, x, y, R) {
  g.fillStyle = rad(g, x - R * 0.35, y - R * 0.42, R * 0.08, x, y, R, [[0, '#ffffff'], [0.42, '#e6ecf1'], [0.82, '#a3b0bd'], [1, '#68778a']]); disc(g, x, y, R); g.fill();
  g.strokeStyle = 'rgba(50,70,92,0.45)'; g.lineWidth = 3; disc(g, x, y, R - 1.5); g.stroke();
  g.fillStyle = lin(g, x - R * 0.7, y - R * 0.7, x + R * 0.7, y + R * 0.7, [[0, '#7f8f9f'], [0.5, '#c9d3dc'], [1, '#f3f7fa']]); disc(g, x, y, R * 0.7); g.fill();
  g.fillStyle = rad(g, x + R * 0.12, y + R * 0.18, 0, x, y, R * 0.6, [[0, '#04070b'], [0.62, '#16222f'], [1, '#3a4c60']]); disc(g, x, y, R * 0.58); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = R * 0.07; g.lineCap = 'round'; g.beginPath(); g.arc(x, y, R * 0.53, 0.15, 1.35); g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.75)'; g.beginPath(); g.ellipse(x - R * 0.5, y - R * 0.58, R * 0.16, R * 0.08, -0.7, 0, TAU); g.fill();
}
function paintSteelx(g) {
  g.fillStyle = lin(g, 0, 0, 0, 1024, [[0, '#f5f9fc'], [0.5, '#d6e2ed'], [1, '#a6bbd0']]); g.fillRect(0, 0, 1024, 1024);
  g.fillStyle = rad(g, 360, 240, 0, 360, 240, 720, [[0, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]); g.fillRect(0, 0, 1024, 1024);
  const R = 91, cx = 500, cy = 552; const cells = [];
  for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) { if (Math.abs(q + r) > 2) continue; cells.push([cx + R * 2 * (q + r / 2), cy + R * Math.sqrt(3) * r]); }
  g.save(); g.shadowColor = 'rgba(25,45,75,0.55)'; g.shadowBlur = 46 * K; g.shadowOffsetY = 26 * K; g.fillStyle = '#7e93a8';
  g.beginPath(); for (const [x, y] of cells) { g.moveTo(x + R, y); g.arc(x, y, R, 0, TAU); } g.fill(); g.restore();
  for (const [x, y] of cells) tubeEnd(g, x, y, R * 0.985);
  /* the navy count badge */
  const bx = 812, by = 212; g.save(); g.shadowColor = 'rgba(10,25,50,0.5)'; g.shadowBlur = 30 * K; g.shadowOffsetY = 12 * K;
  g.fillStyle = lin(g, bx, by - 130, bx, by + 130, [[0, '#2a4f8c'], [1, '#0e2147']]); disc(g, bx, by, 128); g.fill(); g.restore();
  g.strokeStyle = '#ffffff'; g.lineWidth = 14; disc(g, bx, by, 121); g.stroke();
  g.fillStyle = '#fff'; g.font = `800 150px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('19', bx, by + 8);
}
function paintClockx(g) {
  g.fillStyle = lin(g, 0, 0, 0, 1024, [[0, '#13286d'], [0.55, '#0a1648'], [1, '#050b2b']]); g.fillRect(0, 0, 1024, 1024);
  g.fillStyle = rad(g, 512, 570, 0, 512, 570, 560, [[0, 'rgba(70,140,255,0.62)'], [0.6, 'rgba(40,90,230,0.2)'], [1, 'rgba(20,50,180,0)']]); g.fillRect(0, 0, 1024, 1024);
  const cx = 512, cy = 580;
  /* crown + side button */
  g.fillStyle = lin(g, 0, 130, 0, 250, [[0, '#ffffff'], [1, '#8db4f0']]); rr(g, cx - 54, 118, 108, 76, 26); g.fill(); rr(g, cx - 28, 180, 56, 60, 8); g.fill();
  g.save(); g.translate(cx, cy); g.rotate(0.78); g.fillStyle = lin(g, 0, 0, 0, 1, [[0, '#ffffff'], [1, '#8db4f0']]); rr(g, -34, -392, 68, 70, 20); g.fill(); g.restore();
  /* glowing case */
  g.save(); g.shadowColor = 'rgba(90,170,255,0.95)'; g.shadowBlur = 70 * K; g.strokeStyle = lin(g, cx - 330, cy - 330, cx + 330, cy + 330, [[0, '#ffffff'], [0.5, '#9cc8ff'], [1, '#4a86f0']]);
  g.lineWidth = 50; disc(g, cx, cy, 332); g.stroke(); g.restore();
  g.fillStyle = rad(g, cx - 60, cy - 90, 20, cx, cy, 320, [[0, '#1d3a9a'], [0.7, '#0f2268'], [1, '#08144a']]); disc(g, cx, cy, 306); g.fill();
  /* progress arc: a glowing sweep from 12 o'clock */
  g.save(); g.shadowColor = 'rgba(120,230,255,0.9)'; g.shadowBlur = 36 * K; g.lineCap = 'round';
  g.strokeStyle = lin(g, cx, cy - 240, cx + 220, cy, [[0, '#7ae8ff'], [1, '#ffffff']]); g.lineWidth = 26; g.beginPath(); g.arc(cx, cy, 238, -Math.PI / 2, -Math.PI / 2 + 1.12); g.stroke(); g.restore();
  /* ticks */
  for (let i = 0; i < 60; i++) { const a = (i / 60) * TAU - Math.PI / 2; const major = i % 5 === 0; const r0 = 296, r1 = major ? 262 : 280;
    g.strokeStyle = major ? 'rgba(255,255,255,0.92)' : 'rgba(170,200,255,0.45)'; g.lineWidth = major ? 11 : 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke(); }
  /* the bright tick at 12 */
  g.save(); g.shadowColor = '#8af0ff'; g.shadowBlur = 40 * K; g.strokeStyle = '#d8fbff'; g.lineWidth = 20; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx, cy - 300); g.lineTo(cx, cy - 244); g.stroke(); g.restore();
  /* hands: minute to about 2, hour to about 10 */
  const hand = (a, len, w) => { g.save(); g.shadowColor = 'rgba(120,200,255,0.9)'; g.shadowBlur = 24 * K; g.strokeStyle = '#ffffff'; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx - Math.cos(a) * 30, cy - Math.sin(a) * 30); g.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); g.stroke(); g.restore(); };
  hand(-Math.PI / 2 + 1.12, 214, 26); hand(-Math.PI / 2 - 1.05, 142, 34);
  g.fillStyle = '#ffffff'; disc(g, cx, cy, 34); g.fill(); g.fillStyle = '#58b8ff'; disc(g, cx, cy, 15); g.fill();
}
function paintEdiscere(g) {
  g.fillStyle = lin(g, 0, 0, 0, 1024, [[0, '#ffffff'], [1, '#e8eef9']]); g.fillRect(0, 0, 1024, 1024);
  /* the ribbon: a tail at the lower left, then a spiral round a speech bubble */
  const C = [524, 456], rx = 318, ry = 268, a0 = 2.05, sweep = 6.0; const pts = [];
  const E = (a, f) => [C[0] + rx * f * Math.cos(a), C[1] + ry * f * Math.sin(a)];
  const P0 = [262, 900], P1 = [320, 830], P2 = [330, 770], P3 = E(a0, 1);
  const NT = 90, NA = 560;
  for (let i = 0; i < NT; i++) { const u = i / NT, v = 1 - u; pts.push([v * v * v * P0[0] + 3 * v * v * u * P1[0] + 3 * v * u * u * P2[0] + u * u * u * P3[0], v * v * v * P0[1] + 3 * v * v * u * P1[1] + 3 * v * u * u * P2[1] + u * u * u * P3[1]]); }
  for (let i = 0; i <= NA; i++) { const t = i / NA; pts.push(E(a0 + t * sweep, 1 - 0.3 * t * t)); }
  const stops = [[0, '#1f6bff'], [0.3, '#4b5cff'], [0.5, '#9a4de0'], [0.72, '#ff4d9a'], [1, '#ff5a5f']];
  const N = pts.length; const wAt = (s) => 34 + 112 * sstep(0, 0.28, s) * (1 - 0.45 * sstep(0.8, 1, s));
  /* soft shadow */
  g.save(); g.filter = `blur(${14 * K}px)`; g.fillStyle = 'rgba(40,50,120,0.28)';
  for (let i = 0; i < N; i += 2) { const s = i / (N - 1); disc(g, pts[i][0] + 10, pts[i][1] + 22, wAt(s) * 0.5); g.fill(); } g.restore();
  for (let i = 0; i < N; i++) { const s = i / (N - 1); g.fillStyle = rampAt(stops, s); disc(g, pts[i][0], pts[i][1], wAt(s) * 0.5); g.fill(); }
  /* glossy edge-light and a darker core line: the ribbon turns */
  for (let i = 0; i < N; i += 2) { const s = i / (N - 1); const w = wAt(s); g.fillStyle = 'rgba(255,255,255,0.32)'; disc(g, pts[i][0] - w * 0.14, pts[i][1] - w * 0.2, w * 0.2); g.fill(); }
  /* three typing dots inside the bubble */
  const dc = ['#1f6bff', '#9a4de0', '#ff5a7f']; for (let i = 0; i < 3; i++) { g.fillStyle = dc[i]; disc(g, 452 + i * 72, 470, 26); g.fill(); }
}
function paintPeriwise(g) {
  g.fillStyle = lin(g, 0, 0, 0, 1024, [[0, '#f8f0e1'], [1, '#e8d6b8']]); g.fillRect(0, 0, 1024, 1024);
  g.fillStyle = rad(g, 512, 480, 100, 512, 480, 560, [[0, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']]); g.fillRect(0, 0, 1024, 1024);
  const cx = 512, cy = 500;
  g.strokeStyle = 'rgba(130,160,125,0.35)'; g.lineWidth = 10; disc(g, cx, cy, 392); g.stroke();
  g.strokeStyle = 'rgba(130,160,125,0.2)'; g.lineWidth = 6; disc(g, cx, cy, 440); g.stroke();
  g.save(); g.shadowColor = 'rgba(70,95,70,0.4)'; g.shadowBlur = 50 * K; g.shadowOffsetY = 26 * K;
  g.fillStyle = lin(g, cx - 300, cy - 320, cx + 300, cy + 320, [[0, '#c3d9b6'], [0.5, '#93b392'], [1, '#6a9072']]); disc(g, cx, cy, 318); g.fill(); g.restore();
  g.fillStyle = rad(g, cx - 120, cy - 170, 10, cx - 120, cy - 170, 330, [[0, 'rgba(255,255,255,0.4)'], [1, 'rgba(255,255,255,0)']]); disc(g, cx, cy, 318); g.fill();
  /* crescent moon: a cream disc minus an offset disc, clipped to the first */
  g.save(); g.beginPath(); g.arc(cx - 40, cy - 10, 218, 0, TAU); g.clip(); g.beginPath(); g.arc(cx - 40, cy - 10, 218, 0, TAU); g.arc(cx + 56, cy - 56, 190, 0, TAU);
  g.fillStyle = lin(g, cx - 240, cy - 220, cx + 100, cy + 200, [[0, '#fffaf0'], [1, '#f1e1c0']]); g.fill('evenodd'); g.restore();
  /* a small leaf growing in the hollow */
  g.save(); g.translate(cx + 98, cy + 52); g.rotate(-0.62);
  g.fillStyle = lin(g, 0, -140, 0, 140, [[0, '#4f7d5a'], [1, '#2f5c45']]); g.beginPath(); g.moveTo(0, 138); g.bezierCurveTo(-96, 60, -92, -66, 0, -150); g.bezierCurveTo(92, -66, 96, 60, 0, 138); g.fill();
  g.strokeStyle = 'rgba(235,245,225,0.7)'; g.lineWidth = 8; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, 130); g.lineTo(0, -80); g.stroke(); g.restore();
  /* three tiny stars */
  g.fillStyle = 'rgba(255,250,235,0.9)'; for (const [x, y, r] of [[700, 300, 14], [760, 370, 9], [640, 250, 8]]) { disc(g, x, y, r); g.fill(); }
}
function paintRoadsafari(g) {
  g.fillStyle = lin(g, 0, 0, 0, 640, [[0, '#2fb0ff'], [1, '#b9eeff']]); g.fillRect(0, 0, 1024, 700);
  g.fillStyle = rad(g, 800, 180, 0, 800, 180, 230, [[0, 'rgba(255,240,150,0.95)'], [0.4, 'rgba(255,230,110,0.35)'], [1, 'rgba(255,230,110,0)']]); g.fillRect(560, 0, 464, 420);
  g.fillStyle = '#ffe36e'; disc(g, 800, 180, 82); g.fill();
  const cloud = (x, y, s) => { g.fillStyle = 'rgba(255,255,255,0.95)'; for (const [dx, dy, r] of [[-60, 10, 44], [-14, -14, 58], [44, 6, 48], [90, 20, 34]]) { disc(g, x + dx * s, y + dy * s, r * s); g.fill(); } rr(g, x - 100 * s, y + 10 * s, 220 * s, 46 * s, 23 * s); g.fill(); };
  cloud(250, 190, 1.05); cloud(640, 350, 0.62);
  /* hills and grass */
  g.fillStyle = '#86d96a'; g.beginPath(); g.moveTo(0, 590); g.bezierCurveTo(200, 500, 360, 520, 520, 580); g.bezierCurveTo(700, 500, 880, 520, 1024, 570); g.lineTo(1024, 700); g.lineTo(0, 700); g.fill();
  g.fillStyle = lin(g, 0, 590, 0, 1024, [[0, '#5dcc47'], [1, '#2b9a3a']]); g.fillRect(0, 610, 1024, 414);
  /* road */
  g.fillStyle = lin(g, 0, 610, 0, 1024, [[0, '#6c7482'], [1, '#444b58']]); g.beginPath(); g.moveTo(470, 610); g.lineTo(554, 610); g.lineTo(940, 1024); g.lineTo(84, 1024); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 12; g.beginPath(); g.moveTo(470, 610); g.lineTo(84, 1024); g.moveTo(554, 610); g.lineTo(940, 1024); g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.9)'; for (const [y0, y1, w] of [[640, 668, 6], [700, 746, 10]]) { g.beginPath(); g.moveTo(512 - w / 2, y0); g.lineTo(512 + w / 2, y0); g.lineTo(512 + w * 0.9, y1); g.lineTo(512 - w * 0.9, y1); g.fill(); }
  /* the toy car, front view */
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.beginPath(); g.ellipse(512, 905, 300, 36, 0, 0, TAU); g.fill();
  g.fillStyle = '#20252e'; rr(g, 232, 770, 86, 150, 30); g.fill(); rr(g, 706, 770, 86, 150, 30); g.fill();
  g.save(); g.shadowColor = 'rgba(80,30,0,0.35)'; g.shadowBlur = 30 * K; g.shadowOffsetY = 14 * K;
  g.fillStyle = lin(g, 0, 410, 0, 890, [[0, '#ffc15e'], [0.45, '#ff8a1f'], [1, '#e8590c']]);
  g.beginPath(); g.moveTo(320, 700); g.bezierCurveTo(320, 470, 380, 392, 512, 392); g.bezierCurveTo(644, 392, 704, 470, 704, 700); g.closePath(); g.fill(); rr(g, 252, 640, 520, 260, 96); g.fill(); g.restore();
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(430, 440, 78, 26, -0.5, 0, TAU); g.fill();
  g.fillStyle = lin(g, 0, 470, 0, 650, [[0, '#f2fcff'], [1, '#9fd8f2']]); rr(g, 352, 462, 320, 190, 84); g.fill();
  for (const ex of [438, 586]) { g.fillStyle = '#ffffff'; disc(g, ex, 556, 66); g.fill(); g.strokeStyle = 'rgba(40,60,90,0.35)'; g.lineWidth = 6; g.stroke();
    g.fillStyle = '#1b2433'; disc(g, ex + 10, 568, 34); g.fill(); g.fillStyle = '#fff'; disc(g, ex + 22, 553, 12); g.fill(); disc(g, ex - 2, 584, 5); g.fill(); }
  g.strokeStyle = '#7a2a00'; g.lineWidth = 14; g.lineCap = 'round'; g.beginPath(); g.arc(512, 700, 62, 0.35, Math.PI - 0.35); g.stroke();
  for (const hx of [326, 698]) { g.fillStyle = '#fff6c9'; disc(g, hx, 724, 38); g.fill(); g.strokeStyle = '#c24a05'; g.lineWidth = 9; g.stroke(); g.fillStyle = '#ffe27a'; disc(g, hx, 724, 20); g.fill(); }
  /* the tiny number plate */
  g.fillStyle = '#ffffff'; rr(g, 410, 800, 204, 76, 16); g.fill(); g.strokeStyle = '#2b2f38'; g.lineWidth = 5; g.stroke();
  g.fillStyle = '#1c4fb3'; g.save(); rr(g, 410, 800, 204, 76, 16); g.clip(); g.fillRect(410, 800, 34, 76); g.restore();
  g.fillStyle = '#1b1f27'; g.font = `800 44px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('RS 26', 532, 840);
}
function thenScene(g, w, h, pal) {
  g.fillStyle = lin(g, 0, 0, 0, h, [[0, pal.sky0], [1, pal.sky1]]); g.fillRect(0, 0, w, h);
  g.fillStyle = pal.sun; disc(g, w * 0.74, h * 0.26, w * 0.1); g.fill();
  g.fillStyle = pal.hill0; g.beginPath(); g.moveTo(0, h * 0.62); g.bezierCurveTo(w * 0.25, h * 0.46, w * 0.5, h * 0.52, w * 0.7, h * 0.6); g.bezierCurveTo(w * 0.85, h * 0.52, w * 0.95, h * 0.55, w, h * 0.58); g.lineTo(w, h); g.lineTo(0, h); g.fill();
  g.fillStyle = pal.hill1; g.beginPath(); g.moveTo(0, h * 0.8); g.bezierCurveTo(w * 0.3, h * 0.66, w * 0.6, h * 0.72, w, h * 0.7); g.lineTo(w, h); g.lineTo(0, h); g.fill();
  const hx = w * 0.3, hy = h * 0.66, hw = w * 0.3, hh = h * 0.17;
  g.fillStyle = pal.wall; g.fillRect(hx, hy, hw, hh); g.fillStyle = pal.roof; g.beginPath(); g.moveTo(hx - hw * 0.1, hy); g.lineTo(hx + hw / 2, hy - hh * 0.8); g.lineTo(hx + hw * 1.1, hy); g.fill();
  g.fillStyle = pal.door; g.fillRect(hx + hw * 0.4, hy + hh * 0.35, hw * 0.2, hh * 0.65);
}
const SEPIA = { sky0: '#c8a47a', sky1: '#ecd3ad', sun: '#f6e6c4', hill0: '#8a6a47', hill1: '#6a4c30', wall: '#e9d4ae', roof: '#5a3f27', door: '#3d2a1a' };
const COLOUR = { sky0: '#3fa9ff', sky1: '#bfe9ff', sun: '#ffd93d', hill0: '#58c25c', hill1: '#2f9d4a', wall: '#fff2d6', roof: '#e0453a', door: '#7a4a2a' };
function paintThenagain(g) {
  g.fillStyle = lin(g, 0, 0, 0, 1024, [[0, '#1b1a24'], [1, '#07070a']]); g.fillRect(0, 0, 1024, 1024);
  g.fillStyle = rad(g, 512, 480, 0, 512, 480, 620, [[0, 'rgba(255,190,80,0.22)'], [1, 'rgba(255,190,80,0)']]); g.fillRect(0, 0, 1024, 1024);
  const frame = (cx, cy, rot, pal, amberA) => { const W = 440, H = 560; g.save(); g.translate(cx, cy); g.rotate(rot);
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 40 * K; g.shadowOffsetY = 18 * K; g.fillStyle = '#f4efe4'; rr(g, -W / 2, -H / 2, W, H, 26); g.fill(); g.shadowColor = 'transparent';
    g.strokeStyle = lin(g, -W / 2, -H / 2, W / 2, H / 2, [[0, '#ffd36a'], [0.5, '#f0a22a'], [1, '#b66a12']]); g.lineWidth = 16; rr(g, -W / 2, -H / 2, W, H, 26); g.stroke();
    g.save(); rr(g, -W / 2 + 30, -H / 2 + 30, W - 60, H - 150, 10); g.clip(); g.translate(-W / 2 + 30, -H / 2 + 30); thenScene(g, W - 60, H - 150, pal); g.restore(); g.restore(); };
  frame(386, 470, -0.15, SEPIA);
  frame(640, 560, 0.12, COLOUR);
  /* the slider: a golden line with a round handle and two chevrons */
  g.save(); g.shadowColor = 'rgba(255,190,60,0.9)'; g.shadowBlur = 30 * K; g.strokeStyle = lin(g, 0, 130, 0, 900, [[0, '#ffe08a'], [0.5, '#ffb52e'], [1, '#e0861a']]); g.lineWidth = 14; g.lineCap = 'round'; g.beginPath(); g.moveTo(512, 140); g.lineTo(512, 900); g.stroke();
  g.fillStyle = lin(g, 0, 470, 0, 590, [[0, '#ffe9a6'], [1, '#f0a020']]); disc(g, 512, 530, 62); g.fill(); g.restore();
  g.strokeStyle = '#3a2408'; g.lineWidth = 12; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(498, 508); g.lineTo(478, 530); g.lineTo(498, 552); g.moveTo(526, 508); g.lineTo(546, 530); g.lineTo(526, 552); g.stroke();
}
function paintSnowglobe(g) {
  g.fillStyle = lin(g, 0, 0, 0, 1024, [[0, '#2a55b8'], [0.55, '#14307a'], [1, '#081232']]); g.fillRect(0, 0, 1024, 1024);
  seed = 7; g.fillStyle = 'rgba(255,255,255,0.55)'; for (let i = 0; i < 26; i++) { disc(g, rnd() * 1024, rnd() * 1024, 3 + rnd() * 5); g.fill(); }
  const cx = 512, cy = 468, R = 318;
  /* the base */
  g.save(); g.shadowColor = 'rgba(0,0,10,0.55)'; g.shadowBlur = 40 * K; g.shadowOffsetY = 20 * K;
  g.fillStyle = lin(g, 0, 700, 0, 930, [[0, '#f0c470'], [0.4, '#c98a3c'], [1, '#7c4a1c']]); g.beginPath(); g.moveTo(250, 930); g.lineTo(300, 760); g.bezierCurveTo(400, 800, 624, 800, 724, 760); g.lineTo(774, 930); g.closePath(); g.fill(); g.restore();
  rr(g, 232, 892, 560, 62, 28); g.fillStyle = lin(g, 0, 890, 0, 960, [[0, '#d9a24e'], [1, '#6f3f16']]); g.fill();
  /* the globe: a glass sphere with a soft night-blue inside */
  g.save(); g.shadowColor = 'rgba(120,180,255,0.55)'; g.shadowBlur = 50 * K;
  g.fillStyle = rad(g, cx - 70, cy - 120, 20, cx, cy, R, [[0, '#cfe8ff'], [0.35, '#7fb4f0'], [0.8, '#3c74c8'], [1, '#2a5aaa']]); disc(g, cx, cy, R); g.fill(); g.restore();
  g.save(); disc(g, cx, cy, R - 2); g.clip();
  /* snow ground */
  g.fillStyle = lin(g, 0, 640, 0, 790, [[0, '#ffffff'], [1, '#c9dcf2']]); g.beginPath(); g.ellipse(cx, 790, 340, 150, 0, 0, TAU); g.fill();
  /* snowman */
  const sb = (x, y, r) => { g.fillStyle = rad(g, x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r, [[0, '#ffffff'], [0.7, '#eef4fc'], [1, '#bcd0ea']]); disc(g, x, y, r); g.fill(); };
  sb(cx, 676, 92); sb(cx, 556, 68); sb(cx, 462, 50);
  g.strokeStyle = '#6b4423'; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx - 58, 540); g.lineTo(cx - 128, 500); g.moveTo(cx + 58, 540); g.lineTo(cx + 128, 498); g.stroke();
  g.fillStyle = '#d6343a'; rr(g, cx - 54, 498, 108, 24, 12); g.fill(); g.fillRect(cx + 20, 508, 22, 50);
  g.fillStyle = '#1b2433'; disc(g, cx - 18, 454, 6); g.fill(); disc(g, cx + 18, 454, 6); g.fill();
  g.fillStyle = '#ff8a1f'; g.beginPath(); g.moveTo(cx - 4, 466); g.lineTo(cx + 44, 474); g.lineTo(cx - 4, 482); g.fill();
  g.fillStyle = '#1b2433'; rr(g, cx - 40, 396, 80, 14, 7); g.fill(); rr(g, cx - 28, 354, 56, 54, 10); g.fill();
  g.fillStyle = '#1b2433'; for (const y of [572, 600]) { disc(g, cx, y, 6); g.fill(); }
  /* falling snow */
  seed = 11; g.fillStyle = 'rgba(255,255,255,0.95)'; for (let i = 0; i < 46; i++) { const a = rnd() * TAU, d = Math.sqrt(rnd()) * (R - 20); disc(g, cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.95, 3.5 + rnd() * 6); g.fill(); }
  g.restore();
  /* glass: rim, soft highlights */
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 9; disc(g, cx, cy, R - 3); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 24; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy, R - 40, Math.PI * 1.08, Math.PI * 1.4); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 12; g.beginPath(); g.arc(cx, cy, R - 40, Math.PI * 1.45, Math.PI * 1.55); g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.28)'; g.beginPath(); g.ellipse(cx + 170, cy + 175, 70, 26, -0.7, 0, TAU); g.fill();
}
const PAINTERS = { steelx: paintSteelx, clockx: paintClockx, ediscere: paintEdiscere, periwise: paintPeriwise, roadsafari: paintRoadsafari, thenagain: paintThenagain, snowglobe: paintSnowglobe };

// the same art, full-bleed (no clip, no gloss) into a size x size square at the origin: the 3D tile maps it onto its face
export function paintIcon(g, id, size = 1024) {
  const p = PAINTERS[id]; if (!p) { g.fillStyle = appById(id)?.color || '#888'; g.fillRect(0, 0, size, size); return; }
  g.save(); K = size / 1024; g.scale(K, K); p(g); g.restore(); K = 1;
}
// draw app `id`'s icon into a size x size square at (x, y): clipped to the squircle, with a soft top light and bottom shade
export function drawIcon(g, id, x, y, size) {
  g.save(); g.translate(x, y); squirclePath(g, 0, 0, size); g.clip();
  paintIcon(g, id, size);
  g.fillStyle = lin(g, 0, 0, 0, size, [[0, 'rgba(255,255,255,0.20)'], [0.38, 'rgba(255,255,255,0.04)'], [0.55, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.20)']]); g.fillRect(0, 0, size, size);
  g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = Math.max(1, size / 256); squirclePath(g, size / 512, size / 512, size - size / 256); g.stroke();
  g.restore();
}

// =====================================================================================================================
// the Siyaya Digital mark: a ring of 16 dots, blue at the top, clockwise to violet, magenta, red, orange, amber, green,
// teal; the dot at about seven o'clock is a small dark rounded square
// =====================================================================================================================
const RING_KEYS = [[0, '#2f6bff'], [0.14, '#5b4cff'], [0.25, '#8d3dff'], [0.35, '#d13bc4'], [0.44, '#ff3f6c'], [0.52, '#ff4a3a'], [0.61, '#ff7a2a'], [0.7, '#ffb81f'], [0.8, '#8fd14b'], [0.9, '#1fbfa6'], [1, '#2a8cff']];
export const RING_SQUARE_INDEX = 9; /* 202.5 degrees clockwise from the top: 6.75 o'clock */
export const ringColor = (i, n = 16) => { const c = rampAt(RING_KEYS, i / n); const m = c.match(/\d+/g).map(Number); return '#' + m.map((v) => v.toString(16).padStart(2, '0')).join(''); };
export const RING_DOT_COLORS = Array.from({ length: 16 }, (_, i) => ringColor(i, 16));
export function drawRingLogo(g, cx, cy, r, { dots = 16, dot = null, ink = '#1d1d1f' } = {}) {
  const d = dot || r * 0.24; const sq = Math.round(dots * RING_SQUARE_INDEX / 16);
  for (let i = 0; i < dots; i++) {
    const a = -Math.PI / 2 + (i / dots) * TAU; const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
    if (i === sq) { g.fillStyle = ink; rr(g, px - d * 0.43, py - d * 0.43, d * 0.86, d * 0.86, d * 0.22); g.fill(); g.fillStyle = 'rgba(255,255,255,0.18)'; rr(g, px - d * 0.34, py - d * 0.38, d * 0.5, d * 0.12, d * 0.06); g.fill(); continue; }
    const col = ringColor(i, dots);
    g.fillStyle = col; g.beginPath(); g.arc(px, py, d / 2, 0, TAU); g.fill();
    g.fillStyle = rad(g, px - d * 0.15, py - d * 0.18, 0, px - d * 0.15, py - d * 0.18, d * 0.5, [[0, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]); g.beginPath(); g.arc(px, py, d / 2, 0, TAU); g.fill();
  }
}
