// v9 workshop: a believable two-bay workshop (10.2 x 14.4 x 3.6 m) instead of an empty 26 x 30 m hangar.
// Painted block walls with mortar courses at real scale (green oil-paint dado, whitewashed block above), a steel
// deck ceiling on I-beams, twin-tube battens hung on chains that each light their own patch of floor as they strike,
// a roller door with daylight under it and high wired-glass windows (dusty shafts in the air pass), and the clutter of
// a working shop: bench, vice, pegboard tools, tool chest, shelving, compressor, conduit, switches, stains, tyre tracks.
// The reflection map is baked from this room itself, so the paint mirrors real things, not a studio.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { mat } from '../../engine/materials.js';
import { mesh, box, rbox, cyl, torus, tube, curve, lathe } from '../../engine/geometry.js';
import { tex, canvasTex } from '../../engine/textures.js';
import { clamp, smoothstep, hash1, rng, TAU } from '../../engine/math.js';
import { hdriDome, softbox } from '../../engine/hdri.js';
import { photo, hasPhoto } from '../../engine/photo.js';

RectAreaLightUniformsLib.init();
export const ROOM = { x0: -4.6, x1: 5.6, z0: -6.4, z1: 8.0, h: 3.6 };
// battens: three rows across the room, three 1.5 m twin-tube fittings per row
export const BATTENS = []; for (const z of [-3.6, 0.4, 4.4]) for (const x of [-2.4, 0, 2.4]) BATTENS.push({ x, z, y: 3.2 });
export const STRIPS = BATTENS.map((b) => b.x); // (compat)
const ORDER = [4, 3, 5, 1, 7, 0, 2, 6, 8]; // strike order: middle first, then outwards, like one switch feeding a ring main
export const PDOOR = { x: ROOM.x1, z: -1.6, w: 0.92, h: 2.05, hingeZ: -1.6 - 0.46 }; // v10: personnel door in the right wall (the truck's driver side)
export const DAY = { door: { x0: -4.0, x1: -1.0, z: ROOM.z0 }, windows: [-3.2, -0.6, 2.0].map((z) => ({ x: ROOM.x0, z, y0: 2.35, y1: 3.15, w: 1.6 })) };

const ReflShader = {
  name: 'BlurReflector',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uStrength: { value: 0.6 }, tVar: { value: null } },
  vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main(){ vUv=textureMatrix*vec4(position,1.0); vW=(modelMatrix*vec4(position,1.0)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
    #include <logdepthbuf_vertex>
    }`,
  fragmentShader: `uniform vec3 color; uniform sampler2D tDiffuse, tVar; uniform float uStrength; varying vec4 vUv; varying vec3 vW;
    #include <logdepthbuf_pars_fragment>
    void main(){
      #include <logdepthbuf_fragment>
      vec2 uv=vUv.xy/vUv.w; vec3 acc=vec3(0.0); float ws=0.0;
      float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))))*6.2831853;
      for(int i=0;i<24;i++){ float a=float(i)*2.39996+j; float r=sqrt(float(i)+0.5)*0.0028; vec2 o=vec2(cos(a),sin(a)*0.55)*r; float w=1.0-float(i)/26.0; acc+=texture2D(tDiffuse,uv+o).rgb*w; ws+=w; }
      float var=texture2D(tVar,vW.xz*0.07).r; float nv=clamp(normalize(cameraPosition-vW).y,0.0,1.0);
      float fres=mix(0.06,1.0,pow(1.0-nv,3.5)); // sealed concrete: a mirror only at grazing angles, broken up by worn lanes
      vec3 c=acc/ws*color*uStrength*fres*mix(0.45,1.1,smoothstep(0.7,1.2,var));
      gl_FragColor=vec4(c,1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

// --------------------------------------------------------------------------------------------- surface art
function blockWallTex(W, H, { seed = 3 } = {}) { // 440 x 215 mm blocks, 10 mm mortar, per-block tone, whitewash over it
  const px = 200; const cw = Math.round(W * px), ch = Math.round(H * px); const r = rng(seed);
  return canvasTex(Math.min(cw, 4096), Math.min(ch, 2048), (g, w, h) => {
    const sx = w / W, sy = h / H; g.fillStyle = '#b9b8b2'; g.fillRect(0, 0, w, h);
    const bw = 0.45 * sx, bh = 0.225 * sy; const mort = Math.max(1, 0.011 * sx);
    for (let row = 0; row * bh < h; row++) { const off = (row % 2) * bw * 0.5;
      for (let x = -bw + off; x < w; x += bw) { const k = 0.86 + 0.14 * r(); const c = Math.round(184 * k); g.fillStyle = `rgb(${c},${c - 1},${c - 5})`; g.fillRect(x + mort / 2, row * bh + mort / 2, bw - mort, bh - mort);
        for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(60,58,52,${0.05 * r()})`; g.beginPath(); g.arc(x + r() * bw, row * bh + r() * bh, 1 + r() * 3, 0, TAU); g.fill(); } } }
    g.fillStyle = 'rgba(90,88,80,0.5)'; for (let row = 0; row * bh < h; row++) g.fillRect(0, row * bh - mort / 2, w, mort); // bed joints
    const grime = g.createLinearGradient(0, h, 0, h - 0.5 * sy); grime.addColorStop(0, 'rgba(40,36,30,0.55)'); grime.addColorStop(1, 'rgba(40,36,30,0)'); g.fillStyle = grime; g.fillRect(0, h - 0.5 * sy, w, 0.5 * sy); // dirt line at the floor
    for (let i = 0; i < 9; i++) { const x = r() * w, y = h * (0.2 + 0.6 * r()); const gr = g.createRadialGradient(x, y, 0, x, y, (0.3 + r() * 0.8) * sx); gr.addColorStop(0, 'rgba(70,64,52,0.18)'); gr.addColorStop(1, 'rgba(70,64,52,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); } // damp / smoke patches
  });
}
function floorStainTex() { // oil under the engine, drips, old stains, two faint tyre tracks from the roller door
  const W = ROOM.x1 - ROOM.x0, D = ROOM.z1 - ROOM.z0, px = 120; const r = rng(17);
  const t = canvasTex(Math.round(W * px), Math.round(D * px), (g, w, h) => {
    g.clearRect(0, 0, w, h); const X = (x) => (x - ROOM.x0) * px, Z = (z) => (z - ROOM.z0) * px;
    const blot = (x, z, rad, a, col = '28,22,14') => { for (let i = 0; i < 7; i++) { const cx = X(x) + (r() - 0.5) * rad * px * 0.9, cz = Z(z) + (r() - 0.5) * rad * px * 0.9, rr = rad * px * (0.35 + 0.6 * r());
      const gr = g.createRadialGradient(cx, cz, 0, cx, cz, rr); gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(0.7, `rgba(${col},${a * 0.55})`); gr.addColorStop(1, `rgba(${col},0)`); g.fillStyle = gr; g.beginPath(); g.ellipse(cx, cz, rr, rr * (0.6 + 0.5 * r()), r() * 3, 0, TAU); g.fill(); } };
    blot(0.05, 1.55, 0.42, 0.42); blot(-0.25, 1.85, 0.22, 0.35); for (let i = 0; i < 10; i++) blot(0.05 + (r() - 0.5) * 0.9, 1.5 + (r() - 0.5) * 1.0, 0.04 + r() * 0.05, 0.5); // engine oil + drips
    blot(0.3, -1.2, 0.35, 0.2); blot(1.6, -5.3, 0.6, 0.18); blot(-3.2, -5.0, 0.5, 0.16, '40,34,26'); blot(3.9, 2.6, 0.7, 0.12, '46,40,30'); blot(-1.8, 5.0, 0.8, 0.1, '46,40,30');
    for (const sx of [-1, 1]) { const x = sx * 0.84; g.strokeStyle = 'rgba(22,20,18,0.11)'; g.lineWidth = 0.24 * px; g.beginPath(); g.moveTo(X(x - 0.25), Z(ROOM.z0)); g.bezierCurveTo(X(x - 0.15), Z(-4.5), X(x), Z(-2.6), X(x), Z(-0.9)); g.stroke(); // rear tyres in
      g.beginPath(); g.moveTo(X(x - 0.3), Z(ROOM.z0)); g.bezierCurveTo(X(x - 0.2), Z(-3.6), X(x), Z(-1.0), X(x), Z(1.5)); g.stroke(); } // fronts
    g.strokeStyle = 'rgba(210,170,40,0.55)'; g.lineWidth = 0.06 * px; g.setLineDash([0.5 * px, 0.25 * px]); g.strokeRect(X(-3.9), Z(-6.2), 1.9 * px, 1.4 * px); g.setLineDash([]); // painted keep-clear box in front of the bench corner
  });
  return t;
}

// --------------------------------------------------------------------------------------------- build
export function buildGarage() {
  const g = new THREE.Group(); g.name = 'garage';
  const R = ROOM, W = R.x1 - R.x0, D = R.z1 - R.z0, cx = (R.x0 + R.x1) / 2, cz = (R.z0 + R.z1) / 2;
  // ---- floor: blurred mirror under a part-transparent sealed concrete, then the stain decal
  const refl = new Reflector(new THREE.PlaneGeometry(W, D), { textureWidth: 960, textureHeight: 540, color: 0xffffff, shader: ReflShader, clipBias: 0.003, multisample: 0 });
  refl.rotation.x = -Math.PI / 2; refl.position.set(cx, -0.001, cz); g.add(refl);
  { const ob = refl.onBeforeRender; refl.onBeforeRender = function (...a) { if ((globalThis.__cfSample | 0) > 0) return; ob.apply(this, a); }; } // v10 perf: mirror once per frame, not per temporal sub-frame
  { const v = tex.grunge(512, 3, 21).clone(); v.wrapS = v.wrapT = THREE.RepeatWrapping; v.needsUpdate = true; refl.material.uniforms.tVar.value = v; }
  const conc = tex.concreteFloor();
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x4a4a4a, map: conc.map.clone(), roughnessMap: conc.rough.clone(), normalMap: conc.normal.clone(), roughness: 0.75, metalness: 0, transparent: true, opacity: 0.86, normalScale: new THREE.Vector2(0.04, 0.04), envMapIntensity: 0.4 });
  [floorMat.map, floorMat.roughnessMap, floorMat.normalMap].forEach((t) => { t.repeat.set(5, 5); t.needsUpdate = true; });
  if (hasPhoto('concrete')) { const p = photo('concrete', W / 3, D / 3); floorMat.map = p.map; floorMat.roughnessMap = p.rough; floorMat.normalMap = p.normal; floorMat.color.set(0x8c8c8a); floorMat.roughness = 1.0; floorMat.normalScale.set(0.35, 0.35); }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat); floor.rotation.x = -Math.PI / 2; floor.position.set(cx, 0, cz); floor.receiveShadow = true; g.add(floor);
  { const st = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: floorStainTex(), transparent: true, depthWrite: false, roughness: 0.55, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2 }));
    st.rotation.x = -Math.PI / 2; st.position.set(cx, 0.0008, cz); st.receiveShadow = true; st.renderOrder = 1; st.material.userData.noWear = true; g.add(st); g.userData.stains = st; }
  { const jm = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.9 }); // saw-cut joints every 3 m
    for (let x = -3; x <= 5; x += 3) g.add(mesh(box(0.006, 0.0006, D), jm, { pos: [x + 0.4, 0.0004, cz], cast: false }));
    for (let z = -6; z <= 8; z += 3) g.add(mesh(box(W, 0.0006, 0.006), jm, { pos: [cx, 0.0004, z + 0.3], cast: false }));
    const grate = new THREE.MeshStandardMaterial({ color: 0x141516, metalness: 0.8, roughness: 0.55 }); g.add(mesh(box(0.25, 0.004, 3.0), grate, { pos: [-2.4, 0.002, -2.6], cast: false }));
    for (let i = 0; i < 30; i++) g.add(mesh(box(0.22, 0.003, 0.012), mat.matte(0x020202, 0.9), { pos: [-2.4, 0.0035, -2.6 - 1.45 + i * 0.1], cast: false })); }

  // ---- walls: green oil-paint dado to 1.25 m, whitewashed block above, a dark skirting line
  const wallMat = (w, h) => { const m = new THREE.MeshStandardMaterial({ color: 0xd8d6d0, map: blockWallTex(w, h), roughness: 0.95, metalness: 0 });
    if (hasPhoto('wall')) { const p = photo('wall', w / 2.2, h / 2.2); m.normalMap = p.normal; m.normalScale = new THREE.Vector2(0.6, 0.6); m.roughnessMap = p.rough; } return m; };
  const dadoMat = (w) => { const m = new THREE.MeshStandardMaterial({ color: 0x5d7060, roughness: 0.6, metalness: 0 });
    if (hasPhoto('paint')) { const p = photo('paint', w / 2.4, 0.52); m.normalMap = p.normal; m.roughnessMap = p.rough; m.normalScale = new THREE.Vector2(0.7, 0.7); m.roughness = 0.85; } m.map = tex.grunge(512, 3, 9); m.color.set(0x4c5f52); return m; }; // old oil paint: relief and chips from the scan, flat colour (the scan's own colour read as camouflage)
  const hole = (w, h0, h1, op) => canvasTex(512, 256, (c, cw, ch) => { c.fillStyle = '#fff'; c.fillRect(0, 0, cw, ch); if (!op) return; c.fillStyle = '#000';
    const x0 = (op.c - op.w / 2 + w / 2) / w * cw, x1 = (op.c + op.w / 2 + w / 2) / w * cw, ya = ch - (Math.min(op.h, h1) - h0) / (h1 - h0) * ch; if (op.h > h0) c.fillRect(x0, ya, x1 - x0, ch - ya); }, { srgb: false });
  const wall = (w, pos, rotY, op = null) => { const grp = new THREE.Group(); grp.position.set(...pos); grp.rotation.y = rotY; g.add(grp);
    const up = wallMat(w, R.h - 1.25), dd = dadoMat(w); if (op) { up.alphaMap = hole(w, 1.25, R.h, op); dd.alphaMap = hole(w, 0, 1.25, op); up.alphaTest = dd.alphaTest = 0.5; }
    grp.add(mesh(new THREE.PlaneGeometry(w, R.h - 1.25), up, { pos: [0, 1.25 + (R.h - 1.25) / 2, 0], cast: false }));
    grp.add(mesh(new THREE.PlaneGeometry(w, 1.25), dd, { pos: [0, 0.625, 0.001], cast: false }));
    const strip = (ww, cx, y, hh, d, m) => grp.add(mesh(box(ww, hh, d), m, { pos: [cx, y, d / 2], cast: false }));
    const spans = op ? [[-w / 2, op.c - op.w / 2 - 0.06], [op.c + op.w / 2 + 0.06, w / 2]] : [[-w / 2, w / 2]];
    for (const [a, b] of spans) { strip(b - a, (a + b) / 2, 1.25, 0.02, 0.012, mat.matte(0x2a312c, 0.7)); strip(b - a, (a + b) / 2, 0.05, 0.1, 0.015, mat.matte(0x151614, 0.85)); } // paint edge, skirting grime
    return grp; };
  wall(W, [cx, 0, R.z0], 0); wall(W, [cx, 0, R.z1], Math.PI); wall(D, [R.x0, 0, cz], Math.PI / 2); const rw = wall(D, [R.x1, 0, cz], -Math.PI / 2, { c: PDOOR.z - cz, w: PDOOR.w, h: PDOOR.h });

  // ---- ceiling: steel deck on I-beams, conduit
  { const deck = new THREE.MeshStandardMaterial({ color: 0x2c2e30, roughness: 0.55, metalness: 0.6, normalMap: (() => { const t = tex.brushed().normal.clone(); t.repeat.set(1, 30); return t; })(), normalScale: new THREE.Vector2(1.4, 1.4) });
    g.add(mesh(new THREE.PlaneGeometry(W, D), deck, { pos: [cx, R.h, cz], rot: [Math.PI / 2, 0, 0], cast: false }));
    for (let x = R.x0 + 0.5; x < R.x1; x += 0.3) g.add(mesh(box(0.1, 0.05, D), deck, { pos: [x, R.h - 0.025, cz], cast: false })); // trapezoid ribs
    const steel = mat.paint(0x3a3f45, { rough: 0.6, metal: 0.4, flake: false, coat: 0.1 });
    for (const z of [-5.0, -1.6, 2.4, 6.2]) { const b = new THREE.Group(); b.position.set(cx, R.h - 0.18, z); g.add(b);
      b.add(mesh(box(W, 0.012, 0.16), steel, { pos: [0, 0.17, 0] })); b.add(mesh(box(W, 0.012, 0.16), steel, { pos: [0, -0.17, 0] })); b.add(mesh(box(W, 0.33, 0.008), steel)); }
    const conduit = mat.paint(0x8e9092, { rough: 0.45, metal: 0.7, flake: false, coat: 0.1 });
    g.add(mesh(tube(curve([[R.x0 + 0.1, 1.45, R.z0 + 0.06], [R.x0 + 0.1, R.h - 0.1, R.z0 + 0.06], [R.x1 - 0.4, R.h - 0.1, R.z0 + 0.06]]), 0.011, { tubular: 64, radial: 10 }), conduit));
    for (const z of [-3.6, 0.4, 4.4]) g.add(mesh(cyl(0.011, 0.011, W, 10).rotateZ(Math.PI / 2), conduit, { pos: [cx, R.h - 0.05, z + 0.3] })); } // feeds along each batten row

  // ---- battens: white steel body, two T8 tubes, end caps, chains (each strikes on its own)
  const strips = [], stripMat = [], stripLights = [];
  const body = new THREE.MeshStandardMaterial({ color: 0xd6d6d0, roughness: 0.5, metalness: 0.2 }); const capMat = mat.matte(0xe8e6de, 0.5);
  const chain = new THREE.MeshStandardMaterial({ color: 0x6a6c6e, metalness: 0.9, roughness: 0.45 });
  BATTENS.forEach((b, i) => {
    const grp = new THREE.Group(); grp.position.set(b.x, b.y, b.z); g.add(grp);
    grp.add(mesh(rbox(0.13, 0.05, 1.56, 0.012), body, { pos: [0, 0.035, 0] }));
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(0, 0, 0), toneMapped: true });
    for (const x of [-0.032, 0.032]) { const tb = new THREE.Mesh(cyl(0.013, 0.013, 1.5, 16).rotateX(Math.PI / 2), m); tb.position.set(x, 0, 0); grp.add(tb); strips.push(tb); }
    for (const z of [-0.765, 0.765]) for (const x of [-0.032, 0.032]) grp.add(mesh(box(0.024, 0.03, 0.018), capMat, { pos: [x, 0.004, z] }));
    { const cl = R.h - 0.05 - (b.y + 0.06); for (const z of [-0.55, 0.55]) grp.add(mesh(cyl(0.003, 0.003, cl, 6), chain, { pos: [0, 0.06 + cl / 2, z], cast: false })); }
    stripMat.push(m);
    const L = new THREE.RectAreaLight(0xfff1e2, 0, 1.45, 0.14); L.position.set(b.x, b.y - 0.02, b.z); L.lookAt(b.x, 0, b.z); g.add(L); stripLights.push(L);
  });
  // shadow casters: two wide spots under the centre row (the car's own shadow on the floor and in its arches)
  const area = { spots: [] };
  // shadow casters at the four corner battens: overlapping soft shadows radiate from the car the way they do under real
  // fittings (one spot straight above the roof threw a hard, 2.6x magnified roof shadow across the floor)
  for (const i of [0, 8]) { const b = BATTENS[i]; /* v10b: two diagonal shadow spots, not four (texture-unit budget, FAILURE_MODES #71) */ const sp = new THREE.SpotLight(0xfff1e2, 0, 0, 0.95, 1.0, 1.5); sp.position.set(b.x, 3.15, b.z); sp.target.position.set(0, 0, 0.3);
    sp.castShadow = true; sp.shadow.mapSize.set(1536, 1536); sp.shadow.radius = 10; sp.shadow.blurSamples = 16; sp.shadow.bias = -0.0015; sp.shadow.normalBias = 0.04; sp.shadow.camera.near = 1; sp.shadow.camera.far = 10;
    sp.userData.batten = i; g.add(sp, sp.target); area.spots.push(sp); }
  const key = area.spots[0]; // (compat)

  // ---- daylight: roller door with a bright line under it, high wired-glass windows
  const dayLights = []; const dayMats = [];
  { const d = DAY.door, dw = d.x1 - d.x0, dh = 2.9, dcx = (d.x0 + d.x1) / 2; const galv = new THREE.MeshStandardMaterial({ color: 0x8b8f92, metalness: 0.7, roughness: 0.5 });
    if (hasPhoto('plate')) { galv.roughnessMap = photo('plate', 2, 2).rough; }
    for (let i = 0; i < 37; i++) { const y = 0.02 + i * 0.078; g.add(mesh(rbox(dw, 0.074, 0.02, 0.008, 2), galv, { pos: [dcx, y + 0.037, d.z + 0.03], cast: false })); }
    g.add(mesh(box(dw, 0.04, 0.04), mat.rubber(0x0a0a0a), { pos: [dcx, 0.035, d.z + 0.04] })); // bottom rail + seal, 15 mm off the floor
    for (const x of [d.x0 - 0.04, d.x1 + 0.04]) g.add(mesh(box(0.07, dh + 0.1, 0.09), mat.paint(0x50555a, { rough: 0.55, metal: 0.5, flake: false, coat: 0.1 }), { pos: [x, (dh + 0.1) / 2, d.z + 0.045] }));
    g.add(mesh(rbox(dw + 0.3, 0.5, 0.5, 0.03), mat.paint(0x50555a, { rough: 0.55, metal: 0.5, flake: false, coat: 0.1 }), { pos: [dcx, dh + 0.3, d.z + 0.25] })); // roll box
    g.add(mesh(box(0.08, 0.06, 0.03), mat.matte(0x0c0c0c), { pos: [dcx + 0.8, 0.9, d.z + 0.055] })); // handle
    const lineMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0, 0, 0) }); dayMats.push(lineMat);
    g.add(mesh(new THREE.PlaneGeometry(dw, 0.016), lineMat, { pos: [dcx, 0.008, d.z + 0.002], cast: false })); // daylight under the door
    for (const x of [d.x0 + 0.002, d.x1 - 0.002]) { const s = new THREE.Mesh(new THREE.PlaneGeometry(0.004, dh), lineMat); s.position.set(x, dh / 2, d.z + 0.002); g.add(s); } // and at the guides
    const spill = new THREE.RectAreaLight(0xcad8ff, 0, dw, 0.03); spill.position.set(dcx, 0.03, d.z + 0.06); spill.lookAt(dcx, 0.0, d.z + 3); g.add(spill); dayLights.push(spill); }
  const gobo = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#000'; c.fillRect(0, 0, w, h); const x0 = 48, y0 = 76, W = 160, H = 104; c.fillStyle = '#fff'; c.fillRect(x0, y0, W, H); // window as seen by the low sun
    c.fillStyle = '#000'; c.fillRect(x0 + W / 2 - 4, y0, 8, H); c.fillRect(x0, y0 + H / 2 - 4, W, 8); c.globalAlpha = 0.35; for (let k = x0; k < x0 + W; k += 7) c.fillRect(k, y0, 1, H); for (let k = y0; k < y0 + H; k += 7) c.fillRect(x0, k, W, 1); c.globalAlpha = 1;
    const gr = c.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, 128); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.5)'); c.fillStyle = gr; c.fillRect(0, 0, w, h); });
  for (const [wi, w] of DAY.windows.entries()) { const frame = mat.paint(0x2e3236, { rough: 0.6, metal: 0.3, flake: false, coat: 0.1 });
    const wm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0, 0, 0), map: canvasTex(256, 128, (c, ww, hh) => { c.fillStyle = '#fff'; c.fillRect(0, 0, ww, hh); c.strokeStyle = 'rgba(40,40,40,0.5)'; c.lineWidth = 1; for (let k = 0; k < ww; k += 8) { c.beginPath(); c.moveTo(k, 0); c.lineTo(k, hh); c.stroke(); } for (let k = 0; k < hh; k += 8) { c.beginPath(); c.moveTo(0, k); c.lineTo(ww, k); c.stroke(); } }) }); dayMats.push(wm); // wired glass
    const h = w.y1 - w.y0, yc = (w.y0 + w.y1) / 2; g.add(mesh(new THREE.PlaneGeometry(w.w, h), wm, { pos: [w.x + 0.03, yc, w.z], rot: [0, Math.PI / 2, 0], cast: false }));
    for (const dz of [-w.w / 2, 0, w.w / 2]) g.add(mesh(box(0.06, h + 0.06, 0.04), frame, { pos: [w.x + 0.04, yc, w.z + dz] }));
    for (const y of [w.y0, yc, w.y1]) g.add(mesh(box(0.06, 0.04, w.w + 0.04), frame, { pos: [w.x + 0.04, y, w.z] }));
    g.add(mesh(box(0.14, 0.03, w.w + 0.1), mat.matte(0x5a5a56, 0.8), { pos: [w.x + 0.07, w.y0 - 0.03, w.z] })); // sill
    const sp = new THREE.SpotLight(0xc8d6ff, 0, 0, 0.3, 0.35, 1.2); sp.position.set(w.x - 3.6, w.y1 + 1.4, w.z - 0.4); sp.target.position.set(w.x + 2.0, 0, w.z + 0.4); // v10 (Fable A4): lower dawn, mullion gobo, real shadows
    // v10b: only the middle window keeps the mullion gobo + shadow (a gobo costs two texture units in every lit shader); the others are soft fill
    if (wi === 1) { sp.map = gobo; sp.castShadow = true; } else sp.userData.k = 0.45; sp.shadow.mapSize.set(1024, 1024); sp.shadow.radius = 3; sp.shadow.bias = -0.0015; sp.shadow.normalBias = 0.03; sp.shadow.camera.near = 2; sp.shadow.camera.far = 14; g.add(sp, sp.target); dayLights.push(sp); }

  // ---- personnel door (v10): steel leaf hinged on the back jamb, opening into the room; dawn outside; light switch on the jamb side
  const pdoor = new THREE.Group(); { const P = PDOOR, x = P.x; const steelD = mat.paint(0x5d6266, { rough: 0.55, metal: 0.35, flake: false, coat: 0.15 }); steelD.userData.grimeK = 0.5;
    const frame = mat.paint(0x2b2f33, { rough: 0.6, metal: 0.4, flake: false, coat: 0.1 });
    for (const dz of [-P.w / 2 - 0.03, P.w / 2 + 0.03]) g.add(mesh(box(0.14, P.h + 0.03, 0.06), frame, { pos: [x - 0.01, (P.h + 0.03) / 2, P.z + dz] })); // jambs
    g.add(mesh(box(0.14, 0.06, P.w + 0.12), frame, { pos: [x - 0.01, P.h + 0.03, P.z] })); // head
    g.add(mesh(box(0.25, 0.012, P.w), mat.brushed(0x8e9296, 6, 1), { pos: [x + 0.02, 0.006, P.z], cast: false })); // threshold plate
    pdoor.position.set(x - 0.035, 0, P.hingeZ); g.add(pdoor); const leaf = new THREE.Group(); pdoor.add(leaf);
    leaf.add(mesh(rbox(0.045, P.h - 0.02, P.w - 0.02, 0.006), steelD, { pos: [0, P.h / 2, P.w / 2] }));
    leaf.add(mesh(box(0.004, 0.25, P.w - 0.06), mat.brushed(0x9a9ea2, 6, 1), { pos: [-0.025, 0.14, P.w / 2] })); // kick plate
    const lever = new THREE.Group(); lever.position.set(-0.03, 1.02, P.w - 0.09); leaf.add(lever); lever.add(mesh(cyl(0.025, 0.025, 0.02, 20).rotateZ(Math.PI / 2), mat.chrome(0.25)));
    lever.add(mesh(rbox(0.018, 0.022, 0.13, 0.008), mat.chrome(0.25), { pos: [-0.025, 0, -0.06] })); lever.add(mesh(rbox(0.012, 0.13, 0.04, 0.004), mat.matte(0x222222, 0.6), { pos: [-0.02, -0.05, 0.0] }));
    leaf.add(mesh(box(0.02, 0.05, 0.3), mat.matte(0x1a1a1a, 0.6), { pos: [-0.03, P.h - 0.12, P.w * 0.6] })); // closer arm shoe
    // outside: dawn sky and a wet yard, seen through the doorway; a cool rect light in the opening and a low sun spot that throws shadows in
    const sky = new THREE.MeshBasicMaterial({ map: canvasTex(64, 256, (c, w, h) => { const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#3b4a66'); gr.addColorStop(0.55, '#9fb3cf'); gr.addColorStop(0.62, '#c8cfd6'); gr.addColorStop(0.64, '#2a2d30'); gr.addColorStop(1, '#55595c'); c.fillStyle = gr; c.fillRect(0, 0, w, h); }), color: new THREE.Color(0, 0, 0) });
    g.add(mesh(new THREE.PlaneGeometry(6, 5), sky, { pos: [x + 2.2, 1.6, P.z], rot: [0, -Math.PI / 2, 0], cast: false }));
    g.add(mesh(new THREE.PlaneGeometry(2.2, 3), new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.35 }), { pos: [x + 1.1, -0.01, P.z], rot: [-Math.PI / 2, 0, 0], cast: false }));
    const dl = new THREE.RectAreaLight(0xcfdcff, 0, P.w * 0.95, P.h * 0.95); dl.position.set(x - 0.02, P.h / 2, P.z); dl.lookAt(x - 3, P.h / 2, P.z); g.add(dl);
    const sun = new THREE.SpotLight(0xd8e2ff, 0, 0, 0.34, 0.6, 1.0); sun.position.set(x + 6, 2.9, P.z + 0.5); sun.target.position.set(x - 4, 0, P.z - 0.4); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 4; sun.shadow.bias = -0.001; sun.shadow.normalBias = 0.03; sun.shadow.camera.near = 3; sun.shadow.camera.far = 16; g.add(sun, sun.target);
    // switch box on the jamb side with its conduit drop
    const swg = new THREE.Group(); swg.position.set(x - 0.03, 1.25, P.z - P.w / 2 - 0.32); g.add(swg);
    swg.add(mesh(rbox(0.05, 0.11, 0.075, 0.008), mat.matte(0xd9d5ca, 0.45))); const rocker = mesh(rbox(0.012, 0.035, 0.022, 0.004), mat.matte(0xece8dc, 0.4), { pos: [-0.03, 0, 0] }); swg.add(rocker);
    g.add(mesh(cyl(0.011, 0.011, R.h - 1.31, 10), mat.paint(0x8e9092, { rough: 0.45, metal: 0.7, flake: false, coat: 0.1 }), { pos: [x - 0.025, 1.31 + (R.h - 1.31) / 2, P.z - P.w / 2 - 0.32] }));
    pdoor.userData = { sky, dl, sun, rocker, leaf }; }
  // ---- the shop: bench, vice, pegboard with tools, tool chest, shelving, compressor, tyres, panel, switches, jack
  const steel = mat.paint(0x2f3337, { rough: 0.55, metal: 0.5, flake: false, coat: 0.15 }); const black = mat.matte(0x0b0b0c, 0.7);
  const wood = new THREE.MeshStandardMaterial({ color: 0x6a5238, roughness: 0.78 });
  { const bench = new THREE.Group(); bench.position.set(1.4, 0, R.z0 + 0.4); g.add(bench);
    bench.add(mesh(box(2.6, 0.05, 0.7), wood, { pos: [0, 0.9, 0] })); bench.add(mesh(box(2.6, 0.012, 0.7), mat.matte(0x3e3a34, 0.8), { pos: [0, 0.4, 0] }));
    for (const x of [-1.25, 1.25]) for (const z of [-0.3, 0.3]) bench.add(mesh(box(0.05, 0.88, 0.05), steel, { pos: [x, 0.44, z] }));
    // vice
    const vm = mat.paint(0x2f4a63, { rough: 0.5, metal: 0.4, flake: false, coat: 0.3 }); const vice = new THREE.Group(); vice.position.set(1.05, 0.93, 0.28); bench.add(vice);
    vice.add(mesh(rbox(0.12, 0.08, 0.22, 0.01), vm, { pos: [0, 0.04, 0] })); vice.add(mesh(rbox(0.13, 0.09, 0.04, 0.008), vm, { pos: [0, 0.1, 0.13] })); vice.add(mesh(rbox(0.13, 0.09, 0.04, 0.008), vm, { pos: [0, 0.1, 0.04] }));
    vice.add(mesh(cyl(0.008, 0.008, 0.32, 12).rotateX(Math.PI / 2), mat.chrome(0.2), { pos: [0, 0.09, 0.22] })); vice.add(mesh(cyl(0.005, 0.005, 0.22, 8).rotateZ(Math.PI / 2), mat.chrome(0.2), { pos: [0, 0.09, 0.37] }));
    // pegboard with tools
    const pegTex = canvasTex(1024, 512, (c, w, h) => { c.fillStyle = '#6f6a5e'; c.fillRect(0, 0, w, h); c.fillStyle = 'rgba(20,18,14,0.85)'; for (let x = 8; x < w; x += 16) for (let y = 8; y < h; y += 16) { c.beginPath(); c.arc(x, y, 3, 0, TAU); c.fill(); } });
    bench.add(mesh(box(2.4, 1.1, 0.012), new THREE.MeshStandardMaterial({ map: pegTex, roughness: 0.85 }), { pos: [0, 1.6, -0.33] }));
    const toolSteel = mat.chrome(0.35); const rr = rng(5);
    for (let i = 0; i < 9; i++) { const sz = 0.12 + i * 0.022; const sp = new THREE.Group(); sp.position.set(-1.05 + i * 0.07, 1.55, -0.31); bench.add(sp); // ring spanners, small to large
      sp.add(mesh(box(0.012, sz, 0.004), toolSteel)); sp.add(mesh(torus(0.012 + i * 0.001, 0.0035, 8, 20), toolSteel, { pos: [0, sz / 2, 0] })); }
    { const hm = new THREE.Group(); hm.position.set(-0.25, 1.62, -0.3); bench.add(hm); hm.add(mesh(box(0.025, 0.3, 0.02), new THREE.MeshStandardMaterial({ color: 0x8a5a2a, roughness: 0.6 }))); hm.add(mesh(box(0.11, 0.035, 0.03), mat.matte(0x1d1e20, 0.4, 0.8), { pos: [0, 0.16, 0] })); }
    for (let i = 0; i < 6; i++) { const sd = new THREE.Group(); sd.position.set(0.05 + i * 0.06, 1.62, -0.3); bench.add(sd); const col = [0xb01e1e, 0x1e3fb0, 0xd8a21e, 0xb01e1e, 0x1e3fb0, 0x222222][i];
      sd.add(mesh(cyl(0.012, 0.014, 0.11, 10), new THREE.MeshStandardMaterial({ color: col, roughness: 0.4 }), { pos: [0, 0.06, 0] })); sd.add(mesh(cyl(0.003, 0.003, 0.12 + rr() * 0.06, 6), toolSteel, { pos: [0, -0.06, 0] })); }
    { const pl = new THREE.Group(); pl.position.set(0.55, 1.6, -0.3); bench.add(pl); for (const a of [-0.2, 0.2]) pl.add(mesh(box(0.014, 0.2, 0.01), new THREE.MeshStandardMaterial({ color: 0xc01a1a, roughness: 0.5 }), { pos: [a * 0.06, 0, 0], rot: [0, 0, a] })); }
    // inspection lamp hanging from a hook, cable down to the bench
    bench.add(mesh(cyl(0.025, 0.03, 0.18, 16), new THREE.MeshStandardMaterial({ color: 0xd0a020, roughness: 0.5 }), { pos: [0.9, 1.45, -0.25] }));
    bench.add(mesh(tube(curve([[0.9, 1.36, -0.25], [0.95, 1.1, -0.15], [1.1, 0.96, 0.0]]), 0.004, { tubular: 24, radial: 6 }), black));
    // junk on the bench: oil can, rag, box of parts
    bench.add(mesh(cyl(0.05, 0.05, 0.16, 20), mat.paint(0xb5501e, { rough: 0.5, metal: 0.4, flake: false, coat: 0.3 }), { pos: [-0.8, 1.005, 0.1] }));
    bench.add(mesh(rbox(0.25, 0.06, 0.16, 0.01), mat.matte(0x7a6a52, 0.9), { pos: [-0.4, 0.955, 0.12] }));
    bench.add(mesh(rbox(0.3, 0.12, 0.22, 0.01), new THREE.MeshStandardMaterial({ color: 0x9a7a52, roughness: 0.95 }), { pos: [0.2, 0.985, 0.05] })); }
  { const chest = new THREE.Group(); chest.position.set(3.6, 0, R.z0 + 0.36); g.add(chest); const red = mat.paint(0x7a1612, { rough: 0.4, metal: 0.5, flake: false, coat: 0.5 }); red.userData.grimeK = 0.6;
    chest.add(mesh(rbox(1.0, 0.95, 0.5, 0.015), red, { pos: [0, 0.6, 0] })); chest.add(mesh(rbox(1.0, 0.4, 0.46, 0.015), red, { pos: [0, 1.29, -0.02] }));
    const alu = mat.brushed(0xb8bcc0, 4, 1);
    for (let i = 0; i < 6; i++) { const y = 0.2 + i * 0.14; chest.add(mesh(box(0.98, 0.004, 0.006), black, { pos: [0, y - 0.065, 0.252] })); chest.add(mesh(rbox(0.5, 0.018, 0.02, 0.006), alu, { pos: [0, y, 0.262] })); }
    for (const x of [-0.42, 0.42]) for (const z of [-0.18, 0.18]) chest.add(mesh(cyl(0.045, 0.045, 0.035, 16).rotateZ(Math.PI / 2), black, { pos: [x, 0.05, z] }));
    chest.add(mesh(rbox(0.4, 0.06, 0.2, 0.01), mat.matte(0x1a1a1a, 0.6), { pos: [-0.2, 1.52, 0] })); }
  { const sh = new THREE.Group(); sh.position.set(R.x0 + 0.3, 0, -1.6); g.add(sh); const up = mat.paint(0x1f3f6a, { rough: 0.5, metal: 0.4, flake: false, coat: 0.2 }); const shelf = mat.paint(0x8a8e90, { rough: 0.5, metal: 0.5, flake: false, coat: 0.1 });
    for (const z of [-0.9, 0.9]) for (const x of [-0.2, 0.2]) sh.add(mesh(box(0.04, 2.1, 0.04), up, { pos: [x, 1.05, z] }));
    const rr = rng(11); const can = (col) => mat.paint(col, { rough: 0.45, metal: 0.5, flake: false, coat: 0.3 });
    for (const y of [0.15, 0.65, 1.15, 1.65, 2.05]) { sh.add(mesh(box(0.44, 0.02, 1.85), shelf, { pos: [0, y, 0] }));
      if (y > 2) continue; let z = -0.8; while (z < 0.75) { const k = rr(); if (k < 0.45) { const h = 0.18 + rr() * 0.12; sh.add(mesh(cyl(0.06, 0.06, h, 16), can([0x1d5c2a, 0xb08020, 0x2a2a2a, 0x8a1a10, 0x245a9a][Math.floor(rr() * 5)]), { pos: [-0.05 + rr() * 0.1, y + 0.01 + h / 2, z + 0.07] })); z += 0.15; }
        else { const bw = 0.2 + rr() * 0.2, bh = 0.12 + rr() * 0.2; sh.add(mesh(rbox(0.32, bh, bw, 0.006), new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(0.08, 0.35, 0.32 + rr() * 0.1), roughness: 0.95 }), { pos: [0, y + 0.01 + bh / 2, z + bw / 2] })); z += bw + 0.03; } } }
    const jerry = mat.paint(0x2a5a2a, { rough: 0.5, metal: 0.3, flake: false, coat: 0.2 }); sh.add(mesh(rbox(0.16, 0.45, 0.34, 0.02), jerry, { pos: [0.05, 0.4, -0.5] })); }
  { const comp = new THREE.Group(); comp.position.set(R.x0 + 0.5, 0, 2.6); g.add(comp); const red = mat.paint(0x9a1e14, { rough: 0.45, metal: 0.4, flake: false, coat: 0.4 });
    comp.add(mesh(cyl(0.2, 0.2, 0.75, 32).rotateX(Math.PI / 2), red, { pos: [0, 0.32, 0] })); for (const z of [-0.37, 0.37]) comp.add(mesh(new THREE.SphereGeometry(0.2, 24, 12, 0, TAU, 0, Math.PI / 2).rotateX(z > 0 ? Math.PI / 2 : -Math.PI / 2), red, { pos: [0, 0.32, z] }));
    comp.add(mesh(rbox(0.22, 0.2, 0.3, 0.02), mat.matte(0x1a1a1a, 0.6), { pos: [0, 0.62, -0.1] })); comp.add(mesh(cyl(0.07, 0.07, 0.04, 20).rotateZ(Math.PI / 2), mat.chrome(0.3), { pos: [0.12, 0.62, 0.15] }));
    for (const z of [-0.3, 0.3]) comp.add(mesh(cyl(0.06, 0.06, 0.04, 16).rotateZ(Math.PI / 2), black, { pos: [0.18, 0.06, z] }));
    comp.add(mesh(tube(curve([[0, 0.5, 0.35], [0.4, 0.2, 0.6], [0.9, 0.01, 0.4], [1.3, 0.01, -0.2], [0.8, 0.01, -0.7]]), 0.008, { tubular: 80, radial: 8 }), mat.hose(0xc0281e))); }
  for (let i = 0; i < 4; i++) { const ty = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.115, 16, 48), mat.rubber(0x0d0d0d, 0.85)); ty.rotation.x = Math.PI / 2; ty.position.set(R.x0 + 0.55, 0.12 + i * 0.235, R.z0 + 0.6); g.add(ty); }
  { const panel = mat.paint(0x9a9c98, { rough: 0.5, metal: 0.3, flake: false, coat: 0.2 });
    g.add(mesh(rbox(0.45, 0.6, 0.14, 0.01), panel, { pos: [R.x0 + 0.08, 1.75, -4.6], rot: [0, Math.PI / 2, 0] })); g.add(mesh(box(0.012, 0.035, 0.02), mat.matte(0x111111), { pos: [R.x0 + 0.155, 1.75, -4.42] }));
    const sw = (x, y, z, ry) => { g.add(mesh(rbox(0.08, 0.08, 0.035, 0.006), mat.matte(0xe0ddd2, 0.5), { pos: [x, y, z], rot: [0, ry, 0] })); }; sw(R.x0 + 0.02, 1.25, -5.4, Math.PI / 2); sw(R.x0 + 0.02, 1.25, -5.3, Math.PI / 2); sw(R.x0 + 0.02, 0.35, -2.4, Math.PI / 2);
    // v10 (AD #9, Fable D10): a real 6 kg powder extinguisher (540 mm, D 160 mm) on its wall bracket, with the F001 sign above
    const ext = new THREE.Group(); ext.position.set(-0.6, 0.62, R.z0 + 0.105); g.add(ext);
    const red = mat.paint(0xb3140d, { rough: 0.32, metal: 0, flake: false, coat: 0.7 }); red.userData.grimeK = 0.25; const blk = mat.matte(0x101010, 0.55); const brass = mat.brushed(0xb08a4a, 2, 1); brass.roughness = 0.35;
    const label = canvasTex(512, 256, (c, w, h) => { c.fillStyle = '#efece4'; c.fillRect(0, 0, w, h); c.fillStyle = '#b3140d'; c.fillRect(0, 0, w, 34); c.fillRect(0, h - 22, w, 22);
      c.fillStyle = '#fff'; c.font = 'bold 26px "DejaVu Sans"'; c.fillText('FEUERLÖSCHER', 150, 26); c.fillStyle = '#1a1a1a'; c.font = 'bold 52px "DejaVu Sans"'; c.fillText('6 kg', 190, 95); c.font = 'bold 30px "DejaVu Sans"'; c.fillText('ABC-PULVER', 168, 132);
      c.fillStyle = '#444'; for (let k = 0; k < 7; k++) c.fillRect(150, 150 + k * 11, 210 - (k % 3) * 30, 5); // small print
      ['#c33', '#c33', '#c33'].forEach((col, k) => { c.fillStyle = '#f5f2ea'; c.strokeStyle = '#222'; c.lineWidth = 3; c.strokeRect(150 + k * 72, h - 80, 60, 50); c.fillStyle = '#222'; c.font = 'bold 34px "DejaVu Sans"'; c.fillText('ABC'[k], 168 + k * 72, h - 42); }); });
    const lm = new THREE.MeshStandardMaterial({ map: label, roughness: 0.5 }); lm.userData.noWear = true;
    ext.add(mesh(cyl(0.08, 0.08, 0.4, 40), red, { pos: [0, 0.2, 0] })); // shell
    ext.add(mesh(new THREE.SphereGeometry(0.08, 40, 12, 0, TAU, 0, Math.PI / 2).scale(1, 0.45, 1), red, { pos: [0, 0.4, 0] })); // domed shoulder
    ext.add(mesh(new THREE.CylinderGeometry(0.0805, 0.0805, 0.2, 40, 1, true, Math.PI * 0.75, Math.PI * 0.5), lm, { pos: [0, 0.2, 0], cast: false })); // label facing the room
    ext.add(mesh(cyl(0.082, 0.078, 0.035, 40), blk, { pos: [0, 0.012, 0] })); // plastic foot ring
    ext.add(mesh(cyl(0.022, 0.026, 0.04, 20), brass, { pos: [0, 0.455, 0] })); // neck
    const vb = new THREE.Group(); vb.position.set(0, 0.49, 0); ext.add(vb);
    vb.add(mesh(rbox(0.045, 0.04, 0.05, 0.008), mat.paint(0x1c1c1c, { rough: 0.4, metal: 0.3, flake: false, coat: 0.2 }))); // valve body
    vb.add(mesh(rbox(0.024, 0.012, 0.16, 0.004), blk, { pos: [0, -0.012, 0.055], rot: [0.12, 0, 0] })); // carry handle
    vb.add(mesh(rbox(0.024, 0.012, 0.15, 0.004), mat.brushed(0x9a9da1, 3, 1), { pos: [0, 0.03, 0.05], rot: [-0.18, 0, 0] })); // squeeze lever
    vb.add(mesh(torus(0.012, 0.0018, 8, 24), mat.chrome(0.2), { pos: [0.028, 0.012, -0.004], rot: [0, Math.PI / 2, 0] })); vb.add(mesh(cyl(0.002, 0.002, 0.04, 8).rotateZ(Math.PI / 2), mat.chrome(0.2), { pos: [0.0, 0.012, -0.004] })); // safety pin + ring
    vb.add(mesh(rbox(0.004, 0.018, 0.012, 0.002), mat.matte(0xe4c11a, 0.5), { pos: [0.044, 0.0, -0.004] })); // tamper tag
    { const gface = canvasTex(64, 64, (c, w, h) => { c.fillStyle = '#f2f2ee'; c.beginPath(); c.arc(32, 32, 30, 0, TAU); c.fill(); c.lineWidth = 7; c.strokeStyle = '#c22'; c.beginPath(); c.arc(32, 32, 22, Math.PI * 0.8, Math.PI * 1.25); c.stroke();
        c.strokeStyle = '#2a2'; c.beginPath(); c.arc(32, 32, 22, Math.PI * 1.25, Math.PI * 1.75); c.stroke(); c.strokeStyle = '#c22'; c.beginPath(); c.arc(32, 32, 22, Math.PI * 1.75, Math.PI * 2.2); c.stroke(); c.lineWidth = 2; c.strokeStyle = '#111'; c.beginPath(); c.moveTo(32, 32); c.lineTo(32, 12); c.stroke(); });
      vb.add(mesh(cyl(0.0145, 0.0145, 0.012, 24).rotateX(Math.PI / 2), mat.chrome(0.25), { pos: [0, 0.008, 0.032] })); vb.add(mesh(new THREE.CircleGeometry(0.0125, 24), new THREE.MeshStandardMaterial({ map: gface, roughness: 0.2 }), { pos: [0, 0.008, 0.0385], cast: false })); }
    ext.add(mesh(tube(curve([[0.022, 0.47, 0.02], [0.07, 0.43, 0.06], [0.095, 0.3, 0.03], [0.09, 0.14, 0.0], [0.085, 0.1, -0.01]]), 0.0065, { tubular: 40, radial: 10 }), mat.hose(0x0d0d0d))); // hose
    ext.add(mesh(cyl(0.009, 0.012, 0.06, 14), blk, { pos: [0.085, 0.07, -0.01] })); ext.add(mesh(rbox(0.012, 0.03, 0.02, 0.004), blk, { pos: [0.083, 0.12, -0.025] })); // nozzle + clip
    const brk = mat.paint(0x2a2c2e, { rough: 0.5, metal: 0.5, flake: false, coat: 0.1 }); // wall bracket and strap
    ext.add(mesh(rbox(0.06, 0.12, 0.012, 0.004), brk, { pos: [0, 0.3, -0.087] })); ext.add(mesh(new THREE.CylinderGeometry(0.083, 0.083, 0.025, 40, 1, true, -Math.PI * 0.55, Math.PI * 1.1), brk, { pos: [0, 0.3, 0] }));
    ext.add(mesh(rbox(0.05, 0.03, 0.03, 0.006), brk, { pos: [0, 0.52, -0.075] }));
    const sign = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#c4161c'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; // F001: extinguisher + flame, white on red
      c.beginPath(); c.roundRect(76, 92, 52, 130, 18); c.fill(); c.fillRect(88, 64, 28, 30); c.fillRect(106, 58, 50, 12); c.beginPath(); c.moveTo(150, 64); c.lineTo(176, 92); c.lineTo(168, 98); c.lineTo(146, 72); c.fill();
      c.beginPath(); c.moveTo(184, 220); c.bezierCurveTo(150, 200, 160, 160, 186, 140); c.bezierCurveTo(182, 170, 204, 168, 198, 136); c.bezierCurveTo(232, 170, 226, 214, 184, 220); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 8; c.strokeRect(10, 10, w - 20, h - 20); });
    g.add(mesh(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshStandardMaterial({ map: sign, roughness: 0.45 }), { pos: [-0.6, 1.62, R.z0 + 0.006], cast: false }));
  }
  { const jack = new THREE.Group(); jack.position.set(4.1, 0, 4.7); jack.rotation.y = -0.6; g.add(jack); const red = mat.paint(0xa01a12, { rough: 0.45, metal: 0.4, flake: false, coat: 0.4 }); // trolley jack: foreground parallax for the opening move
    jack.add(mesh(rbox(0.28, 0.12, 0.7, 0.02), red, { pos: [0, 0.11, 0] })); jack.add(mesh(cyl(0.06, 0.06, 0.04, 16), mat.chrome(0.3), { pos: [0, 0.19, 0.36] }));
    for (const [x, z] of [[-0.12, -0.3], [0.12, -0.3], [-0.12, 0.3], [0.12, 0.3]]) jack.add(mesh(cyl(0.045, 0.045, 0.03, 16).rotateZ(Math.PI / 2), black, { pos: [x, 0.045, z] }));
    jack.add(mesh(cyl(0.013, 0.013, 1.0, 10).rotateX(1.25), red, { pos: [0, 0.32, -0.75] })); }
  { const pan = new THREE.Group(); pan.position.set(-1.2, 0, 2.9); g.add(pan); pan.add(mesh(lathe([[0.001, 0.0], [0.26, 0.0], [0.3, 0.07], [0.29, 0.075]], 40), mat.matte(0x151515, 0.5, 0.6))); pan.add(mesh(cyl(0.26, 0.26, 0.002, 40), new THREE.MeshStandardMaterial({ color: 0x0a0806, roughness: 0.05, metalness: 0 }), { pos: [0, 0.03, 0] })); }
  { const brm = new THREE.Group(); brm.position.set(R.x1 - 0.12, 0, -4.8); brm.rotation.z = 0.12; g.add(brm); brm.add(mesh(cyl(0.012, 0.012, 1.3, 8), new THREE.MeshStandardMaterial({ color: 0x9a7a4a, roughness: 0.6 }), { pos: [0, 0.75, 0] })); brm.add(mesh(rbox(0.06, 0.08, 0.4, 0.01), mat.matte(0x1a1a1a, 0.9), { pos: [0, 0.06, 0] })); }

  // ---- atmosphere stand-in kept for compat (the air pass replaces it)
  const hazeMat = new THREE.ShaderMaterial({ uniforms: { uK: { value: 0 } }, visible: false });
  // floor bounce: the concrete throws soft light back up into sills, arches and the underbody
  const bounce = new THREE.RectAreaLight(0xc9c1b4, 0, 4, 6); bounce.position.set(0, 0.03, 0.3); bounce.lookAt(0, 5, 0.3); g.add(bounce);
  const fill = new THREE.HemisphereLight(0x9fb0c8, 0x2a2018, 0); g.add(fill);
  g.userData = { strips, stripMat, stripLights, area, key, fill, floor, refl, hazeMat, bounce, dayLights, dayMats, pdoor, ptRig: null, washes: [], hazeCones: [] };
  return g;
}

// how bright each batten is at time t: tubes strike in sequence with the starter flicker of a real T8 (a few
// blinks and a dim glow before they catch), staggered 0.12-0.2 s apart
export function stripLevel(i, t, tOn = 0.35, gap = 0.21) {
  const k = ORDER.indexOf(i % BATTENS.length); const t0 = tOn + k * gap + 0.05 * hash1(i * 3.1); if (t < t0) return 0;
  const x = t - t0; if (x > 0.42) return 1;
  const f = hash1(Math.floor(x * 24) + i * 13.7); return x < 0.3 ? (f > 0.55 ? 0.9 : 0.05) : 0.6 + 0.4 * smoothstep(0.3, 0.42, x);
}
export function dayLevel(t) { return 1; } // dawn outside, constant
export function updateGarage(g, t, { master = 1, tOn = 0.35, lights = 1, door = 1, switchOn = 1 } = {}) {
  { const D = g.userData.pdoor; if (D) { D.rotation.y = -1.38 * door; const o = smoothstep(0.02, 0.5, door); D.userData.dl.intensity = 3.2 * o * lights; D.userData.sun.intensity = 12 * o * lights; D.userData.sky.color.setRGB(1.25, 1.3, 1.4); D.userData.rocker.rotation.z = switchOn ? 0.35 : -0.35; } }
  const u = g.userData; let sum = 0; u.levels = [];
  BATTENS.forEach((b, i) => { const l = stripLevel(i, t, tOn) * master; u.levels.push(l); sum += l;
    for (const k of [0, 1]) { const m = u.stripMat[i]; m.color.setRGB(3.4 * l, 3.3 * l, 3.1 * l); }
    u.stripLights[i].intensity = 9 * l * lights; });
  const k = sum / BATTENS.length;
  u.area.spots.forEach((sp) => (sp.intensity = 28 * u.levels[sp.userData.batten] * lights)); /* v10b: 2 x 28 = the old 4 x 14 */ u.bounce.intensity = 0.5 * k * lights; u.fill.intensity = 0.03 * lights;
  const dl = dayLevel(t) * master; u.dayLights.forEach((l, i) => (l.intensity = (i === 0 ? 3.0 : 7.0) * (l.userData.k ?? 1) * dl * lights)); u.dayMats.forEach((m, i) => m.color.setRGB(i === 0 ? 3.2 * dl : 0.34 * dl, i === 0 ? 3.7 * dl : 0.44 * dl, i === 0 ? 4.6 * dl : 0.66 * dl)); // dawn: cool, not blown
  return k;
}


// the car's reflections come from this room: a second copy of the workshop, fully lit, no mirror floor, no shadows
export function garageRoomEnv() {
  const s = new THREE.Scene(); const g = buildGarage(); s.add(g); updateGarage(g, 99, {});
  const u = g.userData; g.remove(u.refl); u.floor.material.opacity = 1; u.floor.material.transparent = false; u.floor.material.color.multiplyScalar(0.6);
  u.stripMat.forEach((m) => { m.color.setRGB(9, 8.8, 8.3); m.toneMapped = false; }); u.dayMats.forEach((m) => m.color.multiplyScalar(1.5));
  g.traverse((o) => { if (o.isLight && o.castShadow) o.castShadow = false; });
  return s;
}

// legacy studio env (kept as a fallback when the room bake is unavailable)
export function garageEnvScene(hdri) {
  const s = new THREE.Scene();
  if (hdri) s.add(hdriDome(hdri, { intensity: 0.3, rotY: 0.6, tint: [1.0, 0.98, 0.95] }));
  BATTENS.forEach((b) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 1.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 6.85, 6.5), toneMapped: false })); m.position.set(b.x, b.y, b.z); s.add(m); });
  return s;
}

// neutral dark studio for the engine bay and the macro cutaway: soft key panel, two thin rim strips
export function studioEnvScene(hdri) {
  const s = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.SphereGeometry(30, 32, 16), new THREE.MeshBasicMaterial({ color: 0x07080a, side: THREE.BackSide })); s.add(room);
  if (hdri) s.add(hdriDome(hdri, { intensity: 0.09, rotY: 1.9, radius: 25 }));
  const key = softbox(9, 6, 1.6, { feather: 0.45, color: [1, 1.01, 1.06] }); key.position.set(-9, 9, 6); key.lookAt(0, 0, 0); s.add(key);
  for (const [x, z, c] of [[11, -4, [0.5, 0.72, 1.4]], [-10, -8, [1.15, 0.95, 0.75]]]) { const r = softbox(3.2, 9, 1.0, { feather: 0.5, color: c }); r.position.set(x, 3, z); r.lookAt(0, 3, 0); s.add(r); }
  const top = softbox(10, 10, 0.35, { feather: 0.5 }); top.position.set(0, 14, 0); top.rotation.x = Math.PI / 2; s.add(top);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: 0x0c0c0d })); floor.rotation.x = -Math.PI / 2; floor.position.y = -6; s.add(floor);
  return s;
}

// cabin interior environment: dark shell, window-shaped soft rectangles, warm dome light, brown floor bounce
export function cabinEnvScene(hdri) {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.MeshBasicMaterial({ color: 0x0a0908, side: THREE.BackSide })));
  if (hdri) s.add(hdriDome(hdri, { intensity: 0.12, rotY: 0.6, radius: 15 }));
  const rect = (w, h, pos, col) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...col), side: THREE.DoubleSide })); m.position.set(...pos); m.lookAt(0, 0, 0); s.add(m); };
  rect(4, 2.2, [8, 3, 2], [1.3, 1.4, 1.55]); rect(4, 2.2, [-8, 3, 2], [1.1, 1.15, 1.3]); rect(4, 2.2, [8, 3, -4], [0.9, 0.95, 1.05]); rect(4, 2.2, [-8, 3, -4], [0.8, 0.85, 0.95]);
  rect(6, 2.5, [0, 4, 8], [0.7, 0.75, 0.85]); rect(1.5, 1.0, [0, 8, 0], [2.2, 1.6, 1.0]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.12, 0.07, 0.04) })); floor.rotation.x = -Math.PI / 2; floor.position.y = -3; s.add(floor);
  return s;
}
