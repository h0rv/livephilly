import { Box3, Frustum, Matrix4, type PerspectiveCamera, BufferAttribute, BufferGeometry, ExternalTexture, Group, Mesh, ShaderMaterial, Sphere, Vector3, Vector4, type WebGLRenderer } from "three";
import { CITYMAP_GLSL } from "./citymap";
import { SKY_GLSL } from "./sky";
import { HASH, U } from "./materials";
import type { Pack, Tile } from "./tile.worker";
import { prefetchCity } from "./tileCache";
import { compact, safeMode } from "./device";
import { MiB, selectTiles, texturePixels, tileBytes } from "./mobileTiles";

const TIERS = ["far", "near", "fine", "ultra"] as const, REACH = [Infinity, 1500, 560, 190];
type Spec = { key: string; ring?: boolean } & { [K in (typeof TIERS)[number]]?: Pack | null };
type Index = { directory?: string; ground: number; credits: string[]; chunks: Spec[] };
type Shown = { tier: number; group: Group; fade: { value: number }; free(): void };
type Chunk = { spec: Spec; bounds: Pack["bounds"]; have: Shown[]; busy: boolean; box: Box3; reserved: number; seen: number; retry: number; errors: number };

const gap = (b: Pack["bounds"], x: number, z: number) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3]));

const vertexShader = `attribute vec4 spot; uniform sampler2D uHeights; uniform vec4 uHeightAt; uniform vec2 uCenter; uniform float uRise; varying vec3 vP; varying vec2 vUv; flat varying float vLayer;
  void main(){ vP=(modelMatrix*vec4(spot.xyz,1.)).xyz; vUv=uv; vLayer=spot.w;
    if(uRise<2e4){ float d=distance(vP.xz,uCenter), k=clamp((uRise-d)/900.,0.,1.), g=textureLod(uHeights,(vP.xz-uHeightAt.xy)*uHeightAt.zw,0.).r; k=1.-pow(1.-k,3.); if(vP.y>g) vP.y=g+(vP.y-g)*k; }
    gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`;
const fragmentShader = `precision highp sampler2DArray; uniform sampler2DArray uTiles; uniform float uFade,uRise; uniform vec2 uCenter; uniform vec4 uSee; varying vec3 vP; varying vec2 vUv; flat varying float vLayer;
  uniform float uWet,uNight,uLit,uSnow,uLeaf,uFall,uTime; uniform vec3 uSunDir,uSunCol,uSkyCol,uWind; uniform vec4 uFlow; uniform sampler2D uSkyLut; uniform vec2 uSunAz;\n${HASH}\n${SKY_GLSL}\n${CITYMAP_GLSL}
      float lumOf(vec3 c){ return dot(c,vec3(.3,.59,.11)); }
      float swell(vec2 p,float t){ return vn(p*.11+t*.35)*.55+vn(p*.31-t*.5)*.3+vn(p*vec2(.9,.7)+t*.8)*.15; }
  void main(){
      float grain=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
      float front=uRise-distance(vP.xz,uCenter); if(front<0.) discard;
      if(uFade<1.&&(uFade>=0.?grain>uFade:grain<=-uFade)) discard;
      if(uSee.w>0.&&vP.y>uSee.y+3.5){ vec3 to=uSee.xyz-cameraPosition; float u=dot(vP-cameraPosition,to)/dot(to,to); if(u<.97&&length(vP-cameraPosition-to*clamp(u,0.,1.))<mix(7.8,8.2,grain)*uSee.w) discard; }
      vec3 n=normalize(cross(dFdx(vP),dFdy(vP))); vec3 eye=cameraPosition-vP; float dist=length(eye); eye/=dist; if(dot(n,eye)<0.) n=-n;
      vec3 at=vec3(vUv,vLayer), tex=texture(uTiles,at,-.3).rgb; float lum=lumOf(tex), sunny=max(dot(n,uSunDir),0.), up=above(vP), px=length(fwidth(vP));
      vec4 city=texture2D(uMap,mapUv(vP.xz)); float river0=riverAt(vP.xz), level=n.y; if(beyond(vP.xz)){ city.r=river0; up=mix(up,max(0.,vP.y+11.2)*.55,river0); level=max(level,step(vP.y,-8.)*step(.9,river0)); }
      float lake=smoothstep(.4,.6,lakeAt(vP.xz)); city.r=max(city.r,lake); up=mix(up,0.,lake);
      vec3 soft=textureLod(uTiles,at,2.5).rgb; float sl=lumOf(soft)+.004;
      float green=max(smoothstep(.02,.22,(soft.g-max(soft.r,soft.b))/sl),smoothstep(-.02,.07,(soft.g-soft.r)/sl)*smoothstep(.12,.38,(soft.g-soft.b)/sl)), brown=smoothstep(.0,.25,(soft.r-soft.b)/sl)*(1.-smoothstep(.35,.62,(soft.r-soft.g)/sl))*(1.-smoothstep(.12,.30,sl));
      float woods=max(city.b,city.g)*smoothstep(1.5,4.,up)*(1.-smoothstep(24.,34.,up));
      float leafy=clamp(green*mix(.75,1.,woods)+brown*woods,0.,1.)*(1.-city.r), tall=smoothstep(1.5,4.,up), who=vn(vP.xz*.07);
      vec3 summer=mix(vec3(.62,1.16,.34),vec3(.80,1.22,.40),who), autumn=who<.45?vec3(1.75,.82,.30):vec3(1.55,1.02,.30), bare=vec3(1.12,.99,.80);
      vec3 crown=mix(mix(bare,summer,uLeaf),autumn,uFall*uLeaf), lawn=mix(vec3(1.14,1.0,.66),vec3(.76,1.17,.42),smoothstep(-.4,.7,uLeaf));
      tex=mix(tex,(lum*.72+.018)*mix(lawn,crown,tall),leafy*.88);
      tex*=1.-.47*smoothstep(.32,.95,lum); tex*=1.-uWet*.38*smoothstep(-.1,.7,n.y);
      tex=mix(tex,vec3(.80,.84,.90),uSnow*smoothstep(.45,.85,n.y)*.85);
      float high=smoothstep(.02,.42,uSunDir.y);
      vec3 sunk=mix(uSunCol,vec3(lumOf(uSunCol)),.38), skyk=mix(uSkyCol,vec3(lumOf(uSkyCol))*vec3(.94,.99,1.10),.42);
      vec3 low=skyk*(.55+.35*n.y)+sunk*sunny*1.05+vec3(.012,.015,.026);
      vec3 noon=vec3(1.)*mix(.72,1.,clamp(dot(uSunCol,vec3(.33))*1.4,0.,1.));
      vec3 c=tex*mix(low,noon,high); c+=uSkyCol*uWet*smoothstep(.75,.98,n.y)*(1.-smoothstep(1.,5.,up))*(.04+.5*pow(1.-max(dot(n,eye),0.),3.));
      if(uNight>.01){
        float lamp=city.a, wide=textureLod(uMap,mapUv(vP.xz),3.).a, east=smoothstep(2500.,2700.,vP.x);
        lamp=max(lamp,east*.28*vn(vP.xz*.03)); wide=max(wide,east*.2);
        float wall=1.-smoothstep(.25,.6,abs(n.y));
        c=mix(c,vec3(lumOf(c)),uNight*.35); c+=pow(mix(vec3(lum),tex,.75)+.004,vec3(.78))*uNight*uNight*uNight*vec3(.098,.112,.150)*(.72+.38*n.y+.16*dot(n,vec3(.55,0.,.45)));
        float glow=lamp*2.3*exp(-max(up,0.)*.13)+wide*.55*exp(-max(up,0.)*.035); glow=1.05*(1.-exp(-glow*.95));
        c+=(tex/(1.+.9*lum)+.012)*vec3(1.,.60,.29)*uNight*glow;
        float body=lumOf(textureLod(uTiles,at,3.).rgb)+.01, broad=lumOf(textureLod(uTiles,at,5.).rgb)+.01, pit=smoothstep(.12,.66,(body-lum)/body)*smoothstep(.35,.8,body/broad);
        float walls=1.-smoothstep(.2,.5,abs(n.y)), tower=smoothstep(40.,110.,up);
        float awake=smoothstep(.35,.75,vn(vP.xz*.021+4.)*.6+vn(vec2(vP.x+vP.z,vP.y*1.6)*.06)*.4);
        vec3 warm=mix(vec3(1.,.58,.28),vec3(1.,.82,.60),vn(vP.xz*.021+15.));
        c+=warm*pit*awake*(.09+.44*tower)*${compact ? ".45" : "1."}*mix(.4,1.,uLit)*uNight*uNight*walls*smoothstep(2.,8.,up)*(1.-leafy)*(1.-city.r);
        float canyon=smoothstep(0.,26.,up); c*=mix(1.,mix(.82,1.,canyon),uNight*(1.-smoothstep(0.,.25,lamp+wide))*.8);
        c*=mix(1.,.72,uNight*smoothstep(.6,.95,n.y)*smoothstep(4.,9.,up));
      }
      float wet=smoothstep(.55,.95,city.r)*(1.-smoothstep(2.2,4.5,up))*smoothstep(.55,.85,level);
      if(wet>.01){
        vec2 flow=mix(uFlow.zw,uFlow.xy,smoothstep(900.,1700.,vP.x)), w=vP.xz-flow*uTime*2.; float fine=1.-smoothstep(1.5,9.,px), e=.7+px;
        float h=swell(w,uTime), chop=(.5+uWind.z*.07)*mix(.10,1.,fine);
        vec3 wn=normalize(vec3((h-swell(w+vec2(e,0.),uTime))/e*chop,1.,(h-swell(w+vec2(0.,e),uTime))/e*chop));
        float fr=.10+.78*pow(1.-max(dot(wn,eye),0.),4.), calm=vn(w*vec2(.004,.0016)); vec3 lit=mix(low,noon,high);
        vec3 river=mix(vec3(.066,.092,.082),vec3(.052,.086,.096),smoothstep(900.,1700.,vP.x))*(.85+.3*calm)*lit;
        vec3 up2=reflect(-eye,wn); up2.y=abs(up2.y)+.02; river=mix(river,mix(skyColor(uSkyLut,uSunAz,normalize(up2)),uSkyCol,.25)*(.85+.3*h),clamp(fr*(.8+.35*calm),0.,1.));
        river+=uSunCol*pow(max(dot(reflect(-eye,wn),uSunDir),0.),mix(40.,220.,fine))*.9;
        vec2 toward=normalize(-eye.xz+1e-4); float shine=0.; for(int k=1;k<5;k++) shine+=textureLod(uMap,mapUv(vP.xz+toward*float(k*k)*16.+wn.xz*40.),3.+float(k)*.4).a/float(k+1);
        river+=vec3(1.,.62,.32)*shine*uNight*(.10+fr)*(.55+.9*h)*.55;
        c=mix(c,river,wet);
      }
      c+=vec3(1.,.70,.30)*.55*exp(-front*.012);
      gl_FragColor=vec4(c,1.);
  }`;

export async function photoCity(renderer: WebGLRenderer) {
  const head = await fetch("/photo/city.json");
  if (!head.ok || !head.headers.get("content-type")?.includes("json")) throw new Error("Missing photo/city.json");
  const index = (await head.json()) as Index, group = new Group(), gl = renderer.getContext() as WebGL2RenderingContext;
  const chunks: Chunk[] = index.chunks.filter(spec => spec.far ?? spec.near).map(spec => {
    const bounds = (spec.near ?? spec.far)!.bounds, box = new Box3();
    for (const tier of TIERS) {
      const b = spec[tier]?.bounds;
      if (!b) continue;
      box.expandByPoint(new Vector3(b[0], -100, b[1]));
      box.expandByPoint(new Vector3(b[2], 450, b[3]));
    }
    // A margin starts loading adjacent blocks before they enter the viewport.
    box.expandByVector(new Vector3(150, 0, 150));
    return { spec, bounds, box, have: [], busy: false, reserved: 0, seen: 0, retry: 0, errors: 0 };
  });
  const frustum = new Frustum(), viewProjection = new Matrix4();
  let preload: ReturnType<typeof prefetchCity> | undefined;
  const memory = compact ? { limit: (safeMode ? 32 : 96) * MiB, reserved: 0, peak: 0 } : null;
  const workers = Array.from({ length: compact ? (safeMode ? 1 : 2) : Math.min(5, Math.max(2, navigator.hardwareConcurrency - 3)) }, () => new Worker(new URL("./tile.worker.ts", import.meta.url), { type: "module" }));
  const waiting = new Map<number, (t: Tile) => void>(), jobs: { run(): void; cost: number }[] = [];
  for (const w of workers) w.onmessage = (e: MessageEvent<Tile>) => { waiting.get(e.data.id)?.(e.data); waiting.delete(e.data.id); };
  let next = 0, busy = 0, detailed = 0, first = true;
  const read = (pack: Pack, tier: number) => new Promise<Tile>((ok) => {
    const id = next++;
    waiting.set(id, ok);
    workers[id % workers.length]!.postMessage({ id, pack, directory: index.directory ?? "city", pixelLimit: compact ? texturePixels(tier, safeMode) : 0 });
  });
  const job = (f: () => void, cost = 0) => new Promise<void>((ok) => { jobs.push({ run() { f(); ok(); }, cost }); });
  const see = new Vector4();
  const store = [[gl.UNPACK_FLIP_Y_WEBGL, false], [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false], [gl.UNPACK_ALIGNMENT, 4], [gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE], [gl.UNPACK_ROW_LENGTH, 0]] as const;
  const state = renderer.state as unknown as { pixelStorei(name: number, value: number | boolean): void };
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");

  async function build(pack: Pack, tier: number): Promise<Shown> {
    const tile = await read(pack, tier);
    if (tile.error) throw new Error(tile.error);
    const g = new Group(), fade = { value: 0 }, textures: WebGLTexture[] = [], meshes: Mesh<BufferGeometry, ShaderMaterial>[] = [];
    for (const p of tile.parts) {
      const t = gl.createTexture()!, T = gl.TEXTURE_2D_ARRAY, bind = () => { renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(T, t); };
      textures.push(t);
      void job(() => {
        bind(); gl.texStorage3D(T, Math.floor(Math.log2(Math.max(p.w, p.h))) + 1, gl.SRGB8_ALPHA8, p.w, p.h, p.images.length);
        gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        if (aniso) gl.texParameterf(T, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      });
      for (const [layer, image] of p.images.entries()) void job(() => {
        bind(); store.forEach(([k, v]) => state.pixelStorei(k, v));
        gl.texSubImage3D(T, 0, 0, 0, layer, p.w, p.h, 1, gl.RGBA, gl.UNSIGNED_BYTE, image);
      }, 1);
      await job(() => { bind(); gl.generateMipmap(T); }, 1);
      const b = new BufferGeometry();
      b.setAttribute("spot", new BufferAttribute(p.position, 4)); b.setAttribute("uv", new BufferAttribute(p.uv, 2, true)); b.setIndex(new BufferAttribute(p.index, 1));
      b.boundingSphere = new Sphere(new Vector3(), tile.radius / tile.scale);
      for (const a of [b.getAttribute("spot"), b.getAttribute("uv"), b.index!] as BufferAttribute[]) a.onUpload(function (this: BufferAttribute) { this.array = new Int16Array(0); });
      const m = new Mesh(b, new ShaderMaterial({ uniforms: { ...U, uTiles: { value: new ExternalTexture(t) }, uFade: fade, uSee: { value: see } }, vertexShader, fragmentShader }));
      m.position.set(tile.origin[0], tile.origin[1] - index.ground, tile.origin[2]); m.scale.setScalar(tile.scale); m.updateMatrix(); m.matrixAutoUpdate = false;
      meshes.push(m); await job(() => { if (!g.parent) group.add(g); g.add(m); }, 1);
    }
    return { tier, group: g, fade, free() { g.removeFromParent(); for (const m of meshes) { m.geometry.dispose(); m.material.dispose(); } for (const t of textures) gl.deleteTexture(t); } };
  }

  function pick(c: Chunk, d: number) {
    const now = c.have.at(-1)?.tier ?? -1;
    let want = 0;
    for (let i = 1; i < TIERS.length; i++) if (c.spec[TIERS[i]!] && (d < REACH[i]! * (now >= i ? 1.3 : 1) || (!want && !c.spec.far))) want = i;
    return want;
  }
  const lastFocus = new Vector3(Infinity, 0, 0);
  let restingSince = 0;
  function look(camera: PerspectiveCamera, focus: Vector3, destination: Vector3 | undefined, ahead?: { x: number; z: number }) {
    const eye = camera.position, now = performance.now();
    if (!compact && !preload && index.directory === "packed") {
      const distance = (p: Pack) => gap(p.bounds, focus.x, focus.z);
      preload = prefetchCity(TIERS.map(tier => chunks.flatMap(({ spec }) => spec[tier] ? [spec[tier]] : [])
        .sort((a, b) => distance(a) - distance(b))), distance);
    }
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const want: { c: Chunk; tier: number; rank: number }[] = [];
    const horizon: Chunk[] = [];
    const mobileView: { c: Chunk; rank: number; far: number; near: number; fine: number; fallback: number }[] = [];
    if (compact && (destination || lastFocus.distanceToSquared(focus) > 35 ** 2)) {
      lastFocus.copy(focus);
      restingSince = now;
    }
    for (const c of chunks) {
      const arrival = destination ? gap(c.bounds, destination.x, destination.z) : Infinity;
      if (!frustum.intersectsBox(c.box) && arrival > 300) {
        if (compact) continue;
        // Retain the outer skyline in every direction. Keep recently seen base
        // meshes longer than fine detail so a quick turn does not restart decoding.
        if (c.spec.ring) {
          if (!c.busy && !c.have.length && c.retry <= now) horizon.push(c);
        } else if (!c.busy && c.have.length && now - c.seen > 6000) {
          for (const shown of c.have.splice(1)) shown.free();
          c.have[0]!.group.visible = true;
          if (now - c.seen > 20000) c.have.pop()!.free();
        }
        continue;
      }
      c.seen = now;
      if (!compact && (c.busy || c.retry > now || (destination && c.have.length))) continue;
      const distance = Math.hypot(gap(c.bounds, eye.x, eye.z), Math.max(0, eye.y - 40));
      // A building under the crosshairs can be much farther away than the
      // pavement below the camera. Favor it without pulling in street detail.
      const center = gap(c.bounds, focus.x, focus.z);
      const d = Math.min(distance, Math.max(260, distance * 0.62 + center));
      const tier = pick(c, d), base = c.spec.far ? 0 : tier;
      const mx = (c.bounds[0] + c.bounds[2]) / 2 - eye.x, mz = (c.bounds[1] + c.bounds[3]) / 2 - eye.z;
      const behind = ahead && gap(c.bounds, eye.x, eye.z) > 0 && mx * ahead.x + mz * ahead.z < 0.35 * Math.hypot(mx, mz) ? 600 : 0;
      if (compact) {
        if (!c.spec.far) continue;
        const near = !safeMode && !destination && (d < 850 || (center < 300 && distance < 3000)) && c.spec.near;
        // Only decode a fine pack for a settled close-up, never along a flight.
        const fine = near && center === 0 && distance < 700 && (now - restingSince > 450 || c.have[0]?.tier === 2) && c.spec.fine;
        const upgrading = fine && c.have[0] && c.have[0].tier !== 2;
        mobileView.push({ c, rank: Math.min(d + behind + 100, center, arrival),
          far: tileBytes(c.spec.far, 0, safeMode), near: near ? tileBytes(near, 1) : 0,
          fine: fine ? tileBytes(fine, 2) : 0, fallback: upgrading ? tileBytes(c.spec[TIERS[c.have[0]!.tier]!]!, c.have[0]!.tier) : 0 });
        continue;
      }
      const shown = c.have.at(-1);
      if (!shown) {
        want.push({ c, tier: base, rank: Math.min(d + behind, center + 250, arrival + 200, c.spec.ring ? 2400 : 4200) });
      } else if (shown.tier !== tier) {
        if (tier === 0) {
          const fallback = c.have[0]!;
          if (fallback !== shown) { fallback.group.visible = true; c.busy = true; swap(c, shown, fallback); }
        } else {
          const next = shown.tier === 0 && tier > 1 && c.spec.near && distance > REACH[3]! ? 1 : tier;
          want.push({ c, tier: next, rank: d + behind + (next === 1 ? 100 : 350) });
        }
      }
    }
    if (memory) {
      const selected = selectTiles(mobileView, memory.limit);
      const keep = new Set<Chunk>();
      for (const [{ c, rank }, tier] of selected) {
        if (c.have[0]?.tier === tier) keep.add(c);
        else {
          if (tier === 2) keep.add(c);
          if (!c.busy && c.retry <= now) want.push({ c, tier, rank });
        }
      }
      // Release the previous view before starting replacements. In-flight jobs
      // keep their reservation until they finish, even after the camera moves.
      for (const c of chunks) if (!c.busy && c.reserved && !keep.has(c)) {
        c.have.pop()?.free();
        memory.reserved -= c.reserved;
        c.reserved = 0;
      }
    }
    want.sort((a, b) => a.rank - b.rank);
    const pending = want.length, bare = want.some((w) => w.tier === 0);
    preload?.prioritizeView(!!(destination || pending || busy));
    if (!pending && !destination) for (const c of horizon) want.push({ c, tier: 0, rank: Infinity });
    const capacity = compact ? workers.length : destination ? 4 : !pending ? 2 : first ? workers.length * 3 : workers.length * 2;
    for (const { c, tier } of want) {
      if (busy >= capacity) break;
      // Large texture packs must not occupy every slot while base tiles are missing.
      if (tier > 0 && detailed >= (compact ? 1 : bare ? 3 : workers.length + 1)) continue;
      const pack = c.spec[TIERS[tier]!]!;
      const fallback = c.reserved;
      if (memory) {
        const bytes = tileBytes(pack, tier, safeMode);
        if (memory.reserved + bytes > memory.limit) continue;
        c.reserved += bytes;
        memory.reserved += bytes;
        memory.peak = Math.max(memory.peak, memory.reserved);
      }
      if (tier > 0) detailed++;
      c.busy = true; busy++;
      void build(pack, tier).then((s) => {
        c.errors = 0;
        if (memory && fallback) {
          c.have.pop()?.free();
          memory.reserved -= fallback;
          c.reserved -= fallback;
        }
        const old = c.have.at(-1); c.have.push(s);
        if (old) swap(c, old, s); else { s.fade.value = 1; c.busy = false; }
      }).catch((e: unknown) => {
        if (memory) { memory.reserved -= c.reserved - fallback; c.reserved = fallback; }
        c.retry = performance.now() + Math.min(30000, 1000 * 2 ** c.errors++);
        console.warn("photo", e); c.busy = false;
      }).finally(() => { busy--; if (tier > 0) detailed--; });
    }
    if (first && !pending) first = false;
    return pending + busy;
  }
  const fades = new Set<{ c: Chunk; from: Shown; to: Shown; u: number }>();
  const swap = (c: Chunk, from: Shown, to: Shown) => { fades.add({ c, from, to, u: 0 }); };
  function step(dt: number) {
    for (const f of fades) {
      f.u = Math.min(1, f.u + dt / 0.7); f.to.fade.value = f.u; f.from.fade.value = f.u >= 1 ? 1 : -f.u - 1e-4;
      if (f.u < 1) continue;
      fades.delete(f); f.c.busy = false;
      if (f.from.tier === 0) f.from.group.visible = false; else { f.from.free(); f.c.have = f.c.have.filter((h) => h !== f.from); }
    }
    const t0 = performance.now(), budget = first ? 3 : 2; let room = first ? 24 : 12;
    while (jobs.length && performance.now() - t0 < budget) { const j = jobs[0]!; if (j.cost > room) break; room -= j.cost; jobs.shift(); j.run(); }
  }
  function progress(center: Vector3) {
    let ready = 0, total = 0, reach = 1e6;
    for (const c of chunks) {
      if (!frustum.intersectsBox(c.box) || c.errors > 1) continue;
      total++;
      if (c.have.length) ready++; else reach = Math.min(reach, gap(c.bounds, center.x, center.z));
    }
    return { ready, total, reach: total ? reach : 0 };
  }
  const tiers = (x: number, z: number, r: number) => chunks.filter((c) => gap(c.bounds, x, z) < r).map((c) => `${c.have.at(-1)?.tier ?? "-"}/${pick(c, gap(c.bounds, x, z))}`).join(" ");
  return { tiers, progress, group, memory, get prefetch() { return preload?.stats; }, credits: index.credits.join(", "), look, step, see };
}
