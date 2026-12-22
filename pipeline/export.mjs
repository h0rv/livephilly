import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';

const src = new URL('../data/photo/', import.meta.url);
const out = new URL('../dist/photo/', import.meta.url);
const index = JSON.parse(await readFile(new URL('city.json', src), 'utf8'));
const limit = 24 * 1024 ** 2;
await mkdir(new URL('tiles/', out), { recursive: true });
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
let bytes = 0;
async function copyTiles() {
  for (let pack; (pack = queue.pop());) {
    const path = `city/${pack.file}`, file = new URL(path, src);
    if ((await stat(file)).size !== pack.bytes) throw new Error(`Incomplete tile: ${path}`);
    bytes += pack.bytes;
    const data = await readFile(file);
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 24);
    pack.file = `${pack.file.slice(0, -4)}.${hash}.bin`;
    const target = `tiles/${pack.file}`;
    if (pack.bytes <= limit) {
      await copyFile(file, new URL(target, out), constants.COPYFILE_FICLONE);
      continue;
    }
    // Cloudflare accepts files up to 25 MiB. Preserve all offsets in the original pack.
    pack.parts = Math.ceil(data.length / limit);
    for (let i = 0; i < pack.parts; i++) {
      await writeFile(new URL(`${target}.${i}`, out), data.subarray(i * limit, (i + 1) * limit));
    }
  }
}
await Promise.all(Array.from({ length: 8 }, copyTiles));
index.directory = 'tiles';
await writeFile(new URL('city.json', out), JSON.stringify(index));
// Only content-addressed URLs can skip revalidation across deployments.
await writeFile(new URL('../_headers', out), `/photo/tiles/*
  Cache-Control: public, max-age=31536000, immutable
/assets/*
  Cache-Control: public, max-age=31536000, immutable
`);
console.log(`Exported ${packs.size} packs (${bytes} bytes) from ${index.chunks.length} chunks.`);
