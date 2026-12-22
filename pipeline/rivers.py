import json, struct, urllib.parse, urllib.request
from shapely.ops import unary_union
from build import OUT, RAW, REACH, city_polys, polys

URL = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Hydro/MapServer/1/query"
STEP = 0.5

def areas():
    cache = RAW / "wide-water.json"
    if cache.exists(): return json.loads(cache.read_text())
    out = []
    while True:
        q = dict(where="1=1", geometry="-75.329,39.826,-74.999,40.079", geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326,
                 spatialRel="esriSpatialRelIntersects", outFields="NAME,MTFCC", geometryPrecision=6, resultOffset=len(out), resultRecordCount=500, f="geojson")
        with urllib.request.urlopen(f"{URL}?{urllib.parse.urlencode(q)}", timeout=50) as r: d = json.load(r)
        if "features" not in d: raise RuntimeError(d)
        out += d["features"]
        if len(d["features"]) < 500: break
    cache.write_text(json.dumps(out))
    return out

def main():
    # Lakes sit above river level and have no bridges, so the viewer treats them apart.
    groups = {1: [], 2: []}
    for f in areas(): groups[1 if f["properties"]["MTFCC"] in ("H2030", "H2040") else 2] += [p.intersection(REACH) for p in city_polys(f)]
    joined = {k: unary_union([p.buffer(1, join_style=2) for p in g]).buffer(-1, join_style=2) for k, g in groups.items()}
    recs = []
    for kind, p in [(k, p) for k, g in joined.items() for p in polys(g)]:
        p = p.simplify(3)
        if p.area < 15000 or p.geom_type != "Polygon": continue
        rings = [r for r in ([(round(x / STEP), round(z / STEP)) for x, z in ring.coords[:-1]] for ring in [p.exterior, *p.interiors]) if len(r) >= 3][:255]
        recs.append(struct.pack("<BH", kind, len(rings)) + b"".join(struct.pack("<H", len(r)) + struct.pack(f"<{len(r) * 2}h", *[c for q in r for c in q]) for r in rings))
    (OUT / "rivers.bin").write_bytes(struct.pack("<I", len(recs)) + b"".join(recs))
    print(len(recs), "water areas,", round(sum(g.area for g in joined.values()) / 1e6, 1), "km2,", (OUT / "rivers.bin").stat().st_size, "bytes")

if __name__ == "__main__":
    main()
