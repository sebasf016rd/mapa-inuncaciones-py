# Paso 6: video MP4 corto (≈8 s) de la serie 1–19 dic y los escenarios, con nivel de regla, fecha/escenario y km²
import csv, os, json
import numpy as np, cv2
from osgeo import gdal
gdal.UseExceptions()
OUT = "06_video_v2"; os.makedirs(OUT + "/cuadros", exist_ok=True)
F = 5  # reducción (30 m -> 150 m por píxel de video)
dem = gdal.Open("01_eje_franja_dem/02_dem_franja_32721.tif").ReadAsArray()
H0, W0 = dem.shape; H, W = H0 // F, W0 // F
dem = dem[:H * F, :W * F].reshape(H, F, W, F)
valid = (dem != -9999).all(axis=(1, 3))
d = np.where(dem == -9999, np.nan, dem).astype(np.float32); d = np.nanmean(d, axis=(1, 3))
d = np.nan_to_num(d, nan=np.nanmedian(d))
gy, gx = np.gradient(d, 150.0)
az, alt = np.radians(315), np.radians(45)
slope = np.arctan(np.hypot(gx, gy) * 3); aspect = np.arctan2(-gx, gy)
hs = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
hs = np.clip(hs, 0, 1)
t = np.clip((d - 55) / 80, 0, 1)  # tinte hipsométrico suave
base = np.dstack([180 + 50 * t, 200 + 25 * t, 190 + 10 * t]).astype(np.float32)  # BGR, verdoso->beige
base = base * (0.55 + 0.45 * hs[..., None]); base[~valid] = 255
calc2 = gdal.Open('06_video_v2/prof_grilla_v1/03_area_calculo_v2.tif').ReadAsArray()[:H * F, :W * F].reshape(H, F, W, F).max(axis=(1, 3)) == 1
base[valid & ~calc2] = base[valid & ~calc2] * 0.35 + 255 * 0.65  # fuera del área de cálculo v2: aclarado
agua_perm = gdal.Open("03_superficie_inundacion/02_agua_permanente_JRC_occ50.tif").ReadAsArray()[:H * F, :W * F].reshape(H, F, W, F).mean(axis=(1, 3)) > 0.5

# rampa celeste -> azul por profundidad 0–3+ m (BGR)
c0 = np.array([250, 230, 160], np.float32); c1 = np.array([140, 40, 10], np.float32)
filas = list(csv.DictReader(open("04_escenarios_v2/areas_inundadas_v2.csv", encoding="utf-8-sig")))
filas = [f for f in filas if f["escenario"] != "serie_2026-12-19"]  # el 19-dic = récord actual
est = json.load(open("01_eje_franja_dem/01_estaciones_sobre_eje.json"))
gt = gdal.Open("01_eje_franja_dem/02_dem_franja_32721.tif").GetGeoTransform()
pos = {k: (int((v["x"] - gt[0]) / gt[1] / F), int((v["y"] - gt[3]) / gt[5] / F)) for k, v in est.items() if not k.startswith("_")}

ESC = 900 / H  # alto final del mapa = 900 px
MW, MH = int(W * ESC), 900
PANEL = 520
VW, VH = MW + PANEL, MH + 80
VW += VW % 2; VH += VH % 2
FONT = cv2.FONT_HERSHEY_DUPLEX
def txt(img, s, xy, sc=0.7, col=(40, 40, 40), th=1):
    cv2.putText(img, s, xy, FONT, sc, col, th, cv2.LINE_AA)

def cuadro(f):
    p = gdal.Open(f"06_video_v2/prof_grilla_v1/prof_{f['escenario']}.tif").ReadAsArray()[:H * F, :W * F]
    p = np.where(p < 0, 0, p).reshape(H, F, W, F)
    frac = (p > 0).mean(axis=(1, 3)); pm = p.max(axis=(1, 3))
    k = np.clip(pm / 3.0, 0, 1)[..., None]
    col = c0 * (1 - k) + c1 * k
    a = (0.25 + 0.6 * frac)[..., None] * (frac > 0)[..., None]  # semitransparente
    img = base * (1 - a) + col * a
    img[agua_perm] = (img[agua_perm] * 0.3 + np.array([120, 60, 20]) * 0.7)
    img = cv2.resize(img.astype(np.uint8), (MW, MH), interpolation=cv2.INTER_AREA)
    for k_, (x, y) in pos.items():
        x, y = int(x * ESC), int(y * ESC)
        cv2.circle(img, (x, y), 7, (0, 0, 200), -1, cv2.LINE_AA); cv2.circle(img, (x, y), 7, (255, 255, 255), 2, cv2.LINE_AA)
        nom = {"Concepcion": "Concepcion", "Antequera": "Antequera", "Rosario": "Villa del Rosario"}[k_]
        tw = cv2.getTextSize(nom, FONT, 0.6, 2)[0][0]
        xt = x + 12 if x + 12 + tw < MW - 4 else x - 12 - tw
        cv2.putText(img, nom, (xt, y + 6), FONT, 0.6, (255, 255, 255), 5, cv2.LINE_AA)
        txt(img, nom, (xt, y + 6), 0.6, (20, 20, 20), 2)
    V = np.full((VH, VW, 3), 250, np.uint8); V[80:80 + MH, :MW] = img
    cv2.rectangle(V, (0, 0), (VW, 78), (90, 50, 20), -1)
    txt(V, "Crecida del rio Paraguay - Concepcion a Villa del Rosario", (20, 34), 0.85, (255, 255, 255), 2)
    txt(V, "Simulacion por niveles de regla DMH (cero calibrado con SWOT) + DEM Copernicus 30 m", (20, 64), 0.55, (230, 230, 230), 1)
    x0 = MW + 25; y = 140
    es = f["escenario"]
    if es.startswith("serie_"):
        y_, m_, d_ = es[6:].split("-"); titulo = f"{d_}/{m_}/{y_}"; sub = "lecturas reales" if f["lectura_real"] == "si" else "lecturas interpoladas"
    else:
        titulo = {"record_actual_19dic": "RECORD 19/12/2026", "record_mas_0p5m": "RECORD + 0,5 m", "record_mas_1m": "RECORD + 1 m"}[es]
        sub = "lectura real" if es == "record_actual_19dic" else "escenario hipotetico"
    txt(V, titulo, (x0, y), 1.2, (90, 50, 20), 2); txt(V, sub, (x0, y + 32), 0.6, (90, 90, 90)); y += 90
    txt(V, "Nivel de regla (m)", (x0, y), 0.7, (40, 40, 40), 2); y += 36
    for n, kk in [("Concepcion", "nivel_concepcion_m"), ("Antequera", "nivel_antequera_m"), ("V. del Rosario", "nivel_rosario_m")]:
        v = float(f[kk]); txt(V, n, (x0, y), 0.65); txt(V, f"{v:5.2f}".replace(".", ","), (x0 + 210, y), 0.75, (0, 0, 160), 2)
        cv2.rectangle(V, (x0 + 300, y - 14), (x0 + 300 + int(v / 10.5 * 170), y), (200, 120, 40), -1)
        y += 38
    y += 20
    txt(V, "Area inundada", (x0, y), 0.7, (40, 40, 40), 2); y += 50
    a = float(f["area_fuera_agua_permanente_km2"])
    txt(V, f"{a:,.0f} km2".replace(",", "."), (x0, y), 1.5, (0, 0, 160), 3); y += 30
    txt(V, "fuera del cauce permanente", (x0, y), 0.55, (90, 90, 90)); y += 60
    # mini grafico de area
    vals = [float(r["area_fuera_agua_permanente_km2"]) for r in filas]; i = filas.index(f)
    gx0, gy0, gw, gh = x0, y + 110, 460, 110
    cv2.rectangle(V, (gx0, gy0 - gh), (gx0 + gw, gy0), (225, 225, 225), 1)
    for j, v in enumerate(vals):
        bx = gx0 + int(j * gw / len(vals)); bw = int(gw / len(vals)) - 2; bh = int(v / max(vals) * gh)
        cv2.rectangle(V, (bx, gy0 - bh), (bx + bw, gy0), (200, 120, 40) if j <= i else (230, 215, 200), -1)
    txt(V, "1-19 dic  |  +0,5  +1 m", (gx0, gy0 + 22), 0.5, (90, 90, 90)); y = gy0 + 70
    txt(V, "Profundidad", (x0, y), 0.65, (40, 40, 40), 2); y += 14
    for j in range(200):
        kk = j / 199; c = (c0 * (1 - kk) + c1 * kk).astype(int).tolist()
        cv2.line(V, (x0 + j * 2, y), (x0 + j * 2, y + 18), c, 2)
    txt(V, "0", (x0, y + 40), 0.5); txt(V, "1,5", (x0 + 185, y + 40), 0.5); txt(V, "3+ m", (x0 + 360, y + 40), 0.5)
    txt(V, "Niveles DMH/DINAC (geolab) - v2: oriental 15 km, Chaco 50 km", (x0, VH - 20), 0.45, (110, 110, 110))
    return V

fr = [cuadro(f) for f in filas]
for i, v in enumerate(fr): cv2.imwrite(f"{OUT}/cuadros/{i:02d}_{filas[i]['escenario']}.png", v)
FPS = 8
vw = cv2.VideoWriter(OUT + "/crecida_concepcion_rosario_v2.mp4", cv2.VideoWriter_fourcc(*"mp4v"), FPS, (VW, VH))
seq = []
for i, v in enumerate(fr):
    n = 2 if filas[i]["escenario"].startswith("serie_") else 6  # serie rápida, escenarios más largos
    seq += [v] * n
seq += [fr[-1]] * 4
for v in seq: vw.write(v)
vw.release()
print("cuadros", len(seq), "duracion s", len(seq) / FPS, VW, VH)
