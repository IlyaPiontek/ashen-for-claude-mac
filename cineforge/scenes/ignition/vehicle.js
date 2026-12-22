// Original boxy luxury off-roader ("ATLAS"), v2. Units: meters. Front = +Z, driver (LHD) on +X.
// Built like the real thing: crowned sheet-metal panels whose edges roll into 4.5 mm shut lines, a tumblehome
// greenhouse with rubber seals, frit and gloss-black pillar appliques, lamps with reflectors and light guides,
// wheels with brakes and sidewall lettering, and an underbody (axles, springs, exhaust, tank).
import * as THREE from 'three';
import { mat } from '../../engine/materials.js';
import { mesh, rbox, box, cyl, lathe, extrude, roundRectShape, torus, instanced, tube, curve, panel, sweepX, sideExtrude, loft, superSection, V3, transformSafe, closedLoft, splitByPlanes } from '../../engine/geometry.js';
import { tex, canvasTex } from '../../engine/textures.js';
import { TAU, deg, smoothstep, clamp } from '../../engine/math.js';

export const DIM = { W: 1.93, wheelbase: 2.4, axleF: 1.445, axleR: -0.955, track: 1.68, tireR: 0.445, wheelY: 0.43, archR: 0.485, /* v8: tyres tucked 2 cm inside the flare lip (they stood 47 mm proud of the skin) */ sillY: 0.53, beltY: 1.24, zF: 2.3, zR: -1.815, windshieldZ: 0.955, rake: deg(10), tumble: deg(3) };
const RZ = DIM.zR + 2.31; // rear-end shift relative to the original long body (rear details are authored in that frame)
const HW = DIM.W / 2;
const GAP = 0.0045;
// v8 front architecture: fenders wrap into the face through a 70 mm plan radius; the hood sits between the fender tops
// and its shut line carries straight down the face (fender fronts | centre panel | fender fronts)
const RC = 0.07, ZC = DIM.zF - RC, FX = 0.764, HOODW = 0.756;
export const LAMP = { x: 0.5, y: 0.935, z: DIM.zF - 0.045 }; // v8: 7-inch lamps, inboard (Fable: away from the full-width-band Bronco graphic)

// side skin surface x(y, z): vertical crown, tuck-under at the sill, plan curvature towards the ends, shoulder crease
function sideX(y, z) {
  const v = clamp((y - DIM.sillY) / (DIM.beltY - DIM.sillY)); const u = (z - (DIM.zF + DIM.zR) / 2) / ((DIM.zF - DIM.zR) / 2);
  return HW + 0.014 * Math.sin(Math.PI * v) - 0.03 * Math.pow(Math.max(0, 0.2 - v) / 0.2, 2) - 0.016 * Math.pow(Math.abs(u), 4) + 0.003 * smoothstep(0.74, 0.92, v); // soft shoulder line (a hard 4 mm step bent the strip reflections into a zigzag)
}
// analytic outward normal of the side skin (no tessellation ripple in the long strip reflections)
const sideN = (s) => (z, y) => { const e = 1e-4; const Xy = (sideX(y + e, z) - sideX(y - e, z)) / (2 * e), Xz = (sideX(y, z + e) - sideX(y, z - e)) / (2 * e); return [s, -Xy, -Xz]; };
// fillet the corners of a polygon ([[x,y]...]) with per-corner radii
function roundPoly(pts, radii, seg = 6) {
  const out = []; const n = pts.length;
  for (let i = 0; i < n; i++) {
    const r = Array.isArray(radii) ? radii[i] : radii; const p = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    if (!r) { out.push(p); continue; }
    const da = [a[0] - p[0], a[1] - p[1]], db = [b[0] - p[0], b[1] - p[1]]; const la = Math.hypot(...da), lb = Math.hypot(...db);
    const ua = [da[0] / la, da[1] / la], ub = [db[0] / lb, db[1] / lb]; const ang = Math.acos(clamp(ua[0] * ub[0] + ua[1] * ub[1], -1, 1));
    const t = Math.min(r / Math.tan(ang / 2), la * 0.45, lb * 0.45); const p0 = [p[0] + ua[0] * t, p[1] + ua[1] * t], p1 = [p[0] + ub[0] * t, p[1] + ub[1] * t];
    for (let k = 0; k <= seg; k++) { const s = k / seg; const q0 = [p0[0] + (p[0] - p0[0]) * s, p0[1] + (p[1] - p0[1]) * s], q1 = [p[0] + (p1[0] - p[0]) * s, p[1] + (p1[1] - p[1]) * s]; out.push([q0[0] + (q1[0] - q0[0]) * s, q0[1] + (q1[1] - q0[1]) * s]); }
  }
  return out;
}
const reversed = (a) => a.slice().reverse();
const xcF = (y) => sideX(y, ZC) - RC; // plan centre of the fender corner radius at height y
const UC1 = ZC + RC * Math.PI / 2, LF = xcF(0.9) - FX; // fender parameter: side (u = z) -> corner arc -> face
function fenderSurf(s) { return (u, y) => {
  if (u <= ZC) return [s * sideX(y, u), y, u];
  if (u <= UC1) { const th = (u - ZC) / RC; return [s * (xcF(y) + RC * Math.cos(th)), y, ZC + RC * Math.sin(th)]; }
  const f = Math.min(1, (u - UC1) / LF); return [s * (xcF(y) + (FX - xcF(y)) * f), y, DIM.zF]; }; }
function fenderN(s) { const Xy = (y) => (sideX(y + 1e-4, ZC) - sideX(y - 1e-4, ZC)) / 2e-4; return (u, y) => {
  if (u <= ZC) return sideN(s)(u, y);
  if (u <= UC1) { const th = (u - ZC) / RC; return [s * Math.cos(th), -Xy(y) * Math.cos(th), Math.sin(th)]; }
  return [0, 0, 1]; }; }
function fenderOut(s) { return (u) => { if (u <= ZC) return [s, 0, 0]; if (u <= UC1) { const th = (u - ZC) / RC; return [s * Math.cos(th), 0, Math.sin(th)]; } return [0, 0, 1]; }; }
const fenderPlanX = (z) => (z <= ZC ? sideX(DIM.beltY, z) : xcF(DIM.beltY) + Math.sqrt(Math.max(0, RC * RC - (z - ZC) ** 2))); // outer plan edge at the belt

// ------------------------------------------------------------------ wheels
function sidewall(material, R, rimR) {
  // raised sidewall lettering: glossier, slightly lighter rubber where the moulded letters are
  const t = canvasTex(4096, 128, (g, W, H) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'center';
    for (const k of [0, 0.5]) {
      g.font = '700 84px "DejaVu Sans", Arial'; if ('letterSpacing' in g) g.letterSpacing = '10px'; g.fillText('ATLAS  TERRAIN  A/T', W * (0.18 + k), H * 0.52);
      g.font = '600 52px "DejaVu Sans", Arial'; if ('letterSpacing' in g) g.letterSpacing = '4px'; g.fillText('285/75 R17  121S  M+S', W * (0.37 + k), H * 0.55);
    }
  }, { srgb: false });
  t.wrapS = THREE.RepeatWrapping;
  const rIn = rimR + 0.055, rOut = rimR + 0.105;
  material.onBeforeCompile = (sh) => {
    sh.uniforms.tSide = { value: t };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; uniform sampler2D tSide;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        { float rr=length(vLoc.yz); float a=atan(vLoc.z,vLoc.y); vec2 tuv=vec2(-a/6.2831853+0.5,(rr-${rIn.toFixed(4)})/${(rOut - rIn).toFixed(4)});
          float m=(tuv.y>0.0&&tuv.y<1.0&&vLoc.x>0.0)?texture2D(tSide,tuv).r:0.0; roughnessFactor=mix(roughnessFactor,0.52,m); diffuseColor.rgb*=1.0+0.35*m; }`);
  };
  material.customProgramCacheKey = () => 'tire-sidewall'; material.userData.objectSpace = true; // v14: the lettering reads object-space positions: never batch
}

export function buildWheel() {
  const R = DIM.tireR, W = 0.275, rimR = 0.22; /* v8: 17-inch rim, 285/75 R17 */
  const wheel = new THREE.Group(); const spin = new THREE.Group(); wheel.add(spin); wheel.userData.spin = spin;
  // carcass: bead -> sidewall bulge -> shoulder -> tread crown
  const prof = []; const n = 120; const rib = (t, c, w, h) => h * Math.exp(-(((t - c) / w) ** 2)); // v8: rim protector + two concentric sidewall ribs
  for (let i = 0; i <= n; i++) { const t = i / n; prof.push([rimR + 0.008 + t * (R - 0.03 - rimR), W / 2 - 0.016 + Math.sin(t * Math.PI) * 0.014 - t * 0.006 + rib(t, 0.12, 0.035, 0.006) + rib(t, 0.55, 0.012, 0.002) + rib(t, 0.8, 0.012, 0.002)]); }
  prof.push([R - 0.022, W / 2 - 0.006], [R - 0.010, W / 2 - 0.004], [R - 0.003, W / 2 - 0.03], [R - 0.002, 0], [R - 0.003, -W / 2 + 0.03], [R - 0.010, -W / 2 + 0.004], [R - 0.022, -W / 2 + 0.006]); /* square A/T shoulder */
  for (let i = n; i >= 0; i--) { const t = i / n; prof.push([rimR + 0.008 + t * (R - 0.03 - rimR), -(W / 2 - 0.016 + Math.sin(t * Math.PI) * 0.014 - t * 0.006 + rib(t, 0.12, 0.035, 0.006) + rib(t, 0.55, 0.012, 0.002) + rib(t, 0.8, 0.012, 0.002))]); }
  const tireGeo = lathe(prof.reverse(), 128); tireGeo.rotateZ(Math.PI / 2);
  const tireMat = mat.tire(); tireMat.color.set(0x0c0c0d); tireMat.roughness = 0.78; tireMat.userData.grimeK = 0.04; /* keeps the sidewall lettering legible */ sidewall(tireMat, R, rimR);
  spin.add(mesh(tireGeo, tireMat));
  // all-terrain tread blocks (staggered), shoulder blocks wrap onto the sidewall
  const blocks = []; const N = 72;
  for (let i = 0; i < N; i++) for (let row = 0; row < 5; row++) {
    const a = (i + (row % 2) * 0.5) / N * TAU; const x = -0.092 + row * 0.046 + (row % 2 ? 0.003 : -0.003); const rr = R - 0.0016; const shoulder = row === 0 || row === 4;
    const v = (i * 7 + row * 3) % 3; // three block shapes
    blocks.push({ pos: [x, Math.cos(a) * rr, Math.sin(a) * rr], rot: [a - Math.PI / 2, (row % 2 ? 0.12 : -0.12) + (v - 1) * 0.08, 0], scale: [shoulder ? 1.0 : 0.9 + v * 0.06, 1 - v * 0.08, shoulder ? 1.0 : 1] });
  }
  spin.add(instanced(rbox(0.04, 0.03, 0.012, 0.003, 2), tireMat, blocks));
  // rim: barrel, twin-spoke face, centre cap, lug nuts, machined lip
  const barrel = lathe([[rimR - 0.02, -0.125], [rimR, -0.12], [rimR + 0.013, -0.115], [rimR - 0.004, -0.095], [rimR - 0.014, 0.0], [rimR - 0.004, 0.105], [rimR + 0.013, 0.115], [rimR + 0.004, 0.13], [rimR - 0.02, 0.125]], 96);
  barrel.rotateZ(Math.PI / 2); { const bm = mat.matte(0x1e1f21, 0.7, 0.5); spin.add(mesh(barrel, bm)); } /* v8: dark inner barrel (read as white plastic from under the bumper) */
  const face = new THREE.Group(); face.position.x = 0.07; face.scale.set(1.25, rimR / 0.254, rimR / 0.254); spin.add(face); /* v8: spoke face scaled into the 16-inch barrel, 3 cm of dish */
  const rimMat = mat.paint(0x232528, { rough: 0.35, metal: 0.75, flake: true }); const machined = mat.machined(0xc8ccd0);
  const spokeShape = [[-0.017, 0.062], [0.017, 0.062], [0.025, 0.238], [-0.025, 0.238]];
  for (let i = 0; i < 6; i++) for (const off of [-0.032, 0.032]) {
    const g = extrude(spokeShape, 0.026, { bevel: 0.004, bevelSeg: 3 }); g.rotateY(Math.PI / 2);
    const a = (i / 6) * TAU + off * 1.4; const m = mesh(g, rimMat); m.rotation.x = a; face.add(m);
    const lip = mesh(box(0.003, 0.17, 0.011), machined); lip.position.set(0.017, Math.cos(a) * 0.152, Math.sin(a) * 0.152); lip.rotation.x = a; face.add(lip);
  }
  const hubFace = lathe([[0.001, 0.03], [0.05, 0.03], [0.076, 0.02], [0.086, 0.0], [0.086, -0.02], [0.001, -0.02]], 64); hubFace.rotateZ(-Math.PI / 2); face.add(mesh(hubFace, rimMat));
  face.add(mesh(cyl(0.032, 0.034, 0.012, 48), mat.darkChrome(), { pos: [0.034, 0, 0], rot: [0, 0, Math.PI / 2] }));
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + TAU / 12; face.add(mesh(cyl(0.0085, 0.0095, 0.02, 6), mat.chrome(0.12), { pos: [0.03, Math.cos(a) * 0.058, Math.sin(a) * 0.058], rot: [0, 0, Math.PI / 2] })); }
  const lipRing = torus(0.244, 0.006, 12, 128); lipRing.rotateY(Math.PI / 2); face.add(mesh(lipRing, machined, { pos: [0.032, 0, 0] }));
  // brakes: cross-drilled disc on a hat, behind the spokes (spins), caliper (fixed)
  const disc = cyl(0.158, 0.158, 0.03, 96); disc.rotateZ(Math.PI / 2); spin.add(mesh(disc, mat.brushed(0x8e9093, 1, 10), { pos: [-0.03, 0, 0] }));
  const hat = cyl(0.095, 0.1, 0.06, 48); hat.rotateZ(Math.PI / 2); spin.add(mesh(hat, mat.castIron(1), { pos: [0.0, 0, 0] }));
  const holes = []; for (let i = 0; i < 36; i++) { const a = (i / 36) * TAU, r = 0.11 + (i % 3) * 0.017; holes.push({ pos: [-0.0135, Math.cos(a) * r, Math.sin(a) * r], rot: [0, 0, Math.PI / 2] }); }
  spin.add(instanced(cyl(0.0045, 0.0045, 0.002, 10), mat.matte(0x111111, 0.9), holes, { cast: false }));
  const calShape = []; for (let i = 0; i <= 12; i++) { const a = 0.35 + (i / 12) * 0.85; calShape.push([Math.cos(a) * 0.178, Math.sin(a) * 0.178]); } for (let i = 12; i >= 0; i--) { const a = 0.35 + (i / 12) * 0.85; calShape.push([Math.cos(a) * 0.115, Math.sin(a) * 0.115]); }
  const cal = extrude(calShape, 0.08, { bevel: 0.01, bevelSeg: 3 }); cal.rotateY(Math.PI / 2); cal.rotateX(-Math.PI / 2);
  wheel.add(mesh(cal, mat.paint(0x2e3033, { rough: 0.45, metal: 0.3, flake: false }), { pos: [-0.03, 0, 0] }));
  wheel.add(mesh(lathe([[0.05, 0], [0.196, 0.0], [0.2, 0.012], [0.19, 0.02]], 64).rotateZ(Math.PI / 2), mat.matte(0x060606, 0.75, 0.3), { pos: [-0.075, 0, 0] })); // dust shield / backing plate
  return wheel;
}

// ------------------------------------------------------------------ lamps
function fluteNormal() { // fluted / pillow-optic headlamp glass: vertical flutes crossed by soft horizontal ribs
  const N = 256, d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N; const top = v > 0.5; const dx = 0.5 * Math.cos(u * TAU * (top ? 14 : 22) + (top ? 0 : 1.3)), dy = top ? 0.18 * Math.cos(v * TAU * 6) : 0.0; /* v8: H4 optic: coarse flutes above the step, finer below */
    const l = Math.hypot(dx, dy, 1); const k = (y * N + x) * 4; d[k] = 128 + 127 * dx / l; d[k + 1] = 128 + 127 * dy / l; d[k + 2] = 128 + 127 / l; d[k + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
function headlamp(L) { // a real late-90s 7-inch round lamp: satin bezel, deep parabolic reflector, H4 bulb with anti-dazzle cap, fluted glass
  const outer = new THREE.Group(); const g = new THREE.Group(); g.scale.setScalar(0.8); outer.add(g); /* v8: 7-inch (178 mm), not 248 mm */
  g.add(mesh(lathe([[0.118, -0.07], [0.124, -0.02], [0.124, 0.02], [0.116, 0.032]], 128).rotateX(Math.PI / 2), mat.matte(0x0c0c0d, 0.7))); // housing: matte, no clear-coat rim
  const refl = []; const f = 0.034; for (let i = 0; i <= 24; i++) { const r = 0.014 + (0.104 - 0.014) * i / 24; refl.push([r, r * r / (4 * f) - 0.062]); }
  g.add(mesh(lathe(refl, 128).rotateX(Math.PI / 2), L.refl)); // parabolic bowl, focus ~2.5 cm in front of its apex
  const z0 = -0.062 + 0.0 + f; // focus position (bowl apex at -0.062)
  g.add(mesh(cyl(0.0085, 0.0085, 0.022, 32).rotateX(Math.PI / 2), mat.matte(0x2a2620, 0.5), { pos: [0, 0, -0.058] })); // bulb base
  g.add(mesh(new THREE.SphereGeometry(0.0075, 32, 16), L.core, { pos: [0, 0, z0 - 0.004], cast: false })); // glass envelope / filament glow
  g.add(mesh(lathe([[0.0, 0.0], [0.0062, 0.0], [0.0068, 0.004], [0.0058, 0.009], [0.0, 0.0105]], 32).rotateX(Math.PI / 2), mat.chrome(0.12), { pos: [0, 0, z0 + 0.002] })); // anti-dazzle cap
  g.add(mesh(torus(0.112, 0.0042, 16, 160), (() => { const m = mat.chrome(0.2); m.color.set(0x8a8c8e); m.roughness = 0.45; m.envMapIntensity = 0.4; return m; })(), { pos: [0, 0, 0.026] })); // dull satin bezel ring (no halo)
  const dome = new THREE.SphereGeometry(0.30, 128, 16, 0, TAU, 0, 0.37); dome.rotateX(Math.PI / 2); dome.translate(0, 0, -0.30 * Math.cos(0.37) + 0.03); /* v7: the glass rim tucks under the bezel (its grazing Fresnel rim read as an LED angel-eye) */
  { const P = dome.attributes.position, U = dome.attributes.uv; for (let k = 0; k < P.count; k++) U.setXY(k, P.getX(k) / 0.24 + 0.5, P.getY(k) / 0.24 + 0.5); } // planar: straight H4 prism flutes
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.14, normalMap: fluteNormal(), normalScale: new THREE.Vector2(0.6, 0.6), clearcoat: 0.25, clearcoatRoughness: 0.08, envMapIntensity: 0.6, depthWrite: false });
  glass.emissive = new THREE.Color(0xffd9a8); glass.emissiveIntensity = 0; glass.emissiveMap = canvasTex(256, 256, (c, w, h) => { for (let x = 0; x < w; x++) { const top = true; const k = 0.62 + 0.38 * Math.pow(0.5 + 0.5 * Math.cos(x / w * Math.PI * 2 * 14), 2); c.fillStyle = `rgb(${255 * k | 0},${255 * k | 0},${255 * k | 0})`; c.fillRect(x, 0, 1, h / 2); const k2 = 0.62 + 0.38 * Math.pow(0.5 + 0.5 * Math.cos(x / w * Math.PI * 2 * 22 + 1.3), 2); c.fillStyle = `rgb(${255 * k2 | 0},${255 * k2 | 0},${255 * k2 | 0})`; c.fillRect(x, h / 2, 1, h / 2); }
    const gr = c.createRadialGradient(w / 2, h / 2, 8, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.55)'); c.fillStyle = gr; c.fillRect(0, 0, w, h); }); // v10 (Fable D3): lit H4 flutes, hotter at the centre
  (L.glasses = L.glasses || []).push(glass);
  g.add(mesh(dome, glass, { cast: false }));
  g.add(mesh(new THREE.RingGeometry(0.104, 0.12, 96), mat.matte(0x050505, 0.8), { pos: [0, 0, 0.018] })); // v8: black shield ring at the mouth: the bowl has something dark to mirror
  g.add(mesh(new THREE.CircleGeometry(0.0106, 32), mat.matte(0x050505, 0.7), { pos: [0, 0, z0 + 0.015], cast: false })); // dark pupil in front of the bulb
  return outer;
}

// ------------------------------------------------------------------ vehicle
export function buildVehicle() {
  const root = new THREE.Group(); root.name = 'vehicle';
  const body = new THREE.Group(); body.name = 'body'; root.add(body);
  const clips = []; const doorCard = new THREE.MeshStandardMaterial({ color: 0x1b1a19, roughness: 0.8 }); doorCard.userData.noWear = true;
  const paint = mat.paint(0x30343a, { rough: 0.4, metal: 0.6, coat: 0.02 }); paint.clearcoatRoughnessMap.repeat.set(40, 40); paint.clearcoatNormalMap.repeat.set(70, 70); paint.clearcoatNormalScale.set(0.004, 0.004); /* v9 (Fable A): finer, shallower orange peel: no squiggle riding the door */ /* v8 (Fable #3): a soft metallic base under a hard, glassy clear coat: strip lights read as crisp bars */
  const blackTex = mat.blackPlastic(0.62, 0x0e0f10); const satin = mat.satinBlack(); const piano = mat.pianoBlack(); const chrome = mat.chrome(0.05);
  const rubber = mat.rubber(0x0a0a0b, 0.75); const inner = mat.matte(0x030303, 0.95); inner.userData.grimeK = 0;
  const flareMat = mat.blackPlastic(0.66, 0x0b0c0d); flareMat.normalMap = tex.leather().normal.clone(); flareMat.normalMap.repeat.set(14, 14); flareMat.normalScale = new THREE.Vector2(0.18, 0.18); flareMat.userData.grimeK = 0.22; /* grained moulded flares and sill guards */
  const linerMat = mat.blackPlastic(0.92, 0x141415); linerMat.side = THREE.DoubleSide; linerMat.userData.grimeK = 0.15; /* textured arch liner, lighter than the tyre so the tyre reads against it */
  const seal = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0c, roughness: 0.55, metalness: 0, clearcoat: 0.2, clearcoatRoughness: 0.5 }); seal.userData.grimeK = 0.1; // EPDM seal: smooth satin rubber
  const L = { ring: mat.lightGuide(0xdfe9ff, { leds: 40 }), core: mat.emissive(0xffd8a6, 0.0), tail: mat.lightGuide(0xff1a0a, { leds: 18 }), amber: mat.lightGuide(0xff9a1a, { leds: 8 }) };
  L.refl = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, /* v9: the lathe faces outward; the bowl's inside was culled, so the lamps always read 'off' */ color: 0xf2f2f2, metalness: 1, roughness: 0.06, envMapIntensity: 1.3, emissive: new THREE.Color(0xffc890), emissiveIntensity: 0,
    emissiveMap: canvasTex(8, 256, (g, W, H) => { const gr = g.createLinearGradient(0, H, 0, 0); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.5, '#e0e0e0'); gr.addColorStop(1, '#8a8a8a'); /* v9: a lit bowl glows to its rim (the centre is hidden by cap and pupil) */ g.fillStyle = gr; g.fillRect(0, 0, W, H); }) }); /* v7: the bowl glows warm at its centre around the bulb, dark at the rim (no angel-eye ring) */ L.refl.userData.noWear = true; L.refl.map = canvasTex(8, 256, (g, W, H) => { const gr = g.createLinearGradient(0, H, 0, 0); gr.addColorStop(0, '#e8e8e8'); gr.addColorStop(0.55, '#9a9a9a'); gr.addColorStop(1, '#3a3a3a'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }); /* v8: the bowl shades bright->dark without relying on the env */ /* the bowl lights up when the filament does */
  root.userData.lights = L;
  const tintFront = mat.tint(0x05070a, 0.84), tintRear = mat.tint(0x040506, 0.93), tintWs = mat.tint(0x07090c, 0.76);
  const refl = mat.glassRefl(1.0); root.userData.glassRefl = refl;
  const reflWs = mat.glassRefl(2.4); /* v7: the windscreen must read as glass from low angles (Fable #16 regressed) */
  { const sky = canvasTex(256, 256, (g, W, H) => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); const gr = g.createLinearGradient(0, H, 0, 0); gr.addColorStop(0, 'rgba(255,255,255,0.0)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.10)'); gr.addColorStop(0.74, 'rgba(255,255,255,0.5)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0.06)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'multiply'; const sg = g.createLinearGradient(0, 0, W, 0); sg.addColorStop(0, '#555'); sg.addColorStop(0.3, '#fff'); sg.addColorStop(0.7, '#fff'); sg.addColorStop(1, '#555'); g.fillStyle = sg; g.fillRect(0, 0, W, H); });
    sky.repeat.set(1 / 1.7, 1 / 0.72); sky.offset.set(0.5, 0); reflWs.emissive = new THREE.Color(0xc8d2dc); reflWs.emissiveMap = sky; reflWs.emissiveIntensity = 0.05; } /* v8: the baked sky nearly off; the env strips do the work */ // reflected ceiling strip light + soft sky: the glass reads as glass
  const outerOnly = (geo, dir) => { const g = geo.index ? geo.toNonIndexed() : geo.clone(); g.computeVertexNormals(); const P = g.attributes.position, keep = []; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(...dir);
    for (let t = 0; t < P.count; t += 3) { a.fromBufferAttribute(P, t); b.fromBufferAttribute(P, t + 1).sub(a); c.fromBufferAttribute(P, t + 2).sub(a); if (b.cross(c).normalize().dot(d) > 0.5) keep.push(t, t + 1, t + 2); }
    const out = new THREE.BufferGeometry(); for (const k of Object.keys(g.attributes)) { const A = g.attributes[k]; const arr = new Float32Array(keep.length * A.itemSize); keep.forEach((v, i) => { for (let q = 0; q < A.itemSize; q++) arr[i * A.itemSize + q] = A.array[v * A.itemSize + q]; }); out.setAttribute(k, new THREE.BufferAttribute(arr, A.itemSize)); } return out; };
  const glassPane = (geo, tint, name, rm = refl, dir = null) => { const p = mesh(geo, tint.clone(), { cast: false, name }); p.renderOrder = 4; const r = new THREE.Mesh(dir ? outerOnly(geo, dir) : geo, rm); r.renderOrder = 5; p.add(r); return p; }; /* v8: reflection layer on the outer face only */

  // ---- side skins: four panels per side with rolled shut lines, cut by the wheel arches
  const arches = [{ u: DIM.axleF, v: DIM.wheelY, r: DIM.archR }, { u: DIM.axleR, v: DIM.wheelY, r: DIM.archR }];
  const cutA = 0.917, cutB = -0.3; // one long door per side (v8: front shut line starts at the A-pillar base)
  const doorParts = []; const DD = (o) => { doorParts.push(o); return o; }; // v10: the driver door (+x side) is a hinged assembly
  const sidePanels = [
    { z: [cutB + GAP / 2, cutA - GAP / 2], roll: { u0: 0.005, u1: 0.005, v0: 0.022, v1: 0.025 } },
    { z: [DIM.zR, cutB - GAP / 2], roll: { u0: 0.026, u1: 0.005, v0: 0.022, v1: 0.025 } },
  ];
  for (const s of [1, -1]) {
    body.add(mesh(panel({ u: [cutA + GAP / 2, UC1 + LF], v: [DIM.sillY, DIM.beltY - 0.012], step: 0.008, surf: fenderSurf(s), outward: fenderOut(s), normal: fenderN(s), roll: { u0: 0.005, u1: 0.012, v0: 0.022, v1: 0.02 }, cuts: arches }), paint, { name: 'fender' }));
    sidePanels.forEach((p, pi) => { const m = mesh(panel({ u: p.z, v: [DIM.sillY, DIM.beltY], step: 0.02, surf: (z, y) => [s * sideX(y, z), y, z], outward: () => [s, 0, 0], normal: sideN(s), roll: p.roll, cuts: arches }), paint); body.add(m); if (s > 0 && pi === 0) DD(m); });
    { /* inner skin: kept out of the wheel arches (it used to slice through the tyre tops) */
      const y0 = DIM.sillY + 0.015, y1 = DIM.beltY - 0.015, yA = DIM.wheelY + DIM.archR + 0.01;
      const segs = [[DIM.zR + 0.01, DIM.axleR - DIM.archR, y0], [DIM.axleR - DIM.archR, DIM.axleR + DIM.archR, yA], [DIM.axleR + DIM.archR, DIM.axleF - DIM.archR, y0], [DIM.axleF - DIM.archR, DIM.axleF + DIM.archR, yA], [DIM.axleF + DIM.archR, DIM.zF - 0.01, y0]];
      for (const [za, zb, yb] of segs) { const cuts = s > 0 && za < cutB && zb > cutA ? [[za, cutB - GAP], [cutB, cutA - GAP], [cutA, zb]] : [[za, zb]]; // driver side: the door card is its own piece
        cuts.forEach(([a, b], ci) => { const m = mesh(box(0.01, y1 - yb, b - a), cuts.length > 1 && ci === 1 ? doorCard : inner, { pos: [s * (HW - 0.03), (y1 + yb) / 2, (a + b) / 2], cast: false }); body.add(m); if (cuts.length > 1 && ci === 1) DD(m); }); } }
    // fender tops (v8, Fable #5): crowned pressings between the hood shut line and the shoulder, rolled into the skin and the face
    { const W0 = fenderPlanX(ZC) - 0.003 - (FX + 0.002);
      body.add(mesh(panel({ u: [0, W0], v: [cutA + 0.02, DIM.zF], step: 0.012, normal: 'fd',
        surf: (u, z) => { const x0 = FX + 0.002, x1 = fenderPlanX(z) - 0.003; const f = u / W0; return [s * (x0 + (x1 - x0) * f), DIM.beltY - 0.012 + 0.004 * Math.sin(Math.PI * Math.min(1, f * 1.15)), z]; },
        outward: () => [0, 1, 0], roll: { u0: 0.006, u1: 0.02, v1: 0.02 } }), paint, { name: 'fenderTop' }));
      body.add(mesh(box(0.03, 0.02, DIM.zF - cutA), inner, { pos: [s * (HOODW + 0.004), DIM.beltY - 0.03, (DIM.zF + cutA) / 2], cast: false })); } // dark gutter under the hood shut line
    // flares (v8, Fable #9): grained black moulded plastic with a real section (sloped top, radiused lip, return under),
    // full width over the tyre crown, tapering towards the ends; a dark 2 mm gap separates it from the paint
    for (const zc of [DIM.axleF, DIM.axleR]) {
      const yEnd = 0.47, a0 = Math.asin((yEnd - DIM.wheelY) / DIM.archR), N = 72, secs = [];
      for (let i = 0; i <= N; i++) {
        const a = a0 + (Math.PI - 2 * a0) * i / N, t = Math.sin(Math.PI * i / N); // 0 at the ends, 1 over the crown
        const P = 0.045 + 0.025 * Math.pow(t, 0.6), Wd = 0.05 + 0.03 * Math.pow(t, 0.6); // projection off the skin, band width
        const sec = roundPoly([[0.0, Wd], [P - 0.012, Wd - P * Math.tan(deg(12))], [P, 0.02], [P - 0.004, 0.0], [P - 0.022, -0.012], [0.0, -0.012]], [0, 0.012, 0.01, 0.006, 0.004, 0], 3);
        const c = Math.cos(a), sn = Math.sin(a);
        secs.push(sec.map(([x, r]) => { const rr = DIM.archR + r; const z = zc + c * rr, y = DIM.wheelY + sn * rr; return V3(sideX(Math.min(y, DIM.beltY), z) + 0.002 + x, y, z); }));
      }
      let fg = loft(secs); if (s < 0) fg = transformSafe(fg, new THREE.Matrix4().makeScale(-1, 1, 1));
      body.add(mesh(fg, flareMat, { name: 'flare' }));
      body.add(mesh(new THREE.TorusGeometry(DIM.archR + 0.004, 0.005, 6, 96, Math.PI - 2 * a0).rotateZ(a0).rotateY(Math.PI / 2), inner, { pos: [s * (HW - 0.002), DIM.wheelY, zc], cast: false })); // dark shadow gap under the lip
      const liner = new THREE.CylinderGeometry(DIM.archR - 0.01, DIM.archR - 0.01, 0.4, 64, 1, true, 0, Math.PI); liner.rotateZ(Math.PI / 2);
      body.add(mesh(liner, linerMat, { pos: [s * (HW - 0.2), DIM.wheelY, zc], cast: false }));
      const wall = new THREE.CircleGeometry(DIM.archR - 0.01, 48, 0, Math.PI); wall.rotateY(s * Math.PI / 2); /* inner wheelhouse wall */
      body.add(mesh(wall, linerMat, { pos: [s * (HW - 0.4), DIM.wheelY, zc], cast: false }));
      for (const d of [-1, 1]) body.add(mesh(box(0.4, DIM.wheelY - 0.36, 0.012), inner, { pos: [s * (HW - 0.21), (DIM.wheelY + 0.36) / 2, zc + d * (DIM.archR - 0.015)], cast: false })); // v8: wheelhouse closed fore and aft below the axle line
    }
    // rocker (v8, Fable #1): the body drops to hub height between the arches; painted upper, grained black sill guard below
    { const zA0 = DIM.axleR + DIM.archR + 0.003, zA1 = DIM.axleF - DIM.archR - 0.003;
      body.add(mesh(panel({ u: [zA0, zA1], v: [0.452, DIM.sillY - 0.006], step: 0.02, surf: (z, y) => [s * (HW - 0.024 - 0.012 * (1 - (y - 0.452) / 0.072) ** 2), y, z], outward: () => [s, 0, 0], roll: { u0: 0.006, u1: 0.006, v0: 0.004, v1: 0.004 } }), paint, { name: 'rocker' }));
      body.add(mesh(panel({ u: [zA0 + 0.004, zA1 - 0.004], v: [0.398, 0.452], step: 0.02, surf: (z, y) => [s * (HW - 0.04 - 0.03 * ((0.452 - y) / 0.054) ** 1.5), y, z], outward: (z, y) => [s, -0.4, 0], roll: { u0: 0.006, u1: 0.006, v0: 0.008, v1: 0.002 } }), flareMat, { name: 'sillGuard' }));
      body.add(mesh(box(0.02, 0.15, zA1 - zA0), inner, { pos: [s * (HW - 0.06), 0.46, (zA0 + zA1) / 2], cast: false })); }
    // running board: aluminium with rubber treads
    body.add(mesh(rbox(0.17, 0.035, 1.28, 0.01), blackTex, { pos: [s * (HW - 0.045), 0.44, 0.235] }));
    body.add(mesh(rbox(0.006, 0.03, 1.26, 0.003), mat.brushed(0x6e7175, 10, 1), { pos: [s * (HW + 0.04), 0.44, 0.235] }));
    for (let i = 0; i < 3; i++) body.add(mesh(rbox(0.032, 0.006, 1.2, 0.003), seal, { pos: [s * (HW - 0.09 + i * 0.045), 0.46, 0.235] }));
    for (const z of [-0.25, 0.72]) body.add(mesh(rbox(0.12, 0.08, 0.03, 0.008), blackTex, { pos: [s * (HW - 0.1), 0.48, z] })); // running-board brackets
    // door handles in recess cups
    for (const z of [-0.17]) {
      const h1 = mesh(rbox(0.012, 0.05, 0.2, 0.012), inner, { pos: [s * (sideX(1.07, z) - 0.002), 1.07, z], cast: false }); body.add(h1);
      // v11e (Fable/client: the grip): a pull bar on two standoffs, 17 mm clear of the plate, so the fingers can go behind it
      const hc = mat.darkChrome(); const bx = sideX(1.07, z);
      const h2 = mesh(rbox(0.014, 0.022, 0.15, 0.006), hc, { pos: [s * (bx + 0.028), 1.07, z] }); body.add(h2);
      const posts = [-0.068, 0.068].map((dz) => { const p = mesh(rbox(0.03, 0.018, 0.014, 0.004), hc, { pos: [s * (bx + 0.017), 1.07, z + dz] }); body.add(p); return p; });
      if (s > 0) { DD(h1); DD(h2); posts.forEach(DD); }
    }
    // fuel flap (right rear quarter)
    if (s < 0) body.add(mesh(rbox(0.004, 0.13, 0.17, 0.02), inner, { pos: [s * (sideX(1.02, -1.5) - 0.001), 1.02, -1.5], cast: false }));
    if (s < 0) body.add(mesh(rbox(0.004, 0.121, 0.161, 0.018), paint, { pos: [s * (sideX(1.02, -1.5) + 0.0005), 1.02, -1.5] }));
    // belt seal: rubber + bright strip
    for (const [za, zb] of (s > 0 ? [[DIM.zR + 0.07, cutB - GAP], [cutB, 0.94]] : [[DIM.zR + 0.07, 0.94]])) { // belt seal + bright strip (split at the door's rear edge on the driver side)
      const a = mesh(rbox(0.014, 0.018, zb - za, 0.005), seal, { pos: [s * (HW - 0.012), DIM.beltY + 0.006, (za + zb) / 2] }); const b = mesh(rbox(0.004, 0.004, zb - za - 0.02, 0.0015), chrome, { pos: [s * (HW - 0.006), DIM.beltY + 0.014, (za + zb) / 2] });
      body.add(a, b); if (s > 0 && za === cutB) { DD(a); DD(b); } }
  }
  // engine-bay volume behind the front face (narrower than the skins so the rolled corners close over it)
  { const fs = new THREE.Shape(); const zf = DIM.axleF, R = DIM.archR, yB = DIM.sillY, dy = DIM.wheelY - yB, hw = Math.sqrt(R * R - dy * dy);
    fs.moveTo(0.93, yB); fs.lineTo(zf - hw, yB); fs.absarc(zf, DIM.wheelY, R, Math.PI - Math.asin(-dy / R), Math.asin(-dy / R), true); fs.lineTo(2.1, yB); fs.lineTo(2.1, 1.2); fs.lineTo(0.93, 1.2); fs.lineTo(0.93, yB);
    const g = new THREE.ExtrudeGeometry(fs, { depth: 2 * (HW - 0.045), bevelEnabled: false, curveSegments: 96 }); g.translate(0, 0, -(HW - 0.045)); g.rotateY(-Math.PI / 2); g.computeVertexNormals(); body.add(mesh(g, inner, { cast: false })); }
  // floor/tub and rear deck (dark), so nothing shows through the shut lines
  body.add(mesh(box(DIM.W - 0.1, 0.06, 0.97 - DIM.zR - 0.03), inner, { pos: [0, DIM.sillY + 0.02, (0.97 + DIM.zR + 0.03) / 2], cast: false }));

  // ---- hood (crowned, all four edges rolled), cowl, washer jets
  const HZ0 = DIM.windshieldZ + 0.075, HZ1 = DIM.zF - 0.004;
  const rib = (x, z) => { const d = (Math.abs(x) - 0.38) / 0.032; return 0.005 * (Math.abs(d) < 1 ? 0.5 + 0.5 * Math.cos(Math.PI * d) : 0) * smoothstep(HZ0 + 0.05, HZ0 + 0.2, z) * (1 - smoothstep(HZ1 - 0.2, HZ1 - 0.05, z)); };
  const hoodY = (x, z) => 1.224 + 0.012 * Math.max(0, 1 - (x / HOODW) ** 2) * Math.max(0, 1 - ((z - 1.65) / 0.8) ** 2) + rib(x, z);
  body.add(mesh(panel({ u: [-HOODW, HOODW], v: [HZ0, HZ1], step: 0.009, normal: 'fd', surf: (x, z) => [x, hoodY(x, z), z], outward: () => [0, 1, 0], roll: { u0: 0.008, u1: 0.008, v0: 0.007, v1: 0.01 } }), paint, { name: 'hood' })); /* v8 (Fable #5): between the fender tops, two pressed ribs */
  body.add(mesh(box(1.5, 0.02, 1.25), inner, { pos: [0, 1.19, 1.62], cast: false }));
  { // cowl vent panel (grained black) with slots, between the windscreen and the hood
    const cw = new THREE.Group(); cw.position.set(0, 1.236, DIM.windshieldZ + 0.035); body.add(cw);
    cw.add(mesh(rbox(1.78, 0.014, 0.075, 0.005), flareMat));
    cw.add(instanced(rbox(0.006, 0.004, 0.042, 0.002), inner, Array.from({ length: 64 }, (_, i) => ({ pos: [-0.66 + i * (1.32 / 63), 0.006, 0.0] })), { cast: false }));
    for (const x of [-0.3, 0.3]) cw.add(mesh(rbox(0.016, 0.008, 0.024, 0.004), satin, { pos: [x, 0.009, 0.03] })); } // washer jets

  // ---- greenhouse
  const gh = new THREE.Group(); gh.name = 'greenhouse'; body.add(gh);
  const tanR = Math.tan(DIM.rake), H = 0.668; // greenhouse height above the belt (local)
  const zA = (y) => DIM.windshieldZ - y * tanR; // A-pillar front line
  const frontHole = (m) => [[-0.245 - m, 0.03 - m], [zA(0.03) - 0.07 + m, 0.03 - m], [zA(0.635) - 0.07 + m, 0.635 + m], [-0.245 - m, 0.635 + m]];
  const rearHole = (m) => [[-0.34 + m, 0.03 - m], [-0.34 + m, 0.635 + m], [DIM.zR + 0.14 - m, 0.635 + m], [DIM.zR + 0.14 - m, 0.03 - m]];
  const sideGlass = {};
  for (const s of [1, -1]) {
    const side = new THREE.Group(); side.position.set(s * (HW - 0.004), DIM.beltY, 0); side.rotation.z = s * DIM.tumble; gh.add(side);
    const outer = roundPoly([[DIM.zR + 0.012, 0], [zA(0), 0], [zA(H), H], [DIM.zR + 0.012, H]], [0, 0, 0.02, 0.07]);
    const fH = roundPoly(frontHole(0), [0.02, 0.02, 0.03, 0.03]), rH = roundPoly(rearHole(0), [0.02, 0.03, 0.08, 0.03]);
    const D = 0.042, bev = 0.005;
    const frame = sideExtrude(outer, D, s, { bevel: bev, bevelSeg: 3, holes: [fH, rH] });
    if (s > 0) { // v10: the door's window frame is the same pressing, split from the body along the B-pillar and the A-pillar shut line
      const za0 = zA(0) - 0.038, za1 = zA(H) - 0.038, y0w = DIM.beltY, y1w = DIM.beltY + H; const nA = new THREE.Vector3(0, -(za1 - za0), -(H)).normalize(); // points toward the door (smaller z)
      const pB = new THREE.Plane(new THREE.Vector3(0, 0, 1), -cutB), pA = new THREE.Plane().setFromNormalAndCoplanarPoint(nA, new THREE.Vector3(0, y0w, za0));
      // v10b: cut in geometry (FAILURE_MODES #70), not with live clipping planes. The planes are in vehicle space; the frame mesh sits
      // under side (belt height, tumble) at a small x offset, so bring them into the frame's local space first.
      const fm = new THREE.Matrix4().makeRotationZ(s * DIM.tumble).premultiply(new THREE.Matrix4().makeTranslation(s * (HW - 0.004), DIM.beltY, 0)).multiply(new THREE.Matrix4().makeTranslation(-s * (D / 2 + bev), 0, 0));
      const inv = fm.clone().invert(); const cut = splitByPlanes(frame, [pB.clone().applyMatrix4(inv), pA.clone().applyMatrix4(inv)]);
      const mFrame = paint.clone(); mFrame.side = THREE.DoubleSide; // the cut faces are open, as a pressing's flange would be
      const fb = mesh(cut.outside, mFrame, { pos: [-s * (D / 2 + bev), 0, 0] }), fd = mesh(cut.inside, mFrame, { pos: [-s * (D / 2 + bev), 0, 0] }); side.add(fb, fd); DD(fd);
    } else side.add(mesh(frame, paint, { pos: [-s * (D / 2 + bev), 0, 0] }));
    // rubber seals lining each opening
    for (const h of [[frontHole, [0.02, 0.02, 0.03, 0.03]], [rearHole, [0.02, 0.03, 0.08, 0.03]]]) {
      const o = roundPoly(h[0](0.001), h[1]), i = roundPoly(h[0](-0.009), h[1]);
      const sm = mesh(sideExtrude(o, 0.03, s, { holes: [reversed(i)] }), seal, { pos: [-s * 0.0165, 0, 0], cast: false }); side.add(sm); if (s > 0 && h[0] === frontHole) DD(sm);
    }
    // glass: front door pane (fades for the camera pass), one rear sheet behind the pillar appliques
    const fg = glassPane(sideExtrude(roundPoly(frontHole(0.014), 0.02), 0.005, s), tintFront, `glass_front_${s > 0 ? 'L' : 'R'}`, refl, [s, 0, 0]); fg.position.x = -s * 0.0105; /* v8: 8 mm behind the frame face, not 21 */ side.add(fg); if (s > 0) DD(fg); sideGlass[`front${s > 0 ? 'L' : 'R'}`] = fg;
    const rg = glassPane(sideExtrude(roundPoly(rearHole(0.014), 0.03), 0.005, s), tintRear, `glass_rear_${s > 0 ? 'L' : 'R'}`, refl, [s, 0, 0]); rg.position.x = -s * 0.0105; side.add(rg); sideGlass[`rear${s > 0 ? 'L' : 'R'}`] = rg;
    // gloss-black B-pillar applique and the C divider over the rear sheet
    side.add(mesh(sideExtrude([[-0.346, 0.03], [-0.239, 0.03], [-0.239, 0.635], [-0.346, 0.635]], 0.006, s, { bevel: 0.001, bevelSeg: 1 }), piano, { pos: [-s * 0.002, 0, 0] })); // v8: flush with the frame face (local x 0), square ends
    { const zg = (y) => zA(y) - 0.038; side.add(mesh(sideExtrude([[zg(0.004) - 0.002, 0.004], [zg(0.004) + 0.002, 0.004], [zg(H - 0.006) + 0.002, H - 0.006], [zg(H - 0.006) - 0.002, H - 0.006]], 0.002, s), inner, { pos: [s * 0.0002, 0, 0], cast: false })); } // door shut line up the A-pillar
    // mirror sail: a thin satin-black triangle flush with the glass (no raised plate)
    const z0 = zA(0.03) - 0.07; { const sail = mesh(sideExtrude([[z0 - 0.12, 0.03], [z0 + 0.004, 0.03], [zA(0.17) - 0.066, 0.17]], 0.003, s), satin, { pos: [-s * 0.0075, 0, 0] }); side.add(sail); if (s > 0) DD(sail); }
    // mirror: small foot on the door top, short angled stalk, crisp tapered housing with a flat glass face (rearwards)
    const mir = new THREE.Group(); mir.position.set(0, 0.0, z0 - 0.07); side.add(mir); mir.rotation.z = -s * DIM.tumble; if (s > 0) DD(mir); // undo the greenhouse lean
    // v8 (Fable #12): period off-roader mirror: grained black housing on a two-tube arm, glass only on the rear face
    mir.add(mesh(rbox(0.045, 0.03, 0.095, 0.012), flareMat, { pos: [s * 0.02, 0.015, 0] }));
    for (const dz of [-0.026, 0.026]) mir.add(mesh(tube(curve([[s * 0.03, 0.025, dz], [s * 0.09, 0.06, dz * 0.8 - 0.01], [s * 0.13, 0.11, dz * 0.6 - 0.02]]), 0.007, { tubular: 16, radial: 10 }), flareMat));
    const MH = new THREE.Group(); MH.position.set(s * 0.21, 0.15, -0.03); MH.rotation.y = s * 0.08; mir.add(MH);
    { const hg = rbox(0.215, 0.15, 0.07, 0.03, 5); const P = hg.attributes.position; for (let k = 0; k < P.count; k++) { const x = P.getX(k), y = P.getY(k), z = P.getZ(k); if (z > 0) { const r2 = Math.min(1, (x / 0.1075) ** 2 + (y / 0.075) ** 2); P.setX(k, x * 0.9); P.setY(k, y * 0.9); P.setZ(k, z + 0.022 * (1 - r2)); } } hg.computeVertexNormals(); // v8: landscape shell with a domed back
      MH.add(mesh(hg, flareMat, { name: 'mirror' })); }
    MH.add(mesh(rbox(0.203, 0.138, 0.006, 0.022), mat.matte(0x050505, 0.6), { pos: [0, 0, -0.0335], cast: false })); // black bezel lip
    { const mg = new THREE.MeshPhysicalMaterial({ color: 0x24272b, metalness: 1, roughness: 0.015, envMapIntensity: 1.6 }); mg.userData.noWear = true;
      MH.add(mesh(new THREE.PlaneGeometry(0.188, 0.122), mg, { pos: [0, 0, -0.037], rot: [0, Math.PI, 0] })); }
  }
  root.userData.sideGlass = sideGlass;
  { // v10: hinged driver door (pivot on the front shut line), parts re-parented with their world transforms kept
    root.updateMatrixWorld(true); const door = new THREE.Group(); door.name = 'driverDoor'; door.position.set(HW - 0.005, DIM.beltY, cutA - GAP / 2); body.add(door); door.updateMatrixWorld(true);
    doorParts.forEach((o) => door.attach(o)); root.userData.door = door; door.userData.open = 0;
    const invB = new THREE.Matrix4().copy(body.matrixWorld).invert(), invD = new THREE.Matrix4().copy(door.matrixWorld).invert();
    clips.forEach((c) => (c.local = c.base.map((pl) => pl.clone().applyMatrix4(c.owner === 'door' ? invD : invB))));
    root.userData.setDoor = (a) => { door.rotation.y = -a; root.updateMatrixWorld(true); // a in radians, outward
      clips.forEach((c) => c.local.forEach((pl, i) => c.mat.clippingPlanes[i].copy(pl).applyMatrix4(c.owner === 'door' ? door.matrixWorld : body.matrixWorld))); };
    root.userData.setDoor(0);
  }
  // windshield: trapezoid pane between the leaning A-pillars, black frit band, header, wipers
  const ws = new THREE.Group(); ws.position.set(0, DIM.beltY, DIM.windshieldZ - 0.012); ws.rotation.x = -DIM.rake; gh.add(ws);
  const sl = H / Math.cos(DIM.rake); const tw = (y) => HW - 0.085 - (y * Math.cos(DIM.rake)) * Math.tan(DIM.tumble); const two = (y) => HW - 0.006 - (y * Math.cos(DIM.rake)) * Math.tan(DIM.tumble);
  const wsShape = roundPoly([[-tw(0.04), 0.04], [tw(0.04), 0.04], [tw(sl - 0.06), sl - 0.06], [-tw(sl - 0.06), sl - 0.06]], 0.03);
  { // v8 (Fable #6): painted windscreen frame joining the A-pillars, rubber gasket lip over the glass edge
    const outerF = roundPoly([[-two(0), 0], [two(0), 0], [two(sl + 0.012), sl + 0.012], [-two(sl + 0.012), sl + 0.012]], [0.006, 0.006, 0.02, 0.02]);
    const holeF = roundPoly([[-tw(0.036) - 0.004, 0.036], [tw(0.036) + 0.004, 0.036], [tw(sl - 0.056) + 0.004, sl - 0.056], [-tw(sl - 0.056) - 0.004, sl - 0.056]], 0.034);
    ws.add(mesh(extrude(outerF, 0.04, { bevel: 0.006, bevelSeg: 3, holes: [reversed(holeF)] }), paint, { pos: [0, 0, -0.012], name: 'wsFrame' }));
    const gO = roundPoly([[-tw(0.034) - 0.006, 0.034], [tw(0.034) + 0.006, 0.034], [tw(sl - 0.054) + 0.006, sl - 0.054], [-tw(sl - 0.054) - 0.006, sl - 0.054]], 0.035);
    const gI = roundPoly([[-tw(0.05) + 0.008, 0.05], [tw(0.05) - 0.008, 0.05], [tw(sl - 0.07) - 0.008, sl - 0.07], [-tw(sl - 0.07) + 0.008, sl - 0.07]], 0.026);
    ws.add(mesh(extrude(gO, 0.008, { bevel: 0.002, bevelSeg: 2, holes: [reversed(gI)] }), seal, { pos: [0, 0, 0.008], cast: false })); }
  const wsGeo = extrude(wsShape, 0.006); ws.add(glassPane(wsGeo, tintWs, 'windshield', reflWs));
  { const fr = canvasTex(1024, 512, (g, W, H2) => { g.clearRect(0, 0, W, H2); g.fillStyle = '#000';
      const b = 22; g.fillRect(0, 0, W, b * 1.6); g.fillRect(0, H2 - b, W, b); g.fillRect(0, 0, b, H2); g.fillRect(W - b, 0, b, H2);
      for (let k = 0; k < 6; k++) { const r = 4.5 - k * 0.7; const off = b + 4 + k * 9; for (let x = off; x < W - off; x += 9) { g.beginPath(); g.arc(x, off + (b * 0.6), r, 0, TAU); g.fill(); g.beginPath(); g.arc(x, H2 - off, r, 0, TAU); g.fill(); } for (let y = off; y < H2 - off; y += 9) { g.beginPath(); g.arc(off, y, r, 0, TAU); g.fill(); g.beginPath(); g.arc(W - off, y, r, 0, TAU); g.fill(); } }
      g.fillRect(W / 2 - 70, b * 1.6, 140, 70); }, { srgb: true });
    const frit = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(wsShape.map(([x, y]) => new THREE.Vector2(x, y)))), new THREE.MeshStandardMaterial({ color: 0x050505, map: fr, transparent: true, roughness: 0.35, depthWrite: false }));
    { const uvA = frit.geometry.attributes.uv, pA = frit.geometry.attributes.position; for (let k = 0; k < uvA.count; k++) uvA.setXY(k, (pA.getX(k) + HW) / (2 * HW), pA.getY(k) / sl); }
    frit.position.z = -0.006; frit.renderOrder = 3; ws.add(frit); }
  { const rm = new THREE.Group(); rm.position.set(0, sl - 0.1, -0.006); ws.add(rm); // interior mirror on its glass foot
    rm.add(mesh(rbox(0.04, 0.05, 0.008, 0.004), satin)); rm.add(mesh(cyl(0.006, 0.006, 0.06, 12).rotateX(Math.PI / 2), satin, { pos: [0, -0.01, -0.032] }));
    rm.add(mesh(rbox(0.25, 0.068, 0.032, 0.014, 4), satin, { pos: [0, -0.035, -0.07], rot: [DIM.rake, 0, 0] }));
    rm.add(mesh(rbox(0.235, 0.055, 0.002, 0.01), new THREE.MeshPhysicalMaterial({ color: 0x6c7278, metalness: 1, roughness: 0.03 }), { pos: [0, -0.035, -0.087], rot: [DIM.rake, 0, 0] })); }
  for (const [x, a] of [[-0.42, 0.06], [0.24, 0.05]]) { // wiper arm + blade resting on the cowl
    const w = new THREE.Group(); w.position.set(x, 0.052, 0.026); w.rotation.z = a; ws.add(w);
    w.add(mesh(rbox(0.5, 0.012, 0.01, 0.004), satin, { pos: [0.25, 0, 0.006] })); w.add(mesh(rbox(0.62, 0.008, 0.016, 0.003), blackTex, { pos: [0.28, 0.006, 0.0] }));
    w.add(mesh(cyl(0.012, 0.014, 0.02, 20).rotateX(Math.PI / 2), satin, { pos: [0, 0, 0.0] }));
  }
  // roof: crowned with rolled edges, drip channels, rails, fin, third brake light
  const rhw = HW - H * Math.tan(DIM.tumble) - 0.004;
  body.add(mesh(panel({ u: [-rhw, rhw], v: [DIM.zR + 0.014, zA(H) - 0.004], step: 0.03, surf: (x, z) => [x, DIM.beltY + H + 0.006 + 0.016 * Math.max(0, 1 - (x / rhw) ** 2) * Math.max(0, 1 - ((z + 0.72) / 1.62) ** 2), z], outward: () => [0, 1, 0], roll: { u0: 0.03, u1: 0.03, v0: 0.03, v1: 0.03 } }), paint, { name: 'roof' }));
  for (const s of [1, -1]) {
    body.add(mesh(rbox(0.014, 0.012, zA(H) - DIM.zR - 0.06, 0.004), seal, { pos: [s * (rhw - 0.004), DIM.beltY + H - 0.002, (zA(H) + DIM.zR) / 2] }));
    body.add(mesh(rbox(0.03, 0.022, 1.95, 0.01), mat.brushed(0x2a2c2f, 6, 1), { pos: [s * 0.68, DIM.beltY + H + 0.075, -0.5] }));
    for (const z of [-1.4, -0.5, 0.4]) body.add(mesh(rbox(0.034, 0.06, 0.07, 0.012), blackTex, { pos: [s * 0.68, DIM.beltY + H + 0.045, z] }));
  }
  { const fin = []; for (let i = 0; i <= 16; i++) { const t = i / 16; fin.push([-0.07 + t * 0.15, 0.055 * Math.sin(Math.PI * (0.15 + 0.85 * t)) * (1 - 0.6 * t)]); } fin.push([0.08, 0.0], [-0.07, 0.0]);
    const fg = extrude(fin, 0.032, { bevel: 0.006, bevelSeg: 3 }); fg.rotateY(-Math.PI / 2); body.add(mesh(fg, paint, { pos: [0, DIM.beltY + H + 0.02, DIM.zR + 0.36] })); }
  body.add(mesh(rbox(0.3, 0.02, 0.03, 0.008), piano, { pos: [0, DIM.beltY + H - 0.01, DIM.zR - 0.004] }));
  body.add(mesh(rbox(0.26, 0.006, 0.006, 0.002), L.tail, { pos: [0, DIM.beltY + H - 0.01, DIM.zR - 0.018] }));

  // ---- rear: frame around the rear window, side-hinged tailgate, corner panels, lamps, spare wheel
  { const rhwB = HW - 0.004, rhwT = rhw; const ro = roundPoly([[-rhwB, 0], [rhwB, 0], [rhwT, H], [-rhwT, H]], [0, 0, 0.07, 0.07]);
    const rhole = roundPoly([[-0.8, 0.04], [0.8, 0.04], [0.8 - 0.02, 0.62], [-0.8 + 0.02, 0.62]], 0.035);
    const rf = extrude(ro, 0.04, { bevel: 0.005, bevelSeg: 3, holes: [reversed(rhole)] }); body.add(mesh(rf, paint, { pos: [0, DIM.beltY, DIM.zR + 0.03] }));
    const rgl = glassPane(extrude(roundPoly([[-0.812, 0.03], [0.812, 0.03], [0.79, 0.632], [-0.79, 0.632]], 0.035), 0.005), tintRear, 'glass_back'); rgl.position.set(0, DIM.beltY, DIM.zR + 0.032); body.add(rgl);
    const rseal = extrude(roundPoly([[-0.802, 0.038], [0.802, 0.038], [0.782, 0.622], [-0.782, 0.622]], 0.035), 0.025, { holes: [reversed(roundPoly([[-0.79, 0.048], [0.79, 0.048], [0.77, 0.612], [-0.77, 0.612]], 0.03))] });
    body.add(mesh(rseal, seal, { pos: [0, DIM.beltY, DIM.zR + 0.02], cast: false }));
    const rw = new THREE.Group(); rw.position.set(0, DIM.beltY + 0.09, DIM.zR - 0.006); rw.rotation.z = 0.25; body.add(rw);
    rw.add(mesh(rbox(0.5, 0.012, 0.01, 0.004), satin, { pos: [0.25, 0, 0] })); rw.add(mesh(cyl(0.014, 0.016, 0.02, 20).rotateX(Math.PI / 2), satin)); }
  const rearZ = (x, y) => DIM.zR - 0.007 * Math.max(0, 1 - (x / 0.95) ** 2) * Math.sin(Math.PI * clamp((y - 0.6) / 0.64));
  body.add(mesh(panel({ u: [-0.8, 0.8], v: [0.62, DIM.beltY - 0.002], step: 0.025, surf: (x, y) => [x, y, rearZ(x, y)], outward: () => [0, 0, -1], roll: { u0: 0.006, u1: 0.006, v0: 0.006, v1: 0.01 } }), paint, { name: 'tailgate' }));
  for (const s of [1, -1]) body.add(mesh(panel({ u: s > 0 ? [0.8 + GAP, HW - 0.022] : [-(HW - 0.022), -0.8 - GAP], v: [0.6, DIM.beltY], step: 0.02, surf: (x, y) => [x, y, rearZ(x, y)], outward: () => [0, 0, -1], roll: s > 0 ? { u0: 0.006, v1: 0.012 } : { u1: 0.006, v1: 0.012 } }), paint));
  body.add(mesh(box(1.86, 0.66, 0.01), inner, { pos: [0, 0.92, DIM.zR + 0.02], cast: false }));
  body.add(mesh(rbox(0.024, 0.07, 0.14, 0.01), mat.darkChrome(), { pos: [0.7, 0.95, DIM.zR - 0.012], rot: [0, Math.PI / 2, 0] })); // tailgate handle (opening side)
  for (const y of [0.78, 1.12]) body.add(mesh(rbox(0.05, 0.09, 0.03, 0.008), satin, { pos: [-0.83, y, DIM.zR - 0.012] })); // tailgate hinges (hinge side)
  const lens = (color, rough = 0.12) => { const m = new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: 0.1, normalMap: tex.honeycomb(256, 34).normal, normalScale: new THREE.Vector2(0.5, 0.5), clearcoat: 1, clearcoatRoughness: 0.03 }); m.userData.noWear = true; return m; };
  for (const s of [1, -1]) { // tail lamps on the corners: red tail / amber indicator / clear reverse segments in a dark housing
    const tl = new THREE.Group(); tl.position.set(s * 0.875, 0.97, DIM.zR - 0.012); body.add(tl);
    tl.add(mesh(rbox(0.1, 0.36, 0.03, 0.012), piano));
    tl.add(mesh(rbox(0.082, 0.16, 0.006, 0.01), lens(0x3a0402), { pos: [0, 0.085, -0.014] }));
    tl.add(mesh(rbox(0.082, 0.085, 0.006, 0.01), lens(0x6a3000), { pos: [0, -0.04, -0.014] }));
    tl.add(mesh(rbox(0.082, 0.07, 0.006, 0.01), lens(0x9aa0a4, 0.08), { pos: [0, -0.125, -0.014] }));
    tl.add(mesh(rbox(0.012, 0.14, 0.004, 0.004), L.tail, { pos: [s * 0.022, 0.085, -0.019] }));
    tl.add(mesh(rbox(0.06, 0.012, 0.004, 0.004), L.tail, { pos: [0, 0.15, -0.019] }));
  }
  { // spare wheel under a hard cover on a carrier, 4 cm clear of the bumper
    const SY = 1.19, SZ = DIM.zR - 0.2;
    const coverG = lathe([[0.001, 0.135], [0.32, 0.135], [0.405, 0.122], [0.44, 0.085], [0.45, 0.02], [0.45, -0.12], [0.001, -0.12]], 160); coverG.rotateX(Math.PI / 2);
    body.add(mesh(coverG, new THREE.MeshPhysicalMaterial({ color: 0x1c1e21, roughness: 0.62, metalness: 0, clearcoat: 0.15, clearcoatRoughness: 0.6, normalMap: (() => { const n = tex.leather().normal.clone(); n.repeat.set(12, 12); return n; })(), normalScale: new THREE.Vector2(0.05, 0.05) }), { pos: [0, SY, SZ] })); // matt grained vinyl cover (v8: sub-millimetre grain)
    const band = new THREE.CylinderGeometry(0.4525, 0.4525, 0.045, 160, 1, true); band.rotateX(Math.PI / 2); body.add(mesh(band, satin, { pos: [0, SY, SZ - 0.02] })); // satin black band (no chrome ring)
    const em = canvasTex(512, 256, (g, W, H2) => { g.fillStyle = '#0b0b0c'; g.fillRect(0, 0, W, H2); g.fillStyle = '#c9ccd0'; g.font = '600 96px "DejaVu Sans", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; if ('letterSpacing' in g) g.letterSpacing = '22px'; g.fillText('ATLAS', W / 2 + 11, H2 / 2 + 4); });
    body.add(mesh(extrude(roundRectShape(0.3, 0.08, 0.035), 0.008, { bevel: 0.002, bevelSeg: 2 }), new THREE.MeshPhysicalMaterial({ map: em, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.1 }), { pos: [0, SY, SZ - 0.137], rot: [0, Math.PI, 0] }));
    for (const y of [-0.22, 0.22]) body.add(mesh(rbox(0.86, 0.05, 0.035, 0.01), satin, { pos: [-0.38, SY + y, DIM.zR - 0.045] })); // carrier arms to the hinge side
    body.add(mesh(rbox(0.18, 0.18, 0.16, 0.03), satin, { pos: [0, SY, DIM.zR - 0.07] }));
  }

  // ---- front face (v8, Fable #4/#7): crowned centre panel between the fender fronts, pressed with one recessed satin-black band
  // that carries both lamps and the grille (a single graphic, not lamps glued beside a slatted grille)
  const bandMat = new THREE.MeshPhysicalMaterial({ color: 0x0c0d0e, metalness: 0.1, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.35, normalMap: (() => { const n = tex.leather().normal.clone(); n.repeat.set(10, 10); return n; })(), normalScale: new THREE.Vector2(0.08, 0.08) });
  const faceZ = (x) => DIM.zF + 0.004 + 0.006 * Math.max(0, 1 - (x / HOODW) ** 2);
  body.add(mesh(panel({ u: [-HOODW, HOODW], v: [0.69, 1.214], step: 0.004, normal: 'fd', surf: (x, y) => [x, y, faceZ(x)], outward: () => [0, 0, 1],
    roll: { u0: 0.012, u1: 0.012, v0: 0.008, v1: 0.012 }, cuts: [{ u: 0, v: LAMP.y, w: 1.4, h: 0.3, r: 0.045, roll: 0.018 }] }), paint, { name: 'frontPanel' }));
  const BZ = DIM.zF - 0.012; // band surface, 16 mm behind the paint
  body.add(mesh(panel({ u: [-0.715, 0.715], v: [0.77, 1.1], step: 0.005, surf: (x, y) => [x, y, BZ], outward: () => [0, 0, 1],
    cuts: [{ u: -LAMP.x, v: LAMP.y, r: 0.099, roll: 0.007 }, { u: LAMP.x, v: LAMP.y, r: 0.099, roll: 0.007 }, { u: 0, v: LAMP.y, w: 0.72, h: 0.22, r: 0.02, roll: 0.008 },
      { u: -0.645, v: LAMP.y, w: 0.05, h: 0.11, r: 0.008, roll: 0.005 }, { u: 0.645, v: LAMP.y, w: 0.05, h: 0.11, r: 0.008, roll: 0.005 }] }), bandMat, { name: 'band' }));
  for (const sx of [1, -1]) { body.add(mesh(rbox(0.05, 0.11, 0.004, 0.008), lens(0x7a3a06), { pos: [sx * 0.645, LAMP.y, BZ - 0.006] })); body.add(mesh(rbox(0.016, 0.05, 0.004, 0.004), L.amber, { pos: [sx * 0.645, LAMP.y, BZ - 0.009] })); body.add(mesh(box(0.06, 0.12, 0.004), inner, { pos: [sx * 0.645, LAMP.y, BZ - 0.014], cast: false })); } // vertical indicators inside the band
  for (const sx of [1, -1]) { const h = headlamp(L); h.position.set(sx * LAMP.x, LAMP.y, LAMP.z); body.add(h); }
  { // grille: five profiled louvre blades in the band opening, coarse mesh and the radiator behind
    const blade = roundPoly([[-0.011, 0.012], [0.011, 0.017], [0.012, 0.009], [-0.012, 0.003]], 0.002, 2);
    for (let i = 0; i < 4; i++) { const y = LAMP.y - 0.075 + i * 0.05; body.add(mesh(sweepX(blade.map(([a, b]) => [a + y, b + BZ - 0.032]), -0.356, 0.356, { nx: 2, caps: true }), bandMat)); }
    for (const x of [-0.2, 0, 0.2]) body.add(mesh(box(0.008, 0.22, 0.03), bandMat, { pos: [x, LAMP.y, BZ - 0.025] })); // vertical blade supports
    const hc = tex.honeycomb(); const hcA = hc.alpha.clone(); hcA.repeat.set(8, 2.8); const hcN = hc.normal.clone(); hcN.repeat.set(8, 2.8);
    body.add(mesh(new THREE.PlaneGeometry(0.74, 0.23), new THREE.MeshPhysicalMaterial({ color: 0x0b0b0c, metalness: 0.4, roughness: 0.45, alphaMap: hcA, alphaTest: 0.5, normalMap: hcN, side: THREE.DoubleSide }), { pos: [0, LAMP.y, BZ - 0.06] }));
    const fin = tex.honeycomb(256, 60); const fm = new THREE.MeshStandardMaterial({ color: 0x17181a, metalness: 0.6, roughness: 0.55, normalMap: fin.normal, normalScale: new THREE.Vector2(1.2, 1.2) }); fm.normalMap = fm.normalMap.clone(); fm.normalMap.repeat.set(12, 4);
    body.add(mesh(new THREE.PlaneGeometry(0.74, 0.23), fm, { pos: [0, LAMP.y, BZ - 0.11] })); // radiator core
    body.add(mesh(box(1.5, 0.42, 0.01), inner, { pos: [0, LAMP.y, BZ - 0.16], cast: false })); }

  // ---- bumpers (v8, Fable #8): one moulded grained shell each, wrapping 0.3 m round the corners, lamps recessed in it
  function bumperShell(prof, half, xe, wrapK, dir, crown = 0.012) {
    const N = 140, secs = [];
    const zb = prof.reduce((m, [, z]) => (dir > 0 ? Math.min(m, z) : Math.max(m, z)), dir > 0 ? 9 : -9), yc = prof.reduce((m, [y]) => m + y, 0) / prof.length;
    const depth = prof.reduce((m, [, z]) => Math.max(m, Math.abs(z - zb)), 1e-6);
    for (let i = 0; i <= N; i++) {
      const tt = -1 + 2 * i / N, x = xe * Math.sign(tt) * Math.pow(Math.abs(tt), 0.8); const e = Math.max(0, Math.abs(x) - half) / (xe - half);
      const dz = -dir * wrapK * e * e; const k = Math.sin(0.5 * Math.PI * smoothstep(0.7, 1, e)) ** 2; // the ends close to a small rounded nose
      secs.push(prof.map(([y, z]) => { const f = Math.abs(z - zb) / depth; return V3(x, yc + (y - yc) * (1 - 0.7 * k), zb + (z - zb) * (1 - 0.85 * k) + dz + dir * crown * (1 - (x / xe) ** 2) * f); }));
    }
    return closedLoft(secs);
  }
  // v8: 190 mm tall grained shell with 12 mm of crown, capped ends that stop 15 mm short of the flare; no fog lamps
  const fProf = roundPoly([[0.67, 2.285], [0.67, 2.395], [0.648, 2.44], [0.52, 2.448], [0.49, 2.43], [0.48, 2.30]], [0, 0.02, 0.018, 0.012, 0.012, 0.008], 4);
  body.add(mesh(bumperShell(fProf, 0.6, 0.972, 0.2, 1), flareMat, { name: 'bumperF' })); /* ends flush with the body side */
  const fFace = (x) => 2.446 + 0.012 * (1 - (x / 0.972) ** 2) - 0.2 * (Math.max(0, Math.abs(x) - 0.6) / 0.372) ** 2; // bumper face z at mid height
  const rFace = (x) => DIM.zR + 0.01 - 0.1288 - 0.0096 * (1 - (x / 0.972) ** 2) + 0.2 * (Math.max(0, Math.abs(x) - 0.6) / 0.372) ** 2;
  for (const s of [1, -1]) body.add(mesh(torus(0.018, 0.0055, 10, 24, Math.PI), satin, { pos: [s * 0.36, 0.47, 2.39], rot: [0, 0, Math.PI] })); // tow eyes under the bumper
  { // skid plate: formed steel, satin black powder coat, two folds
    const sk = sweepX([[0.47, 2.37], [0.432, 2.33], [0.416, 2.2], [0.42, 2.0]], -0.42, 0.42, { nx: 2 }); const skm = mat.satinBlack(); skm.side = THREE.DoubleSide; skm.userData.grimeK = 0.3;
    body.add(mesh(sk, skm, { name: 'skid' })); }
  body.add(mesh(box(1.7, 0.22, 0.02), inner, { pos: [0, 0.57, 2.28], cast: false }));
  body.add(mesh(box(1.36, 0.3, 0.012), inner, { pos: [0, 0.55, 2.05], cast: false })); // splash shield: the far wheel no longer shows under the bumper

  { // licence plates (fictional German-style): condensed glyphs, registration seals, embossed border
    const pl = canvasTex(1040, 220, (g, W, H2) => { g.fillStyle = '#f2f2ec'; g.fillRect(0, 0, W, H2); g.strokeStyle = '#151515'; g.lineWidth = 7; g.strokeRect(9, 9, W - 18, H2 - 18);
      g.fillStyle = '#1f3f9a'; g.fillRect(12, 12, 90, H2 - 24); g.fillStyle = '#fff'; g.font = '700 60px "DejaVu Sans Condensed", "DejaVu Sans", Arial'; g.textAlign = 'center'; g.fillText('D', 57, H2 - 36);
      g.strokeStyle = '#f1c40f'; g.lineWidth = 4; for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; g.beginPath(); g.arc(57 + Math.cos(a) * 25, 62 + Math.sin(a) * 25, 3, 0, TAU); g.stroke(); }
      g.fillStyle = '#141414'; g.textBaseline = 'middle'; g.font = '700 158px "DejaVu Sans Condensed", "DejaVu Sans", Arial'; g.textAlign = 'left';
      g.fillText('CF', 128, 118); g.fillText('ATLAS', 470, 118);
      for (const [y, c] of [[84, '#2c6fc0'], [146, '#c97a2a']]) { g.fillStyle = c; g.beginPath(); g.arc(398, y, 19, 0, TAU); g.fill(); g.strokeStyle = '#ffffffcc'; g.lineWidth = 2; g.beginPath(); g.arc(398, y, 15, 0, TAU); g.stroke(); g.fillStyle = '#ffffffaa'; g.fillRect(392, y - 6, 12, 12); } }); /* v8: registration seals at their real size */
    const plm = new THREE.MeshPhysicalMaterial({ map: pl, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2, normalMap: tex.orangePeel(), normalScale: new THREE.Vector2(0.15, 0.15) });
    body.add(mesh(rbox(0.532, 0.124, 0.008, 0.004), bandMat, { pos: [0, 0.575, fFace(0) + 0.002] })); // black plinth fully inside the bumper face
    body.add(mesh(new THREE.PlaneGeometry(0.52, 0.11), plm, { pos: [0, 0.575, fFace(0) + 0.0065] }));
    const rz = rFace(0);
    body.add(mesh(rbox(0.532, 0.124, 0.008, 0.004), bandMat, { pos: [0, 0.575, rz - 0.002] }));
    body.add(mesh(new THREE.PlaneGeometry(0.52, 0.11), plm, { pos: [0, 0.575, rz - 0.0065], rot: [0, Math.PI, 0] })); // rear plate on the bumper face, under the spare
    for (const x of [-0.16, 0.16]) body.add(mesh(rbox(0.05, 0.008, 0.012, 0.003), mat.emissive(0xfff4e0, 0.6), { pos: [x, 0.648, rz - 0.003] })); // plate lamps
  }
  body.add(mesh(bumperShell(fProf.map(([y, z]) => [y, DIM.zR + 0.01 - (z - 2.285) * 0.8]), 0.6, 0.972, 0.2, -1, 0.0096), flareMat, { name: 'bumperR' }));
  body.add(mesh(box(1.7, 0.3, 0.02), inner, { pos: [0, 0.56, DIM.zR + 0.03], cast: false }));
  for (const s of [1, -1]) { body.add(mesh(rbox(0.118, 0.042, 0.004, 0.006), inner, { pos: [s * 0.7, 0.575, rFace(0.7) - 0.0005], cast: false })); body.add(mesh(rbox(0.11, 0.034, 0.003, 0.006), lens(0x9a0c06, 0.15), { pos: [s * 0.7, 0.575, rFace(0.7) - 0.0015] })); } // bumper reflectors in black pockets
  { const mf = mat.rubber(0x070707, 0.8); mf.userData.grimeK = 0.1; for (const s of [1, -1]) body.add(mesh(rbox(0.2, 0.24, 0.008, 0.006), mf, { pos: [s * (DIM.track / 2), 0.34, DIM.axleR - DIM.archR - 0.03] })); } // rear mud flaps
  body.add(mesh(rbox(0.098, 0.048, 0.004, 0.008), inner, { pos: [0.46, 0.575, rFace(0.46) - 0.0005], cast: false })); body.add(mesh(rbox(0.09, 0.04, 0.003, 0.008), lens(0x8a0a05), { pos: [0.46, 0.575, rFace(0.46) - 0.0015] })); // rear fog
  body.add(mesh(rbox(0.098, 0.048, 0.004, 0.008), inner, { pos: [-0.46, 0.575, rFace(0.46) - 0.0005], cast: false })); body.add(mesh(rbox(0.09, 0.04, 0.003, 0.008), lens(0x9aa0a4, 0.08), { pos: [-0.46, 0.575, rFace(0.46) - 0.0015] })); // second reverse lamp
  const tips = [];
  { // v10 (Fable D7, AD #6): one exit. Rolled-lip stainless tip slid over the tailpipe, reducer with heat tint, band clamp, soot inside
    const s = 1, tg = new THREE.Group(); tg.position.set(s * 0.55, 0.4, -2.45 + RZ); tg.userData.p0 = tg.position.clone(); body.add(tg); tips.push(tg);
    const ss = new THREE.MeshPhysicalMaterial({ color: 0xb9bcc0, metalness: 1, roughness: 0.16, clearcoat: 0.2, envMapIntensity: 1.1, normalMap: tex.brushed().normal, normalScale: new THREE.Vector2(0.25, 0.25) }); ss.userData.noWear = true;
    // tip shell: outer wall, rolled lip at the exit (z = 0), inner wall back to the reducer; local -z is the exit direction after the flip
    const prof = [[0.0335, 0.17], [0.0368, 0.165], [0.0378, 0.15], [0.0378, 0.012], [0.0372, 0.004], [0.0352, -0.0005], [0.033, 0.003], [0.0326, 0.012], [0.0326, 0.15]];
    const tip = lathe(prof, 72); tip.rotateX(Math.PI / 2); tg.add(mesh(tip, ss, { name: 'exhaust' }));
    const red = lathe([[0.0378, 0.15], [0.033, 0.178], [0.0292, 0.19], [0.0292, 0.2]], 48); red.rotateX(Math.PI / 2);
    const tintM = new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.32, map: canvasTex(8, 128, (c, w, h) => { const gr = c.createLinearGradient(0, 0, 0, h); [[0, '#a7a9ac'], [0.25, '#c4a15e'], [0.45, '#9a5e3d'], [0.62, '#5d3f72'], [0.8, '#3e5c8a'], [1, '#55585c']].forEach(([o, col]) => gr.addColorStop(o, col)); c.fillStyle = gr; c.fillRect(0, 0, w, h); }) });
    tintM.userData.noWear = true; tg.add(mesh(red, tintM));
    const soot = new THREE.MeshStandardMaterial({ color: 0x0a0908, roughness: 0.95, side: THREE.BackSide }); soot.userData.noWear = true;
    tg.add(mesh(cyl(0.0322, 0.0322, 0.15, 40, true).rotateX(Math.PI / 2), soot, { pos: [0, 0, 0.078] })); // sooted bore
    tg.add(mesh(new THREE.RingGeometry(0.0326, 0.0352, 48), new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: 0.9, transparent: true, opacity: 0.55, depthWrite: false }), { pos: [0, -0.0035, 0.002], rot: [0, Math.PI, 0], cast: false })); // soot on the lip
    // band clamp around the slip joint, two bolts
    const clampM = mat.brushed(0x8f9296, 4, 1); clampM.roughness = 0.4;
    tg.add(mesh(new THREE.CylinderGeometry(0.0395, 0.0395, 0.018, 48, 1, true).rotateX(Math.PI / 2), clampM, { pos: [0, 0, 0.14] }));
    for (const dx of [-0.009, 0.009]) tg.add(mesh(cyl(0.004, 0.004, 0.03, 12), mat.matte(0x3a3a38, 0.5, 0.8), { pos: [dx, -0.048, 0.14] }));
    tg.add(mesh(rbox(0.03, 0.012, 0.016, 0.003), clampM, { pos: [0, -0.042, 0.14] }));
  }
  root.userData.exhaustTips = tips;
  // ---- wheels + underbody (unsprung, outside the rocking body)
  const wheels = [];
  for (const [x, z] of [[1, DIM.axleF], [-1, DIM.axleF], [1, DIM.axleR], [-1, DIM.axleR]]) { const w = buildWheel(); w.position.set(x * DIM.track / 2, DIM.tireR, z); if (x < 0) w.rotation.y = Math.PI; root.add(w); wheels.push(w); }
  root.userData.wheels = wheels; root.userData.body = body;
  const chassis = mat.paint(0x121314, { rough: 0.55, metal: 0.4, flake: false, coat: 0.3 }); const iron = mat.castIron(2); chassis.userData.grimeK = 0.4; iron.userData.grimeK = 0.15; iron.color.set(0x1d1e1f); /* underbody stays dark: full road film made the diff read as a pale ghost */
  for (const zc of [DIM.axleF, DIM.axleR]) {
    const AY = DIM.tireR;
    root.add(mesh(cyl(0.042, 0.042, DIM.track - 0.25, 32).rotateZ(Math.PI / 2), iron, { pos: [0, AY, zc] }));
    { const dir = zc > 0 ? -1 : 1; const h = lathe([[0.06, -0.09], [0.1, -0.075], [0.118, -0.035], [0.12, 0.01], [0.112, 0.045], [0.07, 0.07], [0.03, 0.075]], 48); h.rotateX(dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      root.add(mesh(h, iron, { pos: [0.08, AY + 0.005, zc] }));
      const cov = mesh(cyl(0.105, 0.112, 0.02, 48).rotateX(Math.PI / 2), iron, { pos: [0.08, AY + 0.005, zc + dir * 0.078] }); root.add(cov);
      for (let i = 0; i < 10; i++) { const a = i * TAU / 10; root.add(mesh(cyl(0.006, 0.006, 0.01, 6).rotateX(Math.PI / 2), mat.machined(0x6a6c6e), { pos: [0.08 + Math.cos(a) * 0.098, AY + 0.005 + Math.sin(a) * 0.098, zc + dir * 0.09] })); }
      root.add(mesh(cyl(0.032, 0.036, 0.07, 24).rotateX(Math.PI / 2), iron, { pos: [0.08, AY + 0.01, zc - dir * 0.12] })); } // pinion nose
    for (const s of [1, -1]) { // coil spring + damper
      const pts = []; for (let i = 0; i <= 160; i++) { const t = i / 160; const a = t * 6.5 * TAU; pts.push([s * 0.58 + Math.cos(a) * 0.065, DIM.tireR + 0.05 + t * 0.22, zc + (zc > 0 ? -0.18 : 0.18) + Math.sin(a) * 0.065]); }
      root.add(mesh(tube(curve(pts), 0.011, { tubular: 400, radial: 8 }), chassis));
      root.add(mesh(cyl(0.022, 0.022, 0.3, 20), mat.matte(0x1a1b1c, 0.5, 0.5), { pos: [s * 0.58, DIM.tireR + 0.16, zc + (zc > 0 ? -0.18 : 0.18)] }));
    }
  }
  for (const s of [1, -1]) root.add(mesh(rbox(0.07, 0.13, DIM.zF - DIM.zR - 0.5, 0.01), chassis, { pos: [s * 0.46, 0.5, (DIM.zF + DIM.zR) / 2 - 0.05] })); // frame rails
  root.add(mesh(rbox(0.3, 0.2, 0.36, 0.03), iron, { pos: [0.08, 0.47, 0.35] })); // transfer case
  for (const [z0, z1] of [[0.55, DIM.axleF - 0.12], [0.17, DIM.axleR + 0.12]]) root.add(mesh(tube(curve([[0.08, 0.46, z0], [0.08, 0.44, z1]]), 0.028, { tubular: 8, radial: 16 }), chassis)); // prop shafts
  root.add(mesh(rbox(0.7, 0.18, 0.5, 0.03), chassis, { pos: [-0.12, 0.45, -0.25] })); // fuel tank
  { const can = new THREE.CapsuleGeometry(0.1, 0.3, 8, 24); can.rotateX(Math.PI / 2); can.scale(1.4, 0.8, 1); root.add(mesh(can, (() => { const m = mat.castAlu(0x2a2a2a, 3); m.roughness = 0.7; m.metalness = 0.6; m.userData.grimeK = 0.3; return m; })(), { pos: [0.0, 0.47, DIM.zR + 0.42] })); root.userData.silencer = true; } // silencer, tucked forward
  { // v10: aluminised tailpipe: from the front pipe to the silencer, out of it sweeping left, then straight and coaxial into the tip
    const pipeM = new THREE.MeshStandardMaterial({ color: 0x77736c, metalness: 0.55, roughness: 0.62 }); pipeM.userData.grimeK = 0.8;
    root.add(mesh(tube(curve([[0.18, 0.45, 1.2], [0.2, 0.44, 0.4], [0.12, 0.45, -0.6], [0.0, 0.47, DIM.zR + 0.62]]), 0.028, { tubular: 120, radial: 18 }), pipeM));
    const zt = -2.45 + RZ + 0.2; // where the reducer begins (tip local z 0.2)
    root.add(mesh(tube(new THREE.CatmullRomCurve3([V3(0.0, 0.47, DIM.zR + 0.22), V3(0.12, 0.46, DIM.zR + 0.12), V3(0.42, 0.43, zt + 0.32), V3(0.53, 0.405, zt + 0.12), V3(0.55, 0.4, zt + 0.02), V3(0.55, 0.4, zt - 0.005)], false, 'centripetal'), 0.0292, { tubular: 140, radial: 18 }), pipeM));
    const hang = new THREE.Group(); hang.position.set(0.48, 0.42, zt + 0.22); root.add(hang); // rubber hanger to the frame rail
    hang.add(mesh(cyl(0.005, 0.005, 0.07, 10), mat.castIron(1), { pos: [0, 0.035, 0] })); hang.add(mesh(rbox(0.05, 0.035, 0.025, 0.008), mat.rubber(0x0b0b0b), { pos: [0, 0.075, 0] }));
    hang.add(mesh(rbox(0.012, 0.05, 0.04, 0.003), mat.castIron(1), { pos: [-0.01, 0.105, 0] }));
  }
  root.add(mesh(box(1.7, 0.06, DIM.zF - DIM.zR - 0.1), mat.matte(0x070707, 0.9), { pos: [0, 0.55, (DIM.zF + DIM.zR) / 2], cast: true })); // underbody pan
  return root;
}
