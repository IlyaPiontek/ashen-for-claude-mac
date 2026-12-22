// FLOWER SEASON — story props: the slide, the merry-go-round, the seesaw, the picnic blanket and basket, the young tree that
// falls across the path, the pebble she kicks, and the stateless puffs (gravel dust, landing dust) and drifting petals.
// Picture-book playground colours (powder blue frames, butter-yellow chute, red and cream), soft rounded parts.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { paint } from '../../engine/watercolor.js';
import { mergeGeometries } from '../../engine/geometry.js';
import { rng, noise3, clamp, lerp, smoothstep, TAU } from '../../engine/math.js';
import { groundH, pathZ } from './park.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const M = (g, m, p, r) => { const o = new THREE.Mesh(g, m); if (p) o.position.set(...p); if (r) o.rotation.set(...r); o.castShadow = true; o.receiveShadow = true; return o; };
const tubeBetween = (a, b, r, seg = 12) => { const d = b.clone().sub(a); const g = new THREE.CylinderGeometry(r, r, d.length(), seg); g.translate(0, d.length() / 2, 0); const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize()); g.applyQuaternion(q); g.translate(a.x, a.y, a.z); return g; };
export const COLP = { frame: 0x8fb6dd, chute: 0xf4d264, red: 0xe0604a, cream: 0xf6ecd2, blue: 0x7aa0d8, yellow: 0xf2cf5c, wood: 0xb98b5e, woodD: 0x9a7048 };

// ---------------------------------------------------------------- slide (ladder at +x, chute down toward -x)
// local frame: origin on the ground under the platform centre; platform top at y = SLIDE.h
export const SLIDE = { x: 13.6, z: -3.6, h: 1.28, ladderX: 0.62, chuteLen: 2.7, chuteW: 0.46, drop: 1.2 };
export function buildSlide() {
  const g = new THREE.Group(); g.name = 'slide'; const fr = paint(COLP.frame), ch = paint(COLP.chute, { side: THREE.DoubleSide }), red = paint(COLP.red);
  const { h, ladderX: lx, chuteW: cw, chuteLen: cl } = SLIDE; const parts = [];
  // four posts around the platform (0.6 x 0.6) + side rails
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(tubeBetween(V(sx * 0.3, 0, sz * 0.3), V(sx * 0.3, h + 0.55, sz * 0.3), 0.032));
  for (const sz of [-1, 1]) { parts.push(tubeBetween(V(-0.3, h + 0.5, sz * 0.3), V(0.3, h + 0.5, sz * 0.3), 0.025)); parts.push(tubeBetween(V(-0.3, h + 0.25, sz * 0.3), V(0.3, h + 0.25, sz * 0.3), 0.02)); }
  for (const sz of [-1, 1]) parts.push(new THREE.SphereGeometry(0.045, 12, 8).translate(0.3, h + 0.57, sz * 0.3), new THREE.SphereGeometry(0.045, 12, 8).translate(-0.3, h + 0.57, sz * 0.3));
  // ladder: two rails leaning in from x = 0.3 + lx at the ground to the platform edge, rungs every 0.24 m
  const lb = 0.3 + lx; for (const sz of [-1, 1]) parts.push(tubeBetween(V(lb, 0, sz * 0.24), V(0.3, h + 0.55, sz * 0.24), 0.028));
  const rungs = []; for (let k = 1; k <= 5; k++) { const y = k * h / 5.3; const x = lb - (lb - 0.3) * (y / (h + 0.55)); rungs.push({ x, y }); parts.push(tubeBetween(V(x, y, -0.24), V(x, y, 0.24), 0.022)); }
  g.add(M(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p))), fr));
  g.add(M(new THREE.BoxGeometry(0.66, 0.06, 0.66), red, [0, h - 0.03, 0])); // platform deck
  // chute: a trough swept from the platform's -x edge down to the ground: profile u in [-1,1] across, a curved run
  const run = (s) => V(-0.3 - s * cl * 0.92, 0.2 + (h - 0.2) * (1 - smoothstep(0.0, 0.9, s)), 0); // flat top, steep middle, a run-out lip 0.2 m up
  const ns = 40, nu = 16, pos = [], idx = [];
  for (let i = 0; i <= ns; i++) { const s = i / ns; const c = run(s); for (let j = 0; j <= nu; j++) { const u = j / nu * 2 - 1; const wall = Math.abs(u) > 0.75 ? (Math.abs(u) - 0.75) / 0.25 : 0; const y = c.y + 0.02 * (u * u) + 0.14 * wall * wall; pos.push(c.x, y, u * cw / 2 * (1 - 0.1 * wall)); } }
  for (let i = 0; i < ns; i++) for (let j = 0; j < nu; j++) { const a = i * (nu + 1) + j, b = a + nu + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setIndex(idx); cg.computeVertexNormals(); g.add(M(cg, ch));
  // chute legs
  const legs = []; for (const s of [0.55, 0.95]) { const c = run(s); for (const sz of [-1, 1]) legs.push(tubeBetween(V(c.x, 0, sz * cw * 0.42), V(c.x, c.y, sz * cw * 0.42), 0.025)); }
  g.add(M(mergeGeometries(legs.map((p) => p.toNonIndexed())), fr));
  g.position.set(SLIDE.x, groundH(SLIDE.x, SLIDE.z), SLIDE.z); g.userData = { run, rungs, top: h };
  return g;
}

// ---------------------------------------------------------------- merry-go-round
export const MGR = { x: 21.2, z: 3.4, R: 1.0, deck: 0.24 };
export function buildMerry() {
  const g = new THREE.Group(); g.name = 'merry'; const spin = new THREE.Group(); g.add(spin);
  const segs = [COLP.red, COLP.cream, COLP.blue, COLP.yellow, COLP.red, COLP.cream, COLP.blue, COLP.yellow];
  segs.forEach((c, k) => { const s = new THREE.CylinderGeometry(MGR.R, MGR.R, 0.07, 24, 1, false, k / 8 * TAU, TAU / 8); spin.add(M(s, paint(c), [0, MGR.deck - 0.035, 0])); });
  spin.add(M(new THREE.TorusGeometry(MGR.R, 0.03, 8, 64).rotateX(Math.PI / 2), paint(COLP.frame), [0, MGR.deck - 0.035, 0]));
  const fr = paint(COLP.frame); const bars = [];
  for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + Math.PI / 8; const o = V(Math.cos(a), 0, Math.sin(a)); const p0 = o.clone().multiplyScalar(MGR.R * 0.86).setY(MGR.deck), p1 = o.clone().multiplyScalar(0.16).setY(MGR.deck);
    const pts = [p0, p0.clone().setY(MGR.deck + 0.33), o.clone().multiplyScalar(MGR.R * 0.5).setY(MGR.deck + 0.45), p1.clone().setY(MGR.deck + 0.4), p1]; /* v19b (Fable B7): chest-high bars (at 0.62 the bar ran through her mouth) */ bars.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.3), 32, 0.024, 8)); }
  spin.add(M(mergeGeometries(bars), fr)); spin.add(M(new THREE.CylinderGeometry(0.16, 0.18, 0.62, 20), paint(COLP.yellow), [0, MGR.deck + 0.28, 0]));
  g.add(M(new THREE.CylinderGeometry(0.2, 0.26, MGR.deck, 20), paint(0x8d8a84), [0, MGR.deck / 2 - 0.02, 0]));
  g.position.set(MGR.x, groundH(MGR.x, MGR.z), MGR.z); g.userData = { spin }; return g;
}

// ---------------------------------------------------------------- seesaw (plank along x)
export const SEESAW = { x: 28.6, z: -3.3, len: 2.6, pivot: 0.42 };
export function buildSeesaw() {
  const g = new THREE.Group(); g.name = 'seesaw'; const wood = paint(COLP.wood), red = paint(COLP.red), fr = paint(COLP.frame);
  const stand = []; for (const sz of [-1, 1]) { stand.push(tubeBetween(V(-0.22, 0, sz * 0.16), V(0, SEESAW.pivot, sz * 0.16), 0.03)); stand.push(tubeBetween(V(0.22, 0, sz * 0.16), V(0, SEESAW.pivot, sz * 0.16), 0.03)); }
  stand.push(tubeBetween(V(0, SEESAW.pivot, -0.2), V(0, SEESAW.pivot, 0.2), 0.035)); g.add(M(mergeGeometries(stand.map((p) => p.toNonIndexed())), fr));
  const beam = new THREE.Group(); beam.position.y = SEESAW.pivot; g.add(beam);
  beam.add(M(new THREE.BoxGeometry(SEESAW.len, 0.05, 0.24), wood, [0, 0.045, 0]));
  for (const sx of [-1, 1]) { beam.add(M(new THREE.BoxGeometry(0.34, 0.06, 0.28), red, [sx * (SEESAW.len / 2 - 0.2), 0.095, 0]));
    const hx = sx * (SEESAW.len / 2 - 0.47); beam.add(M(mergeGeometries([tubeBetween(V(hx, 0.07, -0.1), V(hx, 0.36, -0.1), 0.018).toNonIndexed(), tubeBetween(V(hx, 0.07, 0.1), V(hx, 0.36, 0.1), 0.018).toNonIndexed(), tubeBetween(V(hx, 0.36, -0.13), V(hx, 0.36, 0.13), 0.022).toNonIndexed()]), fr)); }
  // a tyre bumper under each end
  for (const sx of [-1, 1]) g.add(M(new THREE.TorusGeometry(0.12, 0.05, 10, 20).rotateX(Math.PI / 2), paint(0x4a4440), [sx * (SEESAW.len / 2 - 0.2), 0.05, 0]));
  g.position.set(SEESAW.x, groundH(SEESAW.x, SEESAW.z), SEESAW.z); g.userData = { beam }; return g;
}
// beam tilt that puts the end at x = sx * (len/2 - 0.2) at seat height y (local): positive tilt raises the -x end
export const seesawSeat = (tilt, sx = -1) => { const d = sx * (SEESAW.len / 2 - 0.2); return V(d * Math.cos(tilt), SEESAW.pivot + 0.125 - d * Math.sin(tilt) * 1, 0); };

// ---------------------------------------------------------------- picnic blanket + basket on the knoll
export const PICNIC = { x: 44.2, z: pathZ(44.2) + 1.95, yaw: 0.12 }; // on the grass right beside the path
export function buildPicnic() {
  const g = new THREE.Group(); g.name = 'picnic';
  const tex = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#fbf3e6'; x.fillRect(0, 0, 256, 256);
    x.fillStyle = 'rgba(214,74,62,0.55)'; for (let i = 0; i < 8; i++) { x.fillRect(i * 32, 0, 16, 256); x.fillRect(0, i * 32, 256, 16); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2.4); return t; })();
  const W = 1.5, D = 1.15, nx = 40, nz = 32; const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const lx = (i / nx - 0.5) * W, lz = (j / nz - 0.5) * D; const c = Math.cos(PICNIC.yaw), s = Math.sin(PICNIC.yaw);
    const wx = PICNIC.x + lx * c - lz * s, wz = PICNIC.z + lx * s + lz * c; const wr = 0.012 * noise3(lx * 3, lz * 3, 2) + 0.01 * Math.max(0, Math.abs(lx) / (W / 2) - 0.85) * 0;
    pos.push(lx, groundH(wx, wz) - groundH(PICNIC.x, PICNIC.z) + 0.012 + wr, lz); uv.push(i / nx, j / nz); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); bg.setIndex(idx); bg.computeVertexNormals();
  const blanket = M(bg, paint(0xffffff, { map: tex, side: THREE.DoubleSide })); blanket.castShadow = false; g.add(blanket);
  // wicker basket with a lid and handle, an apple
  const wick = paint(0xc89a5e); const b = new THREE.Group(); b.position.set(-0.62, 0.012, -0.5); b.rotation.y = 0.4; /* behind her, never between the lens and her legs */ g.add(b);
  b.add(M(new THREE.CylinderGeometry(0.16, 0.13, 0.16, 20).scale(1.3, 1, 0.9), wick, [0, 0.08, 0])); b.add(M(new THREE.CylinderGeometry(0.168, 0.168, 0.025, 20).scale(1.3, 1, 0.9), paint(0xb48450), [0, 0.17, 0]));
  b.add(M(new THREE.TorusGeometry(0.14, 0.012, 8, 24, Math.PI).scale(1.2, 1, 1), paint(0xb48450), [0, 0.18, 0]));
  g.add(M(new THREE.SphereGeometry(0.035, 14, 10), paint(0xd4402e), [-0.3, 0.045, -0.62])); g.add(M(new THREE.SphereGeometry(0.035, 14, 10), paint(0x9cc24a), [-0.22, 0.045, -0.7])); /* by the basket, clear of her sandals */
  g.position.set(PICNIC.x, groundH(PICNIC.x, PICNIC.z), PICNIC.z); g.rotation.y = -PICNIC.yaw; return g;
}

// ---------------------------------------------------------------- the young tree that falls across the path
export const FALL = { x: 2.2, z: -2.6, h: 5.0, t0: 0, dur: 1.3 };
export function buildFallTree(r = rng(5)) {
  const root = new THREE.Group(); root.name = 'fallTree'; const pivot = new THREE.Group(); root.add(pivot);
  const bark = paint(0x74513a); const leaf = paint(0xffffff, { vertexColors: true }); const parts = []; /* v18b: darker bark like the park's trees (a pale pole read as a lamp post) */
  const pts = [V(0, 0, 0), V(0.03, FALL.h * 0.4, 0.02), V(-0.02, FALL.h * 0.75, 0.05), V(0.02, FALL.h, 0.04)]; const c = new THREE.CatmullRomCurve3(pts);
  const tg = new THREE.TubeGeometry(c, 20, 0.07, 10); { const P = tg.attributes.position; const N = tg.attributes.normal; const sp = c.getSpacedPoints(20); for (let i = 0; i <= 20; i++) for (let j = 0; j <= 10; j++) { const k = i * 11 + j; const rr = lerp(0.15, 0.055, i / 20); /* v18b: thicker (a thin pole with a tuft read as a palm) */ P.setXYZ(k, sp[i].x + N.getX(k) * rr, sp[i].y + N.getY(k) * rr, sp[i].z + N.getZ(k) * rr); } tg.computeVertexNormals(); }
  parts.push(tg);
  const twigs = []; for (let k = 0; k < 9; k++) { const s = 0.5 + 0.055 * k; const p0 = c.getPoint(s); const a = k * 2.1; const p1 = p0.clone().add(V(Math.cos(a) * 0.42, 0.3, Math.sin(a) * 0.42)); twigs.push(p1); parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([p0, p0.clone().lerp(p1, 0.5).add(V(0, 0.06, 0)), p1]), 6, 0.018, 6)); }
  pivot.add(M(mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; })), bark));
  // crown: many small ragged clumps on the twig ends and along the top (v1: eleven 0.25 m balls read as bushes beside a log, FAILURE_MODES 145)
  const spots = []; for (const p of twigs) spots.push(p, p.clone().lerp(c.getPoint(0.8), 0.45).add(V(0, 0.08, 0))); for (let s = 0.7; s <= 1.0001; s += 0.06) spots.push(c.getPoint(s).add(V(0.07 * Math.sin(s * 20), 0.05, 0.07 * Math.cos(s * 17))));
  const lg = []; for (const p of spots) { let g = new THREE.IcosahedronGeometry(0.11 + 0.07 * r(), 3); const P = g.attributes.position; const sd = r() * 50; for (let i = 0; i < P.count; i++) { const d = 1 + 0.32 * noise3(P.getX(i) * 9 + sd, P.getY(i) * 9, P.getZ(i) * 9); P.setXYZ(i, P.getX(i) * d * 1.15, P.getY(i) * d * 0.8, P.getZ(i) * d); }
    g.translate(p.x, p.y, p.z); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g, 1e-5); g.computeVertexNormals(); /* v19b (M4): smooth, not faceted (an icosahedron's faces carry their own vertices) */ const cols = new Float32Array(g.attributes.position.count * 3); const cc = new THREE.Color(0x86b85c).lerp(new THREE.Color(0xb3d27a), r() * 0.5); for (let i = 0; i < cols.length; i += 3) cols.set([cc.r, cc.g, cc.b], i); g.setAttribute('color', new THREE.BufferAttribute(cols, 3)); lg.push(g); }
  const crown = M(mergeGeometries(lg), leaf); pivot.add(crown); // squashed flat on impact (film update: crown.scale)
  // a root plate that tears up on the far side as it tips
  const plate = M(new THREE.CylinderGeometry(0.105, 0.12, 0.05, 14), bark, [0, 0.0, -0.01]); /* v18b: no flange ring round the standing trunk */ plate.castShadow = false; pivot.add(plate);
  // the broken stump it snaps off (stays standing, a jagged top) — the trunk falls from just above it
  const sg = new THREE.CylinderGeometry(0.11, 0.14, 0.34, 12, 3); { const P = sg.attributes.position; for (let i = 0; i < P.count; i++) if (P.getY(i) > 0.16) P.setY(i, P.getY(i) + 0.06 * Math.sin(Math.atan2(P.getZ(i), P.getX(i)) * 5) ); } sg.computeVertexNormals();
  const stump = M(sg, bark, [0, 0.17, 0]); root.add(stump); pivot.position.set(0, 0.26, 0);
  root.position.set(FALL.x, groundH(FALL.x, FALL.z) - 0.02, FALL.z);
  return { root, pivot, crown };
}
// fall angle at local time s (s < 0 standing, a shiver, then the fall with a bounce, resting on its branches at ~84 deg)
export function fallAngle(s) {
  if (s < 0) return 0.015 * Math.sin(s * 9) * smoothstep(-0.8, 0, s);
  const T = FALL.dur; const A = 1.62; if (s < T) { const u = s / T; return A * u * u * (1.2 - 0.2 * u); }
  const b = s - T; return A - 0.07 * Math.exp(-b * 5) * Math.abs(Math.sin(b * 14)); // past 90 deg: the trunk rests on the ground, top lower than the break
}

// ---------------------------------------------------------------- the pebble she kicks
export function buildPebble() { const g = new THREE.IcosahedronGeometry(0.02, 2); const P = g.attributes.position; for (let i = 0; i < P.count; i++) { const d = 1 + 0.2 * noise3(P.getX(i) * 40, P.getY(i) * 40, P.getZ(i) * 40); P.setXYZ(i, P.getX(i) * d * 1.2, P.getY(i) * d * 0.8, P.getZ(i) * d); } g.computeVertexNormals();
  const m = M(g, paint(0xa89a88)); m.name = 'pebble'; return m; }

// ---------------------------------------------------------------- stateless puffs and petals (Sprites-free: soft instanced discs)
// Puffs: each burst = {t0, p:[x,y,z], n, size, spread, life, color}; drawn as camera-facing soft discs (normal blending, paint-like)
export class Puffs {
  constructor(max = 600) {
    const g = new THREE.InstancedBufferGeometry(); const q = new THREE.PlaneGeometry(1, 1); g.index = q.index; g.attributes.position = q.attributes.position; g.attributes.uv = q.attributes.uv;
    this.off = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.col = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); g.setAttribute('aOff', this.off); g.setAttribute('aCol', this.col); g.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: true, uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
      vertexShader: `attribute vec4 aOff; attribute vec4 aCol; varying vec2 vUv; varying vec4 vCol; #include <fog_pars_vertex>
        void main(){ vUv = uv; vCol = aCol; vec4 mv = viewMatrix * vec4(aOff.xyz, 1.0); mv.xy += position.xy * aOff.w; gl_Position = projectionMatrix * mv; vec4 mvPosition = mv; #include <fog_vertex> }`.replace(/#include <fog_pars_vertex>/, '\n#include <fog_pars_vertex>\n').replace(/#include <fog_vertex>/, '\n#include <fog_vertex>\n'),
      fragmentShader: `varying vec2 vUv; varying vec4 vCol; #include <fog_pars_fragment>
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){ vec2 c = vUv - 0.5; float d = length(c) * 2.0; float a = pow(smoothstep(1.0, 0.0, d), 1.6) * vCol.a; /* soft falloff: a hard disc read as white balls (cut 3) */ if (a < 0.003) discard; gl_FragColor = vec4(vCol.rgb, a); #include <fog_fragment> }`.replace(/#include <fog_pars_fragment>/, '\n#include <fog_pars_fragment>\n').replace(/#include <fog_fragment>/, '\n#include <fog_fragment>\n') });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.userData.noBatch = true; this.mesh.renderOrder = 5; this.max = max; this.g = g;
  }
  // bursts: [{t0, p, n, size, spread, rise, life, color:[r,g,b], alpha, wind:[x,z], seed}]
  update(t, bursts, windV = [0.4, 0.15]) { let k = 0; const O = this.off.array, Cc = this.col.array;
    for (const b of bursts) { const age = t - b.t0; if (age < 0 || age > b.life) continue; const r = rng(b.seed || 1); const u = age / b.life;
      for (let i = 0; i < b.n && k < this.max; i++) { const a = r() * TAU, sp = b.spread * (0.4 + 0.6 * r()), up = b.rise * (0.5 + r()); const e = 1 - Math.exp(-age * 3.2);
        const x = b.p[0] + Math.cos(a) * sp * e + (b.wind ? b.wind[0] : windV[0]) * age * 0.5, z = b.p[2] + Math.sin(a) * sp * e + (b.wind ? b.wind[1] : windV[1]) * age * 0.5, y = b.p[1] + up * e * (1 - 0.3 * u) + 0.02 * r();
        const s = b.size * (0.6 + 0.6 * r()) * (0.4 + 1.2 * Math.sqrt(u)); const al = (b.alpha ?? 0.45) * smoothstep(0, 0.08, age) * (1 - smoothstep(0.35, 1, u));
        O.set([x, y, z, s], k * 4); Cc.set([...(b.color || [0.86, 0.8, 0.68]), al], k * 4); k++; } }
    this.g.instanceCount = k; this.off.needsUpdate = true; this.col.needsUpdate = true; }
}
// petals: a few hundred small cupped petals carried by the wind (the gust at the seesaw, the opening sun)
export class Petals {
  constructor(n = 220, color = 0xf3eae0) {
    // v19b: a petal outline (pointed oval, cupped), not a quarter sphere (it read as hatched rectangles, Fable B6)
    const g = new THREE.CircleGeometry(1, 14); { const P = g.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i); const w = 0.55 * (1 - 0.35 * y) * Math.sqrt(Math.max(0, 1 - y * y)) / Math.max(1e-3, Math.sqrt(Math.max(1e-6, 1 - y * y)));
      P.setXYZ(i, x * w * 0.008, y * 0.011, 0.003 * (x * x + y * y)); } g.computeVertexNormals(); } this.n = n;
    this.mesh = new THREE.InstancedMesh(g, paint(0xffffff, { side: THREE.DoubleSide }), n); this.mesh.castShadow = false; this.mesh.frustumCulled = false; this.mesh.userData.noBatch = true;
    const r = rng(77); const pal = [0xf6f2ea, 0xf3c4cf, 0xe8584a, 0xf2d35a, 0xb9a6e2]; const c = new THREE.Color();
    this.seed = []; for (let i = 0; i < n; i++) { this.seed.push([r(), r(), r(), r(), r()]); c.setHex(pal[Math.floor(r() * pal.length)]); this.mesh.setColorAt(i, c); }
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler();
  }
  // field: { t, origin:[x,y,z], t0, dur, wind:[x,z], spread } petals released over [t0, t0+dur] and carried downwind
  update({ t, origin, t0, dur = 1.5, wind = [2.2, 0.8], spread = 1.2, life = 4, cam = null }) { const m = this._m, q = this._q, e = this._e; /* cam: petals near the lens fade out (one 12 cm away filled the frame as a grey slab, Fable B6) */
    for (let i = 0; i < this.n; i++) { const [a, b, c, d, f] = this.seed[i]; const tr = t0 + a * dur; const age = t - tr; let s = 0, x = 0, y = -100, z = 0;
      if (age > 0 && age < life) { s = 1 - smoothstep(life * 0.7, life, age); x = origin[0] + (b - 0.5) * spread + wind[0] * age * (0.6 + 0.6 * c) + 0.15 * Math.sin(age * 3 + f * 9);
        z = origin[2] + (c - 0.5) * spread + wind[1] * age * (0.6 + 0.6 * d) + 0.15 * Math.cos(age * 2.6 + a * 9); y = origin[1] + (d - 0.3) * 0.4 + 0.9 * Math.sin(Math.min(age, 1.2) * 1.3) - 0.12 * age * age * 0.2 + 0.1 * Math.sin(age * 4 + b * 6); }
      if (cam && s > 0) s *= smoothstep(0.7, 1.6, Math.hypot(x - cam.x, y - cam.y, z - cam.z)); q.setFromEuler(e.set(age * (2 + 3 * a), age * (1.5 + 2 * b), age * (2.5 + c))); m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s)); this.mesh.setMatrixAt(i, m); }
    this.mesh.instanceMatrix.needsUpdate = true; }
}
