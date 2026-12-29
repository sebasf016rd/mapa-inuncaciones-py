from osgeo import ogr
ogr.UseExceptions()
ds=ogr.Open(r"D:/KAO/test/Floods Itapua/datos_OSM/agua_osm.gpkg")
l=ds.GetLayerByName('cauces')
print(l.GetSpatialRef().GetAuthorityCode(None), l.GetExtent())
l.SetAttributeFilter("name LIKE '%Paraguay%'")
names={}
for f in l:
    g=f.GetGeometryRef(); e=g.GetEnvelope()
    k=(f.GetField('name'),f.GetField('waterway'))
    names[k]=names.get(k,0)+1
print(names)
