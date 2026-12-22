import type { Live, Subway } from "./live";
import type { RegionTimetable } from "./region";
import { septa } from "./septa";

type Stop = [x: number, z: number];
export type Station = { id: string; name: string; at: Stop; y: number; from: [number, number, number]; rail?: string; amtrak?: boolean; stops: Stop[]; below: boolean };
export type Row = { key: string; line: string; color: string; dest: string; at: number; late: number; note: string; vehicle: string; live: boolean };

export const STATIONS: Station[] = [
  { id: "30th", name: "30th Street", at: [-1553, -344], y: 18, from: [-330, 190, 330], rail: "30th Street Station", amtrak: true, stops: [[-1679, -250], [-1598, -440]], below: true },
  { id: "suburban", name: "Suburban", at: [-290, -130], y: 20, from: [-190, 420, -270], rail: "Suburban Station", stops: [[-143, 1]], below: true },
  { id: "cityhall", name: "City Hall", at: [-10, 8], y: 30, from: [-250, 360, -250], stops: [[-143, 1], [-42, 15]], below: true },
  { id: "jefferson", name: "Jefferson", at: [469, 11], y: 16, from: [150, 380, -270], rail: "Jefferson Station", stops: [[855, 163]], below: true },
  { id: "8th", name: "8th and Market", at: [855, 163], y: 10, from: [200, 360, -230], stops: [[855, 163]], below: true },
  { id: "stadiums", name: "Stadiums", at: [-440, 5480], y: 8, from: [520, 400, 640], stops: [[-876, 5242]], below: true },
];

export type Clock = { key: string; dow: number; sec: number; wall: number };
const LINES: Record<string, string> = { L1: "L, Market-Frankford", B1: "B, Broad Street local", B2: "B, Broad Street express", B3: "B, Broad-Ridge Spur" };
const NAMES: Record<string, string> = { "30th Street Gray": "30th Street", "Gray 30th Street": "30th Street", Philadelphia: "15th-16th and Locust", "Temple U": "Temple University", "Chestnut H West": "Chestnut Hill West", "Chestnut H East": "Chestnut Hill East", "30Th St. Phl.": "30th Street", "8th-Market": "8th and Market", NRG: "Stadiums" };
const tidy = (s: string) => NAMES[s] ?? s.replace(/\s*(Transit Center|Transportation Center)$/, "");
const wallMs = (s: string) => Date.parse(`${s.replace(" ", "T").slice(0, 19)}Z`);

type Train = { train_id: string; destination: string; line: string; status: string; depart_time: string; sched_time: string; track: string; platform: string };
export async function railRows(station: string): Promise<Row[]> {
  const d = await septa<Record<string, Record<string, Train[]>[]>>("Arrivals", { station, results: "10" });
  if ("error" in d) throw new Error(`SEPTA has no board for ${station}`);
  return Object.values(d).flat().flatMap((g) => Object.values(g ?? {}).flat()).flatMap((t) => {
    const at = wallMs(t?.depart_time ?? "");
    if (!Number.isFinite(at)) return [];
    const late = /^(\d+) min/.exec(t.status)?.[1], gone = /cancel|suspend/i.test(t.status);
    return [{ key: `r${t.train_id}`, line: t.line, color: "#47709b", dest: tidy(t.destination), at: at + (+(late ?? 0)) * 6e4, late: +(late ?? 0), note: gone ? "Canceled" : [t.track && `Track ${t.track}`, t.platform && `Platform ${t.platform}`].filter(Boolean).join(", "), vehicle: `r${t.train_id}`, live: true }];
  });
}

const offsetOf = (iso: string) => { const m = /([+-])(\d\d):(\d\d)$/.exec(iso); return m ? (m[1] === "-" ? -1 : 1) * (+m[2]! * 60 + +m[3]!) * 6e4 : 0; };
export function amtrakRows(live: Live): Row[] {
  return live.amtrakTrains.flatMap((t) => {
    const i = t.stations?.findIndex((s) => s.code === "PHL") ?? -1, s = t.stations?.[i];
    if (!s || i === t.stations!.length - 1 || s.status === "Departed" || !s.dep) return [];
    const dep = Date.parse(s.dep) + offsetOf(s.dep), late = Math.round((Date.parse(s.dep) - Date.parse(s.schDep ?? s.dep)) / 6e4);
    return [{ key: `a${t.trainID}`, line: t.routeName, color: "#1d6fa5", dest: tidy(t.destName), at: dep, late: Math.max(0, late), note: [`Train ${t.trainNum}`, s.platform && `Track ${s.platform}`].filter(Boolean).join(", "), vehicle: `a${t.trainID}`, live: true }];
  });
}

export function timetableRows(s: Station, c: Clock, subway: Subway | null, region: RegionTimetable | null): Row[] {
  const out: Row[] = [], count = new Map<string, number>(), start = c.wall - c.sec * 1000;
  for (const d of [...(subway?.due(s.stops, c.key, c.dow, c.sec) ?? []), ...(region?.due(s.stops, c.key, c.dow, c.sec) ?? [])].sort((a, b) => a.sec - b.sec)) {
    const k = `${d.line}>${d.dest}`, n = count.get(k) ?? 0;
    if (n > 1) continue;
    count.set(k, n + 1);
    out.push({ key: d.id, line: LINES[d.line] ?? d.line, color: d.color, dest: tidy(d.dest), at: start + d.sec * 1000, late: 0, note: "Timetable", vehicle: d.id, live: false });
  }
  return out;
}

export type Due = { id: string; line: string; color: string; dest: string; sec: number };
export function stopTime(points: (s: number) => [number, number], k: number[], stops: Stop[]) {
  for (let i = 0; i + 3 < k.length; i += 2) {
    const [x, z] = points(k[i + 1]!);
    if (stops.some(([a, b]) => Math.hypot(a - x, b - z) < 90)) return i;
  }
  return -1;
}
