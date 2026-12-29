import numpy as np, glob
from osgeo import gdal
gdal.UseExceptions()
RC = "D:/KAO/test/Floods Itapua/crecidas_rios/"
for ac in [RC + "rio_paraguay_completo/v5_hasta27dic/union/area_calculo.tif", RC + "rio_parana/T1_v5_serie27dic/area_calculo.tif", RC + "rio_parana/T2_v4_serie27dic/area_calculo.tif"]:
    r = gdal.Open(ac); gt = r.GetGeoTransform(); W, H = r.RasterXSize, r.RasterYSize; B = (gt[0], gt[3] - H * 30, gt[0] + W * 30, gt[3])
    m = r.ReadAsArray()[::4, ::4] == 1
    t = gdal.Warp("", RC + "fabdem/teselas/fabdem.vrt", format="MEM", dstSRS=r.GetProjection(), outputBounds=B, xRes=120, yRes=120, dstNodata=-9999).ReadAsArray()
    h, w_ = min(t.shape[0], m.shape[0]), min(t.shape[1], m.shape[1]); t = t[:h, :w_]; m = m[:h, :w_]
    print(ac.split("crecidas_rios/")[1], f"área de cálculo sin tesela FABDEM: {100*((t == -9999) & m).sum()/m.sum():.2f}%")
