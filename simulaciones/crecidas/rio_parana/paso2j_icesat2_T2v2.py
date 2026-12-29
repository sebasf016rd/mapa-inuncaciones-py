# Paso 2j: control del tramo 2 con ICESat-2 ATL13 (OpenAltimetry): cota medida vs superficie del modelo (perfil SWOT escalado con CDE)
# en la fecha de la pasada. Puntos sobre agua JRC ≥ 90 %, a ≤ 2 km del eje; mediana por tramo de 5 km.
import json, sys, os, math, collections, datetime as dt
import numpy as np
from osgeo import gdal, ogr, osr
gdal.UseExceptions(); ogr.UseExceptions()
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import superficie_T2v2 as S
pts = {(round(p["lat"], 6), round(p["lon"], 6)): p for p in json.load(open("03_verificacion_icesat2/atl13_T2_2026-06-01_2026-12-20.json"))}.values()
wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(0)
utm = osr.SpatialReference(); utm.ImportFromEPSG(32721); tr = osr.CoordinateTransformation(wgs, utm)
ds = ogr.Open("01_ejes/ejes_rio_parana.gpkg"); l = ds.GetLayerByName("eje_T2"); f = l.GetNextFeature(); g = f.GetGeometryRef()
P = np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())]); cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
def proyectar(x, y):
    a = P[:-1]; b = P[1:]; ab = b - a; L2 = (ab ** 2).sum(1) + 1e-9
    tt = np.clip(((x - a[:, 0]) * ab[:, 0] + (y - a[:, 1]) * ab[:, 1]) / L2, 0, 1)
    q = a + tt[:, None] * ab; d = np.hypot(q[:, 0] - x, q[:, 1] - y); i = int(np.argmin(d))
    return float(d[i]), float(cum[i] + tt[i] * math.sqrt(L2[i])) / 1000
jrc = gdal.Open("D:/KAO/test/Floods Itapua/datos_JRC_GSW/occurrence_60W_20Sv1_4_2021.tif"); jg = jrc.GetGeoTransform(); jb = jrc.GetRasterBand(1)
G = collections.defaultdict(list)
for p in pts:
    c = int((p["lon"] - jg[0]) / jg[1]); r = int((p["lat"] - jg[3]) / jg[5])
    if not (90 <= int(jb.ReadAsArray(c, r, 1, 1)[0, 0]) <= 100): continue
    X, Y = tr.TransformPoint(p["lon"], p["lat"])[:2]; d, km = proyectar(X, Y)
    if d > 2000 or not (0.5 < km < S.LARGO - 0.5): continue
    G[(p["fecha"], p["rgt"], int(km // 5))].append((km, p["h"]))
fe = sorted(S.L); tt = [dt.date.fromisoformat(x).toordinal() for x in fe]
res = []
for (f_, rgt, b), L in sorted(G.items()):
    if len(L) < 5: continue
    km = float(np.median([a for a, _ in L])); h = np.array([x for _, x in L]); hm = float(np.median(h))
    H = float(np.interp(dt.date.fromisoformat(f_).toordinal(), tt, [S.L[x] for x in fe]))
    kk, zz = S.superficie(dict(H=H)); zm = float(np.interp(km, kk, zz))
    res.append(dict(fecha=f_, rgt=rgt, km=round(km, 1), n=len(L), mad=round(float(np.median(np.abs(h - hm))), 2), H_cde=round(H, 2),
                    h_icesat=round(hm, 2), h_modelo=round(zm, 2), dif=round(hm - zm, 2)))
for x in res: print(x)
d = np.array([x["dif"] for x in res])
print(f"\nICESat − modelo T2: mediana {np.median(d):+.2f} m, RMS {np.sqrt((d**2).mean()):.2f}, n {len(d)}")
json.dump(res, open("03_verificacion_icesat2/cruce_icesat2_T2v2.json", "w"), indent=1)
