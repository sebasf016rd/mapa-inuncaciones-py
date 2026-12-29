# Diagnóstico: DEM, cota de desborde F (priority-flood desde agua permanente JRC>=50), cota del agua y profundidad modelada
import sys, json, heapq, numpy as np
from osgeo import gdal, osr
gdal.UseExceptions()
RC = "D:/KAO/test/Floods Itapua/crecidas_rios/"
U = RC + "rio_paraguay_completo/v5_hasta27dic/union/profundidad/"
DEMS = [RC + "rio_paraguay_completo/dem_recortados/" + f for f in ("dem_zona_chaco_4326.tif", "dem_zona_oriental_sur_32721.tif", "dem_zona_oriental_norte_32721.tif")]
JRC = "D:/KAO/test/Floods Itapua/datos_JRC_GSW/occurrence_60W_20Sv1_4_2021.tif"
nombre, z_agua, Lbox = sys.argv[1], float(sys.argv[2]), json.loads(sys.argv[3])  # bbox lon0,lat0,lon1,lat1
pts = json.loads(sys.argv[4]); extra = sys.argv[5:]  # extra DEMs etiqueta=ruta

s4326 = osr.SpatialReference(); s4326.ImportFromEPSG(4326); s4326.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
s327 = osr.SpatialReference(); s327.ImportFromEPSG(32721); T = osr.CoordinateTransformation(s4326, s327)
x0, y0, _ = T.TransformPoint(Lbox[0], Lbox[1]); x1, y1, _ = T.TransformPoint(Lbox[2], Lbox[3])
B = (np.floor(min(x0, x1) / 30) * 30, np.floor(min(y0, y1) / 30) * 30, np.ceil(max(x0, x1) / 30) * 30, np.ceil(max(y0, y1) / 30) * 30)
def warp(src, alg="bilinear", nd=-9999):
    d = gdal.Warp("", src, format="MEM", dstSRS="EPSG:32721", outputBounds=B, xRes=30, yRes=30, dstNodata=nd, resampleAlg=alg)
    return d.ReadAsArray().astype(np.float32), d.GetGeoTransform()
dem, gt = warp(DEMS, nd=-9999); dem[dem == -9999] = np.nan
occ, _ = warp(JRC, "near", 255)
perm = (occ >= 50) & (occ != 255)
H, W = dem.shape
# priority flood: F = cota mínima de agua que conecta la celda con el agua permanente
F = np.full(dem.shape, np.inf, np.float32); hq = []
for r, c in zip(*np.where(perm & ~np.isnan(dem))): F[r, c] = dem[r, c]; hq.append((float(dem[r, c]), r, c))
heapq.heapify(hq)
while hq:
    f, r, c = heapq.heappop(hq)
    if f > F[r, c]: continue
    for dr, dc in ((1,0),(-1,0),(0,1),(0,-1),(1,1),(1,-1),(-1,1),(-1,-1)):
        rr, cc = r+dr, c+dc
        if 0 <= rr < H and 0 <= cc < W and not np.isnan(dem[rr, cc]):
            nf = max(f, dem[rr, cc])
            if nf < F[rr, cc]: F[rr, cc] = nf; heapq.heappush(hq, (nf, rr, cc))
pr = {k: warp(U + f"prof_{k}.tif", "near", -9999)[0] for k in ("serie_2026-12-27", "record", "record_mas_1m", "record_mas_2m", "record_mas_3m")}
ex = {e.split("=")[0]: warp(e.split("=", 1)[1])[0] for e in extra}
def ij(lon, lat):
    x, y, _ = T.TransformPoint(lon, lat); return int((gt[3] - y) / 30), int((x - gt[0]) / 30)
def med(a, r, c, k=1):
    w = a[max(0,r-k):r+k+1, max(0,c-k):c+k+1].astype(float); w = w[np.isfinite(w) & (w > -9000)]; return np.median(w) if w.size else np.nan
print(f"### {nombre}: cota del agua 27-dic = {z_agua:.2f} m (EGM2008)")
hdr = "punto | DEM Cop30 | " + " | ".join(f"DEM {k}" for k in ex) + " | F desborde | agua-F | prof 27dic | rec | +1 | +2 | +3"
print(hdr)
for n, lon, lat in pts:
    r, c = ij(lon, lat)
    v = [med(dem, r, c)] + [med(ex[k], r, c) for k in ex] + [med(F, r, c)]
    p = [pr[k][r, c] for k in pr]; p = ["-" if x <= 0 or x == -9999 else f"{x:.2f}" for x in p]
    print(f"{n} | " + " | ".join(f"{x:.2f}" for x in v) + f" | {z_agua - v[-1]:+.2f} | " + " | ".join(p))
# urbano: diferencia DEM-ex en celdas del bbox
for k in ex:
    d = dem - ex[k]; m = np.isfinite(d) & ~perm & (ex[k] > -9000)
    print(f"Cop30 - {k} (bbox, fuera de agua perm.): media {np.nanmean(d[m]):.2f} m, mediana {np.nanmedian(d[m]):.2f}, p90 {np.nanpercentile(d[m],90):.2f}")
# sesgo en agua permanente: DEM sobre agua
w = dem[perm]; print(f"DEM sobre agua permanente: mediana {np.nanmedian(w):.2f}, p10 {np.nanpercentile(w,10):.2f}, p90 {np.nanpercentile(w,90):.2f}")
if ex:
    for k in ex: w = ex[k][perm]; w = w[w > -9000]; print(f"{k} sobre agua permanente: mediana {np.median(w):.2f}")
np.save(sys.argv[1] + "_F.npy", F)
for k in ("serie_2026-12-27", "record_mas_3m"):
    m = (pr[k] > 0) & ~perm; print(f"área inundada fuera cauce en bbox, {k}: {m.sum()*0.0009:.2f} km²; celdas con F<agua: {((F < z_agua) & ~perm).sum()*0.0009:.2f} km²")
# transecto
if "TRANSECTO" in json.dumps(pts) or True:
    pass
