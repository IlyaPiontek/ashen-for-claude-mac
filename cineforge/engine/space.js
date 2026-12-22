// CineForge — deep space (v23, ASHEN): a camera-centred dome that draws the sky of an astrophotograph, with a black hole
// ray-traced inside the same shader. Everything is computed per pixel from the view direction (no textures, no HDRIs):
//  - stars: five seeded 3D-cell layers on the unit sphere (seamless, no horizon), power-law brightness, blackbody tints;
//    each star is a Gaussian sized by the pixel footprint (1-2 px on any lens); deeper layers fade in on longer lenses
//  - the Milky Way: a band with a warm bulge, mottled star clouds, reddening dust lanes and a rift; faint emission nebulae
//  - the sun: a small HDR disc with limb darkening and a short soft glow (bloom does the rest)
//  - the black hole: per pixel the photon orbit is integrated in the Schwarzschild metric (Binet equation
//    u'' = -u + 1.5 u^2 with u = rs/r, RK4 in the orbit angle, adaptive steps). Every crossing of the thin accretion disk is
//    composited front to back (temperature, Keplerian streaks, Doppler beaming, gravitational redshift); a ray that escapes
//    samples the sky in its bent direction (lensed stars, Einstein ring); a ray that falls in is black.
// The dome follows the camera in onBeforeRender (noBatch). Fog off. Depth write off: DOF treats it as infinity.
import * as THREE from 'three';

const V3 = (a) => (a && a.isVector3 ? a.clone() : new THREE.Vector3(...a));
const L_RGB = [0.610, 0.550, 0.465];   // effective wavelengths (um) of the three channels for the blackbody tints
const bbRaw = (T) => L_RGB.map((l) => 1 / (l ** 5 * (Math.exp(14388 / (l * T)) - 1)));
const BB65 = bbRaw(6500);              // white balance: a 6500 K blackbody is white

const VS = /* glsl */`varying vec3 vDir; void main(){ vDir = (modelMatrix * vec4(position, 0.0)).xyz; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;

const FS = /* glsl */`
precision highp float; precision highp int;
uniform vec3 uCam, uSunDir, uSunCol, uGalPole, uGalCentre;
uniform float uExposure, uStarGain, uMWGain, uNebGain, uSunGain, uSunRad, uGlowGain;
uniform vec3 uNebDir[3]; uniform vec4 uNebPar[3]; uniform vec3 uNebCore[3]; uniform vec3 uNebEdge[3];
uniform float uBH, uRs, uTime, uSpin, uSpinDir, uTin, uTq, uDiskAlpha, uRing;
uniform vec3 uBHPos, uDiskN, uDiskA1, uDiskA2; uniform vec4 uDisk;
varying vec3 vDir;
#define FLOWP 7.0
const vec3 BB65 = vec3(${BB65.map((x) => x.toFixed(6)).join(',')});
const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);
const mat3 ROT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
uvec3 pcg3d(uvec3 v){ v = v*1664525u + 1013904223u; v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y; v ^= v >> 16u; v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y; return v; }
float hash13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y)*p.z); }
float vnoise(vec3 x){ vec3 i = floor(x), f = x - i; f = f*f*(3.0 - 2.0*f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1.0,0.0,0.0)), f.x), mix(hash13(i + vec3(0.0,1.0,0.0)), hash13(i + vec3(1.0,1.0,0.0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0.0,0.0,1.0)), hash13(i + vec3(1.0,0.0,1.0)), f.x), mix(hash13(i + vec3(0.0,1.0,1.0)), hash13(i + vec3(1.0,1.0,1.0)), f.x), f.y), f.z); }
/* fbm whose octaves stop (fading to their mean) once a feature gets smaller than about two pixels: fp = cycles per pixel of the base octave */
float fbmA(vec3 p, float fp){ float s = 0.0, a = 0.5;
  for(int i = 0; i < 8; i++){ float lod = 1.0 - smoothstep(0.18, 0.4, fp); if(lod <= 0.0) break; s += a*lod*(vnoise(p) - 0.5); p = ROT*p*2.03 + 1.7; a *= 0.5; fp *= 2.03; }
  return 0.5 + s; }
vec3 bbRaw(float T){ vec3 l = vec3(${L_RGB.join(',')}); vec3 x = min(14388.0/(l*max(T, 800.0)), 80.0); return 1.0/(l*l*l*l*l*(exp(x) - 1.0)); }
vec3 bbCol(float T){ vec3 p = bbRaw(T)/BB65; return p/max(dot(p, LUM), 1e-30); }   /* luminance 1 */
`;

const FS_SKY = /* glsl */`
/* cheap analytic star density of the Milky Way (evaluated per cell, so a star never depends on the pixel looking at it) */
float mwDens(vec3 s){ float sl = dot(s, uGalPole), cc = dot(s, uGalCentre); return exp(-sl*sl*60.0)*(0.45 + 0.55*max(cc, 0.0)) + 1.6*exp((cc - 1.0)*10.0 - sl*sl*25.0); }
/* one star layer: cells of size 1/K on the sphere of radius K; a cell holds at most one star, which lies ON the sphere inside
   its own cell (else it is dropped), so the 2x2x2 nearest cells hold every star closer than half a cell: no clipped stars.
   b = (faintest peak, power-law exponent, brightest peak); pxS = pixel footprint in sky directions (rad) */
vec3 starLayer(vec3 d, float K, float dens, vec3 b, float pxS, int salt, float mwk, mat2 Ji, vec3 t1, vec3 t2, float mu, float halo){
  float reach = 0.5/K; float lod = 1.0 - smoothstep(0.4, 0.62, 3.0*0.7*pxS/reach); if(lod <= 0.0) return vec3(0.0);
  vec3 g = d*K; vec3 c = floor(g); vec3 o = step(0.5, g - c)*2.0 - 1.0; vec3 acc = vec3(0.0);
  for(int i = 0; i < 8; i++){
    vec3 cc = c + vec3(float(i & 1), float((i >> 1) & 1), float((i >> 2) & 1))*o;
    uvec3 h1 = pcg3d(uvec3(ivec3(cc) + 16384) + uvec3(uint(salt)*2654435u, uint(salt)*97u, 0u)); vec3 r1 = vec3(h1)*(1.0/4294967296.0);
    float dn = dens*(1.0 + mwk*mwDens(normalize(cc + 0.5))); if(r1.x > dn) continue;
    uvec3 h2 = (h1.yzx ^ (h1 >> 15u))*747796405u + 2891336453u; h2 ^= h2 >> 13u; vec3 r2 = vec3(h2)*(1.0/4294967296.0);
    vec3 sp = normalize(cc + r2); if(any(notEqual(floor(sp*K), cc))) continue;
    vec3 dl = sp - d; float a = length(dl); if(a >= reach) continue;
    vec2 s = Ji*vec2(dot(dl, t1), dot(dl, t2));                    /* offset on screen, in pixels (through the lens map) */
    float s2 = dot(s, s); if(s2 > 64.0) continue;
    float F = min(b.x*pow(max(r1.y, 1e-6), -b.y), b.z);
    float w = (exp(-s2/(2.0*0.49)) + halo*F*0.012*exp(-s2/(2.0*5.3)))*smoothstep(reach, 0.62*reach, a);
    acc += mix(vec3(1.0), bbCol(3300.0*exp2(2.2*r1.z)), 0.55)*(F*w);
  }
  return acc*lod*mu; }
/* point stars: a 0.7 px Gaussian on screen wherever the (lensed) sky maps them; brightened by the lens magnification mu */
vec3 stars(vec3 D, float pxS, mat2 Ji, vec3 t1, vec3 t2, float mu){
  vec3 s = starLayer(D, 18.0, 0.85, vec3(0.20, 0.95, 4.0), pxS, 1, 0.0, Ji, t1, t2, mu, 1.0);
  s += starLayer(D, 45.0, 0.70, vec3(0.06, 0.75, 1.2), pxS, 2, 0.3, Ji, t1, t2, mu, 0.0);
  s += starLayer(D, 110.0, 0.50, vec3(0.028, 0.6, 0.5), pxS, 3, 1.2, Ji, t1, t2, mu, 0.0);
  float tele = mix(1.0, 2.2, smoothstep(5e-4, 1.2e-4, pxS));      /* long lenses resolve the faint stars (a deeper exposure per pixel) */
  s += starLayer(D, 260.0, 0.42, vec3(0.018, 0.45, 0.15)*tele, pxS, 4, 1.8, Ji, t1, t2, mu, 0.0);
  s += starLayer(D, 600.0, 0.38, vec3(0.013, 0.35, 0.05)*tele, pxS, 5, 2.0, Ji, t1, t2, mu, 0.0);
  /* soft knee on the peaks (<= ~1.7): a star core never trips the bloom threshold (UnrealBloom draws a point as a square);
     the in-shader halo gives the bright ones their glow instead */
  float m = max(s.r, max(s.g, s.b)); if(m > 0.8){ float x = m - 0.8; s *= (0.8 + x/(1.0 + x/0.9))/m; }
  return s*uStarGain; }
/* the Milky Way: returns the glow; ext = dust transmission for the stars behind it */
vec3 milkyWay(vec3 D, float px, out float ext){
  ext = 1.0; float sl = clamp(dot(D, uGalPole), -1.0, 1.0); float lat = asin(sl);
  vec3 Ey = cross(uGalPole, uGalCentre); float lon = atan(dot(D, Ey), dot(D, uGalCentre));
  float cen = exp(-lon*lon/(2.0*1.0*1.0));
  float thin = exp(-lat*lat/(2.0*0.05*0.05)), thick = exp(-lat*lat/(2.0*0.15*0.15)), halo = exp(-lat*lat/(2.0*0.42*0.42));
  float bulge = exp(-(lon*lon + lat*lat*2.0)/(2.0*0.21*0.21));
  float glow = (0.55*thin + 0.32*thick + 0.05*halo)*(0.22 + 0.78*cen) + 1.1*bulge; if(glow < 0.004) return vec3(0.0);
  /* star clouds and the grain of unresolved stars */
  float cl = fbmA(D*4.5 + 3.1, 9.0*px), fine = fbmA(D*70.0 + 7.3, 70.0*px);
  glow *= (0.3 + 1.5*smoothstep(0.32, 0.78, cl))*(0.72 + 0.56*fine);
  /* dust: filaments stretched along the plane, hugging it; the rift along the centre (only near the plane) */
  float tau = 0.0;
  if(abs(lat) < 0.36){
    vec3 q = vec3(dot(D, uGalCentre), dot(D, Ey), sl*3.2);
    float du = fbmA(q*6.0 + 11.0, 2.0*6.0*3.2*px), du2 = fbmA(q*15.0 + 4.0, 2.0*15.0*3.2*px);
    float lanes = smoothstep(0.47, 0.70, du)*exp(-lat*lat/(2.0*0.085*0.085));
    float rl = lat - 0.012 - 0.03*(du2 - 0.5);
    float rift = exp(-rl*rl/(2.0*0.016*0.016))*exp(-lon*lon/(2.0*0.9*0.9))*smoothstep(0.3, 0.6, du2);
    tau = 1.7*lanes + 1.6*rift + 0.5*smoothstep(0.55, 0.8, du2)*thin; }
  ext = exp(-tau);
  vec3 tint = mix(vec3(0.78, 0.83, 0.95), vec3(1.0, 0.78, 0.55), clamp(bulge*1.4 + cen*0.25, 0.0, 1.0));
  return tint*glow*exp(-tau*vec3(0.75, 1.0, 1.35))*uMWGain; }
/* emission nebulae: soft clouds with filaments; core colour inside, edge colour outside (low saturation) */
vec3 nebulae(vec3 D, float px){ vec3 acc = vec3(0.0);
  for(int i = 0; i < 3; i++){ vec4 P = uNebPar[i]; if(P.y <= 0.0) continue;
    float a = length(D - uNebDir[i]); if(a > P.x*1.7) continue;
    float x = a/P.x; float f = 2.6/P.x; vec3 p = D*f + P.z;
    float m = fbmA(p, f*px); float ri = 1.0 - abs(2.0*fbmA(p*2.2 + 5.0, 2.2*f*px) - 1.0);
    float env = exp(-x*x*2.2);
    float dens = env*((0.2 + 0.8*smoothstep(0.3, 0.85, m))*smoothstep(0.2, 0.6, m)*0.6 + pow(ri, 6.0)*P.w*0.45*smoothstep(0.35, 0.7, m));
    vec3 col = mix(uNebEdge[i], uNebCore[i], smoothstep(0.15, 0.7, dens*(1.2 - 0.5*x)));
    acc += col*dens*P.y; }
  return acc*uNebGain; }
/* the sun: limb-darkened HDR disc + a short soft glow */
vec3 sun(vec3 D, float px){ float a = length(D - uSunDir); float R = uSunRad;
  float disc = 1.0 - smoothstep(R - px*0.7, R + px*0.7, a); float x = min(a/R, 1.0);
  vec3 c = uSunCol*uSunGain*disc*(0.45 + 0.55*sqrt(1.0 - x*x));
  c += uSunCol*vec3(1.0, 0.93, 0.82)*uGlowGain*(6.0*exp(-a/(R*1.6)) + 0.5*exp(-a/0.025) + 0.05*exp(-a/0.12));
  return c; }
`;

const FS_BH = /* glsl */`
/* the accretion disk where a ray crosses its plane: x position (rs units, BH at origin), r = |x|, Lz = the photon's angular
   momentum about the disk axis (E = 1), mu = |cos| of the ray to the disk normal, pxD = pixel footprint at that distance (rs).
   Returns (emitted light already times its opacity, opacity). */
vec4 diskAt(vec3 x, float r, float Lz, float mu, float pxD){
  float rin = uDisk.x, rout = uDisk.y;
  float edge = smoothstep(rin*0.98, rin*1.14, r)*(1.0 - smoothstep(rout*0.6, rout, r)); if(edge <= 0.0) return vec4(0.0);
  float th = atan(dot(x, uDiskA2), dot(x, uDiskA1)); float lr = log(r/rin);
  float om = uSpinDir*uSpin*pow(r/rin, -1.5);                   /* Keplerian: inner faster (film rad/s) */
  float acc = 0.0, w2 = 0.0;
  /* two flow-map layers, each restarting every FLOWP s with a new seed (bounded shear, no winding-up into moire) */
  for(int k = 0; k < 2; k++){
    float ph = uTime/FLOWP + float(k)*0.5; float idx = floor(ph); float f = ph - idx; float w = 1.0 - abs(2.0*f - 1.0);
    float a = th - om*f*FLOWP + idx*2.399 + float(k)*1.3;
    vec3 q = vec3(cos(a)*2.0, sin(a)*2.0, lr*13.0 + idx*3.7 + float(k)*9.1);
    vec3 q2 = vec3(cos(a)*7.0, sin(a)*7.0, lr*52.0 + idx*1.9 + float(k)*4.3);
    float v = 0.62*fbmA(q, 13.0*pxD/r) + 0.38*fbmA(q2, 52.0*pxD/r);
    acc += w*(v - 0.5); w2 += w*w; }
  float nn = 0.5 + acc/sqrt(max(w2, 1e-4));                       /* variance-preserving blend: no contrast pumping */
  float streak = smoothstep(0.30, 0.76, nn);
  float x01 = clamp((r - rin)/(rout - rin), 0.0, 1.0);
  float Tr = uTin*pow(r/rin, -uTq);
  float Om = sqrt(0.5/(r*r*r));                                    /* true orbital speed (units c/rs) for the shift */
  float g = sqrt(max(1.0 - 1.5/r, 0.02))/max(1.0 - uSpinDir*Om*Lz, 0.05);
  g = pow(g, uDisk.w);                                              /* artistic strength of beaming + redshift */
  vec3 c = bbCol(Tr*g);
  c = max(mix(vec3(dot(c, LUM)), c, 1.35), 0.0);                 /* a touch more colour: AgX greys out bright hues */
  float I = uDisk.z*pow(Tr/uTin, 1.5)*g*g*g*(0.22 + 0.78*streak)*edge;
  float al = uDiskAlpha*(0.35 + 0.65*streak)*mix(1.0, 0.4, x01)*edge;
  al = 1.0 - pow(max(1.0 - al, 0.0), 1.0/max(mu, 0.06));          /* a thin slab seen edge-on is optically thicker */
  return vec4(c*I*al, al); }
float binet(float u){ return -u + 1.5*u*u; }
/* trace the view ray d from the camera past the black hole. dcol/T: disk light and transmission in front of what lies
   behind; D: bent direction of an escaping ray; capt = 1 if it fell in. */
void traceBH(vec3 d, float px0, inout vec3 dcol, inout float T, inout vec3 D, inout float capt){
  vec3 o = (uCam - uBHPos)/uRs; float r0 = length(o); vec3 e1 = o/r0;
  float dr = dot(d, e1); vec3 tv = d - dr*e1; float dt = length(tv);
  if(dt < 1e-6){ if(dr < 0.0) capt = 1.0; return; }
  vec3 e2 = tv/dt; float b = r0*dt;
  if(b > 80.0){                                                     /* weak field: analytic deflection (1st + 2nd order) */
    float s0 = dot(o, d); float k = 1.0 - s0/sqrt(s0*s0 + b*b); float al = k/b + 0.5*k*2.945/(b*b);
    vec3 pc = (o - s0*d)/b; D = normalize(d - al*pc); return; }
  float u = 1.0/r0, up = -u*dr/dt;
  float binv = sqrt(max(up*up + u*u*(1.0 - u), 1e-12));            /* 1/b of the orbit */
  float Lz = -dot(cross(e1, e2), uDiskN)/binv;
  float n1 = dot(e1, uDiskN), n2 = dot(e2, uDiskN); float sP = n1;
  float phi = 0.0; bool done = false;
  for(int i = 0; i < 220; i++){
    float h = min(mix(0.12, 0.05, smoothstep(0.08, 0.5, u)), 0.04/max(abs(up), 1e-3));
    float k1u = up, k1v = binet(u);
    float k2u = up + 0.5*h*k1v, k2v = binet(u + 0.5*h*k1u);
    float k3u = up + 0.5*h*k2v, k3v = binet(u + 0.5*h*k2u);
    float k4u = up + h*k3v, k4v = binet(u + h*k3u);
    float uN = u + h*(k1u + 2.0*k2u + 2.0*k3u + k4u)/6.0, upN = up + h*(k1v + 2.0*k2v + 2.0*k3v + k4v)/6.0;
    float phN = phi + h; float sN = cos(phN)*n1 + sin(phN)*n2;
    if(sP*sN < 0.0 && T > 0.004){                                    /* crosses the disk plane in this step */
      float f = sP/(sP - sN); float uc = mix(u, uN, f);
      if(uc > 0.0){ float rc = 1.0/uc;
        if(rc > uDisk.x*0.97 && rc < uDisk.y){ float pc = phi + h*f; float cp = cos(pc), sp = sin(pc);
          vec3 er = cp*e1 + sp*e2, ep = -sp*e1 + cp*e2; vec3 x = rc*er;
          vec3 v = normalize(-mix(up, upN, f)/(uc*uc)*er + rc*ep); float mu = abs(dot(v, uDiskN));
          vec4 e = diskAt(x, rc, Lz, mu, px0*max(length(o - x), 1.0));
          dcol += T*e.rgb; T *= 1.0 - e.a; } } }
    if(uN <= 0.0){ float f = u/(u - uN); float pf = phi + h*f; D = cos(pf)*e1 + sin(pf)*e2; done = true; break; }
    if(uN >= 1.0){ capt = 1.0; done = true; break; }
    u = uN; up = upN; phi = phN; sP = sN;
  }
  if(!done) capt = 1.0;                                             /* still circling the photon sphere: call it captured */
  /* the photon ring: a thin glow just outside the critical impact parameter (b = 2.598 rs) */
  if(uRing > 0.0){ float db = 1.0/binv - 2.598; dcol += T*uRing*vec3(1.0, 0.82, 0.62)*exp(-max(db, 0.0)/0.035)*smoothstep(-0.01, 0.0, db); }
}
`;

const FS_MAIN = /* glsl */`
void main(){
  vec3 d = normalize(vDir); float px0 = max(length(fwidth(d)), 1e-7);
  vec3 D = d, dcol = vec3(0.0); float T = 1.0, capt = 0.0;
  if(uBH > 0.5) traceBH(d, px0, dcol, T, D, capt);
  /* the lens map from screen pixels to sky directions (Jacobian in a tangent basis of D): stars are placed through it, so
     they stay 0.7 px points wherever the sky is stretched or squeezed; mu = magnification (brightens the star) */
  vec3 jx = dFdx(D), jy = dFdy(D);
  vec3 t1 = normalize(abs(D.y) < 0.9 ? cross(D, vec3(0.0, 1.0, 0.0)) : cross(D, vec3(1.0, 0.0, 0.0))); vec3 t2 = cross(D, t1);
  mat2 J = mat2(dot(jx, t1), dot(jx, t2), dot(jy, t1), dot(jy, t2)); float det = J[0][0]*J[1][1] - J[1][0]*J[0][1];
  float sdet = sign(det)*max(abs(det), px0*px0*0.02);
  mat2 Ji = mat2(J[1][1], -J[0][1], -J[1][0], J[0][0])/sdet;
  float pxS = clamp(max(length(jx), length(jy)), px0*0.2, px0*40.0); float mu = min(px0*px0/abs(sdet), 6.0);
  vec3 col = vec3(0.0);
  if(capt < 0.5 && T > 0.003){ float ext = 1.0; vec3 mw = uMWGain > 0.0 ? milkyWay(D, pxS, ext) : vec3(0.0);
    col = mw + sun(D, pxS); if(uNebGain > 0.0) col += nebulae(D, pxS); if(uStarGain > 0.0) col += stars(D, pxS, Ji, t1, t2, mu)*mix(1.0, ext, 0.85);
    col *= T; }
  col += dcol;
  col *= uExposure;
  if(any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
  col = clamp(col, vec3(0.0), vec3(60000.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const DEFAULT_NEBULAE = [
  { dir: [-0.30, 0.25, -0.90], radiusDeg: 9, intensity: 0.05, core: [0.78, 0.30, 0.27], edge: [0.42, 0.07, 0.08], filaments: 0.9, seed: 3.1 },
  { dir: [0.50, -0.20, -0.85], radiusDeg: 6, intensity: 0.04, core: [0.36, 0.66, 0.64], edge: [0.40, 0.10, 0.11], filaments: 0.7, seed: 17.4 },
  { dir: [-0.35, 0.30, 0.89], radiusDeg: 7, intensity: 0.035, core: [0.74, 0.28, 0.26], edge: [0.36, 0.06, 0.08], filaments: 1.0, seed: 41.9 },
];

// spaceSky(opts) -> Mesh. Options (all optional):
//   sunDir [x,y,z] | Vector3, sunRadiusDeg 0.27, sun (disc radiance) 900, sunGlow 1, sunColor [1,0.96,0.9]
//   stars 1, milkyWay 1 (gain), nebulae 1 (gain) | nebulaList [{dir, radiusDeg, intensity, core, edge, filaments, seed}] (max 3)
//   galPole [0.6,0.8,0], galCentre (in the plane; default 40 deg from +z, upper right as seen looking +z), exposure 1
// userData.setBlackHole({ enabled, pos, rs, diskIn, diskOut, diskNormal, time, camPos, spin, spinDir, doppler, diskGain,
//   tInner, tFall, diskAlpha, ring }) ; userData.setTime(t) ; userData.set({stars, milkyWay, nebulae, sun, sunGlow, exposure})
export function spaceSky(opts = {}) {
  const o = Object.assign({ sunDir: [0.45, 0.55, 0.70], sunRadiusDeg: 0.27, sun: 900, sunGlow: 1, sunColor: [1.0, 0.96, 0.9], stars: 1, milkyWay: 1, nebulae: 1,
    galPole: [0.6, 0.8, 0.0], galCentre: null, exposure: 1, nebulaList: DEFAULT_NEBULAE }, opts);
  const G = V3(o.galPole).normalize();
  let C = o.galCentre ? V3(o.galCentre) : new THREE.Vector3(0, 0, 1).multiplyScalar(Math.cos(0.7)).addScaledVector(new THREE.Vector3().crossVectors(G, new THREE.Vector3(0, 0, 1)).normalize(), -Math.sin(0.7));
  C.addScaledVector(G, -C.dot(G)).normalize();
  const neb = [0, 1, 2].map((i) => o.nebulaList[i] || { dir: [0, 1, 0], radiusDeg: 1, intensity: 0, core: [0, 0, 0], edge: [0, 0, 0], filaments: 0, seed: 0 });
  const U = {
    uCam: { value: new THREE.Vector3() }, uSunDir: { value: V3(o.sunDir).normalize() }, uSunCol: { value: V3(o.sunColor) }, uGalPole: { value: G }, uGalCentre: { value: C },
    uExposure: { value: o.exposure }, uStarGain: { value: o.stars }, uMWGain: { value: 0.07 * o.milkyWay }, uNebGain: { value: o.nebulae },
    uSunGain: { value: o.sun }, uSunRad: { value: o.sunRadiusDeg * Math.PI / 180 }, uGlowGain: { value: o.sunGlow },
    uNebDir: { value: neb.map((n) => V3(n.dir).normalize()) }, uNebPar: { value: neb.map((n) => new THREE.Vector4(n.radiusDeg * Math.PI / 180, n.intensity, n.seed, n.filaments)) },
    uNebCore: { value: neb.map((n) => V3(n.core)) }, uNebEdge: { value: neb.map((n) => V3(n.edge)) },
    uBH: { value: 0 }, uBHPos: { value: new THREE.Vector3() }, uRs: { value: 1 }, uDisk: { value: new THREE.Vector4(3, 9.5, 2.5, 1.4) },
    uDiskN: { value: new THREE.Vector3(0, 1, 0) }, uDiskA1: { value: new THREE.Vector3(1, 0, 0) }, uDiskA2: { value: new THREE.Vector3(0, 0, -1) },
    uTime: { value: 0 }, uSpin: { value: 0.5 }, uSpinDir: { value: 1 }, uTin: { value: 9500 }, uTq: { value: 1.75 }, uDiskAlpha: { value: 0.92 }, uRing: { value: 0 },
  };
  const m = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: FS + FS_SKY + FS_BH + FS_MAIN, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 96, 48), m);
  mesh.frustumCulled = false; mesh.renderOrder = -100; mesh.castShadow = false; mesh.receiveShadow = false; mesh.userData.noBatch = true; mesh.name = 'spaceSky';
  const wp = new THREE.Vector3(); let camOverride = null;
  mesh.onBeforeRender = (r, s, cam) => { wp.setFromMatrixPosition(cam.matrixWorld); mesh.position.copy(wp); mesh.updateMatrixWorld(true); U.uCam.value.copy(camOverride || wp); };
  mesh.userData.uniforms = U;
  mesh.userData.setTime = (t) => { U.uTime.value = t; };
  mesh.userData.set = (p = {}) => { if (p.stars != null) U.uStarGain.value = p.stars; if (p.milkyWay != null) U.uMWGain.value = 0.07 * p.milkyWay; if (p.nebulae != null) U.uNebGain.value = p.nebulae;
    if (p.sun != null) U.uSunGain.value = p.sun; if (p.sunGlow != null) U.uGlowGain.value = p.sunGlow; if (p.exposure != null) U.uExposure.value = p.exposure; if (p.sunDir) U.uSunDir.value.copy(V3(p.sunDir)).normalize(); };
  mesh.userData.setBlackHole = (b = {}) => {
    if (b.enabled != null) U.uBH.value = b.enabled ? 1 : 0;
    if (b.pos) U.uBHPos.value.copy(V3(b.pos)); if (b.rs != null) U.uRs.value = b.rs;
    if (b.diskIn != null) U.uDisk.value.x = b.diskIn; if (b.diskOut != null) U.uDisk.value.y = b.diskOut;
    if (b.diskGain != null) U.uDisk.value.z = b.diskGain; if (b.doppler != null) U.uDisk.value.w = b.doppler;
    if (b.diskNormal) { const N = V3(b.diskNormal).normalize(); U.uDiskN.value.copy(N); const ref = Math.abs(N.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      U.uDiskA1.value.copy(ref.addScaledVector(N, -ref.dot(N)).normalize()); U.uDiskA2.value.crossVectors(N, U.uDiskA1.value).normalize(); }
    if (b.time != null) U.uTime.value = b.time; if (b.spin != null) U.uSpin.value = b.spin; if (b.spinDir != null) U.uSpinDir.value = Math.sign(b.spinDir) || 1;
    if (b.tInner != null) U.uTin.value = b.tInner; if (b.tFall != null) U.uTq.value = b.tFall; if (b.diskAlpha != null) U.uDiskAlpha.value = b.diskAlpha; if (b.ring != null) U.uRing.value = b.ring;
    if (b.camPos !== undefined) camOverride = b.camPos ? V3(b.camPos) : null;
  };
  return mesh;
}

// A warm-white sun as a DirectionalLight from sunDir (add light and light.target to the scene).
export function sunLight({ sunDir = [0.45, 0.55, 0.70], intensity = 3.2, color = 0xfff3e4, dist = 500 } = {}) {
  const l = new THREE.DirectionalLight(color, intensity); l.position.copy(V3(sunDir).normalize().multiplyScalar(dist)); l.name = 'sun'; return l;
}

// bakeSpaceEnv(stage, opts) -> env name (stage.setEnv / shot.env). The same sky for reflections on metal: stars very faint, the
// Milky Way and nebula glow, the sun as a bright soft spot (a glint on polished metal, a sheen on rough). Optional blackHole:
// the setBlackHole fields plus `at` (world position the reflections are seen from), so polished metal mirrors the disk.
// opts: name 'space', size 512, sunDir, envStars 0.12, envSun 70 (spot radiance), envSunDeg 1.2, milkyWay 1.4, nebulae 1.4, blackHole
export function bakeSpaceEnv(stage, opts = {}) {
  const o = Object.assign({ name: 'space', size: 512, envStars: 0.12, envSun: 70, envSunDeg: 1.2, milkyWay: 1.4, nebulae: 1.4 }, opts);
  const sky = spaceSky(Object.assign({}, o, { stars: o.envStars, sun: o.envSun, sunRadiusDeg: o.envSunDeg, sunGlow: 0.4, milkyWay: o.milkyWay, nebulae: o.nebulae }));
  if (o.blackHole) sky.userData.setBlackHole(Object.assign({ enabled: true }, o.blackHole, { camPos: o.blackHole.at || [0, 0, 0] }));
  const sc = new THREE.Scene(); sc.background = new THREE.Color(0); sc.add(sky);
  stage.envFromScene(o.name, sc, { size: o.size, pos: [0, 0, 0], near: 0.1, far: 100 });
  return o.name;
}
