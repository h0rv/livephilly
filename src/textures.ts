import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from "three";

export const TILE = { brick: 1.6, ashlar: 3.2, concrete: 4.8, panel: 4, gravel: 3, membrane: 6 };
const N = 256;

export function materialTextures() {
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const grid = (n: number) => Array.from({ length: n * n }, rnd);
  const g16 = grid(16), g64 = grid(64), g128 = grid(128);
  const noise = (g: number[], n: number, x: number, y: number) => {
    const u = (x / N) * n, v = (y / N) * n, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const at = (p: number, q: number) => g[(q % n) * n + (p % n)]!;
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  const blocks = (cols: number, rows: number, gapX: number, gapY: number, vary: number, joint: number) => {
    const tone = Array.from({ length: cols * rows }, rnd);
    return (x: number, y: number): [number, number, number] => {
      const r = Math.floor((y / N) * rows), sx = (x + (r % 2 ? N / cols / 2 : 0)) % N, c = Math.floor((sx / N) * cols);
      const fx = sx - (c * N) / cols, fy = y - (r * N) / rows;
      const inJoint = fx < gapX || fy < gapY;
      return [inJoint ? joint : 1 - vary * 0.5 + vary * tone[r * cols + c]!, inJoint ? 0 : 1, inJoint ? 0.95 : 0.84];
    };
  };
  const layers: ((x: number, y: number) => [number, number, number])[] = [
    blocks(8, 24, 1.4, 1.6, 0.2, 0.86),
    blocks(4, 8, 1.4, 1.4, 0.08, 0.84),
    (x, y) => { const j = x % 128 < 1.5 || y % 128 < 1.5; return [(j ? 0.88 : 0.97) + 0.05 * noise(g16, 16, x, y), j ? 0 : 1, 0.88]; },
    (x) => { const j = x % 32 < 2; return [j ? 0.86 : 1, j ? 0 : 1, 0.5]; },
    (x, y) => { const v = noise(g128, 128, x, y); return [0.9 + 0.16 * v, v * 0.6, 0.98]; },
    (x, y) => { const j = x % 85.4 < 1.6; return [(j ? 0.88 : 0.96) + 0.06 * noise(g64, 64, x, y) * noise(g16, 16, x, y), j ? 0.4 : 0, 0.8]; },
  ];
  const data = new Uint8Array(N * N * 4 * layers.length), h = new Float32Array(N * N);
  layers.forEach((f, l) => {
    const base = l * N * N * 4;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const [a, height, r] = f(x, y), o = base + (y * N + x) * 4;
      h[y * N + x] = height; data[o] = Math.min(255, a * 220); data[o + 3] = r * 255;
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const o = base + (y * N + x) * 4;
      data[o + 1] = 127.5 + 60 * (h[y * N + ((x + N - 1) % N)]! - h[y * N + ((x + 1) % N)]!);
      data[o + 2] = 127.5 + 60 * (h[((y + N - 1) % N) * N + x]! - h[((y + 1) % N) * N + x]!);
    }
  });
  const t = new DataArrayTexture(data, N, N, layers.length);
  t.format = RGBAFormat; t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
