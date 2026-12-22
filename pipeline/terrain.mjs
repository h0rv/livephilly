import { mkdir, readFile, writeFile } from "node:fs/promises";

const RAW = new URL("../data/usgs/", import.meta.url).pathname, OUT = new URL("../public/data/", import.meta.url).pathname;
const LON0 = -75.1636, LAT0 = 39.9526, KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KZ = 111132;
const CELL = 4, SIDE = 800, X0 = -4400, Z0 = -3800, NX = 2400, NZ = 2800, STEP = 6;
await mkdir(RAW, { recursive: true });

async function block(i, j) {
  const file = `${RAW}${i}-${j}.f32`, cached = await readFile(file).catch(() => null);
  if (cached) return cached;
  const x = X0 + i * SIDE * CELL, z = Z0 + j * SIDE * CELL, box = [LON0 + x / KX, LAT0 - (z + SIDE * CELL) / KZ, LON0 + (x + SIDE * CELL) / KX, LAT0 - z / KZ];
  const q = new URLSearchParams({ bbox: box.join(","), bboxSR: "4326", imageSR: "4326", size: `${SIDE},${SIDE}`, format: "bip", pixelType: "F32", interpolation: "RSP_BilinearInterpolation", adjustAspectRatio: "false", f: "image" });
  const r = await fetch(`https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?${q}`, { signal: AbortSignal.timeout(60e3) });
  const b = Buffer.from(await r.arrayBuffer());
  if (!r.ok || b.length < SIDE * SIDE * 4) throw new Error(`USGS ${r.status} ${r.headers.get("content-type")} ${b.length} bytes: ${b.toString("utf8", 0, 200)}`);
  await writeFile(file, b.subarray(0, SIDE * SIDE * 4));
  return b.subarray(0, SIDE * SIDE * 4);
}
const h = new Float32Array(NX * NZ).fill(NaN), jobs = [];
for (let j = 0; j * SIDE < NZ; j++) for (let i = 0; i * SIDE < NX; i++) jobs.push([i, j]);
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let job; (job = jobs.shift());) {
    const b = await block(...job);
    for (let z = 0; z < SIDE; z++) for (let x = 0; x < SIDE; x++) {
      const X = job[0] * SIDE + x, Z = job[1] * SIDE + z, v = b.readFloatLE((z * SIDE + x) * 4);
      if (X < NX && Z < NZ && v > -60 && v < 400) h[Z * NX + X] = v;
    }
  }
}));
const missing = h.reduce((n, v) => n + Number.isNaN(v), 0);
const at = (x, z) => {
  const u = Math.min(NX - 1.001, Math.max(0, (x - X0) / CELL - 0.5)), w = Math.min(NZ - 1.001, Math.max(0, (z - Z0) / CELL - 0.5)), i = Math.floor(u), j = Math.floor(w), a = u - i, b = w - j, k = j * NX + i;
  return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + NX] * (1 - a) + h[k + NX + 1] * a) * b;
};

const GC = 12, gnx = Math.floor((NX * CELL) / GC), gnz = Math.floor((NZ * CELL) / GC), ground = new Int16Array(gnx * gnz);
for (let j = 0; j < gnz; j++) for (let i = 0; i < gnx; i++) { const y = at(X0 + i * GC, Z0 + j * GC); ground[j * gnx + i] = Number.isNaN(y) ? 0 : Math.round(y * 10); }
await writeFile(`${OUT}terrain.bin`, Buffer.concat([Buffer.from(new Float32Array([X0, Z0, GC, gnx, gnz]).buffer), Buffer.from(ground.buffer)]));

function slide(a, r, best) {
  const out = new Float32Array(a.length), q = [];
  let head = 0;
  for (let i = 0; i < a.length + r; i++) {
    if (i < a.length) { while (q.length > head && !best(a[q[q.length - 1]], a[i])) q.pop(); q.push(i); }
    if (i >= r) { while (q[head] < i - 2 * r) head++; out[i - r] = a[q[head]]; }
  }
  return out;
}
function span(y, metres, allowed) {
  const r = Math.round(metres / STEP), full = slide(slide(y, r, (a, b) => a > b), r, (a, b) => a < b);
  let moved = 0;
  for (let i = 0; i < y.length;) {
    if (full[i] - y[i] < 0.4) { i++; continue; }
    let e = i, deep = 0, low = Infinity;
    while (e < y.length && full[e] - y[e] >= 0.4) { deep = Math.max(deep, full[e] - y[e]); low = Math.min(low, y[e++]); }
    if (deep > 6 && allowed(low) && i > 0 && e < y.length) { const a = y[i - 1], b = y[e]; for (let k = i; k < e; k++) y[k] = Math.max(y[k], a + ((b - a) * (k - i + 1)) / (e - i + 1)); moved += e - i; }
    i = e;
  }
  return moved;
}
const routes = JSON.parse(await readFile(`${OUT}routes.json`, "utf8")), head = {}, out = [], marks = { "Walnut St Bridge": [-75.1822, 39.9517], "South St Bridge": [-75.1868, 39.9468], "12th St under Convention Center": [-75.1592, 39.9545], "City Hall": [-75.1636, 39.9512], "Market St Bridge": [-75.1805, 39.9545], "Girard Ave Bridge": [-75.1925, 39.9738], "22nd and Pine": [-75.1777, 39.9473], "Broad and Oregon": [-75.1716, 39.9155] }, seen = {};
let n = 0, raised = 0;
for (const [route, r] of Object.entries(routes)) {
  if (r.type === 1) continue;
  for (const s of r.shapes) {
    const p = s.p, pts = [];
    let carry = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      for (; carry <= l; carry += STEP) pts.push([p[i] + ((p[i + 2] - p[i]) * carry) / (l || 1), p[i + 1] + ((p[i + 3] - p[i + 1]) * carry) / (l || 1)]);
      carry -= l;
    }
    const y = Float32Array.from(pts, ([x, z]) => { const v = at(x, z); return Number.isNaN(v) ? 0 : v; });
    raised += span(y, 200, () => true) + span(y, 520, (low) => low < 3);
    for (let i = 1; i < y.length; i++) y[i] = Math.max(y[i], y[i - 1] - 0.1 * STEP);
    for (let i = y.length - 2; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1] - 0.1 * STEP);
    pts.forEach(([x, z], i) => { for (const [name, [lon, lat]] of Object.entries(marks)) if (Math.hypot(x - (lon - LON0) * KX, z + (lat - LAT0) * KZ) < 45) (seen[name] ??= []).push(y[i]); });
    head[`${route}/${s.id}`] = [n, y.length]; n += y.length; out.push(Int16Array.from(y, (v) => Math.round(v * 10)));
  }
}
const j = Buffer.from(JSON.stringify(head)), pad = Buffer.alloc((4 - (j.length % 4)) % 4, 32), len = Buffer.alloc(4); len.writeUInt32LE(j.length + pad.length);
await writeFile(`${OUT}roads.bin`, Buffer.concat([len, j, pad, ...out.map((a) => Buffer.from(a.buffer))]));
console.log(`${Object.keys(head).length} paths, ${n} points, ${((100 * raised) / n).toFixed(1)}% on bridges, ${missing} cells without data`);
for (const [name, [lon, lat]] of Object.entries(marks)) { const a = (seen[name] ?? []).sort((p, q) => p - q); console.log(name, "ground", at((lon - LON0) * KX, -(lat - LAT0) * KZ).toFixed(1), "route", a[a.length >> 1]?.toFixed(1)); }
