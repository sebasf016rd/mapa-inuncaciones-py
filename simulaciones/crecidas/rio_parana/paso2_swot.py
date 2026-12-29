# Paso 2: tramos SWORD del río Paraná sobre los ejes T1 y T2 + series SWOT (Hydrocron) + cero de cada regla del T1
# cero = mediana(WSE_SWOT interpolada en la regla − lectura del mismo día), descarte de atípicos > 3·MAD (mín 0,25 m)
# Uso: python paso2_swot.py [--sin-descarga]
import json, csv, io, time, math, statistics as st, sys
import numpy as np, requests
from osgeo import ogr, osr
ogr.UseExceptions()
D = "02_calibracion_swot/"
reglas = json.load(open("01_ejes/reglas_sobre_eje.json"))
wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(0)
utm = osr.SpatialReference(); utm.ImportFromEPSG(32721); tr = osr.CoordinateTransformation(wgs, utm)
EJES = {}
ds = ogr.Open("01_ejes/ejes_rio_parana.gpkg")
for T in ("T1", "T2"):
    lyr_ = ds.GetLayerByName("eje_" + T); ft_ = lyr_.GetNextFeature(); g = ft_.GetGeometryRef()
    P = np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())]); EJES[T] = (P, np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))])
def proyectar(T, x, y):
    P, cum = EJES[T]; a = P[:-1]; b = P[1:]; ab = b - a; L2 = (ab ** 2).sum(1) + 1e-9
    tt = np.clip(((x - a[:, 0]) * ab[:, 0] + (y - a[:, 1]) * ab[:, 1]) / L2, 0, 1)
    q = a + tt[:, None] * ab; d = np.hypot(q[:, 0] - x, q[:, 1] - y); i = int(np.argmin(d))
    return float(d[i]), float(cum[i] + tt[i] * math.sqrt(L2[i])) / 1000

if "--sin-descarga" not in sys.argv:
    out = []; page = 1
    while True:
        for k in range(6):
            try:
                r = requests.get("https://fts.podaac.earthdata.nasa.gov/v1/rivers/reach/642", params=dict(page_size=100, page_number=page), timeout=120)
                if r.status_code in (200, 206): break
            except Exception: pass
            time.sleep(3)
        res = r.json().get("results", [])
        out += [x for x in res if -58.9 < x["x"] < -54.3 and -27.8 < x["y"] < -25.2]
        if len(res) < 100: break
        page += 1
    main = []
    for x in out:
        X, Y = tr.TransformPoint(x["x"], x["y"])[:2]
        for T in EJES:
            d, km = proyectar(T, X, Y)
            if d < 5000 and x["facc"] > 500000 and 0 < km < EJES[T][1][-1] / 1000:
                x = dict(x); x.pop("geometry", None); x["tramo"] = T; x["km_eje"] = km; x["dist_eje_m"] = d; main.append(x)
    main.sort(key=lambda x: (x["tramo"], x["km_eje"]))
    json.dump(main, open(D + "sword_tramos_parana.json", "w"), indent=0)
    for T in EJES: print(T, "tramos SWORD:", sum(1 for x in main if x["tramo"] == T))
    URL = "https://soto.podaac.earthdatacloud.nasa.gov/hydrocron/v1/timeseries"
    fields = "reach_id,time_str,wse,wse_u,reach_q,dark_frac,xovr_cal_q,width,cycle_id,pass_id"
    rows = []
    for x in {m["reach_id"]: m for m in main}.values():
        params = dict(feature="Reach", feature_id=x["reach_id"], start_time="2026-05-01T00:00:00Z", end_time="2026-12-20T23:59:59Z",
                      output="csv", fields=fields, collection_name="SWOT_L2_HR_RiverSP_D")
        q = None
        for k in range(5):
            try:
                q = requests.get(URL, params=params, timeout=180)
                if q.status_code in (200, 400, 404): break
            except Exception: pass
            time.sleep(5)
        if q is None or q.status_code != 200: continue
        for row in csv.DictReader(io.StringIO(q.json()["results"]["csv"])):
            if row.get("time_str") not in (None, "", "no_data"): rows.append(row)
    keys = sorted({k for row in rows for k in row})
    with open(D + "swot_crudo.csv", "w", newline="") as f:
        w = csv.DictWriter(f, keys); w.writeheader(); w.writerows(rows)
    print("observaciones SWOT", len(rows))

main = json.load(open(D + "sword_tramos_parana.json"))
for x in main: print(f"{x['tramo']} km {x['km_eje']:6.1f} {x['reach_id']} wse_sword {x['wse']:7.2f} lakeflag {x['lakeflag']} a {x['dist_eje_m']:.0f} m  obstr {x['obstr_type']}")
