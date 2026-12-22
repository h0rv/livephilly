import * as THREE from "three";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { toXZ } from "./live";
import { U } from "./materials";
import { GLASS, HEAD, PAINT, PORT, SIGN, STARBOARD, STEEL } from "./models";

export type ShipClass = "container" | "cargo" | "tanker" | "tug" | "tow" | "ferry" | "small" | "navy" | "work";
export type ShipReport = {
  mmsi: number; name: string; type: number | undefined; lon: number; lat: number; sog: number; cog: number | undefined; heading: number | undefined; status: number | undefined;
  length: number | undefined; beam: number | undefined; ahead: number; right: number; destination: string | undefined; seen: number; source: string;
};
export type ShipItem = { id: string; title: string; lines: string[]; link: { href: string; text: string }; x: number; z: number; height: number };
export type ShipOptions = { url?: string; pollMs?: number; skipSources?: string[]; autoPoll?: boolean; now?: () => number };

const URL_LIVE = "https://ais.openwaters.io/v1/vessels?bbox=39.85,-75.22,40.02,-75.08&max_age=30m";
const KNOT = 0.514444, STILL = 0.7, STALE_MOVING = 6 * 60e3, STALE_STILL = 20 * 60e3, COAST = 90;
const BERTHED: { name: RegExp; lon: number; lat: number }[] = [
  { name: /NEW ?JERSEY/, lon: -75.1335, lat: 39.9393 }, { name: /OLYMPIA/, lon: -75.1406, lat: 39.9447 }, { name: /BECUNA/, lon: -75.1408, lat: 39.9443 }, { name: /MOSHULU/, lon: -75.1401, lat: 39.9457 },
];

type Feature = { geometry: { coordinates: [number, number] }; properties: Record<string, unknown> };
export type VesselJson = { features: Feature[]; attribution?: Record<string, string> };

const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && v >= lo && v <= hi ? v : undefined);
const str = (v: unknown) => (typeof v === "string" ? v.replace(/@+/g, "").trim() : "");
export function parseVessels(json: VesselJson, now: number, skip: readonly string[] = ["aisstream"]): ShipReport[] {
  const out: ShipReport[] = [];
  for (const f of json.features) {
    const p = f.properties, [lon, lat] = f.geometry.coordinates, mmsi = num(p.mmsi, 1e8, 999999999), seen = Date.parse(str(p.seen));
    const source = str(p.source).split(":")[0]!;
    if (p.kind !== "vessel" || mmsi === undefined || !Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(seen) || skip.includes(source)) continue;
    const sog = num(p.sog, 0, 60) ?? 0;
    if (now - seen > (sog > STILL ? STALE_MOVING : STALE_STILL) || seen - now > 120e3) continue;
    const bow = num(p.to_bow, 0, 500), stern = num(p.to_stern, 0, 500), port = num(p.to_port, 0, 80), starboard = num(p.to_starboard, 0, 80);
    const name = str(p.name), dest = str(p.destination);
    if (sog <= STILL && BERTHED.some((b) => b.name.test(name) && Math.hypot(...diff(lon, lat, b.lon, b.lat)) < 250)) continue;
    out.push({
      mmsi, name, lon, lat, sog, source, seen: Math.min(seen, now), type: num(p.type, 1, 99), cog: num(p.cog, 0, 359.9), heading: num(p.heading, 0, 359), status: num(p.nav_status, 0, 14),
      length: num(p.length, 4, 420), beam: num(p.beam, 2, 70), ahead: bow && stern ? (bow - stern) / 2 : 0, right: port && starboard ? (starboard - port) / 2 : 0,
      destination: dest && !/[\^?>]{1}|^(TBD|LOCAL)$/.test(dest) ? dest : undefined,
    });
  }
  return out;
}
function diff(lon: number, lat: number, lon2: number, lat2: number): [number, number] {
  const [a, b] = toXZ(lon, lat), [c, d] = toXZ(lon2, lat2);
  return [a - c, b - d];
}

const BOXES = /^(MSC|MAERSK|CMA CGM|EVER |COSCO|ONE |ZIM |HAPAG|SEASPAN|MATSON)|EXPRESS$/;
export function classify(r: Pick<ShipReport, "type" | "name" | "length">): ShipClass {
  const t = r.type ?? 0, len = r.length ?? 0;
  if (/^(M\/V )?FREEDOM$/.test(r.name) && len > 0 && len < 40) return "ferry";
  if (t >= 70 && t <= 79) return BOXES.test(r.name) ? "container" : "cargo";
  if (t >= 80 && t <= 89) return "tanker";
  if (t === 31 || t === 32 || t === 52 || t === 21 || t === 22) return len > 60 ? "tow" : "tug";
  if (t >= 60 && t <= 69) return "ferry";
  if (t === 35) return "navy";
  if (t === 33 || t === 34) return "work";
  return len > 40 ? "work" : "small";
}
const LABEL: Record<ShipClass, string> = { container: "Container ship", cargo: "Cargo ship", tanker: "Tanker", tug: "Tug", tow: "Tug with tow", ferry: "Passenger vessel", small: "Small craft", navy: "Military vessel", work: "Work vessel" };
const TYPICAL: Record<ShipClass, [number, number]> = { container: [200, 32], cargo: [170, 28], tanker: [180, 32], tug: [28, 10], tow: [120, 20], ferry: [30, 10], small: [14, 4.5], navy: [150, 18], work: [45, 14] };

type Ink = readonly [string, number];
type V3 = [number, number, number];
const p = (c: string): Ink => [c, PAINT];
const BLACK = p("#1b1d20"), WHITE = p("#e8e7e1"), RUST = p("#7e2a22"), GREY = p("#8b9094"), DARK = p("#44484c"), NAVY = p("#7d868e"), GLS: Ink = ["#0c1116", GLASS], RAIL: Ink = ["#b9bdbf", STEEL];
const HEADL: Ink = ["#fff6e0", HEAD], AMBER: Ink = ["#ffb347", SIGN], RED: Ink = ["#ff2a2a", PORT], GREEN: Ink = ["#2aff62", STARBOARD];

class Kit {
  pos: number[] = []; col: number[] = []; mat: number[] = [];
  private c = new THREE.Color();
  tri(a: V3, b: V3, c: V3, ink: Ink) {
    this.pos.push(...a, ...b, ...c); this.c.set(ink[0]);
    for (let i = 0; i < 3; i++) { this.col.push(this.c.r, this.c.g, this.c.b); this.mat.push(ink[1]); }
  }
  quad(a: V3, b: V3, c: V3, d: V3, ink: Ink) { this.tri(a, b, c, ink); this.tri(a, c, d, ink); }
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, ink: Ink, tx = 0, tz = 0) {
    const q: V3[] = [[x0, y0, z0], [x0, y0, z1], [x0 + tx, y1, z1 - tz], [x0 + tx, y1, z0 + tz], [x1, y0, z0], [x1, y0, z1], [x1 - tx, y1, z1 - tz], [x1 - tx, y1, z0 + tz]];
    for (const [a, b, c, d] of [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]] as const) this.quad(q[a]!, q[b]!, q[c]!, q[d]!, ink);
  }
  beam(a: V3, b: V3, t: number, ink: Ink) {
    const from = new THREE.Vector3(...a), along = new THREE.Vector3(...b).sub(from), turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), along.clone().normalize());
    const at = (x: number, y: number, z: number) => new THREE.Vector3(x * t, y * t, z * along.length()).applyQuaternion(turn).add(from).toArray() as V3;
    for (const [u, v, w, q] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]] as const) this.quad(at(u, v, 0), at(w, q, 0), at(w, q, 1), at(u, v, 1), ink);
  }
  post(x: number, z: number, y0: number, y1: number, r: number, ink: Ink) { this.box(x - r, x + r, y0, y1, z - r, z + r, ink, r * 0.4, r * 0.4); }
  drum(x: number, z: number, y0: number, y1: number, r: number, ink: Ink, cap: Ink = ink, n = 10) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2, at = (t: number, y: number): V3 => [x + Math.cos(t) * r, y, z + Math.sin(t) * r];
      this.quad(at(a, y0), at(a, y1), at(b, y1), at(b, y0), ink); this.tri([x, y1, z], at(b, y1), at(a, y1), cap);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute("mat", new THREE.Float32BufferAttribute(this.mat, 1));
    return toCreasedNormals(g, 0.66);
  }
}

type Station = [z: number, w: number];
function hull(k: Kit, len: number, beam: number, bow: number, stern: number, bands: [y: number, ink: Ink][], deck: Ink, tumble = 0.93, sheer = 0) {
  const f = -len / 2, a = len / 2, h = beam / 2, st: Station[] = [];
  for (let i = 0; i <= 6; i++) { const t = i / 6; st.push([f + bow * t, h * Math.max(0.02, Math.sin((t * Math.PI) / 2) ** 0.8)]); }
  st.push([a - stern, h], [a - stern * 0.4, h * 0.96], [a, h * 0.8]);
  const top = bands.at(-1)![0], rise = (z: number) => (z < f + bow ? sheer * ((f + bow - z) / bow) ** 2 : 0);
  let y0 = -0.4;
  for (const [y1, ink] of bands) {
    const up = (z: number) => (y1 === top ? y1 + rise(z) : y1), fl = (y: number) => tumble + (1 - tumble) * Math.max(0, Math.min(1, y / top));
    const at = (s: number, [z, w]: Station, y: number): V3 => [s * w * fl(y), y, z];
    for (let i = 0; i + 1 < st.length; i++) for (const s of [1, -1]) {
      const q: V3[] = [at(s, st[i]!, y0), at(s, st[i]!, up(st[i]![0])), at(s, st[i + 1]!, up(st[i + 1]![0])), at(s, st[i + 1]!, y0)];
      if (s > 0) k.quad(q[0]!, q[1]!, q[2]!, q[3]!, ink); else k.quad(q[3]!, q[2]!, q[1]!, q[0]!, ink);
    }
    const e = st.at(-1)!;
    k.quad(at(-1, e, y0), at(1, e, y0), at(1, e, y1), at(-1, e, y1), ink);
    y0 = y1;
  }
  for (let i = 0; i + 1 < st.length; i++) {
    const [z0, w0] = st[i]!, [z1, w1] = st[i + 1]!;
    k.quad([-w0, top + rise(z0), z0], [-w1, top + rise(z1), z1], [w1, top + rise(z1), z1], [w0, top + rise(z0), z0], deck);
  }
}
function house(k: Kit, w: number, z0: number, z1: number, y0: number, floors: number, ink: Ink, fh = 2.8) {
  for (let i = 0; i < floors; i++) {
    const y = y0 + i * fh, inset = i * 0.25;
    k.box(-w / 2 + inset, w / 2 - inset, y, y + fh, z0 + inset, z1 - inset, ink);
    for (let z = z0 + inset + 0.7; z + 0.9 < z1 - inset; z += 2.2) for (const s of [-1, 1]) { const x = s * (w / 2 - inset + 0.04); k.box(x - 0.02, x + 0.02, y + 1.1, y + 1.9, z, z + 0.9, GLS); }
  }
  return y0 + floors * fh;
}
function bridge(k: Kit, w: number, z0: number, z1: number, y: number, ink: Ink, wings = 0) {
  k.box(-w / 2, w / 2, y, y + 1.1, z0, z1, ink);
  k.box(-w / 2 + 0.05, w / 2 - 0.05, y + 1.1, y + 2.4, z0 - 0.05, z1, GLS, 0.15, 0);
  for (let x = -w / 2 + 1.6; x < w / 2 - 0.8; x += 1.6) k.box(x - 0.07, x + 0.07, y + 1.1, y + 2.4, z0 - 0.12, z0, ink);
  k.box(-w / 2 - 0.3, w / 2 + 0.3, y + 2.4, y + 2.75, z0 - 0.4, z1 + 0.2, ink);
  if (wings) k.box(-wings / 2, wings / 2, y - 0.2, y + 0.9, z0 + 0.6, z0 + 2, ink);
  return y + 2.75;
}
const mast = (k: Kit, z: number, y0: number, y1: number, ink: Ink = RAIL, r = 0.18) => { k.post(0, z, y0, y1, r, ink); k.box(-r * 7, r * 7, y1 - 1.4, y1 - 1.2, z - r, z + r, ink); k.box(-0.25, 0.25, y1, y1 + 0.45, z - 0.25, z + 0.25, HEADL); };
function sides(k: Kit, x: number, y: number, z: number, r = 0.2) { for (const [s, ink] of [[-1, RED], [1, GREEN]] as const) k.box(s * x - r, s * x + r, y, y + r * 2, z - r * 1.7, z + r * 1.7, ink); }
const rails = (k: Kit, x: number, z0: number, z1: number, y: number) => { for (const s of [-1, 1]) { k.box(s * x - 0.05, s * x + 0.05, y + 1, y + 1.1, z0, z1, RAIL); for (let z = z0; z <= z1; z += 3) k.box(s * x - 0.04, s * x + 0.04, y, y + 1, z - 0.04, z + 0.04, RAIL); } };

type Spec = { len: number; beam: number; height: number; side: [x: number, y: number, z: number]; top: [y: number, z: number]; build: (k: Kit) => void };
const BOX_INK = ["#a83a2c", "#1f5f8b", "#c9701f", "#3f7a4a", "#d8d5cc", "#7a2e3b", "#2c3e63", "#8b9094"].map(p);
const SPECS: Record<ShipClass, Spec> = {
  container: { len: 200, beam: 32, height: 40, side: [16.4, 28.5, 66], top: [42, 68], build: (k) => {
    hull(k, 200, 32, 42, 20, [[1.6, RUST], [11, p("#1d3557")]], DARK, 0.9, 2.5);
    for (let row = 0, z = -68; z < 88; row++, z += 13) {
      if (z > 55 && z < 80) continue;
      const wide = z < -55 ? 8 : 12;
      for (let c = 0; c < wide; c++) { const n = 2 + ((row * 7 + c * 5 + ((c * row) % 3)) % 4); for (let t = 0; t < n; t++) { const x = (c - wide / 2) * 2.55; k.box(x + 0.05, x + 2.5, 11.1 + t * 2.6, 13.65 + t * 2.6, z, z + 12.2, BOX_INK[(row * 3 + c * 5 + t * 7 + ((c * t) % 3)) % BOX_INK.length]!); } }
    }
    house(k, 22, 58, 74, 11, 6, WHITE); bridge(k, 24, 60, 70, 27.8, WHITE, 33);
    mast(k, 68, 30.5, 40); k.box(-3, 3, 11, 30, 75, 81, p("#1d3557"), 0.6, 0.8); mast(k, -88, 11, 22); sides(k, 16.4, 28.5, 66); k.box(-0.3, 0.3, 11.5, 12, 99.6, 100.2, HEADL);
  } },
  cargo: { len: 180, beam: 30, height: 34, side: [13.4, 24, 62], top: [36, 66], build: (k) => {
    hull(k, 180, 30, 34, 18, [[2, RUST], [9, BLACK]], p("#7b4a3a"), 0.9, 2.5);
    for (let z = -60; z < 45; z += 21) { k.box(-11, 11, 9, 10.6, z, z + 15, p("#8d5b45"), 0.5, 0.4); for (let q = z + 1.5; q < z + 14; q += 2.5) k.box(-10.4, 10.4, 10.6, 10.85, q, q + 0.3, DARK); }
    for (const z of [-42.5, -0.5, 41]) { k.drum(0, z + 1, 9, 17, 1.4, p("#d8b13a"), DARK, 8); k.box(-0.6, 0.6, 16, 17.2, z - 14, z + 2, p("#d8b13a")); }
    house(k, 22, 55, 74, 9, 4, WHITE); bridge(k, 22, 57, 68, 20.2, WHITE, 29);
    k.drum(0, 72, 20, 29, 2.4, p("#b8322a"), BLACK); mast(k, 62, 23, 33); mast(k, -80, 11, 20); sides(k, 14, 22, 62); rails(k, 14.2, -55, 88, 9); k.box(-0.3, 0.3, 9.5, 10, 89.6, 90.2, HEADL);
  } },
  tanker: { len: 180, beam: 32, height: 33, side: [14.4, 22, 62], top: [34, 66], build: (k) => {
    hull(k, 180, 32, 30, 18, [[3.2, RUST], [8.5, BLACK]], p("#8a4b3d"), 0.92, 1.5);
    for (const x of [-2.2, 0, 2.2]) k.box(x - 0.45, x + 0.45, 9.3, 10.1, -68, 50, x ? GREY : p("#c2b26a"));
    for (let z = -64; z < 50; z += 8) { k.box(-4, 4, 8.5, 9.3, z, z + 0.5, DARK); for (const s of [-1, 1]) k.drum(s * 9, z + 3, 8.5, 9.5, 1.1, GREY, DARK, 8); }
    k.box(-13, 13, 9.6, 10.1, -8, -4, GREY); for (const s of [-1, 1]) { k.post(s * 8, -6, 8.5, 18, 0.5, WHITE); k.box(Math.min(s * 8, s * 14), Math.max(s * 8, s * 14), 17, 17.7, -6.4, -5.6, WHITE); }
    house(k, 24, 56, 74, 8.5, 4, WHITE); bridge(k, 22, 58, 68, 19.7, WHITE, 31);
    k.drum(0, 73, 19.5, 28, 2.3, p("#24588a"), BLACK); mast(k, 63, 22.4, 32); mast(k, -80, 9, 19); sides(k, 15, 21, 62); rails(k, 15, -58, 88, 8.5); k.box(-0.3, 0.3, 9, 9.5, 89.6, 90.2, HEADL);
  } },
  tug: { len: 28, beam: 10, height: 15, side: [3.1, 7.4, -4], top: [15.4, -3], build: (k) => {
    hull(k, 28, 10, 10, 6, [[0.6, RUST], [2.4, BLACK], [2.9, p("#a8322a")]], p("#5d6064"), 0.88, 1.3);
    for (let i = 0; i < 16; i++) { const z = -7 + i * 1.3; for (const s of [-1, 1]) k.box(s * 5.05 - 0.3, s * 5.05 + 0.3, 1.2, 2.5, z, z + 1, BLACK, 0.1, 0.15); }
    k.box(-2.4, 2.4, 1.8, 3.6, -14.3, -13, BLACK, 0.5, 0.3);
    house(k, 7, -8, 2, 2.9, 1, WHITE); house(k, 5.6, -7, -0.5, 5.7, 1, WHITE, 1.4); bridge(k, 4.8, -6.4, -1.6, 7.1, WHITE);
    for (const s of [-1, 1]) { k.drum(s * 2.2, 2.8, 2.9, 8.2, 0.75, p("#a8322a"), BLACK, 8); }
    k.drum(0, 6.5, 2.9, 4.1, 1.3, DARK, GREY, 10); mast(k, -3.5, 9.8, 15); sides(k, 2.9, 8.2, -4.5); k.box(-0.2, 0.2, 3.1, 3.5, 13.7, 14.1, HEADL);
  } },
  tow: { len: 120, beam: 20, height: 17, side: [4, 10, 40], top: [18, 41], build: (k) => {
    const barge = new Kit(), tug = new Kit();
    hull(barge, 90, 20, 14, 5, [[2.2, RUST], [5.5, BLACK]], p("#6e4b40"), 0.95);
    for (const x of [-3, 3]) barge.box(x - 0.3, x + 0.3, 6, 6.5, -32, 34, GREY);
    for (let z = -28; z < 34; z += 9) for (const s of [-1, 1]) barge.drum(s * 6, z, 5.5, 6.3, 1, GREY, DARK, 8);
    barge.box(-3, 3, 5.5, 7.5, -2, 4, WHITE);
    SPECS.tug.build(tug);
    for (const [part, scale, off] of [[barge, 1, -15], [tug, 1.15, 44]] as const) {
      for (let i = 0; i < part.pos.length; i += 3) k.pos.push(part.pos[i]! * scale, part.pos[i + 1]! * scale, part.pos[i + 2]! * scale + off);
      k.col.push(...part.col); k.mat.push(...part.mat);
    }
  } },
  ferry: { len: 30, beam: 10, height: 13, side: [3.4, 8, -7], top: [13.6, -4], build: (k) => {
    hull(k, 30, 10, 8, 4, [[0.5, p("#1d3557")], [2, WHITE]], p("#b9bdbf"), 0.9, 0.5);
    k.box(-4.6, 4.6, 2, 4.8, -9, 12.5, WHITE); for (const s of [-1, 1]) for (let z = -8.4; z < 11; z += 2) k.box(s * 4.62 - 0.03, s * 4.62 + 0.03, 2.9, 4.2, z, z + 1.6, GLS);
    k.box(-4.8, 4.8, 4.8, 5.1, -9.6, 13, p("#1f5f8b")); rails(k, 4.6, -5, 12.5, 5.1);
    for (const z of [2, 11]) for (const s of [-1, 1]) k.post(s * 4, z, 5.1, 7.6, 0.12, RAIL);
    k.box(-4.4, 4.4, 7.6, 7.8, 1, 12, WHITE);
    for (let z = 3; z < 11; z += 1.6) k.box(-3.6, 3.6, 5.1, 5.7, z, z + 0.5, p("#2c5c8f"));
    bridge(k, 5, -8.6, -4, 5.1, WHITE); mast(k, -5, 7.8, 13); sides(k, 3.4, 7, -7); k.box(-0.2, 0.2, 2.2, 2.6, 14.8, 15.2, HEADL);
  } },
  small: { len: 12, beam: 4, height: 6, side: [1.45, 3.2, -0.6], top: [6, 0.4], build: (k) => {
    hull(k, 12, 4, 5, 2.5, [[0.3, p("#1d3557")], [1.3, WHITE]], p("#c9c4b4"), 0.82, 0.35);
    k.box(-1.5, 1.5, 1.3, 2.3, -1.6, 2.4, WHITE, 0.15, 0.3); k.box(-1.3, 1.3, 2.3, 3.2, -1.1, 1.6, GLS, 0.2, 0.45); k.box(-1.2, 1.2, 3.2, 3.42, -0.8, 1.5, WHITE);
    rails(k, 1.55, -1.5, 5.6, 1.3); k.post(0, 0.9, 3.4, 5.6, 0.05, RAIL); k.box(-0.14, 0.14, 5.6, 5.85, 0.76, 1.04, HEADL); sides(k, 1.4, 2.95, -0.6, 0.08); k.box(-0.12, 0.12, 1.4, 1.65, 5.9, 6.1, HEADL);
  } },
  navy: { len: 150, beam: 18, height: 34, side: [7.4, 17, -16], top: [36, -8], build: (k) => {
    hull(k, 150, 18, 55, 14, [[1, BLACK], [7.5, NAVY]], p("#5f666c"), 0.82, 3);
    k.box(-7, 7, 7.5, 13, -22, 18, NAVY, 0.6, 1.5); bridge(k, 11, -20, -10, 13, NAVY, 15); k.box(-4.5, 4.5, 13, 18, 4, 14, NAVY, 0.8, 1.4);
    for (const z of [-4, 9]) k.box(-2.4, 2.4, 15, 22, z, z + 4.5, NAVY, 0.6, 0.8);
    mast(k, -8, 15.7, 34, NAVY, 0.45); mast(k, 16, 13, 26, NAVY, 0.3);
    for (const z of [-40, 36]) { k.drum(0, z, 7.5, 10, 2.8, NAVY, NAVY); k.box(-0.3, 0.3, 8.6, 9.2, z < 0 ? z - 8 : z + 1, z < 0 ? z - 1 : z + 8, DARK); }
    rails(k, 8.2, -16, 68, 7.5); sides(k, 7.4, 16.4, -16); k.box(-0.3, 0.3, 8, 8.5, 74.6, 75.2, HEADL);
  } },
  work: { len: 45, beam: 14, height: 17, side: [4.2, 8.4, -13], top: [17, -12], build: (k) => {
    hull(k, 45, 14, 12, 4, [[0.8, RUST], [2.8, BLACK]], p("#6b6256"), 0.95, 0.8);
    house(k, 9, -16, -8, 2.8, 1, WHITE); bridge(k, 7, -15, -10, 5.6, WHITE); mast(k, -12, 8.3, 14);
    k.box(-3, 3, 2.8, 5, 4, 10, p("#d9861f")); for (const s of [-1, 1]) { k.box(s * 1.2 - 0.25, s * 1.2 + 0.25, 5, 6, 6, 8, DARK); }
    k.beam([0, 5, 6], [0, 16, -12], 0.45, p("#d9861f")); k.beam([0, 5, 8], [0, 11, 6], 0.3, DARK); k.beam([0, 11, 6], [0, 16, -12], 0.08, DARK);
    rails(k, 6.6, -6, 20, 2.8); sides(k, 4.2, 7.6, -13); k.box(-0.2, 0.2, 3, 3.4, 22, 22.4, HEADL); k.box(-0.3, 0.3, 5.1, 5.6, 9.5, 10, AMBER); k.box(-3, 3, 2.8, 3.6, 14, 19, GREY);
  } },
};
export const SHIP_CLASSES = Object.keys(SPECS) as ShipClass[];
export function shipGeometry(c: ShipClass) { const k = new Kit(); SPECS[c].build(k); return k.geometry(); }
export const shipSize = (c: ShipClass) => ({ len: SPECS[c].len, beam: SPECS[c].beam });

export function shipMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNight: U.uNight, uSkyCol: U.uSkyCol, uSunDir: U.uSunDir, uSunCol: U.uSunCol });
    s.vertexShader = "attribute float mat; flat varying float vM; varying vec3 vWP,vWN,vL;\n" + s.vertexShader
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vM=mat; vL=position; vWP=(instanceMatrix*vec4(position,1.)).xyz; vWN=mat3(instanceMatrix)*normal;");
    s.fragmentShader = "flat varying float vM; varying vec3 vWP,vWN,vL; uniform float uNight; uniform vec3 uSkyCol,uSunDir,uSunCol;\n" + s.fragmentShader
      .replace("#include <color_fragment>", "#include <color_fragment>\n if(vM<.5){ float lu=dot(diffuseColor.rgb,vec3(.3,.59,.11)); diffuseColor.rgb=mix(vec3(lu),diffuseColor.rgb,.88)*.74*mix(.74,1.,smoothstep(.0,3.,vL.y)); }")
      .replace("#include <emissivemap_fragment>", `
        vec3 nw=normalize(vWN+vec3(0.,1e-5,0.)), vd=normalize(cameraPosition-vWP), rf=reflect(-vd,nw); float fr=pow(1.-clamp(abs(dot(vd,nw)),0.,1.),3.), gl=pow(max(dot(rf,uSunDir),0.),60.);
        vec3 sky=uSkyCol*(.55+.45*smoothstep(-.2,.6,rf.y)); vec3 em=diffuseColor.rgb*(.04+.08*uNight);
        if(vM<.5) em+=sky*fr*.10;
        else if(vM<1.5) { vec3 room=vec3(1.,.78,.48)*.55*step(.22,fract(sin(dot(floor(vL.xz*.45)+floor(vL.y*.36),vec2(12.9898,78.233)))*43758.5453)); diffuseColor.rgb=vec3(0.); em=mix(vec3(.012,.016,.021),sky*.55,clamp(.2+.65*fr,0.,.9))+uSunCol*gl*.5+room*uNight; }
        else if(vM<2.5) em=vec3(1.,.95,.82)*mix(.5,3.,uNight);
        else if(vM<3.5) em=vec3(1.,.05,.03)*mix(.12,1.6,uNight);
        else if(vM<5.5) em=diffuseColor.rgb*mix(.8,2.,uNight);
        else if(vM<6.5) em+=sky*(.05+.24*fr)+uSunCol*gl*.3;
        else em=diffuseColor.rgb*mix(.5,4.,uNight);
        totalEmissiveRadiance+=em;`);
  };
  m.customProgramCacheKey = () => "ships";
  return m;
}
function wakeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, uniforms: { uNight: U.uNight, uTime: U.uTime, uSkyCol: U.uSkyCol },
    vertexShader: "attribute float power; varying vec2 vP; varying float vA; varying vec2 vW; void main(){ vP=uv; vA=power; vec4 w=instanceMatrix*vec4(position,1.); vW=w.xz; gl_Position=projectionMatrix*viewMatrix*w; }",
    fragmentShader: `uniform float uNight,uTime; uniform vec3 uSkyCol; varying vec2 vP,vW; varying float vA;
      float h(vec2 q){ return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 q){ vec2 i=floor(q),f=fract(q); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y); }
      void main(){ float t=1.-vP.y, x=abs(vP.x*2.-1.), w=.22+.78*t;
        float arm=smoothstep(.22,0.,abs(x-w*.85))*(1.-t), churn=smoothstep(w*.6,0.,x)*pow(1.-t,1.6);
        float a=(arm*.55+churn*.9)*(.45+.8*n(vW*.22+uTime*vec2(.5,.35)))*smoothstep(0.,.04,t)*vA;
        gl_FragColor=vec4(mix(vec3(.55),uSkyCol,.35)*(1.-.6*uNight)+.12,clamp(a,0.,.75)); }`,
  });
}
function glowMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uNight: U.uNight },
    vertexShader: "attribute vec3 color; varying vec3 vC; void main(){ vC=color; vec4 v=viewMatrix*vec4(position,1.); gl_Position=projectionMatrix*v; gl_PointSize=clamp(2600./-v.z,3.,11.); }",
    fragmentShader: "uniform float uNight; varying vec3 vC; void main(){ float r=length(gl_PointCoord*2.-1.); gl_FragColor=vec4(vC,smoothstep(1.,0.,r)*uNight); }",
  });
}

export class Water {
  private cells = new Map<number, number[]>();
  constructor(private p: Float32Array, private index: ArrayLike<number>) {
    for (let t = 0; t < index.length; t += 3) {
      const xs = [0, 1, 2].map((i) => p[3 * index[t + i]!]!), zs = [0, 1, 2].map((i) => p[3 * index[t + i]! + 2]!);
      for (let i = Math.floor(Math.min(...xs) / 100); i <= Math.floor(Math.max(...xs) / 100); i++) for (let j = Math.floor(Math.min(...zs) / 100); j <= Math.floor(Math.max(...zs) / 100); j++) {
        const key = i * 100000 + j;
        (this.cells.get(key) ?? this.cells.set(key, []).get(key)!).push(t);
      }
    }
  }
  has(x: number, z: number) {
    const list = this.cells.get(Math.floor(x / 100) * 100000 + Math.floor(z / 100));
    if (!list) return false;
    const p = this.p, ix = this.index;
    return list.some((t) => {
      const a = 3 * ix[t]!, b = 3 * ix[t + 1]!, c = 3 * ix[t + 2]!;
      const s = (i: number, j: number) => (p[j]! - p[i]!) * (z - p[i + 2]!) - (p[j + 2]! - p[i + 2]!) * (x - p[i]!);
      const u = s(a, b), v = s(b, c), w = s(c, a);
      return (u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0);
    });
  }
  nearest(x: number, z: number, reach: number): [number, number] | null {
    if (this.has(x, z)) return [x, z];
    for (let r = 6; r <= reach; r += 6) for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2, u = x + Math.cos(a) * r, v = z + Math.sin(a) * r; if (this.has(u, v)) return [u, v]; }
    return null;
  }
  axis(x: number, z: number, len: number) {
    let best = 0, score = -1;
    for (let i = 0; i < 24; i++) {
      const h = (i / 24) * Math.PI;
      let n = 0;
      for (let q = -10; q <= 10; q++) { const d = (q / 10) * len * 1.5; if (this.has(x + Math.sin(h) * d, z - Math.cos(h) * d)) n += q * q <= 25 ? 3 : 1; }
      if (n > score) { score = n; best = h; }
    }
    return best;
  }
}

type Ship = {
  r: ShipReport; kind: ShipClass; len: number; beam: number; x: number; z: number; heading: number; ox: number; oz: number; show: number; placed: boolean;
  home: [number, number] | null; axis: number; k: number; coast: number; tx: number; tz: number;
};
const signed = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const rad = (d: number) => (d * Math.PI) / 180;
const moving = (r: ShipReport) => r.sog > STILL;
const ago = (ms: number) => (ms < 60e3 ? "under a minute ago" : `${Math.round(ms / 60e3)} min ago`);
const esc = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(Uss|Ss|Mv|M\/v|Bbc|Cg|Msc)\b/g, (w) => w.toUpperCase());

export function createShips(options: ShipOptions = {}) {
  const { url = URL_LIVE, pollMs = 20e3, skipSources = ["aisstream"], autoPoll = true, now = Date.now } = options;
  const group = new THREE.Group(), ships = new Map<number, Ship>(), sources = new Set<string>();
  let water: Water | null = null, credits: Record<string, string> = {}, lastOk = 0, timer: ReturnType<typeof setTimeout> | undefined, dead = false;
  const CAP = 64, mat = shipMaterial();
  const meshes = new Map(SHIP_CLASSES.map((c) => {
    const m = new THREE.InstancedMesh(shipGeometry(c), mat, CAP);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.frustumCulled = false; group.add(m);
    return [c, m] as const;
  }));
  const wakeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
  const power = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 1).setUsage(THREE.DynamicDrawUsage);
  wakeGeo.setAttribute("power", power);
  const wakes = new THREE.InstancedMesh(wakeGeo, wakeMaterial(), CAP * 4);
  wakes.count = 0; wakes.frustumCulled = false; wakes.renderOrder = 3; group.add(wakes);
  const glowGeo = new THREE.BufferGeometry(), glowPos = new THREE.BufferAttribute(new Float32Array(CAP * 4 * 5 * 3), 3), glowCol = new THREE.BufferAttribute(new Float32Array(CAP * 4 * 5 * 3), 3);
  glowGeo.setAttribute("position", glowPos.setUsage(THREE.DynamicDrawUsage)); glowGeo.setAttribute("color", glowCol.setUsage(THREE.DynamicDrawUsage));
  const glows = new THREE.Points(glowGeo, glowMaterial());
  glows.frustumCulled = false; glows.renderOrder = 4; group.add(glows);

  function coast(s: Ship, t: number): [number, number] {
    if (!s.home) return [s.tx, s.tz];
    let [x, z] = s.home;
    if (!moving(s.r) || s.r.cog === undefined) return [x, z];
    const c = rad(s.r.cog), far = s.r.sog * KNOT * Math.min(COAST, Math.max(0, (t - s.r.seen) / 1000));
    for (let d = 0; d < far; d += 8) {
      const step = Math.min(8, far - d), nx = x + Math.sin(c) * step, nz = z - Math.cos(c) * step;
      if (!water!.has(nx, nz)) break;
      x = nx; z = nz;
    }
    return [x, z];
  }
  function place(s: Ship) {
    const r = s.r, [ax, az] = toXZ(r.lon, r.lat), course = moving(r) && r.cog !== undefined ? rad(r.cog) : undefined;
    const known = r.heading !== undefined ? rad(r.heading) : course;
    const h = known ?? (s.placed ? s.heading : undefined);
    let x = ax, z = az;
    if (h !== undefined) { x += Math.sin(h) * r.ahead + Math.cos(h) * r.right; z += -Math.cos(h) * r.ahead + Math.sin(h) * r.right; }
    const wet = water!.nearest(x, z, 60) ?? water!.nearest(ax, az, 60);
    if (!wet) { s.home = null; s.placed = false; return; }
    if (s.placed && s.home && !moving(r) && Math.hypot(wet[0] - s.home[0], wet[1] - s.home[1]) < 12) return;
    s.home = wet; s.axis = known ?? water!.axis(wet[0], wet[1], s.len);
    const [tx, tz] = coast(s, now());
    if (!s.placed) { s.ox = s.oz = 0; s.heading = s.axis; s.show = 0; s.x = tx; s.z = tz; s.placed = true; }
    else {
      s.ox = s.x - tx; s.oz = s.z - tz;
      if (Math.hypot(s.ox, s.oz) > 500) { s.ox = s.oz = 0; s.show = 0; s.x = tx; s.z = tz; s.heading = s.axis; }
    }
    s.tx = tx; s.tz = tz;
  }
  function ingest(json: VesselJson, t = now()) {
    if (!water) return;
    credits = { ...credits, ...json.attribution };
    for (const r of parseVessels(json, t, skipSources)) {
      const old = ships.get(r.mmsi);
      if (old && r.seen <= old.r.seen) continue;
      const merged: ShipReport = old ? { ...r, name: r.name || old.r.name, type: r.type ?? old.r.type, length: r.length ?? old.r.length, beam: r.beam ?? old.r.beam, heading: r.heading } : r;
      const kind = classify(merged), len = merged.length ?? TYPICAL[kind][0], beam = merged.beam ?? Math.min(TYPICAL[kind][1], len * 0.45);
      const s: Ship = old ?? { r: merged, kind, len, beam, x: 0, z: 0, heading: 0, ox: 0, oz: 0, show: 0, placed: false, home: null, axis: 0, k: 1, coast: 0, tx: 0, tz: 0 };
      Object.assign(s, { r: merged, kind, len, beam });
      ships.set(r.mmsi, s); sources.add(r.source); place(s);
    }
  }
  async function poll() {
    const res = await fetch(url, { signal: AbortSignal.timeout(15e3) });
    if (!res.ok) throw new Error(`AIS ${res.status}`);
    ingest((await res.json()) as VesselJson);
    if (water) lastOk = now();
  }
  let wait = pollMs;
  async function loop() {
    if (dead) return;
    if (water && !(typeof document !== "undefined" && document.hidden)) {
      try { await poll(); wait = pollMs; } catch (e) { wait = Math.min(5 * 60e3, wait * 2); console.warn(e); }
    }
    if (!dead) timer = setTimeout(loop, water ? wait : 1000);
  }
  if (autoPoll) void loop();

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  function step(dt: number, camera?: THREE.Camera) {
    const t = now(), night = U.uNight.value > 0.1;
    for (const m of meshes.values()) m.count = 0;
    let w = 0, g = 0;
    for (const [id, s] of ships) {
      const r = s.r;
      if (t - r.seen > (r.sog > STILL ? STALE_MOVING : STALE_STILL)) { ships.delete(id); continue; }
      if (!s.placed || !water) continue;
      const [tx, tz] = coast(s, t);
      s.tx = tx; s.tz = tz;
      const off = Math.hypot(s.ox, s.oz), keep = off > 0.01 ? 1 - Math.min(off * (1 - Math.exp(-dt * 0.45)), dt * Math.max(5, r.sog * KNOT * 2)) / off : 0;
      s.ox *= keep; s.oz *= keep;
      const x = tx + s.ox, z = tz + s.oz;
      if (water.has(x, z) || !water.has(s.x, s.z)) { s.x = x; s.z = z; } else { s.ox = s.oz = 0; s.show = 0; s.x = tx; s.z = tz; }
      s.show = Math.min(1, s.show + dt);
      s.heading += signed(s.axis - s.heading) * (1 - Math.exp(-dt * 0.8));
      const mesh = meshes.get(s.kind)!, spec = SPECS[s.kind], sx = s.beam / spec.beam, sz = s.len / spec.len, sy = Math.sqrt(sx * sz);
      const d = camera ? camera.position.distanceTo(P.set(s.x, 0, s.z)) : 0, k = (s.k = THREE.MathUtils.clamp(d / 800, 1, THREE.MathUtils.clamp(70 / s.len, 1, 3.5)));
      const show = k * (0.2 + 0.8 * s.show);
      Q.setFromAxisAngle(UP, -s.heading);
      if (mesh.count < CAP) mesh.setMatrixAt(mesh.count++, M.compose(P.set(s.x, 0.15, s.z), Q, S.set(sx * show, sy * show, sz * show)));
      const under = moving(r), fx = Math.sin(s.heading), fz = -Math.cos(s.heading);
      if (under && r.cog !== undefined && w < CAP * 4) {
        const c = rad(r.cog), bx = s.x - Math.sin(c) * s.len * 0.45 * k, bz = s.z + Math.cos(c) * s.len * 0.45 * k, want = Math.min(420, 25 + r.sog * 22) * Math.sqrt(k);
        let reach = 0;
        while (reach < want && water.has(bx - Math.sin(c) * (reach + 12), bz + Math.cos(c) * (reach + 12))) reach += 12;
        if (reach > 0) {
          power.setX(w, Math.min(1, (r.sog - STILL) / 5) * s.show);
          wakes.setMatrixAt(w++, M.compose(P.set(bx, 0.3, bz), Q.setFromAxisAngle(UP, -c), S.set(s.beam * k * 1.4 + reach * 0.16, 1, reach)));
        }
      }
      if (night) {
        const lamp = (side: number, along: number, y: number, color: string) => {
          if (g >= glowPos.count) return;
          glowPos.setXYZ(g, s.x + Math.cos(s.heading) * side * sx * show + fx * along * sz * show, 0.15 + y * sy * show, s.z + Math.sin(s.heading) * side * sx * show + fz * along * sz * show);
          C.set(color); glowCol.setXYZ(g++, C.r, C.g, C.b);
        };
        const [lx, ly, lz] = spec.side, [ty, tz2] = spec.top;
        if (under) { lamp(-lx, -lz, ly, "#ff2a2a"); lamp(lx, -lz, ly, "#2aff62"); lamp(0, -tz2, ty, "#fff2d8"); lamp(0, -spec.len / 2, Math.min(ly * 0.6, 8), "#fff2d8"); }
        else { lamp(0, -tz2, ty, "#fff2d8"); lamp(0, spec.len * 0.44, 8, "#ffd9a0"); lamp(0, -spec.len * 0.47, 8, "#ffd9a0"); }
      }
    }
    for (const m of meshes.values()) { m.visible = m.count > 0; if (m.visible) m.instanceMatrix.needsUpdate = true; }
    wakes.count = w; wakes.visible = w > 0; if (w) { wakes.instanceMatrix.needsUpdate = true; power.needsUpdate = true; }
    glowGeo.setDrawRange(0, g); glows.visible = g > 0; if (g) { glowPos.needsUpdate = true; glowCol.needsUpdate = true; }
  }

  function list(): ShipItem[] {
    if (!group.visible) return [];
    const t = now(), out: ShipItem[] = [];
    for (const s of ships.values()) {
      const r = s.r, age = t - r.seen;
      if (!s.placed || age > (r.sog > STILL ? STALE_MOVING : STALE_STILL)) continue;
      const under = moving(r), state = under ? `${r.sog.toFixed(1)} knots${r.cog === undefined ? "" : `, course ${Math.round(r.cog)}°`}` : r.status === 1 ? "At anchor" : r.status === 5 ? "Moored" : "Stopped";
      const size = r.length ? `${r.length} m long${r.beam ? `, ${r.beam} m wide` : ""}` : "Size not reported";
      out.push({
        id: `v${r.mmsi}`, title: r.name ? esc(r.name) : `Vessel ${r.mmsi}`, x: s.x, z: s.z, height: SPECS[s.kind].height * Math.sqrt((s.beam / SPECS[s.kind].beam) * (s.len / SPECS[s.kind].len)) * s.k,
        link: { href: `https://openwaters.io/ais/vessels/${r.mmsi}`, text: "This ship on Open Waters AIS" },
        lines: [
          s.kind === "ferry" && r.type === 52 ? "Ferry (identified by name; its AIS type says tug)" : `${LABEL[s.kind]}${r.type === undefined ? " (type not reported)" : ""}`, size, state,
          r.destination ? `Destination entered by crew: ${r.destination}` : "",
          `Last AIS report ${ago(age)}${under && age > 10e3 ? "; position since then is estimated" : ""}`,
          r.heading === undefined && !under ? "Facing not reported" : "",
          `Model is illustrative. Data: ${r.source === "aishub" ? "AISHub via " : ""}Open Waters AIS`,
        ].filter(Boolean),
      });
    }
    return out;
  }

  return {
    group, step, list, poll, ingest,
    setWater(position: Float32Array, index: ArrayLike<number>) { water = new Water(position, index); },
    credit: () => [...new Set([...sources].map((s) => credits[s]).filter((c): c is string => !!c))],
    status: () => ({ lastOk, count: ships.size }),
    dispose() { dead = true; clearTimeout(timer); },
  };
}
