# v2 (pedido de Sebastian 20-dic): área de cálculo asimétrica
#  - margen izquierda (oriental): hasta 15 km del eje
#  - margen derecha (Chaco): hasta CHACO_KM (arranca en 50; si el agua toca el borde se amplía a 65, 80, 100)
#  - ambas: se descarta el terreno > 5 m por encima de la crecida más alta simulada (récord +1 m); reemplaza el filtro de 20 m
# Serie 1–19 dic + récord / +0,5 / +1 m -> 04_escenarios_v2 (v1 queda intacta)
import os, csv, json, time, datetime as dt
import numpy as np, cv2
from osgeo import gdal, ogr
gdal.UseExceptions(); ogr.UseExceptions()
T0 = time.time()
BASE = r"D:/KAO/test/Floods Itapua"
D1 = "01_eje_franja_dem_v2"; OUT = "04_escenarios_v2"
os.makedirs(D1, exist_ok=True); os.makedirs(OUT + "/profundidad", exist_ok=True)
EJE = "01_eje_franja_dem/01_eje_rio_paraguay.gpkg"
est = json.load(open("01_eje_franja_dem/01_estaciones_sobre_eje.json"))
ceros = json.load(open("02_calibracion_swot/ceros_calibrados.json"))
ORD = [("Concepcion", "concepcion"), ("Antequera", "puerto_antequera"), ("Rosario", "rosario")]
KM = np.array([est[e]["km_eje"] for e, _ in ORD]); Z0 = np.array([ceros[e]["cero_m_EGM2008"] for e, _ in ORD])
LARGO = est["_largo_eje_km"]; ORIENTAL_KM = 15; MARGEN_M = 5.0

lect = {}
for r_ in csv.DictReader(open("02_calibracion_swot/niveles_dmh_geolab.csv")):
    lect.setdefault(r_["estacion"], {})[r_["fecha"]] = float(r_["nivel_m"])
def nivel_dia(eid, fecha):
    s = lect[eid]; f = sorted(s); t = lambda x: dt.date.fromisoformat(x).toordinal()
    return float(np.interp(t(fecha), [t(x) for x in f], [s[x] for x in f])), fecha in s
escen = []
for d in range(1, 20):
    fe = f"2026-12-{d:02d}"; nv = [nivel_dia(e, fe) for _, e in ORD]
    escen.append((f"serie_{fe}", fe, [v for v, _ in nv], [o for _, o in nv]))
rec = [nivel_dia(e, "2026-12-19")[0] for _, e in ORD]
escen += [("record_actual_19dic", "récord actual (19-dic)", rec, [True] * 3),
          ("record_mas_0p5m", "récord +0,5 m", [v + .5 for v in rec], [False] * 3),
          ("record_mas_1m", "récord +1 m", [v + 1 for v in rec], [False] * 3)]

def superficie_km(niv):
    z = Z0 + np.asarray(niv, float)
    s1 = (z[1] - z[0]) / (KM[1] - KM[0]); s2 = (z[2] - z[1]) / (KM[2] - KM[1])
    return np.r_[0.0, KM, LARGO], np.r_[z[0] - s1 * KM[0], z, z[2] + s2 * (LARGO - KM[2])]

def correr(CHACO_KM):
    t0 = time.time()
    # DEM: buffer al máximo de las dos márgenes; luego se recorta por lado
    ds = ogr.Open(EJE); lyr = ds.GetLayerByName("eje"); feat = lyr.GetNextFeature(); g = feat.GetGeometryRef()
    mem = ogr.GetDriverByName("Memory").CreateDataSource(""); lb = mem.CreateLayer("b", lyr.GetSpatialRef(), ogr.wkbPolygon)
    fb = ogr.Feature(lb.GetLayerDefn()); fb.SetGeometry(g.Buffer(CHACO_KM * 1000, 16)); lb.CreateFeature(fb)
    fn_buf = f"{D1}/buffer_{CHACO_KM}km.gpkg"
    if os.path.exists(fn_buf): ogr.GetDriverByName("GPKG").DeleteDataSource(fn_buf)
    ogr.GetDriverByName("GPKG").CopyDataSource(mem, fn_buf)
    fn_dem = f"{D1}/02_dem_buffer_{CHACO_KM}km_32721.tif"
    if not os.path.exists(fn_dem):
        gdal.Warp(fn_dem, BASE + "/rasters_COP30/output_hh.tif", dstSRS="EPSG:32721", xRes=30, yRes=30, cutlineDSName=fn_buf,
                  cutlineLayer="b", cropToCutline=True, dstNodata=-9999, resampleAlg="bilinear",
                  creationOptions=["COMPRESS=LZW", "TILED=YES", "BIGTIFF=IF_SAFER"], multithread=True, warpOptions=["NUM_THREADS=ALL_CPUS"])
    r = gdal.Open(fn_dem); gt = r.GetGeoTransform(); prj = r.GetProjection()
    dem = r.GetRasterBand(1).ReadAsArray().astype(np.float32); H, W = dem.shape; valid = dem != -9999
    # eje rasterizado: km, tangente, lado
    P = np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())]); cum = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
    s = np.arange(0, cum[-1], 10.0); xs = np.interp(s, cum, P[:, 0]); ys = np.interp(s, cum, P[:, 1]); tx = np.gradient(xs); ty = np.gradient(ys)
    col = ((xs - gt[0]) / gt[1]).astype(int); row = ((ys - gt[3]) / gt[5]).astype(int)
    ok = (col >= 0) & (col < W) & (row >= 0) & (row < H)
    eje = np.zeros((H, W), np.uint8); eje[row[ok], col[ok]] = 1
    idx = np.zeros((H, W), np.int64); idx[row[ok], col[ok]] = np.where(ok)[0]
    dist, lab = cv2.distanceTransformWithLabels(np.where(eje == 1, 0, 255).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    lut = np.zeros(lab.max() + 1, np.int64); lut[lab[eje == 1]] = idx[eje == 1]
    k = lut[lab]; del lab
    dist_km = dist * 0.03; del dist
    kmc = (s[k] / 1000).astype(np.float32)
    X = gt[0] + (np.arange(W) + .5) * gt[1]; Y = gt[3] + (np.arange(H) + .5) * gt[5]
    oriental = (tx[k] * (Y[:, None] - ys[k]) - ty[k] * (X[None, :] - xs[k])) >= 0  # izquierda del flujo = oriental
    del k
    # sin "tapas" redondas en los extremos del eje: allí la celda más cercana es la punta del eje y se le asignaría
    # una cota de agua que no corresponde (aguas abajo el río sigue bajando) -> inundación artificial hacia Asunción
    interior = (kmc > 0.05) & (kmc < LARGO - 0.05)
    lim_dist = valid & interior & np.where(oriental, dist_km <= ORIENTAL_KM, dist_km <= CHACO_KM)
    kk, zz = superficie_km(escen[-1][2]); Smax = np.interp(kmc, kk, zz).astype(np.float32)
    calc = lim_dist & (dem <= Smax + MARGEN_M)
    semilla = cv2.dilate(eje, np.ones((7, 7), np.uint8)).astype(bool) & calc
    # borde por distancia (donde se corta el cálculo por km, no por altura)
    borde_dist = lim_dist & ~cv2.erode(lim_dist.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
    borde_dist &= np.where(oriental, dist_km > ORIENTAL_KM - 0.1, dist_km > CHACO_KM - 0.1)  # solo bordes laterales
    CEL = 9e-4
    def inundar(niv):
        kk, zz = superficie_km(niv); S = np.interp(kmc, kk, zz).astype(np.float32)
        bajo = calc & (dem < S)
        n, cc = cv2.connectedComponents(bajo.astype(np.uint8), connectivity=8)
        ids = np.unique(cc[semilla & bajo]); ids = ids[ids > 0]
        m = np.isin(cc, ids); return S, m, np.where(m, S - dem, 0).astype(np.float32)
    return dict(dem=dem, valid=valid, gt=gt, prj=prj, calc=calc, lim_dist=lim_dist, oriental=oriental, dist_km=dist_km,
                borde=borde_dist, inundar=inundar, t_prep=time.time() - t0, W=W, H=H, fn_dem=fn_dem)

CHACO_KM = 50
while True:
    R = correr(CHACO_KM)
    t1 = time.time(); _, mmax, _ = R["inundar"](escen[-1][2]); tmax = time.time() - t1
    toca_ch = (mmax & R["borde"] & ~R["oriental"]).sum(); toca_or = (mmax & R["borde"] & R["oriental"]).sum()
    print(f"Chaco {CHACO_KM} km: área cálculo {R['calc'].sum()*9e-4:,.0f} km2; récord+1 toca borde Chaco {toca_ch} celdas, oriental {toca_or} celdas")
    if toca_ch < 50 or CHACO_KM >= 100: break
    CHACO_KM = {50: 65, 65: 80, 80: 100}[CHACO_KM]

gt, prj, W, H = R["gt"], R["prj"], R["W"], R["H"]
drv = gdal.GetDriverByName("GTiff")
def guardar(fn, a, nd=-9999, tipo=gdal.GDT_Float32):
    o = drv.Create(fn, W, H, 1, tipo, ["COMPRESS=DEFLATE", "TILED=YES"]); o.SetGeoTransform(gt); o.SetProjection(prj)
    b = o.GetRasterBand(1); b.SetNoDataValue(nd); b.WriteArray(a); o = None
guardar(f"{D1}/03_area_calculo_v2.tif", R["calc"].astype(np.uint8), 0, gdal.GDT_Byte)
guardar(f"{D1}/04_borde_por_distancia.tif", R["borde"].astype(np.uint8), 0, gdal.GDT_Byte)
jrc = gdal.Warp("", BASE + "/datos_JRC_GSW/occurrence_60W_20Sv1_4_2021.tif", format="MEM", dstSRS=prj,
                outputBounds=(gt[0], gt[3] + H * gt[5], gt[0] + W * gt[1], gt[3]), width=W, height=H, resampleAlg="near")
occ = jrc.GetRasterBand(1).ReadAsArray(); perm = R["valid"] & (occ >= 50) & (occ <= 100)
v1 = {f["escenario"]: f for f in csv.DictReader(open("04_escenarios/areas_inundadas.csv", encoding="utf-8-sig"))}
filas = []; t_esc = time.time()
for clave, etiqueta, niv, obs in escen:
    S, m, prof = R["inundar"](niv)
    guardar(f"{OUT}/profundidad/prof_{clave}.tif", np.where(m, prof, -9999).astype(np.float32))
    a = m.sum() * 9e-4; af = (m & ~perm).sum() * 9e-4; p = prof[m]
    toca = int((m & R["borde"]).sum())
    kk, zz = superficie_km(niv)
    filas.append(dict(escenario=clave, etiqueta=etiqueta, nivel_concepcion_m=round(niv[0], 2), nivel_antequera_m=round(niv[1], 2),
                      nivel_rosario_m=round(niv[2], 2), lectura_real=("si" if all(obs) else ("parcial (interpolado en el tiempo)" if any(obs) else "no")),
                      area_inundada_km2=round(float(a), 1), area_fuera_agua_permanente_km2=round(float(af), 1),
                      area_chaco_km2=round(float((m & ~R["oriental"]).sum() * 9e-4), 1), area_oriental_km2=round(float((m & R["oriental"]).sum() * 9e-4), 1),
                      v1_area_fuera_agua_permanente_km2=float(v1[clave]["area_fuera_agua_permanente_km2"]),
                      prof_media_m=round(float(p.mean()), 2) if p.size else 0, celdas_en_borde_distancia=toca))
    print(filas[-1]["escenario"], filas[-1]["area_fuera_agua_permanente_km2"], "v1", filas[-1]["v1_area_fuera_agua_permanente_km2"], "borde", toca)
t_esc = time.time() - t_esc
with open(OUT + "/areas_inundadas_v2.csv", "w", newline="", encoding="utf-8-sig") as f:
    w = csv.DictWriter(f, list(filas[0].keys())); w.writeheader(); w.writerows(filas)
v1_calc = int((gdal.Open("01_eje_franja_dem/02_dem_franja_32721.tif").ReadAsArray() != -9999).sum())
res = dict(chaco_km=CHACO_KM, oriental_km=ORIENTAL_KM, margen_m=MARGEN_M,
           v1_celdas=v1_calc, v1_km2=round(v1_calc * 9e-4, 1), v2_celdas=int(R["calc"].sum()), v2_km2=round(float(R["calc"].sum()) * 9e-4, 1),
           v2_dem_recortado_celdas=int(R["valid"].sum()), t_preparacion_s=round(R["t_prep"], 1), t_22_escenarios_s=round(t_esc, 1),
           t_total_s=round(time.time() - T0, 1))
json.dump(res, open(OUT + "/resumen_v2.json", "w"), indent=1); print(res)
