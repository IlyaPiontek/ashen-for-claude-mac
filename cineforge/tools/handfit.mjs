// handfit: fit the gloved hand to the ignition key by contact targets, then gate on clearance (v10, after Fable B's handchk).
// Real grip = lateral key pinch: thumb pad flat on the head's +x face, radial side of the index middle/distal phalanx on the -x
// face, other fingers curled clear of the fascia. Rig numbers mirror actors.js buildHand / poseHand; key space = film.js key group.
//   node tools/handfit.mjs [--check '{json pose}']   prints the fitted pose (or the check of a given pose)
import * as THREE from '../node_modules/three/build/three.module.js';
const FINGERS = [{ name: 'index', x: 0.03, len: [0.046, 0.028, 0.022], r: 0.0098, z: 0.092 }, { name: 'middle', x: 0.0095, len: [0.05, 0.032, 0.024], r: 0.0101, z: 0.096 },
  { name: 'ring', x: -0.011, len: [0.047, 0.03, 0.022], r: 0.0096, z: 0.092 }, { name: 'pinky', x: -0.03, len: [0.037, 0.023, 0.019], r: 0.0086, z: 0.082 }];
const HEAD = { c: [0, 0, -0.024], h: [0.0055, 0.0165, 0.021] };
const boxSD = (p, c, h) => { const q = [Math.abs(p.x - c[0]) - h[0], Math.abs(p.y - c[1]) - h[1], Math.abs(p.z - c[2]) - h[2]]; const o = q.map((v) => Math.max(v, 0)); return Math.hypot(...o) + Math.min(Math.max(...q), 0); };
export function evalPose(P) {
  const key = new THREE.Group(), h = new THREE.Group(); key.add(h); h.position.set(...P.off); h.rotation.set(...P.rot); const segs = [];
  for (const f of FINGERS) { const base = new THREE.Group(); base.position.set(f.x, 0, f.z); base.rotation.set(0, P.splay[f.name] || 0, 0); h.add(base); let p = base;
    f.len.forEach((L, i) => { const j = new THREE.Group(); if (i > 0) j.position.z = f.len[i - 1]; j.rotation.x = P.curl[f.name][i]; p.add(j); p = j; segs.push({ n: f.name + i, j, L, ra: f.r * (1 - i * 0.1) * 0.97, rb: f.r * (1 - (i + 1) * 0.1) * (i === 2 ? 0.84 : 0.93) }); }); }
  const tb = new THREE.Group(); tb.position.set(0.036, -0.01, 0.012); tb.rotation.set(...P.thumb.base, 'YXZ'); h.add(tb); let tp = tb; const tl = [0.036, 0.032, 0.027], tr = [0.0145, 0.0118, 0.0102];
  tl.forEach((L, i) => { const j = new THREE.Group(); if (i > 0) { j.position.z = tl[i - 1]; j.rotation.x = P.thumb.j[i - 1]; } tp.add(j); tp = j; segs.push({ n: 'thumb' + i, j, L, ra: tr[i], rb: i === 2 ? tr[i] * 0.85 : tr[i + 1] }); });
  key.updateMatrixWorld(true); const out = {};
  for (const s of segs) { const A = new THREE.Vector3().applyMatrix4(s.j.matrixWorld), B = new THREE.Vector3(0, 0, s.L).applyMatrix4(s.j.matrixWorld); let mh = 9, mb = 9, md = 9, xs = 0;
    for (let u = 0; u <= 20; u++) { const p = A.clone().lerp(B, u / 20), r = s.ra + (s.rb - s.ra) * u / 20; const d = boxSD(p, HEAD.c, HEAD.h) - r; if (d < mh) { mh = d; xs = p.x; }
      mb = Math.min(mb, boxSD(p, [0, 0, 0.029], [0.0011, 0.0042, 0.029]) - r, boxSD(p, [0, 0, -0.001], [0.0017, 0.006, 0.002]) - r);
      const rad = Math.hypot(p.x, p.y); md = Math.min(md, (rad < 0.0168 + r ? -0.0046 : rad < 0.0215 + r ? -0.0008 : 0.007) - (p.z + r)); }
    out[s.n] = { head: mh, blade: mb, dash: md, x: xs }; }
  return out;
}
const mm = (v) => +(v * 1000).toFixed(1);
function cost(P) { const o = evalPose(P); let c = 0;
  const touch = (d) => (d < 0 ? 40 * d * d * 1e6 : d > 0.0015 ? 8 * (d - 0.0015) ** 2 * 1e6 : 0);
  const th = Math.min(o.thumb2.head, o.thumb1.head); c += touch(th) + (o.thumb2.x < 0.0125 ? 50 * (1 + (0.0125 - o.thumb2.x) * 1000) : 0);
  const ix = Math.min(o.index1.head, o.index2.head); c += touch(ix) + (Math.min(o.index1.x, o.index2.x) > -0.003 ? 50 : 0);
  for (const [n, v] of Object.entries(o)) { if (v.head < -0.0012) c += 60 * (v.head + 0.0012) ** 2 * 1e6; if (v.blade < 0.0005) c += 60 * (v.blade - 0.0005) ** 2 * 1e6;
    const need = /thumb2|index2|index1/.test(n) ? 0.004 : 0.012; if (v.dash < need) c += 20 * (v.dash - need) ** 2 * 1e6; }
  return c; }
const vec = (P) => [...P.off, ...P.rot, ...P.curl.index, ...P.thumb.base, ...P.thumb.j];
const unvec = (P0, v) => ({ ...P0, off: v.slice(0, 3), rot: v.slice(3, 6), curl: { ...P0.curl, index: v.slice(6, 9) }, thumb: { base: v.slice(9, 12), j: v.slice(12, 14) } });
const START = { off: [-0.048, 0.035, -0.118], rot: [0.15, 0.1, 0.1], splay: { index: 0.08, middle: 0, ring: -0.05, pinky: -0.1 },
  curl: { index: [0.8, 1.25, 0.45], middle: [1.35, 1.5, 0.9], ring: [1.45, 1.5, 0.9], pinky: [1.5, 1.4, 0.85] }, thumb: { base: [0.35, 0.2, -1.5708], j: [0.35, 0.25] } };
if (process.argv[1] && import.meta.filename === (await import('node:path')).resolve(process.argv[1])) {
  const ai = process.argv.indexOf('--check'); if (ai > 0) { const P = JSON.parse(process.argv[ai + 1]); const o = evalPose(P); for (const [n, v] of Object.entries(o)) console.log(n.padEnd(8), 'head', mm(v.head), 'blade', mm(v.blade), 'dash', mm(v.dash)); process.exit(0); }
  let best = vec(START), bc = cost(START); const step = [0.006, 0.006, 0.006, 0.12, 0.12, 0.12, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15]; let rng = 12345; const R = () => ((rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let it = 0; it < 60000; it++) { const k = 1 - it / 60000; const v = best.map((x, i) => x + (R() - 0.5) * 2 * step[i] * (0.15 + k) * (R() < 0.35 ? 1 : 0)); const c = cost(unvec(START, v)); if (c < bc) { bc = c; best = v; } }
  const P = unvec(START, best.map((x) => +x.toFixed(4))); const o = evalPose(P);
  console.log('cost', bc.toFixed(3)); for (const [n, v] of Object.entries(o)) console.log(n.padEnd(8), 'head', mm(v.head), 'x', mm(v.x), 'blade', mm(v.blade), 'dash', mm(v.dash));
  console.log('POSE', JSON.stringify({ off: P.off, rot: P.rot, index: P.curl.index, thumb: P.thumb }));
}
