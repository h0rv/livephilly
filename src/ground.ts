import { onBridge } from "./bridge";

let grid: { x0: number; z0: number; cell: number; nx: number; nz: number; h: Int16Array } | null = null;
export async function loadGround(url = "/photo/ground.bin", drop = 0) {
  const r = await fetch(url);
  if (!r.ok) return;
  const b = await r.arrayBuffer(), [x0, z0, cell, nx, nz] = new Float32Array(b, 0, 5) as unknown as [number, number, number, number, number];
  grid = { x0, z0, cell, nx, nz, h: new Int16Array(b, 20).map((v) => v - drop * 10) };
}
let round = false;
export const bendGround = () => { round = true; };
export const dip = (x: number, z: number) => (round ? (x * x + z * z) / 12.74e6 : 0);
export const heightGrid = () => grid;
export function lift(x: number, z: number) {
  if (!grid) return 0;
  const { x0, z0, cell, nx, nz, h } = grid, u = Math.min(nx - 1.001, Math.max(0, (x - x0) / cell)), v = Math.min(nz - 1.001, Math.max(0, (z - z0) / cell));
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * nx + i;
  const y = ((h[k]! * (1 - a) + h[k + 1]! * a) * (1 - b) + (h[k + nx]! * (1 - a) + h[k + nx + 1]! * a) * b) / 10;
  return (onBridge(x, z) > 0 ? Math.max(0, y) : y) - dip(x, z);
}
