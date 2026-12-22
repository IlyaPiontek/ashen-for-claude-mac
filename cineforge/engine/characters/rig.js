// CineForge characters — rig helpers (v17): joints, two-bone IK in any frame, ribbon tubes rewritten in place.
// Bones hang from their joint along local -Y (the convention of figure.js and santa.js).
import * as THREE from 'three';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const J = (parent, x = 0, y = 0, z = 0, name) => { const g = new THREE.Group(); g.position.set(x, y, z); if (name) g.name = name; parent.add(g); return g; };

const _m = new THREE.Matrix4(), _x = V(), _y = V(), _z = V();
// quaternion whose local +Y is `yAxis` and local +X is `xHint` (orthogonalised)
export function basisQuat(yAxis, xHint, out = new THREE.Quaternion()) {
  _y.copy(yAxis).normalize(); _x.copy(xHint).addScaledVector(_y, -xHint.dot(_y));
  if (_x.lengthSq() < 1e-10) { _x.set(1, 0, 0).addScaledVector(_y, -_y.x); if (_x.lengthSq() < 1e-8) _x.set(0, 0, 1).addScaledVector(_y, -_y.z); }
  _x.normalize(); _z.crossVectors(_x, _y); _m.makeBasis(_x, _y, _z); return out.setFromRotationMatrix(_m);
}

const _D = V(), _P = V(), _n = V(), _u = V(), _k = V(), _l = V(), _qU = new THREE.Quaternion(), _qL = new THREE.Quaternion();
// Two-bone IK. `upper` and `lower` are joint groups (bones along local -Y); `target` and `pole` are in the parent space of
// `upper`. The middle joint (knee/elbow) bends towards `pole`. Sets upper.quaternion and lower.quaternion; returns the
// reach (1 = fully stretched) so callers can see when a target was out of reach.
export function solve2(upper, lower, target, pole, l1, l2, twist = 0) {
  _D.copy(target).sub(upper.position); const d = _D.length(); const L = THREE.MathUtils.clamp(d, Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-5);
  _D.multiplyScalar(1 / Math.max(d, 1e-6));
  _P.copy(pole).addScaledVector(_D, -pole.dot(_D)); if (_P.lengthSq() < 1e-10) _P.set(0, 0, 1).addScaledVector(_D, -_D.z); _P.normalize();
  const cb = THREE.MathUtils.clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1); const b = Math.acos(cb);
  _u.copy(_D).multiplyScalar(Math.cos(b)).addScaledVector(_P, Math.sin(b));          // upper bone direction
  _k.copy(upper.position).addScaledVector(_u, l1);                                   // middle joint
  _l.copy(upper.position).addScaledVector(_D, L).sub(_k).normalize();                // lower bone direction
  _n.crossVectors(_D, _P).normalize();                                               // bend axis
  if (twist) _n.applyAxisAngle(_u, twist);
  basisQuat(_u.clone().negate(), _n, _qU); upper.quaternion.copy(_qU);
  basisQuat(_l.clone().negate(), _n, _qL); lower.quaternion.copy(_qU.invert().multiply(_qL));
  return d / (l1 + l2);
}

// Ribbon tube: an elliptical cross-section swept along a point list, rewritten in place every frame (hair locks).
// update(points, side, width(s), thick(s)): points: Vector3[], side: Vector3[] (the width direction per point).
export class Ribbon {
  constructor(n, m = 10, { colors = null } = {}) {
    this.n = n; this.m = m; const nv = n * (m + 1) + 2;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    const uv = new Float32Array(nv * 2); for (let i = 0; i < n; i++) for (let j = 0; j <= m; j++) { uv[(i * (m + 1) + j) * 2] = j / m; uv[(i * (m + 1) + j) * 2 + 1] = i / (n - 1); }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (colors) { const c = new Float32Array(nv * 3); for (let i = 0; i < n; i++) { const col = colors(i / (n - 1)); for (let j = 0; j <= m; j++) c.set(col, (i * (m + 1) + j) * 3); } c.set(colors(0), (nv - 2) * 3); c.set(colors(1), (nv - 1) * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
    const idx = []; for (let i = 0; i < n - 1; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); } // outward winding (v17 fix: was inward, FAILURE_MODES 134)
    const c0 = n * (m + 1), c1 = c0 + 1; for (let j = 0; j < m; j++) { idx.push(c0, j + 1, j); idx.push(c1, (n - 1) * (m + 1) + j, (n - 1) * (m + 1) + j + 1); }
    g.setIndex(idx); this.geometry = g; this._t = V(); this._s = V(); this._b = V(); this._d = V(); this._nn = V();
  }
  update(P, side, wf, hf) {
    const n = this.n, m = this.m, pos = this.geometry.attributes.position.array, nor = this.geometry.attributes.normal.array;
    const T = this._t, S = this._s, B = this._b, d = this._d, nn = this._nn;
    for (let i = 0; i < n; i++) {
      const s = i / (n - 1); if (i === 0) T.subVectors(P[1], P[0]); else if (i === n - 1) T.subVectors(P[n - 1], P[n - 2]); else T.subVectors(P[i + 1], P[i - 1]);
      T.normalize(); S.copy(side[i]).addScaledVector(T, -side[i].dot(T)); if (S.lengthSq() < 1e-10) S.set(1, 0, 0); S.normalize(); B.crossVectors(T, S);
      const w = wf(s) * 0.5, h = hf(s) * 0.5;
      for (let j = 0; j <= m; j++) { const a = (j / m) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a), k = (i * (m + 1) + j) * 3;
        d.copy(S).multiplyScalar(cs * w).addScaledVector(B, sn * h);
        pos[k] = P[i].x + d.x; pos[k + 1] = P[i].y + d.y; pos[k + 2] = P[i].z + d.z;
        nn.copy(S).multiplyScalar(cs / Math.max(w, 1e-5)).addScaledVector(B, sn / Math.max(h, 1e-5)).normalize(); nor[k] = nn.x; nor[k + 1] = nn.y; nor[k + 2] = nn.z; }
      if (i === 0 || i === n - 1) { const k = (n * (m + 1) + (i ? 1 : 0)) * 3; pos[k] = P[i].x; pos[k + 1] = P[i].y; pos[k + 2] = P[i].z; nor[k] = (i ? T.x : -T.x); nor[k + 1] = (i ? T.y : -T.y); nor[k + 2] = (i ? T.z : -T.z); }
    }
    this.geometry.attributes.position.needsUpdate = true; this.geometry.attributes.normal.needsUpdate = true; this.geometry.computeBoundingSphere();
  }
}

// push point p (local) out of an axis-aligned ellipsoid (centre c, radii r) with margin; returns true if it moved
export function pushOutEllipsoid(p, c, r, margin = 0) {
  const x = (p.x - c.x) / (r.x + margin), y = (p.y - c.y) / (r.y + margin), z = (p.z - c.z) / (r.z + margin); const q = x * x + y * y + z * z;
  if (q >= 1) return false; const k = 1 / Math.sqrt(Math.max(q, 1e-8));
  p.set(c.x + x * k * (r.x + margin), c.y + y * k * (r.y + margin), c.z + z * k * (r.z + margin)); return true;
}

// Second-order follow-through for hair, cloth and tails (v18). The displacement of a damped mass hanging on a point that
// moves along x(τ): d(t) = -∫ h(s) x''(t - s) ds, h(s) = e^{-ζωs} sin(ω_d s) / ω_d. Under acceleration it trails; when the
// motion stops it swings past the rest position and settles (the slide's hair: back, then forward, then still).
// Pure function of time: x is sampled on a fixed absolute grid xAt(i) = x(i * dt), so the caller can cache samples across
// frames and temporal sub-samples, and the result is continuous in t (the newest sample enters with h(0) = 0).
export function springLag(xAt, t, { freq = 1.6, zeta = 0.35, dt = 1 / 40, span = 1.4, max = 0.15, out = new THREE.Vector3() } = {}) {
  const w = 2 * Math.PI * freq, wd = w * Math.sqrt(Math.max(1e-4, 1 - zeta * zeta)); const g0 = Math.floor(t / dt), K = Math.ceil(span / dt);
  out.set(0, 0, 0); let xm = xAt(g0 + 1), x0 = xAt(g0);
  for (let k = 0; k <= K; k++) {
    const x1 = xAt(g0 - k - 1); const s = t - (g0 - k) * dt; const h = Math.exp(-zeta * w * s) * Math.sin(wd * s) / wd / dt; // acceleration * dt = second difference / dt
    out.x -= h * (xm.x - 2 * x0.x + x1.x); out.y -= h * (xm.y - 2 * x0.y + x1.y); out.z -= h * (xm.z - 2 * x0.z + x1.z);
    xm = x0; x0 = x1;
  }
  const L = out.length(); if (L > max) out.multiplyScalar(max / L * (1 + Math.log(L / max) * 0.15)); // soft limit: big jolts saturate, they do not clip
  return out;
}
