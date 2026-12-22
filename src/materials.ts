import { Camera, Color, DoubleSide, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, MeshStandardMaterial, RedFormat, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget, type BufferGeometry, type Material, type Texture, type WebGLRenderer, type WebGLProgramParametersWithUniforms } from "three";
import { SKY_GLSL } from "./sky";
import { materialTextures } from "./textures";
import { AERIAL, AERIAL_GLSL } from "./aerial";

export const U = { uMap: { value: null as Texture | null }, uRivers: { value: null as Texture | null }, uRise: { value: 1e6 }, uCenter: { value: new Vector2() }, uHeights: { value: null as Texture | null }, uHeightAt: { value: new Vector4() }, uAerialAmt: { value: 1 }, uNight: { value: 0 }, uLit: { value: 0 }, uSnow: { value: 0 }, uWet: { value: 0 }, uTime: { value: 0 }, uSkyCol: { value: new Color() }, uSunDir: { value: new Vector3(0, 1, 0) }, uSunCol: { value: new Color() }, uLeaf: { value: 1 }, uFall: { value: 0 }, uBloom: { value: 0 }, uGinkgo: { value: 0 }, uFogCol: { value: new Color() }, uFogD: { value: 0.00008 }, uSkyLut: { value: null as Texture | null }, uSunAz: { value: new Vector2(1, 0) }, uEnv: { value: null as Texture | null }, uShore: { value: null as Texture | null }, uWind: { value: new Vector3(0.82, 0.57, 5) }, uFlow: { value: new Vector4(-0.12, 0.55, 0.05, 0.2) } };

export const HASH = `float h1(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }`;

function patch(m: Material, key: string, f: (s: WebGLProgramParametersWithUniforms) => void) {
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, U); f(s); };
  m.customProgramCacheKey = () => key;
}

let mats: ReturnType<typeof materialTextures> | undefined;
const GLSL_MAT = `uniform sampler2DArray uMat;
vec4 mt(float layer,vec2 uv){ return texture(uMat,vec3(uv,layer)); }`;

export function facadeMaterial() {
  mats ??= materialTextures();
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  patch(m, "facade2", (s) => {
    s.uniforms.uMat = { value: mats };
    s.vertexShader = `attribute vec4 fac,edge; varying float vUu; varying vec3 vW,vNw; flat varying vec4 vF,vE;\n` + s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n vUu=fac.x*.01; vF=vec4(edge.x*.01,fac.y*.1,fac.z,fac.w); vE=vec4(edge.y,edge.z*.1,edge.w,0.); vW=position; vNw=normal;`);
    Object.assign(s.uniforms, AERIAL);
    s.fragmentShader = `${AERIAL_GLSL}\nvarying float vUu; varying vec3 vW,vNw; flat varying vec4 vF,vE; uniform float uNight,uLit,uSnow,uWet,uAerialAmt; uniform vec3 uSkyCol,uSunDir,uSunCol;\n${HASH}\n${GLSL_MAT}
      vec3 pick(float r,vec3 a,vec3 b,vec3 c,vec3 d,vec3 e){ return r<.3?a:r<.55?b:r<.75?c:r<.9?d:e; }
      float bx(float x,float a,float b,float w){ return smoothstep(a-w,a+w,x)-smoothstep(b-w,b+w,x); }
      float rc(vec2 p,vec2 h,vec2 w){ return bx(p.x,-h.x,h.x,w.x)*bx(p.y,-h.y,h.y,w.y); }
      vec3 skyRef(vec3 r,float s){
        float hz=.10+.16*h1(floor(atan(r.x,r.z)*9.)+s)+.05*h1(floor(atan(r.x,r.z)*23.));
        vec3 sk=mix(uSkyCol,vec3(dot(uSkyCol,vec3(.3,.59,.11))),.25);
        return mix(sk*vec3(.30,.31,.34),sk*mix(1.12,.72,clamp(r.y*1.3,0.,1.)),smoothstep(hz-.03,hz+.03,r.y)); }\n` + s.fragmentShader
      .replace("#include <color_fragment>", `
        float len=max(vF.x,.5), H=vF.y, seed=vF.z, st=vF.w, kind=vE.x, lo=vE.y, tone=vE.z;
        float r1=h1(seed), r2=h1(seed+91.7), r3=h1(seed+17.3), r4=h1(seed+47.1);
        vec3 col=vec3(.5), em=vec3(0.), nW=normalize(vNw); float rough=.9, spec=0.;
        vec3 V=normalize(cameraPosition-vW), T=vec3(-nW.z,0.,nW.x);
        vec3 trimC=pick(r2,vec3(.88,.86,.80),vec3(.80,.76,.66),vec3(.34,.38,.33),vec3(.46,.24,.20),vec3(.26,.28,.32));
        if(st>15.5&&st<29.){
          float rs=st-16.; vec2 q=vW.xz; vec4 t;
          if(rs<3.5){ t=mt(5.,q/6.); col=pick(r1,vec3(.56,.57,.58),vec3(.34,.34,.35),vec3(.70,.70,.68),vec3(.46,.44,.42),vec3(.27,.26,.27)); rough=r1<.3?.55:.9; }
          else if(rs>6.5&&rs<7.5){ t=mt(5.,q/6.); col=r1<.4?vec3(.70,.70,.68):vec3(.43,.43,.44); }
          else if(rs>8.5&&rs<9.5){ t=mt(2.,q/4.8); col=vec3(.62,.61,.58); }
          else if(tone>4.5&&r1<.3){ t=mt(4.,q/3.); col=mix(vec3(.38,.47,.27),vec3(.47,.52,.31),vn(q*.25)); }
          else { t=mt(4.,q/3.); col=pick(r1,vec3(.52,.51,.48),vec3(.40,.40,.40),vec3(.67,.67,.64),vec3(.47,.44,.40),vec3(.32,.32,.33)); }
          col*=t.r*1.16; vec4 ph=aerial(vW.xz,max(length(dFdx(vW.xz)),length(dFdy(vW.xz)))); col=mix(col,ph.rgb*1.04+.01,uAerialAmt*ph.a*.88*(1.-smoothstep(24.,60.,vW.y))); col*=mix(1.,.74,smoothstep(24.,60.,vW.y)); nW=normalize(vec3(-(t.g-.5)*.5,1.,-(t.b-.5)*.5));
          col=mix(col,vec3(.93,.95,.98),uSnow*.95); rough=mix(rough,.35,uWet*.6);
        } else if(st>29.){ col=vec3(.42,.31,.23)*(.9+.2*step(.5,fract(vW.y*.8)));
        } else if(st>14.5){ col=pick(r1,vec3(.62,.62,.61),vec3(.52,.52,.52),vec3(.70,.69,.66),vec3(.56,.53,.48),vec3(.46,.48,.50)); float lv=fwidth(vW.y*3.); col*=nW.y>.5?1.:mix(.92,1.-.16*step(.55,fract(vW.y*3.)),1.-smoothstep(.2,.7,lv)); col=mix(col,vec3(.93,.95,.98),uSnow*max(nW.y,0.));
        } else if(st>13.5){ vec3 ac=pick(r3,vec3(.62,.16,.14),vec3(.14,.34,.27),vec3(.16,.24,.42),vec3(.80,.62,.24),vec3(.22,.22,.24)); col=r4<.4?mix(ac,vec3(.92,.90,.84),step(.5,fract(dot(vW.xz,vec2(1.))*.9))*(1.-smoothstep(.2,.6,fwidth(dot(vW.xz,vec2(1.))*.9)))):ac; em=vec3(1.,.72,.42)*ac*uNight*.35;
        } else if(st>12.5){ col=vec3(.86,.85,.81);
        } else if(st>11.5){ col=pick(r1,vec3(.27,.34,.37),vec3(.36,.46,.44),vec3(.30,.31,.33),vec3(.42,.52,.48),vec3(.34,.30,.28)); rough=.55; col=mix(col,vec3(.93,.95,.98),uSnow*smoothstep(.3,.8,nW.y));
        } else if(st>10.5){ col=trimC; float mo=fwidth(dot(vW.xz,vec2(1.3,1.7)))*1.; if(abs(nW.y)<.5) col*=mix(.93,.80+.2*step(.35,fract(dot(vW.xz,vec2(1.3,1.7)))),1.-smoothstep(.2,.6,mo)); col=mix(col,vec3(.93,.95,.98),uSnow*max(nW.y,0.));
        } else {
          bool row=st<3.5, front=kind>1.5, party=kind>.5&&kind<1.5; float y=vW.y, u=vUu;
          float layer=0., tile=1.6, fh, bay, ww, wh, sill, dep=.16, bs=0., fr=.055, sash=1., mull=0., sp=0.; vec3 wall, frame=r3<.7?vec3(.88,.87,.83):vec3(.20,.21,.22), lint;
          vec3 brick=pick(r1,vec3(.55,.30,.24),vec3(.48,.26,.21),vec3(.61,.37,.29),vec3(.42,.25,.21),vec3(.66,.47,.36));
          vec3 paintd=pick(r2,vec3(.82,.79,.71),vec3(.60,.66,.66),vec3(.74,.62,.45),vec3(.45,.50,.52),vec3(.70,.52,.46));
          lint=r4<.6?vec3(.80,.77,.70):brick*.72;
          if(st<1.5){ fh=3.05; bay=2.1; ww=.92; wh=1.62; sill=.85; bs=.55; wall=r4<.80?brick:paintd; if(tone>2.5){ wall=r4<.6?pick(r1,vec3(.62,.40,.31),vec3(.70,.56,.42),vec3(.57,.34,.27),vec3(.66,.60,.50),vec3(.50,.31,.26)):paintd; ww=1.25; wh=1.35; sash=0.; mull=1.; bs=.3; } if(!front&&r2<.45){ wall=vec3(.70,.67,.60)*(.85+.2*r3); layer=2.; tile=4.8; } }
          else if(st<2.5){ fh=3.15; bay=2.7; ww=1.5; wh=2.0; sill=.55; bs=.3; wall=pick(r1,vec3(.35,.37,.39),vec3(.55,.31,.25),vec3(.80,.79,.76),vec3(.62,.46,.31),vec3(.24,.25,.27)); if(r1<.3||r1>.55){ layer=3.; tile=4.; } sash=0.; mull=1.; frame=vec3(.15); lint=wall; }
          else if(st<3.5){ fh=3.25; bay=2.2; ww=1.05; wh=1.75; sill=.8; bs=.55; wall=r4<.65?brick:paintd; }
          else if(st<4.5){ fh=3.6; bay=2.7; ww=1.25; wh=2.0; sill=.75; wall=r1<.5?pick(r2,vec3(.74,.68,.57),vec3(.68,.62,.52),vec3(.79,.75,.67),vec3(.63,.55,.44),vec3(.72,.70,.66)):brick; if(r1<.5){ layer=1.; tile=3.2; } sp=.82; dep=.24; }
          else if(st<5.5){ fh=3.5; bay=r2<.5?3.2:1.7; ww=r2<.5?2.95:1.05; wh=1.7; sill=.95; layer=2.; tile=4.8; wall=pick(r1,vec3(.72,.70,.65),vec3(.63,.60,.54),vec3(.80,.78,.73),vec3(.55,.42,.35),vec3(.50,.50,.50)); sash=0.; mull=1.; frame=vec3(.30,.31,.32); lint=wall; dep=.3; }
          else if(st<6.5){ fh=3.9; bay=1.55; ww=9.; wh=2.75; sill=.95; layer=3.; tile=4.; wall=pick(r1,vec3(.25,.31,.36),vec3(.36,.41,.44),vec3(.19,.22,.26),vec3(.46,.49,.50),vec3(.30,.36,.36)); sash=0.; frame=mix(wall,vec3(.72,.74,.76),r2*.7); lint=wall; dep=.02; fr=.05; }
          else if(st<7.5){ fh=H-lo<7.?max(H-lo-.3,3.):4.4; bay=5.; ww=3.3; wh=2.3; sill=1.4; if(tone>2.5||(tone<.5&&r2<.5)){ layer=3.; tile=4.; wall=pick(r1,vec3(.72,.71,.67),vec3(.56,.60,.62),vec3(.78,.76,.70),vec3(.48,.50,.51),vec3(.62,.52,.42)); wh=1.; sill=max(fh-1.8,.5); } else wall=brick; sash=0.; mull=4.; frame=vec3(.27,.31,.29); lint=wall*.8; }
          else if(st<8.5){ fh=3.1; bay=3.1; ww=1.9; wh=2.1; sill=.45; float g=h2(vec2(floor(u/max(bay*2.,1.)),seed)); wall=pick(r1,vec3(.80,.79,.75),vec3(.42,.44,.46),vec3(.58,.34,.27),vec3(.67,.57,.42),vec3(.30,.31,.33)); if(g>.62) wall=pick(r2,vec3(.33,.35,.37),vec3(.75,.74,.70),vec3(.70,.50,.28),vec3(.52,.30,.24),vec3(.60,.63,.63)); layer=3.; tile=4.; sash=0.; mull=1.; frame=vec3(.17); lint=wall; dep=.2; }
          else if(st<9.5){ fh=3.; bay=8.; ww=7.5; wh=1.55; sill=1.1; layer=2.; tile=4.8; wall=vec3(.72,.70,.65)*(.9+.15*r1); sash=0.; dep=.5; lint=wall; }
          else { fh=max(H-lo-1.5,4.); bay=4.2; ww=1.5; wh=fh*.62; sill=fh*.2; layer=1.; tile=3.2; wall=pick(r1,vec3(.56,.53,.47),vec3(.48,.44,.39),vec3(.62,.56,.47),vec3(.52,.30,.25),vec3(.66,.63,.57)); sash=0.; mull=1.; frame=vec3(.32,.30,.27); lint=vec3(.74,.71,.64); dep=.3; }
          float top=row?.55:st>5.5&&st<6.5?.05:.9, y0=y-lo-(lo>.1?0.:bs), nf=max(1.,floor((H-lo-bs-top)/fh+.45)); fh=max((H-lo-bs-top)/nf,2.2);
          float nb=max(1.,floor(len/bay+.3)), bw=len/nb; ww=min(ww,bw*(st>5.5&&st<6.5?1.:.8)); wh=min(wh,fh-sill-.25);
          vec2 cell=vec2(u/bw,y0/fh), dm=max(fwidth(vec2(u,y))*.6,vec2(.004)), id=floor(cell); vec2 fw=fwidth(cell);
          float det=1.-smoothstep(.30,.85,max(fw.x,fw.y)), fine=1.-smoothstep(.05,.16,max(dm.x,dm.y));
          vec2 p=vec2((fract(cell.x)-.5)*bw,fract(cell.y)*fh-sill-wh*.5);
          float valid=step(0.,y0)*step(id.y,nf-.5), gf=lo<.1&&id.y<.5?1.:0.;
          if(party) valid=0.;
          if(row&&!front&&len>7.5) valid*=step(.55,h2(id+seed));
          bool shop=front&&gf>.5&&(st>2.5&&st<6.5||st>7.5&&st<8.5)&&len>3.;
          vec4 t=mt(layer,vec2(u,y)/tile); vec3 plain=wall;
          wall*=t.r*1.16; vec2 nt=(t.gb-.5)*.8; rough=t.a;
          if(st>3.5&&st<4.5){ float bz=1.-smoothstep(fh*2.-.05,fh*2.+.05,y0), cz=nf>5.?smoothstep(H-top-fh-.05,H-top-fh+.05,y):0.; vec3 stone=vec3(.76,.71,.61)*(.92+.12*r3); if(nf>3.) wall=mix(wall,stone*(.94+.06*step(.06,fract(y*.9))),bz); wall=mix(wall,stone,cz*.8); float bd=nf>3.?bx(y0,fh*2.-.25,fh*2.+.1,dm.y):0.; wall=mix(wall,stone*1.08,bd); }
          if(sp>0.&&nf>4.&&id.y>1.5&&abs(p.x)<ww*.5) wall*=mix(1.,sp,det);
          if(st>4.5&&st<5.5) wall*=mix(1.,.90+.1*step(.12,fract(cell.y)),det);
          if(tone<2.5&&row&&front) wall=mix(wall,vec3(.80,.78,.72),(1.-smoothstep(bs-.05,bs,y))*step(.3,r3));
          wall=mix(wall,plain*(party?.86:1.),party?.6:0.);
          bool door=st<2.5&&front&&gf>.5&&abs(id.x-(seed-2.*floor(seed*.5)>.5?0.:nb-1.))<.5&&len<14.;
          vec2 hs=vec2(ww,wh)*.5; float win=0., glassA=0., lumK=1.; vec3 inside=vec3(0.);
          if(shop){ hs=vec2(bw*.5-.12,(fh-1.35)*.5); p.y=fract(cell.y)*fh-.35-hs.y; dep=.18; sash=0.; mull=1.; fr=.06; frame=r2<.5?vec3(.14):vec3(.55,.50,.40); }
          if(st>9.5){ float a=max(p.y-(hs.y-hs.x),0.); hs.x=sqrt(max(hs.x*hs.x-a*a,.0001)); }
          vec3 vt=vec3(dot(V,T),V.y,max(dot(V,nW),.12)); vec2 par=-vt.xy/vt.z; par=clamp(par,-3.,3.);
          float outer=rc(p,hs,dm)*valid; vec2 q=p+par*dep*fine; float inner=mix(outer,outer*rc(q,hs,dm),fine);
          float cover=clamp((ww*wh)/(bw*fh),0.,1.)*valid; if(st>5.5&&st<6.5) cover=.7*valid;
          float ex=0.;
          if(!shop&&st!=6.){ float lt=rc(p-vec2(0.,wh*.5+.13),vec2(ww*.5+.12,.12),dm), sl=rc(p+vec2(0.,wh*.5+.07),vec2(ww*.5+.12,.07),dm); ex=max(lt,sl)*valid*det*(st<9.5?1.:0.); wall=mix(wall,lint,ex*(st<4.5?.9:0.)); wall*=1.-.35*rc(p+vec2(0.,wh*.5+.24),vec2(ww*.5+.12,.10),dm)*valid*fine*(st<4.5?1.:0.); }
          if(st<.5&&front&&tone<2.5&&r2>.62&&!door&&ww<bw*.55){ float sh=(rc(p-vec2(ww*.5+.24,0.),vec2(.2,wh*.5),dm)+rc(p+vec2(ww*.5+.24,0.),vec2(.2,wh*.5),dm))*valid*det; vec3 sc=pick(r4,vec3(.15,.20,.17),vec3(.12,.14,.18),vec3(.36,.13,.12),vec3(.20,.27,.34),vec3(.85,.84,.80)); wall=mix(wall,sc*(.85+.15*step(.4,fract(p.y*8.))),sh); }
          wall*=mix(.80,1.,smoothstep(0.,2.6,y-lo*.0))*mix(1.,.80,smoothstep(H-1.5,H-.5,y)*(row||st<4.5?1.:0.)*(front?1.:.3));
          float open=mix(cover,inner,det); vec3 rev=wall*.58;
          col=mix(wall,rev,(outer-inner)*det);
          vec3 nG=nW; if(st>5.5&&st<6.5){ nG=normalize(nW+T*(h2(id+seed)-.5)*.035+vec3(0.,(h2(id.yx+seed)-.5)*.03,0.)); }
          vec3 rf=reflect(-V,nG); float fre=pow(1.-max(dot(V,nW),0.),4.), tower=st>5.5&&st<6.5?1.:0.;
          vec3 body=mix(vec3(.10,.12,.14),wall*.75,tower); float hw=h2(id*1.31+seed*.13);
          float bl=(1.-step(.62,hw))*step(hs.y-wh*(.25+hw),q.y)*(shop||st>8.5?0.:1.)*(1.-tower);
          body=mix(body,vec3(.66,.63,.56),bl*.75*det+.18*(1.-det)*(1.-tower)); if(shop) body=mix(vec3(.30,.27,.23),vec3(.17,.17,.17),step(.0,q.y+hs.y*.3));
          vec3 glass=mix(body,skyRef(rf,seed),clamp(mix(.20,.50,tower)+.65*fre,0.,.92));
          if(st>9.5) glass=mix(vec3(.16,.14,.20),pick(h2(floor(q*3.)+seed),vec3(.35,.16,.20),vec3(.16,.24,.42),vec3(.42,.34,.16),vec3(.15,.30,.26),vec3(.30,.18,.36)),.55);
          if(st>8.5&&st<9.5) glass=vec3(.09,.09,.10);
          float bar=0.; if(!(st>8.5&&st<9.5)){ bar=1.-rc(q,hs-fr,dm); if(sash>.5) bar=max(bar,rc(q,vec2(hs.x,.03),dm)); if(mull>.5&&mull<2.) bar=max(bar,rc(q,vec2(.028,hs.y),dm)); if(mull>2.){ vec2 g=abs(fract(q/vec2(.55,.45))-.5); bar=max(bar,max(smoothstep(.5-.05-dm.x*2.,.5-.05+dm.x*2.,g.x),smoothstep(.5-.05-dm.y*2.,.5-.05+dm.y*2.,g.y))*.9*fine); } }
          bar*=det; col=mix(col,mix(glass,frame,clamp(bar,0.,1.)*(tower>.5?.55:1.)),open);
          rough=mix(rough,st>8.5?.9:.16+.1*bar,open*(1.-bar*.7)); nW=normalize(nW+(T*nt.x+vec3(0.,nt.y,0.))*(1.-open)*.7); if(tower>.5) nW=normalize(mix(nW,nG,open));
          float p0=uLit*(row?.40:st<4.5?.30:tower>.5?.24:st<5.5?.24:st<7.5?.10:st<8.5?.42:st<9.5?1.6:.5)*(.35+1.2*r3*r3);
          float fl=st>4.5&&st<6.5?step(.80,h2(vec2(id.y,seed)))*.45*det*uLit:0., on=step(h2(id+seed*.37),p0+fl); if(shop) on=uLit>.3||h2(id+seed)<.3?1.:0.; if(st>9.5) on=step(.35,r2);
          vec3 lc=mix(vec3(1.,.58,.24),vec3(1.,.82,.58),h2(id*1.7+seed)); if(tower>.5||st>4.5&&st<5.5) lc=mix(lc,vec3(1.,.86,.64),.55); if(shop) lc=pick(h2(id+seed+3.),vec3(1.,.78,.50),vec3(1.,.86,.66),vec3(.95,.92,.84),vec3(1.,.66,.42),vec3(.80,.90,1.));
          vec2 rm=q+par*1.6*fine; float shade=mix(1.,.55+.45*smoothstep(-hs.y*1.6,hs.y*1.3,rm.y),fine)*(.75+.25*step(.12,abs(fract(rm.x*.7+hw)-.5)))*(1.-.35*bl);
          float lv=max(0.,log2(max(max(fw.x,fw.y),.001)*1.5)), l0=exp2(floor(lv)); vec2 b0=floor(id/l0)+seed*.37, b1=floor(id/(l0*2.))+seed*.37;
          float spot=mix(pow(h2(b0),5.),pow(h2(b1),5.),fract(lv));
          float lum=mix(p0*(.10+3.*spot),on*(.45+.65*h2(id.yx+seed))*shade*(1.-bar),det); if(shop) lum=mix(.34,.52*shade*(1.-bar),det);
          em+=lc*lum*open*uNight*1.05;
          if(st>9.5) em*=glass*2.4;
          if(shop&&st<4.5){ float sg=bx(y0,fh-.85,fh-.15,dm.y); vec3 sc=pick(r3,vec3(.16,.30,.26),vec3(.55,.17,.15),vec3(.15,.19,.30),vec3(.80,.72,.54),vec3(.20,.20,.21)); col=mix(col,sc,sg); em+=sc*sg*uNight*.3; }
          if(door){ vec2 dp=vec2((fract(cell.x)-.5)*bw,y-bs); float dr=bx(dp.x,-.48,.48,dm.x)*bx(dp.y,0.,2.1,dm.y), df=bx(dp.x,-.64,.64,dm.x)*bx(dp.y,-.05,2.72,dm.y), tr=bx(dp.x,-.48,.48,dm.x)*bx(dp.y,2.2,2.58,dm.y);
            vec3 dc=pick(h1(seed+5.),vec3(.44,.12,.11),vec3(.10,.22,.19),vec3(.12,.18,.30),vec3(.16,.15,.15),vec3(.78,.56,.16)); float pn=rc(vec2(abs(dp.x)-.22,mod(dp.y,1.)-.52),vec2(.14,.34),dm)*fine;
            float da=det; vec3 dcol=mix(wall,trimC,df); dcol=mix(dcol,dc*(1.-.22*pn),dr); dcol=mix(dcol,vec3(.12,.14,.16),tr); col=mix(col,dcol,da*df+0.); em*=1.-da*df; em+=vec3(1.,.72,.40)*(tr*step(.35,r3)*.8+dr*.07+df*.05)*uNight*da; rough=mix(rough,.5,dr*da); }
          if(row) em+=vec3(1.,.66,.36)*col*uNight*.16*(1.-smoothstep(0.,9.,y)); else em+=vec3(1.,.70,.42)*col*uNight*.20*(1.-smoothstep(0.,14.,y));
          if(H>150.) em+=mix(vec3(.45,.65,1.),vec3(1.,.9,.7),r2)*uNight*smoothstep(H-5.,H-2.,y)*.32;
          rough=mix(rough,rough*.7,uWet);
        }
        diffuseColor.rgb=pow(max(col,0.),vec3(1.9));`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n roughnessFactor=clamp(rough,.08,1.);`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n normal=normalize(mat3(viewMatrix)*nW);`)
      .replace("#include <emissivemap_fragment>", `totalEmissiveRadiance+=em;`);
  });
  return m;
}

export function groundMaterial(kind: number) {
  mats ??= materialTextures();
  const m = new MeshLambertMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: kind === 4 ? 4 : -kind - 1, polygonOffsetUnits: kind === 4 ? 4 : -kind - 1, side: DoubleSide });
  patch(m, `ground${kind}`, (s) => {
    s.uniforms.uMat = { value: mats };
    s.vertexShader = `varying vec3 vW;\n` + s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n vW=(modelMatrix*vec4(position,1.)).xyz;`);
    const col = ["mix(vec3(.47,.46,.43),vec3(.40,.41,.36),smoothstep(.35,.8,vn(vW.xz*.03)))", "mix(vec3(.25,.36,.19),vec3(.34,.42,.23),vn(vW.xz*.05))", "vec3(.1)", "vec3(.33,.33,.34)", "mix(vec3(.225,.23,.245),vec3(.30,.33,.26),smoothstep(0.,350.,max(max(abs(vW.x+500.)-4000.,abs(vW.z-1300.)-5000.),vW.x-2650.)))"][kind]!;
    Object.assign(s.uniforms, AERIAL);
    s.fragmentShader = `${AERIAL_GLSL}\nvarying vec3 vW; uniform float uSnow,uWet,uNight,uLeaf,uAerialAmt; uniform vec3 uSkyCol;\n${HASH}\n${GLSL_MAT}\n` + s.fragmentShader
      .replace("#include <color_fragment>", `vec3 col=${col}; col*=${kind === 1 ? ".94+.12*vn(vW.xz*.35)" : kind === 0 ? "mt(2.,vW.xz/3.2).r*1.16" : "mt(4.,vW.xz/3.).r*1.16"};
        ${kind === 1 ? "col=mix(col*vec3(1.12,.98,.88),col,uLeaf);" : ""}
        ${kind === 3 ? "" : `vec4 ph=aerial(vW.xz,max(length(dFdx(vW.xz)),length(dFdy(vW.xz)))); col=mix(col,ph.rgb,uAerialAmt*ph.a*${kind === 1 ? ".62" : ".92"});`}
        col=mix(col,vec3(.90,.92,.96),uSnow*${kind === 4 || kind === 3 ? ".35" : ".92"}*(.75+.25*vn(vW.xz*.08)));
        col*=1.-.35*uWet;
        diffuseColor.rgb=pow(col,vec3(1.75));`)
      .replace("#include <emissivemap_fragment>", `float fw=pow(1.-abs(normalize(cameraPosition-vW).y),4.); totalEmissiveRadiance+=uSkyCol*uWet*fw*.35;`);
  });
  return m;
}

export function meshMaterial(color: string, glow = 0) {
  const m = new MeshLambertMaterial({ color, side: DoubleSide });
  patch(m, `mesh${glow}`, (s) => {
    s.fragmentShader = `uniform float uNight;\n` + s.fragmentShader.replace("#include <emissivemap_fragment>", `totalEmissiveRadiance+=vec3(1.,.80,.52)*uNight*${glow.toFixed(2)};`);
  });
  return m;
}

export function treeMaterial() {
  const m = new MeshLambertMaterial({ color: 0xffffff });
  patch(m, "tree", (s) => {
    s.vertexShader = `attribute float kind; attribute float trunk; varying float vT; flat varying vec2 vK; varying vec3 vO;\n` + s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n vT=trunk; vK=vec2(kind,fract(instanceMatrix[3].x*.137+instanceMatrix[3].z*.311)); vO=position*3.;`);
    s.fragmentShader = `varying float vT; flat varying vec2 vK; varying vec3 vO; uniform float uLeaf,uFall,uBloom,uGinkgo,uSnow,uNight;\n${HASH}\n` + s.fragmentShader
      .replace("#include <color_fragment>", `vec3 col; float k=vK.x, r=vK.y;
        if(vT>.5) col=vec3(.27,.22,.18);
        else {
          vec3 green=mix(vec3(.20,.33,.13),vec3(.33,.43,.18),r); vec3 fall=r<.4?vec3(.70,.33,.12):r<.7?vec3(.74,.52,.16):vec3(.50,.30,.14);
          float leaf=uLeaf;
          if(k>.5&&k<1.5){ col=mix(vec3(.12,.24,.15),vec3(.17,.29,.17),r); leaf=1.; }
          else if(k>2.5&&k<3.5) col=mix(green,vec3(.93,.76,.16),uGinkgo);
          else if(k>4.5) col=mix(green,mix(vec3(.75,.16,.08),vec3(.85,.40,.10),r),uFall);
          else col=mix(green,fall,uFall);
          if(k>1.5&&k<2.5){ col=mix(col,vec3(.93,.66,.74),uBloom); leaf=max(leaf,uBloom); }
          if(k>3.5&&k<4.5){ col=mix(col,vec3(.93,.92,.88),uBloom); leaf=max(leaf,uBloom); }
          float near=1.-smoothstep(.10,.45,length(fwidth(vO))), tuft=vn(vO.xy*4.+vO.z*3.)*.6+vn(vO.zy*9.+vO.x*7.)*.4, rim=abs(dot(normalize(vNormal),normalize(vViewPosition)));
          if(near>.02&&rim<.42*near*(.35+tuft)) discard;
          col*=mix(1.,.62+.76*tuft,near);
          if(leaf<.98){ float q=h2(floor(vO.xy*9.)+floor(vO.z*9.)*7.); if(q>.3+.7*leaf) discard; col=mix(vec3(.33,.28,.24),col,smoothstep(.1,.6,leaf)); }
          col=mix(col,vec3(.9,.92,.96),uSnow*.45);
        }
        diffuseColor.rgb=pow(col,vec3(1.75));`)
      .replace("#include <emissivemap_fragment>", `totalEmissiveRadiance+=vec3(1.,.7,.4)*diffuseColor.rgb*uNight*.10;`);
  });
  return m;
}

const SHORE = { size: 14000, x: 0, z: 1200 };

export function bakeShore(renderer: WebGLRenderer, water: BufferGeometry) {
  const target = new WebGLRenderTarget(2048, 2048, { format: RedFormat, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  const mask = new Mesh(water, new ShaderMaterial({
    side: DoubleSide, depthTest: false,
    vertexShader: `void main(){ gl_Position=vec4((position.x-${SHORE.x}.)/${SHORE.size / 2}.,(position.z-${SHORE.z}.)/${SHORE.size / 2}.,0.,1.); }`,
    fragmentShader: `void main(){ gl_FragColor=vec4(1.); }`,
  }));
  mask.frustumCulled = false;
  const before = renderer.getRenderTarget(), shadow = renderer.shadowMap.needsUpdate;
  renderer.setRenderTarget(target); renderer.clear(); renderer.render(mask, new Camera()); renderer.setRenderTarget(before);
  renderer.shadowMap.needsUpdate = shadow;
  mask.material.dispose();
  U.uShore.value = target.texture;
}

export function waterMaterial() {
  return new ShaderMaterial({
    uniforms: U, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: `varying vec3 vW; void main(){ vW=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 vW; uniform float uTime,uNight,uSnow; uniform sampler2D uSkyLut,uEnv,uShore; uniform vec2 uSunAz; uniform vec3 uSkyCol,uSunDir,uSunCol,uWind; uniform vec4 uFlow;\n${HASH}\n${SKY_GLSL}
      vec2 rot(vec2 p,float a){ float c=cos(a),s=sin(a); return vec2(c*p.x-s*p.y,s*p.x+c*p.y); }
      float crest(vec2 p,vec2 w,float len,float sp,float bend){ float k=6.2831853/len; float ph=dot(p,w)*k-uTime*sp*k+bend*(vn(p/len*.42)-.5); float s=.5+.5*sin(ph); return s*s*(.35+.65*vn(p/len*.23+7.)); }
      float waves(vec2 p,vec2 w,float chop,float fine){
        float h=crest(p,w,23.,3.6,9.)*.55+crest(p,rot(w,.62),13.,2.8,8.)*.38+crest(p,rot(w,-.85),8.3,2.2,7.)*.26;
        h+=(vn(rot(p,.4)*.55+w*uTime*.7)+.5*vn(rot(p,1.3)*1.35-w*uTime*.9))*.30*fine;
        return h*chop; }
      void main(){
        vec3 v=cameraPosition-vW; float dist=length(v); v/=dist; vec2 p=vW.xz;
        float del=smoothstep(900.,1700.,p.x);
        vec2 flow=mix(uFlow.zw,uFlow.xy,del), q=p-flow*uTime;
        float wind=clamp(uWind.z/18.,0.,1.), chop=mix(.22,1.,wind)*mix(.55,1.25,del);
        vec2 suv=(p-vec2(${SHORE.x}.,${SHORE.z}.))/${SHORE.size}.+.5;
        float s1=textureLod(uShore,suv,1.5).r,s3=textureLod(uShore,suv,3.2).r,s6=textureLod(uShore,suv,6.).r;
        float edge=smoothstep(.52,.98,s1), depth=smoothstep(.5,1.,s3);
        float px=dist*.0009/max(v.y,.08), fine=1.-smoothstep(.5,3.5,px), mid=1.-smoothstep(4.,16.,px);
        float e=max(.45,px*1.2), h=waves(q,uWind.xy,chop,fine);
        vec2 g=vec2(h-waves(q+vec2(e,0.),uWind.xy,chop,fine),h-waves(q+vec2(0.,e),uWind.xy,chop,fine))/e*mix(.12,1.,mid)*mix(.35,1.,depth);
        float gust=vn(rot(q,.3)*vec2(.0045,.0016)+uTime*.006)*.65+vn(rot(q,-.2)*vec2(.013,.0038)-uTime*.01)*.35;
        g*=mix(.45,1.35,gust);
        vec3 n=normalize(vec3(g.x*.85,1.,g.y*.85));
        float rough=chop*(.10+.16*gust), nv=max(dot(n,v),0.);
        float fr=.055+.85*pow(1.-nv,4.6)/(1.+rough*2.5);
        vec3 r=reflect(-v,n); r.y=abs(r.y)+.03+rough*.25; r=normalize(r);
        vec3 rs=mix(skyColor(uSkyLut,uSunAz,r),envColor(uEnv,r,2.5),.45);
        float amb=dot(uSkyCol,vec3(.3,.59,.11)); vec3 light=mix(vec3(amb),uSkyCol,.35)*1.25+uSunCol*max(uSunDir.y,0.)*1.1;
        vec3 mud=mix(vec3(.078,.092,.052),vec3(.060,.084,.066),del), shoal=vec3(.150,.135,.085);
        vec3 body=mix(shoal,mud,depth)*(.84+.32*gust)*(.92+.24*h*mid);
        vec3 c=mix(body*light,rs,fr);
        float low=smoothstep(.0,.25,uSunDir.y+.05);
        vec3 hv=normalize(v+uSunDir); float nh=max(dot(n,hv),0.);
        float wide=mix(26.,70.,low)/(1.+px*.25);
        c+=uSunCol*(pow(nh,520.)*9.*(.4+.6*fine)+pow(nh,wide)*.20*(.5+gust))*(.25+2.2*fr)*(1.-uNight);
        c+=light*smoothstep(.72,1.05,h/max(chop,.01))*mid*wind*.10;
        if(uNight>.02){
          float near=1.-smoothstep(.35,1.,s6), az=atan(v.z,v.x);
          float col=vn(vec2(az*95.,3.))*vn(vec2(az*31.,9.)); col=smoothstep(.22,.75,col);
          float br=.45+.75*smoothstep(.25,.8,vn(vec2(az*160.,dist*.035/(1.+dist*.0009))+n.xz*4.+uTime*.35));
          vec3 lamp=mix(vec3(1.,.60,.27),vec3(1.,.83,.60),vn(vec2(az*47.,21.)));
          c+=lamp*uNight*(near*.055+col*br*(.10+.55*near)*pow(1.-max(v.y,0.),2.8)*.55);
        }
        float lap=smoothstep(.0,.22,edge)*(1.-smoothstep(.22,.75,edge))*(.45+.55*sin(edge*16.-uTime*1.1+vn(p*.08)*7.));
        c+=light*max(lap,0.)*.10; c=mix(body*light*.85,c,smoothstep(0.,.45,edge)*.4+.6);
        c=mix(c,light*vec3(.72,.76,.80)*.62,uSnow*(1.-edge)*.7);
        gl_FragColor=vec4(c,1.); }`,
  });
}
