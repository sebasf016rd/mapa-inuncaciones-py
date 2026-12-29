# Penetración del agua desde la costa urbana de Concepción (transectos O->E) y cota del DEM a 500 m
import numpy as np
from osgeo import gdal, osr
gdal.UseExceptions()
RC = "D:/KAO/test/Floods Itapua/crecidas_rios/"; U = RC + "rio_paraguay_completo/v5_hasta27dic/union/profundidad/prof_"
DEM = RC + "rio_paraguay_completo/dem_recortados/dem_zona_oriental_norte_32721.tif"
JRC = "D:/KAO/test/Floods Itapua/datos_JRC_GSW/occurrence_60W_20Sv1_4_2021.tif"
a = osr.SpatialReference(); a.ImportFromEPSG(4326); a.SetAxisMappingStrategy(0); b = osr.SpatialReference(); b.ImportFromEPSG(32721); T = osr.CoordinateTransformation(a, b)
x0, y0, _ = T.TransformPoint(-57.48, -23.44); x1, y1, _ = T.TransformPoint(-57.40, -23.38); B = (x0, y0, x1, y1)
def w(f, alg="near"):
    d = gdal.Warp("", f, format="MEM", outputBounds=B, xRes=30, yRes=30, dstSRS="EPSG:32721", resampleAlg=alg); return d.ReadAsArray().astype(float), d.GetGeoTransform()
dem, gt = w(DEM, "bilinear"); occ, _ = w(JRC); perm = (occ >= 50) & (occ <= 100)
E = {"27-dic (9,62 m)": "serie_2026-12-27", "récord (9,70)": "record", "+3 m": "record_mas_3m", "+3,5 m": "record_mas_3p5m", "+4 m": "record_mas_4m"}
P = {k: w(U + v + ".tif")[0] > 0 for k, v in E.items()}
z27 = 73.12
print("lat | x costa | DEM a 100/250/500/750 m | penetración (m): " + " / ".join(E))
res = {k: [] for k in E}; d500 = []
for lat in np.arange(-23.395, -23.4301, -0.0025):
    x, y, _ = T.TransformPoint(-57.47, lat); r = int((gt[3] - y) / 30)
    c0 = int((x - gt[0]) / 30); row_p = perm[r]; cs = np.where(row_p[c0:c0 + 150])[0]
    if not cs.size: continue
    shore = c0 + cs.max()  # última celda de agua permanente hacia el este
    pen = {}
    for k in E:
        f = P[k][r, shore + 1:]; n = np.argmax(~f) if (~f).any() else f.size; pen[k] = n * 30; res[k].append(n * 30)
    dd = [dem[r, shore + int(m / 30)] for m in (100, 250, 500, 750)]; d500.append(dd[2])
    print(f"{lat:.4f} | {gt[0] + shore * 30:.0f} | " + " / ".join(f"{v:.1f}" for v in dd) + " | " + " / ".join(str(pen[k]) for k in E))
print("mediana penetración:", {k: int(np.median(v)) for k, v in res.items()})
print(f"DEM a 500 m de la costa: mediana {np.median(d500):.1f} (agua 27-dic {z27}); falta mediana {np.median(d500) - z27:.1f} m")
