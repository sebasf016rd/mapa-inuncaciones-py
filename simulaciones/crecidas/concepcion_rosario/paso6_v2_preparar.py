# lleva las profundidades v2 y el área de cálculo v2 a la grilla v1 (franja 35 km) para video y comparación con radar
import glob, os
from osgeo import gdal
gdal.UseExceptions()
r=gdal.Open("01_eje_franja_dem/02_dem_franja_32721.tif"); gt=r.GetGeoTransform(); W,H=r.RasterXSize,r.RasterYSize
b=(gt[0],gt[3]+H*gt[5],gt[0]+W*gt[1],gt[3])
for fn in glob.glob("04_escenarios_v2/profundidad/*.tif")+["01_eje_franja_dem_v2/03_area_calculo_v2.tif"]:
    gdal.Warp("06_video_v2/prof_grilla_v1/"+os.path.basename(fn),fn,outputBounds=b,width=W,height=H,resampleAlg="near",creationOptions=["COMPRESS=DEFLATE"])
print("ok")
