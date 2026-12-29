# Visor web, paso 3: verificación. Con F, C, P y niveles.json, cuantizados como en las teselas (F cada 4 cm, C cada 0,5 km),
# se calcula el área inundada fuera del cauce permanente por escenario (cota del agua(C) − F > 0) y se compara con la simulación.
import json, numpy as np
from osgeo import gdal
gdal.UseExceptions()
R = "D:/KAO/test/Floods Itapua/crecidas_rios/web_v6b/"
N = json.load(open(R + "datos/niveles.json", encoding="utf-8"))
W = np.array([np.cumsum(e["wse"]) / 100 for e in N["escenarios"]], np.float32)   # escenarios × puntos
F_ = gdal.Open(R + "rasters/F.tif"); C_ = gdal.Open(R + "rasters/C.tif"); P_ = gdal.Open(R + "rasters/P.tif")
nx, ny = F_.RasterXSize, F_.RasterYSize
tot = np.zeros((len(W), 2))   # [Paraguay + T1, T2]
for y0 in range(0, ny, 2000):
    h = min(2000, ny - y0)
    F = F_.GetRasterBand(1).ReadAsArray(0, y0, nx, h); C = C_.GetRasterBand(1).ReadAsArray(0, y0, nx, h); P = P_.GetRasterBand(1).ReadAsArray(0, y0, nx, h)
    ok = (F > -9000) & (P == 0)
    f = np.clip(np.round((F[ok] - 30) / 0.04), 1, 4095) * 0.04 + 30; c = np.round(C[ok] / 0.5).astype(int); t2 = c >= 3200
    for i in range(len(W)):
        inund = W[i][np.minimum(c, W.shape[1] - 1)] - f > 0
        tot[i, 0] += inund[~t2].sum() * 9e-4; tot[i, 1] += inund[t2].sum() * 9e-4
import csv
RC = "D:/KAO/test/Floods Itapua/crecidas_rios/"
PY = {r["escenario"]: float(r["norte_km2"]) + float(r["centro_km2"]) for r in csv.DictReader(open(RC + "rio_paraguay_completo/v6b_hibrida/union/areas_inundadas_rio_completo.csv", encoding="utf-8-sig"))}
CF = {r["escenario"]: float(r["total_sin_doble_conteo_km2"]) for r in csv.DictReader(open(RC + "rio_parana/union_confluencia_v6b_hibrida/empalme_confluencia.csv", encoding="utf-8-sig"))}
T2 = {r["escenario"]: float(r["area_fuera_agua_permanente_km2"]) for r in csv.DictReader(open(RC + "rio_parana/T2_v5b_hibrida/areas_inundadas.csv", encoding="utf-8-sig"))}
claves = [("serie_" + e["id"]) if e["tipo"] == "serie" else e["id"] for e in N["escenarios"]]
res = []
print("escenario        Paraguay+T1: simulación  visor   dif %  |  T2: simulación  visor  dif %")
for i, (k, e) in enumerate(zip(claves, N["escenarios"])):
    s1 = PY[k] + CF[k]; s2 = T2[k]
    d1 = 100 * (tot[i, 0] - s1) / s1; d2 = 100 * (tot[i, 1] - s2) / s2
    res.append(dict(escenario=e["etiqueta"], sim_py_t1=s1, visor_py_t1=round(tot[i, 0], 1), dif_pct_py_t1=round(d1, 2), sim_t2=s2, visor_t2=round(tot[i, 1], 1), dif_pct_t2=round(d2, 2)))
    print(f"{e['etiqueta']:15s} {s1:10.1f} {tot[i, 0]:10.1f} {d1:+6.2f}  | {s2:8.1f} {tot[i, 1]:8.1f} {d2:+6.2f}")
json.dump(res, open(R + "datos/verificacion_areas.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
