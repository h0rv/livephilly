import csv, json, math, struct, time
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from shapely import STRtree, make_valid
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

def num(v):
    try: return float(str(v).split()[0].rstrip("m"))
    except (ValueError, IndexError): return None

ROOF = {"pyramidal": 1, "gabled": 2, "hipped": 1, "dome": 3, "round": 3, "onion": 3}

def norm(s):
    s = " ".join((s or "").upper().split("#")[0].split())
    head, _, rest = s.partition(" ")
    return f"{head.split('-')[0].rstrip('ABCDEFGHIJKLMNOPQRSTUVWXYZ')} {rest}"

def style_of(year, cat, d, h, area, oid):
    r = (oid * 7919) % 10
    old, mid = 0 < year < 1945, 1945 <= year < 1985
    if "PARKING" in d and cat in ("7", "4"): return 9
    if "RELIG" in d or "CHURCH" in d: return 10
    if h < 17 and area < 420:
        if cat in ("3", "15") or "MIXED" in d or "STORE" in d or "RETAIL" in d or "RESTAURANT" in d: return 3
        if cat == "5" or "WAREHOUSE" in d or "GARAGE" in d: return 7
        if "MODERN" in d or year >= 1995: return 2
        return 1 if "PORCH" in d or "TWIN" in d else 0
    if cat == "5" or "WAREHOUSE" in d or "GARAGE" in d: return 7
    if h > 45:
        if old: return 4
        if mid: return 5
        if year: return 6 if h > 75 or "OFF" in d or "HOTEL" in d else 8
        return 6 if r < 5 else 5 if r < 7 else 4
    if old: return 7 if area > 2500 and h < 12 else 4
    if mid: return 5
    if year: return 6 if cat == "10" or "OFF" in d else 8
    return 7 if area > 1500 and h < 16 else 0 if area < 260 and h < 17 else 4 if r < 6 else 5

def bucket(y):
    return 0 if y <= 0 else 1 if y < 1890 else 2 if y < 1945 else 3 if y < 1985 else 4 if y < 2005 else 5

def buildings():
    import numpy as np
    import shapely
    from collections import Counter
    parts = []
    for e in load("osm_parts"):
        g = [xz(q["lon"], q["lat"]) for q in e.get("geometry", [])]
        if len(g) < 4: continue
        t = e["tags"]
        h = num(t.get("height")) or (num(t.get("building:levels")) or 0) * 3.6
        lo = num(t.get("min_height")) or (num(t.get("building:min_level")) or 0) * 3.6
        if h <= lo: continue
        p = Polygon(g)
        p = p if p.is_valid else make_valid(p)
        roof = ROOF.get(t.get("roof:shape"), 0)
        rh = num(t.get("roof:height")) or ((num(t.get("roof:levels")) or 0) * 3.6) or (min(0.18 * h, math.sqrt(p.area) * .6) if roof else 0)
        for q in polys(p): parts.append((q, h, lo, roof, min(rh, h - lo), t.get("building:material") == "glass"))
    tree = STRtree([p[0] for p in parts])
    opa = [r for r in load("opa") if r[2] not in ("6", "12", "13")]
    by_addr = {}
    for r in opa:
        k = norm(r[0])
        if k not in by_addr or r[1] > 0 and by_addr[k][1] <= 0: by_addr[k] = r
    opts = STRtree([Point(xz(r[5], r[6])) for r in opa])
    piers = pier_shapes(); decks = STRtree(piers)
    out, part_info, matched, dated, total, replaced = [], {}, 0, 0, 0, 0
    for f in load("buildings"):
        a = f["properties"]
        h = (a["approx_hgt"] or a["max_hgt"] or 10) * FT
        if (a["building_name"] or "") == "City Hall": continue
        rec = by_addr.get(norm(a["address"]))
        for p in city_polys(f):
            if p.area < 6 or any(p.intersection(piers[i]).area > .8 * max(p.area, piers[i].area) for i in decks.query(p)): continue
            r = rec
            if r is None:
                near = [i for i in opts.query(p.buffer(4), predicate="intersects")]
                if near: r = max((opa[i] for i in near), key=lambda q: q[1] > 0)
            year, cat, d = (r[1], r[2], r[3]) if r else (0, "", "")
            total += 1; matched += r is not None; dated += year > 0
            hit = [i for i in tree.query(p) if parts[i][0].intersection(p).area > .5 * parts[i][0].area]
            if hit:
                cover = unary_union([parts[i][0] for i in hit]).intersection(p).area / p.area
                if cover > .6 and max(parts[i][1] for i in hit) > .6 * h:
                    top = max(parts[i][1] for i in hit)
                    for i in hit: part_info[i] = (year, cat, d, top, a["objectid"])
                    replaced += 1
                    continue
            out.append((p.simplify(.35), style_of(year, cat, d, h, p.area, a["objectid"]), 0, max(2.5, h), 0, 0, bucket(year), a["objectid"] & 0xffff))
    west = STRtree([o[0] for o in out])
    for e in load("camden"):
        t, g = e["tags"], [xz(q["lon"], q["lat"]) for q in e.get("geometry", [])]
        if "building" not in t or len(g) < 4: continue
        for p in polys(make_valid(Polygon(g))):
            if p.area < 12 or len(west.query(p, predicate="intersects")): continue
            h = num(t.get("height")) or (num(t.get("building:levels")) or 0) * 3.4 or (7 if p.area < 260 else 9)
            out.append((p.simplify(.35), style_of(0, "", "", h, p.area, e["id"]), 0, max(2.5, h), 0, 0, 0, e["id"] & 0xffff))
    for i, (year, cat, d, top, oid) in part_info.items():
        p, h, lo, roof, rh, glass = parts[i]
        s = 6 if glass or top > 110 and not 0 < year < 1945 else style_of(year, cat, d, max(h, 46), p.area, oid)
        out.append((p, s, roof, h, lo, rh, bucket(year), oid & 0xffff))

    geoms, info = [], []
    for o in out:
        rs = rings(o[0])[:255]
        if rs: geoms.append(rs); info.append(o)
    A, B, own = [], [], []
    for i, rs in enumerate(geoms):
        for k, r in enumerate(rs):
            area = sum(r[j][0] * r[(j + 1) % len(r)][1] - r[(j + 1) % len(r)][0] * r[j][1] for j in range(len(r)))
            if (area < 0) != (k > 0): r.reverse()
            A += r; B += r[1:] + r[:1]; own += [i] * len(r)
    A, B, own = np.array(A) * UNIT, np.array(B) * UNIT, np.array(own)
    D = B - A
    L = np.maximum(np.hypot(D[:, 0], D[:, 1]), 1e-6)
    N = np.stack([D[:, 1], -D[:, 0]], 1) / L[:, None]
    H = np.array([o[3] for o in info])
    LO = np.array([o[4] for o in info])
    feet = STRtree([o[0] for o in info])
    cover = np.zeros((3, len(A)))
    for s, t in enumerate((.12, .5, .88)):
        e, b = feet.query(shapely.points(A + D * t + N * .5), predicate="intersects")
        ok = (b != own[e]) & (LO[b] <= LO[own[e]] + .5)
        np.maximum.at(cover[s], e[ok], H[b[ok]])
    least, middle = cover.min(0), np.sort(cover, 0)[1]
    kind = np.zeros(len(A), np.uint8)
    kind[middle > np.where(H[own] < 16, .55, .93) * H[own]] = 1
    kind[least > H[own] + .05] = 3
    streets = STRtree([LineString([xz(*q[:2]) for q in l.coords]) for f in load("streets") for g in [shape(f["geometry"])] for l in getattr(g, "geoms", [g])])
    M = (A + B) / 2
    cand = np.flatnonzero((kind == 0) & (L > 2.2))
    dist = np.full(len(A), 1e9)
    for reach in (7, 11, 16, 24, 34):
        todo = cand[dist[cand] > 1e8]
        e, _ = streets.query(shapely.linestrings(np.stack([M[todo], M[todo] + N[todo] * reach], 1)), predicate="intersects")
        dist[todo[np.unique(e)]] = reach
    best = np.full(len(info), 1e9)
    np.minimum.at(best, own, dist)
    kind[(dist < 1e8) & (dist <= best[own] + 5)] = 2
    recs, j = [], 0
    for rs, o in zip(geoms, info):
        n = sum(map(len, rs))
        recs.append(struct.pack("<BBHHHBHH", o[1], o[2], round(o[3] * 10), round(o[4] * 10), round(o[5] * 10), o[6], o[7], len(rs))
            + b"".join(struct.pack("<H", len(r)) + struct.pack(f"<{len(r)*2}h", *[max(-32768, min(32767, c)) for q in r for c in q]) for r in rs) + kind[j:j + n].tobytes())
        j += n
    (OUT / "buildings.bin").write_bytes(struct.pack("<I", len(recs)) + b"".join(recs))
    return f"buildings {len(recs)}, {replaced} replaced by {len(part_info)} OSM parts, matched {matched/total:.1%}, year {dated/total:.1%}, styles {sorted(Counter(o[1] for o in info).items())}, edges {Counter(kind.tolist())}"

def pier_shapes():
    out = []
    for e in load("camden"):
        if e["tags"].get("man_made") != "pier": continue
        for part in [e] if e["type"] == "way" else [m for m in e["members"] if m.get("role") == "outer"]:
            g = [xz(q["lon"], q["lat"]) for q in part.get("geometry") or []]
            if len(g) > 3 and g[0] == g[-1]: out.append(make_valid(Polygon(g)))
            elif len(g) > 1 and e["type"] == "way": out.append(LineString(g).buffer(2))
    return out

def water_shapes():
    out = []
    for e in load("osm_water"):
        if e["type"] == "way":
            g = [xz(q["lon"], q["lat"]) for q in e.get("geometry", [])]
            if len(g) > 3: out.append(make_valid(Polygon(g)))
            continue
        from shapely.ops import linemerge, polygonize
        lines = {"outer": [], "inner": []}
        for m in e.get("members", []):
            g = [xz(q["lon"], q["lat"]) for q in m.get("geometry") or [] if q]
            if len(g) > 1 and m.get("role") in lines: lines[m["role"]].append(LineString(g))
        outer = unary_union(list(polygonize(unary_union(lines["outer"])))) if lines["outer"] else None
        if outer and not outer.is_empty:
            inner = unary_union(list(polygonize(unary_union(lines["inner"])))) if lines["inner"] else Polygon()
            out.append(outer.difference(inner))
        else:
            print("open water relation", e["tags"].get("name"), len(lines["outer"]))
    return unary_union(out).intersection(WORLD.buffer(1500)).difference(unary_union(pier_shapes()))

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

def cityhall():
    src = ROOT.parent / "golph-driving/public/data/city-hall.json"
    d = json.loads(src.read_text())
    v = [c for m in d["meshes"] for c in m["positions"]]
    s = d["scale"]
    out = []
    for i in range(0, len(v), 9):
        a, b, c = [(v[j] / s, v[j + 1] / s, -v[j + 2] / s) for j in (i, i + 3, i + 6)]
        out += [*a, *c, *b]
    (OUT / "cityhall.bin").write_bytes(struct.pack(f"<{len(out)}f", *out))
    ax = [(round(min(out[k::3]), 1), round(max(out[k::3]), 1)) for k in range(3)]
    return f"city hall {len(out)//9} triangles, scale {s}, origin {d['origin']}, bounds {ax}"

def timed(f):
    t = time.time(); r = f(); return f"{r} ({time.time()-t:.1f}s)"

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(5) as ex:
        for j in [ex.submit(timed, f) for f in (points, cityhall, ground, transit, buildings)]: print(j.result(), flush=True)
