// SLAY RIDE — Father Christmas, v2 (client: "more detail, more structure"). Built in code:
//  head: skull, brow ridge, apple cheeks, a bulbous two-lobed nose, ears, eyes with iris/pupil and smiling lids behind
//        amber flying-goggle lenses on brass cups and a leather strap, bushy brows, a mouth that opens for the laugh,
//        a layered curling moustache, a two-layer beard of ~70 locks over a core, white hair under the cap
//  coat: red velvet with belly, folds and shoulder seams, a thick fluffy fur placket, collar, hem and cuffs, a black belt
//        with keepers and a gold frame buckle with prong
//  hands: black leather gloves with gauntlets, four jointed fingers and a thumb closing in a grip
//  legs: thighs forward, shins down, black boots with toe caps, heels and fur tops
//  cap: one continuous tube solved every frame (DynTube) with a fur brim and a pompom
// Seated rig: torso lean/twist, belly laugh (with mouth), head aim, two-bone arm IK onto the reins and the console.
// Local frame: hips at the origin (on the seat), forward -z, up +y. Every value is set in poseSanta() (pure function of t).
import * as THREE from 'three';
import { tex } from '../../engine/textures.js';
import { mat } from '../../engine/materials.js';
import { tube, lathe, rbox, displaceSmooth, DynTube } from '../../engine/geometry.js';
import { rng, clamp, lerp, smoothstep, snoise1, TAU } from '../../engine/math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const mesh = (g, m, { pos, rot, scl, cast = true } = {}) => { const o = new THREE.Mesh(g, m); if (pos) o.position.set(...pos); if (rot) o.rotation.set(...rot); if (scl) o.scale.set(...scl); o.castShadow = cast; o.receiveShadow = true; return o; };
const J = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
const fluff = (g, amp = 0.008, freq = 60, seed = 1) => displaceSmooth(g, (x, y, z) => amp * (Math.sin(x * freq + seed) * Math.sin(y * freq * 1.3 + seed * 2) * Math.sin(z * freq * 0.9 + seed * 3) + 0.5 * Math.sin((x + y) * freq * 2.1 + z * 7) + 0.35 * Math.sin(z * freq * 3.1 - y * freq * 1.7)));
// sleeve / trouser leg hanging from its joint along -y, with soft fold rings pressed in
const sleeve = (r0, r1, len, m, folds = 3, seed = 1) => { const P = []; const n = 24; for (let i = 0; i <= n; i++) { const u = i / n; const y = -len * (1 - u); let r = r1 + (r0 - r1) * u; r *= 1 + 0.06 * Math.sin(u * folds * TAU + seed) * Math.sin(u * Math.PI); P.push([r, y]); }
  P.push([r0 * 0.6, r0 * 0.4]); P.push([0.0001, r0 * 0.45]); P.unshift([0.0001, -len - r1 * 0.3]);
  return mesh(displaceSmooth(lathe(P, 28), (x, y, z) => 0.004 * Math.sin(Math.atan2(z, x) * 5 + y * 30 + seed)), m); };

export function buildSanta() {
  const fab = tex.fabric(); const nrm = (r) => { const t = fab.normal.clone(); t.repeat.set(r, r); t.needsUpdate = true; return t; };
  const pores = tex.rubber().normal.clone(); pores.repeat.set(5, 5); pores.needsUpdate = true; // v15c: skin with pores
  const M = {
    coat: new THREE.MeshPhysicalMaterial({ color: 0x8e0b13, roughness: 0.72, sheen: 1, sheenColor: new THREE.Color(0xff3848), sheenRoughness: 0.42, normalMap: nrm(14), normalScale: new THREE.Vector2(0.35, 0.35) }),
    fur: new THREE.MeshPhysicalMaterial({ color: 0xf3efe7, roughness: 0.96, sheen: 0.7, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.7, normalMap: nrm(30), normalScale: new THREE.Vector2(1.6, 1.6) }),
    beard: new THREE.MeshPhysicalMaterial({ color: 0xefece6, roughness: 0.76, sheen: 0.9, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.45, normalMap: nrm(34), normalScale: new THREE.Vector2(0.9, 0.9) }),
    skin: new THREE.MeshPhysicalMaterial({ color: 0xdb9e85, roughness: 0.5, sheen: 0.5, sheenColor: new THREE.Color(0xff8870), sheenRoughness: 0.6, clearcoat: 0.06, normalMap: pores, normalScale: new THREE.Vector2(0.3, 0.3) }),
    crease: new THREE.MeshStandardMaterial({ color: 0x9c5a48, roughness: 0.7 }), glint: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    rosy: new THREE.MeshPhysicalMaterial({ color: 0xd8705e, roughness: 0.42, sheen: 0.6, sheenColor: new THREE.Color(0xff7060), sheenRoughness: 0.5, clearcoat: 0.15, normalMap: pores, normalScale: new THREE.Vector2(0.35, 0.35) }),
    leather: new THREE.MeshPhysicalMaterial({ color: 0x0c0b0a, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.28 }),
    strap: new THREE.MeshPhysicalMaterial({ color: 0x3a2214, roughness: 0.6, clearcoat: 0.2 }),
    gold: mat.gold(), brass: mat.brass(),
    lens: new THREE.MeshPhysicalMaterial({ color: 0xffa630, roughness: 0.04, transparent: true, opacity: 0.85, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.2, emissive: 0xff8a20, emissiveIntensity: 0.55, depthWrite: false }),
    eyeW: new THREE.MeshPhysicalMaterial({ color: 0xf2eee8, roughness: 0.15, clearcoat: 1 }), iris: new THREE.MeshPhysicalMaterial({ color: 0x3f6f8f, roughness: 0.2, clearcoat: 1 }), pupil: new THREE.MeshBasicMaterial({ color: 0x050505 }),
    mouth: new THREE.MeshStandardMaterial({ color: 0x3a0c0c, roughness: 0.8 }), teeth: new THREE.MeshPhysicalMaterial({ color: 0xf0ebe0, roughness: 0.3 }),
    seam: new THREE.MeshStandardMaterial({ color: 0x4a0408, roughness: 0.8 }), sole: new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.8 }),
  };
  const root = new THREE.Group(); root.name = 'santa';
  const pelvis = J(root, 0, 0, 0);
  for (const sx of [-1, 1]) { // legs + boots
    const hip = J(pelvis, sx * 0.13, 0.05, 0); hip.rotation.x = 1.38; hip.add(sleeve(0.105, 0.088, 0.44, M.coat, 2, sx)); // +x swings the thigh forward (-z)
    const knee = J(hip, 0, -0.44, 0); knee.rotation.x = -1.42; knee.add(sleeve(0.08, 0.065, 0.34, M.coat, 3, sx + 2));
    const boot = J(knee, 0, -0.33, 0);
    boot.add(mesh(lathe([[0.072, -0.02], [0.075, 0.06], [0.07, 0.12], [0.074, 0.16]], 24), M.leather));
    boot.add(mesh(rbox(0.12, 0.11, 0.26, 0.045), M.leather, { pos: [0, -0.06, -0.07] })); boot.add(mesh(new THREE.SphereGeometry(0.062, 18, 12).scale(1, 0.85, 1.1), M.leather, { pos: [0, -0.06, -0.19] }));
    boot.add(mesh(rbox(0.125, 0.03, 0.29, 0.01), M.sole, { pos: [0, -0.115, -0.08] }));
    boot.add(mesh(fluff(new THREE.CylinderGeometry(0.092, 0.095, 0.08, 24, 3), 0.009, 70, sx), M.fur, { pos: [0, 0.17, 0] }));
  }
  const spine = J(pelvis, 0, 0.02, 0);
  const torsoG = lathe([[0.2, -0.06], [0.27, 0.02], [0.305, 0.14], [0.3, 0.27], [0.287, 0.38], [0.272, 0.46], [0.245, 0.52], [0.195, 0.565], [0.13, 0.598], [0.06, 0.618], [0.0, 0.622]], 72);
  { const P = torsoG.attributes.position; for (let i = 0; i < P.count; i++) { const y = P.getY(i), z = P.getZ(i), x = P.getX(i); const belly = Math.exp(-(((y - 0.16) / 0.16) ** 2)) * 0.07;
    const sh = 1 + 0.16 * smoothstep(0.3, 0.5, y) * (1 - 0.6 * smoothstep(0.55, 0.62, y)); // broad, smooth shoulder line (v15c)
    P.setXYZ(i, x * 1.08 * sh, y, z * 0.86 - (z < 0 ? belly * (-z / 0.3) : 0)); } torsoG.computeVertexNormals(); }
  spine.add(mesh(displaceSmooth(torsoG, (x, y, z) => { const a = Math.atan2(z, x); return 0.005 * Math.sin(a * 13 + y * 9) * Math.exp(-(((y - 0.25) / 0.08) ** 2)) + 0.004 * Math.sin(a * 9 - y * 30) * smoothstep(0.38, 0.5, y) - 0.006 * Math.exp(-(((y - 0.17) / 0.05) ** 2)); }), M.coat));
  { const PR = [[0.287, 0.38], [0.272, 0.46], [0.245, 0.52], [0.195, 0.565], [0.13, 0.598], [0.06, 0.618]]; const rAt = (y) => { for (let i = 0; i < PR.length - 1; i++) if (y >= PR[i][1] && y <= PR[i + 1][1]) return lerp(PR[i][0], PR[i + 1][0], (y - PR[i][1]) / (PR[i + 1][1] - PR[i][1])); return 0.06; };
    for (const sx of [-1, 1]) { const pts = []; for (let k = 0; k <= 8; k++) { const y = 0.612 - k * 0.017; pts.push(V(sx * (rAt(y) * 1.08 * (1 + 0.16 * smoothstep(0.3, 0.5, y) * (1 - 0.6 * smoothstep(0.55, 0.62, y))) + 0.002), y, 0)); }
      spine.add(mesh(tube(new THREE.CatmullRomCurve3(pts), 0.005, { tubular: 24, radial: 6 }), M.seam)); } } // shoulder seams, on the surface
  spine.add(mesh(lathe([[0.31, -0.15], [0.29, -0.06], [0.27, 0.02]], 56).scale(1.08, 1, 0.9), M.coat)); // skirt
  spine.add(mesh(fluff(new THREE.TorusGeometry(0.31, 0.048, 14, 72).rotateX(Math.PI / 2).scale(1.08, 1, 0.92), 0.012, 55, 2), M.fur, { pos: [0, -0.13, 0] })); // hem
  spine.add(mesh(lathe([[0.314, 0.12], [0.32, 0.14], [0.32, 0.2], [0.314, 0.22]], 72).scale(1.08, 1, 0.87), M.leather)); // belt
  const bf = new THREE.Group(); bf.position.set(0, 0.17, -0.336); spine.add(bf); // gold frame buckle with prong
  for (const [w, h, x, y] of [[0.13, 0.018, 0, 0.051], [0.13, 0.018, 0, -0.051], [0.018, 0.12, 0.056, 0], [0.018, 0.12, -0.056, 0]]) bf.add(mesh(rbox(w, h, 0.016, 0.005), M.gold, { pos: [x, y, 0] }));
  bf.add(mesh(rbox(0.07, 0.05, 0.012, 0.004), M.leather, { pos: [0.02, 0, 0.004] })); bf.add(mesh(new THREE.BoxGeometry(0.03, 0.006, 0.01), M.gold, { pos: [-0.012, 0, -0.008] }));
  for (const a of [0.9, -0.9, 2.2, -2.2]) spine.add(mesh(rbox(0.022, 0.08, 0.012, 0.004), M.leather, { pos: [Math.sin(a) * 0.345, 0.17, -Math.cos(a) * 0.29], rot: [0, -a, 0] }));
  { const pts = []; for (let i = 0; i <= 16; i++) { const y = 0.6 - i * 0.046; const belly = Math.exp(-(((y - 0.16) / 0.16) ** 2)) * 0.07; const rr = y > 0.5 ? 0.21 : y > 0.38 ? 0.255 : 0.295; pts.push(V(0, y, -(rr * 0.86 + belly + 0.014))); }
    spine.add(mesh(fluff(tube(new THREE.CatmullRomCurve3(pts), 0.044, { tubular: 50, radial: 14 }).scale(1.55, 1, 0.6), 0.011, 55, 3), M.fur)); } // placket
  spine.add(mesh(fluff(new THREE.TorusGeometry(0.125, 0.055, 14, 48).rotateX(Math.PI / 2), 0.011, 55, 4), M.fur, { pos: [0, 0.6, 0] })); // collar

  const arms = {};
  for (const [side, sx] of [['L', -1], ['R', 1]]) {
    const sh = J(spine, sx * 0.255, 0.5, 0.0); sh.add(mesh(new THREE.SphereGeometry(0.088, 32, 20).scale(0.9, 0.85, 0.95), M.coat)); /* sunk into the shoulder line: no lumps */
    const up = J(sh); up.add(sleeve(0.09, 0.074, 0.29, M.coat, 2, sx * 3));
    const el = J(up, 0, -0.29, 0); el.add(sleeve(0.075, 0.062, 0.27, M.coat, 3, sx * 5));
    el.add(mesh(fluff(new THREE.CylinderGeometry(0.082, 0.088, 0.085, 24, 3), 0.01, 65, sx * 5), M.fur, { pos: [0, -0.255, 0] }));
    const hand = J(el, 0, -0.33, 0); const fingers = [];
    hand.add(mesh(lathe([[0.05, 0.03], [0.054, 0.06], [0.05, 0.08]], 20), M.leather)); // gauntlet under the cuff
    hand.add(mesh(rbox(0.088, 0.09, 0.042, 0.018), M.leather, { pos: [0, -0.005, 0] }));
    for (let k = 0; k < 4; k++) { let p = J(hand, -0.033 + k * 0.022, -0.05, -0.004); const seg = [];
      for (let s = 0; s < 3; s++) { const L = [0.03, 0.022, 0.018][s] * (k === 3 ? 0.85 : 1); p.add(mesh(new THREE.CapsuleGeometry(0.0115 - s * 0.0012, L, 4, 10).translate(0, -L / 2, 0), M.leather)); seg.push(p); p = J(p, 0, -L - 0.004, 0); }
      fingers.push(seg); }
    let th = J(hand, sx * -0.048, -0.01, -0.012); th.rotation.set(0.3, 0, sx * 0.7); const thumb = [th];
    th.add(mesh(new THREE.CapsuleGeometry(0.013, 0.03, 4, 10).translate(0, -0.015, 0), M.leather)); th = J(th, 0, -0.036, 0); th.add(mesh(new THREE.CapsuleGeometry(0.012, 0.022, 4, 10).translate(0, -0.011, 0), M.leather)); thumb.push(th);
    arms[side] = { sh, up, el, hand, sx, fingers, thumb };
  }

  const neck = J(spine, 0, 0.62, -0.01); neck.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 18), M.skin, { pos: [0, 0.03, 0] }));
  const head = J(neck, 0, 0.1, 0);
  head.add(mesh(new THREE.SphereGeometry(0.115, 36, 28).scale(0.93, 1.04, 1.0), M.skin));
  head.add(mesh(new THREE.SphereGeometry(0.06, 24, 12, 0, TAU, 0, Math.PI / 2).scale(1.55, 0.45, 0.55), M.skin, { pos: [0, 0.055, -0.085] })); // brow ridge
  for (const sx of [-1, 1]) {
    head.add(mesh(new THREE.SphereGeometry(0.043, 22, 16), M.rosy, { pos: [sx * 0.064, -0.034, -0.074] })); // apple cheeks below the eyes
    head.add(mesh(new THREE.CapsuleGeometry(0.02, 0.03, 6, 12).scale(0.45, 1, 0.9), M.skin, { pos: [sx * 0.108, 0.005, 0.005], rot: [0, 0, sx * 0.15] }));
    const eye = J(head, sx * 0.042, 0.036, -0.099); eye.add(mesh(new THREE.SphereGeometry(0.016, 18, 14), M.eyeW, { cast: false }));
    eye.add(mesh(new THREE.CircleGeometry(0.0085, 20), M.iris, { pos: [0, -0.001, -0.0158], rot: [Math.PI, 0, 0], cast: false })); eye.add(mesh(new THREE.CircleGeometry(0.0042, 16), M.pupil, { pos: [0, -0.001, -0.0162], rot: [Math.PI, 0, 0], cast: false }));
    eye.add(mesh(new THREE.SphereGeometry(0.0018, 8, 6), M.glint, { pos: [sx * 0.003, 0.004, -0.0162], cast: false })); // catchlight
    for (let k = 0; k < 3; k++) { const a0 = -0.5 + k * 0.45; const c = new THREE.CatmullRomCurve3([0, 1, 2].map((j) => V(sx * (0.064 + j * 0.008), 0.036 + Math.sin(a0) * (0.006 + j * 0.006), -0.084 + j * 0.006))); head.add(mesh(tube(c, (t) => 0.0016 * (1 - t * 0.6), { tubular: 8, radial: 5 }), M.crease, { cast: false })); } // crow's feet
    eye.add(mesh(new THREE.SphereGeometry(0.0175, 18, 10, 0, TAU, 0, Math.PI * 0.34), M.skin, { rot: [0.3, 0, 0] })); // upper lid tilted back: open, bright eyes (a -x tilt closes it) eye.add(mesh(new THREE.SphereGeometry(0.0172, 18, 8, 0, TAU, Math.PI * 0.68, Math.PI * 0.32), M.rosy, { rot: [0.1, 0, 0] }));
  }
  head.add(mesh(new THREE.SphereGeometry(0.031, 22, 16).scale(1, 0.92, 1.08), M.rosy, { pos: [0, -0.002, -0.122] })); // nose
  for (const sx of [-1, 1]) head.add(mesh(new THREE.SphereGeometry(0.017, 14, 10), M.rosy, { pos: [sx * 0.022, -0.014, -0.11] }));
  head.add(mesh(new THREE.CapsuleGeometry(0.014, 0.03, 4, 10), M.skin, { pos: [0, 0.025, -0.11], rot: [0.5, 0, 0] }));
  /* v15c: no strap band across the brim (it read as a floating brown bar); the goggles sit on the fur */
  for (const sx of [-1, 1]) { const cup = J(head, sx * 0.046, 0.152, -0.128); cup.rotation.set(-0.75, sx * 0.24, 0, 'YXZ'); cup.scale.setScalar(0.82); /* pushed up on the brim */
    cup.add(mesh(new THREE.CylinderGeometry(0.034, 0.04, 0.028, 28, 1, true).rotateX(Math.PI / 2), M.brass));
    cup.add(mesh(new THREE.TorusGeometry(0.035, 0.0075, 10, 28), M.brass, { pos: [0, 0, -0.014] })); cup.add(mesh(new THREE.TorusGeometry(0.04, 0.005, 8, 28), M.brass, { pos: [0, 0, 0.012] }));
    for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; cup.add(mesh(new THREE.SphereGeometry(0.0035, 6, 4), M.brass, { pos: [Math.cos(a) * 0.035, Math.sin(a) * 0.035, -0.019], cast: false })); }
    const lens = mesh(new THREE.SphereGeometry(0.034, 24, 10, 0, TAU, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 1, 0.3), M.lens, { pos: [0, 0, -0.012], cast: false }); lens.renderOrder = 5; cup.add(lens); }
  head.add(mesh(new THREE.TorusGeometry(0.012, 0.004, 6, 12, Math.PI), M.brass, { pos: [0, 0.158, -0.142], rot: [-0.75, 0, 0] }));
  const r = rng(21);
  for (const sx of [-1, 1]) for (let k = 0; k < 6; k++) { const u = k / 5; head.add(mesh(new THREE.CapsuleGeometry(0.01, 0.028, 4, 8), M.beard, { pos: [sx * (0.02 + u * 0.05), 0.07 + 0.006 * Math.sin(u * 3), -0.106 + u * 0.022], rot: [0.3, sx * 0.3, sx * (1.3 + r.range(-0.3, 0.3))], cast: false })); } // bushy brows, just under the brim
  head.add(mesh(fluff(new THREE.SphereGeometry(0.126, 30, 18, Math.PI * 0.15, Math.PI * 1.7, Math.PI * 0.4, Math.PI * 0.32).rotateY(Math.PI), 0.012, 50, 7), M.beard, { pos: [0, 0.01, 0.005] }));
  const mouth = J(head, 0, -0.05, -0.1); mouth.add(mesh(new THREE.SphereGeometry(0.024, 18, 12).scale(1.4, 1, 0.5), M.mouth, { cast: false })); mouth.add(mesh(new THREE.BoxGeometry(0.04, 0.008, 0.01), M.teeth, { pos: [0, 0.014, -0.008], cast: false }));
  const lip = mesh(new THREE.CapsuleGeometry(0.008, 0.032, 4, 10).rotateZ(Math.PI / 2), M.rosy, { pos: [0, -0.066, -0.108] }); head.add(lip);
  const beard = J(head, 0, 0, 0); const locks = [];
  beard.add(mesh(fluff(new THREE.SphereGeometry(0.1, 56, 40).scale(1.08, 1.45, 0.8), 0.009, 75, 9), M.beard, { pos: [0, -0.13, -0.05] }));
  for (const [layer, n, rad, lenK, thick] of [[0, 40, 0.1, 1.0, 0.027], [1, 26, 0.086, 0.7, 0.024]]) for (let i = 0; i < n; i++) {
    const u = (i / (n - 1)) * 2 - 1; const ang = u * (layer ? 1.5 : 1.8); const len = (0.18 + 0.17 * (1 - Math.abs(u))) * lenK * r.range(0.85, 1.15);
    const g = J(beard, Math.sin(ang) * rad, -0.03 - 0.045 * (1 - Math.abs(u)) + 0.02 * Math.abs(u) - layer * 0.02, -Math.cos(ang) * rad * 0.95 - layer * 0.012);
    g.rotation.y = -ang * 0.6; const k = r.range(0.7, 1.3); const curl = r.range(-1, 1);
    const pts = [V(0, 0, 0), V(0.006 * curl, -len * 0.33, -0.024 * k), V(0.012 * u + 0.01 * curl, -len * 0.68, -0.012 * k), V(0.02 * u * k - 0.012 * curl, -len, 0.018), V(0.03 * curl, -len * 1.08, 0.04)];
    g.add(mesh(tube(new THREE.CatmullRomCurve3(pts), (t) => thick * (1 - t * 0.86) * k, { tubular: 16, radial: 8 }), M.beard, { cast: layer === 0 })); locks.push({ g, u, ph: r() * TAU, k });
  }
  for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) { const d = k * 0.008; const curve = [V(0, -0.03 - d, -0.125 + d * 0.5), V(sx * 0.04, -0.04 - d, -0.12), V(sx * 0.085, -0.045 - d * 1.5, -0.1), V(sx * (0.12 - k * 0.01), -0.03 - d, -0.075), V(sx * (0.13 - k * 0.01), 0.0 - d * 2, -0.065), V(sx * (0.118 - k * 0.012), 0.012 - d * 2, -0.075)];
    head.add(mesh(tube(new THREE.CatmullRomCurve3(curve), (t) => (0.022 - k * 0.003) * (1 - t * 0.75) + 0.003, { tubular: 24, radial: 10 }), M.beard)); }
  head.add(mesh(fluff(new THREE.TorusGeometry(0.119, 0.038, 24, 80).rotateX(Math.PI / 2 - 0.12), 0.013, 70, 11), M.fur, { pos: [0, 0.112, 0.004] })); // cap brim (raised: eyes and brows clear of it)
  { const rb = rng(33); for (let k = 0; k < 56; k++) { const a = k / 56 * TAU + rb.range(-0.04, 0.04); const p = V(Math.cos(a) * 0.119, 0, Math.sin(a) * 0.119).applyAxisAngle(V(1, 0, 0), -0.12 + Math.PI / 2 - Math.PI / 2); const n = V(Math.cos(a), rb.range(-0.6, 0.6), Math.sin(a)).normalize();
    head.add(mesh(fluff(new THREE.SphereGeometry(rb.range(0.011, 0.016), 10, 8), 0.003, 110, k), M.fur, { pos: [p.x + n.x * 0.024, 0.112 + p.y + n.y * 0.024, 0.004 + p.z + n.z * 0.024], cast: false })); } } // fur tufts
  const capTube = new DynTube(40, 32, (u) => Math.max(0.012, 0.113 * (1 - u) ** 0.85 * (1 + 0.055 * Math.sin(u * 41) * smoothstep(0.08, 0.3, u)))); /* v15c: folds */ const capM = M.coat.clone(); capM.side = THREE.DoubleSide; capM.sheen = 0.55; capM.sheenColor = new THREE.Color(0xb01822); /* opaque-looking red, no pink haze */ const capMesh = new THREE.Mesh(capTube.geometry, capM); capMesh.castShadow = true; capMesh.userData.noBatch = true; capMesh.frustumCulled = false;
  const capBase = J(head, 0, 0.114, 0.01); capBase.add(capMesh); const pom = mesh(fluff(new THREE.SphereGeometry(0.052, 22, 16), 0.012, 60, 13), M.fur); capBase.add(pom);
  Object.assign(root.userData, { pelvis, spine, neck, head, arms, locks, cap: { tube: capTube, mesh: capMesh, base: capBase, pom }, beard, mouth, lip, M });
  return root;
}

// ---- two-bone IK for an arm (targets and pole in the santa root frame)
const _m = new THREE.Matrix4();
function aim(obj, dirParent, poleParent) { // rotate obj so its -y points along dir and its -z leans towards the pole
  const d = dirParent.clone().normalize(); const zAxis = poleParent.clone().sub(d.clone().multiplyScalar(poleParent.dot(d))).normalize().negate();
  const yAxis = d.clone().negate(); const xAxis = V().crossVectors(yAxis, zAxis).normalize(); zAxis.crossVectors(xAxis, yAxis);
  _m.makeBasis(xAxis, yAxis, zAxis); obj.quaternion.setFromRotationMatrix(_m);
}
function armIK(S, A, target, pole) {
  const spine = S.userData.spine; spine.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(spine.matrixWorld).invert(); const rootW = S.matrixWorld;
  const T = target.clone().applyMatrix4(rootW).applyMatrix4(inv); const P = pole.clone().applyMatrix4(rootW).applyMatrix4(inv);
  const Sh = A.sh.position.clone(); const L1 = 0.29, L2 = 0.33; const D = T.clone().sub(Sh); let d = D.length(); d = clamp(d, 0.08, (L1 + L2) * 0.999); D.normalize();
  const A1 = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
  const pl = P.clone().sub(Sh); const n = V().crossVectors(D, pl).normalize(); if (n.lengthSq() < 1e-6) n.set(1, 0, 0);
  const upDir = D.clone().applyAxisAngle(n, A1); const E = Sh.clone().addScaledVector(upDir, L1); const foreDir = Sh.clone().addScaledVector(D, d).sub(E).normalize();
  aim(A.up, upDir, pl); A.up.updateMatrixWorld(true);
  const qi = A.up.quaternion.clone().invert(); aim(A.el, foreDir.clone().applyQuaternion(qi), pl.clone().applyQuaternion(qi));
}

// pose: { lean, pitch, twist, laugh (0..1), look: {yaw, pitch}, handL, handR (targets in santa space), grip (0..1), wind (0..1), t }
export function poseSanta(S, p) {
  const U = S.userData; const t = p.t || 0; const laugh = p.laugh || 0;
  const bounce = laugh * Math.max(0, Math.sin(t * TAU * 4.2)) * 0.012;
  U.spine.rotation.set(-(p.pitch || 0) - laugh * 0.12, p.twist || 0, p.lean || 0);
  U.spine.position.y = 0.02 + bounce; U.spine.scale.set(1 + bounce * 1.5, 1 - bounce * 0.8, 1 + bounce * 1.5);
  const lk = p.look || { yaw: 0, pitch: 0 };
  U.neck.rotation.set(-(lk.pitch || 0) * 0.4 + laugh * 0.22, (lk.yaw || 0) * 0.45, -(p.lean || 0) * 0.4);
  U.head.rotation.set(-(lk.pitch || 0) * 0.6 + laugh * 0.18 * Math.sin(t * 9), (lk.yaw || 0) * 0.55, 0);
  const open = laugh * (0.55 + 0.45 * Math.max(0, Math.sin(t * TAU * 4.2))); U.mouth.scale.set(1 + 0.45 * open, 0.25 + 2.0 * open, 1); U.mouth.position.y = -0.05 - 0.016 * open; U.lip.position.y = -0.066 - 0.03 * open; U.beard.rotation.x = -0.16 * open; /* jaw drop: the beard swings with it */
  S.updateMatrixWorld(true);
  armIK(S, U.arms.L, p.handL || V(-0.15, 0.42, -0.42), V(-0.9, 0.0, 0.4));
  armIK(S, U.arms.R, p.handR || V(0.2, 0.4, -0.45), V(0.9, 0.0, 0.4));
  const grip = p.grip ?? 1; for (const A of [U.arms.L, U.arms.R]) { A.fingers.forEach((f) => f.forEach((s, j) => { s.rotation.x = (j === 0 ? 1.15 : 1.35) * grip; })); A.thumb[0].rotation.x = 0.3 + 0.5 * grip; A.thumb[1].rotation.x = 0.6 * grip; }
  const w = p.wind ?? 1; // wind: beard locks stream back and flutter
  for (const L of U.locks) { const n1 = snoise1(t * 3.1 * L.k + L.ph, 3), n2 = snoise1(t * 5.3 + L.ph * 2, 7);
    L.g.rotation.x = -(0.55 + 0.25 * n1) * w * (0.6 + 0.4 * (1 - Math.abs(L.u))); L.g.rotation.z = (0.18 * n2 + L.u * 0.25) * w; }
  { const pts = []; let x = 0, y = 0, z = 0, ang = 0.25; const segs = 7, L = 0.075; // cap centre line: up, then back and down, the tip whipping
    for (let i = 0; i <= segs; i++) { pts.push(V(x, y, z)); const n = snoise1(t * 4 + i * 0.7, 11), n2 = snoise1(t * 6 + i, 13); ang += (0.28 + 0.05 * i) * (0.45 + 0.55 * w) + 0.12 * n * w; const side = (0.05 + 0.1 * n2) * w * i;
      y += Math.cos(ang) * L; z += Math.sin(ang) * L; x += side * 0.04; }
    U.cap.tube.update(pts); U.cap.pom.position.copy(pts[pts.length - 1]); }
}
