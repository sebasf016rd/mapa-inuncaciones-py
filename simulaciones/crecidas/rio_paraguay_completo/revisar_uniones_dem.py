# Revisa escalones entre los DEM recortados (zona_chaco / zona_oriental_norte / zona_oriental_sur) donde se tocan o solapan
import numpy as np
from osgeo import gdal
gdal.UseExceptions()
D = "dem_recortados/"
F = {"chaco": D + "dem_zona_chaco_4326.tif", "or_norte": D + "dem_zona_oriental_norte_32721.tif", "or_sur": D + "dem_zona_oriental_sur_32721.tif"}
def leer(fn, b, res=30):
    d = gdal.Warp("", fn, format="MEM", dstSRS="EPSG:32721", outputBounds=b, xRes=res, yRes=res, srcNodata=-9999, dstNodata=-9999, resampleAlg="bilinear")
    a = d.ReadAsArray().astype(np.float32); a[a == -9999] = np.nan; return a
def comparar(n1, n2, b, nombre):
    a = leer(F[n1], b); c = leer(F[n2], b)
    both = np.isfinite(a) & np.isfinite(c)
    print(f"\n{nombre}: celdas solapadas {both.sum()}")
    if both.sum() > 100:
        d = (a - c)[both]; print("  diferencia", n1, "-", n2, "mediana", round(float(np.median(d)), 2), "p5/p95", np.round(np.percentile(d, [5, 95]), 2))
    # escalón a través de la unión: celdas de uno pegadas a celdas del otro (sin solape)
    import cv2
    ma = np.isfinite(a) & ~np.isfinite(c); mc = np.isfinite(c) & ~np.isfinite(a)
    k = np.ones((3, 3), np.uint8)
    ba = ma & cv2.dilate(mc.astype(np.uint8), k).astype(bool); bc = mc & cv2.dilate(ma.astype(np.uint8), k).astype(bool)
    if ba.sum() > 50 and bc.sum() > 50:
        # mediana local de cada lado de la unión en ventanas de 3 km
        A = np.where(ba, a, np.nan); Cc = np.where(bc, c, np.nan)
        H, W = a.shape; s = 100; difs = []
        for i in range(0, H - s, s):
            for j in range(0, W - s, s):
                x = A[i:i + s, j:j + s]; y = Cc[i:i + s, j:j + s]
                if np.isfinite(x).sum() > 10 and np.isfinite(y).sum() > 10: difs.append(np.nanmedian(x) - np.nanmedian(y))
        if difs: print("  escalón en la línea de unión (", len(difs), "ventanas de 3 km): mediana", round(float(np.median(difs)), 2), "p5/p95", np.round(np.percentile(difs, [5, 95]), 2))
    else: print("  sin línea de unión directa en esta ventana (celdas pegadas:", ba.sum(), bc.sum(), ")")
# Chaco vs oriental norte: alrededor de 22°S (Alto Paraguay / Puerto Casado) y del río
comparar("chaco", "or_norte", (330000, 7520000, 450000, 7600000), "Chaco vs oriental_norte (21,6–22,4°S)")
comparar("chaco", "or_norte", (300000, 7260000, 420000, 7340000), "Chaco vs oriental_norte (Bajo Chaco ~24,3°S, borde este del DEM Chaco)")
comparar("or_norte", "or_sur", (390000, 7180000, 470000, 7240000), "oriental_norte vs oriental_sur (zona Asunción ~25,1°S)")
