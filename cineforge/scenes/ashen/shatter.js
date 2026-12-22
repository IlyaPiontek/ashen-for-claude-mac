// ASHEN by Claude.ai (v3) — the shatter: the black hole's tide rips the finished logo apart (v3 r1: Fable B1 and major 6).
//   1. CRACKS (T_CRACK0 -> T_X): thin branching lines (the shortest-path tree from the N end's two origins over the shard boundaries)
//      that glow only at the advancing front and are dark behind it; from T_SWAP the shards stand in for the clean logo (rigid, the same
//      surface) and the N end's gaps open along the cracks before the hit.
//   2. BURST (T_X): ~133 face pieces that EXACTLY tile the logo (seeded Voronoi cells, denser round the crack origins, intersected with
//      the logo's own outlines), ten of them merged into recognisable chunks (HEROES: the delta, A legs, E bars, S halves, ring arcs,
//      the engraved plinth); the smaller ones also split through the slab's 10 m depth (~350 solids); the rip runs N end -> emblem.
//   3. LOOK: the clean logo's own material (monolith.js onBeforeCompile, called from ours) on the same face coordinates; fracture faces
//      bright granular steel (grains with their own facets), white-hot only along the edges where they tore, cooling in ~0.8 story s.
//   4. THE SHOT: shatterCam(t) is the shatter shot's lens (b92-104), designed with the stream: a slow-motion dolly into the breaking
//      logo, through it between the H and the E, in the stream b94-98 (the chunks overtake it on their beats), then a pull-up arcing
//      with the disk's rotation. The flights are cubic Hermite keys laid out in that lens, then a fall into the rim (a quarter turn,
//      stretched 1x -> 8x, hot comet trails); clusters die on the rim b100-101.75, the emblem last on T_EMBLEM; ripples round the disk.
//   5. THE DATE: shatterDate(dateMesh) splits the 8 x 1 date card into ~40 textured Voronoi pieces (the fallback for steeldate.js).
// One BatchedMesh for all logo shards (1 draw call), the crack overlay, the ripple ring, one sprite pool for the trails.
import * as THREE from 'three';
import { TTFLoader } from 'three/addons/loaders/TTFLoader.js';
import { Font } from 'three/addons/loaders/FontLoader.js';
import { FACE_Z, LETTERS, PLINTH_POLY, PLINTH, EMBLEM, triPts, ENGRAVE, LOGO_BOX, BH, CAP } from './layout.js';
import { BT } from './beats.js';
import { logoAt, DISK_N } from './choreo.js';
import { rng, clamp, lerp, smoothstep as ss } from '../../engine/math.js';
import { Sprites } from '../../engine/fx.js';

export const T_CRACK0 = BT(90), T_X = BT(92), T_DATE_X = BT(109);
const T_LAST = BT(103);          /* the last shard crosses the horizon */
const T_FIRST = BT(100.2);       /* the first one */
const DATE_LAST = BT(111.5);
const ZF = FACE_Z, ZB = -FACE_Z;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- the story clock (slow motion on the burst)
const SLOW = 0.25, S1 = 0.5, S2 = 0.75;   /* v3 r0 (Fable B3): slow motion for the first 0.75 s only, then real speed */
/** story seconds since T_X for film time t (negative before T_X): 0.25x until T_X+0.5, smoothstep back to 1x by T_X+0.75 */
export function shardClock(t) {
  const x = t - T_X; if (x <= 0) return x; if (x <= S1) return SLOW * x; const L = S2 - S1;
  if (x < S2) { const u = (x - S1) / L; return SLOW * x + (1 - SLOW) * L * (u * u * u - u * u * u * u / 2); }
  return SLOW * S2 + (1 - SLOW) * L * 0.5 + (x - S2);
}
/** d(story)/d(film) at t: the lead can slow a camera or the motion blur with it */
export function shardRate(t) { const x = t - T_X; if (x <= 0 || x >= S2) return 1; if (x <= S1) return SLOW; const u = (x - S1) / (S2 - S1); return SLOW + (1 - SLOW) * u * u * (3 - 2 * u); }
/** film time at story time tau (inverse of shardClock) */
export function shardClockInv(tau) { if (tau <= 0) return T_X + tau; let a = T_X, b = T_X + S2 + Math.max(0, tau) + 1; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (shardClock(m) < tau) a = m; else b = m; } return (a + b) / 2; }

// ---------------------------------------------------------------- v3 r1 (Fable B1): the shatter shot's lens, designed with the stream
// One camera for b92-104 (cams.js's shatter shot calls shatterCam(t) and only adds rotation shake on the hits), C1 everywhere:
//  b92-93.5  the slow-motion dolly into the breaking logo from cams.js's opening composition (C_S, 24 mm): it fills the frame, and
//            the lens skims over the letters' tops (between the H and the E) as the slow motion ends
//  b93.5-94  through: the lens brakes inside the debris, which streams on past it towards the hole
//  b94-98    in the stream, 24 mm, looking down it with the hole right of centre (~37 % -> 55 % of the frame width); the
//            recognisable chunks overtake the lens on b94-97
//  b98-104   it pulls up and arcs right with the disk's rotation (never stopping) to watch the shards whirl into the rim; it ends
//            ~840 m from the hole, ~30 deg above the disk: a different angle and size from the date shot (551 m, 14 deg, 26 mm)
const hs = (keys, t) => { if (t <= keys[0][0]) return keys[0][1] + keys[0][2] * (t - keys[0][0]); const L = keys[keys.length - 1]; if (t >= L[0]) return L[1] + L[2] * (t - L[0]);
  let i = 0; while (t > keys[i + 1][0]) i++; const [t0, p0, m0] = keys[i], [t1, p1, m1] = keys[i + 1]; const h = t1 - t0, u = (t - t0) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * m1; };
const hv = (keys, t, out) => out.set(hs(keys.map((k) => [k[0], k[1].x, k[2].x]), t), hs(keys.map((k) => [k[0], k[1].y, k[2].y]), t), hs(keys.map((k) => [k[0], k[1].z, k[2].z]), t));
export const CAMX = (() => {
  const X = logoAt(T_X); const PX = X.pos.clone(); const XQ = X.quat.clone(); const vC = PX.clone().sub(logoAt(T_X - 0.01).pos).divideScalar(0.01);
  const qi = XQ.clone().invert(); const C_S = PX.clone().add(V(-10, 7, -58));   /* cams.js C_S: the turn -> shatter punch-in stays */
  const H = BH.pos.clone(), N = DISK_N.clone().normalize(); const a = PX.clone().sub(H); a.addScaledVector(N, -a.dot(N)); const e1 = a.normalize(), e2 = N.clone().cross(e1).normalize();
  // part 1 (b92 -> b94): the carry point O(t) = PX + vC * story(t) plus an offset D(t) in the logo's face axes (film time)
  const DS = C_S.clone().sub(PX).applyQuaternion(qi);
  const K1 = [[BT(92), DS, V(-5.5, -2.0, -48)], [BT(93.5), V(16.3, 1.6, 0), V(-6, -2, -75)], [BT(94), V(15.6, 1.9, -12), V(-1.5, 0.5, 45)]];   /* through the gap between the H and the E */
  const part1 = (t, out) => { hv(K1, t, out).applyQuaternion(XQ); return out.add(PX).addScaledVector(vC, shardClock(t)); };
  const sph = (P) => { const d = P.clone().sub(H); const R = d.length(); return { R, el: Math.asin(clamp(d.dot(N) / R, -1, 1)), az: Math.atan2(d.dot(e2), d.dot(e1)) }; };
  const tJ = BT(94); const pJ = part1(tJ, V()), qJ = part1(tJ + 1e-3, V()), rJ = part1(tJ - 1e-3, V()); const sJ = sph(pJ), sA = sph(qJ), sB = sph(rJ);
  const dJ = { R: (sA.R - sB.R) / 2e-3, el: (sA.el - sB.el) / 2e-3, az: (sA.az - sB.az) / 2e-3 };
  // part 2-3 (b94 ->): about the hole: distance, azimuth (+ = with the disk's rotation, screen right) and elevation over the disk
  const KR = [[tJ, sJ.R, dJ.R], [BT(98), 790, -110], [BT(100), 742, 5], [BT(102), 795, 55], [BT(103.75), 845, 50], [BT(105), 870, 30]];
  const KA = [[tJ, sJ.az, dJ.az], [BT(98), sJ.az + 0.01, 0.03], [BT(100), 0.12, 0.17], [BT(102), 0.33, 0.19], [BT(103.75), 0.49, 0.15], [BT(105), 0.57, 0.1]];
  const KE = [[tJ, sJ.el, dJ.el], [BT(98), 0.25, 0.05], [BT(100), 0.35, 0.11], [BT(102), 0.47, 0.1], [BT(103.75), 0.55, 0.06], [BT(105), 0.58, 0.03]];
  const part2 = (t, out) => { const R = hs(KR, t), az = hs(KA, t), el = hs(KE, t); const ce = Math.cos(el);
    return out.copy(H).addScaledVector(e1, R * ce * Math.cos(az)).addScaledVector(e2, R * ce * Math.sin(az)).addScaledVector(N, R * Math.sin(el)); };
  // the look: angular offsets from the line to the hole (yaw +: the hole sits right of centre; pitch -: above centre)
  const H0 = H.clone().sub(C_S), L0 = PX.clone().sub(C_S); const yawOf = (d) => Math.atan2(d.x, d.z), pitOf = (d) => Math.asin(d.y / d.length());   /* cams.js at b92: half way from the logo to the hole */
  const yaw0 = 0.5 * (yawOf(L0) - yawOf(H0)), pit0 = 0.5 * (pitOf(L0) - pitOf(H0));
  const KY = [[BT(92), yaw0, 0.06], [BT(94), 0.28, 0.0], [BT(98), 0.26, -0.05], [BT(100.5), 0.06, -0.08], [BT(102.5), 0.0, 0.0]];
  const KP = [[BT(92), pit0, 0.0], [BT(94), -0.035, 0.0], [BT(98), -0.03, -0.02], [BT(100.5), -0.1, -0.005], [BT(103), -0.1, 0.0]];   /* from b98 the hole climbs to the upper part: the near rim, where they die, mid-frame */
  const KL = [[BT(92), 24, 0], [BT(98), 24, 0], [BT(102), 26, 0.4], [BT(104), 26.5, 0]];
  const KRo = [[BT(92), 0, 0], [BT(95), -0.055, 0], [BT(97), 0.035, 0], [BT(99.5), 0, 0]];
  return { PX, XQ, vC, C_S, H, N, e1, e2, tJ, part1, part2, KY, KP, KL, KRo, yaw0, pit0 };
})();
const _cd = V();
/** the shatter shot's camera at film time t (pure): { pos, look, lens, roll } */
export function shatterCam(t) {
  const K = CAMX; const pos = t < K.tJ ? K.part1(t, V()) : K.part2(t, V());
  _cd.copy(K.H).sub(pos); const y = Math.atan2(_cd.x, _cd.z) + hs(K.KY, t), p = Math.asin(clamp(_cd.y / _cd.length(), -1, 1)) + hs(K.KP, t);
  const dir = V(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p));
  return { pos, look: pos.clone().addScaledVector(dir, 800), lens: hs(K.KL, t), roll: hs(K.KRo, t) };
}

// ---------------------------------------------------------------- 2D geometry
const area2 = (P) => { let a = 0; for (let i = 0, n = P.length; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const lexLess = (p, q) => p[0] < q[0] || (p[0] === q[0] && p[1] < q[1]);
// keep the part of convex polygon P with nx*x + ny*y <= c. The crossing point is computed from the lexicographically smaller end, so
// the two triangles (or two cells) that share an edge get bit-identical vertices: the shards tile the logo exactly.
function clipHalf(P, nx, ny, c) {
  const out = []; const n = P.length;
  for (let i = 0; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; const fp = nx * p[0] + ny * p[1] - c, fq = nx * q[0] + ny * q[1] - c;
    if (fp <= 0) out.push(p);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) { const [a, b, fa, fb] = lexLess(p, q) ? [p, q, fp, fq] : [q, p, fq, fp]; const k = fa / (fa - fb); out.push([a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])]); } }
  return out;
}
const QK = (p) => Math.round(p[0] * 1e5) + ',' + Math.round(p[1] * 1e5);
const inTri = (p, T) => { const s = (a, b) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); return s(T[0], T[1]) >= 0 && s(T[1], T[2]) >= 0 && s(T[2], T[0]) >= 0; };

// the logo's shapes (face coordinates), the same outlines the clean logo is extruded from (monolith.js cleanLogoGeometry)
function logoShapes() {
  const circle = (r, n = 192) => Array.from({ length: n }, (_, k) => [EMBLEM.cx + r * Math.cos(2 * Math.PI * k / n), EMBLEM.cy + r * Math.sin(2 * Math.PI * k / n)]);
  const S = [];
  for (const L of LETTERS) S.push({ name: L.ch, outer: L.outer, holes: L.holes });
  S.push({ name: 'ring', outer: circle(EMBLEM.rOut), holes: [circle(EMBLEM.rIn)], circle: true });
  S.push({ name: 'delta', outer: triPts(EMBLEM.triOut), holes: [triPts(EMBLEM.triIn)] });
  S.push({ name: 'plinth', outer: PLINTH_POLY, holes: [], plinth: true });
  const tris = [];
  S.forEach((s, si) => { const V2 = (p) => new THREE.Vector2(p[0], p[1]); const o = s.outer.map(V2); const h = s.holes.map((x) => x.map(V2));
    if (THREE.ShapeUtils.isClockWise(o)) o.reverse(); for (const x of h) if (!THREE.ShapeUtils.isClockWise(x)) x.reverse();
    const all = o.concat(...h); for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(o, h)) { let T = [[all[a].x, all[a].y], [all[b].x, all[b].y], [all[c].x, all[c].y]]; const A = area2(T); if (Math.abs(A) < 1e-9) continue; if (A < 0) T = [T[0], T[2], T[1]];
      tris.push({ T, shape: si, x0: Math.min(T[0][0], T[1][0], T[2][0]), x1: Math.max(T[0][0], T[1][0], T[2][0]), y0: Math.min(T[0][1], T[1][1], T[2][1]), y1: Math.max(T[0][1], T[1][1], T[2][1]) }); } });
  return { S, tris };
}
const inLogo = (p, tris) => { for (const t of tris) if (p[0] >= t.x0 && p[0] <= t.x1 && p[1] >= t.y0 && p[1] <= t.y1 && inTri(p, t.T)) return true; return false; };

// the crack origins (v3 r0, Fable B3): the N end, nearest the hole: its right stem and the plinth's right end below it. The cracks
// run from there to the emblem, and the rip follows them
export const CRACK_ORIGINS = [[LETTERS[4].x1 - 1.0, 2.2], [LETTERS[4].x1 - 2.6, -5.9]];

// Voronoi seeds: polar rings round each origin (radial + concentric cracks, like an impact), then Poisson darts whose spacing grows
// with the distance to the nearest origin and shrinks again towards the logo's ends
function makeSeeds(tris, scale, seed = 7) {
  const r = rng(seed); const P = [];
  const dO = (p) => Math.min(...CRACK_ORIGINS.map((o) => Math.hypot(p[0] - o[0], p[1] - o[1])));
  const spacing = (p) => scale * clamp(0.55 + 0.17 * dO(p), 0.6, 4.6) * (1 - 0.3 * ss(26, 35, Math.abs(p[0])));
  for (const o of CRACK_ORIGINS) for (let k = 0; k < 8; k++) { const rad = 0.55 * Math.pow(1.5, k) * scale; const n = 5 + k; const off = r() * 6.283;
    for (let i = 0; i < n; i++) { const a = off + 6.283 * (i + 0.3 * (r() - 0.5)) / n; const rr = rad * (0.9 + 0.2 * r()); const p = [o[0] + rr * Math.cos(a), o[1] + rr * Math.sin(a)];
      if (inLogo(p, tris) && P.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.7 * spacing(p))) P.push(p); } }
  for (let it = 0; it < 9000; it++) { const p = [lerp(LOGO_BOX.u0, LOGO_BOX.u1, r()), lerp(LOGO_BOX.v0 - 0.5, LOGO_BOX.v1, r())]; if (!inLogo(p, tris)) continue;
    const s = spacing(p); if (P.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > s)) P.push(p); }
  return P;
}

// Voronoi cells as bisector half-planes (cell i keeps n.p <= c; its neighbour j uses exactly -n, -c: the shared line is identical)
function voronoi(seeds, box) {
  const cells = [];
  for (let i = 0; i < seeds.length; i++) { const s = seeds[i]; let P = [[box[0], box[2]], [box[1], box[2]], [box[1], box[3]], [box[0], box[3]]]; const planes = [];
    const order = seeds.map((q, j) => [j, (q[0] - s[0]) ** 2 + (q[1] - s[1]) ** 2]).filter(([j]) => j !== i).sort((a, b) => a[1] - b[1]);
    for (const [j, d2] of order) { let R2 = 0; for (const p of P) R2 = Math.max(R2, (p[0] - s[0]) ** 2 + (p[1] - s[1]) ** 2); if (d2 > 4 * R2) break;
      const q = seeds[j]; const nx = q[0] - s[0], ny = q[1] - s[1]; const mx = (s[0] + q[0]) / 2, my = (s[1] + q[1]) / 2; const c = nx * mx + ny * my;
      const n0 = P.length; const Q = clipHalf(P, nx, ny, c); if (Q.length !== n0 || Q.some((p, k) => p !== P[k])) planes.push({ j, nx, ny, c }); P = Q; if (P.length < 3) break; }
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of P) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    cells.push({ i, seed: s, poly: P, planes, x0, x1, y0, y1 }); }
  return cells;
}

// cells x logo triangles -> shards: per (cell, shape) the clipped triangle pieces, split into connected components; each shard keeps
// its pieces (front/back caps) and its boundary (walls): fracture edges lie on a bisector (frac = the neighbour cell), the rest is outline
function cutShards(cells, tris, shapes) {
  const shards = [];
  for (const C of cells) {
    const byShape = new Map();
    for (const t of tris) { if (t.x1 < C.x0 || t.x0 > C.x1 || t.y1 < C.y0 || t.y0 > C.y1) continue; let P = t.T;
      for (const h of C.planes) { P = clipHalf(P, h.nx, h.ny, h.c); if (P.length < 3) break; }
      if (P.length < 3 || area2(P) < 1e-7) continue; let l = byShape.get(t.shape); if (!l) byShape.set(t.shape, l = []); l.push(P); }
    for (const [shape, pieces] of byShape) {
      // union-find over shared edges
      const par = pieces.map((_, k) => k); const find = (k) => (par[k] === k ? k : (par[k] = find(par[k]))); const edgeOwner = new Map();
      pieces.forEach((P, k) => { for (let a = 0; a < P.length; a++) { const ka = QK(P[a]), kb = QK(P[(a + 1) % P.length]); if (ka === kb) continue; const key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
        const o = edgeOwner.get(key); if (o === undefined) edgeOwner.set(key, k); else par[find(o)] = find(k); } });
      const comps = new Map(); pieces.forEach((P, k) => { const r = find(k); let l = comps.get(r); if (!l) comps.set(r, l = []); l.push(P); });
      for (const ps of comps.values()) {
        const dir = new Map();   // directed boundary edges: a shared edge appears once each way and cancels
        for (const P of ps) for (let a = 0; a < P.length; a++) { const p = P[a], q = P[(a + 1) % P.length]; const ka = QK(p), kb = QK(q); if (ka === kb) continue;
          const back = kb + '>' + ka; if (dir.has(back)) dir.delete(back); else dir.set(ka + '>' + kb, [p, q]); }
        const boundary = [];
        for (const [p, q] of dir.values()) { let frac = -1;
          for (const h of C.planes) { const L = Math.hypot(h.nx, h.ny); if (Math.abs(h.nx * p[0] + h.ny * p[1] - h.c) < 1e-6 * L && Math.abs(h.nx * q[0] + h.ny * q[1] - h.c) < 1e-6 * L) { frac = h.j; break; } }
          boundary.push({ a: p, b: q, frac }); }
        let A = 0, cx = 0, cy = 0; for (const P of ps) for (let k = 1; k < P.length - 1; k++) { const a = P[0], b = P[k], c = P[k + 1]; const ar = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; A += ar; cx += ar * (a[0] + b[0] + c[0]) / 3; cy += ar * (a[1] + b[1] + c[1]) / 3; }
        cx /= A; cy /= A; let R = 0; for (const P of ps) for (const p of P) R = Math.max(R, Math.hypot(p[0] - cx, p[1] - cy));
        shards.push({ cell: C.i, shape, shapeName: shapes[shape].name, pieces: ps, boundary, area: A, cx, cy, R }); } } }
  return shards;
}

// one shard's mesh, in FACE coordinates (the instance matrix turns it about its centroid): the attributes of monolith.js's clean logo
// (position, normal, uv, aWall, aKind, aCut); kind 0 caps, 1 walls; aCut 1e4 = outline wall (as the clean logo), 2000 = fracture wall
function shardGeometry(sh) {
  const P = [], N = [], UV = [], A = [], K = [], C = [];
  const push = (x, y, z, nx, ny, nz, s, w, k, cut) => { P.push(x, y, z); N.push(nx, ny, nz); UV.push(s, w); A.push(s, w); K.push(k); C.push(cut); };
  // v3 r1: a layer of a shard split through the slab's depth (z0..z1); a cap inside the slab is a fracture face (kind 1, aCut 2000)
  const ZB_ = sh.z0 ?? ZB, ZF_ = sh.z1 ?? ZF; const inF = ZF_ < ZF - 1e-6, inB = ZB_ > ZB + 1e-6; const fu = (p) => [0.8 * p[0] + 0.6 * p[1] + 13.7, 0.8 * p[1] - 0.6 * p[0]];
  for (const Q of sh.pieces) for (let k = 1; k < Q.length - 1; k++) { const a = Q[0], b = Q[k], c = Q[k + 1];
    for (const p of [a, b, c]) push(p[0], p[1], ZF_, 0, 0, 1, ...(inF ? fu(p) : p), inF ? 1 : 0, inF ? 2000 : 1e4);
    for (const p of [a, c, b]) push(p[0], p[1], ZB_, 0, 0, -1, ...(inB ? fu(p) : p), inB ? 1 : 0, inB ? 2000 : 1e4); }
  const ring = sh.shapeName === 'ring';
  for (const { a, b, frac } of sh.boundary) { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 1e-7) continue; const n = [dy / L, -dx / L];
    let na = n, nb = n;
    if (ring && frac < 0) { const rad = (p, s) => { const ux = p[0] - EMBLEM.cx, uy = p[1] - EMBLEM.cy, m = Math.hypot(ux, uy); return [s * ux / m, s * uy / m]; };
      const mr = Math.hypot((a[0] + b[0]) / 2 - EMBLEM.cx, (a[1] + b[1]) / 2 - EMBLEM.cy); const s = mr > (EMBLEM.rIn + EMBLEM.rOut) / 2 ? 1 : -1; na = rad(a, s); nb = rad(b, s); }
    const s0 = (a[0] * dx + a[1] * dy) / L, s1 = s0 + L; const cut = frac >= 0 ? 2000 : 1e4;
    const T = [[a, ZB_, na, s0], [b, ZB_, nb, s1], [b, ZF_, nb, s1], [a, ZB_, na, s0], [b, ZF_, nb, s1], [a, ZF_, na, s0]];
    for (const [p, z, nn, s] of T) push(p[0], p[1], z, nn[0], nn[1], 0, s, z, 1, cut); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('aWall', new THREE.Float32BufferAttribute(A, 2)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(K, 1)); g.setAttribute('aCut', new THREE.Float32BufferAttribute(C, 1));
  return g;
}

// ---------------------------------------------------------------- the cracks: arrival times over the shard boundary network
// Dijkstra from the two origins over every boundary vertex: fracture edges cost their length (x a seeded 0.75-1.35 jitter, so
// the fronts race unevenly), outline edges 1.8x, short jumps (< 0.35 m) join shapes that touch (letters on the plinth, delta on ring)
function crackTimes(shards) {
  const id = new Map(); const pts = []; const vid = (p) => { const k = QK(p); let i = id.get(k); if (i === undefined) { i = pts.length; id.set(k, i); pts.push(p); } return i; };
  const adj = []; const link = (a, b, w) => { (adj[a] = adj[a] || []).push([b, w]); (adj[b] = adj[b] || []).push([a, w]); };
  const segs = new Map();   // unique fracture segments, with the shards on both sides (sh: [i, j])
  shards.forEach((sh, si) => { for (const e of sh.boundary) { const a = vid(e.a), b = vid(e.b); const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]); if (L < 1e-7) continue;
    const key = a < b ? a + '|' + b : b + '|' + a;
    if (e.frac >= 0) { const s0 = segs.get(key); if (!s0) { const h = rng(5000 + a * 7 + b * 13)(); segs.set(key, { a: Math.min(a, b), b: Math.max(a, b), L, sh: [si] }); link(a, b, L * (0.75 + 0.6 * h)); } else if (!s0.sh.includes(si)) s0.sh.push(si); }
    else link(a, b, L * 1.8); } });
  const cell = 0.35, grid = new Map(); const gk = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
  pts.forEach((p, i) => { const k = gk(p[0], p[1]); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(i); });
  pts.forEach((p, i) => { const gx = Math.floor(p[0] / cell), gy = Math.floor(p[1] / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of grid.get((gx + dx) + ',' + (gy + dy)) || []) { if (j <= i) continue; const d = Math.hypot(pts[j][0] - p[0], pts[j][1] - p[1]); if (d < cell) link(i, j, d * 2 + 0.05); } });
  const D = new Float64Array(pts.length).fill(Infinity);
  const onFrac = new Uint8Array(pts.length); for (const s of segs.values()) { onFrac[s.a] = 1; onFrac[s.b] = 1; }
  const heap = []; const hpush = (d, i) => { heap.push([d, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const hpop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (const o of CRACK_ORIGINS) { let best = -1, bd = 1e9; pts.forEach((p, i) => { if (!onFrac[i]) return; const d = Math.hypot(p[0] - o[0], p[1] - o[1]); if (d < bd) { bd = d; best = i; } }); if (best >= 0) { D[best] = 0; hpush(0, best); } }
  const pred = new Int32Array(pts.length).fill(-1);
  while (heap.length) { const [d, i] = hpop(); if (d > D[i]) continue; for (const [j, w] of adj[i] || []) if (d + w < D[j]) { D[j] = d + w; pred[j] = i; hpush(d + w, j); } }
  let Dmax = 0; for (const d of D) if (Number.isFinite(d)) Dmax = Math.max(Dmax, d);
  const t0 = T_CRACK0 + 0.03, t1 = T_X - 0.07;
  const arrive = (i) => (Number.isFinite(D[i]) ? t0 + (t1 - t0) * Math.pow(D[i] / Dmax, 0.8) : t1);
  // v3 r1 (Fable major 6): the shortest-path tree from the origins; a segment is a crack's branch if it is a tree edge feeding enough of
  // the network beyond it (sub: the vertices its child reaches): branching lines, not the whole honeycomb
  const sub = new Float64Array(pts.length).fill(1); const ordV = [...pts.keys()].filter((i) => Number.isFinite(D[i])).sort((a, b) => D[b] - D[a]);
  for (const v of ordV) if (pred[v] >= 0) sub[pred[v]] += sub[v];
  for (const s of segs.values()) { s.sub = pred[s.b] === s.a ? sub[s.b] : pred[s.a] === s.b ? sub[s.a] : 0; }
  return { pts, segs: [...segs.values()], arrive, Dmax, idOf: (p) => id.get(QK(p)) };
}

// the crack overlay: one quad per fracture segment on the face (z = ZF + 0.03, the logo's frame), widened and lit in the shader.
// relOf(seg) = film time the rip tears that segment open (the first of its two shards to leave): the line goes out then, the hot
// fracture walls take over
function crackOverlay(C, relOf = () => 1e9, subMin = 4) {
  // v3 r1 (Fable major 6): only the tree's branches (sub >= subMin), thin; dark once the front has passed, glowing only at the front
  const segs = C.segs.filter((s) => s.sub >= subMin);
  const n = segs.length; const P = new Float32Array(n * 4 * 3), D = new Float32Array(n * 4 * 4), T = new Float32Array(n * 4 * 4), R = new Float32Array(n * 4), W = new Float32Array(n * 4); const I = [];
  segs.forEach((s, k) => { const a = C.pts[s.a], b = C.pts[s.b]; const ta = C.arrive(s.a), tb = C.arrive(s.b); const dx = (b[0] - a[0]) / s.L, dy = (b[1] - a[1]) / s.L; const seed = rng(800 + k)(); const rel = relOf(s);
    const w = 0.7 + 0.7 * Math.min(1, Math.log2(s.sub) / 7);   /* the trunks a little wider than the twigs */
    for (let c = 0; c < 4; c++) { const along = c >> 1, side = c & 1 ? 1 : -1; const p = along ? b : a; const v = k * 4 + c;
      P.set([p[0], p[1], ZF + 0.03], v * 3); D.set([dx, dy, side, along], v * 4); T.set([ta, tb, s.L, seed], v * 4); R[v] = rel; W[v] = w; }
    const v0 = k * 4; I.push(v0, v0 + 2, v0 + 1, v0 + 1, v0 + 2, v0 + 3); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aDir', new THREE.BufferAttribute(D, 4)); g.setAttribute('aT', new THREE.BufferAttribute(T, 4)); g.setAttribute('aRel', new THREE.BufferAttribute(R, 1)); g.setAttribute('aW', new THREE.BufferAttribute(W, 1)); g.setIndex(I);
  g.computeBoundingSphere();
  const m = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uGain: { value: 1 }, uMinW: { value: 0.6 * 24 / (1080 * 35) } }, transparent: true, depthWrite: false, depthTest: true, toneMapped: false, side: THREE.DoubleSide,
    blending: THREE.NormalBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    vertexShader: /* glsl */`
      uniform float uTime; uniform float uMinW; attribute vec4 aDir; attribute vec4 aT; attribute float aRel; attribute float aW; varying vec3 vQ; varying vec4 vT;
      void main(){
        float tf = min(aT.x, aT.y); float age = uTime - tf; float dv = max(-(modelViewMatrix * vec4(position, 1.0)).z, 0.1);
        float w = (age < 0.0 || uTime >= aRel) ? 0.0 : max(aW * (0.018 + 0.016 * smoothstep(0.0, 0.6, age)), dv * uMinW);   /* thin (~4-7 cm); never under ~0.6 px; gone once torn */
        vec2 d = aDir.xy; vec2 n = vec2(-d.y, d.x); float e = (aDir.w * 2.0 - 1.0) * w;
        vec3 p = position; p.xy += d * e + n * aDir.z * w;
        vQ = vec3(aDir.w * aT.z + e, aDir.z, aT.z); vT = aT;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform float uGain; varying vec3 vQ; varying vec4 vT;
      void main(){
        float s = clamp(vQ.x / max(vQ.z, 1e-4), 0.0, 1.0); float ta = mix(vT.x, vT.y, s); float age = uTime - ta; if (age < 0.0) discard;
        float tip = exp(-age / 0.07);                                     /* only the advancing front glows */
        float core = exp(-vQ.y * vQ.y * 4.0);
        float fl = 0.8 + 0.2 * sin(uTime * 53.0 + vT.w * 40.0 + vQ.x * 3.1);
        vec3 hot = mix(vec3(1.0, 0.4, 0.07), vec3(1.0, 0.9, 0.72), tip) * (9.0 * tip * fl * uGain);
        float a = core * max(0.85 * smoothstep(0.0, 0.05, age), min(1.0, 2.0 * tip));   /* behind the front: a dark line in the steel */
        gl_FragColor = vec4(hot, a);
      }` });
  const mesh = new THREE.Mesh(g, m); mesh.name = 'shatterCracks'; mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.castShadow = mesh.receiveShadow = false; mesh.userData.noBatch = true; mesh.userData.segments = n; return mesh;
}

// the engraving on the plinth shards' fronts: "by Claude.ai" from DejaVu Sans Bold, placed exactly as monolith.js's tagline()
async function engraveMask() {
  if (typeof document === 'undefined') return { tex: null, rect: new THREE.Vector4(0, 0, 1, 1) };   /* Node (the probes): no canvas, no font fetch */
  const json = await new Promise((ok, no) => new TTFLoader().load('../../assets/fonts/DejaVuSans-Bold.ttf', ok, undefined, no));
  const font = new Font(json); const shapes = font.generateShapes(ENGRAVE.text, ENGRAVE.height * 0.72);
  const polys = shapes.map((s) => { const { shape, holes } = s.extractPoints(8); return [shape, ...holes]; });
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of polys) for (const q of p[0]) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
  const dx = ENGRAVE.cx - (x0 + x1) / 2, dy = ENGRAVE.cy - (y0 + y1) / 2;
  const u0 = PLINTH.x0, u1 = PLINTH.x1, v0 = PLINTH.y0, v1 = PLINTH.y1, pxm = 90;
  const c = document.createElement('canvas'); c.width = Math.ceil((u1 - u0) * pxm); c.height = Math.ceil((v1 - v0) * pxm); const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.beginPath();
  for (const rings of polys) for (const ring of rings) { ring.forEach((q, i) => { const X = (q.x + dx - u0) * pxm, Y = (v1 - (q.y + dy)) * pxm; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.closePath(); }
  g.fill('evenodd');
  const tex = new THREE.CanvasTexture(c); tex.flipY = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 8;
  return { tex, rect: new THREE.Vector4(u0, v0, 1 / (u1 - u0), 1 / (v1 - v0)) };
}

// ---------------------------------------------------------------- the shards' material: the clean logo's own shader, plus ours
// cleanMat.onBeforeCompile (monolith.js blockMaterial, ASHEN_CLEAN) does the polished front, the raw back, the wall steel; we then
//  - drop its "uncut seam folds to the mid-plane" line (our walls are real from the start),
//  - read the per-shard data from the batch colour (r: story seconds since T_X, g: tidal heat),
//  - paint fracture walls (aCut 2000) raw bright crystalline steel, white-orange hot cooling over ~1.2 story s, the engraving, the heat.
const FOLD = 'if (aKind > 0.5 && aKind < 1.5 && uTime < aCut) transformed.z = 0.0;';
const SHARD_SURF = /* glsl */`
  { float fracW = step(1500.0, vCutT) * step(vCutT, 3000.0) * step(0.5, vKind) * step(vKind, 1.5);
    float tauS = vShard.r; float hot = clamp(1.0 - tauS / 0.8, 0.0, 1.0); hot *= hot;   /* white-hot at the tear, cooled by 0.8 story s */
    if (fracW > 0.5) {
      /* v3 r1 (Fable major 6): bright granular steel, not a flat card: crystalline grains each with its own facet (they sparkle in the
         disk's key), fine pits; the heat only along the two edges where the crack opened, white to orange, never a red card */
      vec2 gq = vWallUV; float g1 = cfN(vec3(gq * 2.6, 2.0)), g2 = cfN(vec3(gq * 9.0, 5.0)), g3 = cfN(vec3(gq * 31.0, 8.0));
      sCol = vec3(0.88, 0.88, 0.9) * (0.8 + 0.2 * g1 + 0.14 * (g2 - 0.5)); sRough = 0.2 + 0.22 * g2 + 0.1 * g3; sAniso = vec2(0.0); sMetal = 1.0;
      sTilt = (vec2(cfN(vec3(gq * 7.0, 1.0)), cfN(vec3(gq * 7.0, 4.0))) - 0.5) * 1.2; sHeight = 0.004 * (g2 - 0.5) + 0.0015 * (g3 - 0.5);
      float ez = min(${ZF.toFixed(3)} - P.z, P.z - (${ZB.toFixed(3)})); float edge = exp(-ez / 0.3) * (0.7 + 0.3 * g3);
      vec3 hc = mix(vec3(1.0, 0.52, 0.16), vec3(1.0, 0.93, 0.8), smoothstep(0.3, 0.85, hot));
      sEmit += hc * (6.0 * hot * edge + 0.25 * hot * hot); }
    if (vKind < 0.5) { float aw = smoothstep(0.05, 0.6, tauS); sRough = mix(sRough, max(sRough, 0.3), aw); sCol *= 1.0 - 0.2 * aw; }   /* flying, the polished faces glint without washing the frame */
    if (vKind < 0.5 && P.z > ${(ZF - 0.05).toFixed(3)}) { vec2 euv = (P.xy - uEngrRect.xy) * uEngrRect.zw;
      if (euv.x > 0.0 && euv.x < 1.0 && euv.y > 0.0 && euv.y < 1.0) { float m = texture2D(uEngr, euv).r; sCol = mix(sCol, vec3(0.03), m); sRough = mix(sRough, 0.9, m); sAniso *= 1.0 - m; } }
    float h = vShard.g; sEmit += mix(vec3(1.0, 0.45, 0.12), vec3(1.0, 0.86, 0.66), h) * (1.2 * h + 6.0 * h * h * h);
  }
`;
function shardMaterial(cleanMat, engr) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.3, envMapIntensity: cleanMat ? cleanMat.envMapIntensity : 1, anisotropy: cleanMat ? cleanMat.anisotropy : 0 });
  if (cleanMat) { m.defines = Object.assign({}, cleanMat.defines); if (cleanMat.envMap) m.envMap = cleanMat.envMap; }
  const U = { uEngr: { value: engr.tex }, uEngrRect: { value: engr.rect } };
  m.onBeforeCompile = (sh, r) => {
    if (cleanMat && cleanMat.onBeforeCompile) { const keep = cleanMat.userData.compiled; cleanMat.onBeforeCompile(sh, r); cleanMat.userData.compiled = keep; sh.uniforms.uLogoHeat = { value: 0 }; }
    Object.assign(sh.uniforms, U);
    const need = [[sh.vertexShader, ['#include <common>', '#include <begin_vertex>']], [sh.fragmentShader, ['#include <common>']]];
    if (cleanMat) need.push([sh.vertexShader, [FOLD]], [sh.fragmentShader, ['diffuseColor.rgb=sCol;']]);
    for (const [src, toks] of need) for (const k of toks) if (!src.includes(k)) console.error('shatter shader: token missing', k);   /* FAILURE_MODES 220 */
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vShard;').replace(FOLD, '/* shatter: walls are real */')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_BATCHING_COLOR\n  vShard = getBatchingColor( getIndirectIndex( gl_DrawID ) );\n#else\n  vShard = vec3(0.0);\n#endif');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vShard; uniform sampler2D uEngr; uniform vec4 uEngrRect; /* shatterCheck */');
    if (cleanMat) sh.fragmentShader = sh.fragmentShader.replace('diffuseColor.rgb=sCol;', SHARD_SURF + '\n  diffuseColor.rgb=sCol;');
    m.userData.compiled = sh; m.userData.shatterCheck = sh.fragmentShader.includes('tauS') || !cleanMat;
  };
  m.customProgramCacheKey = () => 'ashen-shatter-' + (cleanMat ? 'clean' : 'plain');
  return m;
}

// ---------------------------------------------------------------- the fall: burst, swoop, spiral (closed form in story time)
// p: { c0 (world centroid at 0), v0 (world velocity), ta (pull starts), te (spiral entry), tc (horizon), th0, Th (turns, rad), he, R0 (rs) }
function holeFrame(bh, from) {
  const N = bh.diskN.clone().normalize(); const a = from.clone().sub(bh.pos); a.addScaledVector(N, -a.dot(N));
  const e1 = a.lengthSq() > 1e-6 ? a.normalize() : new THREE.Vector3(1, 0, 0).addScaledVector(N, -N.x).normalize(); const e2 = N.clone().cross(e1).normalize(); return { N, e1, e2 };
}
function spiralAt(p, F, bh, tau, out) {
  const k = clamp((tau - p.te) / (p.tc - p.te)); const R = bh.rs * (p.R0 - (p.R0 - 1.0) * Math.pow(k, 1.15)); const th = p.th0 + p.Th * (0.14 * k + 0.86 * k * k);   /* slow at the entry (a small Hermite end tangent: no sideways swing), whirling at the horizon */ const h = p.he * bh.rs * (1 - k) * (1 - k);
  return out.copy(bh.pos).addScaledVector(F.e1, R * Math.cos(th)).addScaledVector(F.e2, R * Math.sin(th)).addScaledVector(F.N, h);
}
const _h0 = V(), _h1 = V(), _m1 = V();
function fallAt(p, F, bh, tau, out) {
  if (tau <= p.ta) return out.copy(p.c0).addScaledVector(p.v0, tau);
  if (tau >= p.te) return spiralAt(p, F, bh, Math.min(tau, p.tc), out);
  const h = p.te - p.ta, u = (tau - p.ta) / h, u2 = u * u, u3 = u2 * u;
  _h0.copy(p.c0).addScaledVector(p.v0, p.ta); spiralAt(p, F, bh, p.te, _h1);
  if (!p.m1) { p.m1 = spiralAt(p, F, bh, p.te + 1e-3, V()).sub(_h1).multiplyScalar(1e3); }
  return out.copy(_h0).multiplyScalar(2 * u3 - 3 * u2 + 1).addScaledVector(p.v0, (u3 - 2 * u2 + u) * h).addScaledVector(_h1, -2 * u3 + 3 * u2).addScaledVector(p.m1, (u3 - u2) * h);
}
const bhOf = (bh) => ({ pos: (bh && bh.pos) ? bh.pos.clone() : BH.pos.clone(), rs: (bh && bh.rs) || BH.rs, diskN: (bh && bh.diskN) ? bh.diskN.clone() : DISK_N.clone() });
const bhKey = (b) => [b.pos.x, b.pos.y, b.pos.z, b.rs, b.diskN.x, b.diskN.y, b.diskN.z].map((x) => x.toFixed(4)).join(',');
const xfKey = (x) => (x ? [x.pos.x, x.pos.y, x.pos.z, x.quat.x, x.quat.y, x.quat.z, x.quat.w, x.scale.x, x.scale.y, x.scale.z].map((v) => v.toFixed(4)).join(',') : '');

// a pool of additive comet trails and horizon flashes; px sizes from the camera (cam: { pos, lens, height? })
function trailPool(max) { const s = new Sprites(max, { falloff: 1.4, tailFade: 0.85 }); s.userData.noBatch = true; s.renderOrder = 12; s.frustumCulled = false; return s; }
const pxPerM = (cam, d) => ((cam.height || 1080) * (cam.lens || 35) / 24) / Math.max(d, 1e-3);
const _sp = V(), _st = V(), _sv = V();
// draw the shard as a trail when it is small on screen; returns the px size
function trailFor(S, cam, posAt, tau, size, heat, gain = 1) {
  posAt(tau, _sp); const d = _sp.distanceTo(cam.pos); const ppm = pxPerM(cam, d); const px = size * ppm;
  const amt = Math.max(ss(3.2, 1.2, px), 0.55 * heat); if (amt < 0.01) return px;
  const half = Math.max(0.42 * size, 1.0 / ppm);   /* >= ~1.5 px visible across */
  const col = [1.0, lerp(0.55, 0.82, heat), lerp(0.24, 0.55, heat)]; const I = (1.4 + 2.2 * heat) * amt * gain;
  let prev = _sp.clone(); const segs = 4;
  for (let k = 1; k <= segs; k++) { posAt(tau - 0.045 * k, _st); const a = I * (1 - (k - 1) / segs);
    S.push(prev.x, prev.y, prev.z, _st.x, _st.y, _st.z, half * (1 - 0.15 * k), col[0] * a, col[1] * a, col[2] * a, 1); prev.copy(_st); }
  return px;
}
function flashFor(S, cam, f, tFilm) {
  const age = tFilm - f.t; if (age < -0.02 || age > 0.45) return; const d = f.pos.distanceTo(cam.pos); const ppm = pxPerM(cam, d);
  const I = 6 * Math.exp(-Math.max(age, 0) / 0.07) * (age < 0 ? 0 : 1) + 0.8 * Math.exp(-Math.max(age, 0) / 0.25); const half = Math.max(f.size * 2.2, 3.5 / ppm) * (1 + 2.5 * age);
  S.push(f.pos.x, f.pos.y, f.pos.z, f.pos.x, f.pos.y, f.pos.z, half, I, 0.8 * I, 0.6 * I, 1);
}

// ---------------------------------------------------------------- v3 r1 (Fable B1): the chunks
// Ten recognisable pieces of the logo: the Voronoi pieces whose centroid lies in a region (on the same shape) merge into one chunk, so
// it keeps the glyph's own outline where that was the glyph's edge and a jagged fracture where it broke from the rest. Each overtakes
// the lens from behind on its beat (b94-97), entering at the frame's edge `side` (an NDC direction) at ~36 % of the frame height.
const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const sector = (r0, r1, a0, a1, n = 16) => { const P = []; for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; P.push([EMBLEM.cx + r1 * Math.cos(a), EMBLEM.cy + r1 * Math.sin(a)]); }
  for (let k = n; k >= 0; k--) { const a = a0 + (a1 - a0) * k / n; P.push([EMBLEM.cx + r0 * Math.cos(a), EMBLEM.cy + r0 * Math.sin(a)]); } return P; };
export const HEROES = (() => { const L = (ch) => LETTERS.find((l) => l.ch === ch).x0; const y0 = CAP.y0, A = L('A'), S = L('S'), E = L('E');
  return [
    { name: 'S-top', shape: 'S', poly: box(S - 1, y0 + 5.6, S + 9.5, y0 + 12), beat: 94, side: [-1, 0.3] },
    { name: 'E-upper', shape: 'E', poly: box(E - 1, y0 + 3.4, E + 9, y0 + 12), beat: 94.15, side: [1, 0.4] },
    { name: 'A-left', shape: 'A', poly: [[A - 1, y0 - 1], [A + 4.0, y0 - 1], [A + 4.75, y0 + 4.4], [A + 4.75, y0 + 8.6], [A - 1, y0 + 8.6]], beat: 95, side: [-1, -0.2] },
    { name: 'plinth', shape: 'plinth', poly: box(5.2, PLINTH.y0 - 1, 15.2, PLINTH.y1 + 1), beat: 95.1, side: [-0.3, -1] },
    { name: 'E-lower', shape: 'E', poly: box(E - 1, y0 - 1, E + 9, y0 + 3.4), beat: 95.2, side: [0.6, -1] },
    { name: 'A-right', shape: 'A', poly: [[A + 4.85, y0 - 1], [A + 10.6, y0 - 1], [A + 10.6, y0 + 8.6], [A + 4.85, y0 + 8.6]], beat: 96, side: [-1, 0.45] },
    { name: 'S-bottom', shape: 'S', poly: box(S - 1, y0 - 1, S + 9.5, y0 + 5.6), beat: 96.1, side: [-0.5, -1] },
    { name: 'ring-top', shape: 'ring', poly: sector(EMBLEM.rIn - 1, EMBLEM.rOut + 1, 0.3, 2.5), beat: 96.2, side: [-0.55, 1] },
    { name: 'delta', shape: 'delta', poly: box(EMBLEM.cx - 9, EMBLEM.cy - 9, EMBLEM.cx + 9, EMBLEM.cy + 9), beat: 97, side: [-1, 0.05] },
    { name: 'ring-bottom', shape: 'ring', poly: sector(EMBLEM.rIn - 1, EMBLEM.rOut + 1, 3.7, 5.7), beat: 97.1, side: [-0.45, -1] },
  ]; })();
const inPoly = (p, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
function mergeHeroes(shards) {
  const out = []; const groups = HEROES.map(() => []);
  for (const s of shards) { const k = HEROES.findIndex((h) => h.shape === s.shapeName && inPoly([s.cx, s.cy], h.poly)); if (k >= 0) groups[k].push(s); else out.push(s); }
  groups.forEach((ms, k) => { if (!ms.length) return;
    // the members that touch the largest one (share an edge) make one solid chunk; any island stays a shard of its own
    const par = ms.map((_, i) => i); const find = (i) => (par[i] === i ? i : (par[i] = find(par[i]))); const own = new Map();
    ms.forEach((s, i) => { for (const e of s.boundary) { const ka = QK(e.a), kb = QK(e.b); const key = ka < kb ? ka + '|' + kb : kb + '|' + ka; const o = own.get(key); if (o === undefined) own.set(key, i); else if (o !== i) par[find(o)] = find(i); } });
    const comp = new Map(); ms.forEach((s, i) => { const r = find(i); comp.set(r, (comp.get(r) || 0) + s.area); });
    let best = -1, bA = -1; for (const [r, a] of comp) if (a > bA) { bA = a; best = r; }
    const mem = ms.filter((_, i) => find(i) === best); ms.forEach((s, i) => { if (find(i) !== best) out.push(s); });
    const dir = new Map(); for (const s of mem) for (const e of s.boundary) { const ka = QK(e.a), kb = QK(e.b); const back = kb + '>' + ka; if (dir.has(back)) dir.delete(back); else dir.set(ka + '>' + kb, e); }
    let A = 0, cx = 0, cy = 0; for (const s of mem) { A += s.area; cx += s.area * s.cx; cy += s.area * s.cy; } cx /= A; cy /= A;
    const pieces = mem.flatMap((s) => s.pieces); let R = 0; for (const P of pieces) for (const p of P) R = Math.max(R, Math.hypot(p[0] - cx, p[1] - cy));
    out.push({ cell: mem[0].cell, shape: mem[0].shape, shapeName: mem[0].shapeName, pieces, boundary: [...dir.values()], area: A, cx, cy, R, hero: HEROES[k], members: mem.length }); });
  return out;
}

// v3 r1: the slab is 10 m deep: the smaller shards break through its depth as well (2-3 layers at jagged depths), so the debris is
// chunks, not 10 m sticks; the chunks (HEROES) and the big cells stay whole. Each layer is a solid of its own with its own flight; the
// front layer keeps the polished face (and the cracks are drawn on the 2D tiling)
function layerShards(shards) { const out = [];
  shards.forEach((s, i) => { const n = s.hero ? 1 : s.R < 1.6 ? 3 : s.R < 3.0 ? 2 : 1; const r = rng(6600 + i * 7);
    const cuts = [ZB]; for (let k = 1; k < n; k++) cuts.push(ZB + (ZF - ZB) * (k + 0.5 * (r() - 0.5)) / n); cuts.push(ZF);
    for (let k = n - 1; k >= 0; k--) { const z0 = cuts[k], z1 = cuts[k + 1]; const l = k === n - 1 ? s : Object.assign({}, s);
      l.z0 = z0; l.z1 = z1; l.zc = (z0 + z1) / 2; l.R3 = Math.hypot(s.R, (z1 - z0) / 2); l.layer = n - 1 - k; l.parent = i;
      if (l.layer > 0) { l.tRel = s.tRel + 0.012 * l.layer; l.tauR = shardClock(l.tRel); l.gap = s.gap ? Object.assign({}, s.gap, { dir: s.gap.dir.clone().add(V(0, 0, -0.25 * l.layer)).normalize() }) : null; }
      out.push(l); } });
  return out; }

// ---------------------------------------------------------------- v3 r1: the disk's ripples (Fable B1)
// Each impact on the rim sends a bright wave round the disk both ways, the front with the rotation faster and stronger, plus a splash
// at the impact. A flat ring in the disk plane (local x = e1, y = e2: the azimuths of the deaths), additive; the near half only (the far
// half of the disk is the sky's lensed image) and never over the shadow.
const RIP_N = 64;
function rippleMesh(F) {
  const g = new THREE.RingGeometry(BH.diskIn * 1.5, BH.diskOut * 1.25, 384, 10);
  const imp = Array.from({ length: RIP_N }, () => new THREE.Vector4(0, 1e6, 0, 0));
  const m = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uImp: { value: imp }, uCam: { value: new THREE.Vector3() }, uBH: { value: F.H.clone() }, uN: { value: F.N.clone() }, uRs: { value: BH.rs }, uGain: { value: 1 } },
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */`varying vec3 vW; varying vec2 vL; void main(){ vL = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec4 uImp[${RIP_N}]; uniform vec3 uCam; uniform vec3 uBH; uniform vec3 uN; uniform float uRs; uniform float uGain; varying vec3 vW; varying vec2 vL;
      void main(){
        float r = length(vL); float th = atan(vL.y, vL.x); const float RIM = ${BH.diskOut.toFixed(3)};
        vec3 acc = vec3(0.0);
        for (int k = 0; k < ${RIP_N}; k++) { vec4 I = uImp[k]; float age = uTime - I.y; if (age < 0.0 || age > 1.4) continue;
          float d0 = th - I.x; d0 = mod(d0 + 3.14159265, 6.28318531) - 3.14159265;          /* signed angle from the impact */
          float big = smoothstep(1.0, 2.0, I.z);                                              /* the emblem's: wider, longer, round the whole near half */
          float fw = (2.2 + 1.2 * big) * age + 0.8 * age * age, fb = (1.2 + 0.8 * big) * age;   /* the two fronts (with the rotation: faster) */
          float wA = 0.03 + (0.05 + 0.08 * big) * age; float a1 = (d0 - fw) / wA, a2 = (d0 + fb) / wA;
          float wave = exp(-a1 * a1) + 0.5 * exp(-a2 * a2);
          float rr = (r - RIM * 0.96) / (0.22 + (0.45 + 0.35 * big) * age); float rad = exp(-rr * rr);
          float sp = exp(-d0 * d0 / (0.002 + 0.01 * big) - (r - RIM) * (r - RIM) / (0.2 + 0.6 * big)) * exp(-age / (0.06 + 0.1 * big));
          acc += I.z * (wave * rad * exp(-age / (0.3 + 0.35 * big)) * 1.3 + 4.0 * sp) * mix(vec3(1.0, 0.62, 0.32), vec3(1.0, 0.9, 0.75), exp(-age / 0.2)); }
        vec3 toF = normalize(vW - uCam), toH = normalize(uBH - uCam); float ang = acos(clamp(dot(toF, toH), -1.0, 1.0));
        float sh = asin(clamp(2.6 * uRs / length(uBH - uCam), 0.0, 0.99)); float vis = smoothstep(sh * 1.06, sh * 1.4, ang);
        vec3 cb = uCam - uBH; cb -= uN * dot(cb, uN); float near = smoothstep(-0.25, 0.35, dot(normalize(vW - uBH), normalize(cb)));   /* the near half */
        float edge = smoothstep(RIM * 1.24, RIM * 1.1, r) * smoothstep(${(BH.diskIn * 1.5).toFixed(3)}, ${(BH.diskIn * 1.9).toFixed(3)}, r);   /* no hard edge where the ring's geometry ends */
        gl_FragColor = vec4(acc * vis * near * edge * uGain, 1.0);
      }` });
  const mesh = new THREE.Mesh(g, m); mesh.name = 'shatterRipples'; mesh.frustumCulled = false; mesh.renderOrder = 4; mesh.castShadow = mesh.receiveShadow = false; mesh.userData.noBatch = true;
  mesh.matrixAutoUpdate = false; mesh.matrix.makeBasis(F.e1, F.e2, F.N).scale(V(BH.rs, BH.rs, BH.rs)).setPosition(F.H); mesh.matrixWorldNeedsUpdate = true;
  return { mesh, imp };
}
// ---------------------------------------------------------------- v3 r1 (Fable B1, major 6): the fall, designed in the shatter lens
// Story time tau (shardClock). Each shard rides rigidly with the logo until the rip releases it (right to left in the lens), then follows
// cubic Hermite keys in WORLD space (position + velocity), each laid out relative to the shatter camera at its own time (camS: the lens's
// position, velocity and frames), so the frame is designed, not left to chance:
//  - the release (b92-93): modest kicks (the N end ahead, nearest the hole), the debris parting round the lens's path through the letters
//  - b94-98 the stream: the leaders 10-40 m ahead of the lens, the middle streaming past it, the tail behind; the ten chunks (HEROES)
//    enter at the frame's edge on their beat at ~36 % of the frame height, tumbling, and recede towards the hole
//  - from ~b98 (the hand-off) the fall: in the disk frame (in-plane radius, azimuth, height: cubic Hermites from the hand-off state, so
//    C1) to the disk's outer rim, 0.65-1.85 rad round with the disk's rotation, stretched 1x -> 8x and thinning, hot, a comet trail;
//    clusters die b100-101.75, the emblem (ring + delta) last on T_EMBLEM with the biggest flash; every impact sends a ripple round
export const RIP = 0.24;                                      /* film s: the rip runs from the N end to the emblem in ~7 frames (Fable B3) */
export const T_SWAP = BT(91.1);                               /* the shards stand in for the clean logo (rigid, the same surface): the N end's gaps open before the hit */
export const T_DIE0 = BT(100), T_DIE1 = BT(101.75);           /* the clusters die on the disk's outer rim */
export const T_EMBLEM = BT(102);                              /* the emblem dies last, the biggest flash (a sound cue) */
export const T_HIDE = BT(103.5);                              /* nothing of the logo in frame from b103.5 */
export const HERO_PASSES = HEROES.map((h) => ({ name: h.name, beat: h.beat, t: BT(h.beat) }));   /* the chunks passing the lens (shake or sound cues) */
const UPV = V(0, 1, 0);
const herm = (u, p0, m0, p1, m1, h) => { const u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * m1; };
// a film camera { pos, look, lens, roll } -> its basis and NDC (24 mm gate, 16:9)
function camFrame(c, aspect = 16 / 9) {
  const f = c.look.clone().sub(c.pos).normalize(); const r = f.clone().cross(UPV); if (r.lengthSq() < 1e-8) r.set(1, 0, 0); r.normalize(); const u = r.clone().cross(f);
  if (c.roll) { const q = new THREE.Quaternion().setFromAxisAngle(f, -c.roll); r.applyQuaternion(q); u.applyQuaternion(q); }
  const tv = 12 / (c.lens || 35), th = tv * aspect;
  return { pos: c.pos.clone(), f, r, u, tv, th, ndc: (p) => { const d = p.clone().sub(c.pos); const z = Math.max(d.dot(f), 1e-3); return { x: d.dot(r) / z / th, y: d.dot(u) / z / tv, z }; } };
}
// the shatter camera at story time tau: position, story-time velocity, its lens frame (cf, cr, cu, tan of the half angles) and the stream
// frame (f: towards the hole, r, u)
function camS(tau) {
  const t = shardClockInv(tau); const c = shatterCam(t); const a = shatterCam(shardClockInv(tau - 0.004)).pos, b = shatterCam(shardClockInv(tau + 0.004)).pos;
  const L = camFrame(c); const f = CAMX.H.clone().sub(c.pos).normalize(); const r = f.clone().cross(UPV).normalize(); const u = r.clone().cross(f);
  return { t, C: c.pos, Vc: b.sub(a).divideScalar(0.008), cf: L.f, cr: L.r, cu: L.u, tv: L.tv, th: L.th, ndc: L.ndc, f, r, u };
}
const toRel = (P, cs) => { const d = P.clone().sub(cs.C); return V(d.dot(cs.r), d.dot(cs.u), d.dot(cs.f)); };
const fromRel = (q, cs) => cs.C.clone().addScaledVector(cs.r, q.x).addScaledVector(cs.u, q.y).addScaledVector(cs.f, q.z);
const velRel = (w, cs) => cs.Vc.clone().addScaledVector(cs.r, w.x).addScaledVector(cs.u, w.y).addScaledVector(cs.f, w.z);
// a shard's centroid at story time tau (q: { tr, c0, vC, keys: [{ tau, P, V }], fall, td }): rigid, then the keys, then the fall
function pathAt(q, tau, out) {
  if (tau <= q.tr) return out.copy(q.c0).addScaledVector(q.vC, Math.max(tau, 0));
  const K = q.keys; const n = K.length;
  if (tau < K[n - 1].tau) { let i = 0; while (tau > K[i + 1].tau) i++; const a = K[i], b = K[i + 1]; const h = b.tau - a.tau, u = (tau - a.tau) / h, u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = (u3 - 2 * u2 + u) * h, h01 = -2 * u3 + 3 * u2, h11 = (u3 - u2) * h;
    return out.set(h00 * a.P.x + h10 * a.V.x + h01 * b.P.x + h11 * b.V.x, h00 * a.P.y + h10 * a.V.y + h01 * b.P.y + h11 * b.V.y, h00 * a.P.z + h10 * a.V.z + h01 * b.P.z + h11 * b.V.z); }
  const f = q.fall; const s = Math.min(tau, q.td) - f.t0, u = clamp(s / f.h);
  const R = herm(u, f.R0, f.r0, f.R1, f.r1, f.h), th = herm(u, f.th0, f.w0, f.th1, f.w1, f.h), z = herm(u, f.z0, f.zr0, 0, f.zr1, f.h);
  return out.copy(f.H).addScaledVector(f.e1, R * Math.cos(th)).addScaledVector(f.e2, R * Math.sin(th)).addScaledVector(f.N, z);
}
// the fall from the hand-off key K to the rim (radius F.rim, height 0) at story td, dTh round with the rotation: monotone in radius
function fallSetup(K, td, dTh, F, aR = 1.1, wK = 2.0) {
  const rel = K.P.clone().sub(F.H); const z0 = rel.dot(F.N); const rh = rel.clone().addScaledVector(F.N, -z0); const R0 = rh.length(); rh.divideScalar(R0);
  const tht = F.N.clone().cross(rh); const th0 = Math.atan2(rh.dot(F.e2), rh.dot(F.e1)); const h = Math.max(0.3, td - K.tau); const dR = F.rim - R0;
  const r0 = clamp(K.V.dot(rh), 2.4 * dR / h, 0), w0 = clamp(K.V.dot(tht) / R0, -0.3 * dTh / h, 2.5 * dTh / h), zr0 = z0 > 0 ? Math.max(K.V.dot(F.N), -2.4 * z0 / h) : Math.min(K.V.dot(F.N), -2.4 * z0 / h);
  return { H: F.H, e1: F.e1, e2: F.e2, N: F.N, t0: K.tau, h, R0, R1: F.rim, r0, r1: aR * dR / h, th0, th1: th0 + dTh, w0, w1: wK * dTh / h, z0, zr0, zr1: -0.12 * z0 / h };
}

// ---------------------------------------------------------------- buildShatter
// opts: cleanLogo (monolith.js M.cleanLogo: its material is reused, and it is hidden from T_SWAP to T_X while the shards stand in),
// envMap (optional override), camAt (kept for the interface: the flights use shatterCam, the shot's own lens), carryVel (world m/s the
// logo has at T_X; default: logoAt's), target shard count before the chunks merge [160, 215]
export async function buildShatter({ cleanLogo = null, envMap = null, camAt = null, carryVel = null, target = [160, 215] } = {}) {
  const t0 = performance.now();
  const { S: shapes, tris } = logoShapes();
  let scale = 1, seeds, cells, shards;
  for (let it = 0; it < 4; it++) { seeds = makeSeeds(tris, scale); cells = voronoi(seeds, [LOGO_BOX.u0 - 3, LOGO_BOX.u1 + 3, LOGO_BOX.v0 - 3, LOGO_BOX.v1 + 3]); shards = cutShards(cells, tris, shapes);
    if (shards.length >= target[0] && shards.length <= target[1]) break; scale *= Math.sqrt(shards.length / ((target[0] + target[1]) / 2)); }
  shards = mergeHeroes(shards.filter((s) => s.area > 1e-4));
  const X0 = logoAt(T_X); const vCarry = carryVel ? carryVel.clone() : CAMX.vC.clone();
  const camX = camFrame(shatterCam(T_X + 1e-3));     /* the shatter lens on the dark hit */
  const sx = shards.map((s) => Math.max(-1.05, camX.ndc(V(s.cx, s.cy, 0).applyQuaternion(X0.quat).add(X0.pos)).x));   /* off the frame's left edge = the end of the rip */
  const xMin = Math.min(...sx), xMax = Math.max(...sx);
  shards.forEach((s, i) => { const r = rng(7100 + i * 13); s.rip = (xMax - sx[i]) / Math.max(1e-6, xMax - xMin); s.tRel = T_X + Math.max(0, RIP * s.rip + 0.014 * (r() - 0.5)); s.tauR = shardClock(s.tRel); s.size = Math.sqrt(s.area); });
  const C = crackTimes(shards);
  // the N end's gaps open before the hit (Fable major 6): the shards next to the crack origins part along the cracks from their crack's
  // arrival, up to ~0.4 m at the origin by T_X (face coordinates: outward from the origin, a little out of the face plane, a small tilt)
  shards.forEach((s, i) => { const q = rng(8100 + i * 7); const d = Math.min(...CRACK_ORIGINS.map((o) => Math.hypot(s.cx - o[0], s.cy - o[1]))); s.gap = null;
    const amt = s.hero ? 0 : 0.42 * Math.exp(-d / 4.5); if (amt < 0.03) return;
    let ta = Infinity; for (const e of s.boundary) for (const p of [e.a, e.b]) { const id = C.idOf(p); if (id !== undefined) ta = Math.min(ta, C.arrive(id)); }
    const o = CRACK_ORIGINS.reduce((a, b) => (Math.hypot(s.cx - a[0], s.cy - a[1]) <= Math.hypot(s.cx - b[0], s.cy - b[1]) ? a : b));
    const dir = V(s.cx - o[0], s.cy - o[1], 0); if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0); dir.normalize().multiplyScalar(0.9).add(V(0, 0, (q() - 0.5) * 0.7)).normalize();
    s.gap = { amt, dir, t0: Math.min(T_X - 0.3, (Number.isFinite(ta) ? ta : T_X - 0.6) + 0.12), axis: V(q() - 0.5, q() - 0.5, 0).normalize(), ang: 0.07 * amt / 0.42 }; });
  const gapStart = (s) => (s.gap && s.gap.amt > 0.06 ? s.gap.t0 + 0.12 : Infinity);
  const cracks = crackOverlay(C, (seg) => Math.min(...seg.sh.map((j) => Math.min(shards[j].tRel, gapStart(shards[j])))));
  const nFace = shards.length; shards = layerShards(shards);   /* the solids: the smaller pieces split through the slab's depth */
  const engr = await engraveMask();
  let cleanMat = null; if (cleanLogo) cleanLogo.traverse((o) => { if (!cleanMat && o.isMesh) cleanMat = o.material; });
  const mat = shardMaterial(cleanMat, engr); if (envMap) mat.envMap = envMap;
  const geos = shards.map(shardGeometry); const nV = geos.reduce((a, g) => a + g.attributes.position.count, 0);
  const batch = new THREE.BatchedMesh(shards.length, nV, nV * 2, mat); batch.name = 'shatterShards';
  batch.frustumCulled = false; batch.castShadow = false; batch.receiveShadow = false; batch.userData.noBatch = true;
  const black = new THREE.Color(0, 0, 0);
  shards.forEach((s, i) => { const gid = batch.addGeometry(geos[i]); s.inst = batch.addInstance(gid); batch.setColorAt(s.inst, black); geos[i].dispose(); });
  const TRAIL = [0.03, 0.06, 0.1, 0.14, 0.19, 0.25];     /* story s behind the head: the comet trail's joints */
  const trails = trailPool(shards.length * TRAIL.length + 256);
  const F = { H: CAMX.H.clone(), N: CAMX.N.clone(), e1: CAMX.e1.clone(), e2: CAMX.e2.clone(), rim: BH.rs * BH.diskOut };
  const rip = rippleMesh(F);
  // the crack overlay and the ripples ride in the group too (film.js adds the group only); the group itself is never moved
  const group = new THREE.Group(); group.name = 'shatter'; group.add(cracks, batch, trails, rip.mesh); group.userData.noBatch = true;

  // ---- the design (pure; built once: shatterCam and the logo's pose at T_X are fixed)
  const tau94 = shardClock(BT(94)), tau96 = shardClock(BT(96)), tau98 = shardClock(BT(98));
  const PASS = [16.3, 1.6];   /* face coordinates where the lens goes through, between the H and the E (CAMX part 1, b93.5) */
  const Q = shards.map(() => ({})); const csCache = new Map(); const cam = (tau) => { const k = Math.round(tau * 1e5); let c = csCache.get(k); if (!c) csCache.set(k, c = camS(tau)); return c; };
  { const ord = shards.map((s, i) => i).filter((i) => !shards[i].hero).sort((a, b) => shards[a].rip - shards[b].rip);   /* the rip order: the N end first */
    ord.forEach((i, k) => { const u = k / Math.max(1, ord.length - 1); shards[i].role = u < 0.4 ? 'lead' : u > 0.82 ? 'tail' : 'mid'; }); }
  shards.forEach((s) => { if (s.hero) { s.role = 'hero'; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const P of s.pieces) for (const p of P) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    s.ext = Math.hypot(x1 - x0, y1 - y0, ZF - ZB); } });   /* the chunk's diagonal, its depth included: it sets how far from the lens it passes */
  shards.forEach((s, i) => { const q = Q[i]; const r = rng(9100 + i * 17);
    const gapW = s.gap ? s.gap.dir.clone().multiplyScalar(s.gap.amt).applyQuaternion(X0.quat) : V();
    q.c0 = V(s.cx, s.cy, s.zc).applyQuaternion(X0.quat).add(X0.pos).add(gapW); q.vC = vCarry; q.tr = s.tauR;
    const small = 1 - clamp((s.size - 0.5) / 3.2);
    const out = V(s.cx, s.cy, 0); if (out.lengthSq() < 1e-6) out.set(0, 1, 0); out.normalize();
    const dp = Math.hypot(s.cx - PASS[0], s.cy - PASS[1]); const part = V(s.cx - PASS[0], s.cy - PASS[1], 0).normalize().multiplyScalar(16 * Math.max(0, 1 - dp / 14));   /* the debris parts round the lens's path */
    const kF = out.multiplyScalar(lerp(4, 12, small) * (0.7 + 0.6 * r())).add(part).applyQuaternion(X0.quat); const toH = F.H.clone().sub(q.c0).normalize();
    q.Vr = vCarry.clone().add(kF).addScaledVector(toH, s.role === 'lead' ? 12 + 14 * r() : s.role === 'tail' ? 1 + 3 * r() : 3 + 7 * r());
    s.spin = s.hero ? lerp(1.3, 2.3, r()) : lerp(0.6, 3.5, small) * (0.7 + 0.6 * r()) * (s.role === 'lead' ? 0.55 : 1); s.axis = V(r() - 0.5, r() - 0.5, r() - 0.5).normalize();   /* the leaders hang in frame longest: a slower tumble */
    if (s.hero) s.axis.set(r() - 0.5, r() - 0.5, 0.25 * (r() - 0.5)).normalize();   /* the chunks tumble end over end: face, edge, face */
    q.lat = 1; q.jit = r(); q.jz = r(); q.jv = r(); q.aR = 0.9 + 0.5 * r(); q.wK = 1.6 + 0.8 * r(); });
  function keysOf(s, i) { const q = Q[i]; const r = rng(9500 + i * 31); const lat = q.lat;
    const K0 = { tau: q.tr, P: q.c0.clone().addScaledVector(vCarry, q.tr), V: q.Vr.clone() }; const rel0 = toRel(K0.P, cam(q.tr));
    const nat = (tau) => toRel(K0.P.clone().addScaledVector(K0.V, tau - K0.tau), cam(tau));   /* where the release kick alone takes it */
    const clearLat = (v, m) => { const L = Math.hypot(v.x, v.y); if (L < m) { if (L < 1e-3) v.x = m; else { v.x *= m / L; v.y *= m / L; } } return v; };
    const ext3 = Math.hypot(2 * s.R, s.z1 - s.z0);   /* its diagonal, depth included: its size on screen when it tumbles */
    const tauH = tau98 + 0.12 * (q.jit - 0.5); const keep = Math.max(s.R + 3.5, 1.4 * ext3 * (ext3 > 9 ? 1.35 : 1) * (s.role === 'tail' ? 1.2 : 1)) * lat; const RK = [];   /* [tau, rel, designed relative velocity | null]; keep: passing at <= ~45 % of the frame */
    if (s.hero) {   // enters at the frame's edge on its beat at <= ~40 % of the frame height, heading for the hole's line; before: out of frame
      const hb = s.hero; const tauP = shardClock(BT(hb.beat)); const cs = cam(tauP); const dP = s.ext / 0.35;
      const m = Math.max(Math.abs(hb.side[0]), Math.abs(hb.side[1])); const nx = 0.98 * hb.side[0] / m, ny = 0.98 * hb.side[1] / m;
      const relP = toRel(cs.C.clone().addScaledVector(cs.cf.clone().addScaledVector(cs.cr, nx * cs.th).addScaledVector(cs.cu, ny * cs.tv).normalize(), dP), cs);
      const wP = V(0, 0, 260).sub(relP).normalize().multiplyScalar(46 + 12 * r()); const tauL = tauP - 0.34;
      if (tauL - q.tr > 0.45) { const t94 = Math.max(tau94, q.tr + 0.2); const n = nat(t94); const relL = relP.clone().addScaledVector(wP, -0.34); relL.x *= lat; relL.y *= lat;
        RK.push([t94, V(relL.x * 1.1, relL.y * 1.1, Math.min(n.z, -6) - 4 * r()), null]); RK.push([tauL, relL, null]); }
      RK.push([tauP, relP, wP]);
      if (tauH - tauP > 0.85) RK.push([tauP + 0.5, relP.clone().addScaledVector(wP, 0.52), null]);
      const tH = Math.max(tauH, tauP + 0.55); RK.push([tH, V(relP.x * 0.3, relP.y * 0.3, relP.z + wP.z * (tH - tauP) * 1.15 + 8), null]);
    } else {        // the leaders hold 10-40 m ahead of the lens; the middle and the tail stream past it (never within keep of its line)
      const n94 = nat(tau94); let z94, vz, rel94;
      if (s.role === 'lead') {   // in frame at b94, spread round the hole's side of the frame, 18-80 m ahead: the tide has swung them onto its line
        const cs = cam(tau94); const r2 = rng(9900 + i * 13); const nx = -0.55 + 1.5 * r2(), ny = -0.75 + 1.35 * r2(); z94 = Math.max(18 + 62 * q.jz * q.jz, ext3 / 0.45); vz = 6 + 34 * q.jv;
        const d = cs.cf.clone().addScaledVector(cs.cr, nx * cs.th).addScaledVector(cs.cu, ny * cs.tv); rel94 = toRel(cs.C.clone().addScaledVector(d, z94), cs); rel94.x *= lat; rel94.y *= lat; }   /* d . cf = 1: depth z94 */
      else { if (s.role === 'mid') { z94 = n94.z - 4 + 10 * q.jz; vz = 15 + 40 * q.jv; } else { z94 = Math.min(n94.z, 2) - 3 - 6 * q.jz; vz = 10 + 25 * q.jv; }
        const l94 = 1.35 * lat; rel94 = V(n94.x * l94, n94.y * l94, z94); }
      if (Math.abs(rel94.z) < 35) clearLat(rel94, keep); z94 = rel94.z;
      const c1 = s.role === 'lead' ? 0.95 : 0.85, c2 = s.role === 'lead' ? 0.85 : 0.6;   /* the stream narrows towards the hole, the leaders hardly: no clump on the hole */
      const z96 = z94 + vz * (tau96 - tau94); const rel96 = V(rel94.x * c1, rel94.y * c1, z96); if (Math.abs(z96) < 35) clearLat(rel96, keep);
      const zH = z96 + (vz + 12) * (tauH - tau96); const relH = V(rel96.x * c2, rel96.y * c2, zH); if (Math.abs(zH) < 35) clearLat(relH, keep);
      if (tau94 - q.tr > 0.12) RK.push([tau94, rel94, null]); RK.push([tau96, rel96, null]); RK.push([tauH, relH, null]);
    }
    // relative velocities where not designed: Catmull-Rom over the relative keys (from the release); the last gains 12 m/s towards the hole
    const T = [q.tr, ...RK.map((k) => k[0])], Rl = [rel0, ...RK.map((k) => k[1])]; const keys = [K0];
    RK.forEach(([tau, rel, w], k) => { const j = k + 1; let wv = w; if (!wv) { const a = j - 1, b = Math.min(T.length - 1, j + 1); wv = Rl[b].clone().sub(Rl[a]).divideScalar(T[b] - T[a]); if (j === T.length - 1) wv.z += 12; }
      const cs = cam(tau); keys.push({ tau, P: fromRel(rel, cs), V: velRel(wv, cs), rel }); });
    q.keys = keys; q.dH = keys[keys.length - 1].P.distanceTo(F.H);
  }
  shards.forEach((s, i) => keysOf(s, i));
  const azOf = (P) => { const d = P.clone().sub(F.H); return Math.atan2(d.dot(F.e2), d.dot(F.e1)); };
  const rimAt = (th) => F.H.clone().addScaledVector(F.e1, F.rim * Math.cos(th)).addScaledVector(F.e2, F.rim * Math.sin(th));
  const setFall = (i) => { const q = Q[i]; const kh = q.keys[q.keys.length - 1]; q.fall = fallSetup(kh, q.td, Math.max(0.3, q.thD - azOf(kh.P)), F, q.aR, q.wK); };
  // death clusters: neighbours in the stream at the hand-off (the front first) hit the rim together, 3-4 at a time, b100-101.75; the
  // emblem (ring + delta) last, on T_EMBLEM, all together: the biggest flash. Each lands 0.65-1.85 rad round from where its fall starts
  const embI = [], restI = []; shards.forEach((s, i) => ((s.shapeName === 'ring' || s.shapeName === 'delta') ? embI : restI).push(i));
  restI.sort((a, b) => Q[a].dH - Q[b].dH);
  const clusters = []; { const r = rng(3700); const nMin = Math.ceil(restI.length / (RIP_N - 2)); for (let k = 0; k < restI.length;) { const n = Math.min(restI.length - k, Math.max(nMin, 2 + Math.floor(r() * 3))); clusters.push(restI.slice(k, k + n)); k += n; } }
  clusters.push(embI);
  const camAz = (tau) => azOf(cam(tau).C);
  const flashes = [];
  clusters.forEach((cl, ci) => { const last = ci === clusters.length - 1; const r = rng(3900 + ci * 7);
    const tD = last ? T_EMBLEM : lerp(T_DIE0, T_DIE1, clamp(0.85 * ci / Math.max(1, clusters.length - 2) + 0.15 * r())); const tauD = shardClock(tD);
    const thH = cl.reduce((a, i) => a + azOf(Q[i].keys[Q[i].keys.length - 1].P), 0) / cl.length; const az = camAz(tauD);
    const thD = clamp(last ? az + 0.55 : thH + lerp(0.55, 1.7, r()), az + 0.15, az + 1.45);   /* round the near half, right of the lens's azimuth */
    cl.forEach((i) => { const q = Q[i]; q.td = last ? tauD : tauD + 0.03 * (rng(4100 + i * 11)() - 0.5); q.cluster = ci; q.thD = thD + 0.05 * (rng(4300 + i)() - 0.5); setFall(i); });
    const area = cl.reduce((a, i) => a + shards[i].area, 0);
    flashes.push({ t: shardClockInv(cl.reduce((a, i) => a + Q[i].td, 0) / cl.length), pos: rimAt(thD), size: (4 + 2.2 * Math.sqrt(area)) * (last ? 1.6 : 1), cluster: ci, shards: cl.length, emblem: last, area, th: thD }); });
  flashes.sort((a, b) => a.t - b.t);
  { const aMax = Math.max(...flashes.filter((f) => !f.emblem).map((f) => f.area)); flashes.forEach((f, k) => { if (k < RIP_N) rip.imp[k].set(f.th, f.t, f.emblem ? 2.2 : 0.12 + 0.38 * Math.sqrt(f.area / aMax), 0); }); }
  // the lens is never closer than 1 m to a shard (its bounding radius, stretched in the fall): checked every 1/60 s; an offender is
  // laid out again further from the lens's line (its death stays)
  const tFr = []; for (let t = T_X; t <= T_HIDE; t += 1 / 60) tFr.push([t, shardClock(t), shatterCam(t).pos]);
  const clearOf = (s, q) => { let m = 1e9, at = 0; const p = V(); for (const [t, tau, Cp] of tFr) { if (tau >= q.td) break; pathAt(q, tau, p);
    const g = tau > q.fall.t0 ? ss(q.fall.t0, q.td, tau) : 0; const d = p.distanceTo(Cp) - s.R3 * (1 + 7 * g); if (d < m) { m = d; at = t; } } return { m, at }; };
  let worst = 1e9, worstAt = 0, worstI = -1, fixes = 0;
  shards.forEach((s, i) => { const q = Q[i]; for (let it = 0; ; it++) { const c = clearOf(s, q); if (c.m >= 1.0 || it === 6) { if (c.m < worst) { worst = c.m; worstAt = c.at; worstI = i; } break; }
    q.lat *= 1.45; fixes++; keysOf(s, i); setFall(i); } });

  const M4 = new THREE.Matrix4(), MS = new THREE.Matrix4(), MT = new THREE.Matrix4(), MC = new THREE.Matrix4(), ML = new THREE.Matrix4(), Qt = new THREE.Quaternion(), Qa = new THREE.Quaternion(), col = new THREE.Color();
  const pos = V(), pa = V(), pb = V(), vel = V(), dv = V(), ZERO = V(), tp = V(), tq = V(), gv = V();
  const M_DEAD = new THREE.Matrix4().makeScale(0, 0, 0);
  const stats = { shards: shards.length, faceShards: nFace, heroes: shards.filter((s) => s.hero).length, clusters: clusters.length, seeds: seeds.length, crackSegments: cracks.userData.segments, verts: nV, tris: nV / 3, drawCalls: 4,
    minClearance: +worst.toFixed(2), minClearanceAt: +worstAt.toFixed(3), minClearanceShard: worstI, clearanceFixes: fixes, buildMs: 0, updateMs: 0 };
  function update(t, { logoXf = null, cam: camIn = null } = {}) {
    const u0 = performance.now(); const tau = shardClock(t); const L = logoXf || logoAt(t);
    const cu = cracks.material.uniforms; cu.uTime.value = t; if (camIn) cu.uMinW.value = 0.6 * 24 / ((camIn.height || 1080) * (camIn.lens || 35));   /* half-width >= 0.6 px */
    cracks.visible = t >= T_CRACK0 && t < T_X + RIP + 0.05;   /* the lines still to be torn ride with the rigid rest after T_X */
    if (cracks.visible) { if (t < T_X) { cracks.position.copy(L.pos); cracks.quaternion.copy(L.quat); cracks.scale.copy(L.scale); }
      else { cracks.position.copy(X0.pos).addScaledVector(vCarry, Math.max(0, tau)); cracks.quaternion.copy(X0.quat); cracks.scale.copy(X0.scale); } }
    const on = t >= T_SWAP && t < T_HIDE; batch.visible = on; trails.begin();
    if (cleanLogo && on && t < T_X + 0.002) cleanLogo.visible = false;   /* the shards stand in for it (film.js sets its visibility before this call) */
    const camT = camIn || (t >= T_X ? shatterCam(t) : null);
    if (on && t < T_X) {   // before the hit: rigid with the logo; the N end's gaps opening
      ML.compose(L.pos, L.quat, L.scale);
      for (const s of shards) { batch.setVisibleAt(s.inst, true); const g = s.gap;
        if (g) { const k = Math.pow(ss(g.t0, T_X, t), 1.3); gv.copy(g.dir).multiplyScalar(g.amt * k); MT.makeRotationFromQuaternion(Qa.setFromAxisAngle(g.axis, g.ang * k)); MC.makeTranslation(-s.cx, -s.cy, -s.zc);
          M4.makeTranslation(s.cx + gv.x, s.cy + gv.y, s.zc + gv.z).multiply(MT).multiply(MC); } else M4.identity();
        M4.premultiply(ML); batch.setMatrixAt(s.inst, M4); batch.setColorAt(s.inst, black); }
    } else if (on) {
      for (let i = 0; i < shards.length; i++) { const s = shards[i], q = Q[i];
        if (tau >= q.td) { batch.setVisibleAt(s.inst, false); batch.setMatrixAt(s.inst, M_DEAD); batch.setColorAt(s.inst, black); continue; } batch.setVisibleAt(s.inst, true);   /* a dead shard's state is canonical too (FAILURE_MODES 89) */
        pathAt(q, tau, pos); pathAt(q, tau - 0.004, pa); pathAt(q, tau + 0.004, pb); vel.copy(pb).sub(pa).divideScalar(0.008);
        const age = Math.max(0, tau - q.tr); const g = tau > q.fall.t0 ? Math.pow(ss(q.fall.t0, q.td, tau), 1.25) : 0;
        const long = 1 + 7 * g, thin = (1 - 0.75 * g) * (1 - ss(q.td - 0.06, q.td, tau));   /* drawn out along its line to the hole 1x -> 8x, thinning to nothing at the rim */
        Qt.copy(X0.quat); if (s.gap) Qt.multiply(Qa.setFromAxisAngle(s.gap.axis, s.gap.ang)); Qt.multiply(Qa.setFromAxisAngle(s.axis, s.spin * age * (1 + 0.25 * age)));   /* the tide spins them up */
        const vl = vel.length(); if (vl > 1e-6) dv.copy(vel).divideScalar(vl); else dv.set(0, 0, 1); const e = long - thin;
        MS.set(thin + e * dv.x * dv.x, e * dv.x * dv.y, e * dv.x * dv.z, 0, e * dv.y * dv.x, thin + e * dv.y * dv.y, e * dv.y * dv.z, 0, e * dv.z * dv.x, e * dv.z * dv.y, thin + e * dv.z * dv.z, 0, 0, 0, 0, 1);
        MT.compose(ZERO, Qt, X0.scale); MC.makeTranslation(-s.cx, -s.cy, -s.zc);
        M4.makeTranslation(pos.x, pos.y, pos.z).multiply(MS).multiply(MT).multiply(MC); batch.setMatrixAt(s.inst, M4);
        const heat = clamp(0.95 * g + 0.2 * ss(q.td - 1.0, q.td - 0.3, tau)); col.setRGB(age, heat, 0); batch.setColorAt(s.inst, col);   /* r: the fracture walls cool from the release; g: the tide's heat */
        // the comet trail: when it is small on screen, and always in the fall (hot, longer)
        if (camT) { const size = s.size * Math.sqrt(long * thin); const d = pos.distanceTo(camT.pos); const ppm = pxPerM(camT, d); const px = size * ppm;
          const amt = Math.max(ss(3.0, 1.0, px) * ss(0.0, 0.2, age), g);
          if (amt > 0.01) { const half = Math.max(0.22 * size * Math.max(thin, 0.3), 0.9 / ppm); const c1 = lerp(0.62, 0.9, g), c2 = lerp(0.3, 0.75, g); const I = (1.4 + 4.5 * g) * amt; const nJ = g > 0.02 ? TRAIL.length : 3; tp.copy(pos);   /* hot: white-yellow at the rim */
            for (let k = 0; k < nJ; k++) { const tb = tau - TRAIL[k] * (1 + 0.6 * g); if (tb < q.tr) break; pathAt(q, tb, tq); const a = I * (1 - k / nJ);
              trails.push(tp.x, tp.y, tp.z, tq.x, tq.y, tq.z, half * (1 - 0.1 * (k + 1)), a, c1 * a, c2 * a, 1); tp.copy(tq); } } }
      }
    }
    rip.mesh.visible = t >= T_DIE0 - 0.25 && t < T_HIDE; if (rip.mesh.visible) { const U = rip.mesh.material.uniforms; U.uTime.value = t; if (camT) U.uCam.value.copy(camT.pos); }
    trails.end();
    stats.updateMs = +(performance.now() - u0).toFixed(3);
  }
  stats.buildMs = Math.round(performance.now() - t0);
  console.log('shatter', JSON.stringify(stats));
  return { group, crackOverlay: cracks, ripples: rip.mesh, update, flashes, stats, shards, material: mat, plan: Q,
    heroes: shards.filter((s) => s.hero).map((s) => ({ name: s.hero.name, beat: s.hero.beat, R: +s.R.toFixed(2), members: s.members, index: shards.indexOf(s) })),
    pathAt: (i, tau, out = V()) => pathAt(Q[i], tau, out) };
}

// ---------------------------------------------------------------- the date
// shatterDate(dateMesh): the 8 x 1 date card (film.js dateCard) in ~40 Voronoi pieces with the card's own UVs and material.
// update(t, { dateAtX: {pos, quat, scale} /* the card at T_DATE_X */, cam: {pos, lens, height?}, bh, alpha }): hidden before
// T_DATE_X (the lead shows the card itself until then); the pieces burst outwards on the card's plane and the hole takes them, the
// last one gone by BT(111.5). flashes: [{t, pos, size}] (filled once dateAtX is known).
export function shatterDate(dateMesh, { n = 40, seed = 11 } = {}) {
  const r = rng(seed); const W = 8, H = 1; const seeds = [];
  for (let it = 0; it < 6000 && seeds.length < n; it++) { const p = [(r() - 0.5) * W, (r() - 0.5) * H]; if (seeds.every((q) => Math.hypot((q[0] - p[0]) * 0.8, q[1] - p[1]) > 0.33)) seeds.push(p); }
  const cells = voronoi(seeds, [-W / 2, W / 2, -H / 2, H / 2]);
  const pieces = cells.filter((c) => c.poly.length >= 3).map((c, i) => { const A = area2(c.poly); let cx = 0, cy = 0; for (let k = 1; k < c.poly.length - 1; k++) { const a = c.poly[0], b = c.poly[k], d = c.poly[k + 1]; const ar = ((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])) / 2; cx += ar * (a[0] + b[0] + d[0]) / 3; cy += ar * (a[1] + b[1] + d[1]) / 3; }
    return { poly: c.poly, area: A, cx: cx / A, cy: cy / A, size: Math.sqrt(A) }; });
  const geos = pieces.map((pc) => { const P = [], N = [], UV = []; const Q = pc.poly; for (let k = 1; k < Q.length - 1; k++) for (const p of [Q[0], Q[k], Q[k + 1]]) { P.push(p[0], p[1], 0); N.push(0, 0, 1); UV.push(p[0] / W + 0.5, p[1] / H + 0.5); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); return g; });
  const nV = geos.reduce((a, g) => a + g.attributes.position.count, 0);
  const mat = dateMesh.material.clone(); mat.side = THREE.DoubleSide;
  const batch = new THREE.BatchedMesh(pieces.length, nV, nV * 2, mat); batch.name = 'shatterDate'; batch.frustumCulled = false; batch.perObjectFrustumCulled = false; batch.sortObjects = false;
  batch.renderOrder = dateMesh.renderOrder; batch.userData.noBatch = true; batch.castShadow = batch.receiveShadow = false;
  pieces.forEach((pc, i) => { pc.inst = batch.addInstance(batch.addGeometry(geos[i])); batch.setColorAt(pc.inst, new THREE.Color(1, 1, 1)); geos[i].dispose(); });
  const trails = trailPool(pieces.length * 4 + 64); trails.renderOrder = dateMesh.renderOrder + 1; trails.material.depthTest = false;
  const group = new THREE.Group(); group.name = 'shatterDateGroup'; group.add(batch, trails); group.userData.noBatch = true; group.visible = false;
  const tLast = DATE_LAST - T_DATE_X;
  const order = pieces.map((pc, i) => [i, rng(6100 + i)() + Math.abs(pc.cx) * 0.06]).sort((a, b) => a[1] - b[1]);
  order.forEach(([i], rank) => { pieces[i].rank = rank / Math.max(1, pieces.length - 1); });
  pieces.forEach((pc, i) => { const q = rng(6500 + i * 7); const sp = 0.35 + 0.6 * q(); const ax = pc.cx / 4, ay = pc.cy / 0.5 + (q() - 0.5) * 0.6;
    pc.vLocal = V(ax * sp, ay * sp * 0.45, (q() - 0.3) * 0.25); pc.axis = V(q() - 0.5, q() - 0.5, q() - 0.5).normalize(); pc.spin = 1.5 + 3 * q();
    pc.tc = lerp(0.55, tLast - 0.02, Math.pow(pc.rank, 0.85)); pc.te = pc.tc - (0.32 + 0.18 * q()); pc.ta = Math.min(0.08 + 0.1 * q(), pc.te - 0.25);
    pc.th0 = -0.8 + 1.2 * q(); pc.Th = 2 * Math.PI * (0.8 + 0.5 * q()); pc.he = (q() - 0.5) * 0.8; pc.R0 = 2.6 + 0.8 * q(); });
  const flashes = []; let key = '', bh = null, F = null, X = null; const P = pieces.map(() => ({}));
  function setup(Xin, b) { const k = xfKey(Xin) + '|' + bhKey(b); if (k === key) return; key = k; bh = b; X = { pos: Xin.pos.clone(), quat: Xin.quat.clone(), scale: Xin.scale.clone() };
    F = holeFrame(bh, X.pos); flashes.length = 0;
    pieces.forEach((pc, i) => { const p = P[i]; p.c0 = V(pc.cx, pc.cy, 0).multiply(X.scale).applyQuaternion(X.quat).add(X.pos);
      const toBH = bh.pos.clone().sub(p.c0).normalize().multiplyScalar(0.08 * X.scale.x);   /* a lean towards the hole from the start */
      p.v0 = pc.vLocal.clone().multiply(V(X.scale.x, X.scale.y, X.scale.x)).applyQuaternion(X.quat).add(toBH);
      Object.assign(p, { ta: pc.ta, te: pc.te, tc: pc.tc, th0: pc.th0, Th: pc.Th, he: pc.he, R0: pc.R0, m1: null });
      flashes.push({ t: T_DATE_X + pc.tc, pos: spiralAt(p, F, bh, pc.tc, V()), size: pc.size * X.scale.x * 0.25, piece: i }); });
    flashes.sort((a, b) => a.t - b.t); }
  const M4 = new THREE.Matrix4(), MS = new THREE.Matrix4(), MT = new THREE.Matrix4(), MC = new THREE.Matrix4(), col = new THREE.Color(); const pos = V(), pa = V(), pb = V(), vel = V();
  function update(t, { dateAtX = null, cam = null, bh: bhIn = null, alpha = 1 } = {}) {
    trails.begin(); group.visible = false;
    if (dateAtX) setup(dateAtX, bhOf(bhIn));
    if (X && t >= T_DATE_X && t < DATE_LAST + 0.5) { group.visible = true; const tau = t - T_DATE_X; mat.opacity = (dateMesh.material.opacity ?? 1) * alpha;
      pieces.forEach((pc, i) => { const p = P[i]; if (tau >= p.tc) { batch.setVisibleAt(pc.inst, false); return; } batch.setVisibleAt(pc.inst, true);
        fallAt(p, F, bh, tau, pos); fallAt(p, F, bh, tau - 0.003, pa); fallAt(p, F, bh, tau + 0.003, pb); vel.copy(pb).sub(pa).divideScalar(0.006);
        const dB = pos.distanceTo(bh.pos); const g = ss(5.0 * bh.rs, 1.25 * bh.rs, dB); const k = clamp((tau - p.te) / (p.tc - p.te));
        const shrink = lerp(1, 0.22, ss(p.ta, p.tc, tau));   /* the card's pieces are tens of metres: they shrink as they go (as the card did) */
        const long = (1 + 4 * g) * shrink, thin = (1 - 0.7 * g) * (1 - ss(0.86, 1.0, k)) * shrink;
        const Qt = X.quat.clone().multiply(new THREE.Quaternion().setFromAxisAngle(pc.axis, pc.spin * tau * (0.4 + tau)));
        const vl = vel.length(); const d = vl > 1e-6 ? vel.clone().divideScalar(vl) : V(0, 0, 1);
        MS.set(thin + (long - thin) * d.x * d.x, (long - thin) * d.x * d.y, (long - thin) * d.x * d.z, 0, (long - thin) * d.y * d.x, thin + (long - thin) * d.y * d.y, (long - thin) * d.y * d.z, 0,
          (long - thin) * d.z * d.x, (long - thin) * d.z * d.y, thin + (long - thin) * d.z * d.z, 0, 0, 0, 0, 1);
        MT.compose(V(), Qt, X.scale); MC.makeTranslation(-pc.cx, -pc.cy, 0); M4.makeTranslation(pos.x, pos.y, pos.z).multiply(MS).multiply(MT).multiply(MC); batch.setMatrixAt(pc.inst, M4);
        const heat = clamp(0.3 * ss(p.ta, p.te, tau) + 0.9 * g); col.setRGB(1, lerp(1, 0.6, heat), lerp(1, 0.32, heat)).multiplyScalar(1 + 0.8 * heat); batch.setColorAt(pc.inst, col);
        if (cam) trailFor(trails, cam, (tt, out) => fallAt(p, F, bh, Math.max(tt, 0), out), tau, pc.size * X.scale.x * Math.sqrt(long * thin), heat, 0.8); });
      if (cam) for (const f of flashes) flashFor(trails, cam, f, t); }
    trails.end();
  }
  return { group, update, flashes, pieces: pieces.length };
}
