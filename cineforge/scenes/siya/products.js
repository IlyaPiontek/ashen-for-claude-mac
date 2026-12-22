// SIYAYA DIGITAL — the products as film objects: glossy 3D app-icon tiles (that carry their own coloured light), the four
// web platforms as floating glass browser windows, and the ring logo in 3D. Toy style: soft rounded forms, clear coat.
//
//   buildIconTile(id, { size })        glossy squircle slab, icon on the front (+z), userData { id, name, color, size, setGlow }
//   buildIconLabel(id, { width })      camera-facing name label to hang under a tile
//   buildAuraLight(color, opts)        PointLight (no shadow) + additive halo sprite, setStrength(k)
//   buildPlatformPanel(id, { width })  floating glass browser window with an emissive UI, userData { id, name, color, setGlow }
//   buildRingLogo({ radius, dot })     16 glossy dots in a vertical ring (+z), userData.dots in clockwise order from the top
//
// Smooth shading by construction: the slab is built as rings along its outline (normals analytic, vertices shared round the
// outline and between the rounded edge and the faces), so there is nothing to weld and nothing faceted (FAILURE_MODES 97, 138,
// 200); the winding is outward (FAILURE_MODES 183, checked in the lab part).
import * as THREE from 'three';
import { toy, COL } from './toy.js';
import { APPS, PLATFORMS, appById, FONT, paintIcon, drawIcon, drawRingLogo, tubeEnd, squirclePoints, squirclePath, RING_DOT_COLORS, RING_SQUARE_INDEX } from './iconart.js';

const TAU = Math.PI * 2;
const col = (c) => (c && c.isColor ? c.clone() : new THREE.Color(c));

// the colour each app lights the dark room with, and the colour of the tile's back and rim
const AURA = {
  steelx: { light: '#b4d0ff', rim: '#a9bccd' },
  clockx: { light: '#3a70ff', rim: '#0e1f5a' },
  ediscere: { light: '#b05cff', rim: '#dde4f5' },
  periwise: { light: '#a3d49a', rim: '#d9c7a4' },
  roadsafari: { light: '#ff8a24', rim: '#2f8f45' },
  thenagain: { light: '#ffb52e', rim: '#1a1a22' },
  snowglobe: { light: '#6cc8ff', rim: '#142c70' },
};

// =====================================================================================================================
// a rounded slab from any convex outline: rings along the outline, a flat (or slightly pillowed) face on each side,
// quarter-round edges, a short straight side. Outward winding, analytic normals.
// =====================================================================================================================
function squircleContour(size, N = 128, n = 5) {
  const P = squirclePoints(n, 4096).map(([x, y]) => [x * size / 2, y * size / 2]); const len = [0];
  for (let i = 1; i <= P.length; i++) { const a = P[i - 1], b = P[i % P.length]; len.push(len[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const total = len[P.length]; const pts = [], nrm = []; let j = 0; const a = size / 2;
  for (let i = 0; i < N; i++) { const s = (i / N) * total; while (len[j + 1] < s) j++; const t = (s - len[j]) / (len[j + 1] - len[j]); const A = P[j], B = P[(j + 1) % P.length];
    const x = A[0] + (B[0] - A[0]) * t, y = A[1] + (B[1] - A[1]) * t; pts.push([x, y]);
    const gx = Math.sign(x) * Math.pow(Math.abs(x / a), n - 1), gy = Math.sign(y) * Math.pow(Math.abs(y / a), n - 1); const L = Math.hypot(gx, gy) || 1; nrm.push([gx / L, gy / L]); }
  return { pts, nrm };
}
function rrectContour(w, h, r, arcSeg = 8) {
  const pts = [], nrm = []; const cx = w / 2 - r, cy = h / 2 - r;
  [[cx, -cy, -90], [cx, cy, 0], [-cx, cy, 90], [-cx, -cy, 180]].forEach(([x, y, a0]) => { for (let k = 0; k <= arcSeg; k++) { const a = (a0 + 90 * k / arcSeg) * Math.PI / 180; pts.push([x + r * Math.cos(a), y + r * Math.sin(a)]); nrm.push([Math.cos(a), Math.sin(a)]); } });
  return { pts, nrm };
}
function slabGeometry({ pts, nrm }, { T, rr, quarter = 6, capRings = 1, pillow = 0, uvW, uvH, groups }) {
  const N = pts.length; const pos = [], nor = [], uv = []; const byTag = {};
  const addV = (x, y, z, nx, ny, nz) => { pos.push(x, y, z); nor.push(nx, ny, nz); uv.push(x / uvW + 0.5, y / uvH + 0.5); return pos.length / 3 - 1; };
  const mk = (fn) => { const r = []; for (let i = 0; i < N; i++) r.push(addV(...fn(i))); return r; };
  const tri = (tag, a, b, c) => { (byTag[tag] || (byTag[tag] = [])).push(a, b, c); };
  const band = (tag, A, B) => { for (let i = 0; i < N; i++) { const i1 = (i + 1) % N; tri(tag, A[i], B[i], A[i1]); tri(tag, A[i1], B[i], B[i1]); } };
  const half = T / 2 - rr; if (half < 1e-5) throw new Error('slab: thickness must exceed twice the edge radius');
  const Cf = addV(0, 0, T / 2 + pillow, 0, 0, 1); let prev = null; const caps = [];
  for (let k = 1; k <= capRings; k++) { const s = k / capRings; const ring = mk((i) => { const qx = pts[i][0] - rr * nrm[i][0], qy = pts[i][1] - rr * nrm[i][1]; const ql = Math.hypot(qx, qy) || 1;
      const sl = 1 - s * s; const k2 = pillow ? 4 * pillow * s * sl / ql : 0; const nx = k2 * qx / ql, ny = k2 * qy / ql; const nl = Math.hypot(nx, ny, 1);
      return [qx * s, qy * s, T / 2 + pillow * sl * sl, nx / nl, ny / nl, 1 / nl]; }); caps.push(ring); }
  for (let i = 0; i < N; i++) tri('fcap', Cf, caps[0][i], caps[0][(i + 1) % N]);
  for (let k = 1; k < capRings; k++) band('fcap', caps[k - 1], caps[k]);
  prev = caps[capRings - 1];
  for (let m = 1; m <= quarter; m++) { const phi = Math.PI / 2 * (1 - m / quarter); const c = Math.cos(phi), s = Math.sin(phi);
    const ring = mk((i) => [pts[i][0] + nrm[i][0] * rr * (c - 1), pts[i][1] + nrm[i][1] * rr * (c - 1), half + rr * s, c * nrm[i][0], c * nrm[i][1], s]); band('fq', prev, ring); prev = ring; }
  { const ring = mk((i) => [pts[i][0], pts[i][1], -half, nrm[i][0], nrm[i][1], 0]); band('side', prev, ring); prev = ring; }
  for (let m = 1; m <= quarter; m++) { const phi = -Math.PI / 2 * (m / quarter); const c = Math.cos(phi), s = Math.sin(phi);
    const ring = mk((i) => [pts[i][0] + nrm[i][0] * rr * (c - 1), pts[i][1] + nrm[i][1] * rr * (c - 1), -half + rr * s, c * nrm[i][0], c * nrm[i][1], s]); band('bq', prev, ring); prev = ring; }
  const Cb = addV(0, 0, -T / 2, 0, 0, -1); for (let i = 0; i < N; i++) tri('bcap', prev[i], Cb, prev[(i + 1) % N]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const all = []; groups.forEach((tags, mi) => { const start = all.length; tags.forEach((t) => { if (byTag[t]) all.push(...byTag[t]); }); g.addGroup(start, all.length - start, mi); }); g.setIndex(all); return g;
}

// =====================================================================================================================
// the app-icon tile
// =====================================================================================================================
const tileGeoCache = new Map(); const tileTexCache = new Map();
function iconTexture(id) {
  if (tileTexCache.has(id)) return tileTexCache.get(id);
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d'); paintIcon(g, id, 1024);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; tileTexCache.set(id, t); return t;
}
export function buildIconTile(id, { size = 0.12 } = {}) {
  const app = appById(id); if (!app) throw new Error('unknown app ' + id); const A = AURA[id] || { light: app.color, rim: app.color };
  const key = size.toFixed(5); let geo = tileGeoCache.get(key);
  if (!geo) { geo = slabGeometry(squircleContour(size), { T: 0.2 * size, rr: 0.075 * size, quarter: 7, capRings: 5, pillow: 0.012 * size, uvW: size, uvH: size, groups: [['fcap', 'fq', 'side'], ['bq', 'bcap']] }); tileGeoCache.set(key, geo); }
  const map = iconTexture(id);
  const front = toy.plastic(0xffffff, { rough: 0.3, coat: 1, coatRough: 0.05, sheen: 0 }); front.map = map; front.emissive = new THREE.Color(0xffffff); front.emissiveMap = map; front.emissiveIntensity = 0.2;
  const back = toy.plastic(col(A.rim), { rough: 0.34, coat: 1, coatRough: 0.06, sheen: 0.1 }); back.emissive = col(A.rim); back.emissiveIntensity = 0.12;
  const slab = new THREE.Mesh(geo, [front, back]); slab.castShadow = true; slab.receiveShadow = true; slab.name = 'slab';
  const tile = new THREE.Group(); tile.name = 'tile_' + id; tile.add(slab);
  tile.userData = { id, name: app.name, sub: app.sub, color: col(A.light), size, setGlow: (k) => { front.emissiveIntensity = 0.2 * k; back.emissiveIntensity = 0.12 * k; } };
  return tile;
}

// =====================================================================================================================
// camera-facing billboards (name labels, light halos): the quad is built in view space, so no parent rotation matters
// =====================================================================================================================
const BB_VERT = /* glsl */`
  uniform vec2 uSize; varying vec2 vUv; varying float vFade;
  void main() {
    vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); float sc = length(modelMatrix[0].xyz);
    vec4 p = c + vec4(position.xy * uSize * sc, 0.0, 0.0);
    vFade = smoothstep(0.12, 0.4, -c.z); vUv = uv; gl_Position = projectionMatrix * p;
  }`;
function labelTexture(app) {
  const W = 768, H = 240; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = 'rgba(0,0,0,0.7)'; g.shadowBlur = 16; g.shadowOffsetY = 3;
  let fs = 92; g.font = `600 ${fs}px ${FONT}`; while (g.measureText(app.name).width > W - 60 && fs > 40) { fs -= 4; g.font = `600 ${fs}px ${FONT}`; }
  g.fillStyle = '#ffffff'; g.fillText(app.name, W / 2, 92);
  let fs2 = 52; g.font = `500 ${fs2}px ${FONT}`; while (g.measureText(app.sub).width > W - 60 && fs2 > 28) { fs2 -= 4; g.font = `500 ${fs2}px ${FONT}`; }
  g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillText(app.sub, W / 2, 168);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t;
}
export function buildIconLabel(id, { width = 0.2 } = {}) {
  const app = appById(id); const m = new THREE.ShaderMaterial({
    uniforms: { uSize: { value: new THREE.Vector2(width, width * 240 / 768) }, uMap: { value: labelTexture(app) }, uOpacity: { value: 1 } },
    vertexShader: BB_VERT,
    fragmentShader: /* glsl */`uniform sampler2D uMap; uniform float uOpacity; varying vec2 vUv; varying float vFade;
      void main() { vec4 t = texture2D(uMap, vUv); gl_FragColor = vec4(t.rgb, t.a * uOpacity * vFade); if (gl_FragColor.a < 0.003) discard; }`,
    transparent: true, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m); mesh.frustumCulled = false; mesh.renderOrder = 12; mesh.castShadow = false; mesh.receiveShadow = false; mesh.name = 'label_' + id;
  mesh.userData = { id, noBatch: true, setOpacity: (k) => { m.uniforms.uOpacity.value = k; mesh.visible = k > 0.003; } };
  return mesh;
}

// =====================================================================================================================
// the aura: a point light (no shadow) and a soft additive halo
// =====================================================================================================================
export function buildAuraLight(color, { intensity = 3.2, distance = 2.5, halo = 0.34, haloGain = 0.9 } = {}) {
  const c = col(color); const grp = new THREE.Group(); grp.name = 'aura';
  const light = new THREE.PointLight(c, intensity, distance, 2); light.castShadow = false; light.position.set(0, 0, 0); /* at the tile's centre: inside the slab, so it never over-lights its own face */ grp.add(light);
  const m = new THREE.ShaderMaterial({
    uniforms: { uSize: { value: new THREE.Vector2(halo, halo) }, uColor: { value: new THREE.Vector3(c.r, c.g, c.b) }, uGain: { value: haloGain } },
    vertexShader: BB_VERT,
    fragmentShader: /* glsl */`uniform vec3 uColor; uniform float uGain; varying vec2 vUv; varying float vFade;
      void main() { float d = length(vUv - 0.5) * 2.0; float f = clamp(1.0 - d, 0.0, 1.0); float a = f * f * f * 0.75 + exp(-d * d * 9.0) * 0.5 * f; a *= vFade;
        gl_FragColor = vec4(uColor * uGain, a); if (a < 0.002) discard; }`,
    transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor });
  const sprite = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m); sprite.frustumCulled = false; sprite.renderOrder = 11; sprite.position.set(0, 0, -0.02); sprite.castShadow = false; sprite.receiveShadow = false; sprite.userData.noBatch = true; grp.add(sprite);
  grp.userData = { color: c, light, sprite, base: intensity, setStrength: (k) => { light.intensity = intensity * k; m.uniforms.uGain.value = haloGain * k; sprite.visible = k > 0.002; light.visible = k > 0.002; } };
  grp.setStrength = grp.userData.setStrength; return grp;
}

// =====================================================================================================================
// the ring logo in 3D
// =====================================================================================================================
export function buildRingLogo({ radius = 0.5, dot = 0.12 } = {}) {
  const grp = new THREE.Group(); grp.name = 'ringlogo'; const dots = [];
  const sphereGeo = new THREE.SphereGeometry(dot / 2, 32, 20);
  const cubeGeo = slabGeometry(rrectContour(dot * 0.82, dot * 0.82, dot * 0.2, 6), { T: dot * 0.82, rr: dot * 0.18, quarter: 5, capRings: 1, uvW: dot, uvH: dot, groups: [['fcap', 'fq', 'side', 'bq', 'bcap']] });
  for (let i = 0; i < 16; i++) {
    const th = (i / 16) * TAU; let m;
    if (i === RING_SQUARE_INDEX) { const mat = toy.plastic(COL.ink, { rough: 0.3, coat: 1, coatRough: 0.05 }); mat.emissive = new THREE.Color(0x303036); mat.emissiveIntensity = 0.25; m = new THREE.Mesh(cubeGeo, mat); m.rotation.z = -th + 0.2; }
    else { const c = col(RING_DOT_COLORS[i]); const mat = toy.plastic(c, { rough: 0.28, coat: 1, coatRough: 0.05 }); mat.emissive = c.clone(); mat.emissiveIntensity = 0.75; m = new THREE.Mesh(sphereGeo, mat); }
    m.position.set(radius * Math.sin(th), radius * Math.cos(th), 0); m.castShadow = true; m.receiveShadow = true; m.name = 'dot' + i; grp.add(m); dots.push(m);
  }
  grp.userData = { dots, radius, dot, colors: RING_DOT_COLORS.slice(), squareIndex: RING_SQUARE_INDEX, setGlow: (k) => { dots.forEach((d, i) => { d.material.emissiveIntensity = (i === RING_SQUARE_INDEX ? 0.25 : 0.75) * k; }); } };
  return grp;
}

// =====================================================================================================================
// the web platforms: floating glass browser windows with an emissive UI (3:2)
// =====================================================================================================================
const PW = 1536, PH = 1024; /* UI canvas */
const INK = '#1d1d1f', GREY = '#6e6e73';
const txt = (g, s, x, y, size, weight = 400, color = INK, align = 'left', ls = 0) => { g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic'; try { g.letterSpacing = `${ls}px`; } catch (e) { /* older canvas */ } g.fillText(s, x, y); try { g.letterSpacing = '0px'; } catch (e) { /* older canvas */ } };
const rrp = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : (g.moveTo(x + r, y), g.arcTo(x + w, y, x + w, y + h, r), g.arcTo(x + w, y + h, x, y + h, r), g.arcTo(x, y + h, x, y, r), g.arcTo(x, y, x + w, y, r), g.closePath()); };
const lg = (g, x0, y0, x1, y1, stops) => { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; };
const dsc = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, TAU); };

function chrome(g, url, accent) {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, PW, PH);
  g.fillStyle = '#eceef3'; g.fillRect(0, 0, PW, 96);
  g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(0, 95, PW, 2);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { g.fillStyle = c; dsc(g, 56 + i * 46, 48, 14); g.fill(); });
  g.fillStyle = '#ffffff'; rrp(g, 230, 20, 1076, 56, 28); g.fill(); g.strokeStyle = '#d4d7df'; g.lineWidth = 2; g.stroke();
  g.fillStyle = accent; dsc(g, 276, 48, 9); g.fill();
  txt(g, url, 304, 60, 32, 500, '#4a4d57');
  g.strokeStyle = '#a0a4b0'; g.lineWidth = 4; g.lineCap = 'round'; for (const dy of [-10, 0, 10]) { g.beginPath(); g.moveTo(1432, 48 + dy); g.lineTo(1476, 48 + dy); g.stroke(); }
}
function uiImmobilienbutler(g, P) {
  chrome(g, P.url, P.color); g.fillStyle = '#f5f5fa'; g.fillRect(0, 97, PW, PH - 97);
  txt(g, 'Willkommen, Stefan', 64, 196, 70, 700, INK, 'left', -1.2); txt(g, 'Dein Überblick für heute', 64, 244, 30, 400, GREY);
  g.fillStyle = P.color; rrp(g, 1196, 150, 276, 66, 33); g.fill(); txt(g, '+ Neuer Beleg', 1334, 194, 29, 600, '#fff', 'center');
  const kp = [['LIEGENSCHAFTEN', '14', false], ['MIETVERTRÄGE', '37', false], ['BELEGE MONAT', '23', false], ['BANK PRÜFEN', '4', true]]; const tw = 334, gap = 24;
  kp.forEach(([l, v, hot], i) => { const x = 64 + i * (tw + gap), y = 278;
    g.save(); g.shadowColor = 'rgba(40,40,90,0.12)'; g.shadowBlur = 24; g.shadowOffsetY = 8; g.fillStyle = hot ? P.color : '#fff'; rrp(g, x, y, tw, 196, 28); g.fill(); g.restore();
    txt(g, l, x + 28, y + 56, 23, 650, hot ? 'rgba(255,255,255,0.85)' : GREY, 'left', 1.4); txt(g, v, x + 28, y + 160, 108, 750, hot ? '#fff' : INK, 'left', -3);
    if (!hot) { g.fillStyle = P.color + '22'; rrp(g, x + tw - 90, y + 110, 62, 62, 18); g.fill(); g.fillStyle = P.color; rrp(g, x + tw - 74, y + 128, 30, 26, 6); g.fill(); } });
  g.save(); g.shadowColor = 'rgba(40,40,90,0.12)'; g.shadowBlur = 24; g.shadowOffsetY = 8; g.fillStyle = '#fff'; rrp(g, 64, 506, 1408, 470, 28); g.fill(); g.restore();
  txt(g, 'Mieteingänge — Soll vs. Eingang', 100, 574, 40, 700, INK, 'left', -0.6);
  g.fillStyle = '#cbc9f4'; rrp(g, 1100, 540, 26, 26, 6); g.fill(); txt(g, 'Soll', 1138, 563, 27, 500, GREY); g.fillStyle = P.color; rrp(g, 1226, 540, 26, 26, 6); g.fill(); txt(g, 'Eingang', 1264, 563, 27, 500, GREY);
  const x0 = 170, x1 = 1440, y0 = 910, y1 = 628; const soll = [18.4, 18.4, 18.9, 18.9, 19.2, 19.2], ein = [18.4, 17.9, 18.9, 18.2, 19.2, 16.1], mon = ['Dez', 'Jan', 'Feb', 'Mär', 'Apr', 'Mai'];
  for (let k = 0; k <= 4; k++) { const y = y0 - (y0 - y1) * k / 4; g.strokeStyle = k ? '#e8e8f0' : '#cfcfdb'; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke(); txt(g, k ? `${k * 5} T€` : '0', x0 - 18, y + 9, 24, 500, GREY, 'right'); }
  const gw = (x1 - x0) / 6;
  mon.forEach((m, i) => { const cx = x0 + gw * (i + 0.5); const hs = (soll[i] / 20) * (y0 - y1), he = (ein[i] / 20) * (y0 - y1);
    g.fillStyle = '#cbc9f4'; rrp(g, cx - 66, y0 - hs, 62, hs, 10); g.fill(); g.fillStyle = P.color; rrp(g, cx + 4, y0 - he, 62, he, 10); g.fill(); txt(g, m, cx, y0 + 40, 28, 600, GREY, 'center'); });
}
function uiCertx(g, P) {
  chrome(g, P.url, P.color); g.fillStyle = '#f3f7f7'; g.fillRect(0, 97, PW, PH - 97);
  g.fillStyle = P.color; rrp(g, 48, 118, 50, 50, 14); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 6; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(60, 144); g.lineTo(70, 154); g.lineTo(88, 130); g.stroke();
  txt(g, 'CertX', 114, 156, 40, 750, INK, 'left', -0.8); ['Drawing', 'Balloons', 'Inspection sheet'].forEach((s, i) => { txt(g, s, 330 + [0, 190, 400][i], 154, 27, i === 2 ? 700 : 500, i === 2 ? P.color : GREY); });
  /* the drawing card */
  g.save(); g.shadowColor = 'rgba(0,60,60,0.14)'; g.shadowBlur = 24; g.shadowOffsetY = 8; g.fillStyle = '#ffffff'; rrp(g, 48, 196, 920, 784, 26); g.fill(); g.restore();
  g.save(); rrp(g, 48, 196, 920, 784, 26); g.clip(); g.strokeStyle = '#e4efef'; g.lineWidth = 1.5; for (let x = 48; x < 968; x += 46) { g.beginPath(); g.moveTo(x, 196); g.lineTo(x, 980); g.stroke(); } for (let y = 196; y < 980; y += 46) { g.beginPath(); g.moveTo(48, y); g.lineTo(968, y); g.stroke(); } g.restore();
  const CY = 560; const prof = [[150, 140], [235, 140], [235, 88], [300, 88], [300, 72], [640, 72], [640, 52], [770, 52], [770, 36], [838, 36], [852, 22]];
  const outline = () => { g.beginPath(); g.moveTo(prof[0][0], CY - prof[0][1]); prof.forEach(([x, h]) => g.lineTo(x, CY - h)); g.lineTo(852, CY + 22); for (let i = prof.length - 1; i >= 0; i--) g.lineTo(prof[i][0], CY + prof[i][1]); g.closePath(); };
  outline(); g.fillStyle = lg(g, 0, CY - 140, 0, CY + 140, [[0, '#f5f8fa'], [0.5, '#dfe7ec'], [1, '#f0f4f7']]); g.fill(); g.strokeStyle = INK; g.lineWidth = 5; g.lineJoin = 'round'; g.stroke();
  g.strokeStyle = '#6e7b85'; g.lineWidth = 2.5; for (const x of [235, 300, 640, 770]) { g.beginPath(); g.moveTo(x, CY - 70); g.lineTo(x, CY + 70); g.stroke(); }
  g.setLineDash([10, 7]); g.strokeStyle = '#6e7b85'; for (const dy of [-104, 104]) { g.beginPath(); g.moveTo(150, CY + dy); g.lineTo(235, CY + dy); g.stroke(); } g.setLineDash([]);
  g.setLineDash([34, 8, 6, 8]); g.strokeStyle = P.color; g.lineWidth = 3; g.beginPath(); g.moveTo(110, CY); g.lineTo(892, CY); g.stroke(); g.setLineDash([]);
  /* dimensions */
  const dimH = (xa, xb, y, label, ey0, ey1) => { g.strokeStyle = '#444b52'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(xa, ey0); g.lineTo(xa, y + 14); g.moveTo(xb, ey1); g.lineTo(xb, y + 14); g.moveTo(xa, y); g.lineTo(xb, y); g.stroke();
    g.fillStyle = '#444b52'; for (const [x, d] of [[xa, 1], [xb, -1]]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 22 * d, y - 7); g.lineTo(x + 22 * d, y + 7); g.fill(); } txt(g, label, (xa + xb) / 2, y - 12, 30, 600, INK, 'center'); };
  dimH(150, 852, CY + 215, '310', CY + 150, CY + 30); dimH(300, 640, CY + 150, '170', CY + 80, CY + 80);
  g.strokeStyle = '#444b52'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(112, CY - 140); g.lineTo(112, CY + 140); g.moveTo(150, CY - 140); g.lineTo(100, CY - 140); g.moveTo(150, CY + 140); g.lineTo(100, CY + 140); g.stroke();
  g.fillStyle = '#444b52'; for (const [y, d] of [[CY - 140, 1], [CY + 140, -1]]) { g.beginPath(); g.moveTo(112, y); g.lineTo(105, y + 22 * d); g.lineTo(119, y + 22 * d); g.fill(); }
  g.save(); g.translate(86, CY); g.rotate(-Math.PI / 2); txt(g, 'Ø 100', 0, 0, 28, 600, INK, 'center'); g.restore();
  /* the balloons */
  const bal = [[192, 296, 192, CY - 140], [268, 340, 268, CY - 88], [470, 340, 470, CY - 72], [705, 340, 705, CY - 52], [812, 296, 812, CY - 36], [560, CY + 290, 560, CY + 215]];
  bal.forEach(([x, y, fx, fy], i) => { g.strokeStyle = P.color; g.lineWidth = 3.5; g.beginPath(); g.moveTo(x, y + (y < CY ? 28 : -28)); g.lineTo(fx, fy); g.stroke(); g.fillStyle = P.color; dsc(g, fx, fy, 6); g.fill();
    g.save(); g.shadowColor = 'rgba(15,157,138,0.45)'; g.shadowBlur = 14; g.fillStyle = P.color; dsc(g, x, y, 30); g.fill(); g.restore(); txt(g, String(i + 1), x, y + 11, 33, 750, '#fff', 'center'); });
  /* the inspection table */
  g.save(); g.shadowColor = 'rgba(0,60,60,0.14)'; g.shadowBlur = 24; g.shadowOffsetY = 8; g.fillStyle = '#ffffff'; rrp(g, 992, 196, 496, 784, 26); g.fill(); g.restore();
  txt(g, 'Inspection sheet', 1022, 252, 36, 700, INK, 'left', -0.6); txt(g, 'Part FS-0412 · Rev B', 1022, 288, 24, 400, GREY);
  g.fillStyle = '#e3f4f1'; rrp(g, 1014, 312, 452, 52, 12); g.fill(); txt(g, '#', 1034, 346, 23, 700, P.color); txt(g, 'Characteristic', 1082, 346, 23, 700, P.color); txt(g, 'Nominal', 1352, 346, 23, 700, P.color, 'right'); txt(g, 'Tol.', 1448, 346, 23, 700, P.color, 'right');
  const rows = [['Flange Ø', '100.0', '±0.1'], ['Neck Ø', '64.0', '±0.05'], ['Shaft Ø h6', '48.0', '−0.016'], ['Step Ø', '36.0', '±0.05'], ['Tip chamfer', '1.5×45°', '±0.2'], ['Total length', '310', '±0.2']];
  rows.forEach((r, i) => { const y = 376 + i * 90; g.strokeStyle = '#e6ecec'; g.lineWidth = 2; g.beginPath(); g.moveTo(1022, y + 86); g.lineTo(1458, y + 86); g.stroke();
    g.fillStyle = P.color; dsc(g, 1044, y + 40, 20); g.fill(); txt(g, String(i + 1), 1044, y + 49, 24, 750, '#fff', 'center'); txt(g, r[0], 1082, y + 48, 27, 550, INK); txt(g, r[1], 1352, y + 48, 27, 650, INK, 'right'); txt(g, r[2], 1448, y + 48, 25, 500, GREY, 'right'); });
  g.fillStyle = '#e1f6e9'; rrp(g, 1014, 924, 452, 42, 21); g.fill(); txt(g, '6 of 6 characteristics extracted', 1240, 953, 23, 650, '#1f8f4d', 'center');
}
function uiSteelxweb(g, P) {
  chrome(g, P.url, P.color); g.fillStyle = '#f4f6f9'; g.fillRect(0, 97, PW, PH - 97);
  g.fillStyle = P.color; rrp(g, 48, 118, 50, 50, 14); g.fill(); txt(g, 'S', 73, 156, 34, 800, '#fff', 'center'); txt(g, 'SteelX', 114, 156, 40, 750, INK, 'left', -0.8); txt(g, 'Photo audit', 330, 154, 27, 700, P.color); txt(g, 'Bundles', 500, 154, 27, 500, GREY); txt(g, 'History', 636, 154, 27, 500, GREY);
  /* the photo */
  g.save(); g.shadowColor = 'rgba(20,40,70,0.25)'; g.shadowBlur = 24; g.shadowOffsetY = 8; rrp(g, 48, 196, 936, 784, 26); g.fillStyle = '#20252b'; g.fill(); g.restore();
  g.save(); rrp(g, 48, 196, 936, 784, 26); g.clip();
  g.fillStyle = lg(g, 0, 196, 0, 980, [[0, '#4a5058'], [0.5, '#2c3138'], [1, '#15181c']]); g.fillRect(48, 196, 936, 784);
  g.fillStyle = 'rgba(255,255,255,0.05)'; for (let i = 0; i < 6; i++) g.fillRect(48, 196 + i * 140, 936, 3);
  const R = 49, cx = 516, cy = 588; const cells = []; for (let q = -4; q <= 4; q++) for (let r = -4; r <= 4; r++) { if (Math.abs(q + r) > 4) continue; cells.push([cx + R * 2 * (q + r / 2), cy + R * Math.sqrt(3) * r, q, r]); }
  const cand = new Set(['-2,3', '1,-3', '3,0']);
  for (const [x, y] of cells) tubeEnd(g, x, y, R * 0.98);
  for (const [x, y, q, r] of cells) { if (cand.has(q + ',' + r)) { g.strokeStyle = '#ffb020'; g.lineWidth = 9; dsc(g, x, y, R * 0.98); g.stroke(); g.fillStyle = 'rgba(255,176,32,0.92)'; dsc(g, x, y, R * 0.34); g.fill(); txt(g, '?', x, y + 11, 30, 800, '#3a2400', 'center'); }
    else { g.fillStyle = 'rgba(32,200,96,0.95)'; dsc(g, x, y, R * 0.36); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 6; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(x - 10, y + 1); g.lineTo(x - 3, y + 9); g.lineTo(x + 11, y - 8); g.stroke(); } }
  g.restore();
  g.fillStyle = 'rgba(0,0,0,0.55)'; rrp(g, 74, 222, 330, 54, 27); g.fill(); txt(g, 'Photo 2 of 3 · 61 tubes', 239, 258, 25, 600, '#fff', 'center');
  /* the counter */
  g.save(); g.shadowColor = 'rgba(20,40,70,0.16)'; g.shadowBlur = 24; g.shadowOffsetY = 8; g.fillStyle = '#fff'; rrp(g, 1012, 196, 476, 784, 26); g.fill(); g.restore();
  txt(g, 'TOTAL COUNT', 1050, 266, 24, 700, GREY, 'left', 2); txt(g, '127', 1048, 470, 250, 800, INK, 'left', -10); txt(g, 'tubes', 1054, 548, 70, 600, P.color, 'left', -1);
  g.fillStyle = '#20c860'; dsc(g, 1062, 632, 12); g.fill(); txt(g, '58 confirmed in this photo', 1090, 642, 28, 500, INK); g.fillStyle = '#ffb020'; dsc(g, 1062, 686, 12); g.fill(); txt(g, '3 candidates to review', 1090, 696, 28, 500, INK);
  g.fillStyle = '#e8eef5'; rrp(g, 1050, 752, 400, 14, 7); g.fill(); g.fillStyle = P.color; rrp(g, 1050, 752, 268, 14, 7); g.fill();
  g.fillStyle = P.color; rrp(g, 1050, 830, 400, 92, 46); g.fill(); txt(g, 'Confirm count', 1250, 890, 34, 700, '#fff', 'center');
}
function uiWorkspace(g, P) {
  chrome(g, P.url, '#1d1d1f'); g.fillStyle = '#f5f5f7'; g.fillRect(0, 97, PW, PH - 97);
  g.fillStyle = '#fff'; g.fillRect(0, 97, PW, 78); g.fillStyle = '#e4e4e8'; g.fillRect(0, 175, PW, 2);
  drawRingLogo(g, 80, 136, 22, { dot: 9, ink: INK }); txt(g, 'Siyaya Digital', 118, 148, 30, 700, INK, 'left', -0.4); ['Apps', 'Platforms', 'Contact'].forEach((s, i) => txt(g, s, 1100 + i * 140, 146, 26, 500, GREY));
  txt(g, 'Siyaya Workspace', 64, 300, 96, 750, INK, 'left', -3); txt(g, 'Business', 68, 366, 52, 600, GREY, 'left', -0.8);
  g.fillStyle = '#eaf3ff'; rrp(g, 330, 322, 250, 56, 28); g.fill(); txt(g, 'One login for all', 455, 360, 25, 650, '#0071e3', 'center');
  const tiles = [['SteelX', 'Tube counting & inventory', 'steelx'], ['CertX', 'Drawing → inspection sheet', 'certx'], ['Talk to us', 'Business enquiries & volume licensing', 'talk']];
  tiles.forEach(([t, sub, ic], i) => { const x = 64 + i * 484, y = 430, w = 440, h = 520;
    g.save(); g.shadowColor = 'rgba(0,0,0,0.12)'; g.shadowBlur = 30; g.shadowOffsetY = 12; g.fillStyle = '#fff'; rrp(g, x, y, w, h, 40); g.fill(); g.restore();
    const ix = x + 40, iy = y + 42, is = 140;
    if (ic === 'steelx') drawIcon(g, 'steelx', ix, iy, is);
    else if (ic === 'certx') { squirclePath(g, ix, iy, is); g.fillStyle = lg(g, ix, iy, ix + is, iy + is, [[0, '#17bfa8'], [1, '#0a7d70']]); g.fill();
      g.fillStyle = '#fff'; rrp(g, ix + 40, iy + 28, 60, 84, 10); g.fill(); g.strokeStyle = '#0f9d8a'; g.lineWidth = 6; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(ix + 54, iy + 82); g.lineTo(ix + 66, iy + 94); g.lineTo(ix + 88, iy + 64); g.stroke();
      g.strokeStyle = 'rgba(15,157,138,0.5)'; g.lineWidth = 5; g.beginPath(); g.moveTo(ix + 54, iy + 48); g.lineTo(ix + 86, iy + 48); g.stroke(); }
    else { squirclePath(g, ix, iy, is); g.fillStyle = lg(g, ix, iy, ix, iy + is, [[0, '#2c2c30'], [1, '#101012']]); g.fill(); drawRingLogo(g, ix + is / 2, iy + is / 2, 40, { dot: 15, ink: '#f5f5f7' }); }
    txt(g, t, x + 40, y + 262, 60, 750, INK, 'left', -1.4);
    const words = sub.split(' '); let line = '', ly = y + 322; g.font = `400 36px ${FONT}`; for (const wd of words) { const tst = line ? line + ' ' + wd : wd; if (g.measureText(tst).width > w - 80 && line) { txt(g, line, x + 40, ly, 36, 400, GREY); line = wd; ly += 48; } else line = tst; } txt(g, line, x + 40, ly, 36, 400, GREY);
    txt(g, 'Open  →', x + 40, y + h - 46, 34, 600, '#0071e3'); });
}
const UI = { immobilienbutler: uiImmobilienbutler, certx: uiCertx, steelxweb: uiSteelxweb, workspace: uiWorkspace };
const panelGeoCache = new Map();
// The panel's look (v21 round 1 fix, FAILURE_MODES 235): the milky white glass vanished on the pearl sky inside the website and read as a
// sticky note in front of the warm room window. Now: a deep ink-navy glass body (tinted a touch towards the panel's colour), a coloured
// rim of 2.6 % of the width with a thin ink bezel between it and the UI, and a soft outer glow in the panel's colour that has a hole where
// the panel is (so it never tints the UI). Rim and glow are not tone mapped, so the hue stays exact on a bright and on a dark background.
// the rim/glow colour of each platform (the workspace's own accent is near-black ink, which would give a black rim)
const PANEL_RIM_COLOR = { immobilienbutler: '#6a6aff', certx: '#12b39c', steelxweb: '#2f8fe8', workspace: '#a05cff' };
const PANEL_UI_K = 0.94, PANEL_RIM_FRAC = 0.026, PANEL_BEZEL_FRAC = 0.004, PANEL_GLOW_SCALE = 1.3;
const rrSub = (g, x, y, w, h, r) => { g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
function panelRimTexture(accentHex) {
  const c = document.createElement('canvas'); c.width = PW; c.height = PH; const g = c.getContext('2d'); g.clearRect(0, 0, PW, PH);
  const R = PW * 0.045, rim = PW * PANEL_RIM_FRAC, bez = PW * PANEL_BEZEL_FRAC, ui = PW * (1 - PANEL_UI_K) / 2; /* the UI plane starts at 3 % */
  const light = col(accentHex).lerp(new THREE.Color(0xffffff), 0.45).getStyle(), deep = col(accentHex).multiplyScalar(0.78).getStyle();
  // the coloured band: outer rounded rectangle minus the inner one (even-odd), a gradient from a light top-left to the deeper colour
  g.beginPath(); rrSub(g, 0, 0, PW, PH, R); rrSub(g, rim, rim, PW - 2 * rim, PH - 2 * rim, Math.max(4, R - rim)); g.fillStyle = lg(g, 0, 0, PW, PH, [[0, light], [0.45, accentHex], [1, deep]]); g.fill('evenodd');
  // a thin bright line on the very edge (the glass lip), and the dark ink bezel between the band and the UI
  g.beginPath(); rrSub(g, 1.5, 1.5, PW - 3, PH - 3, R - 1.5); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.stroke();
  g.beginPath(); rrSub(g, rim, rim, PW - 2 * rim, PH - 2 * rim, Math.max(4, R - rim)); rrSub(g, ui - 1, ui - 1, PW - 2 * (ui - 1), PH - 2 * (ui - 1), Math.max(4, 44 * PANEL_UI_K)); g.fillStyle = '#141a38'; g.fill('evenodd');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true; return t;
}
function panelGlowTexture(accentHex) {
  const K = PANEL_GLOW_SCALE, W = 1024, H = Math.round(W * 2 / 3); const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.clearRect(0, 0, W, H);
  const pw = W / K, ph = H / K, ox = (W - pw) / 2, oy = (H - ph) / 2, r = pw * 0.045; const OFF = 6000;
  g.save(); g.shadowColor = accentHex; g.shadowBlur = 56; g.shadowOffsetX = OFF; g.fillStyle = accentHex; for (let k = 0; k < 3; k++) { g.beginPath(); rrSub(g, ox - OFF, oy, pw, ph, r); g.fill(); } g.restore();
  g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); rrSub(g, ox + 1, oy + 1, pw - 2, ph - 2, r); g.fillStyle = '#000'; g.fill(); g.restore(); /* a hole where the panel is */
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
export function buildPlatformPanel(id, { width = 0.40 } = {}) {
  const P = PLATFORMS.find((p) => p.id === id); if (!P) throw new Error('unknown platform ' + id);
  const W = width, H = width * 2 / 3, T = 0.006; const key = W.toFixed(5); let geo = panelGeoCache.get(key);
  if (!geo) { geo = slabGeometry(rrectContour(W, H, W * 0.045, 8), { T, rr: 0.0024, quarter: 4, capRings: 1, uvW: W, uvH: H, groups: [['fcap', 'bcap'], ['fq', 'side', 'bq']] }); panelGeoCache.set(key, geo); }
  const rimHex = PANEL_RIM_COLOR[id] || P.color; const accent = col(rimHex); const ink = new THREE.Color(0x1c2240).lerp(accent, 0.14);
  // the body: deep ink glass (mostly opaque so a bright sky behind cannot wash it out), a little of the panel's colour in its emission so it never goes dead black in the night room
  const glass = new THREE.MeshPhysicalMaterial({ color: ink, roughness: 0.3, metalness: 0, transparent: true, opacity: 0.88, clearcoat: 0.6, clearcoatRoughness: 0.2, emissive: accent.clone().multiplyScalar(0.5), emissiveIntensity: 0.3, depthWrite: false, envMapIntensity: 0.35 });
  const rim = new THREE.MeshPhysicalMaterial({ color: accent.clone().lerp(new THREE.Color(0xffffff), 0.2), roughness: 0.25, metalness: 0, transparent: true, opacity: 1, clearcoat: 1, clearcoatRoughness: 0.1, emissive: accent, emissiveIntensity: 0.85, depthWrite: false, envMapIntensity: 0.5 });
  const body = new THREE.Mesh(geo, [glass, rim]); body.name = 'glass'; body.castShadow = false; body.receiveShadow = false; body.userData.noBatch = true;
  const c = document.createElement('canvas'); c.width = PW; c.height = PH; const g = c.getContext('2d'); g.save(); rrp(g, 0, 0, PW, PH, 44); g.clip(); UI[id](g, P); g.restore();
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.needsUpdate = true;
  const uiMat = new THREE.MeshBasicMaterial({ map: tex, transparent: false, alphaTest: 0.5, toneMapped: true });
  const k = PANEL_UI_K; const ui = new THREE.Mesh(new THREE.PlaneGeometry(W * k, H * k), uiMat); ui.position.z = T / 2 + 0.0004; ui.name = 'ui'; ui.castShadow = false; ui.receiveShadow = false;
  // the coloured rim band on both faces (the back too: tiles and panels are seen from behind after he has passed them)
  const rimTex = panelRimTexture(rimHex); const frameMat = new THREE.MeshBasicMaterial({ map: rimTex, transparent: true, depthWrite: false, toneMapped: false });
  const frontGeo = new THREE.PlaneGeometry(W, H);
  const frameF = new THREE.Mesh(frontGeo, frameMat); frameF.position.z = T / 2 + 0.0002; frameF.name = 'rimFront';
  const frameB = new THREE.Mesh(frontGeo, frameMat); frameB.position.z = -T / 2 - 0.0002; frameB.rotation.y = Math.PI; frameB.name = 'rimBack';
  // the soft outer glow: a plane in the middle of the slab with a hole where the panel is
  const glowMat = new THREE.MeshBasicMaterial({ map: panelGlowTexture(rimHex), transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(W * PANEL_GLOW_SCALE, H * PANEL_GLOW_SCALE), glowMat); glow.name = 'outerGlow';
  [frameF, frameB, glow].forEach((m) => { m.castShadow = false; m.receiveShadow = false; m.userData.noBatch = true; });
  const panel = new THREE.Group(); panel.name = 'panel_' + id; panel.add(glow, body, frameF, frameB, ui);
  panel.userData = { id, name: P.name, kind: P.kind, url: P.url, color: col(P.color), rim: accent, width: W, height: H,
    setGlow: (v) => { uiMat.color.setScalar(v); glass.emissiveIntensity = 0.3 * v; rim.emissiveIntensity = 0.85 * v; frameMat.color.setScalar(0.85 + 0.3 * Math.min(v, 1.5)); glowMat.opacity = Math.min(1, 0.7 * v); glowMat.color.setScalar(Math.max(0.0, Math.min(v, 1.5)) * 0.9 + 0.1); glow.visible = v > 0.01; } };
  return panel;
}

export { APPS, PLATFORMS, appById };
