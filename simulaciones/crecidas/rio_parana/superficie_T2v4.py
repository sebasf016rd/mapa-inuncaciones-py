# v4 (27-dic-2026): igual que T2 v2 pero con lecturas GeoLab hasta el 27-dic (../lecturas_27dic), serie 1–27 dic y escenarios récord…+4 m (récord = máximo de la serie de CDE).
# v2 (perfil SWOT + ICESat-2, paso2k_perfil_T2_icesat.py)
# Superficie del agua del tramo 2 (aguas abajo de Itaipú hasta Itacuá): una sola regla (Ciudad del Este).
# En cada tramo SWORD limpio la cota sale del ajuste wse = a + b·H_CDE (paso2d_perfil_T2.py); entre tramos, lineal por km.
# km 0–12: se extiende la pendiente de los tramos 12–48 km; después del último tramo (335,6 km): constante.
# Escenarios: serie 1–19 dic (lectura de CDE interpolada; GeoLab no tiene 18 y 19 dic -> queda la del 17),
# récord = 32,96 m (15-oct-2026, máximo de la serie de GeoLab) y +0,5…+2 m.
import json, csv, datetime as dt
import numpy as np
D = "02_calibracion_swot/"
R = json.load(open("01_ejes/reglas_sobre_eje.json"))["T2"]; LARGO = R["_largo_eje_km"]
AJ = json.load(open(D + "perfil_swot_icesat_T2.json"))   # v2: SWOT + ICESat-2 (paso2k)
K = np.array([x["km_eje"] for x in AJ]); A = np.array([x["a"] for x in AJ]); B = np.array([x["b"] for x in AJ])
L = {r["fecha"]: float(r["nivel_m"]) for r in csv.DictReader(open("D:/KAO/test/Floods Itapua/crecidas_rios/lecturas_27dic/niveles_dmh_geolab_27dic.csv")) if r["estacion"] == "cde"}
fe = sorted(L); tt = [dt.date.fromisoformat(f).toordinal() for f in fe]
REC = max(L.values())
ESC = []
for d in range(1, 28):
    f = f"2026-12-{d:02d}"
    ESC.append(dict(clave=f"serie_{f}", H=float(np.interp(dt.date.fromisoformat(f).toordinal(), tt, [L[x] for x in fe])), obs=int(f in L)))
for inc, nom in [(0, "record"), (0.5, "record_mas_0p5m"), (1.0, "record_mas_1m"), (1.5, "record_mas_1p5m"), (2.0, "record_mas_2m"), (2.5, "record_mas_2p5m"), (3.0, "record_mas_3m"), (3.5, "record_mas_3p5m"), (4.0, "record_mas_4m")]:
    ESC.append(dict(clave=nom, H=REC + inc, obs=0))
def superficie(e):
    z = A + B * e["H"]
    s0 = np.polyfit(K[:3], z[:3], 1)[0]
    return np.r_[0.0, K, LARGO], np.r_[z[0] - s0 * K[0], z, z[-1]]
DESCRIPCION = f"v4 (lecturas hasta 27-dic) sobre v2 SWOT+ICESat-2; regla CDE (km {R['cde']['km_eje']}) + forma SWOT de {len(K)} tramos; récord CDE {REC:.2f} m"
def columnas(e):
    kk, zz = superficie(e)
    return {"nivel_cde": round(e["H"], 2), "cota_agua_cde": round(float(np.interp(R["cde"]["km_eje"], kk, zz)), 2),
            "cota_agua_fin_itacua": round(float(zz[-1]), 2)}
def lecturas_reales(e): return f"{e['obs']}/1" + ("" if e['obs'] else " parcial")
if __name__ == "__main__":
    for e in ESC: print(e["clave"], columnas(e))
