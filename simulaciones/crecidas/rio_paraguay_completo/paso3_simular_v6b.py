# v6b (28-dic): DEM híbrido (FABDEM en manchas urbanas OSM, Copernicus en el resto, transición 150 m).
# v6 (28-dic-2026): igual que v5 pero con DEM FABDEM V1-2 (sin edificios ni árboles; Hawker et al. 2022, CC BY-NC-SA 4.0), anchos de partida = v5.
# Paso 3: simulación v2 sobre el eje completo del río Paraguay, por tramo (A norte, C centro, B sur) y por ventanas.
# Superficie del agua ÚNICA y continua para todo el río: cero (SWOT) + lectura en cada regla, lineal por km de eje.
# Área de cálculo: 25 km a cada lado (se amplía sólo en los tramos de 10 km donde el agua toca el borde), puntas rectas,
# terreno ≤ crecida más alta simulada (récord + 2 m) + 5 m. Inundado = DEM < superficie y conectado al cauce.
# v3: ceros de las reglas con ICESat-2 (03_verificacion_icesat2/ceros_icesat2_rio_paraguay.json; Humaitá sin cruces -> SWOT).
# v5 (27-dic-2026): serie 1–27 dic (lecturas GeoLab bajadas el 27-dic, lecturas_27dic/) + escenarios récord NUEVO … +4 m.
# récord nuevo por regla = max(máximo histórico, lectura máxima observada hasta el 27-dic). Mismos ceros ICESat-2 (v3).
# Área de cálculo: parte de los anchos de v4_hasta4m; terreno ≤ récord nuevo +4 m +5 m; se amplía (hasta 100 km) donde toque.
# Uso: python paso3_simular_v5.py A|B|C
import os, sys, csv, json, time, datetime as dt
import numpy as np, cv2
from osgeo import gdal, ogr
gdal.UseExceptions(); ogr.UseExceptions()
T0 = time.time()
BASE = r"D:/KAO/test/Floods Itapua"; RC = BASE + "/crecidas_rios/"
TR = sys.argv[1]
reglas = json.load(open("01_eje/reglas_sobre_eje.json")); ceros = json.load(open("02_calibracion_swot/ceros_calibrados.json"))
for _k, _v in json.load(open("03_verificacion_icesat2/ceros_icesat2_rio_paraguay.json"))["ceros"].items(): ceros[_k]["cero_m_EGM2008"] = _v["cero_icesat2"]
hist = json.load(open("../lecturas_27dic/historico_geolab_27dic.json"))
LARGO = reglas["_largo_eje_km"]
# Ita Enramada queda fuera de la superficie: su cero da 14–24 cm/km de pendiente con Asunción (12 km aguas arriba)
# y pendiente negativa con Villeta en todas las fechas -> cero o ubicación inconsistentes (ver informe)
USAR = [k for k in ["bahia_negra", "fuerte_olimpo", "isla_margarita", "vallemi", "concepcion", "puerto_antequera", "rosario",
                    "asuncion", "villeta", "alberdi", "pilar", "humaita"] if ceros.get(k, {}).get("cero_m_EGM2008") is not None]
KM = np.array([reglas[k]["km_eje"] for k in USAR]); Z0 = np.array([ceros[k]["cero_m_EGM2008"] for k in USAR])
k_conc, k_ros = reglas["concepcion"]["km_eje"], reglas["rosario"]["km_eje"]
TRAMOS = {"A": ("rio_paraguay_completo/v6b_hibrida/norte", 0.0, k_conc), "C": ("rio_paraguay_completo/v6b_hibrida/centro_concepcion_rosario", k_conc, k_ros),
          "B": ("rio_paraguay_completo/v6b_hibrida/sur", k_ros, LARGO)}
carpeta, K0, K1 = TRAMOS[TR]; OUT = RC + carpeta; os.makedirs(OUT + "/profundidad", exist_ok=True); os.makedirs(OUT + "/ventanas", exist_ok=True)
LOG = open(OUT + "/00_log.txt", "a", encoding="utf-8")
def log(s): print(s, flush=True); LOG.write(s + "\n"); LOG.flush()

# ---------- lecturas y escenarios
lect = {}
for r_ in csv.DictReader(open("../lecturas_27dic/niveles_dmh_geolab_27dic.csv")): lect.setdefault(r_["estacion"], {})[r_["fecha"]] = float(r_["nivel_m"])
def nivel_dia(e, fecha):
    s = lect[e]; f = sorted(s); t = lambda x: dt.date.fromisoformat(x).toordinal()
    return float(np.interp(t(fecha), [t(x) for x in f], [s[x] for x in f])), fecha in s
ESC = []
for d in range(1, 28):
    fe = f"2026-12-{d:02d}"; nv = [nivel_dia(e, fe) for e in USAR]
    ESC.append((f"serie_{fe}", fe, np.array([v for v, _ in nv]), sum(o for _, o in nv)))
REC_VIEJO = np.array([max(hist[e]["max"], nivel_dia(e, "2026-12-19")[0]) for e in USAR])   # el de v3/v4
REC = np.array([max(hist[e]["max"], max(v for f_, v in lect[e].items() if f_ <= "2026-12-27")) for e in USAR])
for inc, nom in [(0, "record"), (0.5, "record_mas_0p5m"), (1.0, "record_mas_1m"), (1.5, "record_mas_1p5m"), (2.0, "record_mas_2m"), (2.5, "record_mas_2p5m"), (3.0, "record_mas_3m"), (3.5, "record_mas_3p5m"), (4.0, "record_mas_4m")]:
    ESC.append((nom, nom, REC + inc, 0))
def superficie(niv):
    z = Z0 + niv
    s1 = (z[1] - z[0]) / (KM[1] - KM[0]); s2 = (z[-1] - z[-2]) / (KM[-1] - KM[-2])
    return np.r_[0.0, KM, LARGO], np.r_[z[0] - s1 * KM[0], z, z[-1] + s2 * (LARGO - KM[-1])]
MAX = ESC[-1][2]

# ---------- eje
ds = ogr.Open("01_eje/eje_rio_paraguay_completo.gpkg"); lyr = ds.GetLayerByName("eje"); feat = lyr.GetNextFeature(); g = feat.GetGeometryRef()
P = np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())]); cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
S_ = np.arange(0, cum[-1], 10.0); XS = np.interp(S_, cum, P[:, 0]); YS = np.interp(S_, cum, P[:, 1]); TX = np.gradient(XS); TY = np.gradient(YS)
KMS = S_ / 1000
DEMS = [RC + "v6b_hibrida/dem_recortados_hibrido/" + f.replace(".tif", "_hibrido.tif") for f in
        ("dem_zona_chaco_4326.tif", "dem_zona_oriental_sur_32721.tif", "dem_zona_oriental_norte_32721.tif")]  # el último gana
JRC = BASE + "/datos_JRC_GSW/occurrence_60W_20Sv1_4_2021.tif"
VENT = 120.0; SOL = 40.0; ANCHO0 = 25.0; AMAX = 100.0
nb = int(np.ceil(LARGO / 10)); ancho = np.full(nb, ANCHO0)   # ancho por bin de 10 km de eje (ambas márgenes)
V4 = OUT.replace("v6b_hibrida", "v5_hasta27dic"); ANCHO_V4 = {}
if os.path.exists(V4 + "/anchos_por_km.json"):
    ANCHO_V4 = json.load(open(V4 + "/anchos_por_km.json"))
    for k, v in ANCHO_V4.items(): ancho[int(k)] = v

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

log(f"\n# tramo {TR} km {K0:.1f}–{K1:.1f}  reglas usadas {USAR}")
log("récord por regla (viejo -> nuevo): " + ", ".join(f"{e} {a:.2f}->{v:.2f}" for e, a, v in zip(USAR, REC_VIEJO, REC)))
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
    f = dict(escenario=clave, lecturas_reales=(f"{nobs}/{len(USAR)}" + ("" if nobs == len(USAR) else " parcial")) if clave.startswith("serie") else "escenario",
             **{f"nivel_{e}": round(float(v), 2) for e, v in zip(USAR, niv)},
             area_inundada_km2=round(t["area_km2"], 1), area_fuera_agua_permanente_km2=round(t["fuera_perm_km2"], 1),
             oriental_km2=round(t["oriental_km2"], 1), chaco_km2=round(t["chaco_km2"], 1),
             prof_media_m=round(t["prof_sum"] / max(t["n"], 1), 2), celdas_en_borde=t["borde_celdas"])
    filas.append(f)
with open(OUT + "/areas_inundadas.csv", "w", newline="", encoding="utf-8-sig") as fo:
    w = csv.DictWriter(fo, list(filas[0].keys())); w.writeheader(); w.writerows(filas)
res = dict(sigue_tocando_100km=sigue, ancho_inicial_v4=ANCHO_V4, tramo=TR, km=[K0, K1], celdas_area_calculo=celdas_calc, km2_area_calculo=round(celdas_calc * 9e-4, 1),
           celdas_dem_en_tramo=celdas_validas, tiempo_s=round(time.time() - T0, 1), ampliados=ampliados)
json.dump(res, open(OUT + "/resumen.json", "w"), indent=1); log(json.dumps(res))
for f in filas: log(f"{f['escenario']:22s} {f['area_fuera_agua_permanente_km2']:8.1f} km2  borde {f['celdas_en_borde']}")
