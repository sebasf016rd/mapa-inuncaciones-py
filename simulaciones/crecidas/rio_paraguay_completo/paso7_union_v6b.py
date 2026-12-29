# v6b híbrida
# v6: unión con FABDEM (v6b_hibrida/union)
# v5 (27-dic-2026): unión de los tramos A/C/B (v6b_hibrida/union): serie 1–27 dic + récord nuevo…+4 m,
# tabla general por tramo y total, CSV para el video y chequeo de agua pegada a celdas sin DEM.
import os, glob, csv, json
import numpy as np, cv2
from osgeo import gdal
gdal.UseExceptions()
RC = r"D:/KAO/test/Floods Itapua/crecidas_rios/"
V4 = RC + "rio_paraguay_completo/v6b_hibrida/"
TR = [("A", "norte"), ("C", "centro_concepcion_rosario"), ("B", "sur")]
U = V4 + "union"; os.makedirs(U + "/profundidad", exist_ok=True)
claves = [r["escenario"] for r in csv.DictReader(open(V4 + "centro_concepcion_rosario/areas_inundadas.csv", encoding="utf-8-sig"))]
for c in claves:
    v = gdal.BuildVRT("", [V4 + f"{t}/profundidad/prof_{c}.tif" for _, t in TR], srcNodata=-9999, VRTNodata=-9999)
    gdal.Translate(U + f"/profundidad/prof_{c}.tif", v, creationOptions=["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=YES", "PREDICTOR=3"]); v = None
for n in ["area_calculo", "agua_permanente"]:
    v = gdal.BuildVRT("", [V4 + f"{t}/{n}.tif" for _, t in TR], srcNodata=0, VRTNodata=0)
    gdal.Translate(U + f"/{n}.tif", v, creationOptions=["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=YES"]); v = None
def tabla(base):
    fil = {k: {r["escenario"]: r for r in csv.DictReader(open(base + f"{t}/areas_inundadas.csv", encoding="utf-8-sig"))} for k, t in TR}
    out = []
    for c in fil["C"]:
        f = dict(escenario=c, version="v6b_hibrida")
        for k, nom in [("A", "norte"), ("C", "centro"), ("B", "sur")]:
            f[f"{nom}_km2"] = float(fil[k][c]["area_fuera_agua_permanente_km2"])
        f["total_fuera_agua_permanente_km2"] = round(f["norte_km2"] + f["centro_km2"] + f["sur_km2"], 1)
        f["oriental_km2"] = round(sum(float(fil[k][c]["oriental_km2"]) for k, _ in TR), 1)
        f["chaco_km2"] = round(sum(float(fil[k][c]["chaco_km2"]) for k, _ in TR), 1)
        f["total_inundado_km2"] = round(sum(float(fil[k][c]["area_inundada_km2"]) for k, _ in TR), 1)
        f["celdas_en_borde"] = sum(int(fil[k][c]["celdas_en_borde"]) for k, _ in TR)
        for kk, vv in fil["C"][c].items():
            if kk.startswith("nivel_"): f[kk] = vv
        out.append(f)
    return out
nuevas = tabla(V4); todas = nuevas
for fn, rows in [(U + "/areas_inundadas_rio_completo.csv", nuevas)]:
    with open(fn, "w", newline="", encoding="utf-8-sig") as fo:
        w = csv.DictWriter(fo, list(rows[0].keys())); w.writeheader(); w.writerows(rows)
# CSV con el formato del video
with open(U + "/areas_inundadas.csv", "w", newline="", encoding="utf-8-sig") as fo:
    LR = {r["escenario"]: r["lecturas_reales"] for r in csv.DictReader(open(V4 + "centro_concepcion_rosario/areas_inundadas.csv", encoding="utf-8-sig"))}
    rows = [dict(escenario=f["escenario"], lecturas_reales=LR[f["escenario"]], **{k: v for k, v in f.items() if k.startswith("nivel_")},
                 area_fuera_agua_permanente_km2=f["total_fuera_agua_permanente_km2"]) for f in nuevas]
    w = csv.DictWriter(fo, list(rows[0].keys())); w.writeheader(); w.writerows(rows)
for f in todas[-11:]: print(f"{f['escenario']:20s} norte {f['norte_km2']:8.1f}  centro {f['centro_km2']:8.1f}  sur {f['sur_km2']:8.1f}  total {f['total_fuera_agua_permanente_km2']:9.1f}")
# agua récord +4 m pegada a celdas sin DEM (lado argentino/brasileño o fin del recorte de Sebastian)
DEMS = [RC + "v6b_hibrida/dem_recortados_hibrido/" + x.replace(".tif", "_hibrido.tif") for x in ("dem_zona_chaco_4326.tif", "dem_zona_oriental_sur_32721.tif", "dem_zona_oriental_norte_32721.tif")]
res = {}
for k, t in TR:
    p = gdal.Open(V4 + f"{t}/profundidad/prof_record_mas_4m.tif"); gt = p.GetGeoTransform(); W, H = p.RasterXSize, p.RasterYSize
    m = p.ReadAsArray() > 0
    d = gdal.Warp("", DEMS, format="MEM", dstSRS="EPSG:32721", outputBounds=(gt[0], gt[3] - H * 30, gt[0] + W * 30, gt[3]), xRes=30, yRes=30,
                  srcNodata=-9999, dstNodata=-9999, resampleAlg="near").ReadAsArray()
    toca = m & cv2.dilate((d == -9999).astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
    n, cc, st, cen = cv2.connectedComponentsWithStats(toca.astype(np.uint8), connectivity=8)
    grandes = sorted([(int(st[i, 4]), (round(gt[0] + cen[i, 0] * 30), round(gt[3] - cen[i, 1] * 30))) for i in range(1, n)], reverse=True)[:5]
    res[t] = dict(celdas_toca_sin_dato=int(toca.sum()), km_borde=round(float(toca.sum()) * 0.03, 1), mayores_celdas_xy32721=grandes)
    print(t, "agua récord+4 m pegada a celdas sin DEM:", int(toca.sum()), "celdas (~", round(toca.sum() * 0.03, 1), "km)", grandes[:3])
json.dump(res, open(U + "/agua_en_borde_sin_dem.json", "w"), indent=1)
