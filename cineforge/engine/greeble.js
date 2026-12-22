// CineForge — greeble: procedural sci-fi architecture (v15, SLAY RIDE).
// Big sets (a 1.8 km megacity trench, a city grid) cannot be modelled box by box with a texture each. Instead:
//  * BoxSoup collects thousands of axis-aligned boxes (and any extra geometry) into ONE BufferGeometry per material,
//    each face carrying its own face-local metric UV (metres from the face's corner), its size and a per-box seed/style.
//  * facadeMaterial() is a MeshStandardMaterial whose colour, roughness, metalness, emissive and normal are computed in
//    the fragment shader from those attributes: rows of plating with seams and rivets, window bands (some lit, a few
//    flickering), louvres, perforated vents, hazard bands, LED strips, rounded box edges (bevel normals), edge wear,
//    run-off streaks, grime collecting at the foot of every face. Detail fades with the pixel footprint (fwidth), so
//    a seam 2 cm wide never shimmers at 300 m.
// No textures at all: the only samplers are the env map and shadows (Apple GPU limit of 16 units, FAILURE_MODES 71).
// Static: patterns are computed from face-local UVs, so batching (which re-bases vertices into the anchor's space) is safe.
import * as THREE from 'three';

export const STYLE = { PLATE: 0, HABITAT: 1, INDUSTRIAL: 2, FLOOR: 3, PIPE: 4, TRIM: 5, HULL: 6 };

// ---------------------------------------------------------------- geometry
export class BoxSoup {
  constructor() { this.P = []; this.N = []; this.U = []; this.F = []; this.T = []; this.I = []; this.n = 0; }
  // one quad: corner o, edge vectors a (u axis) and b (v axis), outward normal n
  quad(o, a, b, n, la, lb, g) {
    const i = this.n;
    for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      this.P.push(o[0] + a[0] * s + b[0] * t, o[1] + a[1] * s + b[1] * t, o[2] + a[2] * s + b[2] * t);
      this.N.push(n[0], n[1], n[2]); this.U.push(s * la, t * lb); this.F.push(la, lb, Math.round(g.seed) % 100000, g.style); this.T.push(g.tone, g.lit ?? 0.15, g.k ?? 1, g.e ?? 1);
    }
    // winding so the face points along n
    const cr = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] >= 0) this.I.push(i, i + 1, i + 2, i, i + 2, i + 3); else this.I.push(i, i + 2, i + 1, i, i + 3, i + 2);
    this.n += 4;
  }
  // axis-aligned box, centre c, size s. g: {seed, style, tone, lit, k (detail scale), e (emissive kind)}; skip: string of faces to omit ('px','nx','py','ny','pz','nz')
  // UV convention (the shader assumes it): faces facing +-x: u along z, v along y; +-z: u along x, v along y; +-y: u along x, v along z.
  box(c, s, g, skip = '') {
    const [cx, cy, cz] = c, [hx, hy, hz] = [s[0] / 2, s[1] / 2, s[2] / 2];
    const x0 = cx - hx, x1 = cx + hx, y0 = cy - hy, y1 = cy + hy, z0 = cz - hz, z1 = cz + hz;
    if (!skip.includes('px')) this.quad([x1, y0, z0], [0, 0, s[2]], [0, s[1], 0], [1, 0, 0], s[2], s[1], g);
    if (!skip.includes('nx')) this.quad([x0, y0, z0], [0, 0, s[2]], [0, s[1], 0], [-1, 0, 0], s[2], s[1], g);
    if (!skip.includes('py')) this.quad([x0, y1, z0], [s[0], 0, 0], [0, 0, s[2]], [0, 1, 0], s[0], s[2], g);
    if (!skip.includes('ny')) this.quad([x0, y0, z0], [s[0], 0, 0], [0, 0, s[2]], [0, -1, 0], s[0], s[2], g);
    if (!skip.includes('pz')) this.quad([x0, y0, z1], [s[0], 0, 0], [0, s[1], 0], [0, 0, 1], s[0], s[1], g);
    if (!skip.includes('nz')) this.quad([x0, y0, z0], [s[0], 0, 0], [0, s[1], 0], [0, 0, -1], s[0], s[1], g);
  }
  // any BufferGeometry (cylinders for pipes, wedges...): its own normals; uv scaled to metres by uvScale; one face size for all
  geo(geometry, matrix, g, { uvScale = [1, 1], face = [1, 1] } = {}) {
    const G = geometry.index ? geometry.toNonIndexed() : geometry; G.applyMatrix4(matrix); if (!G.attributes.normal) G.computeVertexNormals();
    const P = G.attributes.position, N = G.attributes.normal, UV = G.attributes.uv; const base = this.n;
    for (let i = 0; i < P.count; i++) {
      this.P.push(P.getX(i), P.getY(i), P.getZ(i)); this.N.push(N.getX(i), N.getY(i), N.getZ(i));
      this.U.push(UV ? UV.getX(i) * uvScale[0] : 0, UV ? UV.getY(i) * uvScale[1] : 0); this.F.push(face[0], face[1], Math.round(g.seed) % 100000, g.style); this.T.push(g.tone, g.lit ?? 0, g.k ?? 1, g.e ?? 1);
      this.I.push(base + i);
    }
    this.n += P.count;
  }
  build() {
    const G = new THREE.BufferGeometry();
    G.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    G.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2)); G.setAttribute('aFace', new THREE.Float32BufferAttribute(this.F, 4)); G.setAttribute('aTone', new THREE.Float32BufferAttribute(this.T, 4));
    G.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1)); G.computeBoundingSphere(); G.computeBoundingBox(); return G;
  }
  get count() { return this.n; }
}

// ---------------------------------------------------------------- shader
const GLSL = /* glsl */`
uniform float uGTime, uGLit, uGWear, uGDirt, uGDebug; uniform vec3 uGTint;
varying vec3 vGWP; varying vec3 vGWN; varying vec4 vGF; varying vec4 vGT; varying vec2 vGUV;
float gH(vec2 p){ vec3 p3=fract(vec3(p.xyx)*0.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float gH1(float n){ return gH(vec2(n,n*1.618+3.7)); }
float gVN(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(gH(i),gH(i+vec2(1,0)),f.x),mix(gH(i+vec2(0,1)),gH(i+vec2(1,1)),f.x),f.y); }
float gFbm(vec2 p){ return 0.5*gVN(p)+0.3*gVN(p*2.13+7.1)+0.2*gVN(p*4.37+3.3); }
vec3 gPal(float t){ // the megacity palette: sand, concrete, rust, blue-grey, off-white, iron, terracotta, teal
  int i=int(mod(floor(t+0.5),8.0));
  if(i==0) return vec3(0.19,0.19,0.18); if(i==1) return vec3(0.24,0.245,0.24); if(i==2) return vec3(0.15,0.11,0.085); if(i==3) return vec3(0.12,0.155,0.17);
  if(i==4) return vec3(0.30,0.30,0.29); if(i==5) return vec3(0.07,0.07,0.075); if(i==6) return vec3(0.18,0.18,0.165); return vec3(0.085,0.15,0.16); } // v16b: albedo 0.07-0.3, neutral steel/teal, no beige or coral (art director: "no black anywhere", "salmon")
// aTone = (palette index, lit-window rate, detail scale k (fades fine detail k times sooner), emitter gain e (0 off, 1 on; >= 2: the whole box is a lamp))
// one surface sample: colour, roughness, metalness, emissive, height (m, outward)
void gSurf(vec2 uv, vec2 fs, float seed, float style, float tone, float litRate, float ek, vec3 wn, float fw,
           out vec3 col, out float rough, out float metal, out vec3 emi, out float h){
  float det=1.0-smoothstep(0.012,0.07,fw);           // fine detail visible?
  float mid=1.0-smoothstep(0.06,0.4,fw);             // medium detail visible?
  vec3 base=gPal(tone)*uGTint; col=base; rough=0.68; metal=0.35; emi=vec3(0.0); h=0.0;
  bool top=wn.y>0.6, bottom=wn.y<-0.6;
  if(ek>1.5){ // a lamp: e = 2 cyan, 3 warm white, 4 orange, 5 yellow, 6 red
    int li=int(ek+0.5); vec3 lc = li==2?vec3(0.35,0.85,1.0): li==3?vec3(1.0,0.82,0.58): li==4?vec3(1.0,0.38,0.08): li==5?vec3(1.0,0.78,0.25): vec3(1.0,0.06,0.04);
    col=vec3(0.04); rough=0.3; metal=0.0; emi=lc*6.0*uGLit; h=0.0; return; }
  vec2 p=uv+vec2(seed*17.3,seed*5.1)*0.0;
  if(style>2.5 && style<3.5){ // ---- FLOOR: deck plates 3 x 4.5 m, drains, oil stains, wet sheen
    vec2 cs=vec2(3.0,4.5); vec2 c=floor((p+vec2(seed,0.0))/cs); vec2 l=p+vec2(seed,0.0)-c*cs; float d=min(min(l.x,cs.x-l.x),min(l.y,cs.y-l.y));
    float pv=gH(c+seed); col*=0.82+0.3*pv; h=-0.01*(1.0-smoothstep(0.0,0.03,d))*det;
    if(gH(c*1.3+7.0)>0.82){ vec2 q=abs(l-cs*0.5); if(q.x<0.45&&q.y<0.3){ float slot=fract(l.y*14.0); col*=mix(mix(0.12,0.9,step(0.45,slot)),0.5,1.0-det); h-=0.02*det; } }
    col=mix(col,vec3(dot(col,vec3(0.3,0.4,0.3)))*vec3(0.74,0.96,1.0),0.75)*0.8; // v15c: teal-grey steel deck (reference)
    { float sw=0.02+fw*1.2; col*=mix(1.0,mix(0.55,1.0,smoothstep(0.0,sw,d)),mid); } // plate seams in colour
    float oil=0.65*gFbm(p*0.13+seed)+0.35*gFbm(p*0.9+seed*3.0); col*=mix(1.0,0.72,smoothstep(0.52,0.8,oil)); rough=mix(0.62,0.38,smoothstep(0.5,0.78,oil)); // v15c: damp grime, not mirror puddles metal=0.35; // wet deck: soft, multi-scale puddles mirror the fires (no cow-print)
    float scuff=gVN(vec2(p.x*0.6,p.y*9.0)); col*=0.9+0.16*scuff*mid; return; }
  if(style>3.5 && style<4.5){ // ---- PIPE: u around (m), v along (m): flanges, painted bands, glowing service bands
    float L=mix(3.0,7.0,gH1(seed)); float lv=mod(uv.y,L); float fl=1.0-smoothstep(0.0,0.06,min(lv,L-lv)); h=0.02*fl*mid; col=base*(0.9+0.2*gH1(floor(uv.y/L)+seed));
    rough=0.45; metal=0.6; if(ek>0.5){ float seg=floor(uv.y/L); float on=step(0.62,gH1(seg*3.7+seed)); float band=on*(1.0-smoothstep(L*0.12,L*0.16,abs(lv-L*0.5)));
      emi=vec3(1.0,0.32,0.07)*band*1.4*ek*(0.7+0.3*gVN(vec2(uv.y*0.6,seed))); col=mix(col,vec3(0.8,0.3,0.1),band*0.6); rough=mix(rough,0.3,band); }
    col*=0.8+0.25*gFbm(uv*vec2(2.0,0.4)+seed); return; }
  // ---- walls: rows of varying type
  float M=mix(1.5,3.1,gH1(seed*3.1+1.0)); float row=floor(p.y/M); float ly=p.y-row*M;
  float rt=gH(vec2(row*1.37,seed*9.7)); float typ=0.0; // 0 plate 1 windows 2 louvre 3 vent 4 hazard 5 strip
  if(style<0.5){ typ = rt<0.56?0.0: rt<0.68?1.0: rt<0.79?2.0: rt<0.88?3.0: rt<0.92?4.0:5.0; }
  else if(style<1.5){ typ = rt<0.30?0.0: rt<0.86?1.0: rt<0.93?2.0: 5.0; }
  else if(style<2.5){ typ = rt<0.34?0.0: rt<0.48?1.0: rt<0.70?2.0: rt<0.92?3.0: rt<0.97?4.0: 5.0; }
  else if(style>5.5){ typ = rt<0.9?0.0:4.0; M*=1.5; } // HULL: big plates
  else { typ=0.0; } // TRIM
  if(top||bottom) typ=0.0;
  float W=mix(1.1,3.8,gH(vec2(row,seed*2.3))); float off=gH(vec2(row*1.7,seed))*W; float cx=floor((p.x+off)/W); float lx=p.x+off-cx*W;
  vec2 cell=vec2(cx,row); float cv=gH(cell+seed*7.7);
  float dS=min(min(lx,W-lx),min(ly,M-ly));
  if(typ<0.5 || typ>3.5){ // plating
    col*=0.84+0.3*cv; h=-0.012*(1.0-smoothstep(0.0,0.022,dS))*det;
    col*=0.82+0.18*smoothstep(0.0,M,ly); // v15c (art director): each plate grimier towards its foot
    float rs=gVN(vec2(lx*7.0+cx*13.0,ly*0.55+row*3.0)); col=mix(col,col*vec3(1.25,0.8,0.55),smoothstep(0.62,0.9,rs)*smoothstep(M*0.9,0.0,ly)*0.55*mid*uGWear); // rust runs below the seams
    if(cv>0.72) h+=0.01*smoothstep(0.02,0.06,dS)*det; // a proud plate
    vec2 rp=vec2(mod(lx,0.25)-0.125, min(ly,M-ly)-0.08); float rd=length(rp); h+=0.005*(1.0-smoothstep(0.0,0.018,rd))*det; // rivet rows
    if(cv<0.035) col=mix(col,vec3(0.26,0.1,0.05),0.7); // a rust-red plate (v16b: rarer, darker: it read as coral)
    if(typ>3.5 && typ<4.5){ float hz=step(0.5,fract((p.x+p.y)*1.1)); col=mix(vec3(0.62,0.45,0.08),vec3(0.05),hz); rough=0.55; }
    if(typ>4.5){ float s=abs(ly-M*0.5); float strip=1.0-smoothstep(0.03,0.05,s); float led=0.6+0.4*step(0.5,fract(p.x*3.0));
      vec3 ec=gH1(seed*5.3)<0.6?vec3(0.35,0.8,1.0):vec3(1.0,0.45,0.12); emi+=ec*strip*led*3.0*ek*mid; col=mix(col,vec3(0.05),strip); h-=0.01*strip; }
  } else if(typ<1.5){ // window band
    float ww=mix(0.7,1.5,gH(vec2(row,seed*4.1))); float wg=ww*mix(1.25,1.9,gH(vec2(row*3.3,seed))); float wx=floor(p.x/wg); float wl=p.x-wx*wg;
    float wh=M*mix(0.42,0.62,gH(vec2(row,seed*6.1))); float wy=ly-(M-wh)*0.5;
    float inX=step(0.0,wl)*step(wl,ww), inY=step(0.0,wy)*step(wy,wh); float inW=inX*inY;
    float fr=min(min(wl,ww-wl),min(wy,wh-wy)); col*=0.86+0.24*gH(vec2(row,seed));
    h=-0.012*(1.0-smoothstep(0.0,0.02,dS))*det*(1.0-inW);
    if(inW>0.5){ h=-0.08*smoothstep(0.0,0.05,fr)*mid; float wid=gH(vec2(wx,row)+seed*3.3);
      col=vec3(0.02,0.025,0.03); rough=0.12; metal=0.6;
      if(wid<litRate*uGLit){ float warm=gH(vec2(wx*7.0,row)+seed); vec3 lc=warm<0.75?vec3(1.0,0.62,0.30):(warm<0.92?vec3(0.55,0.85,1.0):vec3(1.0,0.32,0.16));
        float grad=0.55+0.45*smoothstep(0.0,wh,wy); float blind=step(0.5,fract(wy*9.0))*step(0.6,gH(vec2(wx,row*5.0)))*0.6;
        float flick=gH(vec2(wx,row)+9.0)<0.06 ? step(0.25,fract(sin(uGTime*(6.0+wid*40.0))*43.7)) : 1.0;
        emi=lc*grad*(1.0-blind)*2.2*flick*mid; col=lc*0.1; } }
    else if(fr<0.06 && inX*step(-0.06,wy)*step(wy,wh+0.06)>0.5){ col*=0.5; }
  } else if(typ<2.5){ // louvre band
    float m=0.15*M; float inL=step(m,ly)*step(ly,M-m)*step(0.12,lx)*step(lx,W-0.12); col*=0.85+0.25*cv;
    if(inL>0.5){ float sl=0.16; float ld=1.0-smoothstep(0.012,0.04,fw); float f=fract(ly/sl); h=(-0.035+0.03*f)*ld; col*=mix(0.18,1.0,smoothstep(0.0,0.35,f)*ld+(1.0-ld)*0.5); rough=0.6; }
    else h=-0.012*(1.0-smoothstep(0.0,0.022,dS))*det;
  } else { // perforated vent
    col*=0.8+0.3*cv; float hd=1.0-smoothstep(0.008,0.026,fw); // holes need >= 4 px per period or they alias into glitter
    vec2 hp=vec2(mod(lx,0.12)-0.06,mod(ly,0.12)-0.06); float inV=step(0.15,lx)*step(lx,W-0.15)*step(0.15,ly)*step(ly,M-0.15);
    float hole=(1.0-smoothstep(0.03,0.04,length(hp)))*inV*hd; col*=mix(1.0,0.12,hole); col*=mix(1.0,0.62,inV*(1.0-hd)); h=-0.01*hole-0.012*(1.0-smoothstep(0.0,0.022,dS))*det;
    if(inV>0.5 && gH(cell*2.1+seed)>0.965){ emi+=vec3(1.0,0.4,0.1)*hole*0.5*ek*det; } // a hot exhaust behind the grille (rare)
  }
  // v15c (art director: "flat-coloured boxes, reads as Minecraft"): panel seams drawn in colour, not only in the bump, so the
  // plating survives distance and motion blur; widened with the footprint and faded out before it can alias
  { float sw=0.018+fw*1.2; col*=mix(1.0,mix(0.5,1.0,smoothstep(0.0,sw,dS)),mid); }
  // ---- whole face: rounded edges, edge wear, streaks, grime at the foot, dust on tops
  float ed=min(min(uv.x,fs.x-uv.x),min(uv.y,fs.y-uv.y));
  h+=-0.03*(1.0-smoothstep(0.0,0.05,ed))*mid;
  float chip=gVN(uv*7.0+seed)*(1.0-smoothstep(0.0,0.07,ed)); col=mix(col,col*1.5+0.06,min(1.0,smoothstep(0.35,0.7,chip)*uGWear*mid));
  float big=gFbm(uv*0.11+seed*3.0); col*=0.72+0.4*big;
  if(!top && !bottom){ float st=gVN(vec2(uv.x*2.6+seed,uv.y*0.07)); col*=1.0-min(0.6,0.28*smoothstep(0.45,0.9,st)*uGDirt);
    float foot=1.0-smoothstep(0.0,1.4,uv.y); col*=1.0-min(0.7,0.4*foot*uGDirt); rough=mix(rough,0.85,foot*0.5); }
  if(top){ col=mix(col,vec3(0.2,0.21,0.22),min(0.55,0.35*uGDirt)); rough=0.82; } // v15c: cool dark grime on ledges (was beige)
  rough=clamp(rough+0.12*(big-0.5),0.08,1.0);
}
// world-space bump from a scalar height (Mikkelsen's surface-gradient bump, unnormalised so the slope is physical)
vec3 gBump(vec3 P, vec3 N, float h){ vec3 sx=dFdx(P), sy=dFdy(P); vec3 r1=cross(sy,N), r2=cross(N,sx); float det=dot(sx,r1);
  vec2 dh=vec2(dFdx(h),dFdy(h)); vec3 g=sign(det)*(dh.x*r1+dh.y*r2); vec3 n=normalize(abs(det)*N-g); return any(isnan(n))?N:n; }
`;

// facadeMaterial({ tint, lit, wear, dirt, envMapIntensity }) — one material per look; the per-face variety comes from the attributes
export function facadeMaterial({ tint = [1, 1, 1], lit = 1, wear = 1, dirt = 1, envMapIntensity = 1, name = 'facade', fog = true, side = THREE.FrontSide } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.3, envMapIntensity, side, fog });
  const U = { uGDebug: { value: 0 }, uGTime: { value: 0 }, uGLit: { value: lit }, uGWear: { value: wear }, uGDirt: { value: dirt }, uGTint: { value: new THREE.Vector3(...tint) } };
  m.userData.uniforms = U; m.userData.noWear = true; m.name = name;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aFace; attribute vec4 aTone; varying vec3 vGWP; varying vec3 vGWN; varying vec4 vGF; varying vec4 vGT; varying vec2 vGUV;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vec4 gwp = modelMatrix * vec4(transformed, 1.0); vGWP = gwp.xyz; vGWN = normalize(mat3(modelMatrix) * objectNormal); vGF = aFace; vGT = aTone; vGUV = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL)
      .replace('#include <map_fragment>', `
        vec3 gN0=normalize(vGWN); float gfw=length(fwidth(vGUV)); vec3 gCol; float gRough, gMetal, gHgt; vec3 gEmi;
        gSurf(vGUV, vGF.xy, floor(vGF.z+0.5), floor(vGF.w+0.5), floor(vGT.x+0.5), vGT.y, floor(vGT.w*2.0+0.5)*0.5, gN0, gfw*vGT.z, gCol, gRough, gMetal, gEmi, gHgt); // integers: an interpolated seed wobbles by 1e-6 per pixel, and the hash turns that into noise
        diffuseColor.rgb *= gCol;
        if(uGDebug>0.5){ gEmi = uGDebug<1.5 ? vec3(fract(vGUV),0.0) : uGDebug<2.5 ? vec3(gfw*20.0) : vec3(gHgt*20.0+0.5); diffuseColor.rgb=vec3(0.0); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize((viewMatrix * vec4(gBump(vGWP, gN0, gHgt), 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += gEmi;');
  };
  m.customProgramCacheKey = () => 'cf-facade-v1';
  return m;
}

// convenience: a set of random boxes in a region, with a seed source r() (rng from math.js)
export function greebleFace(soup, r, { x0, x1, y0, y1, z, nz, depth = [0.2, 1.2], count = 20, styles = [0, 2], tones = [0, 1, 3] }) {
  for (let i = 0; i < count; i++) {
    const w = r.range(0.6, 3.5), hh = r.range(0.4, 2.5), d = r.range(...depth); const cx = r.range(x0 + w / 2, x1 - w / 2), cy = r.range(y0 + hh / 2, y1 - hh / 2);
    soup.box([cx, cy, z + nz * d / 2], [w, hh, d], { seed: r() * 100, style: styles[r.int(0, styles.length - 1)], tone: tones[r.int(0, tones.length - 1)] });
  }
}
