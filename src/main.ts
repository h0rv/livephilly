import "@fontsource-variable/archivo/wdth.css";
import "./style.css";
import { photoCity } from "./photo";
import { compact, safeMode } from "./device";
import { headlights } from "./headlights";
import { intro } from "./intro";
import { loadTraffic, type Traffic } from "./traffic";
const root = import.meta.env.BASE_URL;
import * as THREE from "three";
import { MapControls } from "three/addons/controls/MapControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { Fleet, height, KINDS } from "./fleet";
import type { GeoResult } from "./geo.worker";
import { Live, loadRoads, pose, loadRoutes, Subway, toXZ, type Kind, under } from "./live";
import { U } from "./materials";
import overviewUrl from "./overview.webp";
import { initTonight } from "./tonight";
import { Airport } from "./airport";
import { lift, loadGround } from "./ground";
import { bakeCityMap, CITYMAP_GLSL } from "./citymap";
import { createShips, type ShipItem } from "./ships";
import { dots } from "./dots";
import { navigation } from "./navigate";
import { gradePass } from "./grade";
import { conditions, pollAlerts, pollRiver, pollTide } from "./conditions";
import { RegionTimetable, type Region } from "./region";
import { buildings, type Building } from "./buildings";
import { fireworks } from "./fireworks";
import { minimap } from "./minimap";
import { search } from "./search";
import { STATIONS } from "./stations";
import { tv } from "./tv";
import { AtmospherePass, createSky, moonDir, sunDir } from "./sky";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const q = new URLSearchParams(location.search);
const canvas = $<HTMLCanvasElement>("scene");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
const phone = matchMedia("(max-width: 760px), (pointer: coarse) and (max-height: 500px)");
const pixelBudget = safeMode ? 450_000 : compact ? 1_350_000 : 3_500_000;
const maxRatio = () => Math.min(devicePixelRatio, safeMode ? 1 : 2, Math.sqrt(pixelBudget / (innerWidth * innerHeight)));
let ratio = compact ? maxRatio() : Math.min(1.5, maxRatio());
renderer.setPixelRatio(ratio);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 1, 5, 40000);
const controls = new MapControls(camera, canvas);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, maxPolarAngle: 1.52, minDistance: 90, maxDistance: 8000, zoomToCursor: true });

const sky = createSky(renderer);
scene.add(sky.mesh);
U.uSkyLut.value = sky.atmosphere.texture; U.uEnv.value = sky.env;
const sun = new THREE.DirectionalLight(0xffffff, 3);
const hemi = new THREE.HemisphereLight(0xffffff, 0x555555, 1);
scene.add(sun, sun.target, hemi);

const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: compact ? 0 : 4, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) });
const composer = new EffectComposer(renderer, target);
// Atmosphere and grade swap buffers twice. Only the scene needs MSAA and depth.
composer.writeBuffer.samples = 0;
composer.writeBuffer.depthTexture = null;
composer.writeBuffer.depthBuffer = false;
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.55, 0.9);
composer.addPass(new RenderPass(scene, camera));
const atmo = new AtmospherePass(camera, sky, U.uFogD);
composer.addPass(atmo);
if (!compact) composer.addPass(bloom);
composer.addPass(gradePass());
let station: ReturnType<typeof tv> | null = null;
function shift() {
  const wide = innerWidth > innerHeight;
  camera.setViewOffset(innerWidth, innerHeight, wide ? -innerWidth * 0.22 : 0, wide ? 0 : innerHeight * 0.24, innerWidth, innerHeight);
}
function resize() {
  ratio = compact ? maxRatio() : Math.min(ratio, maxRatio());
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(ratio);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  if (station?.on) shift(); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);

const PLACES: Record<string, { label: string; at: [number, number]; y: number; from: [number, number, number] }> = {
  skyline: { label: "Skyline", at: [-75.1662, 39.9535], y: 70, from: [1500, 620, 2100] },
  cityhall: { label: "City Hall", at: [-75.1636, 39.9526], y: 80, from: [180, 170, 520] },
  bridge: { label: "Ben Franklin Bridge", at: [-75.1385, 39.9532], y: 50, from: [1150, 210, 560] },
  parkway: { label: "The Parkway", at: [-75.1745, 39.9605], y: 20, from: [-980, 420, -900] },
  rowhouses: { label: "South Philly rows", at: [-75.1625, 39.931], y: 6, from: [170, 150, 330] },
  station: { label: "30th Street", at: [-75.1815, 39.9555], y: 20, from: [-620, 300, 520] },
  stadiums: { label: "Stadiums", at: [-75.1685, 39.9035], y: 10, from: [700, 520, 900] },
};
const cam = q.get("cam")?.split(",").map(Number);
if (cam?.length === 6 && cam.every(Number.isFinite)) PLACES.cam = { label: "", at: [cam[0]!, cam[1]!], y: cam[2]!, from: [cam[3]!, cam[4]!, cam[5]!] };
function viewpoint(name: string) {
  const p = PLACES[name] ?? PLACES.skyline!, [x, z] = toXZ(...p.at), t = new THREE.Vector3(x, p.y, z);
  return { t, c: t.clone().add(new THREE.Vector3(...p.from)) };
}
let flight: { t0: number; ms: number; c0: THREE.Vector3; g0: THREE.Vector3; c1: THREE.Vector3; g1: THREE.Vector3 } | null = null;
let follow: string | null = null;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
function fly(name: string, ms = 2600) {
  follow = null;
  const { t, c } = viewpoint(name);
  if (calm || ms === 0) { controls.target.copy(t); camera.position.copy(c); return; }
  flight = { t0: performance.now(), ms, c0: camera.position.clone(), g0: controls.target.clone(), c1: c, g1: t };
}
fly(q.get("view") ?? "skyline", 0);
canvas.addEventListener("pointerdown", () => { flight = null; });
const opening = intro(camera, controls, calm || safeMode || !!q.get("tv") || !!q.get("ride") || !!q.get("fireworks"));

type Wx = "live" | "clear" | "cloud" | "rain" | "snow" | "fog";
let wxOk = false;
const live0 = { cloud: 0.25, rain: 0, snow: 0, fog: 0, text: "", wind: 3, temp: 50, cover: 0 };
let wxMode = (q.get("wx") as Wx | null) ?? "live";
const PRESET: Record<Exclude<Wx, "live">, typeof live0> = {
  clear: { ...live0, cloud: 0.08 }, cloud: { ...live0, cloud: 0.92 }, rain: { ...live0, cloud: 1, rain: 1, fog: 0.35 }, snow: { ...live0, cloud: 0.95, snow: 1, cover: 1, fog: 0.4 }, fog: { ...live0, cloud: 0.8, fog: 1 },
};
const wx = () => (wxMode === "live" ? live0 : PRESET[wxMode]);
const CODE: [number, string][] = [[0, "clear"], [1, "mostly clear"], [2, "partly cloudy"], [3, "overcast"], [48, "fog"], [57, "drizzle"], [67, "rain"], [77, "snow"], [82, "showers"], [86, "snow showers"], [99, "thunderstorm"]];
async function pollWeather() {
  const d = await (await fetch("https://api.open-meteo.com/v1/forecast?latitude=39.95&longitude=-75.16&temperature_unit=fahrenheit&wind_speed_unit=mph&current=temperature_2m,cloud_cover,rain,showers,snowfall,snow_depth,visibility,wind_speed_10m,weather_code")).json() as { current: Record<string, number> };
  const c = d.current, code = c.weather_code!;
  Object.assign(live0, { cloud: c.cloud_cover! / 100, rain: Math.min(1, (c.rain! + c.showers!) / 1.2), snow: Math.min(1, c.snowfall! / 0.4), cover: c.snow_depth! > 0.02 ? 1 : 0, fog: Math.max(0, 1 - c.visibility! / 12000), wind: c.wind_speed_10m!, temp: c.temperature_2m!, text: CODE.find(([k]) => code <= k)?.[1] ?? "" });
  wxOk = true;
}

let offset = q.get("t") ? new Date(q.get("t")!).getTime() - Date.now() : 0;
let wall = Date.now();
const now = () => new Date(wall + offset);
const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
function philly(d: Date) {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, +x.value])) as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
  const noon = Date.UTC(p.year, p.month - 1, p.day);
  return { ...p, doy: Math.floor((noon - Date.UTC(p.year, 0, 1)) / 864e5), dow: new Date(noon).getUTCDay(), key: `${p.year}${String(p.month).padStart(2, "0")}${String(p.day).padStart(2, "0")}`, sec: p.hour * 3600 + p.minute * 60 + p.second };
}

let sunDay = "", sunTimes: [number, number] = [0, 0];
function sunriseSunset(t: Date, p: ReturnType<typeof philly>) {
  if (sunDay === p.key) return sunTimes;
  const start = t.getTime() - p.sec * 1000, up = (m: number) => sunDir(new Date(start + m * 6e4)).y > Math.sin((-0.833 * Math.PI) / 180);
  let rise = 0, set = 0;
  for (let m = 1; m < 1440; m++) { if (up(m) && !up(m - 1)) rise = m; if (!up(m) && up(m - 1)) set = m; }
  sunDay = p.key; sunTimes = [start + rise * 6e4, start + set * 6e4];
  return sunTimes;
}
const clockOf = (t: Date | number) => new Date(t).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

const bump = (x: number, a: number, b: number, c: number, d: number) => THREE.MathUtils.smoothstep(x, a, b) * (1 - THREE.MathUtils.smoothstep(x, c, d));
const sunV = new THREE.Vector3();

const ss = THREE.MathUtils.smoothstep;

function light() {
  const t = now(), p = philly(t), w = wx();
  sunV.copy(sunDir(t));
  const moon = moonDir(t), alt = THREE.MathUtils.radToDeg(Math.asin(sunV.y)), phase = 0.5 - 0.5 * sunV.dot(moon), night = 1 - ss(alt, -9, -1);
  if (sky.setState({ sun: sunV, moon, cloud: w.cloud, fog: w.fog, night, glow: p.hour >= 5 && p.hour < 23 ? 1 : 0.7 })) scene.environment = sky.environment;
  const { zenith: zen, horizon: hor, mean, sunColor: tint } = sky.atmosphere;
  const day = ss(alt, -1.5, 8), moonLit = night * phase * Math.max(0, moon.y) * (1 - w.cloud), sunUp = alt > -1.2;
  sun.color.copy(sunUp ? tint : new THREE.Color("#9db8e8"));
  sun.intensity = sunUp ? (0.4 + 0.6 * day) * ss(alt, -1.2, 1.5) * 5 * (1 - 0.94 * ss(w.cloud, 0.3, 1)) * (1 - 0.8 * w.fog) : moonLit * 0.55;
  const level = Math.max(mean.r, mean.g, mean.b, 1e-4);
  hemi.color.copy(mean).multiplyScalar(1 / level).lerp(new THREE.Color("#ffffff"), 0.5);
  hemi.groundColor.copy(hor).multiplyScalar(1 / Math.max(hor.r, hor.g, hor.b, 1e-4)).lerp(new THREE.Color("#8d8375"), 0.5).multiplyScalar(0.7);
  hemi.intensity = 0.45 + 6.6 * level ** 0.85 * (1 + 0.55 * ss(w.cloud, 0.4, 1));
  renderer.toneMappingExposure = 1.0 + night * 0.35;
  atmo.uniforms.uAO.value = 0.25;
  U.uNight.value = ss(-alt, 0, 7); U.uSkyCol.value.copy(hor).lerp(zen, 0.45); U.uSunDir.value.copy(sunV); U.uSunCol.value.copy(tint).multiplyScalar(day * (1 - w.cloud * 0.9)); U.uSunAz.value.copy(sky.uniforms.uSunAz.value); U.uWind.value.z = w.wind;
  const hr = p.hour + p.minute / 60;
  U.uLit.value = hr < 5 ? 0.28 - 0.2 * ss(hr, 0, 2.5) : hr < 9 ? 0.08 + 0.55 * ss(hr, 5, 7) : hr < 22 ? 0.9 : 0.9 - 0.62 * ss(hr, 22, 24);
  U.uSnow.value = w.cover; U.uWet.value = w.rain;
  const d = p.doy;
  U.uLeaf.value = bump(d, 92, 122, 304, 338); U.uFall.value = ss(d, 278, 312); U.uBloom.value = bump(d, 84, 95, 106, 118); U.uGinkgo.value = bump(d, 300, 314, 328, 336);
  U.uFogCol.value.copy(hor); U.uFogD.value = 0.000055 + w.fog * 0.00042;
  bloom.strength = 0.12 + night * 0.46; bloom.threshold = 1.15 - night * 0.4;

  $("clock").textContent = t.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  $("day").textContent = t.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
  if (document.activeElement !== $("hour")) $<HTMLInputElement>("hour").value = String(Math.floor(p.sec / 60));
  if (document.activeElement !== $("doy")) $<HTMLInputElement>("doy").value = String(p.doy);
  const [rise, set] = sunriseSunset(t, p), ms = t.getTime(), away = offset !== 0 || wxMode !== "live";
  const parts = [`${t.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" })}, ${clockOf(t)}`, wxMode !== "live" ? `${wxMode} (chosen)` : wxOk ? `${Math.round(live0.temp)}°F, ${live0.text}` : "weather unavailable", ms < rise ? `sunrise ${clockOf(rise)}` : `sunset ${clockOf(set)}`];
  if (phone.matches) parts.splice(0, parts.length, clockOf(t), ...(wxMode !== "live" ? [wxMode] : wxOk ? [`${Math.round(live0.temp)}°F`] : []));
  if (away) parts.unshift("Not live"); $("back").hidden = !away;
  if (!loaded || opening.on && opening.live < 1) parts.splice(0, parts.length, opening.text);
  $("now").textContent = parts.join(" · ");
}

let loaded = false;
async function bin(name: string) {
  const response = await fetch(`/data/${name}.bin`);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return response.arrayBuffer();
}

const fleet = new Fleet(scene);
type Layer = Kind | "bikes" | "lines" | "ships" | "cars" | "markers";
const on = new Map<Layer, boolean>();
on.set("markers", !compact);
for (const k of Object.keys(KINDS) as Kind[]) on.set(k, true);
on.set("bikes", true); on.set("lines", false); on.set("ships", true); on.set("cars", true);
const ships = createShips({ autoPoll: q.get("feeds") !== "off" }); scene.add(ships.group);
let afloat: ShipItem[] = [];

let live: Live | null = null, subway: Subway | null = null;
const P = new THREE.Vector3();

const lines = new THREE.Group(); scene.add(lines);
function addLines(l: Live) {
  for (const [id, r] of l.routes) {
    if (r.type === 3 || id === "B2" || id === "B3") continue;
    const p: number[] = [], w = r.type === 1 ? 5 : r.type === 0 ? 3 : 4;
    for (const path of r.paths.slice(0, r.type === 1 ? 2 : 1)) for (let i = 0; i + 1 < path.s.length; i++) {
      const [x0, z0, x1, z1] = [path.p[2 * i]!, path.p[2 * i + 1]!, path.p[2 * i + 2]!, path.p[2 * i + 3]!], d = Math.hypot(x1 - x0, z1 - z0) || 1, nx = (-(z1 - z0) / d) * w, nz = ((x1 - x0) / d) * w;
      if (Math.max(Math.abs(x0), Math.abs(z0)) > 9000) continue;
      const a = lift(x0, z0) + 2.5, b = lift(x1, z1) + 2.5;
      p.push(x0 + nx, a, z0 + nz, x1 + nx, b, z1 + nz, x1 - nx, b, z1 - nz, x0 + nx, a, z0 + nz, x1 - nx, b, z1 - nz, x0 - nx, a, z0 - nz);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    const under = r.type === 1, m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: r.type === 2 ? "#6b7f96" : r.color, transparent: true, opacity: under ? 0.6 : 0.4, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 }));
    m.renderOrder = 3; lines.add(m);
  }
}

let bikeTotal: number | null = null;
async function pollBikes() {
  const base = "https://gbfs.bcycle.com/bcycle_indego/";
  type A = { data: { stations: { station_id: string; lat: number; lon: number }[] } }; type B = { data: { stations: { station_id: string; num_bikes_available: number }[] } };
  const [a, b] = await Promise.all([fetch(`${base}station_information.json`).then((r) => r.json() as Promise<A>), fetch(`${base}station_status.json`).then((r) => r.json() as Promise<B>)]);
  const have = new Map(b.data.stations.map((s) => [s.station_id, s.num_bikes_available]));
  fleet.stations = a.data.stations.map((t) => { const [x, z] = toXZ(t.lon, t.lat); return { x, z, n: have.get(t.station_id) ?? 0 }; });
  bikeTotal = fleet.stations.reduce((n, t) => n + t.n, 0);
}

const COUNT = 9000, fall = new Float32Array(COUNT * 3).map(() => Math.random());
const fallG = new THREE.BufferGeometry(); fallG.setAttribute("position", new THREE.BufferAttribute(fall, 3));
const fallM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: U.uTime, uSnowing: { value: 0 }, uAmt: { value: 0 }, uC: U.uSkyCol, uR: { value: 260 } },
  vertexShader: `uniform float uT,uSnowing,uAmt,uR; varying float vA; void main(){ vec3 sp=uSnowing>.5?vec3(.03,-.05,.02):vec3(.05,-.75,.02); vec3 w=(position+sp*uT)*uR; if(uSnowing>.5) w.xz+=sin(uT*.8+position.yx*40.)*2.; vec3 p=mod(w-cameraPosition,uR)-uR*.5; vec4 v=viewMatrix*vec4(cameraPosition+p,1.); vA=step(fract(position.x*71.3),uAmt)*smoothstep(uR*.5,uR*.2,length(p)); gl_PointSize=clamp((uSnowing>.5?420.:900.)/-v.z,1.5,uSnowing>.5?9.:26.); gl_Position=projectionMatrix*v; }`,
  fragmentShader: `uniform float uSnowing; uniform vec3 uC; varying float vA; void main(){ vec2 p=gl_PointCoord-.5; float a=uSnowing>.5?smoothstep(.5,.2,length(p)):smoothstep(.045,.0,abs(p.x))*smoothstep(.5,.2,abs(p.y))*.45; gl_FragColor=vec4(uC*.8+.35,a*vA*.85); }` });
const fallP = new THREE.Points(fallG, fallM); fallP.frustumCulled = false; fallP.renderOrder = 20; scene.add(fallP);

// A single citywide photograph underneath the streamed meshes covers holes
// during cold starts, quick turns and network retries, including at night.
const overview = new THREE.TextureLoader().load(overviewUrl);
overview.colorSpace = THREE.SRGBColorSpace;
overview.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
const base = new THREE.Mesh(new THREE.PlaneGeometry(26000, 26000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
  uniforms: { uOverview: { value: overview }, uSunDir: U.uSunDir, uSkyCol: U.uSkyCol, uSunCol: U.uSunCol, uNight: U.uNight, uMap: U.uMap, uRivers: U.uRivers, uRise: U.uRise, uCenter: U.uCenter },
  vertexShader: `varying vec2 vUv,vAt;
    void main(){ vUv=uv; vAt=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `varying vec2 vUv,vAt; uniform vec2 uCenter; uniform float uRise;
    ${CITYMAP_GLSL} uniform sampler2D uOverview; uniform vec3 uSunDir,uSkyCol,uSunCol; uniform float uNight;
    void main(){
      vec3 c=texture2D(uOverview,vUv).rgb;
      vec3 light=mix(uSkyCol*1.25+uSunCol*max(0.,uSunDir.y),vec3(1.),smoothstep(.0,.42,uSunDir.y));
      c*=light+uNight*vec3(.30,.21,.15);
      if(uRise<2e4){ float water=smoothstep(.3,.7,riverAt(vAt)); vec3 dusk=mix(vec3(1.),vec3(.55,.52,.56),1.-smoothstep(.0,.3,uSunDir.y));
        vec3 plan=mix(mix(vec3(.64,.61,.55),vec3(.24,.40,.48),water)*dusk,mix(vec3(.020,.027,.040),vec3(.010,.040,.070),water),uNight); c=mix(c,plan,smoothstep(uRise-120.,uRise+40.,distance(vAt,uCenter))); }
      gl_FragColor=vec4(c,1.);
    }`,
}));
base.position.y = -30;
base.renderOrder = 100;
scene.add(base);

const NAMES: [string, number, number, number, number][] = [
  ["City Hall", -75.1636, 39.9526, 185, 1], ["Comcast Technology Center", -75.1707, 39.9551, 355, 1], ["One Liberty Place", -75.1681, 39.9525, 300, 2], ["Art Museum", -75.181, 39.9656, 45, 1], ["30th Street Station", -75.1818, 39.9557, 50, 1],
  ["Rittenhouse Square", -75.1719, 39.9495, 35, 2], ["Independence Hall", -75.15, 39.9489, 60, 2], ["Ben Franklin Bridge", -75.1347, 39.953, 135, 1], ["Italian Market", -75.158, 39.9393, 30, 2], ["Citizens Bank Park", -75.1665, 39.9061, 60, 1], ["Lincoln Financial Field", -75.1675, 39.9008, 75, 2], ["Reading Terminal Market", -75.1592, 39.9533, 40, 3], ["Eastern State Penitentiary", -75.1727, 39.9683, 40, 2], ["Penn's Landing", -75.1415, 39.9458, 25, 2],
];
const labels = NAMES.map(([text, lon, lat, y, tier]) => { const e = document.createElement("span"); e.textContent = text; $("labels").append(e); const [x, z] = toXZ(lon, lat); return { e, p: new THREE.Vector3(x, y, z), tier, w: 0 }; });
function drawLabels() {
  const taken: [number, number, number][] = [];
  for (const l of labels) {
    const d = camera.position.distanceTo(l.p), v = P.copy(l.p).project(camera);
    l.w ||= l.e.offsetWidth;
    const x = (v.x * 0.5 + 0.5) * innerWidth, y = (0.5 - v.y * 0.5) * innerHeight;
    const show = v.z < 1 && d > 120 && d < 5200 / l.tier && (d < 1100 || (camera.position.y - l.p.y) / d > 0.17) && x > l.w / 2 + 10 && x < innerWidth - l.w / 2 - 10 && y > (x < 480 || x > innerWidth - 340 ? 120 : 24) && y < innerHeight - 90 && !(x > innerWidth - 170 && y > innerHeight - 250) && !document.querySelector(".panel:not([hidden])") && !follow && !opening.on && !station?.on && !taken.some(([a, b, w]) => Math.abs(a - x) < (w + l.w) / 2 + 8 && Math.abs(b - y) < 18);
    if (show) taken.push([x, y, l.w]);
    l.e.style.opacity = show ? "1" : "0";
    if (show) l.e.style.transform = `translate(${(x - l.w / 2).toFixed(1)}px,${y.toFixed(1)}px)`;
  }
}

const buttons = new Map<string, { b: HTMLButtonElement; n: HTMLElement }>();
function layerButton(key: Layer, label: string, color: string) {
  const b = document.createElement("button"), n = document.createElement("b"), s = document.createElement("span");
  n.style.background = color; n.textContent = key === "lines" || key === "cars" || key === "markers" ? "" : "…"; s.textContent = label; b.append(n, s); b.ariaPressed = String(on.get(key)); b.ariaLabel = label;
  b.onclick = () => { on.set(key, !on.get(key)); b.ariaPressed = String(on.get(key)); };
  buttons.set(key, { b, n }); $("layers").append(b);
}
layerButton("markers", "Distant transit dots", "#ef796a");
for (const [k, v] of Object.entries(KINDS)) layerButton(k as Kind, k === "subway" || k === "jersey" ? `${v.label} (timetable)` : v.label, v.color);
layerButton("ships", "Ships", "#4f7f8f"); layerButton("bikes", "Indego bikes", "#1a8787"); layerButton("lines", "Subway tunnels and lines", "#66707c"); if (!safeMode) layerButton("cars", "Street traffic (simulated)", "#9aa0a6");
{
  const b = document.createElement("button"), n = document.createElement("b"), s = document.createElement("span");
  n.style.background = "#ff5a3c"; s.textContent = "Street closures"; b.ariaLabel = "Street closures today"; b.ariaPressed = "false"; b.append(n, s); $("layers").append(b);
  b.onclick = async () => { b.disabled = true; const r = await stepTonight.streets(); b.disabled = false; s.textContent = r === "failed" ? "Closures unavailable" : "Street closures"; b.ariaPressed = String(r === "on"); };
}
function counts() {
  if (!live) return;
  const c = new Map<string, number>();
  for (const v of live.vehicles.values()) c.set(v.kind, (c.get(v.kind) ?? 0) + 1);
  for (const k of Object.keys(KINDS) as Kind[]) buttons.get(k)!.n.textContent = live.ok.has(k) ? String(c.get(k) ?? 0) : "–";
  buttons.get("ships")!.n.textContent = afloat.length ? String(afloat.length) : "–";
  buttons.get("bikes")!.n.textContent = bikeTotal === null ? "–" : String(bikeTotal);
}
const finder = search($("views"), {
  places: Object.entries(PLACES).filter(([, p]) => p.label).map(([k, p]) => [p.label, () => { fly(k); panel(null); }]),
  names: NAMES.map(([n, lon, lat]) => [n, lon, lat]),
  visit: (lon, lat) => { PLACES.found = { label: "", at: [lon, lat], y: 20, from: [260, 230, 380] }; fly("found"); panel(null); },
  station: (id) => { panel(null); station!.start(id); },
  live: () => live,
  ride: (route) => {
    const v = [...(live?.vehicles.values() ?? [])].filter((x) => x.route === route).sort((a, b) => Math.hypot(a.x - controls.target.x, a.z - controls.target.z) - Math.hypot(b.x - controls.target.x, b.z - controls.target.z))[0];
    if (!v) return false;
    panel(null); flight = null; picked = follow = v.id; return true;
  },
});
for (const [k, t] of [["live", "Live"], ["clear", "Clear"], ["cloud", "Cloudy"], ["rain", "Rain"], ["snow", "Snow"], ["fog", "Fog"]] as const) {
  const b = document.createElement("button"); b.textContent = t; b.ariaPressed = String(wxMode === k);
  b.onclick = () => { wxMode = k; if (k === "live") offset = 0; for (const o of $("wx").children) (o as HTMLButtonElement).ariaPressed = String(o === b); };
  $("wx").append(b);
}
$<HTMLInputElement>("hour").oninput = (e) => { offset += (+(e.target as HTMLInputElement).value - Math.floor(philly(now()).sec / 60)) * 6e4; };
$<HTMLInputElement>("doy").oninput = (e) => { offset += (+(e.target as HTMLInputElement).value - philly(now()).doy) * 864e5; };

const PANELS = { places: "views", layers: "layers", time: "time", more: "more" } as const;
function panel(open: keyof typeof PANELS | null) {
  for (const [k, id] of Object.entries(PANELS)) { $(id).hidden = k !== open; $(`open-${k}`).ariaExpanded = String(k === open); }
  if (phone.matches) $("hint").hidden = true;
  if (open === "places") finder.open();
}
for (const [k, id] of Object.entries(PANELS)) $(`open-${k}`).onclick = () => panel($(id).hidden ? (k as keyof typeof PANELS) : null);
addEventListener("keydown", (e) => { if (e.key === "Escape") { panel(null); picked = follow = null; station?.stop(); } if (e.key === "/" && !(e.target as HTMLElement).closest("input")) { e.preventDefault(); station?.stop(); panel("places"); } });
canvas.addEventListener("pointerdown", () => panel(null));
$("back").onclick = () => { offset = 0; ($("wx").firstElementChild as HTMLButtonElement).click(); };

let photo: Awaited<ReturnType<typeof photoCity>> | null = null, photoLeft = 0;


let airport: Airport | null = null, jersey: RegionTimetable | null = null;
function river() {
  const c = conditions, el = $("river");
  const speed = c.flow === null ? 0.2 : THREE.MathUtils.clamp(c.flow / 14000, 0.06, 1.6), tide = c.rising ? -0.55 : 0.55;
  U.uFlow.value.set(tide * -0.22, tide, speed * 0.25, speed);
  $("alert").textContent = c.alerts[0] ?? c.rowing ?? "";
  el.textContent = [c.tideFt === null ? "" : `Delaware ${c.tideFt.toFixed(1)} ft${c.rising === null ? "" : c.rising ? ", rising" : ", falling"}`, c.riverTempF === null ? "" : `Schuylkill ${Math.round(c.riverTempF)}°F`].filter(Boolean).join(" · ");
}

const plots = buildings(renderer, camera, scene, () => atmo.uniforms.tDepth.value);
let house: Building | null = null;
let picked: string | null = null, cardText = "";
const moving = () => [...(live?.vehicles.values() ?? [])].filter((v) => ["bus", "trolley"].includes(v.kind) && v.pace > 2.5 && Math.abs(v.x) < 2300 && Math.abs(v.z) < 2300);
$("surprise").onclick = () => { const all = moving(), v = all[Math.floor(Math.random() * all.length)]; if (v) { panel(null); flight = null; picked = follow = v.id; } };
let asked = q.get("ride");
function tally() {
  const c = { bus: 0, train: 0, plane: 0 };
  for (const v of live?.vehicles.values() ?? []) c[v.kind === "bus" || v.kind === "trolley" ? "bus" : v.kind === "plane" ? "plane" : "train"]++;
  return ([[c.bus, "bus", "buses"], [c.train, "train", "trains"], [c.plane, "plane", "planes"], [afloat.length, "ship", "ships"]] as const).filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(" · ");
}
function status() {
  if (asked && live?.vehicles.has(asked)) { picked = follow = asked; asked = null; }
  const el = $("live"), bus = live?.ok.get("bus"), old = bus ? Math.round((wall - bus) / 6e4) : 0;
  $("surprise").hidden = !!follow || !moving().length;
  const text = q.get("feeds") === "off" ? "" : bus === undefined ? (failures.has("surface") ? "SEPTA is not answering. Trying again." : "") : old >= 2 ? `SEPTA data is ${old} min old. Trying again.` : `${tally()} right now`;
  if (el.textContent !== text) el.textContent = text;
  el.className = old >= 2 ? "stale" : "";
  const by = ships.credit().join(", "); if (by && !$("credit").textContent!.includes(by)) $("credit").append(` Ships: ${by}.`);
  if (follow) hint.hidden = true;
}
const owners = new Map<string, string>();
async function owner(hex: string) {
  if (owners.has(hex)) return;
  owners.set(hex, "");
  try {
    const r = await fetch(`https://api.adsbdb.com/v0/aircraft/${hex}`); if (!r.ok) return;
    const a = ((await r.json()) as { response?: { aircraft?: { manufacturer?: string; type?: string; registered_owner?: string } } }).response?.aircraft;
    if (a) owners.set(hex, JSON.stringify([[a.manufacturer, a.type].filter(Boolean).join(" "), a.registered_owner && a.registered_owner !== "Private" ? `Registered to ${a.registered_owner}` : ""]));
  } catch (e) { console.warn("aircraft details", e); }
}
function shipCard(s: ShipItem | Building) {
  const el = $("card"), text = JSON.stringify(s.lines) + s.id;
  if (text === cardText) return;
  cardText = text; el.hidden = false; el.className = ""; el.replaceChildren();
  const h = document.createElement("h2"), a = document.createElement("a"), d = document.createElement("div"), close = document.createElement("button");
  h.textContent = s.title; el.append(h);
  for (const l of s.lines) { const p = document.createElement("p"); p.textContent = l; el.append(p); }
  if (s.link) { a.href = s.link.href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = `${s.link.text} ↗`; }
  close.textContent = "Close"; close.onclick = () => { picked = null; }; d.append(close); if (s.link) el.append(a); el.append(d);
}
function card() {
  if (house && picked === house.id) return shipCard(house);
  if (house) { house = null; plots.clear(); }
  const ship = picked ? afloat.find((s) => s.id === picked) : undefined;
  if (ship) return shipCard(ship);
  const v = picked ? live?.vehicles.get(picked) : undefined, el = $("card");
  if (!v) { if (!el.hidden) { el.hidden = true; picked = null; follow = null; cardText = ""; } return; }
  if (v.hex) void owner(v.hex);
  const leg = v.kind === "plane" ? airport?.leg(v.reg) : null, about = owners.get(v.hex ?? ""), known = about ? (JSON.parse(about) as string[]).filter(Boolean) : [];
  const facts = [...(leg ? [leg.to === "PHL" ? `From ${leg.from} to Philadelphia` : `Philadelphia to ${leg.to}`, leg.gate ? `Gate ${leg.gate}` : ""] : []), ...known, ...(known.length ? v.lines.filter((l) => !l.startsWith("Type ")) : v.lines)].filter(Boolean);
  if (v.kind !== "subway" && v.kind !== "jersey") { const age = Math.round((wall - (v.stamp ?? v.fix?.t ?? v.at ?? wall)) / 1e4) * 10; facts.push(age < 10 ? "Position reported just now" : age < 100 ? `Position reported ${age} sec ago` : `Position reported ${Math.round(age / 60)} min ago`); }
  const text = JSON.stringify([v.id, v.title, facts, follow]);
  if (text === cardText) return;
  el.classList.toggle("riding", follow === v.id); cardText = text; el.hidden = false; el.replaceChildren();
  const h = document.createElement("h2");
  if (v.route) { const i = document.createElement("i"); i.textContent = v.route; i.style.background = v.color; h.append(i); }
  h.append(v.title); el.append(h);
  for (const l of facts) { const p = document.createElement("p"); p.textContent = l; el.append(p); }
  if (v.link) { const a = document.createElement("a"); a.href = v.link.href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = `${v.link.text} ↗`; el.append(a); }
  const d = document.createElement("div"), ride = document.createElement("button"), close = document.createElement("button");
  ride.textContent = follow === v.id ? "Stop" : v.kind === "plane" ? "Follow" : "Ride along"; ride.onclick = () => { flight = null; follow = follow === v.id ? null : v.id; };
  close.textContent = "Close"; close.onclick = () => { picked = null; follow = null; };
  d.append(ride);
  if (/^[srap]\w/.test(v.id)) { const link = document.createElement("button"); link.textContent = "Copy link"; link.onclick = async () => { await navigator.clipboard.writeText(`${location.origin}${location.pathname}?ride=${v.id}`); link.textContent = "Copied"; }; d.append(link); }
  d.append(close); el.append(d);
}
function nearest(px: number, py: number) {
  let best = 1, hit: string | null = null;
  for (const v of live?.vehicles.values() ?? []) {
    if (!on.get(v.kind)) continue;
    P.set(v.x, height(v) + 2, v.z).project(camera);
    if (P.z > 1 || (under(v) && !on.get("lines"))) continue;
    const d = Math.hypot((P.x * 0.5 + 0.5) * innerWidth - px, (0.5 - P.y * 0.5) * innerHeight - py) / (v.heli ? 46 : v.kind === "plane" ? 34 : 30);
    if (d < best) { best = d; hit = v.id; }
  }
  if (ships.group.visible) for (const s of afloat) {
    P.set(s.x, s.height / 2, s.z).project(camera);
    if (P.z > 1) continue;
    const d = Math.hypot((P.x * 0.5 + 0.5) * innerWidth - px, (0.5 - P.y * 0.5) * innerHeight - py) / 34;
    if (d < best) { best = d; hit = s.id; }
  }
  return hit;
}
let down = [0, 0], hoverAt = 0;
canvas.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
canvas.addEventListener("pointermove", (e) => {
  if (e.buttons || e.pointerType !== "mouse" || e.timeStamp - hoverAt < 70) return;
  hoverAt = e.timeStamp; canvas.style.cursor = nearest(e.clientX, e.clientY) ? "pointer" : "";
});
canvas.addEventListener("pointerup", (e) => {
  if (Math.hypot(e.clientX - down[0]!, e.clientY - down[1]!) > 5) return;
  const hit = nearest(e.clientX, e.clientY);
  if (hit || !follow) picked = hit;
  plots.clear();
  if (!hit && !follow && !station?.on) plots.at(e.clientX, e.clientY).then((b) => { if (b && !picked && !follow) { house = b; picked = b.id; } }, (err) => console.warn("building", err));
  if (follow && hit) follow = live?.vehicles.has(hit) ? hit : null;
});
addEventListener("keydown", (e) => { if (e.key === "Escape") { picked = null; follow = null; } });

const tags = new Map<string, { e: HTMLButtonElement; w: number }>();
function drawTags() {
  const want = new Set<string>();
  if (!follow && !station?.on && on.get("plane")) for (const v of live?.vehicles.values() ?? []) {
    if (!v.heli || v.y < 25) continue;
    const far = camera.position.distanceTo(P.set(v.x, v.y, v.z)); P.project(camera);
    const x = (P.x * 0.5 + 0.5) * innerWidth, y = (0.5 - P.y * 0.5) * innerHeight - 34;
    if (P.z > 1 || far > 9000 || x < 60 || x > innerWidth - 60 || y < 90 || y > innerHeight - 100) continue;
    want.add(v.id);
    let t = tags.get(v.id);
    if (!t) { const e = document.createElement("button"); e.className = "tag"; e.textContent = v.title; e.onclick = () => { picked = v.id; }; $("labels").append(e); tags.set(v.id, (t = { e, w: e.offsetWidth })); }
    t.e.style.transform = `translate(${(x - t.w / 2).toFixed(1)}px,${y.toFixed(1)}px)`;
  }
  for (const [id, t] of tags) if (!want.has(id)) { t.e.remove(); tags.delete(id); }
}

const boom = fireworks(scene, () => ratio);
const mini = minimap(camera, controls, (x, z) => { follow = picked = null; flight = null; panel(null); const dx = x - controls.target.x, dz = z - controls.target.z; for (const p of [controls.target, camera.position]) { p.x += dx; p.z += dz; } });
const wallClock = () => { const p = philly(now()); return { key: p.key, dow: p.dow, sec: p.sec, wall: Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) }; };
let linesBefore = false, held = 0;
station = tv({
  fly: (s) => { const t = new THREE.Vector3(s.at[0], s.y + lift(...s.at), s.at[1]), c = t.clone().add(new THREE.Vector3(...s.from)); follow = picked = null; if (calm || !loaded) { flight = null; controls.target.copy(t); camera.position.copy(c); } else flight = { t0: performance.now(), ms: 3200, c0: camera.position.clone(), g0: controls.target.clone(), c1: c, g1: t }; },
  clock: wallClock,
  data: () => ({ live, subway, region: jersey }),
  ride: (id) => { if (!live?.vehicles.has(id)) return false; flight = null; picked = follow = id; return true; },
  status: () => (wxOk ? `${Math.round(live0.temp)}°F, ${live0.text}` : ""),
  change: (s) => {
    if (s) { if (!tvOn) linesBefore = on.get("lines")!; tvOn = true; offset = 0; if (wxMode !== "live") ($("wx").firstElementChild as HTMLButtonElement).click(); panel(null); hint.hidden = true; on.set("lines", s.below); shift(); }
    else { tvOn = false; on.set("lines", linesBefore); camera.clearViewOffset(); }
    buttons.get("lines")!.b.ariaPressed = String(on.get("lines"));
  },
});
let tvOn = false;
for (const e of ["pointerdown", "wheel", "keydown"]) addEventListener(e, () => { held = performance.now(); }, { passive: true });
$("open-tv").onclick = () => station!.start([...STATIONS].sort((a, b) => Math.hypot(a.at[0] - controls.target.x, a.at[1] - controls.target.z) - Math.hypot(b.at[0] - controls.target.x, b.at[1] - controls.target.z))[0]!.id);
function orbit(dt: number) {
  if (!station?.on || flight || calm || performance.now() - held < 8000) return;
  const a = dt * 0.018, c = Math.cos(a), n = Math.sin(a), x = camera.position.x - controls.target.x, z = camera.position.z - controls.target.z;
  camera.position.x = controls.target.x + x * c - z * n; camera.position.z = controls.target.z + x * n + z * c;
}
let newYear = "";
function celebrate() {
  const p = philly(now()), on = p.month === 1 && p.day === 1 && p.hour === 0 && p.minute < 10;
  if (on && newYear !== p.key && !boom.busy) { newYear = p.key; const [x, z] = toXZ(-75.1375, 39.9462); boom.launch(x, 0, z, ["#ffd36b", "#ff6a5c", "#7fc4ff", "#ffffff"], 600); }
  if (!on) newYear = "";
}
const stepTonight = initTonight({ scene, camera, cheer: (at, color) => { const [x, z] = toXZ(...at); boom.launch(x, 20, z, [color, "#ffe9b8", "#ffffff"]); }, flyTo: (at, from) => { PLACES.venue = { label: "", at, y: 20, from }; fly("venue"); } });

const failures = new Set<string>();
function every(name: string, ms: number, f: () => Promise<void>) {
  let wait = ms;
  if (q.get("feeds") === "off") return;
  const run = async () => {
    if (!document.hidden) try { await f(); failures.delete(name); wait = ms; } catch (e) { failures.add(name); wait = Math.min(wait * 2, 3e5); console.warn(`feed ${name}`, e); }
    setTimeout(run, wait);
  };
  void run();
}

const hint = $("hint"), touch = matchMedia("(pointer: coarse)").matches;
// Move the original controls so their listeners, feed updates and state survive rotation.
const extras = ["open-time", "surprise", "help", "live", "alert", "tonight"].map(id => {
  const node = $(id), slot = document.createComment(id);
  node.before(slot);
  return { node, slot };
});
function layoutControls() {
  panel(null);
  document.body.classList.toggle("phone", phone.matches);
  $("open-more").hidden = !phone.matches;
  $("help").textContent = phone.matches ? "How to move" : "?";
  $("open-time").textContent = phone.matches ? "Time and weather" : "Time";
  for (const { node, slot } of extras) {
    if (phone.matches) $("more").append(node); else slot.after(node);
  }
}
layoutControls();
phone.addEventListener("change", layoutControls);
$("tonight").addEventListener("click", () => { if (phone.matches) panel(null); });
$("hint-text").textContent = touch ? "One finger moves. Pinch to zoom. Two fingers turn and tilt. Tap a bus or train to ride it." : "Drag to move. Scroll to zoom. Right-drag to turn and tilt. Click a bus or train to ride it.";
const seen = () => { hint.hidden = true; localStorage.setItem("hint", "seen"); };
hint.hidden = phone.matches || !!station.on || localStorage.getItem("hint") === "seen";
$("hint-close").onclick = seen;
$("help").onclick = () => { if (phone.matches) panel(null); hint.hidden = !hint.hidden; };
const steer = navigation(camera, controls, canvas, () => { flight = null; panel(null); });
let last = performance.now(), lit = 0, nextLook = 0, frames = 0;
let samples = 0, missed = 0, stable = 0;
function tuneResolution(seconds: number) {
  // A 30 Hz Safari frame cap is not evidence of GPU overload. Keep the bounded
  // phone framebuffer stable rather than repeatedly reallocating it down to 0.8x.
  if (compact || !loaded || seconds <= 0 || seconds > 0.1 || document.hidden) return;
  if (seconds > 0.021) missed++;
  if (++samples < 60) return;
  // Drop a step on sustained missed refreshes, not on one shader compilation.
  // Recover slowly to avoid reallocating render targets during camera motion.
  stable = missed <= 1 ? stable + 1 : 0;
  const ceiling = maxRatio(), floor = Math.min(0.8, ceiling);
  const next = missed >= 10 ? Math.max(floor, ratio - 0.15)
    : stable >= 4 && !photoLeft ? Math.min(ceiling, ratio + 0.1) : ratio;
  missed = samples = 0;
  if (Math.abs(next - ratio) < 0.01) return;
  ratio = next; stable = 0; resize();
}
const spots = dots(() => ratio), beams = headlights(() => ratio); scene.add(spots.points, beams.points);
let traffic: Traffic | null = null;
const ride = { c0: new THREE.Vector3(), g0: new THREE.Vector3(), id: "", u: 0, h: 0, c: new THREE.Vector3(), g: new THREE.Vector3(), at: new THREE.Vector3() };
const camGoal = new THREE.Vector3(), lookGoal = new THREE.Vector3();
const face = new THREE.Vector3();
function facing() {
  camera.getWorldDirection(face); face.y = 0;
  return face.lengthSq() > 0.02 ? face.normalize() : undefined;
}
function frame(t: number) {
  requestAnimationFrame(frame);
  const raw = (t - last) / 1000, dt = Math.min(0.1, raw); last = t; frames++;
  U.uTime.value += dt; wall += raw * 1000; const drift = Date.now() - wall; wall += Math.abs(drift) > 1500 ? drift : drift * Math.min(1, dt * 0.5);
  if (t - lit > 200) { light(); afloat = ships.group.visible ? ships.list() : []; counts(); card(); river(); status(); celebrate(); mini(live, on); lit = t; }
  boom.step(dt); opening.step(dt, photo?.progress(controls.target) ?? null); fleet.group.visible = opening.live > 0;
  photo?.step(dt); live?.step(dt, wall); ships.group.visible = offset === 0 && on.get("ships")!; ships.step(dt, camera);
  const p = philly(now()), sec = p.sec + (now().getTime() % 1000) / 1000;
  if (subway) { subway.step(p.key, p.dow, sec); if (live) jersey?.step(live, p.key, p.dow, sec); }
  if (loaded && traffic && on.get("cars")) traffic.step(dt, sec, live);
  const v = follow ? live?.vehicles.get(follow) : undefined, surface = !!v && v.kind !== "subway";
  lines.visible = on.get("lines")! && !surface; fleet.subwayVisible = !surface;
  steer(dt, v ? ride.u === 1 && ride.id === v.id : !flight);
  if (v) {
    const f = v.heli ? 1.1 : v.kind === "plane" ? 2.4 : v.cars > 2 ? 1.5 : 1, y = height(v), road = v.kind === "bus" || v.kind === "trolley", back = (road ? 66 : 82) * f, high = (road ? 34 : 42) * f, ahead = innerWidth < innerHeight ? 18 : 55;
    const tail = v.path ? pose(v.path, v.s - back) : null, bearing = tail && Math.hypot(v.x - tail[0], v.z - tail[1]) > back * 0.5 ? Math.atan2(v.x - tail[0], tail[1] - v.z) : v.heading;
    if (ride.id !== v.id) { if (!ride.id) { ride.c0.copy(camera.position); ride.g0.copy(controls.target); } ride.id = v.id; ride.u = 0; flight = null; ride.h = bearing; ride.c.copy(camera.position); ride.g.copy(controls.target); ride.c.x -= v.x; ride.c.y -= y; ride.c.z -= v.z; ride.g.x -= v.x; ride.g.y -= y; ride.g.z -= v.z; }
    const dh = Math.atan2(Math.sin(bearing - ride.h), Math.cos(bearing - ride.h)) * (1 - Math.exp(-dt * 2.2)); ride.h += dh;
    if (ride.u < 1) {
      ride.u = calm ? 1 : Math.min(1, ride.u + dt / 2); const e = ride.u ** 3 * (ride.u * (ride.u * 6 - 15) + 10), sn = Math.sin(ride.h), cs = Math.cos(ride.h);
      camera.position.lerpVectors(ride.c, camGoal.set(-sn * back, high, cs * back), e); controls.target.lerpVectors(ride.g, lookGoal.set(sn * ahead, 3, -cs * ahead), e);
      camera.position.x += v.x; camera.position.y += y; camera.position.z += v.z; controls.target.x += v.x; controls.target.y += y; controls.target.z += v.z; camera.lookAt(controls.target);
    } else {
      const c = Math.cos(dh), n = Math.sin(dh);
      for (const p of [camera.position, controls.target]) { const x = p.x - ride.at.x, z = p.z - ride.at.z; p.set(v.x + x * c - z * n, p.y + y - ride.at.y, v.z + x * n + z * c); }
      controls.update();
    }
    ride.at.set(v.x, y, v.z);
    if (v.kind !== "plane") photo?.see.set(v.x, y, v.z, Math.min(1, photo.see.w + dt * 1.5));
  } else {
    if (ride.id && !flight) flight = { t0: t, ms: calm ? 1 : 1900, c0: camera.position.clone(), g0: controls.target.clone(), c1: ride.c0.clone(), g1: ride.g0.clone() };
    ride.id = "";
    if (photo) photo.see.w = Math.max(0, photo.see.w - dt * 3);
    if (flight) {
      const u = Math.min(1, (t - flight.t0) / flight.ms), e = u * u * u * (u * (u * 6 - 15) + 10), far = flight.c0.distanceTo(flight.c1);
      camera.position.lerpVectors(flight.c0, flight.c1, e); camera.position.y += Math.sin(Math.PI * e) * far * 0.16; controls.target.lerpVectors(flight.g0, flight.g1, e);
      if (u === 1) flight = null;
    }
    orbit(dt); controls.update();
    lookGoal.set(THREE.MathUtils.clamp(controls.target.x, -4300, 3900), THREE.MathUtils.clamp(controls.target.y, 0, 400), THREE.MathUtils.clamp(controls.target.z, -3600, 6300)).sub(controls.target);
    controls.target.add(lookGoal); camera.position.add(lookGoal);
    const outside = Math.hypot(Math.max(-4300 - camera.position.x, 0, camera.position.x - 4100), Math.max(-3700 - camera.position.z, 0, camera.position.z - 6400));
    const floor = 1100 * THREE.MathUtils.smoothstep(outside, 0, 400);
    if (camera.position.y < floor) { camera.position.y += (floor - camera.position.y) * (1 - Math.exp(-dt * 5)); camera.lookAt(controls.target); }
    if (camera.position.y < 4) camera.position.y = 4;
  }
  const d = camera.position.y + camera.position.distanceTo(controls.target) * 0.2, near = THREE.MathUtils.clamp(d * 0.03, 1, 40);
  if (Math.abs(near / camera.near - 1) > 0.1) { camera.near = near; camera.updateProjectionMatrix(); }
  if (photo && t >= nextLook) {
    photoLeft = photo.look(camera, controls.target, flight?.g1, facing());
    nextLook = t + (photoLeft || flight || follow ? 40 : 100);
  }
  stepTonight(); if (live) fleet.draw(live, camera, follow, on, U.uTime.value, traffic); beams.draw(traffic, on.get("cars")! && opening.live > 0); if (live) spots.draw(live, camera, follow, on, (1 - wx().fog * 0.85) * opening.live); drawLabels(); drawTags();
  const w = wx(); fallM.uniforms.uSnowing!.value = w.snow > w.rain ? 1 : 0; fallM.uniforms.uAmt!.value = Math.max(w.rain, w.snow); fallP.visible = w.rain + w.snow > 0.02;
  sky.renderClouds(camera, dt, w.wind);
  composer.render(dt);
  tuneResolution(raw);
}

const geoWorker = (buildings: ArrayBuffer, ground: ArrayBuffer) => new Promise<GeoResult>((ok, no) => {
  const worker = new Worker(new URL("./geo.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<GeoResult>) => { worker.terminate(); ok(e.data); };
  worker.onerror = (e) => no(new Error(e.message));
  worker.postMessage({ buildings, ground }, [buildings, ground]);
});
async function start() {
  resize(); requestAnimationFrame(frame);
  if (!safeMode) loadTraffic(`${root}data/streets.bin`).then((t) => { traffic = t; const plan = opening.streets(t); if (plan) scene.add(plan); }).catch((e) => console.warn("traffic", e));
  const [city, geo, trees, lamps, rivers] = await Promise.all([
    photoCity(renderer), bin("ground").then(g => geoWorker(new ArrayBuffer(4), g)),
    bin("trees"), bin("lamps"), bin("rivers").then(g => geoWorker(new ArrayBuffer(4), g)), loadGround(),
  ]);
  ships.setWater(geo.flats[2]!.position, geo.flats[2]!.index);
  bakeCityMap(renderer, geo.flats, trees, lamps, rivers.flats);
  atmo.uniforms.uHaze!.value = 0.000012;
  photo = city; scene.add(city.group);
  const imagery = `Imagery: ${city.credits.replace(/\.$/, "")}.`;
  $("credit").dataset.imagery = imagery;
  $("credit").prepend(`${imagery} `);
  await loadRoutes().then(async (r) => {
    await loadRoads(r);
    live = new Live(r); addLines(live);
    const l = live;
    subway = new Subway(await (await fetch(`${root}data/subway.json`)).json(), l);
    every("surface", 15e3, () => l.surface()); every("rail", 20e3, () => l.rail()); every("amtrak", 60e3, () => l.amtrak()); if (import.meta.env.DEV) every("planes", 12e3, () => l.planes());
  });
  loaded = true;
  if (q.get("tv")) station!.start(q.get("tv")!);
  if (q.get("fireworks")) { const [x, z] = toXZ(-75.1665, 39.9058); boom.launch(x, 20, z, ["#e8334a", "#ffe9b8", "#ffffff"], 30); fly("stadiums"); }
  const region = (await (await fetch(`${root}data/region.json`)).json()) as Region;
  jersey = new RegionTimetable(region); airport = new Airport(region.runways); airport.group.position.y = -8; scene.add(airport.group);
  const port = airport;
  every("runways", 3e5, () => port.pollRunways()); if (import.meta.env.DEV) every("board", 3e5, () => port.pollBoard());
  every("river", 9e5, pollRiver); every("tide", 36e4, pollTide); every("alerts", 3e5, pollAlerts);
  every("bikes", 60e3, pollBikes); every("weather", 6e5, pollWeather);
}
start().catch((e) => { opening.finish(); $("now").textContent = `The city could not load. ${e instanceof Error ? e.message : ""}`; });

Object.assign(window, { __lp: { get ready() { return loaded; }, get frames() { return frames; }, get failures() { return [...failures]; }, get live() { return live; }, get ships() { return afloat; }, get traffic() { return traffic; }, info: renderer.info, get tileMemory() { return photo?.memory; }, get prefetch() { return photo?.prefetch; }, get photoLeft() { return photoLeft; }, tiers: (x: number, z: number, r: number) => photo?.tiers(x, z, r), ride: (id: string) => { picked = follow = id; }, fly } });
