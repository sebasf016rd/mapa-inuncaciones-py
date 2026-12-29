# v6: empalme con FABDEM
# v5 (27-dic-2026): serie 1–27 dic + récord nuevo…+4 m: Paraná T1 v5 + río Paraguay sur v5.
# v3: Paraná T1 v3 (empalme exacto con el Paraguay v3) + río Paraguay sur v3 (ceros ICESat-2)
# Paso 7: empalme del tramo 1 del Paraná con el río Paraguay (tramo B, sur) en la zona de la confluencia.
# Por escenario: profundidad máxima de ambos en la grilla del T1 (union_confluencia/), celdas inundadas por ambos
# (solape) y diferencia de cota del agua entre los dos modelos donde se solapan (debe ser chica: sin salto).
import os, csv, json
import numpy as np
from osgeo import gdal
gdal.UseExceptions()
RC = r"D:/KAO/test/Floods Itapua/crecidas_rios/"
import sys
V = sys.argv[1] if len(sys.argv) > 1 else ""   # "_v2" para la versión con ceros ICESat-2
T1 = RC + "rio_parana/T1_v6b_hibrida"; B = RC + "rio_paraguay_completo/v6b_hibrida/sur"; U = RC + "rio_parana/union_confluencia_v6b_hibrida"
os.makedirs(U + "/profundidad", exist_ok=True)
r = gdal.Open(T1 + "/area_calculo.tif"); gt = r.GetGeoTransform(); W, H = r.RasterXSize, r.RasterYSize; prj = r.GetProjection()
bnd = (gt[0], gt[3] - H * 30, gt[0] + W * 30, gt[3])
def a_grilla(fn, nd):
    return gdal.Warp("", fn, format="MEM", outputBounds=bnd, xRes=30, yRes=30, dstSRS=prj, srcNodata=nd, dstNodata=nd, resampleAlg="near").ReadAsArray()
permT = a_grilla(T1 + "/agua_permanente.tif", 0) == 1; permB = a_grilla(B + "/agua_permanente.tif", 0) == 1; perm = permT | permB
filasT = {f["escenario"]: f for f in csv.DictReader(open(T1 + "/areas_inundadas.csv", encoding="utf-8-sig"))}
filasB = {f["escenario"]: f for f in csv.DictReader(open(B + "/areas_inundadas.csv", encoding="utf-8-sig"))}
out = []
for c in filasT:
    pt = gdal.Open(f"{T1}/profundidad/prof_{c}.tif").ReadAsArray(); pb = a_grilla(f"{B}/profundidad/prof_{c}.tif", -9999)
    mt = pt > 0; mb = pb > 0; amb = mt & mb
    dif = (pt - pb)[amb]   # misma celda, mismo DEM: diferencia de profundidad = diferencia de cota del agua
    m = np.maximum(pt, pb); m[~(mt | mb)] = -9999
    o = gdal.GetDriverByName("GTiff").Create(f"{U}/profundidad/prof_{c}.tif", W, H, 1, gdal.GDT_Float32, ["COMPRESS=DEFLATE", "TILED=YES", "PREDICTOR=3"])
    o.SetGeoTransform(gt); o.SetProjection(prj); b = o.GetRasterBand(1); b.SetNoDataValue(-9999); b.WriteArray(m.astype(np.float32)); o = None
    solape = float((amb & ~perm).sum()) * 9e-4
    f = dict(escenario=c, T1_parana_km2=float(filasT[c]["area_fuera_agua_permanente_km2"]), B_paraguay_sur_km2=float(filasB[c]["area_fuera_agua_permanente_km2"]),
             solape_km2=round(solape, 1), dif_cota_mediana_m=round(float(np.median(dif)), 2) if dif.size else None,
             dif_cota_p90_abs_m=round(float(np.percentile(np.abs(dif), 90)), 2) if dif.size else None)
    f["total_sin_doble_conteo_km2"] = round(f["T1_parana_km2"] + f["B_paraguay_sur_km2"] - solape, 1)
    out.append(f); print(f)
with open(U + "/empalme_confluencia.csv", "w", newline="", encoding="utf-8-sig") as fo:
    w = csv.DictWriter(fo, list(out[0].keys())); w.writeheader(); w.writerows(out)
