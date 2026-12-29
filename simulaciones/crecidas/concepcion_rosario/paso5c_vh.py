# Paso 5c: agua del 19-dic solo con VH (mejor separación: agua permanente −24,8 dB vs tierra −13,9 dB), varios umbrales
import numpy as np, json
from osgeo import gdal
O="05_comparacion_satelite/"
vh=gdal.Open(O+"11_S1_19dic_VH_dB.tif").ReadAsArray(); ok=vh>-9000
mod=gdal.Open("04_escenarios/profundidad/prof_record_actual_19dic.tif").ReadAsArray()>0
perm=gdal.Open("03_superficie_inundacion/02_agua_permanente_JRC_occ50.tif").ReadAsArray()==1
res={}
for t in (-20,-18,-17.27):
    obs=ok&(vh<t); mm=mod&ok; fuera=~perm
    tp=(obs&mm&fuera).sum(); fp=(mm&~obs&fuera).sum(); fn=(obs&~mm&fuera).sum()
    res[str(t)]=dict(obs_fuera_cauce_km2=round(float((obs&fuera).sum())*9e-4,1), modelo_fuera_cauce_km2=round(float((mm&fuera).sum())*9e-4,1),
        ambos_km2=round(float(tp)*9e-4,1), solo_modelo_km2=round(float(fp)*9e-4,1), solo_satelite_km2=round(float(fn)*9e-4,1),
        CSI=round(tp/max(tp+fp+fn,1),3), recall=round(tp/max(tp+fn,1),3), precision=round(tp/max(tp+fp,1),3))
    print(t,res[str(t)])
obs=ok&(vh<-18); c=np.zeros(vh.shape,np.uint8); c[ok]=1; c[obs&mod]=2; c[mod&ok&~obs]=3; c[obs&~mod]=4
r=gdal.Open(O+"11_S1_19dic_VH_dB.tif"); o=gdal.GetDriverByName("GTiff").Create(O+"13_comparacion_19dic_VH18_1seco_2ambos_3solo_modelo_4solo_satelite.tif",r.RasterXSize,r.RasterYSize,1,gdal.GDT_Byte,["COMPRESS=DEFLATE"])
o.SetGeoTransform(r.GetGeoTransform()); o.SetProjection(r.GetProjection()); o.GetRasterBand(1).SetNoDataValue(0); o.GetRasterBand(1).WriteArray(c); o=None
json.dump(res,open(O+"comparacion_S1_19dic_VH.json","w"),indent=1)
