import sys, json, numpy as np
from osgeo import gdal, osr
gdal.UseExceptions()
U = "D:/KAO/test/Floods Itapua/crecidas_rios/rio_paraguay_completo/v5_hasta27dic/union/profundidad/prof_serie_2026-12-27.tif"
DEM = "D:/KAO/test/Floods Itapua/crecidas_rios/rio_paraguay_completo/dem_recortados/dem_zona_oriental_sur_32721.tif"
z = float(sys.argv[1]); pts = json.loads(sys.argv[2]); R = 700
a = osr.SpatialReference(); a.ImportFromEPSG(4326); a.SetAxisMappingStrategy(0); b = osr.SpatialReference(); b.ImportFromEPSG(32721); T = osr.CoordinateTransformation(a, b)
for n, lo, la in pts:
    x, y, _ = T.TransformPoint(lo, la); B = (x - R, y - R, x + R, y + R)
    p = gdal.Warp("", U, format="MEM", outputBounds=B, xRes=30, yRes=30, dstSRS="EPSG:32721").ReadAsArray()
    d = gdal.Warp("", DEM, format="MEM", outputBounds=B, xRes=30, yRes=30, dstSRS="EPSG:32721").ReadAsArray().astype(float)
    print(f"{n}: radio {R} m -> inundado 27-dic {100*(p>0).mean():.0f}% | DEM min {d.min():.1f} p25 {np.percentile(d,25):.1f} mediana {np.median(d):.1f} | celdas DEM<agua {100*(d<z).mean():.0f}%")
