# Comparación v2 vs Sentinel-1 VH del 19-dic (fuera del agua permanente), en la zona que cubre el radar y el área de cálculo v2
import numpy as np, json
from osgeo import gdal
gdal.UseExceptions()
O="05_comparacion_satelite_v2/"
vh=gdal.Open("05_comparacion_satelite/11_S1_19dic_VH_dB.tif").ReadAsArray()
calc=gdal.Open("06_video_v2/prof_grilla_v1/03_area_calculo_v2.tif").ReadAsArray()==1
ok=(vh>-9000)&calc
perm=gdal.Open("03_superficie_inundacion/02_agua_permanente_JRC_occ50.tif").ReadAsArray()==1
res={"cubierto_radar_en_area_calculo_km2":round(float(ok.sum())*9e-4,1)}
for esc in ["record_actual_19dic","serie_2026-12-12"]:
    mod=gdal.Open(f"06_video_v2/prof_grilla_v1/prof_{esc}.tif").ReadAsArray()>0
    for t in (-20,-18):
        obs=ok&(vh<t)&~perm; mm=mod&ok&~perm
        tp=(obs&mm).sum(); fp=(mm&~obs).sum(); fn=(obs&~mm).sum()
        if esc!="record_actual_19dic": continue
        res[f"VH<{t}"]=dict(radar_km2=round(float(obs.sum())*9e-4,1), modelo_km2=round(float(mm.sum())*9e-4,1), ambos_km2=round(float(tp)*9e-4,1),
            solo_modelo_km2=round(float(fp)*9e-4,1), solo_radar_km2=round(float(fn)*9e-4,1),
            pct_modelo_confirmado=round(100*tp/max(tp+fp,1),1), pct_radar_cubierto_por_modelo=round(100*tp/max(tp+fn,1),1), CSI=round(tp/max(tp+fp+fn,1),3))
        if t==-20:
            c=np.zeros(vh.shape,np.uint8); c[ok]=1; c[obs&mm]=2; c[mm&~obs]=3; c[obs&~mm]=4
            r=gdal.Open("05_comparacion_satelite/11_S1_19dic_VH_dB.tif")
            o=gdal.GetDriverByName("GTiff").Create(O+"01_v2_vs_S1_VH20_19dic_1seco_2ambos_3solo_modelo_4solo_radar.tif",r.RasterXSize,r.RasterYSize,1,gdal.GDT_Byte,["COMPRESS=DEFLATE"])
            o.SetGeoTransform(r.GetGeoTransform()); o.SetProjection(r.GetProjection()); o.GetRasterBand(1).SetNoDataValue(0); o.GetRasterBand(1).WriteArray(c); o=None
        if t==-18:
            c=np.zeros(vh.shape,np.uint8); c[ok]=1; c[obs&mm]=2; c[mm&~obs]=3; c[obs&~mm]=4
            r=gdal.Open("05_comparacion_satelite/11_S1_19dic_VH_dB.tif")
            o=gdal.GetDriverByName("GTiff").Create(O+"02_v2_vs_S1_VH18_19dic_1seco_2ambos_3solo_modelo_4solo_radar.tif",r.RasterXSize,r.RasterYSize,1,gdal.GDT_Byte,["COMPRESS=DEFLATE"])
            o.SetGeoTransform(r.GetGeoTransform()); o.SetProjection(r.GetProjection()); o.GetRasterBand(1).SetNoDataValue(0); o.GetRasterBand(1).WriteArray(c); o=None
print(json.dumps(res,indent=1)); json.dump(res,open(O+"comparacion_v2_S1_VH_19dic.json","w"),indent=1)
