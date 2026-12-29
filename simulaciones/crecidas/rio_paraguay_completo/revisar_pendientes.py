# pendiente de la superficie del agua entre reglas consecutivas (control de ceros)
import json, csv
c = json.load(open("02_calibracion_swot/ceros_calibrados.json")); h = json.load(open("02_calibracion_swot/historico_geolab.json"))
niv = {(r["estacion"], r["fecha"]): float(r["nivel_m"]) for r in csv.DictReader(open("02_calibracion_swot/niveles_dmh_geolab.csv"))}
U = ["bahia_negra", "fuerte_olimpo", "isla_margarita", "vallemi", "concepcion", "puerto_antequera", "rosario", "asuncion", "ita_enramada", "villeta", "alberdi", "pilar", "humaita"]
for fecha in ["2026-12-19", "2026-09-30", "rec"]:
    print("==", fecha); prev = None
    for e in U:
        hh = max(h[e]["max"], niv[(e, "2026-12-19")]) if fecha == "rec" else niv.get((e, fecha))
        if hh is None: continue
        z = c[e]["cero_m_EGM2008"] + hh; km = c[e]["km_eje"]
        print(f"{e:17s} km {km:7.1f} cota {z:6.2f} " + ("" if prev is None else f"pend {100*(prev[1]-z)/(km-prev[0]):5.1f} cm/km")); prev = (km, z)
