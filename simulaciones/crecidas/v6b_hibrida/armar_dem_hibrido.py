# v6b: DEM híbrido = FABDEM dentro de manchas urbanas OSM, Copernicus fuera, con transición lineal de 150 m.
# Urbano = landuse residential/commercial/industrial/retail  ∪  densidad de edificios OSM ≥8 % en ventana de 270 m
# (cerrado morfológico de 60 m). Los polígonos place=* no se usan (en OSM PY suelen ser límites municipales enteros).
import os, numpy as np, cv2
from osgeo import gdal, ogr
gdal.UseExceptions(); ogr.UseExceptions()
RC = "D:/KAO/test/Floods Itapua/crecidas_rios/"; H6 = RC + "v6b_hibrida/"; os.makedirs(H6 + "dem_recortados_hibrido", exist_ok=True)
NOM = ["dem_zona_chaco_4326.tif", "dem_zona_oriental_sur_32721.tif", "dem_zona_oriental_norte_32721.tif"]
TRANS = 150.0
for n in NOM:
    c = gdal.Open(RC + "rio_paraguay_completo/dem_recortados/" + n); f = gdal.Open(RC + "fabdem/dem_recortados_fabdem/" + n.replace(".tif", "_fabdem.tif"))
    gt = c.GetGeoTransform(); W, H = c.RasterXSize, c.RasterYSize
    def ras(capa, where=None):
        m = gdal.GetDriverByName("MEM").Create("", W, H, 1, gdal.GDT_Byte); m.SetGeoTransform(gt); m.SetProjection(c.GetProjection())
        gdal.Rasterize(m, H6 + "urbano_osm.gpkg", layers=[capa], burnValues=[1], where=where, allTouched=capa == "edificios")
        return m.GetRasterBand(1).ReadAsArray()
    lu = ras("urbano", "tipo IN ('residential','commercial','industrial','retail')"); ed = ras("edificios")
    # tamaño de celda en metros (la grilla chaco está en grados)
    px = abs(gt[1]) * (111320 * np.cos(np.radians(gt[3] + gt[5] * H / 2)) if "4326" in n else 1); py = abs(gt[5]) * (110540 if "4326" in n else 1)
    k = max(3, int(round(270 / px)) | 1)
    dens = cv2.boxFilter(ed.astype(np.float32), -1, (k, k))
    urb = ((dens >= 0.08) | (lu == 1)).astype(np.uint8); del dens, ed, lu
    kc = max(3, int(round(60 / px)) | 1); urb = cv2.morphologyEx(urb, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (kc, kc)))
    dist = cv2.distanceTransform((1 - urb).astype(np.uint8), cv2.DIST_L2, 5) * px   # m hasta la mancha urbana
    w = np.clip(1 - dist / TRANS, 0, 1).astype(np.float32); del dist
    out = H6 + "dem_recortados_hibrido/" + n.replace(".tif", "_hibrido.tif")
    o = gdal.GetDriverByName("GTiff").Create(out, W, H, 1, gdal.GDT_Float32, ["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=YES", "PREDICTOR=3"])
    o.SetGeoTransform(gt); o.SetProjection(c.GetProjection()); ob = o.GetRasterBand(1); ob.SetNoDataValue(-9999)
    wm = gdal.GetDriverByName("GTiff").Create(out.replace(".tif", "_peso_fabdem.tif"), W, H, 1, gdal.GDT_Byte, ["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=YES"])
    wm.SetGeoTransform(gt); wm.SetProjection(c.GetProjection()); wm.GetRasterBand(1).WriteArray((w * 100).astype(np.uint8)); wm = None
    cb, fb = c.GetRasterBand(1), f.GetRasterBand(1); nu = 0; nv = 0
    for r0 in range(0, H, 2048):
        h = min(2048, H - r0); a = cb.ReadAsArray(0, r0, W, h); b = fb.ReadAsArray(0, r0, W, h); ww = w[r0:r0 + h]
        v = a != -9999; z = np.where(v, ww * b + (1 - ww) * a, -9999).astype(np.float32); ob.WriteArray(z, 0, r0)
        nu += (v & (ww > 0.5)).sum(); nv += v.sum()
    o = None; print(n, f"urbano (peso FABDEM >50 %): {100*nu/nv:.2f}% de las celdas con DEM, {nu*px*py/1e6:.0f} km²", flush=True)
