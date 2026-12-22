// CineForge — wear: one shader injection that breaks the factory-new perfection of every standard/physical material.
// World-space fBm varies roughness (smudges, polish lanes, handling), upward-facing surfaces collect a little dust
// (lighter, rougher, less metallic). Glass, emissive-mapped and transparent materials are left alone.
// Fable's v4 review: "uniform roughness is the single strongest built-in-software cue".
import * as THREE from 'three';

// one 256x256 tiling noise texture (R: coarse, G: fine, B: dust patches) replaces per-pixel procedural fBm:
// two texture fetches instead of ~70 hash evaluations per fragment (SwiftShader renders on the CPU)
let NOISE_TEX = null;
function noiseTex() {
  if (NOISE_TEX) return NOISE_TEX;
  const N = 256, data = new Uint8Array(N * N * 4);
  const lat = (f, seed) => { const g = []; for (let i = 0; i < f * f; i++) g.push(Math.abs(Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453) % 1); return (x, y) => { const X = x * f, Y = y * f; const i = Math.floor(X), j = Math.floor(Y); const u = X - i, v = Y - j; const s = (t) => t * t * (3 - 2 * t);
    const at = (a, b) => g[((b % f + f) % f) * f + ((a % f + f) % f)]; const a0 = at(i, j) + (at(i + 1, j) - at(i, j)) * s(u), a1 = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * s(u); return a0 + (a1 - a0) * s(v); }; };
  const o = [lat(4, 1), lat(8, 2), lat(16, 3), lat(32, 4), lat(64, 5), lat(12, 6), lat(24, 7)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N, v = y / N, k = (y * N + x) * 4;
    data[k] = 255 * (0.5 * o[0](u, v) + 0.3 * o[1](u, v) + 0.2 * o[2](u, v)); data[k + 1] = 255 * (0.6 * o[3](u, v) + 0.4 * o[4](u, v)); data[k + 2] = 255 * (0.6 * o[5](u, v) + 0.4 * o[6](u, v)); data[k + 3] = 255; }
  NOISE_TEX = new THREE.DataTexture(data, N, N, THREE.RGBAFormat); NOISE_TEX.wrapS = NOISE_TEX.wrapT = THREE.RepeatWrapping; NOISE_TEX.magFilter = THREE.LinearFilter; NOISE_TEX.minFilter = THREE.LinearMipmapLinearFilter; NOISE_TEX.generateMipmaps = true; NOISE_TEX.needsUpdate = true;
  return NOISE_TEX;
}
const NOISE = `uniform sampler2D tWear;
vec4 wearN(vec3 p, float f){ return texture2D(tWear, (p.xz + p.y * vec2(0.731, 0.417)) * f); }
`;

// v5 grime: road film / oil grime that builds up towards the ground (world y0 = full, y1 = none), broken into
// vertical run-off streaks; it sits on top of the clear coat (kills the coat's gloss) and is never metallic.
export function applyWear(root, { scale = 1, rough = 0.08, dust = 0.05, dustColor = 0x7d786f, grime = 0, grimeColor = 0x5a5247, grimeY = [0.3, 0.95], skip = () => false } = {}) {
  root.traverse((o) => {
    if (!o.isMesh || skip(o)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || !m.isMeshStandardMaterial || m.userData.wear || m.userData.noWear) continue;
      if (m.transparent || m.transmission > 0 || m.emissiveMap || m.blending !== THREE.NormalBlending) continue;
      m.userData.wear = true; m.userData.wearSig = JSON.stringify([scale, rough, dust, dustColor, grime, grimeColor, grimeY]); // v14: batching shares materials only with an identical wear
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        if (prev) prev(sh, r);
        const metal = m.metalness > 0.5, polished = m.roughness < 0.2; sh.uniforms.uGrime = { value: grime * (m.userData.grimeK ?? 1) }; sh.uniforms.uGrimeC = { value: new THREE.Color(grimeColor) }; sh.uniforms.uGrimeY = { value: new THREE.Vector2(grimeY[0], grimeY[1]) }; sh.uniforms.uWearS = { value: scale }; sh.uniforms.uWearR = { value: rough * (polished ? 0.4 : 1) }; sh.uniforms.uDust = { value: dust * (metal ? 0.3 : 1) }; sh.uniforms.uDustC = { value: new THREE.Color(dustColor) }; sh.uniforms.tWear = { value: noiseTex() };
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;')
          .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWNrm = normalize(mat3(modelMatrix) * objectNormal);');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm; uniform float uWearS, uWearR, uDust; uniform vec3 uDustC; uniform float uGrime; uniform vec3 uGrimeC; uniform vec2 uGrimeY;\n' + NOISE)
          .replace('#include <color_fragment>', '#include <color_fragment>\n  float wGrime = 0.0; if (uGrime > 0.0) { float st = texture2D(tWear, vec2((vWPos.z + vWPos.x) * 0.9, vWPos.y * 0.12)).r; float lo = texture2D(tWear, vWPos.xz * 0.21 + vWPos.y * 0.11).b; wGrime = uGrime * (1.0 - smoothstep(uGrimeY.x, uGrimeY.y, vWPos.y + (lo - 0.5) * 0.25 - (st - 0.5) * 0.22)) * (0.55 + 0.45 * st); diffuseColor.rgb = mix(diffuseColor.rgb, uGrimeC, wGrime); }\n  float wDust = 0.0; { vec3 wp = vWPos * uWearS; wDust = uDust * smoothstep(0.5, 0.95, vWNrm.y) * smoothstep(0.35, 0.75, wearN(wp, 0.9).b); diffuseColor.rgb = mix(diffuseColor.rgb, uDustC, wDust); }')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  { vec3 wp = vWPos * uWearS; vec4 c4 = wearN(wp, 0.35), f4 = wearN(wp.zyx, 3.1); float n = c4.r * 0.65 + f4.g * 0.35; roughnessFactor = clamp(roughnessFactor + uWearR * (n - 0.5) * 2.0, 0.03, 1.0); roughnessFactor = mix(roughnessFactor, 0.92, wDust); }')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = mix(metalnessFactor, 0.0, max(wDust, wGrime)); roughnessFactor = mix(roughnessFactor, 0.88, wGrime);')
          .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  #ifdef USE_CLEARCOAT\n  material.clearcoat *= 1.0 - 0.9 * wGrime; material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.55, wGrime);\n  #endif');
      };
      const key = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
      m.customProgramCacheKey = () => key() + '|wear3';
      m.needsUpdate = true;
    }
  });
}

// soft radial contact decal (tyre on concrete, heel on a mat): multiply-dark, no depth write
export function contactDecal(w, h, { opacity = 0.8, core = 0.15 } = {}) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 2, 64, 64, 63); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(core, 'rgba(0,0,0,0.9)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 3; m.userData.noWear = true; return m;
}
