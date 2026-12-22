import { BackSide, ClampToEdgeWrapping, Color, Data3DTexture, DataTexture, DataUtils, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, PMREMGenerator, RedFormat, RepeatWrapping, RGBAFormat, ShaderMaterial, SphereGeometry, Vector2, Vector3, WebGLRenderTarget, type PerspectiveCamera, type Texture, type WebGLRenderer } from "three";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";

const RAD = Math.PI / 180, LAT = 39.9526 * RAD, LON = -75.1636;
const days = (d: Date) => d.getTime() / 864e5 + 2440587.5 - 2451545;

function local(ra: number, dec: number, d: number) {
  const H = (280.16 + 360.9856235 * d + LON) * RAD - ra;
  const alt = Math.asin(Math.sin(LAT) * Math.sin(dec) + Math.cos(LAT) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(LAT) - Math.tan(dec) * Math.cos(LAT)) + Math.PI;
  return new Vector3(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt));
}
const E = 23.4397 * RAD;
const equ = (l: number, b: number) => ({ ra: Math.atan2(Math.sin(l) * Math.cos(E) - Math.tan(b) * Math.sin(E), Math.cos(l)), dec: Math.asin(Math.sin(b) * Math.cos(E) + Math.cos(b) * Math.sin(E) * Math.sin(l)) });

export function sunDir(t: Date) {
  const d = days(t), M = (357.5291 + 0.98560028 * d) * RAD;
  const l = M + (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 102.9372 + 180) * RAD;
  const q = equ(l, 0);
  return local(q.ra, q.dec, d);
}
export function moonDir(t: Date) {
  const d = days(t), L = (218.316 + 13.176396 * d) * RAD, M = (134.963 + 13.064993 * d) * RAD, F = (93.272 + 13.22935 * d) * RAD;
  const q = equ(L + 6.289 * RAD * Math.sin(M), 5.128 * RAD * Math.sin(F));
  return local(q.ra, q.dec, d);
}

const R0 = 6371, TOP = 100, BR = [5.802e-3, 13.558e-3, 33.1e-3] as const, BO = [0.65e-3, 1.881e-3, 0.085e-3] as const, BM = 3.996e-3;
const NH = 48, NM = 96, LW = 48, LH = 56, G = 0.78;
const horizonMu = (h: number) => -Math.sqrt(Math.max(0, 1 - (R0 / (R0 + h)) ** 2));
const density = (h: number): [number, number, number] => [Math.exp(-h / 8), Math.exp(-h / 1.2), 1.7 * Math.max(0, 1 - Math.abs(h - 25) / 15)];
const exitLength = (r: number, mu: number) => -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + (R0 + TOP) ** 2));

const columns = (() => {
  const t = new Float32Array(NH * NM * 3);
  for (let i = 0; i < NH; i++) for (let j = 0; j < NM; j++) {
    const h = TOP * (i / (NH - 1)) ** 2, r = R0 + h, mh = horizonMu(h), mu = mh + (1 - mh) * (j / (NM - 1)) ** 2, len = exitLength(r, mu);
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) ** 2 * len, b = ((k + 1) / 48) ** 2 * len, s = (a + b) / 2;
      density(Math.max(0, Math.sqrt(r * r + s * s + 2 * r * s * mu) - R0)).forEach((d, c) => { t[3 * (i * NM + j) + c]! += d * (b - a); });
    }
  }
  return t;
})();

function sunlight(h: number, mu: number, haze: number, out: number[]) {
  const mh = horizonMu(h), soft = Math.min(1, Math.max(0, (mu - mh + 0.006) / 0.012));
  if (soft <= 0) { out[0] = out[1] = out[2] = 0; return; }
  const y = Math.sqrt(Math.min(1, h / TOP)) * (NH - 1), x = Math.sqrt(Math.max(0, (mu - mh) / (1 - mh))) * (NM - 1);
  const i = Math.min(NH - 2, Math.floor(y)), j = Math.min(NM - 2, Math.floor(x)), v = y - i, u = x - j;
  const at = (c: number) => { const a = 3 * (i * NM + j) + c, b = a + 3 * NM; return (columns[a]! * (1 - u) + columns[a + 3]! * u) * (1 - v) + (columns[b]! * (1 - u) + columns[b + 3]! * u) * v; };
  const cr = at(0), cm = at(1), co = at(2);
  for (let c = 0; c < 3; c++) out[c] = soft * Math.exp(-(BR[c]! * cr + BM * 1.11 * haze * cm + BO[c]! * co));
}

const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const curve = (stops: [number, number][]) => (x: number) => {
  if (x <= stops[0]![0]) return stops[0]![1];
  for (let i = 1; i < stops.length; i++) if (x <= stops[i]![0]) { const [a, p] = stops[i - 1]!, [b, q] = stops[i]!; return p + ((q - p) * (x - a)) / (b - a); }
  return stops[stops.length - 1]![1];
};
const skyLevel = curve([[-18, 0.0045], [-12, 0.01], [-8, 0.035], [-4, 0.09], [0, 0.155], [6, 0.2], [20, 0.225], [60, 0.235]]);
const smooth = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export type SkyState = { sun: Vector3; moon: Vector3; cloud: number; fog: number; night: number; glow: number };

class Atmosphere {
  data = new Uint16Array(LW * LH * 4);
  texture = new DataTexture(this.data, LW, LH, RGBAFormat, HalfFloatType);
  sunColor = new Color(); zenith = new Color(); horizon = new Color(); mean = new Color();
  constructor() { this.texture.minFilter = this.texture.magFilter = LinearFilter; this.texture.wrapS = this.texture.wrapT = ClampToEdgeWrapping; }
  compute(s: SkyState) {
    const mu = s.sun.y, sh = Math.sqrt(Math.max(0, 1 - mu * mu)), alt = Math.asin(mu) / RAD, haze = 0.9 + s.fog * 5, h0 = 0.25, r0 = R0 + h0;
    const raw = new Float32Array(LW * LH * 3), T = [0, 0, 0], T2 = [0, 0, 0];
    let total = 0, weight = 0;
    for (let y = 0; y < LH; y++) {
      const el = (y / (LH - 1)) ** 2 * (Math.PI / 2) + 0.0008, se = Math.sin(el), ce = Math.cos(el), len = Math.min(exitLength(r0, se), 900);
      for (let x = 0; x < LW; x++) {
        const cg = se * mu + ce * sh * Math.cos((x / (LW - 1)) * Math.PI);
        const pr = 0.0596831 * (1 + cg * cg), pm = (0.1193662 * (1 - G * G) * (1 + cg * cg)) / ((2 + G * G) * (1 + G * G - 2 * G * cg) ** 1.5);
        const od = [0, 0, 0], L = [0, 0, 0];
        for (let k = 0; k < 30; k++) {
          const a = (k / 30) ** 2 * len, b = ((k + 1) / 30) ** 2 * len, d = (a + b) / 2, dl = b - a;
          const r = Math.sqrt(r0 * r0 + d * d + 2 * r0 * d * se), h = Math.max(0, r - R0), [dr, dm, dz] = density(h);
          const ms = (r0 * mu + d * cg) / r;
          sunlight(h, ms, haze, T); sunlight(h, Math.min(1, ms + 0.16), haze, T2);
          for (let c = 0; c < 3; c++) {
            const ext = BR[c]! * dr + BM * 1.11 * haze * dm + BO[c]! * dz, tv = Math.exp(-od[c]! - ext * dl * 0.5);
            const sr = BR[c]! * dr, sm = BM * haze * dm;
            L[c]! += tv * dl * (T[c]! * (sr * pr + sm * pm) + T2[c]! * (sr + sm) * 0.095);
            od[c]! += ext * dl;
          }
        }
        const o = 3 * (y * LW + x), w = ce * el;
        raw[o] = L[0]!; raw[o + 1] = L[1]!; raw[o + 2] = L[2]!;
        total += lum(L[0]!, L[1]!, L[2]!) * w; weight += w;
      }
    }
    const level = skyLevel(alt), k = total > 0 ? (level / (total / weight)) * smooth(alt, -13, -6) : 0, over = smooth(s.cloud, 0.45, 1), murk = Math.min(1, s.fog);
    const dusk = 1 - smooth(alt, -15, -6), grey = level * (1 - 0.3 * over);
    for (const c of [this.mean, this.zenith, this.horizon]) c.setRGB(0, 0, 0);
    const add = (t: Color, c: number[], w: number) => { t.r += c[0]! * w; t.g += c[1]! * w; t.b += c[2]! * w; };
    const tint = [0.94, 1, 1.07], dark = [0.0024, 0.005, 0.0125], warm = [1, 0.66, 0.42], m = Math.min(0.94, over * 0.9 + murk * 0.55);
    for (let y = 0; y < LH; y++) {
      const el = (y / (LH - 1)) ** 2 * (Math.PI / 2), lift = Math.exp(-el * 4.5), city = s.night * (0.003 + 0.016 * lift * (1 + 1.2 * over) + 0.014 * over) * s.glow;
      for (let x = 0; x < LW; x++) {
        const o = 3 * (y * LW + x), c = [raw[o]! * k, raw[o + 1]! * k, raw[o + 2]! * k], g = (grey * 0.75 + lum(c[0]!, c[1]!, c[2]!) * 0.25) * (1 - 0.25 * lift * over), q = 4 * (y * LW + x);
        const l = lum(c[0]!, c[1]!, c[2]!); c[1] = c[1]! * 0.94;
        const far = 0.72 * (1 - smooth(alt, -1, 5)) * smooth(x / (LW - 1), 0.1, 0.5), mauve = [1.08, 0.88, 1.16];
        for (let i = 0; i < 3; i++) c[i] = c[i]! * (1 - far) + l * mauve[i]! * far;
        for (let i = 0; i < 3; i++) { const v = Math.max(0, l + (c[i]! - l) * 1.3); c[i] = v / (1 + v * 0.35); }
        for (let i = 0; i < 3; i++) { c[i] = Math.min(30, c[i]! * (1 - m) + g * tint[i]! * m + dark[i]! * (0.4 + 0.6 * dusk) + city * warm[i]!); this.data[q + i] = DataUtils.toHalfFloat(c[i]!); }
        this.data[q + 3] = 15360;
        add(this.mean, c, (Math.cos(el) * el) / weight);
        if (y === LH - 1) add(this.zenith, c, 1 / LW);
        if (y === 8) add(this.horizon, c, 1 / LW);
      }
    }
    this.texture.needsUpdate = true;
    sunlight(h0, Math.max(mu, 0.012), haze * 0.7, T);
    const mx = Math.max(T[0]!, T[1]!, T[2]!, 1e-5);
    this.sunColor.setRGB((T[0]! / mx) ** 0.72, (T[1]! / mx) ** 0.72, (T[2]! / mx) ** 0.72);
  }
}

export const SKY_GLSL = `
vec3 skyColor(sampler2D lut,vec2 az,vec3 d){
  float e=asin(clamp(d.y,0.,1.)); vec2 p=d.xz/max(length(d.xz),1e-5);
  float u=acos(clamp(dot(p,az),-1.,1.))/3.14159265, v=sqrt(e/1.5707963);
  vec2 s=vec2(${LW}.,${LH}.); return textureLod(lut,(vec2(u,v)*(s-1.)+.5)/s,0.).rgb;
}
vec3 envColor(sampler2D env,vec3 d,float lod){ return textureLod(env,vec2(atan(d.z,d.x)*.15915494+.5,asin(clamp(d.y,-1.,1.))*.31830989+.5),lod).rgb; }
`;

function noiseVolume() {
  const N = 64, P = 5, d = new Uint8Array(N * N * N);
  let seed = 1234567;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const lattice = (p: number) => new Float32Array(p * p * p).map(rnd);
  const value = (a: Float32Array, p: number, x: number, y: number, z: number) => {
    const X = (x / N) * p, Y = (y / N) * p, Z = (z / N) * p, i = Math.floor(X), j = Math.floor(Y), k = Math.floor(Z), f = (t: number) => t * t * (3 - 2 * t), u = f(X - i), v = f(Y - j), w = f(Z - k);
    const g = (q: number, r: number, s: number) => a[((i + q) % p) + p * ((j + r) % p) + p * p * ((k + s) % p)]!;
    const l = (q: number, r: number, t: number) => q + (r - q) * t;
    return l(l(l(g(0, 0, 0), g(1, 0, 0), u), l(g(0, 1, 0), g(1, 1, 0), u), v), l(l(g(0, 0, 1), g(1, 0, 1), u), l(g(0, 1, 1), g(1, 1, 1), u), v), w);
  };
  const px = lattice(P), py = lattice(P), pz = lattice(P), v1 = lattice(4), v2 = lattice(9), v3 = lattice(19);
  const worley = (x: number, y: number, z: number) => {
    const X = (x / N) * P, Y = (y / N) * P, Z = (z / N) * P, i = Math.floor(X), j = Math.floor(Y), k = Math.floor(Z);
    let best = 9;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) {
      const q = ((i + a + P) % P) + P * ((j + b + P) % P) + P * P * ((k + c + P) % P);
      best = Math.min(best, (i + a + px[q]! - X) ** 2 + (j + b + py[q]! - Y) ** 2 + (k + c + pz[q]! - Z) ** 2);
    }
    return 1 - Math.min(1, Math.sqrt(best));
  };
  for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) d[o++] = 255 * Math.min(1, 0.36 * value(v1, 4, x, y, z) + 0.42 * worley(x, y, z) + 0.2 * value(v2, 9, x, y, z) + 0.12 * value(v3, 19, x, y, z));
  const t = new Data3DTexture(d, N, N, N);
  t.format = RedFormat; t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = t.wrapR = RepeatWrapping; t.needsUpdate = true;
  return t;
}

const QUAD = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,1.,1.); }`;

export function createSky(renderer: WebGLRenderer) {
  const atmosphere = new Atmosphere();
  const uniforms = {
    uSkyLut: { value: atmosphere.texture as Texture }, uSunAz: { value: new Vector2(1, 0) }, uSun: { value: new Vector3(0, 1, 0) }, uMoon: { value: new Vector3() }, uSunCol: { value: new Color() }, uAmb: { value: new Color() }, uCloud: { value: 0 }, uNight: { value: 0 }, uDay: { value: 1 }, uTime: { value: 0 }, uFogAmt: { value: 0 }, uGlow: { value: 1 },
    uNoise: { value: noiseVolume() }, uInv: { value: new Matrix4() }, uWorld: { value: new Matrix4() }, uRes: { value: new Vector2(1, 1) },
  };
  const cloudTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  const cloudQuad = new FullScreenQuad(new ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false, vertexShader: QUAD,
    fragmentShader: `precision highp sampler3D; varying vec2 vUv; uniform mat4 uInv,uWorld; uniform sampler3D uNoise; uniform sampler2D uSkyLut; uniform vec2 uSunAz; uniform vec3 uSun,uSunCol,uAmb; uniform float uCloud,uTime,uDay,uNight,uFogAmt,uGlow;
      ${SKY_GLSL}
      const float B=2.2, T=3.7;
      float dens(vec3 p,bool fine){
        float h=(p.y-B)/(T-B); if(h<0.||h>1.) return 0.;
        vec3 q=p+vec3(uTime*.012,0.,uTime*.005);
        float big=texture(uNoise,vec3(q.xz*.031,.37)).r*.62+texture(uNoise,vec3(q.zx*.083,.71)).r*.38;
        float cov=mix(-.02,.62,pow(uCloud,.8))+max(0.,uCloud-.75)*.9;
        float shape=smoothstep(0.,.12,h)*mix(1.,smoothstep(1.,.25,h),.85);
        float d=smoothstep(.72-cov,.98-cov*.72,big+.10*(1.-h))*shape;
        if(d<=0.) return 0.;
        d-=(1.-texture(uNoise,q*.21).r)*.55*(1.-uCloud*.35);
        if(fine) d-=(1.-texture(uNoise,q*.83).r)*.22;
        return clamp(d*2.6,0.,1.);
      }
      void main(){
        vec4 v=uInv*vec4(vUv*2.-1.,1.,1.); vec3 d=normalize(mat3(uWorld)*(v.xyz/v.w)); gl_FragColor=vec4(0.);
        if(d.y<.012||uCloud<.015) return;
        vec3 o=vec3(uWorld[3].x,min(uWorld[3].y,1500.),uWorld[3].z)*.001;
        float t0=(B-o.y)/d.y,t1=min((T-o.y)/d.y,t0+9.); if(t0>95.) return;
        const int N=30; float dt=(t1-t0)/float(N);
        float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
        float mu=dot(d,uSun), ph=mix(.42,1.,pow(max(mu,0.),3.))+1.7*pow(max(mu,0.),24.);
        vec3 L=normalize(vec3(uSun.x,max(uSun.y,.05),uSun.z)), c=vec3(0.); float tr=1., t=t0+dt*j;
        for(int i=0;i<N;i++){
          vec3 p=o+d*t; float k=dens(p,true);
          if(k>.003){
            float s=0.; for(int m=1;m<=4;m++) s+=dens(p+L*.05*float(m*m),false)*float(m);
            float lit=exp(-s*.62)*.75+exp(-s*.16)*.25, h=(p.y-B)/(T-B);
            vec3 e=uSunCol*uDay*lit*ph*(1.-exp(-k*5.)*.45)*1.25*(1.-uCloud*uCloud*.72)+mix(uAmb,vec3(dot(uAmb,vec3(.3,.59,.11))),.55)*mix(.75,1.5,h)+vec3(1.,.64,.38)*uNight*uGlow*.034*(1.2-h);
            float a=1.-exp(-k*dt*9.); c+=tr*a*e; tr*=1.-a; if(tr<.02) break;
          }
          t+=dt;
        }
        float f=exp(-t0*(.030+uFogAmt*.2)), a=1.-tr, edge=smoothstep(.012,.05,d.y);
        gl_FragColor=vec4(mix(skyColor(uSkyLut,uSunAz,d)*a,c,f),a)*edge;
      }`,
  }));
  const mesh = new Mesh(new SphereGeometry(1, 48, 24), new ShaderMaterial({
    side: BackSide, depthWrite: false, depthTest: false, uniforms: { ...uniforms, tCloud: { value: cloudTarget.texture } },
    vertexShader: `varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position*1000.,1.); }`,
    fragmentShader: `varying vec3 vD; uniform sampler2D uSkyLut,tCloud; uniform vec2 uSunAz,uRes; uniform vec3 uSun,uMoon,uSunCol; uniform float uCloud,uNight,uDay,uFogAmt;
      ${SKY_GLSL}
      float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      void main(){
        vec3 d=normalize(vD); vec3 c=skyColor(uSkyLut,uSunAz,d); float up=smoothstep(-.002,.004,d.y), veil=(1.-uFogAmt)*(1.-smoothstep(.7,1.,uCloud));
        float r=acos(clamp(dot(d,uSun),-1.,1.))/.0062;
        if(r<1.15) c+=uSunCol*mix(9.,34.,uDay)*sqrt(max(0.,1.-.65*r*r))*(1.-smoothstep(.92,1.08,r))*veil*up;
        c+=uSunCol*(exp(-r*.16)*.55+exp(-r*.035)*.10)*uDay*veil*up;
        if(uNight>.05&&d.y>0.){
          vec2 g=d.xz/(1.+d.y)*170.,id=floor(g); float q=h(id); vec2 o=fract(g)-.5-.5*(vec2(h(id+3.),h(id+7.))-.5);
          c+=mix(vec3(1.,.82,.66),vec3(.72,.84,1.),h(id+11.))*step(.965,q)*smoothstep(.10,.0,length(o))*pow((q-.965)/.035,3.)*1.1*uNight*veil*smoothstep(.04,.45,d.y);
        }
        vec3 mx=normalize(cross(vec3(0.,1.,0.),uMoon)),my=cross(uMoon,mx); vec2 m=vec2(dot(d,mx),dot(d,my))/.0095; float mr=length(m);
        if(dot(d,uMoon)>0.){
          float lit=0.; if(mr<1.05){ vec3 nn=normalize(mx*m.x+my*m.y-uMoon*sqrt(max(0.,1.-mr*mr))); lit=smoothstep(-.04,.22,dot(nn,uSun)); }
          float sf=.62+.38*smoothstep(.25,.7,n(m*2.3+5.)*.7+n(m*5.+2.)*.3);
          c+=vec3(1.,.95,.86)*lit*sf*(1.-smoothstep(.95,1.04,mr))*mix(.35,1.5,uNight)*veil*up;
          c+=vec3(.75,.82,1.)*exp(-mr*.22)*.030*uNight*max(0.,.5-.5*dot(uSun,uMoon))*veil*up;
        }
        vec4 k=texture2D(tCloud,gl_FragCoord.xy/uRes); c=c*(1.-k.a)+k.rgb;
        gl_FragColor=vec4(c+(h(gl_FragCoord.xy)-.5)*.0015,1.);
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = -10;

  const env = new WebGLRenderTarget(256, 128, { type: HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  env.texture.wrapS = RepeatWrapping;
  const envQuad = new FullScreenQuad(new ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false, vertexShader: QUAD,
    fragmentShader: `precision highp sampler3D; varying vec2 vUv; uniform sampler2D uSkyLut; uniform sampler3D uNoise; uniform vec2 uSunAz; uniform vec3 uSun,uSunCol,uAmb; uniform float uCloud,uDay,uNight;
      ${SKY_GLSL}
      void main(){ float a=(vUv.x-.5)*6.2831853,e=(vUv.y-.5)*3.1415927; vec3 d=vec3(cos(a)*cos(e),sin(e),sin(a)*cos(e)); vec3 c=skyColor(uSkyLut,uSunAz,d);
        if(d.y>0.){ vec2 p=d.xz/(d.y+.18)*.09; float f=texture(uNoise,vec3(p,.4)).r*.6+texture(uNoise,vec3(p*2.7,.7)).r*.4; float k=smoothstep(.75-uCloud*.6,.95-uCloud*.5,f)*smoothstep(.02,.2,d.y); c=mix(c,uSunCol*uDay*.55*(1.-uCloud*.7)+uAmb*.8,k*.8); c+=uSunCol*uDay*pow(max(dot(d,uSun),0.),500.)*9.*(1.-uCloud); }
        else c=mix(c*.55,uAmb*.34+uSunCol*uDay*max(uSun.y,0.)*.16+vec3(1.,.66,.38)*uNight*.05,smoothstep(0.,-.16,d.y));
        gl_FragColor=vec4(c,1.); }`,
  }));
  const pmrem = new PMREMGenerator(renderer);
  let filtered: WebGLRenderTarget | null = null, lastKey = "";

  return {
    mesh, uniforms, atmosphere, env: env.texture as Texture,
    get environment() { return filtered?.texture ?? null; },
    setState(s: SkyState) {
      uniforms.uSun.value.copy(s.sun); uniforms.uMoon.value.copy(s.moon); uniforms.uCloud.value = s.cloud; uniforms.uNight.value = s.night; uniforms.uFogAmt.value = s.fog; uniforms.uGlow.value = s.glow;
      uniforms.uSunAz.value.set(s.sun.x, s.sun.z).normalize();
      const key = [s.sun.x * 450, s.sun.y * 450, s.sun.z * 450, s.cloud * 40, s.fog * 40, s.glow * 10].map(Math.round).join();
      if (key === lastKey) return false;
      lastKey = key;
      atmosphere.compute(s);
      uniforms.uDay.value = smooth(Math.asin(s.sun.y) / RAD, -3.5, 3); uniforms.uSunCol.value.copy(atmosphere.sunColor); uniforms.uAmb.value.copy(atmosphere.mean);
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(env); envQuad.render(renderer);
      const old = filtered; filtered = pmrem.fromEquirectangular(env.texture); old?.dispose();
      renderer.setRenderTarget(before);
      return true;
    },
    renderClouds(camera: PerspectiveCamera, dt: number, wind: number) {
      uniforms.uTime.value += dt * (0.6 + wind * 0.22);
      const size = renderer.getDrawingBufferSize(uniforms.uRes.value), w = Math.ceil(size.x / 3), h = Math.ceil(size.y / 3);
      if (cloudTarget.width !== w || cloudTarget.height !== h) cloudTarget.setSize(w, h);
      camera.updateMatrixWorld();
      uniforms.uInv.value.copy(camera.projectionMatrixInverse); uniforms.uWorld.value.copy(camera.matrixWorld);
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(cloudTarget); cloudQuad.render(renderer); renderer.setRenderTarget(before);
    },
  };
}
export type Sky = ReturnType<typeof createSky>;

export class AtmospherePass extends Pass {
  private ao = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  private shared = { tDepth: { value: null as Texture | null }, uInv: { value: new Matrix4() }, uProj: { value: new Matrix4() }, uPx: { value: new Vector2() } };
  readonly uniforms;
  private aoQuad: FullScreenQuad;
  private quad: FullScreenQuad;
  private camera: PerspectiveCamera;
  constructor(camera: PerspectiveCamera, sky: Sky, fogD: { value: number }) {
    super();
    this.camera = camera;
    this.aoQuad = new FullScreenQuad(new ShaderMaterial({
      uniforms: this.shared, depthTest: false, depthWrite: false, vertexShader: QUAD,
      fragmentShader: `varying vec2 vUv; uniform highp sampler2D tDepth; uniform mat4 uInv,uProj; uniform vec2 uPx;
        vec3 P(vec2 u){ vec4 v=uInv*vec4(vec3(u,textureLod(tDepth,u,0.).r)*2.-1.,1.); return v.xyz/v.w; }
        void main(){ if(textureLod(tDepth,vUv,0.).r>=1.){ gl_FragColor=vec4(1.); return; }
          vec3 p=P(vUv),l=P(vUv-vec2(uPx.x,0.)),r=P(vUv+vec2(uPx.x,0.)),b=P(vUv-vec2(0.,uPx.y)),t=P(vUv+vec2(0.,uPx.y));
          vec3 dx=abs(l.z-p.z)<abs(r.z-p.z)?p-l:r-p, dy=abs(b.z-p.z)<abs(t.z-p.z)?p-b:t-p; vec3 n=normalize(cross(dx,dy)); float z=-p.z;
          float R=clamp(z*.022,5.,45.); vec2 rad=min(R*vec2(uProj[0][0],uProj[1][1])*.5/z,vec2(.12));
          float a=6.2831853*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))), s=0.;
          for(int i=0;i<12;i++){ float k=(float(i)+.5)/12., g=a+float(i)*2.3999632; vec3 v=P(vUv+vec2(cos(g),sin(g))*rad*sqrt(k))-p; float vv=dot(v,v); s+=max(0.,dot(v,n)-.0016*z-.12)/sqrt(vv+.4)*(1.-smoothstep(0.,R*R*2.2,vv)); }
          gl_FragColor=vec4(clamp(1.-s/12.*1.75,0.,1.)); }`,
    }));
    this.uniforms = { ...this.shared, tDiffuse: { value: null as Texture | null }, tAO: { value: this.ao.texture as Texture }, uWorld: { value: new Matrix4() }, uFogD: fogD, uAO: { value: 1 }, uHaze: { value: 0.000018 }, uSkyLut: sky.uniforms.uSkyLut, uSunAz: sky.uniforms.uSunAz };
    this.quad = new FullScreenQuad(new ShaderMaterial({
      uniforms: this.uniforms, depthTest: false, depthWrite: false, vertexShader: QUAD,
      fragmentShader: `varying vec2 vUv; uniform highp sampler2D tDepth; uniform sampler2D tDiffuse,tAO,uSkyLut; uniform mat4 uInv,uWorld; uniform vec2 uPx,uSunAz; uniform float uFogD,uAO,uHaze;
        ${SKY_GLSL}
        float Z(vec2 u){ vec4 v=uInv*vec4(0.,0.,textureLod(tDepth,u,0.).r*2.-1.,1.); return -v.z/v.w; }
        void main(){ vec4 c=texture2D(tDiffuse,vUv); float dp=textureLod(tDepth,vUv,0.).r;
          if(dp>=1.){ vec4 f=uInv*vec4(vUv*2.-1.,1.,1.); vec3 dir=normalize(mat3(uWorld)*f.xyz); if(dir.y<0.) c.rgb=skyColor(uSkyLut,uSunAz,dir); }
          if(dp<1.){ vec4 v=uInv*vec4(vec3(vUv,dp)*2.-1.,1.); vec3 p=v.xyz/v.w; float z=-p.z,s=0.,w=0.;
            for(int y=-1;y<=2;y++) for(int x=-1;x<=2;x++){ vec2 u=vUv+(vec2(float(x),float(y))-.5)*uPx; float k=exp(-abs(Z(u)-z)/(z*.012+.6)); s+=textureLod(tAO,u,0.).r*k; w+=k; }
            float d=length(p); c.rgb*=mix(1.,w>.001?s/w:1.,uAO*exp(-d*.00013));
            vec3 dir=normalize(mat3(uWorld)*p), sky=skyColor(uSkyLut,uSunAz,dir);
            vec3 ext=exp(-d*uHaze*vec3(.75,1.,1.5)-d*d*uFogD*uFogD); c.rgb=c.rgb*ext+sky*(1.-ext); }
          gl_FragColor=c; }`,
    }));
  }
  override setSize(w: number, h: number) { this.ao.setSize(Math.ceil(w / 2), Math.ceil(h / 2)); this.shared.uPx.value.set(2 / w, 2 / h); }
  override render(renderer: WebGLRenderer, write: WebGLRenderTarget, read: WebGLRenderTarget) {
    this.shared.tDepth.value = read.depthTexture; this.shared.uInv.value.copy(this.camera.projectionMatrixInverse); this.shared.uProj.value.copy(this.camera.projectionMatrix);
    this.uniforms.tDiffuse.value = read.texture; this.uniforms.uWorld.value.copy(this.camera.matrixWorld);
    renderer.setRenderTarget(this.ao); this.aoQuad.render(renderer);
    renderer.setRenderTarget(this.renderToScreen ? null : write); this.quad.render(renderer);
  }
}
