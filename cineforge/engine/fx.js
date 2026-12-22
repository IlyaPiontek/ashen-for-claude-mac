// CineForge — effects: stateless particles, streak sprites, electric arcs, energy pulses, flame volumes.
// All effects are pure functions of time, so any frame renders identically in isolation.
import * as THREE from 'three';
import { rng, hash1, clamp, smoothstep, TAU } from './math.js';
import { tube } from './geometry.js';

export const GLSL_NOISE = /* glsl */`
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy; i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx; vec4 j=p-49.0*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_); vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw); vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3))); p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
float fbm(vec3 p){ float a=0.5,s=0.0; for(int i=0;i<4;i++){ s+=a*snoise(p); p*=2.03; a*=0.5; } return s; }
`;

// ---------------------------------------------------------------------------
// Sprites: instanced camera-facing quads that render round points OR streaks (head->tail).
export class Sprites extends THREE.Mesh {
  constructor(max = 1000, { blending = THREE.AdditiveBlending, falloff = 2.0, tailFade = 0.0, depthTest = true } = {}) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('corner', new THREE.Float32BufferAttribute([0, -1, 0, 1, 1, -1, 1, 1], 2));
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Array(12).fill(0), 3));
    g.setIndex([0, 2, 1, 2, 3, 1]);
    const head = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3); const tail = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    const size = new THREE.InstancedBufferAttribute(new Float32Array(max), 1); const color = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    [head, tail, size, color].forEach((a) => a.setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('head', head); g.setAttribute('tail', tail); g.setAttribute('size', size); g.setAttribute('color4', color);
    g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({
      uniforms: { uFalloff: { value: falloff }, uTailFade: { value: tailFade }, uGain: { value: 1 } },
      vertexShader: /* glsl */`
        attribute vec2 corner; attribute vec3 head; attribute vec3 tail; attribute float size; attribute vec4 color4;
        varying vec4 vC; varying vec3 vQ; // x along, y across, z length
        varying float vS;
        void main(){
          vec4 h = modelViewMatrix * vec4(head,1.0); vec4 t = modelViewMatrix * vec4(tail,1.0);
          vec2 d = t.xy - h.xy; float L = length(d); vec2 dir = L > 1e-7 ? d / L : vec2(1.0,0.0); vec2 perp = vec2(-dir.y, dir.x);
          vec3 p = mix(h.xyz, t.xyz, corner.x);
          float ext = (corner.x * 2.0 - 1.0) * size;
          p.xy += dir * ext + perp * corner.y * size;
          vQ = vec3(mix(0.0, L, corner.x) + ext, corner.y * size, L); vS = size; vC = color4;
          gl_Position = projectionMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform float uFalloff; uniform float uTailFade; uniform float uGain;
        varying vec4 vC; varying vec3 vQ; varying float vS;
        void main(){
          float ax = max(0.0, max(-vQ.x, vQ.x - vQ.z));
          float d = length(vec2(ax, vQ.y)) / vS;
          float a = pow(clamp(1.0 - d, 0.0, 1.0), uFalloff);
          float along = vQ.z > 1e-6 ? clamp(vQ.x / vQ.z, 0.0, 1.0) : 0.0;
          a *= mix(1.0, uTailFade, along);
          gl_FragColor = vec4(vC.rgb * uGain, vC.a * a);
          if (gl_FragColor.a < 0.002) discard;
        }`,
      transparent: true, depthWrite: false, depthTest, blending, toneMapped: false,
    });
    if (blending === THREE.AdditiveBlending) m.blending = THREE.CustomBlending, m.blendSrc = THREE.SrcAlphaFactor, m.blendDst = THREE.OneFactor;
    super(g, m); this.frustumCulled = false; this.max = max; this.n = 0; this.renderOrder = 10; this.castShadow = false; this.receiveShadow = false;
  }
  begin() { this.n = 0; return this; }
  push(hx, hy, hz, tx, ty, tz, size, r, g, b, a) {
    if (this.n >= this.max) return; const i = this.n++; const G = this.geometry.attributes;
    G.head.array.set([hx, hy, hz], i * 3); G.tail.array.set([tx, ty, tz], i * 3); G.size.array[i] = size; G.color4.array.set([r, g, b, a], i * 4);
  }
  end() { const G = this.geometry.attributes; ['head', 'tail', 'size', 'color4'].forEach((k) => { G[k].needsUpdate = true; }); this.geometry.instanceCount = this.n; this.visible = this.n > 0; }
}

// ---------------------------------------------------------------------------
// Stateless emitter: particle i is born at t0 + i/rate and its whole life is analytic.
// opts: { rate, count, t0, t1, life:[a,b], seed, spawn(r, i) -> {p:[x,y,z], v:[x,y,z]}, gravity:[x,y,z], drag, size(age01, r), color(age01, r)->[r,g,b,a], streak (seconds of trail) }
export class Emitter {
  constructor(sprites, opts) { this.s = sprites; this.o = Object.assign({ rate: 100, count: 200, t0: 0, t1: 1e9, life: [0.5, 1], seed: 1, gravity: [0, 0, 0], drag: 0, streak: 0 }, opts); }
  pos(p, v, g, k, age, out) {
    const f = k > 0 ? (1 - Math.exp(-k * age)) / k : age;
    const gf = k > 0 ? (age - f) / k : 0.5 * age * age; // gravity with drag (terminal velocity)
    out[0] = p[0] + v[0] * f + g[0] * gf; out[1] = p[1] + v[1] * f + g[1] * gf; out[2] = p[2] + v[2] * f + g[2] * gf; return out;
  }
  emit(t) {
    const o = this.o; const H = [0, 0, 0], T = [0, 0, 0];
    const iMax = Math.min(o.count, Math.floor((Math.min(t, o.t1) - o.t0) * o.rate) + 1);
    for (let i = Math.max(0, iMax - Math.ceil(o.life[1] * o.rate) - 2); i < iMax; i++) {
      const born = o.t0 + i / o.rate; const r = rng(o.seed * 7919 + i * 104729);
      const life = o.life[0] + (o.life[1] - o.life[0]) * r(); const age = t - born; if (age < 0 || age > life) continue;
      const sp = o.spawn(r, i); const a01 = age / life;
      this.pos(sp.p, sp.v, o.gravity, o.drag, age, H);
      if (o.streak > 0) this.pos(sp.p, sp.v, o.gravity, o.drag, Math.max(0, age - o.streak), T); else { T[0] = H[0]; T[1] = H[1]; T[2] = H[2]; }
      const c = o.color(a01, r, age); const s = o.size(a01, r, age);
      this.s.push(H[0], H[1], H[2], T[0], T[1], T[2], s, c[0], c[1], c[2], c[3]);
    }
  }
}

// ---------------------------------------------------------------------------
// Electric arc between two points, re-shaped deterministically per frame index.
export function arcPoints(a, b, frameSeed, { segs = 24, jitter = 0.18, branches = 2 } = {}) {
  const r = rng(frameSeed * 9973 + 17); const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const dir = B.clone().sub(A); const L = dir.length(); dir.normalize();
  const u = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
  const w = new THREE.Vector3().crossVectors(dir, u);
  // midpoint displacement in 2 perpendicular axes
  let off = [[0, 0], [0, 0]];
  let n = 1; while (n < segs) { const next = [off[0]]; for (let i = 0; i < off.length - 1; i++) { const m = [(off[i][0] + off[i + 1][0]) / 2 + r.gauss() * jitter * L / n, (off[i][1] + off[i + 1][1]) / 2 + r.gauss() * jitter * L / n]; next.push(m, off[i + 1]); } off = next; n *= 2; }
  const main = off.map((o, i) => { const t = i / (off.length - 1); const env = Math.sin(Math.PI * t); return A.clone().lerp(B, t).addScaledVector(u, o[0] * env).addScaledVector(w, o[1] * env); });
  const br = [];
  for (let k = 0; k < branches; k++) {
    const s = Math.floor(r.range(0.2, 0.7) * main.length); const len = Math.floor(r.range(3, 7)); let p = main[s].clone(); const pts = [p.clone()];
    const d = dir.clone().multiplyScalar(r.range(0.2, 0.6)).addScaledVector(u, r.gauss()).addScaledVector(w, r.gauss()).normalize();
    for (let i = 0; i < len; i++) { p = p.clone().addScaledVector(d, L * 0.06).addScaledVector(u, r.gauss() * L * 0.03).addScaledVector(w, r.gauss() * L * 0.03); pts.push(p); }
    br.push(pts);
  }
  return { main, branches: br };
}
export function drawArc(sprites, arc, { core = 0.002, glow = 0.012, color = [0.55, 0.75, 1.0], intensity = 1 } = {}) {
  const line = (pts, w, c, a) => { for (let i = 0; i < pts.length - 1; i++) { const p = pts[i], q = pts[i + 1]; sprites.push(p.x, p.y, p.z, q.x, q.y, q.z, w, c[0], c[1], c[2], a); } };
  line(arc.main, glow, color, 0.22 * intensity); line(arc.main, core * 2.5, [color[0] * 1.6, color[1] * 1.6, color[2] * 1.6], 0.6 * intensity); line(arc.main, core, [6, 6, 7], intensity);
  arc.branches.forEach((b) => { line(b, glow * 0.6, color, 0.15 * intensity); line(b, core * 0.7, [3, 3.5, 4], 0.7 * intensity); });
}

// ---------------------------------------------------------------------------
// Energy pulse running along a curve (e.g. ignition current through a wire).
export function pulseTube(curve, radius, { color = 0x66aaff, tubular = 400 } = {}) {
  const g = tube(curve, radius, { tubular, radial: 12, caps: false, normUV: true });
  const m = new THREE.ShaderMaterial({
    uniforms: { uHead: { value: -1 }, uLen: { value: 0.08 }, uColor: { value: new THREE.Color(color) }, uGain: { value: 6 }, uBase: { value: 0 } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform float uHead,uLen,uGain,uBase; uniform vec3 uColor; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ float d=uHead-vUv.x; float a = d>=0.0 ? exp(-d/uLen) : exp(d*14.0/uLen); a = a + uBase;
        float rim = 0.35 + 0.65*pow(1.0-abs(dot(vN,vV)),1.5);
        vec3 c = uColor*uGain*a*rim + vec3(1.0)*uGain*0.5*pow(max(0.0,a-0.6),3.0);
        gl_FragColor=vec4(c, clamp(a,0.0,1.0)); if(a<0.003) discard; }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 9; mesh.castShadow = false; return mesh;
}

// ---------------------------------------------------------------------------
// Flame volume: noise-displaced shell, clipped analytically to a cylinder chamber.
export function flameShell({ radius = 1, detail = 64, layer = 0 } = {}) {
  const g = new THREE.SphereGeometry(radius, detail, detail / 2);
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uSeed: { value: layer * 3.17 }, uHeat: { value: 1 }, uAlpha: { value: 1 }, uDisp: { value: 0.35 },
      uAxis: { value: new THREE.Vector3() }, uBore: { value: 1 }, uYmin: { value: -1e3 }, uYmax: { value: 1e3 }, uCut: { value: 1e3 }, uGain: { value: 3 },
    },
    vertexShader: GLSL_NOISE + `uniform float uTime,uSeed,uDisp; varying vec3 vW; varying vec3 vN; varying vec3 vV; varying float vNz;
      void main(){ vec3 p=position; float n=fbm(normalize(p)*1.6+vec3(0.0,-uTime*1.7,uSeed)+uTime*0.3); vNz=n; p+=normal*n*uDisp*length(position);
        vec4 w=modelMatrix*vec4(p,1.0); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); vV=normalize(cameraPosition-w.xyz); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: GLSL_NOISE + `uniform float uTime,uSeed,uHeat,uAlpha,uBore,uYmin,uYmax,uCut,uGain; uniform vec3 uAxis; varying vec3 vW; varying vec3 vN; varying vec3 vV; varying float vNz;
      vec3 ramp(float h){ // temperature ramp: dark red -> orange -> yellow -> white-blue core
        vec3 c=mix(vec3(0.35,0.03,0.0),vec3(1.0,0.32,0.03),smoothstep(0.0,0.35,h));
        c=mix(c,vec3(1.0,0.72,0.25),smoothstep(0.35,0.7,h)); c=mix(c,vec3(1.0,0.95,0.85),smoothstep(0.75,1.0,h)); return c; }
      void main(){
        vec2 rxz=vW.xz-uAxis.xz; if(length(rxz)>uBore||vW.y<uYmin||vW.y>uYmax||vW.z>uCut) discard;
        float f=pow(1.0-abs(dot(normalize(vN),normalize(vV))),1.2);
        float n=fbm(vW*6.0+vec3(0.0,-uTime*3.0,uSeed))*0.5+0.5;
        float h=clamp(uHeat*(0.55+0.6*n)-f*0.35,0.0,1.0);
        float a=uAlpha*(0.25+0.75*n)*(0.35+0.65*(1.0-f*0.6));
        gl_FragColor=vec4(ramp(h)*uGain*(0.4+h), a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
  });
  const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 8; mesh.castShadow = false; mesh.frustumCulled = false; return mesh;
}

// simple glow billboard
export function glowSprite(color = 0xffffff, size = 1, opacity = 1) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  s.scale.setScalar(size); s.renderOrder = 11; return s;
}
