# Paso 2c: ceros de las reglas del tramo 1 (aguas abajo de Yacyretá) con SWOT
# Filtros: reach_q ≤ 2 (en el Paraná casi todo viene con q=2), wse_u ≤ 0.3 m, dark_frac ≤ 0.5, tramo a ≤ 2,5 km del eje,
# fuera: tramo del embalse (lakeflag), 64251100291 (da 58–79 m, contaminado), 64241000011 (es del río Paraguay).
# Además, por tramo, se descartan las pasadas cuya anomalía (wse − lectura de la regla más cercana) es atípica.
# cero = mediana(WSE interpolada en la regla − lectura del mismo día); interpolación entre tramos a ≤ 30 km;
# sin tramos a ambos lados: extrapolación con los dos tramos más cercanos (hasta 15 km; Ayolas/Corateí hasta 75 km, poco confiable).
import json, csv, statistics as st, collections
import numpy as np
D = "02_calibracion_swot/"
R = json.load(open("01_ejes/reglas_sobre_eje.json"))["T1"]
main = [x for x in json.load(open(D + "sword_tramos_parana.json")) if x["tramo"] == "T1"]
FUERA = {"64251100353", "64251100341", "64251100203", "64251100291", "64241000011"}
rkm = {str(x["reach_id"]): x["km_eje"] for x in main if x["dist_eje_m"] <= 2500 and str(x["reach_id"]) not in FUERA}
obs = collections.defaultdict(dict); malas = 0
for row in csv.DictReader(open(D + "swot_crudo.csv")):
    try: w = float(row["wse"]); q = int(float(row["reach_q"])); u = float(row["wse_u"]); dk = float(row["dark_frac"])
    except Exception: continue
    if row["reach_id"] not in rkm: continue
    if w < -100 or q > 2 or u > 0.3 or dk > 0.5: malas += 1; continue
    obs[row["time_str"][:10]][row["reach_id"]] = w
niv = {}
for row in csv.DictReader(open(D + "niveles_dmh_geolab.csv")): niv[(row["estacion"], row["fecha"])] = float(row["nivel_m"])
# limpieza por tramo SWORD: anomalía = wse − lectura de la regla más cercana el mismo día; fuera lo que se aparte
# más de max(3·MAD, 0,5 m) de la mediana de ese tramo (pasadas absurdas tipo 23 m u 83 m)
cerca = {r: min((e for e in R if not e.startswith("_")), key=lambda e: abs(R[e]["km_eje"] - k)) for r, k in rkm.items()}
an = collections.defaultdict(list)
for f, dd in obs.items():
    for r, w in dd.items():
        if (cerca[r], f) in niv: an[r].append((f, w - niv[(cerca[r], f)]))
desc = 0
for r, L in an.items():
    v = [x for _, x in L]; md = st.median(v); mad = st.median([abs(x - md) for x in v]); lim = max(3 * 1.4826 * mad, 0.5)
    for f, x in L:
        if abs(x - md) > lim: obs[f].pop(r); desc += 1
print("pasadas descartadas por calidad", malas, "por atípicas en su tramo", desc)
DW = json.load(open(D + "dem_agua_T1.json"))
DEMF = {e: DW[str(round(R[e]["km_eje"], 1))] for e in ("ayolas", "coratei", "panchito_lopez")}
DEMR = {r: DW[str(round(k, 1))] for r, k in rkm.items() if str(round(k, 1)) in DW and DW[str(round(k, 1))]}
print("forma DEM: reglas", DEMF, "tramos de referencia", {rkm[r]: v for r, v in DEMR.items()})
res = {}; pares = []
for E, v in R.items():
    if E.startswith("_"): continue
    k0 = v["km_eje"]; br = []; ex = []
    lim_ex = 75 if E in ("ayolas", "coratei") else 15
    for fecha, dd in sorted(obs.items()):
        if (E, fecha) not in niv: continue
        pts = sorted((rkm[r], w) for r, w in dd.items())
        up = [p for p in pts if p[0] <= k0]; dn = [p for p in pts if p[0] >= k0]
        if up and dn and dn[0][0] - up[-1][0] <= 30: a, b = up[-1], dn[0]; dest = br
        elif len(dn) >= 2 and dn[0][0] - k0 <= lim_ex and dn[-1][0] - dn[0][0] >= 15:
            a = dn[0]; b = min(dn[1:], key=lambda p: abs(p[0] - dn[0][0] - 25)); dest = ex
        elif len(up) >= 2 and k0 - up[-1][0] <= 15 and up[-1][0] - up[-2][0] <= 30: a, b = up[-2], up[-1]; dest = ex
        else: continue
        t = 0 if b[0] == a[0] else (k0 - a[0]) / (b[0] - a[0]); wse = a[1] + t * (b[1] - a[1])
        dest.append((fecha, wse, wse - niv[(E, fecha)], a[0], b[0]))
    usados = br if br else ex
    # Ayolas, Corateí y Panchito López: no hay SWOT útil entre la represa y el km 90. La extrapolación plana da Ayolas ≈ 52,5 m
    # + lectura, 5 m por debajo de la cota mínima de restitución de Yacyretá (58 m, Ley 868/1996) a 20 km aguas arriba:
    # imposible. Se usa la FORMA del pelo de agua del DEM (desnivel DEM entre la regla y los tramos SWOT 90–121) sumada al SWOT.
    if E in DEMF:
        ex = []
        for fecha, dd in sorted(obs.items()):
            if (E, fecha) not in niv: continue
            refs = [(w + DEMF[E] - DEMR[rr]) for rr, w in dd.items() if rr in DEMR]
            if refs: ex.append((fecha, float(np.mean(refs)), float(np.mean(refs)) - niv[(E, fecha)], len(refs), 0))
        usados = ex
    for fecha, wse, dif, ka, kb in usados: pares.append((E, fecha, round(wse, 3), niv[(E, fecha)], round(dif, 3), round(ka, 1), round(kb, 1)))
    difs = [u[2] for u in usados]
    if difs:
        med = st.median(difs); mad = st.median([abs(d - med) for d in difs]); lim = max(3 * 1.4826 * mad, 0.25)
        b = [d for d in difs if abs(d - med) <= lim]; m2 = st.median(b)
        res[E] = dict(cero_m_EGM2008=round(m2, 3), n=len(b), n_total=len(difs), desvio_m=round(st.pstdev(b), 3),
                      min=round(min(b), 3), max=round(max(b), 3), km_eje=k0, metodo=("SWOT (tramos 90–121) + desnivel del DEM" if E in DEMF else "SWOT entre tramos" if br else "SWOT extrapolado (un lado)"))
    else: res[E] = dict(cero_m_EGM2008=None, n=0, km_eje=k0)
    print(f"{E:15s} km {k0:6.1f} cero {res[E]['cero_m_EGM2008']}  n {res[E]['n']}/{res[E].get('n_total',0)}  desvío {res[E].get('desvio_m')}  {res[E].get('metodo','')}")
with open(D + "pares_swot_regla_T1.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["estacion", "fecha", "wse_swot_interp", "lectura_regla", "diferencia", "km_tramo_a", "km_tramo_b"]); w.writerows(pares)
json.dump(res, open(D + "ceros_T1.json", "w"), indent=1)
# coherencia: pendiente de la superficie (cero + lectura) entre reglas, días de diciembre
E_ = [e for e in R if not e.startswith("_") and res[e]["cero_m_EGM2008"] is not None]
print("\npendiente de la superficie entre reglas (cm/km), positiva = baja hacia aguas abajo")
for d in ["2026-12-01", "2026-12-08", "2026-12-15", "2026-12-19"]:
    z = [(R[e]["km_eje"], res[e]["cero_m_EGM2008"] + niv[(e, d)], e) for e in E_ if (e, d) in niv]
    print(d, "  ".join(f"{a[2][:6]}→{b[2][:6]} {100*(a[1]-b[1])/(b[0]-a[0]):.1f}" for a, b in zip(z[:-1], z[1:])),
          " | nivel:", " ".join(f"{e[:6]} {zz:.2f}" for _, zz, e in z))
