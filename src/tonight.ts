import { AdditiveBlending, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, ShaderMaterial, type Camera, type Scene } from "three";
import { toXZ } from "./live";

type Team = { id: string; name: string; path: string; color: string; college?: true };
type Side = { name: string; short: string; score: string | null };
type Game = { id: string; team: Team; start: number; timed: boolean; venue: string; city: string; state: "pre" | "in" | "post"; detail: string; called: boolean; home: Side; away: Side };
type Show = { id: string; name: string; start: number; venue: string; at: [number, number] | null };
type Loaded<T> = { state: "wait" | "ok" | "fail"; data: T };
type Host = { scene: Scene; camera: Camera; flyTo: (at: [number, number], from: [number, number, number]) => void; cheer: (at: [number, number], color: string) => void };

const TEAMS: Team[] = [
  { id: "phi", name: "Flyers", path: "hockey/nhl", color: "#f7681c" },
  { id: "phi", name: "76ers", path: "basketball/nba", color: "#2f7fe0" },
  { id: "phi", name: "Eagles", path: "football/nfl", color: "#1fa08a" },
  { id: "phi", name: "Phillies", path: "baseball/mlb", color: "#e8334a" },
  { id: "10739", name: "Union", path: "soccer/usa.1", color: "#c8a45c" },
  { id: "218", name: "Temple", path: "basketball/mens-college-basketball", color: "#c43a56", college: true },
  { id: "219", name: "Penn", path: "basketball/mens-college-basketball", color: "#4577c9", college: true },
  { id: "2182", name: "Drexel", path: "basketball/mens-college-basketball", color: "#e0b23a", college: true },
  { id: "2325", name: "La Salle", path: "basketball/mens-college-basketball", color: "#d9b53f", college: true },
  { id: "2603", name: "Saint Joseph's", path: "basketball/mens-college-basketball", color: "#c23a4a", college: true },
];
const VENUES: Record<string, [number, number]> = {
  "Citizens Bank Park": [-75.1665, 39.9058],
  "Lincoln Financial Field": [-75.1675, 39.9008],
  "Xfinity Mobile Arena": [-75.172, 39.9012],
  "The Palestra": [-75.1885, 39.9514],
  "Daskalakis Athletic Center": [-75.1904, 39.9561],
  "Liacouras Center": [-75.1588, 39.9798],
};
const ESPN = "https://site.api.espn.com/apis/site/v2/sports";
const CLOSURES = "https://services.arcgis.com/fLeGjb7u4uXqeF9q/arcgis/rest/services/LaneClosure_Master/FeatureServer/0/query";
const ZONE = "America/New_York", HOUR = 36e5;
const TM_KEY = import.meta.env.VITE_TICKETMASTER_KEY as string | undefined;

const dayKey = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: ZONE });
const clock = (t: number) => new Date(t).toLocaleTimeString("en-US", { timeZone: ZONE, hour: "numeric", minute: "2-digit" });

async function json<T>(url: string): Promise<T> {
  const r = await fetch(url, { signal: AbortSignal.timeout(20e3) });
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url, location.href).pathname}`);
  return r.json() as Promise<T>;
}

type RawSide = { homeAway: string; score?: string | { displayValue: string }; team: { id: string; displayName: string; shortDisplayName?: string; abbreviation?: string } };
type RawStatus = { type: { name: string; state: "pre" | "in" | "post"; shortDetail: string } };
type RawEvent = { id: string; date: string; status?: RawStatus; competitions: { status?: RawStatus; timeValid?: boolean; venue?: { fullName: string; address?: { city?: string } }; competitors: RawSide[] }[] };

const side = (s: RawSide | undefined): Side => ({
  name: s?.team.displayName ?? "To be decided",
  short: s?.team.shortDisplayName ?? s?.team.abbreviation ?? "TBD",
  score: s?.score === undefined ? null : typeof s.score === "string" ? s.score : s.score.displayValue,
});

async function schedule(team: Team): Promise<Game[]> {
  const d = await json<{ team: { id: string }; events: RawEvent[] }>(`${ESPN}/${team.path}/teams/${team.id}/schedule`);
  return d.events.flatMap((e) => {
    const c = e.competitions[0], home = c?.competitors.find((s) => s.homeAway === "home"), status = c?.status ?? e.status;
    const city = c?.venue?.address?.city ?? "";
    if (!c || !status || home?.team.id !== d.team.id || (city !== "Philadelphia" && team.name !== "Union")) return [];
    return [{ id: e.id, team, start: Date.parse(e.date), timed: c.timeValid !== false, venue: c.venue?.fullName ?? "Venue not listed", city, ...standing(status), home: side(home), away: side(c.competitors.find((s) => s.homeAway === "away")) }];
  });
}
const standing = (s: RawStatus) => ({ state: s.type.state, detail: s.type.shortDetail, called: /POSTPONED|CANCELED|SUSPENDED/.test(s.type.name) });

const fullToday = (today: string) => `effectivedate <= DATE '${today}' AND expirationdate >= DATE '${today}' AND occupancytype = 'Full Closure'`;

async function shows(today: string): Promise<Show[]> {
  if (!TM_KEY) return [];
  const start = new Date(Date.now() - 3 * HOUR).toISOString().slice(0, 19), end = new Date(Date.now() + 24 * HOUR).toISOString().slice(0, 19);
  const p = new URLSearchParams({ apikey: TM_KEY, city: "Philadelphia", stateCode: "PA", countryCode: "US", startDateTime: `${start}Z`, endDateTime: `${end}Z`, sort: "date,asc", size: "60" });
  type Raw = { id: string; name: string; dates: { start: { dateTime?: string }; status?: { code: string } }; classifications?: { segment?: { name: string } }[]; _embedded?: { venues?: { name: string; location?: { longitude: string; latitude: string } }[] } };
  const d = await json<{ _embedded?: { events: Raw[] } }>(`https://app.ticketmaster.com/discovery/v2/events.json?${p}`);
  return (d._embedded?.events ?? []).flatMap((e) => {
    const t = Date.parse(e.dates.start.dateTime ?? ""), v = e._embedded?.venues?.[0];
    if (!v || Number.isNaN(t) || dayKey(t) !== today || e.classifications?.[0]?.segment?.name === "Sports" || /cancel|postpone/.test(e.dates.status?.code ?? "")) return [];
    return [{ id: e.id, name: e.name, start: t, venue: v.name, at: v.location ? [+v.location.longitude, +v.location.latitude] as [number, number] : null }];
  });
}

const listeners = new Set<(venue: string, color: string | null) => void>();
const lit = new Map<string, string>();
export function onVenue(cb: (venue: string, color: string | null) => void) {
  listeners.add(cb);
  for (const [v, c] of lit) cb(v, c);
  return () => { listeners.delete(cb); };
}

function repeat(ms: () => number, f: () => Promise<void>) {
  let fails = 0;
  const run = async () => {
    if (document.hidden) { setTimeout(run, 15e3); return; }
    try { await f(); fails = 0; } catch (e) { fails++; console.warn("tonight", e); }
    setTimeout(run, fails ? Math.min(HOUR, 6e4 * 2 ** (fails - 1)) : ms());
  };
  void run();
}

function beacon(color: string) {
  const g = new CylinderGeometry(26, 26, 1, 40, 1, true).translate(0, 0.5, 0);
  const m = new Mesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uC: { value: new Color(color) }, uA: { value: 0.3 } },
    vertexShader: `varying float vY; varying vec3 vN,vV; void main(){ vY=position.y; vec4 v=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-v.xyz); gl_Position=projectionMatrix*v; }`,
    fragmentShader: `uniform vec3 uC; uniform float uA; varying float vY; varying vec3 vN,vV; void main(){ float e=pow(clamp(abs(dot(normalize(vN),normalize(vV))),.001,1.),1.6); gl_FragColor=vec4(uC*e*pow(clamp(1.-vY,.0001,1.),1.7)*uA*2.,1.); }`,
  }));
  m.renderOrder = 7; m.frustumCulled = false;
  return m;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };

export function initTonight(host: Host) {
  const games = new Map<Team, Loaded<Game[]>>(TEAMS.map((t) => [t, { state: "wait", data: [] }]));
  let gigs: Loaded<Show[]> = { state: "wait", data: [] };
  const beacons = new Map<string, ReturnType<typeof beacon>>(), group = new Group();
  host.scene.add(group);
  let streets: Mesh | null = null, streetsOn = false, drawn = "";
  const root = document.getElementById("tonight")!;

  const today = () => {
    const now = Date.now(), k = dayKey(now);
    return [...games.values()].flatMap((g) => g.data).filter((g) => dayKey(g.start) === k || (g.state === "in" && now - g.start < 7 * HOUR)).sort((a, b) => a.start - b.start);
  };
  const active = (g: Game) => !g.called && g.state !== "post";

  function when(g: Game) {
    if (g.called || g.state === "in") return g.detail;
    if (g.state === "post") return g.detail.startsWith("Final") ? g.detail : "Final";
    if (!g.timed) return "Time not set";
    const m = Math.ceil((g.start - Date.now()) / 6e4);
    return m <= 0 ? "Starting" : m < 60 ? `In ${m} min` : `In ${Math.floor(m / 60)} hr ${m % 60} min`;
  }
  const visit = (at: [number, number]) => host.flyTo(at, [430, 330, 560]);

  function chip(name: string, note: string, color: string, live: boolean, at: [number, number] | null | undefined) {
    const b = el("button"), dot = el("i"); dot.style.background = color;
    b.append(dot, el("span", name), el("small", note, live ? "live" : "")); b.disabled = !at;
    if (at) { b.title = `Go to ${name}`; b.onclick = () => visit(at); }
    return b;
  }
  function render() {
    const list = today(), shows = gigs.data.filter((s) => s.start > Date.now() - 2 * HOUR), sig = JSON.stringify([Math.floor(Date.now() / 6e4), list, shows]);
    if (sig === drawn) return;
    drawn = sig;
    const score = (g: Game) => g.state === "pre" || g.called ? `${g.away.short} at ${g.home.short}` : `${g.away.short} ${g.away.score ?? ""}, ${g.home.short} ${g.home.score ?? ""}`;
    const chips = [...list.map((g) => chip(score(g), when(g), g.team.color, g.state === "in", VENUES[g.venue])), ...shows.map((s) => chip(s.name, clock(s.start), "#f2bf4b", false, s.at))].slice(0, 3);
    root.replaceChildren(...chips); root.hidden = !chips.length;
    light(list);
  }

  function light(list: Game[]) {
    const want = new Map<string, string>();
    for (const g of list) if (active(g) && !want.has(g.venue)) want.set(g.venue, g.team.color);
    for (const [v, c] of [...lit]) if (want.get(v) !== c) {
      lit.delete(v); const b = beacons.get(v);
      if (b) { group.remove(b); b.geometry.dispose(); b.material.dispose(); beacons.delete(v); }
      if (!want.has(v)) for (const cb of listeners) cb(v, null);
    }
    for (const [v, c] of want) {
      if (lit.has(v)) continue;
      lit.set(v, c); for (const cb of listeners) cb(v, c);
      const at = VENUES[v];
      if (at) { const b = beacon(c), [x, z] = toXZ(...at); b.position.set(x, 20, z); beacons.set(v, b); group.add(b); }
    }
  }

  async function showStreets() {
    streetsOn = !streetsOn; let failed = false;
    if (streetsOn && !streets) try {
      const p: number[] = [];
      for (let offset = 0, more = true; more; offset += 2000) {
        const q = new URLSearchParams({ where: fullToday(dayKey(Date.now())), outFields: "objectid", orderByFields: "objectid", outSR: "4326", geometry: "-75.215,39.895,-75.125,39.985", geometryType: "esriGeometryEnvelope", inSR: "4326", resultOffset: String(offset), f: "json" });
        const d = await json<{ error?: { message: string }; exceededTransferLimit?: boolean; features: { geometry?: { paths: [number, number][][] } }[] }>(`${CLOSURES}?${q}`);
        if (d.error) throw new Error(d.error.message);
        for (const f of d.features) for (const path of f.geometry?.paths ?? []) for (let i = 0; i + 1 < path.length; i++) {
          const [x0, z0] = toXZ(...path[i]!), [x1, z1] = toXZ(...path[i + 1]!), l = Math.hypot(x1 - x0, z1 - z0) || 1, nx = (-(z1 - z0) / l) * 4, nz = ((x1 - x0) / l) * 4;
          p.push(x0 + nx, 1.2, z0 + nz, x1 + nx, 1.2, z1 + nz, x1 - nx, 1.2, z1 - nz, x0 + nx, 1.2, z0 + nz, x1 - nx, 1.2, z1 - nz, x0 - nx, 1.2, z0 - nz);
        }
        more = d.exceededTransferLimit === true;
      }
      const g = new BufferGeometry(); g.setAttribute("position", new Float32BufferAttribute(p, 3));
      streets = new Mesh(g, new MeshBasicMaterial({ color: "#ff5a3c", transparent: true, opacity: 0.8, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9 }));
      streets.renderOrder = 4; host.scene.add(streets);
    } catch (e) { console.warn("tonight", e); streetsOn = false; failed = true; }
    if (streets) streets.visible = streetsOn;
    return failed ? "failed" : streetsOn ? "on" : "off";
  }

  TEAMS.forEach((t, i) => setTimeout(() => repeat(() => 3 * HOUR, async () => {
    try { games.set(t, { state: "ok", data: await schedule(t) }); } catch (e) { const g = games.get(t)!; if (!g.data.length) games.set(t, { state: "fail", data: [] }); throw e; } finally { render(); }
  }), i * 120));

  const playing = () => today().filter((g) => !g.called && g.state !== "post" && g.start - Date.now() < 15 * 6e4);
  repeat(() => (playing().length ? 3e4 : 6e4), async () => {
    const need = new Set(playing().map((g) => `${g.team.path}|${dayKey(g.start).replaceAll("-", "")}`));
    for (const n of need) {
      const [path, d] = n.split("|"), r = await json<{ events: RawEvent[] }>(`${ESPN}/${path}/scoreboard?dates=${d}${path!.includes("college") ? "&groups=50&limit=400" : ""}`);
      const fresh = new Map(r.events.map((e) => [e.id, e]));
      for (const l of games.values()) for (const g of l.data) {
        const e = fresh.get(g.id), c = e?.competitions[0], s = c?.status ?? e?.status;
        if (!c || !s) continue;
        const before = { score: +(g.home.score ?? NaN), state: g.state };
        Object.assign(g, standing(s), { start: Date.parse(e!.date), home: side(c.competitors.find((x) => x.homeAway === "home")), away: side(c.competitors.find((x) => x.homeAway === "away")) });
        const at = VENUES[g.venue], ours = +(g.home.score ?? NaN), won = before.state === "in" && g.state === "post" && ours > +(g.away.score ?? NaN);
        if (at && !g.called && (won || (before.state === "in" && ours > before.score && !g.team.path.startsWith("basketball")))) host.cheer(at, g.team.color);
      }
    }
    render();
  });
  if (TM_KEY) repeat(() => HOUR, async () => { try { gigs = { state: "ok", data: await shows(dayKey(Date.now())) }; } catch (e) { gigs = { state: "fail", data: [] }; throw e; } finally { render(); } });
  setInterval(render, 5e3);
  render();

  const step = () => {
    for (const b of beacons.values()) {
      const d = host.camera.position.distanceTo(b.position), w = Math.min(2.6, Math.max(0.55, d / 3200));
      b.scale.set(w, Math.min(620, Math.max(170, d * 0.17)), w);
      b.material.uniforms.uA!.value = Math.min(0.5, 0.12 + d / 9000);
    }
  };
  return Object.assign(step, { streets: showStreets });
}
