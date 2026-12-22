import type { Pack } from "./tile.worker";

export const MiB = 1024 * 1024;
export const textureEdge = (tier: number) => tier === 0 ? 128 : 192;

// Budget decoded buffers, not download size. A JPEG becomes RGBA plus mipmaps.
// The worker caps both dimensions before it transfers the pixels to the page.
export function tileBytes(pack: Pack, tier: number) {
  const texture = Math.ceil(textureEdge(tier) ** 2 * 4 * 4 / 3);
  return pack.records.reduce((bytes, record) =>
    bytes + texture + record.pos[1] * 4 + record.index[1] * 4, 0);
}

type Candidate = { rank: number; far: number; near: number };

// Give nearby blocks detail, but leave at least two thirds of the budget for
// coverage. Selecting from scratch prevents a slow pan from growing the cache.
export function selectTiles<T extends Candidate>(visible: T[], limit: number) {
  const selected = new Map<T, number>();
  let remaining = limit, detail = limit / 3;
  for (const block of visible.sort((a, b) => a.rank - b.rank)) {
    if (block.near && block.near <= detail && block.near <= remaining) {
      selected.set(block, 1);
      detail -= block.near;
      remaining -= block.near;
    } else if (block.far <= remaining) {
      selected.set(block, 0);
      remaining -= block.far;
    }
  }
  return selected;
}
