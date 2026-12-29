import sys, numpy as np
from osgeo import ogr, osr; ogr.UseExceptions()
utm = osr.SpatialReference(); utm.ImportFromEPSG(32721); wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(0)
inv = osr.CoordinateTransformation(utm, wgs)
ds = ogr.Open("01_ejes/ejes_rio_parana.gpkg"); l = ds.GetLayerByName("eje_" + sys.argv[1]); f = l.GetNextFeature(); g = f.GetGeometryRef()
P = np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())]); cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
for s in np.arange(0, cum[-1], float(sys.argv[2]) * 1000):
    x = np.interp(s, cum, P[:, 0]); y = np.interp(s, cum, P[:, 1]); la, lo = inv.TransformPoint(x, y)[:2]
    print(f"km {s/1000:6.0f}  {la:.4f} {lo:.4f}")
