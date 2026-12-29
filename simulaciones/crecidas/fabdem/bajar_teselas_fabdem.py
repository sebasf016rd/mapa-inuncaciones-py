# Baja del ZIP FABDEM V1-2 S30W060-S20W050 (data.bris.ac.uk) SOLO las teselas 1°x1° a ≤110 km de los ejes (lectura remota por rangos)
import os, sys, math, numpy as np, time
from concurrent.futures import ThreadPoolExecutor
from osgeo import gdal, ogr, osr
gdal.UseExceptions(); ogr.UseExceptions()
gdal.SetConfigOption("GDAL_HTTP_MAX_RETRY", "6"); gdal.SetConfigOption("GDAL_HTTP_RETRY_DELAY", "5")
RC = "D:/KAO/test/Floods Itapua/crecidas_rios/"; OUT = RC + "fabdem/teselas/"; os.makedirs(OUT, exist_ok=True)
Z = "/vsizip//vsicurl/https://data.bris.ac.uk/datasets/s5hqmjcdj8yo2ibzi9b4ew3sn/S30W060-S20W050_FABDEM_V1-2.zip/"
w = osr.SpatialReference(); w.ImportFromEPSG(4326); w.SetAxisMappingStrategy(0)
pts = []
for f, ls in [(RC + "rio_paraguay_completo/01_eje/eje_rio_paraguay_completo.gpkg", ["eje"]), (RC + "rio_parana/01_ejes/ejes_rio_parana.gpkg", ["eje_T1", "eje_T2"])]:
    ds = ogr.Open(f)
    for l in ls:
        L = ds.GetLayerByName(l); s = L.GetSpatialRef(); s.SetAxisMappingStrategy(0); ct = osr.CoordinateTransformation(s, w)
        for ft in L:
            g = ft.GetGeometryRef(); pts += [ct.TransformPoint(*g.GetPoint_2D(i))[:2] for i in range(0, g.GetPointCount(), 3)]
pts = np.array(pts); need = set()
for la in range(-30, -20):
    for lo in range(-60, -50):
        cx = np.clip(pts[:, 0], lo, lo + 1); cy = np.clip(pts[:, 1], la, la + 1)
        d = np.hypot((pts[:, 0] - cx) * 102, (pts[:, 1] - cy) * 111).min()
        if d <= 110: need.add(f"S{-la:02d}W{-lo:03d}")
need = sorted(need); print(len(need), "teselas:", need, flush=True)
def bajar(t):
    fn = OUT + t + "_FABDEM_V1-2.tif"
    if os.path.exists(fn) and os.path.getsize(fn) > 1000: return t, "ya estaba"
    t0 = time.time()
    for k in range(4):
        try:
            gdal.CopyFile(Z + t + "_FABDEM_V1-2.tif", fn + ".part"); os.replace(fn + ".part", fn)
            return t, f"{os.path.getsize(fn)/1e6:.1f} MB en {time.time()-t0:.0f} s"
        except Exception as e: err = e; time.sleep(5)
    return t, f"ERROR {err}"
with ThreadPoolExecutor(4) as ex:
    for t, m in ex.map(bajar, need): print(t, m, flush=True)
