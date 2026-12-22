// CineForge — find pops in a choreography (v18). Samples a pose function at 240 Hz and reports where key points jump:
// the acceleration of the root, the hands and the feet (world space, through the root's yaw) far above its neighbourhood.
// usage: node tools/jerkscan.mjs scenes/flower [from] [to]   (the scene's choreo.js must export girlPose(t) and T)
import * as THREE from 'three';
import path from 'node:path';
const dir = path.resolve(process.argv[2] || 'scenes/flower'); const from = +(process.argv[3] || 0), to = +(process.argv[4] || 1e9);
const { girlPose, T } = await import(path.join(dir, 'choreo.js'));
const t0 = Math.max(from, 0), t1 = Math.min(to, T.end ?? 60); const dt = 1 / 240; const m = new THREE.Matrix4(); const keys = ['root', 'handL', 'handR', 'footL', 'footR', 'hipsY'];
const pts = (t) => { const P = girlPose(t); m.makeRotationY(P.yaw).setPosition(...P.pos); const w = (p) => new THREE.Vector3(...p).applyMatrix4(m);
  return { root: new THREE.Vector3(...P.pos), handL: w(P.hands.L.p), handR: w(P.hands.R.p), footL: w(P.feet.L.p), footR: w(P.feet.R.p), hipsY: new THREE.Vector3(0, P.hips.y, 0) }; };
let a = pts(t0), b = pts(t0 + dt); const hits = [];
for (let t = t0 + dt; t < t1 - dt; t += dt) { const c = pts(t + dt);
  for (const k of keys) { const acc = c[k].clone().sub(b[k].clone().multiplyScalar(2)).add(a[k]).length() / (dt * dt); const vel = c[k].clone().sub(a[k]).length() / (2 * dt); if (acc > 60) hits.push({ t: +t.toFixed(3), k, acc: Math.round(acc), vel: +vel.toFixed(2) }); }
  a = b; b = c; }
// merge hits within 30 ms
const merged = []; for (const h of hits) { const last = merged[merged.length - 1]; if (last && h.t - last.t < 0.03) { if (h.acc > last.acc) Object.assign(last, h); last.keys.add(h.k); } else merged.push({ ...h, keys: new Set([h.k]) }); }
const beats = Object.entries(T).map(([k, v]) => [k, v]);
for (const h of merged.sort((x, y) => y.acc - x.acc).slice(0, 40)) { const near = beats.filter(([, v]) => Math.abs(v - h.t) < 0.05).map(([k]) => k).join(','); console.log(`${h.t.toFixed(3).padStart(7)}  ${String(h.acc).padStart(6)} m/s2  ${[...h.keys].join('+').padEnd(26)} ${near ? '@' + near : ''}`); }
console.log(`${merged.length} pops (acc > 60 m/s^2 at 240 Hz)`);
