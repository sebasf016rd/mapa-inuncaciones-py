# Superficie del río Paraguay de v5/v6/v6b como módulo (misma regla que rio_paraguay_completo/paso3_simular_v6b.py):
# ceros ICESat-2 (Humaitá SWOT), lecturas hasta el 27-dic, serie 1–27 dic + récord nuevo … +4 m. Ejecutar con cwd = rio_paraguay_completo.
import csv, json, datetime as dt
import numpy as np
reglas = json.load(open("01_eje/reglas_sobre_eje.json")); ceros = json.load(open("02_calibracion_swot/ceros_calibrados.json"))
for _k, _v in json.load(open("03_verificacion_icesat2/ceros_icesat2_rio_paraguay.json"))["ceros"].items(): ceros[_k]["cero_m_EGM2008"] = _v["cero_icesat2"]
hist = json.load(open("../lecturas_27dic/historico_geolab_27dic.json"))
LARGO = reglas["_largo_eje_km"]
USAR = [k for k in ["bahia_negra", "fuerte_olimpo", "isla_margarita", "vallemi", "concepcion", "puerto_antequera", "rosario",
                    "asuncion", "villeta", "alberdi", "pilar", "humaita"] if ceros.get(k, {}).get("cero_m_EGM2008") is not None]
KM = np.array([reglas[k]["km_eje"] for k in USAR]); Z0 = np.array([ceros[k]["cero_m_EGM2008"] for k in USAR])
lect = {}
for r_ in csv.DictReader(open("../lecturas_27dic/niveles_dmh_geolab_27dic.csv")): lect.setdefault(r_["estacion"], {})[r_["fecha"]] = float(r_["nivel_m"])
def nivel_dia(e, fecha):
    s = lect[e]; f = sorted(s); t = lambda x: dt.date.fromisoformat(x).toordinal()
    return float(np.interp(t(fecha), [t(x) for x in f], [s[x] for x in f])), fecha in s
ESC = []
for d in range(1, 28):
    fe = f"2026-12-{d:02d}"; ESC.append(dict(clave=f"serie_{fe}", niv=np.array([nivel_dia(e, fe)[0] for e in USAR])))
REC = np.array([max(hist[e]["max"], max(v for f_, v in lect[e].items() if f_ <= "2026-12-27")) for e in USAR])
for inc, nom in [(0, "record"), (0.5, "record_mas_0p5m"), (1.0, "record_mas_1m"), (1.5, "record_mas_1p5m"), (2.0, "record_mas_2m"),
                 (2.5, "record_mas_2p5m"), (3.0, "record_mas_3m"), (3.5, "record_mas_3p5m"), (4.0, "record_mas_4m")]:
    ESC.append(dict(clave=nom, niv=REC + inc))
def superficie(e):
    z = Z0 + e["niv"]
    s1 = (z[1] - z[0]) / (KM[1] - KM[0]); s2 = (z[-1] - z[-2]) / (KM[-1] - KM[-2])
    return np.r_[0.0, KM, LARGO], np.r_[z[0] - s1 * KM[0], z, z[-1] + s2 * (LARGO - KM[-1])]
