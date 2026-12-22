// ASHEN by Claude.ai — space effects: cutting beams, impacts, kerf, warp in/out, dust, rocks.
// Everything here is a pure function of the time passed in (CLAUDE.md invariants): no state between frames, no Math.random.
// Two instanced Sprites objects carry every glow, spark and streak (glow = uniform along, streak = head bright, tail fading);
// one InstancedMesh carries the rocks. Usage per frame:  fx.begin({ cam }) ... any calls ... fx.end().
// All lengths in metres, times in film seconds. Vectors may be THREE.Vector3 or [x, y, z].
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Sprites } from '../../engine/fx.js';
import { rng, clamp, lerp, smoothstep as ss, noise3, fbm3, TAU } from '../../engine/math.js';
import { SPEED, SUN_DIR } from './layout.js';

/* ---------------------------------------------------------------- small vector helpers on plain arrays */
const A3 = (p) => (Array.isArray(p) ? p : [p.x, p.y, p.z]);
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len3 = (a) => Math.hypot(a[0], a[1], a[2]);
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm3 = (a) => { const l = len3(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const frameOf = (n) => { const a = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; const t1 = norm3(cross3(a, n)); return [t1, cross3(n, t1)]; };
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const SUN = A3(SUN_DIR);

/* blackbody-ish ramp: h in 0..1 (0 dark, 0.2 dull red, 0.4 orange, 0.6 yellow-orange, 0.8 yellow, 1 white hot). HDR rgb. */
const HEAT = [[0, 0, 0, 0], [0.08, 0.25, 0.01, 0], [0.2, 0.9, 0.07, 0.005], [0.4, 2.0, 0.38, 0.03], [0.6, 3.2, 1.15, 0.15], [0.8, 3.8, 2.3, 0.6], [1, 6, 5, 3.6]];
export function heatRGB(h, out = [0, 0, 0]) {
  h = h < 0 ? 0 : h > 1 ? 1 : h; let i = 1; while (i < HEAT.length - 1 && HEAT[i][0] < h) i++;
  const a = HEAT[i - 1], b = HEAT[i]; const k = (h - a[0]) / (b[0] - a[0]);
  out[0] = a[1] + (b[1] - a[1]) * k; out[1] = a[2] + (b[2] - a[2]) * k; out[2] = a[3] + (b[3] - a[3]) * k; return out;
}
const tintOf = (c, dflt) => { if (c == null) return dflt; const k = Array.isArray(c) ? new THREE.Color(c[0], c[1], c[2]) : new THREE.Color(c); const m = Math.max(k.r, k.g, k.b, 1e-4); return [k.r / m, k.g / m, k.b / m]; };
const AMBER = [1.0, 0.52, 0.12];
const flick = (t, s) => 1 + 0.05 * Math.sin(t * 71 + s * 2.3) + 0.04 * Math.sin(t * 173 + s * 5.1) + 0.03 * Math.sin(t * 37 + s);

/* v24: the pull towards the black hole. pull = { k 0..1 (ramped by the caller), to (world point), t0 (time the pull began, default none), span (s of travel assumed when t0 is absent, default 3) }.
   Speed grows as k^1.5 (PULL_V m/s at k = 1); the displacement is speed x elapsed (a pure function of t and k; the k' term only shows while k is still ramping). */
const PULL_V = 260;
const pullOf = (t, pull) => {
  if (!pull || !(pull.k > 0.001)) return null;
  const k = clamp(pull.k, 0, 1), v = PULL_V * Math.pow(k, 1.5), el = pull.t0 != null ? Math.max(0, t - pull.t0) * 0.6 : (pull.span ?? 3);
  return { k, v, s: v * el, to: A3(pull.to) };
};

/* the lens flare ghosts: [k (position = source screen position x k; k < 0 mirrors through the centre), size (half-frame heights), 0 disc | 1 ring, tint, strength] */
const FLARE_GHOSTS = [
  [-0.32, 0.055, 0, [0.5, 0.8, 1.0], 0.9], [-0.58, 0.14, 1, [1.0, 0.7, 0.4], 0.8], [-0.95, 0.30, 0, [0.7, 0.5, 1.0], 0.38],
  [0.46, 0.09, 1, [0.6, 1.0, 0.8], 0.7], [-1.4, 0.19, 1, [1.0, 0.55, 0.45], 0.55], [-2.0, 0.07, 0, [0.6, 0.8, 1.0], 0.8],
];

export function makeFX({ maxSprites = 12000, motes = 1400, pixelAngle = 0.0011, rocks: rockOpt = {} } = {}) {
  const group = new THREE.Group(); group.name = 'spacefx'; group.userData.noBatch = true;
  const glow = new Sprites(maxSprites, { falloff: 2.2, tailFade: 1.0 });
  const streak = new Sprites(maxSprites, { falloff: 1.8, tailFade: 0.06 });
  for (const s of [glow, streak]) { s.userData.noBatch = true; s.material.depthWrite = false; s.material.toneMapped = false; group.add(s); }
  glow.renderOrder = 10; streak.renderOrder = 11;
  let cam = null; const stats = { glow: 0, streak: 0, peakGlow: 0, peakStreak: 0 };

  /* the camera: THREE.Camera | { pos, look } | Vector3 | null. fwd/right/up only known with a look point or a Camera. */
  const camOf = (c) => {
    if (!c) return null; let pos, fwd = null;
    if (c.isCamera) { c.updateMatrixWorld(true); pos = c.getWorldPosition(new THREE.Vector3()).toArray(); fwd = c.getWorldDirection(new THREE.Vector3()).toArray(); }
    else if (c.pos) { pos = A3(c.pos); if (c.look) fwd = norm3(sub3(A3(c.look), pos)); }
    else pos = A3(c);
    let right = [1, 0, 0], up = [0, 1, 0];
    if (fwd) { right = norm3(cross3(fwd, [0, 1, 0])); if (len3(right) < 0.01) right = [1, 0, 0]; up = cross3(right, fwd); }
    return { pos, fwd, right, up };
  };

  /* one sprite with a pixel floor (thin things never drop under ~minPx pixels, energy kept by sqrt) and a lens-distance fade */
  function put(pool, h, t, size, r, g, b, a, minPx = 1.2, n0 = 0, n1 = 0, seam = false) {
    let s = size, aa = a;
    if (cam && cam.fwd && (h !== t)) { /* clip streaks to the front of the lens (a quad crossing the camera plane would flip) */
      const za = (h[0] - cam.pos[0]) * cam.fwd[0] + (h[1] - cam.pos[1]) * cam.fwd[1] + (h[2] - cam.pos[2]) * cam.fwd[2], zb = (t[0] - cam.pos[0]) * cam.fwd[0] + (t[1] - cam.pos[1]) * cam.fwd[1] + (t[2] - cam.pos[2]) * cam.fwd[2], zn = 0.5;
      if (za < zn && zb < zn) return; if (za < zn) h = lerp3(h, t, (zn - za) / (zb - za)); else if (zb < zn) t = lerp3(t, h, (zn - zb) / (za - zb));
    }
    if (cam) {
      const mx = (h[0] + t[0]) * 0.5 - cam.pos[0], my = (h[1] + t[1]) * 0.5 - cam.pos[1], mz = (h[2] + t[2]) * 0.5 - cam.pos[2];
      const d = Math.sqrt(mx * mx + my * my + mz * mz);
      if (cam.fwd && (mx * cam.fwd[0] + my * cam.fwd[1] + mz * cam.fwd[2]) < 0.25) return;
      if (minPx > 0) { const sm = d * pixelAngle * minPx; if (sm > s) { aa *= Math.sqrt(s / sm); s = sm; } }
      if (n1 > 0) aa *= ss(n0, n1, d);
    }
    if (aa < 0.004) return;
    if (seam) { /* polyline piece: inset both ends so neighbours (falloff 2.2) sum to an even line */
      const dx = t[0] - h[0], dy = t[1] - h[1], dz = t[2] - h[2], L = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (L > 1e-6) { const ins = Math.min(0.27 * s, L * 0.4) / L; h = [h[0] + dx * ins, h[1] + dy * ins, h[2] + dz * ins]; t = [t[0] - dx * ins, t[1] - dy * ins, t[2] - dz * ins]; }
    }
    pool.push(h[0], h[1], h[2], t[0], t[1], t[2], s, r, g, b, aa > 1 ? 1 : aa);
  }
  const dist = (p) => (cam ? Math.hypot(p[0] - cam.pos[0], p[1] - cam.pos[1], p[2] - cam.pos[2]) : 60);
  /* a soft halo with no visible rim: three stacked layers (R, 0.55R, 0.28R) give a peaked, gaussian-like profile */
  const halo = (P, R, r, g, b, a, minPx, n0, n1) => { put(glow, P, P, R, r, g, b, a * 0.42, minPx, n0, n1); put(glow, P, P, R * 0.55, r, g, b, a * 0.34, minPx, n0, n1); put(glow, P, P, R * 0.28, r, g, b, a * 0.24, minPx, n0, n1); };
  /* a tapered anamorphic streak: bright at the centre, fading to nothing at both ends */
  const anam = (P, right, Lh, w, r, g, b, a, n0, n1) => { for (const sg of [1, -1]) put(streak, P, [P[0] + right[0] * Lh * sg, P[1] + right[1] * Lh * sg, P[2] + right[2] * Lh * sg], w, r, g, b, a, 1.4, n0, n1); };

  /* ------------------------------------------------------------ v24: lens space
     A point in screen units (x right, y up; the frame is y -1..1, x -aspect..aspect) drawn 2.5 m in front of the lens, so it lies over the whole picture
     (the lens flare, the whip, the blinding flashes). Sizes are in half-frame heights. Needs a camera with a look point or a Camera in begin({ cam }).
     o.lens (mm, default 35; the engine's 24 mm gate), o.aspect (default 16/9), o.roll (rad, default 0). */
  const LD = 2.5;
  const lensOf = (o = {}) => {
    if (!cam || !cam.fwd) return null; let r = cam.right, u = cam.up;
    if (o.roll) { const c = Math.cos(o.roll), s = Math.sin(o.roll); r = [cam.right[0] * c + cam.up[0] * s, cam.right[1] * c + cam.up[1] * s, cam.right[2] * c + cam.up[2] * s]; u = [cam.up[0] * c - cam.right[0] * s, cam.up[1] * c - cam.right[1] * s, cam.up[2] * c - cam.right[2] * s]; }
    return { asp: o.aspect ?? 16 / 9, tv: 12 / (o.lens ?? 35), r, u, f: cam.fwd, p: cam.pos };
  };
  const lpt = (L, x, y) => { const k = L.tv * LD; return [L.p[0] + L.f[0] * LD + (L.r[0] * x + L.u[0] * y) * k, L.p[1] + L.f[1] * LD + (L.r[1] * x + L.u[1] * y) * k, L.p[2] + L.f[2] * LD + (L.r[2] * x + L.u[2] * y) * k]; };
  const lproj = (L, P) => { const dx = P[0] - L.p[0], dy = P[1] - L.p[1], dz = P[2] - L.p[2]; const z = dx * L.f[0] + dy * L.f[1] + dz * L.f[2]; if (z < 0.5) return null; const k = 1 / (z * L.tv); return [(dx * L.r[0] + dy * L.r[1] + dz * L.r[2]) * k, (dx * L.u[0] + dy * L.u[1] + dz * L.u[2]) * k, z]; };
  const lg = (L, x, y, hh, r, g, b, a, minPx = 1.2) => { const p = lpt(L, x, y); put(glow, p, p, hh * L.tv * LD, r, g, b, a, minPx); };
  const ls = (L, x0, y0, x1, y1, hh, r, g, b, a, minPx = 1.4) => { put(streak, lpt(L, x0, y0), lpt(L, x1, y1), hh * L.tv * LD, r, g, b, a, minPx); };
  const lring = (L, cx, cy, R, w, r, g, b, a, seg = 28) => { for (let k = 0; k < seg; k++) { const a0 = (k / seg) * TAU, a1 = ((k + 1) / seg) * TAU; put(glow, lpt(L, cx + R * Math.cos(a0), cy + R * Math.sin(a0)), lpt(L, cx + R * Math.cos(a1), cy + R * Math.sin(a1)), w * L.tv * LD, r, g, b, a, 1.2, 0, 0, true); } };
  /* a long thin anamorphic line through (x, y): bright thin core, a soft sheath, an optional accent fringe either side */
  const lanam = (L, x, y, half, w, r, g, b, a, fringe = null) => {
    for (const sg of [1, -1]) {
      ls(L, x, y, x + sg * half, y, w, r * 3.2, g * 3.6, b * 4.4, Math.min(1, a), 1.4);
      ls(L, x, y, x + sg * half * 0.8, y, w * 4.5, r * 0.8, g * 0.95, b * 1.2, 0.34 * a, 1.6);
      ls(L, x, y, x + sg * half * 0.5, y, w * 18, r * 0.22, g * 0.28, b * 0.4, 0.14 * a, 1.8);
      if (fringe) for (const dy of [1, -1]) ls(L, x, y + dy * w * 5, x + sg * half * 0.7, y + dy * w * 5, w * 1.5, fringe[0] * 1.6, fringe[1] * 1.6, fringe[2] * 1.6, 0.3 * a, 1.2);
    }
  };

  /* ------------------------------------------------------------ rocks */
  const rocks = (() => {
    const K = rockOpt.count ?? 14, clearance = rockOpt.clearance ?? 140, every = rockOpt.every ?? 5.0, seed = rockOpt.seed ?? 5;
    let g = new THREE.IcosahedronGeometry(1, 12); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g, 1e-4);
    const P = g.attributes.position; const col = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i); const l = Math.hypot(x, y, z); const nx = x / l, ny = y / l, nz = z / l;
      const big = fbm3(nx * 1.3 + 3.1, ny * 1.3 - 1.7, nz * 1.3 + 0.4, 4, 2.1, 0.5);
      const ridge = 1 - Math.abs(noise3(nx * 3.4 + 7, ny * 3.4, nz * 3.4 - 2));
      const cr = ss(0.30, 0.55, noise3(nx * 2.3 + 11, ny * 2.3 + 5, nz * 2.3));
      const r = 1 + 0.26 * big + 0.04 * ridge * ridge - 0.05 * cr + 0.012 * noise3(nx * 7, ny * 7, nz * 7) + 0.05 * noise3(nx * 4.2 + 2, ny * 4.2, nz * 4.2 - 5);
      P.setXYZ(i, nx * r, ny * r, nz * r);
      const sh = 0.62 + 0.55 * ss(-0.25, 0.35, big) - 0.28 * cr + 0.12 * noise3(nx * 14, ny * 14 + 3, nz * 14);
      col[i * 3] = sh; col[i * 3 + 1] = sh * 0.97; col[i * 3 + 2] = sh * 0.94;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.96, metalness: 0.04 });
    const mesh = new THREE.InstancedMesh(g, mat, K); mesh.frustumCulled = false; mesh.userData.noBatch = true; mesh.castShadow = false; mesh.receiveShadow = false;
    const r = rng(seed * 101 + 7); const LOOP = K * SPEED * every; const list = [];
    const tints = [[0.17, 0.15, 0.135], [0.14, 0.13, 0.125], [0.19, 0.16, 0.13], [0.12, 0.11, 0.105]];
    for (let k = 0; k < K; k++) {
      const R = clearance + 14 + 170 * Math.pow(r(), 1.3), az = k * 2.39996 + 0.5 * r();
      const size = lerp(0.5, 8, Math.pow(r(), 1.6)) * Math.sqrt(R / clearance);
      list.push({ k, R, az, z0: (k + 0.5 + 0.35 * (r() - 0.5)) * SPEED * every - LOOP / 2, size, ax: [size * (0.8 + 0.45 * r()), size * (0.55 + 0.45 * r()), size * (0.8 + 0.5 * r())],
        q0: new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * TAU, r() * TAU, r() * TAU)), axis: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), rate: 0.05 + 0.3 * r(), tint: tints[k % tints.length] });
      mesh.setColorAt(k, new THREE.Color(...tints[k % tints.length]));
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    const _m2 = new THREE.Matrix4(); const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
    const zOf = (o, t) => { const z = o.z0 - SPEED * t; return ((((z + LOOP / 2) % LOOP) + LOOP) % LOOP) - LOOP / 2; };
    const posOf = (k, t, out = new THREE.Vector3()) => { const o = list[k]; return out.set(o.R * Math.cos(o.az), o.R * Math.sin(o.az), zOf(o, t)); };
    return {
      mesh, list, count: K, loop: LOOP, pos: posOf, zOf: (k, t) => zOf(list[k], t),
      /* time at which rock k crosses z = z (first time at or after t0) */
      passTime(k, z = 0, t0 = 0) { const o = list[k]; let n = (o.z0 - z) / SPEED; n += Math.ceil((t0 - n) / (LOOP / SPEED)) * (LOOP / SPEED); return n; },
      /* update(t, { pull: { k, to, t0?, span? } }): with a pull the rocks stream towards `to` with growing speed and stretch along their motion (pure in t and k) */
      update(t, uo = {}) {
        const pl = pullOf(t, uo && uo.pull);
        for (let k = 0; k < K; k++) {
          const o = list[k]; const z = zOf(o, t); const vis = 1 - ss(0.8 * LOOP / 2, LOOP / 2, Math.abs(z)); const sc = Math.max(1e-3, vis);
          _p.set(o.R * Math.cos(o.az), o.R * Math.sin(o.az), z); _q.setFromAxisAngle(o.axis, o.rate * t + (pl ? pl.k * 1.5 * (0.6 + o.rate * 4) : 0)).multiply(o.q0); _s.set(o.ax[0] * sc, o.ax[1] * sc, o.ax[2] * sc);
          if (pl) { /* shift towards the target, then stretch along the line of travel about the rock's centre */
            let dx = pl.to[0] - _p.x, dy = pl.to[1] - _p.y, dz = pl.to[2] - _p.z; const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
            _p.x += dx * pl.s; _p.y += dy * pl.s; _p.z += dz * pl.s;
            const st = 1 + Math.min(7, 8 * pl.k * pl.k * pl.k); const e = st - 1;
            _m.compose(_p, _q, _s);
            _m2.set(1 + e * dx * dx, e * dx * dy, e * dx * dz, -e * dx * (dx * _p.x + dy * _p.y + dz * _p.z),
              e * dx * dy, 1 + e * dy * dy, e * dy * dz, -e * dy * (dx * _p.x + dy * _p.y + dz * _p.z),
              e * dx * dz, e * dy * dz, 1 + e * dz * dz, -e * dz * (dx * _p.x + dy * _p.y + dz * _p.z), 0, 0, 0, 1);
            _m.premultiply(_m2);
          } else _m.compose(_p, _q, _s);
          mesh.setMatrixAt(k, _m);
        }
        mesh.instanceMatrix.needsUpdate = true;
      },
    };
  })();
  group.add(rocks.mesh);

  /* ------------------------------------------------------------ dust: fixed in space, wrapped round this frame's lens */
  const CELL = 260;
  const DUSTS = (() => { const r = rng(77); return Array.from({ length: motes }, () => [r() * CELL, r() * CELL, r() * CELL, 0.45 + 0.9 * r(), r() * TAU, 0.6 + 2.4 * r()]); })();

  /* ------------------------------------------------------------ the object */
  const fx = {
    group, rocks, glow, streak, stats, heatRGB,
    begin(o = {}) { glow.begin(); streak.begin(); const c = o && o.cam !== undefined ? o.cam : (o && (o.pos || o.isCamera || o.isVector3) ? o : null); cam = camOf(c); return fx; },
    end() { stats.glow = glow.n; stats.streak = streak.n; stats.peakGlow = Math.max(stats.peakGlow, glow.n); stats.peakStreak = Math.max(stats.peakStreak, streak.n); glow.end(); streak.end(); return fx; },

    /* ---------------------------------------------------------- 1. beam
       beam(from, to, { t, power 0..1, seed, color (hex | [r,g,b] accent tint, default hot amber), cam }) */
    beam(from, to, o = {}) {
      const t = o.t ?? 0, power = clamp(o.power ?? 1, 0, 1.5), seed = o.seed ?? 0; if (power < 0.01) return;
      if (o.cam !== undefined) cam = camOf(o.cam);
      let A = A3(from).slice(), B = A3(to).slice();
      if (cam && cam.fwd) { /* clip to in front of the lens */
        const za = dot3(sub3(A, cam.pos), cam.fwd), zb = dot3(sub3(B, cam.pos), cam.fwd), zn = 0.6;
        if (za < zn && zb < zn) return; if (za < zn) A = lerp3(A, B, (zn - za) / (zb - za)); else if (zb < zn) B = lerp3(B, A, (zn - zb) / (za - zb));
      }
      { const D0 = sub3(B, A), L0 = len3(D0); if (L0 > 1) { const pb = 0.35 / L0; B = [B[0] - D0[0] * pb, B[1] - D0[1] * pb, B[2] - D0[2] * pb]; } } /* stop 0.35 m short of the metal: the spot glow covers the gap, no hard depth cut */
      const D = sub3(B, A); const L = len3(D); if (L < 0.05) return; const dir = [D[0] / L, D[1] / L, D[2] / L];
      const tint = tintOf(o.color, AMBER); const f = flick(t, seed) * power;
      /* distance from the lens to the segment: a beam never fogs the lens */
      let near = 1; if (cam) { const w = sub3(cam.pos, A); const s = clamp(dot3(w, dir), 0, L); near = ss(0.6, 3.5, Math.hypot(A[0] + dir[0] * s - cam.pos[0], A[1] + dir[1] * s - cam.pos[1], A[2] + dir[2] * s - cam.pos[2])); }
      const wh = (k) => [lerp(1, tint[0], k), lerp(1, tint[1], k), lerp(1, tint[2], k)];
      /* close up the layers are capped by their angle from the lens (a beam is thin, never a solid tube) */
      let dn = 1e9; if (cam) { const w = sub3(cam.pos, A); const s = clamp(dot3(w, dir), 0, L); dn = Math.hypot(A[0] + dir[0] * s - cam.pos[0], A[1] + dir[1] * s - cam.pos[1], A[2] + dir[2] * s - cam.pos[2]); }
      const cp = (size, ang) => Math.min(size, Math.max(0.004, dn * ang));
      const hotT = wh(0.55), cT = wh(0.12);
      /* wide faint halo, warm sheath, hot mid, white-hot core (screen-facing sprites: they never read as a solid tube) */
      put(glow, A, B, cp(1.05, 0.045), tint[0] * 0.55, tint[1] * 0.28, tint[2] * 0.12, 0.14 * f * near, 0);
      put(glow, A, B, cp(0.36, 0.014), tint[0] * 1.9, tint[1] * 0.95, tint[2] * 0.3, 0.42 * f * near, 1.6);
      put(glow, A, B, cp(0.12, 0.0055), hotT[0] * 3.6, hotT[1] * 2.6, hotT[2] * 1.4, 0.85 * f * near, 1.3);
      put(glow, A, B, cp(0.036, 0.0016), cT[0] * 8.5, cT[1] * 8, cT[2] * 7.4, f * near, 1.1);
      /* swelling near the muzzle: stacked tapered sheaths (head bright, fading along) and a muzzle bloom */
      const dA = dist(A); const sw = 0.85 + 0.15 * Math.sin(t * 23 + seed);
      for (const [fr, sz, a] of [[0.1, 0.9, 0.2], [0.22, 0.6, 0.22], [0.42, 0.42, 0.2]]) {
        const E = [A[0] + dir[0] * Math.min(L, 70 * fr), A[1] + dir[1] * Math.min(L, 70 * fr), A[2] + dir[2] * Math.min(L, 70 * fr)];
        put(streak, A, E, Math.min(sz * sw, Math.max(0.05, dA * 0.03)), tint[0] * 1.6, tint[1] * 0.85, tint[2] * 0.3, a * f * near, 1.2);
      }
      put(glow, A, A, Math.min(0.75 * sw, Math.max(0.08, dA * 0.05)), tint[0] * 2.4, tint[1] * 1.5, tint[2] * 0.8, 0.5 * f * near, 1.5, 2, 6);
      put(glow, A, A, 0.22, 6, 5.2, 4.4, 0.8 * f * near, 1.2, 2, 6);
      /* energy pulses running down the beam (a faint travelling shimmer, 3 m comets) */
      for (let j = 0; j < 6; j++) {
        const ph = (t * (1.1 + 0.13 * j) + j / 6 + seed * 0.37) % 1; const s = ph * L; const hd = Math.min(L, s), tl = Math.max(0, s - 3.2);
        const H = [A[0] + dir[0] * hd, A[1] + dir[1] * hd, A[2] + dir[2] * hd], T = [A[0] + dir[0] * tl, A[1] + dir[1] * tl, A[2] + dir[2] * tl];
        put(streak, H, T, 0.075, 6, 5, 3.6, 0.5 * f * near * Math.sin(Math.PI * ph) ** 0.5, 1.2);
      }
    },

    /* ---------------------------------------------------------- 2. impact
       impact(point, normal, { t, power, seed, cam, vel (hit point's velocity, m/s: sparks stay where they were born), dir (beam travel dir),
                              tOn, tOff (beam start / stop; keep calling for ~2 s after tOff and the particles finish their flight) })
       returns { light: { pos: [x,y,z], color: hex, rgb, intensity (PointLight, decay 2), distance, decay }, live } */
    impact(point, normal, o = {}) {
      const t = o.t ?? 0, power = clamp(o.power ?? 1, 0, 1.5), seed = (o.seed ?? 1) | 0; if (o.cam !== undefined) cam = camOf(o.cam);
      const P = A3(point), N = norm3(A3(normal)), [T1, T2] = frameOf(N); const vel = o.vel ? A3(o.vel) : [0, 0, 0];
      const bd = o.dir ? norm3(A3(o.dir)) : null; const tOn = o.tOn ?? -1e9, tOff = o.tOff ?? 1e9;
      const live = t < tOn ? 0 : t < tOff ? 1 : Math.exp(-(t - tOff) / 0.08); const fl = flick(t, seed) * (0.9 + 0.1 * Math.sin(t * 301 + seed));
      const light = { pos: [P[0] + N[0] * 0.9, P[1] + N[1] * 0.9, P[2] + N[2] * 0.9], color: 0xffa860, rgb: [1.0, 0.62, 0.3], intensity: 8 * power * fl * live, distance: 40, decay: 2 };
      let R = N; if (bd) { const k = dot3(bd, N); R = norm3([bd[0] - 2 * k * N[0], bd[1] - 2 * k * N[1], bd[2] - 2 * k * N[2]]); }
      const AX = norm3([N[0] + 0.55 * R[0] - 0.02 * vel[0], N[1] + 0.55 * R[1] - 0.02 * vel[1], N[2] + 0.55 * R[2] - 0.02 * vel[2]]); const [U1, U2] = frameOf(AX);
      const d0 = dist(P); const rgb = [0, 0, 0];
      /* a spray of straight-line particles born at a fixed rate: cfg { rate, life:[a,b], speed:[a,b,pow], cone (cos of half angle), salt, keep } */
      const spray = (cfg, draw) => {
        const iMax = Math.floor(Math.min(t, tOff) * cfg.rate), iMin = Math.floor(Math.max(t - cfg.life[1], tOn) * cfg.rate);
        for (let i = iMin; i <= iMax; i++) {
          const born = i / cfg.rate; if (born < tOn || born > tOff) continue; const age = t - born; if (age < 0) continue;
          const r = rng(seed * 7919 + i * 104729 + cfg.salt); const life = lerp(cfg.life[0], cfg.life[1], r()); if (age > life) continue; if (r() > cfg.keep * power) continue;
          const cz = 1 - r() * (1 - cfg.cone), sz = Math.sqrt(1 - cz * cz), ph = r() * TAU; const c1 = Math.cos(ph) * sz, c2 = Math.sin(ph) * sz;
          let dx = AX[0] * cz + U1[0] * c1 + U2[0] * c2, dy = AX[1] * cz + U1[1] * c1 + U2[1] * c2, dz = AX[2] * cz + U1[2] * c1 + U2[2] * c2;
          const dn = dx * N[0] + dy * N[1] + dz * N[2]; if (dn < 0.06) { dx += N[0] * (0.06 - dn); dy += N[1] * (0.06 - dn); dz += N[2] * (0.06 - dn); const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l; }
          const sp = cfg.speed[0] + (cfg.speed[1] - cfg.speed[0]) * Math.pow(r(), cfg.speed[2]);
          const jx = (r() - 0.5) * 0.12, jy = (r() - 0.5) * 0.12, jz = (r() - 0.5) * 0.12;
          const wvx = dx * sp - vel[0], wvy = dy * sp - vel[1], wvz = dz * sp - vel[2];
          const px = P[0] + jx + N[0] * 0.05 + wvx * age, py = P[1] + jy + N[1] * 0.05 + wvy * age, pz = P[2] + jz + N[2] * 0.05 + wvz * age;
          draw(age, age / life, r, [px, py, pz], [wvx, wvy, wvz], sp);
        }
      };
      /* sparks: white to orange to red as they cool, velocity streaks, zero gravity */
      spray({ rate: 200, life: [0.5, 1.5], speed: [4, 30, 2.0], cone: 0.42, salt: 17, keep: 1 }, (age, a01, r, p, wv) => {
        const h = Math.pow(1 - a01, 1.3) * (0.55 + 0.3 * r()); heatRGB(h, rgb); const sl = Math.min(age + 0.01, 0.05 + 0.05 * r());
        const tail = [p[0] - wv[0] * sl, p[1] - wv[1] * sl, p[2] - wv[2] * sl];
        put(streak, p, tail, 0.0035 + 0.004 * r(), rgb[0], rgb[1], rgb[2], Math.min(1, 1.3 * Math.pow(h, 0.6)) * (1 - ss(0.82, 1, a01)), 1.3, 1.2, 4);
      });
      /* molten droplets: slower bright beads in a wider fan */
      spray({ rate: 30, life: [1.4, 2.8], speed: [1.2, 5, 1.3], cone: 0.0, salt: 91, keep: 1 }, (age, a01, r, p, wv) => {
        const h = 0.85 * Math.pow(1 - a01, 1.15); heatRGB(h, rgb); const sz = 0.011 + 0.014 * r();
        put(streak, p, [p[0] - wv[0] * 0.03, p[1] - wv[1] * 0.03, p[2] - wv[2] * 0.03], sz, rgb[0] * 1.1, rgb[1] * 1.1, rgb[2] * 1.1, Math.min(1, 1.2 * Math.pow(h, 0.5)) * (1 - ss(0.85, 1, a01)), 1.4, 1.5, 4.5);
      });
      /* vapour plume: soft puffs along the normal, lit warm by the spot, fading */
      { const rate = 8, life = [1.5, 2.4]; const iMax = Math.floor(Math.min(t, tOff) * rate), iMin = Math.floor(Math.max(t - life[1], tOn) * rate);
        for (let i = iMin; i <= iMax; i++) {
          const born = i / rate; if (born < tOn || born > tOff) continue; const age = t - born; const r = rng(seed * 6007 + i * 7243 + 5); const lf = lerp(life[0], life[1], r()); if (age < 0 || age > lf) continue;
          const a01 = age / lf; const k = 1.4, f = (1 - Math.exp(-k * age)) / k; const up = 2.2 + 2.6 * r(), l1 = (r() - 0.5) * 1.6, l2 = (r() - 0.5) * 1.6;
          const px = P[0] - vel[0] * age + (N[0] * up + T1[0] * l1 + T2[0] * l2) * f, py = P[1] - vel[1] * age + (N[1] * up + T1[1] * l1 + T2[1] * l2) * f, pz = P[2] - vel[2] * age + (N[2] * up + T1[2] * l1 + T2[2] * l2) * f;
          const hot = Math.exp(-Math.hypot(px - P[0], py - P[1], pz - P[2]) / 2.4) * 0.9 * (1 - 0.5 * a01) * live;
          const sz = Math.min(0.5 + 1.9 * Math.sqrt(a01), Math.max(0.2, d0 * 0.12)); const env = Math.pow(Math.sin(Math.PI * Math.pow(a01, 0.55)), 1.2);
          const pp = [px + N[0] * sz * 0.9, py + N[1] * sz * 0.9, pz + N[2] * sz * 0.9]; /* lifted off the metal: no hard cut by the depth test */
          put(glow, pp, pp, sz, lerp(0.09, 1.25, hot), lerp(0.075, 0.5, hot), lerp(0.065, 0.14, hot), 0.13 * power * env, 0, 4, 14);
        } }
      /* the white-hot spot (a glow, never a disc: three soft layers; lifted off the surface towards the lens) */
      if (live > 0.01) {
        const lift = (s) => { let L = [N[0] * s * 0.9, N[1] * s * 0.9, N[2] * s * 0.9]; if (cam) { const c = norm3(sub3(cam.pos, P)); L = [L[0] + c[0] * s * 0.9, L[1] + c[1] * s * 0.9, L[2] + c[2] * s * 0.9]; } return [P[0] + L[0], P[1] + L[1], P[2] + L[2]]; };
        const q = fl * live * power; let h;
        const cpz = (size, ang) => { const c = Math.min(size, d0 * ang); return [c, Math.pow(c / size, 0.6)]; }; let cz;
        cz = cpz(0.14, 0.02); h = lift(cz[0]); put(glow, h, h, cz[0], 8, 7.2, 6, Math.min(1, q * cz[1]), 1.8, 1.2, 4);
        cz = cpz(0.55, 0.07); h = lift(cz[0]); put(glow, h, h, cz[0], 3.0, 1.5, 0.45, 0.8 * q * cz[1], 2.2, 1.5, 5);
        cz = cpz(1.8, 0.14); h = lift(cz[0]); put(glow, h, h, cz[0], 1.1, 0.4, 0.09, 0.36 * q * cz[1], 2.6, 2.5, 8);
        cz = cpz(4.5, 0.28); h = lift(cz[0]); put(glow, h, h, cz[0], 0.5, 0.15, 0.03, 0.16 * q * cz[1], 3, 3, 10);
      }
      return { light, live };
    },

    /* ---------------------------------------------------------- 3. kerf
       kerf(points3d, cutTimes, t, { normal, seed, width, cool (s, default 3.3), flakes (density, default 1), cam })
       cutTimes[i] = time the beam passed points3d[i] (monotonic along the path; a point not yet cut: time > t). */
    kerf(points, cutTimes, t, o = {}) {
      if (o.cam !== undefined) cam = camOf(o.cam);
      const N = norm3(A3(o.normal ?? [0, 0, 1])), [T1, T2] = frameOf(N); const seed = (o.seed ?? 1) | 0, w = o.width ?? 0.022, cool = o.cool ?? 3.3, fd = o.flakes ?? 1, maxSeg = o.maxSeg ?? 0.6;
      const rgb = [0, 0, 0]; const lift = w * 1.6 + 0.04;
      for (let i = 0; i < points.length - 1; i++) {
        const c0 = cutTimes[i], c1 = cutTimes[i + 1]; if (!(c0 <= t)) break;
        const p0 = A3(points[i]); let p1 = A3(points[i + 1]); let ce = c1;
        if (!(c1 <= t)) { const k = clamp((t - c0) / Math.max(1e-6, c1 - c0)); p1 = lerp3(p0, p1, k); ce = t; }
        const D = sub3(p1, p0); const L = len3(D); if (L < 1e-4) continue; const dir = [D[0] / L, D[1] / L, D[2] / L]; const n = Math.max(1, Math.ceil(L / maxSeg));
        for (let j = 0; j < n; j++) {
          const f0 = j / n, f1 = (j + 1) / n; const ca = lerp(c0, ce, f0), cb = lerp(c0, ce, f1);
          const a = lerp3(p0, p1, f0), b = lerp3(p0, p1, f1); const age = t - 0.5 * (ca + cb);
          /* a flake peels off (up to two candidates per piece, stable hash) */
          for (let c = 0; c < 2; c++) {
            const r = rng(seed * 4099 + (i * 64 + j) * 13 + c * 7 + 1); if (r() > 0.17 * fd) continue;
            const spawn = ca + 0.05 + 0.5 * r(), life = 3.0 + 3.0 * r(), fa = t - spawn; if (fa < 0 || fa > life) continue;
            const sz = 0.03 + 0.06 * r(), vn = 0.25 + 0.9 * r(), v1 = (r() - 0.5) * 0.7, v2 = (r() - 0.5) * 0.7, ph = r() * TAU, spin = 2 + 7 * r(), wob = 0.06 * Math.sin(fa * 1.7 + ph);
            const q = 1 - Math.exp(-fa * 0.9); const dd = vn * (q / 0.9);
            const px = a[0] + N[0] * (0.05 + dd) + T1[0] * (v1 * fa + wob) + T2[0] * v2 * fa, py = a[1] + N[1] * (0.05 + dd) + T1[1] * (v1 * fa + wob) + T2[1] * v2 * fa, pz = a[2] + N[2] * (0.05 + dd) + T1[2] * (v1 * fa + wob) + T2[2] * v2 * fa;
            const hot = 0.78 * Math.pow(Math.max(0, 1 - fa / 1.7), 1.4); heatRGB(hot, rgb);
            const tumble = 0.25 + 0.75 * Math.pow(Math.abs(Math.sin(fa * spin + ph)), 3);
            const ash = 0.2 * tumble * (1 - ss(0.72, 1, fa / life)) * ss(0.5, 1.4, fa);
            const rr = Math.min(1, rgb[0] + 0.30 * ash / 0.2 * 0.6), gg = rgb[1] + 0.27 * ash / 0.2 * 0.6, bb = rgb[2] + 0.24 * ash / 0.2 * 0.6;
            const al = Math.min(1, Math.pow(hot, 0.6) * 1.2 + ash * 1.6); const tl = sz * (0.6 + 1.2 * Math.abs(Math.cos(fa * spin + ph)));
            const dv = norm3([Math.cos(ph + fa), Math.sin(ph * 1.7 + fa), Math.cos(ph * 0.6 - fa)]);
            put(streak, [px, py, pz], [px + dv[0] * tl, py + dv[1] * tl, pz + dv[2] * tl], sz, Math.max(rgb[0], rr * 1.0), Math.max(rgb[1], gg), Math.max(rgb[2], bb), al, 1.2, 1.0, 3.5);
          }
          if (age > cool) continue;
          const h = Math.pow(clamp(1 - age / cool), 1.5); if (h < 0.012) continue; heatRGB(h, rgb);
          /* inset each piece so neighbours sum to an even line (falloff 2.2: 1 - 2^(-1/2.2) = 0.27 of the half width) */
          const ia = [a[0] + N[0] * lift, a[1] + N[1] * lift, a[2] + N[2] * lift], ib = [b[0] + N[0] * lift, b[1] + N[1] * lift, b[2] + N[2] * lift];
          put(glow, ia, ib, w * 2.6, rgb[0] * 0.3, rgb[1] * 0.3, rgb[2] * 0.3, 0.4 * Math.min(1, h * 1.4), 1.8, 1.0, 2.5, true);
          put(glow, ia, ib, w, rgb[0], rgb[1], rgb[2], Math.min(1, 0.5 + h), 1.5, 0.8, 2.2, true);
          if (h > 0.6) put(glow, ia, ib, w * 0.35, 6, 5.4, 4.4, (h - 0.6) * 2.2, 1.2, 0.8, 2.2, true);
        }
      }
    },

    /* ---------------------------------------------------------- 4. warp in
       warpIn(station, fromDir, tau, { accent (hex), drop (m up the line where the ship appears, default 0), ring ('camera'|'line'), seed, cam })
       tau = t - arrival; the effect spans about -0.6 .. +1.2. The flash is at station + fromDir * drop. */
    warpIn(station, fromDir, tau, o = {}) {
      if (tau < -0.62 || tau > 1.3) return; if (o.cam !== undefined) cam = camOf(o.cam);
      const dir = norm3(A3(fromDir)); const S = A3(station); const P0 = [S[0] + dir[0] * (o.drop ?? 0), S[1] + dir[1] * (o.drop ?? 0), S[2] + dir[2] * (o.drop ?? 0)];
      const acc = tintOf(o.accent, [0.5, 0.7, 1]); const seed = (o.seed ?? 1) | 0; const at = (d) => [P0[0] + dir[0] * d, P0[1] + dir[1] * d, P0[2] + dir[2] * d];
      const right = cam ? cam.right : [1, 0, 0];
      /* a) before: a far point that brightens and stretches into a long thin streak racing down the line */
      if (tau < 0.02) {
        const p = clamp((tau + 0.6) / 0.6); const FAR = 2600; const hd = FAR * (1 - Math.pow(p, 2.2)); const Ls = 30 + 1500 * ss(0.2, 1, p) ; const b = 0.4 + 0.6 * Math.pow(p, 1.4);
        const H = at(hd), T = at(hd + Ls); const e = 1 - ss(-0.03, 0.02, tau) * 0.0;
        put(streak, H, T, 0.5 + 0.9 * p, 5 * b, 5.6 * b, 7 * b, e * Math.min(1, b + 0.2), 1.5);
        put(streak, H, T, 2.4 + 3 * p, acc[0] * 2.2 * b, acc[1] * 2.2 * b, acc[2] * 2.2 * b, 0.32 * b, 2.5);
        halo(H, 6 + 8 * p, acc[0] * 3 * b, acc[1] * 3 * b, acc[2] * 3 * b, 0.9 * b, 3);
      }
      /* b) after: the streak's remnant falls back up the line */
      if (tau >= 0 && tau < 0.5) { const d = Math.exp(-tau / 0.09); put(streak, P0, at(40 + 700 * d), 0.5, 4 * d, 4.4 * d, 6 * d, d, 1.4); put(streak, P0, at(40 + 700 * d), 2.2, acc[0] * 1.6 * d, acc[1] * 1.6 * d, acc[2] * 1.6 * d, 0.3 * d, 2); }
      /* b2) v24 close pass (o.closePass, o.side 'left' | 'right', o.whipY (screen y, default 0.1), lens/aspect/roll as flare): the camera sits near the arrival line,
         the arrival streak whips past the lens along the frame edge (a long blue-white streak, a bow-shock smear), a flash blooms the frame for ~0.15 s, then the ship is there */
      if (o.closePass && tau > -0.56 && tau < 0.4) {
        const L = lensOf(o); if (L) {
          const sd = o.side === 'right' ? 1 : -1, y0 = o.whipY ?? 0.1; const p = clamp((tau + 0.5) / 0.4); const on = ss(-0.56, -0.48, tau) * (1 - ss(-0.1, -0.03, tau));
          const xh = sd * L.asp * (0.1 + 1.15 * Math.pow(p, 2.4)), xt = sd * L.asp * (0.1 + 1.15 * Math.pow(Math.max(0, p - 0.34), 2.4)), yh = y0 - 0.12 * p * p, yt = y0 - 0.12 * Math.max(0, p - 0.34) ** 2;
          if (on > 0.01) {
            ls(L, xh, yh, xt, yt, 0.004 + 0.028 * p, 6 * on, 6.4 * on, 8 * on, on, 1.5);
            ls(L, xh, yh, xt, yt, 0.03 + 0.2 * p, acc[0] * 2.2 * on, acc[1] * 2.2 * on, acc[2] * 2.2 * on, 0.38 * on, 2);
            lg(L, xh, yh, 0.08 + 0.5 * p, acc[0] * 1.3 * on, acc[1] * 1.3 * on, acc[2] * 1.3 * on, 0.4 * on * p, 2);   /* bow-shock smear ahead of the head */
            lg(L, xh, yh, 0.03 + 0.1 * p, 5 * on, 5.4 * on, 7 * on, 0.9 * on, 1.5);
          }
          const ed = ss(-0.14, -0.06, tau) * Math.exp(-Math.max(0, tau + 0.06) / 0.1);   /* the smear left along the edge */
          if (ed > 0.01) { ls(L, sd * L.asp * 0.97, -1.15, sd * L.asp * 0.97, 1.15, 0.05, acc[0] * 1.5 * ed, acc[1] * 1.5 * ed, acc[2] * 1.5 * ed, 0.35 * ed, 1.5); ls(L, sd * L.asp * 0.99, -1.1, sd * L.asp * 0.99, 1.1, 0.01, 4 * ed, 4.4 * ed, 6 * ed, 0.8 * ed, 1.5); }
          const bl = Math.exp(-Math.pow((tau + 0.07) / 0.065, 2));   /* the bloom: ~0.15 s */
          if (bl > 0.01) {
            lg(L, sd * L.asp * 0.9, y0, 1.1, 5 * bl, 5.6 * bl, 7.5 * bl, 0.55 * bl, 0); lg(L, sd * L.asp * 0.55, y0 * 0.5, 2.4, acc[0] * 1.8 * bl, acc[1] * 1.8 * bl, acc[2] * 1.8 * bl, 0.16 * bl, 0);
            lg(L, 0, 0, 3.4, acc[0] * 1.2 * bl, acc[1] * 1.2 * bl, acc[2] * 1.4 * bl, 0.07 * bl, 0); lanam(L, sd * L.asp * 0.8, y0, 1.5 * L.asp, 0.012, 1, 1, 1.2, 0.9 * bl, acc);
          }
        }
      }
      /* c) the flash: a hot white core, a short horizontal anamorphic streak, a tinted halo (energy, not a white ball) */
      if (tau > -0.05 && tau < 1.0) {
        const g = ss(-0.05, 0.0, tau); const tt = Math.max(0, tau); const f = Math.exp(-tt / 0.12) * g; const f2 = Math.exp(-tt / 0.32) * g;
        put(glow, P0, P0, 0.7 + 1.3 * f, 7.5 * f, 8 * f, 9.5 * f, Math.min(1, f * 1.2), 1.8, 4, 12);
        halo(P0, 1.8 + 3.2 * (1 - Math.exp(-tt / 0.1)), acc[0] * 1.5 * f2, acc[1] * 1.5 * f2, acc[2] * 1.5 * f2, 0.9 * f2, 2.5, 5, 18);
        halo(P0, 4 + 7 * (1 - Math.exp(-tt / 0.14)), acc[0] * 0.7 * f2, acc[1] * 0.7 * f2, acc[2] * 0.7 * f2, 0.38 * f2, 3, 6, 22);
        const Lh = 12 + 26 * (0.4 + 0.6 * f); const wc = [lerp(4.5, acc[0] * 4.5, 0.4) * f, lerp(4.8, acc[1] * 4.5, 0.4) * f, lerp(6, acc[2] * 5, 0.4) * f];
        anam(P0, right, Lh, 0.16 + 0.1 * f, wc[0], wc[1], wc[2], f, 4, 14);
        anam(P0, right, Lh * 0.7, 0.7, acc[0] * 1.3 * f2, acc[1] * 1.3 * f2, acc[2] * 1.3 * f2, 0.3 * f2, 5, 16);
      }
      /* d) a thin expanding shock ring (about the camera-facing plane, tilted a little so it reads as a ring) */
      if ((o.ring ?? 'camera') !== 'none' && tau > 0.0 && tau < 1.0) {   /* ring: 'none' skips it (v23 r1) */
        let nrm = dir; if ((o.ring ?? 'camera') === 'camera' && cam) nrm = norm3(lerp3(dir, norm3(sub3(cam.pos, P0)), 0.6));
        const [R1, R2] = frameOf(nrm); const rad = 0.8 + 24 * (1 - Math.exp(-tau / 0.2)); const fa = Math.exp(-tau / 0.2) * ss(0, 0.03, tau); const SEG = 40;   /* v23 lead: smaller and shorter (a 40 m ring hung over the master like a UI overlay) */
        for (let k = 0; k < SEG; k++) {
          const a0 = (k / SEG) * TAU, a1 = ((k + 1) / SEG) * TAU;
          const q0 = [P0[0] + (R1[0] * Math.cos(a0) + R2[0] * Math.sin(a0)) * rad, P0[1] + (R1[1] * Math.cos(a0) + R2[1] * Math.sin(a0)) * rad, P0[2] + (R1[2] * Math.cos(a0) + R2[2] * Math.sin(a0)) * rad];
          const q1 = [P0[0] + (R1[0] * Math.cos(a1) + R2[0] * Math.sin(a1)) * rad, P0[1] + (R1[1] * Math.cos(a1) + R2[1] * Math.sin(a1)) * rad, P0[2] + (R1[2] * Math.cos(a1) + R2[2] * Math.sin(a1)) * rad];
          const sg = (a0 + a1) * 0.5; const var1 = 0.75 + 0.25 * Math.sin(sg * 5 + seed); const m0 = q0, m1 = q1;
          put(glow, m0, m1, 0.3, lerp(1.4, acc[0] * 2.2, 0.5), lerp(1.4, acc[1] * 2.2, 0.5), lerp(1.8, acc[2] * 2.2, 0.5), 0.7 * fa * var1, 1.3, 5, 16, true);
          put(glow, m0, m1, 1.2, acc[0] * 1.0, acc[1] * 1.0, acc[2] * 1.0, 0.16 * fa, 2, 5, 16, true);
        }
      }
      /* e) a few sparkles thrown off the flash, straight lines */
      if (tau > 0 && tau < 1.0) for (let k = 0; k < 14; k++) {
        const r = rng(seed * 331 + k * 17 + 3); const th = r() * TAU, z = 2 * r() - 1, s = Math.sqrt(1 - z * z); const d = [s * Math.cos(th), z, s * Math.sin(th)]; const sp = 14 + 30 * r(), life = 0.3 + 0.6 * r(); if (tau > life) continue;
        const p = [P0[0] + d[0] * sp * tau, P0[1] + d[1] * sp * tau, P0[2] + d[2] * sp * tau]; const a01 = tau / life;
        put(streak, p, [p[0] - d[0] * sp * 0.05, p[1] - d[1] * sp * 0.05, p[2] - d[2] * sp * 0.05], 0.05, lerp(5, acc[0] * 4, 0.4), lerp(5, acc[1] * 4, 0.4), lerp(5.5, acc[2] * 4, 0.4), Math.pow(1 - a01, 1.2), 1.4, 4, 12);
      }
    },

    /* ---------------------------------------------------------- 5. warp out
       warpOut(pos, dir, tau, { accent, cam }) tau = t - jump time; spans about -0.2 .. +0.8 */
    warpOut(pos, dirIn, tau, o = {}) {
      if (tau < -0.22 || tau > 1.8) return; if (o.cam !== undefined) cam = camOf(o.cam);
      const P0 = A3(pos), dir = norm3(A3(dirIn)); const acc = tintOf(o.accent, [0.5, 0.7, 1]); const at = (d) => [P0[0] + dir[0] * d, P0[1] + dir[1] * d, P0[2] + dir[2] * d];
      const right = cam ? cam.right : [1, 0, 0]; const L = lensOf(o); const sp = L ? lproj(L, P0) : null;   /* v24: the escape is stronger: a blinding point, a line across the whole frame (lens space), a ~1 s trail, an accent fringe */
      const inFrame = sp && Math.max(Math.abs(sp[0]) / L.asp, Math.abs(sp[1])) < 1.1;
      /* the stretch: the ship's light pulls out along its heading, then snaps away */
      if (tau < 0) { const u = ss(-0.22, 0, tau); put(streak, at(-2 - 14 * u * u), at(4 + 16 * u), 0.45 + 0.4 * u, 4 * u, 4.4 * u, 6 * u, 0.8 * u, 1.5); halo(P0, 3 + 4 * u, acc[0] * 1.4 * u, acc[1] * 1.4 * u, acc[2] * 1.4 * u, 0.9 * u, 2.5, 5, 16);
        if (inFrame) { lg(L, sp[0], sp[1], 0.03 + 0.1 * u * u, 6 * u, 6.6 * u, 8 * u, u, 1.5); lanam(L, sp[0], sp[1], (0.3 + 1.2 * u * u) * L.asp, 0.003, 0.9, 1, 1.25, 0.5 * u * u * u); } }
      else {
        const H = 5000 * (1 - Math.exp(-tau / 0.04)); const Ls = 900 * Math.exp(-tau / 0.07) + 20; const tl = Math.max(0, H - Ls); const e = Math.exp(-tau / 0.22);
        put(streak, at(H), at(tl), 0.5, 5 * e, 5.4 * e, 7 * e, e, 1.5); put(streak, at(H), at(tl), 2.2, acc[0] * 2 * e, acc[1] * 2 * e, acc[2] * 2 * e, 0.3 * e, 2.5);
        const f = Math.exp(-tau / 0.1), f2 = Math.exp(-tau / 0.26), f3 = Math.exp(-tau / 0.5);
        put(glow, P0, P0, 0.8 + 1.8 * f, 12 * f, 12.6 * f, 15 * f, Math.min(1, 1.3 * f), 1.8, 4, 12);
        halo(P0, 1.8 + 4.5 * (1 - Math.exp(-tau / 0.1)), acc[0] * 1.8 * f2, acc[1] * 1.8 * f2, acc[2] * 1.8 * f2, 0.9 * f2, 2.5, 5, 18);
        halo(P0, 5 + 10 * (1 - Math.exp(-tau / 0.14)), acc[0] * 0.8 * f2, acc[1] * 0.8 * f2, acc[2] * 0.8 * f2, 0.36 * f2, 3, 6, 22);
        anam(P0, right, 10 + 22 * f, 0.14 + 0.1 * f, 5.5 * f, 5.9 * f, 7.5 * f, f, 4, 14);
        /* v23 r1: a lingering trail from the jump point to the far end of the streak, so the exit reads in a frame that does not hold the ship */
        if (tau < 1.8) { const e2 = Math.exp(-tau / 0.6) * ss(0, 0.015, tau); const far = at(Math.min(H, 4200)), near = at(8);   /* Fable r2: wider, brighter, held ~1 s */
          put(glow, near, far, 2.2, 4.4 * e2, 4.9 * e2, 6.6 * e2, Math.min(1, 1.3 * e2), 1.6); put(glow, near, far, 12, acc[0] * 1.9 * e2, acc[1] * 1.9 * e2, acc[2] * 1.9 * e2, 0.4 * e2, 2.4); put(glow, near, far, 36, acc[0] * 0.5 * e2, acc[1] * 0.5 * e2, acc[2] * 0.5 * e2, 0.1 * e2, 3); }
        /* v24: the blinding point and a line across the whole frame, with the accent as a faint fringe either side; the line lingers a little longer than the point */
        if (inFrame && tau < 1.2) { const g = ss(0, 0.012, tau);
          lg(L, sp[0], sp[1], 0.035 + 0.12 * f, 10 * f * g, 10.6 * f * g, 13 * f * g, Math.min(1, 1.3 * f * g), 1.5); lg(L, sp[0], sp[1], 0.3 + 0.5 * (1 - f), acc[0] * 1.2 * f2 * g, acc[1] * 1.2 * f2 * g, acc[2] * 1.2 * f2 * g, 0.4 * f2 * g, 0);
          lanam(L, sp[0], clamp(sp[1], -0.95, 0.95), 2.9 * L.asp, 0.004 + 0.004 * f, 1, 1.05, 1.3, g * (0.65 * f + 0.5 * f3), acc);
          lg(L, sp[0], sp[1], 1.4, acc[0] * 0.35 * f * g, acc[1] * 0.35 * f * g, acc[2] * 0.35 * f * g, 0.18 * f * g, 0); }
      }
    },

    /* ---------------------------------------------------------- 7. flare (v24)
       flare(P, intensity 0..3, { cam, lens (mm, 35), aspect (16/9), roll, tint (hex | [r,g,b]; default blue-white), t (optional: a faint shimmer) })
       A cinematic lens flare for a bright source at world point P: a long thin anamorphic streak through it, a soft halo, a faint ring and six ghosts
       (discs and rings, faint chromatic tints) on the line through the frame centre. Drawn in lens space (over everything); 0 = nothing; fades out over
       the frame edge +0..10 %. Occlusion (the source behind the block, a ship) is the caller's job: pass intensity 0. ~330 sprites. */
    flare(P, intensity = 1, o = {}) {
      if (o.cam !== undefined) cam = camOf(o.cam);
      const I = clamp(intensity, 0, 3); if (I < 0.005) return; const L = lensOf(o); if (!L) return;
      const s = lproj(L, A3(P)); if (!s) return; const sx = s[0], sy = s[1];
      const vis = 1 - ss(1.0, 1.1, Math.max(Math.abs(sx) / L.asp, Math.abs(sy))); if (vis < 0.005) return;
      const q = I * vis * (o.t != null ? 0.96 + 0.04 * Math.sin(o.t * 53) : 1); const tn = tintOf(o.tint, [0.6, 0.78, 1.0]); const dc = Math.hypot(sx, sy);
      /* the streak and the glare round the source */
      lanam(L, sx, sy, (0.7 + 0.9 * Math.min(I, 1.5)) * L.asp, 0.004, tn[0], tn[1], tn[2], 0.9 * Math.min(q, 1.6));
      lg(L, sx, sy, 0.46, tn[0] * 0.5, tn[1] * 0.5, tn[2] * 0.55, 0.14 * q, 0); lg(L, sx, sy, 0.2, tn[0] * 1.1, tn[1] * 1.1, tn[2] * 1.2, 0.3 * q, 0);
      lg(L, sx, sy, 0.07, 2.4, 2.7, 3.4, 0.8 * q, 1.5); lg(L, sx, sy, 0.02, 9, 9, 10, Math.min(1, q), 1.5);
      lg(L, sx, sy, 0.36, tn[0] * 0.5, tn[1] * 0.5, tn[2] * 0.6, 0.05 * q, 0);   /* v24: a soft halo, not an outlined ring */
      lg(L, 0, 0, 2.2, tn[0] * 0.1, tn[1] * 0.12, tn[2] * 0.15, 0.07 * q * (0.4 + 0.6 * (1 - ss(0, 1.2, dc))), 0);
      /* the ghosts: k < 0 mirrors through the centre, k > 0 sits between the source and the centre */
      const gf = 0.35 + 0.65 * ss(0.02, 0.4, dc);
      /* v24 (Fable r1: outlined rings read as vector graphics): soft filled discs only, at most three, 5-12 % opacity, a faint colour fringe */
      for (let i = 0; i < Math.min(3, FLARE_GHOSTS.length); i++) {
        const G = FLARE_GHOSTS[i], k = G[0], gx = sx * k, gy = sy * k, sz = G[1], tc = G[3];
        const ge = 1 - ss(1.05, 1.5, Math.max(Math.abs(gx) / L.asp, Math.abs(gy))); const a = G[4] * q * gf * ge; if (a < 0.004) continue;
        lg(L, gx, gy, sz, tc[0] * 0.9, tc[1] * 0.75, tc[2] * 0.6, 0.1 * a, 0);
        lg(L, gx + 0.015 * sz, gy, sz * 0.94, tc[0] * 0.3, tc[1] * 0.6, tc[2] * 1.0, 0.06 * a, 0);
      }
    },

    /* ---------------------------------------------------------- 8. scan fan (v24)
       scanFan(from, a, b, t, { cam, alpha (default 1), color (hex | [r,g,b], default cyan-green), rays (default 40), spot (the travelling hot spot, default true) })
       A targeting scan: a translucent fan sheet of laser light from the emitter `from` to the segment a-b on the block's face (a-b may move every frame),
       bright edges, a brighter scan line along a-b, a spot running along it, a light flicker. ~300 sprites. */
    scanFan(from, a, b, t, o = {}) {
      if (o.cam !== undefined) cam = camOf(o.cam);
      const al = clamp(o.alpha ?? 1, 0, 2); if (al < 0.005) return;
      const F = A3(from), A = A3(a), B = A3(b); const col = tintOf(o.color, [0.12, 1.0, 0.6]); const fl = flick(t, 11) * (0.94 + 0.06 * Math.sin(t * 29));
      const AB = len3(sub3(B, A)); if (AB < 1e-3) return; const R = Math.max(8, Math.min(60, o.rays ?? 40)) | 0, SEGS = 10, sp = AB / R;
      for (let i = 0; i <= R; i++) {
        const f = i / R, p = lerp3(A, B, f); const edgeK = i === 0 || i === R ? 0.5 : 1; const ras = 0.8 + 0.2 * Math.sin(i * 1.7 + t * 31);
        for (let j = 0; j < SEGS; j++) {
          const u0 = 0.04 + 0.96 * j / SEGS, u1 = 0.04 + 0.96 * (j + 1) / SEGS; const h = lerp3(F, p, u0), tl = lerp3(F, p, u1);
          const band = 0.9 + 0.1 * Math.sin((u0 + u1) * 12 - t * 7.5 + f * 3);
          put(glow, h, tl, Math.max(1e-3, 2 * sp * u1), col[0] * 0.55, col[1] * 0.95, col[2] * 0.8, 0.036 * al * fl * ras * band * edgeK * (0.45 + 0.55 * u1), 0, 0, 0, true);
        }
      }
      /* the two bright edges (emitter to each end), the scan line, the hot spot, the muzzle */
      for (const E of [A, B]) { put(glow, F, E, 0.03, col[0] * 0.9, col[1] * 3.2, col[2] * 2.2, 0.55 * al * fl, 1.5); put(glow, F, E, 0.14, col[0] * 0.4, col[1] * 0.8, col[2] * 0.6, 0.16 * al * fl, 1.2); }
      put(glow, A, B, 0.045, col[0] * 3, col[1] * 6, col[2] * 4.2, Math.min(1, 0.95 * al * fl), 1.6);
      put(glow, A, B, 0.28, col[0] * 0.5, col[1] * 1.3, col[2] * 0.9, 0.34 * al * fl, 1.4);
      put(glow, A, B, 1.0, col[0] * 0.25, col[1] * 0.55, col[2] * 0.4, 0.1 * al * fl, 0);
      for (const E of [A, B]) put(glow, E, E, 0.5, col[0] * 1.5, col[1] * 3, col[2] * 2.2, 0.5 * al * fl, 2, 3, 10);
      if (o.spot !== false) { const ph = (t * 0.9) % 2, sf = ph < 1 ? ph : 2 - ph; const S = lerp3(A, B, sf); put(glow, S, S, 0.8, col[0] * 2, col[1] * 5, col[2] * 3.5, 0.7 * al * fl, 2, 2, 8); put(glow, S, S, 2.4, col[0] * 0.5, col[1] * 1.2, col[2] * 0.9, 0.25 * al * fl, 2.5, 2, 8); }
      put(glow, F, F, 0.4, col[0] * 1.6, col[1] * 4, col[2] * 2.6, 0.7 * al * fl, 2, 2, 6);
    },

    /* ---------------------------------------------------------- 9. burst (v24)
       burst(a, b, normal, tau, { cam, size (1: a multiplier; pieces already scale with the cut's length |a-b| / 10 m, clamped 0.5..3), seed, speed (1), sparks (140), chunks (36), dust (34) })
       A slab tears free along the cut segment a-b; tau = t - release time (0 .. 2.5). A flash along the cut at tau 0, hot fragments and tumbling chunks and
       glowing dust puffing out along the line and away from the face (normal); embers cool white -> orange -> dark over ~1.5 s. ~170 sprites. */
    burst(a, b, normal, tau, o = {}) {
      if (!(tau >= 0) || tau > 2.6) return; if (o.cam !== undefined) cam = camOf(o.cam);
      const A = A3(a), B = A3(b), N = norm3(A3(normal)), seed = (o.seed ?? 1) | 0;
      const D = sub3(B, A), Ls = len3(D); const sc = (o.size ?? 1) * clamp(Ls / 10, 0.5, 3), spd = (o.speed ?? 1) * Math.sqrt(sc);   /* size scales with the cut's length: a 24 m slab throws bigger, faster pieces than a 4 m one */
      const dir = Ls > 1e-6 ? [D[0] / Ls, D[1] / Ls, D[2] / Ls] : frameOf(N)[0], sd = norm3(cross3(N, dir)); const mid = lerp3(A, B, 0.5); const rgb = [0, 0, 0];
      const right = cam ? cam.right : [1, 0, 0]; const off = (p, s) => [p[0] + N[0] * s, p[1] + N[1] * s, p[2] + N[2] * s];
      if (tau < 0.3) { /* the flash: a white line along the cut, a hot sheath, a halo, a short anamorphic streak */
        const f = Math.exp(-tau / 0.05) * ss(-0.001, 0.008, tau + 0.004), f2 = Math.exp(-tau / 0.14); const la = off(A, 0.4 * sc), lb = off(B, 0.4 * sc), lm = off(mid, 0.7 * sc);
        put(glow, la, lb, 0.3 * sc + 0.002 * Ls, 8 * f, 7 * f, 5.5 * f, Math.min(1, 1.2 * f), 1.6);
        put(glow, la, lb, 1.5 * sc + 0.02 * Ls, 2.8 * f2, 1.5 * f2, 0.5 * f2, 0.5 * f2, 2);
        halo(lm, Math.max(3 * sc, Ls * 0.3), 3 * f2, 1.8 * f2, 0.8 * f2, 0.8 * f2, 2.5);
        anam(lm, right, Math.max(8 * sc, Ls * 0.8), 0.07 * sc + 0.002 * Ls, 5 * f, 5 * f, 6 * f, f, 0, 0);
      }
      const nS = Math.min(400, o.sparks ?? 140);
      for (let i = 0; i < nS; i++) { /* hot fragments: velocity streaks, drag, white -> orange -> dark */
        const r = rng(seed * 6151 + i * 977 + 11); const u = r(); const vn = (3 + 15 * Math.pow(r(), 1.4)) * spd, vt = ((u - 0.5) * 7 + (r() - 0.5) * 6) * spd, vs = (r() - 0.5) * 7 * spd;
        const k = 0.9 + 0.8 * r(), fk = (1 - Math.exp(-k * tau)) / k, ve = Math.exp(-k * tau); const life = 1.0 + 0.7 * r(); if (tau > life) continue;
        const h = Math.pow(1 - tau / life, 1.3) * (0.78 + 0.22 * r()); if (h < 0.015) continue; heatRGB(h, rgb);
        const vx = N[0] * vn + dir[0] * vt + sd[0] * vs, vy = N[1] * vn + dir[1] * vt + sd[1] * vs, vz = N[2] * vn + dir[2] * vt + sd[2] * vs; const bx = A[0] + D[0] * u + N[0] * 0.12 * sc, by = A[1] + D[1] * u + N[1] * 0.12 * sc, bz = A[2] + D[2] * u + N[2] * 0.12 * sc;
        const p = [bx + vx * fk, by + vy * fk, bz + vz * fk], tl = 0.035 + 0.03 * r();
        put(streak, p, [p[0] - vx * ve * tl, p[1] - vy * ve * tl, p[2] - vz * ve * tl], (0.02 + 0.03 * r()) * sc, rgb[0], rgb[1], rgb[2], Math.min(1, 1.3 * Math.pow(h, 0.6)), 1.3, 1.2, 4);
      }
      const nC = Math.min(80, (o.chunks ?? 36)); /* chunks: bigger glowing pieces, slower, tumbling */
      for (let i = 0; i < nC; i++) {
        const r = rng(seed * 4591 + i * 1237 + 5); const u = r(); const vn = (1 + 5 * Math.pow(r(), 1.2)) * spd, vt = ((u - 0.5) * 5 + (r() - 0.5) * 3) * spd, vs = (r() - 0.5) * 4 * spd;
        const k = 0.5, fk = (1 - Math.exp(-k * tau)) / k; const life = 1.4 + 0.9 * r(); if (tau > life) continue;
        const h = Math.pow(1 - tau / life, 1.2) * (0.7 + 0.3 * r()); if (h < 0.015) continue; heatRGB(h, rgb);
        const sz = (0.05 + 0.1 * r()) * sc, ph = r() * TAU, spin = 2 + 6 * r();
        const p = [A[0] + D[0] * u + N[0] * (0.15 * sc + vn * fk) + dir[0] * vt * fk + sd[0] * vs * fk, A[1] + D[1] * u + N[1] * (0.15 * sc + vn * fk) + dir[1] * vt * fk + sd[1] * vs * fk, A[2] + D[2] * u + N[2] * (0.15 * sc + vn * fk) + dir[2] * vt * fk + sd[2] * vs * fk];
        const dv = norm3([Math.cos(ph + tau * spin), Math.sin(ph * 1.7 + tau * spin * 0.7), Math.cos(ph * 0.6 - tau * spin)]); const tl = sz * (0.8 + 1.6 * Math.abs(Math.cos(tau * spin + ph)));
        put(streak, p, [p[0] + dv[0] * tl, p[1] + dv[1] * tl, p[2] + dv[2] * tl], sz, rgb[0] * 1.15, rgb[1] * 1.15, rgb[2] * 1.15, Math.min(1, 1.2 * Math.pow(h, 0.55)), 1.3, 1.2, 4);
      }
      const nD = Math.min(120, o.dust ?? 34); const dm = dist(mid);
      for (let i = 0; i < nD; i++) { /* glowing dust: soft puffs, warm while hot, fading */
        const r = rng(seed * 7001 + i * 331 + 9); const u = r(); const life = 1.8 + 0.8 * r(); if (tau > life) continue; const a01 = tau / life; const fk = (1 - Math.exp(-1.2 * tau)) / 1.2;
        const vn = (1.2 + 4 * r()) * spd, vt = ((u - 0.5) * 5 + (r() - 0.5) * 3) * spd, vs = (r() - 0.5) * 3 * spd;
        const sz = Math.min(sc * (0.6 + 2.2 * Math.sqrt(a01)), Math.max(0.2, dm * 0.12)), env = Math.pow(Math.sin(Math.PI * Math.pow(a01, 0.55)), 1.2), hot = Math.exp(-tau / 0.45) * 0.9;
        const p = [A[0] + D[0] * u + N[0] * (0.3 * sc + sz * 0.5 + vn * fk) + dir[0] * vt * fk + sd[0] * vs * fk, A[1] + D[1] * u + N[1] * (0.3 * sc + sz * 0.5 + vn * fk) + dir[1] * vt * fk + sd[1] * vs * fk, A[2] + D[2] * u + N[2] * (0.3 * sc + sz * 0.5 + vn * fk) + dir[2] * vt * fk + sd[2] * vs * fk];
        put(glow, p, p, sz, lerp(0.09, 1.25, hot), lerp(0.075, 0.5, hot), lerp(0.065, 0.14, hot), 0.15 * env, 0, 3, 12);
      }
    },

    /* ---------------------------------------------------------- 10. horizon flash (v24)
       horizonFlash(P, tau, { cam, size (m, default 6), tint (default cool white), ring (0..1, default 1: the shock ring's strength),
                              streak (0..1, default 1: the anamorphic streak's strength) })  tau = t - time the shard crosses the horizon; spans -0.02 .. 0.6
       A brief white-hot flash, a short horizontal anamorphic streak and a thin ring that opens out and fades in ~0.4 s. ~90 sprites. */
    horizonFlash(P, tau, o = {}) {
      if (tau < -0.02 || tau > 0.62) return; if (o.cam !== undefined) cam = camOf(o.cam);
      const S = o.size ?? 6, W = A3(P), acc = tintOf(o.tint, [0.72, 0.84, 1.0]); const right = cam ? cam.right : [1, 0, 0];
      const tt = Math.max(0, tau), g = ss(-0.02, 0.0, tau), f = Math.exp(-tt / 0.07) * g, f2 = Math.exp(-tt / 0.18) * g, f3 = Math.exp(-tt / 0.3) * g;
      put(glow, W, W, S * (0.5 + 1.4 * f), 12 * f, 11.5 * f, 11 * f, Math.min(1, 1.3 * f), 2);
      halo(W, S * (1.0 + 2.2 * (1 - Math.exp(-tt / 0.08))), lerp(1, acc[0], 0.5) * 3 * f, lerp(1, acc[1], 0.5) * 3 * f, lerp(1, acc[2], 0.5) * 3 * f, 0.9 * f, 2.5);
      halo(W, S * (2.2 + 4 * (1 - Math.exp(-tt / 0.1))), acc[0] * 0.7 * f2 * f2, acc[1] * 0.7 * f2 * f2, acc[2] * 0.7 * f2 * f2, 0.3 * f2, 3);
      const SK = o.streak ?? 1;   /* v24 (Fable r2): dozens of flashes at once stacked their full-width streaks into scan lines; scale them down */
      if (SK > 0) { anam(W, right, S * (7 + 18 * f), S * 0.09, 6 * f * SK, 6.4 * f * SK, 7.8 * f * SK, f * SK, 0, 0);
        anam(W, right, S * (5 + 12 * f), S * 0.3, acc[0] * 1.2 * f2 * SK, acc[1] * 1.2 * f2 * SK, acc[2] * 1.2 * f2 * SK, 0.25 * f2 * SK, 0, 0); }
      const ringK = o.ring ?? 1;   /* v24: many flashes at once (the shards at the rim) want a faint ring or none */
      if (tau > 0 && ringK > 0) { /* the thin ring, tilted off the lens plane so it reads as a shock front, not a UI circle */
        const toCam = cam ? norm3(sub3(cam.pos, W)) : [0, 0, 1]; const nrm = norm3(lerp3(toCam, [0, 1, 0], 0.55)); const [R1, R2] = frameOf(nrm);
        const rad = S * (0.8 + 9 * (1 - Math.exp(-tt / 0.14))), e = ringK * Math.exp(-tt / 0.16) * ss(0, 0.02, tau), SEG = 36;
        for (let k = 0; k < SEG; k++) {
          const a0 = (k / SEG) * TAU, a1 = ((k + 1) / SEG) * TAU, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
          const q0 = [W[0] + (R1[0] * c0 + R2[0] * s0) * rad, W[1] + (R1[1] * c0 + R2[1] * s0) * rad, W[2] + (R1[2] * c0 + R2[2] * s0) * rad], q1 = [W[0] + (R1[0] * c1 + R2[0] * s1) * rad, W[1] + (R1[1] * c1 + R2[1] * s1) * rad, W[2] + (R1[2] * c1 + R2[2] * s1) * rad];
          put(glow, q0, q1, S * 0.035, lerp(1.4, acc[0] * 2.2, 0.5), lerp(1.4, acc[1] * 2.2, 0.5), lerp(1.8, acc[2] * 2.2, 0.5), 0.55 * e, 1.2, 0, 0, true);
          put(glow, q0, q1, S * 0.18, acc[0] * 0.8, acc[1] * 0.8, acc[2] * 0.8, 0.1 * e, 1.8, 0, 0, true);
        }
      }
    },

    /* ---------------------------------------------------------- shockRing (v24)
       shockRing(C, N, R, { cam, width (m, 0.6), tint (white-gold), alpha (1) }): a thin glowing ring of radius R round C in the plane
       with normal N, as line segments (the climax chord's shockwave). The caller animates R and alpha with time. */
    shockRing(C, N, R, o = {}) {
      if (o.cam !== undefined) cam = camOf(o.cam);
      const al = o.alpha ?? 1; if (al < 0.004 || !(R > 0)) return; const W = A3(C), acc = tintOf(o.tint, [1.0, 0.86, 0.6]), w = o.width ?? 0.6;
      const [R1, R2] = frameOf(norm3(A3(N))); const SEG = 96;
      for (let k = 0; k < SEG; k++) {
        const a0 = (k / SEG) * TAU, a1 = ((k + 1) / SEG) * TAU, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        const q0 = [W[0] + (R1[0] * c0 + R2[0] * s0) * R, W[1] + (R1[1] * c0 + R2[1] * s0) * R, W[2] + (R1[2] * c0 + R2[2] * s0) * R];
        const q1 = [W[0] + (R1[0] * c1 + R2[0] * s1) * R, W[1] + (R1[1] * c1 + R2[1] * s1) * R, W[2] + (R1[2] * c1 + R2[2] * s1) * R];
        put(glow, q0, q1, w, acc[0] * 2.4, acc[1] * 2.4, acc[2] * 2.4, 0.6 * al, 1.2, 0, 0, true);
        put(glow, q0, q1, w * 5, acc[0] * 0.8, acc[1] * 0.8, acc[2] * 0.8, 0.12 * al, 1.8, 0, 0, true);
      }
    },

    /* ---------------------------------------------------------- 6. dust
       dust(t, camPos, camVel, { fps (30), shutter (0.5) }): motes fixed in space, wrapped round the lens, sun-lit with forward scattering */
    dust(t, camPos, camVel, o = {}) {
      const cp = A3(camPos), cv = camVel ? A3(camVel) : [0, 0, 0]; const sh = (o.shutter ?? 0.5) / (o.fps ?? 30); if (!cam) cam = { pos: cp, fwd: null, right: [1, 0, 0], up: [0, 1, 0] };
      const rel = [-cv[0], -cv[1], -SPEED - cv[2]]; const dz = SPEED * t; const half = CELL / 2; const hw = (o.halfWidth ?? 0.05);
      /* v24 o.pull = { k 0..1, to (world point), t0?, span? }: the whole mote field streams towards `to` (the black hole) with growing speed and streaks along it */
      const pl = pullOf(t, o.pull); let px = 0, py = 0, pz = 0, pk = 0, sh2 = sh;
      if (pl) { const dv = norm3(sub3(pl.to, cp)); px = dv[0] * pl.s; py = dv[1] * pl.s; pz = dv[2] * pl.s; pk = pl.k; rel[0] += dv[0] * pl.v; rel[1] += dv[1] * pl.v; rel[2] += dv[2] * pl.v; sh2 = sh * (1 + 3 * pk); }
      for (let i = 0; i < DUSTS.length; i++) {
        const m = DUSTS[i]; const x = ((((m[0] + px - cp[0] + half) % CELL) + CELL) % CELL) - half, y = ((((m[1] + py - cp[1] + half) % CELL) + CELL) % CELL) - half, z = ((((m[2] + pz - dz - cp[2] + half) % CELL) + CELL) % CELL) - half;
        const d = Math.sqrt(x * x + y * y + z * z); if (d < 1.8 || d > 125) continue;
        const a = ss(2, 6, d) * (1 - ss(70, 125, d)); if (a < 0.01) continue;
        const sc = (x * SUN[0] + y * SUN[1] + z * SUN[2]) / d; const fwd = Math.pow(clamp(sc * 0.5 + 0.5), 4); const tw = 0.6 + 0.4 * Math.sin(t * m[5] * 3 + m[4]);
        const br = m[3] * (0.5 + 3.0 * fwd) * tw * a * 0.9 * (1 + 0.6 * pk);
        const H = [cp[0] + x, cp[1] + y, cp[2] + z]; const T = [H[0] - rel[0] * sh2, H[1] - rel[1] * sh2, H[2] - rel[2] * sh2];
        put(streak, H, T, hw * (0.7 + 0.8 * m[3] / 1.35), 1.5, 1.4, 1.2, Math.min(1, br), 1.1);
      }
    },
  };
  return fx;
}
