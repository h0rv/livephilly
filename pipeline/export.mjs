import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';

const src = new URL('../data/photo/', import.meta.url);
const out = new URL('../dist/photo/', import.meta.url);
const index = JSON.parse(await readFile(new URL('city.json', src), 'utf8'));
const limit = 24 * 1024 ** 2;
await mkdir(new URL('city/', out), { recursive: true });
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
    if (pack.bytes <= limit) {
      await copyFile(file, new URL(path, out), constants.COPYFILE_FICLONE);
      continue;
    }
    // Cloudflare accepts files up to 25 MiB. Preserve all offsets in the original pack.
    const data = await readFile(file);
    pack.parts = Math.ceil(data.length / limit);
    for (let i = 0; i < pack.parts; i++) {
      await writeFile(new URL(`${path}.${i}`, out), data.subarray(i * limit, (i + 1) * limit));
    }
  }
}
await Promise.all(Array.from({ length: 8 }, copyTiles));
await writeFile(new URL('city.json', out), JSON.stringify(index));
console.log(`Exported ${packs.size} packs (${bytes} bytes) from ${index.chunks.length} chunks.`);
