// FLOWER SEASON — the park's animals: songbirds that fly in on curved paths, flare their wings and land on the trees'
// perch twigs (and take off again), and a red squirrel that bounds along the fence rail, stops, sits up to look at the
// girl, and runs back. All poses are pure functions of time (flight plans and run plans are tables).
import * as THREE from 'three';
import { paint } from '../../engine/watercolor.js';
import { clamp, lerp, smoothstep, noise3, TAU } from '../../engine/math.js';
import { sdEllipsoid, sdSphere, sdCapsule, smin, surfaceNets } from '../../engine/sdfmesh.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const M = (g, m, p, r) => { const o = new THREE.Mesh(g, m); if (p) o.position.set(...p); if (r) o.rotation.set(...r); o.castShadow = true; return o; };

// ---------------------------------------------------------------- birds
const BIRD_KINDS = { robin: { back: 0x8a6a52, belly: 0xe98a52, head: 0x8a6a52, wing: 0x7a5c46 }, tit: { back: 0x8fae6a, belly: 0xf1d35a, head: 0x4f78c8, wing: 0x6c8fc8 }, sparrow: { back: 0xa27a58, belly: 0xeadfc8, head: 0x9a6e4e, wing: 0x8a6448 } };
export function buildBird(kind = 'robin', scale = 1.25) {
  const K = BIRD_KINDS[kind]; const g = new THREE.Group(); g.name = 'bird'; const body = new THREE.Group(); g.add(body); body.scale.setScalar(scale);
  const back = paint(K.back), belly = paint(K.belly), head = paint(K.head), wingM = paint(K.wing, { side: THREE.DoubleSide }), dark = new THREE.MeshBasicMaterial({ color: 0x1c1410 }), beak = paint(0xe6b04a);
  // v19b (Fable M5): one smooth body (back, belly and a neck blended in a field, belly colour painted where it faces down/forward),
  // a round head with a tapered beak grown out of it, a tapering fan tail, cambered wings with a soft edge (was: a sphere head
  // that read as a cube at 3 m, flat fan wings, a box tail)
  const cB = new THREE.Color(K.back), cY = new THREE.Color(K.belly), cH = new THREE.Color(K.head), cBk = new THREE.Color(0xe6b04a);
  const colorBy = (g, fn) => { const P = g.attributes.position, N = g.attributes.normal; const col = new Float32Array(P.count * 3); const c = new THREE.Color(); for (let i = 0; i < P.count; i++) { fn(P.getX(i), P.getY(i), P.getZ(i), N.getX(i), N.getY(i), N.getZ(i), c); col.set([c.r, c.g, c.b], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(col, 3)); return g; };
  const vc = paint(0xffffff, { vertexColors: true });
  const bodyF = (p) => smin(smin(sdEllipsoid(p, [0, 0.035, 0], [0.032, 0.03, 0.05]), sdEllipsoid(p, [0, 0.026, 0.008], [0.029, 0.026, 0.04]), 0.01), sdEllipsoid(p, [0, 0.052, 0.03], [0.017, 0.016, 0.016]), 0.012);
  body.add(M(colorBy(surfaceNets(bodyF, [-0.04, -0.002, -0.06], [0.04, 0.072, 0.06], 0.0022), (x, y, z, nx, ny, nz, c) => c.copy(cB).lerp(cY, smoothstep(0.1, -0.5, ny) * smoothstep(-0.6, 0.2, nz))), vc, [0, 0, 0]));
  const hd = new THREE.Group(); hd.position.set(0, 0.062, 0.035); body.add(hd);
  const headF = (p) => smin(sdSphere(p, [0, 0, 0], 0.024), sdCapsule(p, [0, -0.002, 0.016], [0, -0.003, 0.039], 0.0065, 0.0008), 0.004);
  hd.add(M(colorBy(surfaceNets(headF, [-0.03, -0.03, -0.03], [0.03, 0.03, 0.045], 0.0014), (x, y, z, nx, ny, nz, c) => (z > 0.021 && Math.hypot(x, y + 0.002) < 0.009 ? c.copy(cBk) : c.copy(cH).lerp(cY, kind === 'robin' ? smoothstep(-0.1, -0.6, ny) * smoothstep(0, 0.5, nz) : 0))), vc));
  for (const sx of [-1, 1]) hd.add(M(new THREE.SphereGeometry(0.0042, 10, 8), dark, [sx * 0.0175, 0.006, 0.0145]));
  const tail = new THREE.Group(); tail.position.set(0, 0.045, -0.045); body.add(tail);
  tail.add(M(surfaceNets((p) => { const u = clamp(-p.z / 0.06, 0, 1); const rx = 0.008 + 0.012 * u; return Math.max(Math.abs(p.y) - (0.0025 + 0.002 * (1 - u)), (Math.hypot(p.x / rx, (p.z + 0.03) / 0.032) - 1) * Math.min(rx, 0.032)); }, /* metric (a unitless field threw vertices metres out) */ [-0.025, -0.008, -0.07], [0.025, 0.008, 0.006], 0.0012), back));
  const wing = (sx) => { const j = new THREE.Group(); j.position.set(sx * 0.024, 0.05, 0.006); body.add(j); const sh = new THREE.Shape(); sh.moveTo(0, 0.02); sh.quadraticCurveTo(0.06, 0.03, 0.085, -0.005);
    for (let k = 0; k < 4; k++) { const x0 = 0.085 - k * 0.02, x1 = x0 - 0.02; sh.quadraticCurveTo((x0 + x1) / 2, -0.026 - 0.004 * k, x1, -0.012 - 0.004 * k); } /* scalloped primaries on the trailing edge */ sh.quadraticCurveTo(0.01, -0.032, 0, -0.03); sh.lineTo(0, 0.02);
    const wg = new THREE.ExtrudeGeometry(sh, { depth: 0.002, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0015, bevelSegments: 2, curveSegments: 6 }); wg.rotateX(-Math.PI / 2);
    { const P = wg.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i); P.setY(i, P.getY(i) + 0.08 * x * x); } wg.computeVertexNormals(); } /* cambered */ if (sx < 0) wg.scale(-1, 1, 1); j.add(M(wg, wingM)); return j; };
  const wl = wing(1), wr = wing(-1);
  for (const sx of [-1, 1]) body.add(M(new THREE.CylinderGeometry(0.003, 0.003, 0.02, 5), paint(0x8a6a50), [sx * 0.01, 0.005, 0.005]));
  g.userData = { body, hd, tail, wl, wr, scale }; return g;
}
// plan: [{ t, at: Vector3 | 'perch', perch: Vector3, yaw }...] — segments between consecutive keys are flights unless both
// keys are the same perch. pose(t) sets position, heading, wing beat, flare and folds.
export class Bird {
  constructor(kind, plan, { scale = 1.25, seed = 1 } = {}) { this.obj = buildBird(kind, scale); this.plan = plan; this.seed = seed;
    this.curves = []; for (let i = 0; i < plan.length - 1; i++) { const a = plan[i], b = plan[i + 1]; if (a.p.equals(b.p)) { this.curves.push(null); continue; }
      const mid = a.p.clone().lerp(b.p, 0.5).add(V(0, Math.max(0.6, a.p.distanceTo(b.p) * 0.12) * (b.p.y < a.p.y ? 0.4 : 1), 0)).add(V((seed % 3 - 1) * 0.6, 0, ((seed * 7) % 3 - 1) * 0.6));
      this.curves.push(new THREE.CatmullRomCurve3([a.p, a.p.clone().lerp(mid, 0.5).add(V(0, 0.25, 0)), mid, mid.clone().lerp(b.p, 0.6).add(V(0, 0.35, 0)), b.p], false, 'centripetal')); } }
  update(t) { const { plan } = this; const U = this.obj.userData; let i = 0; while (i < plan.length - 2 && t >= plan[i + 1].t) i++;
    const a = plan[i], b = plan[i + 1]; const c = this.curves[i]; const s = this.seed;
    let pos, yaw = a.yaw ?? 0, pitch = 0, beat = 0, fold = 1, flare = 0;
    if (!c || t <= a.t || t >= b.t) { // perched (or before / after the plan)
      const p = t <= a.t ? a.p : (t >= b.t && !c ? a.p : b.p); pos = p.clone(); yaw = (t >= b.t && c ? b.yaw : a.yaw) ?? 0;
      const hop = Math.max(0, Math.sin(t * 1.7 + s * 3)); U.hd.rotation.set(0.15 * Math.sin(t * 2.3 + s), 0.6 * Math.sin(t * 0.9 + s * 2) * (noise3(t * 0.7, s, 1) > 0 ? 1 : -1), 0);
      U.tail.rotation.x = 0.25 + 0.25 * Math.max(0, Math.sin(t * 3.1 + s)) ** 6; pos.y += 0.0;
      fold = 1; beat = 0; void hop;
    } else {
      const u = (t - a.t) / (b.t - a.t); const k = smoothstep(0, 1, u) * 0.6 + u * 0.4; pos = c.getPointAt(clamp(k)); const tan = c.getTangentAt(clamp(k));
      yaw = Math.atan2(tan.x, tan.z); pitch = -Math.asin(clamp(tan.y, -1, 1)) * 0.5;
      const land = b.yaw === undefined ? 0 : smoothstep(0.78, 0.96, u), take = a.yaw === undefined ? 0 : 1 - smoothstep(0.0, 0.12, u); /* waypoints (no yaw) are flown through */
      fold = 0; flare = land; beat = 1 - land * 0.7; U.hd.rotation.set(0, 0, 0); U.tail.rotation.x = -0.2 * land + 0.1;
      if (land > 0.85) fold = smoothstep(0.96, 1.0, u); pitch -= land * 0.5 + take * 0.3;
    }
    this.obj.position.copy(pos); this.obj.rotation.set(0, yaw, 0); U.body.rotation.x = pitch;
    // wings: beat 11 Hz in flight (the temporal samples blur it), flare = spread and tilted back, fold = closed on the back
    const w = beat > 0 ? Math.sin(t * TAU * 11 + s) * 1.1 * beat : 0; const open = (1 - fold) * (0.2 + 0.4 * flare);
    U.wl.rotation.set(-0.5 * flare, 0, -(w + open) * (1 - fold) - fold * 1.45 * 0 + fold * 0.0); U.wr.rotation.set(-0.5 * flare, 0, (w + open) * (1 - fold));
    U.wl.rotation.y = fold * 1.35; U.wr.rotation.y = -fold * 1.35; U.wl.rotation.z += fold * 0.25; U.wr.rotation.z -= fold * 0.25;
  }
}

// ---------------------------------------------------------------- squirrel
export function buildSquirrel(scale = 1.15) {
  const g = new THREE.Group(); g.name = 'squirrel'; const S = new THREE.Group(); S.scale.setScalar(scale); g.add(S);
  const fur = paint(0xb8673a), cream = paint(0xf0dcc0), dark = new THREE.MeshBasicMaterial({ color: 0x1a120c }), tailM = paint(0xc2733f);
  const body = new THREE.Group(); body.position.y = 0.07; S.add(body);
  body.add(M(new THREE.SphereGeometry(1, 16, 12).scale(0.045, 0.045, 0.085), fur, [0, 0, 0]));
  body.add(M(new THREE.SphereGeometry(1, 14, 10).scale(0.034, 0.035, 0.06), cream, [0, -0.012, 0.012]));
  const head = new THREE.Group(); head.position.set(0, 0.03, 0.085); body.add(head);
  head.add(M(new THREE.SphereGeometry(1, 16, 12).scale(0.034, 0.032, 0.04), fur)); head.add(M(new THREE.SphereGeometry(0.018, 10, 8), cream, [0, -0.01, 0.026]));
  for (const sx of [-1, 1]) { head.add(M(new THREE.SphereGeometry(0.0065, 8, 6), dark, [sx * 0.022, 0.01, 0.022])); head.add(M(new THREE.ConeGeometry(0.011, 0.028, 8), fur, [sx * 0.018, 0.04, -0.004], [0, 0, -sx * 0.25])); }
  head.add(M(new THREE.SphereGeometry(0.005, 6, 4), dark, [0, -0.002, 0.042]));
  const legs = []; for (const [sx, z, fr] of [[-1, 0.05, 1], [1, 0.05, 1], [-1, -0.05, 0], [1, -0.05, 0]]) { const j = new THREE.Group(); j.position.set(sx * 0.03, -0.02, z); body.add(j); j.add(M(new THREE.CapsuleGeometry(fr ? 0.01 : 0.015, fr ? 0.035 : 0.04, 4, 8).translate(0, -0.025, 0), fur)); legs.push(j); }
  // tail: a fat S-curve of overlapping puffs, re-posed every frame (curl up when sitting, stream back when running)
  const tail = new THREE.Group(); tail.position.set(0, 0.02, -0.08); body.add(tail); const puffs = [];
  for (let k = 0; k < 9; k++) { const p = M(new THREE.SphereGeometry(1, 12, 10), tailM); const r = 0.028 + 0.022 * Math.sin(Math.PI * (k + 1) / 10); p.scale.set(r * 1.15, r, r); tail.add(p); puffs.push(p); }
  g.userData = { S, body, head, legs, tail, puffs }; return g;
}
// plan: [{t, x, act: 'run'|'stop'|'sit'}] along a rail function railAt(x) -> Vector3 (top of the rail), heading +x or -x
export class Squirrel {
  // v18: continuous motion. The plan's run segments become an eased position curve (it accelerates and brakes, never
  // jumps to full speed), tabulated at 120 Hz and smoothed; the gallop's phase follows the distance travelled, so the legs
  // slow with the body; turns swing round over a quarter second; the tail trails the body's bounds and curls as it slows.
  constructor(plan, railAt) {
    this.obj = buildSquirrel(); this.plan = plan; this.railAt = railAt; const dt = 1 / 120; this.dt = dt;
    const t0 = plan[0].t, t1 = plan[plan.length - 1].t; const n = Math.ceil((t1 - t0) / dt) + 1; this.t0 = t0;
    const raw = new Float64Array(n), dirRaw = new Float64Array(n), sitRaw = new Float64Array(n), lookRaw = new Float64Array(n);
    for (let i = 0; i < n; i++) { const t = t0 + i * dt; let k = 0; while (k < plan.length - 2 && t >= plan[k + 1].t) k++; const a = plan[k], b = plan[k + 1]; const u = clamp((t - a.t) / Math.max(1e-6, b.t - a.t));
      const run = a.act === 'run'; const e = run ? (u < 0.18 ? 0.5 * (u / 0.18) ** 2 * 0.18 / 0.82 : u > 0.82 ? 1 - 0.5 * ((1 - u) / 0.18) ** 2 * 0.18 / 0.82 : (u - 0.09) / 0.82) : 0; // trapezoid velocity: accelerate, cruise, brake
      raw[i] = run ? lerp(a.x, b.x, clamp(e)) : a.x; dirRaw[i] = run ? (Math.sign(b.x - a.x) || 1) : (a.dir ?? 1);
      sitRaw[i] = a.act === 'sit' ? smoothstep(0, 0.2, u) * (1 - smoothstep(0.85, 1, u)) : 0; lookRaw[i] = a.act === 'sit' ? (a.look ?? 0) : 0; }
    const blur = (src, sig) => { const out = new Float64Array(n); const K = Math.ceil(3 * sig / dt); for (let i = 0; i < n; i++) { let s = 0, w = 0; for (let k = -K; k <= K; k++) { const j = Math.min(n - 1, Math.max(0, i + k)); const g = Math.exp(-0.5 * ((k * dt) / sig) ** 2); s += src[j] * g; w += g; } out[i] = s / w; } return out; };
    this.x = blur(raw, 0.05); this.dir = blur(dirRaw, 0.09); this.sit = blur(sitRaw, 0.06); this.look = blur(lookRaw, 0.12);
    this.dist = new Float64Array(n); for (let i = 1; i < n; i++) this.dist[i] = this.dist[i - 1] + Math.abs(this.x[i] - this.x[i - 1]);
    this.speed = new Float64Array(n); for (let i = 0; i < n; i++) { const a = this.x[Math.max(0, i - 1)], b = this.x[Math.min(n - 1, i + 1)]; this.speed[i] = Math.abs(b - a) / (2 * dt); }
    this.speed = blur(this.speed, 0.04); this.n = n;
  }
  at(arr, t) { const f = (t - this.t0) / this.dt; const i = Math.min(this.n - 2, Math.max(0, Math.floor(f))); const u = clamp(f - i); return arr[i] + (arr[i + 1] - arr[i]) * u; }
  update(t) {
    const U = this.obj.userData; const x = this.at(this.x, t), d = this.at(this.dist, t), v = this.at(this.speed, t), dir = this.at(this.dir, t), sit = this.at(this.sit, t), look = this.at(this.look, t);
    const m = clamp(v / 1.6); const ph = (d / 0.16) * TAU; // one bound every 16 cm
    const p = this.railAt(x); const bound = 0.045 * m * Math.pow(Math.max(0, Math.sin(ph)), 1.2);
    this.obj.position.set(p.x, p.y + bound, p.z); this.obj.rotation.set(0, Math.PI - Math.asin(clamp(dir)), 0); // dir -1..1 eases the turn: yaw +-pi/2 through pi (it faces the path, toward us) as it swings round
    U.body.rotation.x = -0.28 * m * Math.cos(ph) - 1.0 * sit; U.body.position.y = 0.07 + 0.045 * sit;
    const twitch = Math.sin(t * 3.1) * 0.5 + Math.sin(t * 7.7 + 1.3) * 0.25 + (Math.sin(t * 1.3) > 0.6 ? 0.25 : 0); // squirrels look round in quick jerks
    // v18b: alive while it sits: quick head turns that hold (watching her), a nibble with the forepaws, breathing, tail flicks
    const step = Math.floor(t * 2.3); const h1 = Math.sin(step * 12.9898) * 43758.5453; const jerkT = (h1 - Math.floor(h1)) * 1.4 - 0.5; const jerkP = Math.sin(step * 4.1) * 0.25;
    const flick = Math.pow(Math.max(0, Math.sin(t * 4.4 + 0.7)), 10); const nib = Math.sin(t * 13) * Math.max(0, Math.sin(t * 1.7)); U.body.position.y += 0.004 * Math.sin(t * 8.5) * sit; U.body.rotation.z = 0.06 * Math.sin(t * 2.9) * sit;
    U.head.rotation.set(sit * (0.9 + jerkP) + 0.12 * twitch * (1 - m) + 0.1 * m * Math.sin(ph + 0.6) + 0.08 * nib * sit, sit * lerp(look, jerkT, 0.55) + 0.35 * twitch * sit * 0.4, 0); this._flick = flick * sit; this._nib = nib * sit;
    U.legs.forEach((l, k) => { const front = k < 2; const g = Math.sin(ph + (front ? 0 : Math.PI) + (k % 2) * 0.35); l.rotation.x = g * 0.95 * m + (front ? -0.9 * sit - 0.35 * (this._nib || 0) * (k ? 1 : -1) : 0.3 * sit) + (1 - m) * (1 - sit) * (front ? -0.15 : 0.1); });
    U.puffs.forEach((pf, k) => { const s = (k + 1) / 9; const curl = sit * (1 - 0.65 * (this._flick || 0) * s) + (1 - m) * 0.45 * (1 - sit);
      const lagPh = ph - s * 2.4; const ang = lerp(0.25 + 0.3 * Math.sin(lagPh) * m, 1.4 + 1.6 * s, clamp(curl)); const dist = 0.03 + 0.24 * s;
      pf.position.set(0.006 * Math.sin(t * 4 + s * 5) + 0.01 * (1 - m) * Math.sin(t * 2.3 + s * 3), Math.sin(ang) * dist * (0.8 + 0.4 * curl) - 0.01 + 0.06 * s * m * Math.max(0, Math.sin(lagPh - 1)), -Math.cos(ang) * dist); });
  }
}
