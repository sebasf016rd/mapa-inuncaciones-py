# v6 (28-dic): pasadas 15–27 dic, salida en sentinel1_27dic/ (no pisa sentinel1/)
# Paso 5: Sentinel-1 RTC (Planetary Computer) del día más reciente que cubra el tramo; agua = VH < −20 y < −18 dB;
# comparación con el modelo del mismo día (fuera del agua permanente JRC), dentro del área de cálculo.
# Uso: python paso5_sentinel1.py <carpeta_tramo>   (lee area_calculo.tif, agua_permanente.tif, profundidad/)
import json, sys, os, urllib.request, time
import numpy as np
from osgeo import gdal, osr
gdal.UseExceptions()
gdal.SetConfigOption("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR"); gdal.SetConfigOption("GDAL_HTTP_MAX_RETRY", "5"); gdal.SetConfigOption("GDAL_HTTP_RETRY_DELAY", "3")
OUT = sys.argv[1]; os.makedirs(OUT + "/sentinel1_27dic", exist_ok=True)
r = gdal.Open(OUT + "/area_calculo.tif"); gt = r.GetGeoTransform(); wkt = r.GetProjection(); W, H = r.RasterXSize, r.RasterYSize
calc = r.ReadAsArray() == 1; perm = gdal.Open(OUT + "/agua_permanente.tif").ReadAsArray() == 1
srs = osr.SpatialReference(wkt=wkt); srs.SetAxisMappingStrategy(0); w84 = osr.SpatialReference(); w84.ImportFromEPSG(4326); w84.SetAxisMappingStrategy(0)
ct = osr.CoordinateTransformation(srs, w84)
cs = [ct.TransformPoint(x, y)[:2] for x in (gt[0], gt[0] + W * 30) for y in (gt[3], gt[3] - H * 30)]
bbox = [min(c[0] for c in cs), min(c[1] for c in cs), max(c[0] for c in cs), max(c[1] for c in cs)]
if "--reusar" in sys.argv and os.path.exists(OUT + "/sentinel1_27dic/VH_dB.tif"):
    vh = gdal.Open(OUT + "/sentinel1_27dic/VH_dB.tif").ReadAsArray().astype(np.float32); vh[vh == -9999] = np.nan
    dia = gdal.Open(OUT + "/sentinel1_27dic/dia_pasada.tif").ReadAsArray()
    def guardar(fn, a, tipo, nd):
        o = gdal.GetDriverByName("GTiff").Create(fn, W, H, 1, tipo, ["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=IF_SAFER"])
        o.SetGeoTransform(gt); o.SetProjection(wkt); b = o.GetRasterBand(1); b.SetNoDataValue(nd); b.WriteArray(a); o = None
else:
    req = urllib.request.Request("https://planetarycomputer.microsoft.com/api/stac/v1/search", json.dumps(
        {"collections": ["sentinel-1-rtc"], "bbox": bbox, "datetime": "2026-12-15T00:00:00Z/2026-12-27T23:59:59Z", "limit": 200}).encode(),
        {"Content-Type": "application/json"})
    items = json.load(urllib.request.urlopen(req, timeout=120))["features"]
    tok = json.load(urllib.request.urlopen("https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-1-rtc", timeout=60))["token"]
    fechas = sorted({i["properties"]["datetime"][:10] for i in items}, reverse=True)
    print("escenas", len(items), "fechas", fechas)
    vh = np.full((H, W), np.nan, np.float32); dia = np.zeros((H, W), np.uint8)
    # de la fecha más vieja a la más nueva: la más reciente sobrescribe; se usan las 4 fechas más recientes
    for fe in sorted(fechas[:4]):
        hrefs = ["/vsicurl/" + i["assets"]["vh"]["href"] + "?" + tok for i in items if i["properties"]["datetime"][:10] == fe]
        t0 = time.time()
        d = gdal.Warp("", hrefs, format="MEM", dstSRS=wkt, outputBounds=(gt[0], gt[3] - H * 30, gt[0] + W * 30, gt[3]), xRes=30, yRes=30,
                      resampleAlg="bilinear", srcNodata=0, dstNodata=0, outputType=gdal.GDT_Float32, multithread=True, overviewLevel=1)
        a = d.ReadAsArray(); ok = a > 0
        vh[ok] = 10 * np.log10(a[ok]); dia[ok] = int(fe[-2:])
        print(f"  {fe}: {len(hrefs)} escenas, cubre {ok.sum()*9e-4:.0f} km2, {time.time()-t0:.0f} s")
    def guardar(fn, a, tipo, nd):
        o = gdal.GetDriverByName("GTiff").Create(fn, W, H, 1, tipo, ["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=IF_SAFER"])
        o.SetGeoTransform(gt); o.SetProjection(wkt); b = o.GetRasterBand(1); b.SetNoDataValue(nd); b.WriteArray(a); o = None
    guardar(OUT + "/sentinel1_27dic/VH_dB.tif", np.nan_to_num(vh, nan=-9999), gdal.GDT_Float32, -9999)
    guardar(OUT + "/sentinel1_27dic/dia_pasada.tif", dia, gdal.GDT_Byte, 0)
res = {}
for d_ in sorted(set(np.unique(dia)) - {0}):
    fn = f"{OUT}/profundidad/prof_serie_2026-12-{d_:02d}.tif" if d_ <= 27 else f"{OUT}/profundidad/prof_serie_2026-12-27.tif"
    mod = gdal.Open(fn).ReadAsArray() > 0
    ok = calc & (dia == d_) & ~perm
    for t in (-20, -18):
        obs = ok & (vh < t); mm = mod & ok
        tp = int((obs & mm).sum()); fp = int((mm & ~obs).sum()); fn_ = int((obs & ~mm).sum())
        res[f"dic{d_:02d}_VH<{t}"] = dict(cubierto_km2=round(ok.sum() * 9e-4, 1), radar_km2=round((obs).sum() * 9e-4, 1), modelo_km2=round(mm.sum() * 9e-4, 1),
                                         ambos_km2=round(tp * 9e-4, 1), pct_modelo_confirmado=round(100 * tp / max(tp + fp, 1), 1),
                                         pct_radar_en_modelo=round(100 * tp / max(tp + fn_, 1), 1), CSI=round(tp / max(tp + fp + fn_, 1), 3))
        if t == -20:
            c = np.zeros((H, W), np.uint8); c[ok] = 1; c[obs & mm] = 2; c[mm & ~obs] = 3; c[obs & ~mm] = 4
            guardar(f"{OUT}/sentinel1_27dic/comparacion_dic{d_:02d}_VH20_1seco_2ambos_3solo_modelo_4solo_radar.tif", c, gdal.GDT_Byte, 0)
        print(f"dic{d_:02d} VH<{t}", res[f"dic{d_:02d}_VH<{t}"])
json.dump(res, open(OUT + "/sentinel1_27dic/comparacion.json", "w"), indent=1)
