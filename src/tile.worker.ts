import { tileCache } from "./tileCache";

type Span = [offset: number, count: number];
export type Pack = { file: string; parts?: number; transfer?: number; bounds: [number, number, number, number]; bytes: number; records: { pos: Span; uv: Span; index: Span; image: Span }[] };
export type TilePart = { w: number; h: number; images: Uint8Array[]; position: Int16Array; uv: Uint16Array; index: Uint32Array };
export type Tile = { id: number; parts: TilePart[]; origin: [number, number, number]; scale: number; radius: number; center: [number, number, number]; error?: string };

const STACK = 24;
const sheet = new OffscreenCanvas(512, 512), pen = sheet.getContext("2d", { willReadFrequently: true })!;
function pixels(m: ImageBitmap, pixelLimit: number) {
  const scale = pixelLimit ? Math.min(1, Math.sqrt(pixelLimit / (m.width * m.height))) : 1;
  const width = Math.max(1, Math.floor(m.width * scale)), height = Math.max(1, Math.floor(m.height * scale));
  try {
    if (sheet.width < width) sheet.width = width;
    if (sheet.height < height) sheet.height = height;
    pen.drawImage(m, 0, 0, width, height);
    return { width, height, pixels: new Uint8Array(pen.getImageData(0, 0, width, height).data.buffer) };
  } finally { m.close(); }
}
self.onmessage = async (e: MessageEvent<{ id: number; pack: Pack; directory: string; pixelLimit: number }>) => {
  const { id, pack, directory, pixelLimit } = e.data;
  try {
    const load = async (suffix: string) => {
      const url = `/photo/${directory}/${pack.file}${suffix}`;
      const cache = directory === "packed" ? await tileCache : null;
      const cached = await cache?.match(url).catch(() => undefined);
      const r = cached ?? await fetch(url, { priority: "high", signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw new Error(`${pack.file}${suffix}: ${r.status}`);
      if (directory !== "packed") return r.arrayBuffer();
      try {
        return await new Response(r.body!.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
      } catch (error) {
        if (cached) await cache?.delete(url);
        throw error;
      }
    };
    const data = pack.parts
      ? await new Blob(await Promise.all(Array.from({ length: pack.parts }, (_, i) => load(`.${i}`)))).arrayBuffer()
      : await load("");
    if (data.byteLength !== pack.bytes) throw new Error(`Incomplete tile: ${pack.file}`);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const s of pack.records) { const p = new Float32Array(data, ...s.pos); for (let i = 0; i < p.length; i++) { const k = i % 3; if (p[i]! < lo[k]!) lo[k] = p[i]!; if (p[i]! > hi[k]!) hi[k] = p[i]!; } }
    const origin = lo.map((v, k) => (v + hi[k]!) / 2) as Tile["origin"], scale = Math.max(...lo.map((v, k) => hi[k]! - v)) / 65000;
    // Limit open bitmaps even on the largest packs (over 1,000 JPEGs).
    const images: { width: number; height: number; pixels: Uint8Array }[] = [];
    const batchSize = pixelLimit ? 2 : 12;
    for (let start = 0; start < pack.records.length; start += batchSize) {
      const batch = pack.records.slice(start, start + batchSize);
      images.push(...await Promise.all(batch.map(async s => {
        const jpeg = new Blob([new Uint8Array(data, ...s.image)], { type: "image/jpeg" });
        const m = await createImageBitmap(jpeg, { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" });
        return pixels(m, pixelLimit);
      })));
    }
    const groups = new Map<string, number[]>();
    images.forEach((m, i) => {
      const k = `${m.width},${m.height}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(i);
    });
    const stacks = [...groups.values()].flatMap((g) => Array.from({ length: Math.ceil(g.length / STACK) }, (_, i) => g.slice(i * STACK, (i + 1) * STACK)));
    const parts = stacks.map((list): TilePart => {
      const vs = list.reduce((n, i) => n + pack.records[i]!.pos[1] / 3, 0), is = list.reduce((n, i) => n + pack.records[i]!.index[1], 0);
      const w = images[list[0]!]!.width, h = images[list[0]!]!.height, position = new Int16Array(vs * 4), uv = new Uint16Array(vs * 2), index = new Uint32Array(is);
      let v = 0, at = 0;
      list.forEach((i, layer) => {
        const s = pack.records[i]!, p = new Float32Array(data, ...s.pos), t = new Float32Array(data, ...s.uv), ix = new Uint32Array(data, ...s.index), n = p.length / 3;
        for (let j = 0; j < n; j++) {
          for (let k = 0; k < 3; k++) position[4 * (v + j) + k] = Math.round((p[3 * j + k]! - origin[k]!) / scale);
          position[4 * (v + j) + 3] = layer; uv[2 * (v + j)] = t[2 * j]! * 65535; uv[2 * (v + j) + 1] = t[2 * j + 1]! * 65535;
        }
        for (let j = 0; j < ix.length; j++) index[at + j] = ix[j]! + v;
        v += n; at += ix.length;
      });
      return { w, h, images: list.map((i) => images[i]!.pixels), position, uv, index };
    });
    const out: Tile = { id, parts, origin, scale, center: origin, radius: Math.hypot(...lo.map((x, k) => hi[k]! - x)) / 2 };
    self.postMessage(out, { transfer: parts.flatMap((p) => [p.position.buffer, p.uv.buffer, p.index.buffer, ...p.images.map((m) => m.buffer)]) });
  } catch (err) { self.postMessage({ id, parts: [], error: String(err) }); }
};
