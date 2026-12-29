# Paso 1: eje del río Paraguay (Concepción -> Villa del Rosario, +-10 km), franja 35 km, DEM recortado 32721 @30 m
import os, json, heapq, math
from osgeo import ogr, osr, gdal
ogr.UseExceptions(); gdal.UseExceptions()

BASE = r"D:/KAO/test/Floods Itapua"
OUT = BASE + "/crecidas_rios/concepcion_rosario/01_eje_franja_dem"
os.makedirs(OUT, exist_ok=True)
DEM = BASE + "/rasters_COP30/output_hh.tif"

wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
utm = osr.SpatialReference(); utm.ImportFromEPSG(32721)
tr = osr.CoordinateTransformation(wgs, utm)
inv = osr.CoordinateTransformation(utm, wgs)

ESTACIONES = {  # lat, lon
    "Concepcion": (-23.407464, -57.454594),
    "Antequera": (-24.083, -57.200),   # aprox., se corrige al eje
    "Rosario": (-24.448525, -57.146),
}
est_xy = {k: tr.TransformPoint(lon, lat)[:2] for k, (lat, lon) in ESTACIONES.items()}

# --- grafo de segmentos OSM "Río Paraguay"
ds = ogr.Open(BASE + "/datos_OSM/agua_osm.gpkg")
l = ds.GetLayerByName("cauces")
l.SetAttributeFilter("waterway='river' AND name LIKE 'R%o Paraguay'")
yC = est_xy["Concepcion"][1]; yR = est_xy["Rosario"][1]
l.SetSpatialFilterRect(300000, yR - 60000, 600000, yC + 60000)
nodes = {}; adj = {}
def nid(p):
    k = (round(p[0], 1), round(p[1], 1))
    if k not in nodes: nodes[k] = len(nodes); adj[nodes[k]] = []
    return nodes[k]
coords = {}
for f in l:
    g = f.GetGeometryRef()
    parts = [g] if g.GetGeometryType() in (ogr.wkbLineString, ogr.wkbLineString25D) else [g.GetGeometryRef(i) for i in range(g.GetGeometryCount())]
    for p in parts:
        pts = [p.GetPoint_2D(i) for i in range(p.GetPointCount())]
        for a, b in zip(pts[:-1], pts[1:]):
            ia, ib = nid(a), nid(b); d = math.dist(a, b)
            adj[ia].append((ib, d)); adj[ib].append((ia, d))
            coords[ia] = a; coords[ib] = b
print("nodos", len(nodes))

def nearest(xy, cond=lambda c: True):
    best = None
    for i, c in coords.items():
        if not cond(c): continue
        d = math.dist(c, xy)
        if best is None or d < best[0]: best = (d, i)
    return best[1]

# nodos de partida/llegada bien afuera del tramo; se recorta después por distancia
s = nearest((est_xy["Concepcion"][0], yC + 25000))
t = nearest((est_xy["Rosario"][0], yR - 25000))
dist = {s: 0}; prev = {}; pq = [(0, s)]
while pq:
    d, u = heapq.heappop(pq)
    if u == t: break
    if d > dist[u]: continue
    for v, w in adj[u]:
        nd = d + w
        if nd < dist.get(v, 1e18): dist[v] = nd; prev[v] = u; heapq.heappush(pq, (nd, v))
path = [t]
while path[-1] != s: path.append(prev[path[-1]])
path = path[::-1]
P = [coords[i] for i in path]
cum = [0.0]
for a, b in zip(P[:-1], P[1:]): cum.append(cum[-1] + math.dist(a, b))

def proyectar(xy):
    best = None
    for i, (a, b) in enumerate(zip(P[:-1], P[1:])):
        dx, dy = b[0] - a[0], b[1] - a[1]; L2 = dx * dx + dy * dy or 1e-9
        tt = max(0, min(1, ((xy[0] - a[0]) * dx + (xy[1] - a[1]) * dy) / L2))
        q = (a[0] + tt * dx, a[1] + tt * dy); d = math.dist(q, xy)
        if best is None or d < best[0]: best = (d, cum[i] + tt * math.sqrt(L2), q)
    return best

proj = {k: proyectar(v) for k, v in est_xy.items()}
s0 = proj["Concepcion"][1] - 10000; s1 = proj["Rosario"][1] + 10000
def interp(sv):
    for i in range(len(cum) - 1):
        if cum[i] <= sv <= cum[i + 1]:
            t_ = (sv - cum[i]) / ((cum[i + 1] - cum[i]) or 1)
            return (P[i][0] + t_ * (P[i + 1][0] - P[i][0]), P[i][1] + t_ * (P[i + 1][1] - P[i][1]))
eje = [interp(s0)] + [p for p, c in zip(P, cum) if s0 < c < s1] + [interp(s1)]

drv = ogr.GetDriverByName("GPKG")
fn = OUT + "/01_eje_rio_paraguay.gpkg"
if os.path.exists(fn): drv.DeleteDataSource(fn)
o = drv.CreateDataSource(fn)
le = o.CreateLayer("eje", utm, ogr.wkbLineString)
line = ogr.Geometry(ogr.wkbLineString)
for x, y in eje: line.AddPoint_2D(x, y)
f = ogr.Feature(le.GetLayerDefn()); f.SetGeometry(line); le.CreateFeature(f)
lb = o.CreateLayer("franja_35km", utm, ogr.wkbPolygon)
buf = line.Buffer(35000, 16)
f = ogr.Feature(lb.GetLayerDefn()); f.SetGeometry(buf); lb.CreateFeature(f)
ls = o.CreateLayer("estaciones", utm, ogr.wkbPoint)
for n, t_ in [("nombre", ogr.OFTString), ("km_eje", ogr.OFTReal), ("dist_al_eje_m", ogr.OFTReal), ("lat", ogr.OFTReal), ("lon", ogr.OFTReal)]:
    ls.CreateField(ogr.FieldDefn(n, t_))
info = {}
for k, (d, sv, q) in proj.items():
    lon, lat = inv.TransformPoint(q[0], q[1])[:2]
    f = ogr.Feature(ls.GetLayerDefn()); g = ogr.Geometry(ogr.wkbPoint); g.AddPoint_2D(*q); f.SetGeometry(g)
    f["nombre"] = k; f["km_eje"] = (sv - s0) / 1000; f["dist_al_eje_m"] = d; f["lat"] = lat; f["lon"] = lon
    ls.CreateFeature(f)
    info[k] = dict(km_eje=round((sv - s0) / 1000, 2), dist_al_eje_m=round(d), x=q[0], y=q[1], lat=lat, lon=lon)
o = None
info["_largo_eje_km"] = round((s1 - s0) / 1000, 2)
json.dump(info, open(OUT + "/01_estaciones_sobre_eje.json", "w"), indent=1)
print(json.dumps(info, indent=1))

# --- recorte del DEM
gdal.Warp(OUT + "/02_dem_franja_32721.tif", DEM, dstSRS="EPSG:32721", xRes=30, yRes=30,
          cutlineDSName=fn, cutlineLayer="franja_35km", cropToCutline=True, dstNodata=-9999,
          resampleAlg="bilinear", creationOptions=["COMPRESS=LZW", "TILED=YES", "BIGTIFF=IF_SAFER"], multithread=True,
          warpOptions=["NUM_THREADS=ALL_CPUS"])
r = gdal.Open(OUT + "/02_dem_franja_32721.tif")
import numpy as np
a = r.GetRasterBand(1).ReadAsArray()
# huecos dentro de la franja: celdas nodata dentro del buffer
gdal.Rasterize(OUT + "/tmp_buf.tif", fn, layers=["franja_35km"], format="GTiff", outputType=gdal.GDT_Byte,
               outputBounds=None, width=r.RasterXSize, height=r.RasterYSize, burnValues=[1]) if False else None
mem = gdal.GetDriverByName("MEM").Create("", r.RasterXSize, r.RasterYSize, 1, gdal.GDT_Byte)
mem.SetGeoTransform(r.GetGeoTransform()); mem.SetProjection(r.GetProjection())
vds = ogr.Open(fn); gdal.RasterizeLayer(mem, [1], vds.GetLayerByName("franja_35km"), burn_values=[1])
m = mem.ReadAsArray().astype(bool)
hue = m & (a == -9999)
print("celdas franja", m.sum(), "huecos", hue.sum(), "DEM min/max", a[m & (a != -9999)].min(), a[m & (a != -9999)].max())
