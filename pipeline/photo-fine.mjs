import { readFile, writeFile } from "node:fs/promises";
import { createEarthSource } from "../../isophilly/scripts/google-earth-source.mjs";

const OUT = new URL("../data/photo/", import.meta.url).pathname, CITY = `${OUT}city/`;
const LON0 = -75.1636, LAT0 = 39.9526, KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KZ = 111132, DEG = Math.PI / 180, KEY = 16;
const BOX = process.argv[2].split(",").map(Number), LEVEL = +process.argv[3], TIER = process.argv[4];
const source = await createEarthSource(`${OUT}cache`, { maxBytes: 20 * 1024 ** 3 }), planet = await source.client.getPlanetoid();
const started = Date.now(), say = (m) => console.log(`${Math.round((Date.now() - started) / 1000)}s ${m}`);
async function pool(items, n, f) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await f(items[i++]); })); }
const city = JSON.parse(await readFile(`${OUT}city.json`, "utf8"));

const cell = 90 / 2 ** (KEY - 2), sub = 90 / 2 ** (LEVEL - 2), tiles = [];
for (let y = Math.floor(BOX[1] / cell); y <= Math.floor(BOX[3] / cell); y++) for (let x = Math.floor(BOX[0] / cell); x <= Math.floor(BOX[2] / cell); x++) tiles.push([x, y]);
const mid = [(BOX[0] + BOX[2]) / 2 / cell, (BOX[1] + BOX[3]) / 2 / cell];
tiles.sort((a, b) => Math.hypot(a[0] - mid[0], a[1] - mid[1]) - Math.hypot(b[0] - mid[0], b[1] - mid[1]));

const made = {};
let nodes = 0, bytes = 0, done = 0;
const save = async () => {
  const live = JSON.parse(await readFile(`${OUT}city.json`, "utf8"));
  for (const c of live.chunks) if (made[c.key]) c[TIER] = made[c.key];
  await writeFile(`${OUT}city.json`, JSON.stringify(live));
};
const known = new Set(city.chunks.filter((c) => !c.ring && !c[TIER]).map((c) => c.key));
await pool(tiles, 3, async ([tx, ty]) => {
  const byKey = new Map(), seen = new Set(), n = Math.round(cell / sub);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (const node of await source.client.findNodes({ longitude: tx * cell + (i + 0.5) * sub, latitude: ty * cell + (j + 0.5) * sub }, { level: LEVEL, maxNodes: 64 })) {
    const key = node.path.slice(0, KEY);
    if (seen.has(node.path) || !known.has(key)) continue;
    seen.add(node.path); byKey.set(key, [...(byKey.get(key) ?? []), node]);
  }
  for (const [key, list] of byKey) {
    const parts = [], records = [], bounds = [Infinity, Infinity, -Infinity, -Infinity];
    let offset = 0;
    const append = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4, at = offset; parts.push(b, Buffer.alloc(pad)); offset += b.length + pad; return [at, a.length]; };
    for (const node of list) {
      const tile = await source.client.getMesh(node.path, { metadata: node, textureFormat: 1 }), m = tile.matrixGlobeFromMesh;
      nodes++;
      for (const mesh of tile.meshes) {
        const image = mesh.textures[0];
        if (!mesh.indices.length || !mesh.uv || image?.format !== 1) continue;
        const pos = new Float32Array(mesh.positions.length);
        for (let i = 0; i < pos.length; i += 3) {
          const [a, b, c] = [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]];
          const x = m[0] * a + m[4] * b + m[8] * c + m[12], y = m[1] * a + m[5] * b + m[9] * c + m[13], z = m[2] * a + m[6] * b + m[10] * c + m[14];
          pos[i] = (Math.atan2(y, x) / DEG - LON0) * KX; pos[i + 1] = Math.hypot(x, y, z) - planet.radius; pos[i + 2] = -(Math.atan2(z, Math.hypot(x, y)) / DEG - LAT0) * KZ;
          bounds[0] = Math.min(bounds[0], pos[i]); bounds[1] = Math.min(bounds[1], pos[i + 2]); bounds[2] = Math.max(bounds[2], pos[i]); bounds[3] = Math.max(bounds[3], pos[i + 2]);
        }
        records.push({ pos: append(pos), uv: append(mesh.uv), index: append(mesh.indices.slice()), image: append(Buffer.concat(image.data.map((d) => Buffer.from(d)))) });
      }
    }
    if (!records.length) continue;
    const file = `${key}-${LEVEL}.bin`;
    await writeFile(CITY + file, Buffer.concat(parts)); bytes += offset; known.delete(key);
    made[key] = { file, bounds: bounds.map((v) => Math.round(v)), bytes: offset, records };
  }
  if (++done % 10 === 0) { await save(); say(`${done}/${tiles.length} blocks, ${nodes} nodes, ${(bytes / 1e6).toFixed(0)} MB`); }
});
await save();
say(`done: level ${LEVEL}, ${Object.keys(made).length} chunks, ${nodes} nodes, ${(bytes / 1e6).toFixed(0)} MB, ${Object.values(made).reduce((n, p) => n + p.records.reduce((k, r) => k + r.index[1] / 3, 0), 0)} triangles`);
