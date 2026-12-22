// SIYAYA DIGITAL — the room set (v21): Siya's bedroom-studio at night, the window above the desk, the snowy night outside,
// the town beyond it and the outside of the window for the opening shot. One glossy toy world (toy.js): soft rounded forms,
// clear-coated plastic, satin paint, lacquered wood. Everything is built once; update({ t, snow }) only sets uniforms
// (a pure function of t). World coordinates come from layout.js.
//
// export function buildRoom() -> { group, chair, lamp, lights: { moon, fill }, update({ t, snow }), envScene(kind), anchors }
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rbox } from '../../engine/geometry.js';
import { canvasTex } from '../../engine/textures.js';
import { surfaceNets, sdEllipsoid, sdCapsule, sdRoundBox, sdSphere, smin, smax } from '../../engine/sdfmesh.js';
import { toy, COL } from './toy.js';
import { ROOM, WINDOW, DESK, CHAIR, LAMP, MOON_DIR, LAPTOP } from './layout.js';

const TAU = Math.PI * 2;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
function rngOf(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------------------------------------ small helpers
function add(parent, geo, mat, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
  if (o.rot) m.rotation.set(o.rot[0], o.rot[1], o.rot[2]);
  if (o.scale !== undefined) { if (typeof o.scale === 'number') m.scale.setScalar(o.scale); else m.scale.set(...o.scale); }
  m.castShadow = o.cast !== false; m.receiveShadow = o.receive !== false; if (o.name) m.name = o.name; parent.add(m); return m;
}
const lathe = (pts, seg = 48) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
// a rounded disc profile (bottom -> top, outward normals): radius R, y0..y1, corner radius rr, optional crown on the top
function discProfile(R, y0, y1, rr, crown = 0, n = 6) {
  rr = Math.min(rr, (y1 - y0) / 2, R); const pts = [[0, y0], [R - rr, y0]];
  for (let i = 1; i <= n; i++) { const a = -Math.PI / 2 + (Math.PI / 2) * i / n; pts.push([R - rr + Math.cos(a) * rr, y0 + rr + Math.sin(a) * rr]); }
  if (y1 - rr > y0 + rr + 1e-5) pts.push([R, y1 - rr]);
  for (let i = 1; i <= n; i++) { const a = (Math.PI / 2) * i / n; pts.push([R - rr + Math.cos(a) * rr, y1 - rr + Math.sin(a) * rr]); }
  const m = 5; for (let i = 1; i <= m; i++) { const r = (R - rr) * (1 - i / m); pts.push([r, y1 + crown * (1 - (r / (R - rr)) ** 2)]); }
  return pts;
}
// a cylinder with rounded rims (lathe), axis y, from y0 to y1
const roundCyl = (R, y0, y1, rr, seg = 40) => lathe(discProfile(R, y0, y1, rr, 0, 4), seg);
function orient(mesh, from, to) { const a = V3(...from), b = V3(...to); const d = b.clone().sub(a); mesh.position.copy(a).addScaledVector(d, 0.5); mesh.quaternion.setFromUnitVectors(V3(0, 1, 0), d.clone().normalize()); return d.length(); }
function capsuleBetween(parent, a, b, r, mat, o = {}) { const len = V3(...b).distanceTo(V3(...a)); const m = add(parent, new THREE.CapsuleGeometry(r, Math.max(1e-4, len - 2 * r), 6, 16), mat, 0, 0, 0, o); orient(m, a, b); return m; }
// snow / cushions: a smooth blended signed-distance mesh
function sdfMesh(sdf, bmin, bmax, cell) { return surfaceNets(sdf, bmin, bmax, cell); }

// ------------------------------------------------------------------------------------------------ textures
function floorTexture() {
  const W = 1536, H = 1690, PPM = 512, NPL = 22; const R = rngOf(11);
  return canvasTex(W, H, (g) => {
    const base = new THREE.Color(COL.floor), dark = new THREE.Color(COL.floorDark); g.fillStyle = '#2b190d'; g.fillRect(0, 0, W, H);
    const pw = W / NPL;
    for (let c = 0; c < NPL; c++) {
      let y = -R() * 700;
      while (y < H) {
        const len = (1.0 + R() * 1.0) * PPM; const col = base.clone().lerp(dark, R() * 0.85); const k = 0.92 + R() * 0.14; col.multiplyScalar(k);
        const x = c * pw;
        g.fillStyle = '#' + col.getHexString(); g.fillRect(x + 1.5, y + 1.5, pw - 3, len - 3);
        // grain: long soft streaks
        for (let i = 0; i < 9; i++) { const gx = x + 4 + R() * (pw - 8); g.strokeStyle = `rgba(${R() > 0.5 ? '40,20,8' : '255,225,190'},${0.05 + R() * 0.06})`; g.lineWidth = 0.8 + R() * 1.6; g.beginPath(); g.moveTo(gx, y + 2); g.bezierCurveTo(gx + (R() - 0.5) * 6, y + len * 0.3, gx + (R() - 0.5) * 6, y + len * 0.7, gx + (R() - 0.5) * 4, y + len - 2); g.stroke(); }
        // a bevel highlight on the plank's left edge and a shade on its right edge
        g.fillStyle = 'rgba(255,230,200,0.16)'; g.fillRect(x + 1.5, y + 1.5, 2, len - 3); g.fillStyle = 'rgba(30,12,4,0.22)'; g.fillRect(x + pw - 4.5, y + 1.5, 3, len - 3);
        g.fillStyle = 'rgba(30,12,4,0.22)'; g.fillRect(x + 1.5, y + len - 5, pw - 3, 3); g.fillStyle = 'rgba(255,230,200,0.14)'; g.fillRect(x + 1.5, y + 1.5, pw - 3, 2);
        y += len;
      }
    }
  });
}
function rugTexture() {
  const S = 1024; return canvasTex(S, S, (g) => {
    const c = S / 2, R = S / 2; const ring = (r0, r1, col) => { g.beginPath(); g.arc(c, c, r1 * R, 0, TAU); g.arc(c, c, r0 * R, 0, TAU, true); g.fillStyle = col; g.fill(); };
    g.fillStyle = '#e9ddc8'; g.fillRect(0, 0, S, S);
    ring(0, 0.999, '#e9ddc8'); ring(0.0, 0.14, '#e2b24a'); ring(0.14, 0.32, '#c0623f'); ring(0.32, 0.355, '#e9ddc8'); ring(0.355, 0.56, '#e2b24a'); ring(0.56, 0.595, '#e9ddc8');
    ring(0.595, 0.80, '#c0623f'); ring(0.80, 0.83, '#e9ddc8'); ring(0.83, 0.955, '#3a9c9a'); ring(0.955, 1.0, '#e9ddc8');
    g.fillStyle = '#e9ddc8'; for (let i = 0; i < 28; i++) { const a = i / 28 * TAU; g.beginPath(); g.arc(c + Math.cos(a) * 0.70 * R, c + Math.sin(a) * 0.70 * R, 0.032 * R, 0, TAU); g.fill(); }
    g.fillStyle = '#e8735a'; for (let i = 0; i < 36; i++) { const a = i / 36 * TAU, r0 = 0.83 * R, r1 = 0.95 * R, w = 0.07; g.beginPath(); g.moveTo(c + Math.cos(a - w) * r0, c + Math.sin(a - w) * r0); g.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1); g.lineTo(c + Math.cos(a + w) * r0, c + Math.sin(a + w) * r0); g.fill(); }
    g.fillStyle = '#c0623f'; for (let i = 0; i < 12; i++) { const a = (i + 0.5) / 12 * TAU; g.beginPath(); g.arc(c + Math.cos(a) * 0.45 * R, c + Math.sin(a) * 0.45 * R, 0.035 * R, 0, TAU); g.fill(); }
    // woven fibre: faint fine noise
    const R2 = rngOf(5); for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${R2() > 0.5 ? '255,245,225' : '40,20,10'},${0.03 + R2() * 0.05})`; g.fillRect(R2() * S, R2() * S, 2 + R2() * 4, 1); }
  });
}
function frostTexture(W, H, panes) { // panes: [x0, y0, x1, y1] in pixels
  const R = rngOf(31);
  return canvasTex(W, H, (g) => {
    g.clearRect(0, 0, W, H);
    for (const [x0, y0, x1, y1] of panes) {
      const pw = x1 - x0, ph = y1 - y0, rad = Math.min(pw, ph) * 0.34;
      for (const [cx, cy, k] of [[x0, y0, 0.7], [x1, y0, 0.7], [x0, y1, 1.15], [x1, y1, 1.15]]) {
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rad * k); gr.addColorStop(0, 'rgba(236,246,255,0.8)'); gr.addColorStop(0.45, 'rgba(226,240,255,0.38)'); gr.addColorStop(1, 'rgba(220,236,255,0)');
        g.fillStyle = gr; g.fillRect(Math.min(x0, x1), Math.min(y0, y1), pw, ph);
        // tiny ice speckles scattered near the corner
        const sx = cx === x0 ? 1 : -1, sy = cy === y0 ? 1 : -1; g.fillStyle = 'rgba(245,250,255,0.5)';
        for (let i = 0; i < 26; i++) { const a = R() * Math.PI / 2, L = Math.pow(R(), 0.8) * rad * k * 0.95; g.beginPath(); g.arc(cx + sx * Math.cos(a) * L, cy + sy * Math.sin(a) * L, 0.8 + R() * 1.8, 0, TAU); g.fill(); }
      }
    }
  });
}
function pictureLake() { // a little mountain lake at golden hour
  return canvasTex(640, 480, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 300); sky.addColorStop(0, '#5a6fb0'); sky.addColorStop(0.55, '#f0a56a'); sky.addColorStop(1, '#ffd98a'); g.fillStyle = sky; g.fillRect(0, 0, 640, 480);
    const sun = g.createRadialGradient(430, 250, 4, 430, 250, 120); sun.addColorStop(0, 'rgba(255,248,210,1)'); sun.addColorStop(0.2, 'rgba(255,225,150,0.8)'); sun.addColorStop(1, 'rgba(255,200,120,0)'); g.fillStyle = sun; g.fillRect(0, 100, 640, 300);
    g.fillStyle = '#fff4cf'; g.beginPath(); g.arc(430, 250, 26, 0, TAU); g.fill();
    const ridge = (col, pts) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, 300); pts.forEach(([x, y]) => g.lineTo(x, y)); g.lineTo(640, 300); g.closePath(); g.fill(); };
    ridge('#8d78b0', [[0, 230], [90, 150], [150, 210], [250, 120], [330, 220], [420, 170], [520, 230], [640, 190]]);
    ridge('#5f5a92', [[0, 270], [120, 200], [210, 260], [330, 190], [450, 262], [560, 215], [640, 262]]);
    ridge('#37466e', [[0, 300], [80, 270], [200, 296], [320, 262], [470, 298], [600, 270], [640, 296]]);
    const lake = g.createLinearGradient(0, 300, 0, 480); lake.addColorStop(0, '#f2b873'); lake.addColorStop(0.35, '#7d86b8'); lake.addColorStop(1, '#2f4577'); g.fillStyle = lake; g.fillRect(0, 300, 640, 180);
    g.fillStyle = 'rgba(255,236,170,0.55)'; for (let i = 0; i < 9; i++) { g.fillRect(430 - 70 + i * 6, 306 + i * 14, 140 - i * 12, 3); }
    g.fillStyle = '#20305a'; for (const [x, s] of [[40, 1.1], [75, 0.8], [575, 1.0], [610, 1.3], [545, 0.7]]) { g.beginPath(); g.moveTo(x, 420 - 120 * s); g.lineTo(x - 26 * s, 420); g.lineTo(x + 26 * s, 420); g.fill(); g.beginPath(); g.moveTo(x, 420 - 90 * s); g.lineTo(x - 32 * s, 400); g.lineTo(x + 32 * s, 400); g.fill(); }
  });
}
function pictureAbstract() {
  return canvasTex(480, 600, (g) => {
    g.fillStyle = '#efe6d3'; g.fillRect(0, 0, 480, 600);
    g.fillStyle = '#e8735a'; g.beginPath(); g.arc(240, 230, 120, 0, TAU); g.fill();
    g.fillStyle = '#e2b24a'; g.beginPath(); g.moveTo(80, 560); g.lineTo(80, 400); g.arc(190, 400, 110, Math.PI, 0); g.lineTo(300, 560); g.fill();
    g.fillStyle = '#3a9c9a'; g.beginPath(); g.roundRect(310, 330, 100, 230, 50); g.fill();
    g.fillStyle = '#2a3550'; g.beginPath(); g.arc(240, 600, 78, Math.PI, 0); g.fill();
    g.fillStyle = '#efe6d3'; g.beginPath(); g.arc(240, 230, 38, 0, TAU); g.fill();
  });
}
function globeTexture() {
  return canvasTex(512, 256, (g) => {
    g.fillStyle = '#2f6fb6'; g.fillRect(0, 0, 512, 256); const R = rngOf(77); g.fillStyle = '#e9ddc8';
    const blob = (cx, cy, rx, ry) => { g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.fill(); };
    blob(120, 90, 46, 34); blob(150, 150, 24, 44); blob(262, 80, 50, 30); blob(282, 140, 30, 42); blob(380, 90, 62, 34); blob(412, 170, 28, 20);
    g.fillStyle = '#8fae8b'; for (let i = 0; i < 18; i++) blob(100 + R() * 330, 70 + R() * 110, 8 + R() * 10, 5 + R() * 8);
    g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, 512, 12); g.fillRect(0, 244, 512, 12);
  });
}

// ------------------------------------------------------------------------------------------------ shaders: sky, snow, town windows
const SKY_VS = /* glsl */`varying vec3 vDir; void main(){ vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const SKY_FS = /* glsl */`
uniform float uTime; uniform vec3 uMoonDir; uniform float uMoonR; uniform float uMoonGain;
varying vec3 vDir;
float h3(vec3 p){ p=fract(p*0.3183099+vec3(0.71,0.113,0.419)); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vn3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm3(vec3 p){ return 0.5*vn3(p)+0.27*vn3(p*2.03+3.1)+0.15*vn3(p*4.11+7.7)+0.08*vn3(p*8.3+1.3); }
vec3 starLayer(vec3 d, float K, float dens, float px){
  vec3 g=d*K; vec3 c=floor(g); vec3 o=step(0.5,fract(g))*2.0-1.0; vec3 acc=vec3(0.0);
  for(int i=0;i<2;i++) for(int j=0;j<2;j++) for(int k=0;k<2;k++){ vec3 cc=c+vec3(float(i),float(j),float(k))*o;
    float r=h3(cc); if(r>dens) continue; vec3 sp=(cc+vec3(h3(cc+1.3),h3(cc+2.7),h3(cc+5.1)))/K; sp=normalize(sp);
    float ang=acos(clamp(dot(d,sp),-1.0,1.0)); float sz=max(px*0.8,0.00012); float b=pow(h3(cc+9.1),6.0)*2.6+0.12;
    float tw=0.62+0.38*sin(uTime*(1.4+h3(cc+4.4)*3.2)+h3(cc)*40.0);
    vec3 tint=mix(vec3(0.75,0.85,1.0),vec3(1.0,0.88,0.72),h3(cc+7.7));
    acc+=tint*b*tw*exp(-ang*ang/(sz*sz)); }
  return acc; }
void main(){
  vec3 d = normalize(vDir); float el = d.y; float px = length(fwidth(d));
  vec3 zen = vec3(0.004,0.008,0.034), mid = vec3(0.016,0.030,0.105), hor = vec3(0.070,0.066,0.190);
  vec3 col = mix(hor, mid, smoothstep(0.0, 0.30, el)); col = mix(col, zen, smoothstep(0.22, 0.95, el));
  col += vec3(0.085,0.040,0.105) * exp(-max(el,0.0)*6.5);
  float cl = fbm3(vec3(d.x*4.0 + uTime*0.006, d.y*11.0, d.z*4.0)); col *= 0.9 + 0.2*smoothstep(0.35,0.75,cl)*exp(-max(el,0.0)*2.2);
  float ang = acos(clamp(dot(d,uMoonDir),-1.0,1.0));
  // stars (fade near the moon and the horizon glow)
  float sv = smoothstep(0.0, 0.14, el) * (1.0 - exp(-ang*ang*30.0)*0.9);
  col += sv*(starLayer(d,70.0,0.026,px)*0.9 + starLayer(d,170.0,0.020,px)*0.5 + starLayer(d,380.0,0.016,px)*0.3);
  // the moon: a big soft disc with a halo
  float halo = exp(-ang*9.0)*0.42 + exp(-ang*2.6)*0.12 + exp(-ang*38.0)*0.55;
  col += vec3(0.30,0.40,0.78) * halo * uMoonGain;
  vec3 up = abs(uMoonDir.y)<0.95 ? vec3(0,1,0) : vec3(1,0,0); vec3 t = normalize(cross(up,uMoonDir)); vec3 b = cross(uMoonDir,t);
  vec2 q = vec2(dot(d,t), dot(d,b)) / sin(uMoonR); float r = length(q);
  float cover = 1.0 - smoothstep(0.93, 1.0, r);
  if (cover > 0.0 && dot(d,uMoonDir) > 0.0) {
    vec3 sp = vec3(q, sqrt(max(0.0, 1.0 - r*r)));
    float maria = smoothstep(0.42, 0.72, fbm3(sp*1.7 + 3.0)); float cr = fbm3(sp*7.0)*0.18;
    vec3 alb = vec3(0.86,0.90,1.0) * (0.80 - 0.26*maria + cr) * (0.9 + 0.1*sp.z);
    col = mix(col, alb * 3.6 * uMoonGain, cover);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SNOW_VS = /* glsl */`
attribute vec2 corner; attribute vec4 aA; attribute vec4 aB;
uniform float uTime; uniform float uSnow; uniform float uResH; uniform vec3 uWin;
varying vec2 vC; varying float vAlpha; varying float vBright;
void main(){
  float spd = mix(0.25, 0.5, aA.z); float yy = mod(aA.w*8.0 - spd*uTime, 8.0);
  float x = mix(-6.0, 6.0, aA.x) + 0.18*sin(uTime*(0.5+aB.w*0.6) + aB.y*6.2832) + 0.06*sin(uTime*1.7 + aB.y*13.0);
  float z = -1.55 - 12.45*pow(aA.y, 1.9) + 0.12*cos(uTime*(0.4+aB.w*0.5) + aB.y*6.2832);
  vec3 wp = (modelMatrix * vec4(x, yy - 1.0, z, 1.0)).xyz;
  vec4 mv = viewMatrix * vec4(wp, 1.0); float dist = -mv.z;
  float r = mix(0.003, 0.0095, aB.x);
  float pxw = dist * 2.0 / (projectionMatrix[1][1] * uResH); float rEff = max(r, pxw*0.8);
  float cover = (r*r)/(rEff*rEff);
  mv.xy += corner * rEff;
  float vis = 1.0 - smoothstep(uSnow - 0.04, uSnow + 0.0001, aB.z);
  vAlpha = vis * smoothstep(0.30, 0.95, dist) * smoothstep(0.0, 0.6, yy) * smoothstep(8.0, 7.4, yy) * cover;
  vBright = 1.0 + 0.9*exp(-dot(wp-uWin, wp-uWin)/7.0);
  vC = corner; gl_Position = projectionMatrix * mv;
}`;
const SNOW_FS = /* glsl */`
uniform vec3 uCol; varying vec2 vC; varying float vAlpha; varying float vBright;
void main(){ float d = length(vC); float a = pow(smoothstep(1.0, 0.0, d), 1.5) * vAlpha * 0.95; if (a < 0.003) discard; gl_FragColor = vec4(uCol * vBright, a); }`;

const WIN_VS = /* glsl */`attribute vec3 aCol; attribute float aFlick; attribute float aPhase; varying vec3 vCol; varying float vFlick; varying float vPhase; varying vec2 vUv;
void main(){ vCol = aCol; vFlick = aFlick; vPhase = aPhase; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const WIN_FS = /* glsl */`uniform float uTime; varying vec3 vCol; varying float vFlick; varying float vPhase; varying vec2 vUv;
void main(){
  vec2 q = abs(vUv - 0.5) * 2.0; float d = length(max(q - 0.55, 0.0)); if (d > 0.45) discard;
  float f = 1.0; if (vFlick > 0.0) { f = 1.0 - 0.34*(0.5 + 0.5*sin(uTime*vFlick + vPhase)*sin(uTime*vFlick*0.37 + vPhase*2.1)); }
  float mull = (abs(vUv.x-0.5) < 0.03 || abs(vUv.y-0.55) < 0.03) ? 0.45 : 1.0;
  gl_FragColor = vec4(vCol * f * mull, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ------------------------------------------------------------------------------------------------ the town beyond the window
const HAZE = [0.115, 0.10, 0.25];
function paintVerts(geo, base, t, topBoost = 0, y0 = 0, y1 = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo; const P = g.attributes.position; const c = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) { const k = 1 + topBoost * sstep(y0, y1, P.getY(i)); for (let j = 0; j < 3; j++) c[i * 3 + j] = lerp(base[j] * k, HAZE[j], t); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); if (g.attributes.uv === undefined) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(P.count * 2), 2)); return g;
}
// a snowy rolling hill as a strip: front face (top -> far below) and its flat top, per-vertex colour (no sliver triangles)
function hillGeo(xs, yOf, zf, zb, topCol, botCol, t) {
  const pos = [], col = [], idx = [], mix = (c) => [0, 1, 2].map((k) => lerp(c[k], HAZE[k], t));
  const ct = mix(topCol), cb = mix(botCol), cl = ct.map((v) => v * 1.12);
  xs.forEach((x) => { const y = yOf(x); pos.push(x, y, zf, x, -14, zf, x, y, zb); col.push(...ct, ...cb, ...cl); });
  for (let i = 0; i < xs.length - 1; i++) { const a = i * 3, b = a + 3; idx.push(a, a + 1, b, b, a + 1, b + 1, a, b, a + 2, b, b + 2, a + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2)); g.setIndex(idx); return g;
}
function gableShape(w, h, rh, down = 1.5) { const s = new THREE.Shape(); s.moveTo(-w / 2, -down); s.lineTo(w / 2, -down); s.lineTo(w / 2, h); s.lineTo(0, h + rh); s.lineTo(-w / 2, h); s.closePath(); return s; }
function snowBand(w, h, rh, t, ov) { // a thick light chevron over the rake of a gable
  const P = V3(0, h + rh, 0), A = V3(-w / 2, h, 0); const dir = P.clone().sub(A).normalize(); const n = new THREE.Vector2(-dir.y, dir.x);
  const outer = (sx) => [sx * (-w / 2 - dir.x * ov + n.x * t), h - dir.y * ov + n.y * t]; const inner = (sx) => [sx * (-w / 2 - dir.x * ov - n.x * t * 0.5), h - dir.y * ov - n.y * t * 0.5];
  const s = new THREE.Shape(); const o1 = outer(1), o2 = outer(-1), i1 = inner(1), i2 = inner(-1);
  s.moveTo(o1[0], o1[1]); s.lineTo(0, h + rh + t / n.y); s.lineTo(-o1[0], o1[1]); s.lineTo(-i1[0], i1[1]); s.lineTo(0, h + rh - 0.5 * t / n.y); s.lineTo(i1[0], i1[1]); s.closePath(); void o2; void i2; return s;
}
function buildTown() {
  const group = new THREE.Group(); group.name = 'town'; const R = rngOf(2026);
  const layers = [ // z, half width, hill base/amp, house sizes, haze
    { z: -16, X: 24, hb: -1.8, ha: 0.4, n: 15, w: [2.4, 4.0], h: [1.3, 2.2], rh: [0.7, 1.2], t: 0.0 },
    { z: -24, X: 34, hb: -1.2, ha: 0.8, n: 20, w: [2.8, 4.4], h: [1.6, 2.6], rh: [0.8, 1.4], t: 0.2 },
    { z: -38, X: 46, hb: -0.3, ha: 1.3, n: 25, w: [3.2, 5.0], h: [2.0, 3.2], rh: [1.0, 1.7], t: 0.4 },
    { z: -58, X: 62, hb: 0.8, ha: 2.0, n: 30, w: [3.6, 5.6], h: [2.4, 3.8], rh: [1.2, 2.0], t: 0.58 },
    { z: -85, X: 86, hb: 2.0, ha: 2.8, n: 36, w: [4.0, 6.2], h: [3.0, 4.6], rh: [1.4, 2.4], t: 0.74 },
  ];
  const solids = [], winGeos = []; let houses = 0;
  const bodyCol = [0.016, 0.026, 0.062], snowCol = [0.12, 0.155, 0.28], hillCol = [0.12, 0.15, 0.27], hillLow = [0.05, 0.065, 0.14], chimCol = [0.025, 0.035, 0.075];
  const warm = [[1.0, 0.56, 0.20], [1.0, 0.68, 0.32], [1.0, 0.44, 0.18], [0.95, 0.82, 0.5], [0.55, 0.78, 1.0]];
  for (const L of layers) {
    const hillY = (x) => L.hb + L.ha * (0.65 * Math.sin(x * 0.07 + L.z) + 0.35 * Math.sin(x * 0.17 + 2 * L.z));
    const xs = []; for (let x = -L.X; x <= L.X + 0.01; x += 1.2) xs.push(x);
    solids.push(hillGeo(xs, hillY, L.z + 4.2, L.z - 3, hillCol, hillLow, L.t));
    let cur = -L.X; while (cur < L.X) {
      const w = lerp(L.w[0], L.w[1], R()), h = lerp(L.h[0], L.h[1], R()), rh = lerp(L.rh[0], L.rh[1], R()) * (R() < 0.15 ? 0.45 : 1); const x = cur + w / 2; cur += w + (R() < 0.2 ? lerp(2, 5, R()) : lerp(0.25, 1.1, R())); houses++;
      const d = w * (0.55 + R() * 0.3); const y0 = hillY(x) - 0.1; const z = L.z + 1.2 + R() * 1.0;
      const bevel = Math.min(0.18, w * 0.03);
      const body = new THREE.ExtrudeGeometry(gableShape(w, h, rh), { depth: d, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4 }); body.translate(0, 0, -d / 2);
      body.translate(x, y0, z); solids.push(paintVerts(body, bodyCol, L.t, 0.8, y0 - 1, y0 + h));
      const sn = new THREE.ExtrudeGeometry(snowBand(w, h, rh, 0.22, 0.16), { depth: d + 0.5, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 2, curveSegments: 4 }); sn.translate(0, 0, -(d + 0.5) / 2);
      sn.translate(x, y0, z); solids.push(paintVerts(sn, snowCol, L.t, 0.0));
      if (R() < 0.7) { const cx = (R() - 0.5) * w * 0.5, cy = h + rh * (0.35 + 0.1 * R()); const ch = rbox(0.45, 1.2, 0.45, 0.1, 2).toNonIndexed(); ch.translate(x + cx, y0 + cy + 0.3, z - d * 0.15); solids.push(paintVerts(ch, chimCol, L.t, 0.5, y0 + cy, y0 + cy + 1.2));
        const cap = rbox(0.6, 0.22, 0.6, 0.1, 2).toNonIndexed(); cap.translate(x + cx, y0 + cy + 0.95, z - d * 0.15); solids.push(paintVerts(cap, snowCol, L.t, 0)); }
      if (L.t < 0.7) { // lit windows on the gable end that faces the room
        const cols = Math.max(1, Math.floor(w / 1.7)), rows = h > 2.6 ? 2 : 1; const zf = z + d / 2 + bevel + 0.04;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { if (R() > (0.55 - L.t * 0.3)) continue;
          const wx = x + (c - (cols - 1) / 2) * 1.7 + (R() - 0.5) * 0.2, wy = y0 + 0.75 + r * 1.3 + (R() - 0.5) * 0.15; const pg = new THREE.PlaneGeometry(0.6, 0.8); pg.translate(wx, wy, zf);
          const col = warm[Math.floor(R() * (R() < 0.12 ? 5 : 4))]; const k = lerp(2.6, 4.4, R()) * (1 - L.t * 0.55); const n = pg.attributes.position.count; const ac = new Float32Array(n * 3), af = new Float32Array(n), ap = new Float32Array(n);
          const fl = R() < 0.3 ? 0.4 + R() * 0.8 : 0, ph = R() * TAU; for (let v = 0; v < n; v++) { ac[v * 3] = col[0] * k; ac[v * 3 + 1] = col[1] * k; ac[v * 3 + 2] = col[2] * k; af[v] = fl; ap[v] = ph; }
          pg.setAttribute('aCol', new THREE.BufferAttribute(ac, 3)); pg.setAttribute('aFlick', new THREE.BufferAttribute(af, 1)); pg.setAttribute('aPhase', new THREE.BufferAttribute(ap, 1)); pg.deleteAttribute('normal'); winGeos.push(pg); }
      }
    }
  }
  for (const g of solids) { if (g.attributes.normal) g.deleteAttribute('normal'); }
  const merged = mergeGeometries(solids.map((g) => { const n = g.index ? g.toNonIndexed() : g; return n; }), false);
  const town = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide })); town.castShadow = false; town.receiveShadow = false; town.frustumCulled = false; town.userData.noBatch = true; group.add(town);
  const winMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 } }, vertexShader: WIN_VS, fragmentShader: WIN_FS, fog: false });
  const wm = new THREE.Mesh(mergeGeometries(winGeos, false), winMat); wm.castShadow = false; wm.receiveShadow = false; wm.frustumCulled = false; wm.userData.noBatch = true; group.add(wm);
  return { group, winMat, houses, windows: winGeos.length };
}

// ------------------------------------------------------------------------------------------------ the room
export function buildRoom() {
  const group = new THREE.Group(); group.name = 'room';
  const R = rngOf(4242);

  // ---- materials
  const mat = {
    wall: toy.paint(COL.wall, 0.8), ceiling: toy.paint(COL.ceiling, 0.9), trim: toy.plastic(COL.wallTrim, { rough: 0.5, coat: 0.3, sheen: 0.1 }),
    cream: toy.plastic(COL.cream), creamSoft: toy.plastic(COL.cream, { rough: 0.55, coat: 0.3 }), shade: toy.plastic(COL.cream, { rough: 0.6, coat: 0.15, sheen: 0.4 }),
    desk: toy.wood(COL.desk), deskEdge: toy.wood(COL.deskEdge), wood: toy.wood(0xc99a62), coral: toy.plastic(COL.coral, { rough: 0.45, coat: 0.5 }),
    teal: toy.plastic(COL.teal, { rough: 0.45, coat: 0.5 }), mustardP: toy.plastic(COL.mustard, { rough: 0.45, coat: 0.5 }), navyP: toy.plastic(COL.navy, { rough: 0.5, coat: 0.5 }),
    sage: toy.plastic(COL.sage, { rough: 0.55, coat: 0.3 }), terracotta: toy.plastic(0xc0623f, { rough: 0.6, coat: 0.2 }), soil: toy.rubber(0x2a1d16, { rough: 0.9 }),
    chrome: toy.metal(0xd7d9dc, 0.22), rubber: toy.rubber(COL.charcoal), cord: toy.rubber(0x2c2b2a, { rough: 0.6 }), gold: toy.gold(),
    seat: toy.fabric(COL.teal), mustardF: toy.fabric(COL.mustard), coralF: toy.fabric(COL.coral), snow: new THREE.MeshPhysicalMaterial({ color: 0xe6eeff, emissive: 0x516a9c, emissiveIntensity: 0.3, roughness: 0.72, metalness: 0, sheen: 0.7, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xcfe0ff), clearcoat: 0.12, clearcoatRoughness: 0.5 }),
    ice: new THREE.MeshPhysicalMaterial({ color: 0xcde6ff, roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x4a78b8, emissiveIntensity: 0.18, envMapIntensity: 1.4 }),
    board: [0x3d4b61, 0x38465c, 0x424f66].map((c) => toy.paint(c, 0.66)), backing: toy.paint(0x161c27, 0.9), ground: toy.paint(0xdfe9f7, 0.95),
    glass: toy.windowGlass(), book: [COL.coral, COL.teal, COL.mustard, COL.navy, COL.sage, 0xc9705a, 0x5b7fb0, 0xd8c9b0].map((c) => toy.plastic(c, { rough: 0.5, coat: 0.45 })), pages: toy.plastic(0xf1e8d6, { rough: 0.7, coat: 0.05, sheen: 0 }),
  };
  const floorMat = toy.wood(0xffffff, { map: floorTexture(), rough: 0.4 }); floorMat.clearcoatRoughness = 0.32;
  const rugMat = toy.fabric(0xffffff); rugMat.map = rugTexture();

  // ---- shell: floor, ceiling, four walls (single-sided planes, the thickness lives in the window reveal and the facade)
  const W = ROOM.x1 - ROOM.x0, D = ROOM.z1 - ROOM.z0, cz = (ROOM.z0 + ROOM.z1) / 2;
  add(group, new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2), floorMat, 0, 0, cz, { cast: false, name: 'floor' });
  add(group, new THREE.PlaneGeometry(W, D).rotateX(Math.PI / 2), mat.ceiling, 0, ROOM.h, cz, { cast: true, name: 'ceiling' });
  add(group, new THREE.PlaneGeometry(D, ROOM.h).rotateY(Math.PI / 2), mat.wall, ROOM.x0, ROOM.h / 2, cz, { name: 'wallL' });
  add(group, new THREE.PlaneGeometry(D, ROOM.h).rotateY(-Math.PI / 2), mat.wall, ROOM.x1, ROOM.h / 2, cz, { name: 'wallR' });
  add(group, new THREE.PlaneGeometry(W, ROOM.h).rotateY(Math.PI), mat.wall, 0, ROOM.h / 2, ROOM.z1, { name: 'wallFront' });
  { // the window wall: a plane with the opening cut out
    const s = new THREE.Shape(); s.moveTo(ROOM.x0, 0); s.lineTo(ROOM.x1, 0); s.lineTo(ROOM.x1, ROOM.h); s.lineTo(ROOM.x0, ROOM.h); s.closePath();
    const h = new THREE.Path(); h.moveTo(WINDOW.x0, WINDOW.y0); h.lineTo(WINDOW.x0, WINDOW.y1); h.lineTo(WINDOW.x1, WINDOW.y1); h.lineTo(WINDOW.x1, WINDOW.y0); h.closePath(); s.holes.push(h);
    add(group, new THREE.ShapeGeometry(s), mat.wall, 0, 0, ROOM.z0, { name: 'wallBack' });
  }
  // window reveals (the wall's thickness) in cream paint
  const wz = ROOM.z0 - ROOM.wallT / 2, wh = WINDOW.y1 - WINDOW.y0, ww = WINDOW.x1 - WINDOW.x0;
  add(group, new THREE.PlaneGeometry(ROOM.wallT, wh).rotateY(Math.PI / 2), mat.trim, WINDOW.x0, (WINDOW.y0 + WINDOW.y1) / 2, wz);
  add(group, new THREE.PlaneGeometry(ROOM.wallT, wh).rotateY(-Math.PI / 2), mat.trim, WINDOW.x1, (WINDOW.y0 + WINDOW.y1) / 2, wz);
  add(group, new THREE.PlaneGeometry(ww, ROOM.wallT).rotateX(Math.PI / 2), mat.trim, 0, WINDOW.y1, wz);

  // baseboards and cornice (rounded cream strips; butted, never overlapping)
  const bb = (w, h, d, x, y, z) => add(group, rbox(w, h, d, Math.min(0.012, d / 2 - 1e-4), 2), mat.trim, x, y, z);
  const bh = 0.10, bd = 0.025, ch = 0.075, cd = 0.055;
  bb(W, bh, bd, 0, bh / 2, ROOM.z0 + bd / 2); bb(W, bh, bd, 0, bh / 2, ROOM.z1 - bd / 2);
  bb(bd, bh, D - 2 * bd, ROOM.x0 + bd / 2, bh / 2, cz); bb(bd, bh, D - 2 * bd, ROOM.x1 - bd / 2, bh / 2, cz);
  bb(W, ch, cd, 0, ROOM.h - ch / 2, ROOM.z0 + cd / 2); bb(W, ch, cd, 0, ROOM.h - ch / 2, ROOM.z1 - cd / 2);
  bb(cd, ch, D - 2 * cd, ROOM.x0 + cd / 2, ROOM.h - ch / 2, cz); bb(cd, ch, D - 2 * cd, ROOM.x1 - cd / 2, ROOM.h - ch / 2, cz);

  // ---- the door on the front wall (closed, cream, rounded panels)
  { const dx = -0.78, dw = 0.64, dh = 1.62, zf = ROOM.z1; const door = new THREE.Group(); door.position.set(dx, 0, zf); group.add(door);
    add(door, rbox(dw, dh, 0.04, 0.014, 3), mat.cream, 0, dh / 2, -0.025);
    for (const [px, py, pw, ph] of [[-0.14, 1.2, 0.2, 0.42], [0.14, 1.2, 0.2, 0.42], [-0.14, 0.52, 0.2, 0.62], [0.14, 0.52, 0.2, 0.62]]) add(door, rbox(pw, ph, 0.014, 0.018, 3), mat.creamSoft, px, py, -0.048);
    add(door, rbox(dw + 0.16, 0.07, 0.05, 0.018, 3), mat.trim, 0, dh + 0.035, -0.02); add(door, rbox(0.07, dh + 0.07, 0.05, 0.018, 3), mat.trim, -dw / 2 - 0.035, (dh + 0.07) / 2, -0.02); add(door, rbox(0.07, dh + 0.07, 0.05, 0.018, 3), mat.trim, dw / 2 + 0.035, (dh + 0.07) / 2, -0.02);
    add(door, new THREE.SphereGeometry(0.026, 20, 14), mat.gold, 0.22, 0.82, -0.075, { scale: [1, 1, 0.8] }); add(door, new THREE.CylinderGeometry(0.01, 0.01, 0.04, 12).rotateX(Math.PI / 2), mat.gold, 0.22, 0.82, -0.055); }

  // ---- the window (sash, muntins, glass, frost), the inner sill and the curtains
  const winC = V3(0, (WINDOW.y0 + WINDOW.y1) / 2, ROOM.z0 - 0.085);
  { const sz = ROOM.z0 - 0.085, sd = 0.09, st = 0.06; const fr = (w, h, d, x, y, z, r = 0.012) => add(group, rbox(w, h, d, r, 3), mat.trim, x, y, z);
    fr(ww, 0.07, sd, 0, WINDOW.y0 + 0.035, sz); fr(ww, st, sd, 0, WINDOW.y1 - st / 2, sz);
    fr(st, wh - 0.13, sd, WINDOW.x0 + st / 2, (WINDOW.y0 + 0.07 + WINDOW.y1 - st) / 2, sz); fr(st, wh - 0.13, sd, WINDOW.x1 - st / 2, (WINDOW.y0 + 0.07 + WINDOW.y1 - st) / 2, sz);
    const iy0 = WINDOW.y0 + 0.07, iy1 = WINDOW.y1 - st, iw = ww - 2 * st, ym = (iy0 + iy1) / 2;
    fr(0.036, iy1 - iy0, 0.055, 0, ym, sz, 0.0105); fr(iw, 0.036, 0.055, 0, ym, sz, 0.0105);
    add(group, new THREE.PlaneGeometry(iw + 0.02, iy1 - iy0 + 0.02), mat.glass, 0, ym, sz, { cast: false, receive: false, name: 'glass' }).renderOrder = 0;
    // frost at the pane corners
    const PPM = 800, FW = Math.round(iw * PPM), FH = Math.round((iy1 - iy0) * PPM), cxp = FW / 2, cyp = (iy1 - ym) * PPM, g2 = 0.0185 * PPM;
    const frost = frostTexture(FW, FH, [[0, 0, cxp - g2, cyp - g2], [cxp + g2, 0, FW, cyp - g2], [0, cyp + g2, cxp - g2, FH], [cxp + g2, cyp + g2, FW, FH]]);
    const fm = new THREE.MeshStandardMaterial({ map: frost, transparent: true, roughness: 0.85, metalness: 0, depthWrite: false, emissive: 0x30406a, emissiveIntensity: 0.35, color: 0xdceaff });
    add(group, new THREE.PlaneGeometry(iw, iy1 - iy0), fm, 0, ym, sz + 0.012, { cast: false, receive: false, name: 'frost' }).renderOrder = 1;
    // the sill, inner half (WINDOW.sillDepth deep) and outer half in one rounded cream slab: top at WINDOW.y0
    const sz0 = ROOM.z0 + WINDOW.sillDepth, sz1 = ROOM.z0 - ROOM.wallT - 0.24; add(group, rbox(1.28, 0.034, sz0 - sz1, 0.014, 4), mat.trim, 0, WINDOW.y0 - 0.017, (sz0 + sz1) / 2);
  }
  // curtains: short mustard drapes tied back, hung from a cream rod
  { const rodY = WINDOW.y1 + 0.14, rodZ = ROOM.z0 + 0.1; add(group, new THREE.CylinderGeometry(0.012, 0.012, 1.62, 20).rotateZ(Math.PI / 2), mat.cream, 0, rodY, rodZ);
    for (const sx of [-1, 1]) { add(group, new THREE.SphereGeometry(0.024, 18, 14), mat.cream, sx * 0.81, rodY, rodZ); add(group, new THREE.CylinderGeometry(0.007, 0.007, 0.1, 10).rotateX(Math.PI / 2), mat.cream, sx * 0.7, rodY, ROOM.z0 + 0.05);
      group.add(curtain(sx, rodY - 0.012, mat.mustardF)); } }

  // ---- floor rug: concentric woven pattern, soft rolled edge, under the stool
  { const rr = 0.7, cx = CHAIR.x, cz2 = CHAIR.z; const disc = new THREE.CircleGeometry(rr - 0.004, 96).rotateX(-Math.PI / 2); add(group, disc, rugMat, cx, 0.0135, cz2, { cast: false });
    add(group, new THREE.TorusGeometry(rr - 0.004, 0.0085, 12, 120).rotateX(Math.PI / 2), toy.fabric(0xe9ddc8), cx, 0.0085, cz2, { cast: false });
 }

  // ---- desk
  const dz0 = DESK.z0 + 0.03, dd = DESK.z1 - dz0, dcz = (dz0 + DESK.z1) / 2, dw = DESK.x1 - DESK.x0;
  add(group, rbox(dw, DESK.slab, dd, 0.02, 5), mat.deskEdge, 0, DESK.top - 0.005 - DESK.slab / 2, dcz);
  add(group, rbox(dw - 0.05, 0.010, dd - 0.05, 0.004, 3), mat.desk, 0, DESK.top - 0.005, dcz);
  for (const lz of [dz0 + 0.06, DESK.z1 - 0.06]) add(group, new THREE.CapsuleGeometry(0.021, 0.3325, 8, 16), mat.deskEdge, DESK.x0 + 0.06, 0.1925, lz);
  { const px0 = 0.27, px1 = DESK.x1 - 0.02, pw = px1 - px0, pcx = (px0 + px1) / 2, ph = DESK.top - 0.045; add(group, rbox(pw, ph, dd - 0.04, 0.02, 4), mat.deskEdge, pcx, ph / 2, dcz);
    for (const [py, dhh] of [[0.265, 0.145], [0.105, 0.145]]) { add(group, rbox(pw - 0.04, dhh, 0.018, 0.009, 3), mat.desk, pcx, py, DESK.z1 - 0.032 + 0.014);
      add(group, new THREE.SphereGeometry(0.0145, 20, 14), mat.cream, pcx, py, DESK.z1 - 0.032 + 0.024, { scale: [1, 1, 0.75] }); } }
  // on the desk, away from the laptop zone: mug + succulent (left), books + pencil cup (right)
  { const T = DESK.top; const mug = new THREE.Group(); mug.position.set(-0.52, T, -1.0); group.add(mug);
    add(mug, lathe([[0, 0], [0.034, 0], [0.0385, 0.004], [0.04, 0.012], [0.04, 0.068], [0.0385, 0.0752], [0.035, 0.0762], [0.0335, 0.0745], [0.0335, 0.012], [0.026, 0.0075], [0, 0.0075]], 40), mat.cream);
    add(mug, lathe([[0.0392, 0.024], [0.0409, 0.0252], [0.0409, 0.0448], [0.0392, 0.046]], 40), mat.coral);
    add(mug, new THREE.TorusGeometry(0.021, 0.0062, 10, 20, Math.PI).rotateZ(-Math.PI / 2), mat.cream, 0.0395, 0.041, 0);
    add(mug, lathe([[0, 0.0755], [0.0334, 0.0735], [0.0334, 0.0745], [0, 0.0752]], 32), toy.rubber(0x3b2a1e, { rough: 0.2 })); /* coffee */
    const pot = new THREE.Group(); pot.position.set(-0.40, T, -1.17); group.add(pot);
    add(pot, lathe([[0, 0], [0.024, 0], [0.027, 0.004], [0.036, 0.046], [0.0385, 0.052], [0.0385, 0.056], [0.036, 0.0585], [0.0325, 0.0585], [0.0325, 0.05], [0, 0.05]], 36), mat.terracotta);
    add(pot, new THREE.CircleGeometry(0.0325, 24).rotateX(-Math.PI / 2), mat.soil, 0, 0.0505, 0);
    for (const [n, tilt, len, wid, y] of [[7, 1.15, 0.036, 0.0105, 0.052], [6, 0.78, 0.04, 0.0115, 0.056], [5, 0.42, 0.036, 0.0105, 0.06], [3, 0.12, 0.026, 0.009, 0.062]]) for (let i = 0; i < n; i++) { const az = i / n * TAU + tilt * 1.7; const pv = new THREE.Group(); pv.position.y = y; pv.rotation.y = az; const inner = new THREE.Group(); inner.rotation.z = -tilt; pv.add(inner);
      add(inner, new THREE.SphereGeometry(1, 16, 12), mat.sage, 0, len / 2, 0, { scale: [wid, len / 2, wid * 0.55] }); pot.add(pv); }
    const stack = new THREE.Group(); stack.position.set(0.43, T, -1.04); stack.rotation.y = 0.12; group.add(stack); let sy = 0;
    for (const [bw, bt, bd2, mi, yaw] of [[0.19, 0.032, 0.25, 0, 0.0], [0.17, 0.027, 0.23, 1, -0.2], [0.15, 0.03, 0.21, 2, 0.16]]) { const b = new THREE.Group(); b.position.set((R() - 0.5) * 0.01, sy + bt / 2, 0); b.rotation.y = yaw; stack.add(b);
      add(b, rbox(bw, bt, bd2, 0.007, 3), mat.book[mi]); add(b, rbox(bw - 0.012, bt - 0.012, bd2 - 0.006, 0.004, 2), mat.pages, 0, 0, 0.0035); sy += bt; }
    const cup = new THREE.Group(); cup.position.set(0.56, T, -1.2); group.add(cup);
    add(cup, lathe([[0, 0], [0.026, 0], [0.032, 0.006], [0.0335, 0.07], [0.0325, 0.074], [0.0295, 0.0745], [0.029, 0.01], [0.0, 0.008]], 36), mat.teal);
    for (const [col, ax, az, h] of [[mat.coral, 0.2, 0.1, 0.13], [mat.mustardP, -0.16, 0.2, 0.14], [mat.navyP, 0.1, -0.22, 0.125], [mat.sage, -0.22, -0.12, 0.135], [mat.cream, 0.0, 0.05, 0.145]]) { const p = new THREE.Group(); p.position.set(0, 0.012, 0); p.rotation.set(az, 0, ax); cup.add(p);
      add(p, new THREE.CapsuleGeometry(0.0045, h, 4, 8), col, 0, h / 2 + 0.02, 0); add(p, new THREE.SphereGeometry(0.0045, 8, 6), mat.coral, 0, h + 0.03, 0, { scale: [1, 1.4, 1] }); } }

  // ---- the swivel stool
  const chair = new THREE.Group(); chair.name = 'chair'; chair.position.set(CHAIR.x, 0, CHAIR.z); group.add(chair);
  { const base = new THREE.Group(); chair.add(base); add(base, lathe(discProfile(0.045, 0.045, 0.1, 0.02, 0.0, 5), 32), mat.cream);
    for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + 0.3, cs = Math.cos(a), sn = Math.sin(a); capsuleBetween(base, [cs * 0.03, 0.074, sn * 0.03], [cs * 0.18, 0.052, sn * 0.18], 0.0145, mat.cream);
      const cx = cs * 0.195, cz2 = sn * 0.195, th = -(a + Math.PI / 2); add(base, rbox(0.03, 0.02, 0.03, 0.008, 3), mat.cream, cx, 0.05, cz2);
      add(base, new THREE.CylinderGeometry(0.0215, 0.0215, 0.016, 20, 1).rotateZ(Math.PI / 2), mat.rubber, cx, 0.0215, cz2, { rot: [0, th, 0] });
      for (const s of [-1, 1]) add(base, rbox(0.004, 0.034, 0.028, 0.0015, 2), mat.cream, cx - sn * 0.0115 * s, 0.034, cz2 + cs * 0.0115 * s, { rot: [0, th, 0] }); }
    add(base, new THREE.CylinderGeometry(0.024, 0.026, 0.12, 20), mat.cream, 0, 0.145, 0); add(base, lathe(discProfile(0.034, 0.195, 0.215, 0.009, 0, 4), 28), mat.cream);
    const seat = new THREE.Group(); seat.name = 'seat'; chair.add(seat); chair.userData.seat = seat;
    add(seat, new THREE.CylinderGeometry(0.0155, 0.0155, 0.19, 20), mat.chrome, 0, 0.26, 0);
    add(seat, roundCyl(0.15, 0.352, 0.388, 0.014, 40), mat.cream); add(seat, lathe(discProfile(CHAIR.r, 0.386, CHAIR.seat - 0.002, 0.022, 0.002, 7), 56), mat.seat);
    add(seat, new THREE.TorusGeometry(CHAIR.r - 0.0035, 0.0058, 10, 64).rotateX(Math.PI / 2), toy.fabric(0x5fbab8), 0, 0.4145, 0);
    add(seat, new THREE.SphereGeometry(0.011, 12, 8), toy.fabric(0x2c7d7b), 0, CHAIR.seat - 0.0005, 0, { scale: [1, 0.45, 1] }); }

  // ---- pendant lamp
  const lamp = new THREE.Group(); lamp.name = 'lamp'; lamp.position.copy(LAMP); group.add(lamp);
  { const Rr = 0.19, H = 0.2, top = H / 2, bot = -H / 2; const prof = (k, dy = 0) => { const p = []; for (let i = 0; i <= 14; i++) { const a = (i / 14) * Math.PI / 2; p.push([Rr * k * Math.cos(a), bot + dy + (H - dy) * Math.sin(a)]); } return p; };
    const shade = new THREE.MeshPhysicalMaterial({ color: COL.cream, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.25, sheen: 0.3, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xfff2e0) });
    add(lamp, lathe(prof(1), 64), shade, 0, 0, 0, { name: 'shade' });
    add(lamp, lathe(prof(0.972, 0.004), 64), new THREE.MeshPhysicalMaterial({ color: 0xffe9c2, roughness: 0.9, side: THREE.BackSide }), 0, 0, 0, { cast: false });
    add(lamp, new THREE.TorusGeometry(Rr * 0.986, 0.0036, 8, 64).rotateX(Math.PI / 2), shade, 0, bot + 0.002, 0, { cast: false });
    const band = []; for (let i = 0; i <= 8; i++) { const a = (i / 8) * 0.3; band.push([(Rr + 0.0032) * Math.cos(a), bot + (H) * Math.sin(a)]); }
    add(lamp, lathe(band.map(([r, y]) => [r, y]), 64), new THREE.MeshPhysicalMaterial({ color: COL.coral, roughness: 0.5, clearcoat: 0.4, side: THREE.DoubleSide }), 0, 0.0, 0, { cast: false });
    add(lamp, lathe(discProfile(0.03, top - 0.002, top + 0.026, 0.01, 0, 4), 28), mat.cream, 0, 0, 0);
    const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff1d6, roughness: 0.25, emissive: 0xffd9a0, emissiveIntensity: 0 }); const bulb = add(lamp, new THREE.SphereGeometry(0.036, 24, 18), bulbMat, 0, -0.02, 0, { cast: false }); lamp.userData.bulb = bulb; lamp.userData.bulbMat = bulbMat;
    add(lamp, new THREE.CylinderGeometry(0.014, 0.014, 0.05, 16), mat.cream, 0, 0.045, 0);
    const cl = ROOM.h - LAMP.y - top - 0.02; add(lamp, new THREE.CylinderGeometry(0.0045, 0.0045, cl, 8), mat.cord, 0, top + 0.02 + cl / 2, 0);
    add(lamp, lathe(discProfile(0.065, ROOM.h - LAMP.y - 0.03, ROOM.h - LAMP.y, 0.012, 0, 4), 36), mat.cream); }

  // ---- shelf on the right wall, globe, plant; floor lamp; pictures; beanbag; side table
  const shelf = buildShelf(mat, R); group.add(shelf.group);
  { const fl = new THREE.Group(); fl.name = 'floorLamp'; fl.position.set(ROOM.x1 - 0.2, 0, ROOM.z0 + 0.2); group.add(fl); /* v21: into the window-wall corner, out of the chase lens path (FAILURE_MODES 243) */
    add(fl, lathe(discProfile(0.1, 0, 0.03, 0.014, 0.004, 5), 40), mat.cream); add(fl, new THREE.CylinderGeometry(0.0115, 0.0115, 1.32, 14), mat.chrome, 0, 0.69, 0);
    const sp = []; for (let i = 0; i <= 14; i++) { const a = (i / 14) * Math.PI / 2; sp.push([0.15 * Math.cos(a) + 0.0001, 1.38 + 0.2 * Math.sin(a)]); }
    add(fl, lathe(sp, 48), new THREE.MeshPhysicalMaterial({ color: COL.cream, roughness: 0.6, clearcoat: 0.15, side: THREE.DoubleSide, sheen: 0.4, sheenColor: new THREE.Color(0xfff2e0) }), 0, 0, 0);
    add(fl, new THREE.SphereGeometry(0.03, 16, 12), toy.glow(0xffd9a0, 0), 0, 1.44, 0, { cast: false }); add(fl, new THREE.CylinderGeometry(0.02, 0.02, 0.02, 16), mat.cream, 0, 1.585, 0); }
  { const pics = [[pictureLake(), 0.5, 0.375, 1.32, 0.45], [pictureAbstract(), 0.34, 0.425, 1.28, 1.15]]; for (const [tx, w, h, y, z] of pics) { const p = new THREE.Group(); p.position.set(ROOM.x0, y, z); group.add(p);
      add(p, rbox(0.032, h + 0.07, w + 0.07, 0.014, 3), mat.trim, 0.016, 0, 0); add(p, rbox(0.012, h + 0.03, w + 0.03, 0.006, 2), mat.creamSoft, 0.031, 0, 0);
      add(p, new THREE.PlaneGeometry(w, h).rotateY(Math.PI / 2), new THREE.MeshPhysicalMaterial({ map: tx, roughness: 0.55, clearcoat: 0.5, clearcoatRoughness: 0.12 }), 0.0381, 0, 0, { cast: false }); } }
  { const bag = new THREE.Mesh(beanbagGeo(), mat.coralF); bag.position.set(ROOM.x0 + 0.58, 0, ROOM.z1 - 0.6); bag.rotation.y = 0.7; bag.castShadow = true; bag.receiveShadow = true; group.add(bag);
    const tb = new THREE.Group(); tb.position.set(ROOM.x0 + 0.3, 0, 0.9); group.add(tb);
    add(tb, lathe(discProfile(0.19, 0.36, 0.395, 0.016, 0.002, 5), 44), mat.teal); add(tb, lathe(discProfile(0.12, 0.13, 0.145, 0.006, 0, 3), 36), mat.creamSoft);
    for (let i = 0; i < 3; i++) { const a = i / 3 * TAU + 0.5; capsuleBetween(tb, [Math.cos(a) * 0.085, 0.36, Math.sin(a) * 0.085], [Math.cos(a) * 0.15, 0.03, Math.sin(a) * 0.15], 0.0125, mat.cream); add(tb, new THREE.SphereGeometry(0.0145, 12, 10), mat.rubber, Math.cos(a) * 0.15, 0.0145, Math.sin(a) * 0.15); }
    const bk = add(tb, rbox(0.15, 0.02, 0.11, 0.006, 2), mat.book[1], 0.03, 0.41, -0.01, { rot: [0, 0.4, 0] }); add(tb, rbox(0.12, 0.02, 0.09, 0.006, 2), mat.book[2], 0.0, 0.43, -0.01, { rot: [0, -0.2, 0] }); void bk; }

  // ---- outside: sky, facade, window furniture, snow, town
  const out = buildOutside(mat); group.add(out.group);
  const town = buildTown(); group.add(town.group);
  const snow = buildSnow(); group.add(snow.mesh);

  // ---- lights
  const beam = V3(0.28, -0.76, 1).normalize(); const toMoon = beam.clone().negate(); /* a little steeper than the moon in the sky, so the patch reaches the desk, the stool and the rug */
  const moon = new THREE.DirectionalLight(0xb4c8ff, 5.2); moon.name = 'moon'; const aim = V3(0.15, 0.5, 0.1);
  moon.position.copy(aim).addScaledVector(toMoon, 16); moon.target.position.copy(aim); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); moon.shadow.bias = -0.0003; moon.shadow.normalBias = 0.01;
  group.add(moon, moon.target); moon.updateMatrixWorld(true); moon.target.updateMatrixWorld(true);
  { const cam = new THREE.OrthographicCamera(); cam.position.copy(moon.position); cam.up.set(0, 1, 0); cam.lookAt(aim); cam.updateMatrixWorld(true); const inv = cam.matrixWorld.clone().invert();
    let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9, mnz = 1e9, mxz = -1e9; const P = V3();
    const pts = []; for (const x of [ROOM.x0, ROOM.x1]) for (const y of [0, ROOM.h]) for (const z of [ROOM.z0 - 0.35, ROOM.z1]) pts.push([x, y, z]);
    for (const x of [-1.8, 1.8]) for (const y of [2.6, 3.3]) for (const z of [-2.4, -1.4]) pts.push([x, y, z]);
    for (const [x, y, z] of pts) { P.set(x, y, z).applyMatrix4(inv); mnx = Math.min(mnx, P.x); mxx = Math.max(mxx, P.x); mny = Math.min(mny, P.y); mxy = Math.max(mxy, P.y); mnz = Math.min(mnz, P.z); mxz = Math.max(mxz, P.z); }
    const sc = moon.shadow.camera; sc.left = mnx - 0.1; sc.right = mxx + 0.1; sc.bottom = mny - 0.1; sc.top = mxy + 0.1; sc.near = Math.max(0.1, -mxz - 0.5); sc.far = -mnz + 0.5; sc.updateProjectionMatrix(); moon.userData.shadowSize = [+(mxx - mnx + 0.2).toFixed(2), +(mxy - mny + 0.2).toFixed(2)]; }
  const fill = new THREE.HemisphereLight(0x6f7cb4, 0x2c2842, 1.5); fill.name = 'fill'; group.add(fill);

  // ---- anchors
  const anchors = {
    windowCenter: winC.clone(), sillInside: V3(0, WINDOW.y0, ROOM.z0 + WINDOW.sillDepth / 2), sillOutside: V3(0, WINDOW.y0, ROOM.z0 - ROOM.wallT - 0.14), lampShade: LAMP.clone(),
    deskTopCenter: V3(0, DESK.top, (DESK.z0 + DESK.z1) / 2), shelf: shelf.anchor.clone(),
  };

  // ---- time
  const update = ({ t = 0, snow: amount = 1 } = {}) => {
    snow.mat.uniforms.uTime.value = t; snow.mat.uniforms.uSnow.value = amount; snow.mesh.visible = amount > 0.001;
    out.skyMat.uniforms.uTime.value = t; town.winMat.uniforms.uTime.value = t;
  };
  return { group, chair, lamp, lights: { moon, fill }, update, envScene, anchors, stats: { houses: town.houses, townWindows: town.windows, flakes: snow.count } };
}

// ------------------------------------------------------------------------------------------------ curtain
function curtain(side, rodY, material) {
  const nu = 28, nv = 40, L = 0.92, cx = side * 0.605, zb = ROOM.z0 + 0.075; const pos = [], idx = [], uvs = [];
  for (let j = 0; j <= nv; j++) { const h = j / nv; const hw = h < 0.46 ? lerp(0.085, 0.044, sstep(0.0, 0.46, h)) : lerp(0.044, 0.138, Math.pow(sstep(0.46, 1.0, h), 0.85));
    const amp = 0.007 + 0.021 * sstep(0.3, 1.0, h); const belly = 0.05 * sstep(0.42, 1.0, h); const sweep = side * -0.012 * Math.sin(h * Math.PI);
    for (let i = 0; i <= nu; i++) { const s = i / nu * 2 - 1; const x = cx + sweep + s * hw; const fold = Math.sin((s * 0.5 + 0.5) * Math.PI * 6 + side * 0.7) * amp * (0.35 + 0.65 * (1 - s * s * 0.5));
      const y = rodY - h * L - (h > 0.7 ? 0.018 * (1 - s * s) * sstep(0.7, 1.0, h) : 0); const z = zb + fold + belly * (1 - s * s * 0.3); pos.push(x, y, z); uvs.push(i / nu, h); } }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = material.clone(); m.side = THREE.DoubleSide; const grp = new THREE.Group(); const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true; grp.add(mesh);
  const tieY = rodY - 0.46 * L; const tie = new THREE.Mesh(new THREE.TorusGeometry(1, 0.2, 8, 28).rotateX(Math.PI / 2), toy.plastic(COL.cream, { rough: 0.5 }));
  tie.scale.set(0.058, 0.025, 0.04); tie.position.set(cx + side * -0.012 * Math.sin(0.46 * Math.PI), tieY, zb + 0.004); tie.castShadow = true; grp.add(tie);
  return grp;
}

// ------------------------------------------------------------------------------------------------ bookshelf
function buildShelf(mat, R) {
  const g = new THREE.Group(); g.name = 'shelf'; const xb = ROOM.x1 - 0.005, dpt = 0.3, z0 = 0.0, z1 = 0.98, th = 0.026, H = 1.5; const zc = (z0 + z1) / 2;
  const sm = mat.wood; add(g, rbox(dpt, H, th, 0.01, 3), sm, xb - dpt / 2, H / 2, z0 + th / 2); add(g, rbox(dpt, H, th, 0.01, 3), sm, xb - dpt / 2, H / 2, z1 - th / 2);
  const ys = [0.07, 0.46, 0.83, 1.18, H - th / 2]; for (const y of ys) add(g, rbox(dpt, th, z1 - z0, 0.01, 3), sm, xb - dpt / 2, y, zc);
  add(g, rbox(0.012, H - 0.04, z1 - z0 - 0.05, 0.004, 2), mat.teal, xb - 0.006, H / 2, zc);
  const shelfTop = (i) => ys[i] + th / 2; const zin0 = z0 + th, zin1 = z1 - th;
  const row = (i, from, to, maxH) => { let z = from; while (z < to - 0.03) { const bw = lerp(0.024, 0.05, R()), bh = lerp(0.6, 1.0, R()) * maxH, bd = lerp(0.16, 0.22, R()); if (z + bw > to) break; const m = mat.book[Math.floor(R() * mat.book.length)];
      const bx = xb - 0.016 - bd / 2 - R() * 0.012; add(g, rbox(bd, bh, bw, 0.006, 2), m, bx, shelfTop(i) + bh / 2, z + bw / 2);
      if (R() < 0.6) add(g, rbox(0.006, bh * 0.16, bw - 0.004, 0.002, 1), mat.pages, bx - bd / 2 - 0.0005, shelfTop(i) + bh * (0.5 + R() * 0.25), z + bw / 2, { cast: false }); z += bw + 0.002; if (R() < 0.1) z += 0.04; } return z; };
  // bottom: two rounded storage boxes
  for (const [z, w, hh, m] of [[0.2, 0.3, 0.22, mat.coral], [0.62, 0.36, 0.2, mat.mustardP]]) { add(g, rbox(0.24, hh, w, 0.03, 4), m, xb - 0.15, shelfTop(0) + hh / 2, z); add(g, rbox(0.255, 0.03, w + 0.015, 0.012, 3), mat.cream, xb - 0.15, shelfTop(0) + hh + 0.012, z); }
  row(1, zin0 + 0.01, zin1 - 0.01, 0.3); const zEnd = row(3, zin0 + 0.01, zin0 + 0.5, 0.28);
  { const b = add(g, rbox(0.17, 0.26, 0.032, 0.006, 2), mat.book[3], xb - 0.12, shelfTop(3) + 0.12, zEnd + 0.1, { rot: [0.32, 0, 0] }); void b; }
  row(3, zin0 + 0.64, zin1 - 0.01, 0.26);
  // globe on the third shelf
  { const gl = new THREE.Group(); gl.position.set(xb - 0.16, shelfTop(2), 0.5); g.add(gl); add(gl, lathe(discProfile(0.06, 0, 0.016, 0.007, 0.002, 4), 32), mat.cream); add(gl, new THREE.CylinderGeometry(0.008, 0.008, 0.07, 12), mat.cream, 0, 0.05, 0);
    const ax = new THREE.Group(); ax.position.y = 0.155; ax.rotation.z = 0.4; gl.add(ax); add(ax, new THREE.SphereGeometry(0.075, 40, 28), new THREE.MeshPhysicalMaterial({ map: globeTexture(), roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.12 }), 0, 0, 0, { rot: [0, 1.0, 0] });
    add(ax, new THREE.TorusGeometry(0.087, 0.0045, 8, 40, Math.PI), mat.gold, 0, 0, 0, { rot: [0, Math.PI / 2, 0] }); const gm = add(gl, new THREE.SphereGeometry(0.012, 12, 10), mat.gold, 0, 0.088, 0); void gm; }
  row(2, zin0 + 0.01, 0.4, 0.26); row(2, 0.62, zin1 - 0.01, 0.2);
  // the small plant on top of the shelf
  { const pt = new THREE.Group(); pt.position.set(xb - 0.15, H + 0.0, 0.5); g.add(pt); add(pt, lathe([[0, 0], [0.04, 0], [0.046, 0.005], [0.058, 0.07], [0.062, 0.078], [0.062, 0.084], [0.058, 0.088], [0.052, 0.088], [0.052, 0.076], [0, 0.076]], 36), mat.teal); add(pt, new THREE.CircleGeometry(0.052, 24).rotateX(-Math.PI / 2), mat.soil, 0, 0.0765, 0);
    for (let i = 0; i < 14; i++) { const az = i * 2.4, tilt = 0.25 + R() * 0.7, len = 0.1 + R() * 0.1; const pv = new THREE.Group(); pv.position.y = 0.078; pv.rotation.y = az; const inner = new THREE.Group(); inner.rotation.z = -tilt; pv.add(inner);
      add(inner, new THREE.CylinderGeometry(0.0025, 0.0025, len * 0.6, 6), mat.sage, 0, len * 0.3, 0); add(inner, new THREE.SphereGeometry(1, 16, 12), i % 3 === 0 ? mat.sage : toy.plastic(0x5f9a6a, { rough: 0.55, coat: 0.3 }), 0, len * 0.72, 0, { scale: [0.034, len * 0.3, 0.008] }); pt.add(pv); } }
  return { group: g, anchor: V3(xb - 0.15, 0.8, 0.5) };
}

// ------------------------------------------------------------------------------------------------ beanbag (a smooth blended field)
function beanbagGeo() {
  const sdf = (p) => { let d = sdEllipsoid(p, [0, 0.2, 0], [0.38, 0.21, 0.34]); d = smin(d, sdEllipsoid(p, [-0.1, 0.3, -0.05], [0.25, 0.22, 0.26]), 0.14); d = smin(d, sdEllipsoid(p, [0.12, 0.13, 0.08], [0.36, 0.12, 0.33]), 0.12);
    d = smax(d, -sdSphere(p, [0.07, 0.5, 0.09], 0.2), 0.1); return Math.max(d, 0.006 - p.y); };
  return surfaceNets(sdf, [-0.5, -0.02, -0.46], [0.5, 0.56, 0.46], 0.01);
}

// ------------------------------------------------------------------------------------------------ snowfall (instanced camera-facing quads; position is a pure function of the time uniform)
function buildSnow(count = 4000) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(new Array(12).fill(0), 3)); g.setAttribute('corner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2)); g.setIndex([0, 1, 2, 2, 1, 3]);
  const R = rngOf(909), A = new Float32Array(count * 4), B = new Float32Array(count * 4); for (let i = 0; i < count; i++) { for (let k = 0; k < 4; k++) { A[i * 4 + k] = R(); B[i * 4 + k] = R(); } B[i * 4 + 0] = Math.pow(B[i * 4 + 0], 1.3); }
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(B, 4)); g.instanceCount = count;
  const mat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uSnow: { value: 1 }, uResH: { value: 1920 }, uWin: { value: V3(0, 1.34, -1.6) }, uCol: { value: new THREE.Color().setRGB(0.62, 0.74, 1.0, THREE.LinearSRGBColorSpace) } },
    vertexShader: SNOW_VS, fragmentShader: SNOW_FS, transparent: true, depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = false; mesh.renderOrder = -50; mesh.name = 'snowfall'; mesh.userData.noBatch = true;
  const sz = new THREE.Vector2(); mesh.onBeforeRender = (r) => { r.getDrawingBufferSize(sz); mat.uniforms.uResH.value = sz.y || 1920; };
  return { mesh, mat, count };
}

// ------------------------------------------------------------------------------------------------ outside: sky dome, facade, window trim, snow on the sill and the eave
function buildOutside(mat) {
  const group = new THREE.Group(); group.name = 'outside'; const ww = WINDOW.x1 - WINDOW.x0, wh = WINDOW.y1 - WINDOW.y0;
  // sky dome (radius 300, follows the camera, drawn at the far plane)
  const skyMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uMoonDir: { value: MOON_DIR.clone().normalize() }, uMoonR: { value: 0.055 }, uMoonGain: { value: 1 } }, vertexShader: SKY_VS, fragmentShader: SKY_FS, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 64, 32), skyMat); sky.frustumCulled = false; sky.renderOrder = -100; sky.castShadow = false; sky.receiveShadow = false; sky.name = 'sky'; sky.userData.noBatch = true;
  sky.onBeforeRender = (r, s, cam) => { sky.position.setFromMatrixPosition(cam.matrixWorld); sky.updateMatrixWorld(true); }; group.add(sky);
  // snowy ground
  add(group, new THREE.PlaneGeometry(70, 32).rotateX(-Math.PI / 2), mat.ground, 0, -2.6, -14, { cast: false, receive: false, name: 'ground' });
  // facade: horizontal boards, cut around the window; a dark backing behind them; corner posts; a parapet with snow
  const zOut = ROOM.z0 - ROOM.wallT, bz = zOut - 0.03, FW = 8, y0 = -2.6, pitch = 0.2;
  { const s = new THREE.Shape(); s.moveTo(-4.1, y0); s.lineTo(4.1, y0); s.lineTo(4.1, 3.3); s.lineTo(-4.1, 3.3); s.closePath(); const h = new THREE.Path(); h.moveTo(WINDOW.x0, WINDOW.y0); h.lineTo(WINDOW.x0, WINDOW.y1); h.lineTo(WINDOW.x1, WINDOW.y1); h.lineTo(WINDOW.x1, WINDOW.y0); h.closePath(); s.holes.push(h);
    add(group, new THREE.ShapeGeometry(s).rotateY(Math.PI), mat.backing, 0, 0, zOut + 0.004, { name: 'backing' }); }
  const hx = 0.64; let nb = 0;
  for (let n = 0; n < 29; n++) { const yc = y0 + n * pitch + pitch / 2, inWin = yc > 0.6 && yc < 2.2; const m = mat.board[(n * 7) % 3];
    const piece = (xa, xb) => { add(group, rbox(xb - xa, pitch - 0.004, 0.06, 0.02, 2), m, (xa + xb) / 2, yc, bz); nb++; };
    if (inWin) { piece(-FW / 2, -hx); piece(hx, FW / 2); } else piece(-FW / 2, FW / 2); }
  for (const sx of [-1, 1]) add(group, rbox(0.16, 6.1, 0.1, 0.05, 3), mat.trim, sx * (FW / 2 + 0.04), 0.5, zOut - 0.05);
  add(group, rbox(FW + 0.4, 0.17, 0.34, 0.075, 4), mat.snow, 0, 3.32, zOut - 0.11);
  // window trim on the outside: casing, outer sill, drip cap
  { const cz = zOut - 0.075 - 0.005, ct = 0.075; const fr = (w, h, d, x, y, z, r = 0.014) => add(group, rbox(w, h, d, r, 3), mat.trim, x, y, z);
    fr(ww + 0.04 + 2 * 0.16, 0.16, 0.056, 0, WINDOW.y1 + 0.05, cz); for (const sx of [-1, 1]) fr(0.16, wh + 0.05, 0.05, sx * (ww / 2 + 0.02 + 0.06), (WINDOW.y0 + WINDOW.y1) / 2 + 0.025 - 0.02, cz);
    fr(ww + 0.04 + 2 * 0.22, 0.04, 0.12, 0, WINDOW.y1 + 0.145, cz - 0.03, 0.018); void ct; }
  // the sill's outer half and the snow cushion on it
  const cushion = (p) => { let d = sdCapsule(p, [-0.5, 0.708, -1.6], [0.5, 0.708, -1.6], 0.042, 0.042); d = smin(d, sdEllipsoid(p, [-0.3, 0.7, -1.6], [0.22, 0.062, 0.075]), 0.04); d = smin(d, sdEllipsoid(p, [0.2, 0.71, -1.6], [0.26, 0.068, 0.07]), 0.04); d = smin(d, sdEllipsoid(p, [0.02, 0.69, -1.615], [0.55, 0.045, 0.09]), 0.03);
    d = smin(d, sdEllipsoid(p, [0.52, 0.69, -1.6], [0.11, 0.05, 0.08]), 0.04); return Math.max(d, 0.658 - p.y); };
  add(group, sdfMesh(cushion, [-0.7, 0.64, -1.72], [0.7, 0.82, -1.46], 0.007), mat.snow, 0, 0, 0, { name: 'sillSnow' });
  // snow tufts in the bottom corners of the panes, just outside the glass
  { const iy0 = WINDOW.y0 + 0.07, iy1 = WINDOW.y1 - 0.06, ym = (iy0 + iy1) / 2, iw = ww - 0.12, gz = ROOM.z0 - 0.085 - 0.025;
    for (const [tx, ty, k] of [[-iw / 2 + 0.05, iy0, 1.0], [-0.07, iy0, 0.8], [0.07, iy0, 0.8], [iw / 2 - 0.05, iy0, 1.0], [-iw / 2 + 0.04, ym + 0.018, 0.55], [-0.06, ym + 0.018, 0.5], [0.06, ym + 0.018, 0.5], [iw / 2 - 0.04, ym + 0.018, 0.55]]) {
      const sdf = (p) => { let d = sdEllipsoid(p, [tx, ty + 0.006, gz], [0.05 * k, 0.026 * k, 0.021]); d = smin(d, sdEllipsoid(p, [tx + 0.03 * k, ty + 0.008, gz], [0.03 * k, 0.02 * k, 0.02]), 0.02); d = smin(d, sdEllipsoid(p, [tx - 0.026 * k, ty + 0.012, gz], [0.026 * k, 0.026 * k, 0.02]), 0.02); return Math.max(d, ty - 0.004 - p.y); };
      add(group, sdfMesh(sdf, [tx - 0.1 * k, ty - 0.01, gz - 0.04], [tx + 0.1 * k, ty + 0.07 * k, gz + 0.04], 0.004), mat.snow, 0, 0, 0, { cast: false }); } }
  // the little roof eave over the window with its snow cap and icicles
  { const ez = zOut - 0.37, eY = 3.0; add(group, rbox(3.3, 0.1, 0.72, 0.04, 4), mat.trim, 0, eY, ez, { rot: [0, 0, 0] }); add(group, rbox(3.0, 0.07, 0.04, 0.02, 3), mat.trim, 0, eY - 0.085, ez - 0.34);
    const cap = (p) => { let d = sdRoundBox(p, [0, eY + 0.1, ez], [1.6, 0.05, 0.38], 0.05); d = smin(d, sdCapsule(p, [-1.58, eY + 0.07, ez - 0.4], [1.58, eY + 0.07, ez - 0.4], 0.08, 0.08), 0.08);
      for (let i = 0; i < 6; i++) { const cx = -1.2 + i * 0.48 + ((i * 37) % 7) * 0.02; d = smin(d, sdEllipsoid(p, [cx, eY + 0.15, ez - 0.1 + ((i % 3) - 1) * 0.1], [0.28, 0.085, 0.24]), 0.1); } return d; };
    add(group, sdfMesh(cap, [-1.8, eY - 0.03, ez - 0.55], [1.8, eY + 0.34, ez + 0.45], 0.014), mat.snow, 0, 0, 0, { name: 'eaveSnow' });
    const IR = rngOf(55); for (let i = 0; i < 15; i++) { const x = -1.45 + i * 0.207 + (IR() - 0.5) * 0.08, Lg = 0.07 + Math.pow(IR(), 1.4) * 0.28, r = 0.011 + IR() * 0.008; const pr = [[0, -Lg], [r * 0.25, -Lg + 0.012], [r * 0.55, -Lg * 0.6], [r * 0.85, -Lg * 0.25], [r, 0.0], [r * 0.9, 0.03], [0, 0.03]];
      add(group, lathe(pr, 14), mat.ice, x, eY - 0.03, ez - 0.4 + (IR() - 0.5) * 0.04, { cast: false }); } }
  return { group, skyMat };
}

// ------------------------------------------------------------------------------------------------ environment scenes for stage.envFromScene()
function envScene(kind = 'night') {
  const s = new THREE.Scene(); const warm = kind === 'warm'; const C = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
  const quad = (w, h, x, y, z, rx, ry, color, extra = {}) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial(Object.assign({ color, side: THREE.DoubleSide, fog: false }, extra))); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); s.add(m); return m; };
  const W = ROOM.x1 - ROOM.x0, D = ROOM.z1 - ROOM.z0, cz = (ROOM.z0 + ROOM.z1) / 2;
  const cF = warm ? C(0.62, 0.26, 0.34) : C(0.030, 0.022, 0.022), cC = warm ? C(1.1, 0.78, 0.42) : C(0.010, 0.013, 0.030), cL = warm ? C(0.95, 0.46, 0.5) : C(0.016, 0.021, 0.042), cR = warm ? C(1.0, 0.58, 0.38) : C(0.016, 0.021, 0.042), cFr = warm ? C(0.9, 0.5, 0.36) : C(0.020, 0.024, 0.045), cB = warm ? C(0.85, 0.44, 0.38) : C(0.018, 0.024, 0.048);
  quad(W, D, 0, 0, cz, Math.PI / 2, 0, cF); quad(W, D, 0, ROOM.h, cz, Math.PI / 2, 0, cC); quad(D, ROOM.h, ROOM.x0, ROOM.h / 2, cz, 0, Math.PI / 2, cL); quad(D, ROOM.h, ROOM.x1, ROOM.h / 2, cz, 0, Math.PI / 2, cR); quad(W, ROOM.h, 0, ROOM.h / 2, ROOM.z1, 0, 0, cFr);
  const bz = ROOM.z0, ww = WINDOW.x1 - WINDOW.x0, wh = WINDOW.y1 - WINDOW.y0;
  quad(W, WINDOW.y0, 0, WINDOW.y0 / 2, bz, 0, 0, cB); quad(W, ROOM.h - WINDOW.y1, 0, (ROOM.h + WINDOW.y1) / 2, bz, 0, 0, cB);
  quad(WINDOW.x0 - ROOM.x0, wh, (ROOM.x0 + WINDOW.x0) / 2, (WINDOW.y0 + WINDOW.y1) / 2, bz, 0, 0, cB); quad(ROOM.x1 - WINDOW.x1, wh, (ROOM.x1 + WINDOW.x1) / 2, (WINDOW.y0 + WINDOW.y1) / 2, bz, 0, 0, cB);
  // the window: a night sky with a halo and a bright moon, seen through the opening
  const skyTex = canvasTex(8, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0a1642'); gr.addColorStop(0.55, '#1d2a78'); gr.addColorStop(1, '#4b3f94'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  quad(ww, wh, 0, (WINDOW.y0 + WINDOW.y1) / 2, bz - 0.04, 0, 0, C(1.3, 1.3, 1.5), { map: skyTex });
  const haloTex = canvasTex(128, 128, (g) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });
  const mp = V3(-0.364, 1.546, bz - 0.06); const halo = quad(0.62, 0.62, mp.x, mp.y, mp.z, 0, 0, C(0.5, 0.65, 1.6), { map: haloTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }); void halo;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.075, 40), new THREE.MeshBasicMaterial({ color: C(11, 12, 15), fog: false })); disc.position.set(mp.x, mp.y, mp.z + 0.002); s.add(disc);
  return s;
}
