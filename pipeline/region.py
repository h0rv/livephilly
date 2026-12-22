import csv, json, math
from collections import defaultdict
from shapely.geometry import LineString, Point
from build import OUT, RAW, rows, xz

FEEDS = {"patco": {"2": ("PATCO", "PATCO Speedline", "BC0035", 4, "patco")},
         "njt": {"1": ("ACL", "Atlantic City Line", "075AAA", 5, "njt"), "17": ("RVLN", "River LINE", "F2A537", 1, "river")}}
REACH = 14000

def clip(line):
    pts = [p for p in line.coords]
    keep = [i for i, p in enumerate(pts) if max(abs(p[0]), abs(p[1])) < REACH]
    return (max(0, keep[0] - 1), min(len(pts), keep[-1] + 2)) if keep else None

def main():
    routes, trips, services = {}, [], {}
    for feed, wanted in FEEDS.items():
        d = RAW / "gtfs" / feed
        info = {t["trip_id"]: t for t in rows(d, "trips.txt") if t["route_id"] in wanted}
        need = {t["shape_id"] for t in info.values()}
        raw = defaultdict(list)
        for s in rows(d, "shapes.txt"):
            if s["shape_id"] in need: raw[s["shape_id"]].append((int(s["shape_pt_sequence"]), *xz(float(s["shape_pt_lon"]), float(s["shape_pt_lat"]))))
        shapes, starts = {}, {}
        for sid, p in raw.items():
            full = LineString([q[1:] for q in sorted(p)]).simplify(2)
            c = clip(full)
            if c is None: continue
            shapes[sid] = (full, LineString(full.coords[c[0]:c[1]]))
            starts[sid] = LineString(full.coords[:c[0] + 1]).length if c[0] else 0
        stops = {s["stop_id"]: Point(xz(float(s["stop_lon"]), float(s["stop_lat"]))) for s in rows(d, "stops.txt")}
        times = defaultdict(list)
        for s in rows(d, "stop_times.txt"):
            if s["trip_id"] in info: times[s["trip_id"]].append((int(s["stop_sequence"]), s["arrival_time"], s["stop_id"]))
        for tid, ss in times.items():
            t = info[tid]
            if t["shape_id"] not in shapes: continue
            full, part = shapes[t["shape_id"]]
            k = []
            for _, tm, sid in sorted(ss):
                h, m, s = map(int, tm.split(":"))
                k += [h * 3600 + m * 60 + s, round(full.project(stops[sid]) - starts[t["shape_id"]])]
            if k[1] > k[-1]: continue
            key, name, color, cars, style = wanted[t["route_id"]]
            r = routes.setdefault(key, {"name": name, "color": color, "cars": cars, "style": style, "shapes": {}})
            r["shapes"].setdefault(f"{feed}{t['shape_id']}", [round(c, 1) for q in part.coords for c in q])
            sv = f"{feed}:{t['service_id']}"
            services.setdefault(sv, None)
            trips.append([key, sv, f"{feed}{t['shape_id']}", t["trip_headsign"].strip('"').title(), k])
        if (d / "calendar.txt").exists():
            for c in rows(d, "calendar.txt"):
                if f"{feed}:{c['service_id']}" in services:
                    services[f"{feed}:{c['service_id']}"] = [c["start_date"], c["end_date"], "".join(c[x] for x in ("sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"))]
        extra = defaultdict(lambda: [[], []])
        for c in rows(d, "calendar_dates.txt"):
            if f"{feed}:{c['service_id']}" in services: extra[f"{feed}:{c['service_id']}"][int(c["exception_type"]) - 1].append(c["date"])
        for sv, (add, drop) in extra.items(): services[sv] = [*(services[sv] or ["", "", ""]), add, drop]
    runways = []
    for r in csv.DictReader(open(RAW / "phl-runways.csv")):
        if r["closed"] == "1": continue
        a, b = (xz(float(r[f"{e}_longitude_deg"]), float(r[f"{e}_latitude_deg"])) for e in ("le", "he"))
        runways.append({"ends": [r["le_ident"], r["he_ident"]], "p": [round(c, 1) for c in (*a, *b)], "w": round(float(r["width_ft"]) * .3048, 1)})
    (OUT / "region.json").write_text(json.dumps({"routes": routes, "services": services, "trips": trips, "runways": runways}, separators=(",", ":")))
    print({k: (len(v["shapes"]), sum(t[0] == k for t in trips)) for k, v in routes.items()}, "runways", [(r["ends"], round(math.dist(r["p"][:2], r["p"][2:]))) for r in runways])

main()
