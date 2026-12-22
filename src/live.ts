import { septa } from "./septa";
import { stopTime, type Due } from "./stations";
import amtrakTracks from "./amtrak.json";
export const LON0 = -75.1636, LAT0 = 39.9526;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KZ = 111132;
export const toXZ = (lon: number, lat: number): [number, number] => [(lon - LON0) * KX, -(lat - LAT0) * KZ];

import type { ModelName } from "./models";

export type Car = { m: ModelName; flip?: boolean };
export type Kind = "jersey" | "bus" | "trolley" | "subway" | "rail" | "amtrak" | "plane";
export type Path = { id: string; p: Float32Array; s: Float32Array; h?: Int16Array };
export type Route = { name: string; color: string; type: number; paths: Path[] };
export type Vehicle = {
  id: string; kind: Kind; route: string; color: string; title: string; lines: string[];
  path: Path | null; s: number; v: number; x: number; z: number; y: number; vx: number; vz: number; vy: number; heading: number; seen: number; cars: number; consist: Car[]; pace: number; reg?: string | undefined;
  show?: number; stamp?: number; link?: { href: string; text: string } | undefined; hex?: string; heli?: boolean; report?: string; at?: number; goal?: number; hold?: number; gx?: number; gz?: number; ox?: number; oy?: number; oz?: number; turn?: number; fix?: Fix;
};

type Fix = { x: number; y: number; z: number; h: number; g: number; vy: number; w: number; t: number };
const TOP: Partial<Record<Kind, number>> = { bus: 24, trolley: 20, rail: 45, amtrak: 62 };
const signed = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const breathe = () => new Promise<void>((ok) => setTimeout(ok, 0));

export function pose(path: Path, s: number): [number, number, number] {
  const end = path.s[path.s.length - 1]!, [ax, az, h] = along(path, clamp(s - 7, 0, end)), [bx, bz] = along(path, clamp(s + 7, 0, end));
  return [(ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) > 1 ? Math.atan2(bx - ax, -(bz - az)) : h];
}
function dead(f: Fix, t: number): [number, number, number, number] {
  const age = clamp((t - f.t) / 1000, 0, 30), h = f.h + (f.w * age) / 2;
  return [f.x + Math.sin(h) * f.g * age, Math.max(2, f.y + f.vy * age), f.z - Math.cos(h) * f.g * age, f.h + f.w * age];
}

const tunnel = (v: Vehicle) =>
  v.kind === "subway" || (v.route === "PATCO" && v.x < 2000)
  || (v.kind === "rail" && v.x > -850 && v.x < 1150 && v.z > -1250 && v.z < 300)
  || (v.kind === "trolley" && v.x < 300 && Math.abs(v.z) < 600 && (v.x > -2650 || (v.x > -3300 && v.z > 0)));
export const under = (v: Vehicle) => v.y < 1 && tunnel(v);

export function road(path: Path, s: number) {
  const h = path.h!, u = clamp(s / 6, 0, h.length - 1.001), i = Math.floor(u);
  return (h[i]! + ((h[i + 1] ?? h[i]!) - h[i]!) * (u - i)) / 10;
}
export async function loadRoads(routes: Map<string, Route>, url = "/photo/roads.bin", drop = 0) {
  const r = await fetch(url);
  if (!r.ok) return;
  const b = await r.arrayBuffer(), n = new Uint32Array(b, 0, 1)[0]!, head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) as Record<string, [number, number]>;
  for (const [id, route] of routes) for (const p of route.paths) { const at = head[`${id}/${p.id}`]; if (at) p.h = new Int16Array(b, 4 + n + at[0] * 2, at[1]).map((v) => v - drop * 10); }
}
function makePath(id: string, points: number[]): Path {
  const p = new Float32Array(points), s = new Float32Array(p.length / 2);
  for (let i = 1; i < s.length; i++) s[i] = s[i - 1]! + Math.hypot(p[2 * i]! - p[2 * i - 2]!, p[2 * i + 1]! - p[2 * i - 1]!);
  return { id, p, s };
}

// Amtrak GTFS, Dec 21, 2026: Northeast Corridor (349) and the western
// approach (106). Split at the 30th Street reversal so cars cannot fold back.
function directions(name: string, coords: number[][]) {
  const points = coords.map(([lon, lat]) => toXZ(lon!, lat!));
  return [makePath(name, points.flat()), makePath(`${name}-reverse`, points.reverse().flat())];
}
const corridor = directions("nec", amtrakTracks.corridor);
const keystone = [...corridor, ...directions("west", amtrakTracks.west)];

export async function loadRoutes(): Promise<Map<string, Route>> {
  const raw = (await (await fetch(`${import.meta.env.BASE_URL}data/routes.json`)).json()) as Record<string, { name: string; color: string; type: number; shapes: { id: string; p: number[] }[] }>;
  return new Map(Object.entries(raw).map(([k, r]) => [k, { name: r.name, color: `#${r.color}`, type: r.type, paths: r.shapes.map(h => makePath(h.id, h.p)) }]));
}

export function along(path: Path, s: number): [number, number, number] {
  const S = path.s;
  let lo = 0, hi = S.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m]! <= s) lo = m; else hi = m; }
  const p = path.p, x0 = p[2 * lo]!, z0 = p[2 * lo + 1]!, x1 = p[2 * hi]!, z1 = p[2 * hi + 1]!;
  const t = (s - S[lo]!) / (S[hi]! - S[lo]! || 1);
  return [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, Math.atan2(x1 - x0, -(z1 - z0))];
}

function project(path: Path, x: number, z: number) {
  let best = Infinity, at = 0, dir = 0;
  for (let i = 0; i + 1 < path.s.length; i++) {
    const x0 = path.p[2 * i]!, z0 = path.p[2 * i + 1]!, dx = path.p[2 * i + 2]! - x0, dz = path.p[2 * i + 3]! - z0;
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(x - x0 - dx * t, z - z0 - dz * t);
    if (d < best) { best = d; at = path.s[i]! + t * Math.hypot(dx, dz); dir = Math.atan2(dx, -dz); }
  }
  return { d: best, s: at, dir };
}
const range = (n: number, a: number, b: number) => n >= a && n <= b;
const one = (m: ModelName): Car[] => [{ m }];
function surfaceCars(n: number, rail: boolean): Car[] {
  if (rail) { if (range(n, 9000, 9199)) return one("kcar"); if (range(n, 100, 129)) return one("kcar2"); if (range(n, 2320, 2340)) return one("pcc"); if (range(n, 130, 156)) return one("n5"); }
  if (range(n, 7300, 7484)) return [{ m: "articA" }, { m: "articB" }];
  return one(range(n, 8600, 8689) ? "nova" : "bus");
}
function railCars(consist: string): Car[] {
  const n = consist.split(",").map(Number).filter((x) => x > 0);
  if (!n.length) return [{ m: "sl4" }, { m: "sl4" }, { m: "sl4" }];
  return n.map((x, i) => (range(x, 900, 920) ? { m: "acsSepta", flip: i > 0 } : { m: x > 2000 ? "coach" : range(x, 700, 899) ? "sl5" : "sl4" }));
}
const amtrakCars = (route: string): Car[] => route.includes("Acela") ? [{ m: "acelaPower" }, ...Array.from({ length: 9 }, (): Car => ({ m: "acelaCoach" })), { m: "acelaPower", flip: true }] : [{ m: "acsAmtrak" }, ...Array.from({ length: route.includes("Keystone") ? 5 : 8 }, (): Car => ({ m: "amfleet" }))];
function aircraft(type: string, category: string): ModelName {
  if (category === "A7" || /^(EC|H[0-9]|R22|R44|R66|B06|B40|B42|B43|A109|A139|AS|S76|UH|MD5)/.test(type)) return /^(EC[34]5|H1[34]5|A109|A139|AS65|S76)/.test(type) ? "heli" : "heliPolice";
  if (/^(CRJ|E13|E14|E45|CL|GL|C5|C6|C7|LJ|F2T|F9|FA|H25|GA|G[1-9])/.test(type)) return "rjet";
  if (/^(E17|E75|E19|E29|BCS)/.test(type)) return "ejet";
  if (/^(B7[4678]|A3[3458]|A30|A31|MD11)/.test(type) || category === "A5") return "widebody";
  if (category === "A1" || /^(C1|C2|P28|SR2|DA|BE|PA|M20|PC12)/.test(type)) return "prop";
  return category === "A2" ? "rjet" : "airliner";
}
const LIVERY: Record<string, string> = { AAL: "#b4182d", PDT: "#b4182d", JIA: "#b4182d", ENY: "#b4182d", RPA: "#b4182d", SWA: "#2f4bb0", DAL: "#b8142c", EDV: "#b8142c", UAL: "#123a94", FFT: "#0a6b41", NKS: "#f2d60c", JBU: "#12356f", UPS: "#5a3a1c", FDX: "#4d1b85", BAW: "#1d2f6b", ASA: "#12466b" };
const COMPASS: Record<string, number> = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };
const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} from ${url}`);
  return r.json() as Promise<T>;
}

type AmtrakTrain = { trainID: string; trainNum: string; routeName: string; lat: number; lon: number; velocity: number; destName: string; trainState: string; heading?: string; lastValTS?: string; stations?: { code: string; schDep?: string; dep?: string; status?: string; platform?: string }[] };
export class Live {
  amtrakTrains: AmtrakTrain[] = [];
  vehicles = new Map<string, Vehicle>();
  ok = new Map<Kind, number>();
  constructor(readonly routes: Map<string, Route>) {}

  private place(id: string, lon: number, lat: number, heading: number | null, gap: number, base: Pick<Vehicle, "kind" | "route" | "color" | "title" | "lines" | "consist" | "link" | "stamp">, paths = this.routes.get(base.route)?.paths ?? []) {
    const [x, z] = toXZ(lon, lat);
    if (!Number.isFinite(x) || Math.abs(x) > 14000 || Math.abs(z) > 14000) return;
    const old = this.vehicles.get(id), report = `${lon},${lat}`, now = Date.now();
    if (old?.report === report) { Object.assign(old, base, { cars: base.consist.length, seen: now }); return; }
    let path: Path | null = null, s = 0, best = base.kind === "amtrak" ? 320 : base.kind === "rail" ? 160 : 70;
    for (const p of paths) {
      const q = project(p, x, z);
      const cost = q.d + (heading === null ? 0 : turn(q.dir, heading) > 1.9 ? 45 : 0) - (old?.path === p ? 30 : 0);
      if (q.d < 160 && cost < best) { best = cost; path = p; s = q.s; }
    }
    const every = clamp((now - (old?.at ?? now)) / 1000, gap, 90) * 1.25, [px, pz, ph] = path ? pose(path, s) : [x, z, heading ?? old?.heading ?? 0];
    const v: Vehicle = { id, ...base, cars: base.consist.length, pace: 0, path, s, v: 0, x: px, z: pz, y: 0, vx: 0, vz: 0, vy: 0, heading: ph, seen: now, at: now, report, goal: s, hold: 0, gx: x, gz: z, ox: 0, oz: 0, show: 0 };
    const top = TOP[base.kind] ?? 25;
    if (old && path) {
      const from = old.path === path ? { d: 0, s: old.s } : project(path, old.x, old.z), left = s - from.s, [fx, fz, fh] = pose(path, from.s);
      if (from.d < 90 && left > -180 && left / every < top && Math.abs(signed(fh - old.heading)) < 2) {
        v.s = from.s; v.goal = Math.max(s, from.s); v.hold = Math.max(0, left) / every; v.pace = old.pace; v.heading = old.heading; v.show = old.show ?? 1;
        v.x = old.x; v.z = old.z; v.ox = old.x - fx; v.oz = old.z - fz;
      }
    } else if (old && Math.hypot(x - old.x, z - old.z) / every < top) { v.x = old.x; v.z = old.z; v.hold = Math.hypot(x - old.x, z - old.z) / every; v.pace = old.pace; v.heading = old.heading; v.show = old.show ?? 1; }
    this.vehicles.set(id, v);
  }

  private sweep(kind: Kind[], ms: number) {
    for (const [id, v] of this.vehicles) if (kind.includes(v.kind) && Date.now() - v.seen > ms) this.vehicles.delete(id);
    for (const k of kind) this.ok.set(k, Date.now());
  }

  async surface() {
    type T = { lat: string; lng: string; VehicleID: string; route_id: string; heading: number | null; late: number; destination: string; next_stop_name: string | null; estimated_seat_availability: string | null; timestamp: number };
    const d = await septa<{ routes: Record<string, T[]>[] }>("TransitViewAll");
    let n = 0;
    for (const group of d.routes) for (const list of Object.values(group)) for (const t of list) {
      if (++n % 40 === 0) await breathe();
      const r = this.routes.get(t.route_id);
      if (!t.VehicleID || t.VehicleID === "None" || t.late === 998 || Date.now() / 1000 - t.timestamp > 420) continue;
      const consist = surfaceCars(+t.VehicleID, r !== undefined && r.type !== 3), trolley = /^(kcar|pcc|n5)/.test(consist[0]!.m);
      const seats = t.estimated_seat_availability?.replaceAll("_", " ").toLowerCase();
      this.place(`s${t.VehicleID}`, +t.lng, +t.lat, t.heading === null ? null : (t.heading * Math.PI) / 180, 15, {
        kind: trolley ? "trolley" : "bus", route: t.route_id, color: r?.color ?? "#4a90c2", consist, link: { href: `https://www.septa.org/schedules/${t.route_id}`, text: "Schedule on septa.org" }, stamp: t.timestamp * 1000, title: `to ${t.destination}`,
        lines: [t.next_stop_name ? `Next stop: ${t.next_stop_name}` : "", Math.abs(t.late) >= 900 ? "" : t.late > 1 ? `${t.late} min late` : t.late < -1 ? `${-t.late} min early` : "On time", seats && !/^(not available|tbd)$/.test(seats) ? `Seats: ${seats}` : "", `Vehicle ${t.VehicleID}`].filter(Boolean),
      });
    }
    this.sweep(["bus", "trolley"], 120e3);
  }

  async rail() {
    type T = { lat: string; lon: string; trainno: string; service: string; dest: string; nextstop: string; line: string; consist: string; heading: string; late: number };
    const d = await septa<T[]>("TrainView");
    for (const t of d) {
      const key = [...this.routes].find(([, r]) => r.type === 2 && r.name.toLowerCase().includes(t.line.split("/")[0]!.toLowerCase()))?.[0] ?? t.line;
      this.place(`r${t.trainno}`, +t.lon, +t.lat, t.heading ? (+t.heading * Math.PI) / 180 : null, 20, {
        kind: "rail", route: key, color: "#4b8fd6", consist: railCars(t.consist ?? ""), link: { href: `https://www.septa.org/schedules/${key}`, text: "Schedule on septa.org" }, title: `${t.line} to ${t.dest}`,
        lines: [`Train ${t.trainno}, ${t.service.toLowerCase()}`, `Next stop: ${t.nextstop}`, t.late >= 900 ? "" : t.late > 0 ? `${t.late} min late` : "On time"].filter(Boolean),
      });
    }
    this.sweep(["rail"], 150e3);
  }

  async amtrak() {
    const d = await getJson<Record<string, AmtrakTrain[]>>("https://api-v3.amtraker.com/v3/trains");
    this.amtrakTrains = Object.values(d).flat().filter((t) => t.stations?.some((s) => s.code === "PHL"));
    for (const t of Object.values(d).flat()) {
      if (t.trainState !== "Active" || Math.abs(t.lat - LAT0) > 0.12 || Math.abs(t.lon - LON0) > 0.15) continue;
      // The feed can keep a departed train marked Active at its old platform.
      const stamp = t.lastValTS ? Date.parse(t.lastValTS) : NaN;
      if (Date.now() - stamp > 600_000) { this.vehicles.delete(`a${t.trainID}`); continue; }
      this.place(`a${t.trainID}`, t.lon, t.lat, t.heading !== undefined && t.heading in COMPASS ? (COMPASS[t.heading]! * Math.PI) / 180 : null, 60, { kind: "amtrak", route: "Amtrak", stamp: Number.isFinite(stamp) ? stamp : undefined, color: "#1d6fa5", consist: amtrakCars(t.routeName), link: { href: `https://amtraker.com/trains/${t.trainNum}`, text: "Track on Amtraker" }, title: `${t.routeName} to ${t.destName}`, lines: [`Train ${t.trainNum}`, `${Math.round(t.velocity)} mph`] },
        /Keystone|Pennsylvanian/i.test(t.routeName) ? keystone : corridor);
    }
    this.sweep(["amtrak"], 400e3);
  }

  async planes() {
    type T = { hex: string; flight?: string; r?: string; t?: string; lat?: number; lon?: number; alt_baro?: number | "ground"; gs?: number; track?: number; baro_rate?: number; seen_pos?: number; category?: string };
    const d = await getJson<{ ac: T[] }>("/api/adsb/v2/point/39.94/-75.17/12");
    for (const a of d.ac) {
      if (a.lat === undefined || a.lon === undefined || a.alt_baro === undefined) continue;
      const [x, z] = toXZ(a.lon, a.lat), y = a.alt_baro === "ground" ? 2 : a.alt_baro * 0.3048, id = `p${a.hex}`;
      const h = ((a.track ?? 0) * Math.PI) / 180, g = (a.gs ?? 0) * 0.5144, old = this.vehicles.get(id);
      const now = Date.now(), model = aircraft(a.t ?? "", a.category ?? ""), heli = model.startsWith("heli"), t = now - (a.seen_pos ?? 0) * 1000, prev = old?.fix;
      const w = prev && t - prev.t > 2000 ? clamp(signed(h - prev.h) / ((t - prev.t) / 1000), -0.07, 0.07) : 0;
      const fix: Fix = { x, y, z, h, g: a.alt_baro === "ground" && g < 1 ? 0 : g, vy: a.alt_baro === "ground" ? 0 : (a.baro_rate ?? 0) * 0.00508, w, t }, [dx, dy, dz, dh] = dead(fix, now), near = !!old && Math.hypot(old.x - dx, old.z - dz) < 4000;
      const call = a.flight?.trim() || a.r || "";
      this.vehicles.set(id, { id, kind: "plane", route: "", color: LIVERY[a.flight?.slice(0, 3) ?? ""] ?? "#33506e", consist: one(model), pace: 0, title: heli ? `Helicopter ${call}`.trim() : call || "Aircraft", reg: a.r, cars: 1, path: null, s: 0, v: 0, vx: 0, vz: 0, vy: 0, hex: a.hex, heli, fix, seen: now,
        x: near ? old.x : dx, y: near ? old.y : dy, z: near ? old.z : dz, ox: near ? old.x - dx : 0, oy: near ? old.y - dy : 0, oz: near ? old.z - dz : 0, heading: near ? old.heading : dh, show: near ? old.show ?? 1 : 0, link: { href: `https://globe.adsb.lol/?icao=${a.hex}`, text: "See it on the flight map" },
        lines: [a.t ? `Type ${a.t}` : "", a.alt_baro === "ground" ? "On the ground" : `${a.alt_baro.toLocaleString()} ft`, `${Math.round((a.gs ?? 0) * 1.15)} mph`].filter(Boolean) });
    }
    this.sweep(["plane"], 45e3);
  }

  step(dt: number, now: number) {
    const ease = Math.exp(-dt * 0.7);
    for (const v of this.vehicles.values()) {
      if (v.kind === "subway" || v.kind === "jersey") continue;
      v.show = Math.min(1, (v.show ?? 1) + dt * 1.6); v.ox = (v.ox ?? 0) * ease; v.oz = (v.oz ?? 0) * ease;
      let to = v.heading;
      if (v.fix) {
        v.oy = (v.oy ?? 0) * ease;
        const [x, y, z, h] = dead(v.fix, now); v.x = x + v.ox; v.y = y + v.oy; v.z = z + v.oz; to = h;
      } else {
        const dx = v.gx! - v.x, dz = v.gz! - v.z, left = v.path ? v.goal! - v.s : Math.hypot(dx, dz);
        v.pace += (Math.min(v.hold!, Math.max(0, left) / 2.5) - v.pace) * (1 - Math.exp(-dt * 1.1));
        const go = Math.min(v.pace * dt, Math.max(0, left));
        if (v.path) { v.s += go; const [x, z, h] = pose(v.path, v.s); v.x = x + v.ox; v.z = z + v.oz; to = h; }
        else if (left > 0.5) { v.x += (dx / left) * go; v.z += (dz / left) * go; if (v.pace > 0.5) to = Math.atan2(dx, -dz); }
      }
      v.heading += signed(to - v.heading) * (1 - Math.exp(-dt * (v.fix ? 1.4 : 3)));
    }
  }
}

const EL: Car[] = Array.from({ length: 6 }, () => ({ m: "m4" })), BROAD: Car[] = Array.from({ length: 5 }, () => ({ m: "b4" }));
type Sched = { calendar: [string, string, string, string][]; exceptions: [string, string, number][]; trips: [string, string, string, string, number[]][] };
export class Subway {
  private active: { key: string; trips: Sched["trips"] } = { key: "", trips: [] };
  private paths = new Map<string, Path>();
  constructor(private d: Sched, private live: Live) { for (const r of live.routes.values()) for (const p of r.paths) this.paths.set(p.id, p); }
  private services(day: string, dow: number) {
    if (!this.d.calendar.some(([, a, b]) => a <= day && day <= b)) return new Set(this.d.calendar.filter((c) => c[3][dow] === "1").map((c) => c[0]));
    const on = new Set(this.d.calendar.filter(([, a, b, w]) => a <= day && day <= b && w[dow] === "1").map((c) => c[0]));
    for (const [id, date, type] of this.d.exceptions) if (date === day) { if (type === 1) on.add(id); else on.delete(id); }
    return on;
  }
  private load(day: string, dow: number) {
    if (this.active.key !== day) { const on = this.services(day, dow); this.active = { key: day, trips: this.d.trips.filter((t) => on.has(t[1])) }; }
  }
  due(stops: [number, number][], day: string, dow: number, sec: number): Due[] {
    this.load(day, dow);
    return this.active.trips.flatMap(([route, , shape, dest, k], i) => {
      if (k[k.length - 2]! < sec || k[0]! > sec + 5400) return [];
      const path = this.paths.get(shape), j = path ? stopTime((s) => { const [x, z] = along(path, s); return [x, z]; }, k, stops) : -1;
      if (j < 0 || k[j]! + 20 < sec || k[j]! > sec + 5400) return [];
      return [{ id: `m${i}`, line: route, color: this.live.routes.get(route)!.color, dest, sec: k[j]! + 20 }];
    });
  }
  step(day: string, dow: number, sec: number) {
    this.load(day, dow);
    const seen = new Set<string>();
    this.active.trips.forEach(([route, , shape, dest, k], i) => {
      if (sec < k[0]! || sec > k[k.length - 2]!) return;
      const path = this.paths.get(shape);
      if (!path) return;
      let j = 0;
      while (j + 2 < k.length && k[j + 2]! <= sec) j += 2;
      const t0 = k[j]!, t1 = k[j + 2] ?? t0, u = Math.min(1, Math.max(0, (sec - t0 - 20) / Math.max(1, t1 - t0 - 20)));
      const s = k[j + 1]! + ((k[j + 3] ?? k[j + 1]!) - k[j + 1]!) * u * u * (3 - 2 * u);
      const [x, z, heading] = pose(path, s), id = `m${i}`;
      seen.add(id);
      const r = this.live.routes.get(route)!;
      this.live.vehicles.set(id, { id, kind: "subway", route, color: r.color, title: `to ${dest}`, link: { href: `https://www.septa.org/schedules/${route}`, text: "Schedule on septa.org" }, cars: 6, consist: route === "L1" ? EL : route === "B3" ? BROAD.slice(0, 2) : BROAD.slice(0, 5), pace: 0, path, s, v: 0, x, z, y: elevated(route, x, z), vx: 0, vz: 0, vy: 0, heading, seen: Date.now(), lines: [r.name, "From the timetable. SEPTA does not publish live positions for this line."] });
    });
    for (const [id, v] of this.live.vehicles) if (v.kind === "subway" && !seen.has(id)) this.live.vehicles.delete(id);
    this.live.ok.set("subway", Date.now());
  }
}
const ramp = (x: number, a: number, b: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const elevated = (route: string, x: number, z: number) => (route === "L1" && x > 1500 ? 8 * ramp(-z, 420, 760) : 0);
