// CineForge — stage (renderer + post chain), camera rigs, film timeline and capture API.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { clamp, lerp, smoothstep, getEase, snoise1, track } from './math.js';

// ---------------------------------------------------------------- post shaders
const DofShader = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uNear: { value: 0.01 }, uFar: { value: 100 }, uFocus: { value: 1 }, uAperture: { value: 0 }, uMaxCoC: { value: 18 }, uRes: { value: new THREE.Vector2(1920, 1080) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    #include <packing>
    uniform sampler2D tDiffuse, tDepth; uniform float uNear,uFar,uFocus,uAperture,uMaxCoC; uniform vec2 uRes; varying vec2 vUv;
    float dist(vec2 uv){ return -perspectiveDepthToViewZ(texture2D(tDepth,uv).x,uNear,uFar); }
    float coc(float d){ return clamp(uAperture*abs(1.0-uFocus/d),0.0,uMaxCoC); }
    void main(){
      float dc=dist(vUv); float c0=coc(dc);
      vec3 base=texture2D(tDiffuse,vUv).rgb; vec3 acc=base; float ws=1.0;
      float ang0=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))))*6.2831853;
      const int N=48;
      for(int i=0;i<N;i++){
        float fi=float(i)+0.5; float r=sqrt(fi/float(N))*uMaxCoC; float a=fi*2.39996323+ang0;
        vec2 suv=vUv+vec2(cos(a),sin(a))*r/uRes; float ds=dist(suv); float cs=coc(ds);
        vec3 col=texture2D(tDiffuse,suv).rgb;
        float w=smoothstep(r-1.5,r+0.5,cs);                       // sample's blur disc covers us
        w=max(w, smoothstep(r-1.5,r+0.5,c0)*step(dc-0.002*dc,ds)); // our disc reaches a sample behind us
        float l=dot(col,vec3(0.2126,0.7152,0.0722)); w*=1.0+clamp(l-2.0,0.0,6.0)*0.15; // only true highlights bloom into bokeh
        acc+=col*w; ws+=w;
      }
      vec3 o=acc/ws; if(any(isnan(o))||any(isinf(o))) o=base; if(any(isnan(o))||any(isinf(o))) o=vec3(0.0);
      gl_FragColor=vec4(o,1.0);
    }`,
};

const IGN = 'float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }';
// Screen-space ambient occlusion from the depth buffer (normals from depth derivatives). AO goes to alpha.
const AOShader = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() }, uRadius: { value: 0.1 }, uRes: { value: new THREE.Vector2(1920, 1080) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse, tDepth; uniform mat4 uProj, uProjInv; uniform float uRadius; uniform vec2 uRes; varying vec2 vUv;
    ${IGN}
    vec3 vpos(vec2 uv){ float d=texture2D(tDepth,uv).x; vec4 v=uProjInv*vec4(uv*2.0-1.0,d*2.0-1.0,1.0); return v.xyz/v.w; }
    void main(){
      vec4 col=texture2D(tDiffuse,vUv); float d0=texture2D(tDepth,vUv).x;
      if(d0>=0.99999){ gl_FragColor=vec4(col.rgb,1.0); return; }
      vec3 P=vpos(vUv); vec3 N=normalize(cross(dFdx(P),dFdy(P))); if(dot(N,P)>0.0) N=-N;
      float a0=ign(gl_FragCoord.xy)*6.2831853; vec3 rnd=vec3(cos(a0),sin(a0),0.37);
      vec3 T=normalize(rnd-N*dot(rnd,N)); vec3 B=cross(N,T); float occ=0.0; const int NS=14;
      for(int i=0;i<NS;i++){
        float fi=(float(i)+0.5)/float(NS); float r=sqrt(fi); float a=float(i)*2.39996;
        vec3 k=vec3(r*cos(a),r*sin(a),sqrt(1.0-fi)*0.9+0.1)*mix(0.12,1.0,fi*fi);
        vec3 S=P+(T*k.x+B*k.y+N*k.z)*uRadius; vec4 sc=uProj*vec4(S,1.0); vec2 suv=sc.xy/sc.w*0.5+0.5;
        if(suv.x<0.0||suv.x>1.0||suv.y<0.0||suv.y>1.0) continue;
        float sz=vpos(suv).z; float range=smoothstep(0.0,1.0,uRadius/max(1e-5,abs(P.z-sz)));
        occ+=step(S.z+0.03*uRadius,sz)*range;
      }
      gl_FragColor=vec4(col.rgb,1.0-occ/float(NS));
    }`,
};
const AOApplyShader = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uNear: { value: 0.01 }, uFar: { value: 100 }, uStrength: { value: 0.8 }, uRes: { value: new THREE.Vector2(1920, 1080) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    #include <packing>
    uniform sampler2D tDiffuse, tDepth; uniform float uNear,uFar,uStrength; uniform vec2 uRes; varying vec2 vUv;
    float lin(vec2 uv){ return perspectiveDepthToViewZ(texture2D(tDepth,uv).x,uNear,uFar); }
    void main(){
      vec4 c=texture2D(tDiffuse,vUv); float z0=lin(vUv); float s=0.0, w=0.0;
      for(int x=-2;x<=2;x++) for(int y=-2;y<=2;y++){ vec2 o=vec2(float(x),float(y))*1.6/uRes; float z=lin(vUv+o);
        float wt=exp(-abs(z-z0)/(abs(z0)*0.015+1e-4)); s+=texture2D(tDiffuse,vUv+o).a*wt; w+=wt; }
      float ao=clamp(s/max(w,1e-4),0.0,1.0); ao=pow(ao,1.2); float lum=dot(c.rgb,vec3(0.2126,0.7152,0.0722)); ao=mix(ao,1.0,smoothstep(1.0,3.0,lum));
      gl_FragColor=vec4(c.rgb*mix(1.0,ao,uStrength),1.0);
    }`,
};
// Camera motion blur: reproject each pixel with the camera at the start of the shutter interval.
const MBShader = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uProjInv: { value: new THREE.Matrix4() }, uViewInv: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uMaxPx: { value: 60 }, uRes: { value: new THREE.Vector2(1920, 1080) },
    uSubjOn: { value: 0 }, uSubjBoxInv: { value: new THREE.Matrix4() }, uSubjDelta: { value: new THREE.Matrix4() } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse, tDepth; uniform mat4 uProjInv, uViewInv, uPrevVP, uSubjBoxInv, uSubjDelta; uniform float uMaxPx, uSubjOn; uniform vec2 uRes; varying vec2 vUv;
    ${IGN}
    void main(){
      float d=texture2D(tDepth,vUv).x; vec4 v=uProjInv*vec4(vUv*2.0-1.0,d*2.0-1.0,1.0); v/=v.w; vec4 w=uViewInv*v;
      // v15 subject-aware blur: a pixel inside the subject's box (a sleigh the camera rides on, a car it chases) moved WITH the
      // subject over the shutter, so it is reprojected by the subject's own motion, not as static world
      if(uSubjOn>0.5){ vec3 b=(uSubjBoxInv*w).xyz; if(all(lessThan(abs(b),vec3(1.0)))) w=uSubjDelta*w; }
      vec4 pc=uPrevVP*w; vec2 puv=pc.xy/pc.w*0.5+0.5; vec2 vel=vUv-puv; float L=length(vel*uRes);
      if(L<0.6){ gl_FragColor=texture2D(tDiffuse,vUv); return; }
      if(L>uMaxPx) vel*=uMaxPx/L;
      vec3 acc=vec3(0.0); const int N=8; float j=ign(gl_FragCoord.xy);
      for(int i=0;i<N;i++){ float t=(float(i)+j)/float(N)-0.5; acc+=texture2D(tDiffuse,vUv+vel*t).rgb; }
      gl_FragColor=vec4(acc/float(N),1.0);
    }`,
};

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1920, 1080) },
    uGrain: { value: 0.045 }, uVignette: { value: 0.35 }, uCA: { value: 1.2 }, uFade: { value: 0 }, uFlash: { value: 0 }, uFlashColor: { value: new THREE.Color(1, 0.85, 0.7) },
    uLift: { value: new THREE.Vector3(0, 0, 0) }, uGamma: { value: new THREE.Vector3(1, 1, 1) }, uGainC: { value: new THREE.Vector3(1, 1, 1) },
    uSat: { value: 1.0 }, uContrast: { value: 1.0 }, uBars: { value: 0 }, uDistort: { value: 0.02 }, uSoft: { value: 0.6 },
    tOverlay: { value: null }, uOverlay: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse, tOverlay; uniform float uTime,uGrain,uVignette,uCA,uFade,uFlash,uSat,uContrast,uBars,uOverlay,uDistort,uSoft; uniform vec2 uRes;
    uniform vec3 uFlashColor,uLift,uGamma,uGainC; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+uTime*0.0731)*43758.5453); }
    float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
    vec3 samp(vec2 uv, vec2 o){ // chromatic aberration + 0.6 px optical softness (a real lens never resolves a perfect pixel edge)
      vec2 px=uSoft/uRes; vec3 a=vec3(texture2D(tDiffuse,uv-o).r, texture2D(tDiffuse,uv).g, texture2D(tDiffuse,uv+o).b);
      vec3 b=texture2D(tDiffuse,uv+vec2(px.x,px.y)).rgb+texture2D(tDiffuse,uv+vec2(-px.x,px.y)).rgb+texture2D(tDiffuse,uv+vec2(px.x,-px.y)).rgb+texture2D(tDiffuse,uv+vec2(-px.x,-px.y)).rgb;
      return a*0.6+b*0.1; }
    void main(){
      vec2 c0=vUv-0.5; float r20=dot(c0*vec2(uRes.x/uRes.y,1.0),c0*vec2(uRes.x/uRes.y,1.0))*0.36;
      vec2 duv=0.5+c0*(1.0+uDistort*r20)/(1.0+uDistort*0.35);
      vec2 c=duv-0.5; float r2=dot(c,c);
      vec2 o=c*r2*uCA*6.0/uRes;
      vec3 col=samp(duv,o);
      // grade (display space)
      col=pow(max(col*uGainC+uLift*(1.0-col),0.0),1.0/uGamma);
      float l=dot(col,vec3(0.2126,0.7152,0.0722)); col=mix(vec3(l),col,uSat);
      col=clamp((col-0.5)*uContrast+0.5,0.0,1.0);
      col*=1.0-uVignette*smoothstep(0.1,0.75,r2*1.9);
      // film grain: per-channel, ~1.2 px, stronger in shadows than in highlights (like a real sensor/emulsion)
      vec2 gp=gl_FragCoord.xy/1.2; vec3 g=vec3(vn(gp)+vn(gp*1.37+31.7), vn(gp+17.3)+vn(gp*1.37+53.1), vn(gp+41.9)+vn(gp*1.37+71.3))-1.0;
      g=mix(vec3(g.g),g,0.45); float gk=mix(1.15,0.6,smoothstep(0.05,0.75,l))*smoothstep(0.0,0.04,l)*(1.0-uFade); col+=g*1.25*uGrain*gk;
      col=mix(col,uFlashColor,clamp(uFlash,0.0,1.0)); col*=1.0-uFade;
      if(uOverlay>0.0){ vec4 ov=texture2D(tOverlay,vUv); col=mix(col,ov.rgb,ov.a*uOverlay); }
      if(abs(vUv.y-0.5)>0.5-uBars) col=vec3(0.0);
      // triangular dither (+-1 LSB) before 8-bit quantisation: no banding in dark gradients
      col+=(h(gl_FragCoord.xy*1.003+7.1)+h(gl_FragCoord.xy*0.997+3.3)-1.0)/255.0;
      gl_FragColor=vec4(col,1.0);
    }`,
};

// Air: a depth-tested ray-marched atmosphere (after Nick's Ashen air.frag). Drifting fbm dust/haze is lit by the
// shot's practical lights - spot cones (headlamps, work lamps), tube strips (ceiling fluorescents, lit downwards)
// and points - with forward (Henyey-Greenstein) scattering, so beams read where light really passes through air.
// The march stops at the depth buffer: a beam never shows through a body panel. HDR linear, before DOF.
const MAX_AIR_LIGHTS = 16;
const AirShader = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uProjInv: { value: new THREE.Matrix4() }, uViewInv: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() },
    uTime: { value: 0 }, uDensity: { value: 0.02 }, uHaze: { value: new THREE.Color(0.02, 0.022, 0.026) }, uNoise: { value: 1.6 }, uWind: { value: new THREE.Vector3(0.05, 0.012, 0.02) },
    uFloor: { value: new THREE.Vector2(0.0, 0.6) }, uMaxDist: { value: 30 }, uClearMin: { value: new THREE.Vector3() }, uClearMax: { value: new THREE.Vector3() }, uClearK: { value: 0 }, uG: { value: 0.55 }, uCount: { value: 0 }, uSpeck: { value: 0.0 },
    uLPos: { value: Array.from({ length: MAX_AIR_LIGHTS }, () => new THREE.Vector3()) }, uLDir: { value: Array.from({ length: MAX_AIR_LIGHTS }, () => new THREE.Vector3(0, -1, 0)) },
    uLCol: { value: Array.from({ length: MAX_AIR_LIGHTS }, () => new THREE.Vector3()) }, uLPar: { value: Array.from({ length: MAX_AIR_LIGHTS }, () => new THREE.Vector4()) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse, tDepth; uniform mat4 uProjInv, uViewInv; uniform vec3 uEye, uHaze, uWind, uClearMin, uClearMax; uniform vec2 uFloor; uniform float uClearK;
    uniform float uTime, uDensity, uNoise, uMaxDist, uG, uSpeck; uniform int uCount;
    uniform vec3 uLPos[${MAX_AIR_LIGHTS}], uLDir[${MAX_AIR_LIGHTS}], uLCol[${MAX_AIR_LIGHTS}]; uniform vec4 uLPar[${MAX_AIR_LIGHTS}];
    varying vec2 vUv;
    ${IGN}
    float h3(vec3 p){ p=fract(p*0.3183099+0.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
    float vn3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
      return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
    float dens(vec3 p){ vec3 q=p*uNoise-uWind*uTime; float n=0.58*vn3(q)+0.28*vn3(q*2.31+7.1)+0.14*vn3(q*5.17+3.3);
      float layer=1.0+uFloor.y*exp(-max(p.y-uFloor.x,0.0)*1.6); // a little heavier near the floor
      vec3 inb=step(uClearMin,p)*step(p,uClearMax); float clear=1.0-uClearK*inb.x*inb.y*inb.z; // a closed volume (the cab) holds little of the room's dust
      return uDensity*layer*smoothstep(0.18,0.85,n)*1.6*clear; }
    float hg(float c){ float g=uG; return (1.0-g*g)/(12.566*pow(1.0+g*g-2.0*g*c,1.5)); }
    vec3 lightAt(vec3 p, vec3 rd){
      vec3 acc=vec3(0.0);
      for(int i=0;i<${MAX_AIR_LIGHTS};i++){ if(i>=uCount) break;
        vec4 P=uLPar[i]; vec3 lp=uLPos[i]; float type=P.w; vec3 v; float k=1.0;
        if(type>1.5){ // tube: segment lp -> lp+dir*len (len in P.z), emits into the lower hemisphere
          vec3 d=uLDir[i]; float L=P.z; float s=clamp(dot(p-lp,d),0.0,L); v=p-(lp+d*s); float dl=length(v)+1e-4;
          k=smoothstep(-0.15,0.55,-v.y/dl)/(1.0+dl*dl*P.x);
        } else { v=p-lp; float dl=length(v)+1e-4; vec3 dn=v/dl;
          if(type>0.5){ float c=dot(dn,uLDir[i]); k=smoothstep(P.x,P.y,c); } // spot cone (cos outer, cos inner)
          k*=1.0/(1.0+dl*dl*(type>0.5?0.08:P.x))*(1.0-smoothstep(P.z*0.6,P.z,dl)); }
        float dl2=length(v)+1e-4; acc+=uLCol[i]*k*hg(-dot(rd,v/dl2)); // forward scatter peaks when looking INTO the light
      }
      return acc;
    }
    void main(){
      vec4 col=texture2D(tDiffuse,vUv); float d=texture2D(tDepth,vUv).x;
      vec4 vp=uProjInv*vec4(vUv*2.0-1.0,d*2.0-1.0,1.0); vp/=vp.w; vec3 wp=(uViewInv*vp).xyz;
      vec3 rd=wp-uEye; float reach=length(rd); rd/=reach; if(d>=0.99999) reach=uMaxDist; reach=min(reach,uMaxDist);
      const int N=40; float stp=reach/float(N); float j=ign(gl_FragCoord.xy+vec2(uTime*7.31,uTime*3.17));
      vec3 sum=vec3(0.0); float T=1.0;
      for(int i=0;i<N;i++){ vec3 p=uEye+rd*(float(i)+j)*stp; float s=dens(p);
        if(s<1e-5) continue;
        vec3 Li=lightAt(p,rd);
        if(uSpeck>0.0){ float sp=vn3(p*95.0-uWind*uTime*6.0); s*=1.0+uSpeck*smoothstep(0.93,0.99,sp)*30.0; } // dust motes glint inside beams
        float a=1.0-exp(-s*stp); sum+=T*a*(Li+uHaze); T*=1.0-a; if(T<0.02) break; }
      vec3 o=col.rgb*T+sum; if(any(isnan(o))||any(isinf(o))) o=col.rgb; // one bad march must not reach DOF/bloom (they spread it over the frame)
      gl_FragColor=vec4(o,col.a);
    }`,
};

// ---------------------------------------------------------------- stage
export class Stage {
  constructor({ width = 1920, height = 1080, msaa = 4, pixelRatio = 1, container = document.body, toneMapping = THREE.AgXToneMapping, exposure = 1 } = {}) {
    this.width = width; this.height = height;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(pixelRatio); r.setSize(width, height, false); r.toneMapping = toneMapping; r.toneMappingExposure = exposure;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.localClippingEnabled = true;
    container.appendChild(r.domElement);
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x000000);
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.005, 200); this.camera.filmGauge = 36;
    // the scene renders into its own MSAA target; post passes never touch its depth (no feedback loops)
    const depthTexture = new THREE.DepthTexture(width, height); depthTexture.type = THREE.FloatType;
    this.sceneRT = new THREE.WebGLRenderTarget(width * pixelRatio, height * pixelRatio, { type: THREE.HalfFloatType, samples: msaa, depthTexture });
    const rt = new THREE.WebGLRenderTarget(width * pixelRatio, height * pixelRatio, { type: THREE.HalfFloatType, depthBuffer: false });
    this.composer = new EffectComposer(r, rt);
    this.renderPass = new ShaderPass({ uniforms: { tScene: { value: this.sceneRT.texture } }, vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform sampler2D tScene; varying vec2 vUv; void main(){ vec3 c=texture2D(tScene,vUv).rgb; if(any(isnan(c))||any(isinf(c))) c=vec3(0.0); gl_FragColor=vec4(clamp(c,vec3(0.0),vec3(24.0)),1.0); }` }, 'none'); // NaN/Inf guard: one bad pixel must never be spread by the wide blurs
    this.renderPass.uniforms.tScene.value = this.sceneRT.texture; // (ShaderPass clones uniforms; bind the real RT texture)
    this.ao = new ShaderPass(AOShader); this.aoApply = new ShaderPass(AOApplyShader); this.mblur = new ShaderPass(MBShader);
    this.dof = new ShaderPass(DofShader); this.dof.enabled = false; this.air = new ShaderPass(AirShader); this.air.enabled = false;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.55, 0.5, 0.92);
    // 'mist': a very wide, low, threshold-free bloom = the diffusion of a real lens/filter. Lifts the voids around
    // light sources and takes the razor edge off CG highlights.
    this.mist = new UnrealBloomPass(new THREE.Vector2(width / 2, height / 2), 0.07, 0.9, 0.0);
    this.output = new OutputPass();
    this.grade = new ShaderPass(GradeShader);
    [this.renderPass, this.ao, this.aoApply, this.air, this.dof, this.mblur, this.mist, this.bloom, this.output, this.grade].forEach((p) => this.composer.addPass(p));
    [this.grade, this.dof, this.ao, this.aoApply, this.mblur].forEach((p) => p.uniforms.uRes.value.set(width, height));
    this.composer.passes.forEach((p) => { if (p.material) { p.material.depthTest = false; p.material.depthWrite = false; } });
    // warm halation in the wide bloom mips (film emulsion scatter)
    this.bloom.bloomTintColors = [new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 0.97, 0.93), new THREE.Vector3(1, 0.9, 0.8), new THREE.Vector3(1, 0.82, 0.68), new THREE.Vector3(1, 0.74, 0.58)];
    this.bloom.compositeMaterial.uniforms.bloomTintColors.value = this.bloom.bloomTintColors;
    this.prevCam = new THREE.PerspectiveCamera(40, width / height, 0.005, 200); this.prevCam.filmGauge = 36;
    this.pmrem = new THREE.PMREMGenerator(r); this.envs = {};
    // temporal supersampling: several sub-frame renders averaged in HDR (true motion blur of every moving part + AA)
    this.accRT = new THREE.WebGLRenderTarget(width * pixelRatio, height * pixelRatio, { type: THREE.HalfFloatType, depthBuffer: false });
    this.accQuad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, uW: { value: 1 } }, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',
      fragmentShader: 'uniform sampler2D tSrc; uniform float uW; varying vec2 vUv; void main(){ vec3 c=texture2D(tSrc,vUv).rgb; if(any(isnan(c))||any(isinf(c))) c=vec3(0.0); gl_FragColor=vec4(clamp(c,vec3(0.0),vec3(64.0))*uW,1.0); }' }));
  }
  accumulateTex(tex, w) { const u = this.accQuad.material.uniforms; const prev = u.tSrc.value; u.tSrc.value = tex; this.accumulate(w, tex); u.tSrc.value = prev; }
  beginAccum() { const r = this.renderer; r.setRenderTarget(this.accRT); r.setClearColor(0x000000, 1); r.clear(); r.setRenderTarget(null); }
  accumulate(w, src = null) { const r = this.renderer; this.accQuad.material.uniforms.tSrc.value = src || this.sceneRT.texture; this.accQuad.material.uniforms.uW.value = w; const ac = r.autoClear; r.autoClear = false; r.setRenderTarget(this.accRT); this.accQuad.render(r); r.setRenderTarget(null); r.autoClear = ac; }
  jitter(i, n) { // sub-pixel camera offset (Halton 2,3) so the samples also anti-alias
    if (n <= 1) { this.camera.clearViewOffset(); return; }
    const h = (k, b) => { let f = 1, r = 0; while (k > 0) { f /= b; r += f * (k % b); k = Math.floor(k / b); } return r; };
    this.camera.setViewOffset(this.width, this.height, h(i + 1, 2) - 0.5, h(i + 1, 3) - 0.5, this.width, this.height);
  }
  // Bake an environment scene into a prefiltered (PMREM) reflection map. Captured with a 1024 px cube camera:
  // PMREMGenerator.fromScene() is fixed at 256 px per face, which blurs every softbox edge in the paint.
  envFromScene(name, envScene, { size = 1024, pos = [0, 1, 0], near = 0.05, far = 200 } = {}) {
    const crt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
    const cc = new THREE.CubeCamera(near, far, crt); cc.position.set(...pos); envScene.add(cc);
    const tm = this.renderer.toneMapping; this.renderer.toneMapping = THREE.NoToneMapping;
    cc.update(this.renderer, envScene); this.renderer.toneMapping = tm;
    this.envs[name] = this.pmrem.fromCubemap(crt.texture).texture; crt.dispose();
    // free the bake: env scene geometry/materials/maps and the PMREM ping-pong target (rebuilt lazily if another bake follows)
    envScene.traverse((o) => { if (o.geometry) o.geometry.dispose(); const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []; ms.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); });
    this.pmrem.dispose(); return this.envs[name];
  }
  setEnv(name, intensity = 1, rotationY = 0) { this.scene.environment = this.envs[name] || null; this.scene.environmentIntensity = intensity; this.scene.environmentRotation.set(0, rotationY, 0); }
  setLens(mm) { this.camera.setFocalLength(mm); }
  setDOF(focus, aperture, maxCoC = 22) {
    const on = aperture > 0.01; this.dof.enabled = on; if (!on) return;
    const u = this.dof.uniforms; u.uFocus.value = focus; u.uAperture.value = aperture; u.uMaxCoC.value = maxCoC;
    u.uNear.value = this.camera.near; u.uFar.value = this.camera.far;
  }
  setAO(radius, strength = 0.8) {
    const on = strength > 0.01 && radius > 0; this.ao.enabled = this.aoApply.enabled = on; if (!on) return;
    this.ao.uniforms.uRadius.value = radius; this.aoApply.uniforms.uStrength.value = strength;
  }
  // air: { density, haze:[r,g,b], noise, wind:[x,y,z], floor:[y0,k], maxDist, g, speck, lights:[{type:'spot'|'tube'|'point', pos, dir, color:[r,g,b], intensity, cosOuter, cosInner, range, len, k}] }
  setAir(a, time = 0) {
    const on = !!a && a.density > 0; this.air.enabled = on; if (!on) return; const U = this.air.uniforms;
    U.uDensity.value = a.density; U.uTime.value = time; if (a.haze) U.uHaze.value.setRGB(...a.haze); U.uNoise.value = a.noise ?? 1.6; if (a.wind) U.uWind.value.set(...a.wind);
    U.uFloor.value.set(...(a.floor || [0, 0.6])); U.uMaxDist.value = a.maxDist ?? 30; U.uClearK.value = a.clear ? a.clear.k ?? 0.85 : 0; if (a.clear) { U.uClearMin.value.set(...a.clear.min); U.uClearMax.value.set(...a.clear.max); } U.uG.value = a.g ?? 0.55; U.uSpeck.value = a.speck ?? 0;
    const L = (a.lights || []).filter((l) => (l.intensity ?? 1) > 0).slice(0, MAX_AIR_LIGHTS); U.uCount.value = L.length;
    L.forEach((l, i) => { const ty = l.type === 'tube' ? 2 : l.type === 'spot' ? 1 : 0; U.uLPos.value[i].set(...l.pos); U.uLDir.value[i].set(...(l.dir || [0, -1, 0])).normalize();
      const c = l.color || [1, 1, 1], k = l.intensity ?? 1; U.uLCol.value[i].set(c[0] * k, c[1] * k, c[2] * k);
      U.uLPar.value[i].set(ty === 1 ? (l.cosOuter ?? 0.9) : (l.k ?? 1), ty === 1 ? (l.cosInner ?? 0.97) : 0, ty === 2 ? (l.len ?? 1) : (l.range ?? 12), ty); });
  }
  // subj (v15, optional): { boxInv: Matrix4 world -> unit box of the subject now, delta: Matrix4 (subject then) * (subject now)^-1 }
  setMotionBlur(prevCamState, maxPx = 24, subj = null) {
    this.mblur.enabled = !!prevCamState; if (!prevCamState) return;
    const pc = this.prevCam; pc.aspect = this.camera.aspect; applyCam(pc, prevCamState); pc.updateMatrixWorld(true);
    const U = this.mblur.uniforms; U.uPrevVP.value.multiplyMatrices(pc.projectionMatrix, pc.matrixWorldInverse); U.uMaxPx.value = maxPx;
    U.uSubjOn.value = subj ? 1 : 0; if (subj) { U.uSubjBoxInv.value.copy(subj.boxInv); U.uSubjDelta.value.copy(subj.delta); }
  }
  renderScene() {
    this.camera.updateMatrixWorld(true);
    // v10 perf: shadow maps are drawn once per frame (sub-frame 0); the temporal sub-frames reuse them (the scene moves < 1 mm
    // inside a 1/60 s shutter, but redrawing 4+ soft shadow maps 16 times was a large share of every frame)
    this.renderer.shadowMap.autoUpdate = false; this.renderer.shadowMap.needsUpdate = !(this.sampleIndex > 0) && !globalThis.__cfFreezeShadows; // __cfFreezeShadows: benchmark the cost of shadow maps
    this.renderer.setRenderTarget(this.sceneRT); this.renderer.clear(); this.renderer.render(this.scene, this.camera); this.renderer.setRenderTarget(null);
  }
  render() { this.renderScene(); this.post(); }
  // v15: the camera/subject blur of ONE temporal sub-frame, into its own target (film.mbPerSample): N sub-frames each blurred
  // over 1/N of the shutter add up to one smooth streak instead of N sharp ghost copies of a wall the camera races past
  blurSample() {
    if (!this.mbRT) this.mbRT = new THREE.WebGLRenderTarget(this.sceneRT.width, this.sceneRT.height, { type: THREE.HalfFloatType, depthBuffer: false });
    const U = this.mblur.uniforms, cam = this.camera; cam.updateMatrixWorld(true);
    U.tDiffuse.value = this.sceneRT.texture; U.tDepth.value = this.sceneRT.depthTexture; U.uProjInv.value.copy(cam.projectionMatrixInverse); U.uViewInv.value.copy(cam.matrixWorld);
    if (!this._mbQuad) this._mbQuad = new FullScreenQuad(this.mblur.material);
    const r = this.renderer; r.setRenderTarget(this.mbRT); this._mbQuad.render(r); r.setRenderTarget(null); return this.mbRT.texture;
  }
  post(src = null) {
    this.renderPass.uniforms.tScene.value = src || this.sceneRT.texture;
    const depth = this.sceneRT.depthTexture; const cam = this.camera; cam.updateMatrixWorld(true);
    this.dof.uniforms.tDepth.value = depth;
    for (const p of [this.ao, this.aoApply, this.mblur, this.air]) p.uniforms.tDepth.value = depth;
    this.air.uniforms.uProjInv.value.copy(cam.projectionMatrixInverse); this.air.uniforms.uViewInv.value.copy(cam.matrixWorld); this.air.uniforms.uEye.value.setFromMatrixPosition(cam.matrixWorld);
    this.ao.uniforms.uProj.value.copy(cam.projectionMatrix); this.ao.uniforms.uProjInv.value.copy(cam.projectionMatrixInverse);
    this.aoApply.uniforms.uNear.value = cam.near; this.aoApply.uniforms.uFar.value = cam.far;
    this.mblur.uniforms.uProjInv.value.copy(cam.projectionMatrixInverse); this.mblur.uniforms.uViewInv.value.copy(cam.matrixWorld);
    this.composer.render();
  }
}

// ---------------------------------------------------------------- camera rigs
// camPath: smooth spline move. keys: pos[], look[] (or single), lens (mm, number or [[u,mm]...]), roll, focus ('look' | number | fn)
export function camPath({ pos, look, lens = 35, roll = 0, ease = 'inOutCubic', focus = 'look', aperture = 0, shake = 0, shakeFreq = 0.6, seed = 1 }) {
  const P = pos.length > 1 ? new THREE.CatmullRomCurve3(pos.map((p) => new THREE.Vector3(...p)), false, 'centripetal') : null;
  const lookArr = Array.isArray(look[0]) ? look : [look];
  const L = lookArr.length > 1 ? new THREE.CatmullRomCurve3(lookArr.map((p) => new THREE.Vector3(...p)), false, 'centripetal') : null;
  const fnOf = (v) => (typeof v === 'function' ? v : Array.isArray(v) ? track(v, 'inOutSine') : () => v);
  const lensF = fnOf(lens), rollF = fnOf(roll), apF = fnOf(aperture), shakeF = fnOf(shake); const E = getEase(ease);
  return (u, lt) => {
    const k = E(clamp(u));
    const p = P ? P.getPointAt(k) : new THREE.Vector3(...pos[0]);
    const l = L ? L.getPointAt(k) : new THREE.Vector3(...lookArr[0]);
    const s = shakeF(u);
    if (s > 0) { p.x += s * snoise1(lt * shakeFreq, seed); p.y += s * snoise1(lt * shakeFreq, seed + 1); p.z += s * snoise1(lt * shakeFreq, seed + 2); l.x += s * 0.6 * snoise1(lt * shakeFreq * 1.3, seed + 3); l.y += s * 0.6 * snoise1(lt * shakeFreq * 1.3, seed + 4); }
    const f = focus === 'look' ? p.distanceTo(l) : typeof focus === 'function' ? focus(u, p, l) : focus;
    return { pos: p, look: l, lens: lensF(u), roll: rollF(u), focus: f, aperture: apF(u) };
  };
}
// gimbal 'breathing': tiny organic drift of aim and roll, scaled to subject distance (amp 1 = subtle)
export function breathe(c, t, amp = 1, hand = 0) {
  if (!amp && !hand) return c; const d = c.pos.distanceTo(c.look); const k = 0.0022 * amp * d;
  const look = c.look.clone(); look.x += k * snoise1(t * 0.31, 11); look.y += k * snoise1(t * 0.27, 12) * 0.8; look.z += k * snoise1(t * 0.23, 13);
  const pos = c.pos.clone(); const kp = 0.0012 * amp * d; pos.x += kp * snoise1(t * 0.19, 14); pos.y += kp * snoise1(t * 0.21, 15);
  if (hand) { // operator micro-jitter: a few pixels at 4-7 Hz, scaled by the field of view so it reads the same on any lens
    const kh = 0.0009 * hand * d * (35 / (c.lens || 35)); look.x += kh * (snoise1(t * 5.3, 21) + 0.5 * snoise1(t * 11.1, 22)); look.y += kh * (snoise1(t * 4.7, 23) + 0.5 * snoise1(t * 9.7, 24));
  }
  return Object.assign({}, c, { pos, look, roll: (c.roll || 0) + 0.0035 * amp * snoise1(t * 0.17, 16) + 0.0015 * hand * snoise1(t * 3.9, 25) });
}
export function applyCam(camera, c) {
  camera.position.copy(c.pos); camera.up.set(0, 1, 0); camera.lookAt(c.look);
  if (c.roll) camera.rotateZ(c.roll);
  camera.setFocalLength(c.lens); camera.updateProjectionMatrix();
}

// ---------------------------------------------------------------- film timeline
export class Film {
  constructor(stage, { fps = 30, exposureScale = 1 } = {}) { this.stats = { samples: 0, frames: 0, lastPx: 0 }; this.adaptive = true; this.stage = stage; this.fps = fps; this.exposureScale = exposureScale; this.shots = []; this.sets = {}; this.globals = []; this.cues = []; this.duration = 0; }
  addSet(name, object3d) { this.sets[name] = object3d; this.stage.scene.add(object3d); object3d.visible = false; return object3d; }
  everyFrame(fn) { this.globals.push(fn); }
  cue(t, type, params = {}) { this.cues.push({ t, type, ...params }); }
  shot(def) {
    const s = Object.assign({ dur: 3, sets: [], env: null, envIntensity: 1, envRot: 0, exposure: 1, bloom: [0.15, 0.25, 1.0], mist: 0.035, breathe: 1, handheld: 0, focusSettle: 0, shutter: 0.5, ao: null, aoStrength: 0.75, grade: {}, fadeIn: 0, fadeOut: 0, flashIn: 0, flashOut: 0, update: null }, def);
    s.start = this.duration; this.duration += s.dur; this.shots.push(s); return s;
  }
  shotAt(t) { for (const s of this.shots) if (t < s.start + s.dur) return s; return this.shots[this.shots.length - 1]; }
  evaluate(t, frame = Math.round(t * this.fps)) {
    const st = this.stage; const s = this.shotAt(t); const lt = t - s.start; const u = clamp(lt / s.dur);
    // v11: story clock. A shot may run its own story time: shot.clock(lt, t) -> story seconds. Used for overlapping action
    // (a cut that replays the last moment of the previous shot from a new angle) and for slow-motion inserts. The shot
    // itself, the camera, handheld and grain stay on film time; everything the story drives (globals, update, air) sees tS.
    const tS = s.clock ? s.clock(lt, t) : t; const tFilm = t; t = tS;
    for (const [n, o] of Object.entries(this.sets)) o.visible = s.sets.includes(n);
    if (s.env) st.setEnv(s.env, typeof s.envIntensity === 'function' ? s.envIntensity(u, lt, t) : s.envIntensity, s.envRot);
    st.scene.background = s.background || new THREE.Color(0);
    st.scene.fog = s.fog || null;
    const ctx = { t, tFilm, lt, u, frame, shot: s, film: this, stage: st };
    this.globals.forEach((g) => g(ctx));
    if (s.update) s.update(ctx);
    const c = breathe(s.cam(u, lt, ctx), lt + s.start, s.breathe, s.handheld); applyCam(st.camera, c);
    if (this.camNudge) this.camNudge(st.camera, c, ctx); // physical vibration of a camera riding in/on the vehicle (small rotations)
    // focus settle: a focus puller lands the mark a moment after the cut
    const settle = s.focusSettle ? 1 + s.focusSettle * Math.exp(-lt / 0.16) * Math.cos(lt * 9) : 1;
    let ap = c.aperture || 0;
    if (s.fstop && !ap) { // thin lens: blur-circle radius (px) at infinity = f^2 / (N (s - f)), on a 36 mm wide sensor
      const N = typeof s.fstop === 'function' ? s.fstop(u, lt) : s.fstop; const f = c.lens / 1000; const sd = Math.max(c.focus, f * 1.5);
      ap = (f * f) / (N * (sd - f)) * 1000 * (st.width / 36) * 0.5; }
    st.setDOF(c.focus * settle, ap, s.maxCoC || 22);
    // shutter: camera state at the start of a 180-degree exposure (never across a cut)
    // v15: with temporal samples, each sub-frame can also carry the camera blur of its own slice of the shutter (film.mbPerSample;
    // renderAt sets _mbDt = shutter / N), so very fast camera moves blur smoothly instead of stepping into N ghost copies
    const mbDt = this._mbDt ?? s.shutter / this.fps;
    if (s.shutter > 0 && lt > 1e-4 && mbDt > 0) { const lp = Math.max(0, lt - mbDt);
      let subj = null; if (this.subject && s.subjectBlur !== false) { const a = this.subject(tS, s), b = this.subject(s.clock ? s.clock(lp, lp + s.start) : tS - (lt - lp), s); /* v15c: a slowed shot's subject moves in story time (film time over-blurred it 5x) */ if (a && b) subj = { boxInv: a.boxInv, delta: b.matrix.clone().multiply(a.matrix.clone().invert()) }; }
      st.setMotionBlur(breathe(s.cam(clamp(lp / s.dur), lp, ctx), lp + s.start, s.breathe, s.handheld), s.maxBlurPx || 24, subj); } else st.setMotionBlur(null);
    st.setAO(s.ao ?? Math.min(0.6, Math.max(0.006, c.focus * 0.06)), s.aoStrength);
    st.setAir(typeof s.air === 'function' ? s.air(u, lt, ctx) : s.air, t); // volumetric air (dust, haze, light beams)
    st.renderer.toneMappingExposure = this.exposureScale * (typeof s.exposure === 'function' ? s.exposure(u, lt) : s.exposure);
    const b = typeof s.bloom === 'function' ? s.bloom(u, lt) : s.bloom; st.bloom.strength = b[0]; st.bloom.radius = b[1]; st.bloom.threshold = b[2];
    st.mist.strength = typeof s.mist === 'function' ? s.mist(u, lt) : s.mist; st.mist.enabled = st.mist.strength > 0.001;
    const G = st.grade.uniforms; G.uTime.value = frame;
    const gr = Object.assign({ grain: 0.027, vignette: 0.28, ca: 0.8, sat: 0.93, contrast: 1.05, lift: [0.018, 0.02, 0.024], gamma: [1, 1, 1], gain: [1, 1, 1], bars: 0, soft: 0.6 }, typeof s.grade === 'function' ? s.grade(u, lt) : s.grade);
    G.uGrain.value = gr.grain; G.uVignette.value = gr.vignette; G.uCA.value = gr.ca; G.uSat.value = gr.sat; G.uContrast.value = gr.contrast; G.uBars.value = gr.bars;
    G.uLift.value.set(...gr.lift); G.uGamma.value.set(...gr.gamma); G.uGainC.value.set(...gr.gain); G.uSoft.value = gr.soft;
    let fade = 0; if (s.fadeIn > 0) fade = Math.max(fade, 1 - smoothstep(0, s.fadeIn, lt)); if (s.fadeOut > 0) fade = Math.max(fade, smoothstep(s.dur - s.fadeOut, s.dur, lt));
    G.uFade.value = fade;
    let flash = 0; if (s.flashIn > 0) flash = Math.max(flash, Math.exp(-lt / s.flashIn) * (lt < s.flashIn * 4 ? 1 : 0)); if (s.flashOut > 0) flash = Math.max(flash, Math.exp(-(s.dur - lt) / s.flashOut) * 0.9);
    G.uFlash.value = flash; G.uFlashColor.value.set(s.flashColor ?? 0xffffff); // v9: 0x000000 is a colour, and no shot inherits a stale flash colour
    G.uOverlay.value = 0; if (s.overlay) { const o = s.overlay(u, lt, ctx); if (o) { G.tOverlay.value = o.tex; G.uOverlay.value = o.alpha; } }
    return ctx;
  }
  // path-traced frames (GPU render mode only, see engine/pathtrace.js): shots with `pt: true` are traced in `ptSteps`
  // time slices across the shutter (motion blur), then sent through the same lens/post chain; depth comes from a raster pass
  async renderAtAsync(t) {
    const s = this.shotAt(t);
    if (!(s.pt && this.ptEngine)) { this.renderAt(t); return; }
    const st = this.stage, frame = Math.round(t * this.fps), steps = this.ptSteps || 4, spp = Math.ceil((this.ptSpp || 256) / steps);
    const sh = (s.shutter || 0.5) / this.fps; st.beginAccum(); st.jitter(0, 1);
    for (let i = 0; i < steps; i++) {
      const ti = clamp(t + ((i + 0.5) / steps - 0.5) * sh, s.start + 1e-4, s.start + s.dur - 1e-4);
      this.evaluate(ti, frame); st.camera.updateMatrixWorld(true);
      const restore = this.ptEngine.enter(st.scene, { hideBounce: this.ptHide || [] });
      try { const tex = await this.ptEngine.trace(st.scene, st.camera, { spp, key: s.name }); st.accumulateTex(tex, 1 / steps); } finally { restore(); }
    }
    this.evaluate(t, frame); st.setMotionBlur(null); st.renderScene();      // raster pass: depth for DOF only
    const ao = st.ao.enabled; st.ao.enabled = st.aoApply.enabled = false;  // the tracer's occlusion is real: no screen-space AO on top
    const img = this.ptDenoise === false ? st.accRT.texture : this.ptEngine.denoiseTex(st.accRT.texture, st.accRT.width, st.accRT.height);
    st.post(img); st.ao.enabled = st.aoApply.enabled = ao;
  }
  renderAt(t) {
    const s = this.shotAt(t); const n = Math.max(s.samplesAt ? s.samplesAt(t) : (s.samples || 1), this.minSamples || 1); const st = this.stage; const frame = Math.round(t * this.fps); // minSamples: GPU renders raise every shot's temporal samples; v24: shot.samplesAt(t) sets them per frame (a whip pan, a fly-by)
    globalThis.__cfFrame = frame; globalThis.__cfSamples = 1;   // v25b: shaders that stratify a dither over the frame's temporal samples read these (stormsky)
    if (n <= 1) { st.jitter(0, 1); this.evaluate(t, frame); st.render(); return; }
    // n sub-frame exposures across a 180-degree shutter (never across the cut), averaged before the lens/post chain
    const sh = (s.shutter || 0.5) / this.fps; const N = this.adaptiveSamples(s, t, sh, n); globalThis.__cfSamples = N; st.beginAccum(); this.stats.samples += N; this.stats.frames++;
    for (let i = 0; i < N; i++) {
      const ti = clamp(t + ((i + 0.5) / N - 0.5) * sh, s.start + 1e-4, s.start + s.dur - 1e-4);
      st.sampleIndex = globalThis.__cfSample = i; this._mbDt = this.mbPerSample ? sh / N : 0; this.evaluate(ti, frame); this._mbDt = undefined; if (!this.mbPerSample) st.setMotionBlur(null);
      st.jitter(i, N); st.renderScene(); if (this.mbPerSample && st.mblur.enabled) st.accumulateTex(st.blurSample(), 1 / N); else st.accumulate(1 / N);
    }
    st.sampleIndex = globalThis.__cfSample = 0; st.jitter(0, 1); if (this.mbPerSample) st.setMotionBlur(null); st.post(st.accRT.texture);
  }
  // v10 perf: temporal sub-frames follow the camera's on-screen travel over the shutter: ~1 sample per pixel of motion,
  // between s.minSamples (default 6, enough for jitter anti-aliasing on top of MSAA) and n. Shots with fast-moving objects
  // (fans, flames, hands, needles) set objMotion: true and always get n.
  adaptiveSamples(s, t, sh, n) {
    if (s.objMotion || !this.adaptive) return n; const lo = Math.min(n, s.minSamples || 6);
    try { const at = (tt) => { const lt = clamp(tt - s.start, 0, s.dur), u = clamp(lt / s.dur); return s.cam(u, lt, { t: tt, lt, u, shot: s, film: this, stage: this.stage }); };
      const a = at(t - sh / 2), b = at(t + sh / 2); const V = THREE.Vector3; const pa = new V().copy(a.pos), pb = new V().copy(b.pos), la = new V().copy(a.look), lb = new V().copy(b.look);
      const da = la.clone().sub(pa).normalize(), db = lb.clone().sub(pb).normalize(); const ang = Math.acos(clamp(da.dot(db), -1, 1));
      const dist = Math.max(0.05, pa.distanceTo(la)); const fpx = this.stage.height / (2 * Math.tan(Math.atan(12 / (a.lens || 35)))); // vertical focal length in px (24 mm gate)
      const px = (ang + pa.distanceTo(pb) / dist) * fpx; this.stats.lastPx = px;
      return Math.max(lo, Math.min(n, Math.ceil(px / 1.0)));
    } catch (e) { return n; }
  }
  // ---- capture / preview API (used by tools/render.mjs and the live player)
  expose() {
    window.CF = {
      ready: true, fps: this.fps, duration: this.duration,
      shots: this.shots.map((s) => ({ name: s.name, start: s.start, dur: s.dur })), cues: this.cues,
      render: (t) => { this.renderAt(t); }, frame: (i) => { this.renderAt(i / this.fps); },
      grab: (q = 0.95) => this.stage.renderer.domElement.toDataURL('image/jpeg', q),
      curves: () => (this.curves ? this.curves() : null),
      sample: (fn, rate = 100) => { const out = []; for (let i = 0; i <= this.duration * rate; i++) out.push(fn(i / rate)); return out; },
    };
  }
}
