# Paso 8b: ceros de las reglas del río Paraguay verificados con ICESat-2 ATL13 (OpenAltimetry, sin cuenta; alturas en EGM2008,
# comprobado en el embalse de Yacyretá contra SWOT a ±0,1 m).
# Puntos sobre agua JRC ≥ 90 %, a ≤ 2 km del eje; mediana por pasada (órbita + fecha) y tramo de 5 km de eje.
# Cada cruce entre dos reglas E1, E2 (t = posición relativa) da:  (1−t)(z1 + h1(d)) + t(z2 + h2(d)) = h_ICESat
# Mínimos cuadrados con los 12 ceros libres y una referencia débil al cero SWOT (σ 1 m) para que una regla sin cruces cerca
# quede en su valor SWOT. Cruces con residuo > max(3σ, 0,5 m) se descartan (2 vueltas).
import json, sys, os, math, csv, collections, datetime as dt
import numpy as np
from osgeo import gdal, ogr, osr
gdal.UseExceptions(); ogr.UseExceptions()
reglas = json.load(open("01_eje/reglas_sobre_eje.json")); ceros = json.load(open("02_calibracion_swot/ceros_calibrados.json"))
USAR = ["bahia_negra", "fuerte_olimpo", "isla_margarita", "vallemi", "concepcion", "puerto_antequera", "rosario", "asuncion", "villeta", "alberdi", "pilar", "humaita"]
K = np.array([reglas[e]["km_eje"] for e in USAR]); Z = np.array([ceros[e]["cero_m_EGM2008"] for e in USAR])
lect = {}
for r_ in csv.DictReader(open("02_calibracion_swot/niveles_dmh_geolab.csv")): lect.setdefault(r_["estacion"], {})[r_["fecha"]] = float(r_["nivel_m"])
def nivel(e, f):
    s = lect[e]; fs = sorted(s); t = lambda x: dt.date.fromisoformat(x).toordinal()
    if not (fs[0] <= f <= fs[-1]): return None
    return float(np.interp(t(f), [t(x) for x in fs], [s[x] for x in fs]))
pts = json.load(open("03_verificacion_icesat2/atl13_rio_paraguay.json"))
wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(0)
utm = osr.SpatialReference(); utm.ImportFromEPSG(32721); tr = osr.CoordinateTransformation(wgs, utm)
ds = ogr.Open("01_eje/eje_rio_paraguay_completo.gpkg"); l = ds.GetLayerByName("eje"); f = l.GetNextFeature(); g = f.GetGeometryRef()
P = np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())]); cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
def proyectar(x, y):
    a = P[:-1]; b = P[1:]; ab = b - a; L2 = (ab ** 2).sum(1) + 1e-9
    tt = np.clip(((x - a[:, 0]) * ab[:, 0] + (y - a[:, 1]) * ab[:, 1]) / L2, 0, 1)
    q = a + tt[:, None] * ab; d = np.hypot(q[:, 0] - x, q[:, 1] - y); i = int(np.argmin(d))
    return float(d[i]), float(cum[i] + tt[i] * math.sqrt(L2[i])) / 1000
jrc = gdal.Open("D:/KAO/test/Floods Itapua/datos_JRC_GSW/occurrence_60W_20Sv1_4_2021.tif"); jg = jrc.GetGeoTransform(); J = jrc.GetRasterBand(1)
G = collections.defaultdict(list)
for p in pts:
    if not (35 < p["h"] < 95) or p["lat"] > -20.0: continue
    c = int((p["lon"] - jg[0]) / jg[1]); r = int((p["lat"] - jg[3]) / jg[5])
    if not (90 <= int(J.ReadAsArray(c, r, 1, 1)[0, 0]) <= 100): continue
    X, Y = tr.TransformPoint(p["lon"], p["lat"])[:2]; d, km = proyectar(X, Y)
    if d > 2000: continue
    G[(p["fecha"], p["rgt"], int(km // 5))].append((km, p["h"]))
cr = []
for (fe, rgt, b), L in sorted(G.items()):
    if len(L) < 5: continue
    km = float(np.median([a for a, _ in L])); h = np.array([x for _, x in L]); hm = float(np.median(h)); mad = float(np.median(np.abs(h - hm)))
    if mad > 0.3: continue
    j = int(np.searchsorted(K, km)) - 1
    if j < 0 or j >= len(K) - 1: cr.append(dict(fecha=fe, rgt=rgt, km=round(km, 1), n=len(L), h=round(hm, 2), mad=round(mad, 2), fuera_de_reglas=True)); continue
    h1 = nivel(USAR[j], fe); h2 = nivel(USAR[j + 1], fe)
    if h1 is None or h2 is None: continue
    t = (km - K[j]) / (K[j + 1] - K[j])
    cr.append(dict(fecha=fe, rgt=rgt, km=round(km, 1), n=len(L), h=round(hm, 2), mad=round(mad, 2), j=j, t=t, h1=h1, h2=h2,
                   modelo_actual=round((1 - t) * (Z[j] + h1) + t * (Z[j + 1] + h2), 2)))
use = [c for c in cr if "j" in c]
SIG, SIGP = 0.15, 1.0
ok = np.ones(len(use), bool)
for vuelta in range(3):
    A = []; y = []
    for c, o in zip(use, ok):
        if not o: continue
        fila = np.zeros(len(USAR)); fila[c["j"]] = 1 - c["t"]; fila[c["j"] + 1] = c["t"]
        A.append(fila / SIG); y.append((c["h"] - (1 - c["t"]) * c["h1"] - c["t"] * c["h2"]) / SIG)
    for i in range(len(USAR)):
        fila = np.zeros(len(USAR)); fila[i] = 1 / SIGP; A.append(fila); y.append(Z[i] / SIGP)
    A = np.array(A); y = np.array(y); z, *_ = np.linalg.lstsq(A, y, rcond=None)
    res = np.array([c["h"] - ((1 - c["t"]) * (z[c["j"]] + c["h1"]) + c["t"] * (z[c["j"] + 1] + c["h2"])) for c in use])
    s = float(np.sqrt(np.mean(res[ok] ** 2)))
    nuevo = np.abs(res) <= max(3 * s, 0.5)
    if (nuevo == ok).all(): break
    ok = nuevo
cov = np.linalg.inv(A.T @ A) * max(s / SIG, 1) ** 2
print(f"cruces entre reglas {len(use)}, usados {ok.sum()}, residuo RMS {s:.2f} m; cruces fuera de las reglas {len(cr) - len(use)}")
for c, r, o in zip(use, res, ok):
    c["residuo_icesat2"] = round(float(r), 2); c["usado"] = bool(o); c["dif_vs_actual"] = round(c["h"] - c["modelo_actual"], 2)
    print(f"  {c['fecha']} RGT{c['rgt']:5d} km {c['km']:7.1f} n {c['n']:4d}  ICESat {c['h']:6.2f}  actual {c['modelo_actual']:6.2f} ({c['dif_vs_actual']:+.2f})  residuo nuevo {r:+.2f} {'' if o else 'DESCARTADO'}")
out = {}
print()
for i, e in enumerate(USAR):
    ncr = sum(1 for c, o in zip(use, ok) if o and (c["j"] == i or c["j"] + 1 == i))
    out[e] = dict(km_eje=K[i], cero_swot=Z[i], cero_icesat2=round(float(z[i]), 3), error_est=round(float(np.sqrt(cov[i, i])), 3),
                  diferencia=round(float(z[i] - Z[i]), 3), cruces_en_tramos_vecinos=ncr)
    print(f"{e:17s} km {K[i]:7.1f}  SWOT {Z[i]:7.3f}  ICESat-2 {z[i]:7.3f} ± {np.sqrt(cov[i, i]):.2f}  dif {z[i] - Z[i]:+.2f}  cruces vecinos {ncr}")
json.dump(dict(ceros=out, cruces=cr, residuo_rms=s), open("03_verificacion_icesat2/ceros_icesat2_rio_paraguay.json", "w"), indent=1, default=float)
