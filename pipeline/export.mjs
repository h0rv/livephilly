import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
const compress = promisify(gzip);

const src = new URL('../data/photo/', import.meta.url);
const out = new URL('../dist/photo/', import.meta.url);
const index = JSON.parse(await readFile(new URL('city.json', src), 'utf8'));
const limit = 24 * 1024 ** 2;
await mkdir(new URL('packed/', out), { recursive: true });
for (const file of ['ground.bin', 'roads.bin']) await copyFile(new URL(file, src), new URL(file, out));
const packs = new Map();
for (const chunk of index.chunks) {
  if (!chunk.far && !chunk.near) throw new Error(`No base tile for ${chunk.key}`);
  for (const tier of ['far', 'near', 'fine', 'ultra']) {
    const pack = chunk[tier];
    if (!pack) continue;
    if (!/^[0-7]+-\d+\.bin$/.test(pack.file) || packs.has(pack.file)) throw new Error(`Invalid or duplicate tile: ${pack.file}`);
    packs.set(pack.file, pack);
  }
}
const queue = [...packs.values()];
let bytes = 0, transferred = 0;
async function copyTiles() {
  for (let pack; (pack = queue.pop());) {
    const path = `city/${pack.file}`, file = new URL(path, src);
    if ((await stat(file)).size !== pack.bytes) throw new Error(`Incomplete tile: ${path}`);
    bytes += pack.bytes;
    const data = await readFile(file);
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 24);
    pack.file = `${pack.file.slice(0, -4)}.${hash}.bin`;
    // Compress parts separately so decoding can overlap downloads. Keep the
    // compressed representation in browser storage, not the 5 GB of raw buffers.
    const parts = Math.ceil(data.length / limit);
    if (parts > 1) pack.parts = parts;
    pack.transfer = 0;
    for (let i = 0; i < parts; i++) {
      const compressed = await compress(data.subarray(i * limit, (i + 1) * limit), { level: 4 });
      const suffix = parts === 1 ? '' : `.${i}`;
      await writeFile(new URL(`packed/${pack.file}${suffix}`, out), compressed);
      pack.transfer += compressed.length;
      transferred += compressed.length;
    }
  }
}
await Promise.all(Array.from({ length: 8 }, copyTiles));
index.directory = 'packed';
await writeFile(new URL('city.json', out), JSON.stringify(index));
// Only content-addressed URLs can skip revalidation across deployments.
await writeFile(new URL('../_headers', out), `/photo/packed/*
  Cache-Control: public, max-age=31536000, immutable
/assets/*
  Cache-Control: public, max-age=31536000, immutable
`);
console.log(`Exported ${packs.size} packs (${bytes} bytes, ${transferred} compressed) from ${index.chunks.length} chunks.`);
