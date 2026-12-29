# busca en el OSM de Paraguay lugares/puertos/estructuras del río Paraná para ubicar reglas y extremos de tramo
import re
from osgeo import ogr, gdal
gdal.SetConfigOption("OSM_USE_CUSTOM_INDEXING", "NO")
ds = ogr.Open(r"D:/KAO/test/Floods Itapua/datos_OSM/paraguay-latest.osm.pbf")
pat = re.compile(r"coratei|corate|it[aá][ -]?cor[aá]|it[aá][ -]?pir[uú]|panchito|paso de patria|itacu[aá]|itaku[aá]|esclusa|lock|santuario|yabebyry|villa oliva|isla ?pucu|cerrito|ayolas|puerto|hito|tres fronteras", re.I)
for ln in ["points", "lines", "multipolygons"]:
    l = ds.GetLayerByName(ln)
    for f in l:
        n = f.GetField("name")
        if n and pat.search(n):
            g = f.GetGeometryRef(); c = g.Centroid() if g else None
            tags = (f.GetField("other_tags") or "")[:90]
            kind = f.GetField("place") if ln == "points" else (f.GetField("waterway") if ln == "lines" else (f.GetField("landuse") or f.GetField("natural") or ""))
            if ln == "lines" and not f.GetField("waterway") and "man_made" not in tags and "lock" not in tags: continue
            print(f"{ln[:5]} {n[:45]:45s} {str(kind)[:12]:12s} {c.GetY():.4f} {c.GetX():.4f} {tags}")
