# Verificación v5 (Copernicus) vs v6 (FABDEM) vs v6b (híbrido): control de Concepción (~500 m tierra adentro el 27-dic, sólo Concepción),
# puntos de reportes, Asunción (radio 700 m), Pilar, Alberdi.
import numpy as np
from osgeo import gdal, osr
gdal.UseExceptions()
RC = "D:/KAO/test/Floods Itapua/crecidas_rios/"
V = {"v5": (RC + "rio_paraguay_completo/v5_hasta27dic/union/profundidad/prof_", RC + "rio_paraguay_completo/dem_recortados/dem_zona_oriental_{}_32721.tif"),
     "v6": (RC + "rio_paraguay_completo/v6_fabdem/union/profundidad/prof_", RC + "fabdem/dem_recortados_fabdem/dem_zona_oriental_{}_32721_fabdem.tif"),
     "v6b": (RC + "rio_paraguay_completo/v6b_hibrida/union/profundidad/prof_", RC + "v6b_hibrida/dem_recortados_hibrido/dem_zona_oriental_{}_32721_hibrido.tif")}
JRC = "D:/KAO/test/Floods Itapua/datos_JRC_GSW/occurrence_60W_20Sv1_4_2021.tif"
a = osr.SpatialReference(); a.ImportFromEPSG(4326); a.SetAxisMappingStrategy(0); b = osr.SpatialReference(); b.ImportFromEPSG(32721); T = osr.CoordinateTransformation(a, b)
def caja(lo0, la0, lo1, la1):
    x0, y0, _ = T.TransformPoint(lo0, la0); x1, y1, _ = T.TransformPoint(lo1, la1)
    return (np.floor(min(x0, x1) / 30) * 30, np.floor(min(y0, y1) / 30) * 30, np.ceil(max(x0, x1) / 30) * 30, np.ceil(max(y0, y1) / 30) * 30)
def w(f, B, alg="near"): return gdal.Warp("", f, format="MEM", outputBounds=B, xRes=30, yRes=30, dstSRS="EPSG:32721", resampleAlg=alg).ReadAsArray().astype(float)
def rc(B, lo, la): x, y, _ = T.TransformPoint(lo, la); return int((B[3] - y) / 30), int((x - B[0]) / 30)
ESC = ["serie_2026-12-27", "record", "record_mas_1m", "record_mas_2m", "record_mas_3m", "record_mas_3p5m"]
# ---- Concepción
B = caja(-57.48, -23.44, -57.40, -23.38); occ = w(JRC, B); perm = (occ >= 50) & (occ <= 100)
print("=== Concepción: penetración del agua desde la costa urbana (m), mediana de 15 transectos; control ≈500 m el 27-dic")
for v, (U, D) in V.items():
    P = {k: w(U + k + ".tif", B) > 0 for k in ESC}; dem = w(D.format("norte"), B, "bilinear"); pen = {k: [] for k in ESC}; d500 = []
    for lat in np.arange(-23.395, -23.4301, -0.0025):
        r, c0 = rc(B, -57.47, lat); cs = np.where(perm[r, c0:c0 + 150])[0]; s = c0 + cs.max()
        for k in ESC:
            f = P[k][r, s + 1:]; pen[k].append((np.argmax(~f) if (~f).any() else f.size) * 30)
        d500.append(dem[r, s + 17])
    print(f"{v}: " + " | ".join(f"{k.replace('serie_2026-12-','')}: {int(np.median(pen[k]))}" for k in ESC) + f" | DEM a 500 m: {np.median(d500):.1f} (agua 27-dic 73,12)")
    print(f"     27-dic por transecto: {pen['serie_2026-12-27']}")
PTS = {"Concepción": [("San Antonio", -57.44623, -23.4226), ("Fátima", -57.43607, -23.42281), ("San José Obrero", -57.44983, -23.39524),
                      ("Jardín de Europa", -57.42436, -23.41699), ("IPS esq. 14 de Mayo/Estigarribia", -57.44371, -23.40856), ("IPS centro manzana", -57.44341, -23.40935), ("Centro (Itacurubí)", -57.43509, -23.40831)],
       "Pilar": [("Puerto Pilar", -58.31978, -26.8678), ("Centro Pilar", -58.3030, -26.8600)], "Alberdi": [("Centro Alberdi", -58.1330, -26.1890)],
       "Asunción": [("Tablada Nueva", -57.60016, -25.25724), ("Chacarita", -57.62217, -25.28225), ("Tacumbú", -57.65287, -25.29962)]}
print("\n=== Puntos: DEM y profundidad el 27-dic (m) [v5 | v6 | v6b]")
for zona, L in PTS.items():
    lo = [p[1] for p in L]; la = [p[2] for p in L]; B = caja(min(lo) - .02, min(la) - .02, max(lo) + .02, max(la) + .02)
    nd = "norte" if zona == "Concepción" else "sur"
    R = {v: (w(U + "serie_2026-12-27.tif", B), w(D.format(nd), B, "bilinear"), w(U + "record_mas_1m.tif", B)) for v, (U, D) in V.items()}
    for n, lo_, la_ in L:
        r, c = rc(B, lo_, la_); s = []
        for v in V:
            p, d, p1 = R[v]; pp = p[r, c]; k = 23
            rad = p[r - k:r + k + 1, c - k:c + k + 1] > 0
            s.append(f"{v}: DEM {d[r,c]:.2f}, prof {pp:.2f}" if pp > 0 else f"{v}: DEM {d[r,c]:.2f}, seco") 
            if zona == "Asunción": s[-1] += f", {100*rad.mean():.0f}% inundado en 700 m"
        print(f"{zona} – {n}: " + " | ".join(s))
