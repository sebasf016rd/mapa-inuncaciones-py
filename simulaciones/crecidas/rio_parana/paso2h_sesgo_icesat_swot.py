# Paso 2h: diferencia sistemática ICESat-2 (ATL13 OpenAltimetry) − SWOT donde ambos miden el mismo lugar (km 85–215 del T1).
# SWOT del tramo a ≤ 4 km de la pasada ICESat, fecha a ≤ 12 días, corregido por el cambio de lectura de la regla más cercana entre ambas fechas.
import json, csv, sys, os, datetime as dt, statistics as st
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import superficie_T1 as S
D = "02_calibracion_swot/"
ice = json.load(open("03_verificacion_icesat2/cruce_icesat2_T1.json"))
main = {str(x["reach_id"]): x["km_eje"] for x in json.load(open(D + "sword_tramos_parana.json")) if x["tramo"] == "T1" and x["dist_eje_m"] <= 2500}
FUERA = {"64251100353", "64251100341", "64251100203", "64251100291", "64241000011"}
sw = []
for r in csv.DictReader(open(D + "swot_crudo.csv")):
    if r["reach_id"] not in main or r["reach_id"] in FUERA: continue
    try: w = float(r["wse"]); q = int(float(r["reach_q"])); u = float(r["wse_u"]); dk = float(r["dark_frac"])
    except Exception: continue
    if w < 0 or q > 2 or u > 0.3 or dk > 0.5: continue
    sw.append((r["time_str"][:10], main[r["reach_id"]], w))
def cerca(km): return min(S.USAR, key=lambda e: abs(S.R[e]["km_eje"] - km))
dif = []
for c in ice:
    if c["km"] < 85: continue
    e = cerca(c["km"]); hi = S.nivel_dia(S.lect, e, c["fecha"])[0]
    for f, k, w in sw:
        if abs(k - c["km"]) > 4: continue
        dd = abs((dt.date.fromisoformat(f) - dt.date.fromisoformat(c["fecha"])).days)
        if dd > 12: continue
        hs = S.nivel_dia(S.lect, e, f)[0]
        dif.append((c["fecha"], c["km"], f, round(k, 1), round(c["h_icesat"] - (w + hi - hs), 2), e))
for x in dif: print(x)
v = [x[4] for x in dif]; med = st.median(v); mad = st.median([abs(a - med) for a in v]); b = [a for a in v if abs(a - med) <= max(3 * 1.4826 * mad, 0.3)]
print(f"\nICESat − SWOT: mediana {st.median(b):+.2f} m, desvío {st.pstdev(b):.2f}, n {len(b)}/{len(v)}")
json.dump(dict(sesgo_icesat_menos_swot_m=round(st.median(b), 3), desvio=round(st.pstdev(b), 3), n=len(b), pares=dif), open("03_verificacion_icesat2/sesgo_icesat_swot.json", "w"), indent=1)
