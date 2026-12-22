import { HEAD, TERRAIN, WIND, LIGHT, OUT, ENVLIT } from './glsl.js';
const VAR = `in vec3 vPos;in vec3 vPPos;`;
// ------------------------------------------------------------------ ground
const LAYERS = `
uniform sampler2DArray tGA,tGN;
struct Mat{vec3 a;float h;vec3 n;float r;float ao;};
Mat layer(float l,vec2 uv,vec2 dx,vec2 dy){float k=vn(uv*.37+l*13.)*6.;float i=floor(k),f=k-i;vec2 oa=h22(vec2(i,l))*7.,ob=h22(vec2(i+1.,l))*7.;vec2 ua=uv+oa,ub=uv.yx*vec2(1,-1)+ob;vec2 bx=dx.yx*vec2(1,-1),by=dy.yx*vec2(1,-1);
 vec4 a=textureGrad(tGA,vec3(ua,l),dx,dy),b=textureGrad(tGA,vec3(ub,l),bx,by);float w=sat((f-.5)*3.+.5+(b.a-a.a)*.8);
 vec4 c=textureGrad(tGN,vec3(ua,l),dx,dy),d=textureGrad(tGN,vec3(ub,l),bx,by);vec2 na=c.xy*2.-1.,nb=d.xy*2.-1.;nb=vec2(-nb.y,nb.x);
 Mat m;m.a=mix(a.rgb,b.rgb,w);m.h=mix(a.a,b.a,w);vec2 n=mix(na,nb,w);m.n=vec3(n,sqrt(max(.05,1.-dot(n,n))));m.r=mix(c.z,d.z,w);m.ao=mix(c.w,d.w,w);return m;}
Mat simple(float l,vec2 uv){vec4 a=texture(tGA,vec3(uv,l)),c=texture(tGN,vec3(uv,l));Mat m;m.a=a.rgb;m.h=a.a;vec2 n=c.xy*2.-1.;m.n=vec3(n,sqrt(max(.05,1.-dot(n,n))));m.r=c.z;m.ao=c.w;return m;}
`;
export const SNOW = `uniform sampler2D tTrk;float trk(vec2 p){return texture(tTrk,p/51.2).r*(1.-smoothstep(19.,24.,max(abs(p.x-eye.x),abs(p.y-eye.z))));}float snowG(vec2 p,float open,float ny){return wx.x<=0.?0.:smoothstep(1.02-wx.x*1.15,1.42-wx.x*1.15,vn(p*.23)*.34+vn(p*1.9)*.16+open*.42+.12)*smoothstep(.62,.86,ny)*sat(wx.x*4.);}
`;
export const terrainVS = HEAD + TERRAIN + SNOW + `
layout(location=0) in vec2 aG; uniform vec4 uL;uniform float uN; // cell, origin xz, morph
#ifdef ENV
uniform mat4 uVP;
#endif
out vec3 vPos;out vec3 vPPos;out vec4 vMap;out float vW;
void main(){vec2 g=aG;vec2 e=abs(g)/(uN*.5);float m=smoothstep(.78,.97,max(e.x,e.y));vec2 odd=mod(g,2.);g-=odd*m*sign(1.);vec2 p=uL.yz+g*uL.x;
 vec4 M=mapAt(p);float h=baseH(p)+detailH(p,M.x)*uL.w;if(wx.x>0.)h+=.075*snowG(p,M.w,1.)*(1.-trk(p))*step(M.z,h);vW=M.z-h;vMap=M;vPos=vec3(p.x,max(h,M.z),p.y);vPPos=vPos;
#ifdef ENV
 gl_Position=uVP*vec4(vPos,1.);
#else
 gl_Position=VP*vec4(vPos,1.);
#endif
}`;
export const terrainFS = HEAD + TERRAIN + SNOW + LIGHT + VAR + OUT + ENVLIT + LAYERS + `
in vec4 vMap;in float vW;uniform vec4 uHole;uniform sampler2D tBaseN;
void main(){vec2 p=vPos.xz;if(all(lessThan(abs(p-uHole.xy),uHole.zw)))discard;
 float dist=distance(vPos,eye.xyz);vec4 M=mapAt(p);float td=abs(M.x);vec2 sl=texture(tBaseN,(p+HALF+.5*CELL)/640.).xy;
#ifndef ENV
 if(dist<55.){float e=.05,d0=detailH(p,M.x);vec4 mx=mapAt(p+vec2(e,0)),mz=mapAt(p+vec2(0,e));sl+=vec2(detailH(p+vec2(e,0),mx.x)-d0,detailH(p+vec2(0,e),mz.x)-d0)/e*(1.-smoothstep(35.,55.,dist));}
#endif
 vec3 N=normalize(vec3(-sl.x,1.,-sl.y));
 float n1=vn(p*.23),n2=vn(p*1.3+9.),n3=vn(p*.047+31.),n4=vn(p*4.1);
 float tr=1.-smoothstep(1.35,2.5,td+(n2-.5)*1.1+(n4-.5)*.5);float rut=exp(-sq((td-.86-(vn(p*.31)-.5)*.35)/.33));float bed=1.-smoothstep(1.8,3.6,M.y+(n2-.5)*1.4);float slope=1.-N.y;
 float wMud=tr*sat(.25+rut*1.2+(n1-.5)*1.4),wGr=max(tr*sat(.75-rut+(n3-.5)*1.6),bed*1.3);float wMoss=(1.-tr)*(1.-bed)*smoothstep(.50,.68,n1*.62+n3*.38+(n4-.5)*.12+slope*.4)*1.05;float wLit=max(0.,1.-max(max(wMud,wGr),wMoss))+.22*(1.-rut)*(1.-bed)+tr*.12;
 vec2 uv=p;vec2 dx=dFdx(uv),dy=dFdy(uv);vec3 A=vec3(0),TN=vec3(0);float R=0.,AO=0.,H=0.,W=0.;
 vec4 w=vec4(wLit,wMoss,wMud,wGr);vec4 sc=vec4(.62,.8,.42,.55);
#ifdef ENV
 for(int i=0;i<4;i++){if(w[i]<.03)continue;Mat m=simple(float(i),uv*sc[i]);A+=m.a*w[i];W+=w[i];}A/=W;TN=vec3(0,0,1);R=.8;AO=1.;
#else
 for(int i=0;i<4;i++){if(w[i]<.03)continue;Mat m=layer(float(i),uv*sc[i],dx*sc[i],dy*sc[i]);float k=w[i]*exp2((m.h-.5)*5.)*w[i];A+=m.a*k;TN+=m.n*k;R+=m.r*k;AO+=m.ao*k;H+=m.h*k;W+=k;}A/=W;TN=normalize(TN);R/=W;AO/=W;H/=W;
#endif
 A*=mix(vec3(.78,.8,.74),vec3(1.18,1.12,1.),n3)*(.86+.28*n2);
 float wet=smoothstep(.16,.0,vPos.y-M.z-(H-.5)*.03)+tr*.28*misc.w+rut*tr*.25;wet=sat(wet);A*=mix(1.,.5,wet);R=mix(R,.24+.3*H,wet*.75);AO*=mix(.72,1.,smoothstep(0.,1.,td));
 vec3 n=normalize(N+vec3(TN.x,0.,TN.y)*1.05*(1.-smoothstep(20.,90.,dist)*.6));

#ifndef ENV
 float tk=trk(p);{float e=.05;vec2 tg=vec2(trk(p+vec2(e,0))-tk,trk(p+vec2(0,e))-tk)/e;float dp=mix(.02,.07,wx.x);n=normalize(n+vec3(tg.x*dp,0,tg.y*dp));A*=mix(1.,.62,tk*(1.-wx.x));R=mix(R,.42,tk*.6);}
#else
 float tk=0.;
#endif
 float sn=snowG(p,M.w,N.y);if(sn>0.){float cover=sn*(1.-.72*tk);float g2=smoothstep(.25,.75,cover+(H-.5)*-.5+(n4-.5)*.25);vec3 sc2=mix(vec3(.80,.85,.92),vec3(.62,.66,.70),tk);float gl=step(.9975,h21(floor(p*260.)))*(1.-smoothstep(3.,14.,dist));A=mix(A,sc2,g2);R=mix(R,.62-gl*.45,g2);AO=mix(AO,1.,g2*.8);n=normalize(mix(n,normalize(N+vec3((vn(p*7.)-.5)*.10,0.,(vn(p*7.+9.)-.5)*.10)+vec3(TN.x,0.,TN.y)*.16),g2*(1.-tk*.55)));}
 float dep=M.z-(vPos.y-max(vW,0.))-(H-.5)*.045;float mt=0.,tl=0.;
 if(vW>-.03&&dep>0.){float flow=1.-smoothstep(3.,4.5,M.y);float ed=smoothstep(0.,.018,dep);vec3 mudc=mix(vec3(.034,.026,.016),vec3(.02,.026,.018),flow);A=mix(A*mix(vec3(1),exp(-dep*vec3(7.,8.,12.)),ed),mudc,ed*(1.-exp(-dep*mix(16.,3.2,flow))));
  vec2 q=p*mix(2.,3.4,flow)+vec2(eye.w*.9*flow,eye.w*.25*flow);float e=.05;float a0=vn(q)+.5*vn(q*2.3+eye.w*.6);vec2 g=vec2(vn(q+vec2(e,0))+.5*vn(q*2.3+vec2(e*2.3,0)+eye.w*.6)-a0,vn(q+vec2(0,e))+.5*vn(q*2.3+vec2(0,e*2.3)+eye.w*.6)-a0)/e;
  vec2 cd=p-carP.xz;float cr=length(cd),rip=smoothstep(7.,1.5,cr)*exp(-cr*.5)*min(abs(carD.w)*.12,.32);g=g*mix(.006,.085,flow)+normalize(cd+1e-3)*sin(cr*7.5+(vn(p*1.7)-.5)*5.-eye.w*11.)*rip*.35;
  n=normalize(mix(n,vec3(-g.x,1.,-g.y),ed));R=mix(R,.03,ed);AO=mix(AO,1.,ed);tl=-ed;}
 EMIT(A,AO,n,R,mt,0.,tl,0.);}`;
// ------------------------------------------------------------------ everything that grows (instanced)
const MESHIN = `layout(location=0) in vec3 aP;layout(location=1) in vec4 aN;layout(location=2) in vec2 aUV;layout(location=3) in vec4 aM;
out vec3 vPos;out vec3 vPPos;out vec3 vN;out vec2 vUV;out vec4 vM;out vec2 vI;flat out int vK;
#if defined(SHADOW)||defined(ENV)
uniform mat4 uVP;
#endif
`;
const PROJ = `
#if defined(SHADOW)||defined(ENV)
 gl_Position=uVP*vec4(vPos,1.);
#else
 gl_Position=VP*vec4(vPos,1.);
#endif
`;
export const plantVS = HEAD + MESHIN + WIND + `
layout(location=4) in vec4 iA;layout(location=5) in vec4 iB;layout(location=6) in vec4 iC;out vec2 vH; // pos+scale | rot, tint, pitch, fade | fall direction, angle, break height (<0: the stump)
void main(){float c=cos(iB.x),s=sin(iB.x),cp=cos(iB.z),sp=sin(iB.z);vec3 p=aP;p=vec3(p.x*cp-p.y*sp,p.x*sp+p.y*cp,p.z);p=vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c)*iA.w;
 vec3 n=aN.xyz;n=vec3(n.x*cp-n.y*sp,n.x*sp+n.y*cp,n.z);vN=vec3(n.x*c+n.z*s,n.y,-n.x*s+n.z*c);vH=vec2(iC.w,p.y);float still=1.;if(iC.w>0.){float ca=cos(iC.z),sa=sin(iC.z);vec3 ax=vec3(iC.y,0.,-iC.x),q=p-vec3(0.,iC.w,0.);q=q*ca+cross(ax,q)*sa+ax*dot(ax,q)*(1.-ca);p=q+vec3(0.,iC.w,0.);vN=vN*ca+cross(ax,vN)*sa+ax*dot(ax,vN)*(1.-ca);still=.25;}vec3 w=p+iA.xyz;float sw=max(aN.w,0.)*still;vPos=w+wind(iA.xyz+p*.35,sw,aM.y,eye.w);vPPos=w+wind(iA.xyz+p*.35,sw,aM.y,peye.w);
 if(iB.w>2.){vec3 d=vPos-carP.xyz;vec2 q=d.xz;float r=length(q);float k=smoothstep(2.6,1.1,r)*smoothstep(0.,.9,aP.y);vec2 o=normalize(q+1e-4)*k*.9;vPos.xz+=o;vPos.y-=k*.6;vPPos.xz+=o;vPPos.y-=k*.6;}
 vUV=aUV;vM=aM;vI=vec2(iB.y,iB.w>2.?1.:iB.w);vK=int(aM.w*255.+.5);
#ifdef SHADOW
 if(vK==1&&fract(aM.y*7.31+iB.y*3.7)<uThin)vPos=vec3(0,-999,0);
#endif
`.replace('#ifdef SHADOW', '#ifdef SHADOW') + PROJ + `}`;
export const plantVS2 = plantVS.replace('void main(){', `
#ifdef SHADOW
uniform float uThin;
#endif
void main(){`);
// scattered cover: placed by the vertex shader itself on a grid that follows the camera
export const scatterVS = HEAD + TERRAIN + MESHIN + WIND + `out vec2 vH;
uniform vec4 uS; // cell, n, kind(0 grass 1 fern 2 litter), radius
void main(){int n=int(uS.y);vec2 c=floor(eye.xz/uS.x)+vec2(gl_InstanceID%n,gl_InstanceID/n)-floor(uS.y*.5);vec2 h=h22(c+uS.z*71.),h2=h22(c*1.7+uS.z*37.+5.);vec2 P=(c+h)*uS.x;float d=distance(P,eye.xz);vH=vec2(0);vec4 M=mapAt(P);float td=abs(M.x);float keep=1.,sc=1.;float ed=1.-smoothstep(uS.w*.72,uS.w,d);
 float a=vn(P*.23),b=vn(P*.047+31.),cl=vn(P*.55+3.);
 if(uS.z<.5){float edge=smoothstep(1.5,2.3,td)*(1.-smoothstep(3.2,7.5,td));float mid=exp(-sq(td/.4))*.55;keep=max(max(edge*1.1,mid)*smoothstep(.28,.6,cl),(1.-smoothstep(2.,5.,td)>.9?0.:1.)*smoothstep(.56,.72,cl*.6+M.w*.45));sc=(.65+h2.x*.9)*(.7+edge*.5);if(mid>edge)sc*=.6;}
 else if(uS.z<1.5){keep=smoothstep(2.5,3.6,td)*smoothstep(.46,.62,a*.55+cl*.45)*.95+smoothstep(6.,3.,M.y)*.5;sc=.65+h2.x*.95;}
 else {keep=.35+.65*smoothstep(1.2,2.2,td);keep*=1.-smoothstep(.5,.68,a*.62+b*.38)*.7;sc=.7+h2.x*.6;}
 if(h2.y>keep*1.02||ed<=0.||M.y<1.7&&uS.z>.5){gl_Position=vec4(2,2,2,1);vPos=vPPos=vN=vec3(0);vUV=vec2(0);vM=vec4(0);vI=vec2(0);vK=0;return;}
 float y=groundH(P);if(M.z>y+.01){gl_Position=vec4(2,2,2,1);vPos=vPPos=vN=vec3(0);vUV=vec2(0);vM=vec4(0);vI=vec2(0);vK=0;return;}
 if(uS.z>1.5)keep*=1.;sc*=(.35+.65*ed)*(uS.z>1.5?1.-smoothstep(.25,.6,wx.x):1.-wx.x*.25);float r=h21(c+uS.z*11.)*6.2832,cr=cos(r),sr=sin(r);vec3 p=vec3(aP.x*cr+aP.z*sr,aP.y,-aP.x*sr+aP.z*cr)*sc;vN=vec3(aN.x*cr+aN.z*sr,aN.y,-aN.x*sr+aN.z*cr);
 float e=.25;vec2 g=vec2(baseH(P+vec2(e,0))-baseH(P-vec2(e,0)),baseH(P+vec2(0,e))-baseH(P-vec2(0,e)))/(2.*e);p.y+=dot(g,p.xz);
 vec3 w=vec3(P.x,y-.012,P.y)+p;float sw=max(aN.w,0.);vec3 cd=w-carP.xyz;vec2 fw=normalize(carD.xz+1e-5),lc=vec2(dot(cd.xz,vec2(fw.y,-fw.x)),dot(cd.xz,fw)-.25);float hit=smoothstep(1.35,.75,abs(lc.x))*smoothstep(2.7,1.9,abs(lc.y));if(uS.z<1.5)w.y=mix(w.y,min(w.y,y+.05+p.y*.22),hit);
 vPos=w+wind(vec3(P.x,y,P.y),sw,aM.y,eye.w)*(uS.z<1.5?2.4:0.);vPPos=w+wind(vec3(P.x,y,P.y),sw,aM.y,peye.w)*(uS.z<1.5?2.4:0.);vUV=aUV;vM=aM;vI=vec2(h2.x*.6+h.x*.4,1.);vK=int(aM.w*255.+.5);` + PROJ + `}`;
export const plantFS = (LEAF) => HEAD + (LEAF ? '#define LEAFY\n' : '') + `
#ifdef SHADOW
in vec2 vUV;in vec4 vM;in vec2 vH;flat in int vK;uniform sampler2DArray tFA;out vec4 oo;
void main(){if(vH.x!=0.){float jz=vH.x>0.?1.:-1.;float edge=abs(vH.x)+.16*(h21(floor(vec2(atan(vUV.x*6.)*9.,3.)))-.5)+.05*sin(vUV.x*70.);if((vH.y-edge)*jz<0.)discard;}
#ifdef LEAFY
 if(vK==1&&texture(tFA,vec3(vUV,floor(vM.z*255.+.5))).a<.42)discard;
#endif
 oo=vec4(1);}
#else
` + TERRAIN + LIGHT + VAR + OUT + ENVLIT + LAYERS + `
in vec3 vN;in vec2 vUV;in vec4 vM;in vec2 vI;in vec2 vH;flat in int vK;uniform sampler2DArray tFA,tFN;
vec3 perturb(vec3 n,vec2 t,vec2 uv){vec3 dp=dFdx(vPos),dq=dFdy(vPos);vec2 du=dFdx(uv),dv=dFdy(uv);vec3 a=cross(dq,n),b=cross(n,dp);vec3 T=a*du.x+b*dv.x,B=a*du.y+b*dv.y;float k=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-20));return normalize(n+(T*t.x+B*t.y)*k);}
vec3 leafTint(float k,float ph){vec3 g=mix(vec3(.72,.92,.5),vec3(1.12,1.08,.62),ph);vec3 au=mix(vec3(2.1,1.25,.35),vec3(2.5,.8,.24),fract(ph*5.3));return mix(g,au,smoothstep(.80,.97,k*.62+ph*.42));}
void main(){vec3 n=normalize(vN);float dist=distance(vPos,eye.xyz);if(vH.x!=0.){float jz=vH.x>0.?1.:-1.;float edge=abs(vH.x)+.16*(h21(floor(vec2(atan(vUV.x*6.)*9.,3.)))-.5)+.05*sin(vUV.x*70.);if((vH.y-edge)*jz<0.)discard;}
#ifndef ENV
 if(dist<1.5&&ignT(gl_FragCoord.xy+3.)>smoothstep(.55,1.5,dist))discard;
 if(vI.y<1.){float d=ignT(gl_FragCoord.xy);if(vI.y>=0.?d>vI.y:d<=-vI.y)discard;}
#endif
#ifdef LEAFY
 if(vK==1){float l=floor(vM.z*255.+.5);vec2 tx=vUV*1024.;float lod=max(0.,.5*log2(min(dot(dFdx(tx),dFdx(tx)),dot(dFdy(tx),dFdy(tx)))));vec4 t=texture(tFA,vec3(vUV,l));if(t.a*(1.+lod*(l>2.5?.07:.17))<.45)discard;vec4 q=texture(tFN,vec3(vUV,l));vec3 v=normalize(eye.xyz-vPos);
  vec3 a=t.rgb;if(l<1.5)a*=leafTint(vI.x,vM.y);else if(l<2.5)a*=mix(vec3(.75,.9,.8),vec3(1.05,1.1,.8),vM.y);else a*=mix(vec3(.85,1.,.7),vec3(1.35,1.15,.6),smoothstep(.5,1.,vI.x));
  if(dot(n,v)<0.&&l>2.5)n=-n;n=perturb(n,(q.xy*2.-1.)*.8,vUV);float sv=wx.x*smoothstep(-.05,.55,n.y)*smoothstep(.25,.6,vn(vPos.xz*3.+vPos.y*2.)+.25*q.w+wx.x*.25);a=mix(a,vec3(.78,.83,.9),sat(sv*(l>2.5?.75:.9)));EMIT(a,vM.x*mix(.7,1.,q.w),n,.55,0.,0.,(l==2.?.25:.75)*(1.-sv*.6),0.);return;}
 if(vK==7){vec2 u=vec2(vUV.x*2.-1.,vUV.y);float w=.92*pow(sin(3.1416*pow(u.y*.97+.015,.8)),.8);if(abs(u.x)>w)discard;float ph=vI.x;vec3 a=mix(mix(vec3(.16,.075,.03),vec3(.34,.17,.06),fract(ph*3.7)),vec3(.46,.28,.07),smoothstep(.82,.95,fract(ph*7.9)));float vein=smoothstep(.05,.0,abs(u.x))+.5*smoothstep(.25,.0,abs(fract((u.y-abs(u.x)*.35)*8.)-.5));a*=.8+.3*vein;if(!gl_FrontFacing)n=-n;EMIT(a,.9,n,.62,0.,0.,.25,0.);return;}
 discard;
#else
 if(vK==6){if(!gl_FrontFacing&&n.y<0.)n=-n;float dry=smoothstep(.45,.95,fract(vM.y+vI.x));vec3 a=mix(mix(vec3(.026,.044,.012),vec3(.075,.105,.028),vUV.y),mix(vec3(.12,.1,.04),vec3(.3,.24,.1),vUV.y),dry*.75);a=mix(a,vec3(.75,.8,.86),wx.x*.55*smoothstep(.3,1.,vUV.y));EMIT(a,vM.x,n,.6,0.,0.,.5,0.);return;}
 if(vK==4){EMIT(vec3(.028,.026,.025)+vec3(.06,.025,.01)*vn(vPos.xy*30.),vM.x,n,.55,.6,0.,0.,0.);return;}
 if(vK==8){EMIT(vec3(.95,.17,.02),1.,n,.5,0.,0.,0.,.10+.35*vI.x);return;}
 if(vK==5){EMIT(mix(vec3(.05,.045,.035),vec3(1.,.62,.25),vI.x),1.,n,.35,0.,0.,0.,vI.x*2.2);return;}
 float ao=vM.x;vec3 a;float r;float hh;vec3 up=n;if(vH.x!=0.&&vK==0&&!gl_FrontFacing){float f=vn(vec2(vUV.x*60.,vUV.y*6.));EMIT(mix(vec3(.42,.27,.13),vec3(.62,.45,.25),f),.8,-n,.8,0.,0.,0.,0.);return;}
 if(vK==2){vec3 w=pow(abs(n),vec3(4));w/=w.x+w.y+w.z;vec2 u=w.y>.5?vPos.xz:w.x>.5?vPos.zy:vPos.xy;Mat m=simple(5.,u*.7);a=m.a;r=m.r;ao*=m.ao;hh=m.h;n=perturb(n,m.n.xy,u);}
 else if(vK==3){float d=length(vUV-.5);a=mix(vec3(.2,.12,.06),vec3(.09,.05,.025),.5+.5*sin(d*90.+vn(vUV*9.)*4.))*.8;r=.8;hh=.5;}
 else{Mat m=simple(4.,vUV);a=m.a*mix(vec3(.75,.78,.8),vec3(1.2,1.08,.95),vI.x);r=m.r;ao*=m.ao;hh=m.h;n=perturb(n,m.n.xy*1.15,vUV);}
 // moss: on whatever faces up or north, thick at the foot, climbing in the furrows; algae film above it
 float hg=vPos.y-gH(vPos.xz);float mn=vn(vPos.xz*1.9+vPos.y*1.3)*.6+vn(vPos.xy*5.1+vPos.z*4.)*.4;float ms=up.y*(vK==0?.75:.95)+(-up.z)*.28+.62*exp(-max(hg,0.)*(vK==0?.62:.35))+(mn-.5)*1.15+(.5-hh)*.45-.28+(vI.x-.5)*.35-smoothstep(2.5,8.,hg)*.42;ms=smoothstep(.12,.42,ms);
 vec2 mu=abs(up.y)>.6?vPos.xz:vec2(vPos.x+vPos.z,vPos.y);Mat q=simple(1.,mu*1.7);vec3 mc=q.a*mix(vec3(.8,.95,.6),vec3(1.25,1.15,.7),mn);a=mix(a,a*vec3(.72,.86,.55),sat(ms*1.6+exp(-hg*.18)*.5));a=mix(a,mc,ms);r=mix(r,.92,ms);n=normalize(mix(n,perturb(up,q.n.xy*1.2,mu),ms*.85));ao*=mix(1.,q.ao,ms)*(.62+.38*smoothstep(-.05,.5,hg));
 {float sv=wx.x*smoothstep(.30,.62,up.y+(mn-.5)*.55+(.5-hh)*.15);sv=max(sv,wx.x*.8*smoothstep(.55,.85,-up.x*.6+up.z*.5+(mn-.5)*.9)*step(float(vK),.5));a=mix(a,vec3(.80,.85,.92),sv);r=mix(r,.65,sv);ao=mix(ao,1.,sv*.5);ms*=1.-sv;n=normalize(mix(n,up,sv*.6));}
 EMIT(a,ao,n,r,0.,0.,ms*.12,0.);
#endif
}
#endif
`.replace('hg=vPos.y-gH(vPos.xz)', 'hg=vPos.y-texture(tBaseN,(vPos.xz+HALF+.5*CELL)/640.).z').replace('uniform sampler2DArray tFA,tFN;', 'uniform sampler2DArray tFA,tFN;uniform sampler2D tBaseN;');
// ------------------------------------------------------------------ the ATLAS
export const carVS = HEAD + `
layout(location=0) in vec3 aP;layout(location=1) in float aMat;layout(location=2) in vec4 aN;layout(location=3) in vec2 aUV;uniform mat4 uM,uPM;uniform float uSc;
#ifdef SHADOW
uniform mat4 uVP;
#endif
out vec3 vPos;out vec3 vPPos;out vec3 vN;out vec3 vL;out vec2 vUV;out float vAO;flat out int vK;
void main(){vL=aP*uSc;vPos=(uM*vec4(vL,1.)).xyz;vPPos=(uPM*vec4(vL,1.)).xyz;vN=mat3(uM)*aN.xyz;vUV=aUV;vAO=aN.w*.5+.5;vK=int(aMat+.5);
#ifdef SHADOW
 gl_Position=uVP*vec4(vPos,1.);
#else
 gl_Position=VP*vec4(vPos,1.);
#endif
}`;
// material table rows: 0 colour+metal | 1 rough, coat, kind, print index | 2 print rect
export const carFS = HEAD + `
#ifdef SHADOW
out vec4 oo;void main(){oo=vec4(1);}
#else
` + TERRAIN + VAR + OUT + `
in vec3 vN;in vec3 vL;in vec2 vUV;in float vAO;flat in int vK;uniform highp sampler2D tMat;uniform sampler2D tPrint,tLive;uniform vec4 uCar; // lamps, brake, backlight, bone(1 spin, 2 body)
float n3(vec3 p){return vn(p.xy+p.z*1.7)*.5+vn(p.yz*1.1+p.x*1.3+17.)*.5;}
void main(){vec4 a=texelFetch(tMat,ivec2(vK,0),0),b=texelFetch(tMat,ivec2(vK,1),0);vec3 alb=a.rgb;float me=a.a,r=b.x,co=b.y,em=0.;int k=int(b.z+.5);vec3 n=normalize(vN);vec3 V=normalize(eye.xyz-vPos);if(!gl_FrontFacing)n=-n;if(dot(n,V)<-.25)n=-n;
 float dirty=misc.x,ao=vAO;bool cab=uCar.w>1.5&&abs(vL.x)<.84&&vL.y>.55&&vL.y<1.86&&vL.z<.95&&vL.z>-1.72;if(cab)ao=.16+.84*ao;
 if(k==1){vec3 q=vL*900.;float f=h21(floor(q.xy+q.z*3.));alb=alb*vec3(3.1,3.3,3.7)*(.75+.7*f*f);r=.34;alb=mix(alb,alb*1.5,pow(1.-abs(dot(n,V)),3.)*.4);n=normalize(n+(vec3(n3(vL*38.),n3(vL*38.+9.),n3(vL*38.+21.))-.5)*.006);}
 if(k==2){float rr=length(vL.yz),an=atan(vL.z,vL.y);float side=smoothstep(.1,.125,abs(vL.x));alb=vec3(.016)+vec3(.012)*vn(vec2(an*40.,rr*120.));r=.82;if(side>.5&&rr<.39){float rib=smoothstep(.4,.6,.5+.5*sin(rr*260.));n=normalize(n+normalize(vec3(0,vL.yz))*(rib-.5)*.12);}}
 if(k==3){vec4 R=texelFetch(tMat,ivec2(vK,2),0);vec2 u=clamp(vUV,.002,.998);alb=texture(tPrint,R.xy+vec2(u.x,1.-u.y)*R.zw).rgb;r=.4;co=.25;me=0.;}
 if(k==4){vec4 R=texelFetch(tMat,ivec2(vK,2),0);alb=texture(tPrint,R.xy+vec2(vUV.x,1.-vUV.y)*R.zw,-1.2).rgb;em=.10+uCar.z*.95;r=.8;}
 if(k==11){vec4 R=texelFetch(tMat,ivec2(vK,2),0);alb=texture(tLive,R.xy+vec2(vUV.x,1.-vUV.y)*R.zw).rgb;em=uCar.z>0.?.55+uCar.z:0.;r=.5;}
 if(k==5){alb=vec3(1.,.17,.02);em=.55+uCar.z*1.5;}
 if(k==6){alb=vec3(1.,.86,.62);em=uCar.x*26.*(vL.x>0.?wx.z:wx.w);r=.2;} // filament
 if(k==7){alb=vec3(.92,.9,.86);me=1.;r=.1;em=uCar.x*2.4*(vL.x>0.?wx.z:wx.w)*smoothstep(.13,.0,length(vL.xy-vec2(sign(vL.x)*.5,.935)));}
 if(k==8){alb=vec3(.5,.012,.006);em=uCar.x*1.2+uCar.y*5.;r=.15;co=1.;}
 if(k==9){alb=vec3(.75,.28,.02);r=.15;co=1.;em=uCar.x*.25;}
 if(k==10){alb=vec3(.235,.118,.052)*(.82+.36*n3(vL*7.));float g=n3(vL*420.);n=normalize(n+(g-.5)*.16*vec3(n3(vL*300.),n3(vL*310.+5.),n3(vL*290.+9.)));r=.56;co=0.;}
 if(uCar.w>1.5&&k!=3&&k!=4&&k!=11&&vUV.x>.004){float dg=vUV.x*vUV.x;float sc=n3(vL*vec3(16.,80.,4.))*.6+n3(vL*vec3(90.,260.,40.)+7.)*.4;float bare=smoothstep(.62-dg*.42,.70-dg*.40,sc);float prim=smoothstep(.50-dg*.42,.56-dg*.40,sc);if(k==1){alb=mix(alb,vec3(.16,.155,.15),prim*.85);alb=mix(alb,vec3(.42,.41,.40),bare);me=mix(me,.85,bare);r=mix(r,.42,max(prim,bare));co*=1.-max(prim,bare);}else{alb=mix(alb,alb*1.8+.03,bare*.6);r=mix(r,.8,bare);}ao*=1.-.25*dg;}
#ifndef INTERIOR
 // road film: thrown up behind the wheels, thick on the sills, dusty on top, broken up by noise and runs
 {bool in0=cab&&abs(vL.x)<.80;if(!in0&&k!=6&&k!=7&&k!=4&&k!=5){vec3 q=vPos;float y=uCar.w<1.5&&uCar.w>.5?.45:vL.y;float zf=abs(vL.z-1.445),zr=abs(vL.z+.955);float arch=exp(-sq(min(zf,zr)/.62));float nn=n3(vL*vec3(5.,3.,5.))*.6+n3(vL*vec3(17.,9.,17.)+3.)*.4;
  float film=smoothstep(1.12,.40,y+(nn-.5)*.5-arch*.2)*(.16+dirty)+.08*sat(n.y)*dirty;float splat=smoothstep(.66-.17*dirty*smoothstep(1.3,.5,y),.74,n3(vL*26.+5.)*.62+n3(vL*61.)*.38)*smoothstep(1.25,.45,y)*(.05+dirty);
  if(uCar.w>.5&&uCar.w<1.5)film=(.35+.5*dirty)*nn*1.3*(k==2?1.2:.7);
  float m=sat(film*(.35+nn)+splat);if(k==3)m*=.35;if(k==8||k==9)m*=.5;vec3 mc=mix(vec3(.105,.075,.047),vec3(.062,.042,.026),nn);alb=mix(alb,mc,m*.92);r=mix(r,.86,sat(m*1.5));me*=1.-m;co*=1.-sat(m*1.7);
  float sv=wy.x*smoothstep(.45,.8,n.y+(nn-.5)*.5)*step(1.5,uCar.w)*step(uCar.w,2.5);if(k!=2){alb=mix(alb,vec3(.8,.85,.92),sv);r=mix(r,.7,sv);me*=1.-sv;co*=1.-sv;}}}
#endif
 EMIT(alb,ao,n,r,me,co,0.,em);}
#endif
`;
// glass and lamp lenses: tint, dust and a real reflection of the forest cube
export const glassFS = HEAD + TERRAIN + LIGHT + `
in vec3 vPos;in vec3 vPPos;in vec3 vN;in vec3 vL;in vec2 vUV;in float vAO;flat in int vK;uniform highp sampler2D tMat;uniform samplerCube tEnv;uniform vec4 uCar;out vec4 o;
void main(){vec4 a=texelFetch(tMat,ivec2(vK,0),0),b=texelFetch(tMat,ivec2(vK,1),0);vec3 n=normalize(vN),v=normalize(eye.xyz-vPos);bool ins=dot(n,v)<0.;if(ins)n=-n;int k=int(b.z+.5);float al=a.a;
 float c=dot(n,v);float F=.04+.96*pow(1.-c,5.);vec3 R=reflect(-v,n);vec3 e=textureLod(tEnv,R,1.4).rgb;float sh=shadowV(vPos);vec3 h=normalize(v+sunD.xyz);
 int st=int(b.w+.5);float ck=0.;if(k>=20&&k<=22&&st>0){vec4 I=texelFetch(tMat,ivec2(vK,2),0);vec3 u=vL-I.xyz;vec2 q=k==21||abs(I.z)>1.6?u.xy:u.zy;float rr=length(q),an=atan(q.y,q.x);if(st>1){float u1=(abs(I.z)>1.6||k==21?vL.x:vL.z);float jag=.006+.085*pow(vn(vec2(u1*7.+3.,1.)),4.)+.05*pow(vn(vec2(u1*23.,5.)),3.)*abs(fract(u1*19.)-.5)*2.;if(vL.y>1.262+jag)discard;ck=.35;}
  else{float a2=an*3.2+(vn(vec2(rr*5.,an*1.5))-.5)*.55;float cell=floor(a2);float ln=(.5-abs(fract(a2)-.5));ln=abs(fract(a2+.5)-.5)/3.2*rr;float long1=step(rr,.18+.95*h11(cell+floor(a2+.5)*3.1));ck=smoothstep(.0022,.0006,ln)*long1;float rk=rr*9.+h11(cell)*1.3+(fract(a2)-.5)*.5;float ring=abs(fract(rk)-.5)/9.;ck=max(ck,smoothstep(.0018,.0005,ring)*step(h11(cell+floor(rk)*7.7),.62)*smoothstep(.42,.12,rr));ck=max(ck,smoothstep(.034,.012,rr)*(.4+.6*vn(q*160.)));ck*=.85;}}
 float d=vn(vL.xy*vec2(9.,14.)+vL.z*8.)*.6+vn(vL.xy*41.+vL.z*37.)*.4;float wipe=1.;if(k==21){vec2 q=vec2(abs(vL.x+.02)-.36,vL.y-1.2);wipe=smoothstep(.50,.53,length(q))+.12;}
 float dust=(.03+.10*misc.x*wipe)*smoothstep(.3,.8,d);vec3 dc=vec3(.32,.27,.2)*(ambient(n,.6)+sunC.rgb*sh*(.06+.22*pow(max(dot(-v,sunD.xyz),0.),6.)));
 vec3 col=e*F*(ins?.45:1.)+sunC.rgb*sh*F*min(ggxD(sat(dot(n,h)),.004),40.)*.15+dc*dust;float A=sat(al+dust*.7);
 if(k==22){col+=vec3(1.,.8,.52)*uCar.x*1.6*(.7+.3*sin(vL.x*260.));A=.1+uCar.x*.12;}
 if(k==23){col*=.12;A=.02;}col+=ck*(ambient(n,.7)*.8+sunC.rgb*sh*.06);A=max(A,ck*.75);
 o=vec4(col,A);}`;
// ------------------------------------------------------------------ screen passes
export const fsVS = `#version 300 es
out vec2 uv;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0.,1.);}`;
const REC = `uniform highp sampler2D tD;vec3 wpos(vec2 u,float d){vec4 p=iVP*vec4(vec3(u,d)*2.-1.,1.);return p.xyz/p.w;}`;
export const aoFS = HEAD + REC + `in vec2 uv;out vec4 o;uniform highp sampler2D tG1;uniform float uFoc;
void main(){float d=textureLod(tD,uv,0.).r;if(d>=1.){o=vec4(1);return;}vec3 p=wpos(uv,d),n=octD(textureLod(tG1,uv,0.).xy);float z=distance(p,eye.xyz);p+=n*.004*z*.3;float R=.75;float pr=min(R*uFoc/z,.22);float a=ignT(gl_FragCoord.xy)*6.2832,s=0.;float j=ignT(gl_FragCoord.yx+17.);
 for(int i=0;i<10;i++){float f=(float(i)+j)/10.;a+=2.39996;vec2 u=uv+vec2(cos(a)*res.y*res.z,sin(a))*pr*f*f;float e=textureLod(tD,u,0.).r;vec3 q=wpos(u,e)-p;float l2=dot(q,q);s+=max(dot(q,n)-.004*z,0.)/(l2+.012)*smoothstep(R*R*1.6,R*R*.3,l2);}
 o=vec4(pow(max(0.,1.-s*.135),1.4),z,0,1);}`;
export const volFS = HEAD + TERRAIN + LIGHT + REC + `in vec2 uv;out vec4 o;uniform sampler2DShadow tHL;
vec3 lamps(vec3 p){vec3 s=vec3(0);for(int i=0;i<2;i++){vec4 L=i==0?hlA:hlB;vec3 d=p-L.xyz;float r=length(d);d/=r;float c=dot(d,hlD.xyz);s+=smoothstep(.80,.975,c)*hlA.w*(i==0?wx.z:wx.w)/(r*r+.6);}
 if(s.x>0.){vec4 q=HLM*vec4(p,1.);if(q.w>0.){vec3 t=q.xyz/q.w*.5+.5;if(all(lessThan(abs(t-.5),vec3(.5))))s*=texture(tHL,vec3(t.xy,t.z-.0005));}}return s*vec3(1.,.86,.66);}
void main(){float d=textureLod(tD,uv,0.).r;vec3 w=wpos(uv,min(d,.99999))-eye.xyz;float L=length(w);vec3 r=w/L;L=min(L,95.);float j=ignT(gl_FragCoord.xy);vec3 s=vec3(0);float T=1.;const float N=22.;float ph=phase(dot(r,sunD.xyz),fogP.w),ph2=phase(dot(r,hlD.xyz),.5)+.05;float pt=0.;
 for(float i=0.;i<N;i++){float f=(i+j)/N;float t=L*f*f;float dt=L*(sq((i+1.)/N)-sq(i/N));vec3 p=eye.xyz+r*t;float m=vn(p.xz*.11+vec2(eye.w*.12,p.y*.35))*.7+vn(p.xz*.31+p.y*.4-eye.w*.09)*.5;float k=fogD(p)*(.35+1.1*m);float a=exp(-k*dt);
  vec3 q=fogC.rgb+sunC.rgb*ph*shadowV(p)*2.6;if(hlA.w>0.)q+=lamps(p)*ph2*1.6;for(int l=0;l<4;l++){vec3 e=lampL[l].xyz-p;q+=vec3(1.,.55,.2)*lampL[l].w*.05/(dot(e,e)+.15);}
  s+=T*(1.-a)*q;T*=a;}
 o=vec4(s,T);}`;
export const lightFS = HEAD + TERRAIN + LIGHT + REC + `in vec2 uv;out vec4 o;uniform highp sampler2D tG0,tG1,tG2,tAO,tVol,tHist;uniform samplerCube tEnv;uniform sampler2DShadow tHL;uniform float uCube;
vec3 spot(vec3 p,vec3 n,vec3 v,vec3 A,vec3 f0,float r,float m,float co,vec4 L,float tr){vec3 d=L.xyz-p;float r2=dot(d,d);vec3 l=d*inversesqrt(r2);vec3 k=-l;float c=dot(k,hlD.xyz);if(c<.55)return vec3(0);vec3 rt=normalize(cross(hlD.xyz,vec3(0,1,0)));float el=dot(k,cross(rt,hlD.xyz)),az=dot(k,rt);float beam=exp(-sq(az/.30))*smoothstep(.10,-.03,el+max(-az,0.)*-.12)*(.5+.5*exp(-sq((el+.02)/.10)))+.16*exp(-sq(az/.62))*smoothstep(.35,-.1,el)+.05*smoothstep(.6,.9,c);
 vec4 q=HLM*vec4(p+n*.03,1.);float s=1.;if(q.w>0.){vec3 t=q.xyz/q.w*.5+.5;if(all(lessThan(abs(t-.5),vec3(.5)))){s=0.;for(int i=0;i<4;i++)s+=texture(tHL,vec3(t.xy+PD[i]*.0016,t.z-.0004));s*=.25;}}
 return (brdf(A,f0,r,m,co,n,v,l)+A*tr*.12*max(dot(-n,l),0.))*beam*s*5./(r2+16.);}
vec4 ssr(vec3 p,vec3 r,float j){float t=.15;vec3 a=p;for(int i=0;i<26;i++){float st=.10+t*.19;t+=st*(i==0?j:1.);vec3 q=p+r*t;vec4 c=VPn*vec4(q,1.);if(c.w<=0.)break;vec3 s=c.xyz/c.w*.5+.5;if(any(greaterThan(abs(s.xy-.5),vec2(.5))))break;float d=textureLod(tD,s.xy,0.).r;if(s.z>d&&d<1.){vec3 w=wpos(s.xy,d);float gap=distance(q,eye.xyz)-distance(w,eye.xyz);if(gap<st*1.7+.12){vec4 h=pVP*vec4(w,1.);vec2 u=h.xy/h.w*.5+.5;vec2 e=smoothstep(vec2(.5),vec2(.40),abs(u-.5));return vec4(min(textureLod(tHist,u,0.).rgb,vec3(24)),e.x*e.y);}}}return vec4(0);}
void main(){float d=textureLod(tD,uv,0.).r;vec3 p=wpos(uv,d);vec3 V=eye.xyz-p;float z=length(V);V/=z;vec3 col;
 if(d>=1.){col=skyCol(-V);z=400.;}
 else{vec4 g0=textureLod(tG0,uv,0.),g1=textureLod(tG1,uv,0.),g2=textureLod(tG2,uv,0.);vec3 A=g0.rgb*g0.rgb;float ao=g0.a;vec3 N=octD(g1.xy);float r=g1.z,co=floor(g1.w)*.25,me=min(fract(g1.w)/.98,1.);float tr=max(g2.z,0.),wat=max(-g2.z,0.);
  vec2 hp=1./vec2(textureSize(tAO,0));float so=0.,sw=0.;for(int i=0;i<4;i++){vec2 u=uv+(vec2(i&1,i>>1)-.5)*1.5*hp;vec2 q=textureLod(tAO,u,0.).xy;float w=exp(-abs(q.y-z)*8./z)+1e-3;so+=q.x*w;sw+=w;}so/=sw;if(wat>0.)so=mix(so,1.,wat);
  float open=mapAt(p.xz).w;vec3 f0=mix(vec3(mix(.04,.02,wat)),A,me);float nv=abs(dot(N,V))+1e-3;float occ=ao*so;
  float sh=shadowS(p,N,ignT(gl_FragCoord.xy));vec3 S=sunC.rgb*sh;
  col=brdf(A,f0,r,me,co,N,V,sunD.xyz)*S;if(tr>0.){float bl=max(dot(-N,sunD.xyz),0.);vec3 At=A*vec3(1.35,1.25,.5);col+=At*tr*S*(bl*.62+.22*pow(max(dot(-V,sunD.xyz),0.),4.))/PI*1.6;}
  vec3 am=ambient(N,open);vec3 mb=mix(vec3(occ),pow(vec3(occ),max(vec3(.25),1.-A*1.6)),.8);col+=A*(1.-me)*am*mb+A*tr*ambient(-N,open)*.4*occ;
  // the sun's own light, bounced once off the forest floor
  col+=A*(1.-me)*sunC.rgb*vec3(.9,.85,.5)*.0065*(1.-N.y*.5)*occ*open;
  vec3 R=reflect(-V,N);R.y=mix(R.y,abs(R.y),.0);float near=1.-smoothstep(10.,40.,distance(p,carP.xyz));
  vec3 ev=mix(ambient(R,open)*1.1,textureLod(tEnv,R,.6+r*6.).rgb*mix(.45,1.,min(1.,near+wat)),max(near,wat)*uCube);vec2 e=envB(r,nv);float sOcc=sat(pow(nv+occ,exp2(-14.*r-1.))-1.+occ);vec3 spec=ev;
  if(r<.30&&N.y>.8&&jit.w>.5){vec4 q=ssr(p+N*.02,R,ignT(gl_FragCoord.xy+5.));spec=mix(ev,q.rgb,q.a*(1.-smoothstep(.18,.30,r)));}
  col+=spec*(f0*e.x+e.y)*sOcc;
  if(co>0.){float Fc=(.04+.96*pow(1.-nv,5.))*co;col=col*(1.-Fc)+textureLod(tEnv,R,.9).rgb*Fc*sat(occ*1.6);}
  if(hlA.w>0.)col+=(spot(p,N,V,A,f0,r,me,co,vec4(hlA.xyz,1),tr)*wx.z+spot(p,N,V,A,f0,r,me,co,vec4(hlB.xyz,1),tr)*wx.w)*hlA.w*vec3(1.,.86,.66)*300.;
  {vec3 bp=carP.xyz-carD.xyz*2.15+vec3(0,.85,0);vec3 l=bp-p;float q2=dot(l,l);if(q2<60.&&hlB.w>0.){l*=inversesqrt(q2);float cc=sat(dot(-l,-carD.xyz)*1.2);col+=(A/PI*max(dot(N,l),0.)+pow(max(dot(reflect(-l,N),V),0.),40.)*.06)*vec3(1.,.05,.015)*hlB.w*cc/(q2+.3);}}
  for(int i=0;i<4;i++){if(lampL[i].w<=0.)continue;vec3 l=lampL[i].xyz-p;float q2=dot(l,l);if(q2>500.)continue;l*=inversesqrt(q2);col+=brdf(A,f0,max(r,.12),me,co,N,V,l)*vec3(1.,.5,.17)*lampL[i].w*occ/(q2+.05)*sq(sat(1.-q2/500.));}
  col+=A*g2.w*4.;}
 {vec2 hp=1./vec2(textureSize(tVol,0));vec4 f=vec4(0);for(int i=0;i<4;i++)f+=textureLod(tVol,uv+(vec2(i&1,i>>1)-.5)*1.3*hp,0.)*.25;col=col*f.a+f.rgb;if(z>95.){vec4 q=fogA(eye.xyz-V*95.,-V,z-95.);col=mix(f.rgb+q.rgb*f.a,col,q.a);}}
 o=vec4(max(col,0.),1.);}`;
export const partVS = HEAD + `layout(location=0) in vec4 iA;layout(location=1) in vec4 iB;layout(location=2) in vec4 iC;out vec2 q;out vec4 vC;out vec3 vPos;flat out float vT;
void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;q=c;vC=iB;vT=iC.w;vec4 z=vec4(iVP[0][0],0,0,0);vec3 f=normalize(iA.xyz-eye.xyz),r=normalize(cross(f,vec3(0,1,0))),u=cross(r,f);float s=sin(iC.x),k=cos(iC.x);vec2 e=mat2(k,s,-s,k)*c;
 if(iC.w>.5&&iC.w<1.5){vec3 n=normalize(vec3(sin(iC.x*3.),cos(iC.x*2.),sin(iC.x*1.7+2.)));vec3 a=normalize(cross(n,vec3(.3,1,.2))),b=cross(n,a);vPos=iA.xyz+(a*c.x*.6+b*c.y)*iA.w;}else if(iC.w>1.5){vec3 m=vec3(iC.x,iC.y,iC.z);float l=length(m);vec3 d=m/max(l,1e-3);vec3 sd=normalize(cross(d,f));vPos=iA.xyz+sd*c.x*iA.w+d*c.y*(iA.w+l*.012);}else vPos=iA.xyz+(r*e.x+u*e.y)*iA.w;gl_Position=VP*vec4(vPos,1.);}`;
export const partFS = HEAD + TERRAIN + LIGHT + REC + `in vec2 q;in vec4 vC;in vec3 vPos;flat in float vT;out vec4 o;
void main(){float d=textureLod(tD,gl_FragCoord.xy*res.zw,0.).r;vec3 w=wpos(gl_FragCoord.xy*res.zw,d);float z=distance(vPos,eye.xyz),g=distance(w,eye.xyz)-z;if(g<0.)discard;float sh=shadowV(vPos);vec3 v=normalize(vPos-eye.xyz);float a;vec3 L;
 if(vT<.5){float r=length(q);a=smoothstep(1.,.0,r);a*=a*(.45+.9*vn(vPos.xz*5.+vPos.y*4.+vC.w*9.));a*=smoothstep(0.,.35,g);L=ambient(vec3(0,1,0),.7)+sunC.rgb*sh*phase(dot(v,sunD.xyz),.45)*2.2+vec3(1.,.05,.02)*hlB.w*.02;}
 else if(vT<1.5){if(abs(q.x)>.9*pow(sin(3.1416*pow(q.y*.49+.5,.8)),.8))discard;a=1.;L=ambient(vec3(0,1,0),.7)+sunC.rgb*sh*.3;}
 else{a=smoothstep(1.,.2,length(q));L=(ambient(vec3(0,1,0),.7)*1.2+sunC.rgb*sh*(.12+phase(dot(v,sunD.xyz),.7)*1.6));}
 vec4 f=fogA(eye.xyz,v,z);o=vec4(mix(f.rgb,vC.rgb*L,f.a),a*vC.a);}`;
export const taaFS = HEAD + REC + `in vec2 uv;out vec4 o;uniform highp sampler2D tC,tG2,tHist;uniform vec4 uO;uniform float uReset;
vec3 yc(vec3 c){return vec3(dot(c,vec3(.25,.5,.25)),dot(c,vec3(.5,0,-.5)),dot(c,vec3(-.25,.5,-.25)));}vec3 rgb(vec3 y){float t=y.x-y.z;return vec3(t+y.y,y.x+y.z,t-y.y);}
vec3 tm(vec3 c){return c/(1.+max(c.r,max(c.g,c.b)));}vec3 itm(vec3 c){return c/max(1.-max(c.r,max(c.g,c.b)),1e-3);}
vec3 cubic(vec2 u){vec2 s=uO.xy,p=u*s,c=floor(p-.5)+.5,f=p-c;vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2,o12=w2/w12;vec2 a=(c-1.)/s,b=(c+o12)/s,d=(c+2.)/s;
 vec4 r=vec4(textureLod(tHist,vec2(b.x,a.y),0.).rgb,1.)*w12.x*w0.y+vec4(textureLod(tHist,vec2(a.x,b.y),0.).rgb,1.)*w0.x*w12.y+vec4(textureLod(tHist,b,0.).rgb,1.)*w12.x*w12.y+vec4(textureLod(tHist,vec2(d.x,b.y),0.).rgb,1.)*w3.x*w12.y+vec4(textureLod(tHist,vec2(b.x,d.y),0.).rgb,1.)*w12.x*w3.y;return max(r.rgb/r.a,0.);}
void main(){vec2 ju=uv+jit.xy*.5;vec2 pp=ju*res.xy;ivec2 c=ivec2(floor(pp));ivec2 mx=ivec2(res.xy)-1;vec3 m1=vec3(0),m2=vec3(0),sum=vec3(0);float ws=0.,bd=2.;ivec2 bp=c;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ivec2 q=clamp(c+ivec2(x,y),ivec2(0),mx);vec3 s=yc(tm(texelFetch(tC,q,0).rgb));m1+=s;m2+=s*s;vec2 e=vec2(q)+.5-pp;float w=exp(-3.6*dot(e,e));sum+=s*w;ws+=w;float d=texelFetch(tD,q,0).r;if(d<bd){bd=d;bp=q;}}
 vec3 cur=sum/ws;m1/=9.;vec3 sg=sqrt(max(m2/9.-m1*m1,0.));vec2 mv;if(bd>=1.){vec4 w=iVP*vec4(ju*2.-1.,1.,1.);vec3 dir=normalize(w.xyz/w.w-eye.xyz);vec4 q=pVP*vec4(eye.xyz+dir*900.,1.);mv=uv-(q.xy/q.w*.5+.5);}else mv=texelFetch(tG2,bp,0).xy;
 vec2 hu=uv-mv;vec3 h=yc(tm(cubic(hu)));float cab=1.-smoothstep(.935,.950,bd);float g=mix(1.15,2.6,cab);vec3 lo=m1-sg*g,hi=m1+sg*g;vec3 cc=(lo+hi)*.5,ex=(hi-lo)*.5+1e-4,dv=(h-cc)/ex;float mm=max(abs(dv.x),max(abs(dv.y),abs(dv.z)));if(mm>1.)h=cc+(h-cc)/mm;
 float px=length(mv*uO.xy);float k=mix(mix(.07,.16,sat(px*.02)),.045,cab*(1.-sat(px*.3)));vec2 e=fract(pp)-.5;k*=mix(1.,exp(-2.*dot(e,e)),.5);if(any(greaterThan(abs(hu-.5),vec2(.5)))||uReset>.5)k=1.;vec3 r=mix(h,cur,k);o=vec4(max(itm(max(rgb(r),0.)),0.),1.);if(any(isnan(o)))o=vec4(0,0,0,1);}`;
export const downFS = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D tC;uniform vec2 uP;uniform float uK;
void main(){vec3 s=vec3(0);float w=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec3 c=min(textureLod(tC,uv+vec2(x,y)*uP,0.).rgb,vec3(60));float k=(x==0?2.:1.)*(y==0?2.:1.);if(uK>.5)k/=1.+max(c.r,max(c.g,c.b));s+=c*k;w+=k;}o=vec4(s/w,1);}`;
export const upFS = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D tC;uniform vec2 uP;uniform float uK;
void main(){vec3 s=vec3(0);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)s+=textureLod(tC,uv+vec2(x,y)*uP,0.).rgb*((x==0?2.:1.)*(y==0?2.:1.))/16.;o=vec4(s*uK,1);}`;
export const expoFS = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D tC,tP;uniform float uK;void main(){float s=0.,w=0.;for(int y=0;y<12;y++)for(int x=0;x<16;x++){vec2 u=(vec2(x,y)+.5)/vec2(16,12);float k=exp(-dot(u-vec2(.5,.45),u-vec2(.5,.45))*5.);s+=log(max(dot(textureLod(tC,u,0.).rgb,vec3(.2126,.7152,.0722)),1e-4))*k;w+=k;}float L=exp(s/w);float p=texelFetch(tP,ivec2(0),0).r;if(!(p>0.)||uK>=1.)p=L;o=vec4(mix(p,L,uK),0,0,1);}`;
// adapted from the ASHEN finish: golden-angle lens blur over mips, halo from prefiltered light, warm grade
export const dofFS = HEAD + REC + `in vec2 uv;out vec4 o;uniform sampler2D tC;uniform vec2 uF; // focus, strength
float zAt(vec2 u){return distance(wpos(u,textureLod(tD,u,0.).r),eye.xyz);}
void main(){float z=zAt(uv);float asp=res.x*res.w;float c=clamp(abs(z-uF.x)/z*uF.y,.0,.017);vec3 s=textureLod(tC,uv,0.).rgb;float w=1.;vec2 d=vec2(1,0);for(int i=1;i<=64;i++){d=mat2(-.73737,.67549,-.67549,-.73737)*d;float r=sqrt(float(i)/64.)*.017;vec2 u=uv+d*vec2(1.,asp)*r;float q=zAt(u);float cq=clamp(abs(q-uF.x)/q*uF.y,0.,.017);float rad=q>z?min(cq,c):cq;float k=smoothstep(r-.0028,r+.0008,rad);vec3 t=min(textureLod(tC,u,0.).rgb,vec3(30));s+=t*k*(1.+dot(t,vec3(.06)));w+=k*(1.+dot(t,vec3(.06)));}o=vec4(s/w,1);}`;
export const finalFS = HEAD + `in vec2 uv;out vec4 o;uniform sampler2D tC,tB,tE,tG2;uniform vec4 uO;uniform vec4 uG; // blur amount, fade, sharpen, vignette
vec3 aces(vec3 c){c=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*c;vec3 a=c*(c+.0245786)-.000090537,b=c*(.983729*c+.432951)+.238081;return sat(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b));}
void main(){vec2 px=uO.zw;vec3 c=textureLod(tC,uv,0.).rgb;vec2 m=textureLod(tG2,uv,0.).xy*uG.x;float ml=length(m*uO.xy);if(ml>1.5){m*=min(1.,uO.x*.028/ml);vec3 s=c;float j=ignT(gl_FragCoord.xy)-.5;for(int i=-4;i<=4;i++){if(i==0)continue;s+=textureLod(tC,uv+m*(float(i)+j)/9.,0.).rgb;}c=s/9.;}
 else{vec3 a=textureLod(tC,uv+vec2(px.x,0),0.).rgb,b=textureLod(tC,uv-vec2(px.x,0),0.).rgb,d=textureLod(tC,uv+vec2(0,px.y),0.).rgb,e=textureLod(tC,uv-vec2(0,px.y),0.).rgb;vec3 mn=min(c,min(min(a,b),min(d,e))),mxx=max(c,max(max(a,b),max(d,e)));c=clamp(c+(c*4.-a-b-d-e)*uG.z,mn*.92,mxx*1.08);}
 vec3 bl=textureLod(tB,uv,0.).rgb;c=mix(c,bl,.055);float L=texelFetch(tE,ivec2(0),0).r;float key=mix(.155,.075,sunD.w);float ex=key/clamp(L,mix(.05,.02,sunD.w),4.)*misc.z;c*=ex;
 vec2 q=(uv-.5)*vec2(1.,uO.y/uO.x);float r2=dot(q,q);c*=1.-uG.w*smoothstep(.06,.55,r2);
 c=aces(c*1.25);float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,1.04);c=mix(c,c*c*(3.-2.*c),.18);c*=mix(vec3(.965,1.,1.04),vec3(1.04,1.,.945),smoothstep(.05,.7,l));
 c=pow(sat(c),vec3(1./2.2));c+=(h21(gl_FragCoord.xy+fract(eye.w)*311.)-.5)*mix(.030,.014,l);o=vec4(c*uG.y,1);}`;
// ------------------------------------------------------------------ texture synthesis, once at load
const TN = `
float hp(vec2 i,float s,float P){i=mod(i,P);return h21(i+s*17.13);}
float tn(vec2 p,float P,float s){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);return mix(mix(hp(i,s,P),hp(i+vec2(1,0),s,P),f.x),mix(hp(i+vec2(0,1),s,P),hp(i+1.,s,P),f.x),f.y);}
float tf(vec2 u,float P,float s,int o){float a=.5,r=0.,n=0.;for(int i=0;i<o;i++){r+=a*tn(u*P,P,s+float(i));n+=a;a*=.5;P*=2.;}return r/n;}
vec4 tv(vec2 u,float P,float s){vec2 p=u*P,i=floor(p),f=p-i;float a=9.,b=9.;vec2 id=vec2(0);vec2 dd=vec2(0);for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y);vec2 c=mod(i+g,P);vec2 o=h22(c+s*7.7);vec2 e=g+o-f;float d=dot(e,e);if(d<a){b=a;a=d;id=c;dd=e;}else if(d<b)b=d;}return vec4(sqrt(a),sqrt(b)-sqrt(a),h21(id+s),dd.x);}
`;
export const synthFS = HEAD + TN + `in vec2 uv;layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;uniform int uL; // albedo+rough | height
void main(){vec3 a;float h,r=.9;vec2 u=uv;
 if(uL==0){float f=tf(u,8.,1.,6);a=mix(vec3(.045,.028,.016),vec3(.10,.065,.036),f);h=f*.12;vec4 v=tv(u,60.,3.);h+=.05*smoothstep(.4,.1,v.x);}
 else if(uL==1){vec2 w=u+vec2(tf(u,8.,2.,4),tf(u,8.,5.,4))*.03;vec4 c=tv(w,11.,1.),d=tv(w,34.,2.),e=tv(w,120.,4.);float cu=sqrt(max(0.,1.-c.x*c.x*1.1));float st=smoothstep(.55,.05,d.x),fi=smoothstep(.6,.1,e.x);h=.34*cu+.3*st+.26*fi+.1*tf(u,64.,6.,3);float k=tf(u,6.,8.,4);a=mix(vec3(.022,.034,.007),vec3(.10,.135,.022),h);a=mix(a,a*vec3(1.45,1.15,.6),smoothstep(.5,.75,k));a+=vec3(.05,.06,.008)*fi*fi*d.z;r=.95;}
 else if(uL==2){float f=tf(u,5.,3.,7);vec4 c=tv(u+f*.05,22.,5.),d=tv(u,60.,7.);float s=step(.72,c.z)*smoothstep(.42,.2,c.x);float s2=step(.6,d.z)*smoothstep(.4,.15,d.x);h=.35*f+.2*tf(u,40.,9.,3)+s*.4+s2*.12;a=mix(vec3(.05,.033,.02),vec3(.115,.078,.047),f);a=mix(a,mix(vec3(.12,.11,.095),vec3(.2,.18,.15),fract(c.z*9.)),s*.8);r=mix(.68,.8,f);}
 else if(uL==3){float f=tf(u,8.,2.,6);h=f*.18;a=mix(vec3(.06,.045,.03),vec3(.12,.092,.062),f);for(int i=0;i<3;i++){float P=i==0?14.:i==1?30.:64.;vec4 c=tv(u+(tf(u,16.,float(i)+20.,3)-.5)*.012,P,float(i)*3.+1.);float R=.32+.14*fract(c.z*7.);float m=smoothstep(R+.03,R-.05,c.x)*step(i==0?.62:.35,c.z);float hh=(i==0?.95:i==1?.6:.36)*sqrt(max(0.,1.-sq(c.x/(R+.05))))+.05*tf(u,90.,4.,2);if(m*hh>h){float t=fract(c.z*23.);vec3 st=mix(vec3(.15,.145,.135),vec3(.27,.245,.205),t);st=mix(st,vec3(.2,.13,.09),step(.82,t));a=mix(a,st*(.7+.5*tf(u,50.,c.z*9.,4)),m);h=mix(h,hh,m);r=.7;}}}
 else if(uL==4){float wx=(tf(u,4.,3.,4)-.5)*.13+(tf(u,16.,5.,3)-.5)*.022;vec2 q=vec2((u.x+wx)*13.,u.y*3.+(tf(u,6.,8.,3)-.5)*1.2);vec2 i0=floor(q),f0=q-i0;float b=9.,b2=9.,id=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),c=mod(i0+g,vec2(13.,3.));vec2 e=(g+h22(c+3.3)-f0)*vec2(1.,.42);float d=dot(e,e);if(d<b){b2=b;b=d;id=h21(c);}else if(d<b2)b2=d;}
 float ed=sqrt(b2)-sqrt(b);float fr=tf(vec2(u.x*5.+wx*5.,u.y),5.,4.,6),fine=tf(vec2(u.x*3.,u.y),24.,14.,3);float pl=smoothstep(.0,.42,ed+(fr-.5)*.38);float fu=smoothstep(.02,.16,abs(tf(vec2(u.x*4.+wx*4.,u.y),4.,23.,5)-.5));float ck=smoothstep(.10,.0,abs(tf(vec2(u.x,u.y*3.),7.,11.,4)-.5));h=sat(pl*(.40+.22*id)*mix(.5,1.,fu)+.34*(fr-.42)+.16*(fine-.5)-.14*ck*pl+.10);a=mix(vec3(.030,.023,.017),mix(vec3(.098,.078,.060),vec3(.185,.158,.128),fr),sat(h*1.55));float li=smoothstep(.62,.72,tf(u,9.,31.,5));a=mix(a,vec3(.19,.205,.15),li*.45*pl);r=.88;}
 else{float f=tf(u,4.,3.,7),g=tf(u,16.,9.,5);float rg=1.-abs(2.*tf(u,5.,13.,6)-1.);h=.5*f+.25*g+.3*smoothstep(.75,1.,rg)*-1.+.2;a=mix(vec3(.085,.082,.076),vec3(.215,.205,.185),sat(f*.6+g*.5));float li=smoothstep(.6,.68,tf(u,7.,41.,6));a=mix(a,mix(vec3(.3,.31,.25),vec3(.24,.2,.09),step(.55,tn(u*5.,5.,3.))),li*.55);a*=mix(.6,1.,smoothstep(.95,.8,rg));r=.8;}
 o0=vec4(a,r);o1=vec4(h,0,0,1);gl_FragDepth=.999;}`;
// real leaves, thousands of them, dropped on the tile from above
export const leafVS = HEAD + `layout(location=0) in vec2 aQ;layout(location=1) in vec4 iA;layout(location=2) in vec4 iB;uniform int uWrap;out vec2 vQ;out vec3 vW;flat out vec4 vI;flat out float vZ; // iA: xy, angle, size | iB: tilt xy, seed, type
void main(){vQ=aQ;vI=iB;vec2 l=aQ;float cu=mix(-.5,.8,fract(iB.z*13.7));vec3 p=vec3((l.x-.5)*.62,(l.y-.5),0.);if(iB.w>.5)p.x*=iB.w<1.5?.06:iB.w<2.5?.064:.09;p.z=cu*(p.x*p.x*1.8+p.y*p.y*.5)+dot(p.xy,iB.xy);float s=sin(iA.z),c=cos(iA.z);p.xy=mat2(c,s,-s,c)*p.xy;vec2 o=iA.xy;if(uWrap==1){vec2 k=vec2(gl_InstanceID&1,(gl_InstanceID>>1)&1);o+=k*mix(vec2(1),vec2(-1),step(.5,o));}
 vW=p*iA.w;vZ=fract(iB.z*91.7);vec2 q=o+vW.xy;gl_Position=vec4(q*2.-1.,.9-vZ*1.6-vW.z*2.,1.);}`;
export const leafFS = HEAD + TN + `in vec2 vQ;in vec3 vW;flat in vec4 vI;flat in float vZ;uniform int uMode;layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
void main(){vec2 u=vec2(vQ.x*2.-1.,vQ.y);float s=vI.z;float t=vI.w;vec3 a;float vein=0.,sd=0.;
 if(t<.5||t>1.5&&t<2.5){float w=t<.5?.97*pow(max(sin(3.14159*pow(u.y*.98+.01,mix(.72,.95,fract(s*5.)))),0.),.85):.97*pow(max(1.-u.y,0.),.75)*smoothstep(-.02,.05,u.y)*(.72+.28*abs(sin(u.y*44.)));w*=1.-.06*abs(fract(u.y*(t<.5?13.:9.))-.5)*2.;sd=w-abs(u.x);if(sd<0.)discard;float mid=smoothstep(.07,.0,abs(u.x));float lat=abs(fract((u.y-abs(u.x)*.33)*8.)-.5);vein=max(mid,.65*smoothstep(.12,.0,lat)*(1.-abs(u.x)*.5));}
 vec3 nn=normalize(cross(dFdx(vW),dFdy(vW)));if(nn.z<0.)nn=-nn;
 if(uMode==0){float k=fract(s*7.13);vec3 c0=vec3(.155,.078,.034),c1=vec3(.27,.142,.055),c2=vec3(.085,.048,.027),c3=vec3(.38,.235,.08),c4=vec3(.12,.12,.035);a=k<.36?c0:k<.62?c1:k<.84?c2:k<.95?c3:c4;a*=.72+.5*fract(s*31.);float sp=tn(vQ*9.+s*40.,64.,2.);a*=mix(.62,1.1,smoothstep(.2,.55,sp));a=mix(a,a*1.35,vein*.6);if(t>.5){a=vec3(.06,.042,.03)*(.7+.6*fract(s*9.));}
  o0=vec4(a,mix(.5,.75,fract(s*3.)));o1=vec4(.2+.7*vZ+vW.z*4.-vein*.012+(t>.5?.05*(1.-u.x*u.x):0.),0,0,1);}
 else{if(t<.5){a=mix(vec3(.042,.088,.014),vec3(.085,.15,.026),fract(s*7.));a*=mix(.85,1.15,tn(vQ*5.+s*9.,32.,1.));a=mix(a,a*1.5+.012,vein*.55);}else if(t<1.5){a=vec3(.075,.052,.035);float x=u.x;nn=normalize(vec3(0,0,1)+vec3(x,0,0));}else if(t<2.5){a=mix(vec3(.05,.10,.018),vec3(.09,.155,.03),fract(s*7.)*.6+.4*u.y);a=mix(a,a*1.4,vein*.5);}else{a=mix(vec3(.016,.04,.018),vec3(.045,.085,.028),fract(s*7.)*.6+u.y*.4);nn=normalize(vec3(u.x*.7,0,1));}
  nn=normalize(nn+vec3((vein-.3)*sign(u.x)*.15,0,0));o0=vec4(a,1.);o1=vec4(nn.xy*.5+.5,1.-vein*.4,.45+.55*vZ);}}`;
export const heightFS = HEAD + `in vec2 uv;layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;uniform sampler2D tA,tH;uniform vec2 uK;
float H(vec2 u,float l){return textureLod(tH,u,l).r;}
void main(){vec2 e=1./vec2(textureSize(tH,0));vec4 a=textureLod(tA,uv,0.);float h=H(uv,0.);float x=(H(uv-vec2(e.x,0),0.)-H(uv+vec2(e.x,0),0.))*uK.x,y=(H(uv-vec2(0,e.y),0.)-H(uv+vec2(0,e.y),0.))*uK.x;x+=(H(uv-vec2(e.x*3.,0),1.)-H(uv+vec2(e.x*3.,0),1.))*uK.x*.35;y+=(H(uv-vec2(0,e.y*3.),1.)-H(uv+vec2(0,e.y*3.),1.))*uK.x*.35;vec3 n=normalize(vec3(x,y,1.));float ao=1.;for(float l=2.;l<6.;l++)ao-=max(0.,H(uv,l)-h)*uK.y*.45;ao=clamp(ao,.12,1.);o0=vec4(a.rgb,sat(h));o1=vec4(n.xy*.5+.5,a.a,ao);}`;

export const flakeVS = HEAD + `out vec2 q;out float vA;out vec3 vPos;uniform vec4 uV; // camera velocity, box
void main(){float id=float(gl_InstanceID);vec3 h=vec3(h21(vec2(id,1.7)),h21(vec2(id,5.3)),h21(vec2(id,9.1)));float B=uV.w;vec3 vel=vec3(.9+.5*sin(id),-1.25-.6*h.x,.45);vec3 p=h*B*3.+vel*eye.w+vec3(sin(eye.w*1.3+id)*.18,0.,cos(eye.w*1.1+id*1.7)*.18);p=eye.xyz+mod(p-eye.xyz,B)-.5*B;
 vec3 f=p-eye.xyz;float z=length(f);vec3 m=(vel-uV.xyz)*.013;vec3 d=normalize(m+vec3(0,-1e-3,0));vec3 sd=normalize(cross(d,f/z));vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;q=c;float s=.0045+.006*h.y;s=max(s,z*.0011);vPos=p+sd*c.x*s+d*c.y*(s+length(m)*.5);vA=step(h.z,wx.y)*smoothstep(.25,.9,z)*(1.-smoothstep(B*.36,B*.5,z))*min(1.,(.0045+.006*h.y)/s*1.6)/(1.+length(m)*9.);gl_Position=VP*vec4(vPos,1.);}`;
export const flakeFS = HEAD + TERRAIN + LIGHT + REC + `in vec2 q;in float vA;in vec3 vPos;out vec4 o;void main(){float d=textureLod(tD,gl_FragCoord.xy*res.zw,0.).r;if(distance(wpos(gl_FragCoord.xy*res.zw,d),eye.xyz)<distance(vPos,eye.xyz))discard;float a=smoothstep(1.,.25,length(q))*vA;vec3 L=ambient(vec3(0,1,0),.8)*1.25+sunC.rgb*shadowV(vPos)*.1;if(hlA.w>0.){vec3 e=vPos-mix(hlA.xyz,hlB.xyz,.5);float r2=dot(e,e);L+=vec3(1.,.86,.66)*hlA.w*smoothstep(.80,.97,dot(e*inversesqrt(r2),hlD.xyz))*14./(r2+6.)*max(wx.z,wx.w);}o=vec4(L*.9,a);}`;
// one tyre's print in the track tile (20 texels to the metre)
export const markVS = `#version 300 es
precision highp float;uniform vec2 uC;out vec2 q;void main(){q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;q*=7.5;gl_Position=vec4((uC+q)/512.-1.,0.,1.);}`;
export const markFS = `#version 300 es
precision highp float;uniform vec4 uK;in vec2 q;out vec4 o;void main(){vec2 p=q/20.;float l=p.x*uK.y-p.y*uK.x,f=p.x*uK.x+p.y*uK.y;o=vec4(clamp((.155-abs(l))/.05,0.,1.)*clamp((.24-abs(f))/.1,0.,1.)*uK.w*(.86+.14*sin((uK.z+f)*58.)));}`;
