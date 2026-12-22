// ASHEN RISING — the wandering albatross (v1). buildAlbatross() -> THREE.Group, beak toward local -z, up +y, wingspan 3.2 m, body ~1.2 m.
// One SkinnedMesh (feather cards, the lofted arm, the SDF body/head/bill/feet) + one eyes mesh = 2 draw calls.
//  * Flight feathers (4 tertials, 22 secondaries, 10 primaries per wing) are separate cards, each in an upper layer (dark grey-brown) and a
//    lower layer (white, dark tips and trailing edge); four rows of coverts overlap them on both faces; a body-contour layer clothes the torso.
//  * Feather vanes come from a procedural atlas (rachis, barbs in clumps, slits near the vane edge, ragged outline); a shader patch adds
//    white/dark flecking (vermiculation) and light transmission through the vanes when backlit.
//  * Skeleton: body, neck, head, tail (+ fan bones), per wing shoulder / elbow / wrist / 10 primary bones. Every bone is set every call:
//    update(t, { flap, bank, glide }) is a pure function of its inputs.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep, noise3 } from '../../engine/math.js';
import { sdEllipsoid, sdCapsule, smin, smax, surfaceNets, onSurface } from '../../engine/sdfmesh.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2, DEG = Math.PI / 180;
const hash = (n) => { n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d); n = Math.imul(n ^ (n >>> 12), 0x297a2d39); n ^= n >>> 15; return (n >>> 0) / 4294967296; };
const hash2 = (a, b) => hash(Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + 1274126177);
const C = (hex) => new THREE.Color(hex);

// ---------------------------------------------------------------- the feather atlas (data texture, 4 columns x 256 px; bottom 128 rows are a plain solid)
// r = shade (barbs, clumps, dark at the base where the row above overlaps), g = flecking pattern, a = vane outline with slits.
const COLW = 256, TEXH = 1024, FEATH0 = 128, FEATH = TEXH - FEATH0;
const ramp = (a, a0, a1) => clamp((a - a0) / (a1 - a0));
const TYPES = [
  { rb: 0.36, slope: 1.15, sp: 8, gap: 0.8, prof: (a) => (a < 0.12 ? 0.6 + 0.4 * (a / 0.12) : a > 0.88 ? Math.pow(Math.max(0, 1 - ((a - 0.88) / 0.12) ** 2.2), 0.5) : 1) },      // 0 flight feather
  { rb: 0.5, slope: 1.5, sp: 6.0, gap: 0.25, prof: (a) => (a < 0.1 ? 0.75 + 0.25 * (a / 0.1) : a > 0.78 ? Math.pow(Math.max(0, 1 - ((a - 0.78) / 0.22) ** 2.2), 0.5) : 1) },       // 1 covert
  { rb: 0.5, slope: 1.1, sp: 8, gap: 0.6, prof: (a) => (a < 0.1 ? 0.55 + 0.45 * (a / 0.1) : a > 0.9 ? Math.sqrt(Math.max(0, 1 - ((a - 0.9) / 0.1) ** 2)) : 1) },        // 2 tail feather
  { rb: 0.5, slope: 1.8, sp: 3.0, gap: 0.0, prof: (a) => (a < 0.2 ? 0.4 + 0.6 * (a / 0.2) : a > 0.5 ? Math.sqrt(Math.max(0, 1 - ((a - 0.5) / 0.5) ** 2)) : 1) },          // 3 body contour feather
];
let ATLAS = null; const getAtlas = () => ATLAS || (ATLAS = makeAtlas());
function makeAtlas() {
  const W = COLW * 4, H = TEXH, d = new Uint8Array(W * H * 4);
  for (let r = 0; r < FEATH0; r++) for (let x = 0; x < W; x++) { const i = (r * W + x) * 4; d[i] = 255; d[i + 1] = 0; d[i + 2] = 255; d[i + 3] = 255; }
  for (let k = 0; k < 4; k++) { const T = TYPES[k];
    for (let r = FEATH0; r < H; r++) { const a = (r - FEATH0 + 0.5) / FEATH; const pr = T.prof(a); const ypx = a * FEATH;
      for (let x = 0; x < COLW; x++) { const b = (x + 0.5) / COLW; const db = b - T.rb; const side = db < 0 ? 0 : 1; const ext = side ? 1 - T.rb : T.rb; const q = Math.abs(db) / ext;
        const dpx = Math.abs(db) * COLW; const y0 = ypx - dpx * T.slope; const bi = Math.floor(y0 / T.sp); const fr = y0 / T.sp - bi;
        const hb = hash2(bi * 2 + side, k), cl = Math.floor(y0 / (T.sp * 7)), hc = hash2(cl, k + 10 + side), cf = y0 / (T.sp * 7) - cl;
        const edge = k === 3 ? pr : pr * (1 - 0.07 * hb);
        let al = clamp((edge - q) * ext * COLW / 1.3 + 0.5);
        if (T.gap > 0 && hc > 0.45 && q > 0.2 && cf < 0.03 + 0.07 * q * T.gap) al = 0;                   // slits where the vane splits along a barb clump
        let s = 0.66 + 0.30 * hb + (hc - 0.5) * 0.34; s *= 0.55 + 0.45 * ramp(a, 0, 0.35); s *= 1 - 0.14 * q * q * q;
        const rach = dpx < 2.2 + 2.0 * (1 - a); if (rach) { al = 1; s = 1.12; }
        s = clamp(s / 1.12);
        const ver = 0.5 + 0.5 * Math.sin(ypx * 0.42 + hb * 6 + dpx * 0.2 + 3 * noise3(x * 0.05, ypx * 0.03, k)); const pat = ramp(ver, 0.55, 0.8) * (0.5 + 0.5 * hash2(bi, k + 40));
        const i = (r * W + k * COLW + x) * 4; d[i] = Math.round(s * 255); d[i + 1] = Math.round(clamp(pat) * 255); d[i + 2] = 255; d[i + 3] = Math.round(al * 255); } } }
  const tex = new THREE.DataTexture(d, W, H, THREE.RGBAFormat); tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true; return tex;
}

// ---------------------------------------------------------------- the wing's planform (right wing, x outward from the body): leading edge, feather-base line, flight feathers
const LEX = [0.04, 0.50, 0.98, 1.30, 1.50, 1.62], LEY = [0.080, 0.118, 0.126, 0.075, 0.0, -0.06], LEZ = [-0.15, -0.18, -0.28, -0.20, -0.12, -0.08], BOF = [0.11, 0.085, 0.07, 0.04, 0.03, 0.02];
const pl = (T, x) => { if (x <= LEX[0]) return T[0]; for (let i = 0; i < LEX.length - 1; i++) if (x <= LEX[i + 1]) return lerp(T[i], T[i + 1], (x - LEX[i]) / (LEX[i + 1] - LEX[i])); return T[T.length - 1]; };
const leY = (x) => pl(LEY, x), leZ = (x) => pl(LEZ, x), bOff = (x) => pl(BOF, x), chordOf = (x) => bOff(x) + 0.04;
const HMAX = [0.022, 0.016, 0.011, 0.007, 0.003, 0.0015];
const armSlope = (x, t, up) => { const c = chordOf(x), t0 = Math.max(0, t - 0.04), t1 = Math.min(1, t + 0.04); return (armY(x, t1, up) - armY(x, t0, up)) / (c * (t1 - t0)); };
const foil = (t) => (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1015 * t ** 4) / 0.0594;
const armY = (x, t, upper) => { const c = chordOf(x); return leY(x) - 0.03 * c * t * t + (upper ? 1 : -0.85) * pl(HMAX, x) * foil(clamp(t, 0, 1)); };
const FL = []; // flight feathers, inner -> outer
{ for (let i = 0; i < 4; i++) { const u = i / 3; FL.push({ kind: 'tert', i, x: lerp(0.15, 0.30, u), th: lerp(104, 98, u), len: lerp(0.27, 0.235, u), wid: 0.066, dy: -0.10 }); }
  for (let i = 0; i < 22; i++) { const u = i / 21; FL.push({ kind: 'sec', i, x: lerp(0.34, 0.96, u), th: lerp(93, 83, u), len: lerp(0.215, 0.188, u), wid: 0.060, dy: -0.13 }); }
  const PL = [0.20, 0.22, 0.24, 0.26, 0.28, 0.295, 0.31, 0.322, 0.328, 0.32];
  for (let i = 0; i < 10; i++) FL.push({ kind: 'pri', i, x: 1.0 + 0.0311 * i, th: 76 - 50 * Math.pow(i / 9, 1.0), len: PL[i], wid: lerp(0.054, 0.047, i / 9), dy: -0.05 - 0.10 * (i / 9), pb: i }); }
const dirAtX = (x) => { // feather direction at x (degrees from +x toward +z), used by the coverts
  if (x >= 1.0) { const i = clamp((x - 1.0) / 0.0311, 0, 9); return 76 - 50 * (i / 9); }
  if (x >= 0.34) return lerp(93, 83, (x - 0.34) / 0.62); return lerp(104, 96, clamp((x - 0.15) / 0.19)); };
const dyAtX = (x) => (x >= 1.0 ? -0.05 - 0.10 * clamp((x - 1.0) / 0.28) : -0.12);

// ---------------------------------------------------------------- vertex accumulator and the feather card
const WHITE = 0xf2f0ea;
class Acc {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.fle = []; this.si = []; this.sw = []; this.idx = []; this.n = 0; }
  vert(p, n, uv, c, f, w) { this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(uv[0], uv[1]); this.col.push(c.r, c.g, c.b); this.fle.push(f);
    let s = 0; for (const x of w) s += x[1]; for (let k = 0; k < 4; k++) { const e = w[k]; this.si.push(e ? e[0] : 0); this.sw.push(e ? e[1] / s : 0); } return this.n++; }
  geometry() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('fleck', new THREE.Float32BufferAttribute(this.fle, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(this.idx), 1)); return g; }
}
const _c = new THREE.Color();
// a feather card: 3 vertices across (edge, rachis, edge) x nA+1 along; base (x,y,z), direction, nominal up; layer +1 = upper face, -1 = lower face (own normal and winding)
function addCard(S, o) {
  const { base, dir, up = [0, 1, 0], len, wid, rb = 0.5, type, curl = 0.1, vee = 0.18, layer = 1, lift = 0, flip = false, nA = 7, color, fleck = () => 0, weights, nb = 0, nref = null } = o;
  const d = V(...dir).normalize(); const n = V(...up); n.addScaledVector(d, -n.dot(d)).normalize(); const c = V().crossVectors(d, n);
  const NB = [0, rb, 1]; const P = []; const off = lift + layer * 0.0012;
  for (let i = 0; i <= nA; i++) { const a = i / nA; const row = []; for (let j = 0; j < 3; j++) { const b = NB[j];
    row.push(V(...base).addScaledVector(d, a * len).addScaledVector(c, (b - rb) * wid).addScaledVector(n, off - curl * len * a * a - vee * wid * Math.abs(b - rb))); } P.push(row); }
  const ids = [];
  for (let i = 0; i <= nA; i++) { const a = i / nA; for (let j = 0; j < 3; j++) { const i0 = Math.max(0, i - 1), i1 = Math.min(nA, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(2, j + 1);
      const along = V().subVectors(P[i1][j], P[i0][j]); const across = V().subVectors(P[i][j1], P[i][j0]); const N = V().crossVectors(across, along).normalize(); if (layer < 0) N.negate(); if (nb > 0) { const r = nref ? V(...nref) : n.clone(); if (layer < 0) r.negate(); N.lerp(r, nb).normalize(); }
      const b = NB[j]; const bm = flip ? 1 - b : b; const uv = [(type + 0.004 + 0.992 * bm) / 4, 0.127 + 0.87 * a];
      const w = typeof weights === 'function' ? weights(P[i][j], a, b) : weights;
      ids.push(S.vert(P[i][j], N, uv, color(a, b, _c).clone(), fleck(a, b), w)); } }
  for (let i = 0; i < nA; i++) for (let j = 0; j < 2; j++) { const v00 = ids[i * 3 + j], v01 = ids[i * 3 + j + 1], v10 = ids[(i + 1) * 3 + j], v11 = ids[(i + 1) * 3 + j + 1];
    if (layer > 0) S.idx.push(v00, v01, v10, v01, v11, v10); else S.idx.push(v00, v10, v01, v01, v10, v11); }
}
// append an indexed geometry (positions, normals) to the accumulator with per-vertex colour, fleck and weights; uv points at the plain strip
function addGeo(S, geo, colorFn, fleckFn, weightFn) {
  const Pa = geo.attributes.position, Na = geo.attributes.normal, base = S.n; const p = V(), n = V();
  for (let i = 0; i < Pa.count; i++) { p.fromBufferAttribute(Pa, i); n.fromBufferAttribute(Na, i); S.vert(p, n, [0.5, 0.06], colorFn(p, n, _c).clone(), fleckFn ? fleckFn(p, n) : 0, weightFn(p, n)); }
  const ix = geo.index; for (let i = 0; i < ix.count; i++) S.idx.push(base + ix.getX(i));
}
const armW = (x, bi) => { x = Math.abs(x); const wsh = 1 - smoothstep(0.18, 0.46, x), wwr = smoothstep(0.62, 0.98, x), wel = Math.max(0, 1 - wsh - wwr); const o = [];
  if (wsh > 1e-3) o.push([bi.sh, wsh]); if (wel > 1e-3) o.push([bi.el, wel]); if (wwr > 1e-3) o.push([bi.wr, wwr]); return o; };
const bodyW = (z) => { const f = clamp((-0.24 - z) / 0.10), g = clamp((-0.36 - z) / 0.10); const o = []; if (f < 1) o.push([0, 1 - f]); if (f > 0 && g < 1) o.push([1, f * (1 - g)]); if (g > 0) o.push([2, f * g]); return o; };
const DARK = 0x2d2724;

export function buildAlbatross({ lod = 'near' } = {}) {
  const far = lod === 'far';
  const g = new THREE.Group(); g.name = 'albatross';
  // ------------------------------------------------ skeleton (rest pose = the gliding shape; every bone's rest rotation is identity)
  const bones = [], B = {};
  const addBone = (name, parent, wp) => { const b = new THREE.Bone(); b.name = name; const pw = parent ? parent.userData.wp : [0, 0, 0]; b.position.set(wp[0] - pw[0], wp[1] - pw[1], wp[2] - pw[2]); b.userData.wp = wp; if (parent) parent.add(b);
    B[name] = bones.length; bones.push(b); return b; };
  const bBody = addBone('body', null, [0, 0, 0]), bNeck = addBone('neck', bBody, [0, 0.06, -0.26]), bHead = addBone('head', bNeck, [0, 0.09, -0.42]);
  const bTail = addBone('tail', bBody, [0, 0.045, 0.40]), bTailL = addBone('tailL', bTail, [0, 0.045, 0.40]), bTailR = addBone('tailR', bTail, [0, 0.045, 0.40]);
  const sides = [1, -1]; const WB = { 1: {}, '-1': {} };
  for (const sx of sides) { const w = WB[sx]; const nm = sx > 0 ? 'R' : 'L';
    w.shB = addBone(nm + '.sh', bBody, [sx * 0.07, 0.085, -0.16]); w.elB = addBone(nm + '.el', w.shB, [sx * 0.50, 0.118, -0.18]); w.wrB = addBone(nm + '.wr', w.elB, [sx * 0.98, 0.126, -0.28]);
    w.sh = B[nm + '.sh']; w.el = B[nm + '.el']; w.wr = B[nm + '.wr']; w.p = [];
    for (const f of FL) if (f.kind === 'pri') { const x = f.x; addBone(nm + '.p' + f.pb, w.wrB, [sx * x, leY(x) - 0.002, leZ(x) + bOff(x)]); w.p.push(B[nm + '.p' + f.pb]); } }
  const pIdx = (sx, i) => B[(sx > 0 ? 'R' : 'L') + '.p' + i];
  const S = new Acc(); const atlas = getAtlas();

  // ------------------------------------------------ wings
  if (!far) for (const sx of sides) { const bi = { sh: WB[sx].sh, el: WB[sx].el, wr: WB[sx].wr }; const flip = sx < 0; const X = (v) => [v[0] * sx, v[1], v[2]];
    const noiseCol = (hex, amt, id) => { const c0 = C(hex); const k = 1 + amt * (hash2(id, 77) - 0.5) * 2; return (a, b, out) => out.copy(c0).multiplyScalar(k); };
    // the lofted arm under the coverts: a thick airfoil from the shoulder to the hand
    { const xs = [0.05, 0.14, 0.26, 0.40, 0.54, 0.68, 0.82, 0.96, 1.08, 1.20, 1.32, 1.44, 1.54, 1.60], N = 10, M = 2 * N; const pos = [], idx = [];
      for (const x of xs) { const c = chordOf(x), le = leZ(x); for (let r = 0; r < M; r++) { const up = r <= N; const k = up ? r : M - r; const t = (1 - Math.cos(Math.PI * k / N)) / 2; pos.push(x * sx, armY(x, t, up), le + c * t); } }
      for (let s = 0; s < xs.length - 1; s++) for (let r = 0; r < M; r++) { const a = s * M + r, b = s * M + (r + 1) % M, c2 = (s + 1) * M + r, d2 = (s + 1) * M + (r + 1) % M; idx.push(a, c2, b, b, c2, d2); }
      const ag = new THREE.BufferGeometry(); ag.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ag.setIndex(idx); ag.computeVertexNormals();
      { const Pp = ag.attributes.position, Nn = ag.attributes.normal; let sc = 0; const cen = V(); for (let r = 0; r < M; r++) cen.add(V(Pp.getX(M * 3 + r), Pp.getY(M * 3 + r), Pp.getZ(M * 3 + r))); cen.multiplyScalar(1 / M);
        for (let r = 0; r < M; r++) { const i = M * 3 + r; sc += V(Pp.getX(i), Pp.getY(i), Pp.getZ(i)).sub(cen).dot(V(Nn.getX(i), Nn.getY(i), Nn.getZ(i))); }
        if (sc < 0) { const a2 = ag.index.array; for (let i = 0; i < a2.length; i += 3) { const t2 = a2[i + 1]; a2[i + 1] = a2[i + 2]; a2[i + 2] = t2; } ag.computeVertexNormals(); } }
      addGeo(S, ag, (p, n, out) => (n.y > -0.45 ? out.set(0x4b4137) : out.set(WHITE)), (p, n) => (n.y > -0.45 ? 0.9 * Math.pow(clamp(1 - (Math.abs(p.x) - 0.1) / 0.7), 1.2) : 0), (p) => (Math.abs(p.x) >= 1.0 ? [[bi.wr, 1]] : armW(p.x, bi))); }
    // flight feathers: upper + lower layer
    for (const f of FL) { const th = f.th * DEG; const dir = X([Math.cos(th), f.dy, Math.sin(th)]); const x = f.x; const t0 = 0.86; const lift = 0.0007 * (f.i % 4);
      const wf = f.kind === 'pri' ? [[pIdx(sx, f.pb), 1]] : armW(x, bi); const id = f.i * 3 + (f.kind === 'pri' ? 100 : f.kind === 'sec' ? 50 : 0) + (sx < 0 ? 1000 : 0);
      const upCol = f.kind === 'tert' ? 0x43372d : f.kind === 'sec' ? 0x30292a : 0x211d1c; const cu = noiseCol(upCol, 0.12, id);
      const base = (up) => X([x, armY(x, t0, up), leZ(x) + chordOf(x) * t0]);
      const darkStart = f.kind === 'pri' ? lerp(0.78, 0.30, f.i / 9) : f.kind === 'sec' ? 0.80 : 1.2; const vaneDark = f.kind === 'pri' && f.i >= 4 ? 0.8 : 0;
      const common = { dir, len: f.len, wid: f.wid, rb: 0.36, type: 0, curl: 0.10 + 0.05 * (f.i / 9) * (f.kind === 'pri' ? 1 : 0), vee: 0.2, flip, weights: wf, lift, nb: 0.3, nref: [0, 1, 0] };
      addCard(S, Object.assign({}, common, { base: base(true), layer: 1, color: cu, fleck: f.kind === 'tert' ? () => 0.55 : f.kind === 'sec' ? (a) => 0.45 * Math.pow(clamp(1 - (x - 0.34) / 0.45), 1.2) * ramp(a, 0.2, 0.5) : () => 0 }));
      const white = C(WHITE), dk = C(DARK);
      addCard(S, Object.assign({}, common, { base: base(false), layer: -1, color: (a, b, out) => { const t = Math.max(smoothstep(darkStart, darkStart + 0.14, a), vaneDark * (1 - smoothstep(0, 0.35, flip ? 1 - b : b))); return out.copy(white).lerp(dk, t * 0.96).multiplyScalar(0.97 + 0.04 * hash2(id, 5)); } })); }
    // coverts: greater (one per flight feather), median, lesser, marginal; upper and lower layers
    const rows = [{ name: 'greater', tt: 1.0, len: 0.115, wid: 0.062, step: null, lift: 0.0035, top: 0x544a40 }, { name: 'median', tt: 0.62, len: 0.095, wid: 0.058, step: 0.022, lift: 0.0065, top: 0x4d433a },
      { name: 'lesser', tt: 0.30, len: 0.085, wid: 0.054, step: 0.024, lift: 0.0095, top: 0x463d35 }, { name: 'marginal', tt: 0.04, len: 0.07, wid: 0.046, step: 0.026, lift: 0.0125, top: 0x3a322d }];
    rows.forEach((row, ri) => { const xsr = row.step ? Array.from({ length: Math.floor((1.26 - 0.10) / row.step) + 1 }, (_, k) => 0.10 + k * row.step + (ri % 2) * 0.012) : FL.map((f) => f.x);
      xsr.forEach((x, k) => { const th = dirAtX(x) * DEG; const tl = row.tt * bOff(x) / chordOf(x); const bz = leZ(x) + row.tt * bOff(x);
        const dirT = X([Math.cos(th), armSlope(x, tl, true) * 0.5 - 0.02, Math.sin(th)]), dirB = X([Math.cos(th), armSlope(x, tl, false) * 0.5 - 0.02, Math.sin(th)]);
        const lift = row.lift + 0.0007 * (k % 3); const hand = x >= 1.0; const len = row.len * 1.12 * (hand ? 0.85 : 1) * (1 + 0.08 * (hash2(k, ri + 9) - 0.5));
        const wf = armW(x, bi); const id = k * 7 + ri * 500 + (sx < 0 ? 1000 : 0); const fl = Math.pow(clamp(1 - (x - 0.10) / (ri === 3 ? 0.5 : 0.75)), 1.3) * (ri === 3 ? 0.5 : 0.9);
        const cu = noiseCol(row.top, 0.10, id); const common = { dir: dirT, len, wid: row.wid, rb: 0.5, type: 1, curl: 0.05, vee: 0.2, flip, weights: wf, lift, nA: 5, nb: 0.6, nref: [0, 1, 0] };
        addCard(S, Object.assign({}, common, { base: X([x, armY(x, tl, true), bz]), layer: 1, color: cu, fleck: () => fl }));
        const white = C(WHITE), dk = C(DARK); const ledge = ri === 3 ? 0.95 : ri === 2 ? 0.5 : 0; const dkAmt = ledge * smoothstep(0.45, 0.95, x);
        addCard(S, Object.assign({}, common, { dir: dirB, base: X([x, armY(x, tl, false), bz]), layer: -1, color: (a, b, out) => out.copy(white).lerp(dk, dkAmt).multiplyScalar(0.97 + 0.04 * hash2(id, 6)) })); }); });
  }

  // ------------------------------------------------ far LOD wings: one smooth lofted sheet per wing out to the trailing edge of the feathers, with the pattern in vertex colours
  if (far) {
    const tips = FL.map((f) => { const th = f.th * DEG; return { x: f.x + f.len * Math.cos(th), z: leZ(f.x) + chordOf(f.x) * 0.86 + f.len * Math.sin(th) }; }).sort((a, b) => a.x - b.x);
    const teZ = (x) => { if (x <= tips[0].x) return tips[0].z; for (let i = 0; i < tips.length - 1; i++) if (x <= tips[i + 1].x) return lerp(tips[i].z, tips[i + 1].z, (x - tips[i].x) / (tips[i + 1].x - tips[i].x)); return lerp(tips[tips.length - 1].z, leZ(1.6), clamp((x - tips[tips.length - 1].x) / 0.05)); };
    const darkStartAt = (x) => (x < 1.0 ? 0.80 : lerp(0.78, 0.30, clamp((x - 1.0) / 0.28)));
    for (const sx of sides) { const bi = { sh: WB[sx].sh, el: WB[sx].el, wr: WB[sx].wr };
      const xs = [0.05, 0.14, 0.26, 0.40, 0.54, 0.68, 0.82, 0.96, 1.06, 1.16, 1.26, 1.36, 1.46, 1.54, 1.59], N = 7, M = 2 * N; const pos = [], idx = [];
      for (const x of xs) { const le = leZ(x), c = Math.max(0.03, teZ(x) - le); for (let r = 0; r < M; r++) { const up = r <= N; const k = up ? r : M - r; const t = k / N; const tt = (1 - Math.cos(Math.PI * t)) / 2;
        pos.push(x * sx, leY(x) - 0.05 * c * tt * tt + (up ? 1 : -0.85) * pl(HMAX, x) * foil(Math.min(1, tt * 0.6)) * (1 - tt), le + c * tt); } }
      for (let a = 0; a < xs.length - 1; a++) for (let r = 0; r < M; r++) { const i0 = a * M + r, i1 = a * M + (r + 1) % M, i2 = (a + 1) * M + r, i3 = (a + 1) * M + (r + 1) % M; idx.push(i0, i2, i1, i1, i2, i3); }
      const ag = new THREE.BufferGeometry(); ag.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ag.setIndex(idx); ag.computeVertexNormals();
      { const Pp = ag.attributes.position, Nn = ag.attributes.normal; let sc = 0; const cen = V(); for (let r = 0; r < M; r++) cen.add(V(Pp.getX(M * 3 + r), Pp.getY(M * 3 + r), Pp.getZ(M * 3 + r))); cen.multiplyScalar(1 / M);
        for (let r = 0; r < M; r++) { const i = M * 3 + r; sc += V(Pp.getX(i), Pp.getY(i), Pp.getZ(i)).sub(cen).dot(V(Nn.getX(i), Nn.getY(i), Nn.getZ(i))); }
        if (sc < 0) { const a2 = ag.index.array; for (let i = 0; i < a2.length; i += 3) { const t2 = a2[i + 1]; a2[i + 1] = a2[i + 2]; a2[i + 2] = t2; } ag.computeVertexNormals(); } }
      const white = C(WHITE), dk = C(DARK), brown = C(0x2a2422), grey = C(0x6a5e52), pale = C(0xcfc6b8);
      addGeo(S, ag, (p, n, out) => { const x = Math.abs(p.x), le = leZ(x), c = Math.max(0.03, teZ(x) - le), t = clamp((p.z - le) / c);
        if (n.y > -0.05) { out.copy(brown).lerp(grey, 0.6 * (1 - smoothstep(0.1, 0.55, t)) * smoothstep(1.2, 0.5, x)); out.lerp(pale, 0.7 * Math.pow(clamp(1 - (x - 0.10) / 0.7), 1.3) * (1 - smoothstep(0.3, 0.8, t)) * (0.6 + 0.4 * noise3(x * 30, t * 12, 1))); return out; }
        out.copy(white); const dt = Math.max(smoothstep(darkStartAt(x), darkStartAt(x) + 0.14, t), x > 0.8 ? 0.9 * (1 - smoothstep(0.0, 0.14, t)) * smoothstep(0.8, 1.15, x) : 0, x > 1.3 ? 0.6 * smoothstep(1.3, 1.5, x) : 0); return out.lerp(dk, 0.95 * dt); },
        null, (p) => (Math.abs(p.x) >= 1.0 ? [[bi.wr, 1]] : armW(p.x, bi))); }
  }

  // ------------------------------------------------ tail: 12 feathers fanned from the rump, upper and lower layer (far: one wedge)
  const wcT = C(WHITE), tpT = C(0x756a62);
  if (far) { const w = [[B.tail, 1]]; const common = { base: [0, 0.043, 0.40], dir: [0, -0.04, 1], len: 0.23, wid: 0.2, rb: 0.5, type: 2, curl: 0.06, vee: 0.1, weights: w, nA: 4 };
    addCard(S, Object.assign({}, common, { layer: 1, color: (a, b, out) => out.copy(wcT).lerp(tpT, 0.5 * smoothstep(0.82, 1, a)) })); addCard(S, Object.assign({}, common, { layer: -1, color: (a, b, out) => out.copy(wcT).lerp(tpT, 0.3 * smoothstep(0.85, 1, a)) })); }
  else for (let k = 0; k < 12; k++) { const u = (k - 5.5) / 5.5; const psi = u * 0.30; const dir = [Math.sin(psi), -0.04, Math.cos(psi)]; const len = 0.235 - 0.035 * Math.abs(u);
    const w = k < 5.5 ? [[B.tail, 1 - Math.abs(u)], [B.tailL, Math.abs(u)]] : [[B.tail, 1 - Math.abs(u)], [B.tailR, Math.abs(u)]]; const lift = 0.0008 * (k % 3);
    const common = { base: [u * 0.03, 0.043, 0.40], dir, len, wid: 0.055, rb: 0.5, type: 2, curl: 0.06, vee: 0.15, weights: w, lift, flip: u < 0 };
    addCard(S, Object.assign({}, common, { layer: 1, color: (a, b, out) => out.copy(wcT).lerp(tpT, 0.55 * smoothstep(0.82, 1, a)) }));
    addCard(S, Object.assign({}, common, { layer: -1, color: (a, b, out) => out.copy(wcT).lerp(tpT, 0.35 * smoothstep(0.85, 1, a)) })); }

  // ------------------------------------------------ the body, neck and head as one blended field (brow over the eye, a socket for it, a sloping forehead)
  const EYE = [0.0445, 0.100, -0.468];
  const bodySDF = (p) => { const torso = smin(sdEllipsoid(p, [0, 0.0, 0.03], [0.115, 0.12, 0.33]), sdEllipsoid(p, [0, -0.01, -0.17], [0.105, 0.11, 0.2]), 0.08);
    const rear = smin(torso, sdEllipsoid(p, [0, 0.005, 0.33], [0.062, 0.056, 0.2]), 0.1);
    const neck = smin(rear, sdCapsule(p, [0, 0.04, -0.26], [0, 0.085, -0.42], 0.074, 0.05), 0.085);
    const head = smin(sdEllipsoid(p, [0, 0.092, -0.452], [0.046, 0.048, 0.07]), sdEllipsoid(p, [0, 0.082, -0.508], [0.029, 0.029, 0.04]), 0.035);
    let d = smin(neck, head, 0.04); const q = { x: Math.abs(p.x), y: p.y, z: p.z };
    d = smin(d, sdCapsule(q, [0.033, 0.1135, -0.436], [0.037, 0.1135, -0.500], 0.0062, 0.0048), 0.014);
    return smax(d, -(Math.hypot(q.x - EYE[0], q.y - EYE[1], q.z - EYE[2]) - 0.0112), 0.003); };
  const bodyColor = (p, n, out) => { const nz = noise3(p.x * 14, p.y * 14, p.z * 9); out.set(WHITE); const back = smoothstep(0.15, 0.9, n.y) * (p.z > -0.32 ? 1 : 0.3);
    out.lerp(C(0xa49a8e), back * (0.18 + 0.30 * nz) * smoothstep(-0.3, 0.3, p.z + 0.1)); if (p.z < -0.34) out.lerp(C(0xf2e6c8), 0.5 * smoothstep(-0.34, -0.44, p.z));
    const de = Math.min(Math.hypot(Math.abs(p.x) - EYE[0], p.y - EYE[1], (p.z - EYE[2]) * 0.65), 9); out.lerp(C(0x4f4037), 0.9 * Math.exp(-(de * de) / (0.021 * 0.021)));
    if (far && p.z < -0.43 && p.y > 0.09 && Math.abs(p.x) > 0.03 && Math.abs(p.z + 0.468) < 0.02) out.lerp(C(0x1a1410), 0.8); return out; };
  const bodyFleck = (p, n) => (n.y > 0.3 && p.z > -0.3 ? -0.35 : 0);
  if (far) addGeo(S, surfaceNets(bodySDF, [-0.14, -0.14, -0.62], [0.14, 0.18, 0.56], 0.0105), bodyColor, null, (p) => bodyW(p.z));
  else { addGeo(S, surfaceNets(bodySDF, [-0.14, -0.14, -0.30], [0.14, 0.18, 0.56], 0.0075), bodyColor, bodyFleck, (p) => bodyW(p.z));
    addGeo(S, surfaceNets(bodySDF, [-0.08, -0.04, -0.62], [0.08, 0.17, -0.27], 0.0032), bodyColor, bodyFleck, (p) => bodyW(p.z)); }
  // body contour feathers: a jittered scatter over the field (varied size, lift, direction, tone), tips aft, normals half-blended to the skin for a soft read
  if (!far) { const ez = V(0, 0, 1);
    for (let k = 0; k < 1900; k++) { const h1 = hash2(k, 3), h2 = hash2(k, 9), h3 = hash2(k, 21), h4 = hash2(k, 33), h5 = hash2(k, 57);
      const z = lerp(-0.44, 0.47, h1), ph = h2 * TAU; const R = z < -0.40 ? 0.07 : 0.14; const p0 = V(Math.sin(ph) * R, Math.cos(ph) * R * 0.9 + 0.01, z);
      const sf = onSurface(bodySDF, p0, 0); const p = sf.p, n = sf.n; if (Math.abs(p.z - z) > 0.06) continue;
      if (Math.abs(p.x) > 0.05 && p.y > 0.03 && p.z > -0.28 && p.z < 0.30) continue; if (p.z > 0.45) continue;
      const d = ez.clone().addScaledVector(n, -ez.dot(n)); if (d.length() < 0.25) continue; d.normalize(); d.applyAxisAngle(n, (h3 - 0.5) * 0.5);
      const small = (p.z < -0.38 ? 0.6 : p.z < -0.30 ? 0.85 : 1) * (0.8 + 0.5 * h5); const wc = C(WHITE).multiplyScalar(0.9 + 0.1 * h4), gr = C(0xaaa196); const backAmt = smoothstep(0.2, 0.9, n.y) * 0.4;
      addCard(S, { base: [p.x, p.y, p.z], dir: [d.x, d.y, d.z], up: [n.x, n.y, n.z], len: 0.072 * small, wid: 0.054 * small, rb: 0.5, type: 3, curl: 0.10, vee: 0.15, layer: 1, lift: 0.0008 + 0.0045 * h4, nA: 3,
        color: (a, b, out) => out.copy(wc).lerp(gr, backAmt * (0.3 + 0.7 * a) * (0.5 + h2)), fleck: () => (backAmt > 0.1 ? -0.4 : 0), weights: bodyW(p.z), nb: 0.6 }); } }

  // ------------------------------------------------ the bill: pale pink horn with plate lines, hooked yellowish nail, tube nostrils lying along the culmen (head bone)
  const sq = (x, y, e) => Math.pow(Math.pow(Math.abs(x), e) + Math.pow(Math.abs(y), e), 1 / e);
  const billTop = (t) => lerp(0.081, 0.070, t) - 0.020 * smoothstep(0.80, 1.0, t);
  const billSDF = (p) => { const t = clamp((-0.50 - p.z) / 0.19); const hook = smoothstep(0.80, 1.0, t);
    const hw = lerp(0.0205, 0.0065, Math.pow(t, 1.2)), hh = lerp(0.027, 0.0125, Math.pow(t, 1.5)) * (1 + 0.35 * hook), cy = billTop(t);
    let dU = (sq(p.x / hw, (p.y - cy) / hh, 2.6) - 1) * Math.min(hw, hh); dU = Math.max(dU, -0.69 - p.z, p.z + 0.465);
    const hw2 = lerp(0.0155, 0.0055, t), hh2 = lerp(0.0155, 0.0065, t), cy2 = lerp(0.053, 0.059, t);
    let dL = (sq(p.x / hw2, (p.y - cy2) / hh2, 2.2) - 1) * Math.min(hw2, hh2); dL = Math.max(dL, -0.665 - p.z, p.z + 0.465);
    const nail = sdEllipsoid(p, [0, 0.0545, -0.684], [0.0058, 0.0135, 0.0105]); const q = { x: Math.abs(p.x), y: p.y, z: p.z };
    const tube = sdCapsule(q, [0.0082, 0.1025, -0.535], [0.0078, 0.0935, -0.585], 0.0042, 0.0038);
    return Math.min(smin(smin(dU, nail, 0.006), tube, 0.0015), dL); };
  addGeo(S, surfaceNets(billSDF, [-0.03, 0.03, -0.71], [0.03, 0.115, -0.46], far ? 0.005 : 0.0014), (p, n, out) => { const t = clamp((-0.50 - p.z) / 0.19); out.set(0xe6bbae); out.lerp(C(0xf1d6c4), 0.5 * smoothstep(0.07, 0.1, p.y) * (1 - t));
    out.lerp(C(0xdcc77f), smoothstep(0.82, 0.97, t)); const ln = (y, w) => Math.exp(-Math.pow((p.y - y) / w, 2));
    out.lerp(C(0x8f5d54), 0.8 * ln(lerp(0.0655, 0.0645, t), 0.0028) * smoothstep(0.02, 0.2, t)); const hh = lerp(0.027, 0.0125, Math.pow(t, 1.5)); const cy = billTop(t);
    out.lerp(C(0xa87468), 0.55 * ln(cy - 0.35 * hh, 0.0012) * smoothstep(0.0, 0.1, t) * (1 - smoothstep(0.7, 0.9, t)));      // the latericorn plate line
    out.lerp(C(0xa87468), 0.45 * ln(cy + 0.25 * hh * 0.0 - 0.75 * hh, 0.0011) * smoothstep(0.05, 0.3, t) * (1 - smoothstep(0.7, 0.9, t)));  // the ramicorn line
    if (Math.abs(p.x) < 0.0125 && p.z < -0.52 && p.z > -0.6 && p.y > 0.088) { out.lerp(C(0xe2d09c), 0.7); out.lerp(C(0x4a3832), 0.9 * smoothstep(-0.572, -0.59, p.z)); } return out; }, null, () => [[2, 1]]);

  // ------------------------------------------------ feet: tarsus, three toes and webs, pink-grey, trailing past the tail (one symmetric field)
  const footSDF = (q) => { const p = { x: Math.abs(q.x), y: q.y, z: q.z }; let d = sdCapsule(p, [0.045, -0.015, 0.36], [0.06, -0.045, 0.60], 0.0085, 0.0065);
    for (const tip of [[0.045, -0.052, 0.74], [0.085, -0.052, 0.745], [0.115, -0.045, 0.715]]) d = smin(d, sdCapsule(p, [0.06, -0.045, 0.60], tip, 0.0065, 0.0035), 0.004);
    return smin(d, sdEllipsoid(p, [0.078, -0.05, 0.685], [0.04, 0.0022, 0.05]), 0.002); };
  const footGeo = surfaceNets(footSDF, [-0.14, -0.07, 0.34], [0.14, -0.01, 0.77], far ? 0.006 : 0.0022);
  addGeo(S, footGeo, (p, n, out) => out.set(0xc9a9a3).lerp(C(0x9d8884), smoothstep(0.6, 0.74, p.z) * 0.4), null, () => [[0, 1]]);

  // ------------------------------------------------ the skinned mesh and its material
  const tex = atlas;
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: tex, vertexColors: true, roughness: 0.72, metalness: 0, sheen: 0.12, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xffffff), side: THREE.DoubleSide, alphaTest: 0.5 });
  const uTrans = { value: 0.8 };
  mat.onBeforeCompile = (sh) => { sh.uniforms.uTrans = uTrans;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float fleck;\nvarying float vFleck;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFleck = fleck;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFleck;\nuniform float uTrans;')
      .replace('#include <map_fragment>', 'vec4 fe = texture2D( map, vMapUv ); float gPat = fe.g; diffuseColor.rgb *= fe.r; diffuseColor.a *= fe.a;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n float fk = abs( vFleck ) * gPat; diffuseColor.rgb = mix( diffuseColor.rgb, vFleck > 0.0 ? vec3( 0.80, 0.76, 0.70 ) : vec3( 0.20, 0.17, 0.15 ), clamp( fk, 0.0, 1.0 ) );')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
  for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) { vec3 Lt = directionalLights[ i ].direction; float back = saturate( dot( - normal, Lt ) ); float fwd = pow( saturate( dot( - Lt, geometryViewDir ) ), 2.0 );
    reflectedLight.directDiffuse += directionalLights[ i ].color * diffuseColor.rgb * ( back * ( 0.35 + 0.65 * fwd ) * uTrans * RECIPROCAL_PI ); }
#endif`); };
  mat.customProgramCacheKey = () => 'albatross-v1';
  const geo = S.geometry(); const mesh = new THREE.SkinnedMesh(geo, mat); mesh.name = 'albatross-body'; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false;
  mesh.add(bBody); g.add(mesh); g.updateMatrixWorld(true); const skel = new THREE.Skeleton(bones); mesh.bind(skel, new THREE.Matrix4());
  // eyes (second draw call): dark glossy spheres on the head bone
  const eg = [1, -1].map((sx) => new THREE.SphereGeometry(0.0085, 16, 12).translate(sx * EYE[0] - 0, EYE[1] - 0.09, EYE[2] + 0.42));
  const eyes = far ? null : new THREE.Mesh(mergeGeometries(eg), new THREE.MeshStandardMaterial({ color: 0x0b0806, roughness: 0.12, metalness: 0 })); if (eyes) { eyes.name = 'albatross-eyes'; eyes.frustumCulled = false; bHead.add(eyes); }
  let tris = 0; tris = geo.index.count / 3 + (eyes ? eyes.geometry.index.count / 3 : 0);
  g.userData.stats = { tris, verts: geo.attributes.position.count, bones: bones.length, drawCalls: far ? 1 : 2, lod }; g.userData.dims = { span: 3.2, length: 1.2 }; g.userData.trans = uTrans;

  // ------------------------------------------------ animation: every bone set every call (pure function of t and the inputs)
  const E = new THREE.Euler(), qa = new THREE.Quaternion();
  const setR = (b, rx, ry, rz) => { E.set(rx, ry, rz, 'XYZ'); b.quaternion.setFromEuler(E); };
  g.userData.update = (t, { flap = 0, bank = 0, glide = 1 } = {}) => {
    const f = clamp(flap), gl = clamp(glide, 0, 1), th = TAU * t / 0.9; const s1 = Math.sin(th), c1 = Math.cos(th);
    setR(bBody, 0.05 * f * Math.sin(2 * th + 0.4), 0, 0.02 * Math.sin(0.5 * t));
    setR(bNeck, 0.04 * f * Math.sin(th + 0.5) - 0.03, 0.10 * Math.sin(0.27 * t + 0.6), -0.2 * bank); setR(bHead, 0.03 * Math.sin(0.5 * t) + 0.04 * f * Math.sin(th + 0.8), 0.18 * Math.sin(0.31 * t + 1.0) + 0.05 * bank, 0.45 * bank);
    const spread = 0.04 + 0.10 * Math.abs(bank) + 0.05 * (1 - gl) + 0.05 * f * Math.max(0, s1);
    setR(bTail, 0.07 * Math.sin(0.9 * t + 0.3) + 0.12 * f * s1 - 0.12 * (1 - gl), 0.22 * bank, 0.12 * bank); setR(bTailL, 0, spread, 0); setR(bTailR, 0, -spread, 0);
    for (const sx of sides) { const W = WB[sx]; const m = sx; // mirror: rx kept, ry and rz flip for the left wing
      const gust = 0.025 * Math.sin(0.7 * t + (sx > 0 ? 0 : 1.9)); const sweep = -0.28 * (1 - gl);
      setR(bones[W.sh], 0, m * (sweep * 0.5 - 0.04 * f * c1), m * (0.60 * f * s1 + gust));
      setR(bones[W.el], 0, m * (sweep * 0.7), m * (0.38 * f * Math.sin(th - 0.45) + 0.5 * gust));
      setR(bones[W.wr], 0.35 * f * Math.cos(th - 0.6) + 0.12 * bank * sx + 0.02 * Math.sin(1.1 * t), m * (sweep * 0.8), m * (0.55 * f * Math.sin(th - 0.9) - 0.03 + 0.8 * gust));
      W.p.forEach((bi2, i) => { const u = (i - 4.5) / 4.5; const sp = (0.04 + 0.04 * (1 - gl) + 0.10 * f * (0.5 + 0.5 * Math.sin(th - 1.2))) * u; const bend = (0.10 + 0.12 * i / 9) * (0.4 + 0.6 * f) * Math.sin(th - 1.5 - 0.05 * i) + 0.02 * Math.sin(1.7 * t + i);
        setR(bones[bi2], 0.05 * f * Math.sin(th - 1.2) * u, m * sp, m * bend); }); }
  };
  g.userData.update(0, { flap: 0, bank: 0, glide: 1 }); g.updateMatrixWorld(true);
  return g;
}
