# Video MP4 + cuadros PNG hasta récord +4 m (21-dic-2026): serie 1–19 dic y récord…+2 m de la versión anterior (OLD)
# + récord +2,5…+4 m de la carpeta nueva (OUT). El marco y el área de cálculo salen de la carpeta nueva (más ancha).
# Uso: python paso6_video_hasta4m.py <carpeta_nueva> <carpeta_anterior|-> "<título>" PY|T1|T2 regla1,regla2,...
import sys, os, csv, json
import numpy as np, cv2
from osgeo import gdal
gdal.UseExceptions()
OUT, OLD, TIT, TR, RG = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5].split(",")
RC = r"D:/KAO/test/Floods Itapua/crecidas_rios/"
V = OUT + "/video"; os.makedirs(V + "/cuadros", exist_ok=True)
NOM = {"bahia_negra": "Bahia Negra", "fuerte_olimpo": "Fuerte Olimpo", "isla_margarita": "Isla Margarita", "vallemi": "Vallemi",
       "concepcion": "Concepcion", "puerto_antequera": "Antequera", "rosario": "V. del Rosario", "asuncion": "Asuncion",
       "ita_enramada": "Ita Enramada", "villeta": "Villeta", "alberdi": "Alberdi", "pilar": "Pilar", "humaita": "Humaita",
       "ayolas": "Ayolas", "coratei": "Coratei", "panchito_lopez": "Panchito Lopez", "cerrito": "Cerrito", "ita_cora": "Ita Cora",
       "paso_patria": "Paso de Patria", "ita_piru": "Ita Piru", "cde": "Ciudad del Este", "encarnacion": "Encarnacion"}
r = gdal.Open(OUT + "/area_calculo.tif"); gt = r.GetGeoTransform(); W0, H0 = r.RasterXSize, r.RasterYSize
f = max(H0 / 900, W0 / 1500); MW = int(W0 / f); px = 30 * f
MH = max(int(H0 / f), 760)  # alto mínimo para el panel lateral: se agrega margen arriba/abajo del mapa
pad = (MH * px - H0 * 30) / 2
b = (gt[0], gt[3] - H0 * 30 - pad, gt[0] + W0 * 30, gt[3] + pad); gt = (gt[0], gt[1], 0, gt[3] + pad, 0, gt[5])
def warp(fn, alg, nd=None):
    d = gdal.Warp("", fn, format="MEM", outputBounds=b, width=MW, height=MH, resampleAlg=alg, dstSRS="EPSG:32721",
                  srcNodata=nd, dstNodata=nd); return d.ReadAsArray().astype(np.float32)
DEMS = [RC + "rio_paraguay_completo/dem_recortados/" + x for x in ("dem_zona_chaco_4326.tif", "dem_zona_oriental_sur_32721.tif", "dem_zona_oriental_norte_32721.tif")]
d = gdal.Warp("", DEMS, format="MEM", outputBounds=b, width=MW, height=MH, resampleAlg="average", dstSRS="EPSG:32721", srcNodata=-9999, dstNodata=-9999).ReadAsArray().astype(np.float32)
valid = d != -9999; d[~valid] = np.median(d[valid])
gy, gx = np.gradient(d, px); slope = np.arctan(np.hypot(gx, gy) * 4); aspect = np.arctan2(-gx, gy)
hs = np.clip(np.sin(np.radians(45)) * np.cos(slope) + np.cos(np.radians(45)) * np.sin(slope) * np.cos(np.radians(315) - aspect), 0, 1)
t = np.clip((d - np.percentile(d[valid], 2)) / 80, 0, 1)
base = np.dstack([180 + 50 * t, 200 + 25 * t, 190 + 10 * t]).astype(np.float32) * (0.55 + 0.45 * hs[..., None]); base[~valid] = 255
calc = warp(OUT + "/area_calculo.tif", "max", 0) == 1
base[valid & ~calc] = base[valid & ~calc] * 0.35 + 255 * 0.65
perm = warp(OUT + "/agua_permanente.tif", "max", 0) == 1
c0 = np.array([250, 230, 160], np.float32); c1 = np.array([140, 40, 10], np.float32)
filas = (list(csv.DictReader(open(OLD + "/areas_inundadas.csv", encoding="utf-8-sig"))) if OLD != "-" else []) + list(csv.DictReader(open(OUT + "/areas_inundadas.csv", encoding="utf-8-sig")))
reg = json.load(open(RC + "rio_paraguay_completo/01_eje/reglas_sobre_eje.json")) if TR == "PY" else json.load(open(RC + "rio_parana/01_ejes/reglas_sobre_eje.json"))[TR[:2]]
pos = {k: (int((reg[k]["x"] - gt[0]) / px), int((gt[3] - reg[k]["y"]) / px)) for k in RG}
PANEL = 560; VW = MW + PANEL; VH = MH + 80; VW += VW % 2; VH += VH % 2
FONT = cv2.FONT_HERSHEY_DUPLEX
def txt(img, s, xy, sc=0.7, col=(40, 40, 40), th=1): cv2.putText(img, s, xy, FONT, sc, col, th, cv2.LINE_AA)
ETQ = {"record": "RECORD HISTORICO", "record_mas_0p5m": "RECORD + 0,5 m", "record_mas_1m": "RECORD + 1 m", "record_mas_1p5m": "RECORD + 1,5 m", "record_mas_2m": "RECORD + 2 m", "record_mas_2p5m": "RECORD + 2,5 m", "record_mas_3m": "RECORD + 3 m", "record_mas_3p5m": "RECORD + 3,5 m", "record_mas_4m": "RECORD + 4 m"}
ROT_SERIE = "1-" + [f for f in filas if f["escenario"].startswith("serie_")][-1]["escenario"][-2:] + " dic | record +0,5 ... +4 m"
ESCALA = 44.0 if TR.startswith('T2') else 16.0
vals = [float(x["area_fuera_agua_permanente_km2"]) for x in filas]
def cuadro(i, fl):
    fn = f"{OUT}/profundidad/prof_{fl['escenario']}.tif"
    p = warp(fn if os.path.exists(fn) else f"{OLD}/profundidad/prof_{fl['escenario']}.tif", "max", -9999)
    m = p > 0; k = np.clip(p / 3, 0, 1)[..., None]; col = c0 * (1 - k) + c1 * k
    img = base.copy(); img[m] = img[m] * 0.25 + col[m] * 0.75
    img[perm] = img[perm] * 0.3 + np.array([120, 60, 20]) * 0.7
    img = img.astype(np.uint8)
    for kk, (x, y) in pos.items():
        cv2.circle(img, (x, y), 6, (0, 0, 200), -1, cv2.LINE_AA); cv2.circle(img, (x, y), 6, (255, 255, 255), 2, cv2.LINE_AA)
        n = NOM[kk]; tw = cv2.getTextSize(n, FONT, 0.5, 2)[0][0]; xt = x + 10 if x + 10 + tw < MW - 4 else x - 10 - tw
        cv2.putText(img, n, (xt, y + 5), FONT, 0.5, (255, 255, 255), 4, cv2.LINE_AA); txt(img, n, (xt, y + 5), 0.5, (20, 20, 20), 1)
    Vv = np.full((VH, VW, 3), 250, np.uint8); Vv[80:80 + MH, :MW] = img
    cv2.rectangle(Vv, (0, 0), (VW, 78), (90, 50, 20), -1)
    txt(Vv, TIT, (20, 34), 0.8, (255, 255, 255), 2)
    txt(Vv, "Niveles DMH, ceros SWOT/ICESat-2, DEM Cop. 30 m (lado PY)", (20, 64), 0.5, (230, 230, 230))
    x0 = MW + 25; y = 135; es = fl["escenario"]
    if es.startswith("serie_"): yy, mm, dd = es[6:].split("-"); ti = f"{dd}/{mm}/{yy}"; sub = f"lecturas reales en {fl['lecturas_reales']} reglas"
    else: ti = ETQ[es]; sub = "escenario (record de cada regla)"
    txt(Vv, ti, (x0, y), 1.1, (90, 50, 20), 2); txt(Vv, sub, (x0, y + 30), 0.55, (90, 90, 90)); y += 80
    txt(Vv, "Nivel de regla (m)", (x0, y), 0.65, (40, 40, 40), 2); y += 32
    for kk in RG:
        v = float(fl[f"nivel_{kk}"]); txt(Vv, NOM[kk], (x0, y), 0.58)
        txt(Vv, f"{v:5.2f}".replace(".", ","), (x0 + 190, y), 0.65, (0, 0, 160), 2)
        cv2.rectangle(Vv, (x0 + 280, y - 12), (x0 + 280 + int(max(v, 0) / ESCALA * 220), y), (200, 120, 40), -1); y += 30
    y += 18; txt(Vv, "Area inundada", (x0, y), 0.65, (40, 40, 40), 2); y += 48
    txt(Vv, f"{float(fl['area_fuera_agua_permanente_km2']):,.0f} km2".replace(",", "."), (x0, y), 1.4, (0, 0, 160), 3); y += 26
    txt(Vv, "fuera del cauce permanente", (x0, y), 0.5, (90, 90, 90)); y += 30
    gx0, gy0, gw, gh = x0, y + 100, 500, 95
    cv2.rectangle(Vv, (gx0, gy0 - gh), (gx0 + gw, gy0), (225, 225, 225), 1)
    for j, v in enumerate(vals):
        bx = gx0 + int(j * gw / len(vals)); bw = int(gw / len(vals)) - 2; bh = int(v / max(max(vals), 1) * gh)
        cv2.rectangle(Vv, (bx, gy0 - bh), (bx + bw, gy0), (200, 120, 40) if j <= i else (230, 215, 200), -1)
    txt(Vv, ROT_SERIE, (gx0, gy0 + 20), 0.45, (90, 90, 90)); y = gy0 + 55
    txt(Vv, "Profundidad", (x0, y), 0.6, (40, 40, 40), 2); y += 12
    for j in range(200):
        kk = j / 199; cv2.line(Vv, (x0 + j * 2, y), (x0 + j * 2, y + 16), (c0 * (1 - kk) + c1 * kk).astype(int).tolist(), 2)
    txt(Vv, "0", (x0, y + 36), 0.45); txt(Vv, "1,5", (x0 + 185, y + 36), 0.45); txt(Vv, "3+ m", (x0 + 360, y + 36), 0.45)
    txt(Vv, "Fuente niveles: DMH/DINAC (geolab). Resultado preliminar.", (x0, VH - 18), 0.42, (110, 110, 110))
    return Vv
fr = [cuadro(i, fl) for i, fl in enumerate(filas)]
for i, v in enumerate(fr): cv2.imwrite(f"{V}/cuadros/{i:02d}_{filas[i]['escenario']}.png", v)
FPS = 8; nombre = os.path.basename(OUT.rstrip("/"))
vw = cv2.VideoWriter(f"{V}/crecida_{nombre}.mp4", cv2.VideoWriter_fourcc(*"mp4v"), FPS, (VW, VH))
for i, v in enumerate(fr):
    for _ in range(2 if filas[i]["escenario"].startswith("serie_") else 5): vw.write(v)
for _ in range(4): vw.write(fr[-1])
vw.release(); print("video", f"{V}/crecida_{nombre}.mp4", VW, VH)
