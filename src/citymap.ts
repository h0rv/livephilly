import { AddEquation, BufferAttribute, BufferGeometry, Camera, ClampToEdgeWrapping, CustomBlending, DataTexture, DataUtils, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, OneFactor, Points, RedFormat, Scene, ShaderMaterial, Vector4, WebGLRenderTarget, type WebGLRenderer } from "three";
import type { GeoResult } from "./geo.worker";
import { heightGrid } from "./ground";
import { U } from "./materials";

import { compact, safeMode } from "./device";

const SIDE = 10400, X = -121, Z = 1388, PX = safeMode ? 1024 : compact ? 2048 : 4096;
export const CITYMAP_GLSL = `uniform sampler2D uMap,uHeights; uniform vec4 uHeightAt;
vec2 mapUv(vec2 p){ return (p-vec2(${X},${Z}))/${SIDE}.+.5; }
float above(vec3 p){ return p.y-texture2D(uHeights,(p.xz-uHeightAt.xy)*uHeightAt.zw).r; }`;

export function bakeCityMap(renderer: WebGLRenderer, flats: GeoResult["flats"], trees: ArrayBuffer, lamps: ArrayBuffer) {
  const target = new WebGLRenderTarget(PX, PX, { depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 4 });
  const paint = (color: string, point = "") => new ShaderMaterial({
    depthTest: false, depthWrite: false, transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, side: 2,
    vertexShader: `attribute float size; void main(){ gl_Position=vec4((position.x-float(${X}))/${SIDE / 2}.,(position.z-${Z}.)/${SIDE / 2}.,0.,1.); ${point ? `gl_PointSize=size*${(2 * PX) / SIDE}+1.;` : ""} }`,
    fragmentShader: `void main(){ ${point ? "float r=length(gl_PointCoord-.5)*2.;" : ""} gl_FragColor=${color}${point ? `*${point}` : ""}; }`,
  });
  const scene = new Scene();
  const flat = (kind: number, color: string) => {
    const f = flats[kind]!, g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(f.position, 3)); g.setIndex(new BufferAttribute(f.index, 1));
    const m = new Mesh(g, paint(color)); m.frustumCulled = false; scene.add(m);
  };
  const dots = (buf: ArrayBuffer, size: (v: number) => number, color: string, point: string) => {
    const d = new Int16Array(buf), n = d.length / 3, p = new Float32Array(n * 3), s = new Float32Array(n), g = new BufferGeometry();
    for (let i = 0; i < n; i++) { p[3 * i] = d[3 * i]! * 0.25; p[3 * i + 2] = d[3 * i + 1]! * 0.25; s[i] = size(d[3 * i + 2]!); }
    g.setAttribute("position", new BufferAttribute(p, 3)); g.setAttribute("size", new BufferAttribute(s, 1));
    const m = new Points(g, paint(color, point)); m.frustumCulled = false; scene.add(m);
  };
  flat(2, "vec4(1.,0.,0.,0.)"); flat(1, "vec4(0.,1.,0.,0.)");
  dots(trees, (v) => 3 + (v & 255) * 0.22, "vec4(0.,0.,1.,0.)", "(1.-smoothstep(.65,1.,r))");
  dots(lamps, () => 17, "vec4(0.,0.,0.,.62)", "pow(max(1.-r,0.),1.7)");
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, new Camera()); renderer.setRenderTarget(before);
  scene.traverse((o) => { if (o instanceof Mesh || o instanceof Points) { o.geometry.dispose(); (o.material as ShaderMaterial).dispose(); } });
  U.uMap.value = target.texture;
  const h = heightGrid();
  if (!h) return;
  const t = new DataTexture(Uint16Array.from(h.h, (v) => DataUtils.toHalfFloat(v / 10)), h.nx, h.nz, RedFormat, HalfFloatType);
  t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = ClampToEdgeWrapping; t.needsUpdate = true;
  U.uHeights.value = t; (U.uHeightAt.value as Vector4).set(h.x0 - h.cell / 2, h.z0 - h.cell / 2, 1 / (h.nx * h.cell), 1 / (h.nz * h.cell));
}
