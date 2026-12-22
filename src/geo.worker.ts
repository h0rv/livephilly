import { ShapeUtils, Vector2 } from "three";

export type Chunk = { position: Float32Array; normal: Int8Array; fac: Uint16Array; edge: Uint16Array; index: Uint32Array };
export type Flat = { kind: number; position: Float32Array; index: Uint32Array };
export type GeoResult = { chunks: Chunk[]; flats: Flat[]; count: number };

const UNIT = 0.25;
const CELL = 900;

function reader(buf: ArrayBuffer) {
  const v = new DataView(buf);
  let o = 4;
  const u16 = () => { const x = v.getUint16(o, true); o += 2; return x; };
  const u8 = () => v.getUint8(o++);
  const rings = (fix: boolean) => {
    const out: Vector2[][] = [];
    const n = u16();
    for (let i = 0; i < n; i++) {
      const len = u16();
      const r: Vector2[] = [];
      for (let k = 0; k < len; k++) { r.push(new Vector2(v.getInt16(o, true) * UNIT, v.getInt16(o + 2, true) * UNIT)); o += 4; }
      if (fix && ShapeUtils.area(r) < 0 !== i > 0) r.reverse();
      out.push(r);
    }
    return out;
  };
  const bytes = (n: number) => { const x = new Uint8Array(buf, o, n); o += n; return x; };
  return { count: v.getUint32(0, true), u16, u8, rings, bytes };
}

type V3 = [number, number, number];
const TRIM = 11, SLOPE = 12, STONE = 13, AWNING = 14, UNIT_BOX = 15, ROOF = 16, TANK = 30;

class Builder {
  p: number[] = []; n: number[] = []; f: number[] = []; e: number[] = []; i: number[] = [];
  constructor(public h = 0, public seed = 0, public lo = 0, public tone = 0) {}
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, style: number, len = 0, kind = 0) {
    this.p.push(x, y, z); this.n.push(nx * 127, ny * 127, nz * 127, 0);
    this.f.push(Math.min(65535, u * 100), this.h * 10, this.seed, style); this.e.push(Math.min(65535, len * 100), kind, this.lo * 10, this.tone);
    return this.p.length / 3 - 1;
  }
  tri(a: V3, b: V3, c: V3) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-6) return;
    const s = ny < 0 ? -1 : 1;
    nx *= s / l; ny *= s / l; nz *= s / l;
    for (const v of s < 0 ? [a, c, b] : [a, b, c]) this.i.push(this.vert(v[0], v[1], v[2], nx, ny, nz, 0, SLOPE));
  }
  quad(a: V3, b: V3, c: V3, d: V3, n: V3, style: number) {
    const i = this.vert(...a, ...n, 0, style); this.vert(...b, ...n, 1, style); this.vert(...c, ...n, 1, style); this.vert(...d, ...n, 0, style);
    const cx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), cy = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), cz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (cx * n[0] + cy * n[1] + cz * n[2] > 0) this.i.push(i, i + 1, i + 2, i, i + 2, i + 3); else this.i.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }
  ledge(a: Vector2, d: Vector2, s0: number, s1: number, y0: number, y1: number, out: number, style: number, ends: boolean, under: boolean) {
    const nx = d.y, nz = -d.x;
    const at = (s: number, y: number, o: number): V3 => [a.x + d.x * s + nx * o, y, a.y + d.y * s + nz * o];
    this.quad(at(s0, y0, out), at(s1, y0, out), at(s1, y1, out), at(s0, y1, out), [nx, 0, nz], style);
    this.quad(at(s0, y1, 0), at(s1, y1, 0), at(s1, y1, out), at(s0, y1, out), [0, 1, 0], style);
    if (under) this.quad(at(s0, y0, 0), at(s1, y0, 0), at(s1, y0, out), at(s0, y0, out), [0, -1, 0], style);
    if (ends) {
      this.quad(at(s0, y0, 0), at(s0, y0, out), at(s0, y1, out), at(s0, y1, 0), [-d.x, 0, -d.y], style);
      this.quad(at(s1, y0, 0), at(s1, y0, out), at(s1, y1, out), at(s1, y1, 0), [d.x, 0, d.y], style);
    }
  }
  box(c: Vector2, d: Vector2, hw: number, hd: number, y0: number, y1: number, style: number) {
    const k = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [c.x + d.x * hw * p! - d.y * hd * q!, c.y + d.y * hw * p! + d.x * hd * q!] as const);
    for (let i = 0; i < 4; i++) {
      const a = k[i]!, b = k[(i + 1) % 4]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], [(b[1] - a[1]) / l, 0, -(b[0] - a[0]) / l], style);
    }
    this.quad([k[0]![0], y1, k[0]![1]], [k[1]![0], y1, k[1]![1]], [k[2]![0], y1, k[2]![1]], [k[3]![0], y1, k[3]![1]], [0, 1, 0], style);
  }
}

const PROFILE: Record<number, [number, number][]> = { 1: [[1, 0], [0, 1]], 3: [[1, 0], [0.92, 0.38], [0.7, 0.71], [0.38, 0.92], [0, 1]] };

function inside(rings: Vector2[][], x: number, y: number) {
  let hit = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!, b = r[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

function rooftop(b: Builder, rings: Vector2[][], style: number, area: number, y: number, axis: Vector2) {
  const o = rings[0]!;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, s = b.seed + 1;
  for (const v of o) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); z0 = Math.min(z0, v.y); z1 = Math.max(z1, v.y); }
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
  const taken: [number, number, number][] = [];
  const put = (hw: number, hd: number, tries: number) => {
    for (let t = 0; t < tries; t++) {
      const c = t === 0 && !taken.length ? new Vector2((x0 + x1) / 2, (z0 + z1) / 2) : new Vector2(x0 + rnd() * (x1 - x0), z0 + rnd() * (z1 - z0)), r = Math.hypot(hw, hd) + 1;
      if (taken.some((q) => Math.hypot(q[0] - c.x, q[1] - c.y) < q[2] + r)) continue;
      if ([[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([p, q]) => inside(rings, c.x + (axis.x * p! * (hw + 1.2) - axis.y * q! * (hd + 1.2)), c.y + (axis.y * p! * (hw + 1.2) + axis.x * q! * (hd + 1.2))))) { taken.push([c.x, c.y, r]); return c; }
    }
    return null;
  };
  const w = Math.sqrt(area);
  if (b.h > 14 && style !== 7) { const hw = Math.min(16, w * 0.2), hd = Math.min(9, w * 0.13), c = put(hw, hd, 6); if (c) b.box(c, axis, hw, hd, y, y + (b.h > 60 ? 6 : 3.8), UNIT_BOX); }
  if (style === 4 && b.h > 24 && b.seed % 4 === 0) {
    const c = put(2, 2, 6);
    if (c) for (let k = 0; k < 8; k++) {
      const p = (k / 8) * 6.2832, q = ((k + 1) / 8) * 6.2832, P: V3 = [c.x + Math.cos(p) * 1.9, y + 3, c.y + Math.sin(p) * 1.9], Q: V3 = [c.x + Math.cos(q) * 1.9, y + 3, c.y + Math.sin(q) * 1.9], m = (p + q) / 2;
      b.quad(P, Q, [Q[0], y + 7, Q[2]], [P[0], y + 7, P[2]], [Math.cos(m), 0, Math.sin(m)], TANK);
      b.tri([P[0], y + 7, P[2]], [Q[0], y + 7, Q[2]], [c.x, y + 8.4, c.y]);
      if (k % 2 === 0) b.box(new Vector2(P[0], P[2]).lerp(c, 0.15), axis, 0.12, 0.12, y, y + 3, UNIT_BOX);
    }
  }
  for (let k = Math.min(9, Math.floor(area / 260)); k > 0; k--) { const hw = 1 + rnd() * 1.4, hd = 0.8 + rnd() * 0.7, c = put(hw, hd, 3); if (c) b.box(c, axis, hw, hd, y, y + 1 + rnd() * 1.2, UNIT_BOX); }
}

function building(b: Builder, rings: Vector2[][], kinds: Uint8Array, style: number, roof: number, rh: number) {
  const { h, lo, seed, tone } = b, eave = h - (roof ? rh : 0), outer = rings[0]!;
  const area = Math.abs(ShapeUtils.area(outer));
  const parapet = !roof && style >= 4 && area > 120 ? 0.9 : 0, deck = eave - parapet;
  let e = 0, longest = 0;
  const axis = new Vector2(1, 0);
  for (const r of rings) for (let k = 0; k < r.length; k++) {
    const a = r[k]!, c = r[(k + 1) % r.length]!, kind = kinds[e++]!;
    const l = Math.hypot(c.x - a.x, c.y - a.y), d = new Vector2((c.x - a.x) / l, (c.y - a.y) / l);
    if (l > longest) { longest = l; axis.copy(d); }
    if (parapet) b.quad([a.x, deck, a.y], [c.x, deck, c.y], [c.x, eave, c.y], [a.x, eave, a.y], [-d.y, 0, d.x], UNIT_BOX);
    if (kind === 3) continue;
    const i0 = b.vert(a.x, lo, a.y, d.y, 0, -d.x, 0, style, l, kind);
    b.vert(c.x, lo, c.y, d.y, 0, -d.x, l, style, l, kind); b.vert(c.x, eave, c.y, d.y, 0, -d.x, l, style, l, kind); b.vert(a.x, eave, a.y, d.y, 0, -d.x, 0, style, l, kind);
    b.i.push(i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
    if (kind !== 2 || lo > 0 || l < 3) continue;
    const old = tone < 3;
    if (style < 4 && style !== 2 && old && l < 40) b.ledge(a, d, 0, l, h - 0.42, h + 0.14, 0.36, TRIM, true, true);
    else if (style === 4 && !roof) b.ledge(a, d, 0, l, h - 1.1, h + 0.05, h > 30 ? 1.1 : 0.7, TRIM, true, true);
    if ((style === 0 || style === 1) && l < 14) {
      const bays = Math.max(1, Math.floor(l / 2.1 + 0.3)), bw = l / bays, s = (seed & 1 ? 0.5 : bays - 0.5) * bw;
      b.ledge(a, d, s - 0.75, s + 0.75, 0, 0.3, 1.25, STONE, true, false);
      b.ledge(a, d, s - 0.75, s + 0.75, 0.3, 0.6, 0.8, STONE, true, false);
      if (style === 1) {
        b.ledge(a, d, 0.05, l - 0.05, 3.05, 3.35, 1.9, TRIM, true, true);
        for (const q of [0.25, l - 0.25]) b.box(new Vector2(a.x + d.x * q + d.y * 1.7, a.y + d.y * q - d.x * 1.7), d, 0.11, 0.11, 0, 3.05, TRIM);
      }
    }
    if (style === 3 && seed % 5 < 3) {
      const at = (s: number, y: number, o: number): V3 => [a.x + d.x * s + d.y * o, y, a.y + d.y * s - d.x * o], n: V3 = [d.y * 0.5, 0.86, -d.x * 0.5];
      b.quad(at(0.3, 3.25, 0.05), at(l - 0.3, 3.25, 0.05), at(l - 0.3, 2.65, 1.2), at(0.3, 2.65, 1.2), n, AWNING);
      b.quad(at(0.3, 2.4, 1.2), at(l - 0.3, 2.4, 1.2), at(l - 0.3, 2.65, 1.2), at(0.3, 2.65, 1.2), [d.y, 0, -d.x], AWNING);
    }
  }
  if (roof === 2 && outer.length === 4) {
    const len = (i: number) => outer[i]!.distanceTo(outer[(i + 1) % 4]!), s = len(0) < len(1) ? 0 : 1;
    const q = [0, 1, 2, 3].map((i) => outer[(i + s) % 4]!), at = (v: Vector2, y: number): V3 => [v.x, y, v.y];
    const m0 = at(q[0]!.clone().lerp(q[1]!, 0.5), h), m1 = at(q[2]!.clone().lerp(q[3]!, 0.5), h);
    const [p0, p1, p2, p3] = q.map((v) => at(v, eave)) as [V3, V3, V3, V3];
    b.tri(p1, p2, m1); b.tri(p1, m1, m0); b.tri(p3, p0, m0); b.tri(p3, m0, m1); b.tri(p0, p1, m0); b.tri(p2, p3, m1);
    return;
  }
  if (roof) {
    const cx = outer.reduce((s, v) => s + v.x, 0) / outer.length, cz = outer.reduce((s, v) => s + v.y, 0) / outer.length, prof = PROFILE[roof === 3 ? 3 : 1]!;
    for (let s = 0; s + 1 < prof.length; s++) {
      const [r0, y0] = prof[s]!, [r1, y1] = prof[s + 1]!, at = (v: Vector2, r: number, y: number): V3 => [cx + (v.x - cx) * r, eave + rh * y, cz + (v.y - cz) * r];
      for (let k = 0; k < outer.length; k++) {
        const v = outer[k]!, w = outer[(k + 1) % outer.length]!;
        b.tri(at(v, r0, y0), at(w, r0, y0), at(w, r1, y1));
        if (r1 > 0) b.tri(at(v, r0, y0), at(w, r1, y1), at(v, r1, y1));
      }
    }
    return;
  }
  const base = b.p.length / 3;
  for (const r of rings) for (const v of r) b.vert(v.x, deck, v.y, 0, 1, 0, 0, ROOF + style);
  for (const t of ShapeUtils.triangulateShape(outer, rings.slice(1))) b.i.push(base + t[0]!, base + t[2]!, base + t[1]!);
  if (style >= 4 && area > 420) rooftop(b, rings, style, area, deck, axis);
}

self.onmessage = (e: MessageEvent<{ buildings: ArrayBuffer; ground: ArrayBuffer }>) => {
  const r = reader(e.data.buildings);
  const cells = new Map<string, Builder>();
  for (let i = 0; i < r.count; i++) {
    const style = r.u8(), roof = r.u8(), h = r.u16() / 10, lo = r.u16() / 10, rh = r.u16() / 10, tone = r.u8(), seed = r.u16();
    const rings = r.rings(false), kinds = r.bytes(rings.reduce((s, q) => s + q.length, 0));
    const a = rings[0]![0]!;
    const key = `${Math.floor(a.x / CELL)},${Math.floor(a.y / CELL)}`;
    let b = cells.get(key);
    if (!b) cells.set(key, (b = new Builder()));
    b.h = h; b.lo = lo; b.tone = tone; b.seed = (Math.imul(seed + 1, 2654435761) >>> 16) & 0xffff;
    building(b, rings, kinds, style, roof, rh);
  }
  const chunks = [...cells.values()].map((b) => ({ position: new Float32Array(b.p), normal: new Int8Array(b.n), fac: new Uint16Array(b.f), edge: new Uint16Array(b.e), index: new Uint32Array(b.i) }));
  const g = reader(e.data.ground);
  const acc = [0, 1, 2, 3].map(() => ({ p: [] as number[], i: [] as number[] }));
  const Y = [0.35, 0.6, 0.15, 3];
  for (let i = 0; i < g.count; i++) {
    const kind = g.u8(), rings = g.rings(true), t = acc[kind]!;
    const base = t.p.length / 3;
    for (const q of rings) for (const v of q) t.p.push(v.x, Y[kind]!, v.y);
    for (const f of ShapeUtils.triangulateShape(rings[0]!, rings.slice(1))) t.i.push(base + f[0]!, base + f[2]!, base + f[1]!);
  }
  const flats = acc.map((t, kind) => ({ kind, position: new Float32Array(t.p), index: new Uint32Array(t.i) }));
  const out: GeoResult = { chunks, flats, count: r.count };
  self.postMessage(out, { transfer: [...chunks.flatMap((c) => [c.position.buffer, c.normal.buffer, c.fac.buffer, c.edge.buffer, c.index.buffer]), ...flats.flatMap((f) => [f.position.buffer, f.index.buffer])] });
};
