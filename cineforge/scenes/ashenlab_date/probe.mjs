// probe: the date shot's camera and the hole, numbers for the steel date's layout (node, no browser)
import * as THREE from 'three';
import { BT, START, DUR } from '../ashen/beats.js';
import { BH } from '../ashen/layout.js';
import { DISK_N } from '../ashen/choreo.js';
import { addShots, SHAT_END, DATE_C, DATE_IN, DATE_DROP } from '../ashen/cams.js';
const f = (v) => v.toArray().map((x) => x.toFixed(2)).join(', ');
console.log('BH', f(BH.pos), 'rs', BH.rs, 'diskN', f(DISK_N));
console.log('SHAT_END', f(SHAT_END), 'DATE_C', f(DATE_C), 'DATE_IN', f(DATE_IN), 'drop', DATE_DROP);
const shots = []; addShots({}, (name, look, o) => shots.push({ name, start: START[name], dur: DUR[name], cam: o.cam }), {});
const clamp = (x) => Math.min(1, Math.max(0, x));
const camAt = (t) => { const s = shots.find((x) => t >= x.start && t < x.start + x.dur) || shots[shots.length - 1]; return s.cam(clamp((t - s.start) / s.dur), t - s.start, { t, lt: t - s.start, u: clamp((t - s.start) / s.dur), shot: s }); };
const cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 1e5); cam.filmGauge = 36;
const put = (c) => { cam.position.copy(c.pos); cam.up.set(0, 1, 0); cam.lookAt(c.look); if (c.roll) cam.rotateZ(c.roll); cam.setFocalLength(c.lens); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); };
const scr = (p) => { const q = p.clone().project(cam); return `(${((q.x + 1) / 2).toFixed(3)}, ${((1 - q.y) / 2).toFixed(3)}${q.z > 1 ? ' behind' : ''})`; };
for (const b of [98, 103.5, 103.9, 104, 106, 108, 110, 111.9]) { const c = camAt(BT(b)); put(c); console.log('b' + b, 'pos', f(c.pos), 'lens', c.lens.toFixed(2), 'hole', scr(BH.pos), 'hfov', (2 * Math.atan(18 / c.lens) * 180 / Math.PI).toFixed(1)); }
put(camAt(BT(104)));
const N = DISK_N.clone().normalize(); const rel = cam.position.clone().sub(BH.pos); const e1 = rel.clone().addScaledVector(N, -rel.dot(N)).normalize(); const e2 = N.clone().cross(e1);
console.log('cam height above disk', rel.dot(N).toFixed(1), 'dist', rel.length().toFixed(1));
for (const rr of [3, 5, 7, 9.5]) { const s = []; for (let a = 0; a < 360; a += 30) { const p = BH.pos.clone().addScaledVector(e1, rr * BH.rs * Math.cos(a * Math.PI / 180)).addScaledVector(e2, rr * BH.rs * Math.sin(a * Math.PI / 180)); s.push(a + ':' + scr(p) + ' d' + p.distanceTo(cam.position).toFixed(0)); } console.log('r' + rr, s.join(' ')); }
