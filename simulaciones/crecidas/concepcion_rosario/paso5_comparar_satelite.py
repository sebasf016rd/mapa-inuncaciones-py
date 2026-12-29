# Paso 5: agua observada por satélite en la crecida actual (Sentinel-1 RTC de Planetary Computer, radar: ve a través de nubes;
# respaldo Sentinel-2 L2A de earth-search) y comparación con el modelo del día de la pasada.
import json, os, sys, urllib.request, time
import numpy as np
from osgeo import gdal, osr
gdal.UseExceptions()
gdal.SetConfigOption("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR"); gdal.SetConfigOption("GDAL_HTTP_MAX_RETRY", "5")
gdal.SetConfigOption("GDAL_HTTP_RETRY_DELAY", "3")
OUT = "05_comparacion_satelite"; os.makedirs(OUT, exist_ok=True)
DESDE, HASTA = "2026-12-08", "2026-12-20"
r = gdal.Open("01_eje_franja_dem/02_dem_franja_32721.tif"); gt = r.GetGeoTransform(); wkt = r.GetProjection()
W, H = r.RasterXSize, r.RasterYSize; valid = r.ReadAsArray() != -9999
srs = osr.SpatialReference(wkt=wkt); srs.SetAxisMappingStrategy(0)
w84 = osr.SpatialReference(); w84.ImportFromEPSG(4326); w84.SetAxisMappingStrategy(0)
ct = osr.CoordinateTransformation(srs, w84)
cs = [ct.TransformPoint(x, y)[:2] for x in (gt[0], gt[0] + W * 30) for y in (gt[3], gt[3] - H * 30)]
bbox = [min(c[0] for c in cs), min(c[1] for c in cs), max(c[0] for c in cs), max(c[1] for c in cs)]
LOG = open(OUT + "/00_log.txt", "a", encoding="utf-8")
def log(s): print(s, flush=True); LOG.write(s + "\n"); LOG.flush()
def post(url, body):
    req = urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=120))
def leer(href, alg="average"):
    d = gdal.Warp("", "/vsicurl/" + href, format="MEM", dstSRS=wkt, outputBounds=(gt[0], gt[3] - H * 30, gt[0] + W * 30, gt[3]),
                  xRes=30, yRes=30, resampleAlg=alg, dstNodata=0, outputType=gdal.GDT_Float32, multithread=True)
    return d.ReadAsArray()
def guardar(fn, a, nd=255):
    o = gdal.GetDriverByName("GTiff").Create(fn, W, H, 1, gdal.GDT_Byte, ["COMPRESS=DEFLATE", "TILED=YES"])
    o.SetGeoTransform(gt); o.SetProjection(wkt); b = o.GetRasterBand(1); b.SetNoDataValue(nd); b.WriteArray(a); o = None

# ---------- Sentinel-1 RTC
items = post("https://planetarycomputer.microsoft.com/api/stac/v1/search",
             {"collections": ["sentinel-1-rtc"], "bbox": bbox, "datetime": f"{DESDE}T00:00:00Z/{HASTA}T23:59:59Z", "limit": 100})["features"]
log(f"S1 RTC {DESDE}..{HASTA}: {len(items)} escenas " + ", ".join(i["properties"]["datetime"][:10] for i in items))
tok = json.load(urllib.request.urlopen("https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-1-rtc", timeout=60))["token"]
agua = np.full((H, W), 255, np.uint8); fecha_px = np.zeros((H, W), np.uint8)
# de la más vieja a la más nueva: la última pasada sobrescribe
for it in sorted(items, key=lambda i: i["properties"]["datetime"]):
    f = it["properties"]["datetime"][:10]
    try:
        vv = leer(it["assets"]["vv"]["href"] + "?" + tok)
    except Exception as e:
        log(f"  {it['id']}: error {e}"); continue
    ok = valid & (vv > 0)
    if ok.sum() < 10000: continue
    db = 10 * np.log10(np.where(ok, vv, 1))
    agua[ok] = (db[ok] < -18).astype(np.uint8)  # agua abierta: retrodispersión baja
    fecha_px[ok] = int(f[-2:])
    log(f"  {it['id']} {f}: cubre {ok.sum()*9e-4:.0f} km2, agua {(ok & (db < -18)).sum()*9e-4:.0f} km2")
guardar(OUT + "/01_agua_sentinel1_VV_menos18dB.tif", agua)
guardar(OUT + "/02_dia_de_pasada_sentinel1.tif", fecha_px, 0)

# ---------- comparación con el modelo del día de la pasada (por celda)
cub = agua != 255
res = []
for dia in sorted(set(np.unique(fecha_px[cub])) - {0}):
    sel = cub & (fecha_px == dia)
    p = gdal.Open(f"04_escenarios/profundidad/prof_serie_2026-12-{dia:02d}.tif").ReadAsArray() > 0 if dia <= 19 else \
        gdal.Open("04_escenarios/profundidad/prof_record_actual_19dic.tif").ReadAsArray() > 0
    obs = (agua == 1) & sel; mod = p & sel
    tp = (obs & mod).sum(); fp = (mod & ~obs).sum(); fn = (obs & ~mod).sum()
    res.append(dict(dia=int(dia), km2_obs=round(obs.sum() * 9e-4, 1), km2_modelo=round(mod.sum() * 9e-4, 1),
                    acierto_km2=round(tp * 9e-4, 1), solo_modelo_km2=round(fp * 9e-4, 1), solo_satelite_km2=round(fn * 9e-4, 1),
                    CSI=round(tp / max(tp + fp + fn, 1), 3), recall=round(tp / max(tp + fn, 1), 3), precision=round(tp / max(tp + fp, 1), 3)))
    log(str(res[-1]))
    comp = np.full((H, W), 0, np.uint8); comp[sel] = 1  # 1 seco en ambos
    comp[obs & mod] = 2; comp[mod & ~obs] = 3; comp[obs & ~mod] = 4
    guardar(f"{OUT}/03_comparacion_dic{dia:02d}_1seco_2ambos_3solo_modelo_4solo_satelite.tif", comp, 0)
json.dump(res, open(OUT + "/comparacion_modelo_vs_sentinel1.json", "w"), indent=1)
