import { along, pose, type Live, type Path } from "./live";
import type { ModelName } from "./models";
import { onBridge } from "./bridge";
import { stopTime, type Due } from "./stations";

type Service = [start: string, end: string, days: string, added?: string[], dropped?: string[]] | null;
export type Region = { routes: Record<string, { name: string; color: string; cars: number; style: string; shapes: Record<string, number[]> }>; services: Record<string, Service>; trips: [string, string, string, string, number[]][]; runways: { ends: [string, string]; p: [number, number, number, number]; w: number }[] };
export type Scheduled = { id: string; route: string; name: string; color: string; cars: number; style: string; dest: string; path: Path; s: number; x: number; z: number; heading: number };

export class RegionTimetable {
  private paths = new Map<string, Path>();
  private day = "";
  private active: Region["trips"] = [];
  constructor(readonly data: Region) {
    for (const r of Object.values(data.routes)) for (const [id, pts] of Object.entries(r.shapes)) {
      const p = new Float32Array(pts), s = new Float32Array(p.length / 2);
      for (let i = 1; i < s.length; i++) s[i] = s[i - 1]! + Math.hypot(p[2 * i]! - p[2 * i - 2]!, p[2 * i + 1]! - p[2 * i - 1]!);
      this.paths.set(id, { id, p, s });
    }
  }
  private runs(v: Service, day: string, dow: number) {
    if (!v || v[4]?.includes(day)) return false;
    return !!v[3]?.includes(day) || (v[0] <= day && day <= v[1] && v[2][dow] === "1");
  }
  private load(day: string, dow: number) {
    if (this.day !== day) { this.day = day; this.active = this.data.trips.filter((t) => this.runs(this.data.services[t[1]] ?? null, day, dow)); }
  }
  due(stops: [number, number][], day: string, dow: number, sec: number): Due[] {
    this.load(day, dow);
    return this.active.flatMap(([route, , shape, dest, k], i) => {
      if (k[k.length - 2]! < sec || k[0]! > sec + 5400) return [];
      const path = this.paths.get(shape)!, r = this.data.routes[route]!, j = stopTime((s) => { const [x, z] = along(path, s); return [x, z]; }, k, stops);
      if (j < 0 || k[j]! + 20 < sec || k[j]! > sec + 5400) return [];
      return [{ id: `j${i}`, line: route === "ACL" ? "NJ Transit" : r.name, color: r.color.startsWith("#") ? r.color : `#${r.color}`, dest, sec: k[j]! + 20 }];
    });
  }
  at(day: string, dow: number, sec: number): Scheduled[] {
    this.load(day, dow);
    const out: Scheduled[] = [];
    this.active.forEach(([route, , shape, dest, k], i) => {
      if (sec < k[0]! || sec > k[k.length - 2]!) return;
      let j = 0;
      while (j + 2 < k.length && k[j + 2]! <= sec) j += 2;
      const t1 = k[j + 2] ?? k[j]!, u = Math.min(1, Math.max(0, (sec - k[j]! - 20) / Math.max(1, t1 - k[j]! - 20)));
      const s = k[j + 1]! + ((k[j + 3] ?? k[j + 1]!) - k[j + 1]!) * u * u * (3 - 2 * u), path = this.paths.get(shape)!, end = path.s[path.s.length - 1]!;
      if (s < 0 || s > end) return;
      const [x, z, heading] = pose(path, s), r = this.data.routes[route]!;
      out.push({ id: `j${i}`, route, name: r.name, color: r.color, cars: r.cars, style: r.style, dest, path, s, x, z, heading });
    });
    return out;
  }
  step(live: Live, day: string, dow: number, sec: number) {
    const seen = new Set<string>(), model: Record<string, ModelName> = { patco: "patco", njt: "njtCoach", river: "river" };
    for (const t of this.at(day, dow, sec)) {
      seen.add(t.id);
      const label = { PATCO: "PATCO", ACL: "NJT", RVLN: "River" }[t.route] ?? t.route;
      live.vehicles.set(t.id, { id: t.id, kind: "jersey", route: label, color: t.color.startsWith("#") ? t.color : `#${t.color}`, title: `to ${t.dest}`, lines: [t.name, "Position from the timetable, not live"], cars: t.cars, consist: Array.from({ length: t.cars }, () => ({ m: model[t.style] ?? "m4" })), path: t.path, s: t.s, v: 0, pace: 0, x: t.x, z: t.z, y: t.route === "PATCO" ? onBridge(t.x, t.z) : 0, vx: 0, vz: 0, vy: 0, heading: t.heading, seen: Date.now() });
    }
    for (const [id, v] of live.vehicles) if (v.kind === "jersey" && !seen.has(id)) live.vehicles.delete(id);
    live.ok.set("jersey", Date.now());
  }
}
