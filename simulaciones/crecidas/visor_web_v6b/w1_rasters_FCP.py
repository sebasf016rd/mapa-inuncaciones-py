# Visor web, paso 1: rásters globales F (cota de desborde), C (km del eje global) y P (cauce permanente), EPSG:32721 a 30 m.
# Por tramo, sobre su propia grilla (area_calculo.tif de la simulación):
#   DEM igual que en la simulación (dem_recortados, bilineal); semillas = eje dilatado 7×7 dentro del área de cálculo;
#   F = relleno desde las semillas (reconstrucción morfológica por erosión = cota de paso mínima: max(DEM, paso más bajo)),
#   bloqueado fuera del área de cálculo; C = km global del punto del eje más cercano.
# Tramos v6b (29-dic): río Paraguay v6b_hibrida (norte, centro, sur; km 0–1232), Paraná T1_v6b_hibrida (1300 + km), T2_v5b_hibrida (1600 + km).
# DEM = el híbrido de la simulación v6b (v6b_hibrida/dem_recortados_hibrido).
# Para que una superficie con pendiente no inunde por caminos que pasan por zonas más bajas del río, el relleno se hace sobre
# el exceso del terreno respecto de una superficie de referencia (la del escenario REF de niveles.json):
#   F = S_ref(C) + paso mínimo de (DEM − S_ref).  Es exacto para REF y para subidas parejas respecto de REF.
# En la zona de la confluencia, donde se pisan el tramo sur del Paraguay y el T1, queda el T1 (son celdas más cercanas al Paraná).
import json, sys, time
import numpy as np, cv2
from osgeo import gdal, ogr
from skimage.morphology import reconstruction
gdal.UseExceptions(); ogr.UseExceptions()
RC = "D:/KAO/test/Floods Itapua/crecidas_rios/"; OUT = RC + "web_v6b/rasters/"
import os; os.makedirs(OUT, exist_ok=True)
DEMS = [RC + "v6b_hibrida/dem_recortados_hibrido/" + f for f in ("dem_zona_chaco_4326_hibrido.tif", "dem_zona_oriental_sur_32721_hibrido.tif", "dem_zona_oriental_norte_32721_hibrido.tif")]
def eje(gpkg, capa):
    ds = ogr.Open(gpkg); l = ds.GetLayerByName(capa); f = l.GetNextFeature(); g = f.GetGeometryRef()
    P = np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())]); cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
    s = np.arange(0, cum[-1], 10.0); return np.interp(s, cum, P[:, 0]), np.interp(s, cum, P[:, 1]), s / 1000
EPY = eje(RC + "rio_paraguay_completo/01_eje/eje_rio_paraguay_completo.gpkg", "eje")
ET1 = eje(RC + "rio_parana/01_ejes/ejes_rio_parana.gpkg", "eje_T1"); ET2 = eje(RC + "rio_parana/01_ejes/ejes_rio_parana.gpkg", "eje_T2")
TRAMOS = [("py_norte", RC + "rio_paraguay_completo/v6b_hibrida/norte", EPY, 0.0), ("py_centro", RC + "rio_paraguay_completo/v6b_hibrida/centro_concepcion_rosario", EPY, 0.0),
          ("py_sur", RC + "rio_paraguay_completo/v6b_hibrida/sur", EPY, 0.0), ("T1", RC + "rio_parana/T1_v6b_hibrida", ET1, 1300.0),
          ("T2", RC + "rio_parana/T2_v5b_hibrida", ET2, 1600.0)]
# grilla global
caja = []
for _, d, _, _ in TRAMOS:
    a = gdal.Open(d + "/area_calculo.tif"); gt = a.GetGeoTransform(); caja.append((gt[0], gt[3] + a.RasterYSize * gt[5], gt[0] + a.RasterXSize * 30, gt[3]))
X0 = min(c[0] for c in caja); Y0 = min(c[1] for c in caja); X1 = max(c[2] for c in caja); Y1 = max(c[3] for c in caja)
NW, NH = int(round((X1 - X0) / 30)), int(round((Y1 - Y0) / 30)); print("grilla global", NW, NH, flush=True)
def crear(n, tipo, nd):
    o = gdal.GetDriverByName("GTiff").Create(OUT + n, NW, NH, 1, tipo, ["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=YES", "PREDICTOR=" + ("3" if tipo == gdal.GDT_Float32 else "2")])
    o.SetGeoTransform((X0, 30, 0, Y1, 0, -30)); o.SetProjection(gdal.Open(TRAMOS[0][1] + "/area_calculo.tif").GetProjection())
    b = o.GetRasterBand(1); b.SetNoDataValue(nd); b.Fill(nd); return o
GF, GC, GP = crear("F.tif", gdal.GDT_Float32, -9999), crear("C.tif", gdal.GDT_Float32, -9999), crear("P.tif", gdal.GDT_Byte, 255)
BIG = np.float32(9999)
REF = sys.argv[1] if len(sys.argv) > 1 else "2026-12-27"
NIV = json.load(open(RC + "web_v6b/datos/niveles.json", encoding="utf-8"))
SREF = np.cumsum(next(e for e in NIV["escenarios"] if e["id"] == REF)["wse"]).astype(np.float32) / 100; print("referencia", REF)
for nom, d, (xs, ys, ks), off in TRAMOS:
    t0 = time.time()
    a = gdal.Open(d + "/area_calculo.tif"); gt = a.GetGeoTransform(); area = a.ReadAsArray() == 1
    perm = gdal.Open(d + "/agua_permanente.tif").ReadAsArray() == 1
    r_, c_ = np.nonzero(area); r0, r1, c0, c1 = max(r_.min() - 70, 0), min(r_.max() + 71, area.shape[0]), max(c_.min() - 70, 0), min(c_.max() + 71, area.shape[1])
    area = area[r0:r1, c0:c1]; perm = perm[r0:r1, c0:c1] & area; H, W = area.shape
    ox, oy = gt[0] + c0 * 30, gt[3] - r0 * 30
    dem = gdal.Warp("", DEMS, format="MEM", dstSRS="EPSG:32721", outputBounds=(ox, oy - H * 30, ox + W * 30, oy), xRes=30, yRes=30,
                    srcNodata=-9999, dstNodata=-9999, resampleAlg="bilinear", multithread=True).ReadAsArray().astype(np.float32)
    col = ((xs - ox) / 30).astype(int); row = ((oy - ys) / 30).astype(int); ok = (col >= 0) & (col < W) & (row >= 0) & (row < H)
    E = np.zeros((H, W), np.uint8); E[row[ok], col[ok]] = 1
    idx = np.zeros((H, W), np.int64); idx[row[ok], col[ok]] = np.nonzero(ok)[0]
    _, lab = cv2.distanceTransformWithLabels(np.where(E == 1, 0, 255).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    lut = np.zeros(lab.max() + 1, np.int64); lut[lab[E == 1]] = idx[E == 1]; C = (ks[lut[lab]] + off).astype(np.float32); del lab, idx
    sem = cv2.dilate(E, np.ones((7, 7), np.uint8)).astype(bool) & area
    sr = SREF[np.clip(np.round(C / 0.5).astype(int), 0, len(SREF) - 1)]
    mask = np.where(area, dem - sr, BIG).astype(np.float32); marker = np.where(sem, mask, BIG).astype(np.float32)
    F = reconstruction(marker, mask, method="erosion").astype(np.float32); del marker, mask
    F = np.where(F < BIG - 1, F + sr, BIG).astype(np.float32)
    ok2 = area & (F < BIG - 1)
    # pegar en la grilla global
    gx, gy = int(round((ox - X0) / 30)), int(round((Y1 - oy) / 30))
    for G, arr, nd in ((GF, F, -9999), (GC, C, -9999), (GP, perm.astype(np.uint8), 255)):
        b = G.GetRasterBand(1); cur = b.ReadAsArray(gx, gy, W, H)
        cur = np.where(ok2, arr, cur).astype(cur.dtype); b.WriteArray(cur, gx, gy)
    print(f"{nom}: {W}×{H}, {ok2.sum() * 9e-4:.0f} km² con F, {time.time() - t0:.0f} s", flush=True)
    del F, C, dem, area, perm
GF = GC = GP = None
json.dump(dict(X0=X0, Y1=Y1, NW=NW, NH=NH), open(OUT + "grilla.json", "w"))
