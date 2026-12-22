import csv, io, json, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

OUT = Path(__file__).parent.parent / "data/raw/opa.json"
BOX = "the_geom && ST_MakeEnvelope(-75.215,39.895,-75.125,39.985,4326)"

def sql(q):
    u = "https://phl.carto.com/api/v2/sql?" + urllib.parse.urlencode({"q": q, "format": "csv"})
    with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "city-map-build/0.1"}), timeout=45) as r:
        return list(csv.DictReader(io.StringIO(r.read().decode())))

def page(a):
    return sql(f"select location,year_built,category_code c,building_code_description d,building_code_description_new n,exterior_condition e,ST_X(the_geom) x,ST_Y(the_geom) y from opa_properties_public where {BOX} and cartodb_id>={a} and cartodb_id<{a + 50000}")

if __name__ == "__main__" and not OUT.exists():
    top = int(sql("select max(cartodb_id) m from opa_properties_public")[0]["m"])
    with ThreadPoolExecutor(4) as ex:
        rows = [[r["location"], int(r["year_built"]) if r["year_built"].isdigit() else 0, r["c"].strip(), f"{r['n']} {r['d']}".upper(), r["e"], float(r["x"]), float(r["y"])] for p in ex.map(page, range(0, top + 1, 50000)) for r in p]
    want = int(sql(f"select count(*) n from opa_properties_public where {BOX}")[0]["n"])
    if len(rows) != want: raise SystemExit(f"opa: expected {want}, got {len(rows)}")
    OUT.write_text(json.dumps(rows))
    print("opa", len(rows))
