# Visor web, paso 2: niveles.json (formato en herramientas/CRECIDAS.md del repo): cota del agua cada 0,5 km del eje global
# para cada escenario. v6b (29-dic): río Paraguay v5/v6b (superficie_py_v5.py), Paraná T1 v5/v6b y T2 v4/v5b; serie 1–27 dic + récord nuevo … +4 m.
import json, csv, os, sys, importlib
import numpy as np
RC = "D:/KAO/test/Floods Itapua/crecidas_rios/"
def modulo(carpeta, nombre):
    os.chdir(RC + carpeta); sys.path.insert(0, RC + carpeta); return importlib.import_module(nombre)
sys.path.insert(0, RC + "web_v6b/scripts"); os.chdir(RC + "rio_paraguay_completo"); import superficie_py_v5 as PY
T1 = modulo("rio_parana", "superficie_T1v5")
T2 = modulo("rio_parana", "superficie_T2v4")
SPASO = 0.5; N = int(round((1600 + T2.LARGO) / SPASO)) + 1
km = np.arange(N) * SPASO
NOMBRES = dict(bahia_negra="Bahía Negra", fuerte_olimpo="Fuerte Olimpo", isla_margarita="Isla Margarita", vallemi="Vallemí", concepcion="Concepción",
               puerto_antequera="Puerto Antequera", rosario="Rosario", asuncion="Asunción", villeta="Villeta", alberdi="Alberdi", pilar="Pilar",
               humaita="Humaitá", ayolas="Ayolas", coratei="Corateí", panchito_lopez="Panchito López", cerrito="Cerrito", ita_cora="Itá Corá",
               ita_piru="Itá Pirú", cde="Ciudad del Este")
reglas = [dict(id=e, nombre=NOMBRES[e], rio="Paraguay", km=round(float(k), 1)) for e, k in zip(PY.USAR, PY.KM)]
reglas += [dict(id=e, nombre=NOMBRES[e], rio="Paraná", km=round(1300 + float(k), 1)) for e, k in zip(T1.USAR, T1.KM)]
reglas += [dict(id="cde", nombre=NOMBRES["cde"], rio="Paraná", km=round(1600 + T2.R["cde"]["km_eje"], 1))]
def area(csvf, col="area_fuera_agua_permanente_km2"):
    return {r["escenario"]: float(r[col]) for r in csv.DictReader(open(csvf, encoding="utf-8-sig"))}
A_PY = {r["escenario"]: float(r["norte_km2"]) + float(r["centro_km2"]) for r in csv.DictReader(open(RC + "rio_paraguay_completo/v6b_hibrida/union/areas_inundadas_rio_completo.csv", encoding="utf-8-sig"))}
A_CONF = area(RC + "rio_parana/union_confluencia_v6b_hibrida/empalme_confluencia.csv", "total_sin_doble_conteo_km2")
A_T2 = area(RC + "rio_parana/T2_v5b_hibrida/areas_inundadas.csv")
ETQ = dict(record="Récord al 27/12", **{f"record_mas_{k}m": f"Récord al 27/12 +{v} m" for k, v in [("0p5", "0,5"), ("1", "1"), ("1p5", "1,5"), ("2", "2"), ("2p5", "2,5"), ("3", "3"), ("3p5", "3,5"), ("4", "4")]})
esc = []
for ep, e1, e2 in zip(PY.ESC, T1.ESC, T2.ESC):
    cl = ep["clave"]; assert cl == e1["clave"] == e2["clave"], (cl, e1["clave"], e2["clave"])
    k0, z0 = PY.superficie(ep); k1, z1 = T1.superficie(e1); k2, z2 = T2.superficie(e2)
    w = np.where(km < 1300 - 30, np.interp(np.minimum(km, PY.LARGO), k0, z0),
        np.where(km < 1600 - 30, np.interp(np.clip(km - 1300, 0, T1.LARGO), k1, z1), np.interp(np.clip(km - 1600, 0, T2.LARGO), k2, z2)))
    cm = np.round(w * 100).astype(int); d = np.r_[cm[0], np.diff(cm)]
    lec = {e: round(float(v), 2) for e, v in zip(PY.USAR, ep["niv"])}
    lec.update({e: round(float(v), 2) for e, v in zip(T1.USAR, e1["niv"])}); lec["cde"] = round(float(e2["H"]), 2)
    serie = cl.startswith("serie_"); f = cl[6:]
    esc.append(dict(id=f if serie else cl, tipo="serie" if serie else "escenario", etiqueta=f"{f[8:10]}/{f[5:7]}/{f[:4]}" if serie else ETQ[cl],
                    km2=round(A_PY[cl] + A_CONF[cl] + A_T2[cl], 1), reglas=lec, wse=[int(x) for x in d]))
validos = [[0, int(PY.LARGO / SPASO) + 1], [int(1300 / SPASO), int((1300 + T1.LARGO) / SPASO) + 1], [int(1600 / SPASO), N - 1]]
out = dict(spaso=SPASO, validos=validos, reglas=reglas, escenarios=esc)
os.makedirs(RC + "web_v6b/datos", exist_ok=True)
json.dump(out, open(RC + "web_v6b/datos/niveles.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(N, "puntos;", len(esc), "escenarios;", os.path.getsize(RC + "web_v6b/datos/niveles.json") // 1024, "KB")
for e in esc: print(f"{e['etiqueta']:15s} {e['km2']:9.1f} km²")
