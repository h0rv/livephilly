import * as THREE from "three";
import { dip, lift } from "./ground";
import { along, type Kind, type Live, type Vehicle, under, road } from "./live";
import { U } from "./materials";
import type { Traffic } from "./traffic";
import { atlas, MODELS, signAtlas, signCell, type Model, type ModelName } from "./models";

export const KINDS: Record<Kind, { label: string; color: string }> = {
  bus: { label: "Buses", color: "#c8323c" }, trolley: { label: "Trolleys", color: "#5a960a" }, subway: { label: "Subway and El", color: "#0b7fc2" },
  rail: { label: "Regional Rail", color: "#47709b" }, jersey: { label: "PATCO and Jersey", color: "#b5443a" }, amtrak: { label: "Amtrak", color: "#1d6fa5" }, plane: { label: "Aircraft", color: "#8b7a55" },
};
const CAP: Partial<Record<ModelName, number>> = { bus: 900, nova: 200, m4: 400, b4: 300, sl4: 400, sl5: 300, bike: 6000, kiosk: 400, sedan: 3600, suv: 3600, van: 1200 };
const LANE: Record<Kind, number> = { bus: 2, trolley: 1.6, subway: 2, rail: 2.1, jersey: 2.1, amtrak: 2.1, plane: 0 };
export const height = (v: Vehicle) => (v.kind === "plane" ? v.y : v.y + 0.4 + floor(v, v.s, v.x, v.z));
const floor = (v: Vehicle, s: number, x: number, z: number) => (v.path?.h && v.kind !== "subway" && v.kind !== "jersey" ? road(v.path, s) - dip(x, z) : lift(x, z));

const GRID = 0.16;
const uTime = { value: 0 };
function material(ghost: boolean) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: ghost, opacity: ghost ? 0.88 : 1 });
  const uAtlas = { value: atlas() }, uSigns = { value: signAtlas() };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNight: U.uNight, uSkyCol: U.uSkyCol, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uBlink: uTime, uAtlas, uSigns });
    s.vertexShader = "attribute float mat; attribute vec3 tint; attribute vec2 aux; attribute float sig; uniform float uBlink; flat varying float vM; varying vec3 vTint,vWP,vWN,vL; varying vec2 vA;\n" + s.vertexShader
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vM=mat; vTint=tint; vA=aux;
        if(mat>14.5&&mat<15.5) vA=vec2((mod(sig,8.)+aux.x)/8.,(floor(sig/8.)+aux.y)/64.);
        if(mat>15.5&&mat<16.5){ float a=uBlink*11.; vec2 q=transformed.xz-vec2(0.,-.16); transformed.xz=vec2(0.,-.16)+mat2(cos(a),sin(a),-sin(a),cos(a))*q; }
        if(mat>16.5&&mat<17.5){ float a=uBlink*14.; vec2 q=transformed.yz-aux; transformed.yz=aux+mat2(cos(a),sin(a),-sin(a),cos(a))*q; }
        if(mat>17.5&&mat<18.5){ float a=uBlink*13.; transformed.xy=mat2(cos(a),sin(a),-sin(a),cos(a))*transformed.xy; }
        vL=transformed; vWP=(instanceMatrix*vec4(transformed,1.)).xyz; vWN=mat3(instanceMatrix)*normal;`)
      .replace("#include <project_vertex>", `#include <project_vertex>\n${ghost ? "gl_Position.z=gl_Position.z*.02-gl_Position.w*.98;" : ""}`);
    s.fragmentShader = "flat varying float vM; varying vec3 vTint,vWP,vWN,vL; varying vec2 vA; uniform float uNight,uBlink; uniform vec3 uSkyCol,uSunDir,uSunCol; uniform sampler2D uAtlas,uSigns;\n" + s.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>
        float dst=distance(cameraPosition,vWP);
        bool decal=vM>13.5&&vM<14.5, board=vM>14.5&&vM<15.5, painted=vM<.5||vM>9.5&&vM<10.5||vM>3.5&&vM<4.5||decal;
        if(vM>3.5&&vM<4.5) diffuseColor.rgb=mix(diffuseColor.rgb,vTint,smoothstep(90.,420.,dst)); else if(vM>9.5&&vM<10.5) diffuseColor.rgb=vTint;
        if(decal||board){ vec4 t=board?texture2D(uSigns,vA):texture2D(uAtlas,vA); if(decal&&t.a<.4) discard; diffuseColor.rgb=t.rgb; }
        float flute=0.;
        if(vM>10.5&&vM<11.5){ float f=vL.y*68.; flute=sin(f)*(1.-smoothstep(1.2,3.,fwidth(f))); diffuseColor.rgb*=1.+.2*flute; }
        if(painted){ float lu=dot(diffuseColor.rgb,vec3(.3,.59,.11)); diffuseColor.rgb=mix(vec3(lu),diffuseColor.rgb,.94)*mix(.42,.66,uNight)*mix(.8,1.,smoothstep(.2,1.5,vL.y)); }
        if(vM>5.5&&vM<6.5||vM>10.5&&vM<11.5) diffuseColor.rgb*=.62*mix(.82,1.,smoothstep(.4,2.,vL.y));`)
      .replace("#include <emissivemap_fragment>", `
        vec3 nw=normalize(vWN+vec3(0.,1e-5,0.)); if(!gl_FrontFacing) nw=-nw; vec3 vd=normalize(cameraPosition-vWP), rf=reflect(-vd,nw); float fr=pow(1.-clamp(dot(vd,nw),0.,1.),3.), gl=pow(max(dot(rf,uSunDir),0.),60.);
        vec3 sky=uSkyCol*(.55+.45*smoothstep(-.2,.6,rf.y)); vec3 em=diffuseColor.rgb*${ghost ? ".55+vTint*.12" : "(.035+.11*uNight)"};
        if(painted) em+=sky*(.012+fr*.12)+uSunCol*gl*.10;
        else if(vM<1.5||vM>12.5&&vM<13.5) { float hz=vM>12.5?.12:.10+.16*fract(sin(floor(atan(rf.x,rf.z)*9.)*12.9898)*43758.5453); vec3 sk=mix(uSkyCol,vec3(dot(uSkyCol,vec3(.3,.59,.11))),.25);
          vec3 rfl=mix(sk*vec3(.30,.31,.34),sk*mix(1.12,.72,clamp(rf.y*1.3,0.,1.)),smoothstep(hz-.03,hz+.03,rf.y));
          float fz=vL.z*1.15, aa=fwidth(fz)+.001, seat=(vM>12.5?0.:1.)*smoothstep(.42-aa,.42+aa,fract(fz))*(1.-smoothstep(1.68,1.82,vL.y)); seat=mix(seat,.3,smoothstep(.2,.6,aa));
          vec3 room=mix(vec3(1.,.78,.52),vec3(1.,.9,.74),smoothstep(1.4,3.,vL.y))*mix(.22,.46,smoothstep(1.4,3.,vL.y))*mix(1.,.55,seat);
          diffuseColor.rgb=vec3(0.); em=mix(vec3(.010,.014,.020),rfl*.62,clamp(.18+.65*fr,0.,.9))+uSunCol*gl*.5+room*uNight*(vM>12.5?.14:.92); }
        else if(vM<2.5) em=vec3(1.,.95,.82)*mix(.6,1.5,uNight);
        else if(vM<3.5) em=vec3(1.,.04,.025)*mix(.1,1.05,uNight);
        else if(vM<5.5) em=diffuseColor.rgb*mix(.85,1.25,uNight);
        else if(vM<6.5||vM>10.5&&vM<11.5) { vec3 env=mix(uSkyCol*vec3(.16,.15,.14),uSkyCol*(1.-.25*clamp(rf.y,0.,1.)),smoothstep(-.12,.22,rf.y)); em+=env*(.16+.34*fr)*(1.+.5*flute)+uSunCol*gl*.45; }
        else if(vM<8.5) em=diffuseColor.rgb*mix(.7,3.,uNight);
        else if(vM<9.5) em=vec3(4.)*step(.93,fract(uBlink*.9));
        else if(vM<12.5) em=diffuseColor.rgb*.03;
        else if(vM<15.5) em=diffuseColor.rgb*mix(.75,1.15,uNight);
        else if(vM<18.5) em=diffuseColor.rgb*.05;
        else { float t=fract(uBlink*.8+(vM>19.5?.5:0.)), on=smoothstep(0.,.04,t)*(1.-smoothstep(.22,.32,t)); em=diffuseColor.rgb*(.12+on*(vM>19.5?2.:1.5)); diffuseColor.rgb*=.3; }
        if(board) diffuseColor.rgb*=.15;
        totalEmissiveRadiance+=em;`);
  };
  m.customProgramCacheKey = () => `fleet${ghost}`;
  return m;
}

type Batch = { mesh: THREE.InstancedMesh; tint: THREE.InstancedBufferAttribute; sig: THREE.InstancedBufferAttribute; n: number; cap: number };
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();

export class Fleet {
  readonly group = new THREE.Group();
  subwayVisible = true;
  stations: { x: number; z: number; n: number }[] = [];
  private models = new Map<ModelName, Model>();
  private batches = new Map<string, Batch>();
  private solid = material(false);
  private ghost = material(true);
  private over = Object.assign(material(false), { transparent: true });
  private shade: Batch;
  private beams: Batch;

  constructor(scene: THREE.Scene) {
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const flat = (frag: string, add: boolean) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uNight: U.uNight }, vertexShader: "varying vec2 vP; void main(){ vP=uv*2.-1.; gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.); }", fragmentShader: `varying vec2 vP; uniform float uNight; void main(){ ${frag} }` });
    this.shade = this.batch(quad, flat("vec2 q=max(abs(vP)-vec2(.55,.8),0.)/vec2(.45,.2); gl_FragColor=vec4(0.,0.,0.,.5*(1.-smoothstep(0.,1.,length(q))));", false), 2400, 4);
    this.beams = this.batch(quad, flat("float t=clamp(vP.y*.5+.5,0.,1.); float a=smoothstep(0.,.3,t)*pow(1.-t,1.5)*1.6*(1.-smoothstep(.25+.6*t,.4+.6*t,abs(vP.x))); gl_FragColor=vec4(vec3(1.,.9,.7)*a*.28*uNight,1.);", true), 2400, 6);
    scene.add(this.group);
  }

  private batch(g: THREE.BufferGeometry, m: THREE.Material, cap: number, order: number): Batch {
    const geo = g.clone(), tint = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const sig = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("tint", tint); geo.setAttribute("sig", sig);
    const mesh = new THREE.InstancedMesh(geo, m, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = order;
    this.group.add(mesh);
    return { mesh, tint, sig, n: 0, cap };
  }
  private model(n: ModelName) { let m = this.models.get(n); if (!m) this.models.set(n, (m = MODELS[n]())); return m; }
  private put(n: ModelName, near: boolean, ghost: boolean, m: THREE.Matrix4, c: THREE.Color, sig = 0) {
    const key = `${n}${near ? 1 : 0}${ghost ? 1 : 0}`;
    let b = this.batches.get(key);
    if (!b) this.batches.set(key, (b = this.batch(near ? this.model(n).near : this.model(n).far, ghost ? this.ghost : /^[mb]4$/.test(n) ? this.over : this.solid, CAP[n] ?? 160, ghost || /^[mb]4$/.test(n) ? 9 : 4)));
    this.push(b, m, c, sig);
  }
  private push(b: Batch, m: THREE.Matrix4, c: THREE.Color, sig = 0) { if (b.n >= b.cap) return; b.mesh.setMatrixAt(b.n, m); b.sig.setX(b.n, sig); b.tint.setXYZ(b.n++, c.r, c.g, c.b); }

  draw(live: Live, camera: THREE.Camera, follow: string | null, on: ReadonlyMap<string, boolean>, time: number, traffic?: Traffic | null) {
    uTime.value = time;
    const all = [...this.batches.values(), this.shade, this.beams], night = U.uNight.value > 0.1;
    for (const b of all) b.n = 0;
    for (const v of live.vehicles.values()) {
      if (!on.get(v.kind) || (v.kind === "subway" && !this.subwayVisible) || (under(v) && v.id !== follow && !on.get("lines"))) continue;
      const d = camera.position.distanceTo(P.set(v.x, v.y, v.z)), plane = v.kind === "plane";
      const train = v.kind === "amtrak" || v.kind === "rail" || v.kind === "subway" || v.kind === "jersey";
      // A lone GPS fix doesn't tell us where the rest of the train is.
      if (train && !v.path) continue;
      const chopper = plane && /^heli/.test(v.consist[0]?.m ?? "");
      const k = train ? 1 : (v.show ?? 1) * (chopper ? THREE.MathUtils.clamp(d / 420, 1.6, 14) : v.id === follow ? 1 : plane ? THREE.MathUtils.clamp(d / 1300, 1, 7) : THREE.MathUtils.clamp(d / 620, 1, 4.5));
      if (k <= 0) continue;
      const sig = plane ? 0 : signCell(v.title.startsWith("to ") ? `${v.route} ${v.title.slice(3)}` : v.title.includes(" to ") ? `${v.route} ${v.title.slice(v.title.indexOf(" to ") + 4)}` : v.route);
      if (!plane && v.id !== follow && d > 2500 && (v.x < -4600 || v.x > 3500 || v.z < -3800 || v.z > 6600)) continue;
      const near = d / k < 220, ghost = (under(v) && v.id !== follow) || (v.kind === "subway" && v.y < 1) || (v.route === "PATCO" && v.y < 1 && v.x < 2000), lane = LANE[v.kind] * Math.min(k, 2.2);
      C.set(v.color);
      let o = 0;
      for (const [i, car] of v.consist.entries()) {
        const m = this.model(car.m), mid = o + m.len / 2;
        let x: number, z: number, h: number;
        if (v.path) {
          // Never extend the first track segment beyond a terminal.
          if (train && v.s < o + m.len) break;
          const [x0, z0, ha] = along(v.path, v.s - (mid - m.bogie) * k), [x1, z1] = along(v.path, v.s - (mid + m.bogie) * k);
          x = (x0 + x1) / 2; z = (z0 + z1) / 2; h = Math.hypot(x0 - x1, z0 - z1) > 0.5 ? Math.atan2(x0 - x1, -(z0 - z1)) : ha;
          x += Math.cos(h) * lane; z += Math.sin(h) * lane;
        } else { h = v.heading; const b = plane ? 0 : mid * k; x = v.x - Math.sin(h) * b; z = v.z + Math.cos(h) * b; }
        const g = plane ? 0 : floor(v, v.s - mid * k, x, z), y = plane ? v.y : v.y + g + 0.4;
        M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, -h + (car.flip ? Math.PI : 0)), S.setScalar(k));
        this.put(car.m, near, ghost, M, C, sig);
        if (near && !ghost && !plane) {
          M.compose(P.set(x, v.y + g + 0.45, z), Q.setFromAxisAngle(UP, -h), S.set(3.9 * k, 1, (m.len + 1.4) * k)); this.push(this.shade, M, C);
          if (i === 0 && night) { const f = (m.len / 2 + 8) * k; M.compose(P.set(x + Math.sin(h) * f, v.y + g + 0.5, z - Math.cos(h) * f), Q, S.set(9 * k, 1, 17 * k)); this.push(this.beams, M, C); }
        }
        o += m.len + m.gap;
      }
    }
    if (traffic && on.get("cars")) for (const c of traffic.cars) {
      const d = camera.position.distanceTo(P.set(c.x, c.y, c.z));
      if (d > (night ? 1500 : 3200) || c.show <= 0) continue;
      const k = c.show * THREE.MathUtils.clamp(d / 750, 1, 2), near = d < 130;
      Q.setFromAxisAngle(UP, -c.heading); C.set(c.paint);
      M.compose(P.set(c.x, c.y + 0.35, c.z), Q, S.setScalar(k)); this.put(c.model, near, false, M, C);
      if (d > 420) continue;
      M.compose(P.set(c.x, c.y + 0.4, c.z), Q, S.set(2.7 * k, 1, (c.len + 0.9) * k)); this.push(this.shade, M, C);
      if (night) { const f = (c.len / 2 + 6) * k; M.compose(P.set(c.x + Math.sin(c.heading) * f, c.y + 0.45, c.z - Math.cos(c.heading) * f), Q, S.set(6 * k, 1, 12 * k)); this.push(this.beams, M, C); }
    }
    if (on.get("bikes")) for (const t of this.stations) {
      const d = camera.position.distanceTo(P.set(t.x, 0, t.z)), k = THREE.MathUtils.clamp(d / 620, 1, 4.5), near = d < 170;
      if (d > 7000) continue;
      Q.setFromAxisAngle(UP, -GRID); C.set("#1f7fb8");
      const put = (m: ModelName, o: number) => { M.compose(P.set(t.x + Math.cos(GRID) * o * k, 0.4 + lift(t.x, t.z), t.z + Math.sin(GRID) * o * k), Q, S.setScalar(k)); this.put(m, near, false, M, C); };
      put("kiosk", -0.9);
      for (let i = 0; i < t.n; i++) put("bike", i * 0.72);
    }
    for (const b of [...this.batches.values(), this.shade, this.beams]) { b.mesh.count = b.n; b.mesh.visible = b.n > 0; if (b.n) { for (const [a, k] of [[b.mesh.instanceMatrix, 16], [b.tint, 3]] as const) { a.clearUpdateRanges(); a.addUpdateRange(0, b.n * k); a.needsUpdate = true; } b.sig.needsUpdate = true; } }
  }
}
