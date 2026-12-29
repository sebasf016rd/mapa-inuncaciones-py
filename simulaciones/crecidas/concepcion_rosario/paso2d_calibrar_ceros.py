# Paso 2d: cero de escala de cada regla = mediana(WSE_SWOT en la regla − lectura del mismo día)
# WSE en la regla: interpolación lineal por distancia a lo largo del eje entre los centros de tramo SWORD
# observados en la misma pasada (mismo día). Ambos en EGM2008 (SWOT wse y Copernicus DEM).
import csv, json, math, statistics as st
from osgeo import ogr, osr
ogr.UseExceptions()
D = "02_calibracion_swot/"
reaches = {str(r["reach_id"]): r for r in json.load(open(D + "sword_reaches_zona.json"))}
est = json.load(open("01_eje_franja_dem/01_estaciones_sobre_eje.json"))
ds = ogr.Open("01_eje_franja_dem/01_eje_rio_paraguay.gpkg"); lyr = ds.GetLayerByName("eje"); feat = lyr.GetNextFeature(); g = feat.GetGeometryRef()
P = [g.GetPoint_2D(i) for i in range(g.GetPointCount())]
cum = [0.0]
for a, b in zip(P[:-1], P[1:]): cum.append(cum[-1] + math.dist(a, b))
wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
utm = osr.SpatialReference(); utm.ImportFromEPSG(32721); tr = osr.CoordinateTransformation(wgs, utm)
def km_eje(x, y):
    best = None
    for i, (a, b) in enumerate(zip(P[:-1], P[1:])):
        dx, dy = b[0]-a[0], b[1]-a[1]; L2 = dx*dx+dy*dy or 1e-9
        t = max(0, min(1, ((x-a[0])*dx+(y-a[1])*dy)/L2)); d = math.dist((a[0]+t*dx, a[1]+t*dy), (x, y))
        if best is None or d < best[0]: best = (d, (cum[i]+t*math.sqrt(L2))/1000)
    return best
rkm = {}
for rid, r in reaches.items():
    x, y = tr.TransformPoint(r["x"], r["y"])[:2]; d, k = km_eje(x, y)
    if d < 3000: rkm[rid] = k

obs = {}  # fecha -> {rid: (wse, wse_u)}
crudo = list(csv.DictReader(open(D + "swot_reaches_crudo.csv")))
desc = {"total": len(crudo), "malas": 0}
for row in crudo:
    try:
        wse = float(row["wse"]); u = float(row["wse_u"]); q = int(float(row["reach_q"])); dk = float(row["dark_frac"])
    except Exception: desc["malas"] += 1; continue
    if wse < -1000 or q > 1 or dk > 0.5 or u > 0.5 or row["reach_id"] not in rkm:
        desc["malas"] += 1; continue
    fecha = row["time_str"][:10]
    obs.setdefault(fecha, {})[row["reach_id"]] = (wse, u)
print("obs SWOT", desc, "fechas", len(obs))

niv = {}
for row in csv.DictReader(open(D + "niveles_dmh_geolab.csv")):
    niv[(row["estacion"], row["fecha"])] = float(row["nivel_m"])
nombres = {"Concepcion": "concepcion", "Antequera": "puerto_antequera", "Rosario": "rosario"}
res = {}; pares = []
for E, eid in nombres.items():
    k0 = est[E]["km_eje"]; difs = []
    for fecha, dd in sorted(obs.items()):
        if (eid, fecha) not in niv: continue
        pts = sorted((rkm[r], w, u) for r, (w, u) in dd.items())
        up = [p for p in pts if p[0] <= k0]; dn = [p for p in pts if p[0] >= k0]
        if not up or not dn: continue
        a, b = up[-1], dn[0]
        if b[0] - a[0] > 30: continue  # tramos demasiado lejos
        t = 0 if b[0] == a[0] else (k0 - a[0]) / (b[0] - a[0])
        wse = a[1] + t * (b[1] - a[1])
        dif = wse - niv[(eid, fecha)]
        difs.append(dif); pares.append((E, fecha, round(wse, 3), niv[(eid, fecha)], round(dif, 3), round(a[0], 1), round(b[0], 1)))
    if difs:
        med = st.median(difs)
        mad = st.median([abs(d - med) for d in difs])
        # descarta valores atípicos (> 3*1.4826*MAD) y recalcula
        lim = max(3 * 1.4826 * mad, 0.25)
        buenos = [d for d in difs if abs(d - med) <= lim]
        med2 = st.median(buenos)
        res[E] = dict(cero_m_EGM2008=round(med2, 3), n=len(buenos), n_total=len(difs),
                      desvio_m=round(st.pstdev(buenos), 3), MAD_m=round(st.median([abs(d - med2) for d in buenos]), 3),
                      min=round(min(buenos), 3), max=round(max(buenos), 3))
    else:
        res[E] = dict(cero_m_EGM2008=None, n=0)
    print(E, res[E])
with open(D + "pares_swot_regla.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["estacion", "fecha", "wse_swot_interp", "lectura_regla", "diferencia", "km_tramo_arriba", "km_tramo_abajo"]); w.writerows(pares)
json.dump(res, open(D + "ceros_calibrados.json", "w"), indent=1)
