# Paso 5b: Sentinel-1 del 19-dic con VV y VH en dB guardados, umbral automático (Otsu) y detección de bosque/bañado
# inundado (doble rebote: VV alto + cociente VV/VH alto), para revisar si −18 dB fijo subestimaba el agua.
import json, os, urllib.request
import numpy as np
from osgeo import gdal, osr
gdal.UseExceptions()
gdal.SetConfigOption("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR"); gdal.SetConfigOption("GDAL_HTTP_MAX_RETRY", "5")
OUT = "05_comparacion_satelite"
r = gdal.Open("01_eje_franja_dem/02_dem_franja_32721.tif"); gt = r.GetGeoTransform(); wkt = r.GetProjection()
W, H = r.RasterXSize, r.RasterYSize; valid = r.ReadAsArray() != -9999
srs = osr.SpatialReference(wkt=wkt); srs.SetAxisMappingStrategy(0)
w84 = osr.SpatialReference(); w84.ImportFromEPSG(4326); w84.SetAxisMappingStrategy(0)
ct = osr.CoordinateTransformation(srs, w84)
cs = [ct.TransformPoint(x, y)[:2] for x in (gt[0], gt[0] + W * 30) for y in (gt[3], gt[3] - H * 30)]
bbox = [min(c[0] for c in cs), min(c[1] for c in cs), max(c[0] for c in cs), max(c[1] for c in cs)]
req = urllib.request.Request("https://planetarycomputer.microsoft.com/api/stac/v1/search", json.dumps(
    {"collections": ["sentinel-1-rtc"], "bbox": bbox, "datetime": "2026-12-19T00:00:00Z/2026-12-19T23:59:59Z", "limit": 20}).encode(),
    {"Content-Type": "application/json"})
items = json.load(urllib.request.urlopen(req, timeout=120))["features"]
tok = json.load(urllib.request.urlopen("https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-1-rtc", timeout=60))["token"]
hrefs = {p: ["/vsicurl/" + i["assets"][p]["href"] + "?" + tok for i in items] for p in ("vv", "vh")}
def mosaico(lst):
    d = gdal.Warp("", lst, format="MEM", dstSRS=wkt, outputBounds=(gt[0], gt[3] - H * 30, gt[0] + W * 30, gt[3]),
                  xRes=30, yRes=30, resampleAlg="average", srcNodata=0, dstNodata=0, outputType=gdal.GDT_Float32, multithread=True)
    a = d.ReadAsArray(); return np.where(a > 0, 10 * np.log10(np.maximum(a, 1e-6)), np.nan).astype(np.float32)
vv = mosaico(hrefs["vv"]); vh = mosaico(hrefs["vh"])
def guardar(fn, a, tipo=gdal.GDT_Float32, nd=-9999):
    o = gdal.GetDriverByName("GTiff").Create(fn, W, H, 1, tipo, ["COMPRESS=DEFLATE", "TILED=YES"])
    o.SetGeoTransform(gt); o.SetProjection(wkt); b = o.GetRasterBand(1); b.SetNoDataValue(nd); b.WriteArray(a); o = None
guardar(OUT + "/10_S1_19dic_VV_dB.tif", np.nan_to_num(vv, nan=-9999)); guardar(OUT + "/11_S1_19dic_VH_dB.tif", np.nan_to_num(vh, nan=-9999))
ok = valid & np.isfinite(vv) & np.isfinite(vh)
perm = gdal.Open("03_superficie_inundacion/02_agua_permanente_JRC_occ50.tif").ReadAsArray() == 1
def otsu(x):
    h, e = np.histogram(x, 256, (-35, 5)); c = (e[:-1] + e[1:]) / 2; w = np.cumsum(h); m = np.cumsum(h * c)
    mt = m[-1]; wb = w; wf = w[-1] - w; ok_ = (wb > 0) & (wf > 0)
    s = np.zeros_like(c); s[ok_] = (mt * wb[ok_] / w[-1] - m[ok_]) ** 2 / (wb[ok_] * wf[ok_]); return float(c[np.argmax(s)])
print("VV dB en agua permanente: p10/50/90", np.round(np.percentile(vv[ok & perm], [10, 50, 90]), 1))
print("VV dB fuera: p10/50/90", np.round(np.percentile(vv[ok & ~perm], [10, 50, 90]), 1))
print("VH dB en agua permanente: p50", np.round(np.percentile(vh[ok & perm], 50), 1), "fuera p50", np.round(np.percentile(vh[ok & ~perm], 50), 1))
tv = otsu(vv[ok]); th = otsu(vh[ok]); print("Otsu VV", tv, "VH", th)
abierta = ok & ((vv < tv) | (vh < th))
# vegetación inundada (doble rebote): VV muy alto respecto de su entorno y VV-VH grande
dif = vv - vh
veg = ok & ~abierta & (vv > np.nanpercentile(vv[ok], 95)) & (dif > np.nanpercentile(dif[ok], 90))
cl = np.zeros((H, W), np.uint8); cl[ok] = 1; cl[abierta] = 2; cl[veg] = 3
guardar(OUT + "/12_S1_19dic_clases_1seco_2agua_abierta_3posible_veg_inundada.tif", cl, gdal.GDT_Byte, 0)
mod = gdal.Open("04_escenarios/profundidad/prof_record_actual_19dic.tif").ReadAsArray() > 0
res = {"umbral_otsu_VV_dB": tv, "umbral_otsu_VH_dB": th, "cubierto_km2": round(ok.sum() * 9e-4, 1)}
for nombre, obs in [("agua_abierta", abierta), ("abierta_mas_veg", abierta | veg)]:
    mm = mod & ok; tp = (obs & mm).sum(); fp = (mm & ~obs).sum(); fn = (obs & ~mm).sum()
    res[nombre] = dict(km2_obs=round(float(obs.sum()) * 9e-4, 1), km2_modelo=round(float(mm.sum()) * 9e-4, 1),
                       km2_obs_conectada_al_modelo=round(float(tp) * 9e-4, 1), CSI=round(tp / max(tp + fp + fn, 1), 3),
                       recall=round(tp / max(tp + fn, 1), 3), precision=round(tp / max(tp + fp, 1), 3))
print(json.dumps(res, indent=1)); json.dump(res, open(OUT + "/comparacion_S1_19dic_otsu.json", "w"), indent=1)
