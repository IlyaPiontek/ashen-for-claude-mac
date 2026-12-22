// CineForge — volumetric-looking FX (v15, SLAY RIDE): fire, smoke, explosions, burning wrecks, debris.
// Puffs are camera-facing quads shaded per pixel with animated simplex fbm: fire is a temperature ramp (additive), smoke
// is a lit, self-shadowed density (alpha, sorted back to front every render). Every puff is pushed towards the camera by
// most of its radius, so a puff that overlaps a wall is cut by the wall only where the wall is truly in front of it
// (no hard intersection lines), and puffs fade out before they fill the lens.
// Everything is stateless: explode(t) / burn(t) compute every particle from its birth parameters, so any frame renders
// alone (CLAUDE.md: evaluation is a pure function of time).
import * as THREE from 'three';
import { GLSL_NOISE } from './fx.js';
import { rng, clamp, smoothstep } from './math.js';

const VS = /* glsl */`
attribute vec2 corner; attribute vec4 aP; attribute vec4 aD; attribute vec4 aC;
varying vec2 vQ; varying vec4 vD; varying vec4 vC; varying float vFade;
uniform float uPush, uNear;
void main(){
  vec4 vp = modelViewMatrix * vec4(aP.xyz, 1.0); float s = aP.w; float dist = length(vp.xyz);
  float c = cos(aD.x), sn = sin(aD.x); vec2 q = vec2(c*corner.x - sn*corner.y, sn*corner.x + c*corner.y);
  vec3 toCam = -vp.xyz / max(dist, 1e-4); float push = min(s * uPush, max(dist - s * 0.35 - 0.06, 0.0));
  vp.xyz += toCam * push; vp.xy += q * s;
  vFade = smoothstep(s * 0.25, s * 1.1, dist) * (uNear > 0.0 ? smoothstep(uNear * 0.35, uNear, dist) : 1.0);  // never fill the lens (uNear: a shot can clear a bigger bubble round the camera)
  vQ = corner; vD = aD; vC = aC; gl_Position = projectionMatrix * vp;
}`;
const FS = /* glsl */`
uniform float uKind, uGain; uniform vec3 uLight; uniform vec3 uAmb;
varying vec2 vQ; varying vec4 vD; varying vec4 vC; varying float vFade;
${GLSL_NOISE}
float fbm3(vec3 p){ float a=0.5,s=0.0; for(int i=0;i<3;i++){ s+=a*snoise(p); p*=2.07; a*=0.5; } return s; }
vec3 ramp(float x){ // blackbody-ish: ember red -> orange -> yellow -> white
  vec3 c=mix(vec3(0.0),vec3(0.55,0.06,0.01),smoothstep(0.0,0.35,x)); c=mix(c,vec3(1.6,0.45,0.06),smoothstep(0.3,0.7,x));
  c=mix(c,vec3(3.2,1.7,0.5),smoothstep(0.65,1.05,x)); c=mix(c,vec3(5.0,4.2,3.2),smoothstep(1.0,1.5,x)); return c; }
void main(){
  float r=length(vQ); if(r>1.0) discard;
  float age=vD.y, seed=vD.z, heat=vD.w;
  vec3 np=vec3(vQ*1.35+seed*3.17, age*1.7+seed*1.3);
  float n=fbm3(np); float n2=snoise(np*2.6+9.1);
  float shape=1.0-smoothstep(0.25,1.0,r+n*0.42+n2*0.08);
  if(uKind<0.5){ // fire (additive)
    float tmp=clamp(shape*heat*(1.15+n*0.7),0.0,1.8);
    vec3 col=ramp(tmp)*vC.rgb; float a=shape*vC.a*vFade;
    gl_FragColor=vec4(col*a*uGain, 0.0); if(a<0.003) discard;
  } else { // smoke (alpha, premultiplied), lit from uLight with a fake sphere normal + noise gradient
    float dens=smoothstep(0.0,0.55,shape)*vC.a*vFade; if(dens<0.004) discard;
    vec3 nrm=normalize(vec3(vQ*0.9+vec3(n,n2,0.0).xy*0.6, sqrt(max(0.0,1.0-r*r))+0.2));
    float lit=0.35+0.65*clamp(dot(nrm,uLight)*0.5+0.5,0.0,1.0);
    vec3 col=vC.rgb*(uAmb+lit*0.6) + vec3(1.4,0.45,0.08)*heat*(0.6+0.4*n)*(1.0-r*0.5); // heat: glow from the fire inside
    gl_FragColor=vec4(col*dens, dens);
  }
}`;

export class Puffs extends THREE.Mesh {
  constructor(max = 2000, { kind = 'fire', push = 0.85, gain = 1 } = {}) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('corner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const k of ['aP', 'aD', 'aC']) { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); }
    g.instanceCount = 0;
    const fire = kind === 'fire';
    const m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, depthTest: true, toneMapped: false,
      uniforms: { uKind: { value: fire ? 0 : 1 }, uGain: { value: gain }, uPush: { value: push }, uNear: { value: 0 }, uLight: { value: new THREE.Vector3(0.3, 0.8, 0.5).normalize() }, uAmb: { value: new THREE.Vector3(0.05, 0.06, 0.08) } } });
    if (fire) { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneFactor; }
    else { m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; }
    super(g, m); this.max = max; this.n = 0; this.frustumCulled = false; this.renderOrder = fire ? 12 : 11; this.castShadow = false; this.receiveShadow = false;
    this.userData.noBatch = true; this.kind = kind; this._order = new Uint32Array(max); this._key = new Float32Array(max); this._tmp = new Float32Array(max * 4);
    if (!fire) this.onBeforeRender = (r, s, cam) => this.sortTo(cam);
  }
  begin() { this.n = 0; return this; }
  // position, size (radius, m), rotation, age (s), seed, heat (fire temperature / smoke glow), colour + alpha
  push(x, y, z, size, rot, age, seed, heat, r = 1, g = 1, b = 1, a = 1) {
    if (this.n >= this.max || size <= 0 || a <= 0.002) return; const i = this.n++; const A = this.geometry.attributes;
    A.aP.array.set([x, y, z, size], i * 4); A.aD.array.set([rot, age, seed, heat], i * 4); A.aC.array.set([r, g, b, a], i * 4);
  }
  end() { const A = this.geometry.attributes; for (const k of ['aP', 'aD', 'aC']) A[k].needsUpdate = true; this.geometry.instanceCount = this.n; this.visible = this.n > 0; }
  // smoke must be drawn far to near (depends only on this frame's camera: still a pure function of time)
  sortTo(cam) {
    const n = this.n; if (n < 2) return; const A = this.geometry.attributes, P = A.aP.array; const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z;
    for (let i = 0; i < n; i++) { const dx = P[i * 4] - cx, dy = P[i * 4 + 1] - cy, dz = P[i * 4 + 2] - cz; this._key[i] = -(dx * dx + dy * dy + dz * dz); this._order[i] = i; }
    const ord = Array.from(this._order.subarray(0, n)).sort((a, b) => this._key[a] - this._key[b]);
    for (const k of ['aP', 'aD', 'aC']) { const src = A[k].array; this._tmp.set(src.subarray(0, n * 4)); for (let j = 0; j < n; j++) src.set(this._tmp.subarray(ord[j] * 4, ord[j] * 4 + 4), j * 4); A[k].needsUpdate = true; }
  }
}

// ---------------------------------------------------------------- debris chunks (instanced, analytic tumbling)
export class Chunks extends THREE.InstancedMesh {
  constructor(max = 600, material = null) {
    // an irregular bent plate: reads as torn panelling at any angle
    const g = new THREE.BoxGeometry(1, 0.18, 0.7, 3, 1, 2); const P = g.attributes.position; const r = rng(77);
    for (let i = 0; i < P.count; i++) { P.setY(i, P.getY(i) + 0.22 * P.getX(i) * P.getX(i) + (r() - 0.5) * 0.08); P.setZ(i, P.getZ(i) * (1 + 0.3 * P.getX(i))); }
    g.computeVertexNormals();
    super(g, material || new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.5 }), max);
    this.count = 0; this.frustumCulled = false; this.castShadow = false; this.receiveShadow = false; this.userData.noBatch = true;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3(); this._c = new THREE.Color();
    this.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  }
  begin() { this.count = 0; return this; }
  push(x, y, z, size, rx, ry, rz, r = 0.3, g = 0.3, b = 0.3) {
    if (this.count >= this.instanceMatrix.count) return; const i = this.count++;
    this._e.set(rx, ry, rz); this._q.setFromEuler(this._e); this._s.set(size, size, size); this._p.set(x, y, z); this._m.compose(this._p, this._q, this._s);
    this.setMatrixAt(i, this._m); this._c.setRGB(r, g, b); this.setColorAt(i, this._c);
  }
  end() { this.instanceMatrix.needsUpdate = true; if (this.instanceColor) this.instanceColor.needsUpdate = true; this.visible = this.count > 0; }
}

// ---------------------------------------------------------------- explosions
const UP = [0, 1, 0];
// e: { t0, p:[x,y,z], v:[vx,vy,vz] (carried velocity, decays), R (fireball radius m), seed, candy (festive sparkle), smoke (0..1) }
// sinks: { fire: Puffs, smoke: Puffs, sparks: Sprites, chunks: Chunks, hot: Chunks (optional, unlit HDR material: shards still
// glowing from the blast; each one cools and moves to the dark chunks sink at its own time) }; returns the blast's light (0..1)
export function explode(e, t, sinks) {
  const a = t - e.t0; if (a < 0 || a > 7) return 0;
  const R = e.R || 4, v = e.v || [0, 0, 0], k = 1.6; const carry = (1 - Math.exp(-k * a)) / k;
  const cx = e.p[0] + v[0] * carry, cy = e.p[1] + v[1] * carry, cz = e.p[2] + v[2] * carry;
  const S = (e.seed || 1) * 7919; // every particle draws from its own stream: skipping one never re-deals the others
  const { fire, smoke, sparks, chunks, hot } = sinks;
  // fire core
  const NF = e.nFire || 16;
  for (let i = 0; i < NF; i++) {
    const r = rng(S + i * 101);
    const th = r() * Math.PI * 2, u = r() * 1.6 - 0.6, s = Math.sqrt(1 - u * u); const dir = [s * Math.cos(th), u, s * Math.sin(th)];
    const reach = R * (0.25 + 0.75 * r()) * (1 - Math.exp(-a * (4 + r() * 3))); const delay = r() * 0.12; const ag = a - delay; if (ag < 0) continue;
    const life = 0.9 + r() * 0.9; const sz = R * (0.32 + 0.3 * r()) * (0.45 + 0.9 * (1 - Math.exp(-ag * 3.5))); const heat = Math.exp(-ag / (0.45 + 0.35 * r())) * (1.05 + 0.4 * r());
    const al = smoothstep(0, 0.05, ag) * (1 - smoothstep(life * 0.6, life, ag));
    if (fire && al > 0) fire.push(cx + dir[0] * reach, cy + dir[1] * reach + ag * R * 0.35, cz + dir[2] * reach, sz, r() * 6.3 + ag * 0.6, ag, r() * 50, heat, 1, 1, 1, al);
  }
  // smoke that rolls out of it
  const NS = e.nSmoke ?? 12;
  for (let i = 0; i < NS; i++) {
    const r = rng(S + 50000 + i * 103);
    const th = r() * Math.PI * 2, u = r() * 1.4 - 0.4, s = Math.sqrt(1 - u * u); const dir = [s * Math.cos(th), u, s * Math.sin(th)];
    const born = 0.08 + r() * 0.35, ag = a - born; const life = 3 + r() * 3; if (ag < 0 || ag > life) continue;
    const reach = R * (0.6 + 0.9 * r()) * (1 - Math.exp(-ag * 1.8)); const sz = R * (0.5 + 0.4 * r()) * (0.6 + 0.8 * (1 - Math.exp(-ag * 0.9)));
    const glow = Math.exp(-ag / 0.7) * 1.2; const gr = 0.06 + 0.06 * r(); const al = smoothstep(0, 0.25, ag) * (1 - smoothstep(life * 0.5, life, ag)) * 0.85 * (e.smoke ?? 1);
    if (smoke && al > 0) smoke.push(cx + dir[0] * reach, cy + dir[1] * reach + ag * R * 0.25, cz + dir[2] * reach, sz, r() * 6.3 + ag * 0.2, ag, r() * 50, glow, gr, gr * 0.95, gr * 0.92, al);
  }
  // sparks / festive glitter
  if (sparks) {
    const NP = e.nSparks || 50;
    for (let i = 0; i < NP; i++) {
      const r = rng(S + 90000 + i * 107);
      const th = r() * Math.PI * 2, u = r() * 2 - 1, s = Math.sqrt(1 - u * u); const sp = R * (5 + 10 * r()); const life = 0.6 + r() * 1.1; const vv = [s * Math.cos(th) * sp + v[0] * 0.6, u * sp + R * 2 + v[1] * 0.6, s * Math.sin(th) * sp + v[2] * 0.6];
      const pick = r(); const tail = 0.05;
      if (a > life) continue; const pos = (ag) => { const f = (1 - Math.exp(-2.2 * ag)) / 2.2; return [e.p[0] + vv[0] * f, e.p[1] + vv[1] * f - 4.9 * ag * ag, e.p[2] + vv[2] * f]; };
      const H = pos(a), T = pos(Math.max(0, a - tail)); const f = 1 - a / life;
      let col = [3.5, 1.6, 0.5];
      if (e.candy) col = pick < 0.4 ? [3.6, 0.25, 0.2] : pick < 0.75 ? [3.4, 3.3, 3.2] : pick < 0.88 ? [0.4, 2.6, 0.6] : [3.6, 2.6, 0.6];
      sparks.push(H[0], H[1], H[2], T[0], T[1], T[2], R * 0.022 * (0.6 + r()), col[0] * f, col[1] * f, col[2] * f, f);
    }
  }
  // torn panelling
  if (chunks && (e.nChunks ?? 14) > 0) {
    const NC = e.nChunks ?? 14;
    for (let i = 0; i < NC; i++) {
      const r = rng(S + 130000 + i * 109);
      const big = i < (e.nBig || 0); const th = r() * Math.PI * 2, u = r() * 1.8 - 0.8, s = Math.sqrt(1 - u * u); const sp = R * (big ? 1.2 + 2.5 * r() : 3 + 7 * r()); const w = [r() * 12 - 6, r() * 12 - 6, r() * 12 - 6].map((x) => (big ? x * 0.4 : x)); const sz = R * (big ? 0.22 + 0.22 * r() : 0.06 + 0.12 * r()); const tone = 0.08 + 0.2 * r();
      const f = (1 - Math.exp(-0.8 * a)) / 0.8; const x = e.p[0] + (s * Math.cos(th) * sp + v[0] * 0.9) * f, y = e.p[1] + (u * sp + v[1] * 0.9) * f - 4.9 * a * a, z = e.p[2] + (s * Math.sin(th) * sp + v[2] * 0.9) * f;
      const tc = e.tone && (big || r() < 0.5) ? e.tone : [tone, tone * 0.95, tone * 0.9];
      const cool = 0.5 + 1.3 * r(); const glowing = hot && !big && i % 3 !== 0 && a < cool; // v15c: hot shards (the producer: "shards flying around")
      if (glowing) { const hk = Math.pow(1 - a / cool, 1.5) * 4.5; hot.push(x, y, z, sz * 0.8, w[0] * a, w[1] * a, w[2] * a, hk, hk * 0.32, hk * 0.07); }
      else chunks.push(x, y, z, sz, w[0] * a, w[1] * a, w[2] * a, tc[0], tc[1], tc[2]); // torn hull panels keep the fighter's grey
    }
  }
  return Math.exp(-a / 0.22) + 0.35 * Math.exp(-a / 1.1);
}

// a burning breach in a wall: a steady flicker of flame tongues and a smoke plume leaning with the wind (b: {p, R, seed, dir (outward normal)})
export function burn(b, t, sinks, { rate = 14, smokeRate = 5, wind = [0, 0, 1.5] } = {}) {
  const { fire, smoke } = sinks; const R = b.R || 2; const n = b.dir || [0, 0, 0];
  const life = 0.9; const i1 = Math.floor(t * rate);
  for (let i = i1 - Math.ceil(life * rate); i <= i1; i++) {
    const born = i / rate, ag = t - born; if (ag < 0 || ag > life) continue; const r = rng((b.seed || 1) * 131 + i * 7);
    const ox = (r() - 0.5) * R * 1.4, oz = (r() - 0.5) * R * 1.4; const rise = ag * R * (1.2 + r());
    const x = b.p[0] + ox + n[0] * R * 0.6 + wind[0] * ag, y = b.p[1] + rise + (r() - 0.5) * R * 0.5, z = b.p[2] + oz + n[2] * R * 0.6 + wind[2] * ag;
    const sz = R * (0.45 + 0.35 * r()) * (1 - 0.5 * ag / life); const heat = (1.1 + 0.4 * r()) * (1 - ag / life * 0.8);
    if (fire) fire.push(x, y, z, sz, r() * 6.3, ag + born * 0.1, r() * 40, heat, 1, 1, 1, smoothstep(0, 0.1, ag) * (1 - smoothstep(0.5, 1, ag / life)));
  }
  const slife = 5; const j1 = Math.floor(t * smokeRate);
  for (let j = j1 - Math.ceil(slife * smokeRate); j <= j1; j++) {
    const born = j / smokeRate, ag = t - born; if (ag < 0 || ag > slife) continue; const r = rng((b.seed || 1) * 977 + j * 13);
    const x = b.p[0] + n[0] * R * (0.8 + ag * 0.5) + wind[0] * ag * 1.5 + (r() - 0.5) * R, y = b.p[1] + R + ag * R * (0.9 + 0.5 * r()), z = b.p[2] + n[2] * R * (0.8 + ag * 0.5) + wind[2] * ag * 1.5 + (r() - 0.5) * R;
    const sz = R * (0.7 + 1.4 * ag / slife) * (0.8 + 0.4 * r()); const g = 0.05 + 0.05 * r();
    if (smoke) smoke.push(x, y, z, sz * 1.25, r() * 6.3 + ag * 0.15, ag + born * 0.05, r() * 40, Math.exp(-ag / 0.8) * 0.8, g * 0.75, g * 0.72, g * 0.7, 0.9 * smoothstep(0, 0.5, ag) * (1 - smoothstep(slife * 0.5, slife, ag))); // black oil smoke
  }
  return 0.75 + 0.25 * Math.sin(t * 23 + (b.seed || 0)) * Math.sin(t * 7.3 + 1.7 * (b.seed || 0));
}
