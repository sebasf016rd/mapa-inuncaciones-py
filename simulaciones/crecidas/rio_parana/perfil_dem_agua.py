# perfil del DEM sobre el agua permanente (JRC ≥ 90 %) a lo largo del eje: forma del pelo de agua en la fecha del DEM
import sys, json, numpy as np
from osgeo import gdal, ogr; gdal.UseExceptions(); ogr.UseExceptions()
T = sys.argv[1]; RC = "D:/KAO/test/Floods Itapua/"
ds = ogr.Open("01_ejes/ejes_rio_parana.gpkg"); l = ds.GetLayerByName("eje_" + T); f = l.GetNextFeature(); g = f.GetGeometryRef()
P = np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())]); cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
S = np.arange(0, cum[-1], 30.0); X = np.interp(S, cum, P[:, 0]); Y = np.interp(S, cum, P[:, 1])
b = (X.min() - 6000, Y.min() - 6000, X.max() + 6000, Y.max() + 6000)
DEMS = [RC + "crecidas_rios/rio_paraguay_completo/dem_recortados/" + n for n in ("dem_zona_chaco_4326.tif", "dem_zona_oriental_sur_32721.tif", "dem_zona_oriental_norte_32721.tif")]
d = gdal.Warp("", DEMS, format="MEM", dstSRS="EPSG:32721", outputBounds=b, xRes=30, yRes=30, srcNodata=-9999, dstNodata=-9999, multithread=True)
j = gdal.Warp("", RC + "datos_JRC_GSW/occurrence_60W_20Sv1_4_2021.tif", format="MEM", dstSRS="EPSG:32721", outputBounds=b, xRes=30, yRes=30)
dem = d.ReadAsArray(); occ = j.ReadAsArray(); gt = d.GetGeoTransform()
import cv2
eje = np.zeros(dem.shape, np.uint8); c = ((X - gt[0]) / 30).astype(int); r = ((Y - gt[3]) / -30).astype(int); eje[r, c] = 1
idx = np.zeros(dem.shape, np.int64); idx[r, c] = np.arange(len(S))
dist, lab = cv2.distanceTransformWithLabels(1 - eje, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
lut = np.zeros(lab.max() + 1, np.int64); lut[lab[eje == 1]] = idx[eje == 1]; km = S[lut[lab]] / 1000
m = (occ >= 90) & (occ <= 100) & (dem > -100) & (dist < 200)
paso = float(sys.argv[2]) if len(sys.argv) > 2 else 5
for k0 in np.arange(0, cum[-1] / 1000, paso):
    s = m & (km >= k0) & (km < k0 + paso)
    if s.sum() > 50: print(f"km {k0:5.0f}-{k0+paso:<5.0f} DEM agua p10 {np.percentile(dem[s],10):6.2f}  mediana {np.median(dem[s]):6.2f}  n {s.sum()}")
print("\nzona de fluctuación (JRC 20–80 %, a < 3 km del eje): cota DEM ≈ nivel 'mediano' del río")
m2 = (occ >= 20) & (occ <= 80) & (dem > -100) & (dist < 100)
for k0 in np.arange(0, cum[-1] / 1000, paso):
    s = m2 & (km >= k0) & (km < k0 + paso)
    if s.sum() > 30: print(f"km {k0:5.0f}-{k0+paso:<5.0f} p25 {np.percentile(dem[s],25):6.2f} mediana {np.median(dem[s]):6.2f} n {s.sum()}")
if len(sys.argv) > 3:
    out = {}
    for k in map(float, sys.argv[3].split(",")):
        s = m & (km >= k - 3) & (km < k + 3)
        out[str(k)] = float(np.median(dem[s])) if s.sum() > 50 else None
        print("DEM agua en km", k, out[str(k)], s.sum())
    json.dump(out, open(f"02_calibracion_swot/dem_agua_{T}.json", "w"), indent=1)
