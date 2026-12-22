import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createEarthSource } from "../../isophilly/scripts/google-earth-source.mjs";

const OUT = new URL("../data/photo/", import.meta.url).pathname, CITY = `${OUT}city/`;
const LON0 = -75.1636, LAT0 = 39.9526, KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KZ = 111132, DEG = Math.PI / 180;
const BOX = (process.argv[2] ?? "-75.31,39.84,-75.02,40.06").split(",").map(Number), KEY = 13, LEVEL = 15, NEAR = 0, DOWN = 5;
const source = await createEarthSource(`${OUT}cache`, { maxBytes: 5 * 1024 ** 3 });
const planet = await source.client.getPlanetoid();
const names = new Map((await source.copyright(planet.rootEpoch)).map((c) => [c.id, c.text]));
const started = Date.now(), say = (m) => console.log(`${Math.round((Date.now() - started) / 1000)}s ${m}`);
await mkdir(CITY, { recursive: true });

async function pool(items, n, f) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await f(items[i++]); }));
}

const city = JSON.parse(await readFile(`${OUT}city.json`, "utf8")), old = city.chunks.filter((c) => !c.ring), credits = new Set(city.credits), low = [], b = old.map((c) => (c.near ?? c.far).bounds);
const inner = [Math.min(...b.map((v) => v[0])) + 300, Math.min(...b.map((v) => v[1])) + 300, Math.max(...b.map((v) => v[2])) - 300, Math.max(...b.map((v) => v[3])) - 300];
const cell = 90 / 2 ** (LEVEL - 2), groups = new Map(), seen = new Set(), points = [];
for (let y = Math.floor(BOX[1] / cell); y <= Math.floor(BOX[3] / cell); y++) for (let x = Math.floor(BOX[0] / cell); x <= Math.floor(BOX[2] / cell); x++) {
  const lon = x * cell, lat = y * cell, x0 = (lon - LON0) * KX, x1 = (lon + cell - LON0) * KX, z0 = -(lat + cell - LAT0) * KZ, z1 = -(lat - LAT0) * KZ;
  if (!(x0 > inner[0] && x1 < inner[2] && z0 > inner[1] && z1 < inner[3])) points.push({ longitude: lon + cell / 2, latitude: lat + cell / 2 });
}
await pool(points, 1, async (p) => {
  for (const node of await source.client.findNodes(p, { level: LEVEL, maxNodes: 64 })) {
    if (seen.has(node.path)) continue;
    seen.add(node.path);
    const key = node.path.slice(0, KEY); groups.set(key, [...(groups.get(key) ?? []), node]);
  }
});
const total = seen.size, ring = [];
let done = 0, bytes = 0;
say(`${points.length} cells, ${total} nodes, ${groups.size} chunks`);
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
        pos[i] = (Math.atan2(y, x) / DEG - LON0) * KX; pos[i + 1] = Math.hypot(x, y, z) - planet.radius - DOWN; pos[i + 2] = -(Math.atan2(z, Math.hypot(x, y)) / DEG - LAT0) * KZ;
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
await pool([...groups], 4, async ([key, nodes]) => { const far = await pack(key, LEVEL, nodes); if (far) ring.push({ key, ring: true, far, near: null }); });
await writeFile(`${OUT}city.json`, JSON.stringify({ ...city, credits: [...credits], chunks: [...old, ...ring] }));
say(`done: ${ring.length} chunks, ${(bytes / 1e6).toFixed(0)} MB`);
