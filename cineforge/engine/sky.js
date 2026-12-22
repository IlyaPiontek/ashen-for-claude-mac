// CineForge — night sky (v15): a camera-centred dome drawn behind everything. Gradient (zenith -> horizon glow of a lit
// city), a faint nebula band, stars that stay 1-2 px on any lens (sized by the pixel footprint), and moons computed
// per pixel (lit sphere with craters, maria and a limb), so a 300 mm lens on a moon still holds detail.
// The dome follows the camera in onBeforeRender (noBatch). Fog off. Depth write off: DOF treats it as infinity.
import * as THREE from 'three';

const VS = /* glsl */`varying vec3 vDir; void main(){ vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const FS = /* glsl */`
uniform vec3 uZenith, uMid, uHorizon, uGlow; uniform float uStars, uTime, uExposure, uNebula;
uniform vec3 uMoonDir[2]; uniform vec4 uMoon[2]; uniform vec3 uMoonCol[2]; uniform vec3 uSunDir;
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
    float ang=acos(clamp(dot(d,sp),-1.0,1.0)); float sz=max(px*0.55,0.00008); float b=pow(h3(cc+9.1),8.0)*2.2+0.08;
    float tw=0.75+0.25*sin(uTime*(2.0+h3(cc+4.4)*5.0)+h3(cc)*40.0);
    vec3 tint=mix(vec3(0.75,0.85,1.0),vec3(1.0,0.86,0.7),h3(cc+7.7));
    acc+=tint*b*tw*exp(-ang*ang/(sz*sz)); }
  return acc; }
vec3 moon(vec3 d, int i, float px){
  vec3 md=uMoonDir[i]; float R=uMoon[i].x; float c=dot(d,md); if(c<cos(R*1.6)) return vec3(-1.0);
  vec3 up=abs(md.y)<0.95?vec3(0,1,0):vec3(1,0,0); vec3 t=normalize(cross(up,md)); vec3 b=cross(md,t);
  vec2 q=vec2(dot(d,t),dot(d,b))/sin(R); float r2=dot(q,q); float edge=1.0-smoothstep(1.0-px/R*1.5,1.0,sqrt(r2));
  if(r2>1.0){ float halo=exp(-(sqrt(r2)-1.0)*6.0)*0.08; return uMoonCol[i]*halo; }
  vec3 n=normalize(t*q.x+b*q.y-md*sqrt(1.0-r2)); // sphere normal facing the viewer
  vec3 sp=vec3(q,sqrt(1.0-r2))*uMoon[i].y;
  float maria=smoothstep(0.45,0.7,fbm3(sp*1.6+float(i)*9.0)); float cr=0.0;
  for(int k=0;k<3;k++){ vec3 g=sp*(3.0+float(k)*4.0); vec3 ci=floor(g); vec3 f=fract(g)-0.5; float rr=h3(ci+float(k)*3.1); if(rr>0.68){ float rad=0.14+0.3*h3(ci+1.7); float dd=length(f+0.15*(vec3(h3(ci+4.0),h3(ci+5.0),h3(ci+6.0))-0.5))/rad; cr+=(smoothstep(1.1,0.9,dd)*0.1-smoothstep(0.9,0.0,dd)*0.07)*(1.0-float(k)*0.25); } } // v15c: subtle, irregular (no polka dots)
  float lit=clamp(dot(n,uSunDir)*0.7+0.3,0.0,1.0); float limb=0.78+0.22*sqrt(max(0.0,1.0-r2)); // v15c: no dark rim ring (limb + side light read as an outline)
  vec3 alb=uMoonCol[i]*(0.9-0.38*maria+cr)*(0.85+0.3*fbm3(sp*12.0));
  return alb*lit*limb*uMoon[i].z; } // v15c: no edge fade here: the caller's coverage ramp anti-aliases the rim (two ramps drew a dark outline)
void main(){
  vec3 d=normalize(vDir); float el=d.y; float px=length(fwidth(d));
  vec3 col=mix(uHorizon,uMid,smoothstep(-0.02,0.18,el)); col=mix(col,uZenith,smoothstep(0.18,0.85,el));
  col+=uGlow*exp(-max(el,0.0)*14.0)*(0.7+0.3*fbm3(d*6.0));
  float neb=fbm3(d*3.2+vec3(2.0,0.0,1.0)); float band=exp(-pow(dot(d,normalize(vec3(0.3,0.55,-0.78))),2.0)*9.0);
  col+=vec3(0.10,0.07,0.16)*smoothstep(0.45,0.8,neb)*band*uNebula + vec3(0.03,0.05,0.09)*neb*uNebula*0.6;
  float sv=smoothstep(0.02,0.2,el)*uStars; col+=sv*(starLayer(d,70.0,0.02,px)*0.9+starLayer(d,180.0,0.014,px)*0.45+starLayer(d,420.0,0.012,px)*0.25*smoothstep(0.004,0.0015,px));
  for(int i=0;i<2;i++){ vec3 m=moon(d,i,px); if(m.x>=0.0){ float R=uMoon[i].x; float inside=1.0-smoothstep(R*0.995,R*1.0+px*1.5,acos(clamp(dot(d,uMoonDir[i]),-1.0,1.0))); col=mix(col+m*(1.0-inside),m,inside*uMoon[i].w); } }
  gl_FragColor=vec4(col*uExposure,1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// nightSky({ moons: [{dir:[x,y,z], radiusDeg, scale, brightness, color}], sun:[x,y,z] (lights the moons) })
export function nightSky({ zenith = [0.004, 0.006, 0.018], mid = [0.012, 0.018, 0.045], horizon = [0.045, 0.05, 0.085], glow = [0.07, 0.035, 0.02], stars = 1, nebula = 1, exposure = 1,
  moons = [{ dir: [0.35, 0.32, -0.88], radiusDeg: 1.7, scale: 1.0, brightness: 0.9, color: [0.92, 0.9, 0.86] }, { dir: [-0.55, 0.42, -0.72], radiusDeg: 0.65, scale: 0.8, brightness: 0.55, color: [0.72, 0.82, 0.95] }],
  sun = [0.8, 0.25, 0.4] } = {}) {
  const md = moons.map((m) => new THREE.Vector3(...m.dir).normalize());
  const U = {
    uZenith: { value: new THREE.Vector3(...zenith) }, uMid: { value: new THREE.Vector3(...mid) }, uHorizon: { value: new THREE.Vector3(...horizon) }, uGlow: { value: new THREE.Vector3(...glow) },
    uStars: { value: stars }, uNebula: { value: nebula }, uTime: { value: 0 }, uExposure: { value: exposure },
    uMoonDir: { value: md }, uMoon: { value: moons.map((m) => new THREE.Vector4(m.radiusDeg * Math.PI / 180, m.scale, m.brightness, 1)) },
    uMoonCol: { value: moons.map((m) => new THREE.Vector3(...m.color)) }, uSunDir: { value: new THREE.Vector3(...sun).normalize() },
  };
  const m = new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: FS, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), m);
  mesh.frustumCulled = false; mesh.renderOrder = -100; mesh.castShadow = false; mesh.receiveShadow = false; mesh.userData.noBatch = true; mesh.name = 'sky';
  mesh.onBeforeRender = (r, s, cam) => { mesh.position.copy(cam.position); mesh.updateMatrixWorld(true); };
  mesh.userData.uniforms = U; mesh.userData.moonDirs = md;
  return mesh;
}
