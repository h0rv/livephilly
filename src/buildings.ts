import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial, WebGLRenderTarget, Vector2, Vector3, type PerspectiveCamera, type Scene, type Texture, type WebGLRenderer } from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { LAT0, LON0, toXZ } from "./live";
import { lift } from "./ground";

export type Building = { id: string; title: string; lines: string[]; link: { href: string; text: string } | null };
const FOOTPRINTS = "https://services.arcgis.com/fLeGjb7u4uXqeF9q/arcgis/rest/services/LI_BUILDING_FOOTPRINTS/FeatureServer/0/query";
const SMALL: Record<string, string> = { ST: "St", AVE: "Ave", BLVD: "Blvd", DR: "Dr", RD: "Rd", PL: "Pl", SQ: "Sq", PKWY: "Pkwy", LN: "Ln", CT: "Ct", TER: "Ter", WAY: "Way" };
const proper = (s: string) => s.trim().split(/\s+/).map((w) => SMALL[w] ?? (/^\d/.test(w) ? w.toLowerCase() : w.length === 1 ? w : w[0] + w.slice(1).toLowerCase())).join(" ");
const sentence = (s: string) => s[0] + s.slice(1).toLowerCase();
const getJson = async <T>(url: string) => { const r = await fetch(url, { signal: AbortSignal.timeout(12e3) }); if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`); return r.json() as Promise<T>; };

export function buildings(renderer: WebGLRenderer, camera: PerspectiveCamera, scene: Scene, depth: () => Texture | null) {
  const px = new WebGLRenderTarget(1, 1, { depthBuffer: false }), out = new Uint8Array(4), uniforms = { d: { value: null as Texture | null }, u: { value: new Vector2() } };
  const quad = new FullScreenQuad(new ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, vertexShader: "void main(){ gl_Position=vec4(position.xy,0.,1.); }",
    fragmentShader: "uniform highp sampler2D d; uniform vec2 u; void main(){ float v=min(textureLod(d,u,0.).r,.99999994); vec4 e=fract(v*vec4(1.,255.,65025.,16581375.)); gl_FragColor=e-e.yzww*vec4(1./255.,1./255.,1./255.,0.); }" }));
  const wall = new Mesh(new BufferGeometry(), new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide,
    vertexShader: "attribute float up; varying float vU; void main(){ vU=up; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position.z-=.0012*gl_Position.w; }",
    fragmentShader: "varying float vU; void main(){ gl_FragColor=vec4(1.,.66,.12,.22+.7*smoothstep(1.-max(.02,fwidth(vU)*4.),1.,vU)); }" }));
  wall.visible = false; wall.frustumCulled = false; wall.renderOrder = 8; scene.add(wall);
  let asked = 0;

  function point(x: number, y: number) {
    uniforms.d.value = depth(); if (!uniforms.d.value) return null;
    uniforms.u.value.set(x / innerWidth, 1 - y / innerHeight);
    const before = renderer.getRenderTarget(); renderer.setRenderTarget(px); quad.render(renderer); renderer.readRenderTargetPixels(px, 0, 0, 1, 1, out); renderer.setRenderTarget(before);
    const z = out[0]! / 255 + out[1]! / 255 / 255 + out[2]! / 255 / 65025 + out[3]! / 255 / 16581375;
    if (z > 0.999999) return null;
    const p = new Vector3((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, z * 2 - 1).unproject(camera);
    return p.addScaledVector(p.clone().sub(camera.position).normalize(), 1.5);
  }
  function outline(rings: number[][][], feet: number) {
    const p: number[] = [], up: number[] = [];
    for (const ring of rings) for (let i = 0; i + 1 < ring.length; i++) {
      const [ax, az] = toXZ(ring[i]![0]!, ring[i]![1]!), [bx, bz] = toXZ(ring[i + 1]![0]!, ring[i + 1]![1]!), a = lift(ax, az), b = lift(bx, bz), h = feet * 0.3048 + 1;
      p.push(ax, a, az, bx, b, bz, bx, b + h, bz, ax, a, az, bx, b + h, bz, ax, a + h, az); up.push(0, 0, 1, 0, 1, 1);
    }
    wall.geometry.dispose(); wall.geometry = new BufferGeometry(); wall.geometry.setAttribute("position", new Float32BufferAttribute(p, 3)); wall.geometry.setAttribute("up", new Float32BufferAttribute(up, 1)); wall.visible = true;
  }
  async function at(x: number, y: number): Promise<Building | null> {
    const n = ++asked, p = point(x, y);
    if (!p || p.y < lift(p.x, p.z) + 2.5) return null;
    const [ex] = toXZ(LON0 + 1, LAT0), [, nz] = toXZ(LON0, LAT0 + 1);
    const q = new URLSearchParams({ geometry: `${(LON0 + p.x / ex).toFixed(6)},${(LAT0 + p.z / nz).toFixed(6)}`, geometryType: "esriGeometryPoint", inSR: "4326", outSR: "4326", outFields: "bin,address,building_name,approx_hgt", f: "json" });
    type Raw = { attributes: { bin: string; address: string | null; building_name: string | null; approx_hgt: number | null }; geometry: { rings: number[][][] } };
    const f = (await getJson<{ features?: Raw[] }>(`${FOOTPRINTS}?${q}`)).features?.[0];
    if (!f || n !== asked) return null;
    const { address, building_name: name, approx_hgt: feet, bin } = f.attributes, street = address?.split(/[;,|]/)[0]?.trim() ?? "";
    let known: { year_built: string | null; category_code_description: string | null; number_stories: number | null } | undefined;
    if (/^[\w\s.'/-]+$/.test(street)) try {
      const sql = `select year_built,category_code_description,number_stories from opa_properties_public where location='${street.replaceAll("'", "''")}' order by total_livable_area desc nulls last limit 1`;
      known = (await getJson<{ rows: (typeof known)[] }>(`https://phl.carto.com/api/v2/sql?${new URLSearchParams({ q: sql })}`)).rows[0];
    } catch (e) { console.warn("property record", e); }
    if (n !== asked) return null;
    // Several records can share an address. Trust one only if its floor count fits the measured height.
    const each = known?.number_stories && feet ? feet / known.number_stories : 0;
    if (each < 7 || each > 26) known = undefined;
    const year = +(known?.year_built ?? 0);
    outline(f.geometry.rings, feet ?? 30);
    return { id: `b${bin}`, title: name ? name.trim() : street ? proper(street) : "Building", link: street ? { href: `https://atlas.phila.gov/${encodeURIComponent(street)}`, text: "City records" } : null,
      lines: [name && street ? proper(street) : "", year > 1650 ? `Built around ${year}` : "", known?.category_code_description ? sentence(known.category_code_description) : "", [feet ? `About ${feet} ft tall` : "", known?.number_stories ? `${known.number_stories} ${known.number_stories === 1 ? "story" : "stories"}` : ""].filter(Boolean).join(", ")].filter(Boolean) };
  }
  return { at, clear() { asked++; wall.visible = false; } };
}
