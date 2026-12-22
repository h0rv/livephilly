import { Color, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import type { Region } from "./region";

export type Leg = { flight: string; from: string; to: string; gate: string; status: string };
const plain = (s: string) => s.replace(/[^A-Z0-9]/gi, "").toUpperCase();

export class Airport {
  legs = new Map<string, Leg>();
  arrivals: string[] = [];
  departures: string[] = [];
  readonly group = new Group();
  private strips: { ends: [string, string]; glow: Mesh<PlaneGeometry, MeshBasicMaterial> }[] = [];

  constructor(runways: Region["runways"]) {
    for (const r of runways) {
      const [x0, z0, x1, z1] = r.p, length = Math.hypot(x1 - x0, z1 - z0);
      const strip = (w: number, y: number, color: string) => {
        const m = new Mesh(new PlaneGeometry(w, length).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
        m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
        m.rotation.y = Math.atan2(x1 - x0, z1 - z0);
        this.group.add(m);
        return m;
      };
      strip(r.w, 1, "#2c3036");
      this.strips.push({ ends: r.ends, glow: strip(3, 1.4, "#e8e4d6") });
    }
  }

  async pollRunways() {
    const r = await fetch("https://atis.info/api/KPHL");
    if (!r.ok) throw new Error(`ATIS ${r.status}`);
    const list = (await r.json()) as { type: string; datis: string }[];
    const read = (type: string, from: RegExp) => {
      const text = list.find((d) => d.type === type || d.type === "combined")?.datis.split("NOTAMS")[0]?.split(from).slice(1).join(" ") ?? "";
      return [...new Set([...text.matchAll(/\b(\d{1,2}[LRC]?)\b/g)].map((m) => m[1]!).filter((n) => this.strips.some((s) => s.ends.some((e) => e.replace(/^0/, "") === n.replace(/^0/, "")))))];
    };
    this.arrivals = read("arr", /ARRIVALS EXPECT|APCH IN USE|EXPECT/);
    this.departures = read("dep", /DEPG|DEPARTURES|DEPTG/);
    const uses = (ends: string[], list2: string[]) => ends.some((e) => list2.some((n) => n.replace(/^0/, "") === e.replace(/^0/, "")));
    for (const s of this.strips) s.glow.material.color.copy(new Color(uses(s.ends, this.arrivals) ? "#59d38c" : uses(s.ends, this.departures) ? "#f2c14e" : "#8a8d90"));
  }

  async pollBoard() {
    const r = await fetch("/api/phl");
    if (!r.ok) throw new Error(`PHL board ${r.status}`);
    const doc = new DOMParser().parseFromString(await r.text(), "text/xml");
    if (doc.querySelector("parsererror")) throw new Error("PHL board is not valid XML");
    const get = (e: Element, name: string) => e.getElementsByTagNameNS("*", name)[0]?.textContent?.trim() ?? "";
    const best = new Map<string, { leg: Leg; score: number }>(), now = Date.now();
    for (const e of doc.getElementsByTagNameNS("*", "FlightLeg")) {
      const reg = plain(get(e, "Registration")), status = get(e, "InternalStatus"), to = get(e, "ArrivalAirport");
      const times = new Map([...e.getElementsByTagNameNS("*", "OperationTime")].map((t) => [`${t.getAttribute("OperationQualifier")}${t.getAttribute("TimeType")}`, Date.parse(t.textContent ?? "")]));
      const arriving = to === "PHL", at = ["ACT", "EST", "SCT"].map((k) => times.get(`${arriving ? "ONB" : "OFB"}${k}`)).find((t) => t !== undefined && !Number.isNaN(t));
      if (!reg || at === undefined || (arriving && status === "ONB") || (!arriving && status !== "OFF")) continue;
      const score = arriving ? at - now : now - at;
      if (score < -30 * 6e4 || score > 6 * 36e5 || score >= (best.get(reg)?.score ?? Infinity)) continue;
      best.set(reg, { score, leg: { flight: `${get(e, "Airline")} ${get(e, "FlightNumber")}`, from: get(e, "DepartureAirport"), to, gate: get(e, "PassengerGate"), status } });
    }
    this.legs = new Map([...best].map(([reg, b]) => [reg, b.leg]));
  }
  leg(registration: string | undefined) { return registration ? this.legs.get(plain(registration)) : undefined; }
}
