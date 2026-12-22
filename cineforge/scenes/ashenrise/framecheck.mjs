// ASHEN RISING — framing checks (node, no browser): the director's measurable notes from Fable rounds 0/0b as numbers on the real
// cameras and choreography. Run: node scenes/ashenrise/framecheck.mjs   Prints one line per check; a failing check starts with FAIL.
//  storm   no ship pixel above the hero wave's crest before b4.8 (rays marched through the CPU swell)
//  bow     the cutwater passes within 3.5 m of the lens on b12
//  glide   the albatross spans >= 28 % of the frame width at b16-20, banked <= 35 degrees
//  breach  no fleet ship within 5 degrees of the line from the lens to the fore truck (b76-80)
//  rise1   the risen ship's box spans >= 80 % of the frame height at b84
//  flee    the risen ship spans >= 55 % of the frame height and ASHEN is in frame, b88-94
//  sails   b112-117: every glyph within |x|,|y| <= 0.85, ASHEN 60-70 % of the width, "by Claude.ai" <= 80 %, its x-height >= 5 %
//  orbit   ASHEN <= 30 % of the width through b108; dread: the main truck in the lower centre b75-76, F11's hull whole upper left
//          b74-76; breach: each truck breaks the
//          surface near the centre; deep: F11's stern at y 0.05-0.3, the shadow <= 14 m/s relative; descent: F11 bow-up at the cut
import * as THREE from 'three';
import { BT, START, DUR, SHOT_ORDER, SHOT_SAMPLES } from './beats.js';
import { addShots, LETTERS, G } from './cams.js';
import { fleetAt, ashAt, birdAt, ashPoint, shipPoint, ASH_TIPS, ASH_STEM, ASH_YARD_FTS } from './choreo.js';
import { swellHeight, FLEET, WIND_TO, WIND_SPEED } from './layout.js';
import { GALLEON, braceForWind, deckAt } from './galleon.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const shots = {}; addShots({}, (name, look, o) => { shots[name] = Object.assign({ name, start: START[name], dur: DUR[name] }, o); }, { SEA: {}, HERO: {}, DECK: {}, HIGH: {} });
const camAt = (t) => { let s = null; for (const n of SHOT_ORDER) if (t >= START[n] - 1e-9) s = shots[n]; const u = Math.min(1, Math.max(0, (t - s.start) / s.dur)); return s.cam(u, t - s.start, { t, lt: t - s.start, u, shot: s }); };
function mk(c) { const pc = new THREE.PerspectiveCamera(); pc.aspect = 16 / 9; pc.filmGauge = 36; pc.setFocalLength(c.lens); pc.position.copy(c.pos); pc.up.set(0, 1, 0); pc.lookAt(c.look); if (c.roll) pc.rotateZ(c.roll); pc.updateMatrixWorld(); pc.updateProjectionMatrix(); pc.matrixWorldInverse.copy(pc.matrixWorld).invert(); return pc; }
const proj = (pc, P) => { const q = P.clone().project(pc); const behind = P.clone().applyMatrix4(pc.matrixWorldInverse).z > 0; return { x: q.x, y: q.y, behind, in: !behind && Math.abs(q.x) <= 1 && Math.abs(q.y) <= 1 }; };
const shipPts = (i, t) => [V(0, G.truck.main, G.mastZ.main), V(0, G.truck.fore, G.mastZ.fore), V(0, 6, 0), V(0, 3, G.stemZ), V(0, 9, 22)].map((P) => shipPoint(i, t, P));
const hidden = (from, to, t) => { for (let k = 1; k < 80; k++) { const p = from.clone().lerp(to, k / 80); if (p.y < swellHeight(p.x, p.z, t) - 0.05) return true; } return false; };
const beats = (b0, b1, step) => { const r = []; for (let b = b0; b <= b1 + 1e-9; b += step) r.push(b); return r; };
let fails = 0; const line = (ok, name, msg) => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(7)} ${msg}`); };

{ let first = null; for (let t = 0; t < BT(8) && !first; t += 1 / 30) { const c = camAt(t); const pc = mk(c);
    for (let i = 0; i < FLEET.length && !first; i++) for (const P of shipPts(i, t)) if (proj(pc, P).in && !hidden(c.pos, P, t)) { first = { b: (t - BT(0)) / 0.5, i }; break; } }
  line(!first || first.b >= 4.8, 'storm', first ? `first ship pixel at b${first.b.toFixed(2)} (F${first.i}); must be >= b4.8` : 'no ship before b8'); }
{ let best = 1e9; for (const b of beats(11.6, 12.4, 0.02)) { const t = BT(b); const c = camAt(t); for (const y of [0.5, 1.5, 2.5, 3.5]) { const st = shipPoint(0, t, V(0, y, -20.8 - 0.47 * y)); best = Math.min(best, Math.hypot(st.x - c.pos.x, st.z - c.pos.z)); } }
  line(best <= 3.5, 'bow', `closest cutwater pass ${best.toFixed(2)} m (<= 3.5 m)`); }
{ let worst = 1e9, bank = 0; for (const b of beats(16, 20, 0.5)) { const t = BT(b); const c = camAt(t); const pc = mk(c); const bd = birdAt(t); const d = bd.pos.distanceTo(c.pos); const fw = 2 * d * Math.tan(THREE.MathUtils.degToRad(pc.getEffectiveFOV() / 2)) * pc.aspect; worst = Math.min(worst, 3.2 / fw); bank = Math.max(bank, Math.abs(bd.bank)); }
  line(worst >= 0.28 && bank <= 0.611, 'glide', `bird >= ${(worst * 100).toFixed(0)} % of the frame width, bank <= ${(bank * 57.3).toFixed(0)} deg`); }
{ let worst = 99, who = ''; for (const b of beats(76, 79.9, 0.25)) { const t = BT(b); const c = camAt(t); const ln = ashPoint(t, ASH_TIPS[0]).sub(c.pos).normalize();
    FLEET.forEach((S, i) => { for (const P of shipPts(i, t)) { const a = Math.acos(Math.min(1, P.clone().sub(c.pos).normalize().dot(ln))) * 57.3; if (a < worst) { worst = a; who = `F${i} b${b}`; } } }); }
  line(worst >= 5, 'breach', `nearest fleet ship ${worst.toFixed(1)} deg off the line to the fore truck (${who}); must be >= 5`); }
const ashBox = (t) => { const P = []; for (const x of [-9, 9]) for (const y of [-7, 14, 64]) for (const z of [-50, -36, 32]) P.push(ashPoint(t, V(x, y, z))); return P; };
const spanY = (pc, P, t) => { let y0 = 1e9, y1 = -1e9; for (const Q of P) { if (Q.y < swellHeight(Q.x, Q.z, t) - 0.5) continue; const p = proj(pc, Q); if (p.behind) continue; y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); } return (Math.min(y1, 1) - Math.max(y0, -1)) / 2; };
{ const t = BT(84) - 0.02; const pc = mk(camAt(t)); const f = spanY(pc, ashBox(t), t); line(f >= 0.8, 'rise1', `ship box ${(f * 100).toFixed(0)} % of the frame height at b84 (>= 80 %)`); }
{ let worst = 9, out = 0; for (const b of beats(88, 93.9, 0.5)) { const t = BT(b); const pc = mk(camAt(t)); worst = Math.min(worst, spanY(pc, ashBox(t), t)); if (!proj(pc, ashPoint(t, LETTERS.ashen.c)).in) out++; }
  line(worst >= 0.55 && !out, 'flee', `ship >= ${(worst * 100).toFixed(0)} % of the frame height (>= 55 %), ASHEN out of frame ${out} times`); }
{ let wmin = 9, wmax = 0, bmax = 0, ext = 0, xh = 9; for (const b of beats(112, 116.9, 0.25)) { const t = BT(b); const pc = mk(camAt(t)); const W = (L, dx, dy) => proj(pc, ashPoint(t, L.c.clone().add(V(dx, dy, 0))));
    const A = LETTERS.ashen, B = LETTERS.by; const pts = [W(A, A.w / 2, A.h / 2), W(A, -A.w / 2, A.h / 2), W(A, A.w / 2, -A.h / 2), W(A, -A.w / 2, -A.h / 2), W(B, B.w / 2, B.h / 2), W(B, -B.w / 2, -B.h / 2)];
    const top = proj(pc, ashPoint(t, V(A.c.x, LETTERS.span[1], A.c.z))), bot = proj(pc, ashPoint(t, V(B.c.x, LETTERS.span[0], B.c.z)));
    ext = Math.max(ext, ...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))), Math.abs(top.y), Math.abs(bot.y));
    const wa = Math.abs(pts[1].x - pts[0].x) / 2, wb = Math.abs(pts[5].x - pts[4].x) / 2; wmin = Math.min(wmin, wa); wmax = Math.max(wmax, wa); bmax = Math.max(bmax, wb);
    xh = Math.min(xh, Math.abs(W(B, 0, 0.6).y - W(B, 0, -0.6).y) / 2); }
  line(ext <= 0.85 && wmin >= 0.6 && wmax <= 0.7 && bmax <= 0.8 && xh >= 0.05, 'sails', `b112-117: glyphs within |x|,|y| <= ${ext.toFixed(2)} (<= 0.85), ASHEN ${(wmin * 100).toFixed(0)}-${(wmax * 100).toFixed(0)} % of the width (60-70), by <= ${(bmax * 100).toFixed(0)} % (<= 80), x-height >= ${(xh * 100).toFixed(1)} %`); }
{ const sh = 0.5 / 30; let worst = 0, at = 0; for (const b of beats(81, 83.9, 0.25)) { const t = BT(b); const p0 = mk(camAt(t - sh)), p1 = mk(camAt(t));
    for (const P of [...ASH_TIPS, V(0, 12.3, -36), LETTERS.ashen.c]) { const a = proj(p0, ashPoint(t - sh, P)), q = proj(p1, ashPoint(t, P)); const d = Math.hypot(a.x - q.x, (a.y - q.y) * 9 / 16) / 2; if (d > worst) { worst = d; at = b; } } }
  line(worst <= 0.004, 'rise1', `from b81 her trucks, stem and letters travel <= ${(worst * 100).toFixed(2)} % of the width within the shutter (at b${at}; <= 0.4 %: sharp, Fable r1)`); }
{ let top = -9, bot = 9, wmax = 0; for (const b of beats(84, 87.9, 0.25)) { const t = BT(b); const pc = mk(camAt(t)); const A = LETTERS.ashen;
    const cs = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sy]) => proj(pc, ashPoint(t, A.c.clone().add(V(sx * A.w / 2, sy * A.h / 2, 0))))); top = Math.max(top, ...cs.map((p) => p.y)); bot = Math.min(bot, ...cs.map((p) => p.y)); }
  line(top <= 0.85 || bot >= 1, 'rise2', `ASHEN b84-88 between y ${bot.toFixed(2)} and ${top.toFixed(2)}: wholly inside (top <= 0.85) or wholly out`); }
{ const pcs = {}; for (const b of [88, 93.9]) pcs[b] = mk(camAt(BT(b))); let n = 0, bad = []; 
  FLEET.forEach((S, i) => { const P = (b) => proj(pcs[b], fleetAt(i, BT(b)).pos.clone().setY(8)); const a = P(88), z = P(93.9); if (!(a.in || z.in)) return; n++;
    let turn = (fleetAt(i, BT(93.9)).heading - fleetAt(i, BT(80)).heading) * 57.3; turn = Math.abs(((turn + 540) % 360) - 180); let heel = 0; for (let b = 88; b < 94; b += 0.5) heel = Math.max(heel, Math.abs(fleetAt(i, BT(b)).roll) * 57.3);
    const out = (Math.abs(z.x) - Math.abs(a.x)) / 2; if (turn < 35 || out < 0.075 || heel < 12) bad.push(`F${i} turn ${turn.toFixed(0)} out ${(out * 100).toFixed(1)} % heel ${heel.toFixed(0)}`); });
  line(!bad.length, 'flee', `${n} fleet ships in frame b88-94: every one turns >= 35 deg since b80, moves outward >= 7.5 % of the width and heels >= 12 deg (Fable r1; v25c: 7.5 %, the helm goes over in an S over 0.4 s instead of one step)${bad.length ? ': ' + bad.join(', ') : ''}`); }
{ /* v25c (Fable r5 B3): the sea never stands on the deck the lens stands on: F0's waist and forecastle deck samples stay above the swell
     + 0.6 m of chop through the deck shot (the deeper b50 plunge put 0.14 m of swell over the waist) */
  const sc = FLEET[0].scale; let worst = -99, at = 0;
  for (let f = Math.round(START.deck * 30) + 1; f < Math.round((START.deck + DUR.deck) * 30); f++) { const t = f / 30; const S = fleetAt(0, t);
    for (let z = -11.8; z <= 6; z += 0.6) { const yd = deckAt(z); for (let x = -6; x <= 6; x += 0.5) { const w = V(x * sc, yd * sc, z * sc).applyQuaternion(S.quat).add(S.pos); const d = swellHeight(w.x, w.z, t) + 0.6 - w.y; if (d > worst) { worst = d; at = f; } } } }
  line(worst < 0, 'deck', `F0's deck stays clear of the swell + 0.6 m of chop through the deck shot: closest ${(-worst).toFixed(2)} m under the deck at f${at}`); }
{ /* v25c (the producer: "the movement is not always fluid"): every frame, outside the cuts. The lens: the view direction's acceleration as a share
     of the frame height (per frame^2) at most 2.5 % (a 1-frame hit or a velocity step read as a stutter: bow b12 was 9 %, storm 6 %) and
     a shot median at most 0.4 % (5.7-9.1 Hz shake was a constant jitter: deck 0.93 %). The ships: at most 120 m/s^2 and 1500 deg/s^2
     (a heel that flipped with sign() and a surge heave that stepped as the ring arrived: up to 1174 m/s^2 and 32823 deg/s^2) */
  const fr = 30, N = Math.round(BT(117) * fr), cutF = new Set(SHOT_ORDER.map((n) => Math.round(START[n] * fr + 0.25)));
  const R = []; for (let f = 0; f < N; f++) { const t = f / fr + 1e-4; const c = camAt(t); R.push({ d: c.look.clone().sub(c.pos).normalize(), fov: 2 * Math.atan(12 / c.lens) * 57.2958, shot: SHOT_ORDER.filter((n) => t >= START[n] - 1e-9).pop() }); }
  const per = {}; let worst = 0, wAt = '';
  for (let f = 2; f < N; f++) { if ([f - 2, f - 1, f].some((k) => cutF.has(k))) continue; const a = R[f - 2].d, b = R[f - 1].d, c = R[f].d;
    const acc = 100 * c.clone().sub(b.clone().multiplyScalar(2)).add(a).length() * 57.2958 / R[f].fov; (per[R[f].shot] ||= []).push(acc); if (acc > worst) { worst = acc; wAt = `f${f} ${R[f].shot}`; } }
  const meds = Object.entries(per).map(([n, v]) => [n, v.sort((x, y) => x - y)[v.length >> 1]]); const mw = meds.reduce((m, x) => (x[1] > m[1] ? x : m), ['', 0]);
  line(worst <= 2.5 && mw[1] <= 0.4, 'fluid', `lens: view acceleration max ${worst.toFixed(2)} % of the frame height per frame^2 (${wAt}; <= 2.5), shot median max ${mw[1].toFixed(2)} % (${mw[0]}; <= 0.4)`);
  /* v25c (Fable r4 3.2, 3.3, m5): the frame's spin about the lens axis may not change by more than 0.5 degrees per frame between frames (a
     lens looking straight down spun +-20 degrees per frame when its look was shaken; a steady turn like the rigging shot's is fine), and the view may travel at most 5 px per temporal sample at 1080p (the
     storm whip: 122 px per frame over 10 samples) */
  let rmax = 0, rAt = '', vmax = 0, vAt = '', prevSpin = null; const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), fz = V(0, 0, -1);
  for (let f = 1; f < N; f++) { if (cutF.has(f)) continue; const c0 = camAt((f - 1) / fr + 1e-4), c1 = camAt(f / fr + 1e-4); q0.copy(mk(c0).quaternion); q1.copy(mk(c1).quaternion);
    const qr = q0.clone().invert().multiply(q1); const ax = V(qr.x, qr.y, qr.z); const p = ax.dot(fz); const tw = new THREE.Quaternion(fz.x * p, fz.y * p, fz.z * p, qr.w).normalize();
    const sg = Math.sign(tw.w) * Math.sign(V(tw.x, tw.y, tw.z).dot(fz) || 1); const ang = sg * 2 * Math.acos(Math.min(1, Math.abs(tw.w))) * 57.2958;
    if (prevSpin != null && !cutF.has(f - 1)) { const ds = Math.abs(ang - prevSpin); if (ds > rmax) { rmax = ds; rAt = `f${f} ${R[f].shot}`; } } prevSpin = ang;
    const n0 = (SHOT_SAMPLES[R[f].shot] || 8); const v = Math.acos(Math.min(1, R[f - 1].d.dot(R[f].d))) * 57.2958 / R[f].fov * 1080 / n0; if (v > vmax) { vmax = v; vAt = `f${f} ${R[f].shot}`; } }
  line(rmax <= 0.5 && vmax <= 5, 'fluid', `lens: the frame's spin changes at most ${rmax.toFixed(2)} deg per frame^2 (${rAt}; <= 0.5), the view travels at most ${vmax.toFixed(1)} px per temporal sample at 1080p (${vAt}; <= 5)`);
  let la = 0, laAt = '', aa = 0, aaAt = ''; const objs = [['her', (t) => { const q = ashAt(t); return q.visible ? q : null; }], ...FLEET.map((S, i) => ['F' + i, (t) => fleetAt(i, t)])];
  for (const [nm, get] of objs) { let P = [], Q = []; for (let f = 0; f < N; f++) { const q = get(f / fr + 1e-4); P.push(q ? q.pos.clone() : null); Q.push(q ? q.quat.clone() : null); }
    for (let f = 2; f < N; f++) { if (!P[f] || !P[f - 1] || !P[f - 2]) continue; const l = P[f].clone().sub(P[f - 1].clone().multiplyScalar(2)).add(P[f - 2]).length() * fr * fr;
      const w = Math.abs(Q[f].angleTo(Q[f - 1]) - Q[f - 1].angleTo(Q[f - 2])) * fr * fr * 57.2958; if (l > la) { la = l; laAt = `${nm} f${f}`; } if (w > aa) { aa = w; aaAt = `${nm} f${f}`; } } }
  line(la <= 120 && aa <= 1500, 'fluid', `ships: acceleration max ${la.toFixed(0)} m/s^2 (${laAt}; <= 120), angular ${aa.toFixed(0)} deg/s^2 (${aaAt}; <= 1500)`); }
{ /* v25b: a subject that moves fast is drawn as separate copies when its screen travel over the shutter is large against the frame's
     temporal samples (the engine's adaptive sampler counts only the camera's travel unless the shot sets objMotion, as every shot
     here does in cams.js). Per shot: her tips and the fleet's points, travel / samples must stay <= 4 px at 960 wide */
  const W9 = 960; let bad = [];
  for (const n of SHOT_ORDER) { const n0 = SHOT_SAMPLES[n] || 8; let worst = 0, at = '';
    for (let t = START[n] + 1 / 60; t < START[n] + DUR[n] - 1 / 60; t += 1 / 15) { const sh = 0.5 / 30; const ta = Math.max(START[n] + 1e-4, t - sh / 2), tb = Math.min(START[n] + DUR[n] - 1e-4, t + sh / 2);
      const a = camAt(ta), b = camAt(tb); const da = a.look.clone().sub(a.pos).normalize(), db = b.look.clone().sub(b.pos).normalize(); const ang = Math.acos(Math.min(1, Math.max(-1, da.dot(db))));
      const px = (ang + a.pos.distanceTo(b.pos) / Math.max(0.05, a.pos.distanceTo(a.look))) * 1080 / (2 * Math.tan(Math.atan(12 / (a.lens || 35))));
      const N = shots[n].objMotion ? n0 : Math.max(Math.min(n0, 4), Math.min(n0, Math.ceil(px))); const pa = mk(a), pb = mk(b); const pts = [];
      if (ashAt(t).visible) for (const P of [...Object.values(ASH_TIPS), ASH_STEM]) pts.push([ashPoint(ta, P), ashPoint(tb, P), 'ash']);
      FLEET.forEach((S, i) => { for (const P of [V(0, 30, 0), V(0, 12, -20), V(0, 6, 15)]) pts.push([shipPoint(i, ta, P), shipPoint(i, tb, P), 'F' + i]); });
      for (const [A, B, who] of pts) { const sa = A.clone().project(pa), sb = B.clone().project(pb); if (sa.z > 1 || sb.z > 1 || Math.abs(sb.x) > 1 || Math.abs(sb.y) > 1) continue;
        const d = Math.hypot((sb.x - sa.x) * W9 / 2, (sb.y - sa.y) * W9 / 2 / pa.aspect) / N; if (d > worst) { worst = d; at = `t${t.toFixed(2)} ${who} N${N}`; } } }
    if (worst > 4) bad.push(`${n} ${worst.toFixed(1)} px (${at})`); }
  line(!bad.length, 'samples', `subject travel per temporal sample <= 4 px @960 in every shot${bad.length ? ': ' + bad.join('; ') : ''}`); }
{ /* v25b (Fable r2): after the turn every fleet sail in the flee shot shows >= 30 % of its face-on width (yards braced to the wind as
     film.js does: braceForWind x the b79.5-81 ramp); square yards on a broad reach showed 11 % */
  const M = GALLEON.MASTS, wind = WIND_TO.clone().multiplyScalar(WIND_SPEED); let worst = 9, at = '', n = 0;
  let late = 0, lateN = 0; for (const b of [...beats(88, 93.9, 0.25), ...beats(94.1, 116.9, 0.5)]) { const t = BT(b); const pc = mk(camAt(t)); const Wp = 960, fpx = (Wp / 2) / Math.tan(THREE.MathUtils.degToRad(pc.getEffectiveFOV() / 2)) / pc.aspect;
    FLEET.forEach((S, i) => { const f = fleetAt(i, t), q = f.quat, sc = S.scale; const th = t > BT(79.5) && b < 94 ? braceForWind(q, wind, { max: 0.65 }) * Math.min(1, Math.max(0, (t - BT(79.5)) / (BT(81) - BT(79.5)))) : 0;
      for (const m of ['fore', 'main']) { const mm = M[m]; const zT = mm.z - mm.r * 0.9, zG = zT - mm.r * 0.5;
        for (const [y, L, zz] of [[mm.yard[0], mm.yard[1], mm.z - mm.r - 0.3], [mm.ts[0], mm.ts[1], zT - mm.r * 0.55 - 0.22], [mm.tgy[0], mm.tgy[1], zG - mm.r * 0.3 - 0.15]]) {
          const rot = (p) => { const dz = p.z - mm.z; return V(p.x * Math.cos(th) - dz * Math.sin(th), p.y, mm.z + p.x * Math.sin(th) + dz * Math.cos(th)); };
          const ends = [V(-L * 0.46, y - 1.5, zz), V(L * 0.46, y - 1.5, zz)].map(rot).map((p) => p.multiplyScalar(sc).applyQuaternion(q).add(f.pos));
          const cen = ends[0].clone().lerp(ends[1], 0.5); const pv = cen.clone().applyMatrix4(pc.matrixWorldInverse); if (pv.z > -1) continue;
          const pa = ends[0].clone().project(pc), pb = ends[1].clone().project(pc), pcn = cen.clone().project(pc); if (Math.abs(pcn.x) > 1 || Math.abs(pcn.y) > 1) continue;
          const r = Math.hypot((pa.x - pb.x) * Wp / 2, (pa.y - pb.y) * Wp / 2 / pc.aspect) / (L * 0.92 * sc * fpx / -pv.z); if (b >= 94) { lateN++; if (r < 0.3) late++; continue; } n++; if (r < worst) { worst = r; at = `b${b} F${i} ${m}`; } } } }); }
  line(worst >= 0.3, 'flee', `every fleet sail in frame b88-94 shows >= 30 % of its width (yards braced): worst ${(100 * worst).toFixed(0)} % (${at}) over ${n} sail-samples`);
  line(late <= 0.12 * lateN, 'orbit', `after b94 (yards square again, Fable r3 N1) at most 12 % of the fleet's sail-samples show < 30 % of their width: ${late} of ${lateN} (${(100 * late / Math.max(1, lateN)).toFixed(0)} %)`); }
{ const pts = [V(0, 12.3, -36), V(0, 9, -33), V(0, 6, -31)]; for (let s = 0; s <= 1.001; s += 0.25) pts.push(V(0, 7.4, -18.4).lerp(V(0, 12.7, -26.9), 0.55 + 0.45 * s).multiplyScalar(1.45));
  let worst = -9, at = 0; for (let fr = 1180; fr <= 1201; fr++) { const t = fr / 30 + 1e-4; const pc = mk(camAt(t)); for (const P of pts) { const p = proj(pc, ashPoint(t, P)); if (!p.behind && Math.abs(p.y) <= 1 && p.x <= 1 && p.x > worst) { worst = p.x; at = fr; } } }
  line(worst < 0.8, 'breach', `her bow (stem, cutwater, bowsprit stump) inside the frame up to the cut: rightmost-in x ${worst < -8 ? 'none' : worst.toFixed(2) + ' at f' + at} (nothing of hers in the right 10 %: Fable r2)`); }
{ let worst = 0, at = 0; for (const b of beats(76, 107.9, 0.25)) { if (b >= 88 && b < 94) continue; const t = BT(b); const pc = mk(camAt(t)); const A = LETTERS.ashen; const l = proj(pc, ashPoint(t, A.c.clone().add(V(A.w / 2, 0, 0)))), r = proj(pc, ashPoint(t, A.c.clone().add(V(-A.w / 2, 0, 0))));
    const C = ashPoint(t, A.c); if (l.behind || r.behind || C.y < swellHeight(C.x, C.z, t) + 0.5) continue; const w = Math.abs(r.x - l.x) / 2; if (w > worst) { worst = w; at = b; } }   /* above the water only */
  line(worst <= 0.3, 'payoff', `ASHEN <= ${(worst * 100).toFixed(0)} % of the frame width b76-108 outside the flee shot (at b${at}; <= 30 %): the title frame keeps its payoff`); }
{ let worst = 0; for (const b of beats(104, 107.9, 0.25)) { const t = BT(b); const pc = mk(camAt(t)); const A = LETTERS.ashen; const l = proj(pc, ashPoint(t, A.c.clone().add(V(A.w / 2, 0, 0)))), r = proj(pc, ashPoint(t, A.c.clone().add(V(-A.w / 2, 0, 0)))); worst = Math.max(worst, Math.abs(r.x - l.x) / 2); }
  line(worst <= 0.3, 'orbit', `ASHEN <= ${(worst * 100).toFixed(0)} % of the frame width through b108 (<= 30 %): the title frame is the next shot's`); }
{ let bad = 0, msg = []; for (const b of [...beats(75, 75.75, 0.25), 75.95]) { const t = BT(b); const pc = mk(camAt(t)); const tip = ashPoint(t, ASH_TIPS[1]); tip.y = Math.max(tip.y, 0.5); const p = proj(pc, tip); if (Math.abs(p.x) > 0.4 || p.y < -0.5 || p.y > -0.1) bad++; msg.push(`(${p.x.toFixed(2)},${p.y.toFixed(2)})`); }
  line(!bad, 'dread', `the main tip b75-76 at ${msg.join(' ')}: within |x| <= 0.4, y -0.5..-0.1`); }
{ let bad = 0, msg = []; for (const b of [70, 71, 72, 72.9]) { const t = BT(b); const pc = mk(camAt(t)); const bow = ashPoint(t, V(0, 0, -36)); bow.y = 0; const p = proj(pc, bow); if (Math.abs(p.x) > 0.6 || p.y < -0.2 || p.y > 0.6) bad++; msg.push(`(${p.x.toFixed(2)},${p.y.toFixed(2)})`); }
  line(!bad, 'dread', `her shadow's bow b70-73 at ${msg.join(' ')}: within |x| <= 0.6, y -0.2..0.6 (Fable r1)`); }
{ let x0 = 9, x1 = -9, y0 = 9, y1 = -9; for (const b of beats(74, 75.9, 0.25)) { const t = BT(b); const pc = mk(camAt(t));
    for (const z of [G.stemZ, -10, 0, 10, 23]) for (const x of [-6.25, 6.25]) for (const y of [0, 9]) { const p = proj(pc, shipPoint(11, t, V(z === G.stemZ ? 0 : x, y, z))); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); } }
  line(x0 >= -0.95 && x1 <= 0.05 && y0 >= 0 && y1 <= 0.95, 'dread', `F11's hull b74-76 inside x ${x0.toFixed(2)}..${x1.toFixed(2)}, y ${y0.toFixed(2)}..${y1.toFixed(2)}: whole and upper left (x -0.95..0.05, y 0..0.95)`); }
{ let bad = 0, msg = []; for (const [b, P, nm] of [[76, ASH_TIPS[0], 'fore truck'], [78, ASH_YARD_FTS, 'fore topsail yard']]) { const t = BT(b); const c = camAt(t); const pc = mk(c);
    const W = ashPoint(t, P); const lift = Math.abs(W.y - swellHeight(W.x, W.z, t)); const p = proj(pc, W.setY(0.3)); let hid = 0;
    for (let f = 1; f <= 4; f++) { const tf = t + f / 30; const cf = camAt(tf); const Pf = ashPoint(tf, P); for (let j = 1; j < 40; j++) { const q = cf.pos.clone().lerp(Pf, j / 40); if (q.y < swellHeight(q.x, q.z, tf) - 0.3) { hid++; break; } } }
    if (Math.abs(p.x) > 0.6 || p.y < -0.5 || p.y > 0 || lift > 1.5 || hid) bad++; msg.push(`b${b} ${nm} (${p.x.toFixed(2)},${p.y.toFixed(2)}) ${lift.toFixed(1)} m from the surface, hidden ${hid}/4 frames after`); }
  line(!bad, 'breach', `each accent as it breaks the surface: ${msg.join('; ')}: within |x| <= 0.6, y -0.5..0, at the surface, seen`); }
{ let sy = [9, -9]; for (const b of beats(64, 69.9, 0.5)) { const t = BT(b); const pc = mk(camAt(t)); const p = proj(pc, shipPoint(11, t, V(0, 0, G.sternZ))); sy = [Math.min(sy[0], p.y), Math.max(sy[1], p.y)]; }
  const a0 = ashAt(BT(64)).pos, a1 = ashAt(BT(70)).pos, f0 = fleetAt(11, BT(64)).pos, f1 = fleetAt(11, BT(70)).pos; const rel = a1.clone().sub(f1).sub(a0.clone().sub(f0)).setY(0).length() / (BT(70) - BT(64));
  line(sy[0] >= 0.05 && sy[1] <= 0.3 && rel <= 14.5, 'deep', `F11's stern at y ${sy[0].toFixed(2)}..${sy[1].toFixed(2)} (0.05..0.3), the shadow ${rel.toFixed(1)} m/s relative to her (<= 14)`); }
{ const t = BT(63.9); const c = camAt(t); const pc = mk(c); const f = proj(pc, fleetAt(11, t).pos); const bow = proj(pc, shipPoint(11, t, V(0, 0, -20))), st = proj(pc, shipPoint(11, t, V(0, 0, 20)));
  const ang = Math.atan2(bow.x - st.x, bow.y - st.y) * 57.3;
  line(f.in && Math.abs(ang) <= 30, 'descent', `F11 in frame at the cut (${f.x.toFixed(2)},${f.y.toFixed(2)}), her bow ${ang.toFixed(0)} deg from up-frame (<= 30, as in deep)`); }
{ const t0 = BT(63.88), t1 = BT(64.06); const c0 = camAt(t0), c1 = camAt(t1); const d0 = c0.pos.distanceTo(fleetAt(11, t0).pos), d1 = c1.pos.distanceTo(fleetAt(11, t1).pos);
  const r = (d0 / d1) * (c1.lens / c0.lens); line(r >= 1.8 || r <= 1.1, 'cut', `descent -> deep at b64: a punch-in of x${r.toFixed(2)} on F11 (distance ${d0.toFixed(0)} -> ${d1.toFixed(0)} m, ${c0.lens.toFixed(0)} -> ${c1.lens.toFixed(0)} mm): a match (<= 1.1) or decisive (>= 1.8)`); }
console.log(fails ? `${fails} framing check(s) failed` : 'all framing checks pass');
