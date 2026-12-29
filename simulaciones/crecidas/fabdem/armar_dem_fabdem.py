# Arma los DEM FABDEM V1-2 (Hawker et al. 2022, CC BY-NC-SA 4.0; EGM2008 como Copernicus) en la MISMA grilla y con la MISMA
# máscara (lado PY). Donde no hay tesela FABDEM bajada (lejos de los ejes) queda el valor Copernicus.
# que los recortes Copernicus de rio_paraguay_completo/dem_recortados.
import os, zipfile, glob, math, numpy as np
from osgeo import gdal, osr
gdal.UseExceptions()
RC = "D:/KAO/test/Floods Itapua/crecidas_rios/"; FD = RC + "fabdem/"; ZIP = FD + "S30W060-S20W050_FABDEM_V1-2.zip"
SRC = RC + "rio_paraguay_completo/dem_recortados/"
NOM = ["dem_zona_chaco_4326.tif", "dem_zona_oriental_sur_32721.tif", "dem_zona_oriental_norte_32721.tif"]
os.makedirs(FD + "dem_recortados_fabdem", exist_ok=True)
got = sorted(glob.glob(FD + "teselas/S*_FABDEM_V1-2.tif")); print("teselas", len(got))
vrt = gdal.BuildVRT(FD + "teselas/fabdem.vrt", got); vrt = None
for n in NOM:
    d = gdal.Open(SRC + n); gt = d.GetGeoTransform(); W, H = d.RasterXSize, d.RasterYSize
    out = FD + "dem_recortados_fabdem/" + n.replace(".tif", "_fabdem.tif")
    tmp = gdal.Warp(FD + "tmp_" + n, FD + "teselas/fabdem.vrt", dstSRS=d.GetProjection(), outputBounds=(gt[0], gt[3] + gt[5] * H, gt[0] + gt[1] * W, gt[3]),
                    width=W, height=H, resampleAlg="bilinear", dstNodata=-9999, outputType=gdal.GDT_Float32, multithread=True,
                    warpOptions=["NUM_THREADS=ALL_CPUS"], creationOptions=["TILED=YES", "BIGTIFF=YES"])
    o = gdal.GetDriverByName("GTiff").Create(out, W, H, 1, gdal.GDT_Float32, ["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=YES", "PREDICTOR=3"])
    o.SetGeoTransform(gt); o.SetProjection(d.GetProjection()); ob = o.GetRasterBand(1); ob.SetNoDataValue(-9999)
    sb, tb = d.GetRasterBand(1), tmp.GetRasterBand(1); dif = []; nfal = [0, 0]
    for r0 in range(0, H, 2048):
        h = min(2048, H - r0); a = sb.ReadAsArray(0, r0, W, h); f = tb.ReadAsArray(0, r0, W, h)
        sin = (a == -9999); falta = ~sin & ((f == -9999) | (f < -1000)); f[falta] = a[falta]; f[sin] = -9999; ob.WriteArray(f, 0, r0)
        nfal[0] += falta.sum(); nfal[1] += (~sin).sum()
        m = ~sin & ~falta
        if m.any(): dif.append((a[m] - f[m])[::97])
    o = None; tmp = None; os.remove(FD + "tmp_" + n)
    dif = np.concatenate(dif); print(n, f"Cop30 - FABDEM: media {dif.mean():.2f}, mediana {np.median(dif):.2f}, p90 {np.percentile(dif,90):.2f}; celdas sin FABDEM (quedan con Copernicus): {100*nfal[0]/nfal[1]:.1f}%", flush=True)
