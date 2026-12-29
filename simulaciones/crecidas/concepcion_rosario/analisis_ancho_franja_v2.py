# Distancia perpendicular al eje de las celdas inundadas conectadas, por margen (derecha = Chaco/oeste, izquierda = oriental)
import numpy as np, cv2
from osgeo import gdal, ogr
gdal.UseExceptions(); ogr.UseExceptions()
r=gdal.Open("01_eje_franja_dem_v2/02_dem_buffer_50km_32721.tif"); gt=r.GetGeoTransform(); W,H=r.RasterXSize,r.RasterYSize
ds=ogr.Open("01_eje_franja_dem/01_eje_rio_paraguay.gpkg"); l=ds.GetLayerByName("eje"); f=l.GetNextFeature(); g=f.GetGeometryRef()
P=np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())]); cum=np.r_[0,np.cumsum(np.hypot(*np.diff(P,axis=0).T))]
s=np.arange(0,cum[-1],10.0); xs=np.interp(s,cum,P[:,0]); ys=np.interp(s,cum,P[:,1])
tx=np.gradient(xs); ty=np.gradient(ys)
col=((xs-gt[0])/gt[1]).astype(int); row=((ys-gt[3])/gt[5]).astype(int)
ok=(col>=0)&(col<W)&(row>=0)&(row<H)
eje=np.zeros((H,W),np.uint8); eje[row[ok],col[ok]]=1
idx=np.full((H,W),-1,np.int64); idx[row[ok],col[ok]]=np.where(ok)[0]
dist,lab=cv2.distanceTransformWithLabels(np.where(eje==1,0,255).astype(np.uint8),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)
lut=np.zeros(lab.max()+1,np.int64); lut[lab[eje==1]]=idx[eje==1]
print("| escenario | margen | km2 | max | p99 | p95 | p90 | <=5 km | <=10 | <=15 | <=20 | <=25 |"); print("|"+"---|"*12)
for esc in ["record_actual_19dic","record_mas_1m"]:
    m=gdal.Open(f"04_escenarios_v2/profundidad/prof_{esc}.tif").ReadAsArray()>0
    yy,xx=np.nonzero(m); k=lut[lab[yy,xx]]
    X=gt[0]+(xx+0.5)*gt[1]; Y=gt[3]+(yy+0.5)*gt[5]
    cross=tx[k]*(Y-ys[k])-ty[k]*(X-xs[k])   # >0 = izquierda del sentido de flujo (este, margen izquierda)
    d=dist[yy,xx]*30/1000
    for nom,sel in [("derecha (Chaco)",cross<0),("izquierda (oriental)",cross>=0),("ambas",np.ones_like(cross,bool))]:
        dd=d[sel]; pc=np.percentile(dd,[99,95,90])
        within=[100*(dd<=t).mean() for t in (5,10,15,20,25)]
        print(f"| {esc} | {nom} | {dd.size*9e-4:,.0f} | {dd.max():.1f} | {pc[0]:.1f} | {pc[1]:.1f} | {pc[2]:.1f} | "+" | ".join(f"{w:.1f}%" for w in within)+" |")
