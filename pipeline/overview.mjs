// Bake the saved, textured base meshes into one small image for cold starts and camera turns.
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const root = new URL('../data/photo/', import.meta.url);
const { chunks } = JSON.parse(await readFile(new URL('city.json', root), 'utf8'));
const size = 3072, span = 26000, scale = size / span;
const rgb = Buffer.alloc(size * size * 3);
const depth = new Float32Array(size * size).fill(-Infinity);

function rasterize(pack, record, pixels, width, height) {
  const view = (type, [offset, n]) => new type(pack.buffer, pack.byteOffset + offset, n);
  const xyz = view(Float32Array, record.pos), uv = view(Float32Array, record.uv), ix = view(Uint32Array, record.index);
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i], b = ix[i + 1], c = ix[i + 2];
    const x = xyz[3*a] * scale + (size-1)/2, z = xyz[3*a+2] * scale + (size-1)/2;
    const bx = (xyz[3*b] - xyz[3*a]) * scale, bz = (xyz[3*b+2] - xyz[3*a+2]) * scale;
    const cx = (xyz[3*c] - xyz[3*a]) * scale, cz = (xyz[3*c+2] - xyz[3*a+2]) * scale;
    const det = bx*cz - bz*cx;
    if (Math.abs(det) < 1e-7) continue;
    const x0 = Math.max(0, Math.ceil(x + Math.min(0,bx,cx))), x1 = Math.min(size-1, x + Math.max(0,bx,cx));
    const z0 = Math.max(0, Math.ceil(z + Math.min(0,bz,cz))), z1 = Math.min(size-1, z + Math.max(0,bz,cz));
    for (let row=z0; row<=z1; row++) for (let col=x0; col<=x1; col++) {
      const v = ((col-x)*cz - (row-z)*cx)/det, w = (bx*(row-z) - bz*(col-x))/det, u = 1-v-w;
      if (Math.min(u,v,w) < -1e-5) continue;
      const out = row*size + col, y = u*xyz[3*a+1] + v*xyz[3*b+1] + w*xyz[3*c+1];
      if (depth[out] >= y) continue;
      depth[out] = y;
      const s = u*uv[2*a] + v*uv[2*b] + w*uv[2*c], t = u*uv[2*a+1] + v*uv[2*b+1] + w*uv[2*c+1];
      const src = 3*(Math.round((1-t)*(height-1))*width + Math.round(s*(width-1)));
      for (let k=0;k<3;k++) rgb[3*out+k] = pixels[src+k];
    }
  }
}
const queue = chunks.map(c => c.far).filter(Boolean);
async function bake() {
  for (let tile; (tile = queue.pop());) {
    const pack = await readFile(new URL(`city/${tile.file}`, root));
    for (const rec of tile.records) {
      const [start, length] = rec.image;
      const {data, info} = await sharp(pack.subarray(start, start + length)).toColourspace('srgb').removeAlpha().raw().toBuffer({resolveWithObject:true});
      rasterize(pack, rec, data, info.width, info.height);
    }
  }
}
await Promise.all(Array.from({length: 6}, bake));
// Extend edge pixels across capture boundaries and small seams.
for (let row=0; row<size; row++) {
  let last = -1;
  for (let i=row*size; i<(row+1)*size; i++) {
    if (Number.isFinite(depth[i])) {
      if (last === -1) for (let j=row*size; j<i; j++) rgb.copy(rgb, j*3, i*3, i*3+3);
      last = i;
    } else if (last !== -1) rgb.copy(rgb, i*3, last*3, last*3+3);
  }
}
for (const edge of [0, size-1]) {
  const step = edge === 0 ? 1 : -1;
  let row = edge;
  while (row >= 0 && row < size && !Number.isFinite(depth[row*size+size/2])) row += step;
  if (row < 0 || row >= size) throw new Error('Missing center of overview');
  for (let i=edge; i !== row; i+=step) rgb.copy(rgb, i*size*3, row*size*3, (row+1)*size*3);
}
const image = await sharp(rgb, {raw:{width:size,height:size,channels:3}}).resize(1792).webp({quality:64}).toBuffer();
await writeFile(new URL('../src/overview.webp', import.meta.url), image);
console.log(`Overview: ${image.length} bytes`);
