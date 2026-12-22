// v7 engine bay detail: everything a real bay carries around the engine, so the engine no longer floats in an
// empty tub (Fable: block + accessories must fill ~80 % of the bay width). Rubber hoses between the engine (which
// rocks on its mounts) and the body bend with it: their vertices blend from the body end to the engine end.
import * as THREE from 'three';
import { mat } from '../../engine/materials.js';
import { mesh, group, rbox, box, cyl, lathe, extrude, torus, tube, curve, ribbed, hexBolt, clampRing, instanced, V3, loft, superSection } from '../../engine/geometry.js';
import { normalFromHeight, canvasTex } from '../../engine/textures.js';
import { TAU, rng } from '../../engine/math.js';

// ---------------------------------------------------------------- materials
export function bayMats(hasPhoto, dress) {
  const epdm = mat.hose(0x0d0d0e); epdm.roughness = 0.86; epdm.clearcoat = 0; epdm.sheen = 0; // EPDM rubber: dead matte
  const dimple = (() => { const N = 256, h = new Float32Array(N * N); const r = rng(5);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const cx = (x % 16) - 8 + (Math.floor(y / 16) % 2) * 8, cy = (y % 16) - 8; const d = Math.hypot(((cx + 24) % 16) - 8, cy); h[y * N + x] = Math.max(0, 1 - d / 6.5) ** 1.5 + 0.04 * r(); }
    return normalFromHeight(h, N, 3.2, [6, 6]); })();
  const shield = new THREE.MeshPhysicalMaterial({ color: 0x6e655a, metalness: 0.85, roughness: 0.46, normalMap: dimple, normalScale: new THREE.Vector2(0.9, 0.9) }); shield.userData.grimeK = 0.6; // stamped, heat-tinted steel
  const crackle = (() => { const N = 256, h = new Float32Array(N * N); const r = rng(9); for (let i = 0; i < N * N; i++) h[i] = r(); // crackle-black valve-cover finish
    for (let k = 0; k < 2; k++) { const o = h.slice(); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += o[((y + j + N) % N) * N + ((x + i + N) % N)]; h[y * N + x] = s / 9; } }
    const m = new THREE.MeshPhysicalMaterial({ color: 0x141414, metalness: 0.2, roughness: 0.62, normalMap: normalFromHeight(h, N, 9, [10, 10]), normalScale: new THREE.Vector2(1, 1) }); m.userData.grimeK = 0.5; return m; })();
  const castPlenum = mat.castAlu(0x6c6e70, 10); castPlenum.roughness = 0.6; castPlenum.metalness = 0.75; if (castPlenum.normalScale) castPlenum.normalScale.set(0.9, 0.9); /* v10 (AD #1): darker sand casting, roughness map kept (it read as chalk) */ castPlenum.userData.grimeK = 0.7; // sand-cast aluminium
  const powder = new THREE.MeshPhysicalMaterial({ color: 0x17181b, metalness: 0.35, roughness: 0.52, clearcoat: 0.2, clearcoatRoughness: 0.5 }); // satin-black powder-coated charge pipes
  const steelLine = mat.matte(0x3e4246, 0.5, 0.6); // dull, dirty brake lines (bright ones read as white wires)
  const translucent = (color, opacity = 0.75) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, metalness: 0, transparent: true, opacity, depthWrite: true });
  const coilPl = new THREE.MeshPhysicalMaterial({ color: 0x18181a, roughness: 0.42, metalness: 0, clearcoat: 0 }); // moulded PBT: smooth, satin
  const zincY = new THREE.MeshPhysicalMaterial({ color: 0xb59f62, metalness: 0.85, roughness: 0.4 }); // yellow-passivated zinc fasteners
  return { epdm, shield, crackle, castPlenum, powder, steelLine, translucent, coilPl, zincY, red: mat.matte(0x8a1410, 0.55), yellow: mat.matte(0xd8b018, 0.45), black: mat.blackPlastic(0.62, 0x111112), zinc: (() => { const m = mat.machined(0x8e908e); m.roughness = 0.48; return m; })() };
}

// ---------------------------------------------------------------- flexible hose between body and engine
// pts: body end first, engine end last (bay coordinates). Returns the mesh; register its updater in bay.userData.flex.
export function flexHose(root, flexList, pts, r, m, { engineEnd = 1, tubular = 64, radial = 14, clamps = true } = {}) {
  const g = tube(pts, r, { tubular, radial }); const P = g.attributes.position; const base = Float32Array.from(P.array);
  const w = new Float32Array(P.count); for (let k = 0; k < P.count; k++) { const i = Math.min(tubular, Math.floor(k / (radial + 1))); const t = i / tubular; const s = engineEnd ? t : 1 - t; w[k] = s * s * (3 - 2 * s); }
  const hm = mesh(g, m); root.add(hm);
  const M = new THREE.Matrix4(), v = new THREE.Vector3();
  flexList.push((eng) => { eng.updateMatrix(); M.copy(eng.matrix); for (let k = 0; k < P.count; k++) { v.set(base[k * 3], base[k * 3 + 1], base[k * 3 + 2]); const x = v.x, y = v.y, z = v.z; v.applyMatrix4(M);
    P.array[k * 3] = x + (v.x - x) * w[k]; P.array[k * 3 + 1] = y + (v.y - y) * w[k]; P.array[k * 3 + 2] = z + (v.z - z) * w[k]; } P.needsUpdate = true; });
  if (clamps) { const c = curve(pts); r = typeof r === 'function' ? r(0.5) : r; for (const [u, onEng] of [[0.04, !engineEnd], [0.96, !!engineEnd]]) { const p = c.getPointAt(u), tg = c.getTangentAt(u); const cr = mesh(clampRing(r + 0.0012, Math.max(0.006, r * 0.45)), mat.machined(0xa8aaac)); cr.position.copy(p); cr.quaternion.setFromUnitVectors(V3(0, 1, 0), tg);
    if (onEng) { cr.userData.engLocal = true; } root.add(cr); if (onEng) flexList.push((eng) => { cr.position.copy(p).applyMatrix4(eng.matrix); }); } }
  return hm;
}

// v10 (Fable C1, AD #1): runner materials: brushed mild-steel tube, machined flange, TIG bead with ripple normals, heat tint
const RUN = (() => {
  const steel = mat.brushed(0x7d8084, 2, 8); steel.roughness = 0.42; steel.metalness = 0.9; steel.userData.grimeK = 0.5;
  const flange = mat.brushed(0x8a8d90, 3, 3); flange.roughness = 0.34;
  const gasket = new THREE.MeshStandardMaterial({ color: 0x3b3631, roughness: 0.9 }); gasket.userData.noWear = true;
  const N = 256, d = new Uint8Array(N * 16 * 4); for (let y = 0; y < 16; y++) for (let x = 0; x < N; x++) { const a = Math.cos((x / N) * Math.PI * 2 * 70) * 0.7, b = Math.cos((y / 16) * Math.PI) * 0.5; const l = Math.hypot(a, b, 1); const k = (y * N + x) * 4; d[k] = 128 + 127 * a / l; d[k + 1] = 128 + 127 * b / l; d[k + 2] = 128 + 127 / l; d[k + 3] = 255; }
  const rip = new THREE.DataTexture(d, N, 16, THREE.RGBAFormat); rip.wrapS = rip.wrapT = THREE.RepeatWrapping; rip.needsUpdate = true;
  const bead = new THREE.MeshStandardMaterial({ color: 0x8c8378, metalness: 0.85, roughness: 0.38, normalMap: rip, normalScale: new THREE.Vector2(1.6, 1.6) }); bead.userData.noWear = true;
  const tint = new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.36, transparent: true, side: THREE.DoubleSide, depthWrite: false,
    map: canvasTex(8, 128, (c, w, h) => { const gr = c.createLinearGradient(0, h, 0, 0); [[0, 'rgba(196,166,96,1)'], [0.2, 'rgba(160,98,58,1)'], [0.38, 'rgba(104,62,110,0.95)'], [0.55, 'rgba(62,92,140,0.8)'], [0.78, 'rgba(120,124,128,0.35)'], [1, 'rgba(125,128,132,0)']].forEach(([o, col]) => gr.addColorStop(o, col)); c.fillStyle = gr; c.fillRect(0, 0, w, h); }) });
  tint.userData.noWear = true; return { steel, flange, gasket, bead, tint };
})();
// ---------------------------------------------------------------- the plenum + runners that replace the "V8 box"
export function intake(eng, B, CYL_Z, BANK_OFFSET) {
  const g = new THREE.Group(); eng.add(g);
  // plenum: a long cast chamber with rounded ends, cast ribs across the top and a parting line along its flank
  const zs = [1.13, 1.16, 1.22, 1.42, 1.62, 1.7, 1.74];
  const sec = zs.map((z, i) => { const end = i === 0 || i === zs.length - 1 ? 0.62 : i === 1 || i === zs.length - 2 ? 0.92 : 1; return superSection(z, 0.088 * end, 0.058 * end, 2.8, 48, { yOff: 0.985 }); });
  g.add(mesh(loft(sec), B.castPlenum));
  for (let i = 0; i < 7; i++) { const z = 1.2 + i * 0.075; g.add(mesh(rbox(0.12, 0.016, 0.009, 0.0045, 4), B.castPlenum, { pos: [0, 1.036, z] })); } // ribs sunk into the top, ending inside the surface
  g.add(mesh(cyl(0.014, 0.016, 0.014, 24), B.castPlenum, { pos: [0.03, 1.045, 1.66] })); g.add(mesh(rbox(0.03, 0.016, 0.022, 0.004), B.black, { pos: [0.03, 1.058, 1.66] })); // MAP sensor on its boss
  for (const [x, z] of [[-0.05, 1.3], [0.05, 1.55], [-0.04, 1.6]]) g.add(mesh(hexBolt(0.0055, 0.006), B.zincY, { pos: [x, 1.04, z] }));
  for (const s of [1, -1]) g.add(mesh(rbox(0.004, 0.006, 0.5, 0.002), B.castPlenum, { pos: [s * 0.086, 0.985, 1.43] })); // parting line flash
  // eight runners curving out and down onto the inner face of each head, with port flanges and studs
  for (const side of [1, -1]) CYL_Z.forEach((z0, i) => { const z = z0 + (side > 0 ? 0 : BANK_OFFSET) + 0.03;
    const pts = [[side * 0.06, 1.0, z], [side * 0.115, 1.0, z], [side * 0.15, 0.965, z], [side * 0.158, 0.92, z]];
    g.add(mesh(tube(pts, 0.019, { tubular: 40, radial: 24 }), RUN.steel)); /* v10: mandrel-bent steel runners, TIG-welded at both ends */
    const fl = mesh(rbox(0.05, 0.008, 0.044, 0.004), RUN.flange, { pos: [side * 0.158, 0.912, z] }); g.add(fl);
    g.add(mesh(rbox(0.053, 0.0016, 0.047, 0.002), RUN.gasket, { pos: [side * 0.158, 0.9072, z], cast: false })); // fibre gasket proud of the flange edge
    g.add(mesh(new THREE.TorusGeometry(0.0196, 0.0028, 10, 48).rotateX(Math.PI / 2), RUN.bead, { pos: [side * 0.158, 0.9185, z] })); // fillet bead tube-to-flange
    g.add(mesh(new THREE.CylinderGeometry(0.01915, 0.01915, 0.026, 32, 1, true), RUN.tint, { pos: [side * 0.158, 0.933, z], cast: false })); // heat tint band above it
    g.add(mesh(new THREE.TorusGeometry(0.0196, 0.0026, 10, 48).rotateY(Math.PI / 2), RUN.bead, { pos: [side * 0.062, 1.0, z] })); // bead where the runner meets the plenum
    g.add(mesh(new THREE.CylinderGeometry(0.01915, 0.01915, 0.022, 32, 1, true).rotateZ(Math.PI / 2), RUN.tint, { pos: [side * 0.076, 1.0, z], cast: false }));
    for (const dz of [-0.016, 0.016]) g.add(mesh(hexBolt(0.0045, 0.004), B.zinc, { pos: [side * 0.175, 0.918, z + dz] })); });
  // throttle body linkage: cable sector, cable to the firewall, return spring
  const tb = new THREE.Group(); tb.position.set(0, 0.99, 1.83); g.add(tb);
  tb.add(mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.006, 32, 1, false, 0, Math.PI * 0.8).rotateZ(Math.PI / 2), B.zinc, { pos: [-0.052, 0.0, 0.0] }));
  { const pts = []; for (let i = 0; i <= 120; i++) { const a = i / 120 * TAU * 9; pts.push([-0.062, 0.018 + Math.cos(a) * 0.005, -0.03 + i / 120 * 0.04 + Math.sin(a) * 0.005 * 0]); }
    tb.add(mesh(tube(pts.map(([x, y, z], i) => [x + Math.sin(i / 120 * TAU * 9) * 0.005, y, z]), 0.0011, { tubular: 400, radial: 6 }), B.zinc)); }
  return g;
}

// ---------------------------------------------------------------- coil-on-plug: moulded body, flange with two bolts, 3-pin connector with lock tab
export function coil(B) {
  const g = new THREE.Group(); const body = B.coilPl;
  g.add(mesh(rbox(0.046, 0.04, 0.07, 0.01, 4), body));
  g.add(mesh(rbox(0.07, 0.006, 0.03, 0.003), body, { pos: [0.005, -0.018, -0.008] })); // flange
  for (const x of [-0.022, 0.032]) g.add(mesh(hexBolt(0.0048, 0.005), B.zincY, { pos: [x, -0.013, -0.008] }));
  g.add(mesh(rbox(0.026, 0.018, 0.022, 0.004), body, { pos: [-0.03, 0.006, 0.018] })); // connector socket
  g.add(mesh(rbox(0.024, 0.016, 0.02, 0.004), mat.blackPlastic(0.5, 0x262628), { pos: [-0.046, 0.008, 0.018] })); // plug
  g.add(mesh(rbox(0.012, 0.004, 0.012, 0.0015), mat.blackPlastic(0.5, 0x262628), { pos: [-0.046, 0.018, 0.018] })); // lock tab
  g.add(mesh(rbox(0.0465, 0.001, 0.0705, 0.0005), mat.matte(0x1d1d1e, 0.6), { pos: [0, 0.0, 0] })); // mould seam
  return g;
}

// ---------------------------------------------------------------- body-mounted hardware around the engine
export function bayHardware(root, eng, B, M, flex) {
  const add = (o) => (root.add(o), o);
  // brake servo + master cylinder + reservoir on the driver-side firewall
  const servo = new THREE.Group(); servo.position.set(0.47, 0.96, 1.09); add(servo);
  servo.add(mesh(lathe([[0.001, 0], [0.105, 0.0], [0.116, 0.02], [0.118, 0.06], [0.11, 0.09], [0.06, 0.105], [0.001, 0.106]], 64).rotateX(Math.PI / 2), mat.paint(0x1b1c1e, { flake: false, rough: 0.5, metal: 0.5 })));
  servo.add(mesh(cyl(0.024, 0.026, 0.16, 32).rotateX(Math.PI / 2), mat.castAlu(0x8e9296, 2), { pos: [0, 0.0, 0.18] }));
  servo.add(mesh(rbox(0.09, 0.06, 0.07, 0.012), B.translucent(0x8f8466, 0.9), { pos: [0, 0.05, 0.17] })); servo.add(mesh(cyl(0.022, 0.022, 0.018, 24), B.black, { pos: [0, 0.088, 0.17] }));
  servo.add(mesh(rbox(0.088, 0.002, 0.068, 0.002), mat.matte(0x6a5a2a, 0.5), { pos: [0, 0.058, 0.17] })); // fluid level
  // ABS hydraulic block on the inner fender with its steel lines
  const abs = new THREE.Group(); abs.position.set(0.6, 0.92, 1.5); add(abs);
  abs.add(mesh(rbox(0.1, 0.07, 0.08, 0.006), mat.castAlu(0x8a8e92, 2))); abs.add(mesh(rbox(0.09, 0.05, 0.05, 0.01), B.black, { pos: [0, 0.0, -0.06] }));
  for (let i = 0; i < 4; i++) add(mesh(tube([[0.56 + i * 0.015, 0.955, 1.5], [0.55 + i * 0.012, 1.0, 1.4], [0.5, 1.02 - i * 0.012, 1.2], [0.48, 0.99 - i * 0.01, 1.27 + 0.0]], 0.0028, { tubular: 50, radial: 6 }), B.steelLine));
  // wiper motor + linkage on the cowl
  const wm = new THREE.Group(); wm.position.set(-0.3, 1.12, 1.03); add(wm);
  wm.add(mesh(cyl(0.035, 0.035, 0.11, 32).rotateZ(Math.PI / 2), B.black)); wm.add(mesh(rbox(0.07, 0.06, 0.05, 0.01), mat.castAlu(0x7c8084, 2), { pos: [0.08, 0.0, 0.0] }));
  wm.add(mesh(rbox(0.4, 0.012, 0.012, 0.004), B.zinc, { pos: [0.3, 0.03, 0.0] }));
  // fuse / relay box (passenger inner fender) with lid, latch and loom
  const fb = new THREE.Group(); fb.position.set(-0.6, 1.0, 1.55); add(fb);
  fb.add(mesh(rbox(0.14, 0.09, 0.2, 0.012), B.black)); fb.add(mesh(rbox(0.145, 0.012, 0.205, 0.008), mat.blackPlastic(0.55, 0x19191b), { pos: [0, 0.05, 0] }));
  fb.add(mesh(rbox(0.03, 0.02, 0.008, 0.003), mat.blackPlastic(0.55, 0x19191b), { pos: [0, 0.04, -0.104] }));
  // washer bottle (blue fluid), front driver corner
  const wb = new THREE.Group(); wb.position.set(0.6, 0.93, 1.98); add(wb);
  wb.add(mesh(rbox(0.16, 0.2, 0.14, 0.03), B.translucent(0xd9dde0, 0.55))); wb.add(mesh(rbox(0.15, 0.12, 0.13, 0.025), B.translucent(0x2b6cd0, 0.75), { pos: [0, -0.035, 0] }));
  wb.add(mesh(cyl(0.022, 0.022, 0.03, 24), mat.matte(0x1f5fc2, 0.5), { pos: [-0.03, 0.115, 0] }));
  // bonnet latch + striker on the slam panel
  add(mesh(rbox(0.08, 0.05, 0.05, 0.008), B.black, { pos: [0, 1.12, 2.2] })); add(mesh(rbox(0.02, 0.06, 0.012, 0.004), B.zinc, { pos: [0.02, 1.15, 2.18] }));
  // inner-fender stamping ribs + a harness clipped along the driver fender
  for (const s of [1, -1]) for (let i = 0; i < 3; i++) add(mesh(rbox(0.012, 0.36, 0.03, 0.01), M.bay, { pos: [s * 0.72, 0.84, 1.3 + i * 0.3] }));
  add(mesh(tube([[0.7, 1.05, 1.15], [0.7, 1.06, 1.5], [0.69, 1.04, 1.85], [0.62, 1.0, 1.98]], 0.009, { tubular: 60, radial: 10 }), mat.blackPlastic(0.45, 0x111113)));
  for (const z of [1.3, 1.6, 1.85]) add(mesh(rbox(0.02, 0.016, 0.012, 0.004), B.black, { pos: [0.705, 1.055, z] }));
  // battery cables: red + to the starter (rides on the engine), black - to the body
  flexHose(root, flex, [[0.62, 0.99, 1.24], [0.62, 0.9, 1.36], [0.48, 0.66, 1.4], [0.24, 0.5, 1.3]], 0.008, B.red, { engineEnd: 1, clamps: false });
  add(mesh(tube([[0.48, 0.99, 1.24], [0.46, 0.96, 1.33], [0.62, 0.86, 1.4], [0.7, 0.84, 1.42]], 0.007, { tubular: 40, radial: 10 }), B.black));
  // radiator hoses (38 mm) and heater hoses (16 mm): EPDM, worm clamps, they bend with the engine
  flexHose(root, flex, [[-0.32, 1.0, 2.1], [-0.25, 1.02, 1.98], [-0.12, 1.02, 1.92], [-0.03, 0.995, 1.88]], 0.019, B.epdm, { engineEnd: 1 });
  flexHose(root, flex, [[0.33, 0.62, 2.1], [0.28, 0.6, 1.98], [0.12, 0.7, 1.93], [0.04, 0.84, 1.9]], 0.019, B.epdm, { engineEnd: 1 });
  flexHose(root, flex, [[-0.22, 1.0, 1.0], [-0.2, 1.02, 1.08], [-0.12, 1.0, 1.12], [-0.06, 0.985, 1.13]], 0.008, B.epdm, { engineEnd: 1 });
  flexHose(root, flex, [[-0.16, 0.98, 1.0], [-0.15, 0.96, 1.07], [-0.11, 0.93, 1.1], [-0.07, 0.9, 1.12]], 0.008, B.epdm, { engineEnd: 1 });
  // intake duct from the airbox (body) to the throttle body (engine)
  flexHose(root, flex, [[-0.44, 0.98, 1.9], [-0.36, 1.0, 1.95], [-0.2, 1.01, 1.94], [-0.06, 0.995, 1.88]], (t) => 0.036 + 0.004 * Math.cos(t * 26 * TAU) * Math.min(1, Math.min(t, 1 - t) / 0.1), B.epdm, { engineEnd: 1, clamps: true });
  // vacuum line plenum -> servo
  flexHose(root, flex, [[0.36, 0.98, 1.08], [0.3, 1.04, 1.12], [0.15, 1.05, 1.16], [0.07, 1.03, 1.2]], 0.0035, B.epdm, { engineEnd: 1, clamps: false, radial: 8 });
}

// ---------------------------------------------------------------- dipstick with a yellow loop handle (engine-mounted)
export function dipstick(eng, B) {
  eng.add(mesh(tube([[-0.2, 0.5, 1.7], [-0.23, 0.75, 1.74], [-0.24, 0.98, 1.76]], 0.005, { tubular: 30, radial: 8 }), B.black));
  const h = new THREE.Group(); h.position.set(-0.24, 1.0, 1.76); eng.add(h); eng.userData.dipstick = h;
  h.add(mesh(torus(0.016, 0.0045, 10, 32), B.yellow, { pos: [0, 0.018, 0] })); h.add(mesh(cyl(0.007, 0.006, 0.02, 16), B.yellow));
}
