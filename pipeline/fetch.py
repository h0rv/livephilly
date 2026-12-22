import io, json, sys, time, urllib.parse, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

CITY = "https://services.arcgis.com/fLeGjb7u4uXqeF9q/arcgis/rest/services"
BBOX = (-75.215, 39.895, -75.125, 39.985)
PAGE = 2000
RAW = Path(__file__).parent.parent / "data" / "raw"
LAYERS = {
    "trees": ("ppr_tree_inventory_2025/FeatureServer/0", "objectid,tree_name,tree_dbh", "objectid"),
    "poles": ("Street_Poles/FeatureServer/0", "objectid,type,nlumin,height", "objectid"),
    "streets": ("Street_Centerline/FeatureServer/0", "seg_id,st_name,st_type,class,oneway", "seg_id"),
    "curbs": ("Curbs/FeatureServer/0", "objectid,fcode", "objectid"),
    "parks": ("PPR_Parks/FeatureServer/0", "FID,PUBLIC_NAM", "FID"),
    "rail": ("Rail/FeatureServer/0", "objectid,fcode", "objectid"),
}
TIGER = "https://www2.census.gov/geo/tiger/TIGER2024/AREAWATER"
WATER = {"phl": "42101", "camden": "34007"}

def get(url, tries=3, timeout=45):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "city-map-build/0.1"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.load(r)
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(2 * (i + 1))

def query(svc, **kw):
    base = dict(where="1=1", geometry=",".join(map(str, BBOX)), geometryType="esriGeometryEnvelope",
                inSR=4326, spatialRel="esriSpatialRelIntersects", outSR=4326)
    d = get(f"{CITY}/{svc}/query?" + urllib.parse.urlencode(base | kw))
    if "error" in d:
        raise RuntimeError(f"{svc}: {d['error']}")
    return d

def city(pool, name):
    out = RAW / f"{name}.json"
    if out.exists():
        return f"{name}: cached"
    svc, fields, key = LAYERS[name]
    n = query(svc, returnCountOnly="true", f="json")["count"]
    pages = list(pool.map(lambda o: query(svc, outFields=fields, orderByFields=key, resultOffset=o,
                 resultRecordCount=PAGE, geometryPrecision=7, f="geojson")["features"], range(0, n, PAGE)))
    feats = [f for p in pages for f in p]
    if len(feats) != n:
        raise RuntimeError(f"{name}: expected {n}, got {len(feats)}")
    out.write_text(json.dumps(feats))
    return f"{name}: {n}"

def water(name: str) -> str:
    out = RAW.parent / f"{name}-water.zip"
    if zipfile.is_zipfile(out):
        return f"{out.name}: cached"
    url = f"{TIGER}/tl_2024_{WATER[name]}_areawater.zip"
    with urllib.request.urlopen(url, timeout=60) as response:
        data = response.read()
    if not zipfile.is_zipfile(io.BytesIO(data)):
        raise ValueError(f"Invalid water archive: {url}")
    out.write_bytes(data)
    return f"{out.name}: done"

def gtfs():
    if (RAW / "gtfs").exists():
        return "gtfs: cached"
    req = urllib.request.Request("https://www3.septa.org/developer/gtfs_public.zip", headers={"User-Agent": "city-map-build/0.1"})
    with urllib.request.urlopen(req, timeout=60) as r:
        outer = zipfile.ZipFile(io.BytesIO(r.read()))
    for name in ("google_rail", "google_bus"):
        zipfile.ZipFile(io.BytesIO(outer.read(f"{name}.zip"))).extractall(RAW / "gtfs" / name)
    return "gtfs: done"

def main():
    failed = False
    RAW.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(8) as pages, ThreadPoolExecutor(7) as layers:
        jobs = {n: layers.submit(city, pages, n) for n in LAYERS}
        jobs.update({n: layers.submit(water, n) for n in WATER})
        jobs["gtfs"] = layers.submit(gtfs)
        for n, j in jobs.items():
            try:
                print(j.result(), flush=True)
            except Exception as e:
                failed = True
                print("FAILED", n, e, flush=True)
    sys.exit(failed)

if __name__ == "__main__":
    main()
