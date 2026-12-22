import { DataArrayTexture, LinearFilter, RepeatWrapping, RGBAFormat, Texture, Vector2, Vector3, Vector4, type WebGLRenderer } from "three";

const LON0 = -75.1636, LAT0 = 39.9526, KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KZ = 111132, RAD = Math.PI / 180;
const TILE = 256, SPAN = 8, FINEST = 20, COARSEST = 13, LEVELS = FINEST - COARSEST + 1;
const SOURCE = "https://tiles.arcgis.com/tiles/fLeGjb7u4uXqeF9q/arcgis/rest/services/CityImagery_2025_3in/MapServer/tile";
const CEILING = [260, 650, 1500, 3200, Infinity, Infinity, Infinity, Infinity];

let texture: DataArrayTexture | undefined;
function aerialTexture() {
  if (texture) return texture;
  texture = new DataArrayTexture(new Uint8Array(TILE * SPAN * TILE * SPAN * 4 * LEVELS), TILE * SPAN, TILE * SPAN, LEVELS);
  texture.format = RGBAFormat; texture.minFilter = texture.magFilter = LinearFilter; texture.wrapS = texture.wrapT = RepeatWrapping; texture.generateMipmaps = false; texture.needsUpdate = true;
  return texture;
}

export const AERIAL = {
  uAerial: { get value() { return aerialTexture(); } },
  uAerialAt: { value: Array.from({ length: LEVELS }, () => new Vector4(-1e6, -1e6, 0, 0)) },
  uAerialMin: { value: Array.from({ length: LEVELS }, () => new Vector2()) },
};

export const AERIAL_GLSL = `uniform sampler2DArray uAerial; uniform vec4 uAerialAt[${LEVELS}]; uniform vec2 uAerialMin[${LEVELS}];
vec4 aerialAt(int l,vec2 p){ vec2 r=p*uAerialAt[l].zw+uAerialAt[l].xy; if(any(lessThan(r,vec2(.01)))||any(greaterThan(r,vec2(${SPAN - 0.01})))) return vec4(0.); return textureLod(uAerial,vec3((r+uAerialMin[l])/${SPAN}.,float(l)),0.); }
vec4 aerial(vec2 p,float px){
  float f=clamp(log2(max(px,.001)/.115),0.,${LEVELS - 1}.); int i=int(floor(f)); vec4 c=vec4(0.); int at=i;
  for(int l=i;l<${LEVELS};l++){ c=aerialAt(l,p); at=l; if(c.a>.98) break; }
  if(c.a<.98) return vec4(0.);
  if(at==i&&i<${LEVELS - 1}){ vec4 d=aerialAt(i+1,p); if(d.a>.98) c=mix(c,d,fract(f)); }
  vec3 g=pow(c.rgb,vec3(1.35)); g=mix(vec3(dot(g,vec3(.3,.59,.11))),g,1.12)*vec3(.655,.66,.68); return vec4(clamp(g,0.,1.),1.); }`;

const tileX = (x: number, n: number) => ((LON0 + x / KX + 180) / 360) * n;
const tileY = (z: number, n: number) => ((1 - Math.asinh(Math.tan((LAT0 - z / KZ) * RAD)) / Math.PI) / 2) * n;
const mod = (a: number) => ((a % SPAN) + SPAN) % SPAN;

export class Aerial {
  private held = new Map<string, string>();
  private queue: { slot: string; key: string; level: number; x: number; y: number }[] = [];
  private busy = 0;
  private blank = new Texture(new OffscreenCanvas(TILE, TILE) as unknown as HTMLCanvasElement);
  loaded = 0;
  failed = 0;
  constructor(private renderer: WebGLRenderer) { this.blank.flipY = false; this.blank.generateMipmaps = false; this.blank.needsUpdate = true; renderer.initTexture(aerialTexture()); }
  get pending() { return this.queue.length + this.busy; }

  look(x: number, z: number, height: number) {
    for (let l = LEVELS - 1; l >= 0; l--) {
      if (height > CEILING[l]!) continue;
      const level = FINEST - l, n = 2 ** level, cx = tileX(x, n), cy = tileY(z, n), x0 = Math.round(cx) - SPAN / 2, y0 = Math.round(cy) - SPAN / 2;
      const sx = tileX(x + 1, n) - cx, sz = tileY(z + 1, n) - cy;
      AERIAL.uAerialAt.value[l]!.set(cx - x * sx - x0, cy - z * sz - y0, sx, sz);
      AERIAL.uAerialMin.value[l]!.set(mod(x0), mod(y0));
      for (let j = 0; j < SPAN; j++) for (let i = 0; i < SPAN; i++) {
        const tx = x0 + i, ty = y0 + j, slot = `${l}/${mod(tx)}/${mod(ty)}`, key = `${level}/${ty}/${tx}`;
        if (this.held.get(slot) === key) continue;
        if (this.held.has(slot)) this.put(this.blank, slot);
        this.held.set(slot, key);
        this.queue.push({ slot, key, level: l, x: i - SPAN / 2 + 0.5, y: j - SPAN / 2 + 0.5 });
      }
    }
    this.queue = this.queue.filter((q) => this.held.get(q.slot) === q.key).sort((a, b) => (b.level - a.level) * 3 + Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
    this.pump();
  }
  private put(t: Texture, slot: string) {
    const [l, i, j] = slot.split("/").map(Number) as [number, number, number];
    this.renderer.copyTextureToTexture(t, aerialTexture(), null, new Vector3(i * TILE, j * TILE, l));
  }
  private pump() {
    while (this.busy < 10 && this.queue.length) {
      const q = this.queue.shift()!;
      this.busy++;
      void this.load(q.slot, q.key).catch(() => { this.failed++; }).finally(() => { this.busy--; this.pump(); });
    }
  }
  private async load(slot: string, key: string) {
    const r = await fetch(`${SOURCE}/${key}`);
    if (!r.ok) { if (r.status !== 404) throw new Error(`aerial ${r.status}`); return; }
    const image = await createImageBitmap(await r.blob());
    if (this.held.get(slot) === key) {
      const t = new Texture(image);
      t.flipY = false; t.generateMipmaps = false; t.needsUpdate = true;
      this.put(t, slot); t.dispose(); this.loaded++;
    }
    image.close();
  }
}
