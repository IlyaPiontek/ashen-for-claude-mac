// v7 cockpit: a late-90s off-roader dashboard built like the real thing: a moulded dash top, a fascia with rectangular
// face vents, a rocker-switch row (hazard + diff locks), a single-DIN radio, rotary climate knobs, a glovebox with a
// shut line, a passenger grab handle, a four-spoke wheel with an airbag pad, a two-piece column shroud with stalks,
// tan leather knee panels, pleated seats, full door cards and a console with gear and transfer levers.
// Vehicle coordinates: +z forward, dash face ~ z = 0.64 (facing -z, towards the cabin), driver at x = +0.40.
import * as THREE from 'three';
import { mat } from '../../engine/materials.js';
import { mesh, rbox, box, cyl, lathe, extrude, torus, tube, curve, instanced, V3, roundRectShape, loft, superSection, sweepX, mergeGeometries } from '../../engine/geometry.js';
import { canvasTex } from '../../engine/textures.js';
import { TAU, deg } from '../../engine/math.js';

const F = (px, wt = 600) => `${wt} ${px}px "DejaVu Sans", Arial`;

// ---------------------------------------------------------------- small helpers
// a rounded-rectangle frame (outer w,h minus inner) extruded along +z, centred at the origin
function frame(w, h, r, wi, hi, ri, depth, bevel = 0.0015) {
  const s = roundRectShape(w, h, r); s.holes.push(new THREE.Path(roundRectShape(wi, hi, ri).getPoints(48).reverse()));
  return extrude(s, depth, { bevel, bevelSeg: 2, curveSeg: 32 });
}
// thin dark groove following a rounded rectangle (shut lines, part seams)
function grooveRect(w, h, r, mat0, rad = 0.0011) {
  const pts = roundRectShape(w, h, r).getPoints(80).map((p) => [p.x, p.y, 0]); pts.push(pts[0]);
  return mesh(tube(pts, rad, { tubular: 240, radial: 6, caps: false }), mat0, { cast: false });
}
// icon atlas cell: draws a white pictogram for switches and knobs
function pictogram(g, k, cx, cy, s, col = '#e8e8e8') {
  g.save(); g.translate(cx, cy); g.scale(s / 100, s / 100); g.strokeStyle = g.fillStyle = col; g.lineWidth = 7; g.lineCap = g.lineJoin = 'round';
  const axle = (lockF, lockC, lockR) => { // front/centre/rear diff lock: chassis ladder with the locked axle marked
    g.beginPath(); g.moveTo(-34, -30); g.lineTo(34, -30); g.moveTo(-34, 30); g.lineTo(34, 30); g.moveTo(0, -30); g.lineTo(0, 30); g.stroke();
    for (const y of [-30, 30]) for (const x of [-34, 34]) g.fillRect(x - 6, y - 12, 12, 24);
    if (lockF || lockR) { g.beginPath(); g.arc(0, lockF ? -30 : 30, 12, 0, TAU); g.fill(); }
    if (lockC) { g.beginPath(); g.arc(0, 0, 12, 0, TAU); g.fill(); } };
  if (k === 'hazard') { g.lineWidth = 9; g.beginPath(); g.moveTo(0, -38); g.lineTo(38, 30); g.lineTo(-38, 30); g.closePath(); g.stroke(); g.beginPath(); g.moveTo(0, -14); g.lineTo(16, 16); g.lineTo(-16, 16); g.closePath(); g.stroke(); }
  if (k === 'diffF') axle(1, 0, 0); if (k === 'diffC') axle(0, 1, 0); if (k === 'diffR') axle(0, 0, 1);
  if (k === 'fog') { g.beginPath(); g.arc(-8, 0, 26, -Math.PI / 2, Math.PI / 2); g.closePath(); g.stroke(); for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(24, i * 16); g.lineTo(46, i * 16); g.stroke(); } g.beginPath(); g.moveTo(32, -26); g.lineTo(32, 26); g.stroke(); }
  if (k === 'rearwin') { g.strokeRect(-38, -24, 76, 48); for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(-26, i * 12); g.lineTo(26, i * 12); g.stroke(); } for (const x of [-14, 0, 14]) { g.beginPath(); g.moveTo(x, 30); g.quadraticCurveTo(x + 8, 40, x, 50); g.stroke(); } }
  if (k === 'fan') { for (let i = 0; i < 3; i++) { g.save(); g.rotate(i * TAU / 3); g.beginPath(); g.ellipse(0, -20, 10, 20, 0.5, 0, TAU); g.fill(); g.restore(); } g.beginPath(); g.arc(0, 0, 7, 0, TAU); g.fill(); }
  if (k === 'recirc') { g.beginPath(); g.moveTo(-36, 20); g.lineTo(36, 20); g.stroke(); g.beginPath(); g.arc(0, 4, 24, Math.PI, TAU * 0.98); g.stroke(); g.beginPath(); g.moveTo(24, 4); g.lineTo(34, -8); g.lineTo(14, -8); g.closePath(); g.fill(); }
  if (k === 'ac') { g.font = F(44, 800); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('A/C', 0, 2); }
  if (k === 'face') { g.beginPath(); g.arc(-10, -26, 10, 0, TAU); g.fill(); g.beginPath(); g.moveTo(-10, -12); g.lineTo(-12, 20); g.lineTo(-24, 40); g.stroke(); g.beginPath(); g.moveTo(10, -18); g.lineTo(40, -18); g.moveTo(28, -26); g.lineTo(40, -18); g.lineTo(28, -10); g.stroke(); }
  if (k === 'feet') { g.beginPath(); g.arc(-10, -26, 10, 0, TAU); g.fill(); g.beginPath(); g.moveTo(-10, -12); g.lineTo(-12, 20); g.lineTo(-24, 40); g.stroke(); g.beginPath(); g.moveTo(10, 36); g.lineTo(40, 36); g.moveTo(28, 28); g.lineTo(40, 36); g.lineTo(28, 44); g.stroke(); }
  if (k === 'defrost') { g.beginPath(); g.moveTo(-36, 20); g.quadraticCurveTo(0, -36, 36, 20); g.stroke(); for (const x of [-14, 0, 14]) { g.beginPath(); g.moveTo(x, 18); g.quadraticCurveTo(x + 8, 6, x, -6); g.stroke(); } }
  g.restore();
}

// ---------------------------------------------------------------- face vent (rectangular, five vanes, centre tab, thumbwheel)
function faceVent(w, h, M, { wheelSide = 1 } = {}) {
  const v = new THREE.Group();
  v.add(mesh(frame(w + 0.014, h + 0.014, 0.009, w, h, 0.006, 0.014), M.trim, { pos: [0, 0, -0.014] }));           // bezel, 14 mm proud of the fascia
  v.add(mesh(new THREE.PlaneGeometry(w, h), M.cavity, { pos: [0, 0, -0.0015], rot: [0, Math.PI, 0], cast: false }));  // dark duct mouth
  for (const s of [1, -1]) { v.add(mesh(box(w, 0.0015, 0.012), M.cavity, { pos: [0, s * (h / 2 - 0.001), -0.007] })); v.add(mesh(box(0.0015, h, 0.012), M.cavity, { pos: [s * (w / 2 - 0.001), 0, -0.007] })); }
  const vanes = new THREE.Group(); v.add(vanes); v.userData.vanes = vanes;
  for (let i = 0; i < 5; i++) { const y = (i - 2) * (h / 5.4); vanes.add(mesh(rbox(w - 0.004, 0.0026, 0.012, 0.0011), M.switchPl, { pos: [0, y, -0.006], rot: [deg(-12), 0, 0] })); }
  vanes.add(mesh(rbox(0.012, 0.016, 0.008, 0.003), M.switchPl, { pos: [0.012, 0, -0.012] })); // control tab
  vanes.add(mesh(rbox(0.007, 0.004, 0.0012, 0.001), M.chromeSoft, { pos: [0.012, 0.0035, -0.0162] }));
  const wx = wheelSide * (w / 2 + 0.0135); v.add(mesh(cyl(0.0105, 0.0105, 0.006, 28).rotateZ(Math.PI / 2), M.switchPl, { pos: [wx, 0, -0.008] }));
  const rib = []; for (let i = 0; i < 16; i++) { const a = i * TAU / 16; rib.push({ pos: [wx, Math.cos(a) * 0.0106, -0.008 + Math.sin(a) * 0.0106], rot: [a, 0, 0] }); }
  v.add(instanced(box(0.0062, 0.0014, 0.0016), M.switchPl, rib, { cast: false }));
  return v;
}

// ---------------------------------------------------------------- dashboard + centre stack + glovebox + grab handle
export function buildDash(dash, M, { cluster = [0.40, 1.1], dy = 0 } = {}) {
  const ramp = (z) => { const k = Math.min(1, Math.max(0, (z - 0.70) / 0.25)); return k * k * (3 - 2 * k); }; // v13: 0 at the nose, 1 at the windscreen base
  // dash top + upper fascia, swept across the cabin: one moulded part, grained, with a crown and a soft nose
  const top0 = [[0.962, 0.652], [0.99, 0.644], [1.06, 0.634], [1.12, 0.631], [1.152, 0.636], [1.176, 0.652], [1.196, 0.684], [1.212, 0.74], [1.222, 0.82], [1.229, 0.9], [1.232, 0.975], [1.2, 0.99], [1.0, 0.99], [0.962, 0.9]];
  const top = top0.map(([y, z]) => [y - dy * ramp(z), z]); // v13: the dash group is lifted by dy; its far edge stays down on the windscreen base
  const crown = (x) => [0.006 * (1 - (x / 0.9) ** 2), 0]; // the top bows up 6 mm at the centre line
  // the fascia stops either side of the instrument cluster (it would cover the recessed dials); over the cluster only the top runs on
  const metric = (g) => { const P = g.attributes.position, U = g.attributes.uv; for (let k = 0; k < P.count; k++) U.setXY(k, P.getX(k) * 2, (P.getY(k) + P.getZ(k)) * 2); return g; };
  dash.add(mesh(metric(sweepX(top.slice().reverse(), -0.892, 0.178, { nx: 60, closed: true, caps: true, offset: crown })), M.grain));
  dash.add(mesh(metric(sweepX(top.slice().reverse(), 0.622, 0.892, { nx: 20, closed: true, caps: true, offset: crown })), M.grain));
  dash.add(mesh(metric(sweepX(top.slice(5).reverse(), 0.17, 0.63, { nx: 30, closed: true, caps: true, offset: crown })), M.grain));
  // part line between dash top and fascia, and the fascia face seam above the vents
  dash.add(mesh(tube([[-0.89, 1.158, 0.639], [0, 1.164, 0.638], [0.89, 1.158, 0.639]], 0.0011, { tubular: 120, radial: 6, caps: false }), M.groove, { cast: false }));
  // defrost grille along the windscreen base + speaker grilles in the corners
  const slots = canvasTex(1024, 64, (g, W, H) => { g.fillStyle = '#2a2a2a'; g.fillRect(0, 0, W, H); g.fillStyle = '#020202'; for (let x = 10; x < W - 10; x += 16) g.fillRect(x, 10, 9, H - 20); });
  const grilleMat = new THREE.MeshStandardMaterial({ map: slots, color: 0x777777, roughness: 0.8 });
  dash.add(mesh(rbox(1.24, 0.004, 0.05, 0.002), grilleMat, { pos: [0, 1.236 - dy * ramp(0.93), 0.93] }));
  const holes = canvasTex(256, 256, (g, W) => { g.fillStyle = '#262626'; g.fillRect(0, 0, W, W); g.fillStyle = '#030303'; for (let y = 8; y < W; y += 14) for (let x = 8 + ((y / 14) % 2) * 7; x < W; x += 14) { g.beginPath(); g.arc(x, y, 4.2, 0, TAU); g.fill(); } });
  const spk = new THREE.MeshStandardMaterial({ map: holes, roughness: 0.75, color: 0x8a8a8a });
  for (const s of [1, -1]) dash.add(mesh(new THREE.CircleGeometry(0.05, 48).rotateX(-Math.PI / 2 + 0.06), spk, { pos: [s * 0.78, 1.234 - dy * ramp(0.86), 0.86], cast: false }));

  // lower dash: tan leather knee panels either side of the stack, stitched along the top edge
  const knee = [[0.80, 0.705], [0.83, 0.672], [0.88, 0.66], [0.94, 0.656], [0.962, 0.652], [0.962, 0.8], [0.8, 0.8]];
  for (const [x0, x1] of [[0.175, 0.892], [-0.892, -0.175]]) {
    dash.add(mesh(sweepX(knee.slice().reverse(), x0, x1, { nx: 40, closed: true, caps: true }), M.tan));
    for (const yy of [0.951, 0.944]) dash.add(mesh(tube([[x0 + 0.01, yy, 0.6512], [x1 - 0.01, yy, 0.6512]], 0.0011, { tubular: 80, radial: 5, caps: false }), M.stitch || M.thread, { cast: false }));
    dash.add(mesh(tube([[x0 + 0.01, 0.962, 0.6515], [x1 - 0.01, 0.962, 0.6515]], 0.0016, { tubular: 40, radial: 6, caps: false }), M.groove, { cast: false })); // seam to the fascia
  }
  // satin trim rail across the fascia between the vents and the knee panels (one thin, dull strip, no chrome)
  dash.add(mesh(rbox(1.70, 0.008, 0.012, 0.003), M.trim, { pos: [0, 0.967, 0.646] }));

  // ---- centre stack: moulded surround, two face vents, rocker row, single-DIN radio, climate knobs, tray
  const st = new THREE.Group(); st.position.set(0, 0, 0.0); dash.add(st);
  st.add(mesh(rbox(0.25, 0.30, 0.12, 0.018, 4), M.grain, { pos: [0, 0.91, 0.694] }));
  st.add(grooveRect(0.25, 0.30, 0.018, M.groove).translateY(0.91).translateZ(0.6337));
  for (const s of [1, -1]) { const v = faceVent(0.096, 0.058, M, { wheelSide: s }); v.position.set(s * 0.062, 1.105, 0.6316); dash.add(v); }
  // rocker switches: fog, front diff, centre diff, HAZARD, rear diff, heated rear window
  const keys = ['fog', 'diffF', 'diffC', 'hazard', 'diffR', 'rearwin'];
  const rockTex = canvasTex(768, 128, (g, W, H) => { g.fillStyle = '#0d0d0e'; g.fillRect(0, 0, W, H);
    keys.forEach((k, i) => { const cx = 64 + i * 128; if (k === 'hazard') { g.fillStyle = '#b3140f'; g.fillRect(cx - 52, 6, 104, 116); } pictogram(g, k, cx, 58, 62, k === 'hazard' ? '#ffffff' : '#d9d9d9'); if (k !== 'hazard') { g.fillStyle = '#3a2a10'; g.fillRect(cx - 14, 104, 28, 8); } }); });
  const rockMat = new THREE.MeshStandardMaterial({ map: rockTex, roughness: 0.5, metalness: 0 });
  const rockers = []; keys.forEach((k, i) => {
    const x = -(i - 2.5) * 0.028; const r = new THREE.Group(); r.position.set(x, 1.032, 0.634); dash.add(r);
    const geo = rbox(0.022, 0.036, 0.012, 0.004, 3); const uv = geo.attributes.uv; const P = geo.attributes.position; // map the atlas cell onto the cap's front face
    for (let j = 0; j < uv.count; j++) uv.setXY(j, (i + 0.5 - P.getX(j) / 0.022 * 0.86) / 6, 0.5 + P.getY(j) / 0.036 * 0.92);
    const cap = mesh(geo, rockMat, { pos: [0, 0, -0.004], rot: [deg(k === 'hazard' ? 0 : -5), 0, 0] }); r.add(cap); rockers.push(cap);
    r.add(mesh(frame(0.027, 0.041, 0.003, 0.0225, 0.0365, 0.003, 0.004), M.switchPl, { pos: [0, 0, -0.003] }));
  });
  // single-DIN radio head unit (180 x 50 mm): faceplate, amber LCD, 6 presets, two knobs, cassette door
  const radio = new THREE.Group(); radio.position.set(0, 0.975, 0.629); dash.add(radio);
  radio.add(mesh(rbox(0.18, 0.05, 0.01, 0.004, 3), M.switchPl, { pos: [0, 0, 0.002] }));
  const lcd = canvasTex(512, 96, (g, W, H) => { g.fillStyle = '#120a03'; g.fillRect(0, 0, W, H); g.fillStyle = '#ffa63a'; g.font = '500 54px "DejaVu Sans Mono", monospace'; g.textBaseline = 'middle'; g.fillText('FM1  98.6', 18, H / 2 + 2); g.font = '500 26px "DejaVu Sans Mono", monospace'; g.fillText('ST', W - 70, 30); g.fillText('TP', W - 70, 66); });
  const lcdMat = new THREE.MeshStandardMaterial({ color: 0x050302, emissive: 0xffffff, emissiveMap: lcd, emissiveIntensity: 0, roughness: 0.25 });
  radio.add(mesh(new THREE.PlaneGeometry(0.07, 0.014), lcdMat, { pos: [0.0, 0.011, -0.0042], rot: [0, Math.PI, 0], cast: false }));
  radio.add(mesh(rbox(0.074, 0.017, 0.002, 0.0008), M.cavity, { pos: [0, 0.011, -0.003] }));
  radio.add(mesh(rbox(0.09, 0.006, 0.002, 0.002), M.cavity, { pos: [0.0, -0.011, -0.0025] })); // cassette slot door
  for (let i = 0; i < 6; i++) radio.add(mesh(rbox(0.012, 0.007, 0.004, 0.0018), M.btn, { pos: [-0.0375 + i * 0.015, -0.0205, -0.004] }));
  for (const s of [1, -1]) { radio.add(mesh(cyl(0.0085, 0.0095, 0.012, 32).rotateX(Math.PI / 2), M.knob, { pos: [s * 0.072, 0.002, -0.008] })); radio.add(mesh(torus(0.0088, 0.0006, 6, 32), M.chromeSoft, { pos: [s * 0.072, 0.002, -0.0138] })); }
  // climate panel: three 38 mm rotary knobs with printed scales, A/C and recirculation buttons
  const hvTex = canvasTex(1024, 256, (g, W, H) => { g.fillStyle = '#0c0c0d'; g.fillRect(0, 0, W, H);
    const ring = (cx, kind) => { for (let i = 0; i <= 10; i++) { const a = deg(225 - i * 27); const r0 = 92, r1 = i % 5 ? 100 : 108;
        let col = '#d0d0d0'; if (kind === 'temp') col = `rgb(${Math.round(60 + 19 * i)},${Math.round(110 - 4 * i)},${Math.round(230 - 19 * i)})`;
        g.strokeStyle = col; g.lineWidth = i % 5 ? 4 : 7; g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, 128 - Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, 128 - Math.sin(a) * r1); g.stroke(); }
      if (kind === 'fan') { pictogram(g, 'fan', cx - 74, 214, 30); g.fillStyle = '#d0d0d0'; g.font = F(26, 700); g.textAlign = 'center'; ['0', '1', '2', '3', '4'].forEach((s, i) => { const a = deg(225 - i * 67.5); g.fillText(s, cx + Math.cos(a) * 124, 136 - Math.sin(a) * 124); }); }
      if (kind === 'mode') { [['face', 225], ['feet', 135], ['defrost', -45]].forEach(([k, d]) => { const a = deg(d); pictogram(g, k, cx + Math.cos(a) * 118, 128 - Math.sin(a) * 118, 28); }); } };
    ring(176, 'fan'); ring(512, 'temp'); ring(848, 'mode'); pictogram(g, 'ac', 344, 214, 34); pictogram(g, 'recirc', 680, 214, 34); });
  const hvMat = new THREE.MeshStandardMaterial({ map: hvTex, roughness: 0.62, emissive: 0xffffff, emissiveMap: hvTex, emissiveIntensity: 0 });
  dash.add(mesh(new THREE.PlaneGeometry(0.245, 0.075), hvMat, { pos: [0, 0.9, 0.6332], rot: [0, Math.PI, 0], cast: false }));
  const knobs = [];
  for (const [i, x] of [[0, 0.08], [1, 0], [2, -0.08]]) {
    const kn = new THREE.Group(); kn.position.set(x, 0.9, 0.6165); dash.add(kn); knobs.push(kn);
    kn.add(mesh(lathe([[0.001, -0.017], [0.0175, -0.017], [0.019, -0.012], [0.019, -0.002], [0.0172, 0.0], [0.001, 0.0004]], 48).rotateX(-Math.PI / 2), M.knob));
    const kr = []; for (let j = 0; j < 30; j++) { const a = j * TAU / 30; kr.push({ pos: [Math.cos(a) * 0.0191, Math.sin(a) * 0.0191, 0.008], rot: [0, 0, a] }); }
    kn.add(instanced(box(0.0016, 0.0012, 0.012), M.knob, kr, { cast: false }));
    kn.add(mesh(box(0.0024, 0.011, 0.0008), M.mark, { pos: [0, 0.008, -0.0008], cast: false }));
    kn.rotation.z = [deg(40), deg(-15), deg(-70)][i];
  }
  for (const x of [0.04, -0.04]) dash.add(mesh(rbox(0.02, 0.011, 0.005, 0.002), M.btn, { pos: [x, 0.8748, 0.631] }));
  // coin tray / ashtray lid under the climate panel
  dash.add(mesh(rbox(0.16, 0.04, 0.006, 0.006), M.grain, { pos: [0, 0.81, 0.6325] })); dash.add(grooveRect(0.16, 0.04, 0.006, M.groove).translateY(0.81).translateZ(0.6293));

  // ---- outer face vents at both dash ends
  for (const s of [1, -1]) { const v = faceVent(0.1, 0.066, M, { wheelSide: -s }); v.position.set(s * 0.79, 1.095, 0.6318); dash.add(v); }
  // ---- headlamp switch left of the cluster (driver), a rotary with detent marks
  { const ls = new THREE.Group(); ls.position.set(0.72, 1.0, 0.641); dash.add(ls);
    ls.add(mesh(cyl(0.02, 0.02, 0.006, 40).rotateX(Math.PI / 2), M.trim)); ls.add(mesh(cyl(0.013, 0.015, 0.018, 32).rotateX(Math.PI / 2), M.knob, { pos: [0, 0, -0.01] }));
    ls.add(mesh(box(0.004, 0.02, 0.006), M.knob, { pos: [0, 0, -0.018] })); }

  // ---- glovebox door (passenger) with a 3 mm shut line and a latch, and the grab handle above it
  const gb = new THREE.Group(); gb.position.set(-0.52, 0.905, 0.6562); gb.rotation.x = -0.067; dash.add(gb);
  gb.add(mesh(rbox(0.452, 0.084, 0.004, 0.012, 3), M.tan, { pos: [0, 0, -0.0012] })); gb.add(grooveRect(0.458, 0.09, 0.014, M.groove, 0.0013)); // lid + 3 mm shut line around it
  gb.add(mesh(rbox(0.075, 0.016, 0.01, 0.005), M.switchPl, { pos: [0, 0.03, -0.004] })); gb.add(mesh(rbox(0.06, 0.006, 0.004, 0.002), M.cavity, { pos: [0, 0.03, -0.0095] }));
  { const hp = []; for (let i = 0; i <= 24; i++) { const u = i / 24; hp.push([-0.66 + 0.4 * u, 1.065 - 0.012 * Math.sin(u * Math.PI) * 0, 0.62 - 0.035 * Math.sin(u * Math.PI)]); }
    dash.add(mesh(tube(hp, 0.0135, { tubular: 80, radial: 20 }), M.blackLeather));
    dash.add(mesh(tube(hp.map(([x, y, z]) => [x, y - 0.0128, z + 0.001]), 0.0009, { tubular: 80, radial: 5, caps: false }), M.thread, { cast: false }));
    for (const x of [-0.66, -0.26]) dash.add(mesh(rbox(0.03, 0.04, 0.03, 0.008), M.switchPl, { pos: [x, 1.065, 0.63] })); }

  return { lcdMat, hvMat, rockers, knobs };
}

// ---------------------------------------------------------------- steering wheel (385 mm, oval rim, thumb rests, four spokes, airbag pad)
export function buildWheel(M) {
  const w = new THREE.Group();
  const R = 0.1765, N = 192, K = 20; const secs = [];
  for (let i = 0; i < N; i++) { const a = i / N * TAU; const c = Math.cos(a), s = Math.sin(a);
    const thumb = Math.max(Math.exp(-((a - 0.28) ** 2) / 0.02), Math.exp(-((a - (Math.PI - 0.28)) ** 2) / 0.02)); // bulges just above 3 and 9 o'clock
    const pts = []; for (let j = 0; j < K; j++) { const th = j / K * TAU; const ct = Math.cos(th), st = Math.sin(th);
      const ar = 0.0145 + (ct < 0 ? thumb * 0.006 * -ct : 0), az = 0.0165 + thumb * 0.003; pts.push(V3((R + ar * ct) * c, (R + ar * ct) * s, az * st)); }
    secs.push(pts); }
  // close the ring by lofting through the first section again
  secs.push(secs[0]);
  w.add(mesh(loft(secs, { capStart: false, capEnd: false }), M.wheelLeather));
  // stitched seam on the inner circumference: short angled stitches either side of a groove
  w.add(mesh(torus(R - 0.0146, 0.0007, 6, 256), M.groove, { cast: false }));
  const st = []; for (let i = 0; i < 180; i++) { const a = i / 180 * TAU; for (const sd of [1, -1]) st.push({ pos: [Math.cos(a) * (R - 0.0141), Math.sin(a) * (R - 0.0141), sd * 0.0026], rot: [0, 0, a + Math.PI / 2] }); }
  w.add(instanced(cyl(0.00045, 0.00045, 0.004, 5).rotateZ(Math.PI / 2), M.wheelThread || M.thread, st, { cast: false })); // 4 mm thread dashes along the seam
  // four spokes: two slightly below horizontal, two lower, moulded and blended into the pad
  for (const a of [deg(-14), deg(194), deg(-62), deg(-118)]) {
    const sp = new THREE.Group(); sp.rotation.z = a; w.add(sp);
    const sh = new THREE.Shape(); sh.moveTo(0.05, -0.021); sh.lineTo(R - 0.006, -0.0135); sh.quadraticCurveTo(R + 0.002, 0, R - 0.006, 0.0135); sh.lineTo(0.05, 0.021); sh.quadraticCurveTo(0.04, 0, 0.05, -0.021);
    sp.add(mesh(extrude(sh, 0.006, { bevel: 0.006, bevelSeg: 5, curveSeg: 20 }), M.spoke, { pos: [0, 0, -0.012] }));
  }
  // airbag pad (160 x 130 mm), domed, with its part seam and a small horn pictogram
  const secsP = [[-0.028, 0.072, 0.06], [-0.012, 0.08, 0.066], [0.006, 0.08, 0.066], [0.02, 0.074, 0.06], [0.03, 0.058, 0.046], [0.0335, 0.036, 0.028], [0.0352, 0.016, 0.012], [0.0356, 0.004, 0.003]].map(([z, a, b]) => superSection(z, a, b, 3.6, 72, { yOff: 0.006 })); // domed to a point: no flat cap
  w.add(mesh(loft(secsP), M.padPlastic));
  w.add(grooveRect(0.15, 0.118, 0.03, M.groove, 0.0009).translateY(0.006).translateZ(0.0205));
  const horn = canvasTex(256, 128, (g, W, H) => { g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(0,0,0,0.9)'; g.beginPath(); g.moveTo(60, 50); g.lineTo(110, 50); g.lineTo(180, 20); g.lineTo(180, 108); g.lineTo(110, 78); g.lineTo(60, 78); g.closePath(); g.fill(); });
  void horn; // (the horn pictogram is moulded into the pad: too small to read on a domed cover, so no decal)
  return w;
}

// two-piece column shroud with split line, screw recesses and stalks; sits between dash face and wheel hub
export function buildColumn(M) {
  const c = new THREE.Group();
  const secs = []; const zs = [0.0, 0.05, 0.11, 0.17, 0.21];
  const ws = [0.072, 0.07, 0.066, 0.06, 0.05], hs = [0.068, 0.066, 0.062, 0.056, 0.046];
  zs.forEach((z, i) => secs.push(superSection(-z, ws[i], hs[i], 2.8, 56)));
  c.add(mesh(loft(secs, { capStart: false, capEnd: false }), M.grain));
  { const e = secs[secs.length - 1]; const cap = new THREE.ShapeGeometry(new THREE.Shape(e.map((p) => new THREE.Vector2(p.x, p.y)))); cap.translate(0, 0, e[0].z); c.add(mesh(cap, M.grain)); } // flat end cap behind the hub
  for (const s of [1, -1]) c.add(mesh(tube([[s * 0.0715, 0, 0.0], [s * 0.0695, 0, -0.06], [s * 0.062, 0, -0.15], [s * 0.05, 0, -0.21]], 0.0012, { tubular: 40, radial: 6, caps: false }), M.groove, { cast: false }));
  for (const z of [-0.05, -0.11]) c.add(mesh(cyl(0.0035, 0.0035, 0.006, 16), M.cavity, { pos: [0, -0.064 + z * 0.06, z] }));
  // stalks: indicator (left), wipers (right)
  for (const s of [1, -1]) { const st = new THREE.Group(); st.position.set(s * 0.058, 0.01, -0.12); c.add(st); // 130 mm stalks, 15-degree kink, 22 mm paddle
    st.add(mesh(tube([[0, 0, 0], [s * 0.05, -0.002, 0.0], [s * 0.1, -0.0154, 0.002]], 0.0048, { tubular: 24, radial: 14 }), M.switchPl));
    st.add(mesh(rbox(0.026, 0.011, 0.007, 0.0032), M.switchPl, { pos: [s * 0.111, -0.018, 0.002], rot: [0, 0, s * -0.26] }));
    st.add(mesh(rbox(0.004, 0.0112, 0.0072, 0.001), M.mark, { pos: [s * 0.102, -0.0158, 0.002], rot: [0, 0, s * -0.26] })); }
  return c;
}

// ---------------------------------------------------------------- seat: bolsters, piping, eight pleats, worn outer bolster
export function buildSeat(M, side = 1) {
  const s = new THREE.Group();
  const pleats = (w, h, n, z, m) => { const g = new THREE.Group(); for (let i = 0; i < n; i++) { const y = -h / 2 + (i + 0.5) * h / n; g.add(mesh(rbox(w, h / n * 0.96, 0.03, Math.min(0.014, h / n * 0.45), 4), m, { pos: [0, y, z] }));
      g.add(mesh(tube([[-w / 2 + 0.01, y + h / n * 0.5, z + 0.012], [w / 2 - 0.01, y + h / n * 0.5, z + 0.012]], 0.0008, { tubular: 20, radial: 4, caps: false }), M.thread, { cast: false })); }
    return g; };
  const pipe = (pts, r = 0.0035) => mesh(tube(pts, r, { tubular: 80, radial: 10 }), M.tanDark);
  // cushion: base + side bolsters + pleated insert
  const c0 = s.children.length; // v11e: the cushion parts go into one group that compresses under his weight
  s.add(mesh(rbox(0.52, 0.12, 0.52, 0.05, 5), M.tan, { pos: [0, 0.31, 0.02] }));
  { const ins = pleats(0.3, 0.42, 8, 0, M.tan); ins.rotation.x = -Math.PI / 2; ins.position.set(0, 0.375, 0.02); s.add(ins); }
  for (const b of [1, -1]) { s.add(mesh(rbox(0.1, 0.16, 0.5, 0.045, 5), b === side ? M.tanWorn : M.tan, { pos: [b * 0.215, 0.35, 0.02] }));
    s.add(pipe([[b * 0.165, 0.405, -0.22], [b * 0.165, 0.408, 0.0], [b * 0.165, 0.402, 0.25]])); }
  { const parts = s.children.slice(c0); const cush = new THREE.Group(); cush.position.set(0, 0.25, 0.02); s.add(cush); s.updateMatrixWorld(true); parts.forEach((o) => cush.attach(o)); s.userData.cushion = cush; }
  // back: frame, side bolsters with piping, pleated insert, headrest on chrome posts
  const back = new THREE.Group(); back.position.set(0, 0.38, -0.25); back.rotation.x = -deg(14); s.add(back);
  back.add(mesh(rbox(0.5, 0.68, 0.11, 0.05, 5), M.tan, { pos: [0, 0.34, -0.01] }));
  { const ins = pleats(0.3, 0.52, 8, 0.0, M.tan); ins.position.set(0, 0.34, 0.06); back.add(ins); }
  for (const b of [1, -1]) { back.add(mesh(rbox(0.1, 0.62, 0.17, 0.045, 5), b === side ? M.tanWorn : M.tan, { pos: [b * 0.205, 0.32, 0.02] }));
    back.add(pipe([[b * 0.155, 0.06, 0.09], [b * 0.155, 0.34, 0.095], [b * 0.152, 0.6, 0.09]])); }
  back.add(mesh(rbox(0.28, 0.17, 0.1, 0.05, 5), M.tan, { pos: [0, 0.82, -0.01] }));
  for (const b of [1, -1]) back.add(mesh(cyl(0.006, 0.006, 0.09, 16), M.chromeSoft, { pos: [b * 0.08, 0.7, -0.01] }));
  s.add(mesh(rbox(0.46, 0.2, 0.46, 0.03), M.switchPl, { pos: [0, 0.16, 0.0] }));
  // seat-belt buckle on the inboard side
  const ib = -side; s.add(mesh(tube([[ib * 0.27, 0.2, -0.12], [ib * 0.28, 0.34, -0.14], [ib * 0.285, 0.44, -0.16]], 0.008, { tubular: 16, radial: 10 }), M.switchPl));
  s.add(mesh(rbox(0.024, 0.06, 0.03, 0.008), M.switchPl, { pos: [ib * 0.285, 0.47, -0.165] })); s.add(mesh(rbox(0.016, 0.012, 0.032, 0.003), M.red, { pos: [ib * 0.285, 0.495, -0.165] }));
  return s;
}

// ---------------------------------------------------------------- door card: tan insert, armrest with switch pod, pull handle, speaker, map pocket
export function buildDoorCard(M, s) {
  const d = new THREE.Group();
  d.add(mesh(rbox(0.05, 0.66, 1.12, 0.03), M.blackLeather, { pos: [s * 0.885, 0.9, 0.28] }));
  d.add(mesh(rbox(0.012, 0.26, 0.9, 0.02), M.tan, { pos: [s * 0.857, 0.98, 0.25] }));
  d.add(mesh(tube([[s * 0.851, 1.11, -0.19], [s * 0.851, 1.11, 0.69]], 0.0008, { tubular: 40, radial: 4, caps: false }), M.thread, { cast: false }));
  d.add(mesh(tube([[s * 0.851, 0.852, -0.19], [s * 0.851, 0.852, 0.69]], 0.0008, { tubular: 40, radial: 4, caps: false }), M.thread, { cast: false }));
  // armrest + power window pod
  d.add(mesh(rbox(0.075, 0.05, 0.42, 0.02, 4), M.blackLeather, { pos: [s * 0.835, 0.84, 0.18] }));
  d.add(mesh(rbox(0.05, 0.012, 0.11, 0.004), M.switchPl, { pos: [s * 0.828, 0.867, 0.27] }));
  for (const z of [0.245, 0.295]) d.add(mesh(rbox(0.016, 0.008, 0.03, 0.003), M.btn, { pos: [s * 0.828, 0.875, z] }));
  // pull handle (cup) and inner release lever
  d.add(mesh(rbox(0.03, 0.035, 0.12, 0.012), M.cavity, { pos: [s * 0.845, 0.92, 0.05] }));
  d.add(mesh(rbox(0.012, 0.03, 0.08, 0.006), M.chromeSoft, { pos: [s * 0.852, 1.05, 0.58] }));
  // speaker grille low front, map pocket along the bottom
  d.add(mesh(cyl(0.075, 0.075, 0.008, 48).rotateZ(Math.PI / 2), M.speaker, { pos: [s * 0.858, 0.7, 0.58] }));
  d.add(mesh(rbox(0.045, 0.1, 0.5, 0.012), M.switchPl, { pos: [s * 0.842, 0.66, 0.15] }));
  d.add(mesh(rbox(0.02, 0.008, 0.48, 0.003), M.cavity, { pos: [s * 0.822, 0.712, 0.15] }));
  // sill plate (scuffed aluminium) at the door opening
  d.add(mesh(rbox(0.09, 0.006, 1.0, 0.002), M.sill, { pos: [s * 0.86, 0.566, 0.2] }));
  return d;
}

// ---------------------------------------------------------------- console: gear lever + transfer lever with gaiters, handbrake
export function buildConsole(M) {
  const c = new THREE.Group();
  c.add(mesh(rbox(0.27, 0.3, 1.05, 0.05, 4), M.grain, { pos: [0, 0.7, 0.13] }));
  c.add(mesh(rbox(0.25, 0.012, 0.5, 0.01), M.switchPl, { pos: [0, 0.856, 0.36] }));
  const gaiter = (x, z, h, r) => { const g = new THREE.Group(); g.position.set(x, 0.862, z);
    const prof = []; for (let i = 0; i <= 10; i++) { const u = i / 10; prof.push([r * (1 - 0.72 * u) + 0.002 * Math.sin(u * 30), u * h]); }
    g.add(mesh(lathe(prof, 40), M.blackLeather)); g.add(mesh(rbox(r * 2.4, 0.008, r * 2.4, 0.004), M.trim, { pos: [0, 0.002, 0] })); return g; };
  c.add(gaiter(0, 0.4, 0.07, 0.05)); c.add(gaiter(0.06, 0.25, 0.05, 0.035));
  c.add(mesh(cyl(0.007, 0.007, 0.16, 16), M.switchPl, { pos: [0, 0.94, 0.4], rot: [deg(-8), 0, 0] }));
  c.add(mesh(lathe([[0.001, 0], [0.022, 0.004], [0.027, 0.03], [0.022, 0.052], [0.001, 0.056]], 40), M.blackLeather, { pos: [0, 1.01, 0.39] }));
  { const sp = canvasTex(128, 128, (g, W) => { g.fillStyle = '#0c0c0d'; g.fillRect(0, 0, W, W); g.strokeStyle = '#cfcfcf'; g.lineWidth = 5; g.beginPath(); for (const x of [30, 64, 98]) { g.moveTo(x, 30); g.lineTo(x, 98); } g.moveTo(30, 64); g.lineTo(98, 64); g.stroke(); g.fillStyle = '#cfcfcf'; g.font = '700 18px "DejaVu Sans"'; g.textAlign = 'center'; [['1', 30, 22], ['3', 64, 22], ['5', 98, 22], ['2', 30, 118], ['4', 64, 118], ['R', 98, 118]].forEach(([t, x, y]) => g.fillText(t, x, y)); });
    c.add(mesh(new THREE.CircleGeometry(0.0115, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: sp, roughness: 0.5 }), { pos: [0, 1.0665, 0.39], cast: false })); }
  c.add(mesh(cyl(0.006, 0.006, 0.1, 16), M.switchPl, { pos: [0.06, 0.91, 0.25], rot: [deg(-12), 0, 0] }));
  c.add(mesh(lathe([[0.001, 0], [0.015, 0.003], [0.018, 0.026], [0.001, 0.034]], 32), M.switchPl, { pos: [0.06, 0.955, 0.24] }));
  c.add(mesh(rbox(0.05, 0.03, 0.24, 0.012), M.switchPl, { pos: [0, 0.88, -0.1], rot: [deg(10), 0, 0] })); // handbrake lever
  c.add(mesh(rbox(0.26, 0.1, 0.34, 0.04, 4), M.tan, { pos: [0, 0.9, -0.3] })); // armrest lid
  return c;
}
