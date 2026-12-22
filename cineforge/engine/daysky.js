// CineForge — day sky (v17, FLOWER SEASON): a camera-centred dome drawn behind everything (like sky.js), for daylight.
//  - gradient: zenith -> horizon haze, warmer toward the sun, a soft sun disc with a wide glow
//  - clouds: a cloud layer projected onto a plane overhead, fbm shapes drifting with the wind, lit from the sun (bright
//    rims, blue-grey bellies). Animatable per frame: coverage (clear -> overcast), darkness, drift, and `part`: a clearing
//    that opens around the sun (the clouds draw apart and let the sun through).
// Painted for the watercolour pass: soft-edged shapes, few values, no fine detail it would only smear.
import * as THREE from 'three';

const VS = /* glsl */`varying vec3 vDir; void main(){ vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const FS = /* glsl */`
uniform vec3 uZenith, uHorizon, uSunCol, uCloudLit, uCloudShade, uSunDir; uniform float uTime, uCover, uDark, uPart, uSunSize, uGlow, uExposure, uSoft; uniform vec2 uDrift;
varying vec3 vDir;
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * n2(p); p = p * 2.02 + vec2(3.1, 1.7); a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir); float el = d.y; float sd = max(dot(d, uSunDir), 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(smoothstep(-0.02, 0.85, el), 0.7));
  col = mix(col, uHorizon * 1.04, exp(-max(el, 0.0) * 9.0) * 0.6);                    // haze band on the horizon
  col += uSunCol * (pow(sd, 6.0) * 0.18 + pow(sd, 48.0) * 0.35) * uGlow;               // glow round the sun
  float disc = smoothstep(cos(uSunSize * 2.6), cos(uSunSize * 0.4), sd);                 // soft-edged: a hard rim reads as a moon (FAILURE_MODES 150)
  // clouds on a plane overhead: q = d.xz / d.y (perspective toward the horizon)
  float cl = 0.0; vec3 cc = vec3(0.0);
  if (el > 0.0) {
    vec2 q = d.xz / (el + 0.12) * 1.15 + uDrift;
    float n = fbm(q * 0.55) * 0.65 + fbm(q * 1.4 + 7.3) * 0.35;
    float cov = uCover; vec2 sq = uSunDir.xz / (uSunDir.y + 0.12) * 1.15 + uDrift;     // the clearing travels with the sun's point on the plane
    float ds = length((q - uDrift) - (sq - uDrift)); cov -= uPart * (1.0 - smoothstep(0.4, 2.8, ds)) * 1.7; /* v19b: once it parts it STAYS open round the sun (FAILURE_MODES 150) */
    cl = smoothstep(1.0 - cov, 1.0 - cov + uSoft, n) * smoothstep(0.0, 0.12, el);
    float thick = smoothstep(1.0 - cov, 1.25 - cov * 0.5, n);
    // light: bright where thin and toward the sun (silver lining), grey-blue bellies where thick
    float lit = clamp(0.55 + 0.45 * pow(sd, 3.0) - thick * 0.55, 0.0, 1.0);
    cc = mix(uCloudShade, uCloudLit, lit) * (1.0 - uDark * (0.35 + 0.4 * thick) * (1.0 - 0.6 * uPart));
    cc += uSunCol * pow(sd, 10.0) * (1.0 - thick) * (0.4 + 0.9 * uPart);                  // rims light up near the sun, brighter as it breaks through                                  // rims light up near the sun
  }
  col = mix(col, cc, cl);
  float sunVis = 1.0 - cl * 0.92;
  // v19b: no disc with an edge against grey cloud (a moon, Fable B8): a burning core that melts into a wide warm halo, stronger as it breaks
  col += mix(uSunCol, vec3(1.0, 0.86, 0.6), 0.35) * (disc * 1.1 + pow(sd, 700.0) * 1.4 + pow(sd, 120.0) * 0.7) * sunVis + vec3(1.0, 0.82, 0.55) * (pow(sd, 30.0) * 0.35 + pow(sd, 9.0) * 0.12 * uPart) * sunVis;
  col *= 1.0 - uDark * 0.32 * (1.0 - 0.9 * uPart * (1.0 - cl));
  // the break in the clouds is the brightest thing in the sky: pale warm blue round the sun and a wide halo that burns out
  col = mix(col, mix(uHorizon, vec3(1.0, 0.97, 0.9), 0.55), uPart * pow(sd, 3.0) * 0.75 * (1.0 - cl));
  col += uSunCol * (pow(sd, 14.0) * 0.9 + pow(sd, 90.0) * 1.2) * uPart * sunVis;
  gl_FragColor = vec4(col * uExposure, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function daySky({ zenith = [0.28, 0.5, 0.86], horizon = [0.78, 0.86, 0.94], sunCol = [1.0, 0.93, 0.78], cloudLit = [1.0, 0.99, 0.97], cloudShade = [0.62, 0.68, 0.8],
  sunDir = [-0.35, 0.6, 0.72], sunSize = 0.03, glow = 1, cover = 0.42, soft = 0.12, radius = 4000 } = {}) {
  const U = { uZenith: { value: new THREE.Vector3(...zenith) }, uHorizon: { value: new THREE.Vector3(...horizon) }, uSunCol: { value: new THREE.Vector3(...sunCol) },
    uCloudLit: { value: new THREE.Vector3(...cloudLit) }, uCloudShade: { value: new THREE.Vector3(...cloudShade) }, uSunDir: { value: new THREE.Vector3(...sunDir).normalize() },
    uTime: { value: 0 }, uCover: { value: cover }, uDark: { value: 0 }, uPart: { value: 0 }, uSunSize: { value: sunSize }, uGlow: { value: glow }, uExposure: { value: 1 }, uSoft: { value: soft }, uDrift: { value: new THREE.Vector2() } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: FS, side: THREE.BackSide, depthWrite: false, fog: false });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat); dome.frustumCulled = false; dome.renderOrder = -10; dome.userData.noBatch = true; dome.name = 'daySky';
  dome.onBeforeRender = (r, s, cam) => { dome.position.copy(cam.position); dome.updateMatrixWorld(); };
  // set({ cover, dark, part, drift:[x,z], sunDir:[...], exposure })
  dome.userData.set = (o) => { if (o.cover != null) U.uCover.value = o.cover; if (o.dark != null) U.uDark.value = o.dark; if (o.part != null) U.uPart.value = o.part; if (o.drift) U.uDrift.value.set(...o.drift);
    if (o.sunDir) U.uSunDir.value.set(...o.sunDir).normalize(); if (o.exposure != null) U.uExposure.value = o.exposure; if (o.glow != null) U.uGlow.value = o.glow; };
  dome.userData.uniforms = U; return dome;
}
