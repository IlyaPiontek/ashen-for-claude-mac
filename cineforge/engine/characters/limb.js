// One continuous, skinned limb (v19): hip to ankle, shoulder to wrist.
// Separate capsules per bone with a ball at the joint show a seam, a crease and a bulge at every knee and elbow, and their
// silhouettes are straight tubes: shapes pasted together. A LimbTube is a single surface with a sculpted radius profile
// (thigh, knee, calf bulge, ankle), skinned to two bones with a smooth blend across the joint, so it bends like flesh.
// It is rewritten every frame from the two joints' local matrices, in their parent's space (pure function of the pose).
import * as THREE from 'three';

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// radius keys [[s, r], ...] (s along the limb from the upper joint, metres) -> smooth radius function
export function profile(keys) { return (s) => { if (s <= keys[0][0]) return keys[0][1]; for (let i = 0; i < keys.length - 1; i++) { const [a, ra] = keys[i], [b, rb] = keys[i + 1]; if (s <= b) return ra + (rb - ra) * ss(a, b, s); } return keys[keys.length - 1][1]; }; }

export class LimbTube {
  constructor(material, { len0, s0 = -0.02, s1, radius, rings = 40, radial = 24, blend = 0.03, oval = [1, 1], front = null, roundEnd = null } = {}) {
    Object.assign(this, { len0, s0, s1, radius, rings, radial, blend, oval, front, roundEnd });
    const nv = (rings + 1) * (radial + 1) + 2; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    // v19b: wound OUTWARD (v19 wound these inward: every limb drew its far inside wall with inverted normals, lit from the wrong
    // side, and anything inside it showed through; FAILURE_MODES 183). tools/scratch: winding check in tools/meshcheck.mjs
    const idx = []; for (let j = 0; j < rings; j++) for (let i = 0; i < radial; i++) { const a = j * (radial + 1) + i, b = a + radial + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const top = (rings + 1) * (radial + 1), bot = top + 1; for (let i = 0; i < radial; i++) { idx.push(top, i, i + 1); idx.push(bot, rings * (radial + 1) + i + 1, rings * (radial + 1) + i); }
    g.setIndex(idx); this.geometry = g; this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.userData.noBatch = true;
    // rest section points (bone-local, before skinning): ring j at s, angle i
    this.rest = []; for (let j = 0; j <= rings; j++) { const s = s0 + (s1 - s0) * (j / rings); const r = radius(s); const w = ss(len0 - blend, len0 + blend, s);
      // a little knee/elbow cap in front of the joint, so the bend keeps its volume (front: [amount, width])
      for (let i = 0; i <= radial; i++) { const a = (i / radial) * Math.PI * 2; let rr = r; if (front) rr += front[0] * Math.exp(-(((s - len0) / front[1]) ** 2)) * Math.max(0, Math.cos(a - (front[2] ?? Math.PI / 2))) ** 2;
        const ov = roundEnd ? [oval[0] + (1 - oval[0]) * ss(roundEnd[0], roundEnd[1], s), oval[1] + (1 - oval[1]) * ss(roundEnd[0], roundEnd[1], s)] : oval; /* round where a part with its own twist (a foot) takes over */
        this.rest.push({ x: Math.cos(a) * rr * ov[0], z: Math.sin(a) * rr * ov[1], s, w }); } }
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._M1 = new THREE.Matrix4();
  }
  // M0: upper joint's matrix in the parent space; M1: lower joint's matrix in the parent space (M0 * lower.matrix)
  update(M0, M1) {
    const P = this.geometry.attributes.position.array; const a = this._a, b = this._b; const n = this.rest.length; let k = 0;
    for (const r of this.rest) { a.set(r.x, -r.s, r.z).applyMatrix4(M0); if (r.w > 0) { b.set(r.x, -(r.s - this.len0), r.z).applyMatrix4(M1); a.lerp(b, r.w); } P[k++] = a.x; P[k++] = a.y; P[k++] = a.z; }
    // end caps: centres of the first and last rings
    for (const j of [0, this.rings]) { let x = 0, y = 0, z = 0; for (let i = 0; i < this.radial; i++) { const q = (j * (this.radial + 1) + i) * 3; x += P[q]; y += P[q + 1]; z += P[q + 2]; }
      P[k++] = x / this.radial; P[k++] = y / this.radial; P[k++] = z / this.radial; }
    void n; this.geometry.attributes.position.needsUpdate = true; this.geometry.computeVertexNormals();
    const N = this.geometry.attributes.normal.array, R = this.radial; for (let j = 0; j <= this.rings; j++) { const p = j * (R + 1) * 3, q = (j * (R + 1) + R) * 3; /* close the normal seam */
      for (let c = 0; c < 3; c++) { const m = (N[p + c] + N[q + c]) * 0.5; N[p + c] = m; N[q + c] = m; } }
    this.geometry.computeBoundingSphere();
  }
  updateFrom(upper, lower) { upper.updateMatrix(); lower.updateMatrix(); this.bend(upper.matrix, lower.position, lower.quaternion); }
  // v19b: rotation blend. Lerping the two bones' positions (linear blend skinning) cuts a chord across the outside of a bent
  // knee: a flat triangular facet where the kneecap should be round (FAILURE_MODES 184). Instead each ring turns about the
  // joint by its share of the joint's rotation (slerp), so the outside of the bend stays an arc and the limb keeps its volume.
  // M0: upper joint's matrix in the parent space; off: the lower joint's offset in the upper joint's space; q: its rotation.
  bend(M0, off, q) {
    const P = this.geometry.attributes.position.array; const R = this.radial + 1; const I = this._qi || (this._qi = new THREE.Quaternion()); const qw = this._qw || (this._qw = new THREE.Quaternion());
    const Mr = this._Mr || (this._Mr = new THREE.Matrix4()), T = this._T || (this._T = new THREE.Matrix4()), Tm = this._Tm || (this._Tm = new THREE.Matrix4()), Rm = this._Rm || (this._Rm = new THREE.Matrix4());
    T.makeTranslation(off.x, off.y, off.z); Tm.makeTranslation(-off.x, -off.y, -off.z); const a = this._a; let k = 0;
    for (let j = 0; j <= this.rings; j++) { const w = this.rest[j * R].w; qw.copy(I).slerp(q, w); Rm.makeRotationFromQuaternion(qw); Mr.copy(M0).multiply(T).multiply(Rm).multiply(Tm);
      for (let i = 0; i < R; i++) { const r = this.rest[j * R + i]; a.set(r.x, -r.s, r.z).applyMatrix4(Mr); P[k++] = a.x; P[k++] = a.y; P[k++] = a.z; } }
    for (const j of [0, this.rings]) { let x = 0, y = 0, z = 0; for (let i = 0; i < this.radial; i++) { const qq = (j * R + i) * 3; x += P[qq]; y += P[qq + 1]; z += P[qq + 2]; }
      P[k++] = x / this.radial; P[k++] = y / this.radial; P[k++] = z / this.radial; }
    this.geometry.attributes.position.needsUpdate = true; this.geometry.computeVertexNormals();
    const N = this.geometry.attributes.normal.array; for (let j = 0; j <= this.rings; j++) { const p = j * R * 3, qq = (j * R + this.radial) * 3; for (let c = 0; c < 3; c++) { const m = (N[p + c] + N[qq + c]) * 0.5; N[p + c] = m; N[qq + c] = m; } }
    this.geometry.computeBoundingSphere();
  }
}
