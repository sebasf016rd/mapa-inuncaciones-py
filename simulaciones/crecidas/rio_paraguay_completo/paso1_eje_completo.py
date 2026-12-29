# Paso 1: eje completo del río Paraguay (OSM) desde ~20 km aguas arriba de Bahía Negra hasta la confluencia con el Paraná,
# reglas proyectadas sobre el eje (km desde el inicio). Salida: 01_eje/
import os, json, heapq, math
import numpy as np
from osgeo import ogr, osr
ogr.UseExceptions()
BASE = r"D:/KAO/test/Floods Itapua"; OUT = "01_eje"; os.makedirs(OUT, exist_ok=True)
wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
utm = osr.SpatialReference(); utm.ImportFromEPSG(32721)
tr = osr.CoordinateTransformation(wgs, utm); inv = osr.CoordinateTransformation(utm, wgs)
# ubicaciones reales aproximadas (varias de geolab están corridas; ver informe)
REGLAS = {
    "bahia_negra": (-20.229, -58.170), "fuerte_olimpo": (-21.042, -57.873), "isla_margarita": (-21.689, -57.889),
    "puerto_murtinho": (-21.699, -57.883), "vallemi": (-22.150, -57.950), "concepcion": (-23.407464, -57.454594),
    "puerto_antequera": (-24.083, -57.208), "rosario": (-24.448525, -57.146), "asuncion": (-25.278, -57.637),
    "ita_enramada": (-25.354, -57.644), "villeta": (-25.509, -57.566), "alberdi": (-26.187, -58.139),
    "pilar": (-26.857, -58.300), "humaita": (-27.068, -58.508)}
xy = {k: tr.TransformPoint(lon, lat)[:2] for k, (lat, lon) in REGLAS.items()}
INICIO = tr.TransformPoint(-58.20, -20.05)[:2]   # ~20 km aguas arriba de Bahía Negra
FIN = tr.TransformPoint(-58.60, -27.29)[:2]      # confluencia con el Paraná

ds = ogr.Open(BASE + "/datos_OSM/agua_osm.gpkg"); l = ds.GetLayerByName("cauces")
l.SetAttributeFilter("waterway='river' AND name LIKE 'R%o Paraguay'")
nodes = {}; adj = {}; coords = {}
def nid(p):
    k = (round(p[0], 1), round(p[1], 1))
    if k not in nodes: nodes[k] = len(nodes); adj[nodes[k]] = []; coords[nodes[k]] = p
    return nodes[k]
for f in l:
    g = f.GetGeometryRef()
    parts = [g] if g.GetGeometryCount() == 0 else [g.GetGeometryRef(i) for i in range(g.GetGeometryCount())]
    for p in parts:
        pts = [p.GetPoint_2D(i) for i in range(p.GetPointCount())]
        for a, b in zip(pts[:-1], pts[1:]):
            ia, ib = nid(a), nid(b); d = math.dist(a, b); adj[ia].append((ib, d)); adj[ib].append((ia, d))
C = np.array([coords[i] for i in range(len(coords))])
def nearest(p): return int(np.argmin(np.hypot(C[:, 0] - p[0], C[:, 1] - p[1])))
# une huecos chicos entre tramos OSM (< 300 m) para que el grafo sea continuo
from collections import defaultdict
deg = {i: len(v) for i, v in adj.items()}
ends = [i for i, d in deg.items() if d == 1]
E = C[ends]
for a_i, a in enumerate(ends):
    d = np.hypot(E[:, 0] - C[a, 0], E[:, 1] - C[a, 1]); d[a_i] = 1e9
    j = int(np.argmin(d))
    if d[j] < 300: adj[a].append((ends[j], d[j])); adj[ends[j]].append((a, d[j]))
s, t = nearest(INICIO), nearest(FIN)
print("nodos", len(C), "inicio a", round(math.dist(C[s], INICIO)), "m; fin a", round(math.dist(C[t], FIN)), "m")
dist = {s: 0}; prev = {}; pq = [(0, s)]
while pq:
    d, u = heapq.heappop(pq)
    if u == t: break
    if d > dist[u]: continue
    for v, w in adj[u]:
        if d + w < dist.get(v, 1e18): dist[v] = d + w; prev[v] = u; heapq.heappush(pq, (d + w, v))
assert t in dist, "el grafo OSM no conecta inicio y fin"
path = [t]
while path[-1] != s: path.append(prev[path[-1]])
P = np.array([coords[i] for i in path[::-1]])
cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
def proyectar(p):
    a = P[:-1]; b = P[1:]; ab = b - a; L2 = (ab ** 2).sum(1) + 1e-9
    tt = np.clip(((p[0] - a[:, 0]) * ab[:, 0] + (p[1] - a[:, 1]) * ab[:, 1]) / L2, 0, 1)
    q = a + tt[:, None] * ab; d = np.hypot(q[:, 0] - p[0], q[:, 1] - p[1]); i = int(np.argmin(d))
    return float(d[i]), float(cum[i] + tt[i] * math.sqrt(L2[i])), q[i]
info = {}
for k, p in xy.items():
    d, sv, q = proyectar(p); lon, lat = inv.TransformPoint(q[0], q[1])[:2]
    info[k] = dict(km_eje=round(sv / 1000, 2), dist_al_eje_m=round(d), x=float(q[0]), y=float(q[1]), lat=lat, lon=lon)
    print(f"{k:17s} km {sv/1000:7.1f}  a {d:6.0f} m del eje")
info["_largo_eje_km"] = round(cum[-1] / 1000, 2)
json.dump(info, open(OUT + "/reglas_sobre_eje.json", "w"), indent=1)
fn = OUT + "/eje_rio_paraguay_completo.gpkg"
if os.path.exists(fn): ogr.GetDriverByName("GPKG").DeleteDataSource(fn)
o = ogr.GetDriverByName("GPKG").CreateDataSource(fn)
le = o.CreateLayer("eje", utm, ogr.wkbLineString); line = ogr.Geometry(ogr.wkbLineString)
for x, y in P: line.AddPoint_2D(float(x), float(y))
f = ogr.Feature(le.GetLayerDefn()); f.SetGeometry(line); le.CreateFeature(f)
ls = o.CreateLayer("reglas", utm, ogr.wkbPoint)
for n, t_ in [("nombre", ogr.OFTString), ("km_eje", ogr.OFTReal), ("dist_al_eje_m", ogr.OFTReal)]: ls.CreateField(ogr.FieldDefn(n, t_))
for k, v in info.items():
    if k.startswith("_"): continue
    f = ogr.Feature(ls.GetLayerDefn()); g = ogr.Geometry(ogr.wkbPoint); g.AddPoint_2D(v["x"], v["y"]); f.SetGeometry(g)
    f["nombre"] = k; f["km_eje"] = v["km_eje"]; f["dist_al_eje_m"] = v["dist_al_eje_m"]; ls.CreateFeature(f)
o = None
print("largo eje km", info["_largo_eje_km"])
