# Reglas sin pasadas SWOT útiles (Isla Margarita, Puerto Murtinho): cero por interpolación diaria entre reglas vecinas ya calibradas
# cota(regla, día) = interpolación lineal por km de (cero+lectura) de Fuerte Olimpo y Vallemí; cero = mediana(cota − lectura)
import json, csv, statistics as st
D = "02_calibracion_swot/"
c = json.load(open(D + "ceros_calibrados.json")); rg = json.load(open("01_eje/reglas_sobre_eje.json"))
niv = {}
for r in csv.DictReader(open(D + "niveles_dmh_geolab.csv")): niv.setdefault(r["estacion"], {})[r["fecha"]] = float(r["nivel_m"])
A, B = "fuerte_olimpo", "vallemi"
for E in ["isla_margarita", "puerto_murtinho"]:
    t = (rg[E]["km_eje"] - rg[A]["km_eje"]) / (rg[B]["km_eje"] - rg[A]["km_eje"]); difs = []
    for f, h in niv[E].items():
        if f in niv[A] and f in niv[B]:
            za = c[A]["cero_m_EGM2008"] + niv[A][f]; zb = c[B]["cero_m_EGM2008"] + niv[B][f]
            difs.append(za + t * (zb - za) - h)
    m = st.median(difs)
    c[E] = dict(cero_m_EGM2008=round(m, 3), n=len(difs), desvio_m=round(st.pstdev(difs), 3), min=round(min(difs), 3), max=round(max(difs), 3),
                km_eje=rg[E]["km_eje"], metodo="interpolado entre Fuerte Olimpo y Vallemí (sin SWOT útil)")
    print(E, c[E])
c["bahia_negra"]["metodo"] = "SWOT extrapolado 74 km desde los tramos km 90–100 (no hay tramos útiles más cerca)"
json.dump(c, open(D + "ceros_calibrados.json", "w"), indent=1)
