// ASHEN RISING — blocking stand-ins for the animatic (and the fallback if a detailed module fails to load): the swell drawn exactly
// (the same Gerstner sum as layout.js, so camera heights and ship heave are judged on the real waves), simple galleons, a bird, a sky.
import * as THREE from 'three';
import { SWELL, CHOP, KEY_DIR, SHIP_LEN, SHIP_BEAM, SHIP_MAST, HERO } from './layout.js';

const NW = SWELL.length;
// ---------------------------------------------------------------- the sea: a camera-centred radial grid displaced in the vertex shader
export function blockingSea() {
  const RINGS = 220, SEGS = 320, R0 = 0.35, R1 = 9000; const pos = new Float32Array((RINGS * SEGS + 1) * 3); let o = 0;
  pos[o++] = 0; pos[o++] = 0; pos[o++] = 0;
  for (let i = 0; i < RINGS; i++) { const r = R0 * Math.pow(R1 / R0, i / (RINGS - 1)); for (let j = 0; j < SEGS; j++) { const a = (j / SEGS) * Math.PI * 2; pos[o++] = Math.cos(a) * r; pos[o++] = 0; pos[o++] = Math.sin(a) * r; } }
  const idx = []; for (let j = 0; j < SEGS; j++) idx.push(0, 1 + ((j + 1) % SEGS), 1 + j);
  for (let i = 0; i < RINGS - 1; i++) for (let j = 0; j < SEGS; j++) { const a = 1 + i * SEGS + j, b = 1 + i * SEGS + ((j + 1) % SEGS), c = a + SEGS, d = b + SEGS; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
  const U = { uTime: { value: 0 }, uKey: { value: KEY_DIR.clone() }, uFlash: { value: 0 }, uFog: { value: new THREE.Color(0x5c6a74) }, uFogD: { value: 0.0011 },
    uW: { value: SWELL.map((w) => new THREE.Vector4(w.dx, w.dz, w.k, w.w)) }, uA: { value: SWELL.map((w) => new THREE.Vector2(w.A, w.ph)) },
    uH: { value: new THREE.Vector4(HERO.dx, HERO.dz, HERO.k, HERO.w) }, uH2: { value: new THREE.Vector4(HERO.A, HERO.chop / HERO.k, HERO.ph, 0) }, uHe: { value: new THREE.Vector4(HERO.cx, HERO.cz, HERO.SA, HERO.SC) },
    uAsh: { value: new THREE.Vector4(0, 0, 0, 0) }, uAshD: { value: new THREE.Vector2(SHIP_LEN * 1.45 / 2, SHIP_BEAM * 1.45 / 2) } };
  const m = new THREE.ShaderMaterial({ uniforms: U, side: THREE.FrontSide,
    vertexShader: /* glsl */`
      uniform float uTime; uniform vec4 uW[${NW}]; uniform vec2 uA[${NW}]; uniform vec4 uH, uH2, uHe;
      varying vec3 vW; varying vec3 vN; varying float vH;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0); vec2 x0 = wp.xz; vec3 P = vec3(x0.x, 0.0, x0.y); float nx = 0.0, ny = 1.0, nz = 0.0;
        for (int i = 0; i < ${NW}; i++) { vec4 W = uW[i]; float A = uA[i].x; float th = W.z * dot(W.xy, x0) - W.w * uTime + uA[i].y; float c = cos(th), s = sin(th); float q = ${CHOP.toFixed(4)} / (W.z * ${NW}.0);
          P.x += q * W.x * c; P.z += q * W.y * c; P.y += A * s; float wa = W.z * A; nx -= W.x * wa * c; nz -= W.y * wa * c; ny -= q * W.z * s; }
        { float tu = clamp((uTime - ${HERO.t0.toFixed(2)}) / ${(HERO.t1 - HERO.t0).toFixed(2)}, 0.0, 1.0); float et = 1.0 - tu * tu * (3.0 - 2.0 * tu);   /* the hero wave (layout.js HERO) */
          vec2 ax = x0 - uHe.xy; float al = dot(ax, uH.xy), cr = -ax.x * uH.y + ax.y * uH.x; float e = et * exp(-(al / uHe.z) * (al / uHe.z) - (cr / uHe.w) * (cr / uHe.w));
          if (e > 1e-4) { float th = uH.z * dot(uH.xy, x0) - uH.w * uTime + uH2.z; float c = cos(th), s = sin(th);
            P.x += e * uH2.y * uH.x * c; P.z += e * uH2.y * uH.y * c; P.y += e * uH2.x * s; float wa = e * uH.z * uH2.x; nx -= uH.x * wa * c; nz -= uH.y * wa * c; ny -= e * uH2.y * uH.z * s; } }
        vW = P; vN = normalize(vec3(nx, ny, nz)); vH = P.y; gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uKey; uniform float uFlash; uniform vec3 uFog; uniform float uFogD; uniform vec4 uAsh; uniform vec2 uAshD; varying vec3 vW; varying vec3 vN; varying float vH;
      void main() {
        vec3 V = normalize(cameraPosition - vW); vec3 N = normalize(vN); float fr = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 deep = vec3(0.035, 0.07, 0.08), sky = vec3(0.42, 0.48, 0.53) * (1.0 + 2.5 * uFlash);
        vec3 R = reflect(-V, N); float spec = pow(max(dot(R, uKey), 0.0), 80.0) * 2.0;
        float crest = smoothstep(1.2, 3.2, vH) * smoothstep(0.55, 0.85, N.y + 0.2);
        vec3 c = mix(deep, sky, fr) + spec * vec3(0.8, 0.85, 0.9) + crest * vec3(0.5, 0.55, 0.55);
        if (uAsh.w > 0.0) { vec2 d = vW.xz - uAsh.xy; float ch = cos(uAsh.z), sh = sin(uAsh.z); float lz = -(d.x * sh + d.y * ch), lx = d.x * ch - d.y * sh;   /* lz: along the bow */
          float hb = uAshD.y * sqrt(clamp(1.0 - pow(max(lz, 0.0) / uAshD.x, 2.0), 0.0, 1.0)) * (lz < 0.0 ? 1.0 - 0.15 * pow(-lz / uAshD.x, 4.0) : 1.0);
          float inside = smoothstep(2.5, -2.5, abs(lx) - hb) * smoothstep(uAshD.x + 2.0, uAshD.x - 2.0, abs(lz));
          c *= 1.0 - uAsh.w * inside; }   /* the risen ship's shadow under the surface (the animatic's stand-in for the ocean's) */
        float d = length(cameraPosition - vW); float f = 1.0 - exp(-uFogD * d); c = mix(c, uFog * (1.0 + 1.5 * uFlash), f);
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.userData.noBatch = true; mesh.name = 'blockingSea';
  mesh.onBeforeRender = (r, s, cam) => { mesh.position.set(cam.position.x, 0, cam.position.z); mesh.updateMatrixWorld(); };
  return { mesh, update(t, { flash = 0, fog, ash } = {}) { U.uTime.value = t; U.uFlash.value = flash; if (fog) { U.uFog.value.copy(fog.color); U.uFogD.value = fog.density; }
    if (ash) U.uAsh.value.set(ash.x, ash.z, ash.heading, ash.shadow); else U.uAsh.value.w = 0; } };
}

// ---------------------------------------------------------------- a galleon in blocks (bow toward -z, waterline at y 0)
const STD = (c, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.85, metalness: 0 }, o));
function textTex(lines, w = 1024, h = 512) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d'); x.fillStyle = '#8a8a86'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#151515'; x.textAlign = 'center'; x.textBaseline = 'middle';
  lines.forEach(([txt, px, y, maxW]) => { x.font = `700 ${px}px "DejaVu Sans", Arial`; x.fillText(txt, w / 2, y * h, maxW || w); });   /* maxW condenses to the real ink width */
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function blockingShip({ ash = false } = {}) {
  const g = new THREE.Group(); g.name = ash ? 'ashBlock' : 'shipBlock'; const L = SHIP_LEN, B = SHIP_BEAM, H = SHIP_MAST;
  const hullM = STD(ash ? 0x2a2a28 : 0x5a3a22), deckM = STD(ash ? 0x3a3936 : 0x8a6a48), sailM = STD(ash ? 0x7d7c78 : 0xd8ccb0, { side: THREE.DoubleSide }), spar = STD(0x3a2a1c), lamp = new THREE.MeshBasicMaterial({ color: 0xffb05a });
  // hull: a box with a pointed bow (extruded deck outline), a high stern castle and a forecastle
  // the deck outline in the shape's xy plane with the bow at +y; rotateX(-90) sends shape y to -z (bow forward) and the extrusion up
  const sh = new THREE.Shape(); sh.moveTo(-B / 2, -L / 2); sh.lineTo(B / 2, -L / 2); sh.lineTo(B / 2, L * 0.25); sh.quadraticCurveTo(B * 0.35, L * 0.48, 0, L * 0.56); sh.quadraticCurveTo(-B * 0.35, L * 0.48, -B / 2, L * 0.25); sh.lineTo(-B / 2, -L / 2);
  const hg = new THREE.ExtrudeGeometry(sh, { depth: 9.5, bevelEnabled: false }); hg.rotateX(-Math.PI / 2); hg.translate(0, -4.8, 0);
  hg.computeVertexNormals(); const hull = new THREE.Mesh(hg, hullM); g.add(hull);
  const castle = new THREE.Mesh(new THREE.BoxGeometry(B * 0.95, 6, L * 0.2), hullM); castle.position.set(0, 7.5, L * 0.4); g.add(castle);
  const fore = new THREE.Mesh(new THREE.BoxGeometry(B * 0.8, 3, L * 0.14), hullM); fore.position.set(0, 6, -L * 0.36); g.add(fore);
  for (let i = -1; i <= 1; i++) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), lamp); l.position.set(i * 2.8, 11.5, L * 0.5 + 0.3); g.add(l); }
  const gal = new THREE.Mesh(new THREE.BoxGeometry(B * 0.7, 2.2, 0.2), lamp); gal.position.set(0, 7.2, L * 0.5 + 0.12); g.add(gal);
  const bs = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 18, 8), spar); bs.rotation.x = Math.PI / 2 - 0.35; bs.position.set(0, 6.5, -L * 0.56 - 6); g.add(bs);
  // masts, yards, sails: fore, main, mizzen
  const masts = [[-14.5, 37.7], [-1.0, 44.1], [11.5, 28.5]];   /* the galleon's mast stations and trucks (galleon.js MASTS) */
  masts.forEach(([z, h], mi) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, h, 8), spar); m.position.set(0, h / 2, z); g.add(m);
    const tiers = mi === 2 ? 1 : 3;
    for (let k = 0; k < tiers; k++) {
      const y0 = 12 + k * (h - 14) / tiers, y1 = y0 + (h - 14) / tiers * 0.9; const w = (mi === 1 ? 2.1 : 1.8) * B * (1 - 0.18 * k) * (mi === 2 ? 0.6 : 1);
      const yard = new THREE.Mesh(new THREE.BoxGeometry(w * 1.05, 0.5, 0.5), spar); yard.position.set(0, y1, z); g.add(yard);
      let mat = sailM;
      /* both words on the fore topsail, as galleon.js pass 3b cuts them (LETTERS: ASHEN 11.0 x 3.6 m centred 24.8 m up, "by Claude.ai"
         7.6 x 1.7 m at 21.1 m, fleet units; this sail spans 20.1-26.8 m and 18.45 m: 1024 x 512 px) */
      if (ash && mi === 0 && k === 1) mat = STD(0xffffff, { map: textTex([['ASHEN', 374, 0.30, 613], ['by Claude.ai', 129, 0.85, 421]]), side: THREE.DoubleSide });
      const sg = new THREE.PlaneGeometry(w, (y1 - y0) * 0.95, 8, 4); const p = sg.attributes.position;
      for (let v = 0; v < p.count; v++) { const sx = p.getX(v) / (w / 2), sy = p.getY(v) / ((y1 - y0) * 0.475); p.setZ(v, (1 - sx * sx) * (1 - 0.3 * sy * sy) * w * 0.09); }   /* bellied toward the bow once the plane is turned to face -z */
      sg.computeVertexNormals(); const s = new THREE.Mesh(sg, mat); s.position.set(0, (y0 + y1) / 2, z - 0.4); s.rotation.y = Math.PI; s.userData.sail = true; g.add(s);
    }
  });
  const pen = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 9), STD(0xa01818, { side: THREE.DoubleSide })); pen.rotation.z = Math.PI / 2; pen.position.set(0, H + 0.5, L * 0.02 + 4.5); pen.rotation.y = Math.PI / 2; g.add(pen);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.userData.dims = { length: L, beam: B, draft: 4.8, mastTop: H };
  g.userData.update = () => {};
  return g;
}

// ---------------------------------------------------------------- the albatross in blocks (beak toward -z, span 3.2 m)
export function blockingBird() {
  const g = new THREE.Group(); const w = STD(0xf2f2ee), d = STD(0x2e2a26);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.7, 6, 12), w); body.rotation.x = Math.PI / 2; g.add(body);
  for (const s of [-1, 1]) { const wing = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.04, 0.24), d); wing.position.set(s * 0.82, 0.05, 0.02); wing.rotation.z = s * 0.05; g.add(wing); }
  g.userData.update = () => {}; return g;
}

// ---------------------------------------------------------------- the storm sky in one gradient (and the lightning brightening it)
export function blockingSky() {
  const U = { uKey: { value: KEY_DIR.clone() }, uFlash: { value: 0 }, uFlashDir: { value: new THREE.Vector3(0, 0.3, -1) } };
  const m = new THREE.ShaderMaterial({ uniforms: U, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */`uniform vec3 uKey; uniform float uFlash; uniform vec3 uFlashDir; varying vec3 vD;
      void main(){ vec3 d = normalize(vD); float h = d.y; vec3 zen = vec3(0.10, 0.12, 0.14), hor = vec3(0.36, 0.42, 0.47);
        vec3 c = mix(hor, zen, smoothstep(-0.02, 0.5, h)); float br = pow(max(dot(d, uKey), 0.0), 6.0); c += vec3(0.5, 0.52, 0.55) * br * smoothstep(-0.05, 0.1, h);
        c += vec3(0.6, 0.7, 0.9) * uFlash * (0.25 + 1.5 * pow(max(dot(d, uFlashDir), 0.0), 4.0));
        if (h < 0.0) c = mix(c, hor * 0.6, smoothstep(0.0, -0.2, h)); gl_FragColor = vec4(c, 1.0); }` });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(30000, 48, 24), m); mesh.frustumCulled = false; mesh.renderOrder = -10; mesh.userData.noBatch = true; mesh.name = 'blockingSky';
  mesh.onBeforeRender = (r, s, cam) => { mesh.position.copy(cam.position); mesh.updateMatrixWorld(); };
  return { mesh, set({ flash = 0, flashDir } = {}) { U.uFlash.value = flash; if (flashDir) U.uFlashDir.value.copy(flashDir); } };
}
