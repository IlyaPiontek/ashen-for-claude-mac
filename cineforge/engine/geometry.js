// CineForge — procedural modeling helpers.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU } from './math.js';

export { mergeGeometries };
export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function mesh(geo, material, { pos, rot, scale, cast = true, receive = true, name } = {}) {
  const m = new THREE.Mesh(geo, material);
  if (pos) m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  if (scale !== undefined) (typeof scale === 'number' ? m.scale.setScalar(scale) : m.scale.set(...scale));
  m.castShadow = cast; m.receiveShadow = receive; if (name) m.name = name;
  return m;
}
export function group(children = [], { pos, rot, scale, name } = {}) {
  const g = new THREE.Group(); children.forEach((c) => c && g.add(c));
  if (pos) g.position.set(...pos); if (rot) g.rotation.set(...rot);
  if (scale !== undefined) (typeof scale === 'number' ? g.scale.setScalar(scale) : g.scale.set(...scale));
  if (name) g.name = name; return g;
}

export const rbox = (w, h, d, r = 0.01, seg = 4) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const cyl = (rt, rb, h, seg = 48, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
export const sphere = (r, ws = 48, hs = 32) => new THREE.SphereGeometry(r, ws, hs);
export const torus = (R, r, rs = 24, ts = 96, arc = TAU) => new THREE.TorusGeometry(R, r, rs, ts, arc);
export const capsule = (r, len, cs = 10, rs = 24) => new THREE.CapsuleGeometry(r, len, cs, rs);

// Lathe from [[radius, y], ...] profile (bottom -> top). Smooth by default.
export function lathe(profile, seg = 64, phiStart = 0, phiLen = TAU) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-5), y)), seg, phiStart, phiLen);
  g.computeVertexNormals(); return g;
}

// Extrude a 2D outline ([[x,y],...] or THREE.Shape) along +Z by depth with optional bevel.
export function extrude(outline, depth, { bevel = 0, bevelSeg = 3, curveSeg = 24, holes = [] } = {}) {
  const shape = outline instanceof THREE.Shape ? outline : new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  holes.forEach((h) => shape.holes.push(h instanceof THREE.Path ? h : new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y)))));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: bevelSeg, curveSegments: curveSeg, steps: 1 });
  g.translate(0, 0, -depth / 2); g.computeVertexNormals(); return g;
}
export function roundRectShape(w, h, r) {
  const s = new THREE.Shape(); const x = -w / 2, y = -h / 2; r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
export function circlePath(r, cx = 0, cy = 0, n = 48) { const p = new THREE.Path(); p.absarc(cx, cy, r, 0, TAU, true); return p; }

export const curve = (pts, closed = false, tension = 0.5) => new THREE.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p : V3(...p))), closed, 'catmullrom', tension);

// Tube along a curve with a radius function r(t) and optional caps.
export function tube(path, radius = 0.01, { tubular = 128, radial = 24, caps = true, closed = false, normUV = false } = {}) {
  const c = Array.isArray(path) ? curve(path, closed) : path;
  const rf = typeof radius === 'function' ? radius : () => radius;
  const frames = c.computeFrenetFrames(tubular, closed);
  const pos = [], nor = [], uv = [], idx = [];
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular; c.getPointAt(t, P); const r = rf(t);
    const n = frames.normals[i], b = frames.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const v = (j / radial) * TAU; const sin = Math.sin(v), cos = -Math.cos(v);
      N.set(cos * n.x + sin * b.x, cos * n.y + sin * b.y, cos * n.z + sin * b.z).normalize();
      pos.push(P.x + r * N.x, P.y + r * N.y, P.z + r * N.z); nor.push(N.x, N.y, N.z); uv.push(normUV ? t : t * c.getLength() * 10, j / radial);
    }
  }
  for (let i = 0; i < tubular; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = (i + 1) * (radial + 1) + j, cc = (i + 1) * (radial + 1) + j + 1, d = i * (radial + 1) + j + 1;
    idx.push(a, b, d, b, cc, d);
  }
  if (caps && !closed) {
    for (const end of [0, 1]) {
      const i = end ? tubular : 0; c.getPointAt(end, P); const T = c.getTangentAt(end).multiplyScalar(end ? 1 : -1);
      const ci = pos.length / 3; pos.push(P.x, P.y, P.z); nor.push(T.x, T.y, T.z); uv.push(0.5, 0.5);
      const base = pos.length / 3;
      for (let j = 0; j <= radial; j++) { const k = (i * (radial + 1) + j) * 3; pos.push(pos[k], pos[k + 1], pos[k + 2]); nor.push(T.x, T.y, T.z); uv.push(0, 0); }
      for (let j = 0; j < radial; j++) end ? idx.push(ci, base + j, base + j + 1) : idx.push(ci, base + j + 1, base + j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}
// corrugated hose radius function
export const ribbed = (r, amp, count, ends = 0.06) => (t) => { const e = Math.min(1, Math.min(t, 1 - t) / ends); return r + amp * e * (0.5 + 0.5 * Math.cos(t * count * TAU)); };

// Loft: list of sections, each an array of THREE.Vector3 (same count, closed loop). Caps optional.
export function loft(sections, { capStart = true, capEnd = true } = {}) {
  const n = sections[0].length, m = sections.length; const pos = [], uv = [], idx = [];
  sections.forEach((s, i) => s.forEach((p, j) => { pos.push(p.x, p.y, p.z); uv.push(j / n, i / (m - 1)); }));
  // duplicate seam column for UV continuity
  sections.forEach((s, i) => { const p = s[0]; pos.push(p.x, p.y, p.z); uv.push(1, i / (m - 1)); });
  const seam = (i) => n * m + i;
  for (let i = 0; i < m - 1; i++) for (let j = 0; j < n; j++) {
    const a = i * n + j, b = (i + 1) * n + j;
    const c = j + 1 < n ? (i + 1) * n + j + 1 : seam(i + 1), d = j + 1 < n ? i * n + j + 1 : seam(i);
    idx.push(a, d, b, b, d, c);
  }
  // v12b (client: "this part of the engine is transparent"): cap winding is chosen from the geometry, not assumed. A cap
  // must face away from the neighbouring section; with counter-clockwise sections and rising z both caps used to face
  // inward, so they were culled from outside and the part could be seen through (the plenum's front end).
  const cen = (s) => s.reduce((acc, p) => acc.add(p), V3()).multiplyScalar(1 / n);
  const newell = (s) => { const N = V3(); for (let j = 0; j < n; j++) { const p = s[j], q = s[(j + 1) % n]; N.x += (p.y - q.y) * (p.z + q.z); N.y += (p.z - q.z) * (p.x + q.x); N.z += (p.x - q.x) * (p.y + q.y); } return N; };
  const addCap = (si, nb) => {
    const s = sections[si], c = cen(s); const ci = pos.length / 3; pos.push(c.x, c.y, c.z); uv.push(0.5, 0.5);
    const out = c.clone().sub(cen(sections[nb])); const flip = newell(s).dot(out) < 0; // newell = normal of (a -> b) order
    const base = si * n;
    for (let j = 0; j < n; j++) { const a = base + j, b = base + ((j + 1) % n); flip ? idx.push(ci, b, a) : idx.push(ci, a, b); }
  };
  if (m > 1) { if (capStart) addCap(0, 1); if (capEnd) addCap(m - 1, m - 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// superellipse cross-section points in a plane (x across, y up) at depth z
export function superSection(z, a, b, nExp = 2.5, count = 48, { yOff = 0, xOff = 0, bottomFlat = 0 } = {}) {
  const pts = [];
  for (let i = 0; i < count; i++) {
    const t = (i / count) * TAU; const c = Math.cos(t), s = Math.sin(t);
    let x = a * Math.sign(c) * Math.pow(Math.abs(c), 2 / nExp), y = b * Math.sign(s) * Math.pow(Math.abs(s), 2 / nExp);
    if (bottomFlat && y < 0) y *= (1 - bottomFlat);
    pts.push(V3(x + xOff, y + yOff, z));
  }
  return pts;
}

export function hexBolt(size = 0.01, len = 0.004) {
  const head = cyl(size, size, len, 6); head.rotateY(Math.PI / 6);
  const washer = cyl(size * 1.25, size * 1.25, len * 0.25, 32); washer.translate(0, -len * 0.6, 0);
  const g = mergeGeometries([head, washer]); return g;
}
// hose clamp band (torus-like ring with a screw block)
export function clampRing(r, w = 0.006) { const ring = new THREE.CylinderGeometry(r, r, w, 40, 1, true); const blk = new THREE.BoxGeometry(w * 1.6, w * 1.4, w * 1.8); blk.translate(r + w * 0.5, 0, 0); return mergeGeometries([ring.toNonIndexed(), blk.toNonIndexed()]); }

// place many copies of a geometry efficiently: transforms = [{pos,rot,scale}]
export function instanced(geo, material, transforms, { cast = true, receive = true } = {}) {
  const im = new THREE.InstancedMesh(geo, material, transforms.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  transforms.forEach((t, i) => { p.set(...(t.pos || [0, 0, 0])); e.set(...(t.rot || [0, 0, 0])); q.setFromEuler(e); const sc = t.scale ?? 1; typeof sc === 'number' ? s.setScalar(sc) : s.set(...sc); m4.compose(p, q, s); im.setMatrixAt(i, m4); });
  im.castShadow = cast; im.receiveShadow = receive; im.instanceMatrix.needsUpdate = true; return im;
}
export function smooth(g) { const m = mergeVertices(g.deleteAttribute ? g : g, 1e-5); m.computeVertexNormals(); return m; }

// ---------------------------------------------------------------- sheet metal
// panel(): a body panel as a dense grid over a rectangle in (u,v), mapped to 3D by surf(u,v) -> [x,y,z].
// Edges named in `roll` turn inwards along a quarter circle of that radius (shut lines, rounded corners), so
// highlights roll into the gaps exactly like pressed steel. `cuts` are circles {u,v,r} removed from the panel
// (wheel arches): vertices inside are snapped onto the rim, triangles fully inside are dropped.
// `inward(u,v)` gives the direction a rolled edge moves (default: minus the surface normal estimate).
// signed distance from (x, y) to a rounded rectangle of half-size (hw, hh) and corner radius r, plus its gradient
export function rrectSD(x, y, hw, hh, r) {
  const qx = Math.abs(x) - (hw - r), qy = Math.abs(y) - (hh - r); const sx = Math.sign(x) || 1, sy = Math.sign(y) || 1;
  if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy); return [l - r, (qx / l) * sx, (qy / l) * sy]; }
  if (qx > qy) return [qx - r, sx, 0]; return [qy - r, 0, sy];
}
export function panel({ u: [u0, u1], v: [v0, v1], step = 0.02, surf, outward, roll = {}, cuts = [], smooth = 0, normal = null, refine = [0, 0.03, 0.08, 0.15, 0.25, 0.38, 0.52, 0.68, 0.84, 1.0, 1.4, 2.0] }) {
  const lines = (a, b, ra, rb) => { const set = new Set(); const n = Math.max(2, Math.ceil((b - a) / step)); for (let i = 0; i <= n; i++) set.add(+(a + (b - a) * i / n).toFixed(6));
    if (ra) refine.forEach((f) => { const x = a + f * ra; if (x < b) set.add(+x.toFixed(6)); });
    if (rb) refine.forEach((f) => { const x = b - f * rb; if (x > a) set.add(+x.toFixed(6)); });
    return [...set].sort((p, q) => p - q); };
  const U = lines(u0, u1, roll.u0, roll.u1), V = lines(v0, v1, roll.v0, roll.v1); const nu = U.length, nv = V.length;
  const pos = new Float32Array(nu * nv * 3), uv = new Float32Array(nu * nv * 2), inside = new Uint8Array(nu * nv); const flat = new Uint8Array(nu * nv); // flat: vertex on the open surface (no roll, no cut) -> analytic normal if given
  const rr = (d, r) => (r && d < r ? r - Math.sqrt(Math.max(0, r * r - (r - d) * (r - d))) : 0);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    let u = U[i], v = V[j]; const k = j * nu + i;
    for (const c of cuts) {
      if (c.w) { // rounded-rectangle cut {u, v, w, h, r}: signed distance, points inside are pushed out to the boundary
        const [d, gu, gv] = rrectSD(u - c.u, v - c.v, c.w / 2, c.h / 2, c.r || 0); if (d < 0) { inside[k] = 1; u -= gu * d; v -= gv * d; }
      } else { const du = u - c.u, dv = v - c.v, d = Math.hypot(du, dv); if (d < c.r) { inside[k] = 1; const s = c.r / Math.max(d, 1e-9); u = c.u + du * s; v = c.v + dv * s; } } }
    let off = Math.max(rr(u - u0, roll.u0), rr(u1 - u, roll.u1), rr(v - v0, roll.v0), rr(v1 - v, roll.v1));
    for (const c of cuts) if (c.roll) off = Math.max(off, rr(c.w ? rrectSD(u - c.u, v - c.v, c.w / 2, c.h / 2, c.r || 0)[0] : Math.hypot(u - c.u, v - c.v) - c.r, c.roll));
    if (off < 1e-7 && !inside[k]) flat[k] = 1;
    const p = surf(u, v); const n = outward(u, v);
    pos[k * 3] = p[0] - n[0] * off; pos[k * 3 + 1] = p[1] - n[1] * off; pos[k * 3 + 2] = p[2] - n[2] * off;
    uv[k * 2] = U[i] - u0; uv[k * 2 + 1] = V[j] - v0; // metric UVs (1 unit = 1 m): orange peel and flake keep their real size on every panel
  }
  const idx = [];
  for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
    const a = j * nu + i, b = a + 1, c = a + nu, d = c + 1;
    if (!(inside[a] && inside[b] && inside[c])) idx.push(a, b, c);
    if (!(inside[b] && inside[d] && inside[c])) idx.push(b, d, c);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
  // orient triangles so their faces point along `outward` (area-weighted vote over all real triangles)
  let vote = 0; const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) { const a = idx[t], b = idx[t + 1], c = idx[t + 2]; if (inside[a] || inside[b] || inside[c]) continue;
    A.fromArray(pos, a * 3); B.fromArray(pos, b * 3).sub(A); C.fromArray(pos, c * 3).sub(A); const n = B.cross(C); const o = outward(U[a % nu], V[Math.floor(a / nu)]); vote += n.x * o[0] + n.y * o[1] + n.z * o[2]; }
  if (vote < 0) { for (let t = 0; t < idx.length; t += 3) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp; } g.setIndex(idx); }
  g.computeVertexNormals();
  // optional grid-neighbour normal smoothing: irons out tessellation ripples that bend long strip-light reflections
  if (smooth > 0) { const Na = g.attributes.normal.array; let cur = Float32Array.from(Na);
    for (let it = 0; it < smooth; it++) { const nx = new Float32Array(cur.length);
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = j * nu + i; let x = cur[k * 3] * 2, y = cur[k * 3 + 1] * 2, z = cur[k * 3 + 2] * 2;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= nu || jj >= nv) continue; const q = jj * nu + ii; if (inside[q]) continue; x += cur[q * 3]; y += cur[q * 3 + 1]; z += cur[q * 3 + 2]; }
        const l = Math.hypot(x, y, z) || 1; nx[k * 3] = x / l; nx[k * 3 + 1] = y / l; nx[k * 3 + 2] = z / l; }
      cur = nx; }
    Na.set(cur); g.attributes.normal.needsUpdate = true; }

  if (normal) { const N = g.attributes.normal; const nn = new THREE.Vector3(); const W = new THREE.Vector3(); // analytic normals on the open surface: no tessellation ripple in long strip reflections
    const fd = (u, v) => { const e = 1e-4; const a = surf(u + e, v), b = surf(u - e, v), c = surf(u, v + e), d = surf(u, v - e); const du = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dv = [c[0] - d[0], c[1] - d[1], c[2] - d[2]]; return [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]]; };
    const nf = normal === 'fd' ? fd : normal;
    for (let k = 0; k < N.count; k++) { if (!flat[k]) continue; nn.fromArray(nf(U[k % nu], V[Math.floor(k / nu)])).normalize(); W.set(N.getX(k), N.getY(k), N.getZ(k)); if (W.dot(nn) < 0) nn.negate(); N.setXYZ(k, nn.x, nn.y, nn.z); } N.needsUpdate = true; }
  const nrm = g.attributes.normal; for (let k = 0; k < nrm.count; k++) if (nrm.getX(k) === 0 && nrm.getY(k) === 0 && nrm.getZ(k) === 0) { const o2 = outward(U[k % nu], V[Math.floor(k / nu)]); nrm.setXYZ(k, o2[0], o2[1], o2[2]); }
  return g;
}
// sweep a closed or open 2D profile [[y,z]...] along X, with an optional per-x offset of the profile (wrap-around ends)
export function sweepX(profile, x0, x1, { nx = 80, offset = () => [0, 0], closed = false, caps = false } = {}) {
  const np = profile.length; const pos = []; const uvs = []; const idx = [];
  for (let i = 0; i <= nx; i++) { const x = x0 + (x1 - x0) * i / nx; const [dy, dz] = offset(x); for (let k = 0; k < np; k++) { pos.push(x, profile[k][0] + dy, profile[k][1] + dz); uvs.push(i / nx, k / (np - 1)); } }
  const kn = closed ? np : np - 1;
  for (let i = 0; i < nx; i++) for (let k = 0; k < kn; k++) { const a = i * np + k, b = i * np + ((k + 1) % np), c = a + np, d = b + np; idx.push(a, c, b, b, c, d); }
  if (caps) { // close both ends with the (implicitly closed) profile polygon
    const tri = THREE.ShapeUtils.triangulateShape(profile.map(([y, z]) => new THREE.Vector2(z, y)), []);
    for (const [ring, flip] of [[0, false], [nx, true]]) { const base = pos.length / 3; const [dy, dz] = offset(x0 + (x1 - x0) * ring / nx); const x = x0 + (x1 - x0) * ring / nx;
      for (let k = 0; k < np; k++) { pos.push(x, profile[k][0] + dy, profile[k][1] + dz); uvs.push(0, 0); }
      tri.forEach(([a, b, c]) => (flip ? idx.push(base + a, base + c, base + b) : idx.push(base + a, base + b, base + c))); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// apply a matrix that may mirror (negative determinant) and keep triangles facing outwards
export function transformSafe(g, m) {
  g.applyMatrix4(m);
  if (m.determinant() < 0) {
    if (g.index) { const a = g.index.array; for (let t = 0; t < a.length; t += 3) { const tmp = a[t + 1]; a[t + 1] = a[t + 2]; a[t + 2] = tmp; } g.index.needsUpdate = true; }
    else for (const name of Object.keys(g.attributes)) { const at = g.attributes[name]; const sz = at.itemSize; const arr = at.array; for (let t = 0; t < at.count; t += 3) for (let c = 0; c < sz; c++) { const i1 = (t + 1) * sz + c, i2 = (t + 2) * sz + c; const tmp = arr[i1]; arr[i1] = arr[i2]; arr[i2] = tmp; } at.needsUpdate = true; }
    g.computeVertexNormals();
  }
  return g;
}
// extrude a shape drawn in the vehicle's side plane (shape x = world z, shape y = world y), thickness along -side*x
export function sideExtrude(outline, depth, side, { bevel = 0, bevelSeg = 3, curveSeg = 24, holes = [] } = {}) {
  const g = extrude(outline, depth, { bevel, bevelSeg, curveSeg, holes });
  const m = new THREE.Matrix4().set(0, 0, -side, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1);
  return transformSafe(g, m);
}
// loft with flat end caps that always face away from the body (loft()'s own fan caps wind against the sides when the
// rings run the other way, so they get culled and the part reads as an open zero-thickness shell)
export function closedLoft(sections) {
  const g = loft(sections, { capStart: false, capEnd: false }).toNonIndexed();
  const cap = (s, nb) => {
    const n = s.length; const c = s.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / n);
    const cn = nb.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / nb.length); const away = c.clone().sub(cn).normalize();
    const pos = []; const A = new THREE.Vector3(), B = new THREE.Vector3(), N = new THREE.Vector3();
    for (let j = 0; j < n; j++) { const a = s[j], b = s[(j + 1) % n]; N.copy(A.copy(a).sub(c)).cross(B.copy(b).sub(c)); const flip = N.dot(away) < 0;
      const tri = flip ? [c, b, a] : [c, a, b]; tri.forEach((p) => pos.push(p.x, p.y, p.z)); }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2));
    const nrm = []; for (let k = 0; k < pos.length / 3; k++) nrm.push(away.x, away.y, away.z); cg.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); return cg; };
  return mergeGeometries([g, cap(sections[0], sections[1]), cap(sections[sections.length - 1], sections[sections.length - 2])]);
}

// v10b: cut a mesh along planes in geometry instead of with material clipping planes (live clipping planes on a
// split door panel crashed the GL context in some frames: FAILURE_MODES #70). Each triangle is clipped against every
// plane (Sutherland-Hodgman) with all vertex attributes interpolated; the cut is exact and costs nothing per frame.
// planes are in the geometry's local space. keepAll(geo, planes): the part where every plane is >= 0.
// splitByPlanes(geo, planes) -> { inside, outside }: inside = keepAll, outside = its complement (union of the rest).
export function keepAll(geo, planes) {
  const g = geo.index ? geo.toNonIndexed() : geo; const names = Object.keys(g.attributes); const A = names.map((n) => g.attributes[n]);
  const out = names.map(() => []); const P = g.attributes.position; const n = P.count;
  const vert = (i) => A.map((a) => { const v = []; for (let k = 0; k < a.itemSize; k++) v.push(a.array[i * a.itemSize + k]); return v; });
  const pos = (v) => new THREE.Vector3(v[0][0], v[0][1], v[0][2]);
  const lerpV = (a, b, t) => a.map((arr, j) => arr.map((x, k) => x + (b[j][k] - x) * t));
  for (let i = 0; i < n; i += 3) {
    let poly = [vert(i), vert(i + 1), vert(i + 2)];
    for (const pl of planes) {
      if (!poly.length) break; const res = [];
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k], b = poly[(k + 1) % poly.length]; const da = pl.distanceToPoint(pos(a)), db = pl.distanceToPoint(pos(b));
        if (da >= 0) res.push(a);
        if ((da >= 0) !== (db >= 0)) res.push(lerpV(a, b, da / (da - db)));
      }
      poly = res;
    }
    for (let k = 1; k + 1 < poly.length; k++) for (const v of [poly[0], poly[k], poly[k + 1]]) v.forEach((arr, j) => out[j].push(...arr));
  }
  const r = new THREE.BufferGeometry(); names.forEach((nm, j) => r.setAttribute(nm, new THREE.Float32BufferAttribute(out[j], A[j].itemSize, A[j].normalized)));
  return r;
}
export function splitByPlanes(geo, planes) {
  const inside = keepAll(geo, planes); const parts = [];
  planes.forEach((pl, i) => parts.push(keepAll(geo, [...planes.slice(0, i), pl.clone().negate()]))); // ...where the earlier planes hold and this one fails
  const outside = mergeGeometries(parts.filter((p) => p.attributes.position.count > 0), false);
  return { inside, outside };
}

// v15: displace a surface along its SMOOTH normals and keep it smooth. Displacing a non-indexed (or seam-split) mesh and
// calling computeVertexNormals() gives flat, faceted shading (every triangle its own normal: fur looked like low-poly
// facets). Vertices are welded by position first (uv/normal dropped, colour kept), so seams cannot crack either.
// fn(x, y, z) -> offset (m) along the normal.
export function displaceSmooth(geo, fn) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'color') g.deleteAttribute(k);
  g = mergeVertices(g, 1e-5); g.computeVertexNormals();
  const P = g.attributes.position, N = g.attributes.normal;
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); const d = fn(x, y, z); P.setXYZ(i, x + N.getX(i) * d, y + N.getY(i) * d, z + N.getZ(i) * d); }
  g.computeVertexNormals();
  // a box-projected uv so normal-mapped materials (fur, cloth) still have a tangent frame (no uv = NaN normals = black)
  const UV = new Float32Array(P.count * 2); for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); UV[i * 2] = x * 0.7 + z; UV[i * 2 + 1] = y + x * 0.3; }
  g.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); return g;
}

// v15: a tube whose centre line changes every frame (reins, a stocking cap, cables) without reallocating: positions and
// normals are rewritten in place from a point list (parallel-transport frames, no Frenet flips). Mark the mesh noBatch.
export class DynTube {
  constructor(segments = 48, radial = 10, radius = (t) => 0.01) {
    this.n = segments; this.m = radial; this.r = radius; const nv = (segments + 1) * (radial + 1);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    const uv = new Float32Array(nv * 2); const idx = [];
    for (let i = 0; i <= segments; i++) for (let j = 0; j <= radial; j++) { uv[(i * (radial + 1) + j) * 2] = j / radial; uv[(i * (radial + 1) + j) * 2 + 1] = i / segments; }
    for (let i = 0; i < segments; i++) for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j, b = a + radial + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); this.geometry = g;
    this._c = new THREE.CatmullRomCurve3([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)], false, 'centripetal');
  }
  // pts: array of Vector3 (>= 2), in the mesh's local space
  update(pts) {
    const c = this._c; c.points = pts; c.updateArcLengths(); const P = this.geometry.attributes.position.array, N = this.geometry.attributes.normal.array;
    const T = new THREE.Vector3(), prevT = new THREE.Vector3(), nrm = new THREE.Vector3(), bin = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Quaternion(), d = new THREE.Vector3();
    for (let i = 0; i <= this.n; i++) {
      const u = i / this.n; c.getPointAt(u, p); c.getTangentAt(u, T);
      if (i === 0) { nrm.set(0, 1, 0); if (Math.abs(T.dot(nrm)) > 0.9) nrm.set(1, 0, 0); nrm.sub(d.copy(T).multiplyScalar(T.dot(nrm))).normalize(); }
      else { q.setFromUnitVectors(prevT, T); nrm.applyQuaternion(q).normalize(); }
      prevT.copy(T); bin.crossVectors(T, nrm); const r = this.r(u);
      for (let j = 0; j <= this.m; j++) { const a = (j / this.m) * Math.PI * 2; const cs = Math.cos(a), sn = Math.sin(a); const k = (i * (this.m + 1) + j) * 3;
        d.set(nrm.x * cs + bin.x * sn, nrm.y * cs + bin.y * sn, nrm.z * cs + bin.z * sn); N[k] = d.x; N[k + 1] = d.y; N[k + 2] = d.z; P[k] = p.x + d.x * r; P[k + 1] = p.y + d.y * r; P[k + 2] = p.z + d.z * r; }
    }
    this.geometry.attributes.position.needsUpdate = true; this.geometry.attributes.normal.needsUpdate = true; this.geometry.computeBoundingSphere();
  }
}

// v15c: box-projected UVs in metres (per triangle, by its dominant normal axis), for panel/grime textures on models built
// from lofts and extrusions whose own UVs are not metric. scale: texture repeats per metre.
export function boxUV(geo, scale = 0.5) {
  const g = geo.index ? geo.toNonIndexed() : geo; const P = g.attributes.position; const uv = new Float32Array(P.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < P.count; i += 3) {
    a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1); c.fromBufferAttribute(P, i + 2); n.subVectors(b, a).cross(c.clone().sub(a));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) { const p = k === 0 ? a : k === 1 ? b : c; let u, v; if (ax >= ay && ax >= az) { u = p.z; v = p.y; } else if (ay >= az) { u = p.x; v = p.z; } else { u = p.x; v = p.y; }
      uv[(i + k) * 2] = u * scale; uv[(i + k) * 2 + 1] = v * scale; }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
