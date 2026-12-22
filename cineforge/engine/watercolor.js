// CineForge — watercolor look (v17, FLOWER SEASON). A painted, hand-made look on top of the same 3D scene:
//
//  1. Paint shading (installPaintShading): Lambert lighting with a painter's two values - a broad lit wash, a soft
//     terminator and a gentle core shadow - instead of the physical cosine falloff. Warm sun + cool sky fill (hemisphere
//     light) gives warm lights and blue-violet shadows, the way a watercolourist mixes them. Patched once into three's
//     Lambert chunk (no per-material onBeforeCompile: FAILURE_MODES 69), so it only applies to MeshLambertMaterial.
//  2. Watercolor post (addWatercolor): two passes after the tone curve, in display space, before the grade:
//     a) WASH  - hand tremor (a low-frequency UV wobble) + a circular 8-sector Kuwahara filter: detail collapses into
//               flat washes with soft, slightly irregular borders (grass becomes strokes, leaves become blobs).
//     b) PIGMENT - edge darkening (pigment pools at the borders of a wash), turbulence (low-frequency mottling of
//               density), granulation (pigment settles in the paper's valleys, more in dark washes), a soft pigment line
//               where depth jumps (silhouettes), paper-white lifts, and cold-press paper (height field, embossed).
//               Colour changes follow Bousseau et al. 2006 (density d: C' = C - (C - C^2)(d - 1)), so darkening keeps
//               hue and saturates like real pigment instead of greying.
//     Paper and wobble are fixed to the frame (like a real sheet); a small 'boil' steps the noise every few frames so the
//     painting feels hand-made and alive without swimming.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

let installed = false;
export function installPaintShading({ lo = -0.12, hi = 0.32, core = 0.16 } = {}) {
  if (installed) return; installed = true;
  const C = THREE.ShaderChunk;
  const fn = `
float wcBand(float x){ // painter's values: broad lit wash, soft terminator, slight core falloff
  float lit = smoothstep(${lo.toFixed(3)}, ${hi.toFixed(3)}, x);
  return lit * (${(1 - core).toFixed(3)} + ${core.toFixed(3)} * clamp(x, 0.0, 1.0));
}
`;
  const src = C.lights_lambert_pars_fragment;
  if (!src.includes('dotNL = saturate( dot( geometryNormal, directLight.direction ) );')) { console.warn('watercolor: lambert chunk changed, paint shading not installed'); return; }
  C.lights_lambert_pars_fragment = fn + src.replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );', 'float dotNL = wcBand( dot( geometryNormal, directLight.direction ) );');
}

const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }';
const NOISE = /* glsl */`
float wh(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float wn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(wh(i),wh(i+vec2(1,0)),f.x),mix(wh(i+vec2(0,1)),wh(i+vec2(1,1)),f.x),f.y); }
float wfbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<5;i++){ s+=a*wn(p); p=p*2.03+vec2(17.1,9.7); a*=0.5; } return s; }
`;

export const WashShader = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uNear: { value: 0.05 }, uFar: { value: 3000 }, uRadius: { value: 5.0 }, uNearRadius: { value: -1 }, uNearZ: { value: new THREE.Vector2(2.5, 7) }, uFarRadius: { value: 0 }, uFarZ: { value: new THREE.Vector2(6, 80) }, uRes: { value: new THREE.Vector2(1920, 1080) }, uSharp: { value: 7.0 }, uWobble: { value: 1.6 }, uSeed: { value: 0 }, uLevels: { value: 5.0 }, uPost: { value: 0.0 } },
  vertexShader: VS,
  fragmentShader: /* glsl */`
    #include <packing>
    uniform sampler2D tDiffuse, tDepth; uniform vec2 uRes, uFarZ, uNearZ; uniform float uRadius, uNearRadius, uFarRadius, uSharp, uWobble, uSeed, uNear, uFar, uLevels, uPost; varying vec2 vUv;
    ${NOISE}
    void main(){
      float S = uRes.y / 1080.0;                         // everything is sized for 1080p and scales with the frame
      vec2 asp = vec2(uRes.x / uRes.y, 1.0);
      // hand tremor: the painted shapes wander off the 3D edges by ~1-2 px, at a few cycles per frame height
      vec2 q = vUv * asp * 9.0 + uSeed * 3.7;
      vec2 wob = vec2(wfbm(q) - 0.5, wfbm(q + 31.7) - 0.5) * 2.0 * uWobble * S / uRes;
      vec2 uv = vUv + wob;
      // circular 8-sector Kuwahara (smooth sector weights): the mean of the calmest neighbourhood wins
      const int NS = 40; const int K = 8;
      vec3 m[8]; vec3 s2[8]; float w[8];
      for (int k = 0; k < K; k++) { m[k] = vec3(0.0); s2[k] = vec3(0.0); w[k] = 0.0; }
      float zz = (uFarRadius > 0.0 || uNearRadius >= 0.0) ? -perspectiveDepthToViewZ(texture2D(tDepth, vUv).x, uNear, uFar) : 0.0;
      float R0 = uNearRadius >= 0.0 ? mix(uNearRadius, uRadius, smoothstep(uNearZ.x, uNearZ.y, zz)) : uRadius; // v18: a finer brush close to the lens (hair strands, faces)
      float R = mix(R0, max(uRadius, uFarRadius), smoothstep(uFarZ.x, uFarZ.y, zz)) * S; float rot = 0.0;
      vec3 c0 = texture2D(tDiffuse, uv).rgb;
      for (int i = 0; i < NS; i++) {
        float fi = float(i) + 0.5; float r = sqrt(fi / float(NS)) * R; float a = fi * 2.39996323 + rot;
        vec3 c = texture2D(tDiffuse, uv + vec2(cos(a), sin(a)) * r / uRes).rgb;
        float g = exp(-2.0 * (r * r) / (R * R + 1e-4));
        for (int k = 0; k < K; k++) {
          float d = cos(a - float(k) * 0.78539816); float wk = d > 0.0 ? d * d * d * d * g : 0.0;
          m[k] += c * wk; s2[k] += c * c * wk; w[k] += wk;
        }
      }
      vec3 acc = vec3(0.0); float aw = 0.0;
      for (int k = 0; k < K; k++) {
        vec3 mu = (m[k] + c0 * 0.15) / (w[k] + 0.15); vec3 v = abs((s2[k] + c0 * c0 * 0.15) / (w[k] + 0.15) - mu * mu);
        float sig = (v.r + v.g + v.b) * 255.0;           // variance in 8-bit units
        float al = 1.0 / (1.0 + pow(sig, uSharp * 0.125)); acc += mu * al; aw += al;
      }
      vec3 o = acc / max(aw, 1e-5);
      // wash tones: luminance steps softly between a few levels (a painter mixes 2-4 values per shape), hue unchanged
      if (uPost > 0.0) { float L = dot(o, vec3(0.299, 0.587, 0.114)); float x = L * uLevels; float f = fract(x); float q = (floor(x) + smoothstep(0.3, 0.7, f)) / uLevels;
        o *= mix(1.0, (q + 0.02) / (L + 0.02), uPost); }
      gl_FragColor = vec4(o, 1.0);
    }`,
};

export const PigmentShader = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null }, uRes: { value: new THREE.Vector2(1920, 1080) }, uNear: { value: 0.05 }, uFar: { value: 3000 },
    uEdge: { value: 0.55 }, uTurb: { value: 0.32 }, uGran: { value: 0.55 }, uLine: { value: 0.55 }, uPaper: { value: new THREE.Color(0.985, 0.968, 0.93) },
    uPaperK: { value: 1.0 }, uLift: { value: 0.12 }, uSeed: { value: 0 }, uAmount: { value: 1.0 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uBorder: { value: 0.0 },
  },
  vertexShader: VS,
  fragmentShader: /* glsl */`
    #include <packing>
    uniform sampler2D tDiffuse, tDepth; uniform vec2 uRes; uniform float uNear, uFar, uEdge, uTurb, uGran, uLine, uPaperK, uLift, uSeed, uAmount, uBorder;
    uniform vec3 uPaper, uTint; varying vec2 vUv;
    ${NOISE}
    float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
    float zlin(vec2 uv){ return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar); }
    // cold-press paper: lumpy cells (~3 px at 1080p) plus fine fibres, in frame pixels
    float paperH(vec2 px){ vec2 p = px / 3.2; float h = 0.55 * wn(p) + 0.25 * wn(p * 2.1 + 5.3) + 0.12 * wn(p * 4.3 + 1.9);
      h += 0.10 * wn(vec2(px.x * 0.06 + px.y * 0.9, px.y * 0.05) + 3.0) ; return h; }
    void main(){
      float S = uRes.y / 1080.0; vec2 px = vUv * uRes / S; vec2 e = vec2(1.0) / uRes;
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // ---- edge darkening: colour gradient of a slightly blurred image, so the pooled line has a soft width (~2-3 px)
      float d1 = 2.2 * S; vec3 cx1 = texture2D(tDiffuse, vUv + vec2(d1, 0.0) * e).rgb, cx0 = texture2D(tDiffuse, vUv - vec2(d1, 0.0) * e).rgb;
      vec3 cy1 = texture2D(tDiffuse, vUv + vec2(0.0, d1) * e).rgb, cy0 = texture2D(tDiffuse, vUv - vec2(0.0, d1) * e).rgb;
      vec3 gx = cx1 - cx0, gy = cy1 - cy0; float grad = sqrt(dot(gx, gx) + dot(gy, gy));
      vec3 mean = (cx1 + cx0 + cy1 + cy0) * 0.25;
      float darker = smoothstep(-0.02, 0.06, lum(mean) - lum(c));   // the darker side of a border holds the pooled pigment
      float edge = smoothstep(0.035, 0.32, grad) * (0.45 + 0.55 * darker);
      // ---- silhouettes: a soft pigment line where depth jumps (relative), wobbly in strength like a brush
      float z0 = zlin(vUv); float dz = 0.0; float d2 = 1.4 * S;
      dz = max(dz, abs(zlin(vUv + vec2(d2, 0.0) * e) - z0)); dz = max(dz, abs(zlin(vUv - vec2(d2, 0.0) * e) - z0));
      dz = max(dz, abs(zlin(vUv + vec2(0.0, d2) * e) - z0)); dz = max(dz, abs(zlin(vUv - vec2(0.0, d2) * e) - z0));
      float sky = step(uFar * 0.9, z0);
      float line = smoothstep(0.04, 0.16, dz / max(z0, 1e-3)) * (0.55 + 0.45 * wn(px * 0.035 + uSeed)) * (1.0 - sky * 0.7);
      // ---- turbulence and granulation
      vec2 q = vUv * vec2(uRes.x / uRes.y, 1.0);
      float turb = wfbm(q * 3.0 + uSeed * 1.3) - 0.5 + 0.5 * (wfbm(q * 9.0 - uSeed) - 0.5);
      float h = paperH(px + uSeed * 13.0);
      float L = lum(c);
      float gran = (h - 0.5) * (0.35 + 0.65 * (1.0 - L));
      float dens = 1.0 + uAmount * (uEdge * edge + uTurb * turb + uGran * gran + uLine * line);
      // paper-white lifts: the lightest washes thin out to the paper (soft highlights, like lifted pigment)
      c = mix(c, vec3(1.0), uLift * smoothstep(0.78, 0.98, L));
      c = clamp(c, 0.0, 1.0);
      c = c - (c - c * c) * (dens - 1.0);               // Bousseau: hue-preserving pigment density
      c *= mix(vec3(1.0), c, clamp(line * uLine * 0.6, 0.0, 1.0)); // the line is the same hue, deeper
      // ---- paper: colour, embossed tooth (light from the top left), fibres
      float hx = paperH(px + vec2(1.0, 0.0) + uSeed * 13.0) - h, hy = paperH(px + vec2(0.0, 1.0) + uSeed * 13.0) - h;
      float emb = 1.0 + uPaperK * (-hx * 0.55 + hy * 0.55) * 0.35;
      c *= uPaper * uTint * emb * (1.0 - uPaperK * 0.03 * (1.0 - h));
      if (uBorder > 0.0) { vec2 pp = vUv * uRes / S; vec2 R2 = uRes / S; float dE = min(min(pp.x, R2.x - pp.x), min(pp.y, R2.y - pp.y));
        float rag = (wfbm(pp * 0.012 + uSeed) - 0.5) * uBorder * 1.1 + (wn(pp * 0.08) - 0.5) * 6.0;
        float m = smoothstep(uBorder * 0.35, uBorder, dE + rag); float pool = smoothstep(uBorder * 0.35, uBorder * 0.6, dE + rag) * (1.0 - smoothstep(uBorder * 0.6, uBorder * 1.1, dE + rag));
        c = mix(uPaper * emb, c * (1.0 - 0.12 * pool), m); }
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

// addWatercolor(stage, opts) -> { wash, pigment, set(params) } — inserts the two passes before the grade.
export function addWatercolor(stage, { radius = 5, sharp = 7, wobble = 1.6 } = {}) {
  const wash = new ShaderPass(WashShader); const pigment = new ShaderPass(PigmentShader);
  for (const p of [wash, pigment]) { p.material.depthTest = false; p.material.depthWrite = false; p.uniforms.uRes.value.set(stage.width, stage.height); }
  wash.uniforms.uRadius.value = radius; wash.uniforms.uSharp.value = sharp; wash.uniforms.uWobble.value = wobble;
  const passes = stage.composer.passes; const gi = passes.indexOf(stage.grade);
  passes.splice(gi, 0, wash, pigment);
  stage.wc = { wash, pigment };
  // the pigment pass needs the scene depth (silhouette lines): bind it every post() call
  const post = stage.post.bind(stage);
  stage.post = (src) => { for (const U of [pigment.uniforms, wash.uniforms]) { U.tDepth.value = stage.sceneRT.depthTexture; U.uNear.value = stage.camera.near; U.uFar.value = stage.camera.far; } post(src); };
  stage.setWatercolor = (o = {}) => {
    const W = wash.uniforms, P = pigment.uniforms;
    if (o.radius != null) W.uRadius.value = o.radius; if (o.nearRadius != null) W.uNearRadius.value = o.nearRadius; if (o.nearZ) W.uNearZ.value.set(...o.nearZ); if (o.farRadius != null) W.uFarRadius.value = o.farRadius; if (o.farZ) W.uFarZ.value.set(...o.farZ); if (o.sharp != null) W.uSharp.value = o.sharp; if (o.wobble != null) W.uWobble.value = o.wobble;
    if (o.seed != null) { W.uSeed.value = o.seed; P.uSeed.value = o.seed; }
    for (const [k, u] of [['edge', 'uEdge'], ['turb', 'uTurb'], ['gran', 'uGran'], ['line', 'uLine'], ['paperK', 'uPaperK'], ['lift', 'uLift'], ['amount', 'uAmount'], ['border', 'uBorder']]) if (o[k] != null) P[u].value = o[k];
    if (o.levels != null) W.uLevels.value = o.levels; if (o.post != null) W.uPost.value = o.post;
    if (o.paper) P.uPaper.value.setRGB(...o.paper); if (o.tint) P.uTint.value.set(...o.tint);
    wash.enabled = pigment.enabled = o.enabled !== false;
  };
  return stage.wc;
}

// A paint material: Lambert (paint shading applies), optional vertex colours and map, no specular. side: DoubleSide for cloth.
export function paint(color, { map = null, vertexColors = false, side = THREE.FrontSide, emissive = 0, emissiveIntensity = 1, transparent = false, opacity = 1, fog = true } = {}) {
  const m = new THREE.MeshLambertMaterial({ color, map, vertexColors, side, emissive, emissiveIntensity, transparent, opacity, fog });
  m.userData.paint = true; return m;
}
