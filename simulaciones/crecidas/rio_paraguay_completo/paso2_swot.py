# Paso 2: tramos SWORD sobre el eje completo + series SWOT (Hydrocron) + cero de cada regla
# cero = mediana(WSE_SWOT interpolada en la regla − lectura del mismo día), descarte de atípicos > 3·MAD (mín 0,25 m)
import json, csv, io, time, math, statistics as st, sys
import numpy as np, requests
from osgeo import ogr, osr
ogr.UseExceptions()
D = "02_calibracion_swot/"
reglas = json.load(open("01_eje/reglas_sobre_eje.json"))
ds = ogr.Open("01_eje/eje_rio_paraguay_completo.gpkg"); lyr = ds.GetLayerByName("eje"); feat = lyr.GetNextFeature(); g = feat.GetGeometryRef()
P = np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())]); cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(0)
utm = osr.SpatialReference(); utm.ImportFromEPSG(32721); tr = osr.CoordinateTransformation(wgs, utm)
def proyectar(x, y):
    a = P[:-1]; b = P[1:]; ab = b - a; L2 = (ab ** 2).sum(1) + 1e-9
    tt = np.clip(((x - a[:, 0]) * ab[:, 0] + (y - a[:, 1]) * ab[:, 1]) / L2, 0, 1)
    q = a + tt[:, None] * ab; d = np.hypot(q[:, 0] - x, q[:, 1] - y); i = int(np.argmin(d))
    return float(d[i]), float(cum[i] + tt[i] * math.sqrt(L2[i])) / 1000

if "--sin-descarga" not in sys.argv:
    out = []; page = 1
    while True:
        for k in range(6):
            r = requests.get("https://fts.podaac.earthdata.nasa.gov/v1/rivers/reach/642", params=dict(page_size=100, page_number=page), timeout=120)
            if r.status_code in (200, 206): break
            time.sleep(3)
        res = r.json().get("results", [])
        out += [x for x in res if -59.5 < x["x"] < -56.5 and -27.5 < x["y"] < -19.8]
        if len(res) < 100: break
        page += 1
    main = []
    for x in out:
        X, Y = tr.TransformPoint(x["x"], x["y"])[:2]; d, km = proyectar(X, Y)
        if d < 3000 and str(x["reach_id"]).endswith("1") and x["facc"] > 300000:
            x["km_eje"] = km; x["dist_eje_m"] = d; main.append(x)
    main.sort(key=lambda x: x["km_eje"])
    json.dump(main, open(D + "sword_tramos_cauce_principal.json", "w"), indent=0)
    print("tramos SWORD en el cauce principal:", len(main), "km", round(main[0]["km_eje"]), "-", round(main[-1]["km_eje"]))
    URL = "https://soto.podaac.earthdatacloud.nasa.gov/hydrocron/v1/timeseries"
    fields = "reach_id,time_str,wse,wse_u,reach_q,dark_frac,xovr_cal_q,width,cycle_id,pass_id"
    rows = []
    for x in main:
        params = dict(feature="Reach", feature_id=x["reach_id"], start_time="2026-05-01T00:00:00Z", end_time="2026-12-20T23:59:59Z",
                      output="csv", fields=fields, collection_name="SWOT_L2_HR_RiverSP_D")
        for k in range(5):
            try:
                q = requests.get(URL, params=params, timeout=180)
                if q.status_code in (200, 400, 404): break
            except Exception: pass
            time.sleep(5)
        if q.status_code != 200: continue
        for row in csv.DictReader(io.StringIO(q.json()["results"]["csv"])):
            if row.get("time_str") not in (None, "", "no_data"): rows.append(row)
    keys = sorted({k for row in rows for k in row})
    with open(D + "swot_crudo.csv", "w", newline="") as f:
        w = csv.DictWriter(f, keys); w.writeheader(); w.writerows(rows)
    print("observaciones SWOT", len(rows))

main = json.load(open(D + "sword_tramos_cauce_principal.json")); rkm = {str(x["reach_id"]): x["km_eje"] for x in main}
ref = {str(x["reach_id"]): x["wse"] for x in main}  # cota media SWORD: se descartan pasadas a > 8 m (detección errónea)
obs = {}; malas = 0; crudo = list(csv.DictReader(open(D + "swot_crudo.csv")))
for row in crudo:
    try:
        wse = float(row["wse"]); u = float(row["wse_u"]); q = int(float(row["reach_q"])); dk = float(row["dark_frac"])
    except Exception: malas += 1; continue
    if wse < -1000 or q > 1 or dk > 0.5 or u > 0.5 or row["reach_id"] not in rkm or abs(wse - ref[row["reach_id"]]) > 8: malas += 1; continue
    obs.setdefault(row["time_str"][:10], {})[row["reach_id"]] = wse
print("SWOT total", len(crudo), "descartadas", malas)
niv = {}
for row in csv.DictReader(open(D + "niveles_dmh_geolab.csv")): niv[(row["estacion"], row["fecha"])] = float(row["nivel_m"])
res = {}; pares = []
for E, v in reglas.items():
    if E.startswith("_"): continue
    k0 = v["km_eje"]; br = []; ex = []
    for fecha, dd in sorted(obs.items()):
        if (E, fecha) not in niv: continue
        pts = sorted((rkm[r], w) for r, w in dd.items())
        up = [p for p in pts if p[0] <= k0]; dn = [p for p in pts if p[0] >= k0]
        if up and dn and dn[0][0] - up[-1][0] <= 30: a, b = up[-1], dn[0]; dest = br
        elif len(dn) >= 2 and dn[0][0] - k0 <= (80 if E == "bahia_negra" else 15) and dn[1][0] - dn[0][0] <= 30: a, b = dn[0], dn[1]; dest = ex
        elif len(up) >= 2 and k0 - up[-1][0] <= 15 and up[-1][0] - up[-2][0] <= 30: a, b = up[-2], up[-1]; dest = ex
        else: continue
        t = 0 if b[0] == a[0] else (k0 - a[0]) / (b[0] - a[0]); wse = a[1] + t * (b[1] - a[1])
        dest.append((fecha, wse, wse - niv[(E, fecha)], a[0], b[0]))
    # la extrapolación (un solo lado) se usa SOLO si la regla no tiene ninguna pasada con tramos a ambos lados
    usados = br if br else ex
    for fecha, wse, dif, ka, kb in usados: pares.append((E, fecha, round(wse, 3), niv[(E, fecha)], round(dif, 3), round(ka, 1), round(kb, 1)))
    difs = [u[2] for u in usados]
    if difs:
        med = st.median(difs); mad = st.median([abs(d - med) for d in difs]); lim = max(3 * 1.4826 * mad, 0.25)
        b = [d for d in difs if abs(d - med) <= lim]; m2 = st.median(b)
        res[E] = dict(cero_m_EGM2008=round(m2, 3), n=len(b), n_total=len(difs), desvio_m=round(st.pstdev(b), 3),
                      min=round(min(b), 3), max=round(max(b), 3), km_eje=k0, metodo="SWOT entre tramos" if br else "SWOT extrapolado (un lado)")
    else: res[E] = dict(cero_m_EGM2008=None, n=0, km_eje=k0)
    print(f"{E:17s} km {k0:7.1f} cero {res[E]['cero_m_EGM2008']}  n {res[E]['n']}/{res[E].get('n_total',0)}  desvío {res[E].get('desvio_m')}  {res[E].get('metodo','')}")
with open(D + "pares_swot_regla.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["estacion", "fecha", "wse_swot_interp", "lectura_regla", "diferencia", "km_tramo_arriba", "km_tramo_abajo"]); w.writerows(pares)
json.dump(res, open(D + "ceros_calibrados.json", "w"), indent=1)
