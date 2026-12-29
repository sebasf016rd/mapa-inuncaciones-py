# Pasos 3 y 4: superficie del agua por interpolación entre reglas a lo largo del eje, inundación conectada al río,
# profundidad, para la serie diaria 1–19 dic 2026 y los escenarios récord, +0,5 m y +1 m.
import os, csv, json, math, datetime as dt
import numpy as np, cv2
from osgeo import gdal, ogr
gdal.UseExceptions(); ogr.UseExceptions()

DEMF = "01_eje_franja_dem/02_dem_franja_32721.tif"
OUT = "03_superficie_inundacion"; OUT4 = "04_escenarios"
os.makedirs(OUT, exist_ok=True); os.makedirs(OUT4 + "/profundidad", exist_ok=True)

est = json.load(open("01_eje_franja_dem/01_estaciones_sobre_eje.json"))
ceros = json.load(open("02_calibracion_swot/ceros_calibrados.json"))
ORD = [("Concepcion", "concepcion"), ("Antequera", "puerto_antequera"), ("Rosario", "rosario")]
KM = np.array([est[e]["km_eje"] for e, _ in ORD]); Z0 = np.array([ceros[e]["cero_m_EGM2008"] for e, _ in ORD])
LARGO = est["_largo_eje_km"]

r = gdal.Open(DEMF); gt = r.GetGeoTransform(); prj = r.GetProjection()
dem = r.GetRasterBand(1).ReadAsArray().astype(np.float32)
valid = dem != -9999
H, W = dem.shape
print("DEM", W, H)

# --- km de eje por celda (celda del eje más cercana)
ds = ogr.Open("01_eje_franja_dem/01_eje_rio_paraguay.gpkg"); lyr = ds.GetLayerByName("eje"); feat = lyr.GetNextFeature(); g = feat.GetGeometryRef()
P = np.array([g.GetPoint_2D(i) for i in range(g.GetPointCount())])
seg = np.hypot(*np.diff(P, axis=0).T); cum = np.r_[0, np.cumsum(seg)]
s = np.arange(0, cum[-1], 10.0)
xs = np.interp(s, cum, P[:, 0]); ys = np.interp(s, cum, P[:, 1])
col = ((xs - gt[0]) / gt[1]).astype(int); row = ((ys - gt[3]) / gt[5]).astype(int)
ok = (col >= 0) & (col < W) & (row >= 0) & (row < H)
col, row, skm = col[ok], row[ok], s[ok] / 1000
eje = np.zeros((H, W), np.uint8); eje[row, col] = 1
kmpix = np.full((H, W), np.nan, np.float32); kmpix[row, col] = skm  # último valor gana: suficiente
src = np.where(eje == 1, 0, 255).astype(np.uint8)
_, lab = cv2.distanceTransformWithLabels(src, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
lut = np.zeros(lab.max() + 1, np.float32); lut[lab[eje == 1]] = kmpix[eje == 1]
kmc = lut[lab]; del lab, src
drv = gdal.GetDriverByName("GTiff")
def guardar(fn, a, nd=-9999, tipo=gdal.GDT_Float32):
    o = drv.Create(fn, W, H, 1, tipo, ["COMPRESS=DEFLATE", "TILED=YES", "PREDICTOR=" + ("3" if tipo == gdal.GDT_Float32 else "2")])
    o.SetGeoTransform(gt); o.SetProjection(prj); b = o.GetRasterBand(1); b.SetNoDataValue(nd); b.WriteArray(a); o = None
guardar(OUT + "/01_km_eje_mas_cercano.tif", np.where(valid, kmc, -9999).astype(np.float32))
# cauce: celdas del eje (dilatadas 3 px) => semilla de conectividad
semilla = cv2.dilate(eje, np.ones((7, 7), np.uint8)).astype(bool) & valid
CELDA_KM2 = abs(gt[1] * gt[5]) / 1e6

def superficie_km(niveles):
    """niveles: lecturas en las 3 reglas -> cota (m) por km de eje; extrapola con la pendiente de los extremos."""
    z = Z0 + np.asarray(niveles, float)
    k = np.r_[0.0, KM, LARGO]
    s1 = (z[1] - z[0]) / (KM[1] - KM[0]); s2 = (z[2] - z[1]) / (KM[2] - KM[1])
    zz = np.r_[z[0] - s1 * (KM[0] - 0), z, z[2] + s2 * (LARGO - KM[2])]
    return k, zz

def inundar(niveles):
    k, zz = superficie_km(niveles)
    S = np.interp(kmc, k, zz).astype(np.float32)
    bajo = valid & (dem < S)
    n, cc = cv2.connectedComponents(bajo.astype(np.uint8), connectivity=8)
    ids = np.unique(cc[semilla & bajo]); ids = ids[ids > 0]
    conect = np.isin(cc, ids)
    prof = np.where(conect, S - dem, 0).astype(np.float32)
    return S, conect, prof

def leer_niveles():
    d = {}
    for row_ in csv.DictReader(open("02_calibracion_swot/niveles_dmh_geolab.csv")):
        d.setdefault(row_["estacion"], {})[row_["fecha"]] = float(row_["nivel_m"])
    return d
lect = leer_niveles()
def nivel_dia(eid, fecha):
    serie = lect[eid]; f = sorted(serie)
    t = lambda x: dt.date.fromisoformat(x).toordinal()
    return float(np.interp(t(fecha), [t(x) for x in f], [serie[x] for x in f])), fecha in serie

escen = []
for d in range(1, 20):
    fecha = f"2026-12-{d:02d}"
    nv = [nivel_dia(eid, fecha) for _, eid in ORD]
    escen.append((f"serie_{fecha}", fecha, [v for v, _ in nv], [o for _, o in nv]))
rec = [nivel_dia(eid, "2026-12-19")[0] for _, eid in ORD]
escen += [("record_actual_19dic", "récord actual (19-dic)", rec, [True] * 3),
          ("record_mas_0p5m", "récord +0,5 m", [v + 0.5 for v in rec], [False] * 3),
          ("record_mas_1m", "récord +1 m", [v + 1.0 for v in rec], [False] * 3)]
# agua permanente (JRC Global Surface Water, ocurrencia >= 50 %) para separar el cauce normal del área desbordada
# (no se usa una lectura de estiaje porque el DEM Copernicus tiene el río "aplanado" a la cota de cuando se tomó, ~3 m de regla)
jrc = gdal.Warp("", "../../datos_JRC_GSW/occurrence_60W_20Sv1_4_2021.tif", format="MEM", dstSRS=prj,
                outputBounds=(gt[0], gt[3] + H * gt[5], gt[0] + W * gt[1], gt[3]), width=W, height=H, resampleAlg="near")
occ = jrc.GetRasterBand(1).ReadAsArray()
ref_mask = valid & (occ >= 50) & (occ <= 100)
guardar(OUT + "/02_agua_permanente_JRC_occ50.tif", ref_mask.astype(np.uint8), 255, gdal.GDT_Byte)
print("agua permanente JRC", round(ref_mask.sum() * CELDA_KM2, 1), "km2")

filas = []
for clave, etiqueta, niv, obs in escen:
    S, m, prof = inundar(niv)
    if clave == "record_actual_19dic":
        guardar(OUT + "/03_superficie_agua_record_19dic.tif", np.where(valid, S, -9999))
        alt = np.where(valid & (dem - S <= 20), dem - S, -9999).astype(np.float32)  # filtro: solo celdas <= 20 m sobre la superficie
        guardar(OUT + "/04_altura_sobre_superficie_record_m_filtro20m.tif", alt)
    guardar(f"{OUT4}/profundidad/prof_{clave}.tif", np.where(m, prof, -9999).astype(np.float32))
    a = m.sum() * CELDA_KM2; a_fuera = (m & ~ref_mask).sum() * CELDA_KM2
    p = prof[m]
    k, zz = superficie_km(niv)
    fila = dict(escenario=clave, etiqueta=etiqueta,
                nivel_concepcion_m=round(niv[0], 2), nivel_antequera_m=round(niv[1], 2), nivel_rosario_m=round(niv[2], 2),
                lectura_real=("si" if all(obs) else ("parcial (interpolado en el tiempo)" if any(obs) else "no")),
                cota_concepcion_m=round(float(zz[1]), 2), cota_antequera_m=round(float(zz[2]), 2), cota_rosario_m=round(float(zz[3]), 2),
                area_inundada_km2=round(float(a), 1), area_fuera_agua_permanente_km2=round(float(a_fuera), 1),
                prof_media_m=round(float(p.mean()), 2) if p.size else 0, prof_p95_m=round(float(np.percentile(p, 95)), 2) if p.size else 0)
    filas.append(fila); print(fila)
with open(OUT4 + "/areas_inundadas.csv", "w", newline="", encoding="utf-8-sig") as f:
    w = csv.DictWriter(f, list(filas[0].keys())); w.writeheader(); w.writerows(filas)
