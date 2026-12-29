from osgeo import ogr; ogr.UseExceptions()
ds = ogr.Open(r"D:/KAO/test/Floods Itapua/datos_OSM/agua_osm.gpkg"); l = ds.GetLayerByName("cauces")
print([l.GetLayerDefn().GetFieldDefn(i).GetName() for i in range(l.GetLayerDefn().GetFieldCount())], l.GetSpatialRef().GetAuthorityCode(None))
agg = {}
for f in l:
    n = f.GetField("name") or ""
    if "Paran" in n or "Iguaz" in n or "Aña" in n:
        g = f.GetGeometryRef(); e = g.GetEnvelope(); a = agg.setdefault((n, f.GetField("waterway")), [0, 1e9, -1e9, 1e9, -1e9, 0])
        a[0] += 1; a[1] = min(a[1], e[0]); a[2] = max(a[2], e[1]); a[3] = min(a[3], e[2]); a[4] = max(a[4], e[3]); a[5] += g.Length()
for k, v in sorted(agg.items()): print(k, v[0], [round(x, 3) for x in v[1:5]], round(v[5]))
