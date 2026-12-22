export type Conditions = { flow: number | null; riverTempF: number | null; tideFt: number | null; tideTurn: { type: "high" | "low"; at: Date } | null; rising: boolean | null; rowing: string | null; alerts: string[] };
export const conditions: Conditions = { flow: null, riverTempF: null, tideFt: null, tideTurn: null, rising: null, rowing: null, alerts: [] };

const json = async <T>(url: string): Promise<T> => { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`); return r.json() as Promise<T>; };

export async function pollRiver() {
  const d = await json<{ features: { properties: { parameter_code: string; value: string; time: string } }[] }>("https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items?monitoring_location_id=USGS-01474500&f=json");
  const read = (code: string) => {
    const p = d.features.map((f) => f.properties).filter((x) => x.parameter_code === code && Date.now() - Date.parse(x.time) < 6 * 36e5).sort((a, b) => Date.parse(b.time) - Date.parse(a.time))[0];
    return p ? +p.value : null;
  };
  const c = read("00010");
  conditions.flow = read("00060");
  conditions.riverTempF = c === null ? null : c * 1.8 + 32;
  conditions.rowing = conditions.flow === null ? null : conditions.flow > 18000 ? "River too high for rowing" : conditions.flow > 8000 ? "High water: novice rowers cautioned" : null;
}

export async function pollTide() {
  const base = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=8545240&datum=MLLW&units=english&time_zone=gmt&format=json";
  const day = (t: number) => new Date(t).toISOString().slice(0, 10).replaceAll("-", "");
  const [level, turns] = await Promise.all([
    json<{ data?: { v: string }[] }>(`${base}&product=water_level&date=latest`),
    json<{ predictions?: { t: string; type: "H" | "L" }[] }>(`${base}&product=predictions&interval=hilo&begin_date=${day(Date.now())}&range=48`),
  ]);
  const next = turns.predictions?.map((p) => ({ type: p.type === "H" ? ("high" as const) : ("low" as const), at: new Date(`${p.t.replace(" ", "T")}Z`) })).find((p) => p.at.getTime() > Date.now());
  conditions.tideFt = level.data?.[0] ? +level.data[0].v : null;
  conditions.tideTurn = next ?? null;
  conditions.rising = next ? next.type === "high" : null;
}

export async function pollAlerts() {
  const d = await json<{ features: { properties: { headline: string | null; event: string } }[] }>("https://api.weather.gov/alerts/active?point=39.9526,-75.1652");
  conditions.alerts = d.features.map((f) => { const p = f.properties, until = / until (\w+ \d+) at (\d+):(\d+) ?([AP]M)/.exec(p.headline ?? ""); return until ? `${p.event} until ${until[1]}, ${until[2]}${until[3] === "00" ? "" : `:${until[3]}`} ${until[4]}` : p.event; });
}
