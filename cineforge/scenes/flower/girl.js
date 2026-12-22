// FLOWER SEASON — the girl, built in 3D from the producer's watercolour turnaround (front / side / back):
//  a big superquadric head with two dark dot eyes and a small smile (no nose, as drawn), auburn hair of thick wavy locks
//  with outward spiral curls at the shoulders and the hem of the hair, a cowlick curl on the top; a cream dress with a
//  Peter Pan collar, puff sleeves with a scalloped band, red and blue five-petal flowers, a pleated bell skirt;
//  real hands (palm, three-joint fingers, thumb); red sandals with toe and ankle straps; a red poppy in her right hand.
// Proportions measured from the sheet (845 px = 1.00 m): head 0.36 m of a 1.0 m girl, hem at 0.23 m, waist 0.464 m.
// Rig: root (ground under the pelvis, faces +z) -> hips -> legs (IK) / skirt / spine -> arms (IK) / neck -> head.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { superHead, buildHand, buildMittenHand, poseHand, HairLocks, HairShell, HairStrands, HairClumps, Skirt } from '../../engine/characters/child.js';
import { J, V, solve2, springLag } from '../../engine/characters/rig.js';
import { LimbTube, profile } from '../../engine/characters/limb.js';
import { sdEllipsoid, sdSphere, sdCapsule, smin, smax, starMesh, surfaceNets, strapOnSurface, clearance } from '../../engine/sdfmesh.js';
import { paint } from '../../engine/watercolor.js';
import { canvasTex } from '../../engine/textures.js';
import { clamp, lerp, smoothstep, TAU } from '../../engine/math.js';

export const DIM = { hipY: 0.335, hipX: 0.055, thigh: 0.12, shin: 0.13, ankle: 0.085, waist: 0.138, shoulderX: 0.096, shoulderY: 0.094, upper: 0.094, fore: 0.088,
  neck: 0.145, headPivot: 0.02, headC: 0.148 };
export const COL = { skin: 0xf9d6b4, hair: 0xc98a52, dress: 0xf6e9c8, collar: 0xfcf3de, red: 0xe25c48, blue: 0x6e96d6, gold: 0xf0c04a, sandal: 0xde4c3e, eye: 0x2e1c13, mouth: 0x8a3b2a,
  stem: 0x5f8f3a, poppy: 0xe2402c };

function dressTexture() {
  // cream cotton with sparse five-petal flowers (red and blue, yellow eyes), ~5 cm across, tile 0.2 m
  return canvasTex(512, 512, (g, W, H) => {
    g.fillStyle = '#f6e9c8'; g.fillRect(0, 0, W, H);
    // faint weave
    for (let i = 0; i < 2600; i++) { const x = Math.random() * W, y = Math.random() * H; g.fillStyle = `rgba(${200 + Math.random() * 40},${180 + Math.random() * 40},${140 + Math.random() * 30},0.05)`; g.fillRect(x, y, 2, 1); }
    const flowers = [[0.2, 0.22, 'r'], [0.72, 0.38, 'b'], [0.36, 0.74, 'b'], [0.86, 0.88, 'r']];
    const one = (cx, cy, c) => { const R = W * 0.085; g.fillStyle = c === 'r' ? '#e25c48' : '#6e96d6';
      for (let k = 0; k < 5; k++) { const a = k / 5 * TAU - Math.PI / 2; g.beginPath(); g.ellipse(cx + Math.cos(a) * R * 0.55, cy + Math.sin(a) * R * 0.55, R * 0.48, R * 0.36, a, 0, TAU); g.fill(); }
      g.fillStyle = '#f0c04a'; g.beginPath(); g.arc(cx, cy, R * 0.22, 0, TAU); g.fill(); };
    for (const [u, v, c] of flowers) for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) one(u * W + dx * W, v * H + dy * H, c); // wrap the tile seamlessly
  });
}

// The straps are swept along curves that sit OUTSIDE the foot's own surfaces (v18: the old torus straps were half inside the
// foot, skin showed through them; FAILURE_MODES 152). FOOT_* mirror foot() below; checkSandal() measures the clearance.
const FOOT_E = { c: [0, -0.056, 0.042], r: [0.029, 0.024, 0.062] }, FOOT_ANKLE = { y0: -0.055, y1: 0.005, r0: 0.029, r1: 0.0265 }, FOOT_HEEL = { c: [0, -0.05, -0.006], r: 0.0305 };
function footSection(z, off) { const [cx, cy, cz] = FOOT_E.c, [rx, ry, rz] = FOOT_E.r; const s = Math.sqrt(Math.max(0.05, 1 - ((z - cz) / rz) ** 2)); return { cx, cy, kx: rx * s + off, ky: ry * s + off }; }
function band(pts, r, flat = 1.8) { const c = new THREE.CatmullRomCurve3(pts); const g = new THREE.TubeGeometry(c, 40, r, 8, false); if (flat !== 1) { const P = g.attributes.position, N = g.attributes.normal; const ctr = V();
    for (let i = 0; i < P.count; i++) { const u = Math.floor(i / 9) / 40; c.getPointAt(Math.min(1, u), ctr); const z = P.getZ(i) - ctr.z; P.setZ(i, ctr.z + z * flat); } g.computeVertexNormals(); } return g; }
// v19: the foot is ONE smooth surface (ellipsoid sole-body, heel, ankle and a soft row of toes blended in a distance field),
// and the sandal is laid on that same field: a footprint sole under it, a toe band, an ankle strap and a heel strap that sit
// 0.3 mm off the skin. (v18 built the foot from six separate balls and the straps floated 6 mm off it: shapes pasted on.)
const LEG_R = profile([[-0.04, 0.0355], [0.0, 0.0368], [0.06, 0.0352], [0.112, 0.0318], [0.128, 0.0313], [0.162, 0.0326], [0.2, 0.0292], [0.232, 0.0248], [0.246, 0.0232], [0.256, 0.0232]]); /* v19b: calf, then a real ankle */
const STUB = [0, 0.008, 0.016, 0.024, 0.032, 0.04].map((y) => [y, LEG_R(0.25 - y) + 0.0005 - 0.0011 * smoothstep(0.02, 0.032, y)]);
function shinStub(p) { const q = p; /* round: the tube is round over its last 4 cm (the foot can twist against the shin) */ let d = 1e9; for (let i = 0; i < STUB.length - 1; i++) d = Math.min(d, sdCapsule(q, [0, STUB[i][0], 0], [0, STUB[i + 1][0], 0], STUB[i][1], STUB[i + 1][1]));
  return Math.max(d, q.y - 0.04); }
export function footSDF(p) {
  let d = sdEllipsoid(p, [0, -0.056, 0.028], [0.029, 0.0235, 0.047]); /* v19b pass 2: 0.105 m heel to toe (0.14 read as bricks as long as the shin) */
  d = smin(d, sdSphere(p, [0, -0.0505, -0.006], 0.0285), 0.022);
  d = smin(d, sdCapsule(p, [0, -0.045, -0.004], [0, 0.0, 0], 0.0285, LEG_R(0.25) + 0.0004), 0.024);
  // v19b: the lower shin belongs to the foot mesh (skinned to the shin above the ankle), lofted from the leg tube's own radius
  // profile (oval too), a hair larger where the tube ends inside it and a hair smaller above: no step at the ankle
  d = Math.min(d, shinStub(p));
  for (let k = 0; k < 5; k++) d = smin(d, sdSphere(p, [0.0168 - k * 0.0084, -0.0645, 0.0655 - Math.abs(k - 0.6) * 0.0032], 0.0084 - k * 0.0008), 0.0065);
  return smax(d, -(p.y + 0.0795), 0.004); }
function sandal(m) {
  const g = new THREE.Group();
  { const pts = []; const q = V(); for (let k = 0; k < 72; k++) { const a = (k / 72) * TAU; const dx = Math.sin(a), dz = Math.cos(a); let lo = 0, hi = 0.002; while (hi < 0.12 && footSDF(q.set(dx * hi, -0.0772, 0.035 + dz * hi)) < 0) { lo = hi; hi += 0.002; }
      for (let it = 0; it < 20; it++) { const mm = (lo + hi) / 2; if (footSDF(q.set(dx * mm, -0.0772, 0.035 + dz * mm)) < 0) lo = mm; else hi = mm; } const r = (lo + hi) / 2 + 0.0026; pts.push(new THREE.Vector2(dx * r, 0.035 + dz * r)); }
    const shape = new THREE.Shape(pts); const sg = new THREE.ExtrudeGeometry(shape, { depth: 0.0045, bevelEnabled: true, bevelThickness: 0.0012, bevelSize: 0.0011, bevelSegments: 3, curveSegments: 4, steps: 1 });
    sg.rotateX(Math.PI / 2); sg.translate(0, -0.0807, 0); sg.computeVertexNormals(); const sole = new THREE.Mesh(sg, m); sole.castShadow = true; g.add(sole); }
  const toe = []; for (let k = 0; k <= 14; k++) { const a = -0.28 + (Math.PI + 0.56) * k / 14; toe.push(V(Math.cos(a) * 0.045, -0.058 + Math.sin(a) * 0.04, 0.046)); }
  toe[0].y = -0.0782; toe[toe.length - 1].y = -0.0782;
  const ank = []; for (let k = 0; k < 20; k++) { const a = TAU * k / 20; ank.push(V(Math.sin(a) * 0.045, -0.013 - 0.004 * Math.cos(a), -0.004 + Math.cos(a) * 0.045)); }
  const heel = []; for (let k = 0; k <= 7; k++) heel.push(V(0, -0.017 - 0.0605 * k / 7, -0.07));
  g.add(new THREE.Mesh(strapOnSurface(footSDF, toe, { width: 0.0085, thick: 0.0026, gap: 0.0003, samples: 40 }), m));
  g.add(new THREE.Mesh(strapOnSurface(footSDF, ank, { width: 0.0062, thick: 0.0024, gap: 0.0003, samples: 48, closed: true }), m));
  g.add(new THREE.Mesh(strapOnSurface(footSDF, heel, { width: 0.0062, thick: 0.0024, gap: 0.0003, samples: 20 }), m));
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
// clearance check (tools: node -e "import('./scenes/flower/girl.js').then(m => console.log(m.checkSandal()))"): min distance of
// strap surface points outside the skin, mm; negative = skin pokes through
export function checkSandal() { const sd = sandal(new THREE.MeshBasicMaterial()); return sd.children.map((mesh) => clearance(footSDF, mesh.geometry)); } /* [min, max] mm from the skin per part: sole, toe band, ankle strap, heel strap */

function foot(skin) {
  const g = new THREE.Group(); const geo = surfaceNets(footSDF, [-0.042, -0.084, -0.045], [0.042, 0.042, 0.118], 0.0013); /* v19b: surface nets (rays from a centre left a fin in the concave instep, FAILURE_MODES 185) */
  const f = new THREE.Mesh(geo, skin); f.castShadow = true; f.receiveShadow = true; f.userData.noBatch = true; f.frustumCulled = false; g.add(f);
  // ankle skinning: above the ankle the mesh turns with the shin (rotation blend about the ankle joint, as LimbTube does at the knee)
  const P = geo.attributes.position; const idx = [], lev = []; for (let i = 0; i < P.count; i++) { const w = smoothstep(-0.012, 0.016, P.getY(i)); if (w > 0) { idx.push(i); lev.push(Math.round(w * 31)); } }
  g.userData.ankle = { mesh: f, rest: Float32Array.from(P.array), restN: Float32Array.from(geo.attributes.normal.array), idx: Int32Array.from(idx), lev: Uint8Array.from(lev), q: [...Array(32)].map(() => new THREE.Quaternion()) };
  return g;
}
// q: the ankle joint's local rotation (foot relative to shin); mirror: the foot group is mirrored in x
const _I = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _pv = V();
const _up = V(0, 1, 0), _dv = V();
function skinAnkle(ft, q, mirror) { const A = ft.userData.ankle; _qi.copy(q).invert(); if (mirror && !globalThis.__noMirrorConj) { _qi.y = -_qi.y; _qi.z = -_qi.z; }
  // swing only: the stub is round, so turn it onto the shin's axis by the shortest arc (the IK can twist the foot ~180 degrees
  // about the shin; slerping that whole rotation swept the stub out sideways)
  _dv.copy(_up).applyQuaternion(_qi); _qi.setFromUnitVectors(_up, _dv);
  for (let k = 0; k < 32; k++) A.q[k].copy(_I).slerp(_qi, k / 31);
  const pos = A.mesh.geometry.attributes.position.array, nor = A.mesh.geometry.attributes.normal.array;
  for (let n = 0; n < A.idx.length; n++) { const i = A.idx[n] * 3, qq = A.q[A.lev[n]]; _pv.set(A.rest[i], A.rest[i + 1], A.rest[i + 2]).applyQuaternion(qq); pos[i] = _pv.x; pos[i + 1] = _pv.y; pos[i + 2] = _pv.z;
    _pv.set(A.restN[i], A.restN[i + 1], A.restN[i + 2]).applyQuaternion(qq); nor[i] = _pv.x; nor[i + 1] = _pv.y; nor[i + 2] = _pv.z; }
  A.mesh.geometry.attributes.position.needsUpdate = true; A.mesh.geometry.attributes.normal.needsUpdate = true; }

function poppy() {
  const g = new THREE.Group(); g.name = 'poppy';
  const stemM = paint(COL.stem), petM = paint(COL.poppy, { side: THREE.DoubleSide }), dark = paint(0x2a1a22);
  const pts = [V(0, -0.03, 0), V(0, 0.05, 0.004), V(0.004, 0.12, 0.012), V(0.01, 0.17, 0.03)];
  const stem = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0032, 6), stemM); g.add(stem);
  const head = J(g, 0.01, 0.172, 0.032); head.rotation.x = 0.55;
  for (let k = 0; k < 4; k++) { // four cupped petals
    const pg = new THREE.SphereGeometry(0.03, 18, 10, 0, Math.PI * 0.9, 0, Math.PI * 0.42); pg.scale(1, 0.7, 1); const pm = new THREE.Mesh(pg, petM);
    pm.rotation.set(0.25, k * Math.PI / 2 + (k % 2) * 0.3, 0); pm.position.y = 0.002; head.add(pm); }
  const c = new THREE.Mesh(new THREE.SphereGeometry(0.008, 12, 8).scale(1, 0.7, 1), dark); c.position.y = 0.012; head.add(c);
  const leaf = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6).scale(0.006, 0.03, 0.0015), stemM); leaf.position.set(0.006, 0.07, 0.006); leaf.rotation.z = -0.6; g.add(leaf);
  g.userData.head = head; return g;
}

// ---------------------------------------------------------------- build
// a tileable strand map: ~70 hair lines, darker and lighter, wandering gently along the length (v18). Linear values: the base
// 0.84 is compensated in the material colour, so the mass keeps its tone and only gains strands.
function strandTexture() {
  let sd = 17; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const t = canvasTex(512, 256, (g, W, H) => { g.fillStyle = 'rgb(214,214,214)'; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 74; k++) { const x0 = rnd() * W, dark = rnd() < 0.62, a = 0.22 + 0.5 * rnd(), w = 0.8 + rnd() * 2.6, amp = 2 + rnd() * 9, ph = rnd() * 6.28, fr = 0.4 + rnd() * 1.4;
      const y0 = rnd() < 0.3 ? rnd() * H * 0.45 : -12, y1 = rnd() < 0.3 ? H - rnd() * H * 0.45 : H + 12;
      g.strokeStyle = dark ? `rgba(120,120,120,${Math.min(0.5, a * 0.7)})` : `rgba(255,255,255,${a * 0.6})`; /* v18b: half the contrast (the map read as carved wood grain) */ g.lineWidth = w; g.lineCap = 'round';
      for (const sh of [-W, 0, W]) { g.beginPath(); for (let y = y0; y <= y1; y += 6) { const x = x0 + sh + amp * Math.sin((y / H) * 6.28 * fr + ph); y === y0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); } } }, { srgb: false });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

// puff sleeve: a lathe gathered at the shoulder seam and into the cuff, soft folds around its widest part, the lower lip turned
// in to the arm (r 0.024) so the opening never shows; merged seam, smooth normals
function puffSleeve() {
  const prof = [[0.001, 0.017], [0.015, 0.0155], [0.027, 0.008], [0.036, -0.006], [0.0402, -0.022], [0.0385, -0.038], [0.033, -0.05], [0.0275, -0.0575], [0.0235, -0.061]];
  let g = new THREE.LatheGeometry(prof.slice().reverse().map(([r, y]) => new THREE.Vector2(r, y)), 56); /* bottom to top: three's lathe winds outward only that way */ g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g, 1e-6);
  const P = g.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); const a = Math.atan2(x, z); const b = smoothstep(0.014, -0.004, y) * smoothstep(-0.062, -0.044, y);
    const f = 1 + 0.07 * b * Math.pow(0.5 + 0.5 * Math.cos(a * 9), 1.5) - 0.02 * b; P.setXYZ(i, x * f, y - 0.002 * b * Math.cos(a * 9), z * f * 1.12); }
  g.computeVertexNormals(); return g;
}
const ARM_R = profile([[-0.016, 0.0212], [0.004, 0.0226], [0.05, 0.0216], [0.088, 0.0192], [0.1, 0.0189], [0.122, 0.0198], [0.162, 0.0177], [0.189, 0.0162]]);
export function buildGirl() {
  const dressMap = dressTexture(); dressMap.wrapS = dressMap.wrapT = THREE.RepeatWrapping; const strandMap = strandTexture();
  const M = { skin: paint(COL.skin), hair: paint(0xffffff, { vertexColors: true }), dress: paint(0xffffff, { map: dressMap, side: THREE.DoubleSide }),
    bodice: paint(0xffffff, { map: (() => { const t = dressMap.clone(); t.repeat.set(2.1, 0.62); t.offset.set(0.32, 0.42); t.needsUpdate = true; return t; })() }),
    collar: paint(0xfffaf0, { side: THREE.DoubleSide }), sleeve: paint(COL.dress), sandal: paint(COL.sandal), eye: new THREE.MeshBasicMaterial({ color: COL.eye }),
    mouth: new THREE.MeshBasicMaterial({ color: COL.mouth }) };
  M.hair.color = new THREE.Color(COL.hair).multiplyScalar(1 / 0.84); M.hair.userData.hairColor = 0xffffff; M.hair.map = strandMap; // strands painted along the S-waves
  M.hairCap = M.hair.clone(); M.hairCap.map = strandMap.clone(); M.hairCap.map.repeat.set(7, 1); M.hairCap.map.needsUpdate = true; M.hairCap.userData = { ...M.hair.userData };
  M.strand = paint(0xffffff, { vertexColors: true, side: THREE.DoubleSide }); M.strand.color = new THREE.Color(COL.hair).multiplyScalar(1.02);
  M.hairBase = paint(0xffffff, { vertexColors: true }); M.hairBase.color = new THREE.Color(COL.hair).multiplyScalar(0.86); /* v19b: 0.74 under 1.13 locks drew black cracks */ /* v19: the mass under the locks: the darker shadow between them */
  M.lock = paint(0xffffff, { vertexColors: true }); M.lock.color = new THREE.Color(COL.hair).multiplyScalar(1.06);
  M.hairCap = paint(0xffffff, { vertexColors: true }); M.hairCap.color = new THREE.Color(COL.hair).multiplyScalar(1.0); /* v19b: no strand map (its dark lines read as plates, FAILURE_MODES 188) */
  const root = new THREE.Group(); root.name = 'girl';
  const hips = J(root, 0, DIM.hipY, 0, 'hips');
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14).scale(0.075, 0.06, 0.062), M.sleeve); /* v19b: cream bloomers, not skin */ pelvis.position.y = 0.02; hips.add(pelvis); // under the skirt
  // ---- legs: chunky picture-book legs (0.064 m across), knees under the hem
  const leg = (sx) => {
    const hp = J(hips, sx * DIM.hipX, 0, 0); const kn = J(hp, 0, -DIM.thigh, 0);
    const tube = new LimbTube(M.skin, { len0: DIM.thigh, s0: -0.04, s1: DIM.thigh + DIM.shin - 0.022, roundEnd: [0.17, 0.2], blend: 0.034, front: [0.0035, 0.022, Math.PI / 2], oval: [1, 0.94], radius: LEG_R }); hips.add(tube.mesh); /* v19: one skinned surface */
    const an = J(kn, 0, -DIM.shin, 0); const ft = foot(M.skin); an.add(ft); const sd = sandal(M.sandal); an.add(sd); if (sx < 0) { ft.scale.x = -1; sd.scale.x = -1; }
    return { hp, kn, an, tube, ft, mirror: sx < 0 };
  };
  const legs = { L: leg(1), R: leg(-1) };
  // ---- skirt (hips space, rewritten every frame): waist 0.078 x 0.062, hem 0.178 x 0.135 (front and side views)
  const skirt = new Skirt(M.dress, { top: DIM.waist + 0.004, length: 0.236, waist: [0.08, 0.064], hem: [0.178, 0.138], pleats: 16, pleatDepth: 0.042, tile: 0.36 }); hips.add(skirt.mesh); M.dress.side = THREE.FrontSide; { const lining = new THREE.Mesh(skirt.geometry, paint(0xefe3c4, { side: THREE.BackSide })); lining.castShadow = false; lining.receiveShadow = true; lining.frustumCulled = false; lining.userData.noBatch = true; skirt.mesh.add(lining); } /* v19b: an opaque cream lining inside (the print showed reversed from below) */
  // ---- spine, bodice, collar
  const spine = J(hips, 0, DIM.waist, 0, 'spine');
  const bod = new THREE.LatheGeometry([[0.0001, -0.02], [0.074, -0.02], [0.077, 0.0], [0.08, 0.045], [0.079, 0.085], [0.07, 0.112], [0.052, 0.13], [0.034, 0.142], [0.0001, 0.146]].map(([r, y]) => new THREE.Vector2(r, y)), 40, Math.PI);
  bod.scale(1, 1, 0.8); const bodice = new THREE.Mesh(bod, M.bodice); spine.add(bodice);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.0055, 8, 48).rotateX(Math.PI / 2).scale(1, 1, 0.82), M.sleeve); band.position.y = -0.003; spine.add(band); // waist seam
  for (const sx of [-1, 1]) { // Peter Pan collar: two rounded flaps from the back of the neck to the front
    const nu = 28, nv = 6, pos = [], idx = [];
    for (let i = 0; i <= nu; i++) { const a = sx * lerp(0.08, Math.PI, i / nu); const lobe = Math.sqrt(clamp((Math.abs(a) - 0.08) / 0.45)); const ro = 0.034 + 0.036 * lobe;
      for (let j = 0; j <= nv; j++) { const t = j / nv; const r = lerp(0.032, ro, t); pos.push(Math.sin(a) * r, 0.143 - 0.022 * t * (1 + 0.3 * Math.cos(a)), Math.cos(a) * r * 0.84); } }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setIndex(idx); cg.computeVertexNormals();
    spine.add(new THREE.Mesh(cg, M.collar)); }
  // ---- arms: puff sleeves (0.06 wide, 0.09 tall) with a scalloped band, arms 0.046 across, mitten-sized hands with fingers
  const arm = (sx) => {
    const sh = J(spine, sx * DIM.shoulderX, DIM.shoulderY, 0);
    const puff = new THREE.Mesh(puffSleeve(), M.sleeve); puff.position.set(sx * 0.006, 0, 0); sh.add(puff); /* v19b: a gathered cloth sleeve the arm passes through, not a ball (FAILURE_MODES 187) */
    const scal = new THREE.TorusGeometry(0.029, 0.0062, 8, 40).rotateX(Math.PI / 2); { const P = scal.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i); const a = Math.atan2(x, z); P.setY(i, P.getY(i) - 0.003 * Math.abs(Math.sin(a * 5))); } scal.computeVertexNormals(); }
    const cuff = new THREE.Mesh(scal, M.sleeve); cuff.position.set(sx * 0.004, -0.06, 0); cuff.scale.set(0.95, 1, 1.15); sh.add(cuff);
    const el = J(sh, 0, -DIM.upper, 0);
    const tube = new LimbTube(M.skin, { len0: DIM.upper, s0: -0.016, s1: DIM.upper + DIM.fore + 0.007, blend: 0.026, front: [0.0025, 0.016, -Math.PI / 2], radius: ARM_R, rings: 32, radial: 20 }); spine.add(tube.mesh); /* v19: one skinned arm */
    const wr = J(el, 0, -DIM.fore, 0); const hand = buildMittenHand(M.skin, { scale: 1.32 }); if (sx < 0) hand.scale.x = -1; wr.add(hand);
    return { sh, el, wr, hand, tube };
  };
  const arms = { L: arm(1), R: arm(-1) };
  const flower = poppy(); flower.position.set(-0.014, -0.04, 0.0); flower.rotation.set(Math.PI / 2, 0, 0); arms.R.hand.add(flower); // stem along the fist's front-back axis
  // ---- neck and head (face 0.345 m wide on the sheet)
  const neck = J(spine, 0, DIM.neck, 0, 'neck'); neck.add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.033, 0.05, 16).translate(0, 0.0, 0), M.skin));
  const head = J(neck, 0, DIM.headPivot, 0, 'head'); const hc = J(head, 0, DIM.headC, 0, 'headC');
  const H = superHead({ rx: 0.172, ry: 0.168, rz: 0.148, jaw: 0.035 }); const face = new THREE.Mesh(H.geometry, M.skin); hc.add(face);
  const flowerHair = poppy(); flowerHair.scale.setScalar(0.85); flowerHair.position.set(-0.19, -0.03, -0.07); flowerHair.quaternion.setFromUnitVectors(V(0, 1, 0), V(-0.4, 0.88, -0.25).normalize()); /* bloom above and behind the ear: from her left it hides behind her head (forward it read as a red nose) */ flowerHair.visible = false; hc.add(flowerHair); /* v18b: tucked behind her right ear for the climb and the slide */
  // eyes: dark dots 0.077 m either side, 18 mm below the head centre; a small smile 60 mm below (sheet)
  const onFace = (x, y) => { const d = V(x / H.rx, y / H.ry, 0); d.z = Math.sqrt(Math.max(0.05, 1 - d.x * d.x - d.y * d.y)); for (let k = 0; k < 4; k++) { const p = H.surfacePoint(d); d.x += (x - p.x) / H.rx; d.y += (y - p.y) / H.ry; } return { p: H.surfacePoint(d), n: H.surfaceNormal(d) }; };
  const eyes = [];
  for (const sx of [-1, 1]) { const { p, n } = onFace(sx * 0.084, -0.018); const e = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12).scale(0.0079, 0.0105, 0.0035), M.eye);
    e.position.copy(p).addScaledVector(n, -0.0008); e.quaternion.setFromUnitVectors(V(0, 0, 1), n); hc.add(e); eyes.push(e); }
  const smilePts = []; for (let i = 0; i <= 12; i++) { const x = -0.025 + 0.05 * i / 12; const y = -0.056 - 0.014 * (1 - (x / 0.025) ** 2); /* v1 cut 3: 38 mm read as a dot at medium range */ const { p, n } = onFace(x, y); smilePts.push(p.addScaledVector(n, 0.0006)); }
  const smile = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(smilePts), 24, 0.0029, 6), M.mouth); hc.add(smile);
  // closed eyes: happy arcs (shown when the lids are mostly down; a squashed dot reads as nothing)
  const lids = []; for (const sx of [-1, 1]) { const pts = []; for (let i = 0; i <= 10; i++) { const dx = -0.012 + 0.024 * i / 10; const { p, n } = onFace(sx * 0.084 + dx, -0.02 + 0.007 * (1 - (dx / 0.012) ** 2)); pts.push(p.addScaledVector(n, 0.0007)); }
    const l = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.0024, 6), M.eye); l.visible = false; hc.add(l); lids.push(l); }
  const openPts = []; for (let i = 0; i <= 16; i++) { const a = Math.PI * i / 16; const { p, n } = onFace(-0.021 * Math.cos(a), -0.055 - 0.021 * Math.sin(a)); openPts.push(p.addScaledVector(n, 0.0008)); }
  const og = new THREE.BufferGeometry().setFromPoints(openPts); og.setIndex([...Array(15)].flatMap((_, i) => [0, i + 1, i + 2])); og.computeVertexNormals();
  const mouthOpen = new THREE.Mesh(og, new THREE.MeshBasicMaterial({ color: 0x6e2318, side: THREE.DoubleSide })); mouthOpen.visible = false; hc.add(mouthOpen);
  // v18 expressions: a flat determined mouth, a small round 'oh', squeezed eyes (> <) for effort; 'wide' eyes scale the dots
  const tubeOn = (pts2, r, mat) => { const pts = pts2.map(([x, y]) => { const { p, n } = onFace(x, y); return p.addScaledVector(n, 0.0007); }); const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, r, 6), mat); m.visible = false; hc.add(m); return m; };
  const mouthFlat = tubeOn([[-0.017, -0.058], [-0.006, -0.0595], [0.006, -0.0595], [0.017, -0.058]], 0.0026, M.mouth);
  const ohPts = []; for (let i = 0; i <= 20; i++) { const a = TAU * i / 20; const { p, n } = onFace(0.0145 * Math.cos(a), -0.062 + 0.0175 * Math.sin(a)); ohPts.push(p.addScaledVector(n, 0.0008)); /* v19b: larger, it vanished at medium range */ }
  const ohG = new THREE.BufferGeometry().setFromPoints(ohPts); ohG.setIndex([...Array(19)].flatMap((_, i) => [0, i + 1, i + 2])); const mouthOh = new THREE.Mesh(ohG, mouthOpen.material); mouthOh.visible = false; hc.add(mouthOh);
  const squeeze = [-1, 1].map((sx) => tubeOn([[sx * 0.084 - sx * 0.017, -0.006], [sx * 0.084 + sx * 0.01, -0.019], [sx * 0.084 - sx * 0.017, -0.032]], 0.0029, M.eye)); /* v18b: larger > < chevrons (small ones read as happy arcs) */
  const mouthGrit = tubeOn([[-0.026, -0.056], [-0.009, -0.0605], [0.009, -0.0605], [0.026, -0.056]], 0.0034, M.mouth); /* gritted effort */
  // ---- hair cap: the skull + 14 mm, face window with the sheet's diagonal fringe (high on her left, down to the eye line on
  // her right). Window vertices sink inside the skull, so the hairline is the smooth intersection with the skin (no cut edge).
  const capH = superHead({ rx: 0.186, ry: 0.182, rz: 0.162, back: 1.08, jaw: 0.0, ws: 240, hs: 176 }); /* v19b: finer, so the hairline across the face is a smooth curve, not stair steps */ const cg = capH.geometry; const cp = cg.attributes.position; const q = V();
  const hairTop = (a) => (a < 0 ? 0.82 + 0.55 * a - 0.3 * a * a : 0.82 + 0.33 * a - 0.42 * a * a - 0.1 * a * a * a) + 0.03 * Math.sin(a * 7 + 1); // hairline across the face (a in rad, + = her left): a fringe swept down over her right brow (sheet)
  const inWin = (dir) => { const a = Math.atan2(dir.x, dir.z), el = Math.asin(clamp(dir.y, -1, 1));
    const aMax = 1.25 - 0.6 * clamp(el, 0, 1) + 0.35 * clamp(-el, 0, 0.7); const side = 1 - smoothstep(aMax - 0.08, aMax + 0.06, Math.abs(a)); /* the hairline runs diagonally back from the brow to behind the cheek (side view) */ const top = smoothstep(hairTop(a) + 0.04, hairTop(a) - 0.04, el); const jaw = smoothstep(-0.5, -0.62, el) * (1 - smoothstep(1.9, 2.2, Math.abs(a)));
    return Math.max(side * top, jaw, smoothstep(-0.9, -1.0, el)); };
  const col = new Float32Array(cp.count * 3);
  for (let i = 0; i < cp.count; i++) { q.fromBufferAttribute(cp, i); const dir = q.clone().normalize(); const w = inWin(dir); q.multiplyScalar(1 - 0.12 * w);
    // strand grooves sweep from a side parting on her left (a = 0.35, top) across and down
    const a = Math.atan2(dir.x, dir.z), el = Math.asin(clamp(dir.y, -1, 1)); const sw = (a - 0.35) * Math.cos(el) * 2.0 + (el - 1.2) * 0.6 * Math.sign(a - 0.35);
    const gr = Math.pow(0.5 + 0.5 * Math.cos(sw * 5.0), 2.0); q.multiplyScalar(1 - 0.003 * gr * (1 - w)); cp.setXYZ(i, q.x, q.y, q.z); const c = 1 - 0.09 * gr; col.set([c, c, c], i * 3); }
  cg.setAttribute('color', new THREE.BufferAttribute(col, 3)); cg.computeVertexNormals();
  const cap = new THREE.Mesh(cg, M.hairCap); hc.add(cap);
  // ---- the mass: a wide wavy blob behind and around the head, 0.58 m across at the shoulders, 0.25 m deep behind the back,
  // down to 0.40 m above the ground (front/back/side views). Profile [y, half-width, centre z, depth] in head space.
  const shell = new HairShell(M.hairBase, { contrast: 0.2, panels: 8, band: 0.008, scallop: 0.002, waveL: 0.15, twist: 0.05, lobes: 0.032, seed: 0.7, ny: 64, na: 160, profile: [
    [0.178, 0.02, -0.02, 0.02], [0.15, 0.142, -0.03, 0.13], [0.08, 0.187, -0.06, 0.16], [0.0, 0.224, -0.085, 0.165], [-0.09, 0.248, -0.125, 0.155],
    [-0.17, 0.254, -0.152, 0.138], [-0.24, 0.248, -0.168, 0.122], [-0.3, 0.228, -0.178, 0.108], [-0.345, 0.196, -0.18, 0.092], [-0.38, 0.148, -0.175, 0.072], [-0.405, 0.087, -0.165, 0.045], [-0.418, 0.009, -0.155, 0.008]] });
  hc.add(shell.mesh);
  // an upper tier over the mass (crown to the shoulders) with a scalloped hem: the sheet's layered waves, not one blob
  const tier = new HairShell(M.hairBase, { contrast: 0.2, panels: 7, band: 0.007, scallop: 0.003, waveL: 0.14, twist: 0.06, lobes: 0.12, seed: 2.3, ny: 44, na: 150, profile: [
    [0.186, 0.02, -0.03, 0.02], [0.15, 0.154, -0.045, 0.14], [0.08, 0.202, -0.08, 0.168], [0.0, 0.239, -0.115, 0.172], [-0.09, 0.263, -0.15, 0.162], [-0.16, 0.263, -0.17, 0.148], [-0.22, 0.237, -0.18, 0.13], [-0.27, 0.191, -0.18, 0.1], [-0.3, 0.104, -0.17, 0.055], [-0.31, 0.009, -0.16, 0.01]] });
  hc.add(tier.mesh);
  // single strands lying over the mass and the tier, lifting off toward their tips (v18)
  // v19: hair as groups of locks riding the mass and the tier (no single strands, no free curls): wavy, overlapping, tapering,
  // a few side locks winding into ringlets at their tips; built from the shells' current surfaces every frame
  const lr = ((sd) => () => (sd = (sd * 16807) % 2147483647) / 2147483647)(91);
  const shellLocks = [], tierLocks = [];
  // v19b: fewer, broader groups (the sheet shows ~8-10 big waves from behind); odd locks lie a little higher so the layering is
  // consistent instead of intersecting (narrow thick locks crossing each other shaded like crumpled foil)
  // v19b: 10 broad lock groups on the mass and 8 on the tier, overlapping their neighbours by about 30%, their waves nearly in
  // phase (neighbouring groups of wavy hair wave together; random phases crossed and crumpled), every mass lock rolling out
  // into a curl at its end (the sheet's hem of curls), all rooted in the lock (FAILURE_MODES 188/189)
  const PH = 1.3;
  // v19b (Fable pass 2): the sheet's outline is scalloped with curls ALONG the sides (ear, shoulder, hip), not one clump at the
  // bottom: the two outermost locks on each side end higher, each in its own outward curl
  const sideEnd = { 0: 0.5, 1: 0.7, 8: 0.7, 9: 0.5 };
  for (let k = 0; k < 10; k++) { const th = 0.8 + (TAU - 1.6) * (k + 0.5) / 10; const sideK = Math.abs(Math.sin(th));
    const curl = { R: (sideEnd[k] ? 0.034 : 0.026) + 0.008 * lr(), turns: (sideEnd[k] ? 0.95 : 0.78) + 0.2 * lr(), drift: (k < 5 ? -1 : 1) * 0.006 };
    shellLocks.push({ th0: th, v0: 0.03 + 0.03 * lr(), v1: sideEnd[k] ? sideEnd[k] + 0.04 * lr() : 0.86 + 0.04 * lr(), w: 0.37 + 0.03 * lr(), thick: 0.016 + 0.004 * lr(), off: 0.0015 + (k % 2) * 0.0032, edgeTone: 0.86 * 0.84 / 1.06, amp: 0.085 + 0.035 * sideK, lam: 0.33 + 0.02 * Math.sin(k * 1.7), ph: PH + 0.3 * k, tone: 0.96 + 0.08 * lr(), curl }); }
  for (let k = 0; k < 8; k++) { const th = 0.74 + (TAU - 1.48) * (k + 0.5) / 8;
    tierLocks.push({ th0: th, v0: 0.02 + 0.03 * lr(), v1: 0.94 + 0.04 * lr(), w: 0.4 + 0.03 * lr(), thick: 0.016 + 0.004 * lr(), off: 0.002 + (k % 2) * 0.0032, edgeTone: 0.86 * 0.84 / 1.06, amp: 0.09, lam: 0.34 + 0.02 * Math.sin(k * 2.1), ph: PH + 0.35 + 0.34 * k, tone: 1.0 + 0.08 * lr(), curl: null }); }
  const locks = new HairClumps(shell, M.lock, shellLocks, { seg: 36, radial: 24, curlSeg: 22 }); hc.add(locks.mesh);
  const locksT = new HairClumps(tier, M.lock, tierLocks, { seg: 30, radial: 24 }); hc.add(locksT.mesh);
  const strands = { update() {} }, strandsT = { update() {} };
  // ---- loose locks over the mass (layering near the face) and the curls at the edges
  const D = Math.PI / 180; const specs = [];
  const curl = (root, out, R, turns, tint = 1, down = null) => ({ root, free: true, len: 0.1, w: 0.07, h: 0.058, wave: 0, flare: 0, gk: 0.4, dir0: V(0, -1, 0), curl: 0.74, curlR: R * 0.85, curlTurns: turns + 0.25, curlShrink: 0.86, curlOut: out, curlDown: down, tint, kWind: 1.2 });
  specs.push(curl(V(-0.255, -0.12, -0.08), V(-1, 0.1, 0.15), 0.042, 1.5, 1.02));     // her right, cheek level (front view)
  specs.push(curl(V(-0.24, -0.3, -0.12), V(-1, 0, -0.2), 0.036, 1.45, 0.98));      // her right, low
  specs.push(curl(V(0.255, -0.22, -0.1), V(1, 0.05, 0.1), 0.042, 1.5, 1.0));         // her left, shoulder (front view)
  specs.push(curl(V(0.2, -0.35, -0.15), V(1, -0.1, -0.3), 0.034, 1.4, 0.96));       // her left, bottom (back view)
  specs.push(curl(V(0.0, -0.3, -0.29), V(0, 0, -1), 0.036, 1.4, 0.95, V(0, -1, 0))); // the back, side-view curl
  // the cowlick: front-top on her right, a small corkscrew out over the fringe (front + side views)
  // v1 cut 3: the sheet's little top curl read as a detached antenna in four reviews; dropped (FAILURE_MODES 144)
  // specs.push({ root: V(-0.2, 0.1, 0.035), free: true, len: 0.045, w: 0.042, h: 0.026, wave: 0, flare: 0, gk: 0.05, dir0: V(-1, 0.35, 0.2), curl: 0.62, curlR: 0.024, curlTurns: 1.3, curlShrink: 0.75, curlOut: V(-1, 0.2, 0.25), curlDown: V(0, 1, 0), kWind: 0.6, tint: 1.03 }); /* the sheet's top curl: at the hair's outer edge, not an antenna */
  const bodyHS = [{ c: V(0, -0.215, -0.005), r: V(0.142, 0.06, 0.085), m: 0.012 }, { c: V(0, -0.33, -0.005), r: V(0.1, 0.14, 0.078), m: 0.014 }, { c: V(0, -0.48, 0), r: V(0.14, 0.08, 0.11), m: 0.01 }];
  const hair = { update() {} }; void specs; /* v19: the free curls are gone (they read as pieces detached from her head); ringlets grow out of the locks */
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  face.receiveShadow = false; // no hard hair shadow across the face (FAILURE_MODES 143)
  /*face shadow set below*/ // the hair framing cast a hard diagonal across the face (FAILURE_MODES 143); the paint band still models it
  locksT.mesh.castShadow = false; /* the upper locks frame the face: no hard shadow across it */
  const G = { root, hips, spine, neck, head, hc, legs, arms, skirt, hair, shell, tier, strands, strandsT, eyes, lids, smile, mouthOpen, mouthFlat, mouthOh, squeeze, mouthGrit, flower, flowerHair, locks, locksT, M, H, bodyHS, _grid: new Map() };
  root.userData.girl = G; return G;
}

function mergeByPosition(g) { const P = g.attributes.position; const map = new Map(); const pos = [], col = [], idx = []; const C = g.attributes.color;
  for (let i = 0; i < P.count; i++) { const k = `${P.getX(i).toFixed(5)},${P.getY(i).toFixed(5)},${P.getZ(i).toFixed(5)}`; let j = map.get(k);
    if (j === undefined) { j = pos.length / 3; map.set(k, j); pos.push(P.getX(i), P.getY(i), P.getZ(i)); col.push(C.getX(i), C.getY(i), C.getZ(i)); } idx.push(j); }
  const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); r.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); r.setIndex(idx); r.computeVertexNormals(); return r; }

// ---------------------------------------------------------------- pose
// P = { pos:[x,y,z] world, yaw, hips:{x,y,z,pitch,roll,yaw}, spine:{pitch,roll,yaw}, head:{pitch,roll,yaw},
//       feet:{L:{p:[x,y,z] root space (ankle joint), pitch, yaw}, R}, hands:{L:{p:[...] root space (wrist), pole, roll, bend}, R},
//       fingers:{L:{curl,thumb,spread}, R}, blink, mouth, seatY }
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), _m4 = new THREE.Matrix4(), _v = V(), _v2 = V();
export function defaultPose() {
  return { pos: [0, 0, 0], yaw: 0, hips: { x: 0, y: DIM.hipY, z: 0, pitch: 0, roll: 0, yaw: 0 }, spine: { pitch: 0, roll: 0, yaw: 0 }, head: { pitch: 0, roll: 0, yaw: 0 },
    feet: { L: { p: [0.058, DIM.ankle, 0], pitch: 0, yaw: 0.06 }, R: { p: [-0.058, DIM.ankle, 0], pitch: 0, yaw: -0.06 } },
    hands: { L: { p: [0.162, 0.395, 0.0], roll: 0, bend: 0 }, R: { p: [-0.162, 0.395, 0.0], roll: 0, bend: 0 } },
    fingers: { L: { curl: 0.3, thumb: 0.35, spread: 0.1 }, R: { curl: 0.88, thumb: 0.85, spread: 0 } }, blink: 0, mouth: 0, seatY: null };
}
export function applyChain(G, P) { // root, hips, spine, neck, head (cheap: the lag ghosts use the same function)
  G.root.position.set(...P.pos); G.root.rotation.set(0, P.yaw, 0);
  const h = P.hips; G.hips.position.set(h.x, h.y, h.z); G.hips.rotation.set(h.pitch, h.yaw, h.roll, 'YXZ');
  const s = P.spine; G.spine.rotation.set(s.pitch, s.yaw, s.roll, 'YXZ');
  const hd = P.head; G.neck.rotation.set(hd.pitch * 0.35, hd.yaw * 0.35, hd.roll * 0.35, 'YXZ'); G.head.rotation.set(hd.pitch * 0.65, hd.yaw * 0.65, hd.roll * 0.65, 'YXZ');
}
// the head-centre matrix of pose P without touching the real rig (for hair lag)
export function headMatrix(P, out = new THREE.Matrix4()) {
  const m = out.makeRotationY(P.yaw).setPosition(...P.pos); const h = P.hips;
  m.multiply(_m4.compose(_v.set(h.x, h.y, h.z), _q.setFromEuler(_e.set(h.pitch, h.yaw, h.roll, 'YXZ')), _v2.set(1, 1, 1)));
  const s = P.spine; m.multiply(_m4.compose(_v.set(0, DIM.waist, 0), _q.setFromEuler(_e.set(s.pitch, s.yaw, s.roll, 'YXZ')), _v2.set(1, 1, 1)));
  const hd = P.head; m.multiply(_m4.compose(_v.set(0, DIM.neck, 0), _q.setFromEuler(_e.set(hd.pitch * 0.35, hd.yaw * 0.35, hd.roll * 0.35, 'YXZ')), _v2.set(1, 1, 1)));
  m.multiply(_m4.compose(_v.set(0, DIM.headPivot, 0), _q.setFromEuler(_e.set(hd.pitch * 0.65, hd.yaw * 0.65, hd.roll * 0.65, 'YXZ')), _v2.set(1, 1, 1)));
  m.multiply(_m4.makeTranslation(0, DIM.headC, 0)); return m;
}
export function hipsMatrix(P, out = new THREE.Matrix4()) { const m = out.makeRotationY(P.yaw).setPosition(...P.pos); const h = P.hips;
  return m.multiply(_m4.compose(_v.set(h.x, h.y, h.z), _q.setFromEuler(_e.set(h.pitch, h.yaw, h.roll, 'YXZ')), _v2.set(1, 1, 1))); }

const FWD = V(0, 0, 1), BACK = V(0, 0, -1);
// poseGirl(G, P, { poseAt(t), t, wind:Vector3 world, groundY }) — poseAt gives the pose at another time (hair/skirt lag)
export function poseGirl(G, P, ctx) {
  applyChain(G, P); G.root.updateMatrixWorld(true);
  // ---- legs: IK onto ankle targets given in root space
  const hipsInv = new THREE.Matrix4().compose(G.hips.position, G.hips.quaternion, _v2.set(1, 1, 1)).invert();
  const legSeg = [];
  for (const sd of ['L', 'R']) { const L = G.legs[sd], F = P.feet[sd]; const tgt = V(...F.p).applyMatrix4(hipsInv);
    const pole = FWD.clone().applyAxisAngle(V(0, 1, 0), (F.yaw || 0) * 0.6 + (F.knee || 0)).applyQuaternion(G.hips.quaternion.clone().invert());
    solve2(L.hp, L.kn, tgt, pole, DIM.thigh, DIM.shin);
    // ankle: the foot's pitch/yaw in root space
    _q.copy(G.hips.quaternion).multiply(L.hp.quaternion).multiply(L.kn.quaternion); _q2.setFromEuler(_e.set(F.pitch || 0, F.yaw || 0, F.roll || 0, 'YXZ'));
    L.an.quaternion.copy(_q.invert().multiply(_q2)); skinAnkle(L.ft, L.an.quaternion, L.mirror);
    const kneeH = V(0, -DIM.thigh, 0).applyQuaternion(L.hp.quaternion).add(L.hp.position); L.tube.updateFrom(L.hp, L.kn); legSeg.push({ a: L.hp.position.clone(), b: kneeH, r: 0.036, knee: (P.hemLift ?? 0) > 0, liftK: P.hemLift ?? 0, restKneeY: L.hp.position.y - DIM.thigh }); /* the hem lift only while skipping/walking (seated or airborne it opened the skirt) */
    { const qs = L.hp.quaternion.clone().multiply(L.kn.quaternion); const ankH = V(0, -DIM.shin, 0).applyQuaternion(qs).add(kneeH); legSeg.push({ a: kneeH.clone(), b: ankH, r: 0.03 });
      legSeg.push({ a: ankH.clone(), b: V(0, -0.055, 0.06).applyQuaternion(qs.multiply(L.an.quaternion)).add(ankH), r: 0.032 }); } } /* v19b: the foot pushes the cloth too (a tucked foot came through the skirt in the jump) */ /* v18b: the shin pushes the hem too (a raised knee poked the shin through the front panel) */
  // ---- arms: IK onto wrist targets in root space
  G.spine.updateMatrixWorld(true);
  const spineInv = new THREE.Matrix4().copy(G.root.matrixWorld).invert().multiply(G.spine.matrixWorld).invert(); // root -> spine
  for (const sd of ['L', 'R']) { const A = G.arms[sd], Hn = P.hands[sd]; const sx = sd === 'L' ? 1 : -1;
    const tgt = V(...Hn.p).applyMatrix4(spineInv); const pole = (Hn.pole ? V(...Hn.pole) : V(sx * 0.35, -0.1, -1)).normalize();
    solve2(A.sh, A.el, tgt, pole, DIM.upper, DIM.fore); A.tube.updateFrom(A.sh, A.el);
    A.hand.rotation.set(0, Hn.roll || 0, 0); const f = P.fingers[sd]; poseHand(A.hand, { curl: f.curl, thumb: f.thumb, spread: f.spread ?? 0.1, bend: (Hn.bend || 0) * (sx > 0 ? 1 : 1) }); A.hand.rotation.y = Hn.roll || 0; }
  // ---- face
  const bl = clamp(P.blink || 0); const es = P.eyeShape || 'dot'; const happy = es === 'happy' || (bl >= 0.55 && (es === 'dot' || es === 'happy')), sq = es === 'squeeze' && !happy, /* no blink inside an effort or a startle */ wide = es === 'wide' ? 1.28 : 1;
  for (const e of G.eyes) { e.scale.set(wide, wide * (1 - 0.88 * bl), 1); e.visible = !happy && !sq; } for (const l of G.lids) l.visible = happy; for (const q of G.squeeze) q.visible = sq;
  const mo = clamp(P.mouth || 0); const ms = P.mouthShape || (mo >= 0.5 ? 'open' : 'smile');
  G.smile.visible = ms === 'smile'; G.mouthOpen.visible = ms === 'open'; G.mouthOpen.scale.set(1, lerp(0.6, 1.1, Math.max(mo, 0.8)), 1); G.mouthFlat.visible = ms === 'flat'; G.mouthGrit.visible = ms === 'grit'; G.mouthOh.visible = ms === 'oh';
  G.flower.visible = P.flower === true; G.flowerHair.visible = P.flower === 'hair';
  // ---- hair and skirt follow wind and lag behind motion
  G.root.updateMatrixWorld(true);
  const wind = ctx.wind || V(); const t = ctx.t || 0; const poseAt = ctx.poseAt || (() => P);
  const headNow = G.hc.matrixWorld.clone();
  // v18 follow-through: three anchors down the hair and one at the hem ride on damped springs driven by the body's real
  // motion (trail under acceleration, swing past and settle after a stop); the hair also streams in the relative air
  const DTG = 1 / 40, AH = [V(0, 0.06, -0.13), V(0, -0.16, -0.17), V(0, -0.38, -0.16)], HEM = V(0, DIM.waist - 0.236, 0.02);
  if (ctx.seg !== undefined && ctx.seg !== G._gridSeg) { G._grid.clear(); G._gridSeg = ctx.seg; } /* v19d: the lag history is per teleport segment (a cached pose from the other side made a ghost) */
  const grid = (i) => { let e = G._grid.get(i); if (!e) { const P2 = poseAt(i * DTG); const hm = headMatrix(P2), pm = hipsMatrix(P2);
      e = { a: AH.map((p) => p.clone().applyMatrix4(hm)), hem: HEM.clone().applyMatrix4(pm), hp: V().setFromMatrixPosition(hm), pp: V().setFromMatrixPosition(pm) }; if (G._grid.size > 900) G._grid.clear(); G._grid.set(i, e); } return e; };
  const invH = headNow.clone().invert(); const m3H = new THREE.Matrix3().setFromMatrix4(invH);
  const SPR = [[2.3, 0.45, 0.035], [1.7, 0.4, 0.075], [1.3, 0.36, 0.12]]; /* pass 3: smaller root swing (the mass swung as one board on starts and stops); the tips still trail */
  const hg = Math.max(1, P.hairGain ?? 1); const dH = SPR.map(([freq, zeta, max], k) => springLag((i) => grid(i).a[k], t, { freq: freq / Math.sqrt(hg), zeta: zeta * 0.85, max: max * hg }).applyMatrix3(m3H)); /* v18b: more hair = longer, looser swings (the slide: tips trail ~25 cm, overshoot forward at the stop) */
  const vHead = headMatrix(poseAt(t + 1 / 60)).elements; const vHead0 = headMatrix(poseAt(t - 1 / 60)).elements;
  const vh = V(vHead[12] - vHead0[12], vHead[13] - vHead0[13], vHead[14] - vHead0[14]).multiplyScalar(30);
  const windH = wind.clone().addScaledVector(vh, -0.6); if (windH.length() > 2.2) windH.setLength(2.2);
  for (const d of dH) { d.z = Math.min(d.z, 0.035 + 0.025 * Math.min(1, hg - 1)); d.y = Math.max(d.y, -0.04); } /* v19d (Fable M7): never pulled downward past 4 cm: rising fast, the lag stretched the hair to her sandals */ /* v18b: no lock swings in front of the chest; v19b: at EVERY gain (in the gust the mass wrapped the dress, Fable) */
  const toss = P.hairToss || 0;
  const lagFn0 = (y) => { if (y >= 0.06) return dH[0].clone().multiplyScalar(clamp((0.2 - y) / 0.14)); if (y >= -0.16) return dH[0].clone().lerp(dH[1], (0.06 - y) / 0.22); return dH[1].clone().lerp(dH[2], clamp((-0.16 - y) / 0.22)); };
  const lagFn = toss ? (y) => { const w = clamp((0.14 - y) / 0.25) * (1 - 0.65 * clamp((-0.12 - y) / 0.25)); return lagFn0(y).add(V(0, 0.3 * toss * w, toss * w)); } : lagFn0; /* strongest at cheek and shoulder height; the long back tips stay behind her shoulders */ /* the slide stop: locks swing forward past her cheeks, back, settle */
  G.hair.update({ headNow, headAt: (dt) => headMatrix(poseAt(t - dt)), wind: windH, t, groundY: ctx.groundY ?? -1e9, gain: P.hairGain ?? 1, extraFn: lagFn, lagK: 0.4 });
  { const wl = windH.clone().transformDirection(invH).multiplyScalar(windH.length()); wl.z = Math.min(wl.z, 0.35); wl.y = Math.max(wl.y, -0.25); /* v19d: rising air never drags the mass down */ /* wind from behind may lift and spread the hair, never blow it over her front */
    G.shell.update({ windL: wl, lagFn, t, body: G.bodyHS, gain: (P.hairGain ?? 1) * 1.6 }); G.tier.update({ windL: wl, lagFn, t, body: G.bodyHS, gain: (P.hairGain ?? 1) * 1.3 });
    G.locks.update(t, wl); G.locksT.update(t, wl); }
  const hipsNow = hipsMatrix(P); const hipsNowInv = hipsNow.clone().invert(); const m3P = new THREE.Matrix3().setFromMatrix4(hipsNowInv);
  const vp = grid(Math.floor(t / DTG) + 1).pp.clone().sub(grid(Math.floor(t / DTG) - 1).pp).multiplyScalar(1 / (2 * DTG));
  const windP = wind.clone().addScaledVector(vp, -0.45); if (windP.length() > 1.8) windP.setLength(1.8);
  const windL = windP.clone().transformDirection(hipsNowInv).multiplyScalar(windP.length());
  const dHem = springLag((i) => grid(i).hem, t, { freq: 2.0, zeta: 0.4, max: 0.07 }).applyMatrix3(m3P);
  const lagL = (v) => dHem.clone().multiplyScalar(Math.pow(v, 1.3) * 0.9);
  const gY = ctx.groundY != null ? ctx.groundY : -1e9; // world height; the skirt tests its points in world space
  const seatY = P.seatY != null ? P.seatY - P.hips.y : null;
  G.skirt.update({ legs: legSeg, windL, lagL, t, groundY: gY, hipsWorld: hipsNow, gain: P.skirtGain ?? 1, seatY });
}
