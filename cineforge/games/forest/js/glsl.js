// Shared GLSL: the frame block, noise, terrain (mirrors world.js), packing, shadows, sky, fog and lighting. Every shader here is hand written.
export const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray; precision highp sampler2DShadow; precision highp samplerCube;
#define PI 3.14159265
#define sat(x) clamp(x,0.,1.)
layout(std140) uniform Frame {
 mat4 VP, VPn, pVP, iVP, SM0, SM1, HLM;
 vec4 eye;    // xyz, time
 vec4 peye;   // xyz, previous time
 vec4 sunD;   // to the sun, xyz; w: night 0..1
 vec4 sunC, skyA, gndA, fogC;
 vec4 fogP;   // density, falloff, base height, phase g
 vec4 res;    // w,h,1/w,1/h
 vec4 jit;    // jitter xy (ndc), frame, quality
 vec4 carP;   // xyz, yaw
 vec4 carD;   // forward xyz, speed
 vec4 hlA, hlB, hlD; // head lamps: pos+intensity, pos+brake, dir+reverse
 vec4 lampL[4];      // lantern lights: pos, intensity
 vec4 misc;   // mud on car, wind, exposure, wet
 vec4 wx;     // snow on the ground, snowfall, left and right lamp health
 vec4 wy;     // snow on the car, crash shake, unused
};
float sq(float x){return x*x;}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
float ignT(vec2 p){return fract(ign(p)+mod(jit.z,64.)*.61803399);}
float h11(float n){return fract(sin(n*127.1)*43758.5453);}
float h21(vec2 p){vec3 a=fract(p.xyx*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
vec2 h22(vec2 p){vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));a+=dot(a,a.yzx+33.33);return fract((a.xx+a.yz)*a.zy);}
vec2 octE(vec3 n){n/=abs(n.x)+abs(n.y)+abs(n.z);vec2 s=vec2(n.x>=0.?1.:-1.,n.y>=0.?1.:-1.);return n.z>=0.?n.xy:(1.-abs(n.yx))*s;}
vec3 octD(vec2 e){vec3 n=vec3(e,1.-abs(e.x)-abs(e.y));float t=max(-n.z,0.);n.xy+=vec2(n.x>=0.?-t:t,n.y>=0.?-t:t);return normalize(n);}
`;
export const TERRAIN = `
uniform highp sampler2D tHeight,tMaps,tNoise;
const float HALF=320.,CELL=.625;
float vn(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);ivec2 a=ivec2(i)&255,b=(a+1)&255;
 return mix(mix(texelFetch(tNoise,a,0).r,texelFetch(tNoise,ivec2(b.x,a.y),0).r,f.x),mix(texelFetch(tNoise,ivec2(a.x,b.y),0).r,texelFetch(tNoise,b,0).r,f.x),f.y);}
vec4 bsp(float t){float t2=t*t,t3=t2*t;return vec4(1.-3.*t+3.*t2-t3,4.-6.*t2+3.*t3,1.+3.*t+3.*t2-3.*t3,t3)/6.;}
float baseH(vec2 p){vec2 u=clamp((p+HALF)/CELL,1.,1021.);ivec2 i=ivec2(floor(u));vec4 a=bsp(u.x-float(i.x)),b=bsp(u.y-float(i.y));float s=0.;
 for(int q=0;q<4;q++){int y=i.y-1+q;s+=b[q]*dot(a,vec4(texelFetch(tHeight,ivec2(i.x-1,y),0).r,texelFetch(tHeight,ivec2(i.x,y),0).r,texelFetch(tHeight,ivec2(i.x+1,y),0).r,texelFetch(tHeight,ivec2(i.x+2,y),0).r));}return s;}
vec4 mapAt(vec2 p){vec2 u=clamp((p+HALF)/CELL,0.,1022.99);ivec2 i=ivec2(u);vec2 f=u-vec2(i);
 return mix(mix(texelFetch(tMaps,i,0),texelFetch(tMaps,i+ivec2(1,0),0),f.x),mix(texelFetch(tMaps,i+ivec2(0,1),0),texelFetch(tMaps,i+ivec2(1,1),0),f.x),f.y);}
float gs(float x){return exp(-x*x);}
float detailH(vec2 p,float td){float a=abs(td),off=smoothstep(1.5,4.5,a),wob=(vn(p*.31)-.5)*.35;
 float n1=vn(p*.83),n2=vn(p*2.9+vec2(7,0)),n3=vn(p*.21+vec2(50,0));
 float h=(n1-.5)*mix(.05,.2,off)+(n2-.5)*mix(.035,.05,off);h-=gs((a-.86-wob)/.27)*(.045+.13*n3);h+=gs(a/.42)*.05;h+=gs((a-1.75)/.4)*.06;return h;}
float groundH(vec2 p){return baseH(p)+detailH(p,mapAt(p).x);}
`;
export const WIND = `
vec3 wind(vec3 p,float sway,float ph,float t){float g=.55+.45*sin(t*.31+p.x*.021+p.z*.017);float k=misc.y*g;
 vec3 o=vec3(sin(t*.72+p.x*.05+p.z*.07),0.,cos(t*.61+p.z*.06))*.42*sway*sway*k;
 o+=vec3(sin(t*2.3+p.x*1.7+ph*17.),sin(t*2.9+p.z*1.3+ph*31.)*.8,cos(t*2.1+p.y*1.9+ph*23.))*.035*sway*k;return o;}
`;
export const LIGHT = `
uniform sampler2DShadow tSh0,tSh1;
const vec2 PD[8]=vec2[8](vec2(-.326,-.406),vec2(-.84,-.074),vec2(-.696,.457),vec2(-.203,.621),vec2(.962,-.195),vec2(.473,-.48),vec2(.519,.767),vec2(.185,-.893));
float shadow1(vec3 p){vec3 b=(SM1*vec4(p,1.)).xyz*.5+.5;if(any(greaterThan(abs(b-.5),vec3(.495))))return .5;return texture(tSh1,vec3(b.xy,b.z-.0009));}
float shadowV(vec3 p){vec3 a=(SM0*vec4(p,1.)).xyz*.5+.5;if(all(lessThan(abs(a-.5),vec3(.49))))return texture(tSh0,vec3(a.xy,a.z-.0006));return shadow1(p);}
float shadowS(vec3 p,vec3 n,float r){vec3 q=p+n*.035;vec3 a=(SM0*vec4(q,1.)).xyz*.5+.5;float an=r*6.2832;mat2 R=mat2(cos(an),sin(an),-sin(an),cos(an));float s=0.;
 vec2 e=abs(a.xy-.5);float edge=smoothstep(.44,.49,max(e.x,e.y));
 if(edge<1.){for(int i=0;i<8;i++)s+=texture(tSh0,vec3(a.xy+R*PD[i]*.0011,a.z-.00045));s*=.125;}
 if(edge>0.){vec3 b=(SM1*vec4(p+n*.16,1.)).xyz*.5+.5;float f=0.;if(any(greaterThan(abs(b-.5),vec3(.495))))f=.42;else{for(int i=0;i<4;i++)f+=texture(tSh1,vec3(b.xy+R*PD[i]*.0011,b.z-.0012));f*=.25;}s=mix(s,f,edge);}
 return s;}
vec3 skyCol(vec3 d){float y=max(d.y,0.);vec3 c=mix(skyA.rgb*2.1+sunC.rgb*.028,skyA.rgb*vec3(.72,.92,1.25)*1.15,pow(y,.55));float s=max(dot(d,sunD.xyz),0.);
 c+=sunC.rgb*(.05*pow(s,5.)+.16*pow(s,42.)+(1.-sunD.w)*3.5*smoothstep(.9994,.9998,s)+sunD.w*30.*smoothstep(.99985,.99992,s));
 vec2 q=d.xz/(y+.16);float cl=0.,a=.5;vec2 u=q*1.3+eye.w*.004;for(int i=0;i<4;i++){cl+=a*sin(u.x*1.3+sin(u.y*1.7+float(i)))*cos(u.y*1.1+sin(u.x*1.9));u=mat2(1.6,1.2,-1.2,1.6)*u+3.1;a*=.5;}
 c=mix(c,c*1.15+(skyA.rgb*1.6+sunC.rgb*.075),smoothstep(.0,.55,cl+.12)*.75);if(sunD.w>.5){vec2 g=floor(d.xz/(abs(d.y)+.3)*190.);c+=step(.9965,h21(g))*.35*smoothstep(.05,.4,y);}
 return c;}
float phase(float c,float g){float g2=g*g;return .0795775*(1.-g2)/pow(max(1.+g2-2.*g*c,1e-3),1.5);}
float fogD(vec3 p){return fogP.x*exp(-max(p.y-fogP.z,0.)*fogP.y);}
vec4 fogA(vec3 a,vec3 d,float L){float ha=max(a.y-fogP.z,0.)*fogP.y,k=d.y*fogP.y;float od=abs(k)>1e-4?fogP.x*exp(-ha)*(1.-exp(-k*L))/k:fogP.x*exp(-ha)*L;od=max(od,0.);return vec4(fogC.rgb+sunC.rgb*.30*phase(dot(d,sunD.xyz),fogP.w),exp(-min(od,40.)));}
vec3 ambient(vec3 n,float open){float o=.24+.76*open;vec3 up=skyA.rgb*mix(vec3(.8,1.,.72),vec3(1),open)*o;return mix(gndA.rgb*(o*.8+.2),up,sat(n.y*.55+.45));}
float ggxD(float nh,float a){float d=nh*nh*(a*a-1.)+1.;return a*a/(PI*d*d+1e-6);}
float ggxV(float nv,float nl,float a){float k=a*.5;return .25/((nv*(1.-k)+k)*(nl*(1.-k)+k)+1e-4);}
vec3 fres(vec3 f0,float c){return f0+(1.-f0)*pow(1.-sat(c),5.);}
vec3 brdf(vec3 alb,vec3 f0,float rough,float metal,float coat,vec3 n,vec3 v,vec3 l){float nl=dot(n,l);if(nl<=0.)return vec3(0);vec3 h=normalize(v+l);float nh=sat(dot(n,h)),nv=abs(dot(n,v))+1e-3,vh=sat(dot(v,h));float a=max(rough*rough,.0025);
 vec3 F=fres(f0,vh);vec3 s=F*min(ggxD(nh,a)*ggxV(nv,nl,a),60.);vec3 d=alb*(1.-metal)*(1.-F)/PI;float Fc=(.04+.96*pow(1.-vh,5.))*coat;return ((d+s)*(1.-Fc)+Fc*min(ggxD(nh,.0036)*ggxV(nv,nl,.06),90.))*nl;}
vec2 envB(float r,float nv){vec4 c=r*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04);float a=min(c.x*c.x,exp2(-9.28*nv))*c.x+c.y;return vec2(-1.04,1.04)*a+c.zw;}
`;
// what a surface shader writes: G-buffer, a cheaply lit colour for the reflection cube, or nothing but depth
export const OUT = `
#if defined(SHADOW)
#define EMIT(alb,ao,n,rough,metal,coat,trans,emi)
#elif defined(ENV)
${''}out vec4 o0;
#else
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;layout(location=2) out vec4 o2;
void EMIT(vec3 alb,float ao,vec3 n,float rough,float metal,float coat,float trans,float emi){
 o0=vec4(sqrt(sat(alb)),ao);o1=vec4(octE(n),rough,metal*.98+floor(coat*4.+.5));
 vec4 a=VPn*vec4(vPos,1.),b=pVP*vec4(vPPos,1.);o2=vec4((a.xy/a.w-b.xy/b.w)*.5,trans,emi);}
#endif
`;
export const ENVLIT = `
#ifdef ENV
uniform vec4 uEnvO;
void EMIT(vec3 alb,float ao,vec3 n,float rough,float metal,float coat,float trans,float emi){float sh=shadow1(vPos+n*.2);vec3 d=vPos-uEnvO.xyz;float L=length(d);d/=L;
 vec3 c=alb*(ambient(n,uEnvO.w)*ao+sunC.rgb*sh*(max(dot(n,sunD.xyz),0.)+trans*.5*max(-dot(n,sunD.xyz),0.))/PI)+alb*emi*4.;vec4 f=fogA(uEnvO.xyz,d,L);o0=vec4(mix(f.rgb,c,f.a),1.);}
#endif
`;
