import io, json, sys, time, urllib.parse, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

CITY = "https://services.arcgis.com/fLeGjb7u4uXqeF9q/arcgis/rest/services"
BBOX = (-75.215, 39.895, -75.125, 39.985)
PAGE = 2000
RAW = Path(__file__).parent.parent / "data" / "raw"
LAYERS = {
    "buildings": ("LI_BUILDING_FOOTPRINTS/FeatureServer/0", "objectid,address,building_name,base_elevation,approx_hgt,max_hgt", "objectid"),
    "trees": ("ppr_tree_inventory_2025/FeatureServer/0", "objectid,tree_name,tree_dbh", "objectid"),
    "poles": ("Street_Poles/FeatureServer/0", "objectid,type,nlumin,height", "objectid"),
    "streets": ("Street_Centerline/FeatureServer/0", "seg_id,st_name,st_type,class,oneway", "seg_id"),
    "curbs": ("Curbs/FeatureServer/0", "objectid,fcode", "objectid"),
    "parks": ("PPR_Parks/FeatureServer/0", "FID,PUBLIC_NAM", "FID"),
    "rail": ("Rail/FeatureServer/0", "objectid,fcode", "objectid"),
}
OVERPASS = "https://overpass-api.de/api/interpreter"
OSM = {
    "camden": '(way["building"](39.900,-75.140,39.985,-75.100);way["man_made"="pier"](39.88,-75.18,39.99,-75.10);relation["man_made"="pier"](39.88,-75.18,39.99,-75.10););out geom;',
    "osm_parts": 'way["building:part"]({b});out geom;',
    "osm_water": '(way["natural"="water"]({b});relation["natural"="water"]({b}););out geom;',
}

def get(url, data=None, tries=3, timeout=45):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": "city-map-build/0.1"})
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

def osm(name):
    out = RAW / f"{name}.json"
    if out.exists():
        return f"{name}: cached"
    b = f"{BBOX[1]},{BBOX[0]},{BBOX[3]},{BBOX[2]}"
    q = "[out:json][timeout:70];" + OSM[name].format(b=b)
    d = get(OVERPASS, urllib.parse.urlencode({"data": q}).encode(), tries=1, timeout=75)
    if "remark" in d:
        raise RuntimeError(f"{name}: {d['remark']}")
    out.write_text(json.dumps(d["elements"]))
    return f"{name}: {len(d['elements'])}"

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
    with ThreadPoolExecutor(8) as pages, ThreadPoolExecutor(7) as layers, ThreadPoolExecutor(2) as o:
        jobs = {n: layers.submit(city, pages, n) for n in LAYERS} | {n: o.submit(osm, n) for n in OSM} | {"gtfs": layers.submit(gtfs)}
        for n, j in jobs.items():
            try:
                print(j.result(), flush=True)
            except Exception as e:
                failed = True
                print("FAILED", n, e, flush=True)
    sys.exit(failed)

main()
