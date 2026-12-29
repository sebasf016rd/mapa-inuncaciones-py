# v6b (28-dic): T1v6b / T2v5b con DEM híbrido. Uso: python paso3_simular_v6b.py T1v6b|T2v5b
# v6 (28-dic): T1v6 / T2v5 = T1v5 / T2v4 con DEM FABDEM. Uso: python paso3_simular_v6.py T1v6|T2v5
# Paso 3: simulación del río Paraná (mismo método v2 que el río Paraguay completo), por tramo y por ventanas.
# T1 = aguas abajo de Yacyretá (Aña Cuá/Ayolas) hasta pasar la confluencia; T2 = aguas abajo de Itaipú hasta Itacuá.
# Área de cálculo: 25 km a cada lado (se amplía sólo en los tramos de 10 km donde el agua toca el borde), puntas rectas,
# terreno ≤ crecida más alta simulada (récord + 2 m) + 5 m. Inundado = DEM < superficie y conectado al cauce.
# Sólo hay DEM del lado paraguayo (recortes de Sebastian). Los embalses quedan fuera (los ejes empiezan aguas abajo de las represas).
# v5 (27-dic-2026): T1v5 / T2v4 = serie 1–27 dic + récord nuevo…+4 m; ancho ampliable hasta 100 km.
# Uso: python paso3_simular_v5.py T1v5|T2v4
import os, sys, csv, json, time, importlib
import numpy as np, cv2
from osgeo import gdal, ogr
gdal.UseExceptions(); ogr.UseExceptions()
T0 = time.time()
BASE = r"D:/KAO/test/Floods Itapua"; RC = BASE + "/crecidas_rios/"
TR = sys.argv[1]
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
SUP = importlib.import_module("superficie_" + TR)
ESC = [(e["clave"], e["clave"], e, e.get("obs", 0)) for e in SUP.ESC]
superficie = SUP.superficie; LARGO = SUP.LARGO
carpeta = {"T1": "rio_parana/T1_yacyreta_confluencia", "T1v2": "rio_parana/T1_yacyreta_confluencia_v2", "T1v3": "rio_parana/T1_yacyreta_confluencia_v3", "T2": "rio_parana/T2_itaipu_itacua", "T2v2": "rio_parana/T2_itaipu_itacua_v2", "T1v5": "rio_parana/T1_v5_serie27dic", "T2v4": "rio_parana/T2_v4_serie27dic", "T1v6": "rio_parana/T1_v6_fabdem", "T2v5": "rio_parana/T2_v5_fabdem", "T1v6b": "rio_parana/T1_v6b_hibrida", "T2v5b": "rio_parana/T2_v5b_hibrida"}[TR]; K0, K1 = 0.0, LARGO
OUT = RC + carpeta; os.makedirs(OUT + "/profundidad", exist_ok=True); os.makedirs(OUT + "/ventanas", exist_ok=True)
LOG = open(OUT + "/00_log.txt", "a", encoding="utf-8")
def log(s): print(s, flush=True); LOG.write(s + "\n"); LOG.flush()
MAX = ESC[-1][2]

# ---------- eje
ds = ogr.Open("01_ejes/ejes_rio_parana.gpkg"); lyr = ds.GetLayerByName("eje_" + TR[:2]); feat = lyr.GetNextFeature(); g = feat.GetGeometryRef()
P = np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())]); cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
S_ = np.arange(0, cum[-1], 10.0); XS = np.interp(S_, cum, P[:, 0]); YS = np.interp(S_, cum, P[:, 1]); TX = np.gradient(XS); TY = np.gradient(YS)
KMS = S_ / 1000
PY_XY = None
if TR.startswith("T1"):
    dpy_ = ogr.Open(RC + "rio_paraguay_completo/01_eje/eje_rio_paraguay_completo.gpkg"); lpy_ = dpy_.GetLayerByName("eje"); fpy_ = lpy_.GetNextFeature(); gpy_ = fpy_.GetGeometryRef()
    Q = np.array([gpy_.GetPoint_2D(i) for i in range(gpy_.GetPointCount())]); cq = np.r_[0, np.cumsum(np.hypot(*np.diff(Q, axis=0).T))]
    sq = np.arange(cq[-1] - 300000, cq[-1], 10.0); PY_XY = np.c_[np.interp(sq, cq, Q[:, 0]), np.interp(sq, cq, Q[:, 1])]
DEMS = [RC + "v6b_hibrida/dem_recortados_hibrido/" + f.replace(".tif", "_hibrido.tif") for f in
        ("dem_zona_chaco_4326.tif", "dem_zona_oriental_sur_32721.tif", "dem_zona_oriental_norte_32721.tif")]  # el último gana
JRC = BASE + "/datos_JRC_GSW/occurrence_60W_20Sv1_4_2021.tif"
VENT = 120.0; SOL = 40.0; ANCHO0 = 25.0; AMAX = 100.0
nb = int(np.ceil(LARGO / 10)); ancho = np.full(nb, ANCHO0)   # ancho por bin de 10 km de eje (ambas márgenes)
if os.path.exists(OUT + "/anchos_por_km.json"):
    for k, v in json.load(open(OUT + "/anchos_por_km.json")).items(): ancho[int(k)] = v

def ventana(a0, a1, ancho, guardar=True):
    """procesa núcleo [a0,a1) de km de eje, con solape SOL para conectividad"""
    b0, b1 = max(0, a0 - SOL), min(LARGO, a1 + SOL)
    sel = (KMS >= b0) & (KMS <= b1); xs, ys = XS[sel], YS[sel]
    W_ = ancho[int(b0 // 10):int(np.ceil(b1 / 10)) + 1].max() + 2
    bx0, bx1 = xs.min() - W_ * 1000, xs.max() + W_ * 1000; by0, by1 = ys.min() - W_ * 1000, ys.max() + W_ * 1000
    bx0, by0 = np.floor(bx0 / 30) * 30, np.floor(by0 / 30) * 30; bx1, by1 = np.ceil(bx1 / 30) * 30, np.ceil(by1 / 30) * 30
    d = gdal.Warp("", DEMS, format="MEM", dstSRS="EPSG:32721", outputBounds=(bx0, by0, bx1, by1), xRes=30, yRes=30,
                  srcNodata=-9999, dstNodata=-9999, resampleAlg="bilinear", multithread=True, warpOptions=["NUM_THREADS=ALL_CPUS"])
    dem = d.ReadAsArray().astype(np.float32); H, W = dem.shape; gt = d.GetGeoTransform(); prj = d.GetProjection()
    valid = dem != -9999
    col = ((xs - gt[0]) / 30).astype(int); row = ((ys - gt[3]) / -30).astype(int); ok = (col >= 0) & (col < W) & (row >= 0) & (row < H)
    idx_glob = np.where(sel)[0][ok]
    eje = np.zeros((H, W), np.uint8); eje[row[ok], col[ok]] = 1
    idx = np.zeros((H, W), np.int64); idx[row[ok], col[ok]] = idx_glob
    dist, lab = cv2.distanceTransformWithLabels(np.where(eje == 1, 0, 255).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    lut = np.zeros(lab.max() + 1, np.int64); lut[lab[eje == 1]] = idx[eje == 1]; k = lut[lab]; del lab, idx
    dkm = dist * 0.03; del dist
    kmc = KMS[k].astype(np.float32)
    X = gt[0] + (np.arange(W) + .5) * 30; Y = gt[3] - (np.arange(H) + .5) * 30
    oriental = (TX[k] * (Y[:, None] - YS[k]) - TY[k] * (X[None, :] - XS[k])) >= 0; del k
    interior = (kmc > 0.05) & (kmc < LARGO - 0.05)
    if PY_XY is not None:   # T1: las celdas más cercanas al eje del río Paraguay que al del Paraná quedan para el río Paraguay (union)
        cpy = ((PY_XY[:, 0] - gt[0]) / 30).astype(int); rpy_ = ((PY_XY[:, 1] - gt[3]) / -30).astype(int)
        okp = (cpy >= 0) & (cpy < W) & (rpy_ >= 0) & (rpy_ < H)
        if okp.any():
            ejp = np.full((H, W), 255, np.uint8); ejp[rpy_[okp], cpy[okp]] = 0
            dpy = cv2.distanceTransform(ejp, cv2.DIST_L2, 5) * 0.03
            interior &= dkm <= dpy; del dpy
    lim = ancho[np.minimum((kmc // 10).astype(int), nb - 1)]
    lim_dist = valid & interior & (dkm <= lim)
    kk, zz = superficie(MAX); Smax = np.interp(kmc, kk, zz).astype(np.float32)
    calc = lim_dist & (dem <= Smax + 5.0)
    semilla = cv2.dilate(eje, np.ones((7, 7), np.uint8)).astype(bool) & calc
    borde = calc & (dkm > lim - 0.1)
    nucleo = (kmc >= a0) & (kmc < a1)
    jrc = gdal.Warp("", JRC, format="MEM", dstSRS=prj, outputBounds=(bx0, by0, bx1, by1), xRes=30, yRes=30, resampleAlg="near")
    occ = jrc.ReadAsArray(); perm = valid & (occ >= 50) & (occ <= 100); del occ
    filas = {}; toca_bins = np.zeros(nb, np.int64)
    for clave, et, niv, nobs in (ESC if guardar else ESC[-1:]):
        kk, zz = superficie(niv); S = np.interp(kmc, kk, zz).astype(np.float32)
        bajo = calc & (dem < S)
        n, cc = cv2.connectedComponents(bajo.astype(np.uint8), connectivity=8)
        ids = np.unique(cc[semilla & bajo]); ids = ids[ids > 0]; m = np.isin(cc, ids); del cc
        mn = m & nucleo
        if clave == ESC[-1][0]:
            tb = (kmc[mn & borde] // 10).astype(int); np.add.at(toca_bins, np.minimum(tb, nb - 1), 1)
        prof = np.where(mn, S - dem, -9999).astype(np.float32)
        filas[clave] = dict(area_km2=float(mn.sum()) * 9e-4, fuera_perm_km2=float((mn & ~perm).sum()) * 9e-4,
                            oriental_km2=float((mn & oriental & ~perm).sum()) * 9e-4, chaco_km2=float((mn & ~oriental & ~perm).sum()) * 9e-4,
                            borde_celdas=int((mn & borde).sum()), prof_sum=float(prof[mn].sum()), n=int(mn.sum()))
        if guardar:
            ys_, xs_ = np.nonzero(nucleo & valid)
            if len(ys_):
                r0, r1, c0, c1 = ys_.min(), ys_.max() + 1, xs_.min(), xs_.max() + 1
                fn = f"{OUT}/ventanas/{clave}__{int(a0):04d}.tif"
                o = gdal.GetDriverByName("GTiff").Create(fn, int(c1 - c0), int(r1 - r0), 1, gdal.GDT_Float32, ["COMPRESS=DEFLATE", "TILED=YES", "PREDICTOR=3"])
                o.SetGeoTransform((gt[0] + c0 * 30, 30, 0, gt[3] - r0 * 30, 0, -30)); o.SetProjection(prj)
                b = o.GetRasterBand(1); b.SetNoDataValue(-9999); b.WriteArray(prof[r0:r1, c0:c1]); o = None
    if guardar:
        ys_, xs_ = np.nonzero(nucleo & valid)
        if len(ys_):
            r0, r1, c0, c1 = ys_.min(), ys_.max() + 1, xs_.min(), xs_.max() + 1
            for nom, arr in [("area_calculo", (calc & nucleo).astype(np.uint8)), ("agua_permanente", (perm & nucleo).astype(np.uint8))]:
                o = gdal.GetDriverByName("GTiff").Create(f"{OUT}/ventanas/{nom}__{int(a0):04d}.tif", int(c1 - c0), int(r1 - r0), 1, gdal.GDT_Byte, ["COMPRESS=DEFLATE", "TILED=YES"])
                o.SetGeoTransform((gt[0] + c0 * 30, 30, 0, gt[3] - r0 * 30, 0, -30)); o.SetProjection(prj)
                b = o.GetRasterBand(1); b.SetNoDataValue(0); b.WriteArray(arr[r0:r1, c0:c1]); o = None
    return filas, toca_bins, int((calc & nucleo).sum()), int((valid & nucleo).sum())

log(f"\n# tramo {TR} km {K0:.1f}–{K1:.1f}  " + SUP.DESCRIPCION)
cortes = list(np.arange(K0, K1, VENT)) + [K1]
TOCA_FIN = np.zeros(nb, np.int64); total = {}; celdas_calc = 0; celdas_validas = 0; ampliados = {}
for a0, a1 in zip(cortes[:-1], cortes[1:]):
    t0 = time.time()
    for it in range(6):
        filas, toca, cc_, cv_ = ventana(a0, a1, ancho, guardar=False)
        bins = [int(b) for b in np.nonzero(toca >= 20)[0] if ancho[b] < AMAX]
        if not bins: break
        for b in bins:
            if ancho[b] >= AMAX: continue
            ancho[b] = {25.0: 40.0, 40.0: 60.0, 60.0: 80.0, 80.0: 100.0}.get(ancho[b], AMAX); ampliados[int(b)] = float(ancho[b])
    filas, toca, cc_, cv_ = ventana(a0, a1, ancho, guardar=True)
    celdas_calc += cc_; celdas_validas += cv_; TOCA_FIN += toca
    for k, v in filas.items():
        t = total.setdefault(k, dict(area_km2=0, fuera_perm_km2=0, oriental_km2=0, chaco_km2=0, borde_celdas=0, prof_sum=0, n=0))
        for kk in t: t[kk] += v[kk]
    log(f"ventana km {a0:.0f}–{a1:.0f}: {time.time()-t0:.0f} s, récord+4 m fuera cauce {filas[ESC[-1][0]]['fuera_perm_km2']:.0f} km2, borde {filas[ESC[-1][0]]['borde_celdas']} celdas")
sigue = sorted(int(b) * 10 for b in np.nonzero(TOCA_FIN >= 20)[0] if ancho[b] >= AMAX)
log("bins (km inicio) que siguen tocando el borde con 100 km: " + json.dumps(sigue))
json.dump({str(k): v for k, v in enumerate(ancho) if v != ANCHO0}, open(OUT + "/anchos_por_km.json", "w"), indent=0)
log("bins de 10 km ampliados (km inicio: ancho): " + json.dumps({k * 10: v for k, v in ampliados.items()}))

# ---------- mosaicos por escenario
import glob
for clave, *_ in ESC + [("area_calculo",), ("agua_permanente",)]:
    fs = sorted(glob.glob(f"{OUT}/ventanas/{clave}__*.tif"))
    v = gdal.BuildVRT("", fs)
    dst = f"{OUT}/profundidad/prof_{clave}.tif" if clave not in ("area_calculo", "agua_permanente") else f"{OUT}/{clave}.tif"
    gdal.Translate(dst, v, creationOptions=["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=IF_SAFER"]); v = None
    for f in fs: os.remove(f)
filas = []
for clave, et, niv, nobs in ESC:
    t = total[clave]
    f = dict(escenario=clave, lecturas_reales=SUP.lecturas_reales(niv) if clave.startswith("serie") else "escenario",
             **SUP.columnas(niv),
             area_inundada_km2=round(t["area_km2"], 1), area_fuera_agua_permanente_km2=round(t["fuera_perm_km2"], 1),
             
             prof_media_m=round(t["prof_sum"] / max(t["n"], 1), 2), celdas_en_borde=t["borde_celdas"])
    filas.append(f)
with open(OUT + "/areas_inundadas.csv", "w", newline="", encoding="utf-8-sig") as fo:
    w = csv.DictWriter(fo, list(filas[0].keys())); w.writeheader(); w.writerows(filas)
res = dict(sigue_tocando_100km=sigue, tramo=TR, km=[K0, K1], celdas_area_calculo=celdas_calc, km2_area_calculo=round(celdas_calc * 9e-4, 1),
           celdas_dem_en_tramo=celdas_validas, tiempo_s=round(time.time() - T0, 1), ampliados=ampliados)
json.dump(res, open(OUT + "/resumen.json", "w"), indent=1); log(json.dumps(res))
for f in filas: log(f"{f['escenario']:22s} {f['area_fuera_agua_permanente_km2']:8.1f} km2  borde {f['celdas_en_borde']}")
