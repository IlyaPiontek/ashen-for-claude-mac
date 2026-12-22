// CineForge v23: framing by numbers (FAILURE_MODES 252). An animatic sheet is a poor ruler: "the logo is whole and fills half
// the frame on b94-96" was judged by eye and was wrong twice. This projects the corners of named boxes through the film's own
// camera at every sample time and prints, per object: the share of the frame width it covers (clipped to the frame), whether it
// is whole in frame, its screen centre (NDC, -1..1) and its distance. Runs in node (no browser, no GPU): pure scene modules only.
//   node tools/framing.mjs scenes/<film> [--from beat] [--to beat] [--step beats] [--only name,name]
// The scene provides: beats.js  BT(beat) -> seconds, DUR, START;  cams.js  addShots(film, shot, looks) (the call film.js makes);
//                     choreo.js framingTargets(t) -> [{ name, pos: Vector3, quat: Quaternion, scale: Vector3, half: [x, y, z] }]
// (a box in the object's own frame; visible: false skips it). Lens: 36 mm film gauge, 16:9 (CineForge's camera).
import * as THREE from 'three';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const args = process.argv.slice(2); const sceneDir = path.resolve(args[0] || '');
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
const mod = (f) => import(pathToFileURL(path.join(sceneDir, f)).href);
const B = await mod('beats.js'); const C = await mod('cams.js'); const Ch = await mod('choreo.js');
if (!Ch.framingTargets) { console.log('choreo.js must export framingTargets(t)'); process.exit(2); }
const shots = []; const shot = (name, look, o) => { const s = Object.assign({ name, dur: B.DUR[name], start: B.START[name] }, o); shots.push(s); return s; };
C.addShots({ shots: [] }, shot, new Proxy({}, { get: () => ({}) }));
const at = (t) => shots.find((s) => t >= s.start && t < s.start + s.dur) || shots[shots.length - 1];
const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 1e6); cam.filmGauge = 36;
const b0 = +opt('from', 0), b1 = +opt('to', 1e9), db = +opt('step', 1); const only = opt('only', '') ? opt('only').split(',') : null;
const last = (B.FILM_END ?? shots[shots.length - 1].start + shots[shots.length - 1].dur);
for (let b = b0; B.BT(b) <= Math.min(last, B.BT(b1)) + 1e-9; b += db) {
  const t = B.BT(b); const s = at(t); const lt = t - s.start; const u = Math.min(1, Math.max(0, lt / s.dur)); const c = s.cam(u, lt, { t, lt, u, shot: s });
  cam.position.copy(c.pos); cam.up.set(0, 1, 0); cam.lookAt(c.look); if (c.roll) cam.rotateZ(c.roll); cam.setFocalLength(c.lens); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  const row = [];
  for (const o of Ch.framingTargets(t)) {
    if (only && !only.includes(o.name)) continue; if (o.visible === false) { row.push(`${o.name} -`); continue; }
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9, behind = 0;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const w = new THREE.Vector3(sx * o.half[0], sy * o.half[1], sz * o.half[2]).multiply(o.scale || new THREE.Vector3(1, 1, 1)).applyQuaternion(o.quat || new THREE.Quaternion()).add(o.pos);
      if (w.clone().applyMatrix4(cam.matrixWorldInverse).z > -0.05) { behind++; continue; }
      const p = w.project(cam); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const cl = (v) => Math.max(-1, Math.min(1, v)); const share = behind === 8 || x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1 ? 0 : (cl(x1) - cl(x0)) / 2;
    const whole = behind === 0 && x0 >= -1 && x1 <= 1 && y0 >= -1 && y1 <= 1;
    row.push(`${o.name} ${(share * 100).toFixed(0)}%${whole ? ' whole' : behind ? ' (behind ' + behind + ')' : ' cut'} @(${((x0 + x1) / 2).toFixed(2)},${((y0 + y1) / 2).toFixed(2)}) ${o.pos.distanceTo(c.pos).toFixed(0)}m`);
  }
  console.log(`b${b.toFixed(2).padStart(6)} ${t.toFixed(2).padStart(6)}s ${s.name.padEnd(8)} ${c.lens.toFixed(0)}mm  ${row.join('  |  ')}`);
}
