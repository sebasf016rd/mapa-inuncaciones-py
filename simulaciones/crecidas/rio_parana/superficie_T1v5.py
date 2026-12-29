# v5 (27-dic-2026): igual que T1 v3 pero con lecturas GeoLab hasta el 27-dic (../lecturas_27dic), serie 1–27 dic y escenarios récord…+4 m.
# El récord se recalcula solo (máximo de la serie, ahora hasta el 27-dic); el punto de la confluencia usa el récord NUEVO del río Paraguay.
# v3: igual que v2 (ceros ICESat-2 del Paraná) pero el punto de la confluencia sale del río Paraguay v3.
# v2: igual que superficie_T1.py pero con los ceros de ICESat-2 (03_verificacion_icesat2/ceros_T1_icesat2.json; Ita Pirú sigue SWOT).
# Superficie del agua del tramo 1 (Yacyretá–confluencia): cero + lectura en cada regla, lineal por km de eje.
# Aguas arriba de Ayolas: constante (nivel de Ayolas). En la confluencia (km del fin del eje del río Paraguay) se agrega
# un punto con el nivel que ya tiene la superficie del río Paraguay (union) en su extremo, para empalmar sin salto.
# Aguas abajo de la confluencia: constante.
import json, csv, datetime as dt
import numpy as np
PY = "D:/KAO/test/Floods Itapua/crecidas_rios/rio_paraguay_completo/"
D = "02_calibracion_swot/"
R = json.load(open("01_ejes/reglas_sobre_eje.json"))["T1"]; ceros = json.load(open(D + "ceros_T1.json"))
hist = json.load(open(D + "historico_geolab.json"))
LARGO = R["_largo_eje_km"]; KCONF = R["_confluencia_km"]
# Paso de Patria fuera: desvío del cero 0,64 m y pendiente con Ita Pirú (6 km) que cambia de signo día a día (como Ita Enramada)
USAR = ["ayolas", "coratei", "panchito_lopez", "cerrito", "ita_cora", "ita_piru"]
# récord = máximo del registro de GeoLab o la lectura actual si es mayor; Ita Pirú: GeoLab da 9,94 m el 08-may-2021 (año de
# bajante histórica, dudoso) -> se usa el máximo de la serie diaria
REC_FIJO = {"ita_piru": None}
def lecturas(fn):
    L = {}
    for r_ in csv.DictReader(open(fn)): L.setdefault(r_["estacion"], {})[r_["fecha"]] = float(r_["nivel_m"])
    return L
LN = "D:/KAO/test/Floods Itapua/crecidas_rios/lecturas_27dic/"; lect = lecturas(LN + "niveles_dmh_geolab_27dic.csv"); lect_py = lect
def nivel_dia(L, e, fecha):
    s = L[e]; f = sorted(s); t = lambda x: dt.date.fromisoformat(x).toordinal()
    return float(np.interp(t(fecha), [t(x) for x in f], [s[x] for x in f])), fecha in s
# --- superficie del río Paraguay en su extremo (misma regla que paso3_simular.py del Paraguay)
rpy = json.load(open(PY + "01_eje/reglas_sobre_eje.json")); cpy = json.load(open(PY + "02_calibracion_swot/ceros_calibrados.json"))
for _k, _v in json.load(open(PY + "03_verificacion_icesat2/ceros_icesat2_rio_paraguay.json"))["ceros"].items(): cpy[_k]["cero_m_EGM2008"] = _v["cero_icesat2"]   # v3: Paraguay con ceros ICESat-2
hpy = json.load(open(PY + "02_calibracion_swot/historico_geolab.json"))
USAR_PY = [k for k in ["bahia_negra", "fuerte_olimpo", "isla_margarita", "vallemi", "concepcion", "puerto_antequera", "rosario",
                       "asuncion", "villeta", "alberdi", "pilar", "humaita"] if cpy.get(k, {}).get("cero_m_EGM2008") is not None]
KPY = np.array([rpy[k]["km_eje"] for k in USAR_PY]); ZPY = np.array([cpy[k]["cero_m_EGM2008"] for k in USAR_PY]); LPY = rpy["_largo_eje_km"]
REC_PY = np.array([max(hpy[e]["max"], max(v for f_, v in lect_py[e].items() if f_ <= "2026-12-27")) for e in USAR_PY])
def fin_paraguay(niv_py):
    z = ZPY + niv_py; s2 = (z[-1] - z[-2]) / (KPY[-1] - KPY[-2]); return float(z[-1] + s2 * (LPY - KPY[-1]))
KM = np.array([R[k]["km_eje"] for k in USAR])
CI = json.load(open("03_verificacion_icesat2/ceros_T1_icesat2.json")); Z0 = np.array([CI[k]["cero_icesat2"] for k in USAR])
def rec(e):
    serie = max(lect[e].values())
    return serie if e in REC_FIJO else max(hist[e]["max"], serie)
REC = np.array([rec(e) for e in USAR])
ESC = []
for d in range(1, 28):
    fe = f"2026-12-{d:02d}"; nv = [nivel_dia(lect, e, fe) for e in USAR]
    ESC.append(dict(clave=f"serie_{fe}", niv=np.array([v for v, _ in nv]), obs=sum(o for _, o in nv),
                    conf=fin_paraguay(np.array([nivel_dia(lect_py, e, fe)[0] for e in USAR_PY]))))
for inc, nom in [(0, "record"), (0.5, "record_mas_0p5m"), (1.0, "record_mas_1m"), (1.5, "record_mas_1p5m"), (2.0, "record_mas_2m"), (2.5, "record_mas_2p5m"), (3.0, "record_mas_3m"), (3.5, "record_mas_3p5m"), (4.0, "record_mas_4m")]:
    ESC.append(dict(clave=nom, niv=REC + inc, obs=0, conf=fin_paraguay(REC_PY + inc)))
def superficie(e):
    z = Z0 + e["niv"]
    kk = np.r_[0.0, KM, KCONF, LARGO]; zz = np.r_[z[0], z, e["conf"], e["conf"]]
    return kk, zz
DESCRIPCION = "v5 (lecturas hasta 27-dic) sobre v3 = v2 con el nivel del río Paraguay v3 en la confluencia; reglas usadas " + ", ".join(USAR) + " + empalme con el río Paraguay en la confluencia; récord " + \
    ", ".join(f"{e} {v:.2f}" for e, v in zip(USAR, REC))
def columnas(e):
    d = {f"nivel_{k}": round(float(v), 2) for k, v in zip(USAR, e["niv"])}
    d["cota_confluencia_rio_paraguay"] = round(e["conf"], 2); return d
def lecturas_reales(e): return f"{e['obs']}/{len(USAR)}" + ("" if e['obs'] == len(USAR) else " parcial")
if __name__ == "__main__":
    for e in ESC:
        z = Z0 + e["niv"]
        print(f"{e['clave']:20s} Ita Pirú {z[-1]:.2f}  confluencia (río Paraguay) {e['conf']:.2f}  diferencia {z[-1]-e['conf']:+.2f} m")
    print("récords:", dict(zip(USAR, REC)))
