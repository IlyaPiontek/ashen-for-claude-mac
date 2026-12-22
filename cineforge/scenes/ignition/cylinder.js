// Cylinder cutaway at 10x scale: stepped section, pent-roof chamber, DOHC valvetrain, plug, injector,
// piston/rod/crank with exact slider-crank kinematics, and a crank-angle driven combustion cycle.
import * as THREE from 'three';
import { mat } from '../../engine/materials.js';
import { tex, normalFromHeight } from '../../engine/textures.js';
import { mesh, group, rbox, box, cyl, lathe, extrude, torus, tube, curve, sphere, hexBolt, V3, mergeGeometries } from '../../engine/geometry.js';
import { Sprites, Emitter, arcPoints, drawArc, GLSL_NOISE } from '../../engine/fx.js';
import { rng, clamp, smoothstep, TAU, deg, lerp, hash1, fract } from '../../engine/math.js';

export const C = { Rb: 0.49, r: 0.4325, l: 1.55, hc: 0.32, deck: 2.31, roofTan: Math.tan(deg(24)), cut: 0.0 };
C.H = C.Rb * C.roofTan; C.apex = C.deck + C.H;
export const roofY = (x) => C.apex - Math.abs(x) * C.roofTan;
export const pinY = (phi) => { const a = deg(phi); return C.r * Math.cos(a) + Math.sqrt(C.l * C.l - (C.r * Math.sin(a)) ** 2); };
export const crownY = (phi) => pinY(phi) + C.hc;
export const PLUG_TIP = new THREE.Vector3(0, C.apex - 0.03, 0);
export const GAP_POINT = new THREE.Vector3(0, C.apex - 0.036, 0);

// cycle timing (crank degrees within 0..720, 0 = firing TDC)
export const CYCLE = { spark: 700, exhaustOpen: 130, exhaustClose: 370, intakeOpen: 350, intakeClose: 590, injA: 612, injB: 668 };
const m720 = (x) => ((x % 720) + 720) % 720;

function camProfile(base = 0.1, lift = 0.1, halfDur = 60, n = 96) {
  const pts = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU; const d = Math.abs(((a * 180 / Math.PI + 180) % 360) - 180); const b = d < halfDur ? Math.cos((d / halfDur) * Math.PI / 2) ** 2 : 0; const r = base + lift * b; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
  return pts;
}
function supportLift(profile, angle, dir) { // max projection of rotated profile onto dir
  const c = Math.cos(angle), s = Math.sin(angle); let m = -1e9;
  for (const [x, y] of profile) { const X = x * c - y * s, Y = x * s + y * c; m = Math.max(m, X * dir.x + Y * dir.y); } return m;
}

function chamberMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uR: { value: 0 }, uHeat: { value: 1 }, uAlpha: { value: 0 }, uCrown: { value: 2.0 }, uGain: { value: 3 }, uCenter: { value: GAP_POINT.clone() }, uSeed: { value: 0 }, uShell: { value: 1 } },
    vertexShader: `varying vec3 vL; varying vec3 vN; varying vec3 vV; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vL=position; vN=normalize(mat3(modelMatrix)*normal); vV=normalize(cameraPosition-w.xyz); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: GLSL_NOISE + `
      uniform float uTime,uR,uHeat,uAlpha,uCrown,uGain,uSeed,uShell; uniform vec3 uCenter; varying vec3 vL; varying vec3 vN; varying vec3 vV;
      const float RB=${C.Rb.toFixed(4)}; const float APEX=${C.apex.toFixed(4)}; const float RT=${C.roofTan.toFixed(4)};
      vec3 ramp(float h){ vec3 c=mix(vec3(0.25,0.02,0.0),vec3(1.0,0.28,0.02),smoothstep(0.0,0.35,h)); c=mix(c,vec3(1.0,0.66,0.22),smoothstep(0.35,0.7,h)); c=mix(c,vec3(1.0,0.93,0.8),smoothstep(0.78,1.0,h)); return c; }
      void main(){
        if(length(vL.xz)>RB-0.004 || vL.y<uCrown || vL.y>APEX-abs(vL.x)*RT-0.002 || vL.z>0.001) discard;
        float d=length(vL-uCenter);
        float n=fbm(vL*5.0+vec3(0.0,-uTime*2.0,uSeed));
        float front=uR*(1.0+0.28*n);
        float inside=1.0-smoothstep(front-0.06,front+0.02,d);
        float dWall=min(min((APEX-abs(vL.x)*RT)-vL.y, vL.y-uCrown), RB-length(vL.xz));
        inside*=smoothstep(0.0,0.07,dWall)*(0.75+0.25*fbm(vL*3.0+vec3(uSeed)));   // v7: the front fades into the metal (quench layer) instead of showing the chamber's hard outline
        if(inside<0.003) discard;
        float edge=smoothstep(front-0.18,front,d)*inside;
        float n2=fbm(vL*11.0+vec3(uTime*1.3,0.0,uSeed*2.0))*0.5+0.5;
        float h=clamp(uHeat*(0.55+0.5*n2)+edge*0.35,0.0,1.0);
        float a=uAlpha*inside*(0.35+0.65*n2)*(0.6+0.8*edge);
        // v11 (Fable C3): a premixed flame is a thin luminous FRONT (blue-violet, wrinkled by turbulence) sweeping out
        // from the gap, with dim orange burned gas behind it. uShell blends from the v10 volume glow (0) to the front (1).
        float band=smoothstep(front-0.075,front-0.012,d)*(1.0-smoothstep(front-0.012,front+0.018,d))*smoothstep(0.0,0.05,dWall);
        float wr=0.55+0.45*fbm(vL*17.0+vec3(uSeed,uTime*2.2,0.0));
        vec3 frontC=mix(vec3(0.30,0.42,1.0),vec3(0.62,0.72,1.0),wr)*band*(2.2+1.4*wr);
        vec3 coreC=ramp(h*0.75)*(0.25+0.2*h)*inside*(1.0-band);
        vec3 shellCol=(frontC+coreC)*uGain; float shellA=uAlpha*(band*1.6*wr+inside*0.35);
        vec3 col=mix(ramp(h)*uGain*(0.35+h),shellCol,uShell); a=mix(a,shellA,uShell);
        gl_FragColor=vec4(col,a);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
  });
}

export function buildCylinder(opts = {}) { // v11: opts.M shares the materials of a first instance; opts.studio/backdrop false for the extra bank cylinders
  const root = new THREE.Group(); root.name = 'cylinder';
  const M = opts.M || {
    cast: (() => { const m = mat.castAlu(0x4c4f53, 3); m.roughness = 0.55; return m; })(), cut: (() => { const b = tex.brushed(); const n = b.normal.clone(); n.repeat.set(3, 40); n.needsUpdate = true; const r = b.rough.clone(); r.repeat.set(3, 40); r.needsUpdate = true; // sectioned faces painted in the cutaway convention (fly-cut machined aluminium)
      const N = 256, hh = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) hh[y * N + x] = 0.5 + 0.25 * Math.sin((x + y) * TAU / 8) + 0.25 * Math.sin((x - y) * TAU / 8);
      const hatch = normalFromHeight(hh, N, 0.8, [5, 5]);
      return new THREE.MeshPhysicalMaterial({ color: 0x8f949a, metalness: 0.9, roughness: 0.38, roughnessMap: r, normalMap: null }); void hatch; })(), /* v7: the fine hatch turned into moire: plain machined faces */ head: mat.castAlu(0x9a9ea3, 3), bore: mat.honed(), iron: mat.castIron(2),
    piston: new THREE.MeshPhysicalMaterial({ color: 0xb4b8bc, metalness: 1, roughness: 0.36 }), ring: mat.chrome(0.12), rod: P(0x4a4e54, 0.28), crank: P(0x5c6066, 0.22), valve: P(0xb5b8bc, 0.2), valveHead: P(0x8a7f74, 0.45),
    spring: mat.paint(0x2c6fd6, { flake: false, rough: 0.35, metal: 0.4 }), bucket: mat.machined(0xc0c3c6), cam: P(0x9da1a6, 0.18), ceramic: mat.ceramic(), nickel: P(0xd0d2d4, 0.15), shell: P(0xc9cbce, 0.25), black: mat.blackPlastic(0.4), copper: mat.copper(),
  };
  function P(color, rough) { return new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness: rough, clearcoat: 0.3, clearcoatRoughness: 0.2 }); }
  root.userData.M = M;
  const DEPTH = 0.9;
  // ---- block section (cut at z=0): two pillars + crankcase, extruded back along -z
  const blockL = [[-1.35, -0.55], [-1.2, -0.95], [-0.75, -0.95], [-0.75, 0.62], [-0.49, 0.95], [-0.49, C.deck], [-1.25, C.deck], [-1.32, 2.0], [-1.32, 0.6], [-1.45, 0.3], [-1.45, -0.2]];
  const jacket = [[-0.78, 1.2], [-0.6, 1.2], [-0.6, 2.2], [-0.78, 2.2]];
  const bolt = (cx, cy, r = 0.055, n = 20) => Array.from({ length: n }, (_, i) => [cx + Math.cos(i / n * TAU) * r, cy + Math.sin(i / n * TAU) * r]);
  for (const s of [1, -1]) {
    const pts = blockL.map(([x, y]) => [s * x, y]); const holes = [jacket, bolt(-1.05, 1.7), bolt(-1.05, 0.9, 0.04), bolt(-1.1, -0.2, 0.07)].map((h) => h.map(([x, y]) => [s * x, y]));
    const g = extrude(pts, DEPTH, { holes }); g.translate(0, 0, -DEPTH / 2);
    root.add(mesh(g, [M.cut, M.cast]));
    // coolant passage back walls (darkness inside the jacket)
    root.add(mesh(box(0.18, 1.0, 0.02), mat.matte(0x0a1622, 0.6), { pos: [s * -0.69, 1.7, -0.35] }));
  }
  // bore liner (inner honed surface, rear half only) extended up into the chamber
  const liner = new THREE.CylinderGeometry(C.Rb, C.Rb, C.apex - 0.95, 96, 24, true, Math.PI / 2, Math.PI); liner.translate(0, (C.apex + 0.95) / 2, 0);
  root.add(mesh(liner, M.bore));
  // deck surface top of block (around the bore), crankcase back wall
  root.add(mesh(box(1.5, 1.6, 0.04), M.iron, { pos: [0, -0.1, -0.72] }));
  // oil pan below the crankcase
  const pan = extrude([[-1.2, -0.95], [1.2, -0.95], [1.05, -1.5], [-1.05, -1.5]], DEPTH, {}); pan.translate(0, 0, -DEPTH / 2); root.add(mesh(pan, [M.cut, M.iron]));
  // soft backdrop so the cutaway never floats in a void
  const bd = document.createElement('canvas'); bd.width = bd.height = 256; { const g = bd.getContext('2d'); const gr = g.createRadialGradient(128, 110, 10, 128, 128, 150); gr.addColorStop(0, '#262a30'); gr.addColorStop(0.6, '#15171a'); gr.addColorStop(1, '#08090a'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); }
  const bdt = new THREE.CanvasTexture(bd); bdt.colorSpace = THREE.SRGBColorSpace;
  if (opts.backdrop !== false) root.add(mesh(new THREE.PlaneGeometry(26, 16), new THREE.MeshBasicMaterial({ map: bdt }), { pos: [0, 1.2, -6], cast: false, receive: false }));
  // ---- cylinder head section, cut at z=0, in pieces separated by ports, plug well and cam boxes
  const y = (x) => roofY(x);
  const AL = [[-1.25, C.deck], [-0.85, C.deck], [-0.49, C.deck], [-0.33, y(-0.33)], [-0.37, 2.47], [-0.5, 2.56], [-0.66, 2.62], [-0.85, 2.635], [-1.25, 2.66]];
  const BL = [[-1.25, 2.86], [-0.85, 2.84], [-0.66, 2.82], [-0.48, 2.74], [-0.3, 2.6], [-0.12, y(-0.12)], [-0.075, y(-0.075)], [-0.075, 3.3], [-0.13, 3.3], [-0.13, 2.9], [-0.8, 2.9], [-0.8, 3.3], [-1.25, 3.3]];
  for (const s of [1, -1]) for (const poly of [AL, BL]) {
    const g = extrude(poly.map(([x, yy]) => [s * x, yy]), DEPTH); g.translate(0, 0, -DEPTH / 2);
    root.add(mesh(g, [M.cut, M.head]));
  }
  // gasket line
  root.add(mesh(box(2.5, 0.018, 0.004), (() => { const m = mat.matte(0x3a4048, 0.4, 0.8); return m; })(), { pos: [0, C.deck, 0.0012], cast: false })); // MLS head gasket layer

  // ---- valvetrain (rear valves at z = -0.2). intake on -x, exhaust on +x
  const valves = [];
  for (const [side, rHead, name] of [[-1, 0.155, 'intake'], [1, 0.13, 'exhaust']]) {
    const axis = new THREE.Vector3(side * Math.sin(deg(24)), Math.cos(deg(24)), 0); // stem direction (up)
    const seat = new THREE.Vector3(side * 0.225, roofY(side * 0.225), -0.2);
    const v = new THREE.Group(); v.position.copy(seat); v.quaternion.setFromUnitVectors(V3(0, 1, 0), axis); root.add(v);
    const mov = new THREE.Group(); v.add(mov); // moves along -y (local) with lift
    mov.add(mesh(lathe([[0.001, -0.012], [rHead, -0.012], [rHead, -0.003], [rHead * 0.9, 0.008], [rHead * 0.55, 0.022], [0.045, 0.04], [0.032, 0.07], [0.03, 0.13], [0.001, 0.13]], 64), M.valveHead)); // tulip head, 45-degree seat
    mov.add(mesh(cyl(0.03, 0.03, 0.75, 24), M.valve, { pos: [0, 0.48, 0] }));
    const retainer = mesh(lathe([[0.03, 0], [0.095, 0.015], [0.095, 0.035], [0.03, 0.04]], 40), M.bucket, { pos: [0, 0.62, 0] }); mov.add(retainer);
    const bucket = mesh(cyl(0.13, 0.13, 0.13, 48), M.bucket, { pos: [0, 0.72, 0] }); mov.add(bucket);
    // spring (helix), compresses with lift: seat at s=0.5 (cam box floor), top at retainer
    const helix = (len) => { const pts = []; const turns = 6.5; for (let i = 0; i <= 260; i++) { const t = i / 260; const a = t * turns * TAU; pts.push(new THREE.Vector3(Math.cos(a) * 0.075, t * len, Math.sin(a) * 0.075)); } return new THREE.CatmullRomCurve3(pts); };
    const spring = mesh(tube(helix(0.14), 0.013, { tubular: 520, radial: 10 }), M.spring); spring.position.y = 0.49; v.add(spring);
    // camshaft above the bucket
    const camC = seat.clone().addScaledVector(axis, 0.72 + 0.065 + 0.1);
    const prof = camProfile(0.1, 0.1, 60);
    const cam = new THREE.Group(); cam.position.copy(camC); root.add(cam);
    const lobe = extrude(prof, 0.1, { bevel: 0.006, curveSeg: 4 }); cam.add(mesh(lobe, M.cam, { pos: [0, 0, -0.2] }));
    cam.add(mesh(cyl(0.075, 0.075, 0.9, 40).rotateX(Math.PI / 2), M.cam, { pos: [0, 0, -0.45] }));
    cam.add(mesh(lathe([[0.075, -0.05], [0.11, -0.04], [0.11, 0.04], [0.075, 0.05]], 40).rotateX(Math.PI / 2), M.cam, { pos: [0, 0, -0.55] }));
    valves.push({ side, name, v, mov, spring, cam, prof, axis, camC, seat, nose: Math.atan2(-axis.y, -axis.x) });
  }
  root.userData.valves = valves;
  // ---- spark plug (centre of the roof, axis vertical), half proud of the cut
  const plug = new THREE.Group(); plug.position.set(0, C.apex, 0); root.add(plug);
  plug.add(mesh(cyl(0.0065, 0.0065, 0.032, 24), M.nickel, { pos: [0, -0.014, 0] }));
  plug.add(mesh(sphere(0.0068, 16, 8), mat.machined(0xe8e8e8), { pos: [0, -0.03, 0] }));
  plug.add(mesh(lathe([[0.008, -0.002], [0.022, 0.02], [0.032, 0.06]], 32), M.ceramic));
  plug.add(mesh(cyl(0.07, 0.07, 0.19, 48, true), M.shell, { pos: [0, 0.095, 0] }));
  for (let i = 0; i < 2; i++) plug.add(mesh(torus(0.07, 0.006, 6, 48), M.shell, { pos: [0, 0.01 + i * 0.013, 0], rot: [Math.PI / 2, 0, 0] })); // only the last threads show below the roof
  plug.add(mesh(tube([[0.064, 0.004, 0], [0.066, -0.028, 0], [0.058, -0.045, 0], [0.035, -0.047, 0], [-0.006, -0.047, 0]], 0.006, { tubular: 30, radial: 10 }), M.nickel));
  plug.add(mesh(cyl(0.09, 0.09, 0.07, 6), M.shell, { pos: [0, 0.24, 0] }));
  plug.add(mesh(lathe([[0.04, 0.275], [0.048, 0.3], [0.046, 0.62], [0.03, 0.65], [0.02, 0.7]], 40), M.ceramic));
  for (let i = 0; i < 5; i++) plug.add(mesh(torus(0.048, 0.004, 8, 40), M.ceramic, { pos: [0, 0.5 + i * 0.025, 0], rot: [Math.PI / 2, 0, 0] }));
  plug.add(mesh(cyl(0.014, 0.014, 0.06, 20), M.nickel, { pos: [0, 0.72, 0] }));
  plug.add(mesh(cyl(0.065, 0.06, 0.32, 40), M.black, { pos: [0, 0.82, 0] }));
  plug.add(mesh(rbox(0.32, 0.18, 0.22, 0.04), M.black, { pos: [0, 1.05, 0] }));
  plug.add(mesh(rbox(0.12, 0.08, 0.1, 0.02), mat.matte(0x3a3d40, 0.6), { pos: [-0.2, 1.06, 0.0] }));
  root.userData.plug = plug;
  // ---- direct injector (intake side, in the cut plane)
  const injTip = new THREE.Vector3(-0.42, roofY(-0.42) - 0.012, 0);
  const injDir = new THREE.Vector3(0.62, -0.38, 0).normalize();
  const inj = new THREE.Group(); inj.position.copy(injTip); inj.quaternion.setFromUnitVectors(V3(0, -1, 0), injDir); root.add(inj);
  inj.add(mesh(cyl(0.022, 0.03, 0.08, 32), M.shell, { pos: [0, 0.04, 0] }));
  const injBody = mesh(cyl(0.045, 0.045, 0.5, 40), mat.steelPolished(), { pos: [0, 0.33, 0] }); inj.add(injBody); root.userData.injBody = injBody; root.userData.injSatin = new THREE.MeshPhysicalMaterial({ color: 0x3c4046, metalness: 0.9, roughness: 0.45 });
  inj.add(mesh(cyl(0.07, 0.07, 0.3, 40), M.black, { pos: [0, 0.72, 0] }));
  inj.add(mesh(torus(0.047, 0.007, 8, 40), mat.matte(0x1a1a1a, 0.6), { pos: [0, 0.12, 0], rot: [Math.PI / 2, 0, 0] }));
  root.userData.injector = { tip: injTip, dir: injDir };
  // ---- piston + rings + pin
  const piston = new THREE.Group(); root.add(piston);
  const prof = [[0.001, 0.014], [0.25, 0.014], [0.4, 0.008], [0.47, -0.006], [0.483, -0.03], [0.483, -0.065], [0.474, -0.07], [0.474, -0.09], [0.483, -0.095], [0.483, -0.125], [0.474, -0.13], [0.474, -0.15], [0.483, -0.155], [0.483, -0.2], [0.468, -0.21], [0.468, -0.3], [0.478, -0.32], [0.478, -0.56], [0.455, -0.6], [0.001, -0.6]];
  piston.add(mesh(lathe(prof.slice().reverse(), 96, Math.PI), M.piston)); // seam turned to the back // profile runs crown->skirt; reversed so the lathe faces outward (opaque piston)
  for (const yy of [-0.08, -0.14]) piston.add(mesh(torus(0.4772, 0.0055, 10, 96), M.ring, { pos: [0, yy, 0], rot: [Math.PI / 2, 0, 0] }));
  piston.add(mesh(torus(0.4768, 0.0062, 10, 96), M.iron, { pos: [0, -0.18, 0], rot: [Math.PI / 2, 0, 0] }));
  for (const s of [1, -1]) piston.add(mesh(cyl(0.12, 0.12, 0.02, 40).rotateZ(Math.PI / 2), M.iron, { pos: [s * 0.468, -C.hc, 0] }));
  // crown deposit/heat tint disk (gets warm during combustion)
  const crownGlowMat = new THREE.MeshBasicMaterial({ color: 0xff5a10, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  piston.add(mesh(new THREE.CircleGeometry(0.4, 64), crownGlowMat, { pos: [0, 0.0145, 0], rot: [-Math.PI / 2, 0, 0], cast: false }));
  root.userData.piston = piston; root.userData.crownGlowMat = crownGlowMat;
  // ---- connecting rod (I-beam): flanges + web + eyes
  const rod = new THREE.Group(); root.add(rod);
  const L = C.l;
  const eye = (R, r, z) => { const s = new THREE.Shape(); s.absarc(0, 0, R, 0, TAU, false); const h = new THREE.Path(); h.absarc(0, 0, r, 0, TAU, true); s.holes.push(h); const g = new THREE.ExtrudeGeometry(s, { depth: z, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 48 }); g.translate(0, 0, -z / 2); return g; };
  rod.add(mesh(eye(0.34, 0.245, 0.13), M.rod));
  rod.add(mesh(eye(0.17, 0.11, 0.12), M.rod, { pos: [0, L, 0] }));
  for (const s of [1, -1]) rod.add(mesh(extrude([[s * 0.1, 0.3], [s * 0.145, 0.3], [s * 0.085, L - 0.15], [s * 0.05, L - 0.15]], 0.13, { bevel: 0.006 }), M.rod));
  rod.add(mesh(extrude([[-0.1, 0.3], [0.1, 0.3], [0.06, L - 0.15], [-0.06, L - 0.15]], 0.05), M.rod));
  for (const s of [1, -1]) { rod.add(mesh(cyl(0.03, 0.03, 0.2, 16), M.ring, { pos: [s * 0.27, -0.05, 0] })); rod.add(mesh(cyl(0.045, 0.045, 0.04, 6), M.ring, { pos: [s * 0.27, -0.17, 0] })); }
  rod.add(mesh(box(0.7, 0.008, 0.14), mat.matte(0x111111, 0.6), { pos: [0, -0.02, 0], cast: false }));
  root.userData.rod = rod;
  // pin
  const pin = mesh(cyl(0.108, 0.108, 0.9, 40).rotateX(Math.PI / 2), M.nickel); root.add(pin); root.userData.pin = pin;
  // ---- crankshaft
  const crank = new THREE.Group(); root.add(crank);
  const web = []; for (let i = 0; i <= 24; i++) { const a = deg(200 + (i / 24) * 140); web.push([Math.cos(a) * 0.64, Math.sin(a) * 0.64]); }
  for (let i = 0; i <= 20; i++) { const a = deg(-20 + (i / 20) * 220); web.push([Math.cos(a) * 0.27, C.r + Math.sin(a) * 0.27]); }
  const webShape = web.map(([x, yy]) => [x, yy]);
  for (const z of [0.25, -0.25]) crank.add(mesh(extrude(webShape, 0.12, { bevel: 0.012 }), M.crank, { pos: [0, 0, z] }));
  crank.add(mesh(cyl(0.24, 0.24, 0.4, 48).rotateX(Math.PI / 2), M.nickel, { pos: [0, C.r, 0] }));
  crank.add(mesh(cyl(0.3, 0.3, 1.4, 48).rotateX(Math.PI / 2), M.nickel, { pos: [0, 0, -0.2] }));
  crank.add(mesh(cyl(0.06, 0.06, 0.4, 16).rotateX(Math.PI / 2), mat.matte(0x050505), { pos: [0, C.r + 0.12, 0], cast: false }));
  root.userData.crank = crank;
  // ---- combustion volume: stacked slices parallel to the cut plane (slice-based volume rendering)
  const flameMat = chamberMaterial(); const flame = new THREE.Group(); root.add(flame);
  const NS = 15; const sh = C.apex - 1.4;
  for (let i = 0; i < NS; i++) { const z = -0.004 - i * (C.Rb * 0.98 / (NS - 1)); const q = new THREE.Mesh(new THREE.PlaneGeometry(C.Rb * 2, sh).translate(0, (C.apex + 1.4) / 2, z), flameMat); q.renderOrder = 8; q.frustumCulled = false; flame.add(q); }
  root.userData.flames = [flame]; root.userData.flameMat = flameMat;
  const fireLight = new THREE.PointLight(0xff7a22, 0, 4.5, 1.6); fireLight.position.copy(GAP_POINT).add(V3(0, -0.15, 0.25)); root.add(fireLight);
  const sparkLight = new THREE.PointLight(0x9cc4ff, 0, 2.5, 2); sparkLight.position.copy(GAP_POINT).add(V3(0, 0, 0.1)); root.add(sparkLight);
  root.userData.fireLight = fireLight; root.userData.sparkLight = sparkLight;
  // ---- particles: mixture haze, spray, embers, exhaust
  const haze = new Sprites(900, { blending: THREE.NormalBlending, falloff: 1.6 }); root.add(haze);
  const glowFx = new Sprites(2500, { falloff: 2.2, tailFade: 0.0 }); root.add(glowFx);
  root.userData.fx = { haze, glowFx };
  // ---- studio lights for the macro set
  if (opts.studio !== false) {
  const key = new THREE.SpotLight(0xdfe8ff, 45, 0, 0.5, 0.7, 1.2); key.position.set(-2.6, 5.2, 4.2); key.target.position.set(0, 1.8, -0.2); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.01; key.shadow.radius = 4; root.add(key, key.target);
  const rim = new THREE.SpotLight(0x6f9cff, 35, 0, 0.6, 0.8, 1.2); rim.position.set(3.2, 3.5, 2.5); rim.target.position.set(0, 1.6, -0.3); root.add(rim, rim.target);
  const low = new THREE.SpotLight(0xffb070, 10, 0, 0.7, 0.9, 1.2); low.position.set(1.5, -1.0, 3.0); low.target.position.set(0, 0.4, 0); root.add(low, low.target);
  const amb = new THREE.HemisphereLight(0x5a6a80, 0x0a0604, 0.25); root.add(amb);
  root.userData.studio = { key, rim, low, amb };
  }
  return root;
}

// ------------------------------------------------------------------ state per crank angle
export function combustion(phi, k = 1) {
  // returns {spark (0..1), R (flame radius), heat, alpha} for the current cycle.
  // v11 (Fable C, "three attempts"): k = strength of this cycle's burn. k = 1 a full burn; k ~ 0.15 a kernel the size of
  // the gap that wobbles and dies (attempt 1); k ~ 0.5 a ragged front that reaches half the bore and collapses (attempt 2).
  const c = m720(phi); const sinceSpark = c >= CYCLE.spark ? c - CYCLE.spark : c + 720 - CYCLE.spark; // degrees after spark
  const spark = sinceSpark < 7 ? 1 - sinceSpark / 7 : 0;
  const life = 160 * (0.35 + 0.65 * k); // a weak kernel quenches early
  const Rmax = 1.25 * Math.min(1, 0.08 + 0.92 * k ** 1.3);
  const grow = sinceSpark < 2 ? 0 : sinceSpark < life ? smoothstep(2, 42 / (0.45 + 0.55 * k), sinceSpark) ** 0.8 : 0;
  const collapse = k < 1 ? 1 - smoothstep(life * 0.45, life, sinceSpark) : 1;
  const R = Rmax * grow * (k < 1 ? 0.6 + 0.4 * collapse : 1);
  const heat = sinceSpark < life ? clamp(1.05 - smoothstep(25, 150, sinceSpark) * 0.85) * (0.45 + 0.55 * k) : 0;
  const alpha = sinceSpark < 2 ? 0 : sinceSpark < life ? smoothstep(2, 10, sinceSpark) * (1 - smoothstep(life * 0.38, life * 0.99, sinceSpark)) * (0.5 + 0.5 * k) * collapse : 0;
  return { c, sinceSpark, spark, R, heat, alpha, k };
}
export function updateCylinder(cylSet, phi, { t = 0, frame = 0, fuelBoost = 1, injWindow = [CYCLE.injA, CYCLE.injB], showHaze = true, sparkGain = 1, burn = 1, shell = 1, sparkHold = 0, cphi = null, embers = true, arcScale = 1 } = {}) { // v11: cphi = the flame's own crank angle (time-warped burn), embers off for the frozen spark
  const u = cylSet.userData;
  const a = deg(phi);
  const py = pinY(phi);
  u.piston.position.y = py + C.hc;
  u.pin.position.set(0, py, 0);
  const px = C.r * Math.sin(a), pyc = C.r * Math.cos(a);
  u.rod.position.set(px, pyc, 0); u.rod.rotation.z = Math.atan2(px, py - pyc);
  u.crank.rotation.z = -a;
  // valvetrain: cam angle -> exact lift from the lobe profile
  for (const v of u.valves) {
    const peak = v.name === 'intake' ? 470 : 250;
    const camAng = v.nose + deg(-(phi - peak) / 2);
    const down = new THREE.Vector2(-v.axis.x, -v.axis.y);
    const lift = Math.max(0, supportLift(v.prof, camAng, down) - 0.1);
    v.cam.rotation.z = camAng; v.mov.position.y = -lift;
    v.spring.scale.y = (0.14 - lift + 0.0) / 0.14; v.spring.position.y = 0.49;
  }
  // combustion
  const cb = combustion(cphi ?? phi, typeof burn === 'function' ? burn(phi) : burn); if (sparkHold > 0) cb.spark = Math.max(cb.spark, sparkHold); // v11: a held arc (the spark shot freezes time around it)
  const k = fuelBoost;
  { const U = u.flameMat.uniforms; U.uTime.value = phi / 90; U.uR.value = cb.R; U.uHeat.value = cb.heat * (0.85 + 0.15 * k); U.uAlpha.value = cb.alpha * 0.11 * Math.min(1.4, k); U.uCrown.value = crownY(phi) + 0.004; U.uGain.value = 1.3 * k; U.uShell.value = shell; u.flames[0].visible = cb.alpha > 0.002; }
  u.fireLight.intensity = 6 * cb.alpha * (0.4 + cb.heat) * k;
  u.sparkLight.intensity = 1.8 * cb.spark * sparkGain;
  u.crownGlowMat.opacity = 0.22 * cb.alpha * cb.heat * k;
  // particles
  const { haze, glowFx } = u.fx; haze.begin(); glowFx.begin();
  const c = cb.c; const crown = crownY(phi);
  // spark arc
  if (cb.spark > 0) {
    const arc = arcPoints([0, C.apex - 0.036 + 0.004, 0], [0, C.apex - 0.047 + 0.0065, 0], frame, { segs: 16, jitter: 0.25, branches: 2 });
    drawArc(glowFx, arc, { core: 0.0014 * arcScale, glow: 0.012 * arcScale, color: [0.45, 0.65, 1.0], intensity: 0.9 * cb.spark * sparkGain });
    glowFx.push(GAP_POINT.x, GAP_POINT.y, GAP_POINT.z, GAP_POINT.x, GAP_POINT.y, GAP_POINT.z, 0.032 * cb.spark, 0.5, 0.7, 1.4, 0.16 * cb.spark); /* halo stays small: the arc keeps its shape, no white-out */
  }
  // fresh mixture: tumbling haze between intake opening and spark
  if (showHaze) {
    const inCycle = c >= CYCLE.intakeOpen || c < 2 ? 1 : 0;
    const vis = inCycle * smoothstep(CYCLE.intakeOpen, CYCLE.intakeOpen + 60, c < 300 ? c + 720 : c);
    if (vis > 0.01) {
      for (let i = 0; i < 320; i++) {
        const r = rng(i * 7 + 3); const ang = r() * TAU + deg(phi) * (0.9 + r() * 0.4); const rad = 0.06 + r() * 0.36; const zz = (r() - 1) * 0.47;
        const top = roofY(0) - 0.02; const yy = lerp(crown + 0.01, top, 0.5 + 0.5 * Math.sin(ang) * rad / 0.42);
        const xx = Math.cos(ang) * rad * 1.05; if (xx * xx + zz * zz > C.Rb * C.Rb * 0.94 || yy > roofY(xx) - 0.01) continue;
        let a01 = vis * (0.018 + 0.025 * r());
        if (cb.R > 0) { const d = Math.hypot(xx - GAP_POINT.x, yy - GAP_POINT.y, zz - GAP_POINT.z); if (d < cb.R * 1.05) continue; }
        const s = 0.025 + r() * 0.04;
        haze.push(xx, yy, zz, xx, yy, zz, s, 0.72, 0.82, 0.95, a01);
      }
    }
  }
  // injection: six plumes of atomised fuel
  const [i0, i1] = injWindow;
  if (c >= i0 && c < i1 + 50) {
    const inj = u.injector; const axis = inj.dir; const up = V3(0, 0, 1); const side = new THREE.Vector3().crossVectors(axis, up).normalize();
    for (let i = 0; i < 700; i++) {
      const r = rng(i * 13 + 1); const born = i0 + (i / 700) * (i1 - i0); const age = c - born; if (age < 0 || age > 38) continue;
      const plume = i % 6; const pa = (plume / 6) * TAU; const cone = deg(16 + r() * 6);
      const dir = axis.clone().multiplyScalar(Math.cos(cone)).addScaledVector(side, Math.sin(cone) * Math.cos(pa)).addScaledVector(up, Math.sin(cone) * Math.sin(pa)).normalize();
      const sp = (0.018 + r() * 0.01) * fuelBoost; const dist = sp * (1 - Math.exp(-age / 9)) * 9 * 1.1;
      const p = inj.tip.clone().addScaledVector(dir, dist); const tl = inj.tip.clone().addScaledVector(dir, Math.max(0, dist - 0.05 - 0.02 * Math.exp(-age / 6)));
      if (p.z > 0.05 || p.y < crown) continue;
      const fade = 1 - smoothstep(20, 38, age);
      glowFx.push(p.x, p.y, p.z, tl.x, tl.y, tl.z, 0.006 + 0.016 * (age / 38), 0.62, 0.66, 0.7, 0.07 * fade); // pale atomised mist, not sparks
      if (i % 2 === 0) haze.push(p.x, p.y, p.z, p.x, p.y, p.z, 0.03 + 0.09 * age / 38, 0.8, 0.82, 0.85, 0.035 * fade);
    }
  }
  // embers flung from the flame front
  if (embers && cb.sinceSpark > 20 && cb.sinceSpark < 70 && cb.k > 0.6) { /* v11 (Fable C3): no ray embers while the front forms; none for weak burns */
    for (let i = 0; i < Math.round(160 * cb.k); i++) {
      const r = rng(i * 31 + 9 + Math.floor((phi - cb.sinceSpark) / 720) * 1000); const life = 25 + r() * 35; const age = cb.sinceSpark - 3 - r() * 10; if (age < 0 || age > life) continue;
      const th = r() * TAU, ph = Math.acos(1 - 2 * r()); const dir = V3(Math.sin(ph) * Math.cos(th), -Math.abs(Math.cos(ph)), Math.sin(ph) * Math.sin(th) * 0.5 - 0.3).normalize();
      const dist = 0.9 * (1 - Math.exp(-age / 18)) * (0.4 + r() * 0.6); const p = GAP_POINT.clone().addScaledVector(dir, dist); const tl = GAP_POINT.clone().addScaledVector(dir, Math.max(0, dist - 0.06));
      if (p.x * p.x + p.z * p.z > C.Rb * C.Rb || p.y < crown || p.z > 0) continue;
      const f = 1 - age / life; glowFx.push(p.x, p.y, p.z, tl.x, tl.y, tl.z, 0.003 + 0.003 * f, 2.4, 1.0, 0.25, 0.6 * f);
    }
  }
  // exhaust: grey-brown gas leaving through the exhaust port while its valve is open
  if (c > CYCLE.exhaustOpen && c < CYCLE.exhaustClose) {
    const vis = smoothstep(CYCLE.exhaustOpen, CYCLE.exhaustOpen + 30, c) * (1 - smoothstep(CYCLE.exhaustClose - 40, CYCLE.exhaustClose, c));
    for (let i = 0; i < 260; i++) {
      const r = rng(i * 17 + 5); const t0 = (r() * 1.0); const flow = fract(t0 + c / 140);
      const pathP = flow < 0.5 ? V3(lerp((r() - 0.5) * 0.7, 0.24, flow * 2), lerp(crown + 0.1, roofY(0.24) - 0.02, flow * 2), (r() - 0.9) * 0.4) : V3(lerp(0.24, 0.85, (flow - 0.5) * 2), lerp(roofY(0.24) + 0.02, 2.73, (flow - 0.5) * 2), -0.2 + (r() - 0.5) * 0.3);
      if (pathP.z > 0) continue;
      haze.push(pathP.x, pathP.y, pathP.z, pathP.x, pathP.y, pathP.z, 0.05 + r() * 0.06, 0.3, 0.28, 0.27, 0.05 * vis);
    }
  }
  haze.end(); glowFx.end();
  return cb;
}
