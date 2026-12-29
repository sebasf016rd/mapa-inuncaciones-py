# Paso 1: ejes del río Paraná (OSM) para los dos tramos y reglas proyectadas sobre el eje.
#  T1 "yacyreta_confluencia": desde el vertedero del brazo Aña Cuá, por el brazo hasta Ayolas y el cauce principal
#     hasta pasar la confluencia con el río Paraguay (fin unos km aguas abajo para que la confluencia quede en el interior).
#  T2 "itaipu_itacua": desde aguas abajo de la represa de Itaipú (Hernandarias) hasta la altura de la gruta de la Virgen de Itacuá.
# Ubicaciones de reglas: las de GeoLab están corridas (ver informe); se usan las de OSM.
import os, json, heapq, math
import numpy as np
from osgeo import ogr, osr
ogr.UseExceptions()
BASE = r"D:/KAO/test/Floods Itapua"; OUT = "01_ejes"; os.makedirs(OUT, exist_ok=True)
wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
utm = osr.SpatialReference(); utm.ImportFromEPSG(32721)
tr = osr.CoordinateTransformation(wgs, utm); inv = osr.CoordinateTransformation(utm, wgs)
REGLAS = {  # (lat, lon) reales aproximadas (OSM) | GeoLab entre paréntesis en el informe
    "ayolas": (-27.3899, -56.8447), "coratei": (-27.4186, -56.9647), "panchito_lopez": (-27.3876, -57.2871),
    "cerrito": (-27.3394, -57.6398), "ita_cora": (-27.2347, -58.2099), "paso_patria": (-27.2427, -58.5417),
    "ita_piru": (-27.2881, -58.5691), "cde": (-25.5094, -54.6000), "encarnacion": (-27.3300, -55.8700),
    "presidente_franco_iguazu": (-25.5960, -54.5900)}
TRAMOS = {"T1": dict(ini=(-27.3886, -56.6304), fin=(-27.300, -58.680), por=[(-27.3899, -56.8447), (-27.4300, -56.9800)],
                     reglas=["ayolas", "coratei", "panchito_lopez", "cerrito", "ita_cora", "paso_patria", "ita_piru"]),
          "T2": dict(ini=(-25.4300, -54.5960), fin=(-27.4127, -55.8168), por=[], reglas=["cde", "presidente_franco_iguazu", "encarnacion"])}
ds = ogr.Open(BASE + "/datos_OSM/agua_osm.gpkg"); l = ds.GetLayerByName("cauces")
l.SetAttributeFilter("waterway='river' AND (name LIKE 'R%o Paran%' OR name LIKE '%Aña Cu%' OR name LIKE '%Aña kua%')")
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
ends = [i for i in adj if len(adj[i]) == 1]; E = C[ends]
for a_i, a in enumerate(ends):
    d = np.hypot(E[:, 0] - C[a, 0], E[:, 1] - C[a, 1]); d[a_i] = 1e9; j = int(np.argmin(d))
    if d[j] < 500: adj[a].append((ends[j], d[j])); adj[ends[j]].append((a, d[j]))
def nearest(p): return int(np.argmin(np.hypot(C[:, 0] - p[0], C[:, 1] - p[1])))
# OSM corta el brazo Aña Cuá en Ayolas (-27.4152,-56.8881): se une a mano con el cauce principal pasando frente a Corateí
P_ = lambda la, lo: tr.TransformPoint(lo, la)[:2]
cadena = [nearest(P_(-27.4152, -56.8881))]
for la, lo in [(-27.4230, -56.9300), (-27.4300, -56.9800)]:
    p = P_(la, lo); k = len(coords); coords[k] = p; adj[k] = []; cadena.append(k)
d_ = np.hypot(C[:, 0] - coords[cadena[-1]][0], C[:, 1] - coords[cadena[-1]][1])
cerca = [i for i in np.argsort(d_)[:400] if math.dist(C[i], P_(-27.4152, -56.8881)) > 8000]
cadena.append(int(cerca[0])); print("unión Aña Cuá -> cauce principal a", round(d_[cerca[0]]), "m")
for a, b in zip(cadena[:-1], cadena[1:]):
    d = math.dist(coords[a], coords[b]); adj[a].append((b, d)); adj[b].append((a, d))
C = np.array([coords[i] for i in range(len(coords))])
fn = OUT + "/ejes_rio_parana.gpkg"
if os.path.exists(fn): ogr.GetDriverByName("GPKG").DeleteDataSource(fn)
o = ogr.GetDriverByName("GPKG").CreateDataSource(fn)
ls = o.CreateLayer("reglas", utm, ogr.wkbPoint)
for n, t_ in [("tramo", ogr.OFTString), ("nombre", ogr.OFTString), ("km_eje", ogr.OFTReal), ("dist_al_eje_m", ogr.OFTReal)]: ls.CreateField(ogr.FieldDefn(n, t_))
info = {}
for T, cfg in TRAMOS.items():
    ini = tr.TransformPoint(cfg["ini"][1], cfg["ini"][0])[:2]; fin = tr.TransformPoint(cfg["fin"][1], cfg["fin"][0])[:2]
    pts_ = [ini] + [tr.TransformPoint(lo, la)[:2] for la, lo in cfg["por"]] + [fin]
    print(T, "inicio a", round(math.dist(C[nearest(ini)], ini)), "m; fin a", round(math.dist(C[nearest(fin)], fin)), "m")
    full = []
    for pa, pb in zip(pts_[:-1], pts_[1:]):
        s, t = nearest(pa), nearest(pb)
        dist = {s: 0}; prev = {}; pq = [(0, s)]
        while pq:
            d, u = heapq.heappop(pq)
            if u == t: break
            if d > dist[u]: continue
            for v, w in adj[u]:
                if d + w < dist.get(v, 1e18): dist[v] = d + w; prev[v] = u; heapq.heappush(pq, (d + w, v))
        assert t in dist, "el grafo OSM no conecta " + T
        seg = [t]
        while seg[-1] != s: seg.append(prev[seg[-1]])
        full += seg[::-1] if not full else seg[::-1][1:]
    path = full[::-1]
    P = np.array([coords[i] for i in path[::-1]]); cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
    def proyectar(p):
        a = P[:-1]; b = P[1:]; ab = b - a; L2 = (ab ** 2).sum(1) + 1e-9
        tt = np.clip(((p[0] - a[:, 0]) * ab[:, 0] + (p[1] - a[:, 1]) * ab[:, 1]) / L2, 0, 1)
        q = a + tt[:, None] * ab; d = np.hypot(q[:, 0] - p[0], q[:, 1] - p[1]); i = int(np.argmin(d))
        return float(d[i]), float(cum[i] + tt[i] * math.sqrt(L2[i])), q[i]
    inf = {"_largo_eje_km": round(cum[-1] / 1000, 2)}
    for k in cfg["reglas"]:
        lat, lon = REGLAS[k]; p = tr.TransformPoint(lon, lat)[:2]; d, sv, q = proyectar(p)
        la, lo = inv.TransformPoint(q[0], q[1])[:2][::-1]
        inf[k] = dict(km_eje=round(sv / 1000, 2), dist_al_eje_m=round(d), x=float(q[0]), y=float(q[1]), lat=la, lon=lo)
        print(f"  {k:26s} km {sv/1000:7.1f}  a {d:6.0f} m del eje")
        f = ogr.Feature(ls.GetLayerDefn()); g = ogr.Geometry(ogr.wkbPoint); g.AddPoint_2D(float(q[0]), float(q[1])); f.SetGeometry(g)
        f["tramo"] = T; f["nombre"] = k; f["km_eje"] = sv / 1000; f["dist_al_eje_m"] = d; ls.CreateFeature(f)
    # punto de confluencia con el río Paraguay (fin del eje del Paraguay) sobre el eje del Paraná
    if T == "T1":
        d, sv, q = proyectar(tr.TransformPoint(-58.60, -27.29)[:2]); inf["_confluencia_km"] = round(sv / 1000, 2); print("  confluencia km", round(sv / 1000, 1), "a", round(d), "m")
    print("  largo", inf["_largo_eje_km"], "km")
    info[T] = inf
    le = o.CreateLayer("eje_" + T, utm, ogr.wkbLineString); line = ogr.Geometry(ogr.wkbLineString)
    for x, y in P: line.AddPoint_2D(float(x), float(y))
    f = ogr.Feature(le.GetLayerDefn()); f.SetGeometry(line); le.CreateFeature(f)
o = None
json.dump(info, open(OUT + "/reglas_sobre_eje.json", "w"), indent=1)
