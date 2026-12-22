// CineForge characters — stylised child parts (v17, FLOWER SEASON). Reusable for any picture-book character:
//   superHead()      a superquadric head (broad face, rounded jaw) with surfacePoint()/surfaceNormal() for features
//   buildHand()      a small hand with a palm, four three-joint fingers and a two-joint thumb; poseHand() curls them
//   HairLocks        thick hair locks (elliptical ribbons) grown around the skull and body proxies, waved, ending in
//                    curls; every frame they follow wind and lag behind head motion (pure function of time: the lag
//                    comes from the head's matrix at earlier times, supplied by the caller)
//   Skirt            a pleated bell skirt rewritten every frame: wind, lag, flutter, pushed out by the thighs, never below
//                    the ground
import * as THREE from 'three';
import { V, J, Ribbon, pushOutEllipsoid } from './rig.js';
import { clamp, lerp, smoothstep, noise3, TAU } from '../math.js';
import { sdEllipsoid, sdCapsule, smin, surfaceNets } from '../sdfmesh.js';

// ---------------------------------------------------------------- head
// (|x/rx|^e + |z/rz|^e)^(n/e) + |y/ry|^n = 1, with a fuller lower face
export function superHead({ rx = 0.158, ry = 0.17, rz = 0.142, e = 2.35, n = 2.15, jaw = 0.05, back = 1.08, ws = 72, hs = 56 } = {}) {
  const F = (d) => { const ax = Math.abs(d.x / rx), ay = Math.abs(d.y / ry), az = Math.abs(d.z / (d.z < 0 ? rz * back : rz)); return Math.pow(Math.pow(ax, e) + Math.pow(az, e), n / e) + Math.pow(ay, n); };
  const shape = (d) => { const t = Math.pow(F(d), -1 / n); const p = d.clone().multiplyScalar(t);
    const low = smoothstep(0.1, -0.75, d.y); p.x *= 1 + jaw * low; p.z *= 1 + jaw * 0.4 * low; return p; };
  const g = new THREE.SphereGeometry(1, ws, hs); const P = g.attributes.position; const d = V();
  for (let i = 0; i < P.count; i++) { d.fromBufferAttribute(P, i).normalize(); const p = shape(d); P.setXYZ(i, p.x, p.y, p.z); }
  g.computeVertexNormals();
  const surfacePoint = (dir) => shape(dir.clone().normalize());
  const surfaceNormal = (dir) => { const e2 = 1e-3; const a = dir.clone().normalize(); const t1 = Math.abs(a.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0); const u = t1.clone().cross(a).normalize(), v = a.clone().cross(u);
    const p0 = shape(a), pu = shape(a.clone().addScaledVector(u, e2)), pv = shape(a.clone().addScaledVector(v, e2)); return pu.sub(p0).cross(pv.sub(p0)).normalize(); };
  // direction for azimuth a (0 = +z face, + toward +x) and elevation el (rad)
  const dirAE = (a, el) => V(Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el));
  return { geometry: g, shape, surfacePoint, surfaceNormal, dirAE, rx, ry, rz };
}

// ---------------------------------------------------------------- hands
// Left hand (mirror the group with scale.x = -1 for the right). Local frame: bones hang along -Y from the wrist; the palm
// faces -X (toward the body when the arm hangs), the thumb sits at +Z (forward). Sizes are a 4-5 year old's, scaled.
export function buildHand(skin, { scale = 1 } = {}) {
  const S = scale; const root = new THREE.Group(); root.name = 'hand';
  const palmG = new THREE.SphereGeometry(1, 20, 14); palmG.scale(0.0072 * S, 0.0185 * S, 0.0175 * S); palmG.translate(0, -0.0165 * S, 0);
  const palm = new THREE.Mesh(palmG, skin); palm.castShadow = true; root.add(palm);
  const wrist = new THREE.Mesh(new THREE.CapsuleGeometry(0.0125 * S, 0.012 * S, 4, 12).scale(0.75, 1, 1.05), skin); wrist.position.y = -0.002 * S; root.add(wrist);
  const seg = (parent, r0, r1, len) => { const j = J(parent, 0, 0, 0); const g = new THREE.CapsuleGeometry((r0 + r1) / 2, len, 4, 10); g.translate(0, -len / 2, 0); const m = new THREE.Mesh(g, skin); m.castShadow = true; j.add(m); const e = J(j, 0, -len, 0); return { j, e }; };
  const fingers = [];
  const spec = [[0.0105, 0.023, 0.0052], [0.0035, 0.026, 0.0054], [-0.0038, 0.024, 0.0051], [-0.0105, 0.019, 0.0046]]; // z offset (index -> pinky), length, radius
  for (const [z, L, r] of spec) {
    const base = J(root, -0.0015 * S, -0.031 * S, z * S); base.rotation.x = -z * 3.2; // a slight fan
    const a = seg(base, r * S, r * 0.95 * S, L * 0.44 * S), b = seg(a.e, r * 0.95 * S, r * 0.88 * S, L * 0.3 * S), c = seg(b.e, r * 0.88 * S, r * 0.8 * S, L * 0.24 * S);
    fingers.push([base, a.j, b.j, c.j]);
  }
  const tb = J(root, -0.004 * S, -0.012 * S, 0.0145 * S); tb.rotation.set(0.0, 0, 0); // thumb base on the palm's front edge
  const t1 = seg(tb, 0.0062 * S, 0.0058 * S, 0.012 * S), t2 = seg(t1.e, 0.0058 * S, 0.005 * S, 0.0105 * S);
  root.userData = { fingers, thumb: [tb, t1.j, t2.j] };
  return root;
}
// curl: 0 open .. 1 fist (array of 4 or a number), spread: fan, thumb: 0 out .. 1 across the palm
export function poseHand(hand, { curl = 0.25, spread = 0.1, thumb = 0.3, bend = 0 } = {}) {
  if (hand.userData.skin) spread = Math.min(spread, 0.15); /* v19b: a mitten does not fan its fingers (they read as spikes) */
  const { fingers, thumb: T } = hand.userData; const cs = Array.isArray(curl) ? curl : [curl, curl * 1.02, curl * 1.05, curl * 1.1];
  fingers.forEach(([base, a, b, c], i) => { const k = clamp(cs[i], 0, 1.1);
    base.rotation.set(-(i - 1.5) * spread * 0.18, 0, 0); a.rotation.set(0, 0, -(0.15 + 1.25 * k)); b.rotation.set(0, 0, -(0.12 + 1.45 * k)); c.rotation.set(0, 0, -(0.1 + 1.0 * k)); });
  const k = clamp(thumb, 0, 1); T[0].rotation.set(0.55 - 0.25 * k, 0, -0.35 - 0.7 * k); T[1].rotation.set(0, 0, -0.2 - 0.6 * k); T[2].rotation.set(0, 0, -0.15 - 0.7 * k);
  hand.rotation.z = bend;
  if (hand.userData.skin) skinMitten(hand);
}

// v19b: a mitten hand (FAILURE_MODES 186: twelve finger capsules and a thumb read as a fork of spikes at film distance; the
// sheet draws a soft mitten with a thumb). The same joints as buildHand, but the visible surface is ONE mesh: palm, four fused
// fingers (soft grooves between them) and a thumb blended in a distance field, meshed by surface nets in the bind pose and
// skinned to the finger and thumb joints (smooth distance weights), so curling the fingers bends the mitten like a hand.
export function buildMittenHand(skin, { scale = 1, fuse = 0.0042, cell = 0.0014 } = {}) {
  const root = buildHand(skin, { scale }); const S = scale;
  root.traverse((o) => { if (o.isMesh) o.visible = false; });
  poseHand(root, { curl: 0.12, spread: 0.1, thumb: 0.35 }); root.rotation.z = 0;
  const { fingers, thumb } = root.userData; const bones = [root, ...fingers.flatMap((f) => [f[1], f[2], f[3]]), thumb[1], thumb[2]];
  const rel = (o) => { const M = new THREE.Matrix4(); for (let n = o; n && n !== root; n = n.parent) { n.updateMatrix(); M.premultiply(n.matrix); } return M; };
  const bind = bones.map((b) => rel(b)); const segLen = (b) => { const e = b.children.find((c) => !c.isMesh); return e ? -e.position.y : 0.02 * S; };
  const seg = bones.map((b, i) => { if (i === 0) return [V(0, -0.002 * S, 0).applyMatrix4(bind[0]), V(0, -0.027 * S, 0).applyMatrix4(bind[0])]; const L = segLen(b); return [V(0, 0, 0).applyMatrix4(bind[i]), V(0, -L, 0).applyMatrix4(bind[i])]; });
  const rad = [0.0098 * S]; const spec = [[0.0052, 0.023], [0.0054, 0.026], [0.0051, 0.024], [0.0046, 0.019]];
  for (const [r] of spec) rad.push(r * S * 1.12, r * 0.97 * S * 1.1, r * 0.9 * S * 1.06); rad.push(0.0064 * S, 0.0057 * S);
  const dSeg = (p, a, b) => { const ab = b.clone().sub(a), ap = p.clone().sub(a); const h = clamp(ap.dot(ab) / Math.max(1e-12, ab.lengthSq()), 0, 1); return p.distanceTo(a.clone().addScaledVector(ab, h)); };
  const q = V(), tmp = V();
  const sdf = (p) => {
    let d = sdEllipsoid(p, [-0.0006 * S, -0.0175 * S, 0], [0.0092 * S, 0.0195 * S, 0.0185 * S]);                    // palm
    d = smin(d, sdCapsule(p, [0, 0.006 * S, 0], [0, -0.008 * S, 0], 0.0118 * S, 0.0124 * S), 0.006 * S);            // wrist
    let fd = 1e9; for (let f = 0; f < 4; f++) { let c = 1e9; for (let k = 0; k < 3; k++) { const i = 1 + f * 3 + k; c = Math.min(c, dSeg(p, seg[i][0], seg[i][1]) - rad[i]); }
      // fingertips rounded, fingers fused into one mitten with soft grooves between them
      fd = f === 0 ? c : smin(fd, c, fuse * S); }
    d = smin(d, fd, 0.0075 * S);
    let td = Math.min(dSeg(p, seg[13][0], seg[13][1]) - rad[13], dSeg(p, seg[14][0], seg[14][1]) - rad[14]); td = smin(td, dSeg(p, seg[13][0], seg[13][1]) - rad[13] * 1.05, 0.002 * S);
    d = smin(d, td, 0.0055 * S); void q; void tmp; return d; };
  let lo = V(1e9, 1e9, 1e9), hi = V(-1e9, -1e9, -1e9); for (const [a, b] of seg) for (const v of [a, b]) { lo.min(v); hi.max(v); } lo.addScalar(-0.016 * S); hi.addScalar(0.016 * S); hi.y = Math.max(hi.y, 0.016 * S);
  const g = surfaceNets(sdf, lo.toArray(), hi.toArray(), cell * S);
  // skin weights: smooth inverse-distance to each bone's axis segment, top 3
  const P = g.attributes.position, n = P.count; const W = new Float32Array(n * 3), B = new Uint8Array(n * 3); const p = V();
  for (let i = 0; i < n; i++) { p.fromBufferAttribute(P, i); const ws = seg.map(([a, b], k) => ({ k, w: 1 / Math.pow(Math.max(0.0006 * S, dSeg(p, a, b) - rad[k] * 0.55), 4) }));
    ws.sort((x, y) => y.w - x.w); const top = ws.slice(0, 3); const sum = top.reduce((a2, x) => a2 + x.w, 0); top.forEach((x, j) => { W[i * 3 + j] = x.w / sum; B[i * 3 + j] = x.k; }); }
  const mesh = new THREE.Mesh(g, skin); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.userData.noBatch = true; root.add(mesh);
  const rest = Float32Array.from(P.array), restN = Float32Array.from(g.attributes.normal.array);
  root.userData.skin = { mesh, bones, inv: bind.map((M) => M.clone().invert()), rel, rest, restN, W, B, M: bones.map(() => new THREE.Matrix4()), N: bones.map(() => new THREE.Matrix3()) };
  skinMitten(root); return root;
}
function skinMitten(hand) {
  const k = hand.userData.skin; const { bones, inv, rel, rest, restN, W, B, M, N } = k;
  for (let i = 0; i < bones.length; i++) { M[i].multiplyMatrices(i === 0 ? new THREE.Matrix4() : rel(bones[i]), inv[i]); N[i].getNormalMatrix(M[i]); }
  const pos = k.mesh.geometry.attributes.position.array, nor = k.mesh.geometry.attributes.normal.array; const p = k._p || (k._p = V()), a = k._a || (k._a = V()), nn = k._n || (k._n = V()), b = k._b || (k._b = V());
  for (let v = 0, n = W.length / 3; v < n; v++) { a.set(0, 0, 0); nn.set(0, 0, 0);
    for (let j = 0; j < 3; j++) { const w = W[v * 3 + j]; if (w < 1e-4) continue; const bi = B[v * 3 + j]; p.set(rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2]).applyMatrix4(M[bi]); a.addScaledVector(p, w);
      b.set(restN[v * 3], restN[v * 3 + 1], restN[v * 3 + 2]).applyMatrix3(N[bi]); nn.addScaledVector(b, w); }
    nn.normalize(); pos[v * 3] = a.x; pos[v * 3 + 1] = a.y; pos[v * 3 + 2] = a.z; nor[v * 3] = nn.x; nor[v * 3 + 1] = nn.y; nor[v * 3 + 2] = nn.z; }
  k.mesh.geometry.attributes.position.needsUpdate = true; k.mesh.geometry.attributes.normal.needsUpdate = true; k.mesh.geometry.computeBoundingSphere();
}

// ---------------------------------------------------------------- hair locks
// spec: { a, el, len, w, h, wave, waves, flare, curl, curlR, curlTurns, lift, tint, kWind, side } — a = azimuth of the root
// around the skull (0 = face, + = toward +x), el = elevation. Paths are grown in head space (origin = head centre).
export class HairLocks {
  constructor(head, specs, material, { body = [], n = 40, radial = 10, capInflate = 0.012 } = {}) {
    this.head = head; this.body = body; this.group = new THREE.Group(); this.group.name = 'hairLocks'; this.locks = [];
    const down = V(0, -1, 0);
    for (const sp of specs) {
      const rest = [], side = [], s01 = [];
      const d0 = head.dirAE(sp.a ?? 0, sp.el ?? 0); const root = sp.root ? sp.root.clone() : head.surfacePoint(d0).addScaledVector(head.surfaceNormal(d0), capInflate * 0.4);
      // initial direction: down the skull surface, toward the lock's own side
      const tang = head.dirAE(sp.a ?? 0, (sp.el ?? 0) - 0.08).sub(head.dirAE(sp.a ?? 0, (sp.el ?? 0) + 0.08)).normalize();
      let dir = sp.dir0 ? sp.dir0.clone().normalize() : tang.clone(); const p = root.clone(); const N = n; const L = sp.len; const curlFrac = sp.curl ?? 0.28; const nMain = Math.round(N * (1 - curlFrac));
      const ds = L * (1 - curlFrac * 0.35) / nMain;
      const out = V();
      for (let i = 0; i < nMain; i++) {
        const s = i / (nMain - 1); rest.push(p.clone()); s01.push(s * (1 - curlFrac));
        out.set(p.x, 0, p.z); if (out.lengthSq() < 1e-8) out.set(Math.sin(sp.a), 0, Math.cos(sp.a)); out.normalize();
        const gk = (sp.gk ?? 1) * (smoothstep(0.0, 0.35, s) * 0.75 + 0.1); dir.multiplyScalar(0.62).addScaledVector(down, gk).addScaledVector(out, (sp.flare ?? 0.25) * (0.4 + s)).normalize();
        p.addScaledVector(dir, ds);
        if (!sp.free) for (let it = 0; it < 2; it++) { pushOutEllipsoid(p, V(0, 0, 0), V(head.rx, head.ry, head.rz * 1.05), capInflate + 0.008 + 0.012 * smoothstep(0, 0.3, s)); for (const b of body) pushOutEllipsoid(p, b.c, b.r, (b.m ?? 0.012)); }
      }
      // waves: in/out of the silhouette (along `out`) and a little sideways, growing along the lock
      for (let i = 1; i < rest.length; i++) { const s = i / (rest.length - 1); const q = rest[i]; out.set(q.x, 0, q.z).normalize(); const sd = V(0, 1, 0).cross(out);
        const A = (sp.wave ?? 0.016) * smoothstep(0.05, 0.4, s); const ph = (sp.phase ?? 0) + s * TAU * (sp.waves ?? 2.2);
        q.addScaledVector(out, A * Math.sin(ph)).addScaledVector(sd, A * 0.45 * Math.cos(ph * 0.5 + 1.3)); }
      // curl: down -> out -> up -> in, radius shrinking, in the plane of (out, down)
      const E = rest[rest.length - 1].clone(); out.set(E.x, 0, E.z).normalize(); if (sp.curlOut) out.copy(sp.curlOut).normalize();
      const R0 = sp.curlR ?? 0.035; const turns = sp.curlTurns ?? 1.15; const nC = N - nMain; const C = E.clone().addScaledVector(out, R0);
      for (let k = 1; k <= nC; k++) { const f = k / nC; const ph = f * turns * TAU; const R = R0 * (1 - (sp.curlShrink ?? 0.55) * f);
        const dn = sp.curlDown ? sp.curlDown.clone().normalize() : down; const q = C.clone().addScaledVector(out, -R * Math.cos(ph)).addScaledVector(dn, R * Math.sin(ph)).addScaledVector(V(0, 1, 0).cross(out), (sp.curlDrift ?? 0.006) * f);
        rest.push(q); s01.push(1 - curlFrac + curlFrac * f); }
      for (let i = 0; i < rest.length; i++) { const q = rest[i]; out.set(q.x, 0, q.z).normalize(); side.push(V(0, 1, 0).cross(out).normalize()); }
      const tint = sp.tint ?? 1; const col = new THREE.Color(material.userData.hairColor ?? 0xc26a30);
      const rib = new Ribbon(rest.length, radial, { colors: (s) => { const k = tint * (0.86 + 0.14 * smoothstep(0.0, 0.25, s)) * (1 - 0.08 * smoothstep(0.7, 1, s)); return [k, k, k]; } });
      const mesh = new THREE.Mesh(rib.geometry, material); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.userData.noBatch = true; this.group.add(mesh);
      const W = sp.w ?? 0.07, H = sp.h ?? 0.035, curlStart = 1 - curlFrac;
      const tipK = sp.free ? 0.22 : 0.35; const wf = (s) => W * (1 - 0.3 * s) * (s < curlStart ? 1 : lerp(1, tipK, smoothstep(curlStart, 1, s))) * (0.7 + 0.3 * smoothstep(0, 0.08, s));
      const hf = (s) => H * (1 - 0.25 * s) * (s < curlStart ? 1 : lerp(1, sp.free ? 0.28 : 0.55, smoothstep(curlStart, 1, s)));
      let core = null; if (sp.core !== false && curlFrac > 0.4) { core = new THREE.Mesh(new THREE.SphereGeometry(R0 * 0.5, 14, 10).scale(1, 1, (sp.w ?? 0.07) / (R0 * 1.6)), material); core.position.copy(C);
        core.quaternion.setFromUnitVectors(V(0, 0, 1), V(0, 1, 0).cross(out).normalize()); core.castShadow = true; core.userData.noBatch = true; this.group.add(core);
        const cc = new THREE.Color(tint * 0.93, tint * 0.93, tint * 0.93); const cg = core.geometry; const ca = new Float32Array(cg.attributes.position.count * 3); for (let i = 0; i < ca.length; i += 3) ca.set([cc.r, cc.g, cc.b], i); cg.setAttribute('color', new THREE.BufferAttribute(ca, 3)); }
      this.locks.push({ sp, rest, side, s: s01, rib, mesh, wf, hf, cur: rest.map((q) => q.clone()), core, coreRest: C.clone() });
    }
  }
  // headNow: Matrix4 head-centre -> world now; headAt(dt): Matrix4 at (t - dt) (dt > 0); wind: Vector3 world (m/s-ish);
  // t: time (flutter); bodyNow: body proxies in head space for this frame (optional)
  // extraFn(y) (v18): a head-space follow-through displacement (spring) added along the lock; lagK scales the old trail
  update({ headNow, headAt, wind, t, bodyNow = null, groundY = -1e9, gain = 1, extraFn = null, lagK = 1 }) {
    const inv = headNow.clone().invert(); const wl = wind.clone().transformDirection(inv).multiplyScalar(wind.length());
    const lags = [0.05, 0.1, 0.16, 0.22]; const Ms = lags.map((dt) => inv.clone().multiply(headAt(dt))); // local(t) <- local(t-dt)
    const body = bodyNow || this.body; const g = V(), tmp = V(), gw = V(0, -1, 0).transformDirection(inv);
    const hasG = groundY > -1e8; const upL = V(0, 1, 0).transformDirection(inv); const e = headNow.elements; const wy = (q) => e[1] * q.x + e[5] * q.y + e[9] * q.z + e[13]; // world height of a head-space point (v17 fix: FAILURE_MODES 135)
    for (const L of this.locks) {
      const { rest, cur, s, sp } = L; const kw = (sp.kWind ?? 1) * gain;
      const curlStart = 1 - (sp.curl ?? 0.28); let dBase = null;
      for (let i = 0; i < rest.length; i++) {
        const si = Math.min(s[i], curlStart + 0.02); const w = Math.pow(si, 1.35);
        const q = cur[i].copy(rest[i]);
        if (i > 0) {
          // lag: where this point would be if it still followed the head from dt ago (a whip that trails motion)
          const lagIdx = clamp(si * 3.2, 0, 3); const i0 = Math.floor(lagIdx), i1 = Math.min(3, i0 + 1), f = lagIdx - i0;
          tmp.copy(rest[i]).applyMatrix4(Ms[i0]); g.copy(rest[i]).applyMatrix4(Ms[i1]); tmp.lerp(g, f).sub(rest[i]);
          const lagLen = tmp.length(); if (lagLen > 0.09) tmp.multiplyScalar(0.09 / lagLen);
          q.addScaledVector(tmp, w * 0.85 * lagK); if (extraFn) q.addScaledVector(extraFn(rest[i].y), w);
          // wind + flutter (a lock-specific phase so they never move as one sheet)
          const ph = ((sp.a ?? 0) * 3.1 + (sp.el ?? 0) * 5.3 + (sp.root ? sp.root.y * 17 : 0)); const fl = noise3(t * 1.7 + ph, si * 2.2, ph) * 0.5 + noise3(t * 4.1 + ph * 2, si * 5, 1.7) * 0.25;
          q.addScaledVector(wl, 0.022 * kw * w * (1 + 0.6 * fl));
          q.addScaledVector(L.side[i], 0.006 * kw * w * fl * (0.5 + wind.length() * 0.35));
          q.addScaledVector(gw, 0.0); // gravity already in the rest shape
          if (s[i] >= curlStart && dBase) q.add(dBase); // the curl rides with the end of the lock
          else if (s[i] >= curlStart - 0.02) dBase = q.clone().sub(rest[i]);
          if (!sp.free) for (const b of body) pushOutEllipsoid(q, b.c, b.r, b.m ?? 0.01);
          if (hasG) { const d = groundY + 0.01 - wy(q); if (d > 0) q.addScaledVector(upL, d); }
        }
      }
      if (L.core) L.core.position.copy(L.coreRest).add(dBase || V());
      L.rib.update(cur, L.side, L.wf, L.hf);
    }
  }
}

// ---------------------------------------------------------------- skirt
// A bell skirt from the waist (y = 0 in its parent, the hips) down to the hem. Rewritten every frame in hips space.
export class Skirt {
  constructor(material, { waist = [0.09, 0.075], hem = [0.18, 0.165], length = 0.235, top = 0.134, rings = 18, seg = 72, pleats = 16, pleatDepth = 0.035, tile = 0.2 } = {}) {
    Object.assign(this, { waist, hem, length, top, rings, seg, pleats, pleatDepth });
    const nv = (rings + 1) * (seg + 1); const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    const uv = new Float32Array(nv * 2); const circ = Math.PI * (hem[0] + hem[1]);
    for (let j = 0; j <= rings; j++) for (let i = 0; i <= seg; i++) { const k = j * (seg + 1) + i; uv[k * 2] = (i / seg) * circ / tile; uv[k * 2 + 1] = 1 - (j / rings) * length / tile; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const idx = []; for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    g.setIndex(idx); this.geometry = g; this.mesh = new THREE.Mesh(g, material); this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.userData.noBatch = true;
    this.rest = []; for (let j = 0; j <= rings; j++) { const v = j / rings; for (let i = 0; i <= seg; i++) { const th = (i / seg) * TAU; this.rest.push(this.restPoint(v, th)); } }
  }
  restPoint(v, th) { // v: 0 waist .. 1 hem; th: 0 = front (+z)
    const bell = 1 - Math.pow(1 - v, 1.7); const rx = lerp(this.waist[0], this.hem[0], bell), rz = lerp(this.waist[1], this.hem[1], bell);
    const pl = 1 + this.pleatDepth * smoothstep(0.08, 0.6, v) * (0.5 + 0.5 * Math.cos(th * this.pleats));
    return V(Math.sin(th) * rx * pl, this.top - v * this.length - 0.006 * Math.sin(v * Math.PI), Math.cos(th) * rz * pl);
  }
  // legs: [{ a: Vector3 hip joint, b: Vector3 knee, r }] in hips space; windL: wind in hips space; lagL: (v) -> Vector3
  // displacement in hips space (where the hem would be if it followed the hips from earlier); groundY in hips space.
  update({ legs = [], windL = V(), lagL = null, t = 0, groundY = -1e9, hipsWorld = null, gain = 1, seatY = null }) {
    const he = hipsWorld ? hipsWorld.elements : null; const upL = hipsWorld ? V(0, 1, 0).transformDirection(hipsWorld.clone().invert()) : V(0, 1, 0); const wy = (q) => (he ? he[1] * q.x + he[5] * q.y + he[9] * q.z + he[13] : q.y);
    const P = this.geometry.attributes.position.array; const { rings, seg } = this; const q = V(), ab = V(), ap = V(), cp = V(), rad = V();
    const lagCache = []; for (let j = 0; j <= rings; j++) lagCache.push(lagL ? lagL(j / rings) : V());
    for (let j = 0; j <= rings; j++) { const v = j / rings; const w = Math.pow(v, 1.6);
      for (let i = 0; i <= seg; i++) { const k = j * (seg + 1) + i; const th = (i / seg) * TAU; q.copy(this.rest[k]);
        // wind blows the cloth (more on the side facing the wind is pressed flat, the lee side billows)
        const fl = noise3(th * 1.3 + t * 2.3, v * 3.0, t * 0.9) * 0.6 + noise3(th * 3.1 - t * 3.7, v * 5.0, 4.2) * 0.3;
        q.addScaledVector(windL, 0.018 * gain * w * (1 + 0.5 * fl));
        rad.set(q.x, 0, q.z).normalize(); q.addScaledVector(rad, 0.006 * gain * w * fl * (0.4 + windL.length() * 0.4));
        q.add(rad.set(lagCache[j].x * w, lagCache[j].y * w * 0.6, lagCache[j].z * w));
        // thighs push the cloth out radially from the leg axis: collected as a displacement field here, spread smoothly below
        // v19b: always OUTWARD along the skirt's own radial direction (pushing away from the leg axis sent cloth that lay just
        // behind a raised knee further in, and the knee came through the front of the skirt)
        { let dx = 0, dy = 0, dz = 0; const rx = q.x, rz = q.z, rl = Math.hypot(rx, rz) || 1; const ox = rx / rl, oz = rz / rl;
          for (const L of legs) { ab.subVectors(L.b, L.a); const R = L.r + 0.012 + 0.03 * w; let tt = 0;
            for (let it = 0; it < 8; it++) { cp.set(q.x + ox * tt, q.y, q.z + oz * tt); const h = clamp(ap.subVectors(cp, L.a).dot(ab) / ab.lengthSq(), 0, 1); const ex = L.a.x + ab.x * h, ey = L.a.y + ab.y * h, ez = L.a.z + ab.z * h;
              const d = Math.hypot(cp.x - ex, cp.y - ey, cp.z - ez); if (d >= R - 1e-4) break; tt += Math.max(0.002, R - d); }
            if (tt > Math.hypot(dx, dy, dz)) { dx = ox * tt; dy = 0; dz = oz * tt; } }
          const D = this._D || (this._D = new Float32Array((rings + 1) * (seg + 1) * 3)); D[k * 3] = dx; D[k * 3 + 1] = dy; D[k * 3 + 2] = dz; }
        // v19b: a raised knee lifts the hem in front of it (the cloth hangs from the knee): the knee and shin show in a skip
        for (const L of legs) { if (!L.knee) continue; const rise = L.b.y - L.restKneeY; if (rise <= 0.005) continue; const az = Math.atan2(L.b.x, L.b.z); let dth = Math.abs(th - az) % TAU; if (dth > Math.PI) dth = TAU - dth;
          const wb = 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, dth / 1.75)); /* v19d: a broad, smooth swell (the 0.25-0.95 rad window cut an inverted-V notch and showed the thighs) */
          q.y += Math.min(0.075, rise * 0.7) * (L.liftK ?? 1) * wb * smoothstep(0.3, 1.0, v); }
        if (seatY != null && q.y < seatY) { const k2 = seatY - q.y; q.y = seatY; rad.set(q.x, 0, q.z).normalize(); q.addScaledVector(rad, k2 * 0.35); } /* v19b: a tighter drape: her shins show in front of the hem */ // drapes out over a seat
        { const k2 = groundY + 0.004 - wy(q); if (k2 > 0) { q.addScaledVector(upL, k2); rad.set(q.x, 0, q.z).normalize(); q.addScaledVector(rad, Math.min(k2, 0.15) * 0.8); } }
        P[k * 3] = q.x; P[k * 3 + 1] = q.y; P[k * 3 + 2] = q.z; } }
    this.spreadPush(legs);
    this.geometry.attributes.position.needsUpdate = true; this.geometry.computeVertexNormals(); this.geometry.computeBoundingSphere();
  }
  // v19b (FAILURE_MODES 191): the leg push used to move only the vertices inside the collider, each straight out: single panels
  // jumped out as hard plates and a raised knee poked through between them. Now every pushed vertex spreads its displacement to
  // its neighbours with a smooth ~6 cm falloff (a max filter, so the push itself is never weakened), and the result is relaxed
  // once; the cloth tents over a knee instead of breaking into plates.
  spreadPush(legs) {
    const D = this._D; if (!D || !legs.length) return; const { rings, seg } = this; const S1 = seg + 1; const P = this.geometry.attributes.position.array;
    const O = this._O || (this._O = new Float32Array(D.length)); O.fill(0); const RAD = 4; const kern = []; for (let dj = -RAD; dj <= RAD; dj++) for (let di = -RAD; di <= RAD; di++) { const r2 = (di * di + dj * dj) / ((RAD + 0.5) ** 2); if (r2 < 1) kern.push([di, dj, (1 - r2) ** 2]); }
    let any = false;
    for (let j = 0; j <= rings; j++) for (let i = 0; i < seg; i++) { const k = j * S1 + i; const m2 = D[k * 3] ** 2 + D[k * 3 + 1] ** 2 + D[k * 3 + 2] ** 2; if (m2 < 1e-10) continue; any = true;
      for (const [di, dj, w] of kern) { const jj = j + dj; if (jj < 0 || jj > rings) continue; const ii = ((i + di) % seg + seg) % seg; const kk = jj * S1 + ii; const o2 = O[kk * 3] ** 2 + O[kk * 3 + 1] ** 2 + O[kk * 3 + 2] ** 2;
        if (m2 * w * w > o2) { O[kk * 3] = D[k * 3] * w; O[kk * 3 + 1] = D[k * 3 + 1] * w; O[kk * 3 + 2] = D[k * 3 + 2] * w; } } }
    if (!any) return;
    for (let j = 0; j <= rings; j++) { for (let i = 0; i < seg; i++) { const k = j * S1 + i; P[k * 3] += O[k * 3]; P[k * 3 + 1] += O[k * 3 + 1]; P[k * 3 + 2] += O[k * 3 + 2]; } const a = j * S1, b = a + seg; P[b * 3] = P[a * 3]; P[b * 3 + 1] = P[a * 3 + 1]; P[b * 3 + 2] = P[a * 3 + 2]; }
    // one relaxation pass where the cloth was moved (keeps the tent round), then the colliders once more so nothing pokes through
    const Q = this._Q || (this._Q = new Float32Array(P.length)); Q.set(P); const q = V(), ab = V(), ap = V(), cp = V();
    for (let j = 1; j <= rings; j++) for (let i = 0; i < seg; i++) { const k = j * S1 + i; if (O[k * 3] ** 2 + O[k * 3 + 1] ** 2 + O[k * 3 + 2] ** 2 < 1e-10) continue;
      const nb = [k - S1, j < rings ? k + S1 : k, j * S1 + ((i + 1) % seg), j * S1 + ((i - 1 + seg) % seg)];
      for (let c = 0; c < 3; c++) { let m = 0; for (const n of nb) m += Q[n * 3 + c]; P[k * 3 + c] = 0.5 * Q[k * 3 + c] + 0.5 * m / 4; }
      q.set(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); const w = Math.pow(j / rings, 1.6);
      { const rl = Math.hypot(q.x, q.z) || 1; const ox = q.x / rl, oz = q.z / rl; for (const L of legs) { ab.subVectors(L.b, L.a); const R = L.r + 0.012 + 0.03 * w;
        for (let it = 0; it < 6; it++) { const h = clamp(ap.subVectors(q, L.a).dot(ab) / ab.lengthSq(), 0, 1); cp.copy(L.a).addScaledVector(ab, h); const d = q.distanceTo(cp); if (d >= R - 1e-4) break; q.x += ox * Math.max(0.002, R - d); q.z += oz * Math.max(0.002, R - d); } } }
      P[k * 3] = q.x; P[k * 3 + 1] = q.y; P[k * 3 + 2] = q.z; }
    for (let j = 0; j <= rings; j++) { const a = j * S1, b = a + seg; P[b * 3] = P[a * 3]; P[b * 3 + 1] = P[a * 3 + 1]; P[b * 3 + 2] = P[a * 3 + 2]; }
  }
}

// ---------------------------------------------------------------- hair volume
// HairShell: the big mass of a picture-book head of hair — a closed blob behind and around the head whose cross-section
// (half-width X, centre zc, depth rz) follows a profile down the back. Its surface is carved into S-shaped panels
// (vertical bands whose borders wiggle with height, grooves between them darker), the silhouette scallops, and the
// bottom ends in rounded lobes. Every frame it bends with wind and lags behind motion, more toward the bottom.
// profile: [[y, X, zc, rz], ...] top -> bottom, in head space (head centre = origin, face = +z).
export class HairShell {
  constructor(material, { profile, panels = 13, ny = 48, na = 120, band = 0.02, scallop = 0.016, waveL = 0.14, twist = 0.09, lobes = 0.03, seed = 0, contrast = 0.55 } = {}) {
    Object.assign(this, { profile, panels, ny, na, band, scallop, waveL, twist, lobes, seed, contrast });
    const nv = (ny + 1) * (na + 1) + 2; const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    const col = new Float32Array(nv * 3); const uvs = new Float32Array(nv * 2); const idx = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < na; i++) { const a = j * (na + 1) + i, b = a + na + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const top = (ny + 1) * (na + 1), bot = top + 1; for (let i = 0; i < na; i++) { idx.push(top, i, i + 1); idx.push(bot, ny * (na + 1) + i + 1, ny * (na + 1) + i); }
    g.setIndex(idx); this.rest = []; this.wts = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= na; i++) { const r = this.restPoint(j / ny, (i / na) * TAU); this.rest.push(r.p); this.wts.push(r.w); const cv = 0.84 + (r.c - 0.84) * (this.contrast ?? 0.55); col.set([cv, cv, cv], (j * (na + 1) + i) * 3); /* v18b: softer grooves (stepped contours read as a Greek-key maze up close) */ uvs.set([r.u, j / ny], (j * (na + 1) + i) * 2); } // u: the band coordinate, so a strand map follows the S-waves (v18)
    this.rest.push(this.restPoint(0, 0).p.clone().setX(0).setZ(this.prof(0)[2])); this.rest.push(this.restPoint(1, 0).p.clone().setX(0).setZ(this.prof(1)[2]));
    this.wts.push(0, 1); col.set([0.8, 0.8, 0.8], top * 3); col.set([0.75, 0.75, 0.75], bot * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2)); this.geometry = g;
    this.mesh = new THREE.Mesh(g, material); this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.userData.noBatch = true;
  }
  prof(v) { const P = this.profile; const f = v * (P.length - 1); const i = Math.min(P.length - 2, Math.floor(f)); const u = f - i; const s = u * u * (3 - 2 * u);
    return P[i].map((x, k) => lerp(x, P[i + 1][k], s)); }
  restPoint(v, th) {
    const [y, X, zc, rz] = this.prof(v); const S = this.seed;
    // S-panels: the band coordinate drifts sideways with height (a wave), so the panel borders are S-curves
    const kq = th / TAU * this.panels + this.twist * this.panels * Math.sin(TAU * y / this.waveL + S) * (0.6 + 0.4 * Math.cos(th));
    const loc = kq - Math.floor(kq); const pid = Math.floor(kq); const roll = 0.5 - 0.5 * Math.cos(TAU * loc); const bulge = roll;
    const edge = smoothstep(0.0, 0.12, v) * smoothstep(1.0, 0.85, v);
    // smooth rolls (one per panel) + a slow in/out wave whose phase runs continuously around the head (no steps at borders)
    let rr = 1 + (this.band / Math.max(X, 0.05)) * (roll - 0.5) * edge + (this.scallop / Math.max(X, 0.05)) * Math.sin(TAU * y / this.waveL + kq * 2.1 + S) * edge;
    const lobe = this.lobes * smoothstep(0.8, 1.0, v) * (1 - bulge);
    const p = V(Math.sin(th) * X * rr, y + lobe, zc + Math.cos(th) * rz * rr);
    const c = (0.66 + 0.34 * Math.pow(bulge, 0.35)) * (0.92 + 0.08 * Math.cos(pid * 2.3 + S)) * (1 - 0.1 * smoothstep(0.6, 1, Math.cos(th)) * smoothstep(0.2, 0.6, v));
    return { p, w: smoothstep(0.08, 1.0, v), c, u: kq };
  }
  // windL: wind in head space, lagFn(y) -> displacement in head space, body: [{c, r, m}] in head space
  update({ windL = V(), lagFn = null, t = 0, body = [], gain = 1 }) {
    const P = this.geometry.attributes.position.array; const q = V(); const n = this.rest.length; const lagCache = new Map();
    for (let k = 0; k < n; k++) { const r = this.rest[k], w = Math.pow(this.wts[k], 1.3); q.copy(r);
      if (w > 0) { const yk = Math.round(r.y * 50); let lg = lagCache.get(yk); if (!lg) { lg = lagFn ? lagFn(r.y) : V(); lagCache.set(yk, lg); }
        q.addScaledVector(lg, w);
        const fl = noise3(r.x * 2.5 + t * 1.1, r.y * 2.2 - t * 0.6, r.z * 2.5) * 0.7 + noise3(r.x * 4.5 - t * 2.3, r.y * 4.0, t * 0.7) * 0.3;
        const wl = windL.length(); q.addScaledVector(windL, 0.02 * gain * w * (1 + 0.5 * fl));
        q.x += 0.012 * gain * w * fl * wl * 0.3; q.z += 0.008 * gain * w * fl * wl * 0.3;
        for (const b of body) pushOutEllipsoid(q, b.c, b.r, b.m ?? 0.01); }
      P[k * 3] = q.x; P[k * 3 + 1] = q.y; P[k * 3 + 2] = q.z; }
    this.geometry.attributes.position.needsUpdate = true; this.geometry.computeVertexNormals(); this.geometry.computeBoundingSphere();
  }
}

// Single strands over a HairShell (v18): thin flat ribbons that run down the shell's own columns (so they ride every bend
// of the mass), lifted a few millimetres off it and curling away toward their tips, each with its own flutter phase.
// One merged mesh, rewritten every frame from the shell's current positions and normals.
export class HairStrands {
  constructor(shell, material, { count = 90, seed = 5, rows = [0.06, 0.98], len = [0.3, 0.75], lift = [0.003, 0.035], width = [0.0022, 0.004], tone = [0.78, 1.22], step = 2 } = {}) {
    const r = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(Math.floor(seed * 1e5) + 7);
    this.shell = shell; this.list = []; const na = shell.na, ny = shell.ny;
    for (let k = 0; k < count; k++) {
      const i = Math.floor(r() * na); const L = Math.floor(ny * (len[0] + r() * (len[1] - len[0]))); const j0 = Math.floor(ny * rows[0] + r() * Math.max(1, ny * (rows[1] - rows[0]) - L));
      const j1 = Math.min(ny, j0 + L); const n = Math.max(3, Math.floor((j1 - j0) / step) + 1);
      this.list.push({ i, j0, j1, n, lift: lift[0] + Math.pow(r(), 2) * (lift[1] - lift[0]), w: width[0] + r() * (width[1] - width[0]), tone: tone[0] + r() * (tone[1] - tone[0]), ph: r() * 100, curl: (r() - 0.5) * 2 });
    }
    const nv = this.list.reduce((a, s) => a + s.n * 2, 0); const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
    const col = new Float32Array(nv * 3); const uv = new Float32Array(nv * 2); const idx = []; let base = 0;
    for (const s of this.list) { s.base = base; for (let q = 0; q < s.n; q++) { const v = q / (s.n - 1); const c = s.tone * (0.92 + 0.08 * v); col.set([c, c, c, c, c, c], (base + q * 2) * 3); uv.set([0.5, v, 0.5, v], (base + q * 2) * 2);
        if (q < s.n - 1) { const a = base + q * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } } base += s.n * 2; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    this.geometry = g; this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.castShadow = false; this.mesh.receiveShadow = true; this.mesh.userData.noBatch = true;
    this._p = V(); this._n = V(); this._t = V(); this._s = V();
  }
  // call after shell.update (positions and normals current); windL in the shell's space
  update(t, windL = V(), gain = 1) {
    const sp = this.shell.geometry.attributes.position.array, sn = this.shell.geometry.attributes.normal.array, na1 = this.shell.na + 1;
    const pos = this.geometry.attributes.position.array, nor = this.geometry.attributes.normal.array; const P = this._p, N = this._n, T = this._t, S = this._s;
    const wl = windL.length();
    for (const s of this.list) {
      let prevx = 0, prevy = 0, prevz = 0;
      for (let q = 0; q < s.n; q++) {
        const v = q / (s.n - 1); const j = Math.min(s.j1, s.j0 + Math.round(v * (s.j1 - s.j0))); const k = (j * na1 + s.i) * 3;
        N.set(sn[k], sn[k + 1], sn[k + 2]); if (N.lengthSq() < 1e-8) N.set(0, 0, -1); N.normalize();
        const fl = noise3(t * 1.9 + s.ph, v * 3.1, s.ph) + 0.5 * noise3(t * 4.3 + s.ph * 2, v * 7, 1.3);
        const off = 0.0018 + s.lift * v * v * (1 + 0.6 * fl * Math.min(1, 0.4 + wl)) * gain;
        P.set(sp[k], sp[k + 1], sp[k + 2]).addScaledVector(N, off).addScaledVector(windL, 0.012 * v * v * gain * (1 + 0.5 * fl));
        // a strand's own sideways wander (curl toward the tip)
        if (q > 0) { T.set(P.x - prevx, P.y - prevy, P.z - prevz); if (T.lengthSq() < 1e-12) T.set(0, -1, 0); T.normalize(); } else T.set(0, -1, 0);
        S.crossVectors(T, N); if (S.lengthSq() < 1e-10) S.set(1, 0, 0); S.normalize();
        P.addScaledVector(S, s.curl * 0.012 * v * v * (1 + 0.5 * Math.sin(t * 2.1 + s.ph)));
        prevx = P.x; prevy = P.y; prevz = P.z;
        const hw = s.w * 0.5 * (1 - 0.6 * v * v); const a = (s.base + q * 2) * 3;
        pos[a] = P.x - S.x * hw; pos[a + 1] = P.y - S.y * hw; pos[a + 2] = P.z - S.z * hw; pos[a + 3] = P.x + S.x * hw; pos[a + 4] = P.y + S.y * hw; pos[a + 5] = P.z + S.z * hw;
        nor[a] = nor[a + 3] = N.x; nor[a + 1] = nor[a + 4] = N.y; nor[a + 2] = nor[a + 5] = N.z;
      }
    }
    this.geometry.attributes.position.needsUpdate = true; this.geometry.attributes.normal.needsUpdate = true;
  }
}

// Hair as groups of locks (v19). The producer: "not literal strands, natural looking groups of hair"; and the free-floating
// curls read as pieces detached from the head. Each lock is a flattened, tapering tube that rides a HairShell: its centre
// line is a wavy path in the shell's own (v, angle) coordinates, every frame it is rebuilt from the shell's CURRENT surface
// (so it bends, lags and flutters with the mass and can never separate from it), lying a few millimetres on top of it.
// Locks overlap like the sheet's wavy groups; the shell underneath reads as the darker shadow between them. A lock can end
// in a curl: the tip keeps going and winds into a ringlet in the plane of the hair's outer surface, part of the same tube.
export class HairClumps {
  constructor(shell, material, locks, { seg = 28, radial = 10, curlSeg = 16, sink = 0.0012 } = {}) {
    this.shell = shell; this.locks = locks.map((L) => ({ v0: 0.04, v1: 0.97, w: 0.13, thick: 0.009, off: 0.002, amp: 0.05, lam: 0.33, ph: 0, tone: 1, curl: null, ...L }));
    this.seg = seg; this.radial = radial + (radial % 2); this.curlSeg = curlSeg; this.sink = sink; let nv = 0; const idx = []; radial = this.radial;
    for (const L of this.locks) { L.rings = seg + 1 + (L.curl ? curlSeg : 0); L.base = nv; const R1 = radial + 1;
      for (let j = 0; j < L.rings - 1; j++) for (let i = 0; i < radial; i++) { const a = L.base + j * R1 + i, b = a + R1; idx.push(a, a + 1, b, b, a + 1, b + 1); } /* v19b: outward (v19's locks were wound inward: their tops were culled and we saw the undersides: carved walnut, FAILURE_MODES 183) */
      nv += L.rings * R1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3)); const col = new Float32Array(nv * 3);
    for (const L of this.locks) for (let j = 0; j < L.rings; j++) { const u = Math.min(1, j / seg); const v = L.v0 + (L.v1 - L.v0) * u;
      const band = 0.95 + 0.08 * Math.sin(TAU * v / L.lam + L.ph + 0.9); /* lighter crests, darker troughs along the wave: low contrast (v19b: 0.16 read as carved plates) */
      for (let i = 0; i <= radial; i++) { const top = i <= radial / 2; const x = top ? 1 - 4 * i / radial : -1 + 4 * (i - radial / 2) / radial;
        const crest = top ? Math.pow(1 - x * x, 1.5) : 0; const edge = L.edgeTone ?? 0.8; /* the edges take the mass's tone, so where a lock sinks into it there is no colour line */
        const c = (edge + (L.tone * band * (0.93 + 0.07 * Math.sin(Math.PI * Math.min(1, u * 1.1))) - edge) * (L.curl && j > seg ? 1 : crest)); col.set([c, c, c], (L.base + j * (radial + 1) + i) * 3); } }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); this.geometry = g;
    this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.userData.noBatch = true;
    this._v = [V(), V(), V(), V(), V(), V(), V()];
  }
  // bilinear sample of the shell's current surface at (v, th): position into P, normal into N
  sample(v, th, P, N) { const sh = this.shell, na = sh.na, ny = sh.ny, sp = sh.geometry.attributes.position.array, sn = sh.geometry.attributes.normal.array;
    const fy = Math.min(ny - 1e-6, Math.max(0, v * ny)), j = Math.floor(fy), uy = fy - j; let fx = ((th / TAU) % 1 + 1) % 1 * na; const i = Math.min(na - 1, Math.floor(fx)), ux = fx - i;
    const k00 = (j * (na + 1) + i) * 3, k01 = k00 + 3, k10 = k00 + (na + 1) * 3, k11 = k10 + 3; const w00 = (1 - ux) * (1 - uy), w01 = ux * (1 - uy), w10 = (1 - ux) * uy, w11 = ux * uy;
    P.set(sp[k00] * w00 + sp[k01] * w01 + sp[k10] * w10 + sp[k11] * w11, sp[k00 + 1] * w00 + sp[k01 + 1] * w01 + sp[k10 + 1] * w10 + sp[k11 + 1] * w11, sp[k00 + 2] * w00 + sp[k01 + 2] * w01 + sp[k10 + 2] * w10 + sp[k11 + 2] * w11);
    N.set(sn[k00] * w00 + sn[k01] * w01 + sn[k10] * w10 + sn[k11] * w11, sn[k00 + 1] * w00 + sn[k01 + 1] * w01 + sn[k10 + 1] * w10 + sn[k11 + 1] * w11, sn[k00 + 2] * w00 + sn[k01 + 2] * w01 + sn[k10 + 2] * w10 + sn[k11 + 2] * w11);
    if (N.lengthSq() < 1e-10) N.set(Math.sin(th), 0, Math.cos(th)); N.normalize(); }
  // v19b section (FAILURE_MODES 188): a soft BUMP, y = ht (1 - x^2)^2 across the lock, whose edges meet the mass tangentially and
  // sink 1.2 mm into it. The v19 rounded slab had a vertical rim all round: every lock edge drew a hard line, and 26 of them
  // overlapping read as a walnut / crumpled paper. Toward a curl the section rounds out into a closed ellipse.
  update(t = 0, windL = V()) {
    const pos = this.geometry.attributes.position.array, nor = this.geometry.attributes.normal.array; const [P, N, Pa, Pb, S, C, T] = this._v; const R = this.radial, R1 = R + 1; const dth = 0.02; const wl = windL.length();
    for (const L of this.locks) {
      let endP = null, endN = null, endT = null, endS = null, endHW = 0, endHT = 0;
      for (let j = 0; j <= this.seg; j++) { const u = j / this.seg; const v = L.v0 + (L.v1 - L.v0) * u; const fl = noise3(t * 1.7 + L.ph * 3.1, u * 2.3, L.ph) * Math.min(1, 0.3 + wl) * 0.02 * u;
        const th = L.th0 + L.amp * Math.sin(TAU * v / L.lam + L.ph) + fl;
        this.sample(v, th, P, N); this.sample(v, th + dth, Pa, C); this.sample(v, th - dth, Pb, C); S.subVectors(Pa, Pb); const mpr = S.length() / (2 * dth); S.normalize();
        const grow = smoothstep(0, 0.14, u), tip = L.curl ? 1 - 0.35 * smoothstep(0.7, 1, u) : 1 - 0.62 * smoothstep(0.62, 1, u);
        const hw = L.w * mpr * (0.5 + 0.5 * grow) * tip, ht = L.thick * (0.3 + 0.7 * grow) * (L.curl ? 1 : 1 - 0.55 * smoothstep(0.65, 1, u));
        const m = L.curl ? smoothstep(0.72, 1, u) : 0; const eT = 2 - 1.5 * m, eB = 1 - 0.5 * m, U = m, sk = this.sink * (1 - m) * (0.4 + 0.6 * grow);
        C.copy(P).addScaledVector(N, L.off + m * ht * 0.9);
        for (let i = 0; i <= R; i++) { const top = i <= R / 2; const x = top ? 1 - 4 * i / R : -1 + 4 * (i - R / 2) / R; const q2 = Math.max(1e-4, 1 - x * x); const k = (L.base + j * R1 + i) * 3;
          let y, nx, ny2, nz; if (top) { y = ht * Math.pow(q2, eT) - sk; const yp = -2 * x * eT * ht * Math.pow(q2, eT - 1); nx = -S.x * yp + N.x * hw; ny2 = -S.y * yp + N.y * hw; nz = -S.z * yp + N.z * hw; }
          else { y = -U * ht * 0.85 * Math.pow(q2, eB) - sk; const yp = 2 * x * eB * U * ht * 0.85 * Math.pow(q2, eB - 1); nx = S.x * yp - N.x * hw; ny2 = S.y * yp - N.y * hw; nz = S.z * yp - N.z * hw; }
          pos[k] = C.x + S.x * x * hw + N.x * y; pos[k + 1] = C.y + S.y * x * hw + N.y * y; pos[k + 2] = C.z + S.z * x * hw + N.z * y;
          const nl = Math.hypot(nx, ny2, nz) || 1; nor[k] = nx / nl; nor[k + 1] = ny2 / nl; nor[k + 2] = nz / nl; }
        if (j === this.seg) { endP = C.clone(); endN = N.clone(); endS = S.clone(); endHW = hw; endHT = ht; this.sample(v - 0.02, th, Pa, Pb); endT = P.clone().sub(Pa).normalize(); } }
      if (L.curl) { /* the tip rolls outward into a curl in the plane (lock direction, outward normal): part of the same tube */
        const out = endN.clone(); const R0 = L.curl.R; const turns = L.curl.turns; const n = this.curlSeg; const ctr = endP.clone().addScaledVector(out, R0); const side = endS;
        const sg = Math.sign(endT.clone().cross(side).dot(endN)) || 1;
        for (let q = 1; q <= n; q++) { const u = q / n; const ph = u * turns * TAU; const Rr = R0 * (1 - 0.45 * u); const p = ctr.clone().addScaledVector(out, -Math.cos(ph) * Rr).addScaledVector(endT, Math.sin(ph) * Rr).addScaledVector(side, (L.curl.drift ?? 0) * u);
          const tg = out.clone().multiplyScalar(Math.sin(ph)).addScaledVector(endT, Math.cos(ph)).normalize(); const nrm = tg.clone().cross(side).multiplyScalar(sg).normalize(); const hw = endHW * (1 - 0.5 * u * u), ht = Math.max(0.002, endHT * (1 - 0.35 * u));
          for (let i = 0; i <= R; i++) { const top = i <= R / 2; const x = top ? 1 - 4 * i / R : -1 + 4 * (i - R / 2) / R; const yy = (top ? 1 : -0.85) * Math.sqrt(Math.max(0, 1 - x * x)) * ht; const k = (L.base + (this.seg + q) * R1 + i) * 3;
            pos[k] = p.x + side.x * x * hw + nrm.x * yy; pos[k + 1] = p.y + side.y * x * hw + nrm.y * yy; pos[k + 2] = p.z + side.z * x * hw + nrm.z * yy;
            let nx = side.x * x / hw + nrm.x * yy / (ht * ht), ny2 = side.y * x / hw + nrm.y * yy / (ht * ht), nz = side.z * x / hw + nrm.z * yy / (ht * ht); const nl = Math.hypot(nx, ny2, nz) || 1; nor[k] = nx / nl; nor[k + 1] = ny2 / nl; nor[k + 2] = nz / nl; } } } }
    this.geometry.attributes.position.needsUpdate = true; this.geometry.attributes.normal.needsUpdate = true; /* analytic section normals: no per-frame computeVertexNormals */
  }
}
