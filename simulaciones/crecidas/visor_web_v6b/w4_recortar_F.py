# Visor web, paso 4 (v6b): F_recortado.tif = F sin los píxeles que no se inundan en ningún escenario de niveles.json
# (F ≥ cota máxima del agua en su posición + 0,05 m) y que no son cauce permanente. No cambia lo que se ve
# (el visor no pinta esos píxeles) y baja la cantidad de teselas, porque el área de cálculo v6b llega hasta 100 km.
import json, numpy as np
from osgeo import gdal
gdal.UseExceptions()
R = "D:/KAO/test/Floods Itapua/crecidas_rios/web_v6b/"
N = json.load(open(R + "datos/niveles.json", encoding="utf-8"))
WMAX = np.max([np.cumsum(e["wse"]) / 100 for e in N["escenarios"]], axis=0).astype(np.float32)
F_ = gdal.Open(R + "rasters/F.tif"); C_ = gdal.Open(R + "rasters/C.tif"); P_ = gdal.Open(R + "rasters/P.tif")
o = gdal.GetDriverByName("GTiff").Create(R + "rasters/F_recortado.tif", F_.RasterXSize, F_.RasterYSize, 1, gdal.GDT_Float32,
                                         ["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=YES", "PREDICTOR=3"])
o.SetGeoTransform(F_.GetGeoTransform()); o.SetProjection(F_.GetProjection()); b = o.GetRasterBand(1); b.SetNoDataValue(-9999)
antes = despues = 0
for y0 in range(0, F_.RasterYSize, 2000):
    h = min(2000, F_.RasterYSize - y0)
    F = F_.GetRasterBand(1).ReadAsArray(0, y0, F_.RasterXSize, h); C = C_.GetRasterBand(1).ReadAsArray(0, y0, F_.RasterXSize, h)
    P = P_.GetRasterBand(1).ReadAsArray(0, y0, F_.RasterXSize, h)
    ok = F > -9000
    c = np.clip(np.round(np.where(ok, C, 0) / 0.5).astype(int), 0, len(WMAX) - 1)
    queda = ok & ((P == 1) | (F < WMAX[c] + 0.05))
    antes += ok.sum(); despues += queda.sum()
    b.WriteArray(np.where(queda, F, -9999).astype(np.float32), 0, y0)
o = None
print(f"píxeles con F: {antes * 9e-4:.0f} km² -> {despues * 9e-4:.0f} km²")
