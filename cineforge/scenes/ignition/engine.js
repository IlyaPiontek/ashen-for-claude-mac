// Twin-turbo V8 in its bay. Crank axis along Z at x=0, y=0.62. Vehicle coordinates (meters).
import * as THREE from 'three';
import { mat } from '../../engine/materials.js';
import { mesh, group, rbox, box, cyl, lathe, extrude, torus, tube, curve, ribbed, hexBolt, clampRing, instanced, mergeGeometries, V3 } from '../../engine/geometry.js';
import { labelTex, tex } from '../../engine/textures.js';
import { TAU, rng } from '../../engine/math.js';
import { hasPhoto, dress } from '../../engine/photo.js';
import { bayMats, flexHose, intake, coil as coil7, bayHardware, dipstick } from './bay7.js';

export const CRANK = { x: 0, y: 0.62 };
export const CYL_Z = [1.24, 1.346, 1.452, 1.558];
export const BANK_OFFSET = 0.022;

// belt path around circles (convex hull order, counter-clockwise in the XY plane)
function beltPath(pulleys, segs = 24) {
  const pts = []; const n = pulleys.length;
  const tang = [];
  for (let i = 0; i < n; i++) {
    const a = pulleys[i], b = pulleys[(i + 1) % n]; const dx = b.x - a.x, dy = b.y - a.y; const L = Math.hypot(dx, dy);
    const th = Math.atan2(dy, dx); const phi = th - Math.acos((a.r - b.r) / L); tang.push(phi);
  }
  for (let i = 0; i < n; i++) {
    const p = pulleys[i]; let a0 = tang[(i - 1 + n) % n], a1 = tang[i]; while (a1 < a0) a1 += TAU;
    for (let k = 0; k <= segs; k++) { const a = a0 + (a1 - a0) * (k / segs); pts.push(new THREE.Vector3(p.x + Math.cos(a) * p.r, p.y + Math.sin(a) * p.r, 0)); }
  }
  return pts;
}
// sweep a flat ribbon (belt) along a closed polyline in the XY plane, width along Z
function ribbon(pts, width, thick) {
  const pos = [], uv = [], idx = []; const n = pts.length; let acc = 0;
  for (let i = 0; i <= n; i++) {
    const p = pts[i % n], q = pts[(i + 1) % n], pr = pts[(i - 1 + n) % n];
    const t = new THREE.Vector3().subVectors(q, pr).normalize(); const nrm = new THREE.Vector3(t.y, -t.x, 0); // outward for ccw
    if (i > 0) acc += p.distanceTo(pts[(i - 1 + n) % n]);
    for (const [o, z] of [[0, -width / 2], [0, width / 2], [-thick, width / 2], [-thick, -width / 2]]) { pos.push(p.x + nrm.x * o, p.y + nrm.y * o, z); uv.push(acc * 20, z > 0 ? 1 : 0); }
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + ((k + 1) % 4), c = (i + 1) * 4 + ((k + 1) % 4), d = (i + 1) * 4 + k; idx.push(a, d, b, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

function pulley(r, w = 0.03, ribs = 5, matA = mat.machined(), hub = true) {
  const g = new THREE.Group(); const prof = [];
  prof.push([0.012, -w / 2 - 0.004], [r * 0.55, -w / 2 - 0.004], [r * 0.6, -w / 2]);
  for (let i = 0; i <= ribs * 2; i++) { const y = -w / 2 + (i / (ribs * 2)) * w; prof.push([r - (i % 2 ? 0.004 : 0), y]); }
  prof.push([r * 0.6, w / 2], [r * 0.55, w / 2 + 0.004], [0.012, w / 2 + 0.004]);
  const geo = lathe(prof, 72); geo.rotateX(Math.PI / 2); g.add(mesh(geo, matA));
  if (hub) { g.add(mesh(cyl(r * 0.3, r * 0.3, w + 0.016, 36).rotateX(Math.PI / 2), mat.darkChrome())); for (let i = 0; i < 4; i++) { const a = i * TAU / 4; g.add(mesh(cyl(r * 0.08, r * 0.08, w + 0.02, 12).rotateX(Math.PI / 2), mat.matte(0x111111, 0.5, 0.5), { pos: [Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42, 0] })); } }
  return g;
}

function coilPack(m) {
  const g = new THREE.Group();
  g.add(mesh(rbox(0.05, 0.045, 0.075, 0.012), m.coil));
  g.add(mesh(rbox(0.03, 0.02, 0.03, 0.006), m.coil, { pos: [-0.028, 0.006, 0.018] }));
  g.add(mesh(rbox(0.024, 0.012, 0.02, 0.004), m.connector, { pos: [-0.046, 0.008, 0.018] }));
  g.add(mesh(cyl(0.006, 0.006, 0.006, 16), m.metal, { pos: [0.012, 0.025, -0.022] }));
  return g;
}


// v5 realism: moulded engine plastics are matte and grained (never clear-coated); cast iron manifolds are heat-rusted;
// the bay carries the stickers and labels every real engine bay has.
function enginePlastic(rough = 0.7, color = 0x151515, grain = 40) {
  const m = mat.blackPlastic(rough, color); m.clearcoat = 0;
  if (hasPhoto('leather')) dress(m, 'leather', { repeat: [grain, grain], useMap: false, normalScale: 0.16, roughMul: rough });
  return m;
}
function rustIron() {
  const m = mat.castIron(3); m.color.set(0x5a4636); m.metalness = 0.3; m.roughness = 0.88; m.map = tex.grunge(256, 9, 4); m.map.wrapS = m.map.wrapT = THREE.RepeatWrapping; m.map.repeat.set(3, 3);
  return m;
}
function sticker(w, h, draw, { rough = 0.55, transparent = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, roughness: rough, metalness: 0, transparent, alphaTest: transparent ? 0.02 : 0, polygonOffset: true, polygonOffsetFactor: -2 });
}
const F = (px, wt = 600) => `${wt} ${px}px "DejaVu Sans", Arial`;
function batteryLabel() {
  return sticker(1024, 512, (g, w, h) => {
    g.fillStyle = '#141414'; g.fillRect(0, 0, w, h); g.fillStyle = '#d8d4cc'; g.fillRect(0, 0, w, 120);
    g.fillStyle = '#141414'; g.font = F(84, 800); g.textBaseline = 'middle'; g.fillText('ATLAS', 40, 62); g.font = F(46, 600); g.fillText('HEAVY DUTY', 360, 64);
    g.fillStyle = '#d8d4cc'; g.font = F(92, 700); g.fillText('12V  80Ah  740A', 40, 210); g.font = F(42, 500); g.fillText('EN   -   ARTICLE 580 406 074', 44, 300);
    g.strokeStyle = '#d8d4cc'; g.lineWidth = 6; for (let i = 0; i < 6; i++) { const x = 70 + i * 150; g.beginPath(); g.arc(x, 410, 46, 0, Math.PI * 2); g.stroke(); g.font = F(46, 800); g.textAlign = 'center'; g.fillText(['!', 'X', '~', 'H', '+', 'Pb'][i], x, 412); g.textAlign = 'left'; }
  }, { rough: 0.6 });
}
function coolantLabel() {
  return sticker(512, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(214,120,150,0.55)'; g.fillRect(0, h * 0.46, w, h * 0.54); // pink OAT coolant behind the translucent tank wall
    g.fillStyle = 'rgba(40,40,40,0.85)'; g.fillRect(40, h * 0.3, 150, 8); g.fillRect(40, h * 0.62, 150, 8); g.font = F(46, 700); g.fillText('MAX', 210, h * 0.3 + 18); g.fillText('MIN', 210, h * 0.62 + 18);
    g.font = F(30, 600); g.fillText('COOLANT  G48', 40, h * 0.9);
  }, { rough: 0.5, transparent: true });
}
function warnSticker() {
  return sticker(512, 256, (g, w, h) => {
    g.fillStyle = '#e8c21a'; g.fillRect(0, 0, w, h); g.fillStyle = '#111'; g.beginPath(); g.moveTo(128, 30); g.lineTo(220, 200); g.lineTo(36, 200); g.closePath(); g.fill();
    g.fillStyle = '#e8c21a'; g.font = F(110, 800); g.textAlign = 'center'; g.fillText('!', 128, 175); g.fillStyle = '#111'; g.textAlign = 'left'; g.font = F(34, 700);
    g.fillText('FAN MAY START', 250, 90); g.fillText('AT ANY TIME', 250, 135); g.font = F(26, 500); g.fillText('ENGINE OFF: STILL LIVE', 250, 185);
  }, { rough: 0.45 });
}
function emissionLabel() {
  return sticker(512, 256, (g, w, h) => {
    g.fillStyle = '#e9e6de'; g.fillRect(0, 0, w, h); g.fillStyle = '#222'; g.font = F(30, 800); g.fillText('VEHICLE EMISSION CONTROL INFORMATION', 16, 40);
    g.font = F(20, 500); ['ENGINE FAMILY  ATX4.7V8', 'DISPL. 4.7 L   SPARK PLUG GAP 0.9 mm', 'IDLE 650 RPM   FUEL RON 95', 'CONFORMS TO EU STAGE III'].forEach((l, i) => g.fillText(l, 16, 90 + i * 40));
    g.strokeStyle = '#222'; g.lineWidth = 3; g.strokeRect(6, 6, w - 12, h - 12);
  }, { rough: 0.5 });
}

export function buildEngineBay() {
  const root = new THREE.Group(); root.name = 'engineBay';
  const eng = new THREE.Group(); eng.name = 'engine'; root.add(eng); // engine sits on mounts and vibrates
  const M = {
    block: mat.castAlu(0x8d9196, 4), head: mat.castAlu(0xa3a7ac, 4), cover: mat.castAlu(0xb4b8bd, 3), black: enginePlastic(0.7, 0x151515), satin: enginePlastic(0.58, 0x101113, 30),
    coil: enginePlastic(0.5, 0x161618, 50), connector: mat.matte(0x3a3d40, 0.6), metal: mat.machined(), chrome: mat.chrome(0.1), carbon: mat.carbon(9),
    pipe: mat.castAlu(0x7f8388, 3), alu: mat.brushed(0xc8ccd0, 3, 1), hose: mat.hose(0x141414), iron: rustIron(), shield: mat.heatShield(), steel: mat.brushed(0xb2b5b9, 2, 1), bay: mat.paint(0x24272b, { flake: false, rough: 0.5, metal: 0.45 }),
  };
  M.hose.clearcoat = 0; M.hose.roughness = 0.8; if (M.carbon.clearcoat !== undefined) { M.carbon.clearcoatRoughness = Math.max(M.carbon.clearcoatRoughness || 0, 0.22); } M.bay.clearcoatRoughness = 0.22; M.bay.roughness = 0.62; M.pipe.roughness = 0.62; M.pipe.metalness = 0.7; M.cover.roughness = 0.6;
  root.userData.M = M; const B = bayMats(hasPhoto, dress); const flex = []; root.userData.flex = flex;
  M.cover = B.crackle; M.shield = B.shield; M.pipe = B.powder; M.turret = mat.paint(0x24272b, { flake: false, rough: 0.58, metal: 0.4, coat: 0.05 }); /* v7: crackle-black covers, stamped heat-tinted shields, powder-coated charge pipes */
  // ---------- block, oil pan, bellhousing
  eng.add(mesh(rbox(0.36, 0.26, 0.68, 0.04), M.block, { pos: [0, 0.52, 1.42] }));
  eng.add(mesh(rbox(0.34, 0.12, 0.6, 0.03), M.iron, { pos: [0, 0.36, 1.45] }));
  for (let i = 0; i < 9; i++) eng.add(mesh(rbox(0.36, 0.008, 0.012, 0.003), M.iron, { pos: [0, 0.33 + (i % 3) * 0.03, 1.2 + i * 0.06] }));
  eng.add(mesh(lathe([[0.16, 0], [0.26, 0.02], [0.28, 0.12], [0.18, 0.2]], 64).rotateX(-Math.PI / 2), M.block, { pos: [0, 0.6, 1.08] }));
  // front timing cover
  eng.add(mesh(rbox(0.5, 0.42, 0.05, 0.04), M.block, { pos: [0, 0.74, 1.8] }));
  // ---------- banks
  const banks = [];
  for (const side of [1, -1]) {
    const bank = new THREE.Group(); bank.position.set(CRANK.x, CRANK.y, 0); bank.rotation.z = -side * Math.PI / 4; if (side < 0) bank.scale.x = -1;
    const zc = 1.40 + (side > 0 ? 0 : BANK_OFFSET);
    bank.add(mesh(rbox(0.17, 0.2, 0.62, 0.025), M.block, { pos: [0, 0.14, zc] }));
    bank.add(mesh(rbox(0.2, 0.1, 0.62, 0.02), M.head, { pos: [0, 0.27, zc] }));
    for (let i = 0; i < 9; i++) bank.add(mesh(hexBolt(0.008, 0.008), M.metal, { pos: [i % 2 ? 0.085 : -0.085, 0.322, zc - 0.28 + i * 0.07] }));
    // valve cover with cast ribs
    const vc = mesh(rbox(0.19, 0.07, 0.6, 0.03, 5), M.cover, { pos: [0.01, 0.355, zc] }); bank.add(vc);
    for (let i = 0; i < 12; i++) bank.add(mesh(rbox(0.006, 0.012, 0.56, 0.003), M.cover, { pos: [0.035 + i * 0.006, 0.39, zc] }));
    bank.add(mesh(rbox(0.07, 0.012, 0.5, 0.006), M.satin, { pos: [0.065, 0.392, zc] }));
    for (let i = 0; i < 5; i++) for (const x of [0.098, -0.078]) bank.add(mesh(hexBolt(0.0055, 0.006), B.zinc, { pos: [x, 0.33, zc - 0.25 + i * 0.125] })); // 10-bolt perimeter
    bank.add(mesh(rbox(0.198, 0.004, 0.605, 0.002), mat.matte(0x241612, 0.7), { pos: [0.01, 0.321, zc] })); // gasket line
    // coil packs (inner side of each cover)
    const coils = [];
    CYL_Z.forEach((z, i) => { const c = coil7(B); c.position.set(-0.035, 0.405, z + (side > 0 ? 0 : BANK_OFFSET)); bank.add(c); coils.push(c);
      bank.add(mesh(tube([[-0.081, 0.422, z + (side > 0 ? 0 : BANK_OFFSET) + 0.018 - 0.03], [-0.08, 0.418, z + (side > 0 ? 0 : BANK_OFFSET) + 0.018]], 0.0035, { tubular: 8, radial: 8 }), M.black)); }); // branch from the loom to each plug
    // coil harness rail
    const railPts = [[-0.08, 0.418, zc - 0.36], [-0.081, 0.41, zc - 0.25], [-0.083, 0.418, zc - 0.14], [-0.083, 0.409, zc - 0.02], [-0.083, 0.418, zc + 0.1], [-0.081, 0.41, zc + 0.19], [-0.078, 0.415, zc + 0.27]]; // sags 8 mm between clips
    bank.add(mesh(tube(railPts, ribbed(0.009, 0.0012, 90), { tubular: 360, radial: 16 }), mat.blackPlastic(0.42, 0x111113))); // corrugated conduit, smooth plastic
    // exhaust manifold -> down to turbo (outer side)
    CYL_Z.forEach((z0) => { const z = z0 + (side > 0 ? 0 : BANK_OFFSET); bank.add(mesh(tube([[0.1, 0.25, z], [0.17, 0.255, z], [0.25, 0.265, z * 0.6 + 1.33 * 0.4], [0.3, 0.27, 1.33]], 0.018, { tubular: 40, radial: 14 }), M.iron)); });
    bank.add(mesh(rbox(0.2, 0.012, 0.52, 0.006), M.shield, { pos: [0.2, 0.3, zc] }));
    // oil filler cap on driver bank
    if (side > 0) { bank.add(mesh(cyl(0.028, 0.028, 0.02, 40), M.black, { pos: [0.05, 0.405, zc + 0.22] })); bank.add(mesh(rbox(0.04, 0.012, 0.008, 0.004), M.black, { pos: [0.05, 0.418, zc + 0.22] })); }
    eng.add(bank); banks.push({ side, bank, coils });
  }
  // ---------- v7 intake: sand-cast plenum, eight curved runners onto the heads, throttle linkage (the 'V8' box is gone)
  intake(eng, B, CYL_Z, BANK_OFFSET); dipstick(eng, B);
  // throttle body + electronic actuator at the front
  const tb = new THREE.Group(); tb.position.set(0, 0.99, 1.83); eng.add(tb);
  tb.add(mesh(cyl(0.048, 0.048, 0.07, 48).rotateX(Math.PI / 2), M.alu));
  tb.add(mesh(torus(0.04, 0.008, 12, 48), M.metal, { pos: [0, 0, 0.036] }));
  tb.add(mesh(rbox(0.07, 0.06, 0.06, 0.012), M.black, { pos: [0.07, 0, 0] }));
  tb.add(mesh(rbox(0.024, 0.016, 0.02, 0.004), M.connector, { pos: [0.1, 0.02, -0.01] }));
  root.userData.throttleBody = tb;
  // ---------- turbos + polished charge pipes
  const turbos = [];
  for (const side of [1, -1]) {
    const t = new THREE.Group(); t.position.set(side * 0.43, 0.6, 1.36); eng.add(t); turbos.push(t);
    const volute = torus(0.055, 0.03, 16, 48, TAU * 0.9); t.add(mesh(volute, M.alu, { rot: [0, Math.PI / 2, 0], pos: [0, 0, 0.06] }));
    t.add(mesh(cyl(0.05, 0.05, 0.06, 40).rotateX(Math.PI / 2), M.alu, { pos: [0, 0, 0.06] }));
    t.add(mesh(torus(0.05, 0.026, 16, 48, TAU * 0.9), M.iron, { rot: [0, Math.PI / 2, 0], pos: [0, 0, -0.06] }));
    t.add(mesh(cyl(0.032, 0.032, 0.08, 32).rotateX(Math.PI / 2), M.metal));
    t.add(mesh(cyl(0.035, 0.035, 0.05, 40).rotateX(Math.PI / 2), M.alu, { pos: [0, 0, 0.12] }));
    t.add(mesh(lathe([[0.075, -0.05], [0.09, 0.0], [0.08, 0.06], [0.05, 0.09]], 48).rotateX(-Math.PI / 2), M.shield, { pos: [0, 0, -0.08] }));
    // charge pipe: compressor outlet -> up the side -> front -> throttle body
    const pts = [[side * 0.43, 0.66, 1.43], [side * 0.47, 0.8, 1.58], [side * 0.44, 0.97, 1.74], [side * 0.24, 1.02, 1.88], [side * 0.06, 0.99, 1.9]];
    eng.add(mesh(tube(pts, 0.032, { tubular: 120, radial: 28 }), M.pipe));
    for (const u of [0.18, 0.62]) { const c = curve(pts); const p = c.getPointAt(u); const tg = c.getTangentAt(u); const r = mesh(clampRing(0.035, 0.012), M.metal); r.position.copy(p); r.quaternion.setFromUnitVectors(V3(0, 1, 0), tg); eng.add(r); }
    const cp = curve(pts); const p0 = cp.getPointAt(0.4), tg0 = cp.getTangentAt(0.4); const coup = mesh(cyl(0.036, 0.036, 0.06, 32), M.hose); coup.position.copy(p0); coup.quaternion.setFromUnitVectors(V3(0, 1, 0), tg0); eng.add(coup);
  }
  // intake (air filter box + ribbed hose) passenger side front
  eng.add(mesh(rbox(0.26, 0.16, 0.32, 0.04), M.black, { pos: [-0.5, 0.98, 1.95] }));
  eng.add(mesh(rbox(0.27, 0.02, 0.33, 0.01), M.satin, { pos: [-0.5, 1.065, 1.95] }));
  eng.add(mesh(tube([[-0.46, 0.92, 1.8], [-0.5, 0.8, 1.6], [-0.48, 0.66, 1.52]], ribbed(0.036, 0.004, 22), { tubular: 120, radial: 24 }), M.hose));
  // ---------- front accessory drive
  const fad = new THREE.Group(); fad.position.z = 1.875; eng.add(fad);
  const P = [
    { name: 'crank', x: 0, y: 0.62, r: 0.095, ratio: 1 },
    { name: 'ac', x: -0.26, y: 0.6, r: 0.058, ratio: 0.095 / 0.058 },
    { name: 'idler', x: -0.16, y: 0.9, r: 0.036, ratio: 0.095 / 0.036 },
    { name: 'water', x: 0, y: 0.94, r: 0.06, ratio: 0.095 / 0.06 },
    { name: 'tension', x: 0.15, y: 0.92, r: 0.036, ratio: 0.095 / 0.036 },
    { name: 'alt', x: 0.27, y: 0.72, r: 0.034, ratio: 0.095 / 0.034 },
  ];
  const pulleys = [];
  P.forEach((p) => { const g = pulley(p.r, 0.028, p.r > 0.05 ? 6 : 4, p.name === 'crank' ? M.metal : p.name === 'idler' || p.name === 'tension' ? M.satin : M.alu); g.position.set(p.x, p.y, 0); fad.add(g); pulleys.push({ g, ratio: p.ratio }); });
  // crank damper rubber ring + outer ring
  fad.add(mesh(cyl(0.108, 0.108, 0.02, 64).rotateX(Math.PI / 2), mat.rubber(0x0c0c0c, 0.8), { pos: [0, 0.62, -0.03] }));
  // alternator body + AC compressor body
  const alt = mesh(cyl(0.075, 0.075, 0.15, 40).rotateX(Math.PI / 2), M.alu, { pos: [0.27, 0.72, -0.1] }); fad.add(alt);
  for (let i = 0; i < 16; i++) { const a = i * TAU / 16; fad.add(mesh(box(0.006, 0.02, 0.12), M.satin, { pos: [0.27 + Math.cos(a) * 0.072, 0.72 + Math.sin(a) * 0.072, -0.1], rot: [0, 0, a] })); }
  fad.add(mesh(cyl(0.07, 0.07, 0.16, 40).rotateX(Math.PI / 2), M.alu, { pos: [-0.26, 0.6, -0.11] }));
  const hullOrder = ['crank', 'alt', 'tension', 'water', 'idler', 'ac'].map((n) => P.find((p) => p.name === n));
  const beltPts = beltPath(hullOrder.map((p) => ({ x: p.x, y: p.y, r: p.r + 0.0015 })));
  const ribN = tex.fabric(256, 32).normal.clone(); ribN.repeat.set(1, 1);
  const beltMat = new THREE.MeshStandardMaterial({ color: 0x0e0e0f, roughness: 0.75, normalMap: ribN, normalScale: new THREE.Vector2(0.5, 0.5) });
  fad.add(mesh(ribbon(beltPts, 0.024, 0.006), beltMat));
  root.userData.belt = beltMat; root.userData.pulleys = pulleys;
  // ---------- radiator, shroud, fan
  const rad = new THREE.Group(); rad.position.set(0, 0.82, 2.13); root.add(rad); root.userData.radiator = rad;
  rad.add(mesh(rbox(1.0, 0.56, 0.05, 0.01), M.satin));
  const finTex = tex.honeycomb(256, 30); const fm = new THREE.MeshStandardMaterial({ color: 0x2a2c2f, metalness: 0.7, roughness: 0.5, normalMap: finTex.normal, normalScale: new THREE.Vector2(1.5, 1.5) });
  fm.normalMap = fm.normalMap.clone(); fm.normalMap.repeat.set(12, 7); fm.normalScale.set(0.7, 0.7); fm.normalMap.anisotropy = 8;
  rad.add(mesh(new THREE.PlaneGeometry(0.92, 0.48), fm, { pos: [0, 0, -0.026] }));
  rad.add(mesh(lathe([[0.25, -0.08], [0.25, 0.0], [0.4, 0.04]], 48).rotateX(-Math.PI / 2), M.black, { pos: [0, 0, -0.05] }));
  const fan = new THREE.Group(); fan.position.set(0, 0, -0.1); rad.add(fan);
  fan.add(mesh(cyl(0.05, 0.05, 0.04, 32).rotateX(Math.PI / 2), M.black));
  for (let i = 0; i < 9; i++) { const b = mesh(rbox(0.19, 0.05, 0.005, 0.003), M.black, { pos: [Math.cos(i * TAU / 9) * 0.14, Math.sin(i * TAU / 9) * 0.14, 0], rot: [0.5, 0, i * TAU / 9] }); fan.add(b); }
  root.userData.fan = fan;
  // ---------- bay structure: inner fenders, strut towers, firewall, cowl
  for (const side of [1, -1]) {
    root.add(mesh(rbox(0.04, 0.7, 1.2, 0.02), M.bay, { pos: [side * 0.74, 0.84, 1.6] }));
    const tower = lathe([[0.066, 0], [0.064, 0.17], [0.058, 0.2], [0.042, 0.214], [0.001, 0.215]], 64); root.add(mesh(tower, M.turret, { pos: [side * 0.64, 0.96, 1.42] }));
    root.add(mesh(torus(0.067, 0.004, 8, 64), mat.matte(0x8c867a, 0.85), { pos: [side * 0.64, 0.962, 1.42], rot: [Math.PI / 2, 0, 0] })); // seam sealer bead
    root.add(mesh(cyl(0.032, 0.036, 0.022, 32), mat.rubber(0x0c0c0c, 0.85), { pos: [side * 0.64, 1.186, 1.42] }));
    for (let i = 0; i < 3; i++) { const a = i * TAU / 3 + 0.4; root.add(mesh(rbox(0.008, 0.12, 0.02, 0.004), M.turret, { pos: [side * 0.64 + Math.cos(a) * 0.066, 1.03, 1.42 + Math.sin(a) * 0.066], rot: [0, -a, 0] })); } // stamped stiffening ribs
    for (let i = 0; i < 3; i++) { const a = i * TAU / 3; root.add(mesh(hexBolt(0.0075, 0.008), M.metal, { pos: [side * 0.64 + Math.cos(a) * 0.05, 1.178, 1.42 + Math.sin(a) * 0.05] })); }
    root.add(mesh(hexBolt(0.012, 0.012), B.zinc, { pos: [side * 0.64, 1.208, 1.42] })); root.add(mesh(cyl(0.004, 0.004, 0.03, 8), B.zinc, { pos: [side * 0.64, 1.215, 1.42] }));
  }
  root.add(mesh(rbox(1.5, 0.6, 0.05, 0.02), M.bay, { pos: [0, 0.9, 0.99] }));
  // body frame around the open bay + raised hood (cinematic: we see the engine like a mechanic does)
  const paint = mat.paint(0x2a2d32, { rough: 0.34, metal: 0.62 });
  for (const side of [1, -1]) {
    root.add(mesh(rbox(0.25, 0.06, 1.38, 0.025), paint, { pos: [side * 0.84, 1.17, 1.62] }));
    root.add(mesh(rbox(0.04, 0.72, 1.36, 0.02), paint, { pos: [side * 0.95, 0.84, 1.62] }));
  }
  root.add(mesh(rbox(1.92, 0.08, 0.2, 0.03), paint, { pos: [0, 1.16, 2.24] }));
  const frontPanel = mesh(rbox(1.92, 0.7, 0.06, 0.03), paint, { pos: [0, 0.82, 2.32] }); root.add(frontPanel); root.userData.frontPanel = frontPanel;
  const hood = new THREE.Group(); hood.position.set(0, 1.235, 0.96); hood.rotation.x = -1.15; root.add(hood); root.userData.hood = hood;
  hood.add(mesh(rbox(1.84, 0.035, 1.34, 0.016, 4), paint, { pos: [0, 0, 0.67] }));
  hood.add(mesh(rbox(1.6, 0.02, 1.1, 0.01), mat.fabric(0x2c2c2e, 8), { pos: [0, -0.025, 0.66] }));
  for (const s of [1, -1]) root.add(mesh(cyl(0.008, 0.008, 0.62, 12), M.metal, { pos: [s * 0.78, 1.42, 1.2], rot: [0.55, 0, 0] }));
  root.add(mesh(rbox(1.5, 0.5, 0.03, 0.01), mat.fabric(0x141414, 6), { pos: [0, 0.88, 1.025] }));
  root.add(mesh(rbox(1.7, 0.06, 0.16, 0.02), M.black, { pos: [0, 1.18, 1.02] }));
  // battery, ECU, reservoirs, fuse box
  const batt = group([mesh(rbox(0.26, 0.19, 0.17, 0.012), M.black), mesh(rbox(0.04, 0.03, 0.04, 0.006), mat.matte(0x9a1010, 0.5), { pos: [0.09, 0.105, 0.05] }), mesh(rbox(0.04, 0.03, 0.04, 0.006), M.black, { pos: [-0.09, 0.105, 0.05] })], { pos: [0.55, 0.88, 1.2] });
  root.add(batt);
  const ecuAlu = mat.castAlu(0x5f6266, 2); // cast, dusty housing (no mirror-bright fins)
  const ecu = group([mesh(rbox(0.2, 0.04, 0.16, 0.008), ecuAlu)], { pos: [0.69, 1.1, 1.1], rot: [0, 0, 1.2] });
  for (let i = 0; i < 10; i++) ecu.add(mesh(box(0.004, 0.012, 0.15), ecuAlu, { pos: [-0.09 + i * 0.02, 0.026, 0] }));
  ecu.add(mesh(rbox(0.06, 0.03, 0.04, 0.006), M.connector, { pos: [-0.1, 0.0, 0.05] }));
  root.add(ecu); root.userData.ecu = ecu;
  const tank = B.translucent(0xe4dfd2, 0.86); tank.userData.grimeK = 0.4;
  root.add(mesh(rbox(0.16, 0.14, 0.12, 0.03), tank, { pos: [-0.55, 1.02, 1.12] }));
  for (const [dz, rx] of [[0.0605, 0], [-0.0605, Math.PI]]) root.add(mesh(new THREE.PlaneGeometry(0.13, 0.115), coolantLabel(), { pos: [-0.55, 1.015, 1.12 + dz], rot: [0, rx, 0], cast: false }));
  root.add(mesh(cyl(0.035, 0.035, 0.03, 32), mat.matte(0xd8b018, 0.45), { pos: [-0.55, 1.105, 1.12] }));
  root.add(mesh(rbox(0.18, 0.08, 0.14, 0.02), M.black, { pos: [-0.5, 1.05, 1.32] }));
  root.add(mesh(new THREE.PlaneGeometry(0.2, 0.1), batteryLabel(), { pos: [0.55, 0.88 + 0.0955, 1.2 - 0.02], rot: [-Math.PI / 2, 0, 0], cast: false }));
  root.add(mesh(new THREE.PlaneGeometry(0.16, 0.08), warnSticker(), { pos: [0.3, 1.2105, 1.02], rot: [-Math.PI / 2, 0, 0], cast: false }));
  root.add(mesh(new THREE.PlaneGeometry(0.2, 0.1), emissionLabel(), { pos: [-0.25, 1.2105, 1.03], rot: [-Math.PI / 2, 0, 0], cast: false }));
  // ---------- fuel system: stainless rails + feed line to the firewall
  const rails = [];
  for (const side of [1, -1]) {
    const x = side * 0.128, y = 0.915, zo = side > 0 ? 0 : BANK_OFFSET;
    const railPts = [[x, y, 1.14 + zo], [x, y, 1.62 + zo]];
    eng.add(mesh(tube(railPts, 0.011, { tubular: 40, radial: 20 }), M.steel));
    CYL_Z.forEach((z) => { const inj = group([mesh(cyl(0.014, 0.014, 0.03, 24), M.steel), mesh(cyl(0.008, 0.01, 0.05, 20), M.black, { pos: [0, -0.035, 0] })], { pos: [x + side * 0.01, y - 0.015, z + zo], rot: [0, 0, side * 0.6] }); eng.add(inj); });
    rails.push(railPts);
  }
  eng.add(mesh(cyl(0.035, 0.035, 0.07, 32), M.alu, { pos: [0.05, 0.96, 1.07] }));
  const feed = curve([[0.128, 0.915, 1.14], [0.13, 0.915, 1.1], [0.17, 0.93, 1.06], [0.24, 0.945, 1.03], [0.3, 0.95, 1.0]]);
  root.add(mesh(tube(feed, 0.0065, { tubular: 80, radial: 16 }), (() => { const m = mat.brushed(0x5e6266, 30, 1); m.roughness = 0.5; return m; })())); // brushed stainless, dirty (darker: it read as a glowing white hose)
  root.add(mesh(hexBolt(0.016, 0.02), M.steel, { pos: [0.3, 0.95, 0.99], rot: [Math.PI / 2, 0, 0] }));
  { // rubber grommet sleeve where the feed line passes the firewall (follows the line, no flat disc cutting through it)
    const pts = []; for (let i = 0; i <= 12; i++) pts.push(feed.getPointAt(0.9 + 0.1 * i / 12));
    root.add(mesh(tube(curve(pts.map((v) => [v.x, v.y, v.z])), 0.0105, { tubular: 24, radial: 20 }), mat.rubber(0x0c0c0c, 0.7))); }
  root.userData.fuelLine = feed; root.userData.rails = rails;
  bayHardware(root, eng, B, M, flex);
  root.userData.banks = banks; root.userData.eng = eng; root.userData.turbos = turbos;
  // main harness from firewall grommet -> ECU -> along the driver bank coil rail
  root.add(mesh(cyl(0.025, 0.025, 0.02, 24).rotateX(Math.PI / 2), mat.rubber(0x0a0a0a), { pos: [0.36, 1.05, 1.0] }));
  return root;
}

// world position of a coil (driver bank = +X side) for cylinder i (0 = rear)
export function coilWorld(bay, i, side = 1) { const b = bay.userData.banks.find((b) => b.side === side); const v = new THREE.Vector3(); b.coils[i].getWorldPosition(v); return v; }

export function updateEngine(bay, { crank = 0, rpm = 0, t = 0, roll = 0, buzz = [0, 0] }) {
  const u = bay.userData;
  u.pulleys.forEach((p) => { p.g.rotation.z = -crank * p.ratio; });
  u.fan.rotation.z = -crank * 1.3;
  // v7: the engine rocks on its mounts about the crank axis (torque reaction), plus firing-pulse buzz (blurred by the temporal samples)
  const th = roll * Math.PI / 180; u.eng.rotation.z = th;
  u.eng.position.set(Math.sin(th) * CRANK.y + buzz[0], CRANK.y * (1 - Math.cos(th)) + buzz[1], 0);
  if (u.flex) u.flex.forEach((f) => f(u.eng));
  const ds = u.eng.userData.dipstick; if (ds) { const a = Math.min(1, Math.abs(roll) / 0.3 + (rpm > 0 ? 0.4 : 0)); ds.rotation.x = 0.05 * a * Math.sin(t * TAU * 14.0); ds.rotation.z = 0.04 * a * Math.sin(t * TAU * 16.5 + 1.0); }
}
