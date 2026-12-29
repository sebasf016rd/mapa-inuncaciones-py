import numpy as np
from osgeo import gdal, osr
gdal.UseExceptions()
RC = "D:/KAO/test/Floods Itapua/crecidas_rios/"; U = RC + "rio_paraguay_completo/v5_hasta27dic/union/profundidad/prof_"
DEM = RC + "rio_paraguay_completo/dem_recortados/dem_zona_oriental_norte_32721.tif"
a = osr.SpatialReference(); a.ImportFromEPSG(4326); a.SetAxisMappingStrategy(0); b = osr.SpatialReference(); b.ImportFromEPSG(32721); T = osr.CoordinateTransformation(a, b)
x0, y0, _ = T.TransformPoint(-57.52, -23.48); x1, y1, _ = T.TransformPoint(-57.38, -23.33)
X0 = np.floor(min(x0, x1) / 30) * 30; Y1 = np.ceil(max(y0, y1) / 30) * 30
B = (X0, np.floor(min(y0, y1) / 30) * 30, np.ceil(max(x0, x1) / 30) * 30, Y1)
F = np.load("concepcion_F.npy")
dem = gdal.Warp("", DEM, format="MEM", outputBounds=B, xRes=30, yRes=30, dstSRS="EPSG:32721", resampleAlg="bilinear").ReadAsArray()
pr = {k: gdal.Warp("", U + k + ".tif", format="MEM", outputBounds=B, xRes=30, yRes=30, dstSRS="EPSG:32721").ReadAsArray() > 0 for k in ("serie_2026-12-24", "record_mas_1m", "record_mas_2m", "record_mas_3m", "record_mas_3p5m")}
def rc(lo, la): x, y, _ = T.TransformPoint(lo, la); return int((Y1 - y) / 30), int((x - X0) / 30)
esq = {"esq. 14 de Mayo y Mcal. Estigarribia": (-57.44371, -23.40856), "esq. 14 de Mayo y Mcal. López": (-57.44371, -23.40941), "centro manzana IPS (nodo OSM)": (-57.44341, -23.40935)}
for n, (lo, la) in esq.items():
    r, c = rc(lo, la); print(f"{n}: DEM {dem[r,c]:.2f}  F {F[r,c]:.2f}  falta {F[r,c]-73.19:+.2f} (agua 24-dic 73,19)")
r, c = rc(-57.4435, -23.4090); w = 5
print(f"DEM en 150 m alrededor: min {dem[r-w:r+w+1,c-w:c+w+1].min():.2f}, mediana {np.median(dem[r-w:r+w+1,c-w:c+w+1]):.2f}; F min {F[r-w:r+w+1,c-w:c+w+1].min():.2f}")
yy, xx = np.mgrid[:dem.shape[0], :dem.shape[1]]
for k, m in pr.items():
    d = np.hypot(yy[m] - r, xx[m] - c).min() * 30; print(f"{k}: celda inundada más cercana a {d:.0f} m")
# perfil hacia el oeste (río) por Mcal. López
print("perfil O->E por lat -23.4094:", " ".join(f"{dem[rc(lo,-23.4094)]:.1f}" for lo in np.arange(-57.456, -57.442, 0.001)))
