// ASHEN by Claude.ai — the block: an 80 x 30 x 10 m slab of raw forged steel, carved by laser into the logo.
// Built once at load, from the logo's own outlines:
//   1. a label raster of the face (40 px/m): the logo (0), the four outer slabs, and the inner pieces between and inside the
//      letters, split by straight cut lines (crust lines, letter edges, emblem cross);
//   2. a shared boundary network on the pixel corners: every boundary is ONE chain of nodes used by the regions on both sides
//      (smoothed with Taubin steps, then simplified with Douglas-Peucker per chain), so neighbouring pieces meet without
//      cracks or overlaps however they are cut;
//   3. one closed mesh per region: front and back caps (earcut) and walls along its outline (smooth normals on curves);
//   4. the cut schedule: every boundary segment gets its cut times from the one beam pass that cuts it first; a half-res map of
//      the distance to the nearest cut and that cut's time lets the shader paint the kerf, its glow as it cools, the heat tint,
//      and (on the polished logo) a rounded edge that catches the sun.
// One material (MeshPhysicalMaterial + onBeforeCompile) does raw forged skin, fresh cut walls, kerf glow, temper colours,
// the engraving, the polishing sweep and the black hole's heat. Everything is a function of uTime (film time).
import * as THREE from 'three';
import { TTFLoader } from 'three/addons/loaders/TTFLoader.js';
import { Font } from 'three/addons/loaders/FontLoader.js';
import { BLOCK, FACE_Z, LETTERS, PLINTH_POLY, PLINTH, EMBLEM, triPts, ENGRAVE, CRUST, CAP, SUN_DIR } from './layout.js';
import { CUTS_PLAN, CRUST_PIECES, INNER, ENGRAVE_PLAN, SWEEP_PLAN, setPiecePaths, invalidateCuts, setEngraveSpan, along } from './choreo.js';
import { BT } from './beats.js';

const U0 = -BLOCK.w / 2, U1 = BLOCK.w / 2, V0 = -BLOCK.h / 2, V1 = BLOCK.h / 2, ZF = FACE_Z, ZB = -FACE_Z;
const OUT = -1;

// ---------------------------------------------------------------- 1. labels
function logoMask(R) {
  const W = Math.round((U1 - U0) * R), H = Math.round((V1 - V0) * R);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const X = (u) => (u - U0) * R, Y = (v) => (V1 - v) * R;
  const poly = (pts) => { g.moveTo(X(pts[0][0]), Y(pts[0][1])); for (const p of pts.slice(1)) g.lineTo(X(p[0]), Y(p[1])); g.closePath(); };
  g.fillStyle = '#fff';
  for (const L of LETTERS) { g.beginPath(); poly(L.outer); for (const h of L.holes) poly(h); g.fill('evenodd'); }
  g.beginPath(); poly(PLINTH_POLY); g.fill();
  const E = EMBLEM; g.beginPath(); g.arc(X(E.cx), Y(E.cy), E.rOut * R, 0, Math.PI * 2); g.arc(X(E.cx), Y(E.cy), E.rIn * R, 0, Math.PI * 2, true); g.fill('evenodd');
  g.beginPath(); poly(triPts(E.triOut)); poly(triPts(E.triIn).reverse()); g.fill('evenodd');
  const d = g.getImageData(0, 0, W, H).data; const m = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) m[i] = d[i * 4 + 3] >= 128 ? 1 : 0;
  return { W, H, m };
}
// straight cut lines that split the inner excess (applied only where there is no logo)
function innerBarriers() {
  const S = []; const seg = (a, b) => S.push([a, b]);
  seg([-15.6, CRUST.top], [-15.6, CRUST.bottom]);                                    // between emblem and wordmark
  seg([-15.6, CAP.y1 + 0.0125], [CRUST.right, CAP.y1 + 0.0125]); seg([-15.6, PLINTH.y0 - 0.0125], [CRUST.right, PLINTH.y0 - 0.0125]); // above the letters, below the plinth
  seg([CRUST.left, EMBLEM.cy], [EMBLEM.cx - EMBLEM.rOut, EMBLEM.cy]); seg([EMBLEM.cx + EMBLEM.rOut, EMBLEM.cy], [-15.6, EMBLEM.cy]); // emblem cross
  seg([EMBLEM.cx, CRUST.top], [EMBLEM.cx, EMBLEM.cy + EMBLEM.rOut]); seg([EMBLEM.cx, EMBLEM.cy - EMBLEM.rOut], [EMBLEM.cx, CRUST.bottom]);
  seg([2, CAP.y1], [2, CRUST.top]); seg([19, CAP.y1], [19, CRUST.top]); seg([11, PLINTH.y0], [11, CRUST.bottom]); // split the strips
  for (const L of LETTERS) { seg([L.x0, CAP.y0], [L.x0, CAP.y1]); seg([L.x1, CAP.y0], [L.x1, CAP.y1]); } // letter boxes
  return S;
}
function labelBlock(R) {
  const { W, H, m } = logoMask(R); const lab = new Int32Array(W * H).fill(-2); const u = (i) => U0 + (i + 0.5) / R, v = (j) => V1 - (j + 0.5) / R;
  const regions = [{ id: 0, name: 'logo', kind: 'logo' }];
  const crust = ['top', 'bottom', 'left', 'right']; crust.forEach((n, k) => regions.push({ id: k + 1, name: n, kind: 'crust' }));
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = j * W + i; if (m[k]) { lab[k] = 0; continue; } const uu = u(i), vv = v(j);
    lab[k] = vv > CRUST.top ? 1 : vv < CRUST.bottom ? 2 : uu < CRUST.left ? 3 : uu > CRUST.right ? 4 : -2; }
  // barriers: pixels on the inner cut lines (only in the inner excess)
  const bar = new Uint8Array(W * H);
  for (const [a, b] of innerBarriers()) { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * R * 2) + 1;
    for (let s = 0; s <= n; s++) { const uu = a[0] + (b[0] - a[0]) * s / n, vv = a[1] + (b[1] - a[1]) * s / n; const i = Math.floor((uu - U0) * R), j = Math.floor((V1 - vv) * R); if (i < 0 || j < 0 || i >= W || j >= H) continue; const k = j * W + i; if (lab[k] === -2) bar[k] = 1; } }
  // connected components (4-connected) of the inner excess
  let next = 5; const stack = new Int32Array(W * H);
  for (let k0 = 0; k0 < W * H; k0++) { if (lab[k0] !== -2 || bar[k0]) continue; const id = next++; let sp = 0; stack[sp++] = k0; lab[k0] = id;
    while (sp) { const k = stack[--sp]; const i = k % W, j = (k / W) | 0; const nb = [i > 0 ? k - 1 : -1, i < W - 1 ? k + 1 : -1, j > 0 ? k - W : -1, j < H - 1 ? k + W : -1];
      for (const q of nb) if (q >= 0 && lab[q] === -2 && !bar[q]) { lab[q] = id; stack[sp++] = q; } } }
  // barrier pixels join a neighbouring inner piece (left or above first)
  for (let pass = 0; pass < 3; pass++) for (let k = 0; k < W * H; k++) { if (lab[k] !== -2) continue; const i = k % W; for (const q of [i > 0 ? k - 1 : -1, k - W, i < W - 1 ? k + 1 : -1, k + W]) if (q >= 0 && q < W * H && lab[q] >= 5) { lab[k] = lab[q]; break; } }
  for (let k = 0; k < W * H; k++) if (lab[k] === -2) lab[k] = 0;
  // stats; tiny pieces (< 2.5 m2) merge into the neighbour they share most boundary with
  const stats = () => { const st = new Map(); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const id = lab[j * W + i]; let s = st.get(id); if (!s) st.set(id, s = { n: 0, su: 0, sv: 0 }); s.n++; s.su += u(i); s.sv += v(j); } return st; };
  let st = stats();
  for (const [id, s] of st) { if (id < 5 || s.n / (R * R) >= 2.5) continue; const cnt = new Map();
    for (let k = 0; k < W * H; k++) { if (lab[k] !== id) continue; const i = k % W; for (const q of [i > 0 ? k - 1 : -1, i < W - 1 ? k + 1 : -1, k - W, k + W]) if (q >= 0 && q < W * H && lab[q] !== id && lab[q] >= 5) cnt.set(lab[q], (cnt.get(lab[q]) || 0) + 1); }
    let best = -1, bn = 0; for (const [q, n] of cnt) if (n > bn) { bn = n; best = q; } if (best >= 0) for (let k = 0; k < W * H; k++) if (lab[k] === id) lab[k] = best; }
  st = stats(); const remap = new Map([[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]]); let nid = 5;
  for (const id of [...st.keys()].filter((x) => x >= 5).sort((a, b) => a - b)) remap.set(id, nid++);
  for (let k = 0; k < W * H; k++) lab[k] = remap.get(lab[k]);
  st = stats(); for (const [id, s] of st) { if (id < 5) { Object.assign(regions[id], { area: s.n / (R * R), cu: s.su / s.n, cv: s.sv / s.n }); continue; }
    regions[id] = { id, name: 'p' + id, kind: 'inner', area: s.n / (R * R), cu: s.su / s.n, cv: s.sv / s.n }; }
  return { W, H, R, lab, regions };
}

// ---------------------------------------------------------------- 2. the shared boundary network
function network(L) {
  const { W, H, R, lab } = L; const NW = W + 1; const nodeU = (n) => U0 + (n % NW) / R, nodeV = (n) => V1 - Math.floor(n / NW) / R;
  const at = (i, j) => (i < 0 || j < 0 || i >= W || j >= H ? OUT : lab[j * W + i]);
  const half = []; // [from, to, label (on the left), other]
  for (let j = 0; j <= H; j++) for (let i = 0; i < W; i++) { const a = at(i, j - 1), b = at(i, j); if (a === b) continue; const n0 = j * NW + i, n1 = n0 + 1;
    if (a !== OUT) half.push([n0, n1, a, b]); if (b !== OUT) half.push([n1, n0, b, a]); }
  for (let i = 0; i <= W; i++) for (let j = 0; j < H; j++) { const a = at(i - 1, j), b = at(i, j); if (a === b) continue; const n0 = j * NW + i, n1 = n0 + NW;
    if (b !== OUT) half.push([n0, n1, b, a]); if (a !== OUT) half.push([n1, n0, a, b]); }
  // compact nodes, undirected adjacency
  const idx = new Map(); const nodes = []; const id = (n) => { let k = idx.get(n); if (k === undefined) { k = nodes.length; idx.set(n, k); nodes.push(n); } return k; };
  for (const h of half) { h[0] = id(h[0]); h[1] = id(h[1]); }
  const N = nodes.length; const adj = Array.from({ length: N }, () => new Set()); for (const [a, b] of half) { adj[a].add(b); adj[b].add(a); }
  const px = new Float64Array(N), py = new Float64Array(N); nodes.forEach((n, k) => { px[k] = nodeU(n); py[k] = nodeV(n); });
  const fixed = new Uint8Array(N); for (let k = 0; k < N; k++) { const n = nodes[k], i = n % NW, j = Math.floor(n / NW); if (adj[k].size !== 2 || ((i === 0 || i === W) && (j === 0 || j === H))) fixed[k] = 1; }
  // Taubin smoothing of the staircase (shared nodes, so both sides stay identical)
  const nb = Array.from({ length: N }, (_, k) => [...adj[k]]);
  for (let it = 0; it < 14; it++) { const lam = it % 2 ? -0.53 : 0.5; const qx = Float64Array.from(px), qy = Float64Array.from(py);
    for (let k = 0; k < N; k++) { if (fixed[k]) continue; const [a, b] = nb[k]; qx[k] = px[k] + lam * ((px[a] + px[b]) / 2 - px[k]); qy[k] = py[k] + lam * ((py[a] + py[b]) / 2 - py[k]); } px.set(qx); py.set(qy); }
  // Douglas-Peucker per chain (between fixed nodes); closed loops without a fixed node get one
  const keep = new Uint8Array(N); const seen = new Uint8Array(N); const tol = 0.35 / R;
  const dp = (ch) => { const a = ch[0], b = ch[ch.length - 1]; let best = -1, bd = tol; const ax = px[a], ay = py[a], bx = px[b], by = py[b]; const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    for (let i = 1; i < ch.length - 1; i++) { const k = ch[i]; let d; if (L2 < 1e-12) d = Math.hypot(px[k] - ax, py[k] - ay); else { const t = Math.max(0, Math.min(1, ((px[k] - ax) * dx + (py[k] - ay) * dy) / L2)); d = Math.hypot(px[k] - ax - t * dx, py[k] - ay - t * dy); } if (d > bd) { bd = d; best = i; } }
    if (best < 0) return; keep[ch[best]] = 1; dp(ch.slice(0, best + 1)); dp(ch.slice(best)); };
  const walk = (start, first) => { const ch = [start, first]; let prev = start, cur = first; while (!fixed[cur]) { seen[cur] = 1; const nx = nb[cur][0] === prev ? nb[cur][1] : nb[cur][0]; prev = cur; cur = nx; ch.push(cur); if (cur === start) break; } return ch; };
  for (let k = 0; k < N; k++) if (fixed[k]) { keep[k] = 1; for (const f of nb[k]) { if (!fixed[f] && seen[f]) continue; const ch = walk(k, f); if (ch.length > 2) dp(ch); } }
  for (let k = 0; k < N; k++) if (!fixed[k] && !seen[k]) { fixed[k] = 1; keep[k] = 1; const [f] = nb[k]; const ch = walk(k, f); if (ch.length > 2) { const mid = (ch.length / 2) | 0; keep[ch[mid]] = 1; dp(ch.slice(0, mid + 1)); dp(ch.slice(mid)); } }
  // region loops: follow half-edges with the region on the left, turning left first at shared corners
  const byLabel = new Map(); half.forEach((h, e) => { let m = byLabel.get(h[2]); if (!m) byLabel.set(h[2], m = new Map()); let l = m.get(h[0]); if (!l) m.set(h[0], l = []); l.push(e); });
  const used = new Uint8Array(half.length); const loops = new Map();
  const dir = (e) => [px[half[e][1]] - px[half[e][0]], py[half[e][1]] - py[half[e][0]]];
  for (const [labl, outs] of byLabel) { const list = []; loops.set(labl, list);
    for (const [, es] of outs) for (const e0 of es) { if (used[e0]) continue; const loop = []; let e = e0;
      while (!used[e]) { used[e] = 1; loop.push({ n: half[e][0], other: half[e][3] }); const cand = (outs.get(half[e][1]) || []).filter((q) => !used[q] || q === e0);
        if (!cand.length) break; let pick = cand[0]; if (cand.length > 1) { const [dx, dy] = dir(e); let bestA = -9; for (const q of cand) { const [qx, qy] = dir(q); const a = Math.atan2(dx * qy - dy * qx, dx * qx + dy * qy); if (a > bestA) { bestA = a; pick = q; } } }
        if (pick === e0) break; e = pick; }
      // keep only kept nodes; the edge's neighbour label travels with the kept node that starts its segment
      const kl = []; let other = loop[0].other; for (const s of loop) { if (keep[s.n]) kl.push({ n: s.n, other: s.other }); } if (kl.length >= 3) list.push(kl); } }
  return { px, py, keep, loops, N };
}

// ---------------------------------------------------------------- 3. the cut schedule
// Every boundary segment (between two kept nodes) takes its cut times, at both ends, from the ONE beam pass that cuts it first
// (a crust line or a piece's own outline); walls and the kerf map interpolate along the segment, so the glow runs with the beam.
// (v1 kept one time per node, the minimum over all passes: a segment whose ends were cut by different passes, or a loop's first
// segment, interpolated across seconds and painted hot wedges on the walls.)
const segKey = (a, b) => (a < b ? a * 1048576 + b : b * 1048576 + a);
function schedule(L, net) {
  const regs = L.regions; const inner = regs.filter((r) => r && r.kind === 'inner');
  // who cuts what: ship 3 the emblem, ship 2 the A (last, b72-74: the letter seen breaking free) and the S, ship 1 the H, E, N
  const inA = (r) => r.cu > LETTERS[0].x0 - 1.3 && r.cu < LETTERS[0].x1 + 0.2 && r.cv > CAP.y0 - 0.1 && r.cv < CAP.y1 + 0.1;
  const own = (r) => (r.cu < -15.6 ? 2 : inA(r) ? 3 : r.cu < 10 ? 1 : 0);
  const win = [[61.0, 73.9], [61.5, 71.9], [62.5, 69.8], [72.1, 73.8]];
  const loopLen = (lp) => { let P = 0; for (let i = 0; i < lp.length; i++) { const a = lp[i].n, b = lp[(i + 1) % lp.length].n; P += Math.hypot(net.px[b] - net.px[a], net.py[b] - net.py[a]); } return P; };
  const perim = (r) => (net.loops.get(r.id) || []).reduce((s, lp) => s + loopLen(lp), 0);
  for (let s = 0; s < 4; s++) {
    const list = inner.filter((r) => own(r) === s);
    if (s === 2) { const ring = (r) => (Math.hypot(r.cu - EMBLEM.cx, r.cv - EMBLEM.cy) < EMBLEM.rIn ? 1 : 0); list.sort((a, b) => ring(a) - ring(b) || b.cv - a.cv || a.cu - b.cu); // corners, then the counters, the centre last
      const ctr = list.findIndex((r) => Math.hypot(r.cu - EMBLEM.cx, r.cv - EMBLEM.cy) < 1.2); if (ctr >= 0) list.push(list.splice(ctr, 1)[0]); }
    else list.sort((a, b) => (Math.round(a.cu / 4) - Math.round(b.cu / 4)) || b.cv - a.cv);
    const w = list.map((r) => Math.sqrt(perim(r))); const tot = w.reduce((a, b) => a + b, 0) || 1; const [b0, b1] = win[s]; const gap = s === 3 ? 0.08 : 0.18; const span = b1 - b0 - gap * list.length;
    let b = b0; list.forEach((r, i) => { const d = span * w[i] / tot; r.ship = s === 3 ? 1 : s; r.b0 = b; r.b1 = b + d; r.rel = Math.ceil((b + d + 0.12) * 4) / 4; b += d + gap; });
  }
  const seg = new Map();
  const put = (a, b, ta, tb) => { const k = segKey(a, b); const o = seg.get(k); if (o && Math.max(o.ta, o.tb) <= Math.max(ta, tb)) return; seg.set(k, { a, b, ta, tb }); };
  // the crust lines: every segment with both ends on the line
  const proj = (path, x, y) => { let best = 1e9, bs = 0, s0 = 0;
    for (let i = 1; i < path.length; i++) { const ax = path[i - 1][0], ay = path[i - 1][1], dx = path[i][0] - ax, dy = path[i][1] - ay, L2 = dx * dx + dy * dy || 1e-12, Ls = Math.sqrt(L2);
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)); const d = Math.hypot(x - ax - t * dx, y - ay - t * dy); if (d < best) { best = d; bs = s0 + t * Ls; } s0 += Ls; }
    return { d: best, s: bs, T: s0 }; };
  const tol = 1.5 / L.R;
  for (const c of CUTS_PLAN) { const t0 = BT(c.b0), t1 = BT(c.b1);
    for (const [, loops] of net.loops) for (const lp of loops) for (let i = 0; i < lp.length; i++) { if (lp[i].other === OUT) continue; const a = lp[i].n, b = lp[(i + 1) % lp.length].n;
      const pa = proj(c.path, net.px[a], net.py[a]); if (pa.d > tol) continue; const pb = proj(c.path, net.px[b], net.py[b]); if (pb.d > tol) continue;
      put(a, b, t0 + (t1 - t0) * pa.s / pa.T, t0 + (t1 - t0) * pb.s / pb.T); } }
  // the inner pieces: the beam runs once round the outer loop, starting nearest where the ship's previous beam ended
  const last = [null, null, null]; const paths = {};
  for (const r of inner.slice().sort((a, b) => a.b0 - b.b0)) { const lps = net.loops.get(r.id) || []; if (!lps.length) continue; let lp = lps[0], area = -Infinity;
    for (const l of lps) { let A = 0; for (let i = 0; i < l.length; i++) { const a = l[i].n, b = l[(i + 1) % l.length].n; A += net.px[a] * net.py[b] - net.px[b] * net.py[a]; } if (A > area) { area = A; lp = l; } }
    const ids = lp.map((s) => s.n); let k0 = 0; if (last[r.ship]) { let bd = 1e9; ids.forEach((n, k) => { const d = Math.hypot(net.px[n] - last[r.ship][0], net.py[n] - last[r.ship][1]); if (d < bd) { bd = d; k0 = k; } }); }
    const ring = ids.slice(k0).concat(ids.slice(0, k0)); ring.push(ring[0]);
    const pts = ring.map((n) => [net.px[n], net.py[n]]); paths[r.name] = pts; last[r.ship] = pts[pts.length - 1];
    const Ls = [0]; for (let i = 1; i < pts.length; i++) Ls.push(Ls[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); const T = Ls[Ls.length - 1] || 1; const t0 = BT(r.b0), t1 = BT(r.b1);
    for (let i = 0; i + 1 < ring.length; i++) put(ring[i], ring[i + 1], t0 + (t1 - t0) * Ls[i] / T, t0 + (t1 - t0) * Ls[i + 1] / T);
    for (const l of lps) if (l !== lp) for (let i = 0; i < l.length; i++) put(l[i].n, l[(i + 1) % l.length].n, t1, t1); }
  const segT = (a, b) => { const o = seg.get(segKey(a, b)); return o ? (o.a === a ? [o.ta, o.tb] : [o.tb, o.ta]) : null; };
  return { inner, paths, seg, segT };
}

// ---------------------------------------------------------------- 4. distance-to-cut map (half res): R = metres to the nearest cut, G = its cut time
function cutMap(S, net, R2 = 20) {
  const W = Math.round((U1 - U0) * R2), H = Math.round((V1 - V0) * R2); const site = new Int32Array(W * H).fill(-1); const st = new Float64Array(W * H).fill(1e4);
  const mark = (x, y, t) => { const i = Math.floor((x - U0) * R2), j = Math.floor((V1 - y) * R2); if (i < 0 || j < 0 || i >= W || j >= H) return; const q = j * W + i; if (t < st[q]) st[q] = t; site[q] = q; };
  for (const { a, b, ta, tb } of S.seg.values()) { const ax = net.px[a], ay = net.py[a], bx = net.px[b], by = net.py[b]; const n = Math.ceil(Math.hypot(bx - ax, by - ay) * R2 * 2) + 1;
    for (let s = 0; s <= n; s++) { const f = s / n; mark(ax + (bx - ax) * f, ay + (by - ay) * f, ta + (tb - ta) * f); } }
  // exact EDT with nearest-site (Felzenszwalb), columns then rows
  const INF = 1e20; const g = new Float64Array(W * H); const nr = new Int32Array(W * H);
  { const f = new Float64Array(H), v = new Int32Array(H), z = new Float64Array(H + 1), d = new Float64Array(H), arg = new Int32Array(H);
    for (let i = 0; i < W; i++) { for (let j = 0; j < H; j++) f[j] = site[j * W + i] >= 0 ? 0 : INF; edt1(f, H, v, z, d, arg); for (let j = 0; j < H; j++) { g[j * W + i] = d[j]; nr[j * W + i] = arg[j]; } } }
  const out = new Uint16Array(W * H * 4); const toH = THREE.DataUtils.toHalfFloat;
  { const f = new Float64Array(W), v = new Int32Array(W), z = new Float64Array(W + 1), d = new Float64Array(W), arg = new Int32Array(W);
    for (let j = 0; j < H; j++) { for (let i = 0; i < W; i++) f[i] = g[j * W + i]; edt1(f, W, v, z, d, arg);
      for (let i = 0; i < W; i++) { const ci = arg[i], cj = nr[j * W + ci]; const dist = Math.sqrt(d[i]) / R2; const t = d[i] >= INF / 2 ? 1e4 : st[cj * W + ci];
        const o = ((H - 1 - j) * W + i) * 4; out[o] = toH(Math.min(dist, 60)); out[o + 1] = toH(Math.min(t, 6e4)); out[o + 2] = toH(0); out[o + 3] = toH(1); } } }
  const tex = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.HalfFloatType); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return { tex, rect: new THREE.Vector4(U0, V0, 1 / (U1 - U0), 1 / (V1 - V0)) };
}
function edt1(f, n, v, z, d, arg) { let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) { if (f[q] >= 1e20) { continue; } let s; while (true) { const p = v[k]; if (f[p] >= 1e20) { s = -1e20; } else s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); if (s <= z[k] && k > 0) { k--; continue; } break; }
    if (f[v[k]] >= 1e20) { v[k] = q; z[k] = -1e20; z[k + 1] = 1e20; continue; } k++; v[k] = q; z[k] = s; z[k + 1] = 1e20; }
  k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; d[q] = f[p] >= 1e20 ? 1e20 : (q - p) * (q - p) + f[p]; arg[q] = p; } }

// ---------------------------------------------------------------- 5. meshes
// attributes: aWall (run along the outline s, z), aKind (0 cap, 1 cut wall, 2 the block's outer side), aCut (cut time), uv (caps: x, y;
// walls: s, z: the tangent frame for the brushed/striated anisotropy)
function regionGeometry(net, loops, S) {
  const P = [], N = [], A = [], K = [], C = [], UV = [];
  const push = (x, y, z, nx, ny, nz, s, w, k, c) => { P.push(x, y, z); N.push(nx, ny, nz); A.push(s, w); K.push(k); C.push(c); UV.push(k === 0 ? x : s, k === 0 ? y : z); };
  const area = (l) => { let s = 0; for (let i = 0; i < l.length; i++) { const a = l[i].n, b = l[(i + 1) % l.length].n; s += net.px[a] * net.py[b] - net.px[b] * net.py[a]; } return s / 2; };
  const outers = loops.filter((l) => area(l) > 0), holes = loops.filter((l) => area(l) < 0);
  const inside = (pt, l) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) { const xi = net.px[l[i].n], yi = net.py[l[i].n], xj = net.px[l[j].n], yj = net.py[l[j].n]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
  const groups = outers.map((o) => ({ o, h: [], a: area(o) })); for (const h of holes) { const pt = [net.px[h[0].n], net.py[h[0].n]]; let best = null; for (const g of groups) if (inside(pt, g.o) && (!best || g.a < best.a)) best = g; if (best) best.h.push(h); }
  // caps
  for (const g of groups) { const v2 = (l) => l.map((s) => new THREE.Vector2(net.px[s.n], net.py[s.n])); const outer = v2(g.o), hs = g.h.map(v2); const all = outer.concat(...hs);
    const tris = THREE.ShapeUtils.triangulateShape(outer, hs);
    for (const [a, b, c] of tris) { const pa = all[a], pb = all[b], pc = all[c]; const ccw = (pb.x - pa.x) * (pc.y - pa.y) - (pb.y - pa.y) * (pc.x - pa.x) > 0;   /* (earcut's zero-area slivers on collinear outline points are kept: they stitch the T-junctions) */ const [q, r] = ccw ? [pb, pc] : [pc, pb];
      for (const p of [pa, q, r]) push(p.x, p.y, ZF, 0, 0, 1, p.x, p.y, 0, 0); for (const p of [pa, r, q]) push(p.x, p.y, ZB, 0, 0, -1, p.x, p.y, 0, 0); } }
  // walls: the region is on the left of each loop edge, so the outward normal is on the right; smooth across gentle bends
  for (const l of loops) { const n = l.length; const nrm = []; for (let i = 0; i < n; i++) { const a = l[i].n, b = l[(i + 1) % n].n; const dx = net.px[b] - net.px[a], dy = net.py[b] - net.py[a]; const L = Math.hypot(dx, dy) || 1; nrm.push([dy / L, -dx / L]); }
    let s = 0;
    for (let i = 0; i < n; i++) { const a = l[i].n, b = l[(i + 1) % n].n; const L = Math.hypot(net.px[b] - net.px[a], net.py[b] - net.py[a]); if (L < 1e-6) continue;
      const kind = l[i].other === OUT ? 2 : 1; const n0 = nrm[i], np = nrm[(i - 1 + n) % n], nn = nrm[(i + 1) % n];
      const sm = (u, w) => { const c = u[0] * w[0] + u[1] * w[1]; if (c < Math.cos(0.45)) return u; const x = u[0] + w[0], y = u[1] + w[1], m = Math.hypot(x, y); return [x / m, y / m]; };
      const na = sm(n0, np), nb = sm(n0, nn); const tt = kind === 1 ? S.segT(a, b) || [1e4, 1e4] : [0, 0]; const [ta, tb] = tt; const xa = net.px[a], ya = net.py[a], xb = net.px[b], yb = net.py[b];
      // quad (a,F) (b,F) (b,B) (a,B), wound so the face normal points outward
      push(xa, ya, ZF, na[0], na[1], 0, s, ZF, kind, ta); push(xb, yb, ZB, nb[0], nb[1], 0, s + L, ZB, kind, tb); push(xb, yb, ZF, nb[0], nb[1], 0, s + L, ZF, kind, tb);
      push(xa, ya, ZF, na[0], na[1], 0, s, ZF, kind, ta); push(xa, ya, ZB, na[0], na[1], 0, s, ZB, kind, ta); push(xb, yb, ZB, nb[0], nb[1], 0, s + L, ZB, kind, tb);
      s += L; } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('aWall', new THREE.Float32BufferAttribute(A, 2)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(K, 1)); g.setAttribute('aCut', new THREE.Float32BufferAttribute(C, 1));
  g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}

// ---------------------------------------------------------------- 6. the material
const F3 = (x) => x.toFixed(4);
const SUNO = SUN_DIR.clone().normalize();   /* the sun in the block's frame (the reveal holds the logo still): the engraving's fake shadow */
const ENG_DEPTH = 0.2;                       /* the engraving's depth (m): real on the clean logo, faked on the carved one */
const FRAG_PARS = /* glsl */`
uniform float uTime, uLogoHeat, uFinMetal; uniform sampler2D uCutTex, uEngTex, uStTex; uniform vec4 uCutRect, uPolish, uEngRect; uniform vec2 uEngT, uScanT;
varying vec3 vObj; varying vec2 vWallUV; varying float vKind; varying float vCutT; varying vec3 vAxX; varying vec3 vAxY; varying vec3 vAxZ;
float cfH(vec3 p){ p=fract(p*0.3183099+vec3(0.71,0.113,0.419)); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float cfN(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(cfH(i),cfH(i+vec3(1,0,0)),f.x),mix(cfH(i+vec3(0,1,0)),cfH(i+vec3(1,1,0)),f.x),f.y),mix(mix(cfH(i+vec3(0,0,1)),cfH(i+vec3(1,0,1)),f.x),mix(cfH(i+vec3(0,1,1)),cfH(i+vec3(1,1,1)),f.x),f.y),f.z); }
float cfF(vec3 p){ return 0.5*cfN(p)+0.27*cfN(p*2.03+3.1)+0.15*cfN(p*4.07+7.7)+0.08*cfN(p*8.11+1.3); }
vec2 cfH2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(0.1031,0.1030,0.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
vec4 cfVor(vec2 x){ vec2 n=floor(x), f=fract(x); float md=9.0, id=0.0; vec2 rr=vec2(0.0);   /* hammer dents: distance to the nearest dent centre, its id, the offset from it */
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g=vec2(float(i),float(j)); vec2 h=cfH2(n+g); vec2 r=g+0.15+0.7*h-f; float dd=dot(r,r); if(dd<md){ md=dd; id=h.y; rr=r; } }
  return vec4(sqrt(md), id, -rr); }
/* glowing steel: colour and radiance by temperature (K); white-hot ~4000, yellow ~2200, orange ~1500, dull red ~900, dark below ~750 */
vec3 cfBody(float T){ float k=max(T-650.0,0.0)/1300.0;
  vec3 c=mix(vec3(1.0,0.10,0.015),vec3(1.0,0.36,0.07),smoothstep(0.1,0.5,k)); c=mix(c,vec3(1.0,0.66,0.30),smoothstep(0.5,1.2,k)); c=mix(c,vec3(1.0,0.9,0.76),smoothstep(1.2,2.4,k));
  return c*(4.0*k*k/(1.0+0.35*k*k)); }
/* the kerf behind the spot (s): white at the spot, yellow ~0.1 s, orange ~0.25 s, dull red ~0.6 s, dark by ~1.5 s (Fable r1 M1) */
float cfTempK(float age){ return age<0.0 ? 0.0 : 700.0+3300.0*exp(-age/0.12)+500.0*exp(-age/0.45); }
vec3 cfTemper(float d){ /* steel's heat tint by distance from the heat: dark oxide, blue, purple, bronze, straw, bare */
  vec3 c=vec3(0.42,0.44,0.52); c=mix(c,vec3(0.42,0.56,1.05),smoothstep(0.025,0.05,d)); c=mix(c,vec3(0.78,0.5,0.95),smoothstep(0.06,0.09,d)); c=mix(c,vec3(1.05,0.72,0.48),smoothstep(0.10,0.14,d));
  c=mix(c,vec3(1.12,0.98,0.66),smoothstep(0.15,0.2,d)); return mix(c,vec3(1.0),smoothstep(0.22,0.32,d)); }
/* the stencil atlas (metres, 100 x 50): front 0-80 x 20-50, top 0-80 x 10-20, bottom 0-80 x 0-10, +x side 80-90 x 20-50, -x side
   90-100 x 20-50; each face as seen from outside. ok = 0 where there is no paint surface. */
vec2 cfStA(vec3 P, float kind, out float ok){ ok=0.0; vec2 a=vec2(0.0);
  if(kind<0.5){ if(P.z>${F3(ZF - 0.02)}){ a=vec2(P.x+40.0,P.y+35.0); ok=1.0; } }
  else if(kind>1.5 && kind<2.5){
    if(P.y>${F3(V1 - 0.02)}){ a=vec2(P.x+40.0,15.0-P.z); ok=1.0; } else if(P.y<${F3(-V1 + 0.02)}){ a=vec2(P.x+40.0,5.0+P.z); ok=1.0; }
    else if(P.x>${F3(U1 - 0.02)}){ a=vec2(85.0-P.z,P.y+35.0); ok=1.0; } else if(P.x<${F3(-U1 + 0.02)}){ a=vec2(95.0+P.z,P.y+35.0); ok=1.0; } }
  return a; }
/* worn, partly scorched industrial paint (white / amber / black) from the atlas over the steel */
void cfPaint(vec2 a, float scorch, float scr, inout vec3 col, inout float rough, inout float metal, inout vec2 aniso, inout float hgt){
  vec3 st=texture2D(uStTex,a*vec2(0.01,0.02)).rgb; float s=st.r+st.g+st.b; if(s<0.004) return;
  /* v3b wear that never eats a whole letter: only small chips inside the strokes (~8%, <= 0.2 m), the edges eroded (where the atlas
     coverage is partial) by a noisy threshold, and broad fading (75-100%) */
  float wn=0.6*cfN(vec3(a*6.0,17.0))+0.4*cfN(vec3(a*18.0,3.0));
  float keep=smoothstep(0.27,0.29,wn)*(0.75+0.25*smoothstep(0.3,0.7,cfN(vec3(a*0.5,8.0))));
  float er=cfN(vec3(a*9.0,11.0)); float cov=smoothstep(0.08+0.3*er,0.16+0.3*er,clamp(s,0.0,1.0));
  float p=cov*keep*(1.0-0.85*scr);
  vec3 pc=(st.r*vec3(0.66,0.645,0.6)+st.g*vec3(0.78,0.42,0.06)+st.b*vec3(0.03))/s;
  float soot=max(smoothstep(0.5,0.85,cfN(vec3(a*0.35,21.0))+0.25*cfN(vec3(a*2.0,5.0))),scorch);
  pc=mix(pc,vec3(0.05,0.04,0.035),0.85*soot*soot); pc*=0.9+0.1*cfN(vec3(a*6.0,9.0));
  col=mix(col,pc,p); rough=mix(rough,0.6+0.2*soot,p); metal=mix(metal,0.0,p); aniso*=1.0-p; hgt+=0.0008*p; }
vec3 cfBump(vec3 sp, vec3 sn, float h){ vec3 dx=dFdx(sp), dy=dFdy(sp); vec3 r1=cross(dy,sn), r2=cross(sn,dx); float det=dot(dx,r1); float hx=dFdx(h), hy=dFdy(h); vec3 g=sign(det)*(hx*r1+hy*r2); return normalize(abs(det)*sn-g); }
`;
// kinds: 0 cap (face/back), 1 cut wall, 2 the block's raw outer side, 3 polished bevel (clean logo), 4 engraved groove (clean logo)
const FRAG_SURF = /* glsl */`
  vec3 P=vObj; float fw=max(length(fwidth(P)),1e-4); float fine=1.0-smoothstep(0.012,0.06,fw);
  vec2 Q=vKind<0.5 ? P.xy : vec2(vWallUV.x,P.z);
  /* v3 raw skin: hot-rolled, forged gunmetal at 80 m scale. Bare steel albedo ~0.33 with a cold blue cast; its large-scale variation
     is <= 5% and the roughness is near-constant at large scale (no cloud blotches, Fable v2). Rolled along x: hairlines along x, so the
     anisotropic lobe stretches the sun's highlight across them into a long streak that slides with the camera. Mill scale: blue-black
     oxide islands (~18% coverage, three scales, domain-warped) with crisp, flaking edges and a bright bare-steel rim where it flaked.
     Hammer dents (two scales, ~1 cm deep: raking light only), pits, fine scratches, worn bright edges. */
  float lo=cfN(P*0.04+3.0), mid=cfN(P*0.31+vec3(7.0,1.0,3.0)), grain=cfN(P*17.0);
  float mfw=max(fwidth(Q.y),1e-4); float mill=0.35*cfN(vec3(Q.x*0.03,Q.y*1.6,3.0))+0.4*mix(cfN(vec3(Q.x*0.05,Q.y*7.0,3.0)),0.5,smoothstep(0.03,0.08,mfw))+0.25*mix(cfN(vec3(Q.x*0.12,Q.y*29.0,8.0)),0.5,smoothstep(0.008,0.025,mfw));   /* lines along x (on the walls: along their run); the fine ones fade before they alias */
  /* v3c (Fable: "urban camouflage"): the islands at a third of their old size (all frequencies x3, the warp scaled with them); the finest
     octave and the jagged edge fade to their mean before they alias at 80-160 m */
  float mfq=max(length(fwidth(Q)),1e-4);
  vec2 wq=Q+(vec2(cfN(vec3(Q*1.2,2.0)),cfN(vec3(Q*1.2,9.0)))-0.5)*0.55;
  float msF=0.45*cfN(vec3(wq*vec2(0.9,1.65),1.0))+0.35*cfN(vec3(wq*vec2(3.3,5.1),4.0))+0.2*mix(cfN(vec3(wq*vec2(10.8,15.0),6.0)),0.5,smoothstep(0.02,0.07,mfq));
  msF+=0.06*mix(cfN(vec3(Q*20.0,5.0))-0.5,0.0,smoothstep(0.015,0.05,mfq))+0.035*mix(cfN(vec3(Q*60.0,2.0))-0.5,0.0,smoothstep(0.006,0.02,mfq));   /* the flaking, jagged edge */
  float maa=max(fwidth(msF),1e-4);
  float mth=0.705+0.16*(cfN(vec3(Q*vec2(0.05,0.11),23.0))-0.5);   /* v3c: ~8% coverage, clustered: the threshold wanders at 10-20 m scale */
  float oxide=smoothstep(mth-maa,mth+maa,msF); float rim=smoothstep(mth-0.025-maa,mth-0.025+maa,msF)*(1.0-oxide);
  vec4 dA=cfVor(Q*0.55), dB=cfVor(Q*1.9+vec2(5.0,3.0));
  float dent=0.012*pow(1.0-smoothstep(0.0,0.62,dA.x),2.0)*(0.4+0.6*dA.y)+0.004*pow(1.0-smoothstep(0.0,0.6,dB.x),2.0)*dB.y;
  float pit=smoothstep(0.86,0.95,cfN(vec3(Q*11.0,4.0)))*fine;
  float scr=fine*max(smoothstep(0.9,0.97,cfN(vec3(dot(Q,vec2(0.94,0.34))*0.9,dot(Q,vec2(-0.34,0.94))*40.0,2.0))),smoothstep(0.9,0.97,cfN(vec3(dot(Q,vec2(0.5,-0.87))*0.9,dot(Q,vec2(0.87,0.5))*40.0,5.0))));
  /* v3c rolling streaks: long soft bands along the rolling direction (x; on the walls along their run), 0.5-2 m tall, 30-80 m long:
     a few % of albedo and a little roughness, so the sun's streak breaks into lanes */
  float rs=0.6*cfN(vec3(Q.x*0.018,Q.y*0.85,13.0))+0.4*cfN(vec3(Q.x*0.04,Q.y*2.3,17.0)); float rsB=smoothstep(0.35,0.75,rs);
  vec3 bare=vec3(0.30,0.322,0.365)*(1.0+0.045*(lo-0.5)*2.0+0.02*(mid-0.5)*2.0)*(0.985+0.03*mill)*(0.955+0.09*rsB);
  /* v3c: the scale is a dark blue-grey film, not black (contrast against the bare steel ~2:1 instead of ~4:1), its flaked rim subtler */
  vec3 sCol=mix(bare,vec3(0.215,0.23,0.275)*(0.92+0.16*mid),oxide); sCol=mix(sCol,vec3(0.46,0.47,0.5),0.45*rim); sCol*=1.0-0.3*pit; sCol=mix(sCol,vec3(0.62,0.63,0.66),scr*0.6);
  float sMetal=mix(0.72,0.5,oxide);   /* v3 r1 (the producer: "very flat"): forged, scaled steel is half dielectric: its faces shade by the sun's angle instead of mirroring black space (fresh cuts and the polished logo stay metal 1) */
  float sRough=0.32+0.03*(mid-0.5)+0.05*(mill-0.5)+0.05*(grain-0.5)*fine-0.045*(rsB-0.5); sRough=mix(sRough,0.4+0.08*(grain-0.5),oxide); sRough=mix(sRough,0.22,rim); sRough+=0.12*pit-0.12*scr; sRough=clamp(sRough,0.12,0.75);
  float sHeight=-dent+0.0006*grain*fine-0.002*pit+0.0012*oxide;   /* the scale stands ~1 mm proud */
  vec2 sTilt=(vec2(cfN(vec3(Q*0.12,1.0)),cfN(vec3(Q*0.12,7.0)))-0.5)*0.02;
  vec3 sEmit=vec3(0.0); vec2 sAniso=vec2(0.0,0.25*(1.0-oxide));   /* tangent frame (caps: x, y): the lobe stretched along y = brushed along x */ vec3 sFilDir=vec3(0.0,0.0,1.0); float sFilA=0.0; float sBox=0.0; vec3 sBoxN=vec3(0.0,0.0,1.0);
  if(vKind<0.5 || (vKind>1.5 && vKind<2.5)){ /* the slab's outer edges are rounded (r 0.35 m), worn to bare steel: bright lines along the silhouette */
    vec3 bm=max(abs(P)-vec3(${F3(U1 - 0.35)},${F3(V1 - 0.35)},${F3(ZF - 0.35)}),0.0);
    if(bm.x*bm.y+bm.x*bm.z+bm.y*bm.z>0.0){ vec3 n=sign(P)*bm; sBoxN=vAxX*n.x+vAxY*n.y+vAxZ*n.z; sBox=1.0;
      float wr=smoothstep(0.35,0.55,cfN(P*3.0+2.0)); sCol=mix(sCol,vec3(0.7,0.71,0.73)*(0.9+0.1*grain),0.85*wr+0.15); sRough=mix(sRough,0.14,0.85*wr+0.15); sMetal=1.0; sAniso=vec2(0.0); } }
  float sTint=0.0; float sIblA=0.0;
#ifndef ASHEN_CLEAN
  if(vKind<0.5 || (vKind>1.5 && vKind<2.5)){ /* v3c edge heat tint (from the forge): temper colours along the slab's edges, blue at the edge,
     purple, bronze, straw ~1-3 m in, reaching further at the corners; the band's width wanders (noise), the tint is a multiplier */
    vec3 ed=vec3(${F3(U1)},${F3(V1)},${F3(ZF)})-abs(P); float e0=min(ed.x,min(ed.y,ed.z)), e2=max(ed.x,max(ed.y,ed.z)); float e1=ed.x+ed.y+ed.z-e0-e2;
    float hw=(2.2+1.6*cfN(vec3(P*0.09+4.0)))*(1.0+1.2*exp(-e2/5.0));
    float hd=e1/hw+0.3*(cfN(vec3(P*0.6+1.0))-0.5)+0.25*(cfN(vec3(P*0.15+6.0))-0.5); float hk=1.0-smoothstep(0.75,1.0,hd);
    if(hk>0.0){ vec3 tc=cfTemper(0.05+0.27*clamp(hd,0.0,1.0)); sCol=mix(sCol,sCol*tc*mix(1.3,1.05,oxide),0.65*hk); } }
  if(vKind>1.5 && vKind<2.5){ float ok; vec2 sa=cfStA(P,2.0,ok); if(ok>0.5) cfPaint(sa,0.0,scr,sCol,sRough,sMetal,sAniso,sHeight); }   /* stencils on the top, bottom and sides */
#endif
  if(vKind>0.5 && vKind<1.5){ /* a fresh laser-cut face: bright steel, drag striations along the depth that lag back towards the exit,
                                  straw/blue heat tint near the face it entered, glowing while fresh */
    /* v3: finer, brighter striations (three octaves, the finest fade with distance), crisp temper bands in the first ~0.5 m below the
       face (straw, bronze, purple, blue), a row of dross beads along the exit edge */
    float deF=${F3(ZF)}-P.z, deB=P.z-(${F3(ZB)}); float u=vWallUV.x+0.035*deF*deF;
    float wfw=max(fwidth(u),1e-4); float f2=1.0-smoothstep(0.004,0.012,wfw), f3=1.0-smoothstep(0.0015,0.005,wfw);
    float st=0.45*cfN(vec3(u*40.0,P.z*0.25,1.7))+0.35*mix(0.5,cfN(vec3(u*140.0,P.z*0.5,3.1)),f2)+0.2*mix(0.5,cfN(vec3(u*420.0,P.z*1.1,6.3)),f3);
    float bw=deF*1.9+0.06*cfN(vec3(vWallUV.x*0.7,deF*3.0,4.0));
    vec3 tmp=cfTemper(0.32-clamp(bw,0.0,1.0)*0.3); float tint=1.0-smoothstep(0.3,0.55,deF);
    sCol=vec3(0.8,0.805,0.82)*(0.86+0.22*st)*mix(vec3(1.0),tmp,0.8*tint);
    sRough=0.12+0.12*st+0.08*smoothstep(4.0,10.0,deF); sHeight=(st-0.5)*0.0012*fine; sAniso=vec2(0.65,0.0); sTilt=vec2(0.0); sMetal=1.0; sIblA=1.0;
    vec4 db=cfVor(vec2(vWallUV.x*5.0,deB*5.0)); float bead=(1.0-smoothstep(0.12,0.32,db.x))*(1.0-smoothstep(0.05,0.16+0.06*db.y,deB));
    sCol=mix(sCol,vec3(0.11,0.1,0.1)*(0.8+0.4*db.y),bead); sRough=mix(sRough,0.55,bead); sHeight+=0.02*bead*(1.0-smoothstep(0.0,0.32,db.x)); sAniso*=1.0-bead;
    float age=uTime-vCutT; if(vCutT<1e3 && age>=0.0) sEmit+=cfBody(cfTempK(age*0.9))*0.5*(0.45+0.55*exp(-deF/2.0))+cfBody(cfTempK(age*0.55))*0.6*bead;
  } else if(vKind<0.5){ /* a cap (the face or the back): the kerf, its glow, the heat tint it leaves */
#ifndef ASHEN_CLEAN
    vec2 cuv=(P.xy-uCutRect.xy)*uCutRect.zw; vec4 cm=texture2D(uCutTex,cuv); float d=cm.r, tc=cm.g, age=uTime-tc; bool cut=tc<3e4 && age>=0.0;
    if(cut){ float hz=1.0-smoothstep(0.0,0.5,d); sCol=mix(sCol,sCol*cfTemper(0.05+d*0.3)*1.5,0.5*hz); float groove=1.0-smoothstep(0.03,0.07,d); sCol*=1.0-0.85*groove; sRough=mix(sRough,0.75,groove);
      sEmit+=cfBody(cfTempK(age))*exp(-d/0.045)+0.08*cfBody(cfTempK(age*0.8))*exp(-d/0.12); }
    /* scale stencils on the crust (they fall away with the slabs); the paint near a cut is scorched */
    { float ok; vec2 sa=cfStA(P,0.0,ok); if(ok>0.5) cfPaint(sa,cut ? 1.0-smoothstep(0.25,1.4,d) : 0.0,scr,sCol,sRough,sMetal,sAniso,sHeight); }
    /* the targeting scan (uScanT = film seconds t0, t1): a cyan-white line sweeps the face from u -40 to +40; behind it the cut outlines
       glow faint cyan-white (4 cm, flickering), fade over 2 s after the sweep, and vanish where the real cut has passed */
    if(uTime>uScanT.x-0.25 && uTime<uScanT.y+2.6 && P.z>${F3(ZF - 0.05)}){
      float k=(uTime-uScanT.x)/max(uScanT.y-uScanT.x,1e-3); float xs=-40.0+80.0*k; float dx=P.x-xs;
      float on=step(0.0,k)*step(k,1.0)+(1.0-step(0.0,k))*smoothstep(-0.12,0.0,k*0.5)+step(1.0,k)*(1.0-smoothstep(1.0,1.05,k));
      float lw=max(0.05,fw*1.2);
      sEmit+=vec3(0.62,0.93,1.0)*on*(7.0*(0.05/lw)*exp(-abs(dx)/lw)+0.35*exp(-abs(dx)/0.9)+0.12*exp(-max(-dx,0.0)/3.0)*step(dx,0.0))*(0.9+0.2*cfN(vec3(P.y*2.0,uTime*30.0,1.0)));
      float passed=k>=1.0 ? 1.0 : smoothstep(0.0,0.35,-dx);
      float fade=1.0-smoothstep(uScanT.y,uScanT.y+2.0,uTime);
      float hw=max(0.02,fw*0.7); float ln=(1.0-smoothstep(hw*0.6,hw*1.25,d))*(0.02/hw);
      float fl=0.82+0.18*cfN(vec3(P.x*0.6,P.y*0.6,uTime*16.0))+0.1*step(0.93,cfN(vec3(P.xy*0.2,uTime*9.0)));
      sEmit+=vec3(0.62,0.95,1.0)*1.5*ln*passed*fade*fl*step(uTime,tc); }
#else
    float d=10.0; bool cut=false;
#endif
#ifdef ASHEN_LOGO
    if(P.z>${F3(ZF - 0.05)}){
      /* the polishing sweep: a crisp wipe line; behind it brushed bright steel (hairlines along x; the emblem spun) */
#ifdef ASHEN_CLEAN
      float dtp=10.0, pol=1.0;
#else
      float tp=mix(uPolish.x,uPolish.y,clamp((P.x-uPolish.z)/(uPolish.w-uPolish.z),0.0,1.0)); float dtp=uTime-tp; float pol=smoothstep(0.0,0.012,dtp);
#endif
      vec2 ec=P.xy-vec2(${F3(EMBLEM.cx)},${F3(EMBLEM.cy)}); float er=length(ec); float emb=1.0-step(${F3(EMBLEM.rOut + 0.2)},er);
      float hair=mix(cfN(vec3(P.x*0.8,P.y*70.0,0.3)),cfN(vec3(er*70.0,0.3,1.1)),emb); float wav=cfF(P*0.18+1.0);
      /* v3 satin brushed steel, neutral silver: hairlines along x, so the lobe stretches along y and a moving light draws a broad
         vertical band that crosses the letters (the emblem spun: its band swings round the ring) */
      vec3 pc=vec3(0.62)*(0.95+0.07*hair);
      sCol=mix(sCol,pc,pol); sRough=mix(sRough,0.2+0.04*hair+0.02*wav,pol); sHeight=mix(sHeight,0.012*wav+0.0003*hair*fine,pol);
      sAniso=mix(sAniso,mix(vec2(0.0,0.3),0.4*ec/max(er,1e-3),emb),pol); sTilt*=1.0-pol; sMetal=mix(sMetal,1.0,pol); sIblA=0.2*pol;   /* v3b: a low env bend, so the face sits darker and the sweep's band pops */
      sEmit+=cfBody(3300.0)*0.3*exp(-abs(dtp)/0.005)*step(-0.03,dtp)+cfBody(1250.0)*0.25*exp(-max(dtp,0.0)/0.08)*step(0.0,dtp);
#ifndef ASHEN_CLEAN
      /* a polished edge is rounded: the outline catches the sun */
      if(cut && pol>0.0 && d<0.24){ float ex=0.05*uCutRect.z, ey=0.05*uCutRect.w;
        float gx=texture2D(uCutTex,cuv+vec2(ex,0.0)).r-texture2D(uCutTex,cuv-vec2(ex,0.0)).r, gy=texture2D(uCutTex,cuv+vec2(0.0,ey)).r-texture2D(uCutTex,cuv-vec2(0.0,ey)).r;
        vec2 o=-normalize(vec2(gx,gy)+1e-6); sFilDir=normalize(vAxX*o.x+vAxY*o.y); sFilA=0.785*(1.0-d/0.24)*pol; }
      /* the engraving (faked depth: walls from the mask's gradient, the floor dark and shadowed by the rim on the sun side), hot only
         just behind the spot */
      vec2 euv=(P.xy-uEngRect.xy)*uEngRect.zw;
      if(euv.x>0.0 && euv.x<1.0 && euv.y>0.0 && euv.y<1.0){ float m=texture2D(uEngTex,euv).r; float te=mix(uEngT.x,uEngT.y,euv.x);
        if(uTime>te && m>0.01){ vec2 ex=vec2(0.015*uEngRect.z,0.0), ey=vec2(0.0,0.015*uEngRect.w);
          vec2 g=vec2(texture2D(uEngTex,euv+ex).r-texture2D(uEngTex,euv-ex).r, texture2D(uEngTex,euv+ey).r-texture2D(uEngTex,euv-ey).r);
          float wall=smoothstep(0.04,0.3,length(g)); float lit=texture2D(uEngTex,euv+vec2(${F3(SUNO.x / SUNO.z * ENG_DEPTH)}*uEngRect.z,${F3(SUNO.y / SUNO.z * ENG_DEPTH)}*uEngRect.w)).r;
          float shade=smoothstep(0.3,0.8,lit);
          vec2 gd0=normalize(g+1e-6); float sunSide=clamp(0.5-0.5*dot(gd0,normalize(vec2(${F3(SUNO.x)},${F3(SUNO.y)}))),0.0,1.0);   /* the wall that faces the sun */
          sCol=mix(sCol,mix(vec3(0.03)*(0.4+0.6*shade),vec3(0.75),wall*sunSide),m); sRough=mix(sRough,mix(0.9,0.2,wall*sunSide),m); sAniso*=1.0-m;
          if(wall>0.0){ vec2 gd=normalize(g+1e-6); sFilDir=normalize(vAxX*gd.x+vAxY*gd.y); sFilA=1.0*wall*m; }
          sEmit+=cfBody(cfTempK((uTime-te)*0.8))*m*0.9; } }
#endif
    }
#endif
  } else if(vKind>2.5 && vKind<3.5){ /* the clean logo's polished bevel: it catches the sun along every edge */
    sCol=vec3(0.86); sRough=0.065; sHeight=0.0; sAniso=vec2(0.0); sTilt=vec2(0.0); sMetal=1.0;   /* v3: mirror-polished chamfer: a moving light races along it as a thin bright line */
  } else if(vKind>3.5){ /* the engraved groove (Fable r2 N2): a near-black floor; bright polished walls (the sun-side one catches the light) */
    float flo=step(P.z,${F3(ZF - ENG_DEPTH + 0.002)});
    sCol=mix(vec3(0.8),vec3(0.012),flo); sRough=mix(0.12,0.95,flo); sMetal=mix(1.0,0.0,flo); sHeight=0.0; sAniso=vec2(0.0); sTilt=vec2(0.0);
  }
#ifdef ASHEN_LOGO
#ifndef ASHEN_CLEAN
  if(vKind>0.5 && vKind<1.5){ /* the rounded polished edge, seen on the wall side */
    float tpw=mix(uPolish.x,uPolish.y,clamp((P.x-uPolish.z)/(uPolish.w-uPolish.z),0.0,1.0)); float polw=smoothstep(0.0,0.012,uTime-tpw); float deF=${F3(ZF)}-P.z;
    if(polw>0.0 && deF<0.24){ sFilDir=normalize(vAxZ); sFilA=0.785*(1.0-deF/0.24)*polw; } }
#endif
  /* the black hole's tide (Fable r1 B1): a subtle dull-red glow, the edges first; it never repaints the metal */
  if(uLogoHeat>0.0){ float edge=vKind>2.5 && vKind<3.5 ? 0.8 : vKind>0.5 ? 0.35 : 0.06; float fl=0.85+0.3*cfN(P*0.5+vec3(uTime*2.0)); float h=uLogoHeat;
    sEmit+=vec3(1.0,0.08,0.012)*(0.1*h+0.4*h*h)*edge*fl; }
#endif
  diffuseColor.rgb=sCol;
`;
function blockMaterial(U, isLogo, clean = false) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.5, envMapIntensity: 1.0, anisotropy: 1 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    /* FAILURE_MODES 220: every token replaced below must exist in the r170 template (includes are expanded first where we edit inside them) */
    const LP = THREE.ShaderChunk.lights_physical_fragment; const LP_TOK = 'vec2 anisotropyV = anisotropyVector;';
    const LM_TOK = 'material.anisotropyB, material.anisotropy );'; if (!THREE.ShaderChunk.lights_fragment_maps.includes(LM_TOK) || !sh.fragmentShader.includes('#include <lights_fragment_maps>')) console.error('monolith shader: token missing', LM_TOK);
    const need = [[sh.vertexShader, ['#include <common>', '#include <begin_vertex>']], [sh.fragmentShader, ['#include <common>', '#include <color_fragment>', '#include <roughnessmap_fragment>', '#include <metalnessmap_fragment>', '#include <normal_fragment_maps>', '#include <emissivemap_fragment>', '#include <lights_physical_fragment>', '#include <opaque_fragment>']], [LP, [LP_TOK]]];
    for (const [src, toks] of need) for (const k of toks) if (!src.includes(k)) console.error('monolith shader: token missing', k);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; attribute vec2 aWall; attribute float aKind; attribute float aCut;\nvarying vec3 vObj; varying vec2 vWallUV; varying float vKind; varying float vCutT; varying vec3 vAxX; varying vec3 vAxY; varying vec3 vAxZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vObj = position; vWallUV = aWall; vKind = aKind; vCutT = aCut;\n  vAxX = normalize(normalMatrix * vec3(1.0, 0.0, 0.0)); vAxY = normalize(normalMatrix * vec3(0.0, 1.0, 0.0)); vAxZ = normalize(normalMatrix * vec3(0.0, 0.0, 1.0));\n  if (aKind > 0.5 && aKind < 1.5 && uTime < aCut) transformed.z = 0.0;   /* Fable r2 N1: an uncut seam\'s wall folds to the slab\'s mid-plane (an edge-on wall at the face tied in depth with the caps, ~0.6 m depth resolution at 1 km, and drew the logo before any cut) */');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_SURF)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(sRough, 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', '#ifdef ASHEN_CLEAN\n  sMetal = min(sMetal, uFinMetal);   /* v3 Fable r2: backlit by the sun and the disk at the hit, a mirror shows black; part dielectric takes the front fill */\n#endif\n  float metalnessFactor = sMetal;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  if (sBox > 0.5) normal = normalize(sBoxN);\n  normal = cfBump(-vViewPosition, normal, sHeight);\n  normal = normalize(normal + tbn[0] * sTilt.x + tbn[1] * sTilt.y);\n  if (sFilA > 0.0) normal = normalize(cos(sFilA) * normal + sin(sFilA) * sFilDir);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += sEmit;')
      .replace('#include <lights_physical_fragment>', LP.replace(LP_TOK, 'vec2 anisotropyV = sAniso;   /* per-fragment brushing direction (tangent space: caps x,y; walls run,depth) */'))
      /* v3: three's anisotropic IBL bends the lookup normal along the stretch, which on the raw face pulled the space env's sun glow
         over the whole slab (a bright silver billboard in the MASTER). The env lookup uses sIblA x the anisotropy: 0 on the raw skin
         (the stretched streak comes from the sun itself), 1 on the polished logo and the fresh cut walls */
      .replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace(LM_TOK, 'material.anisotropyB, material.anisotropy * sIblA );'))
      /* v3: the clean logo stays neutral silver under cool lights (no navy cast in the black hole's light): a cool cast in the reflected
         light is pulled towards grey; warm light (the disk's key) passes */
      .replace('#include <opaque_fragment>', '#ifdef ASHEN_CLEAN\n  { vec3 rf=outgoingLight-totalEmissiveRadiance; float l=dot(rf,vec3(0.2126,0.7152,0.0722)); float cool=clamp((rf.b-rf.r)/max(l,1e-5),0.0,1.0); rf=mix(rf,vec3(l),clamp(cool*2.0,0.0,0.85)); outgoingLight=rf+totalEmissiveRadiance; }\n#endif\n#include <opaque_fragment>');
    m.userData.compiled = sh;
  };
  if (isLogo) m.defines = Object.assign({}, m.defines, { ASHEN_LOGO: '' }, clean ? { ASHEN_CLEAN: '' } : {});   /* keep STANDARD/PHYSICAL: replacing the defines object drops them */
  m.customProgramCacheKey = () => 'ashen-block-' + (isLogo ? (clean ? 'clean' : 'logo') : 'piece');
  return m;
}

// ---------------------------------------------------------------- 7. the tagline: "by Claude.ai" from the font's own outlines
// One set of glyph outlines (DejaVu Sans Bold through three's TTFLoader) gives both the carved logo's mask (canvas) and the clean
// logo's real recess, so the two coincide. Em size = ENGRAVE.height; the ink is centred on (ENGRAVE.cx, ENGRAVE.cy).
async function tagline() {
  const json = await new Promise((ok, no) => new TTFLoader().load('../../assets/fonts/DejaVuSans-Bold.ttf', ok, undefined, no));
  const font = new Font(json); const shapes = font.generateShapes(ENGRAVE.text, ENGRAVE.height * 0.72);   /* TTFLoader: 1 em = 1.389 size units */
  const polys = shapes.map((s) => { const { shape, holes } = s.extractPoints(8); return { outer: shape, holes }; });
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of polys) for (const q of p.outer) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
  const dx = ENGRAVE.cx - (x0 + x1) / 2, dy = ENGRAVE.cy - (y0 + y1) / 2;
  const fix = (pts, ccw) => { const v = pts.map((q) => new THREE.Vector2(q.x + dx, q.y + dy)); if (v.length > 2 && v[0].equals(v[v.length - 1])) v.pop(); if (THREE.ShapeUtils.isClockWise(v) === ccw) v.reverse(); return v; };
  const glyphs = polys.map((p) => ({ outer: fix(p.outer, true), holes: p.holes.map((h) => fix(h, false)) }));
  const X0 = x0 + dx, X1 = x1 + dx, Y0 = y0 + dy, Y1 = y1 + dy;
  // the mask for the carved logo (soft edges: the fake groove walls come from its gradient)
  const pxm = 110, pad = 0.3, w = X1 - X0 + 2 * pad, h = Y1 - Y0 + 2 * pad; const c = document.createElement('canvas'); c.width = Math.ceil(w * pxm); c.height = Math.ceil(h * pxm); const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.filter = 'blur(1.2px)'; g.fillStyle = '#fff';
  const u0 = X0 - pad, v0 = Y0 - pad; const X = (q) => (q.x - u0) * pxm, Y = (q) => (v0 + h - q.y) * pxm;
  for (const gl of glyphs) { g.beginPath(); for (const ring of [gl.outer, ...gl.holes]) { ring.forEach((q, i) => (i ? g.lineTo(X(q), Y(q)) : g.moveTo(X(q), Y(q)))); g.closePath(); } g.fill('evenodd'); }
  const tex = new THREE.CanvasTexture(c); tex.flipY = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 8;
  return { glyphs, tex, rect: new THREE.Vector4(u0, v0, 1 / w, 1 / h), x0: X0, x1: X1 };
}

// ---------------------------------------------------------------- 8. the clean logo (Fable r1 B3)
// The same logo from the layout's vector outlines (glyph polygons, the emblem's circles and triangles, the plinth), extruded through
// the slab's full depth with a rounded bevel (3 rings) front and back, the tagline sunk ENG_DEPTH into the plinth with real walls and
// floor. Same frame, depth and position as the carved logo: film.js swaps carved -> clean on the cut at b80.
function cleanLogoGeometry(tag, { b = 0.2, segs = 4 } = {}) {   /* v3: a wider mirror chamfer (0.2 m, 4 rings): the racing glint reads at the hero distance */
  const P = [], N = [], A = [], K = [], C = [], UV = [];
  const push = (x, y, z, nx, ny, nz, s, w, k, u, v) => { P.push(x, y, z); N.push(nx, ny, nz); A.push(s, w); K.push(k); C.push(-1e4); UV.push(u, v); };   /* v3: long cut (-1e4), so the vertex shader never folds the clean logo's walls flat (they had no depth: see-through gaps at oblique angles) */
  const V2 = (p) => new THREE.Vector2(p[0], p[1]);
  const orient = (v, ccw) => (THREE.ShapeUtils.isClockWise(v) === ccw ? v.slice().reverse() : v);
  const circle = (r, n = 192) => Array.from({ length: n }, (_, k) => new THREE.Vector2(EMBLEM.cx + r * Math.cos(2 * Math.PI * k / n), EMBLEM.cy + r * Math.sin(2 * Math.PI * k / n)));
  // inset a contour towards its solid side (the left of its direction) by d (mitred, clamped)
  const inset = (v, d) => v.map((p, i) => { const a = v[(i - 1 + v.length) % v.length], c = v[(i + 1) % v.length];
    const e1 = p.clone().sub(a).normalize(), e2 = c.clone().sub(p).normalize(); const n1 = new THREE.Vector2(-e1.y, e1.x), n2 = new THREE.Vector2(-e2.y, e2.x);
    const m = n1.clone().add(n2); const ml = m.length(); if (ml < 1e-6) return p.clone().addScaledVector(n1, d); m.divideScalar(ml); return p.clone().addScaledVector(m, d / Math.max(m.dot(n1), 0.35)); });
  const segNormals = (v) => v.map((p, i) => { const q = v[(i + 1) % v.length]; const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1; return [dy / L, -dx / L]; });   /* outward (right) */
  const sm = (u, w) => { const c = u[0] * w[0] + u[1] * w[1]; if (c < Math.cos(0.45)) return u; const x = u[0] + w[0], y = u[1] + w[1], m = Math.hypot(x, y); return [x / m, y / m]; };
  const cap = (outer, holes, z, up, kind) => { const all = outer.concat(...holes); const tris = THREE.ShapeUtils.triangulateShape(outer, holes);
    for (const [a, bb, c] of tris) { const pa = all[a], pb = all[bb], pc = all[c]; const ccw = (pb.x - pa.x) * (pc.y - pa.y) - (pb.y - pa.y) * (pc.x - pa.x) > 0; const [q, r] = (ccw === up) ? [pb, pc] : [pc, pb];
      for (const p of [pa, q, r]) push(p.x, p.y, z, 0, 0, up ? 1 : -1, p.x, p.y, kind, p.x, p.y); } };
  // a solid: outer contour + holes, bevelled front and back; front cap optionally with extra holes (the tagline) and islands
  const ZF2 = ZF, ZB2 = ZB;
  function solid(outer, holes, capHoles = [], capIslands = []) {
    const rings = [outer, ...holes];
    const ringAt = (v, k) => inset(v, b * (1 - Math.cos((k / segs) * Math.PI / 2)));
    for (const v of rings) { const nr = segNormals(v); const n = v.length; let s = 0;
      const R = Array.from({ length: segs + 1 }, (_, k) => ringAt(v, k));
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; const L = v[i].distanceTo(v[j]); if (L < 1e-6) continue;
        const na = sm(nr[i], nr[(i - 1 + n) % n]), nb = sm(nr[i], nr[j]);
        const quad = (pa0, pb0, za0, za1, pa1, pb1, nA0, nB0, nA1, nB1, kind, w0, w1) => {   /* (pa1,pb1) is the ring nearer the face it faces */
          const P0 = [pa1, pb0, pb1], P1 = [pa1, pa0, pb0], Z0 = [za1, za0, za1], Z1 = [za1, za0, za0], NN0 = [nA1, nB0, nB1], NN1 = [nA1, nA0, nB0], S0 = [s, s + L, s + L], S1 = [s, s, s + L];
          for (let t = 0; t < 3; t++) push(P0[t].x, P0[t].y, Z0[t], ...NN0[t], S0[t], Z0[t], kind, S0[t], Z0[t]);
          for (let t = 0; t < 3; t++) push(P1[t].x, P1[t].y, Z1[t], ...NN1[t], S1[t], Z1[t], kind, S1[t], Z1[t]); };
        // the wall, from the back ring 0 up to the front ring 0
        quad(v[i], v[j], ZB2 + b, ZF2 - b, v[i], v[j], [na[0], na[1], 0], [nb[0], nb[1], 0], [na[0], na[1], 0], [nb[0], nb[1], 0], 1);
        // the bevels: ring k -> k+1 (front: rising to the face; back: sinking to the back)
        for (let k = 0; k < segs; k++) { const t0 = (k / segs) * Math.PI / 2, t1 = ((k + 1) / segs) * Math.PI / 2;
          const nrm = (o, t, sz) => [Math.cos(t) * o[0], Math.cos(t) * o[1], sz * Math.sin(t)];
          const zf0 = ZF2 - b + b * Math.sin(t0), zf1 = ZF2 - b + b * Math.sin(t1);
          quad(R[k][i], R[k][j], zf0, zf1, R[k + 1][i], R[k + 1][j], nrm(na, t0, 1), nrm(nb, t0, 1), nrm(na, t1, 1), nrm(nb, t1, 1), 3);
          const zb0 = ZB2 + b - b * Math.sin(t0), zb1 = ZB2 + b - b * Math.sin(t1);
          quad(R[k + 1][i], R[k + 1][j], zb1, zb0, R[k][i], R[k][j], nrm(na, t1, -1), nrm(nb, t1, -1), nrm(na, t0, -1), nrm(nb, t0, -1), 3); }
        s += L; } }
    const fo = ringAt(outer, segs), fh = holes.map((h) => ringAt(h, segs));
    cap(fo, fh.concat(capHoles), ZF2, true, 0); for (const isl of capIslands) cap(isl, [], ZF2, true, 0);
    cap(fo, fh, ZB2, false, 0);
  }
  for (const L of LETTERS) solid(orient(L.outer.map(V2), true), L.holes.map((h) => orient(h.map(V2), false)));
  solid(orient(circle(EMBLEM.rOut), true), [orient(circle(EMBLEM.rIn), false)]);
  solid(orient(triPts(EMBLEM.triOut).map(V2), true), [orient(triPts(EMBLEM.triIn).map(V2), false)]);
  // the plinth, with the tagline sunk into its face: the glyphs' outer contours are holes in the face, their counters islands
  solid(orient(PLINTH_POLY.map(V2), true), [], tag.glyphs.map((g) => g.outer), tag.glyphs.flatMap((g) => g.holes.map((h) => h.slice().reverse())));
  const zE = ZF - ENG_DEPTH;
  for (const gl of tag.glyphs) {
    cap(gl.outer, gl.holes, zE, true, 4);   /* the floor */
    for (const v of [gl.outer, ...gl.holes]) { const n = v.length; let s = 0;   /* the walls face into the recess (the left of each contour) */
      for (let i = 0; i < n; i++) { const p = v[i], q = v[(i + 1) % n]; const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy); if (L < 1e-6) continue; const nx = -dy / L, ny = dx / L;
        const T = [[p, ZF], [q, ZF], [q, zE], [p, ZF], [q, zE], [p, zE]];
        for (const [r, z] of T) push(r.x, r.y, z, nx, ny, 0, s, z, 4, s, z); s += L; } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('aWall', new THREE.Float32BufferAttribute(A, 2)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(K, 1)); g.setAttribute('aCut', new THREE.Float32BufferAttribute(C, 1));
  g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}

// ---------------------------------------------------------------- 8b. scale stencils (v3): industrial markings painted on the raw block
// One canvas atlas (100 x 50 m at PXM px/m; layout in the shader's cfStA): R = white paint, G = amber, B = black. Each face is drawn as
// seen from outside, in face-centred metres (front: u, v). Front markings only on the crust (outside the crust cut lines), so they fall
// away with the slabs. Original text only.
async function stencilAtlas(PXM = 28) {
  const AW = 100, AH = 50; const c = document.createElement('canvas'); c.width = AW * PXM; c.height = AH * PXM; const g = c.getContext('2d');
  let fam = 'sans-serif';
  try { const ff = new FontFace('CFStencilCond', 'url(../../assets/fonts/DejaVuSansCondensed-Bold.ttf)'); await ff.load(); document.fonts.add(ff); fam = 'CFStencilCond'; } catch (e) { console.warn('stencil font', e); }
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'lighter';
  const INK = { w: '#ff0000', a: '#00ff00', k: '#0000ff' };
  const RG = { front: [0, 20, 80, 30], top: [0, 10, 80, 10], bottom: [0, 0, 80, 10], right: [80, 20, 10, 30], left: [90, 20, 10, 30] };
  const S = 1 / 100;   /* draw in centimetres */
  const at = (r, a, b, rot = 0) => { const [x0, y0, w, h] = RG[r]; const X = (x0 + w / 2 + a) * PXM, Y = (AH - (y0 + h / 2 + b)) * PXM; const s = PXM * S, co = Math.cos(rot), si = Math.sin(rot);
    g.setTransform(s * co, -s * si, s * si, s * co, X, Y); };
  const text = (r, a, b, str, capH, ink, o = {}) => { at(r, a, b, o.rot || 0); g.font = `${Math.round(capH / 0.73 * 100)}px "${fam}"`; g.textAlign = o.align || 'left'; g.textBaseline = 'alphabetic';
    if ('letterSpacing' in g) g.letterSpacing = `${Math.round((o.sp ?? 0.1) * capH * 100)}px`;
    g.fillStyle = INK[ink]; g.shadowColor = INK[ink]; g.shadowBlur = 0.05 * PXM; g.fillText(str, 0, 0); g.shadowBlur = 0; };
  const ring = (r, a, b, R, ink, label) => { at(r, a, b); g.strokeStyle = INK[ink]; g.fillStyle = INK[ink]; g.lineWidth = R * 0.2 * 100; g.beginPath(); g.arc(0, 0, R * 100, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(0, 0, R * 0.28 * 100, 0, Math.PI * 2); g.fill();
    for (let k = 0; k < 4; k++) { const an = k * Math.PI / 2; g.save(); g.rotate(an); g.fillRect(R * 1.2 * 100, -R * 0.07 * 100, R * 0.45 * 100, R * 0.14 * 100); g.restore(); }
    if (label) text(r, a, b - R * 1.95, label, R * 0.55, ink, { align: 'center' }); };
  const chevrons = (r, a0, a1, b0, b1, p = 1.1) => { at(r, 0, 0); const k = 100; g.save(); g.beginPath(); g.rect(a0 * k, -b1 * k, (a1 - a0) * k, (b1 - b0) * k); g.clip();
    const hgt = b1 - b0; for (let x = a0 - hgt - p, i = 0; x < a1 + p; x += p / 2, i++) { g.fillStyle = INK[i % 2 ? 'k' : 'a']; g.beginPath();
      g.moveTo(x * k, -b0 * k); g.lineTo((x + p / 2) * k, -b0 * k); g.lineTo((x + p / 2 + hgt) * k, -b1 * k); g.lineTo((x + hgt) * k, -b1 * k); g.closePath(); g.fill(); } g.restore(); };
  const line = (r, a0, a1, b, w, ink) => { at(r, 0, 0); g.fillStyle = INK[ink]; g.fillRect(a0 * 100, -(b + w / 2) * 100, (a1 - a0) * 100, w * 100); };
  // the face's crust: top strip v 10.2..15, bottom strip v -15..-10.2, side strips u +-37..40
  chevrons('front', 15.5, 39.55, 13.95, 14.75);
  text('front', -35.6, 11.15, 'FORGED BLANK 01', 1.9, 'w');
  text('front', -35.6, 13.75, 'FORGED BLANK  /  GRADE AF-80  /  LINE 3', 0.55, 'w', { sp: 0.18 });
  text('front', -6.5, 11.15, 'DUPLEX 1.4462', 1.9, 'a');
  text('front', 15.5, 11.2, 'HEAT 7731-B', 1.2, 'w');
  line('front', -35.6, 12.2, 13.25, 0.12, 'w');
  text('front', -35.6, -13.55, '80 × 30 × 10 M', 1.7, 'w');
  text('front', 1.0, -13.0, 'MASS 188 400 T', 1.0, 'w', { sp: 0.14 });
  text('front', 35.6, -13.0, 'LOT 0412  /  CELL 9', 1.0, 'a', { align: 'right', sp: 0.14 });
  line('front', 1.0, 35.6, -13.75, 0.1, 'w');
  text('front', 35.6, -14.55, 'NO CUT BEFORE SCAN  ▸  KEEP CLEAR OF BEAM PATH', 0.5, 'w', { align: 'right', sp: 0.2 });
  ring('front', -38.5, 6.0, 0.9, 'w'); text('front', -38.0, -1.0, 'LIFT POINT', 0.95, 'w', { rot: Math.PI / 2, align: 'center' });
  ring('front', 38.5, 6.0, 0.9, 'w'); text('front', 38.0, -1.0, 'LIFT POINT', 0.95, 'w', { rot: -Math.PI / 2, align: 'center' });
  chevrons('front', -39.55, -37.5, -9.0, -7.2, 0.9); chevrons('front', 37.5, 39.55, -9.0, -7.2, 0.9);
  // the top (front edge at b = -5), the bottom, the sides (the front edge at a = -5 on the +x side, at a = +5 on the -x side)
  chevrons('top', 15.5, 39.55, -4.6, -3.75);
  text('top', -35.6, -1.4, 'FORGED BLANK 01  /  TOP', 2.3, 'w');
  text('top', 35.6, 1.6, 'THIS SIDE UP', 1.1, 'a', { align: 'right', sp: 0.16 });
  ring('top', 25.0, -0.6, 1.0, 'w'); ring('top', -25.0, 2.8, 1.0, 'w');
  text('top', -35.6, 3.2, 'HEAT 7731-B', 0.8, 'w');
  text('bottom', 0, -0.8, 'BLANK 01  /  UNDERSIDE', 2.0, 'w', { align: 'center' });
  for (const [r, lab] of [['right', 'SIDE B'], ['left', 'SIDE A']]) {
    chevrons(r, -4.6, 4.6, 13.7, 14.6);
    ring(r, 0, 9.0, 1.5, 'w', 'LIFT POINT');
    text(r, 0, 0.2, lab, 1.7, 'a', { align: 'center' });
    text(r, 0, -3.0, '80 × 30 × 10 M', 0.6, 'w', { align: 'center', sp: 0.15 });
    text(r, 0, -12.5, 'HEAT 7731-B', 0.7, 'w', { align: 'center' }); }
  g.setTransform(1, 0, 0, 1, 0, 0);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.NoColorSpace; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter; tex.anisotropy = 8; tex.generateMipmaps = true;
  return tex;
}

// ---------------------------------------------------------------- 9. the block
// envMap (optional): a reflection map for the block's metal instead of the scene's environment; envIntensity scales it.
export async function buildMonolith({ R = 40, envMap = null, envIntensity = 1 } = {}) {
  const t0 = performance.now();
  const L = labelBlock(R); const net = network(L); const S = schedule(L, net); const cm = cutMap(S, net); const eng = await tagline();
  setEngraveSpan(eng.x0, eng.x1);
  // the inner pieces replace the blocking list in the choreography (same fields: name, ship, b0, b1, rel)
  INNER.length = 0; S.inner.forEach((r, i) => INNER.push({ name: r.name, ship: r.ship, b0: r.b0, b1: r.b1, rel: r.rel, seed: 100 + i, rect: [r.cu - 1, r.cu + 1, r.cv - 1, r.cv + 1] }));
  setPiecePaths(S.paths); invalidateCuts();
  const U = { uTime: { value: 0 }, uLogoHeat: { value: 0 }, uFinMetal: { value: 1 }, uCutTex: { value: cm.tex }, uCutRect: { value: cm.rect }, uEngTex: { value: eng.tex }, uEngRect: { value: eng.rect },
    uEngT: { value: new THREE.Vector2(BT(ENGRAVE_PLAN.b0), BT(ENGRAVE_PLAN.b1)) }, uPolish: { value: new THREE.Vector4(BT(SWEEP_PLAN.b0), BT(SWEEP_PLAN.b1), SWEEP_PLAN.u0, SWEEP_PLAN.u1) },
    uStTex: { value: await stencilAtlas() },   /* v3: the scale stencils */
    uScanT: { value: new THREE.Vector2(1e5, 1e5 + 1.5) } };   /* v3: the targeting scan [t0, t1] (film seconds); far future = off */
  const pieceMat = blockMaterial(U, false), logoMat = blockMaterial(U, true), cleanMat = blockMaterial(U, true, true);
  if (envMap) for (const m of [pieceMat, logoMat, cleanMat]) { m.envMap = envMap; m.envMapIntensity = envIntensity; }
  const group = new THREE.Group(); group.name = 'monolith';
  const logo = new THREE.Group(); logo.name = 'logo';
  const lg = regionGeometry(net, net.loops.get(0) || [], S); const lm = new THREE.Mesh(lg, logoMat); lm.castShadow = lm.receiveShadow = true; lm.name = 'logoMesh'; lm.userData.noBatch = true; logo.add(lm);
  const cleanLogo = new THREE.Group(); cleanLogo.name = 'cleanLogo';
  const cg = cleanLogoGeometry(eng); const cmesh = new THREE.Mesh(cg, cleanMat); cmesh.castShadow = cmesh.receiveShadow = true; cmesh.name = 'cleanLogoMesh'; cmesh.userData.noBatch = true; cleanLogo.add(cmesh);
  const pieces = []; const defs = new Map([...CRUST_PIECES.map((p, i) => [p.name, Object.assign(p, { seed: i + 1, big: true })]), ...INNER.map((p) => [p.name, p])]);
  for (const r of L.regions) { if (!r || r.id === 0) continue; const def = defs.get(r.name); if (!def) continue;
    const g = regionGeometry(net, net.loops.get(r.id) || [], S); const m = new THREE.Mesh(g, pieceMat); m.castShadow = m.receiveShadow = true; m.name = 'piece_' + r.name; m.userData.noBatch = true;
    group.add(m); pieces.push({ def, mesh: m, centre: new THREE.Vector3(r.cu, r.cv, 0), region: r }); }
  const stats = { ms: Math.round(performance.now() - t0), regions: L.regions.filter(Boolean).length, inner: S.inner.length, nodes: net.N, segments: S.seg.size,
    tris: [lg, ...pieces.map((p) => p.mesh.geometry)].reduce((a, g) => a + g.attributes.position.count / 3, 0), cleanTris: cg.attributes.position.count / 3 };
  console.log('monolith', JSON.stringify(stats));
  return { group, logo, cleanLogo, pieces, U, stats, mats: [pieceMat, logoMat, cleanMat], engraveSpan: [eng.x0, eng.x1] };
}
