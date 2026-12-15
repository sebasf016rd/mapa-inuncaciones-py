# uso: python -I tif2geojson_gdal.py entrada.tif salida.geojson [simpl_m=5]
# 0 -> alto, 1 -> medio, 2 -> bajo (3-5 y nodata no se exportan). Version GDAL/OGR (sin rasterio).
import sys, json, os
import numpy as np
from osgeo import gdal, ogr, osr
gdal.UseExceptions(); ogr.UseExceptions()
src, out = sys.argv[1], sys.argv[2]
simpl = float(sys.argv[3]) if len(sys.argv) > 3 else 5
ds = gdal.Open(src); b = ds.GetRasterBand(1); a = b.ReadAsArray(); nd = b.GetNoDataValue()
valid = np.isfinite(a) & ((a != nd) if nd is not None else True)
cls = np.zeros(a.shape, np.uint8)
for i, v in enumerate([0, 1, 2]):
    cls[valid & (np.rint(a) == v)] = i + 1
mem = gdal.GetDriverByName('MEM').Create('', ds.RasterXSize, ds.RasterYSize, 1, gdal.GDT_Byte)
mem.SetGeoTransform(ds.GetGeoTransform()); mem.SetProjection(ds.GetProjection())
mb = mem.GetRasterBand(1); mb.WriteArray(cls); mb.SetNoDataValue(0)
srs = osr.SpatialReference(wkt=ds.GetProjection())
vds = ogr.GetDriverByName('Memory').CreateDataSource('')
lyr = vds.CreateLayer('p', srs, ogr.wkbPolygon); lyr.CreateField(ogr.FieldDefn('c', ogr.OFTInteger))
gdal.Polygonize(mb, mb, lyr, 0)
wgs = osr.SpatialReference(); wgs.ImportFromEPSG(4326); wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
ct = osr.CoordinateTransformation(srs, wgs)
nombres = {1: 'alto', 2: 'medio', 3: 'bajo'}

def rnd(c):
    return [rnd(x) for x in c] if isinstance(c[0], list) else [round(c[0], 5), round(c[1], 5)]

feats = []
for k, n in nombres.items():
    col = ogr.Geometry(ogr.wkbMultiPolygon); cnt = 0
    lyr.SetAttributeFilter(f'c = {k}'); lyr.ResetReading()
    for f in lyr:
        col.AddGeometry(f.GetGeometryRef()); cnt += 1
    if not cnt:
        continue
    u = col.UnionCascaded().SimplifyPreserveTopology(simpl)
    u.Transform(ct)
    g = json.loads(u.ExportToJson()); g['coordinates'] = rnd(g['coordinates'])
    feats.append({'type': 'Feature', 'properties': {'riesgo': n}, 'geometry': g})
    print(n, cnt, 'piezas')
json.dump({'type': 'FeatureCollection', 'features': feats}, open(out, 'w'), separators=(',', ':'))
print('MB', os.path.getsize(out) / 1e6)
