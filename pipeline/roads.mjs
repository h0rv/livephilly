import { readFile, writeFile } from "node:fs/promises";

const DIR = new URL("../data/photo/", import.meta.url).pathname, CELL = 3, STEP = 6;
const index = JSON.parse(await readFile(`${DIR}city.json`, "utf8")), packs = index.chunks.map((c) => c.near).filter(Boolean);
const x0 = Math.min(...packs.map((p) => p.bounds[0])), z0 = Math.min(...packs.map((p) => p.bounds[1])), nx = Math.ceil((Math.max(...packs.map((p) => p.bounds[2])) - x0) / CELL), nz = Math.ceil((Math.max(...packs.map((p) => p.bounds[3])) - z0) / CELL);
const top = new Float32Array(nx * nz).fill(NaN);
for (const p of packs) {
  const b = await readFile(`${DIR}city/${p.file}`), buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  for (const r of p.records) {
    const v = new Float32Array(buf, ...r.pos), ix = new Uint32Array(buf, ...r.index);
    for (let i = 0; i < ix.length; i += 3) {
      const [a, c, d] = [3 * ix[i], 3 * ix[i + 1], 3 * ix[i + 2]], ax = (v[a] - x0) / CELL - 0.5, az = (v[a + 2] - z0) / CELL - 0.5, bx = (v[c] - x0) / CELL - 0.5, bz = (v[c + 2] - z0) / CELL - 0.5, cx = (v[d] - x0) / CELL - 0.5, cz = (v[d + 2] - z0) / CELL - 0.5;
      const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(area) < 1e-9) continue;
      for (let z = Math.max(0, Math.ceil(Math.min(az, bz, cz))); z <= Math.min(nz - 1, Math.max(az, bz, cz)); z++) for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= Math.min(nx - 1, Math.max(ax, bx, cx)); x++) {
        const w1 = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area, w2 = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
        if (w1 < -1e-4 || w2 < -1e-4 || w1 + w2 > 1.0001) continue;
        const y = v[a + 1] * (1 - w1 - w2) + v[c + 1] * w1 + v[d + 1] * w2 - index.ground, k = z * nx + x;
        if (!(top[k] >= y)) top[k] = y;
      }
    }
  }
}
const gc = 12, gx = x0, gz = z0, gnx = Math.ceil((nx * CELL) / gc) + 1, gnz = Math.ceil((nz * CELL) / gc) + 1, REACH = 4;
let low = new Float32Array(gnx * gnz).fill(NaN);
for (let j = 0; j < gnz; j++) for (let i = 0; i < gnx; i++) {
  const a = [];
  for (let z = j * 4 - 2; z < j * 4 + 2; z++) for (let x = i * 4 - 2; x < i * 4 + 2; x++) { const y = z >= 0 && x >= 0 && z < nz && x < nx ? top[z * nx + x] : NaN; if (!Number.isNaN(y)) a.push(y); }
  if (a.length) low[j * gnx + i] = a.sort((p, q) => p - q)[Math.floor(a.length * 0.15)];
}
const pass = (src, r, f) => Float32Array.from(src, (_, k) => {
  const x = k % gnx, z = (k / gnx) | 0, a = [];
  for (let j = Math.max(0, z - r); j <= Math.min(gnz - 1, z + r); j++) for (let i = Math.max(0, x - r); i <= Math.min(gnx - 1, x + r); i++) { const v = src[j * gnx + i]; if (!Number.isNaN(v)) a.push(v); }
  return a.length ? f(a) : NaN;
});
const second = (a) => a.sort((p, q) => p - q)[Math.min(1, a.length - 1)];
const top2 = (a) => Math.max(...a), open = (r) => pass(pass(low, r, second), r, top2), wide = open(13);
low = pass(open(REACH).map((v, i) => (v - wide[i] > 9 ? wide[i] : v)), 1, (a) => a.reduce((t, v) => t + v, 0) / a.length);
const gh = Int16Array.from(low, (v) => (Number.isNaN(v) ? 0 : Math.round(v * 10)));
await writeFile(`${DIR}ground.bin`, Buffer.concat([Buffer.from(new Float32Array([gx, gz, gc, gnx, gnz]).buffer), Buffer.from(gh.buffer)]));
const ground = (x, z) => gh[Math.min(gnz - 1, Math.max(0, Math.round((z - gz) / gc))) * gnx + Math.min(gnx - 1, Math.max(0, Math.round((x - gx) / gc)))] / 10;
const median = (a) => a.sort((p, q) => p - q)[a.length >> 1];
function deck(x, z) {
  const u = Math.floor((x - x0) / CELL), w = Math.floor((z - z0) / CELL), a = [];
  if (u < 2 || w < 2 || u > nx - 3 || w > nz - 3) return NaN;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const y = top[(w + j) * nx + u + i]; if (!Number.isNaN(y)) a.push(y); }
  if (a.length < 6) return NaN;
  a.sort((p, q) => p - q);
  return a[a.length - 2] - a[1] < 1.3 && a[2] - ground(x, z) > 2.5 ? median(a) : NaN;
}
function street(x, z) {
  const u = Math.floor((x - x0) / CELL), w = Math.floor((z - z0) / CELL), a = [], g = ground(x, z);
  if (u < 2 || w < 2 || u > nx - 3 || w > nz - 3) return NaN;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const y = top[(w + j) * nx + u + i]; if (!Number.isNaN(y)) a.push(y); }
  if (a.length < 6) return NaN;
  a.sort((p, q) => p - q);
  const y = a[Math.floor(a.length * 0.25)], flat = a[Math.floor(a.length * 0.6)] - a[Math.floor(a.length * 0.1)] < 1.5;
  return y > g - 1.5 && y < g + (flat ? 5 : 2.5) ? y : NaN;
}
function smooth(raw, base) {
  return raw.map((_, i) => { const a = raw.slice(Math.max(0, i - 7), i + 8).filter((v) => !Number.isNaN(v)); return a.length > 3 ? median(a) : base[i]; });
}
const routes = JSON.parse(await readFile(new URL("../public/data/routes.json", import.meta.url), "utf8")), head = {}, out = [];
let n = 0, raised = 0;
function profile(p) {
  const pts = [];
  let carry = 0;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const l = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    for (; carry <= l; carry += STEP) pts.push([p[i] + ((p[i + 2] - p[i]) * carry) / (l || 1), p[i + 1] + ((p[i + 3] - p[i + 1]) * carry) / (l || 1)]);
    carry -= l;
  }
  const d = pts.map(([x, z]) => deck(x, z)), base = smooth(pts.map(([x, z]) => street(x, z)), pts.map(([x, z]) => ground(x, z)));
  for (let i = 0; i < d.length; i++) if (Number.isNaN(d[i])) { let a = i - 1, b = i + 1; while (b < d.length && Number.isNaN(d[b]) && b - a < 7) b++; if (a >= 0 && !Number.isNaN(d[a]) && b < d.length && !Number.isNaN(d[b])) for (let k = i; k < b; k++) d[k] = d[a] + ((d[b] - d[a]) * (k - a)) / (b - a); }
  for (let i = 0; i < d.length;) { if (Number.isNaN(d[i])) { i++; continue; } let e = i; while (e < d.length && !Number.isNaN(d[e])) e++; const meets = (k, n) => k < 0 || k >= d.length || Math.abs(d[n] - base[k]) < 4; if ((e - i) * STEP < 42 || !meets(i - 2, i) || !meets(e + 1, e - 1)) d.fill(NaN, i, e); i = e; }
  const y = d.map((v, i) => { if (Number.isNaN(v)) return base[i]; const a = d.slice(Math.max(0, i - 4), i + 5).filter((q) => !Number.isNaN(q)); raised++; return median(a); });
  for (let i = 1; i < y.length; i++) y[i] = Math.max(y[i], y[i - 1] - 0.09 * STEP);
  for (let i = y.length - 2; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1] - 0.09 * STEP);
  return y;
}
for (const [route, r] of Object.entries(routes)) {
  if (r.type === 1) continue;
  for (const h of r.shapes) {
    const y = profile(h.p);
    head[`${route}/${h.id}`] = [n, y.length]; n += y.length; out.push(Int16Array.from(y, (v) => Math.round(v * 10)));
  }
}
const j = Buffer.from(JSON.stringify(head)), pad = Buffer.alloc((4 - (j.length % 4)) % 4, 32), len = Buffer.alloc(4); len.writeUInt32LE(j.length + pad.length);
await writeFile(`${DIR}roads.bin`, Buffer.concat([len, j, pad, ...out.map((a) => Buffer.from(a.buffer))]));
console.log(`${Object.keys(head).length} paths, ${n} points, ${((100 * raised) / n).toFixed(1)}% on a deck`);
for (const [name, x, z] of [["Walnut", -66, 187], ["City Hall", -161, 172], ["South Philly", 100, 2400], ["Delaware", 2600, 0], ["Temple", 700, -3000], ["West", -4000, -400]]) console.log(name, ground(x, z));
const all = Buffer.concat(out.map((a) => Buffer.from(a.buffer))), ys = new Int16Array(all.buffer.slice(all.byteOffset, all.byteOffset + all.length));
for (const [name, lon, lat] of [["Walnut St Bridge", -75.1822, 39.9517], ["South St Bridge", -75.1868, 39.9468], ["Ben Franklin Bridge", -75.1347, 39.9530], ["12th St under Convention Center", -75.1592, 39.9545]]) {
  const x = (lon + 75.1636) * 111320 * Math.cos((39.9526 * Math.PI) / 180), z = -(lat - 39.9526) * 111132, near = [];
  for (const [route, r] of Object.entries(routes)) if (r.type !== 1) for (const h of r.shapes) {
    let i = 0, carry = 0; const p = h.p, [at] = head[`${route}/${h.id}`];
    for (let k = 0; k + 3 < p.length; k += 2) { const l = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]); for (; carry <= l; carry += STEP) { const X = p[k] + ((p[k + 2] - p[k]) * carry) / (l || 1), Z = p[k + 1] + ((p[k + 3] - p[k + 1]) * carry) / (l || 1); if (Math.hypot(X - x, Z - z) < 45) near.push(ys[at + i] / 10); i++; } carry -= l; }
  }
  near.sort((a, b) => a - b); console.log(name, "ground", ground(x, z), "route height", near[near.length >> 1], "max", near.at(-1), `(${near.length} points)`);
}

const CITY = "https://services.arcgis.com/fLeGjb7u4uXqeF9q/arcgis/rest/services", raw = new URL("../data/raw/", import.meta.url);
async function layer(name, service, fields, key) {
  const file = new URL(`${name}.json`, raw);
  try { return JSON.parse(await readFile(file, "utf8")); } catch (e) { if (e.code !== "ENOENT") throw e; }
  const all = [];
  for (let more = true; more;) {
    const q = new URLSearchParams({ where: "1=1", geometry: "-75.215,39.892,-75.123,39.987", geometryType: "esriGeometryEnvelope", inSR: 4326, outSR: 4326, spatialRel: "esriSpatialRelIntersects", outFields: fields, orderByFields: key, resultOffset: all.length, resultRecordCount: 2000, geometryPrecision: 7, f: "geojson" });
    const r = await fetch(`${CITY}/${service}/FeatureServer/0/query?${q}`), d = await r.json();
    if (!d.features) throw new Error(`${service}: ${JSON.stringify(d.error ?? r.status)}`);
    all.push(...d.features); more = d.features.length === 2000;
  }
  await writeFile(file, JSON.stringify(all));
  return all;
}
const [streets, signals] = await Promise.all([layer("street-nodes", "Street_Centerline", "seg_id,fnode_,tnode_,class,oneway,st_name", "seg_id"), layer("signals", "Signalized_Intersections", "OBJECTID,STOPTYPE,NODE_ID", "OBJECTID")]);
const lights = new Set(signals.filter((f) => f.properties.STOPTYPE !== "All Way").map((f) => f.properties.NODE_ID)), KX = 111320 * Math.cos((39.9526 * Math.PI) / 180);
const ids = new Map(), nodes = [], edges = [];
const node = (id, [x, z]) => { if (!ids.has(id)) { ids.set(id, nodes.length); nodes.push({ x, z, light: lights.has(id), ends: [] }); } return ids.get(id); };
for (const f of streets) {
  const { class: kind, oneway, fnode_, tnode_ } = f.properties;
  if (![1, 2, 3, 4, 5, 9, 10].includes(kind) || f.geometry?.type !== "LineString" || fnode_ === tnode_) continue;
  const p = f.geometry.coordinates.map(([lon, lat]) => [(lon + 75.1636) * KX, -(lat - 39.9526) * 111132]);
  if (p.some(([x, z]) => x < -4500 || x > 3400 || z < -3700 || z > 6500)) continue;
  const y = profile(p.flat());
  if (y.length < 2) continue;
  const e = { a: node(fnode_, p[0]), b: node(tnode_, p.at(-1)), kind, way: oneway === "FT" ? 1 : oneway === "TF" ? 2 : 0, p, y };
  nodes[e.a].ends.push([e, 0]); nodes[e.b].ends.push([e, 1]); edges.push(e);
}
for (const v of nodes) {
  const at = median(v.ends.map(([e, end]) => (end ? e.y.at(-1) : e.y[0])));
  for (const [e, end] of v.ends) { const m = Math.min(5, e.y.length >> 1 || 1), d = at - (end ? e.y.at(-1) : e.y[0]); for (let i = 0; i < m; i++) e.y[end ? e.y.length - 1 - i : i] += d * (1 - i / m); }
}
const ints = [nodes.flatMap((v) => [Math.round(v.x * 4), Math.round(v.z * 4), +v.light]), edges.flatMap((e) => [e.a, e.b, e.kind, e.way, e.p.length, e.y.length]), edges.flatMap((e) => e.p.flatMap(([x, z]) => [Math.round(x * 4), Math.round(z * 4)])), edges.flatMap((e) => e.y.map((v) => Math.round(v * 10)))];
await writeFile(new URL("../public/data/streets.bin", import.meta.url), Buffer.concat([Buffer.from(new Uint32Array(ints.map((a) => a.length)).buffer), ...ints.map((a) => Buffer.from(Int16Array.from(a).buffer))]));
console.log(`${edges.length} streets, ${nodes.length} intersections, ${nodes.filter((v) => v.light).length} with signals`);
