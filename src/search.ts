import { STATIONS } from "./stations";
import type { Live } from "./live";

type Hit = { name: string; kind: string; words: string; go: () => void };
type Host = { places: [string, () => void][]; names: [string, number, number][]; visit: (lon: number, lat: number) => void; station: (id: string) => void; live: () => Live | null; ride: (route: string) => boolean };
const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, "");

export function search(box: HTMLElement, host: Host) {
  const input = document.createElement("input"), list = document.createElement("div"), none = document.createElement("p");
  input.type = "search"; input.placeholder = "Place, station or route"; input.ariaLabel = "Search places, stations and routes"; input.autocomplete = "off"; list.className = "hits"; none.textContent = "Nothing by that name. Try a route like 47 or T1."; box.append(input, list, none);
  const fixed: Hit[] = [
    ...host.places.map(([name, go]) => ({ name, kind: "", words: flat(name), go })),
    ...STATIONS.map((s) => ({ name: s.name, kind: "Departures", words: flat(`${s.name} station departures tv`), go: () => host.station(s.id) })),
    ...host.names.filter(([n]) => !host.places.some(([p]) => p === n)).map(([name, lon, lat]) => ({ name, kind: "", words: flat(name), go: () => host.visit(lon, lat) })),
  ];
  let hits: Hit[] = [];
  function routes(t: string): Hit[] {
    const l = host.live(); if (!l) return [];
    const running = new Set([...l.vehicles.values()].map((v) => v.route));
    return [...l.routes].filter(([id, r]) => running.has(id) && (flat(id) === t || (t.length > 2 && flat(`${id} ${r.name}`).includes(t)))).sort(([a], [b]) => +(flat(b) === t) - +(flat(a) === t)).slice(0, 5)
      .map(([id, r]) => ({ name: `${id}  ${r.name}`, kind: "Ride", words: "", go: () => { host.ride(id); } }));
  }
  function paint() {
    const t = flat(input.value).trim();
    hits = t ? [...routes(t.replace(/^(route|bus|trolley) /, "")), ...fixed.filter((h) => t.split(" ").every((w) => h.words.includes(w)))].slice(0, 9) : fixed.slice(0, host.places.length);
    list.replaceChildren(...hits.map((h) => { const b = document.createElement("button"), s = document.createElement("span"), k = document.createElement("small"); s.textContent = h.name; k.textContent = h.kind; b.append(s, k); b.onclick = h.go; return b; }));
    none.hidden = hits.length > 0;
  }
  input.oninput = paint;
  input.onkeydown = (e) => { if (e.key === "Enter") hits[0]?.go(); if (e.key === "ArrowDown") { e.preventDefault(); (list.firstElementChild as HTMLElement | null)?.focus(); } };
  paint();
  return { open() { input.value = ""; paint(); if (matchMedia("(pointer: fine)").matches) input.focus(); } };
}
