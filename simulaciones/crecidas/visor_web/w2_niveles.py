# Visor web, paso 2: niveles.json (formato en herramientas/CRECIDAS.md del repo): cota del agua cada 0,5 km del eje global
# para cada escenario, con las mismas superficies que las simulaciones finales: río Paraguay v3, Paraná T1 v3 y T2 v2.
import json, csv, os, sys, importlib
import numpy as np
RC = "D:/KAO/test/Floods Itapua/crecidas_rios/"
def modulo(carpeta, nombre):
    os.chdir(RC + carpeta); sys.path.insert(0, RC + carpeta); return importlib.import_module(nombre)
PY = modulo("rio_paraguay_completo", "superficie_v3")
T1 = modulo("rio_parana", "superficie_T1v3")
T2 = modulo("rio_parana", "superficie_T2v2")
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
A_PY = {r["escenario"]: float(r["norte_km2"]) + float(r["centro_km2"]) for r in csv.DictReader(open(RC + "rio_paraguay_completo/v3/union/areas_inundadas_rio_completo.csv", encoding="utf-8-sig"))}
A_CONF = area(RC + "rio_parana/union_confluencia_v3/empalme_confluencia.csv", "total_sin_doble_conteo_km2")
A_T2 = area(RC + "rio_parana/T2_itaipu_itacua_v2/areas_inundadas.csv")
ETQ = dict(record="Récord", record_mas_0p5m="Récord +0,5 m", record_mas_1m="Récord +1 m", record_mas_1p5m="Récord +1,5 m", record_mas_2m="Récord +2 m")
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
os.makedirs(RC + "web/datos", exist_ok=True)
json.dump(out, open(RC + "web/datos/niveles.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print(N, "puntos;", len(esc), "escenarios;", os.path.getsize(RC + "web/datos/niveles.json") // 1024, "KB")
for e in esc: print(f"{e['etiqueta']:15s} {e['km2']:9.1f} km²")
