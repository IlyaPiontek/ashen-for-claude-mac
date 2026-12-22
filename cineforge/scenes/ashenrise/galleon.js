// ASHEN RISING — the galleon (v25): one original class of late-16th/17th-century three-masted ship, built entirely in code.
// buildGalleon({ variant: 'fleet' | 'ash', seed, lod: 'hero' | 'mid' | 'far' }) -> THREE.Group, bow toward local -z, starboard +x,
// origin at the design waterline amidships. The 'ash' variant is BUILT at ASH.scale (1.45): do not scale its group again.
// Parts (few draw calls per ship):
//  * static: ONE merged mesh per ship (hull, decks, castles, wales, ports, channels, carvings, masts, yards, tops, lanterns),
//    shaded per pixel from per-vertex attributes (aSU: metric uv + design y/z, aSM: kind, seed, tone, extra): planking with
//    tar seams, butts and treenails, paint, salt, weed, tallow, gilt relief, lit windows, lantern glass. No textures.
//  * sails: ONE mesh per ship, cloth deformed in the vertex shader as a pure function of (uTime, wind): belly, gust ripples,
//    leech and foot flutter, clew wrinkles; translucent canvas (backlight and lightning shine through), seams, patches. The
//    ash variant: tatters, holes, strips, and the cut-out letters (alpha-tested, with a matching shadow-depth material).
//  * rigging: ONE transparent mesh per ship: tubes widened in the vertex shader to >= ~0.7 px, opacity = true coverage, so
//    lines never shimmer and far ones fade out instead of aliasing.
//  * flags: pennants, ensign, kelp strands: ONE mesh, streaming downwind with travelling waves (vertex shader).
// Fleet ships share their sail, flag and rope materials (per-ship phase from the model matrix), so 22 ships stay cheap.
import * as THREE from 'three';
import { ASH, KEY_DIR, KEY_COLOR, swellHeight } from './layout.js';
import { BT } from './beats.js';
import { ashAt } from './choreo.js';

const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
function rng(seed = 1) {
  let a = (Math.floor(seed * 7919) ^ 0x9e3779b9) >>> 0;
  const f = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + (hi - lo) * f(); f.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * f()); return f;
}
// a shader edit that must match (FAILURE_MODES 220: a replace that matches nothing fails silently)
function rep(src, token, repl) { if (!src.includes(token)) throw new Error('galleon shader: token not found: ' + token); return src.replace(token, repl); }

// ================================================================ the hull lines (design units: the fleet ship, metres)
export const KEEL_Y = -4.8;
const FC_Z = -12, QD_Z = 3, POOP_Z = 14;                       // the breaks: forecastle, quarterdeck, poop
const zStem = (y) => -19.6 - 5.6 * Math.pow(clamp((y - KEEL_Y) / 14), 1.45);   // the stem rakes forward as it rises
const zStern = (y) => 20.4 + 0.2 * (y - KEEL_Y);                            // sternpost and transom rake aft
const zAt = (t, y) => lerp(zStem(y), zStern(y), t);
const tAt = (z, y) => (z - zStem(y)) / (zStern(y) - zStem(y));
const sweep = (z) => 0.002 * z * z + 0.04 * Math.max(0, -z - 14) + 0.07 * Math.max(0, z - 18);  // sheer toward the ends
const rise = (z) => 0.0036 * z * z + 0.05 * Math.max(0, z - 8);                                 // the wales' sweep
const deckBase = (z) => (z < FC_Z ? 7.0 : z < QD_Z ? 4.5 : z < POOP_Z ? 7.58 : 9.71);
export const deckAt = (z) => deckBase(z) + sweep(z);
export const sheerTop = (z) => 6.0 + sweep(z) + 2.7 * ss(FC_Z + 0.6, FC_Z - 0.6, z) + 3.2 * ss(QD_Z - 0.6, QD_Z + 0.6, z) + 2.2 * ss(POOP_Z - 0.6, POOP_Z + 0.6, z);
const BEAM2 = 6.25;
// half-breadth of the moulded hull at length fraction t (0 stem .. 1 transom) and height y
export function hbAt(t, y) {
  t = clamp(t);
  const up = ss(-2.5, 6, y);
  const bow = t < 0.44 ? Math.pow(Math.sin(Math.min(1, t / 0.44) * Math.PI / 2), lerp(0.95, 0.5, up)) : 1;
  const st = t > 0.58 ? 1 - lerp(0.16, 0.3, 1 - up) * Math.pow((t - 0.58) / 0.42, 1.5) : 1;
  const Bm = BEAM2 * bow * st, yb = 0.9;
  let p = lerp(1.5, 3.1, ss(0.02, 0.38, t)); p = lerp(p, 1.4, ss(0.6, 0.98, t));
  let x;
  if (y < yb) { const q = clamp((y - KEEL_Y) / (yb - KEEL_Y)); x = Bm * Math.pow(1 - Math.pow(1 - q, p), 1 / p); }
  else { const r = clamp((y - yb) / 12); x = Bm * (1 - 0.2 * Math.pow(r, 1.35)); }
  x *= lerp(1, ss(-3.4, 1.4, y), ss(0.86, 1.0, t));            // the square tuck under the counter
  return Math.max(x, 0.24 * ss(0, 0.03, t));
}
// a point on the starboard hull surface at (t, y), and its outward normal (numerical)
function hullP(t, y, side = 1) { return [side * hbAt(t, y), y, zAt(t, y)]; }
function hullN(t, y, side = 1) {
  const e = 0.004, ey = 0.05; const a = hullP(t - e, y, side), b = hullP(t + e, y, side), c = hullP(t, y - ey, side), d = hullP(t, y + ey, side);
  const tu = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]), tv = V(d[0] - c[0], d[1] - c[1], d[2] - c[2]);
  const n = tu.cross(tv).normalize(); if (n.x * side < 0) n.negate(); return n;
}
// the hull point at a given z (not t) and height y
function hullAtZ(z, y, side = 1) { let t = clamp(tAt(z, y)); return { p: V(...hullP(t, y, side)), n: hullN(t, y, side), t }; }

// ================================================================ static geometry soup (one merged mesh per ship)
// kinds: 0 hull planking, 1 deck planking, 2 black timber (wales), 3 vertical planks (bulkheads, inner bulwarks), 4 gilt,
// 5 iron, 6 dark opening, 7 lit window, 8 lantern glass, 9 spar wood, 10 rail/trim timber, 11 transom planking, 12 painted top,
// 13 port lid, 14 red paint (lid insides), 15 grating, 16 rope coil / hemp
const K = { HULL: 0, DECK: 1, BLACK: 2, VPLANK: 3, GILT: 4, IRON: 5, DARK: 6, WINDOW: 7, LANTERN: 8, SPAR: 9, TRIM: 10, TRANSOM: 11, TOP: 12, LID: 13, RED: 14, GRATE: 15, HEMP: 16 };
class Soup {
  constructor() { this.P = []; this.N = []; this.U = []; this.M = []; this.I = []; this.B = []; this.bi = 0; this.n = 0; }
  vert(p, n, u, m) { this.B.push(this.bi); this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.U.push(u[0], u[1], u[2] ?? p[1], u[3] ?? p[2]); this.M.push(m[0], m[1] ?? 0, m[2] ?? 0, m[3] ?? 1); return this.n++; }
  // a grid surface: f(i, j) -> { p:[x,y,z], uv:[a,b] } (uv may be omitted with girth: true -> uv = (z, distance along j));
  // smooth normals from the grid; the whole grid is wound so its normals agree with hint(p) (outward)
  grid(nu, nv, f, m, hint, { girth = false } = {}) {
    const pts = [], uvs = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const r = f(i, j); pts.push(r.p); uvs.push(r.uv || [0, 0]); }
    const at = (i, j) => pts[i * (nv + 1) + j];
    if (girth) for (let i = 0; i <= nu; i++) { let g = 0; for (let j = 0; j <= nv; j++) { if (j > 0) { const a = at(i, j - 1), b = at(i, j); g += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); } uvs[i * (nv + 1) + j] = [at(i, j)[2], g]; } }
    // normals: central differences, then orient by the hint (vote)
    const nrm = []; let vote = 0;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const a = at(Math.max(0, i - 1), j), b = at(Math.min(nu, i + 1), j), c = at(i, Math.max(0, j - 1)), d = at(i, Math.min(nv, j + 1));
      const tu = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], tv = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
      let n = [tu[1] * tv[2] - tu[2] * tv[1], tu[2] * tv[0] - tu[0] * tv[2], tu[0] * tv[1] - tu[1] * tv[0]]; const l = Math.hypot(...n) || 1; n = n.map((x) => x / l);
      if (!(l > 1e-9)) n = [0, 1, 0];
      nrm.push(n); if (hint) { const h = hint(at(i, j)); vote += n[0] * h[0] + n[1] * h[1] + n[2] * h[2]; }
    }
    const flip = vote < 0; const base = this.n;
    for (let k = 0; k < pts.length; k++) { const n = flip ? nrm[k].map((x) => -x) : nrm[k]; this.vert(pts[k], n, uvs[k], m); }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = base + i * (nv + 1) + j, b = a + nv + 1, c = b + 1, d = a + 1;
      // cross(tu, tv) is the normal of the (a, b, c) winding a->b->c when i is u and j is v
      if (!flip) this.I.push(a, b, c, a, c, d); else this.I.push(a, c, b, a, d, c);
    }
  }
  // a box of size (sx, sy, sz) placed by the matrix; face-local metric uv (u along the face's first edge)
  box(mx, sx, sy, sz, m, skip = '') {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2; const nm = new THREE.Matrix3().getNormalMatrix(mx); const p = new THREE.Vector3(), n = new THREE.Vector3();
    const F = [['px', [hx, -hy, hz], [0, 0, -sz], [0, sy, 0], [1, 0, 0], sz, sy], ['nx', [-hx, -hy, -hz], [0, 0, sz], [0, sy, 0], [-1, 0, 0], sz, sy],
      ['py', [-hx, hy, hz], [sx, 0, 0], [0, 0, -sz], [0, 1, 0], sx, sz], ['ny', [-hx, -hy, -hz], [sx, 0, 0], [0, 0, sz], [0, -1, 0], sx, sz],
      ['pz', [-hx, -hy, hz], [sx, 0, 0], [0, sy, 0], [0, 0, 1], sx, sy], ['nz', [hx, -hy, -hz], [-sx, 0, 0], [0, sy, 0], [0, 0, -1], sx, sy]];
    for (const [k, o, a, b, nn, la, lb] of F) {
      if (skip.includes(k)) continue; const base = this.n; n.set(...nn).applyMatrix3(nm).normalize();
      for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { p.set(o[0] + a[0] * s + b[0] * t, o[1] + a[1] * s + b[1] * t, o[2] + a[2] * s + b[2] * t).applyMatrix4(mx); this.vert([p.x, p.y, p.z], [n.x, n.y, n.z], [s * la, t * lb], m); }
      // winding: a x b must agree with nn (true for every row above)
      this.I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  // a tapered round spar from a to b (radii r0 at a, r1 at b), uv = (along m, around m)
  spar(a, b, r0, r1, seg, m, { caps = true, rings = 1 } = {}) {
    const ax = b.clone().sub(a); const L = ax.length(); const d = ax.clone().divideScalar(L);
    const ref = Math.abs(d.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0); const e1 = ref.clone().cross(d).normalize(), e2 = d.clone().cross(e1).normalize();
    const base = this.n; const nr = rings;
    for (let k = 0; k <= nr; k++) { const f = k / nr; const r = lerp(r0, r1, f); const c = a.clone().addScaledVector(d, L * f); const slope = (r0 - r1) / L;
      for (let s = 0; s <= seg; s++) { const ang = (s / seg) * TAU; const nn = e1.clone().multiplyScalar(Math.cos(ang)).addScaledVector(e2, Math.sin(ang)); const p = c.clone().addScaledVector(nn, r);
        const nrm = nn.clone().addScaledVector(d, slope).normalize(); this.vert([p.x, p.y, p.z], [nrm.x, nrm.y, nrm.z], [L * f, (s / seg) * TAU * (r0 + r1) * 0.5], m); } }
    for (let k = 0; k < nr; k++) for (let s = 0; s < seg; s++) { const i0 = base + k * (seg + 1) + s, i1 = i0 + seg + 1; this.I.push(i0, i0 + 1, i1 + 1, i0, i1 + 1, i1); }
    if (caps) for (const [c, r, sg] of [[a, r0, -1], [b, r1, 1]]) { const ci = this.vert([c.x, c.y, c.z], [d.x * sg, d.y * sg, d.z * sg], [0, 0], m); const rb = this.n;
      for (let s = 0; s <= seg; s++) { const ang = (s / seg) * TAU; const p = c.clone().addScaledVector(e1, Math.cos(ang) * r).addScaledVector(e2, Math.sin(ang) * r); this.vert([p.x, p.y, p.z], [d.x * sg, d.y * sg, d.z * sg], [Math.cos(ang) * r, Math.sin(ang) * r], m); }
      for (let s = 0; s < seg; s++) { if (sg > 0) this.I.push(ci, rb + s, rb + s + 1); else this.I.push(ci, rb + s + 1, rb + s); } }
  }
  // a lathe (profile [[r, y], ...] bottom to top) placed by the matrix
  lathe(prof, seg, mx, m) {
    const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(Math.max(1e-4, r), y)), seg); this.geo(g, mx, m, [TAU * 0.3, 1]);
  }
  geo(g, mx, m, uvScale = [1, 1]) {
    const G = g.index ? g : g; G.applyMatrix4(mx); if (!G.attributes.normal) G.computeVertexNormals();
    const P = G.attributes.position, N = G.attributes.normal, UV = G.attributes.uv; const base = this.n;
    for (let i = 0; i < P.count; i++) this.vert([P.getX(i), P.getY(i), P.getZ(i)], [N.getX(i), N.getY(i), N.getZ(i)], UV ? [UV.getX(i) * uvScale[0], UV.getY(i) * uvScale[1]] : [0, 0], m);
    if (G.index) for (let i = 0; i < G.index.count; i++) this.I.push(base + G.index.getX(i)); else for (let i = 0; i < P.count; i++) this.I.push(base + i);
    G.dispose();
  }
  build(S = 1) {
    const G = new THREE.BufferGeometry();
    const P = new Float32Array(this.P); for (let i = 0; i < P.length; i++) P[i] *= S;
    const U = new Float32Array(this.U); for (let i = 0; i < U.length; i += 4) { U[i] *= S; U[i + 1] *= S; }
    G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    G.setAttribute('aSU', new THREE.BufferAttribute(U, 4)); G.setAttribute('aSM', new THREE.Float32BufferAttribute(this.M, 4)); G.setAttribute('aBr', new THREE.Float32BufferAttribute(this.B, 1));
    G.setIndex(new THREE.Uint32BufferAttribute(this.I, 1)); G.computeBoundingSphere(); G.computeBoundingBox(); return G;
  }
}
// a matrix from an origin and three basis vectors (x, y, z columns)
const basisM = (o, x, y, z) => new THREE.Matrix4().makeBasis(x, y, z).setPosition(o);
// a frame on the hull side: x = outward normal, y = up (orthogonalised), z = along
function hullFrameAt(z, y, side) { const h = hullAtZ(z, y, side); const n = h.n.clone(); const up = V(0, 1, 0).addScaledVector(n, -n.y).normalize(); const al = n.clone().cross(up).normalize(); return { p: h.p, n, up, al }; }

// ================================================================ the running film (v25c): when each part of her left the sea
// A table over her local (z, y) (object metres, ash scale): the first time that point stood 0.3 m clear of the swell (the choreography's ashAt and
// layout's swellHeight, scanned once at build, 20 steps a second). The sail and hull shaders read age = t - that time: the water film on the cloth and
// down her sides is heaviest as a part breaks out and drains over a few seconds (pure in t; nothing per frame on the CPU).
const SURF = { nz: 24, ny: 64, z0: -46, z1: 40, y0: -8, y1: 68 };
let _surfTex = null;
function surfTex() {
  if (_surfTex) return _surfTex;
  const { nz, ny, z0, z1, y0, y1 } = SURF; const tA = BT(70), tB = BT(98); const out = new Float32Array(nz * ny).fill(tB), done = new Uint8Array(nz * ny);
  const P = V(), steps = Math.ceil((tB - tA) * 20);
  for (let k = 0; k <= steps; k++) { const t = tA + (tB - tA) * k / steps; const a = ashAt(t); let left = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nz; i++) { const id = j * nz + i; if (done[id]) continue; left++;
      P.set(0, lerp(y0, y1, j / (ny - 1)), lerp(z0, z1, i / (nz - 1))).applyQuaternion(a.quat).add(a.pos);
      if (P.y - swellHeight(P.x, P.z, t) > 0.3) { done[id] = 1; out[id] = t; } }
    if (!left) break; }
  const data = new Uint16Array(nz * ny); for (let i = 0; i < data.length; i++) data[i] = THREE.DataUtils.toHalfFloat(out[i]);
  const tex = new THREE.DataTexture(data, nz, ny, THREE.RedFormat, THREE.HalfFloatType); tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.generateMipmaps = false; tex.needsUpdate = true; _surfTex = tex; return tex;
}
// st = (z * x + y, y * z + w): object (z, y) to texel centres
function surfRemap() { const { nz, ny, z0, z1, y0, y1 } = SURF; const sz = (nz - 1) / ((z1 - z0) * nz), sy = (ny - 1) / ((y1 - y0) * ny);
  return new THREE.Vector4(sz, (-z0 * (nz - 1) / (z1 - z0) + 0.5) / nz, sy, (-y0 * (ny - 1) / (y1 - y0) + 0.5) / ny); }

// ================================================================ bracing (v25b): yards, sails and the lines on them turn about each mast's vertical axis
// uBrace = (fore, main, mizzen lateen, spritsail) angles (rad), uBrAxis = the axes' local z (object space, scaled). Index 0 = fixed, 1..4 = those.
// Positive = the starboard yardarm swings aft (the port yardarm forward): the trim for wind from the port side (x' = x cos - dz sin, dz' = x sin + dz cos).
const BRACE_GLSL = /* glsl */`
uniform vec4 uBrace, uBrAxis;
float brTh(float bi){ return bi<1.5 ? uBrace.x : bi<2.5 ? uBrace.y : bi<3.5 ? uBrace.z : uBrace.w; }
vec3 brD(vec3 d, float bi){ if(bi<0.5) return d; float th=brTh(bi); float c=cos(th), s=sin(th); return vec3(d.x*c-d.z*s, d.y, d.x*s+d.z*c); }
vec3 brP(vec3 p, float bi){ if(bi<0.5) return p; float zc=bi<1.5 ? uBrAxis.x : bi<2.5 ? uBrAxis.y : bi<3.5 ? uBrAxis.z : uBrAxis.w; vec3 q=brD(vec3(p.x,p.y,p.z-zc),bi); return vec3(q.x,q.y,q.z+zc); }
`;
const MAST_BI = { fore: 1, main: 2, miz: 3, sprit: 4 };
function braceUniforms(axisZ) { return { uBrace: { value: new THREE.Vector4(0, 0, 0, 0) }, uBrAxis: { value: new THREE.Vector4(...axisZ) }, uTone: { value: new THREE.Vector3(1, 0, 0) } }; }

// ================================================================ the static material: every surface computed per pixel
const NOISE = /* glsl */`
float sH(vec2 p){ vec3 p3=fract(vec3(p.xyx)*0.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float sVN(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(sH(i),sH(i+vec2(1,0)),f.x),mix(sH(i+vec2(0,1)),sH(i+vec2(1,1)),f.x),f.y); }
float sFbm(vec2 p){ return 0.5*sVN(p)+0.27*sVN(p*2.07+5.3)+0.15*sVN(p*4.3+1.7)+0.08*sVN(p*8.9+9.1); }
vec3 sCell(vec2 p){ vec2 i=floor(p), f=fract(p); float d=9.0; vec2 id=vec2(0.0);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(float(x),float(y)); vec2 o=vec2(sH(i+g),sH(i+g+17.3))*0.8+0.1; vec2 r=g+o-f; float dd=dot(r,r); if(dd<d){ d=dd; id=i+g; } }
  return vec3(sqrt(d),id); }
`;
const STATIC_GLSL = NOISE + /* glsl */`
uniform float uTime, uWet, uEmerge, uLit; uniform vec3 uTone;
float sFill=0.0;   // v25c r4 M4: a lens-side fill on the stern faces (fleet), so the transom's carving and planking read
#ifdef ASH
uniform sampler2D uSurfTex; uniform vec4 uSurfA; uniform float uObjS;
#endif
float sSpecK=1.0;
varying vec4 vSU; varying vec4 vSM; varying vec3 vSWP; varying vec3 vSWN;
float sFlick(float t, float s){ return 0.84+0.08*sin(11.0*t+s*6.0)+0.05*sin(23.7*t+s*13.0)+0.03*sin(41.0*t+s*3.0); }
// planks running along a (m), stacked along b (m): tone, seam (0..1), height (m), plank hash
vec4 sPlank(float a, float b, float pw, float seed, float fw){
  float row=floor(b/pw); float lb=b-row*pw;
  float BL=4.5+3.0*sH(vec2(row,seed)); float off=sH(vec2(row*1.7,seed+3.1))*BL; float sg=floor((a+off)/BL); float la=a+off-sg*BL;
  float ph=sH(vec2(row*3.1+sg*7.7,seed));
  float dB=min(lb,pw-lb), dA=min(la,BL-la);
  float sw=0.006+fw*0.9; float seam=max(1.0-smoothstep(0.0,sw,dB), 1.0-smoothstep(0.0,sw*0.8,dA));
  seam*=1.0-smoothstep(0.03,0.14,fw);
  float gd=1.0-smoothstep(0.004,0.03,fw);
  float gr=sVN(vec2(a*0.8+ph*40.0,lb*30.0))*0.6+sVN(vec2(a*2.7,lb*85.0+ph*9.0))*0.4;
  float tone=0.8+0.36*ph+(gr-0.5)*0.3*gd;
  vec2 q=vec2(mod(la+0.475,0.95)-0.475, abs(lb-pw*0.5)-pw*0.24); float tn=(1.0-smoothstep(0.011,0.019,length(q)))*(1.0-smoothstep(0.004,0.014,fw));
  float h=-0.007*seam+0.0025*sin(3.14159*lb/pw)*gd-0.002*tn;
  tone*=1.0-0.3*tn;
  return vec4(tone,seam,h,ph);
}
vec3 sPaint(float k, out vec3 trim){
  int i=int(mod(k+0.5,4.0));
  if(i==0){ trim=vec3(0.40,0.27,0.09); return vec3(0.17,0.04,0.028); }   // oxblood, ochre
  if(i==1){ trim=vec3(0.38,0.26,0.08); return vec3(0.035,0.075,0.06); }  // deep green, ochre
  if(i==2){ trim=vec3(0.30,0.06,0.035); return vec3(0.03,0.042,0.06); }  // blue-black, red
  trim=vec3(0.03,0.028,0.026); return vec3(0.2,0.13,0.045);              // ochre, black
}
void shipSurf(vec4 su, vec4 sm, vec3 wn, float fw, out vec3 col, out float rough, out float metal, out vec3 emi, out float h){
  int kind=int(sm.x+0.5); float seed=sm.y; float tone=sm.z;
  float a=su.x, b=su.y, yD=su.z, zD=su.w;
  col=vec3(0.2); rough=0.75; metal=0.0; emi=vec3(0.0); h=0.0;
  float yr=yD-(0.0036*zD*zD+0.05*max(0.0,zD-8.0));
  float det=1.0-smoothstep(0.01,0.06,fw), mid=1.0-smoothstep(0.05,0.3,fw);
  float big=sFbm(vec2(a,b)*0.23+seed*0.37);
  vec3 trim; vec3 paint=sPaint(tone,trim);
#ifdef ASH
  vec3 ashA=vec3(0.036,0.034,0.032), ashB=vec3(0.19,0.185,0.175), salt=vec3(0.44,0.43,0.40);
#endif
  if(kind==0||kind==11||kind==3||kind==13||kind==1||kind==10||kind==2||kind==12){
    float pw = kind==1?0.26: kind==3?0.22: kind==10||kind==2?0.18: 0.30;
    vec4 pl = (kind==3) ? sPlank(b, a, pw, seed+1.0, fw) : sPlank(a, b, pw, seed, fw);
    h=pl.z;
#ifndef ASH
    vec3 oak=vec3(0.10,0.077,0.058);
    if(kind==0||kind==11){
      col=oak*pl.x; rough=0.62;
      float pz=smoothstep(2.5,2.62,yr)*(kind==11?1.0:1.0);
      if(kind==11) pz=smoothstep(1.4,1.6,yD);
      // the lozenge band between the wales, thin trim lines, paint chipped back to the wood
      vec3 pc=paint*(0.82+0.3*pl.x);
      float band=step(2.78,yr)*step(yr,3.72); vec2 q=vec2(fract(zD/1.15+0.5)-0.5, (yr-3.25)/0.44)*vec2(2.0,1.0); float dm=abs(q.x)+abs(q.y);
      pc=mix(pc, trim*(0.85+0.25*pl.x), band*(1.0-smoothstep(0.78,0.82,dm))*(kind==0?1.0:0.0));
      pc=mix(pc, vec3(0.02), band*(smoothstep(0.78,0.8,dm)-smoothstep(0.86,0.9,dm))*(kind==0?1.0:0.0)*mid);
      float ln=(1.0-smoothstep(0.03,0.05+fw,abs(yr-3.84)))+(1.0-smoothstep(0.03,0.05+fw,abs(yr-4.62)));
      pc=mix(pc, trim, clamp(ln,0.0,1.0)*(kind==0?1.0:0.0)*mid);
      float chip=smoothstep(0.62,0.7,sFbm(vec2(a,b)*1.7+seed));
      col=mix(col, mix(pc, oak*0.8, chip*0.8), pz); rough=mix(rough,0.55,pz);
      // the boot-top: weed and slime at the waterline; tallow below
      float boot=smoothstep(-0.5,-0.35,yD)*(1.0-smoothstep(0.3,0.55+0.25*sVN(vec2(zD*1.3,1.0)),yD));
      col=mix(col, vec3(0.045,0.06,0.03)*(0.7+0.6*sFbm(vec2(a*2.0,b*6.0))), boot*0.85);
      col=mix(col, vec3(0.36,0.33,0.26)*(0.6+0.5*big), 1.0-smoothstep(-0.6,-0.45,yD));
      // salt: runs down from the wales and scuppers
      float st=sVN(vec2(zD*2.4+seed, yD*0.11))*sVN(vec2(zD*9.0, yD*0.4+seed));
      col=mix(col, vec3(0.42,0.41,0.39), smoothstep(0.35,0.75,st)*0.35*mid*step(-0.3,yD));
    } else if(kind==1){
      col=vec3(0.2,0.18,0.15)*pl.x*(0.8+0.35*big); rough=0.72;
      float pud=smoothstep(0.6,0.75,sFbm(vec2(a,b)*0.4+seed)); col*=0.72-0.3*pud; rough=mix(0.8,0.45,pud); sSpecK=mix(0.3,0.55,pud);
      col=mix(col,vec3(0.02),0.1*(1.0-smoothstep(0.0,0.6,abs(b)-0.0))*0.0);
    } else if(kind==3){
      vec3 inner=mix(vec3(0.27,0.065,0.035), paint, 0.35);
      col=inner*(0.8+0.35*pl.x)*(0.78+0.4*big); rough=0.6;
      col=mix(col, oak, smoothstep(0.66,0.72,sFbm(vec2(a,b)*1.3+seed))*0.7);
    } else if(kind==13){ col=paint*(0.8+0.3*pl.x); rough=0.6; }
    else if(kind==12){ col=mix(paint,vec3(0.03),0.4)*(0.8+0.3*pl.x); rough=0.6; }
    else if(kind==2){ col=vec3(0.026,0.023,0.021)*(0.8+0.4*pl.x)*(0.8+0.4*big); rough=0.5; }
    else { col=vec3(0.15,0.105,0.068)*pl.x*(0.8+0.4*big); rough=0.62; }
    col*=1.0-0.62*pl.y;
#else
    float bl=sFbm(vec2(a,b)*0.5+seed); float bl2=sFbm(vec2(a*0.08,b*0.6)+seed*1.3);
    col=mix(ashA, ashB, smoothstep(0.3,0.75,bl*0.6+bl2*0.5))*pl.x; rough=0.82;
    if(kind==1) col*=1.25;
    if(kind==2) col*=0.45;
    // salt crust: blooms and long bleached runs down the sides
    float sr=sVN(vec2(zD*2.1+seed, yD*0.09))*sVN(vec2(zD*7.0,yD*0.35+seed));
    col=mix(col, salt*(0.7+0.4*big), smoothstep(0.3,0.7,sr)*0.55*mid);
    col=mix(col, salt*0.8, smoothstep(0.62,0.8,sFbm(vec2(a,b)*0.9+seed*2.0))*0.45);
    // r1: dark runs down from the scuppers, chains and wales (vertical streaks), blotchy grime: the sides are not clean
    if(kind==0||kind==11){ float s1=sVN(vec2(zD*4.2+seed, yD*0.1)), s2=sVN(vec2(zD*15.0+seed*3.0, yD*0.35));
      float run=smoothstep(0.5,0.82,s1*0.55+s2*0.55)*smoothstep(0.2,1.2,yD)*mid;
      col*=1.0-0.6*run; col*=0.62+0.7*sFbm(vec2(a*0.45,b*0.8)+seed*1.7); }
    // ghosts of the old paint
    if(kind==0||kind==11||kind==13) col=mix(col, vec3(0.11,0.04,0.03)*(0.7+0.6*big), smoothstep(0.55,0.75,sFbm(vec2(a,b)*0.35+3.0))*smoothstep(2.4,2.8,yr)*0.6);
    // rust runs under the iron
    float ru=sVN(vec2(zD*11.0+seed,1.0)); float rr=smoothstep(0.8,0.95,ru)*sVN(vec2(zD*30.0,yD*0.8));
    col=mix(col, vec3(0.16,0.075,0.03), rr*0.55*step(0.5,yr)*mid);
    // weed and barnacles on the lower hull: denser toward the keel
    if(kind==0||kind==11||kind==2){
      float low=1.0-smoothstep(1.15+0.45*sVN(vec2(zD*0.9,3.0)),1.9+0.6*sVN(vec2(zD*0.9,3.0)),yD);   // r1: the band reaches 1.2-1.9 m (design) above the waterline
      float wd=sVN(vec2(zD*5.5+seed, yD*0.45))*0.65+sVN(vec2(zD*17.0, yD*1.6))*0.35;
      float weed=smoothstep(0.3,0.62,wd)*low;
      col=mix(col, mix(vec3(0.05,0.065,0.025),vec3(0.09,0.085,0.035),sVN(vec2(a*9.0,b*2.0))), weed*0.9);
      vec3 c1=sCell(vec2(a,b)*11.0+seed); vec3 c2=sCell(vec2(a,b)*4.3+seed*2.0);
      float dens=low*smoothstep(0.25,0.6,sFbm(vec2(a,b)*0.7+seed*5.0));
      float bn1=step(sH(c1.yz),dens)*(1.0-smoothstep(0.32,0.46,c1.x)); float bn2=step(sH(c2.yz)+0.25,dens)*(1.0-smoothstep(0.28,0.42,c2.x));
      float bh=bn1*(0.012*smoothstep(0.46,0.18,c1.x)-0.01*(1.0-smoothstep(0.0,0.12,c1.x)))+bn2*(0.03*smoothstep(0.42,0.16,c2.x)-0.024*(1.0-smoothstep(0.0,0.11,c2.x)));
      float bm=max(bn1,bn2);
      vec3 bc=mix(vec3(0.42,0.41,0.37), vec3(0.06,0.058,0.05), 1.0-smoothstep(0.0,0.12,min(c1.x,c2.x)));
      col=mix(col, bc*(0.7+0.5*sH(c1.yz)), bm*det*0.95+bm*(1.0-det)*0.5); h+=bh*det; rough=mix(rough,0.9,bm);
    }
    col*=1.0-0.5*pl.y;
#endif
  } else if(kind==4){ // gilt carving: relief, dirt in the crevices
    float r1=sVN(vec2(a,b)*7.0+seed), r2=sVN(vec2(a,b)*19.0+seed*2.0); float rel=r1*0.7+r2*0.3;
    h=0.014*rel*mid; col=vec3(0.78,0.56,0.25)*mix(0.3,1.15,smoothstep(0.25,0.75,rel)); metal=1.0; rough=0.28+0.25*(1.0-rel);
#ifdef ASH
    col=mix(vec3(0.09,0.085,0.06), vec3(0.08,0.14,0.11), smoothstep(0.4,0.8,sFbm(vec2(a,b)*2.0)))*mix(0.5,1.2,rel); metal=0.4; rough=0.7;
#endif
  } else if(kind==5){ col=vec3(0.045,0.043,0.042); metal=0.65; rough=0.55; float ru=smoothstep(0.5,0.8,sFbm(vec2(a,b)*3.0+seed));
    col=mix(col, vec3(0.13,0.06,0.028), ru*0.6); metal=mix(metal,0.0,ru);
#ifdef ASH
    col=mix(vec3(0.11,0.05,0.022), vec3(0.2,0.1,0.04), sFbm(vec2(a,b)*4.0)); metal=0.1; rough=0.85;
#endif
  } else if(kind==6){ col=vec3(0.008); rough=0.9;
  } else if(kind==7){ // lit stern and cabin windows: leaded panes, warm light inside
    vec2 pq=vec2(a/0.2, b/0.24); vec2 fq=fract(pq); float lead=max(1.0-smoothstep(0.0,0.09+fw*3.0,min(fq.x,1.0-fq.x)), 1.0-smoothstep(0.0,0.07+fw*3.0,min(fq.y,1.0-fq.y)));
    float pane=sH(floor(pq)+seed); col=vec3(0.02); rough=0.12; metal=0.0;
    float fl=sFlick(uTime*0.6, seed+pane);
#ifndef ASH
    // v25c r4 M4: each pane its own lamp: warmth, brightness (some curtained), and its own flicker (pure in t); no more uniform bright cards
    float p2=sH(floor(pq)*1.7+seed+3.1), p3=sH(floor(pq)*2.3+seed+7.9);
    float fl2=0.8+0.12*sin(uTime*(5.0+6.0*p2)+p3*20.0)+0.08*sin(uTime*(13.0+9.0*p3)+p2*11.0);
    vec3 warm=mix(vec3(1.0,0.45,0.16), vec3(1.0,0.74,0.42), p2);
    emi=warm*(1.0+0.9*pane)*mix(0.5,1.0,step(0.08,p3))*fl*fl2*uLit*(1.0-lead*0.9)*(0.75+0.25*smoothstep(0.0,1.0,b));
#else
    emi=vec3(0.25,0.4,0.42)*0.04*(1.0-lead);
    col=vec3(0.01)*(1.0-lead)+vec3(0.05)*lead;
#endif
    h=-0.004*lead;
  } else if(kind==8){ // lantern glass
#ifndef ASH
    emi=vec3(1.0,0.6,0.27)*7.0*sFlick(uTime,seed)*uLit; col=vec3(0.3,0.2,0.1); rough=0.15;
#else
    col=vec3(0.03,0.04,0.035); rough=0.2;
#endif
  } else if(kind==9){ // spars: oiled pine, the lower masts bound with wooldings
    float gr=sVN(vec2(a*0.7,b*22.0+seed))*0.6+sVN(vec2(a*3.0,b*60.0))*0.4;
    col=vec3(0.2,0.14,0.085)*(0.75+0.4*gr*mid+0.2*big); rough=0.55;
    if(tone>0.5){ float wl=mod(a,1.35); float bnd=1.0-smoothstep(0.1,0.13,abs(wl-0.6)); col=mix(col,vec3(0.025,0.02,0.015),bnd); h=0.012*bnd*(0.6+0.4*sin(b*60.0))*mid; }
#ifdef ASH
    col=mix(vec3(0.05,0.048,0.045), vec3(0.24,0.235,0.22), smoothstep(0.3,0.8,gr*0.5+big*0.6)); rough=0.85;
    col=mix(col, vec3(0.6,0.585,0.54)*(0.8+0.35*gr), smoothstep(25.0,30.0,yD)*0.9);   // v25 pass 4: sun- and salt-bleached topmasts
    float cr=1.0-smoothstep(0.0,0.02+fw,abs(sVN(vec2(a*0.5,b*8.0+seed))-0.5)); col*=1.0-0.6*cr*mid; h-=0.005*cr*mid;
#endif
  } else if(kind==14){ col=vec3(0.32,0.035,0.02)*(0.8+0.4*big); rough=0.6;
#ifdef ASH
    col=vec3(0.09,0.05,0.04)*(0.8+0.4*big); rough=0.85;
#endif
  } else if(kind==15){ vec2 q=fract(vec2(a,b)/0.13); float hole=step(0.28,q.x)*step(q.x,0.92)*step(0.28,q.y)*step(q.y,0.92)*det;
    col=mix(vec3(0.2,0.17,0.13)*(0.8+0.4*big), vec3(0.01), hole); h=-0.03*hole; rough=0.75;
#ifdef ASH
    col=mix(vec3(0.12,0.115,0.11), vec3(0.01), hole);
#endif
  } else if(kind==16){ float tw=fract(a*9.0+b*5.0); col=vec3(0.22,0.17,0.1)*(0.7+0.4*tw); h=0.004*tw*det; rough=0.9;
#ifdef ASH
    col=vec3(0.16,0.155,0.14)*(0.7+0.4*tw);
#endif
  }
  // wet: darker, glossy, with water running down every vertical face
  float wet=uWet;
#ifdef ASH
  wet*=1.0;
#endif
  if(kind!=7 && kind!=8){
    col*=mix(1.0, 0.6, wet);
#ifdef ASH
    rough=mix(rough, 0.34, wet*0.8);   // r1: the ash ship's wet sheen held down (her port side read pale and clean)
    if(kind==0||kind==3||kind==2) sSpecK=0.55;
    if(kind==11) col*=1.9;   // r1: her transom is salt-bleached like her sides (it sat black, 10-12, beside a 65 side in the orbit)
#else
    rough=mix(rough, 0.14, wet*0.8);
#endif
    float vert=1.0-abs(wn.y);
    float rv=sVN(vec2(a*6.0+seed, b*0.5+uTime*1.6))*sVN(vec2(a*17.0, b*1.2+uTime*2.3));
    float riv=smoothstep(0.32,0.5,rv)*vert*wet*det;
    rough=mix(rough, 0.04, riv); col*=1.0-0.25*riv; h+=0.0015*riv;
  }
#ifdef ASH
  if(kind!=7 && kind!=8){ // v25c: the film running down her sides after each part breaks out of the sea (age from uSurfTex), ~2.6 m/s
    float surf=texture2D(uSurfTex, vec2(zD*uObjS*uSurfA.x+uSurfA.y, yD*uObjS*uSurfA.z+uSurfA.w)).r;
    float fz=exp(-max(0.0,uTime-surf)/3.6)*(1.0-smoothstep(49.6,53.1,uTime));
    float vrt=1.0-abs(wn.y);
    float xw=zD+0.3*sin(yD*0.7+seed)+0.25*sVN(vec2(zD*0.5,yD*0.3));
    float lane=sVN(vec2(xw*3.6,seed+2.0)), flow=sVN(vec2(xw*3.6+11.0,(yD+2.6*uTime/uObjS)*0.6));
    float rd=1.0-smoothstep(0.04,0.2,fw);
    float rv2=mix(0.15, smoothstep(0.55,0.8,lane)*smoothstep(0.3,0.72,flow), rd);
    float sheet=smoothstep(0.4,0.8,sVN(vec2(zD*0.5+5.0,(yD+1.4*uTime/uObjS)*0.25)));
    float film=fz*vrt*clamp(0.3*sheet+rv2,0.0,1.0);
    col*=1.0-0.4*film; rough=mix(rough,0.05,film); h+=0.0025*rv2*fz*vrt*det; sSpecK=mix(sSpecK,1.0,film); }
#endif
  col*=sm.w;
#ifndef ASH
  sFill=(kind==11||kind==4||kind==10||kind==13||kind==14||kind==2||kind==0) ? 0.8*smoothstep(18.6,20.2,zD) : 0.0;
#endif
}
vec3 sBump(vec3 P, vec3 N, float h){ vec3 sx=dFdx(P), sy=dFdy(P); vec3 r1=cross(sy,N), r2=cross(N,sx); float det=dot(sx,r1);
  vec2 dh=vec2(dFdx(h),dFdy(h)); vec3 g=sign(det)*(dh.x*r1+dh.y*r2); vec3 n=normalize(abs(det)*N-g); return any(isnan(n))?N:n; }
`;
const _mats = {};
const STATIC_U = {};
// v25b: one material per ship (programs are shared: same cache key), so each ship carries its own brace angles; the rest of the uniforms are shared
function staticMaterial(variant, BU) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.0, envMapIntensity: 0.9 });
  const U = STATIC_U[variant] || (STATIC_U[variant] = { uTime: { value: 0 }, uWet: { value: variant === 'ash' ? 0.8 : 0.3 }, uEmerge: { value: 1 }, uLit: { value: 1 },
    ...(variant === 'ash' ? { uSurfTex: { value: surfTex() }, uSurfA: { value: surfRemap() }, uObjS: { value: ASH.scale } } : {}) });
  m.userData.uniforms = U; m.userData.noWear = true; m.userData.objectSpace = true; m.userData.noBatch = true; m.name = 'galleon-' + variant;
  if (variant === 'ash') m.defines = { ASH: '' };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, BU);
    let v = sh.vertexShader; v = rep(v, '#include <common>', '#include <common>\nattribute vec4 aSU; attribute vec4 aSM; attribute float aBr; varying vec4 vSU; varying vec4 vSM; varying vec3 vSWP; varying vec3 vSWN;' + BRACE_GLSL);
    v = rep(v, '#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n objectNormal = brD(objectNormal, aBr);');
    v = rep(v, '#include <begin_vertex>', '#include <begin_vertex>\n transformed = brP(transformed, aBr);');
    v = rep(v, '#include <worldpos_vertex>', '#include <worldpos_vertex>\n vSU=aSU; vSM=aSM; vec4 sWP4=modelMatrix*vec4(transformed,1.0); vSWP=sWP4.xyz; vSWN=normalize(mat3(modelMatrix)*objectNormal);');
    sh.vertexShader = v;
    let f = sh.fragmentShader; f = rep(f, '#include <common>', '#include <common>\n' + STATIC_GLSL);
    f = rep(f, '#include <map_fragment>', `vec3 sN0=normalize(vSWN); float sfw=length(fwidth(vSU.xy)); vec3 sCol; float sRough, sMetal, sHgt; vec3 sEmi;
      shipSurf(vSU, vec4(floor(vSM.x+0.5), floor(vSM.y*100.0+0.5)/100.0, floor(vSM.z+0.5), vSM.w), sN0, sfw, sCol, sRough, sMetal, sEmi, sHgt);
#ifndef ASH
      { float sRange=smoothstep(110.0,300.0,length(vSWP-cameraPosition))*uTone.x; float lm=dot(sCol,vec3(0.3,0.59,0.11));   // (r4: setTone's sat also scales this range boost)
        sCol=mix(sCol, max(mix(vec3(lm),sCol,1.6),0.0)*0.7, sRange); sRough=mix(sRough, sRough*0.6, sRange); }   // r1: no pastel toys at 300 m
#endif
      { float lmT=dot(sCol,vec3(0.3,0.59,0.11)); sCol=mix(vec3(lmT),sCol,uTone.x)*(1.0-uTone.y)*(1.0-0.3*uTone.z); sRough=mix(sRough,0.12,0.8*uTone.z); }   // r4 M5: setTone
      diffuseColor.rgb *= sCol;`);
    f = rep(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = sRough;');
    f = rep(f, '#include <metalnessmap_fragment>', 'float metalnessFactor = sMetal;');
    f = rep(f, '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize((viewMatrix * vec4(sBump(vSWP, gl_FrontFacing ? sN0 : -sN0, sHgt), 0.0)).xyz);');
    f = rep(f, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += sEmi + sFill*0.55*diffuseColor.rgb*(0.25+0.75*max(0.0,normal.z));');
    f = rep(f, '#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular *= sSpecK; reflectedLight.indirectSpecular *= sSpecK;');
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'galleon-static-v6-' + variant;
  // the shadow caster: the yards turn in the shadow pass too
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  d.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, BU); let v = rep(sh.vertexShader, '#include <common>', '#include <common>\nattribute float aBr;' + BRACE_GLSL);
    sh.vertexShader = rep(v, '#include <begin_vertex>', '#include <begin_vertex>\n transformed = brP(transformed, aBr);'); };
  d.customProgramCacheKey = () => 'galleon-staticdepth-v1'; d.userData.noBatch = true; m.userData.depth = d;
  return m;
}

// ================================================================ sails: cloth in the vertex shader (pure in uTime and the wind)
// per vertex: position = rest point; aS = (u 0 port..1 starboard / along the lateen yard, v 0 head..1 foot, sail seed, kind + 10*mask);
// aTu, aTv = d rest / du, dv (m); aN = (rest normal toward the belly side, belly depth m); aG = (row width m, height m, tear, flags)
// kind: 0 square, 1 lateen; mask: 1 ASHEN (main topsail), 2 by Claude.ai (main course); tear: 0 whole, 1 ragged and holed, 2 strips;
// flags: 1 water holes (spritsail). Lettering (v25 review): ASHEN on the FORE topsail, by Claude.ai on the FORE course
const SAIL_VERT = NOISE + /* glsl */`
uniform float uTime, uGust, uFill, uLimp, uCalm; uniform vec3 uWindW; uniform vec4 uLetBox;
attribute vec4 aS; attribute vec3 aTu; attribute vec3 aTv; attribute vec4 aN; attribute vec4 aG; attribute float aBr;
varying vec4 vS; varying vec4 vG; varying vec3 vSWP; varying vec3 vSWN; varying float vFold; varying vec3 vSO; varying float vBelly;
float sPh; vec3 sWindL; float sStr; vec3 sAN, sATu, sATv;   // the rest frame, braced
` + BRACE_GLSL + /* glsl */`
#ifdef ASH
// v25 pass 4 (Fable: "flat boards, the title sail reads as a painted wall"): the old ship's cloth lives. A breathing belly, gust
// pressure fronts running up the cloth, crossing ripples, luff/leech and foot flutter, in-plane sway (the seams wander with the
// cloth), and rags that stream forward and snap. In the lettered sail's word box the motion is calmed by uCalm (the title hold):
// ripples still run through the canvas (they show in the shading) but the glyphs stay put (CPU check: /tmp/glyphmove.mjs).
vec3 sailD(float u, float v){
  float W=aG.x, H=aG.y; float xm=(u-0.5)*W, ym=v*H; float kind=mod(aS.w,10.0); float t=uTime; float ph=sPh+aS.z*6.283;
  float fill=clamp(dot(sWindL,sAN)*1.3,-0.35,1.0)*sStr*uFill;
  float uu=clamp(u,0.0,1.0), vv=clamp(v,0.0,1.0);
  float bu=pow(sin(3.14159*uu),0.8);
  float bv=vv<0.6 ? sin(1.5708*vv/0.6) : 1.0-0.45*pow((vv-0.6)/0.4,2.0);
  float pin=1.0;
  if(kind>0.5){ vec2 dc=vec2(uu-0.72,vv-1.0); pin=1.0-exp(-dot(dc,dc)/0.02); bv=sin(3.14159*min(vv,1.0)*0.55); xm=u*W; }
  // the word box (lettered sail only): 1 inside the glyphs' box (with a soft 1.5 m margin), times uCalm
  float zone=0.0;
  if(aS.w>9.5){ float zx=smoothstep(uLetBox.x-1.5,uLetBox.x,xm)*(1.0-smoothstep(uLetBox.y,uLetBox.y+1.5,xm));
    float zy=smoothstep(uLetBox.z-1.5,uLetBox.z,ym)*(1.0-smoothstep(uLetBox.w,uLetBox.w+1.5,ym)); zone=zx*zy*uCalm; }
  float qn=1.0-0.62*zone, qb=1.0-0.8*zone, qi=1.0-0.92*zone, qe=1.0-0.75*zone;
  float g=uGust;
  // the belly breathes: slow pumping, gust surges
  float br=1.0+qb*(0.15*sin(1.15*t+ph)+0.08*sin(2.45*t+1.7*ph)+0.16*g*sin(0.55*t+0.5*ph));
  float belly=aN.w*fill*bu*bv*br*pin;
  // gust pressure fronts running up the cloth (foot to head), patchy
  float env=0.62+0.38*sin(0.37*t+0.19*xm+ph);
  float front=0.3*(0.6+0.6*g)*sin(0.42*ym+0.12*xm+2.6*t+ph)*bu*bv;
  // running ripples: a long diagonal, a crossing one, a short chop
  float rip=(0.24*sin(0.55*xm+0.95*ym-3.9*t+ph)+0.15*(0.5+0.7*g)*sin(-0.8*xm+1.55*ym-5.3*t+2.0*ph)+0.07*sin(0.4*xm+2.3*ym-7.1*t+0.7*ph))
           *env*(0.35+0.65*bu)*(0.25+0.75*vv);
  // luff and leech flutter (both side edges), foot flutter
  float edgeU=exp(-uu*W/1.8)+exp(-(1.0-uu)*W/1.8);
  float agit=sStr*(1.0-0.6*uLimp);
  float yw=ym+2.0*sin(0.4*ym+ph)+0.9*sin(0.93*ym+2.1*ph);   // r1: the scallops' wavelength wanders (+-40 %), no equal teeth
  float lf=(0.26+0.24*g)*agit*(sin(2.2*yw-9.0*t+ph*1.3)+0.35*sin(4.1*yw-14.0*t+ph))*edgeU*(0.25+3.0*vv*(1.0-vv));
  float ff=(0.28+0.22*g)*agit*(sin(1.7*xm-10.0*t+ph*0.7)+0.3*sin(3.3*xm-15.0*t+ph))*exp(-(1.0-vv)*H/1.7)*sin(3.14159*uu);
  float dc0=length(vec2(uu*W,(1.0-vv)*H)), dc1=length(vec2((1.0-uu)*W,(1.0-vv)*H));
  float wr=(0.06+0.03*sin(3.1*t+ph))*(sin(4.5*(xm*0.7071+ym*0.7071)-2.0*t)*exp(-dc0/3.2)*(1.0-exp(-dc0/0.6))
          +sin(4.5*(-xm*0.7071+ym*0.7071)-2.0*t)*exp(-dc1/3.2)*(1.0-exp(-dc1/0.6)));   // v25c r4 m1: 4.5 (was 9: aliased into a diamond moire on the mesh)
  float hw=0.04*sin(4.0*xm+0.5*ph-1.5*t)*exp(-ym/1.1)*min(1.0,ym/0.25);
  float n=belly+(qn*(front+rip)+qe*(lf+ff)+wr*sStr+hw)*pin;
  vec3 tu=normalize(sATu), tv=normalize(sATv);
  float lat=kind<0.5 ? -(uu-0.5)*W*0.05*bu*bv*fill*br : 0.0;
  // in-plane sway: the cloth gathers and slides a little, so the seams wander with it
  lat+=qi*(0.16*sin(0.9*ym-3.1*t+ph)*bu*vv+0.1*sin(0.5*xm+1.3*ym-4.4*t+1.3*ph)*bu*bv)*sStr*pin;
  float vt=qi*0.1*sin(0.7*xm-2.7*t+0.4*ph)*bu*vv*vv*sStr*pin;
  lat+=qe*0.22*agit*sin(2.0*yw-8.4*t+ph*1.7)*edgeU*vv;   // the leech's edge flicks sideways
  // limp (still under water / just risen): no wind in it; the cloth flogs and sways, heavy with water
  float limp=(0.9*sin(1.6*t+ph+0.35*xm)+0.45*sin(3.7*t-0.6*ym+2.0*ph)+0.25*sin(6.3*t+0.9*xm-0.8*ym))*vv*bu;
  n=mix(n, limp, uLimp); lat+=uLimp*0.35*sin(1.2*t+ph+0.5*ym)*vv*bu;
  if(kind<0.5){ float sg=clamp((uu-0.5)*4.0,-1.0,1.0); lat-=uLimp*sg*0.04*W*sin(3.14159*vv)*(0.8+0.2*sin(0.7*t+ph));   // r1: wet cloth sags
    vt+=uLimp*0.035*W*sin(3.14159*uu)*vv*vv; }
  if(aG.z>1.5){ // rags: each strip streams forward with the wind and snaps (the same strips as the fragment's cut)
    float nc=aG.z>2.5?7.0:9.0, wa=aG.z>2.5?0.25:0.35, wv=aG.z>2.5?4.0:5.0;
    float si=floor(uu*nc+wa*sin(vv*wv+aS.z*20.0)); float hs=fract(sin(si*91.7+aS.z*13.0)*4375.5); float p2=si*1.9+ph+hs*4.0;
    float om=7.5+3.5*hs; float ph3=om*t-0.9*ym+p2;
    float snap=sin(ph3)+0.38*sin(2.0*ph3+0.4)+0.16*sin(3.0*ph3+0.9);   // a cracking, saw-toothed beat
    float amp=(0.55+0.55*hs)*(0.6+0.5*g)*sStr*(1.0-0.5*uLimp);
    float strm=(0.32+0.12*hs)*H*vv*vv*(0.75+0.25*g*sin(0.8*t+si))*fill/max(sStr,0.3);
    n=belly*0.25+strm+amp*pow(vv,1.3)*snap+0.25*vv*sin(4.7*t+si*3.1);
    lat=vv*vv*(0.5+0.4*hs)*sin(2.1*t+si*2.7+hs*3.0)*sStr+0.2*vv*snap*hs;
    vt=-0.06*H*vv*vv*fill/max(sStr,0.3);   // streaming shortens the drop
    n=mix(n, limp*1.3, uLimp);
  }
  return sAN*n+tu*lat+tv*vt;
}
#else
vec3 sailD(float u, float v){
  float W=aG.x, H=aG.y; float xm=(u-0.5)*W, ym=v*H; float kind=mod(aS.w,10.0); float t=uTime; float ph=sPh+aS.z*6.283;
  float fill=clamp(dot(sWindL,sAN)*1.3,-0.35,1.0)*sStr*uFill;
  float uu=clamp(u,0.0,1.0), vv=clamp(v,0.0,1.0);
  float bu=pow(sin(3.14159*uu),0.8);
  float bv=vv<0.6 ? sin(1.5708*vv/0.6) : 1.0-0.45*pow((vv-0.6)/0.4,2.0);
  float pin=1.0;
  if(kind>0.5){ vec2 dc=vec2(uu-0.72,vv-1.0); pin=1.0-exp(-dot(dc,dc)/0.02); bv=sin(3.14159*min(vv,1.0)*0.55); xm=u*W; }
  float calm=aS.w>9.5 ? 0.4 : 1.0;   // the lettered sails (mask) ripple moderately so the words hold their shape
  float br=1.0+calm*(-0.1+0.06*sin(1.3*t+ph)+0.04*sin(2.9*t+1.7*ph)+0.1*uGust*sin(0.8*t+ph*0.5)+0.09*sin(3.1*t+2.3*ph)+0.05*sin(4.6*t+0.7*ph));   // r1: >= 0.15 m at 0.3-0.8 Hz
  float belly=aN.w*fill*bu*bv*br*pin;
  float edgeU=exp(-uu*W/1.5)+exp(-(1.0-uu)*W/1.5);
  float agit=sStr*(1.0-0.6*uLimp);
  float gw=calm*(0.05+0.09*uGust)*sin(0.75*xm+1.05*ym-4.6*t+ph)*bu*vv;
  float lf=calm*(0.13+0.12*uGust)*agit*sin(2.5*ym+1.4*sin(0.5*ym+ph)-8.2*t+ph*1.3)*edgeU*4.0*vv*(1.0-vv);
  float ff=calm*(0.11+0.12*uGust)*agit*sin(1.8*xm-9.3*t+ph*0.7)*exp(-(1.0-vv)*H/1.0)*sin(3.14159*uu);
  float dc0=length(vec2(uu*W,(1.0-vv)*H)), dc1=length(vec2((1.0-uu)*W,(1.0-vv)*H));
  float wr=0.032*sin(12.0*(xm*0.7071+ym*0.7071))*exp(-dc0/2.6)*(1.0-exp(-dc0/0.6))
          +0.032*sin(12.0*(-xm*0.7071+ym*0.7071))*exp(-dc1/2.6)*(1.0-exp(-dc1/0.6));
  float hw=0.028*sin(10.5*xm+0.5*ph)*exp(-ym/0.9)*min(1.0,ym/0.2);
  float n=belly+(gw+lf+ff+wr*sStr+hw)*pin;
  vec3 tu=normalize(sATu);
  float lat=kind<0.5 ? -(uu-0.5)*W*0.05*bu*bv*fill : 0.0;
  // limp (still under water / just risen): the cloth hangs and sways
  n=mix(n, 0.4*sin(0.9*t+ph+xm*0.3)*vv*bu, uLimp);
  if(aG.z>1.5){ // torn to strips: each strip hangs and swings on its own
    float si=floor(uu*9.0+0.35*sin(vv*5.0+aS.z*20.0)); float hs=fract(sin(si*91.7+aS.z*13.0)*4375.5);
    n=belly*0.3+vv*vv*(0.45+0.4*hs)*sin(2.1*t+si*1.9+ph)+0.22*vv*sin(4.7*t+si*3.1);
    lat+=vv*vv*0.4*sin(1.7*t+si*2.7);
  }
  return sAN*n+tu*lat;
}
#endif
`;
const SAIL_FRAG = NOISE + /* glsl */`
uniform float uTime, uWet, uTrans, uFlashI, uFoldK, uDebugInk, uSoak; uniform vec3 uKeyDir, uKeyCol, uFlashDir; uniform sampler2D uMask; uniform vec4 uMaskWH;
varying vec4 vS; varying vec4 vG; varying vec3 vSWP; varying vec3 vSWN; varying float vFold; varying vec3 vSO; varying float vBelly; uniform vec3 uTone;
#ifdef ASH
uniform sampler2D uSurfTex; uniform vec4 uSurfA;
#endif
// a bump from a height field h (metres) on a surface at P with normal N (any one space): the running film's beads catch the light
vec3 fBump(vec3 P, vec3 N, float h){ vec3 sx=dFdx(P), sy=dFdy(P); vec3 r1=cross(sy,N), r2=cross(N,sx); float det=dot(sx,r1);
  vec2 dh=vec2(dFdx(h),dFdy(h)); vec3 g=sign(det)*(dh.x*r1+dh.y*r2); vec3 n=normalize(abs(det)*N-g); return any(isnan(n))?N:n; }
float sBurn=0.0, sLetHole=0.0;
// 1 = cloth, 0 = hole
float sailCloth(){
  float u=vS.x, v=vS.y; float W=vG.x, H=vG.y; float xm=(u-0.5)*W, ym=v*H; float seed=vS.z; float code=floor(vS.w/10.0+0.01);
  float cl=1.0;
  if(vG.w>0.5){ vec2 q1=vec2(xm+W*0.36, ym-H*0.86), q2=vec2(xm-W*0.36, ym-H*0.86); cl*=step(0.11,length(q1))*step(0.11,length(q2)); }   // r4 m2: halved
#ifdef ASH
  float tear=vG.z;
  float dE=min(min(u*W,(1.0-u)*W),(1.0-v)*H);
  float rag=0.25+0.9*sFbm(vec2(xm*0.5,ym*0.5)+seed*7.0)+0.15*sVN(vec2(xm*7.0,ym*7.0));
  if(tear>0.5) cl*=step(rag*(code>0.5?0.35:1.0), dE+0.15);
  float hz=sFbm(vec2(xm,ym)*0.32+seed*3.1)+0.08*sVN(vec2(xm,ym)*6.0);
  float hT=code>0.5 ? 0.97 : 0.74;
  if(tear>0.5) cl*=step(hz, hT);
  if(tear>2.5){ float si=floor(u*7.0+0.25*sin(v*4.0+seed*20.0)); float fu=fract(u*7.0+0.25*sin(v*4.0+seed*20.0));
    float keep=step(0.3,sH(vec2(si*1.7,seed+5.0))); float wd=0.22+0.28*sH(vec2(si,seed+2.0));
    cl*=keep*step(0.5-wd*0.5,fu)*step(fu,0.5+wd*0.5); float len=0.12+0.42*sH(vec2(si*3.3,seed+1.0)); cl*=step(v, len+0.05*sVN(vec2(u*50.0,seed))); }
  else if(tear>1.5){ float si=floor(u*9.0+0.35*sin(v*5.0+seed*20.0)); float fu=fract(u*9.0+0.35*sin(v*5.0+seed*20.0));
    float gap=0.3+0.3*sH(vec2(si,seed)); cl*=step(gap*0.5,fu)*step(fu,1.0-gap*0.5);
    float len=0.3+0.55*sH(vec2(si*3.3,seed+1.0)); cl*=step(v, len+0.06*sVN(vec2(u*60.0,seed))); }
  if(code>0.5){ // the cut-out letters: clean cuts with a little fraying
    float ox=uMaskWH.x, oy=uMaskWH.y; if(code>1.5){ ox=uMaskWH.z; oy=uMaskWH.w; }
    vec2 fr=vec2(sVN(vec2(xm,ym)*14.0+seed), sVN(vec2(ym,xm)*14.0-seed))-0.5;
    vec2 mc=vec2(0.5-xm/ox, (code<1.5 ? 1.0-(ym/oy)*0.5 : 0.5-(ym/oy)*0.5)) + fr*vec2(0.04/ox,0.04/oy);
    vec2 mkg=texture2D(uMask, mc).rg; float mk=mkg.r;
    float thr=0.5+0.18*(sVN(vec2(xm,ym)*30.0+seed)-0.5);
    float inside=step(0.0,mc.x)*step(mc.x,1.0)*step(code<1.5?0.5:0.0, mc.y)*step(mc.y, code<1.5?1.0:0.5);
    float thread=step(0.985, fract(ym*9.0+0.3*sVN(vec2(xm*3.0,seed))))*step(mk,0.8);
    float cut=step(thr,mk)*inside*(1.0-thread); sLetHole=cut*step(0.5,cl); cl*=1.0-cut;
    // burnt through: a charred band round every cut (ragged), darkest at the cut
    float rg=sVN(vec2(xm,ym)*7.0+seed*3.0)*0.65+sVN(vec2(xm,ym)*19.0-seed)*0.35;
    sBurn=inside*smoothstep(0.02,0.42,mkg.g*(0.7+0.7*rg)+0.4*mk);
  }
#endif
  return cl;
}
`;
let _maskTex = null;
// the letter mask: top half "ASHEN" (fore topsail), bottom half "by Claude.ai" (fore course); metric regions MASK_WH (design units)
// v25 pass 2 (final-frame layout): ASHEN centred at 36 % of the fore topsail's height from its foot, 15 m wide on the ash ship
// (cap 6.6 m); by Claude.ai centred at 78 % of the fore course's height from its foot, 19.5 m wide (cap 3 m). Regions: [W, H] metres
// from the sail's centreline and its head (design units; the ash ship is built at ASH.scale).
const FT = { head: 29.4 - 0.2 - 0.12, foot: 18.4 + 0.55 }, FC = { head: 18.4 - 0.3 - 0.12, foot: 9.0 };
// pass 3: ASHEN's ink box centred at 30 % of the topsail's height from its foot; by Claude.ai's at 88 % of the course's, its ink top kept
// >= 0.3 m (design) under the head (the yard); the true ink extents are measured from the mask's pixels (INK)
// pass 3b (round 0b): BOTH words on the fore topsail: ASHEN centred at y 36.0 (ash-local), ink 16 m wide, cap 5 m; by Claude.ai under it
// centred at y 30.6, ink 11 m, cap 1.8 m; the fore course plain
// pass 4 (round 0c: no mast, stay or top inside any glyph from the title hold on her centreline): the words are set glyph by glyph
// with tracking, so the centreline (x 0) falls in a gap. ASHEN: the H|E gap straddles x 0 (>= GAP_A wide: the topmast seen through
// the cuts, the stays in front); the word ~16 m wide. by Claude.ai (upright now): flush left under ASHEN, ending GAP_B short of x 0
// (the lower masthead and the cap sit behind its band). Coordinates: r = the reader's x seen from ahead = -x local (design metres).
const GAP_A = 0.92 / ASH.scale, GAP_B = 0.82 / ASH.scale;
const LETTERS = { ashen: { y: 36.15 / ASH.scale, w: 16.0 / ASH.scale, cap: 4.6 / ASH.scale, gapAt: 2, gap: GAP_A },
  by: { y: 30.95 / ASH.scale, cap: 1.62 / ASH.scale, track: 0.07 / ASH.scale, rR: -GAP_B } };
const INK = {};   // design metres: { xMin, xMax, yMin, yMax } per word (x = local x, y = height)
const MASK_WH = [17.0, FT.head - FT.foot, 19.5, FC.head - FC.foot];
let LETTER_SPAN = null;   // [yMin, yMax] design metres, measured from the font
let LETTER_GLYPHS = null; // per glyph: { word, ch, xMin, xMax } design metres (local x), for the gap checks
function letterMask() {
  if (_maskTex) return _maskTex;
  // R: the cut (sharp), G: a wide blur of the same glyphs (the charred band round each cut is read from it)
  const N = 2048, c = document.createElement('canvas'); c.width = N; c.height = N; const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.fillRect(0, 0, N, N); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  const head = FT.head, [Wm, Hm] = [MASK_WH[0], MASK_WH[1]]; const sx = N / Wm, sy = (N / 2) / Hm;
  LETTER_GLYPHS = [];
  // lay out txt: glyph advances + tracking T; ASHEN solves (condense, T) for its width and the centred gap, line 2 its condense for [rL, rR]
  const lay = (key, txt, font, capTxt, L, band) => {
    g.font = font; const m = g.measureText(txt); const s = L.cap / g.measureText(capTxt).actualBoundingBoxAscent;   // metres per font px (vertical)
    const ch = [...txt].map((k) => { const q = g.measureText(k); return { k, adv: q.width, Lb: q.actualBoundingBoxLeft, Rb: q.actualBoundingBoxRight, ink: k !== ' ' }; });
    const n = ch.length - 1; const A = ch.slice(0, n).reduce((a, q) => a + q.adv, 0), E = ch[0].Lb + ch[n].Rb;
    let X, T, P0;
    if (L.gapAt != null) { const k = L.gapAt; const gk = ch[k].adv - ch[k + 1].Lb - ch[k].Rb;
      X = (L.w - n * L.gap) / (A + E - n * gk); T = L.gap - X * gk;
      let Pk = -L.gap / 2 - X * ch[k].Rb; P0 = Pk; for (let i = 0; i < k; i++) P0 -= X * ch[i].adv + T; }
    else { T = L.track; X = (L.rR - L.rL - n * T) / (A + E); P0 = L.rL + X * ch[0].Lb; }
    const top = L.y + (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) * s / 2; const base = top - m.actualBoundingBoxAscent * s;
    let P = P0; const pens = ch.map((q) => { const p = P; P += X * q.adv + T; return p; });
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const [col, blur] of [['#ff0000', 2], ['#00ff00', band]]) { g.save(); g.fillStyle = col; g.filter = `blur(${blur}px)`;
      ch.forEach((q, i) => { if (!q.ink) return; g.save(); g.translate(N / 2 + pens[i] * sx, (head - base) * sy); g.scale(sx * X, sy * s); g.fillText(q.k, 0, 0); g.restore(); });
      g.restore(); }
    g.restore();
    ch.forEach((q, i) => { if (q.ink) LETTER_GLYPHS.push({ word: key, ch: q.k, xMin: -(pens[i] + X * q.Rb), xMax: -(pens[i] - X * q.Lb) }); });
    // the true ink, as built: scan the cut channel
    const r0 = Math.max(0, Math.floor((head - top - 0.3) * sy)), r1 = Math.min(N / 2, Math.ceil((head - base + m.actualBoundingBoxDescent * s + 0.3) * sy));
    const img = g.getImageData(0, 0, N, N / 2).data; let x0 = N, x1 = -1, y0 = N, y1 = -1;
    for (let y = r0; y < r1; y++) for (let x = 0; x < N; x++) if (img[(y * N + x) * 4] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    INK[key] = { xMin: (0.5 - (x1 + 1) / N) * Wm, xMax: (0.5 - x0 / N) * Wm, yMax: head - y0 / sy, yMin: head - (y1 + 1) / sy, condense: X / s, track: T };
  };
  lay('ashen', 'ASHEN', 'bold 200px "Times New Roman", Times, serif', 'H', LETTERS.ashen, 30);
  // line 2 flush left with ASHEN's ink (its left end, the reader's left = +x)
  LETTERS.by.rL = -INK.ashen.xMax;
  lay('by', 'by Claude.ai', 'bold 200px "Times New Roman", Times, serif', 'C', LETTERS.by, 12);   // a narrower char band on the small word
  LETTER_SPAN = [Math.min(INK.ashen.yMin, INK.by.yMin), Math.max(INK.ashen.yMax, INK.by.yMax)];
  _maskTex = new THREE.CanvasTexture(c); _maskTex.colorSpace = THREE.NoColorSpace; _maskTex.generateMipmaps = true; _maskTex.minFilter = THREE.LinearMipmapLinearFilter; _maskTex.anisotropy = 8; _maskTex.needsUpdate = true;
  return _maskTex;
}
// the word box on the lettered sail in sail coordinates (xm = local x, ym = metres down from the head), design metres
function letterBox() { letterMask(); const a = INK.ashen, b = INK.by;
  return [Math.min(a.xMin, b.xMin), Math.max(a.xMax, b.xMax), FT.head - Math.max(a.yMax, b.yMax), FT.head - Math.min(a.yMin, b.yMin)]; }
const SAIL_U = {}; // shared uniforms per variant
function sailUniforms(variant, S) {
  if (SAIL_U[variant]) return SAIL_U[variant];
  const U = { uTime: { value: 0 }, uGust: { value: 0.3 }, uFill: { value: 1 }, uLimp: { value: 0 }, uWindW: { value: V(0, 0, -15) }, uWet: { value: variant === 'ash' ? 0.6 : 0.15 },
    uTrans: { value: variant === 'ash' ? 0.32 : 0.36 }, uFlashI: { value: 0 }, uKeyDir: { value: KEY_DIR.clone() }, uKeyCol: { value: new THREE.Color(KEY_COLOR).multiplyScalar(1.8) }, uFlashDir: { value: KEY_DIR.clone() },
    uMask: { value: variant === 'ash' ? letterMask() : null }, uMaskWH: { value: new THREE.Vector4(...MASK_WH.map((x) => x * S)) },
    uSoak: { value: 0 }, uCalm: { value: 0 }, uLetBox: { value: new THREE.Vector4(0, 0, 0, 0) }, uFoldK: { value: variant === 'ash' ? 1.1 : 0.0 }, uDebugInk: { value: 0 } };
  if (variant === 'ash') { const b = letterBox(); U.uLetBox.value.set(b[0] * S, b[1] * S, b[2] * S, b[3] * S); U.uSurfTex = { value: surfTex() }; U.uSurfA = { value: surfRemap() }; }
  SAIL_U[variant] = U; return U;
}
function sailVertexPatch(v, withNormal) {
  v = rep(v, '#include <common>', '#include <common>\n' + SAIL_VERT);
  const pre = `sPh=dot(modelMatrix[3].xyz, vec3(0.071,0.0,0.053)); vec3 sWW=transpose(mat3(modelMatrix))*uWindW; sWindL=normalize(sWW+vec3(1e-5)); sStr=clamp(length(uWindW)/15.0,0.0,1.4);
    vS=aS; vG=aG; sAN=brD(aN.xyz,aBr); sATu=brD(aTu,aBr); sATv=brD(aTv,aBr); vec3 sD0=sailD(aS.x,aS.y);`;
  if (withNormal) {
    v = rep(v, '#include <beginnormal_vertex>', pre + `
    const float sE=0.012; vec3 sDu=sailD(aS.x+sE,aS.y), sDv=sailD(aS.x,aS.y+sE);
    vec3 sTu=sATu+(sDu-sD0)/sE, sTv=sATv+(sDv-sD0)/sE; vec3 objectNormal=normalize(cross(sTu,sTv)); if(dot(objectNormal,sAN)<0.0) objectNormal=-objectNormal;
    vec3 sL=normalize(sAN*0.55+normalize(sATu)*0.45-normalize(sATv)*0.7); vFold=dot(objectNormal,sL)-dot(sAN,sL); vBelly=dot(objectNormal,sAN);
    #ifdef USE_TANGENT
      vec3 objectTangent = vec3( tangent.xyz );
    #endif`);
    v = rep(v, '#include <begin_vertex>', '#include <begin_vertex>\n transformed = brP(transformed, aBr) + sD0;');
    v = rep(v, '#include <worldpos_vertex>', '#include <worldpos_vertex>\n vSWP=(modelMatrix*vec4(transformed,1.0)).xyz; vSWN=normalize(mat3(modelMatrix)*objectNormal); vSO=transformed;');
  } else {
    v = rep(v, '#include <begin_vertex>', pre + '\n vFold=0.0; vBelly=1.0; vec3 transformed = brP(vec3( position ), aBr) + sD0; vSO=transformed; vSWP=(modelMatrix*vec4(transformed,1.0)).xyz; vSWN=vec3(0.0,1.0,0.0);');
  }
  return v;
}
function sailMaterial(variant, S, BU) {   // v25b: one per ship (its brace uniforms), programs shared
  const U = sailUniforms(variant, S);
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.7 });
  m.userData.uniforms = U; m.userData.objectSpace = true; m.userData.noBatch = true; m.userData.noWear = true; m.name = 'galleon-sail-' + variant;
  if (variant === 'ash') m.defines = { ASH: '' };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, BU);
    sh.vertexShader = sailVertexPatch(sh.vertexShader, true);
    let f = sh.fragmentShader; f = rep(f, '#include <common>', '#include <common>\n' + SAIL_FRAG);
    f = rep(f, '#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n float sCl=sailCloth(); if(sCl<0.5 && !(uDebugInk>0.5 && sLetHole>0.5)) discard;');
    f = rep(f, '#include <map_fragment>', `
      float u=vS.x, v=vS.y; float W=vG.x, H=vG.y; float xm=(u-0.5)*W, ym=v*H; float seed=vS.z; float kind=mod(vS.w,10.0);
      if(kind>0.5) xm=u*W;
      float sfw=length(fwidth(vec2(xm,ym))); float sdet=1.0-smoothstep(0.02,0.12,sfw);
      // cloths ~0.6 m wide, sewn seams, a bolt rope round the edges, reef bands on the topsails, patches, grime from the yards
      float cw=0.62; float cx=fract(xm/cw+0.5); float seam=(1.0-smoothstep(0.0,0.035+sfw,min(cx,1.0-cx)*cw))*sdet;
      float cid=floor(xm/cw+0.5); float ctone=sH(vec2(cid,seed));
      float edge=min(min(u,1.0-u)*W, min(v*H,(1.0-v)*H)); if(kind>0.5) edge=min(v*H, u*W);
      float bolt=1.0-smoothstep(0.06,0.1+sfw,edge);
      float reef=(H>8.0 && H<12.5 && kind<0.5) ? (1.0-smoothstep(0.04,0.07+sfw,abs(ym-H*0.2)))*sdet : 0.0;
      vec2 pcl=vec2(floor(xm/cw+0.5), floor(ym/1.3)); vec2 pf=vec2(fract(xm/cw+0.5), fract(ym/1.3)); float sPatch=step(0.93,sH(pcl+seed*7.0))*step(0.12,pf.x)*step(pf.x,0.88)*step(0.15,pf.y)*step(pf.y,0.85)*sdet;
      float lcodeG=floor(vS.w/10.0+0.01);
      float grime=0.65*(1.0-smoothstep(0.0,H*0.35,ym))*sVN(vec2(xm*1.2,ym*0.15)+seed) + 0.25*smoothstep(lcodeG>0.5 ? 0.85 : 0.6,1.0,v);   // r4 item 5: the lettered sail's foot grime 0.15 H
      float streak=sVN(vec2(xm*3.0+seed,ym*0.08))*sVN(vec2(xm*11.0,ym*0.3));
      float wFilm=0.0, wRiv=0.0;   // v25c: the running film (ash only)
#ifndef ASH
      vec3 canvas=mix(vec3(0.46,0.43,0.36), vec3(0.53,0.5,0.42), ctone)*(0.92+0.1*sFbm(vec2(xm,ym)*0.8+seed));
      canvas=mix(canvas, canvas*vec3(0.86,0.8,0.7), sPatch);
      canvas*=1.0-0.28*grime-0.18*smoothstep(0.55,0.9,streak);
      canvas*=0.86*mix(0.68,1.1,smoothstep(0.78,0.995,vBelly));   // r4 M3: heavy wet canvas: a darker luff and leech, a lighter belly
#else
      vec3 canvas=mix(vec3(0.085,0.083,0.08), vec3(0.15,0.147,0.14), ctone)*(0.8+0.35*sFbm(vec2(xm,ym)*0.6+seed));
      float mil=smoothstep(0.55,0.8,sFbm(vec2(xm,ym)*0.9+seed*4.0)); canvas=mix(canvas, vec3(0.05,0.055,0.045), mil*0.7);
      canvas=mix(canvas, canvas*0.6, sPatch); canvas*=1.0-0.35*grime-0.25*smoothstep(0.5,0.9,streak);
      canvas=mix(canvas, vec3(0.3,0.29,0.27), smoothstep(0.68,0.88,sFbm(vec2(xm*0.7,ym*0.25)+seed*2.0))*0.35);
      float lcode=floor(vS.w/10.0+0.01);
      if(lcode>0.5){ // the lettered sails: bleached, salt-white weathering, so the burnt letters stand out
        float bl=sFbm(vec2(xm*0.35,ym*0.5)+seed*5.0); vec3 pale=mix(vec3(0.024,0.023,0.021), vec3(0.042,0.04,0.038), smoothstep(0.3,0.75,bl));
        pale*=1.0-0.18*smoothstep(0.55,0.9,streak)-0.12*grime; canvas=mix(canvas, pale, 0.9); }
#endif
#ifndef ASH
      seam*=0.45;   // r4 M3: subtler seams on the fleet (no gridded panes)
#endif
      canvas*=1.0-0.22*seam-0.35*bolt-0.2*reef; canvas*=mix(1.0,0.62,uWet);
      { float lmT=dot(canvas,vec3(0.3,0.59,0.11)); canvas=mix(vec3(lmT),canvas,uTone.x)*(1.0-uTone.y)*(1.0-0.3*uTone.z); }   // r4 M5: setTone
#ifdef ASH
      canvas*=mix(1.0,0.36,uSoak);   // r1: soaked when she surfaces (no pale slabs), dries over b82-94
      if(vG.z>1.5){ float nc=vG.z>2.5?7.0:9.0, wa=vG.z>2.5?0.25:0.35, wv=vG.z>2.5?4.0:5.0; float si=floor(u*nc+wa*sin(v*wv+seed*20.0));
        canvas*=0.55+0.7*sH(vec2(si*2.3,seed+9.0)); }   // r1: each rag its own tone (no picket fence)
#endif
#ifdef ASH
      { // burnt letters: scorched tan fading into the canvas, near-black brown char at the cut (no glow)
        // pass 4: a wider, darker char (the cut-out reads against it; a pale scorch ring had lifted the cloth round the words)
        float bt=smoothstep(0.0,0.4,sBurn), bc=smoothstep(0.28,0.75,sBurn);
        canvas=mix(canvas, vec3(0.07,0.047,0.028)*(0.75+0.4*sVN(vec2(xm,ym)*11.0)), bt*0.85);
        canvas=mix(canvas, vec3(0.012,0.009,0.007), bc); }
#endif
#ifdef ASH
      if(lcodeG>0.5) canvas*=clamp(1.0+0.4*vFold,0.75,1.25)*(1.0+0.72*smoothstep(0.6,0.97,v)); else canvas*=clamp(1.0+uFoldK*vFold,0.5,1.4);   // + a bounce off the sea under her foot   // the folds read in any light (r4 item 5: gentler on the lettered sail: no dark band along its foot)
      if(vG.z<0.5) { canvas*=0.7; }   // r4 m3: her one whole sail (the fore course) toned down: no pale curtain under the letters
      { // v25c (the producer: "water gushing through the sails"): the water that drains over the cloth shows ON it, a running film on both faces:
        // heaviest as each part breaks out of the sea (age from uSurfTex), draining over a few seconds (faster aloft), gathering toward the foot;
        // rivulets in wandering, broken lanes down the cloth at ~3.4 m/s, sheets at ~1.8 m/s. Darker, glossy, beaded (bump), glinting.
        float surf=texture2D(uSurfTex, vec2(vSO.z*uSurfA.x+uSurfA.y, vSO.y*uSurfA.z+uSurfA.w)).r;
        float fv=clamp(v,0.0,1.0); float tau=mix(4.2,1.6,smoothstep(18.0,58.0,vSO.y))*(1.0+0.7*fv);
        float fz=exp(-max(0.0,uTime-surf)/tau)*(1.0-smoothstep(49.6,53.1,uTime));
        float face=gl_FrontFacing?0.0:1.0;
        float xw=xm+0.55*sin(ym*0.45+seed*7.0+face*2.0)+0.45*sVN(vec2(xm*0.5+face*4.0,ym*0.3));
        float lane=sVN(vec2(xw*3.4,seed*3.0+face*7.0))*0.7+0.3*sVN(vec2(xw*9.0,ym*0.2+seed)), flow=sVN(vec2(xw*3.4+11.0,(ym-3.4*uTime)*0.5+face*5.0));
        float rd=1.0-smoothstep(0.05,0.22,sfw);
        float riv=mix(0.12, smoothstep(0.6,0.82,lane)*smoothstep(0.38,0.78,flow), rd);
        float sheet=smoothstep(0.35,0.85,sVN(vec2(xm*0.35+3.0+face,(ym-1.8*uTime)*0.16)))*(0.6+0.4*sVN(vec2(xm*1.3,ym*0.4-uTime)));
        wRiv=fz*riv*(0.55+0.45*fv);
        wFilm=fz*clamp((0.3+0.5*sheet)*(0.35+0.65*fv)+riv*(0.55+0.45*fv),0.0,1.0);
        canvas*=1.0-0.68*wFilm; }
#endif
      diffuseColor.rgb*=canvas;
#ifndef ASH
      float sThinK=0.5;   // r4 M3: less light through the fleet's cloth against the sky
#else
      float sThinK=1.0;
#endif
      float sThin=sThinK*(1.0-0.6*uSoak)*(1.0-0.55*seam)*(1.0-0.8*bolt)*(1.0-0.5*reef)*(1.0-0.6*sPatch)*(1.0-0.8*sBurn);`);
    f = rep(f, '#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.86, mix(0.38, 0.62, uSoak), uWet); roughnessFactor = mix(roughnessFactor, 0.3, wFilm); roughnessFactor = mix(roughnessFactor, 0.35, 0.8*uTone.z);');
    f = rep(f, '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = fBump(-vViewPosition, normal, wRiv*0.006 + wFilm*0.0015);');
    f = rep(f, '#include <opaque_fragment>', `{ vec3 Nw=normalize(vSWN); vec3 Vw=normalize(cameraPosition-vSWP); if(dot(Nw,Vw)<0.0) Nw=-Nw;
        float back=max(0.0,-dot(Nw,normalize(uKeyDir))); float fb=max(0.0,-dot(Nw,normalize(uFlashDir)));
        vec3 tr=diffuseColor.rgb*sThin*uTrans*(uKeyCol*back*(0.35+0.65*pow(max(0.0,dot(-Vw,normalize(uKeyDir))),2.0)) + vec3(0.8,0.85,1.0)*uFlashI*(0.4+fb));
        outgoingLight += tr;
        vec3 Rw=reflect(-Vw,Nw); float gk=pow(max(dot(Rw,normalize(uKeyDir)),0.0),28.0), gfl=pow(max(dot(Rw,normalize(uFlashDir)),0.0),16.0);
        outgoingLight += (uKeyCol*gk*0.35 + vec3(0.85,0.9,1.0)*uFlashI*gfl*1.5)*wRiv; }   // v25c: the film glints in the key and the flash
      #include <opaque_fragment>`);
    f = rep(f, '#include <dithering_fragment>', '#include <dithering_fragment>\n if(uDebugInk>0.5) gl_FragColor = sLetHole>0.5 ? vec4(1.0,0.0,0.0,1.0) : vec4(0.0,1.0,0.0,1.0);');
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'galleon-sail-v7-' + variant;
  // the shadow caster: the same cloth, the same holes
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  if (variant === 'ash') d.defines = { ASH: '' };
  d.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, U, BU); sh.vertexShader = sailVertexPatch(sh.vertexShader, false);
    let f = sh.fragmentShader; f = rep(f, '#include <common>', '#include <common>\n' + SAIL_FRAG);
    f = rep(f, '#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if(sailCloth()<0.5) discard;'); sh.fragmentShader = f; };
  d.customProgramCacheKey = () => 'galleon-saildepth-v7-' + variant; d.userData.noBatch = true;
  m.userData.depth = d;
  return m;
}

// ================================================================ flags, pennants, kelp: strips streaming in the wind
// position = attach point; aF = (s 0..1 along, w across (m, from the hoist / centre), length m, kind 0 flag / 1 kelp); aF2 = (seed, -, -, -)
const FLAG_VERT = /* glsl */`
uniform float uTime, uGust, uFurl; uniform vec3 uWindW;
attribute vec4 aF; attribute vec4 aF2;
vec3 flagP(float s, vec3 D, vec3 side, vec3 up, float ph, float L, float kind){
  float t=uTime; float A=kind<0.5 ? (0.05+0.13*s)*L*0.35 : (0.04+0.1*s)*L*0.5; A*=1.0-0.9*uFurl*aF2.z;
  float k=kind<0.5 ? 6.283/max(2.0,L*0.45) : 6.283/1.6;
  float om=kind<0.5 ? 9.0+3.0*uGust : 2.2;
  float lat=A*sin(k*s*L-om*t+ph)*(0.8+0.2*sin(0.7*t+ph));
  float vrt=0.35*A*sin(0.6*k*s*L-0.7*om*t+ph*1.7);
  return D*(s*L)+side*lat+up*vrt;
}
`;
function flagMaterial() {
  if (_mats.flag) return _mats.flag;
  const U = { uTime: { value: 0 }, uGust: { value: 0.3 }, uWindW: { value: V(0, 0, -15) }, uFurl: { value: 0 } };
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, envMapIntensity: 0.6 });
  m.userData.uniforms = U; m.userData.objectSpace = true; m.userData.noBatch = true; m.userData.noWear = true; m.name = 'galleon-flag';
  m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, U);
    let v = rep(sh.vertexShader, '#include <common>', '#include <common>\n' + FLAG_VERT);
    v = rep(v, '#include <beginnormal_vertex>', `
      vec3 fWL=normalize(transpose(mat3(modelMatrix))*uWindW+vec3(1e-5)); float fStr=clamp(length(uWindW)/12.0,0.0,1.3);
      float fKind=aF.w; float fFu=uFurl*aF2.z; float fL=aF.z*(1.0-0.65*fFu); float fPh=aF2.x*6.283+dot(modelMatrix[3].xyz,vec3(0.05,0.0,0.07));
      vec3 fD = fKind<0.5 ? normalize(fWL*fStr+vec3(0.0,-0.28+aF2.y,0.0)) : normalize(vec3(0.0,-1.0,0.0)+fWL*0.3*fStr);
      fD = normalize(mix(fD, vec3(0.06,-1.0,0.03), fFu));   // r4 M6: wet and wrapped down the spar
      vec3 fSide=normalize(cross(fD, abs(fD.y)>0.9?vec3(1.0,0.0,0.0):vec3(0.0,1.0,0.0))); vec3 fUp=normalize(cross(fSide,fD));
      vec3 fP0=flagP(aF.x,fD,fSide,fUp,fPh,fL,fKind), fP1=flagP(aF.x+0.01,fD,fSide,fUp,fPh,fL,fKind);
      vec3 fAcross = fKind<0.5 ? fUp : fSide;
      vec3 objectNormal=normalize(cross(fP1-fP0, fAcross));`);
    v = rep(v, '#include <begin_vertex>', '#include <begin_vertex>\n transformed += fP0 + fAcross*aF.y;');
    sh.vertexShader = v; };
  m.customProgramCacheKey = () => 'galleon-flag-v2';
  _mats.flag = m; return m;
}

// ================================================================ rigging: tubes widened to a minimum pixel width, opacity = coverage
// position = a point on the tube; aR = (axis point xyz, true radius)
// aBA = (anchor A xyz, 2*brace index + weight w): a line from a yard (or clew) point A to a fixed point moves by w (R(A) - A), w = 1 at A .. 0 at the far end
const ROPE_VERT = /* glsl */`
uniform float uViewH, uMinPx; attribute vec4 aR; attribute vec4 aBA; varying float vCov;
` + BRACE_GLSL;
const ROPE_U = { uViewH: { value: 1080 }, uMinPx: { value: 0.75 } };
function ropeMaterial(variant, BU) {   // v25b: one per ship (its brace uniforms), programs shared
  const U = ROPE_U;
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.85, metalness: 0, transparent: true, depthWrite: true, envMapIntensity: 0.5 });
  m.userData.uniforms = U; m.userData.noBatch = true; m.userData.noWear = true; m.name = 'galleon-rope-' + variant;
  m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, U, BU);
    let v = rep(sh.vertexShader, '#include <common>', '#include <common>\n' + ROPE_VERT);
    v = rep(v, '#include <begin_vertex>', `float rBi=floor(aBA.w*0.5+1e-4); float rBw=aBA.w-2.0*rBi; vec3 rBd=rBw*(brP(aBA.xyz,rBi)-aBA.xyz);
      vec3 rAx=aR.xyz+rBd; vec3 rOff=position-aR.xyz; float rLen=max(length(rOff),1e-6);
      float rD=max(0.05,-(modelViewMatrix*vec4(rAx,1.0)).z); float rPx=2.0*rD/(projectionMatrix[1][1]*uViewH);
      float rS=length(modelMatrix[0].xyz); float rR=aR.w*rS; float rWant=max(rR, 0.5*uMinPx*rPx);
      vCov=clamp(rR/rWant,0.0,1.0); vec3 transformed = rAx + rOff/rLen*(rWant/rS);`);
    sh.vertexShader = v;
    let f = rep(sh.fragmentShader, '#include <common>', '#include <common>\nvarying float vCov;');
    f = rep(f, '#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.a = diffuseColor.a * clamp(vCov*1.15,0.0,1.0);');
    sh.fragmentShader = f; };
  m.customProgramCacheKey = () => 'galleon-rope-v2';
  return m;
}
class Lines {
  constructor(sides = 4) { this.P = []; this.R = []; this.C = []; this.B = []; this.I = []; this.n = 0; this.k = sides; this.count = 0; }
  // a polyline (Vector3[]) of radius r and colour col; br (bracing): null = fixed, { bi, full: true } = turns rigidly with mast bi,
  // { bi, anchor: Vector3, w: [per point weight] } = the anchor end turns with the yard, the rest follows by weight
  poly(pts, r, col, br = null) {
    const k = this.k; this.count++;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; const d = b.clone().sub(a).normalize();
      const ref = Math.abs(d.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0); const e1 = ref.clone().cross(d).normalize(), e2 = d.clone().cross(e1);
      for (let s = 0; s < k; s++) { const an = (s / k) * TAU + 0.4; const o = e1.clone().multiplyScalar(Math.cos(an) * r).addScaledVector(e2, Math.sin(an) * r); const p = pts[i];
        this.P.push(p.x + o.x, p.y + o.y, p.z + o.z); this.R.push(p.x, p.y, p.z, r); this.C.push(col[0], col[1], col[2]);
        if (!br) this.B.push(0, 0, 0, 0); else if (br.full) this.B.push(p.x, p.y, p.z, br.bi * 2 + 1); else this.B.push(br.anchor.x, br.anchor.y, br.anchor.z, br.bi * 2 + br.w[i]); }
      if (i > 0) { const b0 = this.n + (i - 1) * k, b1 = this.n + i * k; for (let s = 0; s < k; s++) { const s1 = (s + 1) % k; this.I.push(b0 + s, b0 + s1, b1 + s1, b0 + s, b1 + s1, b1 + s); } }
    }
    this.n += pts.length * k;
  }
  // a straight or sagging line from a to b
  // br = { bi }: a (the first end) is on a yard or clew of mast bi and turns with it; b stays
  line(a, b, r, col, sag = 0, seg = 1, br = null) {
    const n = (sag <= 0 || seg <= 1) ? 1 : seg; const pts = [], w = [];
    for (let i = 0; i <= n; i++) { const f = i / n; pts.push(a.clone().lerp(b, f).add(V(0, n > 1 ? -sag * 4 * f * (1 - f) : 0, 0))); w.push(1 - f); }
    this.poly(pts, r, col, br ? { bi: br.bi, anchor: a.clone(), w } : null);
  }
  build(S = 1) {
    const G = new THREE.BufferGeometry(); const P = new Float32Array(this.P).map((x) => x * S); const R = new Float32Array(this.R); for (let i = 0; i < R.length; i++) R[i] *= S;
    const Bv = new Float32Array(this.B); for (let i = 0; i < Bv.length; i += 4) { Bv[i] *= S; Bv[i + 1] *= S; Bv[i + 2] *= S; }
    G.setAttribute('aBA', new THREE.BufferAttribute(Bv, 4));
    G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('aR', new THREE.BufferAttribute(R, 4)); G.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    G.setIndex(new THREE.Uint32BufferAttribute(this.I, 1)); G.computeVertexNormals(); G.computeBoundingSphere(); return G;
  }
}

// ================================================================ the rig plan (design units)
const MASTS = {
  fore: { z: -14.5, r: 0.5, lowerTop: 19.3, topR: 2.2, top2: 31.6, tg: 37.6, yard: [18.4, 19.0], ts: [29.4, 13.0], tgy: [35.2, 7.4], foot: 9.0, shrouds: 5, ch: [-17.4, -12.4], chY: 8.0 },
  main: { z: -1.0, r: 0.62, lowerTop: 24.0, topR: 2.6, top2: 36.0, tg: 44.0, yard: [21.2, 22.6], ts: [33.8, 15.4], tgy: [41.0, 9.0], foot: 9.4, shrouds: 6, ch: [-4.6, 2.4], chY: 5.55 },
  miz: { z: 11.5, r: 0.38, lowerTop: 19.0, topR: 1.6, top2: 27.5, tg: 0, shrouds: 4, ch: [9.0, 13.6], chY: 8.65 },
};
const BOWSPRIT = { a: V(0, 7.4, -18.4), dir: V(0, Math.sin(0.56), -Math.cos(0.56)), len: 19.5, r0: 0.44, r1: 0.15 };
const topAt = (t) => { const z0 = lerp(-22, 23.5, t); let y = sheerTop(z0); for (let k = 0; k < 2; k++) y = sheerTop(zAt(t, y)); return y; };
const LOD = { hero: { nu: 110, nv: 46, seg: 14, d: 2 }, mid: { nu: 52, nv: 20, seg: 8, d: 1 }, far: { nu: 24, nv: 9, seg: 5, d: 0 } };

function buildStatic(variant, lod, seed, tone) {
  const S = new Soup(); const Q = LOD[lod]; const r = rng(seed * 3 + 1); const ash = variant === 'ash';
  const mk = (kind, s = 0, ao = 1, tn = tone) => [kind, (Math.floor(seed * 13 + s * 7) % 997), tn, ao];
  const sides = [1, -1];
  // ---- hull sides (girth uv: z along, distance from the keel), inner bulwarks, rail caps
  for (const sd of sides) {
    S.grid(Q.nu, Q.nv, (i, j) => { const t = i / Q.nu; const top = topAt(t); const f = j / Q.nv; const y = lerp(KEEL_Y, top, f); return { p: hullP(t, y, sd) }; },
      mk(K.HULL, 1), (p) => [sd, p[1] < -2 ? -0.5 : 0, 0], { girth: true });
    const nvi = Q.d > 0 ? 3 : 1;
    S.grid(Q.nu, nvi, (i, j) => { const t = i / Q.nu; const top = topAt(t); const zt = zAt(t, top); const yd = Math.min(top - 0.05, deckAt(zt) - 0.05); const y = lerp(yd, top, j / nvi);
      return { p: [sd * Math.max(0.03, hbAt(t, y) - 0.3), y, zAt(t, y)], uv: [y, zAt(t, y)] }; }, mk(K.VPLANK, 2, 0.85), () => [-sd, 0, 0]);
    S.grid(Q.nu, 3, (i, j) => { const t = i / Q.nu; const top = topAt(t); const xo = hbAt(t, top), xi = Math.max(0.03, xo - 0.3);
      const pts = [[xo, top - 0.02], [xo + 0.05, top + 0.12], [xi - 0.03, top + 0.12], [xi, top - 0.02]]; const [x, y] = pts[j]; return { p: [sd * x, y, zAt(t, top)] }; },
      mk(K.TRIM, 3), () => [sd * 0.2, 1, 0], { girth: true });
  }
  // ---- keel, stem, sternpost
  S.grid(Q.nu, 3, (i, j) => { const t = lerp(0.02, 0.985, i / Q.nu); const pr = [[0.25, KEEL_Y + 0.05], [0.25, KEEL_Y - 0.35], [-0.25, KEEL_Y - 0.35], [-0.25, KEEL_Y + 0.05]][j]; return { p: [pr[0], pr[1], zAt(t, KEEL_Y)] }; },
    mk(K.BLACK, 4), (p) => [p[0] * 2, -1, 0], { girth: true });
  const stemTop = 9.6; const nst = Math.max(6, Math.round(Q.nu / 5));
  S.grid(nst, 3, (i, j) => { const y = lerp(KEEL_Y - 0.3, stemTop, i / nst); const pr = [[0.27, 0.4], [0.27, -0.35], [-0.27, -0.35], [-0.27, 0.4]][j]; return { p: [pr[0], y, zStem(y) + pr[1]] }; },
    mk(K.BLACK, 5), (p) => [p[0] * 3, 0, -1], { girth: true });
  S.grid(4, 3, (i, j) => { const y = lerp(KEEL_Y - 0.3, 1.6, i / 4); const pr = [[0.25, -0.3], [0.25, 0.42], [-0.25, 0.42], [-0.25, -0.3]][j]; return { p: [pr[0], y, zStern(y) + pr[1]] }; },
    mk(K.BLACK, 6), (p) => [p[0] * 3, 0, 1], { girth: true });
  // rudder (raked with the sternpost) with iron pintles
  { const up = V(0, 1, 0.2).normalize(), X = V(1, 0, 0), Z = X.clone().cross(up); const o = V(0, -1.3, zStern(-1.3) + 1.25);
    S.box(basisM(o, X, up, Z), 0.38, 7.2, 1.55, mk(K.BLACK, 7));
    if (Q.d > 0) for (let k = 0; k < 4; k++) { const y = -4 + k * 1.6; S.box(basisM(V(0, y, zStern(y) + 0.75), X, up, Z), 0.46, 0.09, 1.7, mk(K.IRON, 8 + k)); } }
  // ---- transom (flat, raked) and its inner face above the poop
  const tTop = topAt(1), yLow = -2.9; const ntr = Math.max(6, Math.round(Q.nv * 0.6));
  S.grid(ntr, 6, (i, j) => { const y = lerp(yLow, tTop, i / ntr); const w = hbAt(1, y); return { p: [lerp(-w, w, j / 6), y, zStern(y)], uv: [lerp(-w, w, j / 6), y] }; }, mk(K.TRANSOM, 9), () => [0, 0, 1]);
  const ypd = deckAt(22); S.grid(2, 4, (i, j) => { const y = lerp(ypd, tTop, i / 2); const w = Math.max(0.05, hbAt(0.995, y) - 0.3); return { p: [lerp(-w, w, j / 4), y, zStern(y) - 0.3], uv: [y, lerp(-w, w, j / 4)] }; }, mk(K.VPLANK, 10, 0.85), () => [0, 0, -1]);
  // ---- decks
  const deckRegions = [[zStem(7.3) + 1.6, FC_Z], [FC_Z, QD_Z], [QD_Z, POOP_Z], [POOP_Z, zStern(10.5) - 0.25]];
  deckRegions.forEach(([z0, z1], k) => { const n = Math.max(3, Math.round((z1 - z0) / (Q.d === 2 ? 0.7 : 1.6))); const base = [7.0, 4.5, 7.58, 9.71][k];
    S.grid(n, 6, (i, j) => { const z = lerp(z0, z1, i / n); const y = base + sweep(z); const w = Math.max(0.05, hbAt(clamp(tAt(z, y)), y) - 0.28); const x = lerp(-w, w, j / 6); return { p: [x, y, z], uv: [z, x] }; },
      mk(K.DECK, 11 + k), () => [0, 1, 0]); });
  // ---- the breaks: bulkheads with doors, windows, balustrades, ladders
  const breaks = [[FC_Z, 4.5, 7.0, 1], [QD_Z, 4.5, 7.58, -1], [POOP_Z, 7.58, 9.71, -1]];
  for (const [z, b0, b1, face] of breaks) {
    const y0 = b0 + sweep(z), y1 = b1 + sweep(z); const w = hbAt(clamp(tAt(z, y1)), y1) - 0.3;
    S.grid(2, 6, (i, j) => { const y = lerp(y0, y1, i / 2); const ww = hbAt(clamp(tAt(z, y)), y) - 0.3; const x = lerp(-ww, ww, j / 6); return { p: [x, y, z], uv: [x, y] }; }, mk(K.VPLANK, 20 + face, 0.9), () => [0, 0, face]);
    const T = (x, y, dz) => new THREE.Matrix4().makeTranslation(x, y, z + face * dz);
    for (const dx of [-2.3, 2.3]) { S.box(T(dx, y0 + 0.95, 0.04), 1.0, 1.85, 0.08, mk(K.TRIM, 22)); if (Q.d > 0) S.box(T(dx + 0.3, y0 + 0.95, 0.1), 0.06, 0.18, 0.06, mk(K.IRON, 23)); }
    if (Q.d > 0) for (const dx of [-0.85, 0.85]) S.box(T(dx, y0 + 1.6, 0.03), 0.55, 0.45, 0.06, mk(K.WINDOW, 24 + dx));
    // the balustrade on the upper deck's edge
    const ry = y1 + 1.0; const segL = 2.0;
    for (let x = -w; x < w - 0.01; x += segL) { const x1 = Math.min(w, x + segL); if (ash && r() < 0.22) continue;
      if (Math.abs((x + x1) / 2) < 0.7 && face < 0) continue;   // the gangway to the ladders
      S.box(T((x + x1) / 2, ry, -0.12), x1 - x, 0.12, 0.2, mk(K.TRIM, 25));
      if (Q.d === 2) for (let bx = x + 0.16; bx < x1; bx += 0.32) { if (ash && r() < 0.1) continue; S.box(T(bx, y1 + 0.47, -0.12), 0.08, 0.94, 0.08, mk(K.TRIM, 26)); }
      else S.box(T((x + x1) / 2, y1 + 0.47, -0.12), x1 - x, 0.94, 0.05, mk(K.TRIM, 26, 0.7)); }
    if (Q.d === 2 && face < 0) for (const lx of [-0.4, 0.4]) { const n = 8; for (let k = 0; k < n; k++) { const f = (k + 0.5) / n; S.box(T(lx * 1.6, lerp(y0, y1, f), -(1.0 - f) * 1.6 - 0.2), 0.9, 0.05, 0.22, mk(K.TRIM, 27)); } }
  }
  // ---- wales and the castle moulding
  const band = (yFn, h, d, t0, t1, kind, sx) => { for (const sd of sides) S.grid(Q.nu, 5, (i, j) => { const t = lerp(t0, t1, i / Q.nu); const z0 = lerp(-22, 23, t); const y = yFn(zAt(t, yFn(z0)));
      const p = V(...hullP(t, y, sd)), n = hullN(t, y, sd); const up = V(0, 1, 0);
      const pr = [[-0.02, -h / 2], [d * 0.75, -h / 2], [d, -h * 0.2], [d, h * 0.2], [d * 0.75, h / 2], [-0.02, h / 2]][j]; const q = p.addScaledVector(n, pr[0]).addScaledVector(up, pr[1]); return { p: [q.x, q.y, q.z] }; },
    mk(kind, sx), () => [sd, 0, 0], { girth: true }); };
  band((z) => 1.0 + rise(z), 0.4, 0.24, 0.035, 0.997, K.BLACK, 30);
  band((z) => 2.45 + rise(z), 0.32, 0.18, 0.05, 0.997, K.BLACK, 31);
  band((z) => 3.95 + rise(z), 0.26, 0.15, 0.07, 0.997, K.BLACK, 32);
  if (Q.d > 0) band((z) => sheerTop(z) - 0.55, 0.13, 0.08, 0.1, 0.997, ash ? K.TRIM : K.GILT, 33);
  // ---- gun ports
  const port = (z, y, sd, open, sx) => {
    const f = hullFrameAt(z, y, sd); const M = basisM(f.p, f.n, f.up, f.al); const L = (x, yy, zz) => M.clone().multiply(new THREE.Matrix4().makeTranslation(x, yy, zz));
    if (!open) { S.box(L(0.06, 0, 0), 0.1, 0.72, 0.76, mk(K.LID, sx)); if (Q.d > 1) for (const hy of [-0.2, 0.2]) S.box(L(0.12, hy, -0.05), 0.03, 0.06, 0.86, mk(K.IRON, sx + 1)); return; }
    S.box(L(0.015, 0, 0), 0.05, 0.64, 0.68, mk(K.DARK, sx));
    const lid = L(0.05, 0.36, 0).multiply(new THREE.Matrix4().makeRotationZ(1.95)).multiply(new THREE.Matrix4().makeTranslation(0, -0.37, 0));
    S.box(lid, 0.09, 0.74, 0.78, mk(K.LID, sx + 1)); S.box(lid.clone().multiply(new THREE.Matrix4().makeTranslation(-0.055, 0, 0)), 0.02, 0.66, 0.7, mk(K.RED, sx + 2));
    if (Q.d > 0) { const a = f.p.clone().addScaledVector(f.n, -0.3), b = f.p.clone().addScaledVector(f.n, 1.0).addScaledVector(f.up, 0.03);
      S.spar(a, b, 0.14, 0.1, Q.seg, mk(K.IRON, sx + 3)); S.spar(b.clone().addScaledVector(f.n, -0.14), b, 0.135, 0.135, Q.seg, mk(K.IRON, sx + 4)); }
  };
  if (Q.d > 0) for (const sd of sides) {
    [-13.2, -9.1, -5.0, -0.9, 3.2, 7.3, 11.4].forEach((z, k) => port(z, 1.78 + rise(z), sd, false, 40 + k));
    [-10.2, -7.2].forEach((z, k) => port(z, 5.0 + rise(z) * 0.5, sd, true, 50 + k * 5));
    [5.2, 7.9].forEach((z, k) => port(z, deckAt(z) + 0.62, sd, true, 60 + k * 5));
  }
  // ---- channels, deadeyes, chainplates (positions returned for the shrouds)
  const chains = {};
  for (const [name, M] of Object.entries(MASTS)) {
    chains[name] = { 1: [], [-1]: [] };
    for (const sd of sides) {
      const zm = (M.ch[0] + M.ch[1]) / 2, y = M.chY + sweep(zm); const f = hullFrameAt(zm, y, sd);
      if (Q.d > 0) S.box(basisM(f.p.clone().addScaledVector(f.n, 0.55), f.n, f.up, f.al), 1.15, 0.16, M.ch[1] - M.ch[0], mk(K.TRIM, 70));
      for (let k = 0; k < M.shrouds; k++) { const z = lerp(M.ch[0] + 0.35, M.ch[1] - 0.35, k / (M.shrouds - 1)); const g = hullFrameAt(z, y, sd);
        const de = g.p.clone().addScaledVector(g.n, 1.05).addScaledVector(g.up, 0.32); const de2 = de.clone().addScaledVector(g.up, 0.72);
        if (Q.d > 1) { for (const c of [de, de2]) S.spar(c.clone().addScaledVector(g.n, -0.06), c.clone().addScaledVector(g.n, 0.06), 0.17, 0.17, 10, mk(K.TRIM, 71, 0.8));
          const lo = g.p.clone().addScaledVector(g.up, -1.5).addScaledVector(g.n, 0.06); S.spar(de.clone().addScaledVector(g.up, -0.17), lo, 0.035, 0.035, 4, mk(K.IRON, 72)); }
        chains[name][sd].push({ lo: de, hi: de2.clone().addScaledVector(g.up, 0.17) }); }
    }
  }
  // ---- waist furniture: hatches, capstan, bitts, the ship's boat; the quarterdeck's binnacle and whipstaff
  const T0 = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  if (Q.d > 0) {
    const hy = deckAt(-6); S.box(T0(0, hy + 0.15, -6.2), 3.0, 0.3, 2.6, mk(K.TRIM, 80)); S.box(T0(0, hy + 0.31, -6.2), 2.7, 0.04, 2.3, mk(K.GRATE, 81));
    const hy2 = deckAt(-9.8); S.box(T0(0, hy2 + 0.15, -9.8), 1.7, 0.3, 1.6, mk(K.TRIM, 82)); S.box(T0(0, hy2 + 0.31, -9.8), 1.45, 0.04, 1.35, mk(K.GRATE, 83));
    const cy = deckAt(1.4); S.lathe([[0.0, 0], [0.75, 0], [0.75, 0.12], [0.5, 0.2], [0.42, 0.75], [0.62, 0.85], [0.66, 1.05], [0.0, 1.08]], Q.seg + 2, T0(0, cy, 1.4), mk(K.TRIM, 84));
    if (Q.d > 1) for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; S.spar(V(Math.cos(a) * 0.5, cy + 0.95, 1.4 + Math.sin(a) * 0.5), V(Math.cos(a) * 1.9, cy + 0.98, 1.4 + Math.sin(a) * 1.9), 0.045, 0.04, 5, mk(K.SPAR, 85)); }
    for (const [z, zz] of [[-12.8 + 0, 0], [-3.2, 1]]) { const by = deckAt(z); for (const bx of [-0.9, 0.9]) S.box(T0(bx, by + 0.6, z), 0.3, 1.2, 0.3, mk(K.BLACK, 86 + zz)); S.box(T0(0, by + 1.0, z), 2.3, 0.22, 0.24, mk(K.BLACK, 88)); }
    const qy = deckAt(11); S.box(T0(0, qy + 0.5, 9.6), 0.8, 1.0, 0.6, mk(K.TRIM, 89)); if (Q.d > 1) S.box(T0(0, qy + 0.75, 9.29), 0.36, 0.28, 0.04, mk(K.WINDOW, 90));
    S.spar(V(0, qy - 0.2, 10.6), V(0.25, qy + 1.35, 10.25), 0.06, 0.045, 6, mk(K.SPAR, 91)); S.box(T0(0, qy + 0.12, 10.6), 0.7, 0.24, 0.7, mk(K.TRIM, 92));
    // the longboat, chocked over the main hatch
    if (Q.d > 1) { const bl = 7.2, bw = 1.15, bh = 0.95, z0 = -6.2, by = hy + 0.5;
      for (const inner of [0, 1]) S.grid(16, 8, (i, j) => { const s = i / 16; const a = Math.PI * (j / 8); const wv = bw * Math.pow(Math.sin(Math.PI * clamp(s * 0.94 + 0.03)), 0.55) * (s > 0.75 ? lerp(1, 0.75, (s - 0.75) / 0.25) : 1) - inner * 0.05;
        const x = -Math.cos(a) * wv, y = by + bh - Math.sin(a) * (bh - inner * 0.05) * Math.pow(Math.sin(Math.PI * clamp(s * 0.9 + 0.05)), 0.3); return { p: [x, y, z0 + (s - 0.5) * bl], uv: [s * bl, j / 8 * 3] }; },
      mk(inner ? K.VPLANK : K.TRIM, 93 + inner, inner ? 0.6 : 1), (p) => (inner ? [-p[0], 1, 0] : [p[0], -1, 0])); }
  }
  // ---- the beakhead, headrails, catheads, anchors, the stem head carving
  if (Q.d > 0) {
    const ns = 8; S.grid(ns, 4, (i, j) => { const f = i / ns; const z = lerp(zStem(7.0) + 0.6, -29.6, f); const w = lerp(1.4, 0.18, Math.pow(f, 0.8)), h = lerp(0.95, 0.4, f); const yc = lerp(7.0, 6.55, f) + 0.25 * Math.sin(Math.PI * f);
      const pr = [[w, -h / 2], [w, h / 2], [-w, h / 2], [-w, -h / 2], [w, -h / 2]][j]; return { p: [pr[0], yc + pr[1], z] }; }, mk(K.TRIM, 100), (p) => [p[0], p[1] - 7, -0.3], { girth: true });
    for (const sd of sides) for (const [h0, k] of [[8.6, 0], [7.9, 1]]) { const pts = []; for (let i = 0; i <= 8; i++) { const f = i / 8; pts.push(V(sd * lerp(hbAt(0.06, h0) + 0.1, 0.22, Math.pow(f, 0.7)), lerp(h0, 7.25 + 0.1 * k, f) + 0.5 * Math.sin(Math.PI * f) * (1 - k * 0.4), lerp(zStem(h0) + 1.4, -29.3, f))); }
      for (let i = 0; i < 8; i++) S.spar(pts[i], pts[i + 1], 0.07, 0.07, 6, mk(ash ? K.TRIM : K.GILT, 101 + k), { caps: false }); }
    S.lathe([[0.0, 0], [0.22, 0.05], [0.3, 0.35], [0.18, 0.6], [0.26, 0.85], [0.12, 1.15], [0.0, 1.3]], Q.seg, T0(0, 6.75, -29.5), mk(ash ? K.TRIM : K.GILT, 103));
    for (const sd of sides) { const f = hullFrameAt(-18.8, 8.6, sd); S.box(basisM(f.p.clone().addScaledVector(f.n, 0.6), f.n, f.up, f.al), 1.6, 0.3, 0.32, mk(K.BLACK, 104));
      if (Q.d > 1) { const top = f.p.clone().addScaledVector(f.n, 1.05).addScaledVector(f.up, -0.4); const bot = top.clone().addScaledVector(f.up, -3.4).addScaledVector(f.al, -0.4).addScaledVector(f.n, 0.12);
        S.spar(top, bot, 0.09, 0.1, 6, mk(K.IRON, 105)); for (const s2 of [-1, 1]) S.spar(bot, bot.clone().addScaledVector(f.al, 0.9 * s2).addScaledVector(f.up, 0.9), 0.08, 0.06, 6, mk(K.IRON, 106));
        S.box(basisM(top.clone().addScaledVector(f.up, -0.35), f.n, f.up, f.al), 1.5, 0.2, 0.22, mk(K.TRIM, 107)); } }
  }
  // ---- the stern: gallery and balcony, windows, pilasters, taffrail carving, quarter galleries, lanterns
  const TX = V(1, 0, 0), TY = V(0, 1, 0.2).normalize(), TZ = TX.clone().cross(TY);
  const TM = (x, y, out) => basisM(V(x, y, zStern(y)).addScaledVector(TZ, out), TX, TY, TZ);
  const lanterns = [];
  if (Q.d > 0) {
    const yb = 7.75, wb = hbAt(1, yb) * 0.94;
    S.box(TM(0, yb, 0.62), wb * 2, 0.2, 1.25, mk(K.TRIM, 110));
    S.box(TM(0, 10.05, 0.72), wb * 2.02, 0.26, 1.45, mk(K.TRIM, 111)); if (!ash) S.box(TM(0, 9.86, 1.43), wb * 2.0, 0.14, 0.05, mk(K.GILT, 112));
    S.box(TM(0, yb + 1.0, 1.2), wb * 2, 0.1, 0.12, mk(ash ? K.TRIM : K.GILT, 113));
    if (Q.d === 2) for (let x = -wb + 0.2; x < wb; x += 0.3) { if (ash && r() < 0.2) continue; S.box(TM(x, yb + 0.5, 1.2), 0.07, 0.85, 0.07, mk(K.TRIM, 114)); }
    const nw = 7, ww = 0.92, gap = (wb * 2 - 0.4) / nw;
    for (let k = 0; k < nw; k++) { const x = -wb + 0.2 + gap * (k + 0.5); S.box(TM(x, 8.95, 0.04), ww, 1.5, 0.06, mk(K.WINDOW, 115 + k)); }
    for (let k = 0; k <= nw; k++) { const x = -wb + 0.2 + gap * k; S.box(TM(x, 8.95, 0.09), 0.2, 1.95, 0.16, mk(ash ? K.TRIM : K.GILT, 123)); }
    for (const x of [-3.1, -1.25, 1.25, 3.1]) S.box(TM(x, 5.7, 0.03), 0.8, 0.75, 0.06, Math.abs(x) < 2 ? mk(K.DARK, 124) : mk(K.WINDOW, 125 + x));
    for (const y of [1.45, 4.6, 7.2, 10.75]) S.box(TM(0, y, 0.06), hbAt(1, y) * 2 * 0.99, 0.16, 0.12, mk(ash ? K.BLACK : y > 7 ? K.GILT : K.BLACK, 126));
    // taffrail: the carved cartouche and the edge scrolls
    S.geo(new THREE.TorusGeometry(1.0, 0.1, 8, Q.seg * 3), TM(0, 11.95, 0.12).multiply(new THREE.Matrix4().makeScale(1.25, 0.8, 1)), mk(ash ? K.TRIM : K.GILT, 127));
    S.box(TM(0, 11.95, 0.05), 2.2, 1.3, 0.06, mk(K.TRANSOM, 128, 0.7));
    for (const sd of sides) { for (let i = 0; i < 10; i++) { const y0 = lerp(1.6, tTop, i / 10), y1 = lerp(1.6, tTop, (i + 1) / 10);
        S.spar(V(sd * (hbAt(1, y0) - 0.05), y0, zStern(y0) + 0.06), V(sd * (hbAt(1, y1) - 0.05), y1, zStern(y1) + 0.06), 0.11, 0.11, 6, mk(ash ? K.TRIM : K.GILT, 129), { caps: false }); }
      // the quarter gallery: a small glazed turret on each quarter
      const f = hullFrameAt(18.8, 9.0, sd); const qM = (x, y, z) => basisM(f.p.clone().addScaledVector(f.n, x).addScaledVector(f.up, y).addScaledVector(f.al, z), f.n, f.up, f.al);
      S.box(qM(0.5, 0, 0), 1.0, 2.6, 4.6, mk(K.TRANSOM, 130)); S.box(qM(0.55, 1.45, 0), 1.25, 0.3, 4.9, mk(K.TRIM, 131));
      S.lathe([[0.0, 0], [0.55, 0], [0.5, 0.25], [0.2, 0.6], [0.05, 0.9], [0.0, 0.95]], Q.seg, qM(0.55, 1.6, 0), mk(ash ? K.TRIM : K.GILT, 132));
      S.lathe([[0.0, -0.95], [0.08, -0.85], [0.3, -0.45], [0.55, 0.0], [0.0, 0.0]], Q.seg, qM(0.5, -1.3, 0), mk(ash ? K.TRIM : K.GILT, 133));
      for (const zz of [-1.4, 0, 1.4]) S.box(qM(1.02, 0.15, zz), 0.06, 1.3, 0.9, mk(K.WINDOW, 134 + zz * 3)); }
    // lanterns on iron brackets at the taffrail
    for (const [x, sc] of [[-3.0, 1.0], [0, 1.35], [3.0, 1.0]]) {
      const y = tTop - 0.15 + (x === 0 ? 0.5 : 0); const base = V(x, y, zStern(y)).addScaledVector(TZ, 0.75);
      S.spar(V(x, y - 0.6, zStern(y - 0.6) + 0.02), base.clone().add(V(0, -0.06, 0)), 0.06, 0.05, 6, mk(K.IRON, 140));
      const M = T0(base.x, base.y, base.z).multiply(new THREE.Matrix4().makeScale(sc, sc, sc));
      S.lathe([[0.0, -0.18], [0.12, -0.16], [0.3, 0.0], [0.34, 0.12], [0.0, 0.12]], Q.seg, M.clone(), mk(K.IRON, 141));
      S.lathe([[0.0, 0.12], [0.3, 0.12], [0.36, 0.5], [0.36, 0.88], [0.29, 1.18], [0.0, 1.18]], Q.seg, M.clone(), mk(K.LANTERN, 142 + x));
      S.lathe([[0.0, 1.15], [0.34, 1.18], [0.42, 1.26], [0.22, 1.5], [0.08, 1.72], [0.11, 1.8], [0.0, 1.95]], Q.seg, M.clone(), mk(ash ? K.IRON : K.GILT, 145));
      if (Q.d > 1) for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; S.spar(base.clone().add(V(Math.cos(a) * 0.37 * sc, 0.12 * sc, Math.sin(a) * 0.37 * sc)), base.clone().add(V(Math.cos(a) * 0.37 * sc, 1.18 * sc, Math.sin(a) * 0.37 * sc)), 0.022 * sc, 0.022 * sc, 4, mk(K.IRON, 146), { caps: false }); }
      lanterns.push(base.clone().add(V(0, 0.65 * sc, 0)));
    }
  } else {
    for (let k = 0; k < 5; k++) S.box(TM(-3.6 + k * 1.8, 8.95, 0.04), 1.2, 1.4, 0.06, mk(K.WINDOW, 115 + k));
    for (const x of [-3.0, 0, 3.0]) { const y = tTop + 0.4; const b = V(x, y, zStern(y)).addScaledVector(TZ, 0.6); S.box(T0(b.x, b.y, b.z), 0.6, 1.0, 0.6, mk(K.LANTERN, 142 + x)); lanterns.push(b); }
  }
  // ---- masts, tops, caps, crosstrees, yards, bowsprit
  const spars = buildSpars(S, Q, mk, ash, r);
  return { soup: S, chains, lanterns, spars };
}

const T0m = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
// a round top (v25 pass 4, Fable: "a flat grey trapezoid"): a planked platform (deck planking, a lubber's hole by the mast), a drum of
// vertical staves inside and out (some sprung or gone on the ash ship), two iron hoops, a cap rail on short stanchions, a rim of trim
function buildTop(S, Q, mk, ash, M, zc, seg, r) {
  const R0 = M.topR, y0 = M.lowerTop, hD = 0.62, na = Math.max(16, seg * 3);
  const gone = ash ? [r() * TAU, r() * TAU] : [];   // missing staves on the ash ship (angles)
  const isGone = (a) => gone.some((g) => { const d = Math.abs(((a - g + Math.PI * 3) % TAU) - Math.PI); return d < 0.22; });
  // the platform: top and bottom faces (planks along x), a thick edge
  for (const [yy, up] of [[y0 + 0.15, 1], [y0 - 0.15, -1]]) S.grid(na, 4, (i, j) => { const a = (i / na) * TAU, rr = lerp(M.r * 1.25, R0, j / 4);
    return { p: [Math.cos(a) * rr, yy, zc + Math.sin(a) * rr], uv: [Math.cos(a) * rr, Math.sin(a) * rr + 7.0] }; }, mk(K.DECK, 151), () => [0, up, 0]);
  S.grid(na, 1, (i, j) => { const a = (i / na) * TAU; return { p: [Math.cos(a) * R0, y0 - 0.15 + 0.3 * j, zc + Math.sin(a) * R0], uv: [a * R0, 0.3 * j] }; }, mk(K.TRIM, 152), (p) => [p[0], 0, p[2] - zc]);
  if (Q.d === 0) return;
  // the drum: staves (outer and inner faces), broken where gone
  for (const [rr, sg] of [[R0, 1], [R0 - 0.07, -1]]) {
    let i0 = 0; const segs = []; for (let i = 0; i <= na; i++) { const a = (i / na) * TAU; if (i === na || isGone(a)) { if (i - i0 > 1) segs.push([i0, i]); i0 = i + 1; } }
    for (const [a0, a1] of segs) S.grid(a1 - a0, 2, (i, j) => { const a = ((a0 + i) / na) * TAU; const hh = hD * (j / 2) * (ash ? 1 - 0.12 * Math.abs(Math.sin(a * 7.3 + 1.1)) * (j / 2) : 1);
      return { p: [Math.cos(a) * rr, y0 + 0.15 + hh, zc + Math.sin(a) * rr], uv: [a * R0, hh] }; }, mk(K.VPLANK, 153), (p) => [sg * p[0], 0, sg * (p[2] - zc)]);
  }
  // hoops and the cap rail on stanchions
  for (const [yy, rad, kind] of [[0.22, 0.022, K.IRON], [0.5, 0.022, K.IRON], [hD + 0.05, 0.055, K.TRIM]]) for (let i = 0; i < na; i++) {
    const a0 = (i / na) * TAU, a1 = ((i + 1) / na) * TAU; if (ash && (isGone(a0) || isGone(a1)) && kind === K.TRIM) continue;
    const rr = R0 + (kind === K.IRON ? 0.015 : -0.035); S.spar(V(Math.cos(a0) * rr, y0 + 0.15 + yy, zc + Math.sin(a0) * rr), V(Math.cos(a1) * rr, y0 + 0.15 + yy, zc + Math.sin(a1) * rr), rad, rad, 4, mk(kind, 154), { caps: false }); }
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + 0.2; if (isGone(a)) continue; const p = V(Math.cos(a) * (R0 - 0.035), y0 + 0.15, zc + Math.sin(a) * (R0 - 0.035));
    S.box(T0m(p.x, p.y + hD / 2 + 0.05, p.z), 0.09, hD + 0.1, 0.09, mk(K.TRIM, 155)); }
  // the lubber's hole: a dark square by the mast (aft)
  S.box(T0m(0, y0 + 0.155, zc + M.r * 1.25 + 0.4), 0.9, 0.01, 0.6, mk(K.DARK, 156));
}
const rotAbout = (p, cz, a) => { const dz = p.z - cz; return V(p.x * Math.cos(a) + dz * Math.sin(a), p.y, cz - p.x * Math.sin(a) + dz * Math.cos(a)); };
function buildSpars(S, Q, mk, ash, r) {
  const out = { yards: {}, heads: {} }; const seg = Q.seg;
  for (const [name, M] of Object.entries(MASTS)) {
    const foot = deckAt(M.z) - 0.3; const zT = M.z - M.r * 0.9, zG = zT - M.r * 0.5;
    S.spar(V(0, foot, M.z), V(0, M.lowerTop + 1.3, M.z), M.r, M.r * 0.78, seg, mk(K.SPAR, 150, 1, 1));
    const topZ = M.z - 0.25 + (ash && name === 'fore' ? 0.9 : 0);   // v25 pass 4: the ash fore top sits aft, clear of the lettered topsail's belly
    if (!(ash && name === 'main')) buildTop(S, Q, mk, ash, M, topZ, seg, r);   // the ash main top has rotted away (it sat behind the letters' H and E)
    S.box(T0m(0, M.lowerTop + 1.35, (M.z + zT) / 2), M.r * 1.8, 0.36, Math.abs(M.z - zT) + M.r * 1.7, mk(K.BLACK, 153));
    S.spar(V(0, M.lowerTop - 1.8, zT), V(0, M.top2 + 1.0, zT), M.r * 0.55, M.r * 0.36, seg, mk(K.SPAR, 154));
    if (Q.d > 0) { S.box(T0m(0, M.top2, zT), 3.4 * M.r / 0.62, 0.15, 0.18, mk(K.BLACK, 155)); S.box(T0m(0, M.top2, zT), 0.16, 0.15, 2.0 * M.r / 0.62, mk(K.BLACK, 156)); }
    let truck;
    if (M.tg) { S.spar(V(0, M.top2 - 1.0, zG), V(0, M.tg, zG), M.r * 0.3, M.r * 0.14, seg, mk(K.SPAR, 157)); truck = V(0, M.tg + 0.12, zG); }
    else truck = V(0, M.top2 + 1.0, zT);
    S.lathe([[0.0, -0.12], [0.16, -0.04], [0.16, 0.06], [0.0, 0.14]], seg, T0m(truck.x, truck.y, truck.z), mk(K.TRIM, 158));
    out.heads[name] = { topZ, low: V(0, M.lowerTop - 0.9, M.z), cap: V(0, M.lowerTop + 1.4, M.z), top: V(0, M.top2 - 0.5, zT), top2: V(0, M.top2 + 0.9, zT), tg: M.tg ? V(0, M.tg - 0.8, zG) : null, zT, zG, truck, M };
    if (!M.yard) continue;
    for (const [key, [y, L], zz, rr] of [['course', M.yard, M.z - M.r - 0.3, 0.3], ['ts', M.ts, zT - M.r * 0.55 - 0.22, 0.2], ['tg', M.tgy, zG - M.r * 0.3 - 0.15, 0.12]]) {
      const yaw = (r() - 0.5) * (ash ? 0.22 : 0.07), roll = ash ? (r() - 0.5) * 0.12 : (r() - 0.5) * 0.015;
      const c = V(0, y, zz); const dir = V(Math.cos(yaw), Math.sin(roll), -Math.sin(yaw)).normalize();
      S.bi = MAST_BI[name]; S.spar(c.clone().addScaledVector(dir, -L / 2), c, rr * 0.42, rr, seg, mk(K.SPAR, 160)); S.spar(c, c.clone().addScaledVector(dir, L / 2), rr, rr * 0.42, seg, mk(K.SPAR, 161)); S.bi = 0;
      out.yards[name + '_' + key] = { c, dir, L, y, r: rr };
    }
  }
  // the mizzen lateen yard, swung out to port
  { const MZ = MASTS.miz, yaw = -0.38; const A = rotAbout(V(0, 11.0, 2.8), MZ.z, yaw), B = rotAbout(V(0, 29.5, 20.0), MZ.z, yaw), C = rotAbout(V(0, 12.6, 21.3), MZ.z, yaw);
    const mid = A.clone().lerp(B, 0.45); S.bi = MAST_BI.miz; S.spar(A, mid, 0.09, 0.21, seg, mk(K.SPAR, 162)); S.spar(mid, B, 0.21, 0.07, seg, mk(K.SPAR, 163)); S.bi = 0; out.lateen = { A, B, C, yaw }; }
  // the bowsprit (and, on the fleet, the spritsail yard under it)
  { const b = BOWSPRIT;
    if (!ash) { const tip = b.a.clone().addScaledVector(b.dir, b.len); S.spar(b.a.clone().addScaledVector(b.dir, -1.5), tip, b.r0, b.r1, seg, mk(K.SPAR, 164, 1, 1));
      const sy = b.a.clone().addScaledVector(b.dir, b.len * 0.68).add(V(0, -0.6, 0)); out.bowsprit = { a: b.a, tip, sy };
      S.bi = MAST_BI.sprit; S.spar(sy.clone().add(V(-6.0, 0, 0)), sy, 0.07, 0.16, seg, mk(K.SPAR, 165)); S.spar(sy, sy.clone().add(V(6.0, 0, 0)), 0.16, 0.07, seg, mk(K.SPAR, 166)); S.bi = 0; }
    else { // r1 (Fable, breach b79.85 and the title): her bowsprit is broken off ~2.5 m beyond the stem head; no jib-boom, no spritsail.
      // The stump ends in splinters: a few tapered slivers of different lengths, bent off the break
      let L = 4; for (let k = 0; k < 30; k++) { const p = b.a.clone().addScaledVector(b.dir, L); L += (p.z - (zStem(p.y) - 2.5)) / -b.dir.z * 0.5; }
      const tip = b.a.clone().addScaledVector(b.dir, L); const rT = lerp(b.r0, b.r1, L / b.len);
      S.spar(b.a.clone().addScaledVector(b.dir, -1.5), tip, b.r0, rT, seg, mk(K.SPAR, 164, 1, 1), { caps: false });
      const e1 = V(1, 0, 0), e2 = b.dir.clone().cross(e1).normalize();
      for (let i = 0; i < 6; i++) { const an = (i / 6) * TAU + r() * 0.6; const off = e1.clone().multiplyScalar(Math.cos(an) * rT * 0.6).addScaledVector(e2, Math.sin(an) * rT * 0.6);
        const base = tip.clone().addScaledVector(b.dir, -0.25).add(off); const len = 0.35 + 1.1 * r() * r();
        const end = base.clone().addScaledVector(b.dir, len).addScaledVector(off.clone().normalize(), 0.12 * len + 0.08 * r());
        S.spar(base, end, rT * (0.22 + 0.15 * r()), 0.01, 4, mk(K.SPAR, 168), { caps: false }); }
      S.lathe([[0.0, 0.0], [rT * 0.92, 0.0], [rT * 0.7, 0.05], [0.0, 0.03]], seg, new THREE.Matrix4().makeBasis(e1, b.dir, e2).setPosition(tip), mk(K.SPAR, 169));   // the broken face
      out.bowsprit = { a: b.a, tip, sy: tip.clone(), stump: true, len: L }; } }
  // the ensign staff at the taffrail
  { const tTop = topAt(1); const a = V(0, tTop - 1.2, zStern(tTop - 1.2) + 0.25), b = V(0, tTop + 4.2, zStern(tTop) + 1.3); S.spar(a, b, 0.08, 0.05, seg, mk(K.SPAR, 167)); out.staff = b; }
  return out;
}

// ================================================================ sails
function buildSails(variant, lod, sp, seed) {
  const ash = variant === 'ash'; const P = [], A4 = [], TU = [], TV = [], AN = [], AG = [], BR = [], I = []; let n = 0; const centers = [], masks = {};
  const res = { hero: [40, 30], mid: [16, 12], far: [7, 5] }[lod];
  // grid: pos(u, v) -> Vector3; meta per sail
  const sail = (name, pos, { W, H, depth, kind = 0, mask = 0, tear = 0, flags = 0, nu = res[0], nv = res[1], sseed = 0, bi = 0 }) => {
    const base = n; const e = 1e-3;
    const c = pos(0.5, 0.5), tu0 = pos(0.5 + e, 0.5).sub(pos(0.5 - e, 0.5)), tv0 = pos(0.5, 0.5 + e).sub(pos(0.5, 0.5 - e));
    const nrm = tu0.clone().cross(tv0).normalize(); if (nrm.z > 0) nrm.negate();   // the belly bulges forward (-z): the ships run before the wind
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv; const p = pos(u, v); const du = pos(Math.min(1, u + e), v).sub(pos(Math.max(0, u - e), v)).divideScalar(Math.min(1, u + e) - Math.max(0, u - e));
      const dv = pos(u, Math.min(1, v + e)).sub(pos(u, Math.max(0, v - e))).divideScalar(Math.min(1, v + e) - Math.max(0, v - e));
      P.push(p.x, p.y, p.z); A4.push(u, v, sseed, kind + 10 * mask); TU.push(du.x, du.y, du.z); TV.push(dv.x, dv.y, dv.z); AN.push(nrm.x, nrm.y, nrm.z, depth);
      AG.push(kind === 0 ? du.length() : W, H, tear, flags); BR.push(bi); n++;
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * (nu + 1) + i, b = a + 1, c2 = a + nu + 2, d = a + nu + 1; I.push(a, b, c2, a, c2, d); }
    centers.push({ name, center: c.clone().addScaledVector(nrm, depth * 0.6), normal: nrm, w: W, h: H });
    if (mask) masks[mask] = { pos, nrm, depth, H };
  };
  const sq = (yard, footY, headK, footW, dz, depth, o) => { const hw = yard.L * headK; const hc = yard.c.clone().add(V(0, -yard.r - 0.12, -yard.r - 0.08)); const dH = yard.dir.clone(); const dF = V(dH.x, 0, dH.z).normalize();
    const fc = V(hc.x, footY, hc.z + dz); const H = hc.y - footY;
    return [(u, v) => { const h = hc.clone().addScaledVector(dH, (u - 0.5) * hw), f = fc.clone().addScaledVector(dF, (u - 0.5) * footW); return h.lerp(f, v); }, H]; };
  const Y = sp.yards; let k = 0;
  const T = (o) => Object.assign({ sseed: (seed * 0.13 + (k++) * 0.37) % 1 }, o);
  for (const m of ['fore', 'main']) {
    const isF = m === 'fore';
    const yc = Y[m + '_course'], yt = Y[m + '_ts'], yg = Y[m + '_tg']; const M = MASTS[m];
    const hi = lod === 'hero' && ash && isF ? [64, 44] : res;
    let [f, H] = sq(yc, M.foot, 0.94, yc.L * 0.98, 0.7, 2.1, {});
    sail(m + 'Course', f, T({ W: yc.L, H, depth: 2.1, mask: 0, tear: ash ? (isF ? 0 : 3) : 0, nu: hi[0], nv: hi[1], bi: MAST_BI[m] }));
    [f, H] = sq(yt, yc.y + 0.55, 0.92, yc.L * 0.86, 0.35, 1.8, {});
    sail(m + 'Topsail', f, T({ W: yt.L, H, depth: ash && isF ? 1.5 : 1.8, mask: ash && isF ? 1 : 0, tear: ash ? (isF ? 1 : 3) : 0, nu: hi[0], nv: hi[1], bi: MAST_BI[m] }));
    [f, H] = sq(yg, yt.y + 0.45, 0.9, yt.L * 0.8, 0.2, 1.0, {});
    sail(m + 'Topgallant', f, T({ W: yg.L, H, depth: 1.0, tear: ash ? (isF ? 1 : 2) : 0, nu: Math.max(5, res[0] >> 1), nv: Math.max(4, res[1] >> 1), bi: MAST_BI[m] }));
  }
  // the lateen: luff along the yard, clew aft over the poop
  { const { A, B, C } = sp.lateen; const off = V(0, -0.25, 0); const W = A.distanceTo(B); const H = 9.0;
    const pos = (u, v) => { const yv = A.clone().lerp(B, u).add(off); const fv = u < 0.72 ? A.clone().lerp(C, u / 0.72) : C.clone().lerp(B, (u - 0.72) / 0.28); return yv.lerp(fv, v); };
    sail('mizzen', pos, T({ W, H, depth: 1.4, kind: 1, tear: ash ? 3 : 0, bi: MAST_BI.miz })); }
  if (!ash) { const b = sp.bowsprit; const yd = { c: b.sy, dir: V(1, 0, 0), L: 12, r: 0.16 }; const [f, H] = sq(yd, b.sy.y - 6.2, 0.92, 12.6, 0.25, 1.3, {});
    sail('spritsail', f, T({ W: 12, H, depth: 1.3, flags: 1, bi: MAST_BI.sprit })); }
  const G = new THREE.BufferGeometry();
  G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('aS', new THREE.Float32BufferAttribute(A4, 4)); G.setAttribute('aTu', new THREE.Float32BufferAttribute(TU, 3));
  G.setAttribute('aTv', new THREE.Float32BufferAttribute(TV, 3)); G.setAttribute('aN', new THREE.Float32BufferAttribute(AN, 4)); G.setAttribute('aBr', new THREE.Float32BufferAttribute(BR, 1)); G.setAttribute('aG', new THREE.Float32BufferAttribute(AG, 4));
  G.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(n * 3).fill(0).map((_, i) => (i % 3 === 2 ? -1 : 0)), 3));
  G.setIndex(new THREE.Uint32BufferAttribute(I, 1));
  return { G, centers, masks };
}
// scale a sail geometry: positions, tangents (m per unit u/v), depth, row width and height
function scaleSails(G, S) { if (S === 1) return; for (const [nm, idx] of [['position', [0, 1, 2]], ['aTu', [0, 1, 2]], ['aTv', [0, 1, 2]], ['aN', [3]], ['aG', [0, 1]]]) { const a = G.attributes[nm]; for (let i = 0; i < a.count; i++) for (const c of idx) a.array[i * a.itemSize + c] *= S; } }

// ================================================================ rigging lines
function buildLines(variant, lod, st, sails) {
  const ash = variant === 'ash'; const L = new Lines(lod === 'far' ? 3 : 4); const sp = st.spars; const r = rng(77);
  const STD = ash ? [0.05, 0.05, 0.048] : [0.022, 0.018, 0.015], RUN = ash ? [0.17, 0.165, 0.15] : [0.15, 0.115, 0.075];
  const hero = lod === 'hero', far = lod === 'far';
  const sag = (k) => (ash ? k * (1.5 + 3 * r()) : k);
  for (const [name, M] of Object.entries(MASTS)) {
    const h = sp.heads[name]; const ch = st.chains[name]; const rs = name === 'main' ? 0.05 : 0.04;
    for (const sd of [1, -1]) {
      const head = V(sd * M.r * 0.9, M.lowerTop - 0.9, M.z); const list = ch[sd];
      list.forEach((c, i) => { if (far && i % 2) return; L.line(c.hi, head, rs, STD); if (hero) { L.line(c.lo.clone().add(V(0, 0.1, -0.05)), c.hi.clone().add(V(0, -0.1, -0.05)), 0.012, RUN); L.line(c.lo.clone().add(V(0, 0.1, 0.05)), c.hi.clone().add(V(0, -0.1, 0.05)), 0.012, RUN); } });
      if (hero) for (let i = 0; i < list.length - 1; i++) { const a0 = list[i].hi, b0 = list[i + 1].hi;
        for (let y = a0.y + 0.55; y < M.lowerTop - 2.6; y += 0.42) { const f0 = (y - a0.y) / (head.y - a0.y), f1 = (y - b0.y) / (head.y - b0.y); if (ash && r() < 0.12) continue; L.line(a0.clone().lerp(head, f0), b0.clone().lerp(head, f1), 0.014, STD); } }
      if (!far) { // futtocks and topmast shrouds (with ratlines), topgallant shrouds, backstays
        const tops = [-0.7, 0, 0.7].map((dz) => V(sd * (M.topR - 0.15), M.lowerTop + 0.15, h.topZ + dz));
        // v25 pass 4: the ash fore topmast's shrouds, ratlines and backstays have rotted away (they ran behind the cut letters)
        const bare = ash && (name === 'fore' || name === 'main'), noTop = ash && name === 'main';
        const th = V(sd * M.r * 0.4, M.top2 - 0.6, h.zT);
        tops.forEach((p) => { if (!noTop) L.line(p, V(sd * M.r * 0.85, M.lowerTop - 2.4, M.z + (p.z - M.z) * 0.3), 0.03, STD); if (!bare) L.line(p, th, 0.035, STD); });
        if (hero && !bare) for (let i = 0; i < 2; i++) for (let y = M.lowerTop + 0.7; y < M.top2 - 2.0; y += 0.42) { const a0 = tops[i], b0 = tops[i + 1]; const f = (y - a0.y) / (th.y - a0.y); L.line(a0.clone().lerp(th, f), b0.clone().lerp(th, f), 0.012, STD); }
        if (h.tg) L.line(V(sd * 1.5, M.top2, h.zT), V(sd * 0.15, h.tg.y - 0.6, h.zG), 0.025, STD);
        const aft = list[list.length - 1].hi.clone().add(V(0, 0.1, 1.4)); if (!bare) L.line(V(sd * 0.3, M.top2 - 0.3, h.zT), aft, 0.04, STD);
      }
    }
  }
  // stays: fore-and-aft along the centreline (thin on the ash ship ahead of her lettered sails)
  const H = sp.heads, B = sp.bowsprit; const bs = (f) => B.a.clone().addScaledVector(BOWSPRIT.dir, BOWSPRIT.len * f);
  const sr = ash ? 0.032 : 1;
  L.line(H.main.low.clone().add(V(0, 0.2, -0.6)), V(0, 9.4, zStem(9.4) + 0.4), ash ? 0.04 : 0.09, STD, sag(0.15), 8);
  L.line(H.main.top.clone().add(V(0, 0, -0.3)), H.fore.cap, 0.06, STD);
  if (H.main.tg) L.line(H.main.tg, H.fore.top2, 0.035, STD);
  if (!ash) { L.line(H.fore.low.clone().add(V(0, 0.2, -0.5)), bs(0.28), 0.08, STD, sag(0.1), 6);
    L.line(H.fore.top.clone().add(V(0, 0, -0.3)), bs(0.92), 0.05, STD, sag(0.2), 8);
    if (H.fore.tg && !far) L.line(H.fore.tg, bs(1.0), 0.03, STD, sag(0.25), 8); }
  else { // v25b (breach b79.8-80: a 280 px slack stay drooped to the right edge): the fore stay parted with the bowsprit; its end hangs 2.5 m (3.6 m on her)
    // from the foremast head; the topmast and topgallant stays are gone; nothing hangs off the stump
    const a0 = H.fore.low.clone().add(V(0, 0.2, -0.5)); const pts = []; for (let i = 0; i <= 6; i++) { const f = i / 6; pts.push(a0.clone().add(V(0.12 * Math.sin(f * 2.6), -2.5 * f, -0.45 * Math.sin(f * 1.6)))); }
    L.poly(pts, sr, STD); }
  L.line(H.miz.low.clone().add(V(0, 0, -0.4)), V(0, 12.5, MASTS.main.z + 0.62), 0.05, STD);
  L.line(H.miz.top, V(0, MASTS.main.lowerTop + 0.2, MASTS.main.z + 1.6), 0.03, STD);
  if (!far) {
    // lifts, halyards, braces, sheets and tacks
    for (const [key, y] of Object.entries(sp.yards)) { const m = key.split('_')[0], kind = key.split('_')[1]; const hd = H[m]; const top = kind === 'course' ? hd.cap : kind === 'ts' ? hd.top2 : (hd.tg ? hd.tg.clone().add(V(0, 0.6, 0)) : hd.top2);
      const bi = MAST_BI[m];
      for (const s of [-1, 1]) { const end = y.c.clone().addScaledVector(y.dir, s * y.L * 0.48); L.line(end, top, 0.025, RUN, sag(0.05), ash ? 6 : 1, { bi });
        const isMain = m === 'main'; let to;
        if (kind === 'course') to = isMain ? V(s * (hbAt(0.86, 10.6) + 0.1), 10.9, 18.0) : V(s * 0.9, 17.0, MASTS.main.z - 0.5);
        else if (kind === 'ts') to = isMain ? V(s * 0.4, 17.5, MASTS.miz.z) : V(s * 1.6, MASTS.main.lowerTop + 0.3, MASTS.main.z - 0.2);
        else to = isMain ? V(s * 0.3, 24.0, MASTS.miz.z) : V(s * 0.8, MASTS.main.top2, MASTS.main.z - 1.2);
        if (ash && kind !== 'course') {   // r1: the main's too (its topsail braces ran behind H, E and N) // parted braces: the fore topsail's and topgallant's hang from the yard arms (they crossed the letters)
          const hang = 1.5 + 1.1 * r(); L.poly([0, 0.25, 0.5, 0.75, 1].map((f) => end.clone().add(V(s * 0.3 * f * f, -hang * f, 0.25 * Math.sin(f * 2.4)))), 0.024, RUN, { bi, full: true }); }   // v25b: <= 4 m (ash), hanging
        else if (lod === 'hero' || kind === 'course') L.line(end, to, 0.024, RUN, sag(0.35), 8, { bi }); }
      L.line(y.c.clone().add(V(0, y.r, 0)), top.clone().add(V(0, -0.2, 0.1)), 0.03, RUN, 0, 1, { bi }); }
    // the courses' sheets and tacks from the clews (pinned corners of the cloth)
    for (const m of ['fore', 'main']) { const yc = sp.yards[m + '_course']; const M = MASTS[m];
      for (const s of [-1, 1]) { const clew = V(s * yc.L * 0.49, M.foot, yc.c.z + 0.7 - yc.r - 0.08); const z1 = m === 'main' ? 9.0 : -5.0, z0 = m === 'main' ? -9.5 : -26.0;
        L.line(clew, V(s * (hbAt(clamp(tAt(z1, 6.5)), 6.5) + 0.1), sheerTop(z1) - 0.2, z1), 0.035, RUN, sag(0.4), 8, { bi: MAST_BI[m] });
        L.line(clew, m === 'main' ? V(s * (hbAt(clamp(tAt(z0, 6)), 6) + 0.1), sheerTop(z0) - 0.2, z0) : V(s * 0.6, 7.3, z0), 0.035, RUN, sag(0.4), 8, { bi: MAST_BI[m] }); } }
  }
  if (!ash && lod === 'hero') { const yd = sp.bowsprit.sy; for (const s of [-1, 1]) L.line(yd.clone().add(V(s * 5.8, 0, 0)), sp.bowsprit.tip, 0.02, RUN, 0, 1, { bi: MAST_BI.sprit }); }
  return L;
}

// ================================================================ flags, pennants, kelp
function buildFlags(variant, lod, st, seed, tone) {
  const ash = variant === 'ash'; const P = [], F = [], F2 = [], C = [], I = []; let n = 0; const r = rng(seed + 5);
  const strip = (at, len, wFn, colFn, kind, ns, nw, fs, lift = 0, furl = 0) => { const base = n;
    for (let i = 0; i <= ns; i++) for (let j = 0; j <= nw; j++) { const s = i / ns, w = j / nw; const [w0, w1] = wFn(s); const col = colFn(s, w);
      P.push(at.x, at.y, at.z); F.push(s, lerp(w0, w1, w), len, kind); F2.push(fs, lift, furl, 0); C.push(col[0], col[1], col[2]); n++; }
    for (let i = 0; i < ns; i++) for (let j = 0; j < nw; j++) { const a = base + i * (nw + 1) + j, b = a + nw + 1; I.push(a, b, b + 1, a, b + 1, a + 1); } };
  const ns = lod === 'hero' ? 28 : lod === 'mid' ? 10 : 5;
  const red = [0.5, 0.035, 0.025], grey = [0.13, 0.125, 0.12];
  for (const [m, len] of [['main', 14], ['fore', 10], ['miz', 7]]) { const tr = st.spars.heads[m].truck.clone().add(V(0, -0.15, 0));
    if (!ash) strip(tr, len, (s) => [-0.95 * (1 - s * 0.94), 0], (s) => (s > 0.86 ? [0.6, 0.5, 0.35] : red), 0, ns, 1, r());
    else { // v25 pass 4 (dread b74.5-76: the breaking main topmast read as a splash): long pale tattered pennants, bone-white, ragged
      if (m === 'fore') continue;   // r1: the fore pennant swept toward the breach lens (b76)
      const L = { main: 15, miz: 6 }[m]; const fs = r(); const rag = (s) => 0.75 + 0.25 * Math.sin(s * 41 + fs * 9) * Math.sin(s * 17 + fs * 3);
      strip(tr, L, (s) => { const w = 0.8 * Math.pow(1 - s, 1.15) * (s > 0.5 ? rag(s) : 1) + 0.02; return [-w, 0]; },
        (s, w) => { const k = (0.78 + 0.22 * Math.sin(s * 23 + fs * 5)) * (0.62 + 0.38 * Math.sin(Math.PI * w)) * (1 - 0.25 * s); return [0.6 * k, 0.58 * k, 0.52 * k]; }, 0, ns, 3, fs, 0.42, 1); } }
  if (!ash) { const pal = [[0.07, 0.11, 0.2], [0.04, 0.12, 0.08], [0.35, 0.05, 0.03], [0.35, 0.25, 0.07]][tone % 4]; const band = [0.62, 0.5, 0.2];
    strip(st.spars.staff, 4.0, () => [-2.6, 0], (s, w) => (Math.abs(w - 0.5) < 0.17 ? band : pal), 0, ns, 6, r()); }
  if (ash) { // kelp strands from the wales, the rails and the yards
    const nk = lod === 'hero' ? 90 : lod === 'mid' ? 40 : 0; const kc = () => { const k = r(); return [0.05 + 0.04 * k, 0.06 + 0.04 * k, 0.025]; };
    for (let i = 0; i < nk; i++) { let at;
      if (i < nk * 0.7) { const z = lerp(-19, 21, r()); const sd = r() < 0.5 ? 1 : -1; const y = [1.2 + rise(z), 2.6 + rise(z), 4.1 + rise(z), sheerTop(z)][Math.floor(r() * 4)]; const h = hullAtZ(z, y, sd); at = h.p.addScaledVector(h.n, 0.2); }
      else { const ys = Object.values(st.spars.yards); const y = ys[Math.floor(r() * ys.length)]; at = y.c.clone().addScaledVector(y.dir, (r() - 0.5) * y.L * 0.95).add(V(0, -y.r, 0)); }
      const L = lerp(0.8, 4.2, r() * r()); const w = lerp(0.08, 0.26, r()); const c = kc(); strip(at, L, (s) => [-w * (1 - 0.6 * s) / 2, w * (1 - 0.6 * s) / 2], () => c, 1, 6, 1, r()); }
  }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('aF', new THREE.Float32BufferAttribute(F, 4)); G.setAttribute('aF2', new THREE.Float32BufferAttribute(F2, 4));
  G.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(n * 3).fill(0), 3)); G.setIndex(new THREE.Uint32BufferAttribute(I, 1));
  return G;
}
function scaleFlags(G, S) { if (S === 1) return; const P = G.attributes.position, F = G.attributes.aF; for (let i = 0; i < P.count; i++) { P.array[i * 3] *= S; P.array[i * 3 + 1] *= S; P.array[i * 3 + 2] *= S; F.array[i * 4 + 1] *= S; F.array[i * 4 + 2] *= S; } }

// ================================================================ the ship
const _q = new THREE.Quaternion();
const DEFAULT_WIND = (() => { const w = V(0.22, 0, -1).normalize(); return w.multiplyScalar(15.4); })();   // apparent wind on a ship running at 5.6 m/s
const _ropeHook = (renderer) => { const rt = renderer.getRenderTarget(); const h = rt ? rt.height : renderer.domElement.height; ROPE_U.uViewH.value = h; };
// v25b: the trim for a wind: the angle (rad, galleon.js sign: + = starboard yardarms aft) that turns the sails' belly toward where the apparent wind
// blows, times k (0.5 = the sail bisects the keel and the wind; a broad reach with the wind 60-77 deg off the stern gives 0.52-0.67). quat = the ship's
// world quaternion, windWorld = where the wind blows TO (any length). Clamped to +-max (the shrouds stop a yard near 0.8-0.9 rad).
export function braceForWind(quat, windWorld, { k = 0.5, max = 0.85 } = {}) {
  const wl = windWorld.clone().applyQuaternion(quat.clone().invert()); return clamp(k * Math.atan2(wl.x, -wl.z), -max, max); }
export function buildGalleon({ variant = 'fleet', seed = 11, lod = 'hero' } = {}) {
  const ash = variant === 'ash'; const S = ash ? ASH.scale : 1; const tone = Math.floor(rng(seed + 0.5)() * 4);
  const st = buildStatic(variant, lod, seed, tone);
  const g = new THREE.Group(); g.name = `galleon-${variant}-${lod}-${seed}`;
  // the brace (v25b): one set of uniforms per ship, shared by its static, sail and rigging materials (and their shadow casters)
  const BU = braceUniforms([MASTS.fore.z * S, MASTS.main.z * S, MASTS.miz.z * S, (st.spars.bowsprit.sy ? st.spars.bowsprit.sy.z : 0) * S]);
  const sm = staticMaterial(variant, BU);
  const hull = new THREE.Mesh(st.soup.build(S), sm); hull.castShadow = true; hull.receiveShadow = true; hull.customDepthMaterial = sm.userData.depth; hull.name = 'galleon-static';
  hull.userData.noBatch = true; hull.userData.objectSpace = true; g.add(hull);
  const sl = buildSails(variant, lod, st.spars, seed); scaleSails(sl.G, S); sl.G.computeBoundingSphere(); sl.G.boundingSphere.radius += 3 * S;
  const smat = sailMaterial(variant, S, BU); const sails = new THREE.Mesh(sl.G, smat); sails.castShadow = true; sails.receiveShadow = true; sails.customDepthMaterial = smat.userData.depth;
  sails.userData.noBatch = true; sails.userData.objectSpace = true; sails.name = 'galleon-sails'; sails.frustumCulled = true; g.add(sails);
  const ln = buildLines(variant, lod, st, sl); const rmat = ropeMaterial('x', BU); const rig = new THREE.Mesh(ln.build(S), rmat); rig.userData.noBatch = true; rig.name = 'galleon-rigging';
  rig.onBeforeRender = _ropeHook; rig.castShadow = false; rig.receiveShadow = true; g.add(rig);
  const fg = buildFlags(variant, lod, st, seed, tone); scaleFlags(fg.G || fg, S); const FG = fg; FG.computeBoundingSphere(); FG.boundingSphere.radius += 18 * S;
  const flags = new THREE.Mesh(FG, flagMaterial()); flags.userData.noBatch = true; flags.userData.objectSpace = true; flags.name = 'galleon-flags'; g.add(flags);
  let lamp = null;
  if (!ash && lod === 'hero' && st.lanterns.length) { lamp = new THREE.PointLight(0xffa456, 0, 26, 2); lamp.position.copy(st.lanterns[1] || st.lanterns[0]).multiplyScalar(S).add(V(0, 0, 0.6)); lamp.castShadow = false; g.add(lamp); }
  // ---- dims and anchors (local, metres)
  const sc = (v) => v.clone().multiplyScalar(S);
  const wl = []; for (const sd of [1, -1]) for (let i = 0; i <= 24; i++) { const t = sd > 0 ? i / 24 : 1 - i / 24; wl.push(sc(V(sd * hbAt(t, 0), 0, zAt(t, 0)))); }
  const H = st.spars.heads;
  g.userData.dims = { length: (zStern(0) - zStem(0)) * S, lengthOverall: (zStern(tTopOf()) - st.spars.bowsprit.tip.z) * S, beam: 2 * BEAM2 * S, draft: -KEEL_Y * S, mastTop: H.main.truck.y * S, scale: S };
  g.userData.anchors = { bow: sc(V(0, 8.5, zStem(8.5))), bowspritTip: sc(st.spars.bowsprit.tip), stern: sc(V(0, 8.5, zStern(8.5))), sternLanterns: st.lanterns.map(sc),
    mastTops: [H.fore.truck, H.main.truck, H.miz.truck].map(sc), deckY: deckAt(-4) * S, decks: DECKS_Y(S), waterline: wl, sailCenters: sl.centers.map((c) => sc(c.center)),
    sails: sl.centers.map((c) => ({ name: c.name, center: sc(c.center), normal: c.normal.clone(), w: c.w * S, h: c.h * S })) };
  // the lettering (ash): word centres on the bellied cloth (mean belly), widths, cap heights, the vertical span; ash-local metres
  if (ash && sl.masks[1]) { letterMask(); const bvOf = (v) => (v < 0.6 ? Math.sin(1.5708 * v / 0.6) : 1 - 0.45 * ((v - 0.6) / 0.4) ** 2);
    const at = (mk, yD) => { const v = (mk.pos(0.5, 0).y - yD) / mk.H; return mk.pos(0.5, v).addScaledVector(mk.nrm, mk.depth * 1.4 * bvOf(v)); };   // the mean belly at 21 m/s (fill 1.4)
    // (the sail geometry functions are in design units; scale the result)
    const box = (k, mk) => { const I = INK[k]; const yc = (I.yMin + I.yMax) / 2; const c = at(mk, yc); c.x = (I.xMin + I.xMax) / 2;
      return { c: c.multiplyScalar(S), w: (I.xMax - I.xMin) * S, h: (I.yMax - I.yMin) * S, left: I.xMax * S, right: I.xMin * S, top: I.yMax * S, bottom: I.yMin * S, cap: LETTERS[k].cap * S }; };
    // left/right as seen from ahead (the reader's left is the ship's starboard, +x)
    g.userData.anchors.letters = { ashen: box('ashen', sl.masks[1]), by: box('by', sl.masks[1]), span: LETTER_SPAN.map((y) => y * S) }; }
  g.userData.waterAnchors = waterAnchorsOf(st, sl, ash);
  g.userData.variant = variant; g.userData.lod = lod; g.userData.seed = seed;
  const SU = smat.userData.uniforms, MU = sm.userData.uniforms, FU = flagMaterial().userData.uniforms; const flick = (t, s) => 0.84 + 0.08 * Math.sin(11 * t + s * 6) + 0.05 * Math.sin(23.7 * t + s * 13) + 0.03 * Math.sin(41 * t + s * 3);
  // setBrace(b): b = angle (rad) for the fore and main yards (and the spritsail), the lateen mizzen swings b/2; or { fore, main, miz, sprit }.
  // + = the starboard yardarms swing aft (port yardarms forward): the trim for wind from the port side; 0 = square. Uniforms only (cheap).
  const setBrace = (b = 0) => { const o = typeof b === 'number' ? { fore: b, main: b, miz: 0.5 * b, sprit: b } : b;
    BU.uBrace.value.set(o.fore ?? 0, o.main ?? o.fore ?? 0, o.miz ?? 0.5 * (o.fore ?? 0), o.sprit ?? o.fore ?? 0); };
  g.userData.setBrace = setBrace;
  // setTone({ sat = 1, dark = 0, wet = 0 }) (v25c r4 M5): sat multiplies saturation (0 = grey), dark darkens (0.25 = 25 % darker), wet darkens a little
  // more and adds a gloss (hull and sails). One set per ship. The default (nothing passed, or update without tone) leaves her exactly as before.
  const setTone = (o = {}) => { BU.uTone.value.set(o.sat ?? 1, o.dark ?? 0, o.wet ?? 0); };
  g.userData.setTone = setTone;
  // update(t, { windWorld (m/s, apparent), gust 0..1, flash: number | { dir, intensity }, wet 0..1, emerge 0..1, brace (see setBrace; default 0 = square) }):
  // uniforms only (pure in t: the brace is set on every call)
  g.userData.update = (t, o = {}) => {
    const wind = o.windWorld || DEFAULT_WIND; const gust = o.gust ?? 0.3;
    const fl = o.flash == null ? 0 : typeof o.flash === 'number' ? o.flash : (o.flash.intensity || 0);
    // debug hooks for the checks (never set in a render): window.__sailT freezes the cloth's clock, window.__sailCalm forces the calm
    const W_ = typeof window !== 'undefined' ? window : {};
    SU.uTime.value = W_.__sailT != null ? W_.__sailT : t; SU.uWindW.value.copy(wind);
    if (ash) SU.uCalm.value = W_.__sailCalm != null ? W_.__sailCalm : o.letterCalm ?? letterCalmAt(t); SU.uGust.value = gust; SU.uFlashI.value = fl; if (o.flash && o.flash.dir) SU.uFlashDir.value.copy(o.flash.dir); else SU.uFlashDir.value.copy(KEY_DIR);
    FU.uTime.value = t; FU.uWindW.value.copy(wind); FU.uGust.value = gust; MU.uTime.value = t;
    if (ash) FU.uFurl.value = 1 - ss(BT(74) + 1.5, BT(74) + 2.1, t);   // r4 M6 (only her pennants respond: aF2.z)
    if (ash) { const em = o.emerge ?? 1, wet = o.wet ?? 0.7; MU.uWet.value = wet; MU.uEmerge.value = em; SU.uWet.value = wet * 0.85; SU.uLimp.value = 1 - ss(0.55, 1.0, em); SU.uFill.value = ss(0.4, 1.0, em); SU.uSoak.value = o.soak ?? (1 - ss(BT(82), BT(94), t)); }
    else if (o.wet != null) { MU.uWet.value = o.wet; SU.uWet.value = o.wet * 0.5; }
    if (lamp) lamp.intensity = 9 * S * S * flick(t, 1.3);
    // the brace: what the caller passes; a check-only hook (window.__braceTest = angle | 'auto') trims the fleet after b80 when nothing is passed
    let br = o.brace;
    if (br == null && !ash && W_.__braceTest != null && (t > BT(80) || W_.__braceAnyT)) br = W_.__braceTest === 'auto' ? braceForWind(g.getWorldQuaternion(_q), wind) : W_.__braceTest;
    setBrace(br ?? 0);
    setTone(o.tone || (!ash && W_.__toneTest) || {});   // pure: set on every call (pass update(t, { tone }) or call setTone after update); __toneTest: checks only
  };
  g.userData.update(0);
  if (ash && typeof window !== 'undefined') window.__galleonAsh = g;   // debug handle for still-server variants (checks only)
  if (!ash && typeof window !== 'undefined') (window.__galleonFleet = window.__galleonFleet || []).push(g);
  return g;
}
function tTopOf() { return topAt(1); }
// the lettered sail calms inside the word box for the title (b108 on: the pull-back from 6 m and the hold); orbit and before: full motion
export function letterCalmAt(t) { return ss(BT(105.5), BT(107.8), t); }
// the water effects' anchors (scenes/ashenrise/waterfx.js defaultAnchors format), fleet-scale local metres (design units) for both variants:
// rails [x0,y0,z0, x1,y1,z1, outX, up, outZ], ports [x,y,z, outX,0,0], yards [y, z, half width], sails [foot y, head y, z, half width, belly],
// masts [[z, truck y]], deck (waist y), fore [forecastle deck y, z0, z1], stem z
function waterAnchorsOf(st, sl, ash) {
  const rails = [], ports = [], yards = [], sails = [];
  const railSeg = (z0, z1, sd) => { const p0 = hullAtZ(z0, sheerTop(z0), sd).p, p1 = hullAtZ(z1, sheerTop(z1), sd).p; rails.push([p0.x, sheerTop(z0) + 0.1, z0, p1.x, sheerTop(z1) + 0.1, z1, sd, 0.25, 0]); };
  for (const sd of [1, -1]) {
    for (const [z0, z1] of [[-19.4, -12.8], [-11.4, -5.0], [-5.0, 2.3], [3.7, 8.6], [8.6, 13.4], [14.7, 18.8], [18.8, 23.0]]) railSeg(z0, z1, sd);
    const pb = hullAtZ(-21.5, sheerTop(-21.5), sd).p; rails.push([0.3 * sd, sheerTop(-23) + 0.1, zStem(sheerTop(-23)) + 0.4, pb.x, sheerTop(-21.5) + 0.1, -21.5, sd * 0.8, 0.25, -0.6]);
    const P = (z, y) => { const h = hullAtZ(z, y, sd); ports.push([h.p.x + sd * 0.08, y, z, sd, 0, 0]); };
    [-13.2, -9.1, -5.0, -0.9, 3.2, 7.3, 11.4].forEach((z) => P(z, 1.78 + rise(z)));
    [-10.2, -7.2].forEach((z) => P(z, 5.0 + rise(z) * 0.5)); [5.2, 7.9].forEach((z) => P(z, deckAt(z) + 0.62));
  }
  const tt = topAt(1), wt = hbAt(1, tt) * 0.95; rails.push([-wt, tt + 0.1, zStern(tt) + 0.15, wt, tt + 0.1, zStern(tt) + 0.15, 0, 0.25, 1]);
  for (const y of Object.values(st.spars.yards)) yards.push([y.c.y, y.c.z, y.L * 0.5]);
  { const { A, B } = st.spars.lateen; const m = A.clone().lerp(B, 0.5); yards.push([m.y, m.z, A.distanceTo(B) * 0.3]); }
  if (!ash) yards.push([st.spars.bowsprit.sy.y, st.spars.bowsprit.sy.z, 6.0]);
  for (const c of sl.centers) { if (c.name === 'mizzen') continue; sails.push([c.center.y - c.h / 2, c.center.y + c.h / 2, c.center.z + c.normal.z * 0, c.w * 0.48, 0]); }
  sl.centers.forEach((c, i) => { if (sails[i]) sails[i][4] = 1.5; });
  const H = st.spars.heads;
  return { rails, ports, yards, sails, masts: [[MASTS.fore.z, H.fore.truck.y], [MASTS.main.z, H.main.truck.y], [MASTS.miz.z, H.miz.truck.y]], deck: deckAt(-4),
    fore: [deckAt(-16), zStem(7.3) + 1.6, FC_Z], stem: zStem(6) };
}
const DECKS_Y = (S) => ({ waist: deckAt(-4) * S, forecastle: deckAt(-16) * S, quarterdeck: deckAt(8) * S, poop: deckAt(18) * S, main: deckAt(-4) * S });
export const GALLEON = { MASTS, BOWSPRIT, DECK_Z: { FC_Z, QD_Z, POOP_Z }, zStem, zStern, hbAt, deckAt, sheerTop };
// draw-call and triangle census of a built ship (for the lab log)
export function galleonStats(g) { let calls = 0, tris = 0; g.traverse((o) => { if (o.isMesh) { calls++; const G = o.geometry; tris += (G.index ? G.index.count : G.attributes.position.count) / 3; } }); return { calls, tris: Math.round(tris) }; }
