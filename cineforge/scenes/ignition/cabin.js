// Cabin interior: dashboard with backlit gauges, ignition barrel, steering wheel, seats, console, pedals.
import * as THREE from 'three';
import { mat } from '../../engine/materials.js';
import { mesh, group, rbox, box, cyl, lathe, extrude, torus, tube, curve, ribbed, hexBolt, instanced, V3, roundRectShape, loft, closedLoft, superSection } from '../../engine/geometry.js';
import { gaugeFace, canvasTex, labelTex, tex, normalFromHeight } from '../../engine/textures.js';
import { photo, hasPhoto, dress } from '../../engine/photo.js';
import { TAU, deg, rng } from '../../engine/math.js';
import { buildDash, buildWheel, buildColumn, buildSeat, buildDoorCard, buildConsole } from './cockpit.js';

export const DASH_DY = 0.13; /* v13 (client: 'shouldn't the dashboard and steering wheel sit higher'): the whole dash assembly sits 13 cm higher (G-wagon proportions); its top ramps back down to the windscreen base */
export const IGN_DASH = { x: 0.15, y: 1.012, z: 0.638 }; // in the dash group
export const IGN = { x: IGN_DASH.x, y: IGN_DASH.y + DASH_DY, z: IGN_DASH.z };      /* v7: 7 mm proud of the new fascia */      // ignition barrel centre (dash face)
export const ACCEL = { x: 0.27, y: 0.575, z: 0.74, len: 0.24, rest: deg(50), pressed: deg(36) }; /* v9 (Fable D): 14 deg of travel, readable on camera */
export const HEEL = { x: 0.27, y: 0.564, z: 0.68 }; // heel pivot on the floor mat, just behind the pedal hinge
export const WHEEL_C = [0.40, 1.175, 0.39]; /* v13: up 13 cm with the dash, 2 cm toward it (knee clearance with the seat 10 cm forward) */
const GAUGE_START = 225, GAUGE_SWEEP = 270;

function stitches(points, m, r = 0.0011) { return mesh(tube(points, r, { tubular: 200, radial: 6 }), m, { cast: false }); }

function gauge({ max, step, minor, label, unit, redFrom = null, numScale = 1 }, R = 0.066) {
  const g = new THREE.Group(); const face = gaugeFace({ max, step, minor, label, unit, redFrom, numScale });
  const faceMat = new THREE.MeshStandardMaterial({ map: face.map, emissiveMap: face.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6, metalness: 0.1 });
  g.add(mesh(new THREE.CircleGeometry(R, 96), faceMat, { cast: false }));
  g.add(mesh(torus(R + 0.004, 0.0045, 16, 128), mat.chrome(0.06), { pos: [0, 0, 0.006] }));
  g.add(mesh(lathe([[R + 0.008, -0.03], [R + 0.01, 0.0], [R + 0.004, 0.004]], 96).rotateX(Math.PI / 2), mat.satinBlack()));
  const needleMat = new THREE.MeshStandardMaterial({ color: 0x3a0c02, emissive: 0xff4a18, emissiveIntensity: 0.6, roughness: 0.4 });
  const needle = new THREE.Group(); needle.position.z = 0.006; g.add(needle);
  const ng = extrude([[-0.012, -0.0025], [R * 0.86, -0.0008], [R * 0.86, 0.0008], [-0.012, 0.0025]], 0.0015); needle.add(mesh(ng, needleMat, { cast: false }));
  g.add(mesh(cyl(0.008, 0.009, 0.006, 32).rotateX(Math.PI / 2), mat.satinBlack(), { pos: [0, 0, 0.01] }));
  const cover = new THREE.SphereGeometry(0.25, 48, 8, 0, TAU, 0, Math.asin((R + 0.004) / 0.25)); cover.rotateX(Math.PI / 2); cover.translate(0, 0, -0.25 * Math.cos(Math.asin((R + 0.004) / 0.25)) + 0.016);
  const cm = mat.lens(); cm.opacity = 0.06; g.add(mesh(cover, cm, { cast: false }));
  g.userData = { needle, faceMat, needleMat, max };
  return g;
}
// late-90s analog dial: face printed on the common cluster panel, orange needle with its shadow on the face
function dial90(opts, R) {
  const g = new THREE.Group(); const face = gaugeFace({ flat: true, ...opts });
  { // uneven backlight: two bulbs low left/right of each dial light it, the top of the face is a little dimmer (real 90s clusters)
    const c = face.emissive.image, x = c.getContext('2d'), W = c.width; x.globalCompositeOperation = 'multiply';
    const gr = x.createLinearGradient(0, 0, 0, W); gr.addColorStop(0, '#d4d4d4'); gr.addColorStop(0.55, '#efefef'); gr.addColorStop(1, '#ffffff'); x.fillStyle = gr; x.fillRect(0, 0, W, W);
    x.globalCompositeOperation = 'source-over'; face.emissive.needsUpdate = true; }
  const faceMat = new THREE.MeshStandardMaterial({ map: face.map, emissiveMap: face.emissive, emissive: 0xffe6c4, emissiveIntensity: 0, roughness: 0.75, metalness: 0 });
  g.add(mesh(new THREE.CircleGeometry(R, 96), faceMat, { cast: false }));
  // conical wall from the recessed face up to the panel (the panel has a hole for every dial)
  const wallM = mat.matte(0x08090a, 0.7); wallM.side = THREE.DoubleSide;
  g.add(mesh(lathe([[R, 0], [R + 0.0035, 0.008]], 96).rotateX(Math.PI / 2), wallM, { cast: false }));
  // needle: tapered, translucent orange-red, brightest at the hub where its light pipe is fed
  const ngT = canvasTex(256, 8, (x, W, H) => { const gr = x.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, '#1c0802'); gr.addColorStop(0.15, '#2a0c03'); gr.addColorStop(0.2, '#ffb070'); gr.addColorStop(0.5, '#ff7a2a'); gr.addColorStop(1, '#c8400e'); x.fillStyle = gr; x.fillRect(0, 0, W, H); });
  const L0 = -R * 0.18, L1 = R * 0.92; ngT.repeat.set(1 / (L1 - L0), 1); ngT.offset.set(-L0 / (L1 - L0), 0);
  const needleMat = new THREE.MeshStandardMaterial({ color: 0x4a1600, emissive: 0xffffff, emissiveMap: ngT, emissiveIntensity: 0.4, roughness: 0.4, transparent: true, opacity: 0.94 });
  const needle = new THREE.Group(); needle.position.z = 0.0045; g.add(needle);
  const ng = extrude([[L0, -0.0016], [0, -0.0011], [L1, -0.0005], [L1 + 0.0006, 0], [L1, 0.0005], [0, 0.0011], [L0, 0.0016]], 0.0011); needle.add(mesh(ng, needleMat, { cast: false }));
  const sh = mesh(extrude([[L0, -0.0022], [L1, -0.001], [L1, 0.001], [L0, 0.0022]], 0.0002), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.42, depthWrite: false }), { pos: [0.0012, -0.0018, -0.0038], cast: false }); needle.add(sh);
  const capR = Math.max(0.0042, Math.min(0.007, R * 0.095));
  g.add(mesh(lathe([[0.0001, 0.0085], [capR * 0.8, 0.0083], [capR, 0.007], [capR, 0.004]], 40).rotateX(Math.PI / 2), (() => { const m = mat.satinBlack(); m.roughness = 0.3; return m; })(), { cast: false })); // satin cap: a rim highlight separates it from the face
  g.add(mesh(new THREE.CircleGeometry(capR * 1.25, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }), { pos: [0.0016, -0.002, 0.0006], cast: false })); // the cap's shadow on the face
  // stop pin just below zero: the needle rests on it with the engine off
  const st = opts.start ?? GAUGE_START; const pa = deg(st + 7);
  g.add(mesh(cyl(0.0007, 0.0007, 0.004, 12).rotateX(Math.PI / 2), mat.matte(0x6a6a6a, 0.4, 0.5), { pos: [Math.cos(pa) * R * 0.84, Math.sin(pa) * R * 0.84, 0.002], cast: false }));
  g.userData = { needle, faceMat, needleMat, max: opts.max, start: st, sweep: opts.sweep ?? GAUGE_SWEEP };
  return g;
}
export function setGauge(g, value, backlight) {
  const u = g.userData; const v = Math.max(0, Math.min(value, u.max)); const rest = 5.5 * (1 - Math.min(1, v / (u.max * 0.02))); // resting on the stop pin below zero
  const a = deg((u.start ?? GAUGE_START) + rest - (v / u.max) * (u.sweep ?? GAUGE_SWEEP));
  u.needle.rotation.z = a; u.faceMat.emissiveIntensity = 1.15 * backlight; u.needleMat.emissiveIntensity = 2.2 * backlight; /* v10 (Fable B12): dead needles with the ignition off */
  if (u.extras) u.extras.forEach(([eg, v]) => setGauge(eg, typeof v === 'function' ? v(backlight) : v, backlight));
}

export function buildCabin() {
  const root = new THREE.Group(); root.name = 'cabin';
  const leather = mat.leather(0x2a1a12, 28); const leatherBlack = mat.leather(0x141211, 28); const seatLeather = mat.leather(0x3b2416, 14, 0.25);
  if (hasPhoto('leather')) { dress(seatLeather, 'leather', { repeat: [10, 10], useMap: false, normalScale: 0.5, roughMul: 0.8 }); seatLeather.color.set(0x8f6a49); dress(leather, 'leather', { repeat: [24, 24], useMap: false, normalScale: 0.35, roughMul: 0.62 }); dress(leatherBlack, 'leather', { repeat: [24, 24], useMap: false, normalScale: 0.35, roughMul: 0.62 }); leather.color.set(0x1e130d); [leather, leatherBlack].forEach((m) => { m.sheen = 0.15; }); }
  /* v5: grained, matte dash plastic (no clearcoat, no sheen) for the dash top, cluster cowl and column, so nothing catches a silver rim highlight; matte leather on the wheel rim */
  const pebble = (() => { const N = 512, h = new Float32Array(N * N); const r = rng(23); const pts = []; for (let i = 0; i < 2600; i++) pts.push([r() * N, r() * N, 3 + r() * 4]);
    for (const [px, py, pr] of pts) for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) { const d = Math.hypot(x, y) / pr; if (d < 1) { const k = ((Math.floor(py + y) + N) % N) * N + ((Math.floor(px + x) + N) % N); h[k] = Math.max(h[k], Math.sqrt(1 - d * d)); } }
    return normalFromHeight(h, N, 1.6, [1, 1]); })(); // ~5 cm tile of 0.3-0.5 mm pebbles: on metric UVs (x2) it repeats every 2.5 cm, below what the eye can pick up
  const dashPlastic = new THREE.MeshPhysicalMaterial({ color: 0x121212, roughness: 0.82, metalness: 0, normalMap: pebble, normalScale: new THREE.Vector2(0.2, 0.2) }); pebble.repeat.set(20, 20);
  const wheelLeather = leatherBlack.clone(); wheelLeather.clearcoat = 0; wheelLeather.sheen = 0.04; wheelLeather.roughness = Math.max(wheelLeather.roughness, 0.74);
  leatherBlack.clearcoat = 0.06; leatherBlack.sheen = 0.06;
  const thread = mat.matte(0xc9b79c, 0.7); const satin = mat.satinBlack(); const piano = mat.pianoBlack(); const alu = mat.brushed(0xc4c8cc, 4, 1); const chrome = mat.chrome(0.05);
  const wood = new THREE.MeshPhysicalMaterial({ color: 0x1a120d, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05, normalMap: null });
  const dash = new THREE.Group(); dash.name = 'dash'; dash.position.y = DASH_DY; root.add(dash); root.userData.dash = dash;
  // ---- v7 dashboard: moulded top + fascia, centre stack, vents, rockers, radio, climate, glovebox, grab handle
  const tan = seatLeather; const tanWorn = seatLeather.clone(); tanWorn.color.multiplyScalar(0.8); tanWorn.roughness = Math.min(1, (tanWorn.roughness || 0.6) + 0.1);
  const tanDark = seatLeather.clone(); tanDark.color.multiplyScalar(0.62);
  const holesTex = canvasTex(256, 256, (g, W) => { g.fillStyle = '#202020'; g.fillRect(0, 0, W, W); g.fillStyle = '#020202'; for (let y = 8; y < W; y += 12) for (let x = 8 + ((y / 12) % 2) * 6; x < W; x += 12) { g.beginPath(); g.arc(x, y, 3.6, 0, TAU); g.fill(); } });
  const sill = mat.brushed(0x9a9da1, 8, 1); sill.roughness = 0.45;
  const M = { grain: dashPlastic, groove: mat.matte(0x030303, 0.9), tan, tanWorn, tanDark, blackLeather: leatherBlack, wheelLeather, thread,
    trim: mat.matte(0x1c1d1f, 0.42, 0.35), cavity: mat.matte(0x020202, 0.95), switchPl: mat.blackPlastic(0.5, 0x0f0f10), btn: mat.blackPlastic(0.42, 0x19191b),
    knob: mat.blackPlastic(0.55, 0x0e0e0f), mark: mat.matte(0xd8d8d8, 0.5), chromeSoft: (() => { const m = mat.brushed(0xb9bcc0, 3, 1); m.roughness = 0.3; return m; })(),
    wheelThread: mat.matte(0x2e2b28, 0.8), stitch: mat.matte(0x4a3422, 0.7), spoke: dashPlastic, padPlastic: (() => { const m = dashPlastic.clone(); m.roughness = 0.78; return m; })(), speaker: new THREE.MeshStandardMaterial({ map: holesTex, roughness: 0.8, color: 0x8a8a8a }),
    sill, red: mat.matte(0xa3120d, 0.5) };
  const D = buildDash(dash, M, { dy: DASH_DY }); root.userData.dashParts = D;
  // ---- instrument cluster (driver): original late-90s analog layout under one arched hood and one smoked lens
  const bin = new THREE.Group(); bin.position.set(0.40, 1.1, 0.627); bin.rotation.set(deg(8), Math.PI, 0); dash.add(bin);
  const archShape = (w, hb, ht, r) => { const sh = new THREE.Shape(); sh.moveTo(-w / 2 + r, -hb); sh.lineTo(w / 2 - r, -hb); sh.quadraticCurveTo(w / 2, -hb, w / 2, -hb + r); sh.lineTo(w / 2, ht * 0.35); sh.quadraticCurveTo(w * 0.3, ht, 0, ht); sh.quadraticCurveTo(-w * 0.3, ht, -w / 2, ht * 0.35); sh.lineTo(-w / 2, -hb + r); sh.quadraticCurveTo(-w / 2, -hb, -w / 2 + r, -hb); return sh; };
  // flush bezel ring + a visor over the top half only (keeps the ignition, right of the cluster, clear for the hand)
  const bezel = archShape(0.44, 0.1, 0.13, 0.024); bezel.holes.push(new THREE.Path(archShape(0.415, 0.088, 0.114, 0.02).getPoints(64).reverse()));
  bin.add(mesh(extrude(bezel, 0.012, { bevel: 0.003, bevelSeg: 3, curveSeg: 64 }), dashPlastic, { pos: [0, 0, 0.004] }));
  { // v10 (client, Fable B3, AD #5): one lofted moulding: the dash top rolls up into a crown, a soft lip overhangs the dials
    // (thinning towards the edge, ~65 mm at the centre), an undercut runs into a dark tunnel, and the sides fall into the fascia
    const yIn = (x) => { const a = Math.min(1, Math.abs(x) / 0.2075); return 0.114 * (0.35 + 0.65 * (1 - a * a)); };
    const secs = []; const XS = [-0.236, -0.232, -0.224, -0.21, -0.18, -0.13, -0.07, -0.025, 0, 0.025, 0.07, 0.13, 0.18, 0.21, 0.224, 0.232, 0.236];
    for (const x of XS) { const e = Math.min(1, Math.abs(x) / 0.236); const fall = 1 - Math.pow(Math.max(0, (e - 0.82) / 0.18), 1.6); // 1 inside, 0 at the very end
      const yi = yIn(Math.min(Math.abs(x), 0.2075)) * fall + 0.012 * (1 - fall), O = 0.065 * (1 - Math.pow(e, 5)) * fall + 0.004, th = 0.026 * fall + 0.004, R = 0.013 * fall + 0.003;
      const pts = [[-0.2, yi - 0.03], [-0.2, yi + th * 0.75], [-0.11, yi + th * 1.25], [-0.03, yi + th * 1.25], [O - R - 0.01, yi + th]];
      for (let k = 0; k <= 8; k++) { const a = Math.PI / 2 - (k / 8) * Math.PI; pts.push([O - R + Math.cos(a) * R, yi + th - R + Math.sin(a) * R]); } // rounded leading lip
      pts.push([O - R - 0.012, yi + th - 2 * R + 0.001], [O * 0.4, yi - 0.0015], [0.006, yi - 0.003], [0.006, yi - 0.03]); // undercut, tunnel
      secs.push(pts.map(([z, y]) => V3(x, y, z))); }
    const hood = mesh(closedLoft(secs), (() => { const m = dashPlastic.clone(); if (m.normalScale) m.normalScale.multiplyScalar(0.35); return m; })(), { name: 'binnacle' }); bin.add(hood);
  }
  const DIALS = [[0.007, 0.01, 0.074], [0.145, 0.0, 0.052], [-0.165, 0.0, 0.032], [-0.093, 0.0, 0.032]];
  /* the dials overlap (fuel/speedo), so no holes: the panel sits just behind the faces and each dial's conical wall rises 8 mm around it */
  bin.add(mesh(new THREE.ShapeGeometry(archShape(0.415, 0.088, 0.114, 0.02), 64), mat.matte(0x0a0b0c, 0.8), { pos: [0, 0, -0.0066], cast: false })); // cluster panel
  const speedo = dial90({ max: 220, step: 20, minor: 2, label: 'km/h', unit: '', start: 220, sweep: 260, numSize: 0.06, numR: 0.66 }, 0.071); speedo.position.set(0.012, 0.01, -0.006); bin.add(speedo);
  const tacho = dial90({ max: 7, step: 1, minor: 2, label: '×1000', unit: 'r/min', redFrom: 6, start: 220, sweep: 240, numSize: 0.085, numR: 0.62, labelFn: (v) => (v ? String(Math.round(v)) : '') }, 0.052); tacho.position.set(0.15, 0.0, -0.006); bin.add(tacho);
  const temp = dial90({ max: 120, step: 40, minor: 4, label: '°C', unit: '', start: 200, sweep: 140, numSize: 0.09, numR: 0.58, redFrom: 110, labelFn: (v) => (v === 40 || v === 120 ? String(Math.round(v)) : '') }, 0.029); temp.position.set(-0.172, 0.0, -0.006); bin.add(temp);
  const fuel = dial90({ max: 1, step: 0.5, minor: 4, label: 'FUEL', unit: '', start: 200, sweep: 140, numSize: 0.11, numR: 0.6, labelFn: (v) => (v === 0 ? 'R' : v === 0.5 ? '½' : '1/1') }, 0.029); fuel.position.set(-0.101, 0.0, -0.006); bin.add(fuel);
  speedo.userData.extras = [[temp, 6], [fuel, 0.62]]; // cold start: temp needle rests on its stop
  // amber LCD strip under the speedometer
  const info = canvasTex(512, 96, (g, W, H) => { g.fillStyle = '#0b0603'; g.fillRect(0, 0, W, H); g.fillStyle = '#ff9a30'; g.font = '500 44px "DejaVu Sans Mono", monospace'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText('8.5°C', 14, H / 2 + 2); g.textAlign = 'center'; g.fillText('048213', W / 2, H / 2 + 2); g.textAlign = 'right'; g.fillText('05:52', W - 14, H / 2 + 2); });
  const infoMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: info, emissiveIntensity: 0, roughness: 0.3 });
  bin.add(mesh(new THREE.PlaneGeometry(0.086, 0.0162), infoMat, { pos: [0.012, -0.046, -0.0055], cast: false })); // LCD in the speedo's lower gap, clear of the hub
  // warning telltales (bulb check): two rows either side of the LCD — battery, oil, engine | brake, belt, glow plug
  const icon = (g, k, C, col) => { g.strokeStyle = g.fillStyle = col; g.lineWidth = 6; g.lineCap = 'round';
    if (k === 'bat') { g.strokeRect(C - 30, 30, 60, 38); g.fillRect(C - 22, 22, 10, 8); g.fillRect(C + 12, 22, 10, 8); g.beginPath(); g.moveTo(C - 18, 49); g.lineTo(C - 6, 49); g.moveTo(C + 6, 49); g.lineTo(C + 18, 49); g.moveTo(C + 12, 43); g.lineTo(C + 12, 55); g.stroke(); }
    if (k === 'oil') { g.beginPath(); g.ellipse(C - 6, 52, 26, 14, 0, 0, TAU); g.stroke(); g.beginPath(); g.moveTo(C + 18, 44); g.lineTo(C + 36, 34); g.stroke(); g.beginPath(); g.arc(C + 40, 62, 4, 0, TAU); g.fill(); }
    if (k === 'eng') { g.strokeRect(C - 28, 32, 52, 34); g.beginPath(); g.moveTo(C - 28, 49); g.lineTo(C - 38, 49); g.moveTo(C + 24, 42); g.lineTo(C + 36, 36); g.moveTo(C - 12, 32); g.lineTo(C - 12, 24); g.lineTo(C + 8, 24); g.stroke(); }
    if (k === 'brk') { g.beginPath(); g.arc(C, 48, 26, 0, TAU); g.stroke(); g.font = '700 40px "DejaVu Sans", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', C, 50); }
    if (k === 'belt') { g.beginPath(); g.arc(C, 26, 9, 0, TAU); g.fill(); g.beginPath(); g.moveTo(C - 16, 78); g.lineTo(C - 12, 42); g.lineTo(C + 12, 42); g.lineTo(C + 16, 78); g.stroke(); g.beginPath(); g.moveTo(C - 18, 40); g.lineTo(C + 14, 74); g.stroke(); }
    if (k === 'abs') { g.beginPath(); g.arc(C, 48, 30, 0.5, TAU - 0.5); g.stroke(); g.beginPath(); g.arc(C, 48, 30, Math.PI + 0.5, Math.PI - 0.5 + TAU); g.font = '800 26px "DejaVu Sans", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ABS', C, 50); }
    if (k === 'glow') { for (let j = 0; j < 3; j++) { g.beginPath(); g.moveTo(C - 24 + j * 4, 30 + j * 14); for (let q = 0; q < 6; q++) g.lineTo(C - 20 + j * 4 + q * 8, 30 + j * 14 + (q % 2 ? -6 : 6)); g.stroke(); } } };
  const tell = {};
  [['bat', '#ff3b2a', -0.129], ['oil', '#ff3b2a', -0.107], ['eng', '#ffb020', -0.085], ['brk', '#ff3b2a', 0.076], ['belt', '#ff3b2a', 0.098], ['abs', '#ffb020', 0.12]].forEach(([k, col, x]) => {
    const t = canvasTex(128, 96, (g, W, H) => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); icon(g, k, 64, col); });
    const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0 }); tell[k] = m;
    bin.add(mesh(new THREE.PlaneGeometry(0.022, 0.0165), m, { pos: [x, -0.05, -0.006], cast: false })); }); // above the wheel rim from the driver's eye
  const warnMat = tell.bat;
  // raised bezel rings give each dial its depth
  for (const [d, r] of [[speedo, 0.071], [tacho, 0.052], [temp, 0.029], [fuel, 0.029]]) bin.add(mesh(torus(r + 0.0042, 0.0016, 10, 96), mat.matte(0x121314, 0.45), { pos: [d.position.x, d.position.y, 0.004], cast: false }));
  // one smoked lens over the whole cluster: faint reflection, a little dust
  { const lm = mat.lens(); lm.opacity = 0.16; lm.roughness = 0.5; lm.specularIntensity = 0.08; lm.clearcoat = 0; lm.envMapIntensity = 0.35; lm.roughnessMap = tex.smudge(512, 14); lm.color.set(0x111111);
    const win = canvasTex(512, 256, (g, W, H) => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(160,170,180,0.9)'); gr.addColorStop(0.7, 'rgba(60,64,70,0.4)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(W * 0.66, 0); g.lineTo(W * 0.74, 0); g.lineTo(W * 0.7, H * 0.85); g.lineTo(W * 0.63, H * 0.85); g.closePath(); g.filter = 'blur(14px)'; g.fill(); g.filter = 'none'; // a soft vertical window streak
      const r = rng(17); for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(200,200,200,${0.05 + 0.12 * r()})`; g.beginPath(); g.arc(r() * W, r() * H, 0.6 + r() * 1.4, 0, TAU); g.fill(); } }); // windscreen glow + dust specks
    lm.emissive = new THREE.Color(0xffffff); lm.emissiveMap = win; lm.emissiveIntensity = 0.05;
    const lg = new THREE.ShapeGeometry(archShape(0.415, 0.088, 0.114, 0.02), 48); { const P = lg.attributes.position, U = lg.attributes.uv; for (let k = 0; k < P.count; k++) U.setXY(k, 0.5 - P.getX(k) / 0.43, 0.5 + P.getY(k) / 0.21); }
    bin.add(mesh(lg, lm, { pos: [0, 0, 0.012], cast: false })); root.userData.clusterLens = lm; }
  root.userData.gauges = { speedo, tacho, temp, fuel, infoMat, warnMat, tell, hvMat: D.hvMat, lcdMat: D.lcdMat };
  root.userData.screenMat = D.lcdMat; // the radio LCD wakes with the ignition (was a modern touch screen)
  // ---- ignition barrel (right of the cluster)
  const ign = new THREE.Group(); ign.position.set(IGN_DASH.x, IGN_DASH.y, IGN_DASH.z); ign.rotation.y = Math.PI; dash.add(ign);
  /* v7: 33 mm satin-nickel bezel (96 segments), brass barrel face with a shutter, marks engraved on the dark escutcheon around it */
  const ignBezel = mat.brushed(0xa6a8aa, 3, 1); ignBezel.roughness = 0.4; ignBezel.envMapIntensity = 0.7;
  ign.add(mesh(lathe([[0.0122, 0.0], [0.0122, 0.0034], [0.0132, 0.0046], [0.0152, 0.0044], [0.0166, 0.0026], [0.0168, 0.0]], 96).rotateX(Math.PI / 2), ignBezel));
  const ringTex = canvasTex(512, 512, (g, W, H) => { g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, W, H); g.fillStyle = '#d8d8d8'; g.font = '600 46px "DejaVu Sans", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '600 34px "DejaVu Sans Condensed", "DejaVu Sans", Arial'; const lab = [['0', 90], ['I', 45], ['II', 0], ['III', -40]]; lab.forEach(([s, a]) => { const r = 222; const rad = a * Math.PI / 180; g.fillText(s, W / 2 + Math.cos(rad) * r, H / 2 - Math.sin(rad) * r); });
    for (const a of [90, 45, 0, -40]) { const rad = a * Math.PI / 180; g.strokeStyle = '#bdbdbd'; g.lineWidth = 4; g.beginPath(); g.moveTo(W / 2 + Math.cos(rad) * 202, H / 2 - Math.sin(rad) * 202); g.lineTo(W / 2 + Math.cos(rad) * 196, H / 2 - Math.sin(rad) * 196); g.stroke(); } });
  const ringMat = new THREE.MeshStandardMaterial({ map: ringTex, roughness: 0.5, metalness: 0.3, emissive: 0xffffff, emissiveMap: ringTex, emissiveIntensity: 0 });
  ign.add(mesh(new THREE.CircleGeometry(0.0215, 96), ringMat, { pos: [0, 0, 0.0008], cast: false }));
  ign.add(mesh(cyl(0.0215, 0.0222, 0.009, 96).rotateX(Math.PI / 2), dashPlastic, { pos: [0, 0, -0.0038] })); // escutcheon boss into the fascia
  const barrel = new THREE.Group(); ign.add(barrel);
  const brassM = mat.brushed(0xc29a52, 1, 10); brassM.roughness = 0.34; brassM.envMapIntensity = 1.5; // brass, brushed radially
  barrel.add(mesh(lathe([[0.0001, 0.0042], [0.0113, 0.0042], [0.0118, 0.0037], [0.0118, 0.0]], 96).rotateX(Math.PI / 2), brassM)); // 0.5 mm chamfer
  barrel.add(mesh(box(0.0025, 0.0126, 0.002), mat.matte(0x010101), { pos: [0, 0, 0.0034], cast: false })); // keyway: blade + 0.3 mm
  const leaves = [1, -1].map((sx) => { const pv = new THREE.Group(); pv.position.set(sx * 0.0028, 0, 0.0039); pv.rotation.y = sx * 0.35; pv.userData.sx = sx; pv.add(mesh(box(0.0012, 0.0128, 0.0006), brassM, { pos: [-sx * 0.0006, 0, 0], cast: false })); barrel.add(pv); return pv; }); // spring shutter leaves (v11: hinged at their outer edge, the blade pushes them in)
  barrel.add(mesh(torus(0.0118, 0.0006, 8, 96), mat.matte(0x2a241a, 0.6), { pos: [0, 0, 0.0039], cast: false }));
  ign.add(mesh(cyl(0.02, 0.02, 0.07, 40).rotateX(Math.PI / 2), mat.castAlu(0x6c7075, 1), { pos: [0, 0, -0.04] }));
  root.userData.ign = { group: ign, barrel, ringMat, leaves };
  // ---- steering column shroud (two-piece, stalks) + four-spoke wheel with airbag pad
  const colG = buildColumn(M); colG.position.set(0.40, 0.99, 0.645); colG.rotation.x = deg(11.3); dash.add(colG);
  const wheel = buildWheel(M); wheel.position.set(...WHEEL_C); wheel.lookAt(WHEEL_C[0], WHEEL_C[1] + 0.255, WHEEL_C[2] - 0.62); root.add(wheel); root.userData.wheel = wheel;
  // ---- seats: pleated tan leather with piping, worn outer bolsters
  for (const x of [0.40, -0.40]) { const st = buildSeat(M, Math.sign(x)); st.position.set(x, x > 0 ? 0.52 : 0.55, x > 0 ? -0.25 : -0.35); /* v13 (client: 'too much space between seat and steering wheel'): driver's seat 10 cm forward on its rails, 3 cm lower */ root.add(st); if (x > 0) root.userData.driverSeat = st; }
  { const b = new THREE.Group(); b.position.set(0, 0.55, -1.25); root.add(b); // rear bench
    b.add(mesh(rbox(1.5, 0.15, 0.5, 0.06, 5), seatLeather, { pos: [0, 0.32, 0.05] }));
    b.add(mesh(rbox(1.5, 0.62, 0.14, 0.06, 5), seatLeather, { pos: [0, 0.68, -0.22], rot: [-0.12, 0, 0] }));
    for (const x of [-0.42, 0.42]) b.add(mesh(rbox(0.26, 0.16, 0.1, 0.05, 4), seatLeather, { pos: [x, 1.1, -0.3], rot: [-0.12, 0, 0] })); }
  // ---- centre console: gear + transfer levers in gaiters, handbrake, tan armrest
  root.add(buildConsole(M));
  // ---- door cards (tan inserts, armrest + switch pod, pull cup, speaker, map pocket, sill plate) + rear quarter trim
  for (const s of [1, -1]) { { const dc = buildDoorCard(M, s); dc.name = s > 0 ? 'doorCardL' : 'doorCardR'; root.add(dc); } /* v11: named, so the driver's card can swing with the door (AD #1: it stayed in the opening) */ root.add(mesh(rbox(0.06, 0.66, 1.38, 0.03), leatherBlack, { pos: [s * 0.885, 0.9, -1.07] })); }
  // ---- floor, toe board, firewall, headliner
  const carpet = mat.carpet(8); const carpetToe = mat.carpet(8); const carpetMat = mat.carpet(4);
  if (hasPhoto('carpet')) { dress(carpet, 'carpet', { repeat: [6, 8], normalScale: 1.0, roughMul: 1 }); dress(carpetToe, 'carpet', { repeat: [6, 1.3], normalScale: 1.0, roughMul: 1 }); dress(carpetMat, 'carpet', { repeat: [1.8, 2], normalScale: 1.0, roughMul: 1 }); [carpet, carpetToe].forEach((m) => m.color.set(0x5a5650)); carpetMat.color.set(0x3a3835); }
  root.add(mesh(box(1.76, 0.02, 2.48), carpet, { pos: [0, 0.545, -0.53] }));
  const toe = mesh(box(1.76, 0.02, 0.36), carpetToe, { pos: [0, 0.645, 0.86], rot: [-Math.atan2(0.2, 0.28), 0, 0] }); root.add(toe);
  root.add(mesh(box(1.76, 0.2, 0.02), mat.matte(0x0c0c0c, 0.9), { pos: [0, 0.84, 1.0] }));
  root.add(mesh(box(1.8, 0.02, 2.62), mat.fabric(0x1d1c1b, 14), { pos: [0, 1.88, -0.45] }));
  // floor mat (driver) with metal edge
  root.add(mesh(rbox(0.48, 0.012, 0.6, 0.01), carpetMat, { pos: [0.36, 0.558, 0.4] })); // driver's mat reaches the pedal: the heel pivots on it
  root.add(mesh(rbox(0.12, 0.004, 0.06, 0.002), alu, { pos: [0.33, 0.566, 0.6] }));
  // ---- pedals
  const pedalAlu = mat.brushed(0x8c9094, 2, 1); pedalAlu.roughness = 0.45; const rub = mat.rubber(0x0c0c0d, 0.8);
  const accel = new THREE.Group(); accel.position.set(ACCEL.x, ACCEL.y, ACCEL.z); root.add(accel);
  accel.add(mesh(rbox(0.1, 0.022, 0.05, 0.008), satin, { pos: [0, -0.004, 0.018] })); // low hinge housing on the toe board
  accel.add(mesh(cyl(0.009, 0.009, 0.1, 24).rotateZ(Math.PI / 2), mat.machined(), { pos: [0, 0.006, 0.008] }));
  const pad = new THREE.Group(); accel.add(pad); // rotates about X (pivot)
  pad.add(mesh(rbox(0.085, ACCEL.len, 0.014, 0.008), pedalAlu, { pos: [0, ACCEL.len / 2, 0.0] }));
  const studs = []; for (let r = 0; r < 9; r++) for (let c = 0; c < 3; c++) studs.push({ pos: [(c - 1) * 0.024, 0.025 + r * 0.024, -0.009] });
  pad.add(instanced(rbox(0.016, 0.011, 0.006, 0.003), rub, studs));
  pad.add(mesh(rbox(0.006, ACCEL.len - 0.01, 0.016, 0.002), rub, { pos: [0.044, ACCEL.len / 2, 0.0] }));
  pad.add(mesh(rbox(0.006, ACCEL.len - 0.01, 0.016, 0.002), rub, { pos: [-0.044, ACCEL.len / 2, 0.0] }));
  // sensor box + spring at the hinge
  accel.add(mesh(rbox(0.05, 0.05, 0.05, 0.01), mat.blackPlastic(0.4), { pos: [0.075, 0.03, 0.03] }));
  accel.add(mesh(rbox(0.02, 0.012, 0.015, 0.003), mat.matte(0x3a3d40, 0.6), { pos: [0.1, 0.05, 0.05] }));
  root.userData.accel = { group: accel, pad };
  // brake pedal (hanging)
  const brake = new THREE.Group(); brake.position.set(0.47, 1.06, 0.86); /* v5: pad 6 cm higher (real brake/accelerator step) so it no longer masks the foot in the pedal shot */ root.add(brake);
  brake.add(mesh(tube([[0, 0, 0], [0, -0.12, -0.04], [0, -0.26, -0.12], [0, -0.3, -0.135]], 0.009, { tubular: 30, radial: 12 }), satin));
  const bpad = new THREE.Group(); bpad.position.set(0, -0.31, -0.14); bpad.rotation.x = deg(20); brake.add(bpad);
  bpad.add(mesh(rbox(0.13, 0.075, 0.014, 0.012), pedalAlu));
  const bst = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) bst.push({ pos: [(c - 2.5) * 0.02, (r - 1) * 0.02, -0.009] });
  bpad.add(instanced(rbox(0.013, 0.012, 0.006, 0.003), rub, bst));
  // dead pedal footrest
  const fr = new THREE.Group(); fr.position.set(0.66, 0.665, 0.86); fr.rotation.x = Math.PI / 2 - Math.atan2(0.2, 0.28); root.add(fr);
  fr.add(mesh(rbox(0.08, 0.2, 0.014, 0.01), pedalAlu)); for (let i = 0; i < 6; i++) fr.add(mesh(rbox(0.06, 0.006, 0.006, 0.002), rub, { pos: [0, -0.08 + i * 0.032, -0.009] }));
  // ---- under-dash structure, visible during the harness journey
  const hid = new THREE.Group(); hid.name = 'underDash'; root.add(hid); root.userData.underDash = hid;
  hid.add(mesh(tube([[-0.85, 0.98, 0.78], [0.85, 0.98, 0.78]], 0.035, { tubular: 8, radial: 32 }), mat.steelPolished()));
  hid.add(mesh(rbox(0.5, 0.3, 0.22, 0.03), mat.blackPlastic(0.6), { pos: [-0.1, 0.85, 0.86] }));
  return root;
}

export function pedalAngle(pressed) { return ACCEL.rest + (ACCEL.pressed - ACCEL.rest) * pressed; }
export function setPedal(cabin, pressed) {
  // pad is drawn along +Y; rotate about X so it leans forward from the floor hinge
  cabin.userData.accel.pad.rotation.x = (Math.PI / 2 - pedalAngle(pressed));
}
