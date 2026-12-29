# Paso 2g: cruce ICESat-2 ATL13 (OpenAltimetry; altura ortométrica, comprobado: el embalse de Yacyretá da ≈ 83 m) con la superficie
# del tramo 1 armada con los ceros actuales y las lecturas de regla del mismo día.
# Puntos: sobre agua permanente JRC ≥ 90 %, a ≤ 3 km del eje, aguas abajo del vertedero (km 1–214), sin el embalse (h < 75 m).
# Por pasada (órbita + fecha) se toma la mediana por tramo de 5 km de eje.
import json, sys, os, math
import numpy as np
from osgeo import gdal, ogr, osr
gdal.UseExceptions(); ogr.UseExceptions()
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import superficie_T1 as S
P_ = json.load(open("03_verificacion_icesat2/atl13_T1_2026-06-01_2026-12-20.json"))
vis = set(); pts = []
for p in P_:
    k = (round(p["lat"], 6), round(p["lon"], 6))
    if k in vis: continue
    vis.add(k); pts.append(p)
wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(0)
utm = osr.SpatialReference(); utm.ImportFromEPSG(32721); tr = osr.CoordinateTransformation(wgs, utm)
ds = ogr.Open("01_ejes/ejes_rio_parana.gpkg"); l = ds.GetLayerByName("eje_T1"); f = l.GetNextFeature(); g = f.GetGeometryRef()
P = np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())]); cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
def proyectar(x, y):
    a = P[:-1]; b = P[1:]; ab = b - a; L2 = (ab ** 2).sum(1) + 1e-9
    tt = np.clip(((x - a[:, 0]) * ab[:, 0] + (y - a[:, 1]) * ab[:, 1]) / L2, 0, 1)
    q = a + tt[:, None] * ab; d = np.hypot(q[:, 0] - x, q[:, 1] - y); i = int(np.argmin(d))
    return float(d[i]), float(cum[i] + tt[i] * math.sqrt(L2[i])) / 1000
jrc = gdal.Open("D:/KAO/test/Floods Itapua/datos_JRC_GSW/occurrence_60W_20Sv1_4_2021.tif"); jg = jrc.GetGeoTransform(); jb = jrc.GetRasterBand(1)
filas = []
for p in pts:
    if not (p["h"] < 75): continue
    c = int((p["lon"] - jg[0]) / jg[1]); r = int((p["lat"] - jg[3]) / jg[5])
    occ = int(jb.ReadAsArray(c, r, 1, 1)[0, 0])
    if not (90 <= occ <= 100): continue
    X, Y = tr.TransformPoint(p["lon"], p["lat"])[:2]; d, km = proyectar(X, Y)
    if d > 3000 or not (1 < km < S.KCONF): continue
    filas.append((p["fecha"], p["rgt"], km, p["h"]))
print("puntos sobre el río", len(filas))
import collections
grupos = collections.defaultdict(list)
for fe, rgt, km, h in filas: grupos[(fe, rgt, int(km // 5))].append((km, h))
res = []
for (fe, rgt, b), L in sorted(grupos.items()):
    if len(L) < 5: continue
    km = float(np.median([a for a, _ in L])); h = np.array([x for _, x in L]); hm = float(np.median(h)); mad = float(np.median(np.abs(h - hm)))
    nv = np.array([S.nivel_dia(S.lect, e, fe)[0] for e in S.USAR])
    e = dict(niv=nv, conf=S.fin_paraguay(np.array([S.nivel_dia(S.lect_py, x, fe)[0] for x in S.USAR_PY])))
    kk, zz = S.superficie(e); zm = float(np.interp(km, kk, zz))
    res.append(dict(fecha=fe, rgt=rgt, km=round(km, 1), n=len(L), h_icesat=round(hm, 2), mad=round(mad, 2), h_modelo=round(zm, 2), dif=round(hm - zm, 2)))
for x in res: print(x)
json.dump(res, open("03_verificacion_icesat2/cruce_icesat2_T1.json", "w"), indent=1)
# cero independiente de las reglas sin SWOT: diferencia media de las pasadas a ≤ 12 km de cada regla
print()
for e in ["ayolas", "coratei", "panchito_lopez", "cerrito", "ita_cora", "ita_piru"]:
    k0 = S.R[e]["km_eje"]; c = [x for x in res if abs(x["km"] - k0) <= 12]
    if c:
        d = np.array([x["dif"] for x in c])
        print(f"{e:15s} km {k0:6.1f}: {len(c)} cruces a ≤12 km, diferencia ICESat−modelo mediana {np.median(d):+.2f} m (rango {d.min():+.2f} a {d.max():+.2f}) -> cero {S.ceros[e]['cero_m_EGM2008']:.2f} → {S.ceros[e]['cero_m_EGM2008']+np.median(d):.2f}")
    else: print(f"{e:15s} km {k0:6.1f}: sin cruces a ≤12 km")
