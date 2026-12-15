# uso: python3 -I raster2geojson.py entrada.tif salida.geojson [cortes=1.25,2.5] [simpl_m=5]
import sys, json, numpy as np, rasterio
from rasterio.features import shapes, sieve
from rasterio.warp import transform_geom
from shapely.geometry import shape, mapping
from shapely.ops import unary_union
src, out = sys.argv[1], sys.argv[2]
cortes = [float(x) for x in (sys.argv[3] if len(sys.argv)>3 else "1.25,2.5").split(",")]
simpl = float(sys.argv[4]) if len(sys.argv)>4 else 5
nombres = ["alto","medio","bajo"]
with rasterio.open(src) as r:
    a = r.read(1).astype("float64"); nd = r.nodata; crs = r.crs; tr = r.transform
    print("CRS", crs, "pixel", tr.a, "shape", a.shape, "min/max", np.nanmin(a), np.nanmax(a))
cls = np.zeros(a.shape, "uint8")
valid = np.isfinite(a) & ((a != nd) if nd is not None else True)
lo = -np.inf
for i,c in enumerate(cortes):
    cls[valid & (a > lo) & (a <= c)] = i+1; lo = c
# sin sieve: fiel al raster
feats=[]
for i,c in enumerate(cortes):
    geoms=[shape(g) for g,v in shapes(cls, mask=(cls==i+1), transform=tr) if v==i+1]
    if not geoms: continue
    u = unary_union(geoms).simplify(simpl if crs.is_projected else simpl/111000, preserve_topology=True)
    g = transform_geom(crs, "EPSG:4326", mapping(u), precision=5)
    feats.append({"type":"Feature","properties":{"riesgo":nombres[i]},"geometry":g})
    print(nombres[i], len(geoms), "piezas")
json.dump({"type":"FeatureCollection","features":feats}, open(out,"w"), separators=(",",":"))
import os; print("MB", os.path.getsize(out)/1e6)
