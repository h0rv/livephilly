import { mkdir, writeFile } from "node:fs/promises";
import { createEarthSource } from "../../isophilly/scripts/google-earth-source.mjs";

const OUT = new URL("../data/photo/", import.meta.url).pathname, CITY = `${OUT}city/`;
const LON0 = -75.1636, LAT0 = 39.9526, KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KZ = 111132, DEG = Math.PI / 180;
const BOX = (process.argv[2] ?? "-75.215,39.895,-75.115,39.985").split(",").map(Number), KEY = 16, FAR = 17, NEAR = 18;
const source = await createEarthSource(`${OUT}cache`, { maxBytes: 5 * 1024 ** 3 });
const planet = await source.client.getPlanetoid();
const names = new Map((await source.copyright(planet.rootEpoch)).map((c) => [c.id, c.text]));
const started = Date.now(), say = (m) => console.log(`${Math.round((Date.now() - started) / 1000)}s ${m}`);
await mkdir(CITY, { recursive: true });

async function pool(items, n, f) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await f(items[i++]); }));
}

const chunks = new Map(), credits = new Set(["Google Earth"]), low = [];
for (const level of [FAR, NEAR]) {
  const cell = 90 / 2 ** (level - 2), points = [];
  for (let y = Math.floor(BOX[1] / cell); y <= Math.floor(BOX[3] / cell); y++) for (let x = Math.floor(BOX[0] / cell); x <= Math.floor(BOX[2] / cell); x++) points.push({ longitude: (x + 0.5) * cell, latitude: (y + 0.5) * cell });
  let n = 0, seen = new Set();
  await pool(points, 1, async (p) => {
    for (const node of await source.client.findNodes(p, { level, maxNodes: 64 })) {
      if (seen.has(node.path)) continue;
      seen.add(node.path);
      const key = node.path.slice(0, KEY), c = chunks.get(key) ?? { [FAR]: [], [NEAR]: [] };
      c[level].push(node); chunks.set(key, c);
    }
    if (++n % 500 === 0) say(`level ${level}: ${n}/${points.length} cells`);
  });
  say(`level ${level}: ${points.length} cells, ${seen.size} nodes, ${chunks.size} chunks`);
}

const index = [], total = [...chunks.values()].reduce((n, c) => n + c[FAR].length + c[NEAR].length, 0);
let done = 0, bytes = 0;
async function pack(key, level, nodes) {
  const parts = [], records = [], bounds = [Infinity, Infinity, -Infinity, -Infinity];
  let offset = 0;
  const append = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4, at = offset; parts.push(b, Buffer.alloc(pad)); offset += b.length + pad; return [at, a.length]; };
  for (const node of nodes) {
    const tile = await source.client.getMesh(node.path, { metadata: node, textureFormat: 1 }), m = tile.matrixGlobeFromMesh;
    for (const id of tile.copyrightIds) if (names.get(id)) credits.add(names.get(id));
    for (const mesh of tile.meshes) {
      const image = mesh.textures[0];
      if (!mesh.indices.length || !mesh.uv || image?.format !== 1) continue;
      const pos = new Float32Array(mesh.positions.length);
      for (let i = 0; i < pos.length; i += 3) {
        const [a, b, c] = [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]];
        const x = m[0] * a + m[4] * b + m[8] * c + m[12], y = m[1] * a + m[5] * b + m[9] * c + m[13], z = m[2] * a + m[6] * b + m[10] * c + m[14];
        pos[i] = (Math.atan2(y, x) / DEG - LON0) * KX; pos[i + 1] = Math.hypot(x, y, z) - planet.radius; pos[i + 2] = -(Math.atan2(z, Math.hypot(x, y)) / DEG - LAT0) * KZ;
        bounds[0] = Math.min(bounds[0], pos[i]); bounds[1] = Math.min(bounds[1], pos[i + 2]); bounds[2] = Math.max(bounds[2], pos[i]); bounds[3] = Math.max(bounds[3], pos[i + 2]);
        if (level === NEAR && Math.hypot(pos[i], pos[i + 2]) < 250) low.push(pos[i + 1]);
      }
      records.push({ pos: append(pos), uv: append(mesh.uv), index: append(mesh.indices.slice()), image: append(Buffer.concat(image.data.map((d) => Buffer.from(d)))) });
    }
    if (++done % 500 === 0) say(`${done}/${total} nodes, ${(bytes / 1e6).toFixed(0)} MB written`);
  }
  if (!records.length) return null;
  const file = `${key}-${level}.bin`;
  await writeFile(CITY + file, Buffer.concat(parts)); bytes += offset;
  return { file, bounds: bounds.map((v) => Math.round(v)), bytes: offset, records };
}
await pool([...chunks], 4, async ([key, c]) => { index.push({ key, far: await pack(key, FAR, c[FAR]), near: await pack(key, NEAR, c[NEAR]) }); });
low.sort((a, b) => a - b);
await writeFile(`${OUT}city.json`, JSON.stringify({ ground: low[Math.floor(low.length * 0.08)] ?? 0, credits: [...credits], chunks: index }));
say(`done: ${index.length} chunks, ${(bytes / 1e6).toFixed(0)} MB, ${JSON.stringify(source.stats())}, credits ${[...credits].join("; ")}`);
