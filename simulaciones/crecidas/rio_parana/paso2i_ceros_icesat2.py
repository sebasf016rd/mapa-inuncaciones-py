# Paso 2i: ceros del tramo 1 recalculados con ICESat-2 ATL13 (OpenAltimetry, público).
# Datum: sobre el embalse de Yacyretá ICESat-2 da 83,12 m (16-jun) y SWOT 82,99 m (19-jun) -> misma referencia (EGM2008) a ±0,1 m.
# En el río, SWOT (tramos con calidad "degradada", q=2) se aparta de ICESat-2 hasta 2–3 m (p. ej. tramos 161–171 km: el "salto"
# de 2,5 m entre km 171 y 179 que mostraba SWOT no aparece en ICESat-2, que da una pendiente pareja de ~7 cm/km).
# Cada cruce ICESat-2 (mediana por tramo de 5 km, fecha d, km k) entre dos reglas E1, E2 da una ecuación:
#   (1−t)·(z1 + h1(d)) + t·(z2 + h2(d)) = h_icesat     con t = (k − k1)/(k2 − k1)
# Ita Pirú queda fija en su cero SWOT (42,49; coincide con el río Paraguay en la confluencia a ±0,25 m) y se resuelven los otros 5
# por mínimos cuadrados. Fuera el cruce del km 2,3 (pie del vertedero de Aña Cuá, aguas arriba de Ayolas).
import json, sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import superficie_T1 as S
ice = [c for c in json.load(open("03_verificacion_icesat2/cruce_icesat2_T1.json")) if c["km"] > 10]
E = S.USAR; K = np.array([S.R[e]["km_eje"] for e in E]); Z = dict(zip(E, S.Z0))
LIB = E[:-1]   # incógnitas
A = []; y = []; info = []
for c in ice:
    j = int(np.searchsorted(K, c["km"])) - 1
    if j < 0 or j >= len(E) - 1: continue
    e1, e2 = E[j], E[j + 1]; t = (c["km"] - K[j]) / (K[j + 1] - K[j])
    h1 = S.nivel_dia(S.lect, e1, c["fecha"])[0]; h2 = S.nivel_dia(S.lect, e2, c["fecha"])[0]
    fila = np.zeros(len(LIB)); rhs = c["h_icesat"] - (1 - t) * h1 - t * h2
    for e, w in ((e1, 1 - t), (e2, t)):
        if e in LIB: fila[LIB.index(e)] += w
        else: rhs -= w * Z[e]
    A.append(fila); y.append(rhs); info.append((c["fecha"], c["km"], e1, e2, round(t, 2)))
A = np.array(A); y = np.array(y)
z, *_ = np.linalg.lstsq(A, y, rcond=None)
res = y - A @ z
cov = np.linalg.pinv(A.T @ A) * (res @ res) / max(len(y) - len(LIB), 1)
print("cruces usados", len(y), " residuo RMS", round(float(np.sqrt((res ** 2).mean())), 2), "m")
for i, r in zip(info, res): print("  ", i, f"residuo {r:+.2f}")
out = {}
for e, v, s in zip(LIB, z, np.sqrt(np.diag(cov))):
    out[e] = dict(cero_icesat2=round(float(v), 3), error_est=round(float(s), 3), cero_actual=Z[e], diferencia=round(float(v - Z[e]), 3))
    print(f"{e:15s} cero ICESat-2 {v:7.3f} ± {s:.2f}   actual {Z[e]:7.3f}   diferencia {v - Z[e]:+.2f} m")
out["ita_piru"] = dict(cero_icesat2=Z["ita_piru"], fijo=True)
json.dump(out, open("03_verificacion_icesat2/ceros_T1_icesat2.json", "w"), indent=1)
