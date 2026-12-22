// SIYAYA DIGITAL — the toy floatplane of the browser game "Alpenglow" (a floatplane over an alpine lake at golden hour).
// A chunky high-wing bush plane in the film's glossy toy style: cream clear-coated body with a coral-red stripe and wingtips,
// gold spinner and pinstripe, charcoal struts and prop, black-glass round windows, two cream floats on struts.
//
// Local frame: nose along +z, up +y, the right wing along -x (so +x is the plane's left), origin at the centre of gravity.
// Metres: wingspan 0.34, length 0.26 (spinner tip z = +0.142, tail tip z = -0.114).
//
//   buildFloatplane() -> { group, prop, setProp(angle, spin), parts }
//   planeSparkles(sprites, pathFn, t, { seed, rate, life, cam })   gold wingtip glitter, a pure function of t
//
// Every smooth shape is one signed-distance field meshed with surface nets (engine/sdfmesh.js): the fuselage, cowl, tail, fin,
// stabilisers and wing are blended into one skin, so there are no seams and no sharp edges anywhere; normals come from the field.
// The livery (stripe, wingtips, fin tip, pinstripe, waterline) is painted in the fragment shader from the object-space position,
// so its edges stay crisp at any distance (the shader reads object-space positions: userData.objectSpace / noBatch are set).
import * as THREE from 'three';
import { surfaceNets, smin, sdEllipsoid, sdCapsule, gradient } from '../../engine/sdfmesh.js';
import { mergeGeometries } from '../../engine/geometry.js';
import { rng, smoothstep, TAU } from '../../engine/math.js';
import { toy, COL, shadowed } from './toy.js';

export const PLANE = { span: 0.34, length: 0.26, noseZ: 0.146, tailZ: -0.114, tipX: 0.17, tipY: 0.058, tipZ: 0.012, floatX: 0.066, floatY: -0.094 };
const CORAL = 0xe5513d; // coral-red livery (a touch deeper than COL.coral so it reads as paint, not as salmon)

// ------------------------------------------------------------------------------------------------ the signed-distance fields
// small scalar helpers (no allocation inside the field: it is evaluated a few million times)
const len2 = (a, b) => Math.sqrt(a * a + b * b);
// rounded rectangle slab: 2D rounded rectangle (half sizes ha, hb, corner radius rp) in (a, b), thickened along c by ht and
// rounded by rr, so every edge is a fillet of radius rr
function slab(a, b, c, ha, hb, rp, rr) {
  const qa = Math.abs(a) - (ha - rp), qb = Math.abs(b) - (hb - rp);
  const d2 = len2(Math.max(qa, 0), Math.max(qb, 0)) + Math.min(Math.max(qa, qb), 0) - rp; // 2D distance
  const wa = d2 + rr, wc = Math.abs(c) - 0.0006; // thin core, the rounding gives the thickness
  return Math.min(Math.max(wa, wc), 0) + len2(Math.max(wa, 0), Math.max(wc, 0)) - rr;
}
const FIN_LEAN = 0.4, FIN_C = [0, 0.052, -0.1];
const FIN_D = [Math.cos(FIN_LEAN), -Math.sin(FIN_LEAN)], FIN_N = [Math.sin(FIN_LEAN), Math.cos(FIN_LEAN)]; // (y, z) of the fin's up axis (leaning back) and its chord axis

const _p = new THREE.Vector3();
function ell(x, y, z, cx, cy, cz, rx, ry, rz) { _p.set(x, y, z); return sdEllipsoid(_p, [cx, cy, cz], [rx, ry, rz]); }
function cone(x, y, z, a, b, ra, rb) { _p.set(x, y, z); return sdCapsule(_p, a, b, ra, rb); }

// the airframe: cabin + cowl + tail cone + fin + stabilisers + wing, one blended skin
export function airframeSDF(p) {
  const x = p.x, y = p.y, z = p.z;
  let d = ell(x, y, z, 0, 0.002, 0.0, 0.05, 0.052, 0.085); // the fat round cabin
  d = smin(d, ell(x, y, z, 0, 0.0, 0.078, 0.046, 0.046, 0.04), 0.02); // the big round cowl
  d = smin(d, cone(x, y, z, [0, 0.006, -0.036], [0, 0.0165, -0.11], 0.042, 0.0095), 0.03); // tail cone
  if (y > -0.02) { // the surfaces above the cabin are skipped for everything below it (the field only has to be right near them)
    const wing = slab(x, y - 0.058, z - 0.012, 0.17, 0.04, 0.036, 0.0076); // high straight wing, rounded tips
    d = smin(d, wing, 0.007);
    const yl = (y - FIN_C[1]) * FIN_D[0] + (z - FIN_C[2]) * FIN_D[1], zl = (y - FIN_C[1]) * FIN_N[0] + (z - FIN_C[2]) * FIN_N[1];
    d = smin(d, slab(zl, yl, x, 0.036, 0.04, 0.026, 0.0048), 0.012); // the rounded fin
    d = smin(d, slab(x, z + 0.104, y - 0.0145, 0.058, 0.027, 0.024, 0.0045), 0.01); // stabilisers
  }
  return d;
}
// one float (pontoon): an egg with an upswept bow; centred on x = 0
export function floatSDF(p) {
  const x = p.x, y = p.y - PLANE.floatY, z = p.z;
  let d = ell(x, y, z, 0, 0, -0.008, 0.0215, 0.0215, 0.09);
  d = smin(d, ell(x, y, z, 0, 0.008, 0.07, 0.0155, 0.016, 0.04), 0.022);
  return d;
}

function meshFromSDF(sdf, bmin, bmax, cell) {
  const g = surfaceNets(sdf, bmin, bmax, cell);
  return g;
}

// ------------------------------------------------------------------------------------------------ the livery shader
const GLSL_LIVERY = /* glsl */`
varying vec3 vOP;
float cfAA(float d) { float w = max(fwidth(d) * 0.8, 1e-5); return smoothstep(-w, w, d); } /* 1 where d > 0, with a one-pixel edge */
float cfBand(float v, float lo, float hi) { return cfAA(v - lo) * cfAA(hi - v); }
`;
function livery(kind) {
  const coral = new THREE.Color(CORAL), gold = new THREE.Color(COL.gold);
  const C = (c) => `vec3(${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)})`;
  const body = /* glsl */`
    vec3 p = vOP; vec3 base = diffuseColor.rgb; vec3 col = base;
    float ay = 0.002;                                                            /* the cabin axis height */
    float dy = p.y - ay; float rr = length(vec2(p.x, dy));
    float Rz = 0.062;
    float onBody = cfAA(Rz - rr) * cfAA(0.1 - p.z) * cfAA(p.z + 0.06) * cfAA(0.056 - p.y);
    float phi = atan(dy, max(abs(p.x), 1e-4));                                  /* angle below the horizontal, the same all along the taper */
    float stripe = cfBand(phi, -0.52, -0.2) * onBody;
    float pin = cfBand(phi, -0.605, -0.575) * onBody;
    col = mix(col, ${C(coral)}, stripe); col = mix(col, ${C(gold)}, pin);
    float tips = cfAA(abs(p.x) - (0.137 - 1.6 * (p.z - 0.012) * (p.z - 0.012))) * cfAA(p.y - 0.03);     /* wingtips */
    float stabTips = cfAA(abs(p.x) - 0.036) * cfAA(0.03 - p.y) * cfAA(-0.06 - p.z);                  /* stabiliser tips */
    float finTip = cfAA(p.y - (0.072 + 0.55 * (p.z + 0.1))) * cfAA(-0.06 - p.z) * cfAA(0.012 - abs(p.x)); /* the top of the fin */
    col = mix(col, ${C(coral)}, max(max(tips, stabTips), finTip));
    diffuseColor.rgb = col;`;
  const flt = /* glsl */`
    vec3 p = vOP; vec3 base = diffuseColor.rgb; vec3 col = base;
    float ry = p.y - (${PLANE.floatY.toFixed(4)});
    float coralLow = cfAA(-0.0055 - ry);                                         /* the boot-top below the waterline */
    float pin = cfBand(ry, -0.0035, -0.0015);
    col = mix(col, ${C(gold)}, pin); col = mix(col, ${C(coral)}, coralLow);
    diffuseColor.rgb = col;`;
  return kind === 'body' ? body : flt;
}
function liveryMaterial(kind) {
  const m = toy.plastic(COL.cream); m.name = 'plane_' + kind;
  const code = livery(kind);
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vOP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vOP = position;');
    sh.fragmentShader = GLSL_LIVERY + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + code);
  };
  m.customProgramCacheKey = () => 'cfPlaneLivery_' + kind;
  m.userData.objectSpace = true; m.userData.noBatch = true;
  return m;
}

// ------------------------------------------------------------------------------------------------ small parts
// a capsule strut between two points
function strutGeo(a, b, r, seg = 14) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b); const L = A.distanceTo(B);
  const g = new THREE.CapsuleGeometry(r, Math.max(L - 2 * r, 1e-4), 8, seg);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1))); return g;
}
// a flattened ellipsoid pad lying on the airframe skin: found by marching from `from` along `dir` to the surface
function pad(sdf, from, dir, radii, upHint, sink = 0.0008) {
  const o = new THREE.Vector3(...from), d = new THREE.Vector3(...dir).normalize();
  let lo = 0, hi = 0.2; /* the field is positive outside, negative inside: bisect the first zero crossing */
  const at = (s) => sdf(_p.copy(o).addScaledVector(d, s));
  let s0 = 0; for (let s = 0; s < 0.2; s += 0.002) { if (at(s) < 0) { lo = Math.max(0, s - 0.002); hi = s; break; } s0 = s; }
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; at(m) > 0 ? lo = m : hi = m; }
  const P = o.clone().addScaledVector(d, (lo + hi) / 2); const n = gradient(sdf, P, 2e-4);
  const t = new THREE.Vector3().crossVectors(new THREE.Vector3(...upHint), n).normalize(); const u = new THREE.Vector3().crossVectors(n, t).normalize();
  const g = new THREE.SphereGeometry(1, 28, 16); g.scale(radii[0], radii[1], radii[2]);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(t, u, n).setPosition(P.addScaledVector(n, -sink))); return g;
}

// the propeller disc: a soft translucent disc with a faint two-blade sheen
function discTexture() {
  if (typeof document === 'undefined') return null; /* node checks */
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); const R = 128;
  g.clearRect(0, 0, 256, 256);
  const radial = g.createRadialGradient(R, R, 0, R, R, R);
  radial.addColorStop(0, 'rgba(255,255,255,0)'); radial.addColorStop(0.2, 'rgba(255,255,255,0.10)'); radial.addColorStop(0.62, 'rgba(255,255,255,0.20)');
  radial.addColorStop(0.9, 'rgba(255,255,255,0.30)'); radial.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = radial; g.fillRect(0, 0, 256, 256);
  if (g.createConicGradient) { // two opposite brighter sweeps, the memory of the blades
    const cg = g.createConicGradient(0.3, R, R); const stops = 24;
    for (let i = 0; i <= stops; i++) { const u = i / stops; const w = Math.pow(Math.abs(Math.cos(u * Math.PI * 2)), 6); cg.addColorStop(u, `rgba(255,255,255,${(0.04 + 0.16 * w).toFixed(3)})`); }
    g.globalCompositeOperation = 'destination-in'; /* keep only where the radial alpha exists, scaled by the sweep */
    const mask = g.createRadialGradient(R, R, 0, R, R, R); mask.addColorStop(0, 'rgba(0,0,0,0)'); mask.addColorStop(0.2, 'rgba(0,0,0,1)'); mask.addColorStop(0.97, 'rgba(0,0,0,1)'); mask.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = mask; g.fillRect(0, 0, 256, 256);
    g.globalCompositeOperation = 'source-over'; g.fillStyle = cg; g.beginPath(); g.arc(R, R, R * 0.97, 0, TAU); g.arc(R, R, R * 0.2, 0, TAU, true); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ------------------------------------------------------------------------------------------------ the plane
export function buildFloatplane({ cell = 0.0029 } = {}) {
  const group = new THREE.Group(); group.name = 'floatplane';
  const parts = {};

  // airframe
  const gA = meshFromSDF(airframeSDF, [-0.182, -0.058, -0.17], [0.182, 0.118, 0.124], cell);
  const body = new THREE.Mesh(gA, liveryMaterial('body')); body.name = 'airframe'; parts.airframe = body; group.add(body);

  // floats (two identical eggs, translated, so no mirrored winding)
  const gF = meshFromSDF(floatSDF, [-0.03, PLANE.floatY - 0.03, -0.108], [0.03, PLANE.floatY + 0.034, 0.116], cell * 1.1);
  const fm = liveryMaterial('float'); parts.floats = [];
  for (const s of [-1, 1]) { const f = new THREE.Mesh(gF, fm); f.position.x = s * PLANE.floatX; f.name = s < 0 ? 'float_R' : 'float_L'; group.add(f); parts.floats.push(f); }

  // struts: wing struts, float struts, a spreader between the floats (charcoal rubber)
  const sg = [];
  for (const s of [-1, 1]) {
    sg.push(strutGeo([s * 0.04, -0.02, 0.014], [s * 0.112, 0.053, 0.013], 0.004)); /* wing strut */
    sg.push(strutGeo([s * 0.026, -0.04, 0.05], [s * 0.064, -0.08, 0.052], 0.0036)); /* float struts, front and back */
    sg.push(strutGeo([s * 0.026, -0.042, -0.036], [s * 0.064, -0.08, -0.04], 0.0036));
  }
  sg.push(strutGeo([-PLANE.floatX, -0.078, 0.05], [PLANE.floatX, -0.078, 0.05], 0.003)); /* spreader */
  const struts = new THREE.Mesh(mergeGeometries(sg), toy.rubber(COL.charcoal)); struts.name = 'struts'; parts.struts = struts; group.add(struts);

  // black-glass round windows (two a side) and the windscreen, lying on the skin
  const wg = [];
  for (const s of [-1, 1]) for (const z of [0.03, -0.03]) wg.push(pad(airframeSDF, [s * 0.1, 0.02, z], [-s, 0, 0], [0.0148, 0.0148, 0.0036], [0, 1, 0]));
  wg.push(pad(airframeSDF, [0, 0.1, 0.056], [0, -1, 0], [0.034, 0.013, 0.0038], [0, 0, 1])); /* windscreen: wide, on the nose-to-cabin shoulder */
  const glass = new THREE.Mesh(mergeGeometries(wg), toy.blackGlass()); glass.name = 'glass'; parts.glass = glass; group.add(glass);

  // propeller: gold spinner, two charcoal blades, a translucent disc for the spun-up look
  const prop = new THREE.Group(); prop.name = 'prop'; prop.position.set(0, 0, 0); group.add(prop);
  const profile = []; const z0 = 0.1145, SL = 0.0325, SR = 0.0235; /* spinner: a soft bullet */
  for (let i = 0; i <= 14; i++) { const th = (i / 14) * Math.PI / 2; profile.push(new THREE.Vector2(Math.max(SR * Math.cos(th) * (1 - 0.0 * th), 1e-5), z0 + SL * Math.sin(th))); }
  const sp = new THREE.LatheGeometry(profile, 40, Math.PI, TAU); sp.computeVertexNormals(); sp.rotateX(Math.PI / 2); // lathe axis y -> z
  const goldM = toy.gold(); goldM.color.set(0xf0a410); goldM.emissiveIntensity = 0.2; const spinner = new THREE.Mesh(sp, goldM); spinner.name = 'spinner'; parts.spinner = spinner; prop.add(spinner);
  const bladeProto = new THREE.SphereGeometry(1, 30, 18); bladeProto.scale(0.0105, 0.039, 0.0028);
  const blades = new THREE.Group(); blades.name = 'blades'; prop.add(blades); const bm = toy.rubber(COL.charcoal, { rough: 0.4 });
  for (let k = 0; k < 2; k++) { const bg = bladeProto.clone(); bg.applyMatrix4(new THREE.Matrix4().makeRotationY(0.5 * (k ? -1 : -1))); /* pitch */
    bg.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0.0475, 0)); const b = new THREE.Mesh(bg, bm); b.rotation.z = k * Math.PI; b.position.z = 0.1245; blades.add(b); }
  parts.blades = blades;
  // gold cap on the blade tips: a short ring of gold on each tip (accent)
  const discMat = new THREE.MeshBasicMaterial({ map: discTexture(), color: 0xbfc4cc, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, toneMapped: true });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.087, 72), discMat); disc.position.z = 0.1245; disc.renderOrder = 4; disc.visible = false; disc.userData.noBatch = true; prop.add(disc); parts.disc = disc;

  // cast and receive shadows like the rest of the film's furniture; the disc and the glass never cast
  shadowed(group); disc.castShadow = false; disc.receiveShadow = false;

  const tri = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3; let tris = 0;
  group.traverse((o) => { if (o.isMesh) tris += tri(o.geometry); });
  group.userData.triangles = tris; group.userData.objectSpace = true;

  // spin 0..1: 0 = blades visible and turning with the angle, 1 = blades gone and a soft disc (a pure function of its arguments)
  function setProp(angle = 0, spin = 0) {
    const s = Math.min(1, Math.max(0, spin));
    blades.rotation.z = angle; disc.rotation.z = angle * 0.5;
    const showBlades = s < 0.82; blades.visible = showBlades;
    const fade = smoothstep(0.18, 0.7, s); disc.visible = fade > 0.002; discMat.opacity = fade;
    for (const b of blades.children) b.visible = showBlades;
  }
  setProp(0, 0);
  return { group, prop, setProp, parts };
}

// ------------------------------------------------------------------------------------------------ the sparkle trail
// A short gold glitter / contrail from both wingtips, a pure function of t. pathFn(time) -> { pos: Vector3, quat: Quaternion } is the
// plane's world pose at ANY time; each sparkle is born at tb where the wingtip was at tb and drifts and falls a little with age.
const _tipL = new THREE.Vector3(PLANE.tipX - 0.004, PLANE.tipY, PLANE.tipZ), _tipR = new THREE.Vector3(-PLANE.tipX + 0.004, PLANE.tipY, PLANE.tipZ);
const _w = new THREE.Vector3(), _w2 = new THREE.Vector3();
function tipAt(pathFn, tb, tip, out) { const P = pathFn(tb); return out.copy(tip).applyQuaternion(P.quat).add(P.pos); }
export function planeSparkles(sprites, pathFn, t, { seed = 1, rate = 90, life = 0.7, cam = null, size = 1, gain = 1 } = {}) {
  const GOLD = [1.9, 1.05, 0.28], HOT = [2.6, 2.1, 1.2];
  const iMax = Math.floor(t * rate), iMin = Math.floor((t - life) * rate);
  const fade = (x, y, z) => cam ? smoothstep(0.12, 0.32, Math.hypot(x - cam.x, y - cam.y, z - cam.z)) : 1;
  for (let side = 0; side < 2; side++) {
    const tip = side ? _tipR : _tipL;
    // a thin streak of light along the last stretch of the wingtip path (the contrail)
    const segs = 8, span = 0.22;
    for (let j = 0; j < segs; j++) { const t0 = t - (j / segs) * span, t1 = t - ((j + 1) / segs) * span; tipAt(pathFn, t0, tip, _w); tipAt(pathFn, t1, tip, _w2);
      const k = Math.pow(1 - j / segs, 1.5) * fade(_w.x, _w.y, _w.z) * gain;
      sprites.push(_w.x, _w.y, _w.z, _w2.x, _w2.y, _w2.z, 0.0042 * size, HOT[0] * k * 0.55, HOT[1] * k * 0.55, HOT[2] * k * 0.55, k * 0.7); }
    // the glitter: each sparkle sits where the wingtip was at its birth, then drifts (sideways from the tip, a little up, then falling)
    for (let i = iMin; i <= iMax; i++) {
      const r = rng(Math.floor(seed * 7919) + i * 104729 + side * 15485863);
      const tb = (i + r() * 0.8) / rate; const age = t - tb; if (age < 0 || age > life) continue;
      tipAt(pathFn, tb, tip, _w);
      const a01 = age / life; const vx = (r() - 0.5) * 0.12, vy = (r() - 0.3) * 0.08, vz = (r() - 0.5) * 0.12; /* a small burst of drift */
      const fall = 0.5 * 0.35 * age * age; /* gentle fall */
      const x = _w.x + vx * age, y = _w.y + vy * age - fall, z = _w.z + vz * age;
      const tw = 0.55 + 0.45 * Math.sin(age * (28 + 20 * r()) + r() * 6.28); const k = Math.pow(1 - a01, 1.3) * tw * fade(x, y, z) * gain;
      const sz = (0.0035 + 0.0035 * r()) * (1 - 0.35 * a01) * size;
      sprites.push(x, y, z, x, y, z, sz, GOLD[0] * k, GOLD[1] * k, GOLD[2] * k, k);
      if (r() < 0.28) sprites.push(x, y, z, x, y, z, sz * 0.4, 4.2 * k, 3.6 * k, 2.6 * k, k * 0.9); /* a few white-hot glints */
    }
  }
}
