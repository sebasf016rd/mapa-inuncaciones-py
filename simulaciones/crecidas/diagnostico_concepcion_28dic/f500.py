import numpy as np
from osgeo import gdal, osr
gdal.UseExceptions()
F = np.load("concepcion_F.npy")
a = osr.SpatialReference(); a.ImportFromEPSG(4326); a.SetAxisMappingStrategy(0); b = osr.SpatialReference(); b.ImportFromEPSG(32721); T = osr.CoordinateTransformation(a, b)
x0, y0, _ = T.TransformPoint(-57.52, -23.48); x1, y1, _ = T.TransformPoint(-57.38, -23.33)
X0 = np.floor(min(x0, x1) / 30) * 30; Y1 = np.ceil(max(y0, y1) / 30) * 30
JRC = "D:/KAO/test/Floods Itapua/datos_JRC_GSW/occurrence_60W_20Sv1_4_2021.tif"
B = (X0, np.floor(min(y0, y1) / 30) * 30, np.ceil(max(x0, x1) / 30) * 30, Y1)
occ = gdal.Warp("", JRC, format="MEM", outputBounds=B, xRes=30, yRes=30, dstSRS="EPSG:32721").ReadAsArray(); perm = (occ >= 50) & (occ <= 100)
need = []
for lat in np.arange(-23.395, -23.4301, -0.0025):
    x, y, _ = T.TransformPoint(-57.47, lat); r = int((Y1 - y) / 30); c0 = int((x - X0) / 30)
    cs = np.where(perm[r, c0:c0 + 150])[0]; s = c0 + cs.max()
    f = F[r, s + 15: s + 19]  # 450–570 m
    need.append(np.median(f)); print(f"{lat:.4f}: cota de desborde F a ~500 m = {np.median(f):.2f} -> falta {np.median(f) - 73.12:+.2f} m")
need = np.array(need) - 73.12; print(f"mediana {np.median(need):.2f}, p25 {np.percentile(need,25):.2f}, p75 {np.percentile(need,75):.2f}")
