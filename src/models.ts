import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, SRGBColorSpace } from "three";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";

export const PAINT = 0, GLASS = 1, HEAD = 2, TAIL = 3, TINT = 4, SIGN = 5, STEEL = 6, PORT = 7, STARBOARD = 8, STROBE = 9, LIVERY = 10,
  FLUTE = 11, RUBBER = 12, SCREEN = 13, DECAL = 14, ROUTE = 15, ROTOR = 16, TROTOR = 17, PROP = 18, BEACON_RED = 19, BEACON_WHITE = 20;
type Ink = readonly [color: string, mat: number];
type V3 = [number, number, number];
type UV = [number, number];
export type Model = { len: number; bogie: number; gap: number; near: BufferGeometry; far: BufferGeometry };

const p = (c: string): Ink => [c, PAINT];
const WHITE = p("#e8e9e6"), BLACK = p("#15171a"), TRIM = p("#2a2d31"), GREY = p("#4a4e53"), RED = p("#c8142f"), BLUE = p("#17338c"), NAVY = p("#14224f");
const RUB: Ink = ["#121315", RUBBER], GLS: Ink = ["#0c1116", GLASS], SCR: Ink = ["#0c1116", SCREEN];
const STEELS: Ink = ["#a4abb0", STEEL], STEELD: Ink = ["#7a8288", STEEL], RIB: Ink = ["#9aa1a6", FLUTE];
const HEADL: Ink = ["#fff1d6", HEAD], TAILL: Ink = ["#b5121b", TAIL], AMBER: Ink = ["#ffab2e", SIGN], LED: Ink = ["#ff9a26", SIGN];

const ATLAS = 2048, ATLAS_H = 1024, CELL_W = 256, CELL_H = 32, CELLS = 8 * (ATLAS / CELL_H);
const ART = {} as Record<string, [number, number, number, number]>;
let sheet: CanvasTexture | null = null, signs: { g: CanvasRenderingContext2D; texture: CanvasTexture } | null = null;
const routes = new Map<string, number>();

function swoosh(g: CanvasRenderingContext2D, x: number, y: number, s: number, ink: string) {
  g.fillStyle = ink;
  for (const turn of [0, Math.PI]) {
    g.save(); g.translate(x + s / 2, y + s / 2); g.rotate(turn); g.scale(s / 100, s / 100);
    g.beginPath(); g.moveTo(-46, -4); g.lineTo(-8, -42); g.lineTo(46, -42); g.lineTo(28, -22); g.lineTo(2, -22); g.lineTo(-14, -6); g.lineTo(20, -6); g.lineTo(4, 10); g.lineTo(-32, 10); g.closePath(); g.fill(); g.restore();
  }
}
function paintArt(g: CanvasRenderingContext2D) {
  let x = 0, y = 0, row = 0;
  const art = (name: string, w: number, h: number, draw: (w: number, h: number) => void) => {
    if (x + w > ATLAS) { x = 0; y += row + 8; row = 0; }
    g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); draw(w, h); g.restore();
    ART[name] = [x / ATLAS, y / ATLAS_H, (x + w) / ATLAS, (y + h) / ATLAS_H]; x += w + 8; row = Math.max(row, h);
  };
  const text = (t: string, tx: number, ty: number, px: number, ink: string, max: number, style = "italic 900", family = "Arial, Helvetica, sans-serif") => {
    g.fillStyle = ink; g.font = `${style} ${px}px ${family}`; g.textBaseline = "middle"; g.textAlign = "center"; g.fillText(t, tx, ty, max);
  };
  const fill = (ink: string, fx: number, fy: number, w: number, h: number) => { g.fillStyle = ink; g.fillRect(fx, fy, w, h); };
  art("septaWhite", 480, 112, (w, h) => { swoosh(g, 4, 6, 100, "#fff"); text("SEPTA", (w + 100) / 2, h / 2 + 4, 100, "#fff", w - 116); });
  art("septaText", 340, 112, (w, h) => text("SEPTA", w / 2, h / 2 + 4, 92, "#fff", w - 12));
  art("septaBlue", 420, 112, (w, h) => text("SEPTA", w / 2, h / 2 + 4, 104, "#17338c", w - 12));
  art("logo", 160, 160, () => {
    g.beginPath(); g.roundRect(2, 2, 156, 156, 22); g.fillStyle = "#fff"; g.fill(); g.clip();
    fill("#c8142f", 10, 10, 140, 140); g.beginPath(); g.moveTo(10, 10); g.lineTo(96, 10); g.lineTo(64, 150); g.lineTo(10, 150); g.fillStyle = "#17338c"; g.fill(); swoosh(g, 16, 16, 128, "#fff");
  });
  art("swooshWhite", 128, 128, () => swoosh(g, 0, 0, 128, "#fff"));
  art("patco", 240, 150, (w, h) => { g.beginPath(); g.ellipse(w / 2, h / 2, w / 2 - 3, h / 2 - 3, -0.12, 0, 7); g.fillStyle = "#c4152b"; g.fill(); text("P", w / 2 - 6, h / 2 + 8, 130, "#fff", w); fill("#c4152b", 40, 86, 80, 9); fill("#fff", 30, 104, 90, 8); });
  art("njt", 560, 96, (w, h) => { for (const [i, c] of ["#1c3f94", "#8a3fa0", "#ef5b25"].entries()) { g.fillStyle = c; g.beginPath(); g.moveTo(12 + i * 36, h - 8); g.lineTo(52 + i * 36, 8); g.lineTo(78 + i * 36, 8); g.lineTo(38 + i * 36, h - 8); g.fill(); } text("NJ TRANSIT", 345, h / 2 + 3, 66, "#10131a", 390); });
  art("amtrak", 420, 96, (w, h) => text("AMTRAK", w / 2, h / 2 + 3, 82, "#fff", w - 10));
  art("amtrakDark", 420, 96, (w, h) => text("AMTRAK", w / 2, h / 2 + 3, 82, "#163a66", w - 10));
  art("acela", 360, 110, (w, h) => { swoosh(g, 0, 12, 86, "#1b5f8f"); text("acela", 225, h / 2 + 2, 96, "#1b2f4d", 250, "italic 700"); });
  art("star", 620, 100, (w, h) => text("PennSTAR", w / 2, h / 2 + 4, 92, "#fff", w - 10));
  art("police", 420, 96, (w, h) => text("POLICE", w / 2, h / 2 + 3, 84, "#fff", w - 10, "900"));
  art("flag", 150, 90, (w, h) => { for (let i = 0; i < 13; i++) fill(i % 2 ? "#fff" : "#b22234", 0, (i * h) / 13, w, h / 13 + 1); fill("#2c2f6e", 0, 0, w * 0.45, h * 0.54); });
  for (const n of ["9040", "3344", "7415", "915", "186", "872", "1165", "570", "2328", "144", "1104", "5166", "901", "648"]) {
    art(`n${n}`, 176, 72, (w, h) => text(n, w / 2, h / 2 + 3, 68, "#17338c", w - 6, "900"));
    art(`led${n}`, 176, 72, (w, h) => { fill("#0b0b0c", 0, 0, w, h); text(n, w / 2, h / 2 + 3, 62, "#ffd27a", w - 8, "700"); });
  }
  art("gold2328", 176, 72, (w, h) => text("2328", w / 2, h / 2 + 3, 64, "#d9b64a", w - 6, "900", "Georgia, serif"));
}
function surface(height: number) {
  const canvas = document.createElement("canvas"); canvas.width = ATLAS; canvas.height = height;
  const g = canvas.getContext("2d")!, texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace; texture.flipY = false; texture.anisotropy = 8;
  return { g, texture };
}
export function atlas() {
  if (!sheet) { const a = surface(ATLAS_H); paintArt(a.g); sheet = a.texture; }
  return sheet;
}
export const signAtlas = () => (signs ??= surface(ATLAS)).texture;
export function signCell(label: string) {
  let i = routes.get(label);
  if (i !== undefined) return i;
  if (routes.size >= CELLS) return 0;
  i = routes.size; routes.set(label, i);
  signAtlas();
  const { g, texture } = signs!, x = (i % 8) * CELL_W, y = Math.floor(i / 8) * CELL_H;
  const [route = "", ...rest] = label.split(" "), dest = rest.join(" ").toUpperCase();
  g.fillStyle = "#08090a"; g.fillRect(x, y, CELL_W, CELL_H);
  g.fillStyle = "#ffa026"; g.textBaseline = "middle"; g.font = "700 28px 'Arial Narrow', Arial, sans-serif";
  if (dest) {
    g.textAlign = "left"; const w = Math.min(70, g.measureText(route).width);
    g.fillText(route, x + 6, y + 17, 70); g.font = "700 21px 'Arial Narrow', Arial, sans-serif"; g.fillText(dest, x + w + 14, y + 17, CELL_W - w - 20);
  } else { g.textAlign = "center"; g.fillText(route, x + CELL_W / 2, y + 17, CELL_W - 12); }
  texture.needsUpdate = true;
  return i;
}

class Kit {
  pos: number[] = []; col: number[] = []; mat: number[] = []; aux: number[] = [];
  private c = new Color();
  tri(a: V3, b: V3, c: V3, ink: Ink, uv?: [UV, UV, UV]) {
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    if (Math.hypot(e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!) < 1e-6) return;
    this.pos.push(...a, ...b, ...c); this.c.set(ink[0]);
    for (let i = 0; i < 3; i++) { this.col.push(this.c.r, this.c.g, this.c.b); this.mat.push(ink[1]); this.aux.push(...(uv?.[i] ?? [0, 0])); }
  }
  quad(a: V3, b: V3, c: V3, d: V3, ink: Ink, uv?: [UV, UV, UV, UV]) { this.tri(a, b, c, ink, uv && [uv[0], uv[1], uv[2]]); this.tri(a, c, d, ink, uv && [uv[0], uv[2], uv[3]]); }
  facing(q: [V3, V3, V3, V3], out: V3, ink: Ink, uv?: [UV, UV, UV, UV]) {
    const [a, b, c, d] = q, u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
    const dot = (u[1]! * v[2]! - u[2]! * v[1]!) * out[0] + (u[2]! * v[0]! - u[0]! * v[2]!) * out[1] + (u[0]! * v[1]! - u[1]! * v[0]!) * out[2];
    if (dot >= 0) this.quad(a, b, c, d, ink, uv); else this.quad(d, c, b, a, ink, uv && [uv[3], uv[2], uv[1], uv[0]]);
  }
  hexa(q: V3[], ink: Ink, uv?: UV) {
    const t: [UV, UV, UV, UV] | undefined = uv && [uv, uv, uv, uv];
    const mid: V3 = [0, 1, 2].map((i) => q.reduce((n, v) => n + v[i]!, 0) / 8) as V3;
    for (const f of [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]] as const) {
      const v = f.map((i) => q[i]!) as [V3, V3, V3, V3];
      this.facing(v, [0, 1, 2].map((i) => (v[0][i]! + v[1][i]! + v[2][i]! + v[3][i]!) / 4 - mid[i]!) as V3, ink, t);
    }
  }
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, ink: Ink, tx = 0, tz = 0) {
    this.hexa([[x0, y0, z0], [x0, y0, z1], [x0 + tx, y1, z1 - tz], [x0 + tx, y1, z0 + tz], [x1, y0, z0], [x1, y0, z1], [x1 - tx, y1, z1 - tz], [x1 - tx, y1, z0 + tz]], ink);
  }
  beam(a: V3, b: V3, t: number, ink: Ink, uv?: UV) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as V3, l = Math.hypot(...d), u: V3 = Math.abs(d[1]) / l > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const cr = (m: V3, n: V3): V3 => { const r: V3 = [m[1] * n[2] - m[2] * n[1], m[2] * n[0] - m[0] * n[2], m[0] * n[1] - m[1] * n[0]], k = Math.hypot(...r); return [r[0] / k, r[1] / k, r[2] / k]; };
    const s = cr(d, u), v = cr(s, d), at = (o: V3, i: number, j: number): V3 => [o[0] + (s[0] * i + v[0] * j) * t, o[1] + (s[1] * i + v[1] * j) * t, o[2] + (s[2] * i + v[2] * j) * t];
    this.hexa([at(a, -1, -1), at(b, -1, -1), at(b, -1, 1), at(a, -1, 1), at(a, 1, -1), at(b, 1, -1), at(b, 1, 1), at(a, 1, 1)], ink, uv);
  }
  wheel(x: number, y: number, z: number, r: number, w: number, side: number, hub: Ink, n = 14, tyre: Ink = RUB) {
    const o = x + (side * w) / 2, i = x - (side * w) / 2;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2, at = (t: number, q: number, xx: number): V3 => [xx, y + Math.sin(t) * q, z + Math.cos(t) * q];
      const radial = (q: [V3, V3, V3, V3]) => this.facing(q, [0, Math.sin((a + b) / 2), Math.cos((a + b) / 2)], tyre);
      const face = (q: [V3, V3, V3, V3], ink: Ink) => this.facing(q, [side, 0, 0], ink);
      radial([at(a, r, o), at(b, r, o), at(b, r, i), at(a, r, i)]);
      face([at(a, r * 0.64, o), at(b, r * 0.64, o), at(b, r, o), at(a, r, o)], tyre);
      if (n > 8) {
        face([at(a, r * 0.5, o - side * 0.05), at(b, r * 0.5, o - side * 0.05), at(b, r * 0.64, o), at(a, r * 0.64, o)], hub);
        face([at(a, r * 0.2, o), at(b, r * 0.2, o), at(b, r * 0.5, o - side * 0.05), at(a, r * 0.5, o - side * 0.05)], k % 2 ? hub : GREY);
        this.tri([o + side * 0.01, y, z], side > 0 ? at(b, r * 0.2, o) : at(a, r * 0.2, o), side > 0 ? at(a, r * 0.2, o) : at(b, r * 0.2, o), hub);
      } else this.tri([o, y, z], side > 0 ? at(b, r * 0.64, o) : at(a, r * 0.64, o), side > 0 ? at(a, r * 0.64, o) : at(b, r * 0.64, o), hub);
    }
  }
  append(o: Kit, dx: number, dy: number, dz: number) {
    for (let i = 0; i < o.pos.length; i += 3) this.pos.push(o.pos[i]! + dx, o.pos[i + 1]! + dy, o.pos[i + 2]! + dz);
    this.col.push(...o.col); this.mat.push(...o.mat); this.aux.push(...o.aux);
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3)); g.setAttribute("color", new Float32BufferAttribute(this.col, 3)); g.setAttribute("mat", new Float32BufferAttribute(this.mat, 1)); g.setAttribute("aux", new Float32BufferAttribute(this.aux, 2));
    return toCreasedNormals(g, 0.66);
  }
}

const uniq = (v: number[], lo: number, hi: number) => [...new Set([lo, hi, ...v].filter((x) => x >= lo && x <= hi).map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);

type End = { rake?: (y: number) => number; kinks?: number[]; bulge?: number; r?: number; rz?: number; zr?: number };
type Spec = { len: number; w: number; y0: number; wall: number; top: number; rr: number; hr: number; front: End; rear: End; base: Ink; roof: Ink; cap?: Ink; under?: number; tint?: boolean };
type Band = { a: number; b: number; y0: number; y1: number; ink: Ink; s?: 1 | -1 };
type Face = "F" | "B" | "R" | "L";
type Poly = [number, number][];

const rr = (u0: number, u1: number, v0: number, v1: number, r: number, n = 2): Poly => {
  const q = Math.min(r, (u1 - u0) / 2, (v1 - v0) / 2);
  if (q < 0.005) return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  return ([[u1 - q, v0 + q, -1], [u1 - q, v1 - q, 0], [u0 + q, v1 - q, 1], [u0 + q, v0 + q, 2]] as const).flatMap(([cu, cv, k]) => Array.from({ length: n + 1 }, (_, i): [number, number] => { const a = ((k + i / n) * Math.PI) / 2; return [cu + Math.cos(a) * q, cv + Math.sin(a) * q]; }));
};
const oval = (u: number, v: number, ru: number, rv: number, n = 10): Poly => Array.from({ length: n }, (_, i): [number, number] => [u + Math.cos((i / n) * Math.PI * 2) * ru, v + Math.sin((i / n) * Math.PI * 2) * rv]);
const span = (poly: Poly, u: number): [number, number] | null => {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const [a, b] = poly[i]!, [c, d] = poly[(i + 1) % poly.length]!;
    if (u < Math.min(a, c) - 1e-3 || u > Math.max(a, c) + 1e-3) continue;
    const v = Math.abs(c - a) < 1e-3 ? [b, d] : [b + (d - b) * Math.max(0, Math.min(1, (u - a) / (c - a)))];
    lo = Math.min(lo, ...v); hi = Math.max(hi, ...v);
  }
  return hi >= lo ? [lo, hi] : null;
};

class Shell {
  k = new Kit();
  bands: Band[] = [];
  private glazing: Band[] = [];
  private later: (() => void)[] = [];
  readonly hw: number; readonly L: number;
  private prof: [number, number][] = [];
  private cuts: number[] = [];
  private xs: number[];
  private inset: (z: number) => number;
  private lo: number; private hi: number;
  constructor(readonly d: Spec, readonly lod: boolean) {
    this.hw = d.w / 2; this.L = d.len;
    const hw = this.hw, L = d.len;
    const nose = (e: End) => {
      const r = e.r ?? 0.2, rz = e.rz ?? r, q = Math.min(0.45, ((2 * (e.bulge ?? 0)) / (hw - r)) * (r / rz)), s0 = q / (1 - q), t0 = Math.asin(s0), c0 = Math.cos(t0), n = lod ? 1 : rz > 0.7 ? 6 : 4;
      return { rz, cuts: Array.from({ length: n + 1 }, (_, i) => rz * (1 - Math.cos(t0 + (i / n) * (Math.PI / 2 - t0)) / c0)), inset: (z: number) => (z >= rz ? 0 : (r * (1 - Math.sqrt(Math.max(0, 1 - (c0 * (1 - z / rz)) ** 2)))) / (1 - s0)) };
    };
    const nf = nose(d.front), nr = nose(d.rear), zf = d.front.zr ?? 0.9, zb = d.rear.zr ?? 0.9;
    this.inset = (z) => Math.max(nf.inset(z), nr.inset(L - z));
    const pointed = !!(d.front.rake?.(d.wall) || d.rear.rake?.(d.wall)) && Math.max(zf, zb) > 3;
    this.cuts = [...nf.cuts, ...nr.cuts.map((c) => L - c), ...(lod && !pointed ? [] : [zf, L - zb])];
    this.lo = lod && !pointed ? nf.rz : Math.max(nf.rz, zf); this.hi = L - (lod && !pointed ? nr.rz : Math.max(nr.rz, zb));
    const bulge = d.front.bulge || d.rear.bulge;
    this.xs = bulge && !lod ? [-1, -0.85, -0.62, -0.32, 0, 0.32, 0.62, 0.85, 1] : [-1, 1];
  }
  private profile() {
    const { wall, top, rr: r, hr, y0 } = this.d, hw = this.hw;
    const kinks = [...(this.d.front.kinks ?? []), ...(this.d.rear.kinks ?? [])];
    const ys = uniq([...this.bands.flatMap((b) => [b.y0, b.y1]), ...(this.lod ? kinks.slice(0, 1) : kinks)], y0, wall);
    this.prof = ys.map((y): [number, number] => [hw, y]);
    for (const t of this.lod ? [0.65, 1] : [0.25, 0.5, 0.75, 1]) this.prof.push([hw - r * (1 - Math.cos((t * Math.PI) / 2)), wall + hr * Math.sin((t * Math.PI) / 2)]);
    const crown = top - wall - hr;
    if (!this.lod && crown > 0.03) this.prof.push([(hw - r) * 0.55, wall + hr + crown * 0.75]);
    this.prof.push([0, top]);
  }
  private half(y: number) {
    const { wall, hr, top, rr: r } = this.d, hw = this.hw;
    if (y <= wall) return hw;
    if (y <= wall + hr) return hw - r * (1 - Math.sqrt(Math.max(0, 1 - ((y - wall) / hr) ** 2)));
    return (hw - r) * Math.max(0, 1 - (y - wall - hr) / Math.max(0.01, top - wall - hr));
  }
  private rake(z: number, y: number) {
    const { front, rear } = this.d, zf = front.zr ?? 0.9, zb = rear.zr ?? 0.9, L = this.L;
    return z < zf ? (front.rake?.(y) ?? 0) * (1 - z / zf) : L - z < zb ? -(rear.rake?.(y) ?? 0) * (1 - (L - z) / zb) : 0;
  }
  side(z: number, y: number, s: number, lift = 0): V3 {
    const x = this.half(y), sx = x * (1 - this.inset(z) / this.hw);
    return [s * (sx + lift), y, z + this.rake(z, y) - this.L / 2];
  }
  end(front: boolean, x: number, y: number, lift = 0): V3 {
    const e = front ? this.d.front : this.d.rear, zc = front ? 0 : this.L, dir = front ? -1 : 1, xs = this.xs;
    const w = this.half(y) * (1 - this.inset(zc) / this.hw), u = Math.max(-1, Math.min(1, x / Math.max(0.01, w)));
    let i = 0;
    while (i + 2 < xs.length && u > xs[i + 1]!) i++;
    const a = xs[i]!, b = xs[i + 1]!, t = (u - a) / (b - a), bow = (e.bulge ?? 0) * (1 - (a * a + (b * b - a * a) * t));
    return [u * w, y, zc + this.rake(zc, y) + dir * (bow + lift) - this.L / 2];
  }
  on(face: Face, poly: Poly, ink: Ink, layer = 1, art?: [number, number, number, number]) {
    if (!this.lod) this.later.push(() => this.lay(face, poly, ink, layer, art));
  }
  private lay(face: Face, poly: Poly, ink: Ink, layer: number, art?: [number, number, number, number]) {
    const front = face === "F", ends = front || face === "B", s = face === "R" ? 1 : -1, lift = layer * 0.007;
    const us = poly.map((q) => q[0]), vs = poly.map((q) => q[1]), u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
    const extra = ends ? this.xs.map((t) => t * this.hw * (1 - this.inset(front ? 0 : this.L) / this.hw)) : this.cuts;
    const cu = uniq([...us, ...extra], u0, u1);
    const vk = this.prof.map((q) => q[1]).filter((y) => y > v0 + 0.02 && y < v1 - 0.02);
    const uv = (u: number, v: number): UV => {
      if (!art) return [0, 0];
      const flip = face === "R" || face === "F", t = (u - u0) / (u1 - u0), h = (v1 - v) / (v1 - v0);
      return [art[0] + (art[2] - art[0]) * (flip ? 1 - t : t), art[1] + (art[3] - art[1]) * h];
    };
    const pt = (u: number, v: number) => (ends ? this.end(front, u, v, lift) : this.side(u, v, s, lift));
    for (let i = 0; i + 1 < cu.length; i++) {
      const a = cu[i]!, b = cu[i + 1]!, A = span(poly, a), B = span(poly, b);
      if (!A || !B) continue;
      const cv = uniq(vk, Math.min(A[0], B[0]), Math.max(A[1], B[1]));
      const lines = [0, ...cv.filter((y) => y > Math.max(A[0], B[0]) && y < Math.min(A[1], B[1])), 1];
      for (let j = 0; j + 1 < lines.length; j++) {
        const at = (S: [number, number], n: number) => (n === 0 ? S[0] : n === lines.length - 1 ? S[1] : lines[n]!);
        const q: [number, number][] = [[a, at(A, j)], [b, at(B, j)], [b, at(B, j + 1)], [a, at(A, j + 1)]];
        this.k.facing(q.map(([u, v]) => pt(u, v)) as [V3, V3, V3, V3], ends ? [0, 0, front ? -1 : 1] : [s, 0, 0], ink, q.map(([u, v]) => uv(u, v)) as [UV, UV, UV, UV]);
      }
    }
  }
  art(face: Face, name: string, u: number, v: number, h: number, layer = 4) {
    atlas();
    const a = ART[name]!, w = (h * (a[2] - a[0])) / (a[3] - a[1]);
    this.on(face, rr(u - w / 2, u + w / 2, v - h / 2, v + h / 2, 0), ["#ffffff", DECAL], layer, a);
  }
  route(face: Face, u: number, v: number, w: number, h: number, layer = 3) {
    if (this.lod) { this.k.facing([this.end(face === "F", u - w / 2, v - h * 0.3, 0.03), this.end(face === "F", u + w / 2, v - h * 0.3, 0.03), this.end(face === "F", u + w / 2, v + h * 0.3, 0.03), this.end(face === "F", u - w / 2, v + h * 0.3, 0.03)], [0, 0, face === "F" ? -1 : 1], LED); return; }
    this.on(face, rr(u - w / 2, u + w / 2, v - h / 2, v + h / 2, 0), ["#ffffff", ROUTE], layer, [0, 0, 1, 1]);
  }
  both(poly: Poly, ink: Ink, layer = 1) { this.on("R", poly, ink, layer); this.on("L", poly, ink, layer); }
  band(a: number, b: number, y0: number, y1: number, ink: Ink, s?: 1 | -1) { this.bands.push(s ? { a, b, y0, y1, ink, s } : { a, b, y0, y1, ink }); }
  win(face: Face, u0: number, u1: number, v0: number, v1: number, r = 0.08, frame: Ink = RUB, glass: Ink = GLS, b = 0.045, layer = 1) {
    if (this.lod) {
      if (face === "R" || face === "L") this.glazing.push({ a: u0 - b, b: u1 + b, y0: v0, y1: v1, ink: GLS, s: face === "R" ? 1 : -1 });
      else this.k.facing([this.end(face === "F", u0, v0, 0.02), this.end(face === "F", u1, v0, 0.02), this.end(face === "F", u1, v1, 0.02), this.end(face === "F", u0, v1, 0.02)], [0, 0, face === "F" ? -1 : 1], GLS);
      return;
    }
    this.on(face, rr(u0 - b, u1 + b, v0 - b, v1 + b, r + b), frame, layer);
    this.on(face, rr(u0, u1, v0, v1, r), glass, layer + 1);
  }
  row(face: Face, z0: number, z1: number, n: number, gap: number, v0: number, v1: number, r = 0.08, frame: Ink = RUB) {
    const w = (z1 - z0 - gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) this.win(face, z0 + i * (w + gap), z0 + i * (w + gap) + w, v0, v1, r, frame);
  }
  door(face: "R" | "L", a: number, b: number, v0: number, v1: number, leaf: Ink, glassFrom = v0 + 0.25, frame: Ink = RUB, r = 0.07) {
    if (this.lod) { this.glazing.push({ a, b, y0: glassFrom, y1: v1 - 0.12, ink: GLS, s: face === "R" ? 1 : -1 }); return; }
    const m = (a + b) / 2;
    this.on(face, rr(a - 0.04, b + 0.04, v0 - 0.02, v1 + 0.05, 0.05), frame, 1);
    this.on(face, rr(a, b, v0, v1, 0.02), leaf, 2);
    for (const [x, y] of [[a + 0.09, m - 0.06], [m + 0.06, b - 0.09]] as const) { this.on(face, rr(x - 0.025, y + 0.025, glassFrom - 0.025, v1 - 0.095, r + 0.025), RUB, 3); this.on(face, rr(x, y, glassFrom, v1 - 0.12, r), GLS, 4); }
    this.on(face, rr(m - 0.012, m + 0.012, v0, v1, 0), frame, 5);
  }
  lamp(face: "F" | "B", u: number, v: number, r: number, ink: Ink, housing: Ink = TRIM) {
    if (this.lod) { if (r < 0.08 || ink[1] === SIGN) return; const f = face === "F", q = r * 1.2; this.k.facing([this.end(f, u - q, v - q, 0.04), this.end(f, u + q, v - q, 0.04), this.end(f, u + q, v + q, 0.04), this.end(f, u - q, v + q, 0.04)], [0, 0, f ? -1 : 1], ink); return; }
    this.on(face, oval(u, v, r * 1.35, r * 1.35), housing, 4);
    this.on(face, oval(u, v, r, r), ink, 6);
  }
  finish() {
    for (const s of [1, -1] as const) {
      const list = this.glazing.filter((g) => g.s === s).sort((a, b) => a.a - b.a), done: Band[] = [];
      for (const g of list) {
        const last = done.find((o) => g.a - o.b < (this.lod ? 1.7 : 0.75) && Math.abs(o.y0 - g.y0) < 0.2 && Math.abs(o.y1 - g.y1) < 0.25);
        if (last) last.b = Math.max(last.b, g.b); else done.push({ ...g });
      }
      for (const g of done) this.bands.push(this.lod ? { ...g, y0: g.y0 + 0.09, y1: g.y1 - 0.06 } : g);
    }
    if (this.lod) {
      const y = this.bands.filter((b) => b.ink === GLS);
      const lo = y.length ? Math.min(...y.map((b) => b.y0)) : 0, hi = y.length ? Math.max(...y.map((b) => b.y1)) : 0;
      for (const b of this.bands) if (b.ink === GLS) { b.y0 = lo + (b.y0 - lo > 0.5 ? b.y0 - lo : 0); b.y1 = hi; }
      const wall = this.d.wall, snap = (y: number) => (Math.abs(y - wall) < 0.12 ? wall : Math.round(y * 5) / 5);
      for (const b of this.bands) {
        if (b.y1 - b.y0 < 0.1) b.y1 = b.y0;
        else if (b.ink !== GLS) { b.y0 = snap(Math.min(b.y0, wall - 0.22)); b.y1 = Math.max(b.y0 + 0.2, snap(Math.min(b.y1, wall))); }
      }
      this.bands = this.bands.filter((b) => b.y1 > b.y0 && b.b - b.a > 0.3);
    }
    this.profile();
    const d = this.d, k = this.k, L = this.L, hw = this.hw, prof = this.prof;
    const cuts = uniq([...this.cuts, ...this.bands.flatMap((b) => [b.a, b.b])], 0, L);
    this.cuts = cuts;
    const pick = (z: number, y: number, s: number) => { let i = d.base; for (const b of this.bands) if (z > b.a && z < b.b && y > b.y0 && y < b.y1 && (!b.s || b.s === s)) i = b.ink; return i; };
    const nv = prof.length - 1, nu = cuts.length - 1, route: Ink = [d.roof[0], TINT];
    const midY = (j: number) => (prof[j]![1] + prof[j + 1]![1]) / 2;
    for (const s of [1, -1]) {
      const ink: Ink[] = [], used = new Uint8Array(nu * nv);
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const z = (cuts[i]! + cuts[i + 1]!) / 2, y = midY(j);
        ink.push(y > d.wall ? (d.tint !== false && j >= nv - 1 && z > 1.2 && z < L - 0.8 ? route : (d.cap && y < d.wall + d.hr * 0.5 ? d.cap : d.roof)) : pick(z, y, s));
      }
      const straight = (i: number, n: number) => cuts[i]! >= this.lo - 1e-3 && cuts[n]! <= this.hi + 1e-3;
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        if (used[j * nu + i]) continue;
        const c = ink[j * nu + i]!;
        let n = i + 1, m = j + 1;
        while (n < nu && straight(i, n + 1) && !used[j * nu + n] && ink[j * nu + n] === c) n++;
        grow: while (m < nv && straight(i, n) && prof[j]![0] === hw && prof[m + 1]![0] === hw) { for (let q = i; q < n; q++) if (used[m * nu + q] || ink[m * nu + q] !== c) break grow; m++; }
        for (let v = j; v < m; v++) used.fill(1, v * nu + i, v * nu + n);
        const pt = (z: number, q: number) => this.side(cuts[z]!, prof[q]![1], s);
        k.facing([pt(i, j), pt(n, j), pt(n, m), pt(i, m)], [s, prof[m]![0] === hw ? 0 : 0.6, 0], c);
      }
    }
    for (const front of [true, false]) {
      const half = hw - this.inset(front ? 0 : L);
      for (let j = 0; j < nv; j++) {
        const y0 = prof[j]![1], y = midY(j), c = y > d.wall ? (d.cap && y < d.wall + d.hr * 0.5 ? d.cap : d.roof) : pick(front ? 0.01 : L - 0.01, y, 1);
        const xs = this.xs.map((t) => t * half), e = front ? d.front : d.rear, flat = (a: number) => this.lod && a + 2 < prof.length && prof[a + 1]![1] <= d.wall && (e.rake?.(prof[a + 1]![1]) ?? 0) === (e.rake?.(y0) ?? 0) && pick(front ? 0.01 : L - 0.01, midY(a), 1) === c;
        let m = j;
        while (y <= d.wall && flat(m) && midY(m + 1) <= d.wall && pick(front ? 0.01 : L - 0.01, midY(m + 1), 1) === c) m++;
        const y2 = prof[m + 1]![1];
        j = m;
        for (let i = 0; i + 1 < xs.length; i++) {
          const at = (x: number, yy: number) => this.end(front, (x / half) * this.half(yy) * (half / hw), yy);
          k.facing([at(xs[i]!, y0), at(xs[i + 1]!, y0), at(xs[i + 1]!, y2), at(xs[i]!, y2)], [0, y > d.wall ? 0.5 : 0, front ? -1 : 1], c);
        }
      }
    }
    for (const f of this.later) f();
    const y = d.y0 + (d.under ?? 0.005);
    k.facing([[-hw * 0.93, y, -L / 2 + 0.25], [hw * 0.93, y, -L / 2 + 0.25], [hw * 0.93, y, L / 2 - 0.25], [-hw * 0.93, y, L / 2 - 0.25]], [0, -1, 0], BLACK);
    return k.geometry();
  }
}

const build = (spec: Spec, bogie: number, gap: number, draw: (s: Shell) => void): Model => {
  const make = (lod: boolean) => { const s = new Shell(spec, lod); draw(s); return s.finish(); };
  return { len: spec.len, bogie, gap, near: make(false), far: make(true) };
};

const zz = (s: Shell, z: number) => z - s.L / 2;
function arch(s: Shell, z: number, r: number) {
  const hw = s.hw, pts: Poly = Array.from({ length: 9 }, (_, i): [number, number] => { const a = (i / 8) * Math.PI; return [z - Math.cos(a) * (r + 0.13), Math.max(s.d.y0 + 0.01, r + Math.sin(a) * (r + 0.13))]; });
  for (const face of ["R", "L"] as const) s.on(face, pts, RUB, 6);
  for (const side of [-1, 1]) if (s.lod) disc(s.k, side * (hw + 0.04), r, zz(s, z), r, side, RUB); else s.k.wheel(side * (hw - 0.09), r, zz(s, z), r, 0.3, side, SILVER_HUB, 16);
}
const SILVER_HUB: Ink = ["#8f969b", STEEL];
function disc(k: Kit, x: number, y: number, z: number, r: number, side: number, ink: Ink) {
  const at = (i: number): V3 => [x, y + Math.sin((i * Math.PI) / 3) * r, z + Math.cos((i * Math.PI) / 3) * r];
  for (let i = 1; i < 5; i++) { if (side > 0) k.tri(at(0), at(i + 1), at(i), ink); else k.tri(at(0), at(i), at(i + 1), ink); }
}
function truck(s: Shell, z: number, r: number, wb: number) {
  const k = s.k, c = zz(s, z);
  if (s.lod) { k.box(-1.0, 1.0, 0.1, r * 1.6, c - wb / 2 - r, c + wb / 2 + r, TRIM); return; }
  for (const side of [-1, 1]) {
    const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, ink: Ink) => k.box(Math.min(side * x0, side * x1), Math.max(side * x0, side * x1), y0, y1, z0, z1, ink);
    box(0.86, 1.02, r * 0.85, r * 1.5, c - wb / 2 - r * 0.55, c + wb / 2 + r * 0.55, TRIM);
    {
      box(0.98, 1.1, r * 1.3, r * 1.95, c - 0.28, c + 0.28, GREY);
      for (const o of [-wb / 2, wb / 2]) { box(1.0, 1.1, r * 0.75, r * 1.35, c + o - 0.14, c + o + 0.14, GREY); k.wheel(side * 0.76, r, c + o, r, 0.14, side, STEELD, 10, TRIM); }
    }
  }
  k.box(-0.8, 0.8, r * 0.9, r * 1.4, c - 0.3, c + 0.3, TRIM);
}
function under(s: Shell, z0: number, z1: number, y0: number, ink: Ink = TRIM, w = s.d.w * 0.82) {
  if (s.lod) return;
  const h = s.d.y0 + 0.02, parts = s.lod ? [[0, 1]] : [[0, 0.24], [0.28, 0.55], [0.6, 0.72], [0.76, 1]];
  for (const [a, b] of parts) s.k.box(-w / 2, w / 2, y0, h, zz(s, z0 + (z1 - z0) * a!), zz(s, z0 + (z1 - z0) * b!), ink, 0.04, 0.02);
}
function pod(s: Shell, z0: number, z1: number, w: number, y0: number, h: number, ink: Ink, chamfer = 0.22, nose = 0.5) {
  const k = s.k, a = zz(s, z0), b = zz(s, z1), mid = y0 + h * 0.55;
  if (s.lod) { if (w > 1.5 && z1 - z0 > 2.5) k.box(-w / 2, w / 2, y0, y0 + h, a, b, ink, chamfer, nose); return; }
  k.box(-w / 2, w / 2, y0, mid, a, b, ink, chamfer * 0.15, nose * 0.2);
  k.box(-w / 2 + chamfer * 0.15, w / 2 - chamfer * 0.15, mid, y0 + h, a + nose * 0.2, b - nose * 0.2, ink, chamfer, nose);
}
function grilles(s: Shell, z0: number, z1: number, y: number, n: number, w: number, ink: Ink = GREY) {
  if (s.lod) return;
  for (let i = 0; i < n; i++) { const z = z0 + ((z1 - z0) * (i + 0.5)) / n; s.k.box(-w / 2, w / 2, y - 0.02, y + 0.012, zz(s, z) - (z1 - z0) / n / 4, zz(s, z) + (z1 - z0) / n / 4, ink); }
}
function pantograph(s: Shell, z: number, y: number, top: number) {
  const k = s.k, c = zz(s, z), ink = p("#6d3128");
  if (s.lod) { k.beam([0, y, c + 0.8], [0, top, c], 0.05, ink); return; }
  for (const x of [-0.4, 0.4]) { k.beam([x, y + 0.1, c + 0.8], [x * 0.5, (y + top) / 2, c - 0.6], 0.035, ink); k.beam([x * 0.5, (y + top) / 2, c - 0.6], [x * 1.1, top - 0.06, c + 0.2], 0.028, ink); if (!s.lod) k.box(x - 0.07, x + 0.07, y - 0.05, y + 0.14, c + 0.7, c + 0.95, p("#d9cdbb")); }
  for (const d of [0.02, 0.38]) k.beam([-0.95, top, c + d], [0.95, top, c + d], 0.028, GREY);
  if (!s.lod) { k.beam([-0.55, y + 0.05, c + 0.8], [0.55, y + 0.05, c + 0.8], 0.06, GREY); k.beam([-0.6, y + 0.05, c - 0.3], [0.6, y + 0.05, c - 0.3], 0.04, GREY); }
}
function pole(s: Shell, z: number, y: number, zt: number, yt: number) {
  const k = s.k;
  if (s.lod) { k.beam([0, y, zz(s, z)], [0, yt, zz(s, zt)], 0.04, BLACK); return; }
  k.box(-0.32, 0.32, y - 0.06, y + 0.16, zz(s, z) - 0.35, zz(s, z) + 0.35, GREY, 0.08, 0.08);
  k.beam([0, y + 0.18, zz(s, z)], [0, yt, zz(s, zt)], 0.035, BLACK); k.beam([0, yt, zz(s, zt)], [0, yt + 0.1, zz(s, zt) + 0.16], 0.06, GREY);
}
function coupler(s: Shell, y: number, ends: ("F" | "B")[] = ["F", "B"]) {
  if (s.lod) return;
  for (const e of ends) {
    const m = e === "F" ? -1 : 1, z = (m * s.L) / 2;
    s.k.box(-0.13, 0.13, y - 0.14, y + 0.06, z - (m < 0 ? 0.3 : 0.3), z + 0.3, TRIM);
    if (!s.lod) { s.k.box(-0.24, 0.24, y - 0.18, y + 0.1, z + m * 0.22 - 0.09, z + m * 0.22 + 0.09, GREY); for (const x of [-1, 1]) s.k.beam([x * 0.55, y - 0.3, z - m * 0.1], [x * 0.55, y + 0.2, z - m * 0.1], 0.045, TRIM); }
  }
}
function diaphragm(s: Shell, y0: number, y1: number, ends: (1 | -1)[] = [-1, 1], half = 0.6, deep = 0.14) {
  for (const m of s.lod ? [] : ends) {
    const z = (m * s.L) / 2, z0 = Math.min(z, z + m * deep), z1 = Math.max(z, z + m * deep);
    for (const x of [-half, half - 0.12]) s.k.box(x, x + 0.12, y0, y1, z0, z1, RUB);
    s.k.box(-half, half, y1 - 0.14, y1, z0, z1, RUB);
  }
}

type BusFace = "xd" | "nova" | "none";
function busSpec(len: number, front: BusFace, rear: boolean): Spec {
  const f: End = front === "xd" ? { r: 0.34, rz: 0.55, bulge: 0.17, zr: 1.2, rake: (y) => (y < 1.3 ? 0 : (y - 1.3) * 0.14), kinks: [1.3] } : front === "nova" ? { r: 0.24, rz: 0.36, bulge: 0.1, zr: 1.2, rake: (y) => (y < 1.3 ? 0 : (y - 1.3) * 0.09), kinks: [1.3] } : { r: 0.02, rz: 0.02, zr: 0.1 };
  return { len, w: 2.59, y0: 0.36, wall: 2.84, top: 3.08, rr: 0.22, hr: 0.19, base: WHITE, roof: WHITE, front: f, rear: rear ? { r: 0.24, rz: 0.26, zr: 0.8 } : { r: 0.02, rz: 0.02, zr: 0.1 } };
}
function busFace(s: Shell, kind: "xd" | "nova", num: string) {
  const xd = kind === "xd";
  s.on("F", rr(-1.22, 1.22, 1.32, 2.99, xd ? 0.2 : 0.1), RUB, 1);
  s.win("F", -1.15, 1.15, 1.4, 2.46, xd ? 0.14 : 0.08, RUB, SCR, 0.02, 2);
  if (!xd) s.on("F", rr(-0.014, 0.014, 1.4, 2.46, 0), RUB, 4);
  s.route("F", 0, 2.73, 2.02, 0.36, 3);
  if (xd) {
    s.on("F", [[-1.27, 0.84], [1.27, 0.84], [1.27, 1.13], [-1.27, 1.13]], BLUE, 1);
    s.on("F", [[-0.8, 0.68], [0.68, 0.68], [0.86, 1.13], [-0.68, 1.13]], RED, 2);
    for (const m of [-1, 1]) {
      s.on("F", [[m * 0.76, 0.76], [m * 1.22, 0.86], [m * 1.24, 1.03], [m * 0.84, 0.93]], RUB, 4);
      s.on("F", [[m * 0.86, 0.82], [m * 1.18, 0.89], [m * 1.2, 0.97], [m * 0.9, 0.9]], HEADL, 5);
    }
    s.art("F", "septaWhite", -0.02, 0.91, 0.26);
  } else {
    s.on("F", rr(-1.29, 1.29, 0.74, 1.14, 0.02), BLUE, 1);
    s.on("F", [[-0.7, 0.74], [0.6, 0.74], [0.72, 1.14], [-0.58, 1.14]], RED, 2);
    for (const m of [-1, 1]) { s.lamp("F", m * 0.88, 0.86, 0.095, HEADL); s.lamp("F", m * 1.12, 0.86, 0.075, AMBER); }
    s.art("F", "septaWhite", 0, 0.94, 0.26);
  }
  s.art("F", `n${num}`, 0.8, 1.23, 0.16);
  s.art("F", `led${num}`, 0.66, 1.53, 0.14);
  s.on("F", rr(-1.29, 1.29, 0.37, 0.64, 0.08), TRIM, 2);
  if (!s.lod) {
    for (const x of [-0.7, -0.25, 0.25]) s.on("F", [[x, 1.45], [x + 0.03, 1.45], [x + 0.4, 1.86], [x + 0.37, 1.86]], RUB, 5);
    const k = s.k, f = -s.L / 2;
    for (const side of [-1, 1]) { k.beam([side * 1.15, 2.66, f + 0.3], [side * 1.5, 2.52, f - 0.24], 0.028, TRIM); k.beam([side * 1.5, 2.52, f - 0.24], [side * 1.52, 2.3, f - 0.26], 0.028, TRIM); k.box(side * 1.52 - 0.11, side * 1.52 + 0.11, 1.86, 2.34, f - 0.34, f - 0.18, TRIM, 0.02, 0.02); }
    for (const x of [-0.55, -0.28, 0, 0.28, 0.55]) k.box(x - 0.05, x + 0.05, 3.0, 3.07, f + 0.4, f + 0.5, AMBER);
    for (const x of [-0.5, 0.5]) { k.beam([x, 0.56, f - 0.1], [x, 0.6, f - 0.44], 0.026, STEELD); k.beam([x, 0.6, f - 0.44], [x, 1.2, f - 0.33], 0.022, STEELD); }
    for (const [y, z] of [[0.6, 0.46], [0.6, 0.24], [1.2, 0.33]] as const) k.beam([-0.7, y, f - z], [0.7, y, f - z], 0.022, STEELD);
    for (const x of [-0.7, 0, 0.7]) k.beam([x, 0.6, f - 0.46], [x, 0.6, f - 0.24], 0.018, STEELD);
    s.k.box(-1.2, 1.2, 0.34, 0.6, f - 0.1, f + 0.16, TRIM, 0.08, 0.05);
  }
}
function busTail(s: Shell, num: string) {
  s.on("B", rr(-1.29, 1.29, 1.22, 1.44, 0), BLUE, 1); s.on("B", rr(-1.29, 1.29, 1.44, 1.62, 0), RED, 1);
  s.art("B", "septaWhite", -0.12, 1.43, 0.3);
  s.art("B", `n${num}`, 0.62, 1.08, 0.17);
  s.route("B", 0.55, 2.66, 0.85, 0.24);
  s.on("B", rr(-1.0, 1.0, 1.72, 2.4, 0.06), ["#b9bcbc", PAINT], 1);
  for (let i = 0; i < 5; i++) s.on("B", rr(-1.0, -0.2, 2.5 + i * 0.065, 2.53 + i * 0.065, 0), TRIM, 2);
  for (const m of [-1, 1]) { for (const [y, ink] of [[0.86, TAILL], [1.1, AMBER], [1.86, TAILL]] as const) s.lamp("B", m * 1.08, y, 0.08, ink); s.lamp("B", m * 0.95, 2.86, 0.045, TAILL); }
  s.lamp("B", 0, 2.88, 0.05, TAILL);
  s.on("B", rr(-1.29, 1.29, 0.37, 0.62, 0.06), TRIM, 2);
  s.on("B", rr(-0.2, 0.2, 0.72, 0.92, 0.02), p("#d8d9d5"), 3);
}
const busBlack = (s: Shell, face: "R" | "L", z0: number, z1: number, v0 = 1.38, v1 = 2.47) => s.on(face, rr(z0, z1, v0, v1, 0.12), RUB, 1);
const pane = (s: Shell, face: "R" | "L", z0: number, z1: number, n: number, v0 = 1.45, v1 = 2.4) => s.row(face, z0, z1, n, 0.11, v0, v1, 0.07);
function busStripe(s: Shell, redTo: number) {
  s.band(0, redTo, 2.56, 2.9, RED); s.band(redTo, s.L, 2.56, 2.9, BLUE); s.band(0, s.L, 0.36, 0.47, TRIM);
}
function bus40(nova: boolean) {
  const L = 12.5;
  return build(busSpec(L, nova ? "nova" : "xd", true), 3.6, 0, (s) => {
    busStripe(s, 3.3);
    busFace(s, nova ? "nova" : "xd", "3344"); busTail(s, "3344");
    for (const f of ["R", "L"] as const) { s.art(f, "septaWhite", 1.9, 2.73, 0.27); if (!nova) s.on(f, [[0, 0.84], [0.5, 0.84], [1.0, 1.13], [0, 1.13]], BLUE, 1); }
    s.door("R", 0.55, 1.72, 0.4, 2.45, WHITE, 0.55); s.door("R", 6.55, 7.85, 0.4, 2.45, WHITE, 0.55);
    busBlack(s, "R", 1.9, 6.4); busBlack(s, "R", 8.0, 11.75, 1.5);
    pane(s, "R", 1.96, 3.15, 1); pane(s, "R", 3.27, 6.34, 2); pane(s, "R", 8.06, 11.68, 3, 1.58);
    s.win("R", 4.0, 5.3, 2.02, 2.32, 0.02, RUB, ["#0b0c0d", PAINT], 0.02, 4); if (!s.lod) s.route("R", 4.65, 2.17, 1.15, 0.24, 5);
    busBlack(s, "L", 0.5, 11.75); pane(s, "L", 0.56, 1.4, 1, 1.42); pane(s, "L", 1.51, 8.6, 5); pane(s, "L", 8.71, 11.68, 2, 1.58);
    s.on("L", rr(11.0, 12.1, 0.62, 1.35, 0.05), ["#c2c5c4", PAINT], 1); s.on("R", rr(11.0, 12.1, 0.62, 1.4, 0.05), ["#c2c5c4", PAINT], 1);
    arch(s, 2.62, 0.5); arch(s, 9.75, 0.5);
    if (nova) { pod(s, 1.4, 6.2, 2.2, 3.03, 0.26, WHITE, 0.3, 0.6); pod(s, 7.2, 11.9, 2.2, 3.03, 0.28, WHITE, 0.3, 0.4); }
    else { pod(s, 1.15, 9.0, 2.36, 3.0, 0.38, WHITE, 0.34, 1.0); pod(s, 9.0, 12.2, 2.2, 3.02, 0.24, p("#d3d5d3"), 0.22, 0.25); }
    grilles(s, 9.3, 11.9, 3.27, 6, 1.5);
  });
}
function articFront() {
  const L = 10.6;
  return build(busSpec(L, "nova", false), 2.9, 0.6, (s) => {
    busStripe(s, 3.3); busFace(s, "nova", "7415");
    for (const f of ["R", "L"] as const) s.art(f, "septaWhite", 1.9, 2.73, 0.27);
    s.door("R", 0.55, 1.72, 0.4, 2.45, WHITE, 0.55); s.door("R", 5.55, 6.85, 0.4, 2.45, WHITE, 0.55);
    busBlack(s, "R", 1.9, 5.4); busBlack(s, "R", 7.0, 10.45, 1.5);
    pane(s, "R", 1.96, 3.15, 1); pane(s, "R", 3.27, 5.34, 2); pane(s, "R", 7.06, 10.39, 2, 1.55);
    busBlack(s, "L", 0.5, 10.45); pane(s, "L", 0.56, 1.4, 1, 1.42); pane(s, "L", 1.51, 10.39, 7);
    arch(s, 2.62, 0.5); arch(s, 8.45, 0.5);
    pod(s, 1.4, 6.6, 2.2, 3.03, 0.27, WHITE, 0.3, 0.6);
    const folds = s.lod ? 1 : 7;
    for (let i = 0; i < folds; i++) { const d = 0.6 / folds, w = 1.26 - (i % 2) * 0.09; s.k.box(-w, w, 0.5 + (i % 2) * 0.06, 2.98 - (i % 2) * 0.08, L / 2 + i * d, L / 2 + (i + 1) * d, i % 2 ? RUB : p("#43474c"), 0.1, 0); }
  });
}
function articRear() {
  const L = 7.8;
  return build(busSpec(L, "none", true), 1.9, 0, (s) => {
    busStripe(s, 1.2); busTail(s, "7415");
    s.door("R", 0.9, 2.2, 0.4, 2.45, WHITE, 0.55);
    busBlack(s, "R", 2.35, 7.1, 1.5); pane(s, "R", 2.41, 7.04, 3, 1.55);
    busBlack(s, "L", 0.15, 7.1); pane(s, "L", 0.21, 7.04, 5);
    arch(s, 3.9, 0.5);
    pod(s, 1.6, 7.3, 2.2, 3.03, 0.28, WHITE, 0.3, 0.4); grilles(s, 4.8, 7.0, 3.32, 5, 1.4);
  });
}

function kcar(double: boolean) {
  const L = double ? 16.15 : 15.24, w = double ? 2.69 : 2.59, mid = L / 2;
  const face: End = { r: 0.3, rz: 0.36, bulge: 0.07, zr: 0.9, rake: (y) => (y < 1.5 ? 0 : (y - 1.5) * 0.09), kinks: [1.5] };
  return build({ len: L, w, y0: 0.5, wall: 3.0, top: 3.34, rr: 0.26, hr: 0.24, base: WHITE, roof: p("#d9dbd8"), front: face, rear: face, tint: false }, L * 0.26, 0.6, (s) => {
    const split = double ? L / 2 : L * 0.68;
    s.band(0, split, 2.68, 2.93, RED); s.band(split, L, 2.68, 2.93, BLUE);
    const end = (f: "F" | "B", lead: boolean) => {
      const m = f === "F" ? 1 : -1, h = w / 2;
      if (lead) { s.on(f, rr(-1.03, 1.03, 1.52, 2.9, 0.12), RUB, 1); s.win(f, -0.96, 0.96, 1.6, 2.83, 0.09, RUB, SCR, 0.015, 2); s.route(f, 0, 2.66, 1.55, 0.27, 4); }
      else s.win(f, -0.86, 0.86, 1.72, 2.72, 0.14, RUB, GLS, 0.07);
      s.art(f, "n9040", m * 0.72, 3.07, 0.2); s.art(f, "flag", -m * 0.82, 3.07, 0.17);
      s.lamp(f, 0, 3.07, 0.085, lead ? HEADL : TAILL);
      for (const side of [-1, 1]) {
        const x = side * (h - 0.36);
        s.on(f, rr(x - 0.2, x + 0.2, 0.93, 1.56, 0.08), ["#8b9196", STEEL], 2);
        s.lamp(f, x, 1.4, 0.095, lead ? AMBER : TAILL); s.lamp(f, x, 1.13, 0.11, lead ? HEADL : TAILL);
      }
      s.art(f, "logo", 0, 1.18, 0.5);
      s.on(f, rr(-h + 0.06, h - 0.06, 0.58, 0.8, 0.05), ["#c3c7c8", STEEL], 2);
      if (!s.lod && lead) { for (const x of [-0.45, 0.35]) s.on(f, [[x, 1.66], [x + 0.03, 1.66], [x + 0.35, 2.06], [x + 0.32, 2.06]], RUB, 5); for (const side of [-1, 1]) { s.k.beam([side * 1.22, 2.25, -m * (L / 2 - 0.25)], [side * 1.45, 2.2, -m * (L / 2 + 0.05)], 0.022, TRIM); s.k.box(side * 1.45 - 0.07, side * 1.45 + 0.07, 1.86, 2.22, -m * (L / 2 + 0.08) - 0.05, -m * (L / 2 + 0.08) + 0.05, TRIM); } }
    };
    end("F", true); end("B", double);
    const doors: ["R" | "L", number, number][] = double ? [["R", 0.75, 1.95], ["R", mid - 0.75, mid + 0.75], ["L", L - 1.95, L - 0.75], ["L", mid - 0.75, mid + 0.75]] : [["R", 0.62, 1.8], ["R", mid - 0.75, mid + 0.75]];
    for (const [f, a, b] of doors) s.door(f, a, b, 0.55, 2.62, WHITE, 0.85, RUB, 0.2);
    const big = (f: "R" | "L", a: number, b: number, n: number) => s.row(f, a, b, n, 0.2, 1.52, 2.55, 0.14);
    big("R", 2.15, mid - 0.95, 4); big("R", mid + 0.95, double ? L - 0.8 : L - 0.6, 4);
    if (double) { big("L", 0.8, mid - 0.95, 4); big("L", mid + 0.95, L - 2.15, 4); } else big("L", 0.9, L - 0.7, 9);
    for (const f of ["R", "L"] as const) {
      s.art(f, "septaWhite", f === "R" ? 3.0 : L * 0.2, 2.805, 0.2);
      if (!s.lod) for (const z of [mid - 2.1, mid + 1.9]) for (let i = 0; i < 4; i++) s.on(f, rr(z, z + 0.8, 0.95 + i * 0.09, 0.99 + i * 0.09, 0), GREY, 1);
    }
    truck(s, L * 0.24, 0.33, 1.9); truck(s, L * 0.76, 0.33, 1.9);
    under(s, L * 0.36, L * 0.64, 0.24);
    pod(s, 2.4, 5.6, 1.7, 3.3, 0.3, p("#c9ccca")); pod(s, 6.2, 8.0, 1.4, 3.3, 0.18, p("#b4b8b8")); pod(s, 9.2, 12.4, 1.7, 3.3, 0.32, p("#c9ccca"));
    grilles(s, 2.7, 5.3, 3.6, 7, 1.0); grilles(s, 9.5, 12.1, 3.62, 7, 1.0);
    if (double) pantograph(s, L / 2, 3.34, 5.1); else pole(s, 8.6, 3.4, 15.0, 5.4);
    coupler(s, 0.62, double ? ["F", "B"] : ["B"]);
    s.k.box(-0.95, 0.95, 0.42, 0.58, -L / 2 - 0.12, -L / 2 + 0.2, TRIM);
  });
}
function pcc() {
  const G = p("#17603f"), C = p("#e6d9ae"), M = p("#8e1f2d"), R = p("#c4c7c8"), L = 14.2;
  const face: End = { r: 0.62, rz: 1.15, bulge: 0.34, zr: 2.3, rake: (y) => (y < 1.45 ? 0 : (y - 1.45) * 0.3), kinks: [1.45, 2.0] };
  return build({ len: L, w: 2.54, y0: 0.42, wall: 2.56, top: 3.08, rr: 0.5, hr: 0.4, base: G, roof: R, cap: C, front: face, rear: face, tint: false }, 3.5, 0.5, (s) => {
    s.band(0, L, 1.34, 1.45, M); s.band(0, L, 1.45, 2.56, C); s.band(0, L, 0.72, 0.77, C); s.band(0, L, 0.42, 0.52, TRIM);
    s.win("F", -0.83, -0.06, 1.68, 2.34, 0.12, C, SCR, 0.06); s.win("F", 0.06, 0.83, 1.68, 2.34, 0.12, C, SCR, 0.06);
    s.on("F", rr(-0.72, 0.72, 2.52, 2.86, 0.08), RUB, 3); s.route("F", 0, 2.69, 1.34, 0.27, 4);
    s.on("F", [[-0.62, 1.2], [-0.12, 0.94], [-0.12, 1.1]], C, 3); s.on("F", [[0.62, 1.2], [0.12, 1.1], [0.12, 0.94]], C, 3);
    s.lamp("F", 0, 1.03, 0.11, HEADL, ["#d5d8da", STEEL]);
    s.art("F", "gold2328", 0, 1.26, 0.17);
    for (const m of [-1, 1]) { s.lamp("F", m * 0.86, 1.16, 0.06, AMBER); s.lamp("B", m * 0.6, 1.1, 0.075, TAILL); }
    for (const y of [0.6, 0.73]) { s.on("F", rr(-1.05, 1.05, y, y + 0.07, 0.02), ["#d2d5d6", STEEL], 3); s.on("B", rr(-1.05, 1.05, y, y + 0.07, 0.02), ["#d2d5d6", STEEL], 3); }
    for (const x of [-0.72, -0.24, 0.24]) s.win("B", x, x + 0.42, 1.68, 2.28, 0.1, C);
    s.door("R", 1.75, 2.95, 0.5, 2.38, G, 1.3, C); s.door("R", 6.85, 8.15, 0.5, 2.38, G, 1.3, C);
    const win = (f: "R" | "L", a: number, b: number, n: number) => { s.row(f, a, b, n, 0.13, 1.58, 2.16, 0.07, C); };
    const clere = (f: "R" | "L", a: number, b: number, n: number) => s.row(f, a, b, n, 0.16, 2.3, 2.47, 0.06, C);
    win("R", 3.15, 6.65, 4); win("R", 8.35, 12.45, 5); clere("R", 3.15, 6.65, 6); clere("R", 8.35, 12.45, 7);
    win("L", 1.6, 12.45, 12); clere("L", 2.0, 12.2, 17);
    truck(s, 3.7, 0.33, 1.8); truck(s, 10.5, 0.33, 1.8);
    for (const [a, b] of [[1.5, 5.4], [8.8, 12.7]] as const) for (const side of [-1, 1]) s.k.box(side * 1.2 - 0.04, side * 1.2 + 0.04, 0.3, 0.46, zz(s, a), zz(s, b), G);
    under(s, 5.3, 8.9, 0.25);
    pod(s, 3.0, 11.6, 1.62, 2.99, 0.36, R, 0.34, 1.1); pod(s, 4.2, 6.0, 1.0, 3.3, 0.14, R, 0.2, 0.4);
    grilles(s, 6.6, 10.6, 3.34, 10, 1.0);
    s.k.box(-0.09, 0.09, 2.98, 3.14, zz(s, 0.85), zz(s, 1.03), AMBER);
    pole(s, 8.8, 3.3, 13.6, 5.3);
    if (!s.lod) for (const side of [-1, 1]) { s.k.beam([side * 1.12, 2.15, zz(s, 0.75)], [side * 1.45, 2.25, zz(s, 0.55)], 0.02, ["#d2d5d6", STEEL]); s.k.box(side * 1.45 - 0.08, side * 1.45 + 0.08, 2.16, 2.36, zz(s, 0.5), zz(s, 0.58), ["#d2d5d6", STEEL], 0.03, 0); }
  });
}

function flatEnd(r: number): End { return { r, rz: r, zr: 0.7 }; }
function m4() {
  const L = 16.8, face = flatEnd(0.26), B = p("#1d4fa8");
  return build({ len: L, w: 2.78, y0: 0.95, wall: 3.14, top: 3.62, rr: 0.42, hr: 0.34, base: STEELS, roof: ["#9aa0a4", STEEL], front: face, rear: face, under: 0.01 }, 5.4, 0.5, (s) => {
    s.band(0, L, 1.04, 1.72, RIB); s.band(0, L, 2.9, 3.08, B);
    for (const f of ["F", "B"] as const) {
      s.on(f, rr(-1.3, 1.3, 2.93, 3.12, 0.03), B, 1);
      for (const m of [-1, 1]) { s.win(f, m > 0 ? 0.62 : -1.14, m > 0 ? 1.14 : -0.62, 1.9, 2.82, 0.13, RUB, SCR, 0.06); s.lamp(f, m * 0.86, 1.46, 0.1, f === "F" ? HEADL : TAILL); s.lamp(f, m * 1.14, 1.46, 0.065, f === "F" ? AMBER : TAILL); s.lamp(f, m * 1.0, 3.27, 0.05, f === "F" ? AMBER : TAILL); }
      s.on(f, rr(-0.46, 0.46, 1.05, 3.08, 0.08), ["#596066", STEEL], 2); s.on(f, rr(-0.4, 0.4, 1.09, 3.02, 0.06), STEELS, 3);
      s.win(f, -0.24, 0.24, 1.98, 2.82, 0.13, RUB, SCR, 0.05, 4);
      if (!s.lod) for (let i = 0; i < 5; i++) for (const m of [-1, 1]) s.on(f, [[0, 1.16 + i * 0.12], [m * 0.36, 1.32 + i * 0.12], [m * 0.36, 1.36 + i * 0.12], [0, 1.2 + i * 0.12]], ["#646b71", STEEL], 4);
      s.on(f, rr(-0.42, 0.42, 3.2, 3.42, 0.04), RUB, 2); s.route(f, 0, 3.31, 0.76, 0.18, 3);
      s.art(f, "n1165", f === "F" ? 0.88 : -0.88, 1.68, 0.14);
      s.on(f, rr(-1.36, 1.36, 0.96, 1.1, 0.02), TRIM, 3);
    }
    for (const f of ["R", "L"] as const) {
      for (const z of [2.2, 7.75, 13.3]) s.door(f, z, z + 1.3, 1.02, 2.9, STEELS, 1.78, ["#596066", STEEL], 0.1);
      s.win(f, 0.45, 1.6, 1.88, 2.74, 0.14, RUB, GLS, 0.05);
      s.row(f, 3.75, 7.5, 3, 0.2, 1.88, 2.74, 0.14); s.row(f, 9.3, 13.05, 3, 0.2, 1.88, 2.74, 0.14);
      s.win(f, 14.9, 16.3, 1.88, 2.74, 0.14, RUB, GLS, 0.05);
      s.art(f, "logo", 1.92, 1.56, 0.26); s.art(f, "logo", 14.75, 1.56, 0.26);
    }
    truck(s, 2.9, 0.37, 2.0); truck(s, 13.9, 0.37, 2.0); under(s, 4.6, 12.2, 0.42);
    pod(s, 2.6, 6.8, 1.85, 3.52, 0.24, ["#8c9296", STEEL]); pod(s, 10.0, 14.2, 1.85, 3.52, 0.24, ["#8c9296", STEEL]); grilles(s, 3.0, 6.4, 3.77, 9, 1.3); grilles(s, 10.4, 13.8, 3.77, 9, 1.3);
    coupler(s, 0.82);
  });
}
function b4() {
  const O = p("#e8641a"), L = 20.6, face = flatEnd(0.2);
  return build({ len: L, w: 3.05, y0: 0.95, wall: 3.3, top: 3.76, rr: 0.4, hr: 0.34, base: STEELS, roof: ["#9aa0a4", STEEL], front: face, rear: face }, 6.9, 0.5, (s) => {
    s.band(0, L, 1.02, 1.75, RIB); s.band(0, L, 1.8, 3.1, O);
    for (const f of ["F", "B"] as const) {
      const lead = f === "F";
      s.on(f, rr(-1.49, 1.49, 1.8, 3.14, 0.02), O, 1);
      s.on(f, rr(-1.34, 1.34, 1.72, 3.02, 0.03), STEELS, 2);
      for (const m of [-1, 1]) {
        s.win(f, m > 0 ? 0.6 : -1.28, m > 0 ? 1.28 : -0.6, 1.9, 2.92, 0.1, RUB, SCR, 0.05, 3);
        for (const [i, x] of [0.68, 0.92, 1.16].entries()) s.lamp(f, m * x, 3.38, 0.07, i === 1 ? (lead ? HEADL : TAILL) : AMBER);
        s.lamp(f, m * 1.02, 1.18, 0.11, lead ? HEADL : TAILL); s.lamp(f, m * 1.3, 1.18, 0.07, TAILL);
      }
      s.on(f, rr(-0.47, 0.47, 1.0, 3.14, 0.05), ["#596066", STEEL], 3); s.on(f, rr(-0.42, 0.42, 1.04, 3.09, 0.04), ["#959da2", STEEL], 4);
      s.win(f, -0.27, 0.27, 2.3, 2.94, 0.1, RUB, SCR, 0.04, 5); s.win(f, -0.27, 0.27, 1.55, 2.08, 0.1, RUB, SCR, 0.04, 5);
      s.on(f, rr(-0.46, 0.46, 3.23, 3.54, 0.05), RUB, 4); s.route(f, 0, 3.385, 0.84, 0.23, 5);
      s.art(f, "n570", lead ? -0.94 : 0.94, 1.55, 0.14);
      s.on(f, rr(-1.5, 1.5, 0.96, 1.04, 0), TRIM, 3);
      if (!s.lod) for (const m of [-1, 1]) for (const y of [1.35, 1.62]) s.on(f, rr(m > 0 ? 0.55 : -1.25, m > 0 ? 1.25 : -0.55, y, y + 0.035, 0), GREY, 3);
    }
    for (const f of ["R", "L"] as const) {
      for (const z of [3.2, 9.65, 16.1]) s.door(f, z, z + 1.3, 1.02, 3.02, STEELS, 1.85, ["#596066", STEEL], 0.08);
      s.win(f, 0.55, 1.35, 1.95, 2.88, 0.09); s.win(f, 1.6, 2.8, 1.95, 2.88, 0.09);
      s.row(f, 4.85, 9.3, 3, 0.18, 1.95, 2.88, 0.09); s.row(f, 11.3, 15.75, 3, 0.18, 1.95, 2.88, 0.09);
      s.win(f, 17.75, 18.95, 1.95, 2.88, 0.09); s.win(f, 19.2, 20.05, 1.95, 2.88, 0.09);
      s.art(f, "logo", 2.98, 1.46, 0.34); s.art(f, "logo", 17.6, 1.46, 0.34);
    }
    truck(s, 3.4, 0.43, 2.3); truck(s, 17.2, 0.43, 2.3); under(s, 5.3, 15.3, 0.4);
    for (const z of [5, 12]) { pod(s, z, z + 3.6, 1.8, 3.66, 0.2, ["#8c9296", STEEL]); grilles(s, z + 0.3, z + 3.3, 3.87, 8, 1.2); }
    grilles(s, 0.8, 4.6, 3.75, 10, 0.5); grilles(s, 16, 19.8, 3.75, 10, 0.5);
    coupler(s, 0.8);
  });
}
function n5() {
  const L = 19.8, S: Ink = ["#c9cdd0", STEEL];
  const face: End = { r: 0.4, rz: 0.55, bulge: 0.2, zr: 1.8, rake: (y) => (y < 1.85 ? 0 : (y - 1.85) * 0.32), kinks: [1.85] };
  return build({ len: L, w: 3.0, y0: 0.92, wall: 3.14, top: 3.56, rr: 0.32, hr: 0.3, base: S, roof: ["#b4b9bc", STEEL], front: face, rear: face }, 6.7, 0.5, (s) => {
    s.band(0, L * 0.34, 1.4, 1.72, RED); s.band(L * 0.34, L * 0.72, 1.4, 1.72, BLUE); s.band(L * 0.72, L, 1.4, 1.72, RED); s.band(0, L, 0.92, 1.08, TRIM);
    for (const f of ["F", "B"] as const) {
      const lead = f === "F";
      s.on(f, rr(-1.3, 1.3, 1.9, 3.08, 0.14), p("#e2e4e4"), 1);
      for (const m of [-1, 1]) {
        s.win(f, m > 0 ? 0.08 : -1.18, m > 0 ? 1.18 : -0.08, 1.98, 2.96, 0.12, RUB, SCR, 0.055, 2);
        s.lamp(f, m * 0.72, 1.56, 0.085, lead ? HEADL : TAILL); s.lamp(f, m * 1.08, 1.56, 0.06, lead ? AMBER : TAILL);
        if (!s.lod && lead) s.on(f, [[m * 0.5, 2.04], [m * 0.5 + 0.03, 2.04], [m * 0.5 + 0.3, 2.45], [m * 0.5 + 0.27, 2.45]], RUB, 5);
      }
      s.on(f, rr(-1.42, 1.42, 1.4, 1.72, 0), RED, 1);
      s.art(f, "swooshWhite", 0, 1.56, 0.32);
      s.on(f, rr(-0.56, 0.56, 3.12, 3.43, 0.08), p("#e6e8e8"), 3); s.on(f, rr(-0.48, 0.48, 3.16, 3.39, 0.04), RUB, 4); s.route(f, 0, 3.275, 0.92, 0.21, 5);
      s.art(f, "n144", 1.0, 3.12, 0.13);
      s.on(f, rr(-1.2, 1.2, 1.08, 1.2, 0.02), GREY, 2);
    }
    for (const f of ["R", "L"] as const) {
      s.win(f, 0.75, 1.75, 1.95, 2.86, 0.1);
      s.door(f, 2.05, 3.2, 1.0, 2.95, S, 1.55); s.door(f, 16.6, 17.75, 1.0, 2.95, S, 1.55);
      s.row(f, 3.55, 16.25, 9, 0.24, 1.95, 2.84, 0.09);
      s.win(f, 18.05, 19.05, 1.95, 2.86, 0.1);
      s.art(f, "septaWhite", 4.8, 1.56, 0.26);
    }
    truck(s, 3.3, 0.4, 2.2); truck(s, 16.5, 0.4, 2.2); under(s, 5.2, 14.6, 0.4);
    const W = p("#dfe1e1");
    pod(s, 1.6, 4.4, 1.7, 3.5, 0.42, W, 0.28, 0.5); pod(s, 6.0, 9.4, 2.0, 3.5, 0.3, W); pod(s, 10.4, 14.8, 2.0, 3.5, 0.34, W); grilles(s, 10.8, 14.4, 3.85, 8, 1.3);
    pod(s, 16, 18, 1.2, 3.5, 0.2, p("#9ea3a5"));
    coupler(s, 0.78);
  });
}

function railCar(s: Shell, a: number, b: number, under0 = 0.5) {
  truck(s, a, 0.45, 2.5); truck(s, b, 0.45, 2.5); under(s, a + 2.3, b - 2.3, under0);
}
function silverliner5() {
  const L = 25.9, face = flatEnd(0.2);
  return build({ len: L, w: 3.2, y0: 1.1, wall: 3.64, top: 4.12, rr: 0.48, hr: 0.36, base: STEELS, roof: ["#959ca0", STEEL], front: face, rear: face }, 9.1, 0.7, (s) => {
    s.band(0, L, 1.12, 1.6, RIB); s.band(5.6, L - 5.6, 3.3, 3.4, RED); s.band(5.6, L - 5.6, 3.4, 3.48, BLUE);
    for (const f of ["F", "B"] as const) {
      const lead = f === "F", v = lead ? 1 : -1;
      s.on(f, rr(-1.57, 1.57, 1.45, 1.85, 0), RED, 1); s.on(f, rr(-1.57, 1.57, 1.85, 2.18, 0), BLUE, 1);
      for (const m of [-1, 1]) { s.win(f, m > 0 ? 0.66 : -1.28, m > 0 ? 1.28 : -0.66, 2.4, 3.22, 0.14, RUB, SCR, 0.06); s.lamp(f, m * 1.16, 1.66, 0.1, lead ? HEADL : TAILL); s.lamp(f, m * 1.44, 3.22, 0.065, TAILL); }
      s.on(f, rr(-0.46, 0.46, 1.3, 3.5, 0.06), ["#596066", STEEL], 2); s.on(f, rr(-0.41, 0.41, 1.34, 3.45, 0.04), STEELS, 3);
      s.win(f, -0.27, 0.27, 2.4, 3.2, 0.1, RUB, SCR, 0.05, 4);
      s.on(f, rr(-0.41, 0.41, 1.45, 1.85, 0), RED, 4); s.on(f, rr(-0.41, 0.41, 1.85, 2.18, 0), BLUE, 4); s.art(f, "swooshWhite", 0, 1.82, 0.62, 5);
      s.on(f, rr(-0.34, 0.34, 3.64, 3.94, 0.1), RUB, 3); for (const x of [-0.16, 0.16]) s.lamp(f, x, 3.79, 0.095, lead ? HEADL : TAILL, RUB);
      s.on(f, rr(v * 0.95 - 0.35, v * 0.95 + 0.35, 3.34, 3.58, 0.03), RUB, 3); s.route(f, v * 0.95, 3.46, 0.66, 0.19, 4);
      s.on(f, rr(-v * 0.95 - 0.32, -v * 0.95 + 0.32, 3.34, 3.58, 0.03), RUB, 3); s.art(f, "led872", -v * 0.95, 3.46, 0.19);
    }
    for (const f of ["R", "L"] as const) {
      for (const [z, d] of [[0, 1], [L, -1]] as const) {
        const q = (pts: [number, number][], ink: Ink, layer: number) => s.on(f, pts.map(([a, y]): [number, number] => [z + d * a, y]), ink, layer);
        q([[0.2, 1.45], [3.4, 1.45], [4.1, 1.85], [0.2, 1.85]], RED, 1); q([[0.2, 1.85], [4.1, 1.85], [4.7, 2.18], [0.2, 2.18]], BLUE, 1);
        q([[3.9, 1.95], [4.3, 1.95], [5.0, 3.4], [4.6, 3.4]], BLUE, 2); q([[4.75, 3.3], [5.65, 3.3], [5.65, 3.48], [4.83, 3.48]], BLUE, 2);
        q([[3.3, 1.45], [3.75, 1.45], [4.45, 2.0], [4.1, 2.2]], RED, 3);
      }
      s.win(f, 0.55, 1.15, 2.35, 3.15); s.win(f, 1.5, 2.9, 2.38, 3.1, 0.12); s.win(f, 3.2, 4.25, 2.38, 3.1, 0.12); s.win(f, L - 4.25, L - 3.2, 2.38, 3.1, 0.12); s.win(f, L - 2.9, L - 1.5, 2.38, 3.1, 0.12); s.win(f, L - 1.15, L - 0.55, 2.35, 3.15);
      s.door(f, 6.4, 7.75, 1.18, 3.2, STEELS, 2.1); s.door(f, L - 7.75, L - 6.4, 1.18, 3.2, STEELS, 2.1);
      s.row(f, 8.3, L - 8.3, 7, 0.22, 2.38, 3.1, 0.12);
      s.art(f, "septaBlue", 5.6, 1.78, 0.34);
    }
    railCar(s, 3.8, L - 3.8);
    pod(s, 6.5, 13.6, 2.3, 4.02, 0.4, STEELS, 0.3, 0.6); grilles(s, 7, 13, 4.43, 12, 1.6); pod(s, 15.5, 19.5, 1.7, 4.02, 0.2, ["#8c9296", STEEL]);
    pantograph(s, 4.6, 4.12, 5.8);
    coupler(s, 0.95); diaphragm(s, 1.35, 3.3);
  });
}
function silverliner4() {
  const L = 25.9, face = flatEnd(0.16);
  return build({ len: L, w: 3.15, y0: 1.1, wall: 3.5, top: 4.0, rr: 0.44, hr: 0.38, base: STEELS, roof: ["#8a9195", STEEL], front: face, rear: face }, 9.1, 0.7, (s) => {
    s.band(0, L, 1.12, 2.14, RIB); s.band(0, L, 3.12, 3.42, RIB); s.band(2.3, L - 2.3, 2.2, 2.62, RED); s.band(2.3, L - 2.3, 2.62, 3.08, BLUE);
    for (const f of ["F", "B"] as const) {
      const lead = f === "F", v = lead ? 1 : -1;
      s.on(f, rr(-1.55, 1.55, 1.72, 2.0, 0), RED, 1); s.on(f, rr(-1.55, 1.55, 2.0, 2.3, 0), BLUE, 1);
      for (const m of [-1, 1]) { s.win(f, m > 0 ? 0.72 : -1.25, m > 0 ? 1.25 : -0.72, 2.46, 3.14, 0.09, ["#c6cbce", STEEL], SCR, 0.08); s.lamp(f, m * 1.0, 1.48, 0.105, lead ? HEADL : TAILL, ["#d0d3d5", STEEL]); s.lamp(f, m * 1.34, 3.3, 0.075, TAILL); }
      s.on(f, rr(-0.47, 0.47, 1.25, 3.42, 0.03), ["#596066", STEEL], 2); s.on(f, rr(-0.41, 0.41, 1.3, 3.37, 0.02), STEELS, 3);
      s.win(f, -0.27, 0.27, 2.42, 3.16, 0.07, ["#596066", STEEL], SCR, 0.05, 4);
      if (!s.lod) for (const y of [1.75, 2.05]) s.on(f, [[-0.36, y + 0.2], [0.36, y - 0.02], [0.36, y + 0.015], [-0.36, y + 0.235]], GREY, 5);
      s.art(f, "swooshWhite", v * 1.0, 2.0, 0.48); s.art(f, "septaText", -v * 1.0, 2.0, 0.3);
      s.on(f, rr(-0.36, 0.36, 3.5, 3.78, 0.1), RUB, 3); for (const x of [-0.17, 0.17]) s.lamp(f, x, 3.64, 0.095, lead ? HEADL : TAILL, ["#aeb3b6", STEEL]);
      s.on(f, rr(-v * 0.98 - 0.3, -v * 0.98 + 0.3, 3.5, 3.76, 0.03), RUB, 3); s.art(f, "led186", -v * 0.98, 3.63, 0.21);
      s.on(f, rr(v * 0.98 - 0.3, v * 0.98 + 0.3, 3.5, 3.76, 0.03), RUB, 3); s.route(f, v * 0.98, 3.63, 0.56, 0.16, 4);
      s.on(f, rr(-0.55, 0.55, 1.18, 1.3, 0), TRIM, 4);
    }
    for (const f of ["R", "L"] as const) {
      s.door(f, 1.0, 1.95, 1.18, 3.2, STEELS, 2.3); s.door(f, L - 1.95, L - 1.0, 1.18, 3.2, STEELS, 2.3);
      s.row(f, 4.0, L - 4.0, 13, 0.34, 2.36, 3.0, 0.14, ["#c0c5c8", STEEL]);
      s.win(f, 2.55, 3.05, 2.36, 3.0, 0.14); s.win(f, L - 3.05, L - 2.55, 2.36, 3.0, 0.14);
      s.art(f, "swooshWhite", 3.45, 2.66, 0.62); s.art(f, "swooshWhite", L - 3.45, 2.66, 0.62);
    }
    railCar(s, 3.8, L - 3.8);
    pod(s, 3.4, 9.8, 1.7, 3.92, 0.34, ["#6f767a", STEEL], 0.18, 0.2); grilles(s, 3.7, 9.5, 4.27, 14, 1.3);
    pantograph(s, L - 6, 4.0, 5.6);
    coupler(s, 0.95); diaphragm(s, 1.35, 3.25);
  });
}
function acs64(amtrak: boolean) {
  const L = 20.3, body = p(amtrak ? "#c9ced2" : "#8d949b"), navy = p("#1c4675");
  const face: End = { r: 0.55, rz: 1.1, bulge: 0.34, zr: 2.9, rake: (y) => (y < 1.55 ? (1.55 - y) * 0.12 : y < 2.45 ? (y - 1.55) * 0.24 : 0.216 + (y - 2.45) * 0.72), kinks: [1.55, 2.45] };
  return build({ len: L, w: 2.98, y0: 1.15, wall: 3.56, top: 4.0, rr: 0.36, hr: 0.3, base: body, roof: p("#646a70"), front: face, rear: face }, 5, 0.9, (s) => {
    s.band(0, L, 1.15, 1.36, TRIM);
    if (amtrak) { s.band(0, 3.6, 1.36, 3.56, navy); s.band(L - 3.6, L, 1.36, 3.56, navy); s.band(3.6, L - 3.6, 1.36, 1.8, navy); s.band(0, L, 1.8, 1.93, RED); }
    else { s.band(0, L, 1.55, 1.82, RED); s.band(0, L, 1.9, 2.12, BLUE); }
    for (const f of ["F", "B"] as const) {
      const lead = f === "F";
      s.on(f, [[-1.02, 2.5], [1.02, 2.5], [0.86, 3.52], [-0.86, 3.52]], RUB, 1);
      s.on(f, [[-0.93, 2.58], [-0.03, 2.58], [-0.03, 3.45], [-0.8, 3.45]], SCR, 2); s.on(f, [[0.03, 2.58], [0.93, 2.58], [0.8, 3.45], [0.03, 3.45]], SCR, 2);
      if (!s.lod) for (const x of [-0.55, 0.45]) s.on(f, [[x, 2.6], [x + 0.03, 2.6], [x + 0.28, 3.1], [x + 0.25, 3.1]], GREY, 3);
      for (const m of [-1, 1]) {
        s.on(f, [[m * 0.62, 1.66], [m * 1.2, 1.9], [m * 1.22, 2.2], [m * 0.78, 2.02]], RUB, 3);
        s.lamp(f, m * 0.92, 1.93, 0.085, lead ? HEADL : TAILL, RUB); s.lamp(f, m * 1.11, 2.04, 0.06, lead ? AMBER : TAILL, RUB);
        s.lamp(f, m * 0.95, 1.36, 0.07, TAILL);
      }
      if (amtrak) { s.on(f, rr(-1.4, 1.4, 1.5, 1.6, 0), RED, 1); s.art(f, "amtrak", 0, 2.24, 0.24); }
      else { s.art(f, "logo", 0, 2.14, 0.56); s.art(f, "septaBlue", 0, 1.68, 0.2); }
      s.on(f, rr(-0.42, 0.42, 3.6, 3.84, 0.06), RUB, 1); s.art(f, amtrak ? "led648" : "led915", 0, 3.72, 0.2);
      s.lamp(f, -0.56, 3.66, 0.07, lead ? HEADL : TAILL); s.lamp(f, 0.56, 3.66, 0.07, lead ? HEADL : TAILL);
      s.on(f, rr(-1.3, 1.3, 1.15, 1.34, 0.05), TRIM, 2);
    }
    for (const f of ["R", "L"] as const) {
      for (const [a, m] of [[0, 1], [L, -1]] as const) {
        s.on(f, [[a + m * 1.5, 2.6], [a + m * 2.4, 2.6], [a + m * 2.4, 3.3], [a + m * 1.85, 3.3]], RUB, 2); s.on(f, [[a + m * 1.62, 2.68], [a + m * 2.32, 2.68], [a + m * 2.32, 3.22], [a + m * 1.9, 3.22]], GLS, 3);
        const d = a + m * 3.0;
        s.on(f, rr(d - 0.36, d + 0.36, 1.36, 3.34, 0.1), ["#4d5358", PAINT], 2); s.on(f, rr(d - 0.31, d + 0.31, 1.4, 3.3, 0.08), amtrak ? navy : body, 3); s.win(f, d - 0.2, d + 0.2, 2.62, 3.14, 0.08, RUB, GLS, 0.03, 4);
      }
      for (const z of [4.6, 6.6, 12.1, 14.1]) { s.on(f, rr(z, z + 1.6, 2.6, 3.3, 0.06), GREY, 1); if (!s.lod) for (let i = 0; i < 4; i++) s.on(f, rr(z + 0.08, z + 1.52, 2.68 + i * 0.15, 2.76 + i * 0.15, 0), ["#2c3034", PAINT], 2); }
      if (amtrak) s.art(f, "amtrakDark", 10.2, 2.55, 0.5);
      else { s.art(f, "logo", 9.0, 2.75, 0.62); s.art(f, "septaBlue", 10.45, 2.75, 0.42); }
      s.art(f, amtrak ? "n648" : "n915", 4.0, 2.28, 0.2);
    }
    truck(s, 5.0, 0.56, 2.9); truck(s, L - 5.0, 0.56, 2.9); under(s, 7.4, L - 7.4, 0.45, TRIM, 2.7);
    pod(s, 6.4, L - 6.4, 1.9, 3.92, 0.22, p("#585d63")); grilles(s, 6.8, L - 6.8, 4.15, 12, 1.4);
    pantograph(s, 4.6, 4.02, 5.95); pantograph(s, L - 5.0, 4.02, 4.45);
    for (const x of [-0.7, 0.7]) s.k.beam([x, 4.16, zz(s, 7)], [x, 4.16, zz(s, L - 7)], 0.03, p("#8c2f2a"));
    coupler(s, 1.0);
    for (const m of [-1, 1]) s.k.box(-1.3, 1.3, 0.5, 0.82, m * (L / 2 - 0.35) - 0.2, m * (L / 2 - 0.35) + 0.2, TRIM, 0.2, 0.05);
  });
}
function coach(kind: "septa" | "amfleet" | "njt") {
  const am = kind === "amfleet", nj = kind === "njt", L = 25.9, face = flatEnd(am ? 0.1 : 0.16), B = p("#163f86");
  const spec: Spec = am ? { len: L, w: 3.2, y0: 1.05, wall: 2.86, top: 3.92, rr: 0.95, hr: 0.95, base: STEELS, roof: STEELS, front: face, rear: face }
    : { len: L, w: 3.15, y0: 1.08, wall: 3.56, top: 4.04, rr: 0.5, hr: 0.38, base: STEELS, roof: ["#9aa1a5", STEEL], front: face, rear: face };
  return build(spec, 9.1, 0.8, (s) => {
    s.band(0, L, 1.1, am ? 1.85 : 1.7, RIB);
    if (am) { s.band(0, L, 1.93, 2.72, B); s.band(0, L, 2.72, 2.8, RED); s.band(0, L, 2.8, 2.84, WHITE); s.band(0, L, 1.87, 1.93, RED); }
    else if (nj) { s.band(2.4, L - 2.4, 2.22, 3.12, p("#14161a")); s.band(0, L, 1.78, 1.86, p("#ef5b25")); s.band(0, L, 1.9, 1.98, p("#7b3a96")); s.band(0, L, 2.02, 2.1, B); }
    else { s.band(0, L, 1.75, 1.93, RED); s.band(0, L, 1.93, 2.16, BLUE); s.band(0, L, 3.2, 3.5, RIB); }
    for (const f of ["F", "B"] as const) {
      s.on(f, rr(-0.56, 0.56, 1.2, 3.35, 0.14), RUB, 1); s.on(f, rr(-0.4, 0.4, 1.25, 3.2, 0.08), STEELD, 2); s.win(f, -0.18, 0.18, 2.35, 2.95, 0.06, RUB, GLS, 0.03, 3);
      for (const m of [-1, 1]) { s.lamp(f, m * 1.2, 1.75, 0.09, TAILL); if (!am) s.on(f, rr(m > 0 ? 0.62 : -1.5, m > 0 ? 1.5 : -0.62, nj ? 1.78 : 1.75, 2.16, 0), nj ? B : BLUE, 1); }
    }
    for (const f of ["R", "L"] as const) {
      s.door(f, 0.85, 1.85, 1.12, 3.1, STEELD, 2.15); s.door(f, L - 1.85, L - 0.85, 1.12, 3.1, STEELD, 2.15);
      if (am) { s.row(f, 2.8, L - 2.8, 12, 0.42, 2.06, 2.62, 0.2, ["#c3c8cb", STEEL]); s.art(f, "amtrak", 4.2, 1.55, 0.3); }
      else if (nj) { s.row(f, 2.6, L - 2.6, 13, 0.24, 2.34, 3.02, 0.1); s.art(f, "njt", 6.0, 1.52, 0.34); }
      else { s.row(f, 2.8, L - 2.8, 12, 0.3, 2.36, 3.08, 0.1); s.art(f, "logo", 4.4, 1.5, 0.4); s.art(f, "septaBlue", 5.45, 1.5, 0.28); }
    }
    railCar(s, 3.8, L - 3.8, 0.55);
    if (!am) { pod(s, 4, 9, 1.6, 3.96, 0.2, ["#8c9296", STEEL]); pod(s, 16, 22, 1.6, 3.96, 0.2, ["#8c9296", STEEL]); }
    coupler(s, 0.95); diaphragm(s, 1.3, 3.28);
  });
}
function patco() {
  const L = 20.6, face = flatEnd(0.3);
  return build({ len: L, w: 3.05, y0: 0.95, wall: 3.14, top: 3.74, rr: 0.55, hr: 0.45, base: STEELS, roof: ["#a0a6aa", STEEL], front: face, rear: face }, 6.8, 0.5, (s) => {
    s.band(0, L, 1.0, 1.78, RIB); s.band(0, L, 3.0, 3.16, RIB);
    for (const f of ["F", "B"] as const) {
      const lead = f === "F", v = lead ? 1 : -1;
      s.on(f, rr(-1.36, 1.36, 1.82, 3.04, 0.16), ["#7d858a", STEEL], 1);
      for (const m of [-1, 1]) {
        s.win(f, m > 0 ? 0.6 : -1.26, m > 0 ? 1.26 : -0.6, 1.94, 2.9, 0.16, ["#bcc2c5", STEEL], SCR, 0.06, 2);
        s.lamp(f, m * 1.14, 1.58, 0.095, lead ? HEADL : TAILL, ["#c9cdd0", STEEL]); s.lamp(f, m * 1.14, 1.33, 0.085, TAILL, ["#c9cdd0", STEEL]);
        if (!s.lod) for (const y of [1.2, 1.78]) { const z = (-v * L) / 2 - v * 0.12; s.k.beam([m * 0.55, y, z], [m * 1.4, y, z], 0.022, ["#e3e6e7", STEEL]); }
      }
      s.on(f, rr(-0.47, 0.47, 1.02, 3.2, 0.1), ["#596066", STEEL], 3); s.on(f, rr(-0.41, 0.41, 1.07, 3.14, 0.07), ["#99a0a5", STEEL], 4);
      s.win(f, -0.22, 0.22, 1.98, 2.86, 0.18, RUB, SCR, 0.04, 5);
      s.art(f, "patco", 0, 1.56, 0.45, 6);
      s.on(f, rr(-0.55, 0.55, 3.28, 3.52, 0.05), RUB, 3); s.route(f, 0, 3.4, 1.0, 0.2, 4);
      s.art(f, "n1104", v * 0.95, 3.14, 0.13);
      s.on(f, rr(-1.45, 1.45, 0.96, 1.12, 0.03), TRIM, 3);
    }
    for (const f of ["R", "L"] as const) {
      s.door(f, 4.2, 5.55, 1.02, 2.96, STEELS, 1.85, ["#596066", STEEL], 0.14); s.door(f, L - 5.55, L - 4.2, 1.02, 2.96, STEELS, 1.85, ["#596066", STEEL], 0.14);
      s.win(f, 0.6, 1.5, 1.95, 2.8, 0.14); s.win(f, 1.9, 3.8, 1.95, 2.8, 0.18);
      s.row(f, 6.1, L - 6.1, 5, 0.4, 1.95, 2.8, 0.2, ["#596066", STEEL]);
      s.win(f, L - 3.8, L - 1.9, 1.95, 2.8, 0.18); s.win(f, L - 1.5, L - 0.6, 1.95, 2.8, 0.14);
      s.art(f, "flag", 6.0, 1.55, 0.3); s.art(f, "patco", L - 7, 1.55, 0.4);
    }
    truck(s, 3.4, 0.43, 2.3); truck(s, 17.2, 0.43, 2.3); under(s, 5.4, 15.2, 0.42);
    pod(s, 3, 8, 1.6, 3.66, 0.18, ["#8c9296", STEEL]); pod(s, 12.6, 17.6, 1.6, 3.66, 0.18, ["#8c9296", STEEL]); grilles(s, 3.4, 7.6, 3.85, 9, 1.1);
    coupler(s, 0.8);
  });
}
function river() {
  const L = 31, C = p("#ecead9"), B = p("#1f3f98"), Y = p("#f0b81c");
  const nose: End = { r: 0.42, rz: 1.5, bulge: 0.42, zr: 2.9, rake: (y) => (y < 1.2 ? (1.2 - y) * 0.3 : y < 1.75 ? (y - 1.2) * 0.3 : 0.165 + (y - 1.75) * 0.95), kinks: [1.2, 1.75] };
  return build({ len: L, w: 2.8, y0: 0.55, wall: 2.95, top: 3.5, rr: 0.42, hr: 0.38, base: C, roof: p("#d5d6d2"), front: nose, rear: nose }, 11.5, 0.6, (s) => {
    s.band(0, L, 0.55, 0.92, p("#3a3f45")); s.band(2.6, L - 2.6, 1.68, 2.74, B); s.band(0, L, 0.92, 1.0, B);
    for (const f of ["F", "B"] as const) {
      const lead = f === "F";
      s.on(f, [[-1.02, 1.72], [1.02, 1.72], [0.86, 3.04], [-0.86, 3.04]], RUB, 1); s.on(f, [[-0.93, 1.82], [0.93, 1.82], [0.8, 2.68], [-0.8, 2.68]], SCR, 2); s.route(f, 0, 2.86, 1.2, 0.22, 3);
      for (const m of [-1, 1]) { s.on(f, [[m * 0.48, 1.2], [m * 1.12, 1.34], [m * 1.1, 1.56], [m * 0.6, 1.4]], RUB, 2); s.lamp(f, m * 0.76, 1.34, 0.085, lead ? HEADL : TAILL, RUB); s.lamp(f, m * 0.98, 1.43, 0.065, lead ? AMBER : TAILL, RUB); }
      s.on(f, rr(-1.25, 1.25, 0.57, 0.9, 0.1), TRIM, 2);
    }
    for (const f of ["R", "L"] as const) {
      s.on(f, [[2.0, 1.68], [2.6, 1.68], [2.6, 2.74], [2.3, 2.74]], B, 1); s.on(f, [[L - 2.0, 1.68], [L - 2.6, 1.68], [L - 2.6, 2.74], [L - 2.3, 2.74]], B, 1);
      s.win(f, 1.9, 2.8, 1.85, 2.6, 0.12);
      s.row(f, 3.2, 6.5, 2, 0.2, 1.85, 2.62, 0.1); s.door(f, 7.0, 8.5, 0.62, 2.76, Y, 1.25);
      s.row(f, 8.9, 11.4, 2, 0.2, 1.85, 2.62, 0.1); s.row(f, L - 11.4, L - 8.9, 2, 0.2, 1.85, 2.62, 0.1);
      s.door(f, L - 8.5, L - 7.0, 0.62, 2.76, Y, 1.25); s.row(f, L - 6.5, L - 3.2, 2, 0.2, 1.85, 2.62, 0.1); s.win(f, L - 2.8, L - 1.9, 1.85, 2.6, 0.12);
      for (const z of [11.75, L - 12.15]) s.on(f, rr(z, z + 0.4, 0.57, 2.96, 0), RUB, 3);
      if (!s.lod) for (const z of [12.6, 15.9]) { s.on(f, rr(z, z + 2.4, 1.15, 2.6, 0.08), ["#aab0b3", STEEL], 2); for (let i = 0; i < 6; i++) s.on(f, rr(z + 0.15, z + 2.25, 1.35 + i * 0.18, 1.43 + i * 0.18, 0), GREY, 3); }
      s.art(f, "njt", 5.0, 1.36, 0.28);
    }
    truck(s, 3.6, 0.36, 1.9); truck(s, 15.5, 0.36, 1.9); truck(s, L - 3.6, 0.36, 1.9);
    for (const [a, b] of [[5, 13.8], [17.2, 26]] as const) under(s, a, b, 0.3);
    pod(s, 4, 10.6, 2.0, 3.42, 0.28, p("#c5c8c6")); pod(s, 12.6, 18.4, 2.0, 3.42, 0.36, p("#8f9598")); pod(s, 20.4, 27, 2.0, 3.42, 0.28, p("#c5c8c6")); grilles(s, 13, 18, 3.79, 10, 1.4);
    coupler(s, 0.72);
  });
}
function acela(power: boolean) {
  const W = p("#eceeee"), CAP = p("#2f7099"), RD = p("#c4202d"), SK = p("#777d83"), L = power ? 21 : 17;
  const nose: End = { r: 0.62, rz: 4.2, bulge: 0.55, zr: 6.4, rake: (y) => (y < 1.45 ? (1.45 - y) * 0.55 : y < 2.05 ? (y - 1.45) * 0.9 : y < 2.6 ? 0.54 + (y - 2.05) * 1.7 : y < 3.15 ? 1.475 + (y - 2.6) * 2.3 : 2.74 + (y - 3.15) * 2.9), kinks: [1.45, 2.05, 2.6, 3.15, 3.5] };
  const plug: End = { r: 0.04, rz: 0.04, zr: 0.1 };
  return build({ len: L, w: 2.95, y0: 0.72, wall: 2.92, top: 3.9, rr: 0.72, hr: 0.72, base: W, roof: CAP, front: power ? nose : plug, rear: plug, tint: false }, power ? 6.2 : 7.2, 0.3, (s) => {
    s.band(0, L, 0.72, 1.12, SK); s.band(power ? 5 : 0, L, 1.18, 1.3, RD); s.band(0, L, 2.74, 2.92, CAP);
    if (power) {
      s.on("F", [[-0.78, 2.12], [0.78, 2.12], [0.56, 3.14], [-0.56, 3.14]], RUB, 1); s.on("F", [[-0.68, 2.2], [0.68, 2.2], [0.5, 3.04], [-0.5, 3.04]], SCR, 2);
      for (const m of [-1, 1]) { s.on("F", [[m * 0.38, 1.3], [m * 0.92, 1.52], [m * 0.9, 1.74], [m * 0.5, 1.52]], RUB, 3); s.lamp("F", m * 0.68, 1.55, 0.085, HEADL, RUB); }
      for (const f of ["R", "L"] as const) {
        s.on(f, [[0.4, 1.12], [6.5, 1.12], [6.5, 1.3], [2.4, 1.3]], RD, 2);
        s.on(f, [[2.2, 2.55], [5.2, 2.74], [5.2, 2.92], [3.4, 2.92]], CAP, 2);
        s.on(f, [[3.9, 2.1], [4.7, 2.1], [4.85, 2.62], [4.35, 2.62]], RUB, 3); s.on(f, [[4.08, 2.17], [4.62, 2.17], [4.74, 2.55], [4.42, 2.55]], GLS, 4);
        s.door(f, 5.6, 6.5, 1.16, 2.8, RD, 2.0, W);
        s.art(f, "acela", 9.2, 1.95, 0.62);
        for (const z of [12.0, 14.6, 17.2]) { s.on(f, rr(z, z + 2.0, 1.75, 2.5, 0.08), ["#cfd3d5", PAINT], 1); if (!s.lod) for (let i = 0; i < 5; i++) s.on(f, rr(z + 0.1, z + 1.9, 1.85 + i * 0.12, 1.9 + i * 0.12, 0), SK, 2); }
      }
      truck(s, 5.8, 0.46, 2.7); truck(s, L - 3.4, 0.46, 2.7); under(s, 8, 15.4, 0.34, SK, 2.6);
      pantograph(s, L - 4.4, 3.9, 5.75);
      pod(s, 9, 14.5, 1.7, 3.78, 0.22, CAP, 0.3, 0.8); grilles(s, 9.4, 14, 4.02, 10, 1.1, NAVY);
    } else {
      for (const f of ["R", "L"] as const) { s.door(f, 0.55, 1.45, 1.14, 2.78, RD, 1.95, W); s.row(f, 2.1, L - 1.0, 10, 0.3, 1.9, 2.54, 0.13); }
      truck(s, 1.3, 0.44, 2.2); truck(s, L - 1.3, 0.44, 2.2); under(s, 3.2, L - 3.2, 0.4, SK, 2.6);
      grilles(s, 3, L - 3, 3.91, 6, 0.9, NAVY);
    }
    diaphragm(s, 1.15, 3.0, power ? [1] : [-1, 1], 1.0, 0.15);
  });
}

function tube(k: Kit, rings: [z: number, r: number, y: number, sx?: number, sy?: number][], n: number, ink: (z: number, a: number, y: number) => Ink) {
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < n; j++) {
    const at = ([z, r, y, sx = 1, sy = 1]: [number, number, number, number?, number?], q: number): V3 => { const a = (q / n) * Math.PI * 2; return [Math.sin(a) * r * sx, y + Math.cos(a) * r * sy, z]; };
    const t = ((j + 0.5) / n) * Math.PI * 2;
    k.facing([at(rings[i]!, j), at(rings[i + 1]!, j), at(rings[i + 1]!, j + 1), at(rings[i]!, j + 1)], [Math.sin(t), Math.cos(t), 0], ink((rings[i]![0] + rings[i + 1]![0]) / 2, t, (rings[i]![2] + rings[i + 1]![2]) / 2));
  }
}
function foil(k: Kit, root: V3, tip: V3, c0: number, c1: number, t: number, ink: Ink, up = false) {
  const sec: [number, number][] = [[0, 0], [0.05, 0.6], [0.3, 1], [0.7, 0.55], [1, 0]];
  const o = (q: V3, c: number, i: number, h: number, f: number): V3 => { const e = sec[i]![1] * h * f, z = q[2] + sec[i]![0] * c; return up ? [q[0] + e, q[1], z] : [q[0], q[1] + e, z]; };
  for (const h of [t, -t]) { const flip = (h > 0) === (up ? tip[1] > root[1] : tip[0] < root[0]); for (let i = 0; i + 1 < sec.length; i++) { const q = [o(root, c0, i, h, 1), o(root, c0, i + 1, h, 1), o(tip, c1, i + 1, h, 0.5), o(tip, c1, i, h, 0.5)] as const; if (flip) k.quad(q[0], q[1], q[2], q[3], ink); else k.quad(q[3], q[2], q[1], q[0], ink); } }
}
type Plane = { len: number; span: number; r: number; wingZ: number; c0: number; c1: number; sweep: number; tailT: boolean; engines: "wing" | "rear"; er: number };
function jet(a: Plane): Model {
  const F = p("#e9ecee"), W: Ink = ["#a3abb1", STEEL], BELLY = p("#aab2b8"), LIV: Ink = ["#ffffff", LIVERY], L = a.len, r = a.r, z0 = -L / 2;
  const make = (near: boolean) => {
    const k = new Kit(), n = near ? 28 : 6;
    const rings: [number, number, number][] = near ? [[z0, 0.02, -0.25 * r], [z0 + 0.06 * r, 0.18 * r, -0.24 * r], [z0 + 0.35 * r, 0.44 * r, -0.2 * r], [z0 + r, 0.7 * r, -0.12 * r], [z0 + 1.3 * r, 0.785 * r, -0.09 * r], [z0 + 1.85 * r, 0.905 * r, -0.04 * r], [z0 + 2.4 * r, 0.97 * r, -0.01 * r], [z0 + 3 * r, r, 0], [z0 + L * 0.68, r, 0], [z0 + L * 0.8, 0.82 * r, 0.12 * r], [z0 + L * 0.91, 0.45 * r, 0.42 * r], [z0 + L, 0.12 * r, 0.62 * r]] : [[z0, 0.1, 0], [z0 + 2.4 * r, r, 0], [z0 + L * 0.7, r, 0], [z0 + L, 0.15 * r, 0.5 * r]];
    tube(k, rings, n, (z, t) => {
      if (near && z > z0 + 1.3 * r && z < z0 + 1.85 * r && Math.cos(t) > 0.35 && Math.cos(t) < 0.985) return SCR;
      return z > z0 + L * 0.8 ? LIV : Math.cos(t) < -0.6 ? BELLY : F;
    });
    if (near) for (const s of [-1, 1]) for (let z = z0 + 3.4 * r; z < z0 + L * 0.74; z += 0.85) { const x = s * (r * 0.99 + 0.012), y0 = 0.1 * r, y1 = 0.27 * r; k.facing([[x, y0, z], [x, y1, z], [x, y1, z + 0.34], [x, y0, z + 0.34]], [s, 0, 0], GLS); }
    const wz = z0 + a.wingZ, hs = a.span / 2, wy = -0.45 * r;
    for (const s of [-1, 1]) {
      const tip: V3 = [s * hs, wy + hs * 0.1, wz + a.sweep];
      const kink: V3 = [s * hs * 0.34, wy + hs * 0.034, wz + a.sweep * 0.34];
      foil(k, [s * r * 0.4, wy, wz - a.c0 * 0.05], kink, a.c0 * 1.1, a.c0 * 0.62, 0.3, W); foil(k, kink, tip, a.c0 * 0.62, a.c1, 0.18, W);
      if (near) { foil(k, tip, [s * (hs + 0.35), tip[1] + r * 1.05, tip[2] + a.c1 * 0.85], a.c1, a.c1 * 0.35, 0.05, LIV, true); k.box(tip[0] - 0.12, tip[0] + 0.12, tip[1] - 0.1, tip[1] + 0.12, tip[2] - 0.25, tip[2], s < 0 ? ["#ff2a2a", PORT] : ["#2aff62", STARBOARD]); k.box(tip[0] - 0.1, tip[0] + 0.1, tip[1] - 0.1, tip[1] + 0.1, tip[2] + a.c1, tip[2] + a.c1 + 0.2, ["#ffffff", STROBE]); }
      const ty = a.tailT ? r * 0.7 + L * 0.155 : r * 0.45, th = a.span * 0.18, tz = z0 + L * (a.tailT ? 0.935 : 0.86);
      foil(k, [0, ty, tz], [s * th, ty + 0.3, tz + th * 0.55], L * 0.095, L * 0.038, 0.12, W);
      const ez = a.engines === "wing" ? wz + a.sweep * 0.3 - a.er * 2.2 : z0 + L * 0.72, ex = a.engines === "wing" ? s * a.span * 0.16 : s * (r + a.er * 1.15), ey = a.engines === "wing" ? wy - a.er * 0.75 : r * 0.25;
      const kk = new Kit(), m = near ? 20 : 5;
      tube(kk, [[ez, a.er * 0.9, 0], [ez + 0.12, a.er * 0.99, 0], [ez + 0.35, a.er * 1.04, 0], [ez + a.er * 2.4, a.er * 0.92, 0], [ez + a.er * 3.1, a.er * 0.7, 0]], m, (z) => (z < ez + 0.34 ? ["#c4cacf", STEEL] : F));
      tube(kk, [[ez + a.er * 3.1, a.er * 0.5, 0], [ez + a.er * 4.1, a.er * 0.32, 0]], m, () => W);
      if (near) { tube(kk, [[ez, a.er * 0.9, 0], [ez + 0.35, a.er * 0.82, 0]], m, () => TRIM); tube(kk, [[ez + 0.34, a.er * 0.82, 0], [ez + 0.36, a.er * 0.25, 0]], m, (_, t) => (Math.sin(t * 9) > 0 ? GREY : TRIM)); tube(kk, [[ez + 0.36, a.er * 0.25, 0], [ez - 0.05, 0.02, 0]], 8, () => ["#d5d8da", STEEL]); tube(kk, [[ez + a.er * 3.1, a.er * 0.7, 0], [ez + a.er * 3.1, a.er * 0.5, 0]], m, () => TRIM); }
      else tube(kk, [[ez + 0.1, 0.02, 0], [ez, a.er * 0.9, 0]], m, () => GREY);
      k.append(kk, ex, ey, 0);
      if (near && a.engines === "wing") { k.box(ex - 0.12, ex + 0.12, ey + a.er * 0.8, wy + 0.3, ez + a.er * 1.0, ez + a.er * 3.6, W); for (const f of [0.45, 0.72]) k.beam([s * a.span * 0.5 * f, wy + hs * 0.1 * f - 0.2, wz + a.sweep * f + a.c1 * 0.6], [s * a.span * 0.5 * f, wy + hs * 0.1 * f - 0.3, wz + a.sweep * f + a.c0 * 0.75], 0.1, W); }
      else if (near) k.box(Math.min(s * r * 0.8, ex), Math.max(s * r * 0.8, ex), ey - 0.1, ey + 0.1, ez + a.er, ez + a.er * 3, W);
      if (near) for (const dz of [z0 + 2.7 * r, z0 + L * 0.76]) for (const y of [-0.3, 0.55]) k.beam([s * r * 0.99, y * r, dz], [s * r * 0.99, y * r, dz + 0.85], 0.022, GREY);
    }
    foil(k, [0, r * 0.6, z0 + L * 0.79], [0, r * 0.7 + L * 0.17, z0 + L * 0.93], L * 0.17, L * 0.062, 0.18, LIV, true);
    if (near) {
      tube(k, [[wz - a.c0 * 0.15, 0.05, -r * 0.75], [wz + a.c0 * 0.15, r * 0.5, -r * 0.62], [wz + a.c0 * 0.85, r * 0.5, -r * 0.62], [wz + a.c0 * 1.25, 0.05, -r * 0.7]], 12, () => BELLY);
      k.box(-0.12, 0.12, r, r + 0.18, -0.3, 0, ["#ff3020", PORT]); k.box(-0.35, 0.35, -r * 1.14, -r * 1.02, wz + 0.2, wz + 0.4, HEADL);
    }
    return k.geometry();
  };
  return { len: L, bogie: 0, gap: 0, near: make(true), far: make(false) };
}
function prop(): Model {
  const F = p("#eef0f0"), LIV: Ink = ["#ffffff", LIVERY];
  const make = (near: boolean) => {
    const k = new Kit(), n = near ? 18 : 6;
    tube(k, [[-3.7, 0.16, 0], [-3.45, 0.44, 0], [-2.4, 0.55, -0.02], [-1.7, 0.6, 0.05], [-1.2, 0.66, 0.14], [0.3, 0.62, 0.14], [1.3, 0.42, 0.1], [4.4, 0.13, 0.3]], n, (z, t) => (near && z > -1.9 && z < 0.5 && Math.cos(t) > 0.15 && Math.cos(t) < 0.92 ? SCR : Math.abs(Math.cos(t) + 0.15) < 0.22 ? LIV : F));
    for (const s of [-1, 1]) {
      foil(k, [0, 0.78, -1.5], [s * 2.6, 0.84, -1.5], 1.6, 1.55, 0.11, F); foil(k, [s * 2.6, 0.84, -1.5], [s * 5.5, 0.96, -1.4], 1.55, 1.1, 0.09, F); foil(k, [0, 0.35, 3.3], [s * 1.75, 0.35, 3.7], 1.1, 0.65, 0.05, F);
      k.beam([s * 0.5, -0.4, -0.9], [s * 2.6, 0.78, -0.9], 0.045, F); k.beam([s * 0.4, -0.4, -0.5], [s * 1.2, -1.1, -0.4], 0.05, F);
      if (near) k.wheel(s * 1.25, -1.15, -0.4, 0.24, 0.15, s, STEELD, 10);
      k.box(s * 5.5 - 0.08, s * 5.5 + 0.08, 0.9, 1.03, -1.45, -1.25, s < 0 ? ["#ff2a2a", PORT] : ["#2aff62", STARBOARD]);
    }
    foil(k, [0, 0.35, 3.0], [0, 1.95, 4.15], 1.5, 0.7, 0.07, LIV, true); k.box(-0.07, 0.07, 1.95, 2.05, 4.25, 4.45, ["#ffffff", STROBE]);
    k.beam([0, -0.4, -2.9], [0, -1.15, -3.0], 0.05, F); k.wheel(0.07, -1.18, -3.0, 0.2, 0.12, 1, STEELD, near ? 10 : 6);
    tube(k, [[-4.1, 0.02, 0], [-3.92, 0.13, 0], [-3.7, 0.17, 0]], near ? 10 : 5, () => ["#c9ced2", STEEL]);
    for (const m of [-1, 1]) { const q: V3[] = [[0.06 * m, 0, -3.82], [0.95 * m, 0.09 * m, -3.82], [0.95 * m, -0.05 * m, -3.82], [0.06 * m, -0.07 * m, -3.82]]; k.quad(q[0]!, q[1]!, q[2]!, q[3]!, ["#26282b", PROP]); k.quad(q[3]!, q[2]!, q[1]!, q[0]!, ["#26282b", PROP]); }
    return k.geometry();
  };
  return { len: 8.3, bogie: 0, gap: 0, near: make(true), far: make(false) };
}
function blades(k: Kit, n: number, radius: number, y: number, z: number, near: boolean) {
  const ink: Ink = ["#24272b", ROTOR];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.35, c = Math.cos(a), s = Math.sin(a), at = (d: number, w: number, dy: number): V3 => [c * d - s * w, y - d * 0.012 + dy, z + s * d + c * w];
    const half = near ? 0.17 : 0.22;
    for (const [q0, q1, q2, q3, up] of [[at(0.4, -half, 0.02), at(radius, -half, 0.02), at(radius, half, 0.02), at(0.4, half, 0.02), 1], [at(0.4, -half, -0.02), at(radius, -half, -0.02), at(radius, half, -0.02), at(0.4, half, -0.02), -1]] as const) k.facing([q0, q1, q2, q3], [0, up, 0], ink);
    if (near) k.beam(at(0.05, 0, 0), at(0.5, 0, 0), 0.06, ["#52575d", ROTOR]);
  }
}
function beacon(k: Kit, x: number, y: number, z: number, r: number, ink: Ink) {
  const v: V3[] = [[x + r, y, z], [x - r, y, z], [x, y + r, z], [x, y - r, z], [x, y, z + r], [x, y, z - r]];
  for (const [a, b, c] of [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]] as const) k.tri(v[a]!, v[b]!, v[c]!, ink);
}
function skids(k: Kit, near: boolean, ink: Ink) {
  for (const s of [-1, 1]) {
    k.beam([s * 1.02, -1.55, -1.7], [s * 1.02, -1.55, 1.6], 0.065, ink);
    if (near) k.beam([s * 1.02, -1.55, -1.7], [s * 1.02, -1.38, -2.15], 0.06, ink);
    for (const z of [-1.0, 0.8]) { k.beam([s * 1.02, -1.55, z], [s * 0.78, -1.08, z], 0.055, ink); k.beam([s * 0.78, -1.08, z], [0, -0.8, z], 0.055, ink); }
  }
}
function heli(medical: boolean): Model {
  const body = p(medical ? "#eef0f2" : "#16233f"), low = p(medical ? "#14285c" : "#d9dcdf"), stripe = p(medical ? "#c81e32" : "#c9a63c"), tail = p(medical ? "#14285c" : "#16233f");
  const make = (near: boolean) => {
    const k = new Kit(), n = near ? 28 : 6;
    const rings: [number, number, number, number?, number?][] = near ? [[-3.55, 0.04, -0.3], [-3.42, 0.42, -0.28, 1, 0.9], [-3.05, 0.76, -0.2, 1, 0.95], [-2.5, 0.98, -0.1], [-1.9, 1.1, -0.02], [-1.15, 1.135, 0.0, 0.952, 1], [-0.95, 1.14, 0.005, 0.95, 1], [0.2, 1.12, 0.02, 0.92, 1], [1.0, 0.98, 0.14, 0.86, 0.95], [1.7, 0.66, 0.38, 0.72, 0.85], [2.3, 0.36, 0.55, 0.9, 1], [4.0, 0.25, 0.68], [6.3, 0.19, 0.8]] : [[-3.5, 0.1, -0.3], [-2.4, 1.05, -0.1], [0.6, 1.1, 0], [2.3, 0.35, 0.55], [6.3, 0.2, 0.8]];
    tube(k, rings, n, (z, t) => {
      const c = Math.cos(t);
      if (z < -2.45 && c > -0.25 && Math.abs(Math.sin(t)) > 0.04) return SCR;
      if (z < -2.45 && c > -0.25) return body;
      if (z > 2.3) return tail;
      if ((z > -1.9 && z < -1.15 || z > -0.95 && z < 1.0) && c > 0.05 && c < 0.64 && Math.abs(Math.sin(t)) > 0.5) return SCR;
      return c < -0.62 ? low : c < -0.38 ? stripe : z > 0.95 && c < 0.2 ? low : body;
    });
    const cowl = p(medical ? "#14285c" : "#16233f");
    tube(k, near ? [[-1.45, 0.05, 1.02], [-1.0, 0.42, 1.12, 1.4, 0.8], [0.4, 0.52, 1.18, 1.45, 0.85], [1.5, 0.38, 1.06, 1.3, 0.8], [2.4, 0.08, 0.82]] : [[-1.4, 0.1, 1.0], [0, 0.55, 1.15, 1.4, 0.8], [2.2, 0.1, 0.9]], near ? 16 : 6, () => cowl);
    k.box(-0.11, 0.11, 1.45, 1.95, -0.3, -0.02, GREY, 0.04, 0.05);
    blades(k, 4, 5.3, 2.0, -0.16, near);
    if (near) {
      k.box(-0.2, 0.2, 1.9, 2.06, -0.36, 0.04, GREY, 0.08, 0.08);
      for (const s of [-1, 1]) { tube(k, [[1.3, 0.14, 1.28], [1.75, 0.13, 1.3]], 10, () => TRIM); foil(k, [0, 0.7, 4.3], [s * 1.45, 0.7, 4.45], 0.7, 0.45, 0.05, body); foil(k, [s * 1.45, 0.3, 4.4], [s * 1.45, 1.3, 4.75], 0.6, 0.35, 0.04, stripe, true); }
    } else for (const s of [-1, 1]) foil(k, [0, 0.7, 4.3], [s * 1.45, 0.7, 4.45], 0.7, 0.45, 0.05, body);
    const hz = 6.55, hy = 0.85;
    if (medical) {
      foil(k, [0, 1.3, 6.1], [0, 2.35, 6.95], 0.95, 0.55, 0.09, tail, true);
      foil(k, [0, 0.45, 6.2], [0, -0.05, 6.7], 0.7, 0.4, 0.06, tail, true);
      const m = near ? 18 : 6;
      tube(k, [[hz - 0.6, 0.02, hy, 6, 1]], m, () => tail);
      for (let i = 0; i < m; i++) for (const x of [-0.14, 0.14]) {
        const a = (i / m) * Math.PI * 2, b = ((i + 1) / m) * Math.PI * 2, at = (t: number, r: number): V3 => [x, hy + Math.sin(t) * r, hz + Math.cos(t) * r];
        k.facing([at(a, 0.46), at(b, 0.46), at(b, 0.66), at(a, 0.66)], [x, 0, 0], tail);
      }
      for (let i = 0; i < (near ? 10 : 3); i++) { const a = (i / (near ? 10 : 3)) * Math.PI * 2, at = (t: number, r: number): V3 => [0, hy + Math.sin(t) * r, hz + Math.cos(t) * r]; const q: [V3, V3, V3] = [at(a, 0.05), at(a - 0.12, 0.47), at(a + 0.12, 0.47)]; const ink: Ink = ["#9aa0a6", TROTOR]; k.tri(q[0], q[1], q[2], ink, [[hy, hz], [hy, hz], [hy, hz]]); k.tri(q[2], q[1], q[0], ink, [[hy, hz], [hy, hz], [hy, hz]]); }
    } else {
      foil(k, [0, 0.9, 5.9], [0, 2.3, 6.85], 0.9, 0.45, 0.08, tail, true);
      foil(k, [0, 0.7, 5.9], [0, -0.1, 6.5], 0.6, 0.35, 0.05, tail, true);
      for (const m of [-1, 1]) { const at = (d: number, w: number): V3 => [0.28, hy + d * m, hz + w * m]; const uv: UV = [hy, hz], q: V3[] = [at(0.08, -0.07), at(0.95, -0.09), at(0.95, 0.09), at(0.08, 0.07)]; const ink: Ink = ["#24272b", TROTOR]; k.quad(q[0]!, q[1]!, q[2]!, q[3]!, ink, [uv, uv, uv, uv]); k.quad(q[3]!, q[2]!, q[1]!, q[0]!, ink, [uv, uv, uv, uv]); }
      k.beam([0, hy, hz], [0.3, hy, hz], 0.06, GREY);
      if (near) { tube(k, [[-2.9, 0.02, -1.02], [-2.75, 0.24, -1.06], [-2.5, 0.24, -1.06], [-2.35, 0.02, -1.02]], 12, () => TRIM); }
    }
    skids(k, near, p(medical ? "#c9ced2" : "#2a2d31"));
    if (near) {
      atlas();
      const text = (name: string, y: number, z: number, h: number, x: number) => {
        const a = ART[name]!, w = (h * (a[2] - a[0])) / (a[3] - a[1]);
        for (const s of [-1, 1]) k.facing([[s * x, y, z - w / 2], [s * x, y, z + w / 2], [s * x, y + h, z + w / 2], [s * x, y + h, z - w / 2]], [s, 0, 0], ["#ffffff", DECAL], (s > 0 ? [[a[2], a[3]], [a[0], a[3]], [a[0], a[1]], [a[2], a[1]]] : [[a[0], a[3]], [a[2], a[3]], [a[2], a[1]], [a[0], a[1]]]) as [UV, UV, UV, UV]);
      };
      if (medical) text("star", -0.56, -0.15, 0.3, 1.075); else text("police", -0.3, -0.1, 0.34, 1.09);
    }
    beacon(k, 0, 2.5, 6.98, near ? 0.19 : 0.34, ["#ff0602", BEACON_RED]);
    beacon(k, 0, -1.28, -0.2, near ? 0.19 : 0.34, ["#ff0602", BEACON_RED]);
    beacon(k, 0, 2.28, -0.16, near ? 0.15 : 0.3, ["#ffffff", BEACON_WHITE]);
    beacon(k, 0, 0.92, 6.55, near ? 0.1 : 0.2, ["#ffffff", BEACON_WHITE]);
    for (const s of [-1, 1]) k.box(s * 1.47 - 0.07, s * 1.47 + 0.07, 0.65, 0.78, 4.4, 4.55, s < 0 ? ["#ff2a2a", PORT] : ["#2aff62", STARBOARD]);
    return k.geometry();
  };
  return { len: 12, bogie: 0, gap: 0, near: make(true), far: make(false) };
}

function bike(): Model {
  const B = p("#1f7fb8"), k = new Kit();
  for (const z of [-0.56, 0.56]) { k.wheel(0, 0.34, z, 0.34, 0.045, 1, STEELD, 12); k.wheel(0, 0.34, z, 0.34, 0.045, -1, STEELD, 12); }
  k.beam([0, 0.34, 0.56], [0, 0.4, 0.05], 0.03, B); k.beam([0, 0.4, 0.05], [0, 0.72, -0.4], 0.04, B); k.beam([0, 0.34, -0.56], [0, 1.02, -0.36], 0.03, B); k.beam([0, 0.4, 0.05], [0, 0.95, 0.24], 0.03, B); k.beam([0, 0.34, 0.56], [0, 0.7, 0.16], 0.025, B);
  k.box(-0.09, 0.09, 0.93, 1.0, 0.1, 0.38, BLACK); k.beam([-0.3, 1.06, -0.3], [0.3, 1.06, -0.3], 0.02, BLACK); k.box(-0.18, 0.18, 0.72, 0.98, -0.78, -0.46, GREY, -0.03, -0.03); k.box(-0.05, 0.05, 0.6, 0.78, 0.5, 0.88, B, 0.01, 0.06);
  k.box(-0.13, 0.13, 0, 0.72, -1.12, -0.92, STEELD, 0.03, 0.03); k.box(-0.36, 0.36, 0, 0.06, -1.3, 0.5, GREY);
  const f = new Kit(); f.box(-0.36, 0.36, 0, 0.08, -1.3, 0.6, GREY); f.box(-0.1, 0.1, 0.1, 0.95, -0.85, 0.85, B, 0, 0.3);
  return { len: 1.8, bogie: 0, gap: 0, near: k.geometry(), far: f.geometry() };
}
function kiosk(): Model {
  const B = p("#1f7fb8"), k = new Kit();
  k.box(-0.4, 0.4, 0, 0.1, -0.35, 0.35, GREY); k.box(-0.2, 0.2, 0.1, 1.6, -0.1, 0.1, STEELS, 0.02, 0.02); k.box(-0.15, 0.15, 1.05, 1.45, 0.1, 0.12, BLACK); k.beam([0, 1.6, 0], [0, 2.3, 0], 0.03, GREY); k.box(-0.28, 0.28, 1.75, 2.3, -0.03, 0.03, B);
  return { len: 0.8, bogie: 0, gap: 0, near: k.geometry(), far: k.geometry() };
}

type Auto = { len: number; w: number; nose: number; belt: number; roof: number; tail: number; glass: [number, number, number, number]; box?: number; r: number; axles: [number, number] };
function auto(a: Auto): Model {
  const make = (near: boolean) => {
    const k = new Kit(), L = a.len, w = a.w / 2, y0 = 0.24, P: Ink = ["#ffffff", LIVERY], z = (v: number) => v - L / 2;
    const [g0, g1, g2, g3] = a.glass, top = (v: number) => v < g0 ? a.nose + (a.belt - a.nose) * Math.min(1, v / g0) ** 0.6 : v > g3 ? a.belt + (a.tail - a.belt) * ((v - g3) / (L - g3)) : a.belt;
    const inset = (v: number) => { const e = Math.min(v, L - v); return e > 0.7 ? 0 : 0.2 * (1 - e / 0.7) ** 2; };
    const cuts = near ? uniq([0, 0.12, 0.35, 0.7, g0 * 0.6, g0, (g0 + g3) / 2, g3, L - 0.7, L - 0.35, L - 0.12, L], 0, L) : uniq([0, g0, g3, L], 0, L);
    const ring = (v: number, s: number): V3[] => { const h = top(v), q = w - inset(v), end = v < 0.05 || v > L - 0.05 ? 0.08 : 0; return [[s * q * 0.94, y0, z(v)], [s * q, y0 + 0.2, z(v)], [s * q, h - 0.24 - end, z(v)], [s * (q - 0.05), h - 0.08 - end, z(v)], [s * (q - 0.2), h - end, z(v)], [0, h + 0.03 - end, z(v)]]; };
    const rows = near ? [0, 1, 2, 3, 4, 5] : [0, 2, 5];
    for (const s of [-1, 1]) {
      for (let i = 0; i + 1 < cuts.length; i++) { const A = ring(cuts[i]!, s), B = ring(cuts[i + 1]!, s); for (let j = 0; j + 1 < rows.length; j++) { const p0 = rows[j]!, p1 = rows[j + 1]!; k.facing([A[p0]!, B[p0]!, B[p1]!, A[p1]!], [p1 > 3 ? s * 0.3 : s, p1 > 3 ? 1 : 0, 0], p0 === 0 && near ? TRIM : P); } }
      for (const v of [0, L]) { const A = ring(v, s); for (let j = 0; j + 1 < rows.length; j++) { const lo = A[rows[j]!]!, hi = A[rows[j + 1]!]!; k.facing([[0, lo[1], lo[2]], lo, hi, [0, hi[1], hi[2]]], [0, 0, v ? 1 : -1], p0dark(j, near)); } }
    }
    function p0dark(j: number, n: boolean): Ink { return n && j === 0 ? TRIM : P; }
    const wb = w - 0.1, wt = w - (a.box ? 0.12 : 0.27), yb = a.belt - 0.02, yt = a.roof;
    const b0 = z(g0), b1 = z(g1), b2 = z(g2), b3 = z(g3);
    k.facing([[-wb, yb, b0], [wb, yb, b0], [wt, yt, b1], [-wt, yt, b1]], [0, 1, -1], GLS);
    k.facing([[-wb, yb, b3], [wb, yb, b3], [wt, yt, b2], [-wt, yt, b2]], [0, 0.6, 1], a.box ? P : GLS);
    for (const s of [-1, 1]) {
      k.facing([[s * wb, yb, b0], [s * wb, yb, b3], [s * wt, yt, b2], [s * wt, yt, b1]], [s, 0.3, 0], a.box ? P : GLS);
      const lean = (v: number, t: number, o = 0.012): V3 => { const za = b0 + (b3 - b0) * v, zc = b1 + (b2 - b1) * v; return [s * (wb + (wt - wb) * t + o), yb + (yt - yb) * t, za + (zc - za) * t]; };
      const strip = (v0: number, v1: number, t0: number, t1: number, ink: Ink) => k.facing([lean(v0, t0), lean(v1, t0), lean(v1, t1), lean(v0, t1)], [s, 0.3, 0], ink);
      if (a.box) strip(0.03, 0.3, 0.12, 0.62, GLS);
      else if (near) { strip(0, 0.035, 0, 1, P); strip(0.965, 1, 0, 1, P); strip(0, 1, 0.9, 1, P); strip(0.47, 0.51, 0, 1, BLACK); strip(0.8, 0.83, 0, 1, BLACK); }
    }
    k.facing([[-wt, yt, b1], [wt, yt, b1], [wt * 0.9, yt + 0.05, (b1 + b2) / 2], [-wt * 0.9, yt + 0.05, (b1 + b2) / 2]], [0, 1, 0], P);
    k.facing([[-wt * 0.9, yt + 0.05, (b1 + b2) / 2], [wt * 0.9, yt + 0.05, (b1 + b2) / 2], [wt, yt, b2], [-wt, yt, b2]], [0, 1, 0], P);
    for (const s of [-1, 1]) {
      const x0 = s * (w - 0.24), x1 = s * (w - 0.62), hy = a.nose - 0.26, ty = a.tail - 0.3;
      k.facing([[x0, hy, z(-0.015)], [x1, hy, z(-0.015)], [x1, hy + 0.13, z(-0.015)], [x0, hy + 0.15, z(-0.015)]], [0, 0, -1], HEADL);
      k.facing([[x0, ty, z(L + 0.015)], [x1, ty, z(L + 0.015)], [x1, ty + 0.13, z(L + 0.015)], [x0, ty + 0.16, z(L + 0.015)]], [0, 0, 1], TAILL);
      for (const ax of a.axles) {
        if (near) {
          const n = 12, R = a.r + 0.07, x = s * (w + 0.006);
          for (let i = 0; i < n; i++) { const t0 = (i / n) * Math.PI, t1 = ((i + 1) / n) * Math.PI; k.facing([[x, a.r, z(ax)], [x, a.r + Math.sin(t0) * R, z(ax) + Math.cos(t0) * R], [x, a.r + Math.sin(t1) * R, z(ax) + Math.cos(t1) * R], [x, a.r, z(ax)]], [s, 0, 0], BLACK); }
          k.wheel(s * (w - 0.09), a.r, z(ax), a.r, 0.22, s, SILVER_HUB, 14);
        } else k.wheel(s * (w - 0.1), a.r, z(ax), a.r, 0.24, s, GREY, 6);
      }
      if (near) k.box(Math.min(s * w, s * (w + 0.17)), Math.max(s * w, s * (w + 0.17)), a.belt - 0.02, a.belt + 0.13, b0 + 0.42, b0 + 0.54, BLACK);
    }
    if (near) { k.facing([[-w * 0.5, 0.36, z(-0.012)], [w * 0.5, 0.36, z(-0.012)], [w * 0.44, a.nose - 0.17, z(-0.012)], [-w * 0.44, a.nose - 0.17, z(-0.012)]], [0, 0, -1], BLACK); k.facing([[-0.16, 0.48, z(L + 0.012)], [0.16, 0.48, z(L + 0.012)], [0.16, 0.61, z(L + 0.012)], [-0.16, 0.61, z(L + 0.012)]], [0, 0, 1], WHITE); }
    return k.geometry();
  };
  return { len: a.len, bogie: a.len * 0.3, gap: 0, near: make(true), far: make(false) };
}
const sedan = () => auto({ len: 4.7, w: 1.84, nose: 0.76, belt: 0.95, roof: 1.42, tail: 0.98, glass: [1.32, 2.05, 3.3, 4.1], r: 0.33, axles: [0.92, 3.72] });
const suv = () => auto({ len: 4.75, w: 1.9, nose: 0.92, belt: 1.08, roof: 1.68, tail: 1.05, glass: [1.2, 1.85, 4.0, 4.55], r: 0.37, axles: [0.92, 3.72] });
const van = () => auto({ len: 6.2, w: 2.02, nose: 1.0, belt: 1.25, roof: 2.6, tail: 1.25, glass: [0.72, 1.6, 6.1, 6.17], box: 1, r: 0.37, axles: [1.0, 4.9] });

export const MODELS = {
  sedan, suv, van,
  bike, kiosk,
  bus: () => bus40(false), nova: () => bus40(true), articA: articFront, articB: articRear, kcar: () => kcar(false), kcar2: () => kcar(true), pcc, m4, b4, n5,
  sl5: silverliner5, sl4: silverliner4, acsSepta: () => acs64(false), acsAmtrak: () => acs64(true), coach: () => coach("septa"), amfleet: () => coach("amfleet"), acelaPower: () => acela(true), acelaCoach: () => acela(false),
  patco, njtCoach: () => coach("njt"), river,
  airliner: () => jet({ len: 37.6, span: 34.1, r: 1.98, wingZ: 12.5, c0: 7, c1: 1.6, sweep: 7.6, tailT: false, engines: "wing", er: 1.05 }),
  widebody: () => jet({ len: 63, span: 60, r: 2.85, wingZ: 20, c0: 12, c1: 2.4, sweep: 14.5, tailT: false, engines: "wing", er: 1.6 }),
  ejet: () => jet({ len: 31.7, span: 27.4, r: 1.6, wingZ: 10.6, c0: 5.6, c1: 1.3, sweep: 5.8, tailT: false, engines: "wing", er: 0.8 }),
  rjet: () => jet({ len: 29.9, span: 20.5, r: 1.2, wingZ: 13, c0: 4.4, c1: 1.2, sweep: 3.8, tailT: true, engines: "rear", er: 0.68 }),
  prop, heli: () => heli(true), heliPolice: () => heli(false),
} satisfies Record<string, () => Model>;
export type ModelName = keyof typeof MODELS;
