# v3 (ceros ICESat-2)
# Paso 7: unión de los tramos A (norte), C (centro) y B (sur) en un solo producto por escenario + tabla general,
# chequeo de continuidad en las uniones (km Concepción y km Rosario) y de agua que toca el borde del DEM (sin dato).
import os, glob, csv, json
import numpy as np, cv2
from osgeo import gdal
gdal.UseExceptions()
RC = r"D:/KAO/test/Floods Itapua/crecidas_rios/"
T = {"A": RC + "rio_paraguay_completo/v3/norte", "C": RC + "rio_paraguay_completo/v3/centro_concepcion_rosario", "B": RC + "rio_paraguay_completo/v3/sur"}
U = RC + "rio_paraguay_completo/v3/union"; os.makedirs(U + "/profundidad", exist_ok=True)
claves = [os.path.basename(f)[5:-4] for f in sorted(glob.glob(T["A"] + "/profundidad/prof_*.tif"))]
for c in claves:
    v = gdal.BuildVRT("", [T[k] + f"/profundidad/prof_{c}.tif" for k in "ACB"], srcNodata=-9999, VRTNodata=-9999)
    gdal.Translate(U + f"/profundidad/prof_{c}.tif", v, creationOptions=["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=YES", "PREDICTOR=3"]); v = None
for n in ["area_calculo", "agua_permanente"]:
    v = gdal.BuildVRT("", [T[k] + f"/{n}.tif" for k in "ACB"], srcNodata=0, VRTNodata=0)
    gdal.Translate(U + f"/{n}.tif", v, creationOptions=["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=YES"]); v = None
# tabla general
filas = {k: {r["escenario"]: r for r in csv.DictReader(open(T[k] + "/areas_inundadas.csv", encoding="utf-8-sig"))} for k in "ACB"}
out = []
for c in claves:
    f = dict(escenario=c)
    for k, nom in [("A", "norte"), ("C", "centro"), ("B", "sur")]:
        f[f"{nom}_km2"] = float(filas[k][c]["area_fuera_agua_permanente_km2"])
    f["total_fuera_agua_permanente_km2"] = round(f["norte_km2"] + f["centro_km2"] + f["sur_km2"], 1)
    f["total_inundado_km2"] = round(sum(float(filas[k][c]["area_inundada_km2"]) for k in "ACB"), 1)
    for kk, vv in filas["C"][c].items():
        if kk.startswith("nivel_"): f[kk] = vv
    out.append(f)
with open(U + "/areas_inundadas_rio_completo.csv", "w", newline="", encoding="utf-8-sig") as fo:
    w = csv.DictWriter(fo, list(out[0].keys())); w.writeheader(); w.writerows(out)
for f in out: print(f"{f['escenario']:20s} norte {f['norte_km2']:8.1f}  centro {f['centro_km2']:8.1f}  sur {f['sur_km2']:8.1f}  total {f['total_fuera_agua_permanente_km2']:9.1f}")
# agua que toca el borde del DEM (celdas sin dato) dentro del límite lateral: posible recorte por falta de DEM
res = {}
DEMS = [RC + "rio_paraguay_completo/dem_recortados/" + x for x in ("dem_zona_chaco_4326.tif", "dem_zona_oriental_sur_32721.tif", "dem_zona_oriental_norte_32721.tif")]
for k in "ACB":
    p = gdal.Open(T[k] + "/profundidad/prof_record_mas_2m.tif"); gt = p.GetGeoTransform(); W, H = p.RasterXSize, p.RasterYSize
    m = p.ReadAsArray() > 0
    d = gdal.Warp("", DEMS, format="MEM", dstSRS="EPSG:32721", outputBounds=(gt[0], gt[3] - H * 30, gt[0] + W * 30, gt[3]), xRes=30, yRes=30,
                  srcNodata=-9999, dstNodata=-9999, resampleAlg="near").ReadAsArray()
    sin = (d == -9999).astype(np.uint8)
    toca = m & cv2.dilate(sin, np.ones((3, 3), np.uint8)).astype(bool)
    n, cc, st, cen = cv2.connectedComponentsWithStats(toca.astype(np.uint8), connectivity=8)
    grandes = sorted([(int(st[i, 4]), (gt[0] + cen[i, 0] * 30, gt[3] - cen[i, 1] * 30)) for i in range(1, n)], reverse=True)[:5]
    res[k] = dict(celdas_toca_sin_dato=int(toca.sum()), km_borde=round(float(toca.sum()) * 0.03, 1), mayores=grandes)
    print(k, "agua récord+2 m pegada a celdas sin DEM:", int(toca.sum()), "celdas (~", round(toca.sum() * 0.03, 1), "km de borde)")
json.dump(res, open(U + "/agua_en_borde_sin_dem.json", "w"), indent=1)
