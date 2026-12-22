// CineForge — rubber-hose limbs (v21, SIYAYA DIGITAL): a tube of constant radius swept along a cubic Bezier, rewritten in
// place every frame. Cartoon characters with tube arms and legs (no elbows or knees) bend like a hose: when the hand comes
// closer than the limb's rest length the curve sags along a bend direction so its length stays about the same; when the hand
// reaches further it stretches (a little stretch reads as cartoon, a lot as rubber: keep reaches under ~2x).
// Frames are parallel-transported (no twist flips), normals are analytic (no faceting), winding is outward (FAILURE_MODES 183).
import * as THREE from 'three';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
export class Hose {
  // radius: tube radius (m); taper: radius at the far end relative to the start (1 = constant)
  constructor(radius, material, { segs = 24, radial = 12, taper = 1, caps = true } = {}) {
    Object.assign(this, { radius, segs, radial, taper, caps }); const R = radial + 1, nv = (segs + 1) * R + 2;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const uv = new Float32Array(nv * 2); for (let j = 0; j <= segs; j++) for (let i = 0; i <= radial; i++) { uv[(j * R + i) * 2] = i / radial; uv[(j * R + i) * 2 + 1] = j / segs; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const idx = []; for (let j = 0; j < segs; j++) for (let i = 0; i < radial; i++) { const a = j * R + i, b = a + 1, c = a + R, d = c + 1; idx.push(a, b, c, b, d, c); }
    if (caps) { const c0 = (segs + 1) * R, c1 = c0 + 1; for (let i = 0; i < radial; i++) { idx.push(c0, i + 1, i); idx.push(c1, segs * R + i, segs * R + i + 1); } }
    g.setIndex(idx); this.geometry = g;
    this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.userData.noBatch = true;
    this.pts = Array.from({ length: segs + 1 }, () => new THREE.Vector3()); this.tan = Array.from({ length: segs + 1 }, () => new THREE.Vector3());
    this._key = '';
  }
  // the hose along the cubic Bezier p0 -> p3 with control points p1, p2 (world or parent space)
  setCurve(p0, p1, p2, p3, scale = 1) {
    const key = [p0, p1, p2, p3].map((p) => `${p.x.toFixed(5)},${p.y.toFixed(5)},${p.z.toFixed(5)}`).join('|') + scale.toFixed(4);
    if (key === this._key) return; this._key = key; // cached on its inputs (it runs once per temporal sample)
    const n = this.segs, P = this.pts, T = this.tan;
    for (let j = 0; j <= n; j++) { const u = j / n, v = 1 - u;
      P[j].set(0, 0, 0).addScaledVector(p0, v * v * v).addScaledVector(p1, 3 * v * v * u).addScaledVector(p2, 3 * v * u * u).addScaledVector(p3, u * u * u);
      T[j].set(0, 0, 0).addScaledVector(_a.subVectors(p1, p0), 3 * v * v).addScaledVector(_b.subVectors(p2, p1), 6 * v * u).addScaledVector(_c.subVectors(p3, p2), 3 * u * u);
      if (T[j].lengthSq() < 1e-14) T[j].subVectors(p3, p0); T[j].normalize(); }
    // even out the parameter: resample by arc length so the rings are evenly spaced along a stretched hose
    const L = [0]; for (let j = 1; j <= n; j++) L.push(L[j - 1] + P[j].distanceTo(P[j - 1])); const tot = L[n] || 1e-6;
    const Q = [], QT = []; let k = 0; for (let j = 0; j <= n; j++) { const s = (j / n) * tot; while (k < n - 1 && L[k + 1] < s) k++; const f = (s - L[k]) / Math.max(1e-9, L[k + 1] - L[k]);
      Q.push(P[k].clone().lerp(P[k + 1], Math.min(1, Math.max(0, f)))); QT.push(T[k].clone().lerp(T[k + 1], Math.min(1, Math.max(0, f))).normalize()); }
    const pos = this.geometry.attributes.position.array, nor = this.geometry.attributes.normal.array, R = this.radial + 1;
    const N = new THREE.Vector3(), B = new THREE.Vector3(), d = new THREE.Vector3();
    // first frame: a normal perpendicular to the first tangent
    const t0 = QT[0]; N.set(0, 1, 0); if (Math.abs(t0.y) > 0.9) N.set(1, 0, 0); N.addScaledVector(t0, -N.dot(t0)).normalize();
    for (let j = 0; j <= n; j++) {
      const t = QT[j]; if (j > 0) { N.addScaledVector(t, -N.dot(t)); if (N.lengthSq() < 1e-12) N.set(1, 0, 0).addScaledVector(t, -t.x); N.normalize(); } /* parallel transport */
      B.crossVectors(t, N).normalize(); const r = this.radius * scale * (1 + (this.taper - 1) * (j / n));
      for (let i = 0; i <= this.radial; i++) { const a = (i / this.radial) * Math.PI * 2, cs = Math.cos(a), sn = Math.sin(a), q = (j * R + i) * 3;
        d.copy(N).multiplyScalar(cs).addScaledVector(B, sn); pos[q] = Q[j].x + d.x * r; pos[q + 1] = Q[j].y + d.y * r; pos[q + 2] = Q[j].z + d.z * r; nor[q] = d.x; nor[q + 1] = d.y; nor[q + 2] = d.z; }
    }
    const c0 = (n + 1) * R * 3; pos[c0] = Q[0].x; pos[c0 + 1] = Q[0].y; pos[c0 + 2] = Q[0].z; nor[c0] = -QT[0].x; nor[c0 + 1] = -QT[0].y; nor[c0 + 2] = -QT[0].z;
    const c1 = c0 + 3; pos[c1] = Q[n].x; pos[c1 + 1] = Q[n].y; pos[c1 + 2] = Q[n].z; nor[c1] = QT[n].x; nor[c1 + 1] = QT[n].y; nor[c1 + 2] = QT[n].z;
    this.geometry.attributes.position.needsUpdate = true; this.geometry.attributes.normal.needsUpdate = true; this.geometry.computeBoundingSphere();
    this.length = tot;
  }
  // a limb from a socket p0 (leaving along d0) to an end p3 (arriving along e3), rest length restLen, sagging along bend
  setLimb(p0, d0, p3, e3, restLen, bend, scale = 1) {
    const chord = p0.distanceTo(p3); const h0 = Math.min(Math.max(chord * 0.36, 0.02 * scale), 0.7 * restLen + 0.2 * chord), h3 = Math.min(Math.max(chord * 0.3, 0.015 * scale), 0.6 * restLen + 0.2 * chord);
    const p1 = p0.clone().addScaledVector(d0, h0), p2 = p3.clone().addScaledVector(e3, -h3);
    if (chord < restLen) { const sag = Math.sqrt(restLen * restLen - chord * chord) * 0.62; p1.addScaledVector(bend, sag); p2.addScaledVector(bend, sag * 0.85); }
    this.setCurve(p0, p1, p2, p3, scale);
  }
}
