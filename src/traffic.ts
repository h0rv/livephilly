import type { Live } from "./live";
import type { ModelName } from "./models";
import { compact, safeMode } from "./device";

const GRID = 0.16, CYCLE = 60, STOP = 11;
const SPEED: Record<number, number> = { 1: 23, 2: 12.5, 3: 11, 4: 9.5, 5: 7, 9: 14, 10: 11 };
const BUSY: Record<number, number> = { 1: 3, 2: 5, 3: 3.4, 4: 1.7, 5: 0.35, 9: 1.2, 10: 1.2 };
const HOURS = [0.26, 0.17, 0.12, 0.1, 0.12, 0.24, 0.5, 0.82, 1, 0.86, 0.76, 0.78, 0.82, 0.82, 0.86, 0.94, 1, 1, 0.92, 0.78, 0.66, 0.56, 0.46, 0.36];
const PAINTS = ["#d9dbdc", "#d9dbdc", "#17191c", "#17191c", "#8d9296", "#8d9296", "#5b6167", "#5b6167", "#a9adb0", "#26375a", "#6e1f22", "#2d4036", "#8a7c66", "#3f6286"];
const KINDS: [ModelName, number][] = [["sedan", 4.7], ["suv", 4.75], ["suv", 4.75], ["sedan", 4.7], ["suv", 4.75], ["van", 6.2]];

type Lane = { id: number; from: number; to: number; kind: number; len: number; p: Float32Array; s: Float32Array; h: Int16Array; back: boolean; offset: number; ends: [number, number]; next: number[]; twin: number; cars: Car[] };
export type Car = { lane: Lane; prev: Lane | null; next: Lane | null; s: number; v: number; x: number; y: number; z: number; heading: number; model: ModelName; len: number; paint: string; show: number; gone: boolean; stuck: number; pace: number };

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
// Every viewer sees the same light at the same moment. The timing is invented; which corners have lights is not.
const green = (x: number, z: number, heading: number, seconds: number) => {
  const across = Math.abs(Math.cos(heading - GRID)) < 0.707, t = (((seconds - z * 0.045 + x * 0.04) % CYCLE) + CYCLE) % CYCLE;
  return across ? t > 30 && t < 56 : t < 26;
};

export async function loadTraffic(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`streets: ${r.status}`);
  const b = await r.arrayBuffer(), size = new Uint32Array(b, 0, 4);
  let at = 16;
  const [node, edge, point, high] = [...size].map((n) => { const a = new Int16Array(b, at, n); at += n * 2; return a; }) as [Int16Array, Int16Array, Int16Array, Int16Array];
  return new Traffic(node, edge, point, high);
}

export class Traffic {
  readonly cars: Car[] = [];
  private lanes: Lane[] = [];
  private odds: Float64Array;
  private wide: Float32Array;
  private buses = new Map<number, { x: number; z: number; heading: number; half: number }[]>();
  private cap = safeMode ? 0 : compact ? 900 : 5200;
  private started = false;

  outline() {
    const at: number[] = [], weight: number[] = [], seen = new Set<number>();
    for (const l of this.lanes) {
      if (seen.has(l.twin)) continue;
      seen.add(l.twin);
      const w = l.kind <= 2 ? 1 : l.kind === 3 ? 0.55 : l.kind === 4 ? 0.25 : 0;
      for (let i = 0; i + 1 < l.s.length; i++) for (const j of [i, i + 1]) { at.push(l.p[2 * j]!, this.rise(l, l.s[j]!), l.p[2 * j + 1]!); weight.push(w); }
    }
    return { position: new Float32Array(at), weight: new Float32Array(weight), count: seen.size };
  }

  constructor(private node: Int16Array, edge: Int16Array, point: Int16Array, high: Int16Array) {
    const out: Lane[][] = Array.from({ length: node.length / 3 }, () => []);
    this.wide = new Float32Array(node.length / 3).fill(9);
    let pa = 0, ha = 0;
    for (let e = 0; e < edge.length; e += 6) {
      const [a, z, kind, way, np, nh] = [edge[e]!, edge[e + 1]!, edge[e + 2]!, edge[e + 3]!, edge[e + 4]!, edge[e + 5]!], p = Float32Array.from(point.subarray(pa, pa + np * 2), (v) => v / 4), h = high.subarray(ha, ha + nh);
      pa += np * 2; ha += nh;
      this.wide[a] = Math.min(this.wide[a]!, kind); this.wide[z] = Math.min(this.wide[z]!, kind);
      const made: Lane[] = [];
      for (const back of [false, true]) {
        if ((back && way === 1) || (!back && way === 2)) continue;
        const q = back ? Float32Array.from(p, (_, i) => p[p.length - 2 - (i & ~1) + (i & 1)]!) : p, s = new Float32Array(np);
        for (let i = 1; i < np; i++) s[i] = s[i - 1]! + Math.hypot(q[2 * i]! - q[2 * i - 2]!, q[2 * i + 1]! - q[2 * i - 1]!);
        const n = q.length, len = s[np - 1]!, ends: [number, number] = [Math.atan2(q[2]! - q[0]!, q[1]! - q[3]!), Math.atan2(q[n - 2]! - q[n - 4]!, q[n - 3]! - q[n - 1]!)];
        if (len < 4) continue;
        for (const offset of way ? (kind <= 3 ? [-1.7, 1.7] : [0]) : kind === 2 ? [1.8, 5.1] : [1.9]) {
          const l: Lane = { id: this.lanes.length, from: back ? z : a, to: back ? a : z, kind, len, p: q, s, h, back, offset, ends, next: [], twin: e, cars: [] };
          this.lanes.push(l); made.push(l); out[l.from]!.push(l);
        }
      }
    }
    for (const l of this.lanes) l.next = out[l.to]!.filter((n) => n.twin !== l.twin && Math.abs(wrap(n.ends[0] - l.ends[1])) < 2.3 && (Math.abs(n.offset - l.offset) < 2.6 || !out[l.to]!.some((o) => o.twin === n.twin && o.back === n.back && Math.abs(o.offset - l.offset) < Math.abs(n.offset - l.offset)))).map((n) => n.id);
    let sum = 0;
    this.odds = Float64Array.from(this.lanes, (l) => (sum += l.len > 20 ? l.len * (BUSY[l.kind] ?? 0) * (1 + 3 * Math.exp(-((l.p[0]! / 1900) ** 2) - ((l.p[1]! + 100) / 1300) ** 2)) : 0));
  }

  private choose(l: Lane) {
    let total = 0;
    const w = l.next.map((i) => { const n = this.lanes[i]!, a = Math.abs(wrap(n.ends[0] - l.ends[1])), k = (a < 0.5 ? 6 : 1) * (0.25 + (BUSY[n.kind] ?? 0)); total += k; return k; });
    let r = Math.random() * total;
    for (let i = 0; i < w.length; i++) if ((r -= w[i]!) <= 0) return this.lanes[l.next[i]!]!;
    return null;
  }

  private spawn(show: number) {
    const r = Math.random() * this.odds.at(-1)!;
    let lo = 0, hi = this.odds.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.odds[m]! < r) lo = m + 1; else hi = m; }
    const lane = this.lanes[lo]!, s = 8 + Math.random() * (lane.len - 16);
    if (lane.cars.some((c) => Math.abs(c.s - s) < 13)) return;
    const [model, len] = KINDS[Math.floor(Math.random() ** 1.4 * KINDS.length)]!;
    const c: Car = { lane, prev: null, next: this.choose(lane), s, v: SPEED[lane.kind]! * 0.7, x: 0, y: 0, z: 0, heading: 0, model, len, paint: model === "van" ? "#dadbd8" : PAINTS[Math.floor(Math.random() * PAINTS.length)]!, show, gone: false, stuck: 0, pace: 0.85 + Math.random() * 0.3 };
    lane.cars.push(c); lane.cars.sort((a, b) => b.s - a.s); this.cars.push(c); this.place(c);
  }

  private spot(l: Lane, s: number): [number, number, number] {
    const S = l.s;
    let i = 0;
    while (i < S.length - 2 && S[i + 1]! < s) i++;
    const p = l.p, t = clamp((s - S[i]!) / (S[i + 1]! - S[i]! || 1), 0, 1), aim = (j: number): [number, number] => { const x = p[2 * j + 2]! - p[2 * j]!, z = p[2 * j + 3]! - p[2 * j + 1]!, d = Math.hypot(x, z) || 1; return [x / d, z / d]; };
    let [ux, uz] = aim(i);
    const bend = (j: number, away: number) => { if (j < 0 || j > S.length - 2 || away >= 8) return; const w = 0.5 * (1 - Math.max(0, away) / 8), [x, z] = aim(j); ux += (x - ux) * w; uz += (z - uz) * w; };
    bend(i - 1, s - S[i]!); bend(i + 1, S[i + 1]! - s);
    const d = Math.hypot(ux, uz) || 1;
    return [p[2 * i]! + (p[2 * i + 2]! - p[2 * i]!) * t - (uz / d) * l.offset, p[2 * i + 1]! + (p[2 * i + 3]! - p[2 * i + 1]!) * t + (ux / d) * l.offset, Math.atan2(ux, -uz)];
  }
  private rise(l: Lane, s: number) {
    const u = clamp((l.back ? l.len - s : s) / 6, 0, l.h.length - 1.001), i = Math.floor(u);
    return (l.h[i]! + ((l.h[i + 1] ?? l.h[i]!) - l.h[i]!) * (u - i)) / 10;
  }
  private place(c: Car) {
    const out = c.next && c.s > c.lane.len / 2, a = out ? c.lane : c.prev, b = out ? c.next : c.lane, l = c.lane;
    c.y = this.rise(l, c.s);
    if (a && b) {
      const r = Math.min(8, a.len * 0.45, b.len * 0.45), past = out ? c.s - l.len : c.s;
      if (Math.abs(past) < r) {
        const t = (past + r) / (2 * r), [x0, z0, h0] = this.spot(a, a.len - r), [x2, z2, h2] = this.spot(b, r);
        const ux = Math.sin(h0), uz = -Math.cos(h0), vx = Math.sin(h2), vz = -Math.cos(h2), k = Math.hypot(x2 - x0, z2 - z0) * 0.5;
        const x1 = x0 + ux * k, z1 = z0 + uz * k, x3 = x2 - vx * k, z3 = z2 - vz * k, q = 1 - t;
        c.x = q * q * q * x0 + 3 * q * q * t * x1 + 3 * q * t * t * x3 + t * t * t * x2; c.z = q * q * q * z0 + 3 * q * q * t * z1 + 3 * q * t * t * z3 + t * t * t * z2;
        c.heading = Math.atan2(q * q * (x1 - x0) + 2 * q * t * (x3 - x1) + t * t * (x2 - x3), -(q * q * (z1 - z0) + 2 * q * t * (z3 - z1) + t * t * (z2 - z3)));
        return;
      }
    }
    const [x, z, h] = this.spot(l, c.s);
    c.x = x; c.z = z; c.heading = h;
  }

  private watch(live: Live) {
    this.buses.clear();
    for (const v of live.vehicles.values()) {
      if (v.kind !== "bus" && v.kind !== "trolley") continue;
      const x = v.x + Math.cos(v.heading) * 2, z = v.z + Math.sin(v.heading) * 2, bus = { x: x - Math.sin(v.heading) * 6, z: z + Math.cos(v.heading) * 6, heading: v.heading, half: v.cars > 1 ? 9.5 : 6.5 };
      for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) { const k = (Math.floor(x / 40) + i) * 4096 + Math.floor(z / 40) + j, list = this.buses.get(k); if (list) list.push(bus); else this.buses.set(k, [bus]); }
    }
  }

  step(dt: number, seconds: number, live: Live | null) {
    if (!this.cap || dt <= 0) return;
    const hour = (seconds / 3600) % 24, i = Math.floor(hour), want = this.cap * (HOURS[i]! + (HOURS[(i + 1) % 24]! - HOURS[i]!) * (hour - i));
    if (!this.started) { for (let k = 0; k < want * 1.3 && this.cars.length < want; k++) this.spawn(1); this.started = true; }
    for (let k = 0; k < 6 && this.cars.length < want; k++) this.spawn(0);
    if (this.cars.length > want * 1.04) this.cars[Math.floor(Math.random() * this.cars.length)]!.gone = true;
    if (live) this.watch(live);
    for (const c of this.cars) {
      const l = c.lane, n = this.node, at = l.to * 3, k = l.cars.indexOf(c), lead = l.cars[k - 1], left = l.len - c.s, top = SPEED[l.kind]! * c.pace;
      let gap = lead ? lead.s - lead.len - c.s - 2 : Infinity, want = top, free = true;
      if (!lead) {
        if (n[at + 2] && left > STOP - 2 && !green(n[at]! / 4, n[at + 1]! / 4, l.ends[1], seconds) && left - STOP > (c.v * c.v) / 11 - 1) { gap = left - STOP; free = false; }
        else {
          const tail = c.next?.cars.at(-1);
          if (tail) gap = left + tail.s - tail.len - 2;
          if (c.next) { const a = Math.abs(wrap(c.next.ends[0] - l.ends[1])), corner = a > 0.5 ? 4 : !n[at + 2] && this.wide[l.to]! < l.kind ? 3.2 : Infinity; want = Math.min(want, Math.sqrt(corner * corner + 3.6 * Math.max(0, left - 5))); }
        }
      }
      if (c.prev && c.s < 9 && Math.abs(wrap(l.ends[0] - c.prev.ends[1])) > 0.5) want = Math.min(want, 4.5);
      let hit = false;
      const near = this.buses.get(Math.floor(c.x / 40) * 4096 + Math.floor(c.z / 40));
      if (near) for (const b of near) {
        const dx = b.x - c.x, dz = b.z - c.z, sn = Math.sin(c.heading), cs = Math.cos(c.heading), f = dx * sn - dz * cs, side = Math.abs(dx * cs + dz * sn), turn = wrap(b.heading - c.heading), long = Math.abs(Math.cos(turn)) * b.half + Math.abs(Math.sin(turn)) * 1.4, wide = Math.abs(Math.sin(turn)) * b.half + Math.abs(Math.cos(turn)) * 1.4 + 0.9;
        if (side > wide || Math.cos(turn) < -0.5 && side > 1.7) continue;
        if (Math.abs(f) < long + c.len / 2) hit = true;
        else if (f > 0) { gap = Math.min(gap, f - long - c.len / 2 - 2.5); free = false; }
      }
      want = Math.min(want, Math.sqrt(4.4 * Math.max(0, gap)));
      c.v = Math.max(0, c.v + clamp(want - c.v, -7 * dt, 2.1 * dt));
      c.stuck = c.v < 0.3 && free ? c.stuck + dt : 0;
      if (c.stuck > 25) c.gone = true;
      c.s += Math.min(c.v * dt, Math.max(0, gap + 1.5));
      if (c.s >= l.len) {
        if (c.next) { l.cars.splice(k, 1); c.s -= l.len; c.prev = l; c.lane = c.next; c.lane.cars.push(c); c.next = this.choose(c.lane); }
        else { c.s = l.len; c.gone = true; }
      } else if (!c.next && left < 25) c.gone = true;
      c.show = clamp(c.show + (c.gone || hit ? -dt * 2.5 : dt * 1.4), 0, 1);
      this.place(c);
    }
    for (let i = this.cars.length - 1; i >= 0; i--) { const c = this.cars[i]!; if (!c.gone || c.show > 0) continue; c.lane.cars.splice(c.lane.cars.indexOf(c), 1); this.cars[i] = this.cars.at(-1)!; this.cars.pop(); }
  }
}
