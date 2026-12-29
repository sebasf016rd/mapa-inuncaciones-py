from osgeo import gdal, ogr
gdal.UseExceptions(); ogr.UseExceptions()
gdal.SetConfigOption("OSM_USE_CUSTOM_INDEXING", "NO"); gdal.SetConfigOption("OGR_INTERLEAVED_READING", "YES")
PBF = "D:/KAO/test/Floods Itapua/datos_OSM/paraguay-latest.osm.pbf"
src = gdal.OpenEx(PBF, gdal.OF_VECTOR); L = src.GetLayerByName("multipolygons"); d = L.GetLayerDefn()
print([d.GetFieldDefn(i).GetName() for i in range(d.GetFieldCount())])
out = ogr.GetDriverByName("GPKG").CreateDataSource("urbano_osm.gpkg")
U = out.CreateLayer("urbano", L.GetSpatialRef(), ogr.wkbMultiPolygon); B = out.CreateLayer("edificios", L.GetSpatialRef(), ogr.wkbMultiPolygon)
for l in (U, B): l.CreateField(ogr.FieldDefn("tipo", ogr.OFTString)); l.CreateField(ogr.FieldDefn("name", ogr.OFTString))
URB = {"residential", "commercial", "industrial", "retail"}; PLC = {"city", "town", "village", "suburb", "neighbourhood", "quarter"}
nu = nb = 0; out.StartTransaction()
while True:
    f, lyr = src.GetNextFeature()
    if f is None: break
    if lyr.GetName() != "multipolygons": continue
    lu = f.GetField("landuse"); bu = f.GetField("building"); other = f.GetField("other_tags") or ""
    pl = f.GetField("place")
    g = f.GetGeometryRef()
    if g is None: continue
    if lu in URB or pl in PLC:
        o = ogr.Feature(U.GetLayerDefn()); o.SetField("tipo", lu or pl); o.SetField("name", f.GetField("name")); o.SetGeometry(g); U.CreateFeature(o); nu += 1
    elif bu:
        o = ogr.Feature(B.GetLayerDefn()); o.SetField("tipo", bu); o.SetGeometry(g); B.CreateFeature(o); nb += 1
out.CommitTransaction(); print("urbano", nu, "edificios", nb)
