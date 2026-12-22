import { expect, test } from "bun:test";
import { MiB, selectTiles, tileBytes } from "../src/mobileTiles";

const block = (rank, near = 0, fine = 0, fallback = 0) => ({ rank, far: 3, near, fine, fallback });

test("a close-up keeps the previous mesh and leaves room for surrounding blocks", () => {
  const focus = block(0, 12, 32, 12);
  const foreground = block(1, 14);
  const visible = Array.from({ length: 60 }, (_, i) => block(i + 2));
  const selected = selectTiles([...visible, foreground, focus], 96);
  expect(selected.get(focus)).toBe(2);
  expect(selected.get(foreground)).toBe(1);
  expect([...selected.values()].filter(t => t === 0)).toHaveLength(12);
});

test("a large upgrade falls back to near detail, not a blank center", () => {
  const focus = block(0, 14, 58, 14);
  expect(selectTiles([focus], 96).get(focus)).toBe(1);
});

test("a full safe mode view stays within its tile budget", () => {
  const pack = { records: Array.from({ length: 12 }, () => ({ pos: [0, 9000], index: [0, 12000] })) };
  const far = tileBytes(pack, 0, true);
  const visible = Array.from({ length: 100 }, (_, rank) => ({ ...block(rank), far }));
  const selected = selectTiles(visible, 32 * MiB);
  expect(selected.size).toBe(Math.floor(32 * MiB / far));
  expect([...selected.values()].every(t => t === 0)).toBe(true);
});
