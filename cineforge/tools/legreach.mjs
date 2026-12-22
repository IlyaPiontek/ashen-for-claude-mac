// Leg reach gate: for every 1/120 s of the performance, how far each ankle target lies beyond the leg's reach
// (thigh + shin from the hip joint). An unreachable target means a straight, locked leg and a foot that slides or floats.
// usage: node tools/legreach.mjs scenes/flower [t0 t1]
const dir = process.argv[2] || 'scenes/flower'; const t0 = +(process.argv[3] ?? 0), t1 = +(process.argv[4] ?? 1e9);
const C = await import(`../${dir}/choreo.js`); const { DIM } = await import(`../${dir}/girl.js`);
const L = DIM.thigh + DIM.shin; const end = Math.min(t1, C.T.end); let n = 0, bad = 0, worst = 0, worstT = 0; const seg = new Map();
for (let t = t0; t < end; t += 1 / 120) { const P = C.girlPose(t); n++;
  for (const [sd, sx] of [['L', 1], ['R', -1]]) { const f = P.feet[sd].p; const hip = [sx * DIM.hipX + (P.hips.x || 0), P.hips.y, P.hips.z || 0];
    const d = Math.hypot(f[0] - hip[0], f[1] - hip[1], f[2] - hip[2]); const over = d - L;
    if (over > 0.01) { bad++; const k = Math.floor(t); seg.set(k, (seg.get(k) || 0) + 1); } if (over > worst) { worst = over; worstT = t; } } }
console.log(`samples ${n}  over-reach >1 cm: ${(100 * bad / (2 * n)).toFixed(1)}% of foot-samples  worst ${(worst * 100).toFixed(1)} cm at t=${worstT.toFixed(2)}`);
console.log('seconds with over-reach:', [...seg.entries()].filter(([, v]) => v > 6).map(([k, v]) => `${k}s:${v}`).join(' '));
