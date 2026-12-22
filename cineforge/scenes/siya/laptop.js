// SIYAYA DIGITAL — the laptop Siya uses. A toy laptop: cream clear-coated shell, chunky rounded charcoal keys, a round power
// button, a black glass bezel. Its screen is ONE shader (everything the screen does in the film): off / boot logo / wallpaper
// desktop / a portrait browser window growing from the dock / the website scrolling / the game / a swirl into a tunnel.
//
//   buildLaptop({ site, game }) -> { group, lid, setOpen(k), setPower(k), powerButton, trackpad, keys,
//                                    screen: { mesh, uniforms, set(state), pageRect(), pageToWorld(x, y), visibleToWorld(x, y) },
//                                    screenLight, glass }
// site = buildWebsite() result (tiles, tileH, overlap, cssW, cssH), game = buildGameView() texture.
// Everything is placed in WORLD coordinates from layout.js (the group sits at the origin).
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { mat } from '../../engine/materials.js';
import { canvasTex } from '../../engine/textures.js';
import { toy, COL } from './toy.js';
import { LAPTOP, HINGE, DESK } from './layout.js';
import * as ART from './iconart.js';
import { APPS, drawIcon, drawRingLogo, FONT } from './iconart.js';

// ---------------------------------------------------------------- numbers the film (and the lead) can rely on
const DISP = { w: LAPTOP.screen.w, h: LAPTOP.screen.h };           // display area 0.29 x 0.18125 m
const PAGE_H = 0.150, PAGE_W = PAGE_H * 9 / 16, BAR_H = 0.012;       // the portrait browser window: page area exactly 9:16
const WIN_H = PAGE_H + BAR_H;                                         // window height, centred on the display
const PAGE_TOP = WIN_H / 2 - BAR_H;                                   // display-y of the page's top edge (0.069)
const LID_GAP = 0.0032, PANE_Y = LID_GAP - 0.001, DISP_Y = PANE_Y - 0.0001, GLASS_Y = PANE_Y - 0.0003; // lid-local y (inner side = -y)
const LID_L = 0.2105;                                                 /* the lid is as deep as the base, so it covers the keys, trackpad and button when closed */
const DISP_Z = 0.0155 + DISP.h / 2;                                   // lid-local z of the display centre (bezel thicker at the bottom)
export const LAPTOP_METRICS = { DISP, PAGE_W, PAGE_H, BAR_H, WIN_H, PAGE_TOP, DISP_Z };

const lin = (hex) => { const c = new THREE.Color(hex); return new THREE.Vector3(c.r, c.g, c.b); };
const FALLBACK_RING = ['#2f6bff', '#4b5bff', '#6a4cff', '#8d3dff', '#b23be0', '#d43bb4', '#f03c86', '#ff4560', '#ff5a3c', '#ff7a2e', '#ff9a26', '#ffbe1f', '#d8cf2a', '#8fd14b', '#33c08a', '#1fa3c9'];
const RING = (ART.RING_DOT_COLORS && ART.RING_DOT_COLORS.length === 16) ? ART.RING_DOT_COLORS : FALLBACK_RING;
const RING_SQ = ART.RING_SQUARE_INDEX ?? 10;                          // the one dot that is a dark rounded square

// ---------------------------------------------------------------- geometry helpers
function rrShape(cx, cy, w, h, r, S = THREE.Shape) {
  const s = new S(); const x = cx - w / 2, y = cy - h / 2; r = Math.min(r, w / 2 - 1e-5, h / 2 - 1e-5);
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false); return s;
}
// a rounded slab lying in the XZ plane, top face +y, centred on the origin: w (x) by d (z) by t (y), outer edges rounded by b.
// holes: [{ cx, cz, w, d, r }] (relative to the centre; `circle: true` makes a round hole of radius w/2)
function plate(w, d, r, t, b, holes = [], seg = 5) {
  const sh = rrShape(0, 0, w - 2 * b, d - 2 * b, Math.max(r - b, 0.0008));
  holes.forEach((h) => { if (h.circle) { const p = new THREE.Path(); p.absarc(h.cx, -h.cz, h.w / 2, 0, Math.PI * 2, true); sh.holes.push(p); } else sh.holes.push(rrShape(h.cx, -h.cz, h.w, h.d, h.r, THREE.Path)); });
  const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(t - 2 * b, 1e-5), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: seg, curveSegments: 20, steps: 1 });
  g.translate(0, 0, -(t - 2 * b) / 2); g.rotateX(-Math.PI / 2); return toCreasedNormals(g, 0.55);
}
const M = (geo, material, x = 0, y = 0, z = 0, shadow = true) => { const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; return m; };

// ---------------------------------------------------------------- textures
function desktopTexture() { // wallpaper + menu bar + dock, 2048 x 1280 (16:10)
  return canvasTex(2048, 1280, (g, W, H) => {
    g.fillStyle = (() => { const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#0a1a56'); gr.addColorStop(0.5, '#33207a'); gr.addColorStop(1, '#2a0f4e'); return gr; })(); g.fillRect(0, 0, W, H);
    const glow = (x, y, r, c, a) => { const gr = g.createRadialGradient(x * W, y * H, 0, x * W, y * H, r * W); gr.addColorStop(0, c.replace('A', a)); gr.addColorStop(1, c.replace('A', 0)); g.fillStyle = gr; g.fillRect(0, 0, W, H); };
    glow(0.18, 0.32, 0.42, 'rgba(47,107,255,A)', 0.55); glow(0.62, 0.18, 0.38, 'rgba(138,61,255,A)', 0.5); glow(0.86, 0.62, 0.42, 'rgba(212,59,180,A)', 0.42); glow(0.4, 0.95, 0.38, 'rgba(255,122,46,A)', 0.22); glow(0.95, 0.1, 0.25, 'rgba(51,192,138,A)', 0.2); glow(0.05, 0.95, 0.3, 'rgba(31,163,201,A)', 0.25);
    // a few soft ribbons so the wallpaper is not a bare gradient
    g.save(); g.globalCompositeOperation = 'screen'; for (let i = 0; i < 4; i++) { g.strokeStyle = `rgba(${[120, 150, 255][i % 3]},${[140, 90, 120][i % 3]},255,0.07)`; g.lineWidth = 90 + i * 40; g.beginPath(); g.moveTo(-100, H * (0.25 + i * 0.2)); g.bezierCurveTo(W * 0.3, H * (0.05 + i * 0.2), W * 0.6, H * (0.6 + i * 0.1), W + 100, H * (0.3 + i * 0.15)); g.stroke(); } g.restore();
    // menu bar (4.5 mm = 32 px)
    g.fillStyle = 'rgba(10,10,30,0.38)'; g.fillRect(0, 0, W, 32); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, 31, W, 1);
    drawRingLogo(g, 30, 16, 7); g.fillStyle = 'rgba(255,255,255,0.92)'; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.font = `700 14px ${FONT}`; g.fillText('Siyaya', 52, 17); g.font = `500 14px ${FONT}`; ['File', 'Edit', 'View', 'Window', 'Help'].forEach((s, i) => g.fillText(s, 120 + i * 62, 17));
    g.textAlign = 'right'; g.fillText('Mon 9:41', W - 24, 17); g.fillStyle = 'rgba(255,255,255,0.8)'; g.beginPath(); g.arc(W - 128, 16, 5, 0, 7); g.fill(); g.fillRect(W - 112, 11, 14, 10);
    // dock (7 mm... 58 px tall, hugging the bottom edge)
    const n = APPS.length, ic = 40, gap = 10, pad = 10, dw = n * ic + (n - 1) * gap + pad * 2, dh = ic + 2 * 9, dx = (W - dw) / 2, dy = H - dh - 5;
    g.save(); g.shadowColor = 'rgba(0,0,20,0.4)'; g.shadowBlur = 24; g.shadowOffsetY = 4; g.fillStyle = 'rgba(255,255,255,0.2)'; g.beginPath(); g.roundRect(dx, dy, dw, dh, 20); g.fill(); g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1.5; g.beginPath(); g.roundRect(dx, dy, dw, dh, 20); g.stroke();
    APPS.forEach((a, i) => drawIcon(g, a.id, dx + pad + i * (ic + gap), dy + 9, ic));
    g.fillStyle = 'rgba(255,255,255,0.8)'; APPS.forEach((a, i) => { if (i === 0) { g.beginPath(); g.arc(dx + pad + ic / 2, dy + dh - 4, 2, 0, 7); g.fill(); } });
  });
}
function barTexture() { // the browser bar: traffic lights, address field with a lock and the address
  return canvasTex(1100, 156, (g, W, H) => {
    g.fillStyle = (() => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#f6f6f8'); gr.addColorStop(1, '#e6e6ea'); return gr; })(); g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(0, H - 3, W, 3);
    [['#ff5f57', 36], ['#febc2e', 76], ['#28c840', 116]].forEach(([c, x]) => { g.fillStyle = c; g.beginPath(); g.arc(x, H / 2 - 1, 13, 0, 7); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 1.5; g.stroke(); });
    g.fillStyle = '#fff'; g.beginPath(); g.roundRect(190, 30, 720, 90, 45); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.13)'; g.lineWidth = 2; g.stroke();
    g.font = `500 41px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = 'left'; const label = 'siyaya-digital.com', tw = g.measureText(label).width, x0 = 550 - (tw + 44) / 2;
    g.fillStyle = '#6e6e73'; g.beginPath(); g.roundRect(x0, 76, 26, 20, 4); g.fill(); g.strokeStyle = '#6e6e73'; g.lineWidth = 4.5; g.beginPath(); g.arc(x0 + 13, 74, 8.5, Math.PI, 0); g.stroke();
    g.fillStyle = '#1d1d1f'; g.fillText(label, x0 + 44, 75);
    g.fillStyle = '#86868b'; g.fillRect(1000, 62, 40, 4); g.fillRect(1000, 76, 40, 4); g.fillRect(1000, 90, 40, 4);
  });
}
function powerSymbol(emissive) {
  return canvasTex(128, 128, (g, W) => {
    if (emissive) { g.fillStyle = '#000'; g.fillRect(0, 0, W, W); } else { g.fillStyle = '#2b2a29'; g.fillRect(0, 0, W, W); }
    g.strokeStyle = emissive ? '#fff' : '#7a746c'; g.lineWidth = 11; g.lineCap = 'round'; g.beginPath(); g.arc(64, 68, 34, -Math.PI / 2 + 0.62, -Math.PI / 2 - 0.62 + Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(64, 22); g.lineTo(64, 64); g.stroke();
  });
}

// ---------------------------------------------------------------- the screen shader
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const FRAG = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform float uGain;
uniform float uOn, uBoot, uDesktop, uWin, uScroll, uGame, uSwirl, uBright, uTime;
uniform sampler2D tDesk, tGame, tBar, tP0, tP1, tP2, tP3;
uniform float uTileH, uOverlap, uTiles, uCssW;
uniform vec3 uRing[16];
const vec2 HD = vec2(${(DISP.w / 2).toFixed(6)}, ${(DISP.h / 2).toFixed(6)});
const float PW = ${PAGE_W.toFixed(6)}, PH = ${PAGE_H.toFixed(6)}, BH = ${BAR_H.toFixed(6)}, PTOP = ${PAGE_TOP.toFixed(6)};
const vec2 WH = vec2(${(PAGE_W / 2).toFixed(6)}, ${(WIN_H / 2).toFixed(6)});
const float TAU = 6.2831853;
const int SQ = ${RING_SQ};

float sdRR(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r; }
float easeBack(float t){ float c1 = 1.25, c3 = c1 + 1.0; float x = t - 1.0; return 1.0 + c3 * x * x * x + c1 * x * x; }
vec3 ringGrad(float t){ t = fract(t) * 16.0; int i = int(floor(t)); float f = fract(t); return mix(uRing[i], uRing[(i + 1) % 16], f); }
float hash(float n){ return fract(sin(n * 127.1) * 43758.5453); }

vec3 pageSample(float u, float y){
  float th = uTileH + 2.0 * uOverlap; float idx = clamp(floor(y / uTileH), 0.0, uTiles - 1.0);
  vec3 c0 = texture2D(tP0, vec2(u, 1.0 - (y + uOverlap) / th)).rgb;
  vec3 c1 = texture2D(tP1, vec2(u, 1.0 - (y - uTileH + uOverlap) / th)).rgb;
  vec3 c2 = texture2D(tP2, vec2(u, 1.0 - (y - 2.0 * uTileH + uOverlap) / th)).rgb;
  vec3 c3 = texture2D(tP3, vec2(u, 1.0 - (y - 3.0 * uTileH + uOverlap) / th)).rgb;
  return idx < 0.5 ? c0 : (idx < 1.5 ? c1 : (idx < 2.5 ? c2 : c3));
}

// the boot logo: 16 dots of the ring appear one by one clockwise from the top (boot 0 -> 0.8), then it spins once and blooms
vec3 bootLogo(vec2 P){
  if (uBoot <= 0.0) return vec3(0.0);
  vec2 C = vec2(0.0, 0.003); float R = 0.026; float dr = 0.0043;
  float spin = TAU * smoothstep(0.80, 0.95, uBoot); float bl = smoothstep(0.85, 1.0, uBoot);
  float k = 1.0 + 0.55 * bl; vec3 col = vec3(0.0);
  for (int i = 0; i < 16; i++){
    float fi = float(i); float t0 = fi / 16.0 * 0.78; float a = fi / 16.0 * TAU + spin;
    vec2 c = C + R * k * vec2(sin(a), cos(a));
    float tt = clamp((uBoot - t0) / 0.05, 0.0, 1.0); if (tt <= 0.0) continue;
    float sc = easeBack(tt); float d = length(P - c); float rad = dr * sc * (1.0 + 0.45 * bl);
    vec3 dc = uRing[i]; float flash = exp(-max(uBoot - t0, 0.0) * 30.0);
    if (i == SQ) { vec2 q = abs(P - c) - vec2(rad * 0.8); float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - rad * 0.25; col += vec3(0.07, 0.07, 0.085) * (1.0 - smoothstep(-0.0002, 0.0002, sd)) * (1.0 + 4.0 * bl); continue; }
    float m = 1.0 - smoothstep(rad - 0.00025, rad + 0.00025, d);
    col += dc * (1.0 + 0.6 * flash + 2.2 * bl) * m; /* v21: 7x bloomed the ring to white at 1080p; the dots keep their colours */
    col += dc * exp(-d * d / (rad * rad * 3.5)) * (0.12 + 0.35 * flash + 0.5 * bl);
  }
  float rr = length(P - C); col += vec3(1.0, 0.92, 0.75) * exp(-rr * rr / (0.0003 + 0.0006 * bl * bl)) * bl * 0.5; /* v21: the wide glow greyed the whole screen in close-up */
  return col;
}

vec3 scene(vec2 P){
  vec2 duv = P / (2.0 * HD) + 0.5;
  vec3 col = texture2D(tDesk, clamp(duv, 0.0, 1.0)).rgb * uDesktop;
  // the window: it grows from a small rect at the dock to full size with a slight overshoot
  float wt = clamp(uWin, 0.0, 1.0); float e = wt * wt * (3.0 - 2.0 * wt) + 0.22 * sin(3.14159 * wt) * wt * wt; float s = mix(0.07, 1.0, e); vec2 ctr = mix(vec2(0.0, -0.0865), vec2(0.0), e);
  vec2 Pn = (P - ctr) / s; float wA = smoothstep(0.0, 0.06, uWin);
  float aa = max(length(fwidth(Pn)), 1e-5); float sd = sdRR(Pn, WH, 0.0045);
  float sh = (1.0 - smoothstep(-0.003, 0.018, sdRR(Pn - vec2(0.0, -0.004), WH, 0.0045))) * 0.55 * wA * s;
  col *= 1.0 - sh;
  float u = (Pn.x + PW * 0.5) / PW;
  vec3 pg = pageSample(clamp(u, 0.0, 1.0), uScroll + clamp((PTOP - Pn.y) / PH, 0.0, 1.0) * (uCssW * 16.0 / 9.0));
  vec3 gm = texture2D(tGame, vec2(clamp(u, 0.0, 1.0), 1.0 - clamp((PTOP - Pn.y) / PH, 0.0, 1.0))).rgb;
  vec3 br = texture2D(tBar, vec2(clamp(u, 0.0, 1.0), clamp((Pn.y - PTOP) / BH, 0.0, 1.0))).rgb;
  vec3 wc = mix(mix(pg, gm, uGame), br, step(PTOP, Pn.y));
  col = mix(col, wc, (1.0 - smoothstep(-aa, aa, sd)) * wA);
  col += bootLogo(P) * (1.0 - uDesktop);
  return col;
}

void main(){
  vec2 P = (vUv - 0.5) * 2.0 * HD; vec3 col;
  float edge = 1.0 - smoothstep(-0.0004, 0.0004, sdRR(P, HD, 0.0045));
  if (uSwirl > 0.001) {
    float s = uSwirl; vec2 q = P / HD.y; float r = length(q); float ang = atan(q.y, q.x);
    float fall = 1.0 / (1.0 + r * r * 1.6); float tw = s * 7.5 * fall; float cs = cos(tw), sn = sin(tw);
    vec2 q2 = mat2(cs, -sn, sn, cs) * q * (1.0 + s * 2.4 * fall); vec2 P2 = q2 * HD.y;
    vec3 img = scene(P2);
    float inb = (1.0 - smoothstep(0.0, 0.01, abs(P2.x) - HD.x)) * (1.0 - smoothstep(0.0, 0.01, abs(P2.y) - HD.y));
    col = img * inb * (1.0 - 0.35 * s);
    float coreR = 1.45 * pow(s, 2.6) + 0.02; float core = smoothstep(coreR, coreR * 0.2, r);
    float sp = ang * 5.0 + log(r + 0.04) * 7.0 - uTime * 2.4; float spiral = pow(0.5 + 0.5 * sin(sp), 4.0);
    float sp2 = ang * 3.0 - log(r + 0.04) * 5.0 + uTime * 1.7; float spiral2 = pow(0.5 + 0.5 * sin(sp2), 6.0);
    vec3 rc = ringGrad(ang / TAU + log(r + 0.05) * 0.35 - uTime * 0.12);
    float band = smoothstep(0.0, 0.45, r) * (1.0 - smoothstep(1.2, 2.8, r));
    col += rc * (spiral * 2.2 + spiral2 * 1.6) * band * s;
    float spokes = pow(0.5 + 0.5 * sin(ang * 30.0 + uTime * 2.0 + hash(floor(ang * 5.0)) * 6.0), 10.0) * smoothstep(coreR * 0.5, coreR * 1.05, r) * (1.0 - smoothstep(coreR * 1.05, coreR * 2.2 + 0.2, r));
    col += vec3(1.0, 0.9, 0.7) * spokes * 2.0 * s;
    col = mix(col, vec3(1.0, 0.9, 0.62) * (2.6 + 1.2 * s) , core * smoothstep(0.0, 0.5, s));
    col += vec3(1.0, 0.85, 0.55) * exp(-r * r * 2.0) * 1.6 * s * s;
  } else {
    col = scene(P);
  }
  col *= edge; col += vec3(0.004, 0.004, 0.006) * step(0.001, uOn) * edge;
  col *= smoothstep(0.0, 1.0, uOn) * uBright * uGain;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ---------------------------------------------------------------- the laptop
export function buildLaptop({ site, game }) {
  RectAreaLightUniformsLib.init();
  const group = new THREE.Group(); group.name = 'laptop';
  const cream = toy.plastic(COL.cream), creamDeck = toy.plastic(COL.cream, { coat: 0.6 }), keyMat = new THREE.MeshPhysicalMaterial({ color: 0x302e2c, roughness: 0.62, metalness: 0, clearcoat: 0.12, clearcoatRoughness: 0.5, envMapIntensity: 0.7 }), dark = toy.rubber(0x1d1c1b, { rough: 0.6 });
  const baseY0 = DESK.top, baseT = LAPTOP.base, deckT = 0.0015, bodyT = baseT - deckT, floorY = baseY0 + bodyT; // the deck plate sits on the body; wells are floored on the body top
  const cx = LAPTOP.x, cz = LAPTOP.z;

  // ---- base: a thick rounded slab + a thin deck plate with the keyboard, trackpad and power-button openings
  const body = M(plate(LAPTOP.w, LAPTOP.d, 0.016, bodyT, 0.0055, [], 6), cream, cx, baseY0 + bodyT / 2, cz); group.add(body);
  const KB = { cz: -0.947, w: 0.302, d: 0.131 }, TP = { cz: LAPTOP.trackpad.z + 0.0005, w: LAPTOP.trackpad.w, d: 0.05 }, PW_ = LAPTOP.power;
  const deckOutW = LAPTOP.w - 2 * 0.0055 - 0.0006, deckOutD = LAPTOP.d - 2 * 0.0055 - 0.0006;
  const deck = M(plate(deckOutW, deckOutD, 0.011, deckT, 0.0005, [
    { cx: 0, cz: KB.cz - cz, w: KB.w, d: KB.d, r: 0.007 }, { cx: LAPTOP.trackpad.x - cx, cz: TP.cz - cz, w: TP.w, d: TP.d, r: 0.007 }, { circle: true, cx: PW_.x - cx, cz: PW_.z - cz, w: 2 * (PW_.r + 0.0012) },
  ], 2), creamDeck, cx, floorY + deckT / 2, cz); group.add(deck);
  // floors of the openings
  group.add(M(plate(KB.w - 0.001, KB.d - 0.001, 0.0065, 0.0004, 0.0001, [], 1), dark, cx, floorY + 0.0002, KB.cz, false));
  const trackpad = M(plate(TP.w - 0.002, TP.d - 0.002, 0.006, 0.0014, 0.0005, [], 3), toy.plastic(0x1f1e1d, { rough: 0.18, coat: 1, coatRough: 0.03, sheen: 0 }), LAPTOP.trackpad.x, floorY + 0.0003, TP.cz, false); trackpad.name = 'trackpad'; group.add(trackpad);
  const pfloor = new THREE.CylinderGeometry(PW_.r + 0.0011, PW_.r + 0.0011, 0.0004, 40); group.add(M(pfloor, dark, PW_.x, floorY + 0.0002, PW_.z, false));

  // ---- keys: 5 rows of chunky rounded charcoal keys (one InstancedMesh) + a wide space bar
  const pitch = 0.0235, kw = 0.0195, kh = 0.003, rows = 5, cols = 12;
  const keyGeo = toCreasedNormals(plateKey(kw, kw, kh), 0.7);
  const slots = []; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { if (r === rows - 1 && c >= 2 && c <= 8) continue; slots.push([(c - (cols - 1) / 2) * pitch, KB.cz + (r - (rows - 1) / 2) * pitch]); }
  const keys = new THREE.InstancedMesh(keyGeo, keyMat, slots.length); keys.name = 'keys'; const m4 = new THREE.Matrix4();
  slots.forEach(([x, z], i) => { m4.makeTranslation(cx + x, floorY + 0.0002 + kh / 2, z); keys.setMatrixAt(i, m4); }); keys.instanceMatrix.needsUpdate = true; keys.castShadow = true; keys.receiveShadow = true; group.add(keys);
  const sbW = 7 * pitch - (pitch - kw); const space = M(toCreasedNormals(plateKey(sbW, kw, kh), 0.7), keyMat, cx + (5 - (cols - 1) / 2) * pitch, floorY + 0.0002 + kh / 2, KB.cz + (rows - 1) / 2 * pitch); space.name = 'space'; group.add(space);

  // ---- power button: a round charcoal cap with a power symbol (a ring with a gap and a stroke) that glows white-amber
  const powerButton = new THREE.Group(); powerButton.name = 'powerButton'; const restY = floorY + 0.0006;
  powerButton.position.set(PW_.x, restY, PW_.z);
  const R = PW_.r - 0.0006, ch = 0.0036, rd = 0.0014; const capProfile = [new THREE.Vector2(0, -ch / 2), new THREE.Vector2(R, -ch / 2), new THREE.Vector2(R, ch / 2 - rd)];
  for (let i = 1; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; capProfile.push(new THREE.Vector2(R - rd + Math.cos(a) * rd, ch / 2 - rd + Math.sin(a) * rd)); } capProfile.push(new THREE.Vector2(0, ch / 2));
  const cap = M(new THREE.LatheGeometry(capProfile, 48), toy.rubber(0x34322f, { rough: 0.3 }), 0, 0, 0); powerButton.add(cap);
  const glyphMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: powerSymbol(false), emissive: new THREE.Color(0xffd9a0), emissiveMap: powerSymbol(true), emissiveIntensity: 0, roughness: 0.4, metalness: 0 });
  const glyph = new THREE.Mesh(new THREE.CircleGeometry(PW_.r - 0.0021, 40).rotateX(-Math.PI / 2), glyphMat); glyph.position.y = 0.0018 + 0.00015; glyph.userData.noBatch = true; powerButton.add(glyph);
  powerButton.userData = { restY, noBatch: true }; powerButton.traverse((o) => { if (o.isMesh) o.userData.noBatch = true; }); group.add(powerButton);

  // ---- hinge: a rounded charcoal barrel along the back edge, on the lid's axis
  const hinge = M(new THREE.CapsuleGeometry(0.0055, 0.19, 8, 24).rotateZ(Math.PI / 2), dark, HINGE.x, HINGE.y, HINGE.z); hinge.name = 'hinge'; group.add(hinge);

  // ---- lid: pivot at HINGE; the lid lies on the base when closed (extends toward +z), inner face = -y, back = +y
  const lid = new THREE.Group(); lid.name = 'lid'; lid.position.copy(HINGE); group.add(lid);
  const shellT = LAPTOP.lidT; const shell = M(plate(LAPTOP.w, LID_L, 0.016, shellT, 0.0035, [], 6), cream, 0, LID_GAP + shellT / 2, LID_L / 2); lid.add(shell);
  const paneW = LAPTOP.w - 0.003, paneD = 0.2042; const paneZ = 0.003 + paneD / 2;
  const pane = M(plate(paneW, paneD, 0.0055, 0.002, 0.0008, [], 3), toy.blackGlass(), 0, PANE_Y + 0.001, paneZ, false); pane.name = 'bezel'; lid.add(pane);
  // the logo on the lid's back: 16 tiny inset glossy dots (read correctly from behind: top = lid +z, clockwise as seen from behind)
  const backY = LID_GAP + shellT; const dotsR = 0.026, dotR = 0.0042; const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(dotR, 20, 12), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.12 }), 16); dots.name = 'logoDots';
  const lc = new THREE.Color(); const mm = new THREE.Matrix4(); const sc = new THREE.Vector3();
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; const x = -Math.sin(a) * dotsR, z = LID_L * 0.5 + Math.cos(a) * dotsR; const sq = i === RING_SQ;
    mm.compose(new THREE.Vector3(x, backY - 0.0013, z), new THREE.Quaternion(), sc.set(sq ? 0.9 : 1, sq ? 0.5 : 0.45, sq ? 0.9 : 1)); dots.setMatrixAt(i, mm); lc.set(sq ? '#3b3937' : RING[i]); dots.setColorAt(i, lc); }
  dots.instanceMatrix.needsUpdate = true; dots.instanceColor.needsUpdate = true; dots.castShadow = false; lid.add(dots);
  const rings = new THREE.InstancedMesh(new THREE.CircleGeometry(dotR * 1.15, 24).rotateX(-Math.PI / 2), toy.plastic(COL.creamShade, { rough: 0.5 }), 16); rings.name = 'logoRecess';
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; mm.makeTranslation(-Math.sin(a) * dotsR, backY + 0.00012, LID_L * 0.5 + Math.cos(a) * dotsR); rings.setMatrixAt(i, mm); } rings.instanceMatrix.needsUpdate = true; lid.add(rings);

  // ---- the screen: a ShaderMaterial plane on the display area
  const tiles = site.tiles, dummy = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); dummy.colorSpace = THREE.SRGBColorSpace; dummy.needsUpdate = true;
  const U = {
    uGain: { value: 1.7 }, uOn: { value: 0 }, uBoot: { value: 0 }, uDesktop: { value: 0 }, uWin: { value: 0 }, uScroll: { value: 0 }, uGame: { value: 0 }, uSwirl: { value: 0 }, uBright: { value: 1 }, uTime: { value: 0 },
    tDesk: { value: desktopTexture() }, tGame: { value: game }, tBar: { value: barTexture() }, tP0: { value: tiles[0] || dummy }, tP1: { value: tiles[1] || dummy }, tP2: { value: tiles[2] || dummy }, tP3: { value: tiles[3] || dummy },
    uTileH: { value: site.tileH }, uOverlap: { value: site.overlap }, uTiles: { value: tiles.length }, uCssW: { value: site.cssW }, uRing: { value: RING.map(lin) },
  };
  if (tiles.length > 4) console.warn('laptop: the screen shader samples at most 4 page tiles');
  const screenMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG, toneMapped: true });
  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(DISP.w, DISP.h).rotateX(Math.PI / 2), screenMat); screenMesh.position.set(0, DISP_Y, DISP_Z); screenMesh.userData.noBatch = true; screenMesh.name = 'screen'; screenMesh.renderOrder = 1; lid.add(screenMesh);
  // reflection layer in front of the glass (glossy black when off; a faint sheen when on)
  const glassMat = mat.glassRefl(1); glassMat.polygonOffset = true; glassMat.polygonOffsetFactor = -1; glassMat.polygonOffsetUnits = -1;
  const glass = new THREE.Mesh(new THREE.ShapeGeometry(rrShape(0, 0, paneW - 0.001, paneD - 0.001, 0.0045), 16).rotateX(Math.PI / 2), glassMat); glass.position.set(0, GLASS_Y, paneZ); glass.userData.noBatch = true; glass.name = 'glass'; glass.renderOrder = 2; lid.add(glass);
  // the screen's light on the room
  const screenLight = new THREE.RectAreaLight(0xffffff, 0, DISP.w, DISP.h); screenLight.position.set(0, DISP_Y - 0.0004, DISP_Z); screenLight.rotation.x = -Math.PI / 2; screenLight.name = 'screenLight'; lid.add(screenLight);

  // ---- state
  const st = { scroll: 0 }; const _v = new THREE.Vector3(); const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function setOpen(k) { lid.rotation.x = -Math.min(1, Math.max(0, k)) * LAPTOP.openAngle; }
  function setPower(k) { k = Math.min(1, Math.max(0, k)); powerButton.position.y = restY - 0.0015 * Math.sin(Math.PI * k); glyphMat.emissiveIntensity = ss(0.35, 0.65, k) * 3.2; }
  function set(s = {}) {
    const d = { on: 0, boot: 0, desktop: 0, win: 0, scroll: 0, game: 0, swirl: 0, bright: 1, time: 0, ...s };
    U.uOn.value = d.on; U.uBoot.value = d.boot; U.uDesktop.value = d.desktop; U.uWin.value = d.win; U.uScroll.value = d.scroll; U.uGame.value = d.game; U.uSwirl.value = d.swirl; U.uBright.value = d.bright; U.uTime.value = d.time; st.scroll = d.scroll;
    // glass: glossy black when off, a faint sheen when on
    glassMat.opacity = 1 - 0.65 * ss(0, 1, d.on);
    // the light: boot / desktop dim violet, the white page bright neutral, the game gold, the swirl white-gold
    const on = ss(0, 1, d.on), page = d.win * ss(0.6, 1, d.win) * (1 - d.game), gold = d.game;
    const comps = [[[0.6, 0.5, 1.0], on * d.boot * (1 - d.desktop) * (0.9 + 4 * ss(0.85, 1, d.boot))], [[0.55, 0.45, 1.0], on * d.desktop * (1 - 0.8 * d.win) * 1.3], [[1.0, 1.0, 1.0], on * page * 7 * d.desktop], [[1.0, 0.72, 0.36], on * gold * d.win * 7 * (1 - d.swirl)], [[0.64, 0.6, 1.0], on * d.swirl * 16]]; /* v21: the vortex light in the ring's violet-blue, not game gold */
    let I = 0; const c = [0, 0, 0]; comps.forEach(([col, w]) => { I += w; c[0] += col[0] * w; c[1] += col[1] * w; c[2] += col[2] * w; });
    if (I > 1e-4) screenLight.color.setRGB(c[0] / I, c[1] / I, c[2] / I); screenLight.intensity = I * d.bright;
  }
  // page geometry in world space (call group.updateMatrixWorld(true) first)
  const dispToWorld = (px, py, out = new THREE.Vector3()) => out.set(px, DISP_Y, DISP_Z + py).applyMatrix4(lid.matrixWorld);
  function pageRect() {
    const m = lid.matrixWorld; const right = _v.set(1, 0, 0).transformDirection(m).clone(), up = new THREE.Vector3(0, 0, 1).transformDirection(m), normal = new THREE.Vector3(0, -1, 0).transformDirection(m);
    const pb = PAGE_TOP - PAGE_H; const corner = (x, y) => dispToWorld(x, y);
    return { center: dispToWorld(0, PAGE_TOP - PAGE_H / 2), normal, right, up, widthM: PAGE_W, heightM: PAGE_H, corners: [corner(-PAGE_W / 2, PAGE_TOP), corner(PAGE_W / 2, PAGE_TOP), corner(PAGE_W / 2, pb), corner(-PAGE_W / 2, pb)] };
  }
  const cssToM = PAGE_W / site.cssW;
  // a point of the page (x, y in css px, y from the TOP OF THE PAGE) -> world, at the current scroll; pass visible = true to give y from the top of the visible area
  function pageToWorld(xCss, yCss, visible = false, out = new THREE.Vector3()) { const yv = visible ? yCss : yCss - st.scroll; return dispToWorld((xCss - site.cssW / 2) * cssToM, PAGE_TOP - yv * cssToM, out); }
  const visibleToWorld = (xCss, yCss, out) => pageToWorld(xCss, yCss, true, out);
  const screen = { mesh: screenMesh, uniforms: U, set, pageRect, pageToWorld, visibleToWorld, get scroll() { return st.scroll; } };

  setOpen(0); setPower(0); set({});
  group.traverse((o) => { if (o.isMesh && (o === glass || o === screenMesh)) o.castShadow = false; });
  return { group, lid, setOpen, setPower, powerButton, trackpad, keys, screen, screenLight, glass, metrics: LAPTOP_METRICS };
}

// one chunky key: a rounded slab (top rounded all round)
function plateKey(w, d, t) { return plate(w, d, 0.0042, t, 0.0014, [], 3); }
