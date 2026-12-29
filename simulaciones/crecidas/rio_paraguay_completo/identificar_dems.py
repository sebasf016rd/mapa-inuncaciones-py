# Qué DEM recortado (salidas temporales de QGIS "clip raster by mask") cubre cada orilla del río Paraguay
import numpy as np
from osgeo import gdal, ogr, osr
gdal.UseExceptions(); ogr.UseExceptions()
T="<carpeta temporal de QGIS Processing>/"
C={"A_412628_32721":T+"412628d05b524088bd0fb7ac9dcd7eaf/OUTPUT.tif","B_ad2205_32721":T+"ad2205e99c404ce9939d0a8e12442fbf/OUTPUT.tif",
   "C_25fe51_4326":T+"25fe510cc8424512885d4b331d49394a/OUTPUT.tif","D_da25f2_4326":T+"da25f2e07d304118a365ba03c301aaaa/OUTPUT.tif"}
M={}
for k,f in C.items():
    d=gdal.Warp("",f,format="MEM",dstSRS="EPSG:4326",outputBounds=(-62.9,-28,-54,-19),xRes=0.005,yRes=0.005,resampleAlg="near",dstNodata=-9999)
    a=d.ReadAsArray(); M[k]=(a!=-9999)&(a>-1000)&(a!=0); print(k,"celdas validas",M[k].sum())
ds=ogr.Open("D:/KAO/test/Floods Itapua/datos_OSM/agua_osm.gpkg"); l=ds.GetLayerByName("cauces"); l.SetAttributeFilter("waterway='river' AND name LIKE 'R%o Paraguay'")
ct=osr.CoordinateTransformation(l.GetSpatialRef(),(lambda s:(s.ImportFromEPSG(4326),s.SetAxisMappingStrategy(0),s)[2])(osr.SpatialReference()))
pts=[]
for f in l:
    g=f.GetGeometryRef().Clone(); g.Transform(ct)
    gs=[g] if g.GetGeometryCount()==0 else [g.GetGeometryRef(i) for i in range(g.GetGeometryCount())]
    for p in gs: pts+= [p.GetPoint_2D(i) for i in range(0,p.GetPointCount(),5)]
pts=np.array(pts); print("puntos rio",len(pts), pts[:,1].min(), pts[:,1].max())
def val(k,lon,lat):
    c=int((lon+62.9)/0.005); r=int((-19-lat)/0.005)
    return M[k][r,c] if 0<=r<M[k].shape[0] and 0<=c<M[k].shape[1] else False
for lat0 in np.arange(-19.5,-27.5,-0.5):
    sel=pts[(pts[:,1]<=lat0)&(pts[:,1]>lat0-0.5)]
    if not len(sel): continue
    row=[]
    for k in C:
        w=np.mean([val(k,lo-0.03,la) for lo,la in sel]); e=np.mean([val(k,lo+0.03,la) for lo,la in sel])
        row.append(f"{k[:1]} O{w:.0%} E{e:.0%}")
    print(f"{lat0:6.1f} lon~{sel[:,0].mean():.2f} | "+" | ".join(row))
