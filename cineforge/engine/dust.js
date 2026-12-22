// CineForge dust: individually modelled motes (flakes, fibres, clumps), instanced, drifting on per-mote currents with a slow
// settle, lit by the same light list as the air pass (spots, tubes, points) with a forward-scattering phase, so they glow in
// shafts and beams and vanish in shadow. They write depth, so depth of field blurs near motes into soft discs.
import * as THREE from 'three';
import { rng, TAU } from './math.js';

function flakeGeo(r) { // irregular thin flake: a jittered polygon, slightly cupped
  const n = 7, pos = [0, 0, 0.04], idx = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU + (r() - 0.5) * 0.5, rad = 0.55 + 0.45 * r(); pos.push(Math.cos(a) * rad, Math.sin(a) * rad * (0.55 + 0.4 * r()), (r() - 0.5) * 0.12); }
  for (let i = 0; i < n; i++) idx.push(0, 1 + i, 1 + ((i + 1) % n));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function fibreGeo(r) { // a short curled textile fibre
  const pts = []; let p = new THREE.Vector3(-0.5, 0, 0), d = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i <= 8; i++) { pts.push(p.clone()); d.applyAxisAngle(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), (r() - 0.5) * 0.9).normalize(); p.addScaledVector(d, 1 / 8); }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.035, 4, false);
}
function clumpGeo(r) { // a lumpy mineral/skin flake clump
  const g = new THREE.IcosahedronGeometry(0.5, 1); const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(P, i); v.multiplyScalar(0.7 + 0.45 * r()); P.setXYZ(i, v.x, v.y * 0.8, v.z); }
  g.computeVertexNormals(); return g;
}

const vert = /* glsl */`
  attribute vec4 aBase; // xyz base position, w seed
  uniform float uTime, uNear; uniform vec3 uMin, uMax, uWind; uniform float uSize;
  varying vec3 vN, vW; varying float vSeed;
  mat3 rot(vec3 a){ vec3 s=sin(a), c=cos(a); return mat3(c.y*c.z, c.y*s.z, -s.y, s.x*s.y*c.z-c.x*s.z, s.x*s.y*s.z+c.x*c.z, s.x*c.y, c.x*s.y*c.z+s.x*s.z, c.x*s.y*s.z-s.x*c.z, c.x*c.y); }
  void main(){
    float sd = aBase.w; vSeed = sd;
    vec3 ph = vec3(sd*61.7, sd*13.1, sd*37.9);
    // drift: two octaves of slow swirl + wind + settling, wrapped inside the box so the density holds
    vec3 d = vec3(sin(uTime*0.21+ph.x)+0.5*sin(uTime*0.53+ph.y*1.7), 0.6*sin(uTime*0.17+ph.z)+0.3*sin(uTime*0.41+ph.x), sin(uTime*0.19+ph.y)+0.5*sin(uTime*0.47+ph.z*1.3))*0.09
            + uWind*uTime + vec3(0.0, -0.012*(0.5+fract(sd*7.3)), 0.0)*uTime;
    vec3 size = uMax-uMin; vec3 p = mod(aBase.xyz + d - uMin, size) + uMin;
    float sc = uSize * (0.35 + 1.3*pow(fract(sd*91.3), 2.0));
    mat3 R = rot(vec3(sd*17.0 + uTime*(0.6+fract(sd*3.1)*1.4), sd*29.0 + uTime*0.7*fract(sd*5.7), sd*11.0));
    vec3 lp = R * (position * sc);
    // near cull: a mote within ~0.4 m of the lens is out of focus and, drawn sharp, fills the frame (overdraw that
    // timed out the GPU on shots whose camera sits in a hot cloud). Shrink it to nothing over [uNear, 1.8*uNear].
    vec3 wc = (modelMatrix * vec4(p, 1.0)).xyz; float nk = smoothstep(uNear, uNear*1.8, distance(wc, cameraPosition));
    vec4 w = modelMatrix * vec4(p + lp*nk, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * (R * normal));
    gl_Position = nk <= 0.0 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * viewMatrix * w;
  }`;
const frag = (MAXL) => /* glsl */`
  uniform vec3 uLPos[${MAXL}], uLDir[${MAXL}], uLCol[${MAXL}]; uniform vec4 uLPar[${MAXL}]; uniform int uCount;
  uniform float uGain, uG; uniform vec3 uAlbedo, uAmbient;
  varying vec3 vN, vW; varying float vSeed;
  float hg(float c){ float g=uG; return (1.0-g*g)/(12.566*pow(1.0+g*g-2.0*g*c,1.5)); }
  void main(){
    vec3 V = normalize(cameraPosition - vW); vec3 N = normalize(vN); if (dot(N, V) < 0.0) N = -N;
    vec3 acc = vec3(0.0);
    for (int i=0;i<${MAXL};i++){ if(i>=uCount) break; vec4 P=uLPar[i]; float type=P.w; vec3 v; float k=1.0;
      if(type>1.5){ vec3 d=uLDir[i]; float s=clamp(dot(vW-uLPos[i],d),0.0,P.z); v=vW-(uLPos[i]+d*s); float dl=length(v)+1e-4; k=smoothstep(-0.15,0.55,-v.y/dl)/(1.0+dl*dl*P.x); }
      else { v=vW-uLPos[i]; float dl=length(v)+1e-4; vec3 dn=v/dl; if(type>0.5){ k=smoothstep(P.x,P.y,dot(dn,uLDir[i])); } k*=1.0/(1.0+dl*dl*(type>0.5?0.08:P.x))*(1.0-smoothstep(P.z*0.6,P.z,dl)); }
      vec3 L = -normalize(v); float scat = hg(dot(-L, -V) * -1.0); // forward scatter toward the eye
      float diff = 0.35 + 0.65*abs(dot(N, L)); float glint = pow(max(dot(N, normalize(L + V)), 0.0), 60.0) * 6.0 * step(0.6, fract(vSeed*13.7));
      acc += uLCol[i] * k * (scat * 4.0 + diff * 0.15 + glint);
    }
    vec3 c = uAlbedo * (acc * uGain + uAmbient);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function buildDust({ count = 24000, min = [-3, 0.05, -4], max = [5.5, 3.3, 7.5], hot = [], hotShare = 0.45, seed = 7, size = 0.0009, near = 0.4, airUniforms, maxLights = 16 } = {}) {
  const r = rng(seed); const group = new THREE.Group(); group.name = 'dust';
  const U = { uTime: { value: 0 }, uMin: { value: new THREE.Vector3(...min) }, uMax: { value: new THREE.Vector3(...max) }, uWind: { value: new THREE.Vector3(0.012, 0.0, 0.006) },
    uSize: { value: size }, uNear: { value: near }, uGain: { value: 0.012 }, uG: { value: 0.72 }, uAlbedo: { value: new THREE.Color(0.85, 0.82, 0.76) }, uAmbient: { value: new THREE.Color(0.0, 0.0, 0.0) },
    uLPos: airUniforms.uLPos, uLDir: airUniforms.uLDir, uLCol: airUniforms.uLCol, uLPar: airUniforms.uLPar, uCount: airUniforms.uCount };
  const material = new THREE.ShaderMaterial({ uniforms: U, vertexShader: vert, fragmentShader: frag(maxLights), blending: THREE.AdditiveBlending, depthWrite: true, side: THREE.DoubleSide });
  const kinds = [[flakeGeo, 0.45, 1.0], [fibreGeo, 0.25, 2.2], [clumpGeo, 0.3, 0.6]]; // [geometry, share, size multiplier]
  for (const [make, share, mul] of kinds) {
    const geo = make(rng(seed * 31 + Math.round(share * 100))); const n = Math.round(count * share);
    const ib = new THREE.InstancedBufferGeometry().copy(geo); ib.instanceCount = n; const base = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { let p;
      if (hot.length && r() < hotShare) { const h = hot[Math.floor(r() * hot.length)]; const u = r(), v = r(), w = Math.cbrt(r()) * h.r; const th = TAU * u, ph = Math.acos(2 * v - 1);
        p = [h.c[0] + w * Math.sin(ph) * Math.cos(th), h.c[1] + w * Math.cos(ph) * 0.6, h.c[2] + w * Math.sin(ph) * Math.sin(th)]; } // denser where the lens passes
      else p = [min[0] + r() * (max[0] - min[0]), min[1] + r() * (max[1] - min[1]), min[2] + r() * (max[2] - min[2])];
      base.set([p[0], p[1], p[2], r()], i * 4); }
    ib.setAttribute('aBase', new THREE.InstancedBufferAttribute(base, 4));
    const m = material.clone(); m.uniforms = Object.assign({}, U, { uSize: { value: size * mul } }); // shared light/time uniforms, own size
    const mesh = new THREE.Mesh(ib, m); mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.userData.noWear = true; group.add(mesh);
  }
  group.userData = { U, setTime: (t) => (U.uTime.value = t), setGain: (g) => (U.uGain.value = g) };
  return group;
}
