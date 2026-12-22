import { STATIONS, amtrakRows, railRows, timetableRows, type Clock, type Row, type Station } from "./stations";
import type { Live, Subway } from "./live";
import type { RegionTimetable } from "./region";

type Host = { fly: (s: Station) => void; clock: () => Clock; data: () => { live: Live | null; subway: Subway | null; region: RegionTimetable | null }; ride: (id: string) => boolean; status: () => string; change: (s: Station | null) => void };
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
const time = (wall: number) => new Date(wall).toLocaleTimeString("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
const ROTATE = 90e3;

export function tv(host: Host) {
  const box = document.getElementById("tv")!, name = el("h2"), clock = el("time"), weather = el("p", "sky"), list = el("ol"), note = el("p", "note"), bar = el("div", "bar"), picks = el("div", "picks"), tools = el("div", "tools");
  const head = el("div", "head"), left = el("div"); left.append(name, weather); head.append(left, clock); bar.append(picks, tools); box.append(head, list, note); document.getElementById("tvbar")!.append(bar);
  let station: Station | null = null, rail: Row[] = [], railAt = 0, railState: "wait" | "ok" | "fail" = "wait", timer = 0, idle = 0, rotate = false, turned = 0, lock: WakeLockSentinel | null = null, count = 0;
  const lines = new Map<string, HTMLLIElement>();

  const wake = async () => { try { lock ??= await navigator.wakeLock?.request("screen") ?? null; lock?.addEventListener("release", () => { lock = null; }); } catch { lock = null; } };
  document.addEventListener("visibilitychange", () => { if (station && !document.hidden) void wake(); });
  const stir = () => { document.body.classList.remove("still"); clearTimeout(idle); if (station) idle = window.setTimeout(() => document.body.classList.add("still"), 5000); };
  for (const e of ["pointermove", "pointerdown", "keydown"]) addEventListener(e, stir);

  const buttons = STATIONS.map((s) => { const b = el("button", "", s.name); b.onclick = () => { rotate = false; start(s.id); }; picks.append(b); return b; });
  const spin = el("button", "", "Rotate stations"), full = el("button", "", "Full screen"), exit = el("button", "exit", "Exit");
  spin.onclick = () => { rotate = !rotate; turned = performance.now(); paint(); };
  full.hidden = !document.fullscreenEnabled; full.onclick = () => { void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()); };
  document.addEventListener("fullscreenchange", () => { full.textContent = document.fullscreenElement ? "Leave full screen" : "Full screen"; });
  exit.onclick = () => stop(); tools.append(spin, full, exit);

  async function poll() {
    const s = station, n = count;
    if (!s?.rail || document.hidden) return;
    try { const got = await railRows(s.rail); if (n !== count) return; rail = got; railAt = Date.now(); railState = "ok"; } catch (e) { if (n !== count) return; console.warn("station board", e); if (Date.now() - railAt > 18e4) { rail = []; railState = "fail"; } }
    paint();
  }
  function rows(): Row[] {
    const s = station!, c = host.clock(), { live, subway, region } = host.data();
    const all = [...rail, ...(s.amtrak && live ? amtrakRows(live) : []), ...timetableRows(s, c, subway, region)].filter((r) => r.at > c.wall - 3e4 && r.at < c.wall + 108e5).sort((a, b) => a.at - b.at);
    const most = Math.max(4, Math.floor((list.clientHeight + 2) / (parseFloat(getComputedStyle(list).fontSize) * 2.75)));
    return all.slice(0, most);
  }
  const put = (e: HTMLElement, text: string) => { if (e.textContent === text) return; const first = !e.textContent; e.textContent = text; if (!first) { e.classList.remove("flip"); void e.offsetWidth; e.classList.add("flip"); } };
  function paint() {
    if (!station) return;
    const c = host.clock(), now = rows(), seen = new Set<string>();
    put(name, station.name); clock.textContent = time(c.wall); weather.textContent = host.status();
    now.forEach((r, i) => {
      seen.add(r.key);
      let li = lines.get(r.key);
      if (!li) {
        li = el("li"); li.append(el("i"), el("span", "dest"), el("span", "line"), el("b"), el("small"));
        li.onclick = () => { if (host.ride(r.vehicle)) stop(false); }; lines.set(r.key, li);
      }
      const [dot, dest, line, mins, small] = li.children as unknown as HTMLElement[], left = Math.floor((r.at - c.wall) / 6e4), gone = r.note === "Canceled";
      dot!.style.background = r.color; put(dest!, r.dest); put(line!, [r.line, gone ? "" : r.note].filter(Boolean).join(" · "));
      put(mins!, gone ? "Canceled" : left < 1 ? "Now" : left < 60 ? `${left} min` : time(r.at));
      put(small!, gone ? "" : r.late > 0 ? `${r.late} min late` : r.live ? "On time" : ""); small!.classList.toggle("late", r.late > 0); mins!.classList.toggle("late", gone);
      if (list.children[i] !== li) list.insertBefore(li, list.children[i] ?? null);
    });
    for (const [k, li] of lines) if (!seen.has(k)) { li.remove(); lines.delete(k); }
    const { live } = host.data();
    note.textContent = !now.length ? (railState === "wait" && station.rail ? "Loading departures" : railState === "fail" ? "SEPTA's board is not answering. Trying again." : live ? "No departures in the next few hours" : "Loading departures") : railState === "fail" && station.rail ? "SEPTA's rail board is not answering. Trying again." : "";
    buttons.forEach((b, i) => { b.ariaPressed = String(STATIONS[i] === station); }); spin.ariaPressed = String(rotate);
    if (rotate && performance.now() - turned > ROTATE) start(STATIONS[(STATIONS.indexOf(station) + 1) % STATIONS.length]!.id);
  }
  function start(id: string) {
    const s = STATIONS.find((x) => x.id === id) ?? STATIONS[0]!;
    station = s; count++; rail = []; railState = "wait"; railAt = Date.now(); turned = performance.now(); lines.clear(); list.replaceChildren();
    document.body.classList.add("tv"); box.hidden = false; document.getElementById("tvbar")!.hidden = false;
    const u = new URL(location.href); u.searchParams.set("tv", s.id); for (const k of ["ride", "view", "cam"]) u.searchParams.delete(k); history.replaceState(null, "", u);
    host.change(s); host.fly(s); void wake(); stir(); paint(); void poll();
    clearInterval(timer); let n = 0; timer = window.setInterval(() => { paint(); if (++n % 25 === 0) void poll(); }, 1000);
  }
  function stop(home = true) {
    if (!station) return;
    station = null; count++; rotate = false; clearInterval(timer); clearTimeout(idle); void lock?.release(); lock = null;
    document.body.classList.remove("tv", "still"); box.hidden = true; document.getElementById("tvbar")!.hidden = true;
    if (document.fullscreenElement && home) void document.exitFullscreen();
    const u = new URL(location.href); u.searchParams.delete("tv"); history.replaceState(null, "", u); host.change(null);
  }
  return { start, stop, get on() { return station; } };
}
