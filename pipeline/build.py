import csv, json, math, struct, time
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from shapely import make_valid
from shapely.geometry import LineString, Point, Polygon, box, shape
from shapely.ops import unary_union

ROOT = Path(__file__).parent.parent
RAW, OUT = ROOT / "data/raw", ROOT / "public/data"
LON0, LAT0 = -75.1636, 39.9526
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 111132
UNIT = 0.25
REACH = box(-14000, -14000, 14000, 14000)
FT = 0.3048
BB = (-75.215, 39.895, -75.125, 39.985)

def xz(lon, lat):
    return ((lon - LON0) * KX, -(lat - LAT0) * KZ)

W0, W1 = xz(BB[0], BB[3]), xz(BB[2], BB[1])
WORLD = box(W0[0], W0[1], W1[0], W1[1])

def load(n):
    return json.loads((RAW / f"{n}.json").read_text())

def polys(g):
    if g.is_empty: return []
    if g.geom_type == "Polygon": return [g]
    return [p for x in getattr(g, "geoms", []) for p in polys(x)]

def city_polys(f):
    g = f["geometry"]
    if not g: return []
    cs = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    out = []
    for c in cs:
        p = Polygon([xz(*q[:2]) for q in c[0]], [[xz(*q[:2]) for q in r] for r in c[1:] if len(r) > 3])
        out += polys(p if p.is_valid else make_valid(p))
    return out

def rings(p):
    out = []
    for r in [p.exterior, *p.interiors]:
        pts = []
        for x, z in r.coords[:-1]:
            q = (round(x / UNIT), round(z / UNIT))
            if not pts or pts[-1] != q: pts.append(q)
        if len(pts) > 1 and pts[0] == pts[-1]: pts.pop()
        if len(pts) >= 3: out.append(pts)
        elif r is p.exterior: return []
    return out

def pack(p, head):
    rs = rings(p)[:255]
    if not rs: return b""
    return head + struct.pack("<H", len(rs)) + b"".join(
        struct.pack("<H", len(r)) + struct.pack(f"<{len(r)*2}h", *[max(-32768, min(32767, c)) for q in r for c in q]) for r in rs)

def water_shapes():
    import shapefile

    clipped = []
    for county in ("phl", "camden"):
        with shapefile.Reader(str(RAW.parent / f"{county}-water.zip")) as reader:
            for feature in reader.iterShapes(bbox=BB):
                for polygon in city_polys({"geometry": feature.__geo_interface__}):
                    clipped.extend(polys(polygon.intersection(WORLD)))
    return unary_union(clipped)

def ground():
    water = water_shapes()
    recs = []
    def add(kind, geom, tol, least=8):
        for p in polys(geom):
            if p.area > least: recs.append(pack(p.simplify(tol), struct.pack("<B", kind)))
    add(2, water, .8)
    for f in load("curbs"):
        if f["properties"]["fcode"] == 1000: continue
        for p in city_polys(f): add(0, p, .3)
    for f in load("parks"):
        for p in city_polys(f): add(1, p.difference(water) if p.intersects(water) else p, .5)
    decks, big = [], unary_union([p for p in polys(water) if p.area > 60000])
    for f in load("streets"):
        g = shape(f["geometry"])
        for l in getattr(g, "geoms", [g]):
            line = LineString([xz(*q[:2]) for q in l.coords])
            if line.intersects(big) and line.centroid.x < 1500:
                decks.append(line.buffer(14 if f["properties"]["class"] in (1, 2) else 8, cap_style=2))
    add(3, unary_union(decks), .4)
    recs = [r for r in recs if r]
    (OUT / "ground.bin").write_bytes(struct.pack("<I", len(recs)) + b"".join(recs))
    return f"ground {len(recs)}, water {water.area/1e6:.2f} km2, bridge segments {len(decks)}"

EVERGREEN = ("PINUS", "PICEA", "ILEX", "THUJA", "JUNIPERUS", "CEDRUS", "TSUGA", "ABIES", "MAGNOLIA GRANDIFLORA", "TAXUS", "CHAMAECYPARIS", "CRYPTOMERIA")
def tree_kind(n):
    n = (n or "").upper()
    if n.startswith(EVERGREEN): return 1
    if "CHERRY" in n or "MALUS" in n or "CERCIS" in n: return 2
    if n.startswith("GINKGO"): return 3
    if n.startswith("PYRUS"): return 4
    if n.startswith(("ACER", "LIQUIDAMBAR", "NYSSA")): return 5
    return 0

def points():
    t = []
    for f in load("trees"):
        if not f["geometry"]: continue
        x, z = xz(*f["geometry"]["coordinates"][:2])
        t += [round(x / UNIT), round(z / UNIT), tree_kind(f["properties"]["tree_name"]) << 8 | min(255, max(2, round(f["properties"]["tree_dbh"] or 6)))]
    (OUT / "trees.bin").write_bytes(struct.pack(f"<{len(t)}h", *t))
    p = []
    for f in load("poles"):
        if not f["geometry"] or not f["properties"]["nlumin"]: continue
        x, z = xz(*f["geometry"]["coordinates"][:2])
        p += [round(x / UNIT), round(z / UNIT), round(min(40, max(10, f["properties"]["height"] or 25)) * FT * 10)]
    (OUT / "lamps.bin").write_bytes(struct.pack(f"<{len(p)}h", *p))
    return f"trees {len(t)//3}, lamps {len(p)//3}"

def rows(d, n):
    with open(Path(d) / n, encoding="utf-8-sig") as f: yield from csv.DictReader(f)

def transit():
    base = RAW / "gtfs"
    routes, metro = {}, {"L1", "B1", "B2", "B3"}
    sched = {"calendar": [], "exceptions": [], "trips": []}
    for feed in ("google_rail", "google_bus"):
        d = base / feed
        rs = {r["route_id"]: r for r in rows(d, "routes.txt")}
        count, trips = defaultdict(int), {}
        for t in rows(d, "trips.txt"):
            count[t["route_id"], t["shape_id"]] += 1
            if t["route_id"] in metro: trips[t["trip_id"]] = t
        pts = defaultdict(list)
        for s in rows(d, "shapes.txt"):
            pts[s["shape_id"]].append((int(s["shape_pt_sequence"]), float(s["shape_pt_lon"]), float(s["shape_pt_lat"])))
        lines = {}
        for (rid, sid), _ in sorted(count.items(), key=lambda kv: -kv[1]):
            if sid not in pts: continue
            l = LineString([xz(a, b) for _, a, b in sorted(pts[sid])]).simplify(1.5 if rid in metro else 2.5)
            lines[sid] = l
            r = routes.setdefault(rid, {"name": rs[rid]["route_long_name"], "color": rs[rid]["route_color"] or "4a90c2", "type": int(rs[rid]["route_type"]), "shapes": []})
            if l.intersects(REACH) and (len(r["shapes"]) < 6 or rid in metro):
                r["shapes"].append({"id": sid, "p": [round(c, 1) for q in l.coords for c in q]})
        if feed == "google_bus":
            stops = {s["stop_id"]: Point(xz(float(s["stop_lon"]), float(s["stop_lat"]))) for s in rows(d, "stops.txt")}
            st = defaultdict(list)
            for s in rows(d, "stop_times.txt"):
                if s["trip_id"] in trips: st[s["trip_id"]].append((int(s["stop_sequence"]), s["arrival_time"], s["stop_id"]))
            services = set()
            for tid, ss in st.items():
                t = trips[tid]
                l = lines.get(t["shape_id"])
                if l is None: continue
                k = []
                for _, tm, sid in sorted(ss):
                    h, m, s = map(int, tm.split(":"))
                    k += [h * 3600 + m * 60 + s, round(l.project(stops[sid]))]
                services.add(t["service_id"])
                sched["trips"].append([t["route_id"], t["service_id"], t["shape_id"], t["trip_headsign"], k])
            sched["calendar"] = [[c["service_id"], c["start_date"], c["end_date"], "".join(c[x] for x in ("sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"))] for c in rows(d, "calendar.txt") if c["service_id"] in services]
            sched["exceptions"] = [[c["service_id"], c["date"], int(c["exception_type"])] for c in rows(d, "calendar_dates.txt") if c["service_id"] in services]
    routes = {k: v for k, v in routes.items() if v["shapes"]}
    (OUT / "routes.json").write_text(json.dumps(routes, separators=(",", ":")))
    (OUT / "subway.json").write_text(json.dumps(sched, separators=(",", ":")))
    return f"routes {len(routes)}, subway trips {len(sched['trips'])}"

def timed(f):
    t = time.time(); r = f(); return f"{r} ({time.time()-t:.1f}s)"

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(3) as ex:
        for j in [ex.submit(timed, f) for f in (points, ground, transit)]: print(j.result(), flush=True)
