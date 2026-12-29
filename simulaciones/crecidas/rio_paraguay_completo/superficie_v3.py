# Superficie del agua del río Paraguay v3 (ceros ICESat-2), igual a la de paso3_simular_v3.py, para usar desde otros scripts.
import json, csv, os, datetime as dt
import numpy as np
D = os.path.dirname(os.path.abspath(__file__)) + "/"
reglas = json.load(open(D + "01_eje/reglas_sobre_eje.json")); ceros = json.load(open(D + "02_calibracion_swot/ceros_calibrados.json"))
for _k, _v in json.load(open(D + "03_verificacion_icesat2/ceros_icesat2_rio_paraguay.json"))["ceros"].items(): ceros[_k]["cero_m_EGM2008"] = _v["cero_icesat2"]
hist = json.load(open(D + "02_calibracion_swot/historico_geolab.json"))
LARGO = reglas["_largo_eje_km"]
USAR = ["bahia_negra", "fuerte_olimpo", "isla_margarita", "vallemi", "concepcion", "puerto_antequera", "rosario", "asuncion", "villeta", "alberdi", "pilar", "humaita"]
KM = np.array([reglas[k]["km_eje"] for k in USAR]); Z0 = np.array([ceros[k]["cero_m_EGM2008"] for k in USAR])
lect = {}
for r_ in csv.DictReader(open(D + "02_calibracion_swot/niveles_dmh_geolab.csv")): lect.setdefault(r_["estacion"], {})[r_["fecha"]] = float(r_["nivel_m"])
def nivel_dia(e, fecha):
    s = lect[e]; f = sorted(s); t = lambda x: dt.date.fromisoformat(x).toordinal()
    return float(np.interp(t(fecha), [t(x) for x in f], [s[x] for x in f]))
ESC = []
for d in range(1, 20):
    fe = f"2026-12-{d:02d}"; ESC.append(dict(clave=f"serie_{fe}", niv=np.array([nivel_dia(e, fe) for e in USAR])))
REC = np.array([max(hist[e]["max"], nivel_dia(e, "2026-12-19")) for e in USAR])
for inc, nom in [(0, "record"), (0.5, "record_mas_0p5m"), (1.0, "record_mas_1m"), (1.5, "record_mas_1p5m"), (2.0, "record_mas_2m")]:
    ESC.append(dict(clave=nom, niv=REC + inc))
def superficie(e):
    z = Z0 + e["niv"]
    s1 = (z[1] - z[0]) / (KM[1] - KM[0]); s2 = (z[-1] - z[-2]) / (KM[-1] - KM[-2])
    return np.r_[0.0, KM, LARGO], np.r_[z[0] - s1 * KM[0], z, z[-1] + s2 * (LARGO - KM[-1])]
