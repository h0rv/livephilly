import type { Pack } from "./tile.worker";

export const MiB = 1024 * 1024;
// Most images are twice as tall as they are wide. Limit area, not the long
// edge, so a 128 x 256 image doesn't reserve space for 256 x 256 pixels.
export const texturePixels = (tier: number, safe = false) => safe ? 128 ** 2 : [128 ** 2, 176 ** 2, 128 ** 2][tier]!;

// Budget decoded buffers, not download size. A JPEG becomes RGBA plus mipmaps.
// The worker caps area before it transfers the pixels to the page.
export function tileBytes(pack: Pack, tier: number, safe = false) {
  const texture = Math.ceil(texturePixels(tier, safe) * 4 * 4 / 3) + 16;
  return pack.records.reduce((bytes, record) =>
    bytes + texture + record.pos[1] * 4 + record.index[1] * 4, 0);
}

type Candidate = { rank: number; far: number; near: number; fine: number; fallback: number };

// Keep at least a third for coverage, even with a close-up in the center.
export function selectTiles<T extends Candidate>(visible: T[], limit: number) {
  const selected = new Map<T, number>();
  visible.sort((a, b) => a.rank - b.rank);
  let remaining = limit, detail = visible[0]?.fine ? limit * 2 / 3 : limit * 0.4;
  for (const block of visible) {
    if (block === visible[0] && block.fine && block.fine + block.fallback <= detail) {
      selected.set(block, 2);
      detail -= block.fine;
      // Keep the existing mesh on screen while the larger pack downloads.
      remaining -= block.fine + block.fallback;
    } else if (block.near && block.near <= detail && block.near <= remaining) {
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
