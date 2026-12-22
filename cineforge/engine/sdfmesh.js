// Smooth organic shapes from signed distance functions (v19).
// A body part built from separate primitives (an ellipsoid foot, a heel sphere, toe balls) shows every seam and reads as
// shapes pasted together. Here the primitives are blended with a smooth minimum into one field, and the field is meshed
// once: every vertex sits exactly on the blended surface and its normal is the field's gradient, so the shading flows
// across what used to be seams. Straps and bands are laid ON the same field (projected, then offset along the normal), so
// they hug the skin at a measured gap instead of floating or cutting in.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const sdSphere = (p, c, r) => Math.hypot(p.x - c[0], p.y - c[1], p.z - c[2]) - r;
export function sdEllipsoid(p, c, r) { // Quilez's bound: exact on the surface, good near it
  const x = (p.x - c[0]) / r[0], y = (p.y - c[1]) / r[1], z = (p.z - c[2]) / r[2]; const k0 = Math.hypot(x, y, z);
  const k1 = Math.hypot(x / r[0], y / r[1], z / r[2]); return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1; }
export function sdCapsule(p, a, b, ra, rb = ra) { // a round cone from a (radius ra) to b (radius rb)
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2]; const pax = p.x - a[0], pay = p.y - a[1], paz = p.z - a[2];
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - (ra + (rb - ra) * h); }
export const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);

export function gradient(sdf, p, e = 2e-4, out = V()) {
  const q = V(); const f = (x, y, z) => sdf(q.set(x, y, z));
  return out.set(f(p.x + e, p.y, p.z) - f(p.x - e, p.y, p.z), f(p.x, p.y + e, p.z) - f(p.x, p.y - e, p.z), f(p.x, p.y, p.z + e) - f(p.x, p.y, p.z - e)).normalize(); }

// project a point onto the surface (a few Newton steps along the gradient), then lift it `off` along the normal
export function onSurface(sdf, p, off = 0) { const q = p.clone(), n = V();
  for (let i = 0; i < 12; i++) { const d = sdf(q); gradient(sdf, q, 2e-4, n); q.addScaledVector(n, -d); if (Math.abs(d) < 1e-6) break; }
  gradient(sdf, q, 2e-4, n); return { p: q.addScaledVector(n, off), n }; }

// Mesh a star-shaped field: every direction from `center` is marched outward to the surface and refined by bisection.
// detail: icosphere subdivisions (5 = 10k vertices). Smooth normals from the field's gradient.
export function starMesh(sdf, center, { detail = 5, maxR = 0.2, step = 0.0015 } = {}) {
  let g = new THREE.IcosahedronGeometry(1, detail); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g);
  const P = g.attributes.position; const nor = new Float32Array(P.count * 3); const c = V(...center), d = V(), q = V(), n = V();
  for (let i = 0; i < P.count; i++) { d.fromBufferAttribute(P, i).normalize(); let lo = 0, hi = step;
    while (hi < maxR && sdf(q.copy(c).addScaledVector(d, hi)) < 0) { lo = hi; hi += step; }
    for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (sdf(q.copy(c).addScaledVector(d, m)) < 0) lo = m; else hi = m; }
    q.copy(c).addScaledVector(d, (lo + hi) / 2); P.setXYZ(i, q.x, q.y, q.z); gradient(sdf, q, 2e-4, n); nor.set([n.x, n.y, n.z], i * 3); }
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); return g; }

// A flat strap (a rounded rectangle in section) laid along `guide` points on the field: each point is projected onto the
// surface, the strap's inner face sits `gap` off the skin, its width runs across the path on the skin's tangent plane.
export function strapOnSurface(sdf, guide, { width = 0.007, thick = 0.0024, gap = 0.0003, samples = 48, closed = false, corner = 6 } = {}) {
  const proj = guide.map((p) => onSurface(sdf, p, 0).p); const curve = new THREE.CatmullRomCurve3(proj, closed, 'centripetal');
  const pts = curve.getSpacedPoints(samples); if (closed) pts.pop(); const n = pts.length; const ring = [];
  // the section: a rounded rectangle, corners of radius thick/2
  const half = thick / 2, hw = width / 2 - half; for (let k = 0; k <= corner; k++) { const a = -Math.PI / 2 + Math.PI * k / corner; ring.push([hw + Math.cos(a) * half, Math.sin(a) * half]); }
  for (let k = 0; k <= corner; k++) { const a = Math.PI / 2 + Math.PI * k / corner; ring.push([-hw + Math.cos(a) * half, Math.sin(a) * half]); }
  const m = ring.length; const pos = new Float32Array(n * m * 3); const idx = []; const N = V(), T = V(), B = V(), S = V();
  for (let i = 0; i < n; i++) { const s = onSurface(sdf, pts[i], 0); N.copy(s.n); const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    if (!closed && i === 0) T.subVectors(pts[1], pts[0]); else if (!closed && i === n - 1) T.subVectors(pts[n - 1], pts[n - 2]); else T.subVectors(b, a);
    T.addScaledVector(N, -T.dot(N)).normalize(); B.crossVectors(T, N).normalize(); S.copy(s.p).addScaledVector(N, gap + half);
    for (let k = 0; k < m; k++) { const [u, v] = ring[k]; pos.set([S.x + B.x * u + N.x * v, S.y + B.y * u + N.y * v, S.z + B.z * u + N.z * v], (i * m + k) * 3); } }
  const segs = closed ? n : n - 1; for (let i = 0; i < segs; i++) { const i1 = (i + 1) % n; for (let k = 0; k < m; k++) { const k1 = (k + 1) % m; const a = i * m + k, b = i * m + k1, c = i1 * m + k, d = i1 * m + k1; idx.push(a, c, b, b, c, d); } }
  let all = pos; if (!closed) { const extra = []; for (const i of [0, n - 1]) { let cx = 0, cy = 0, cz = 0; for (let k = 0; k < m; k++) { cx += pos[(i * m + k) * 3]; cy += pos[(i * m + k) * 3 + 1]; cz += pos[(i * m + k) * 3 + 2]; }
      const ctr = n * m + extra.length / 3; extra.push(cx / m, cy / m, cz / m); for (let k = 0; k < m; k++) { const k1 = (k + 1) % m; if (i === 0) idx.push(ctr, i * m + k, i * m + k1); else idx.push(ctr, i * m + k1, i * m + k); } }
    all = new Float32Array(pos.length + extra.length); all.set(pos); all.set(extra, pos.length); }
  return strapCap(all, idx); }
function strapCap(pos, idx) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; }

// clearance of a strap's vertices from the skin: [min, max] signed distance in mm (inner face should read ~gap)
export function clearance(sdf, geo) { const P = geo.attributes.position, q = V(); let lo = 1e9, hi = -1e9; for (let i = 0; i < P.count; i++) { const d = sdf(q.fromBufferAttribute(P, i)); lo = Math.min(lo, d); hi = Math.max(hi, d); } return [+(lo * 1000).toFixed(2), +(hi * 1000).toFixed(2)]; }

// Surface nets (v19b): mesh ANY field, not only star-shaped ones (rays from a centre left a fin at the foot's instep,
// where the ankle and the top of the foot meet in a concave crease). One vertex per surface cell (the mean of its edge
// crossings, pulled onto the surface), one quad per sign-changing grid edge; normals from the field's gradient.
export function surfaceNets(sdf, bmin, bmax, cell = 0.0015) {
  const nx = Math.ceil((bmax[0] - bmin[0]) / cell), ny = Math.ceil((bmax[1] - bmin[1]) / cell), nz = Math.ceil((bmax[2] - bmin[2]) / cell);
  const sx = nx + 1, sy = ny + 1, sz = nz + 1; const F = new Float32Array(sx * sy * sz); const q = V();
  const gi = (i, j, k) => (k * sy + j) * sx + i;
  for (let k = 0; k < sz; k++) for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) F[gi(i, j, k)] = sdf(q.set(bmin[0] + i * cell, bmin[1] + j * cell, bmin[2] + k * cell));
  const vid = new Int32Array(nx * ny * nz).fill(-1); const pos = [], nor = []; const n = V();
  const ci = (i, j, k) => (k * ny + j) * nx + i;
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]; const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v = C.map(([a, b, c]) => F[gi(i + a, j + b, k + c)]); let neg = 0; for (const x of v) if (x < 0) neg++; if (neg === 0 || neg === 8) continue;
    let px = 0, py = 0, pz = 0, cnt = 0; for (const [a, b] of E) { if ((v[a] < 0) === (v[b] < 0)) continue; const t = v[a] / (v[a] - v[b]); const A = C[a], B = C[b];
      px += A[0] + (B[0] - A[0]) * t; py += A[1] + (B[1] - A[1]) * t; pz += A[2] + (B[2] - A[2]) * t; cnt++; }
    q.set(bmin[0] + (i + px / cnt) * cell, bmin[1] + (j + py / cnt) * cell, bmin[2] + (k + pz / cnt) * cell);
    for (let it = 0; it < 3; it++) { const d = sdf(q); gradient(sdf, q, cell * 0.25, n); q.addScaledVector(n, -Math.max(-cell, Math.min(cell, d))); } /* the step is clamped to one cell: a field that is not a true distance (magnitudes far above metres) flung vertices metres away (v19b bird tail, FAILURE_MODES 192) */
    gradient(sdf, q, cell * 0.25, n); vid[ci(i, j, k)] = pos.length / 3; pos.push(q.x, q.y, q.z); nor.push(n.x, n.y, n.z); }
  const idx = [];
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) { const a = F[gi(i, j, k)], b = F[gi(i + 1, j, k)]; if ((a < 0) === (b < 0)) continue; // x edges
    quad(vid[ci(i, j - 1, k - 1)], vid[ci(i, j, k - 1)], vid[ci(i, j, k)], vid[ci(i, j - 1, k)], a < 0); }
  for (let k = 1; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) { const a = F[gi(i, j, k)], b = F[gi(i, j + 1, k)]; if ((a < 0) === (b < 0)) continue; // y edges
    quad(vid[ci(i - 1, j, k - 1)], vid[ci(i - 1, j, k)], vid[ci(i, j, k)], vid[ci(i, j, k - 1)], a < 0); }
  for (let k = 0; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) { const a = F[gi(i, j, k)], b = F[gi(i, j, k + 1)]; if ((a < 0) === (b < 0)) continue; // z edges
    quad(vid[ci(i - 1, j - 1, k)], vid[ci(i, j - 1, k)], vid[ci(i, j, k)], vid[ci(i - 1, j, k)], a < 0); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g; }
export function sdRoundBox(p, c, h, r) { const qx = Math.abs(p.x - c[0]) - h[0], qy = Math.abs(p.y - c[1]) - h[1], qz = Math.abs(p.z - c[2]) - h[2];
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r; }
