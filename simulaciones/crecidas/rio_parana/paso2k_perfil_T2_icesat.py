# Paso 2k: perfil del tramo 2 con SWOT + ICESat-2. Para cada tramo SWOT se rehace el ajuste cota = a + b·H_CDE sumando a las pasadas SWOT
# los cruces ICESat-2 cercanos (≤ 40 km; entre los km 180 y 253 no hay tramo SWOT útil), trasladados al km del tramo con la forma del perfil v1 de ese día:
#   pseudo = h_ICESat(k_c) + [z_v1(k_tramo, H) − z_v1(k_c, H)]
# Peso: 4 si el cruce está a ≤ 5 km, 2 si a ≤ 15 km, 1 si a ≤ 40 km (ICESat-2 mide con 2–8 cm de dispersión; SWOT con 15–70 cm).
# ICESat-2 sólo cubre H_CDE 8,6–17,9 m: a nivel de crecida (H > 28 m) el ajuste sigue mandado por SWOT.
import json, sys, os, csv, datetime as dt, collections
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import superficie_T2 as S1
D = "02_calibracion_swot/"
exec(open("paso2d_perfil_T2.py", encoding="utf-8").read().split("aj = []")[0])   # mismas pasadas SWOT limpias: obs[reach] = [(H, wse, fecha)]
ice = json.load(open("03_verificacion_icesat2/cruce_icesat2_T2.json"))
aj = []
for rid, L_ in obs.items():
    if len(L_) < 6 or rid not in {x["reach_id"] for x in S1.AJ}: continue
    kr = main[rid]["km_eje"]
    h = [a for a, _, _ in L_]; w = [b for _, b, _ in L_]; p = [1.0] * len(h); fuente = ["swot"] * len(h)
    for c in ice:
        dk = abs(c["km"] - kr)
        if dk > 40: continue
        kk, zz = S1.superficie(dict(H=c["H_cde"]))
        h.append(c["H_cde"]); w.append(c["h_icesat"] + np.interp(kr, kk, zz) - np.interp(c["km"], kk, zz)); p.append(4.0 if dk <= 5 else 2.0 if dk <= 15 else 1.0); fuente.append("icesat")
    h = np.array(h); w = np.array(w); p = np.array(p); ok = np.ones(len(h), bool)
    for _ in range(3):
        b, a = np.polyfit(h[ok], w[ok], 1, w=np.sqrt(p[ok])); res = w - (a + b * h); s = np.sqrt(np.average(res[ok] ** 2, weights=p[ok]))
        nuevo = np.abs(res) <= max(2.5 * s, 0.4)
        if (nuevo == ok).all(): break
        ok = nuevo
    v1 = next(x for x in S1.AJ if x["reach_id"] == rid)
    ni = sum(1 for f, o in zip(fuente, ok) if f == "icesat" and o)
    aj.append(dict(reach_id=rid, km_eje=round(kr, 2), a=round(float(a), 3), b=round(float(b), 4), n=int(ok.sum()), n_icesat=ni, sigma_m=round(float(s), 3),
                   cambio_en_H10=round(float((a + b * 10) - (v1["a"] + v1["b"] * 10)), 2), cambio_en_H33=round(float((a + b * 33) - (v1["a"] + v1["b"] * 33)), 2)))
aj.sort(key=lambda x: x["km_eje"])
print(" km     a + b·H          n (ICESat)  σ     cambio vs v1 con CDE 10 m | 33 m")
for x in aj: print(f"{x['km_eje']:6.1f}  {x['a']:7.2f} + {x['b']:.3f}·H  {x['n']:3d} ({x['n_icesat']})  {x['sigma_m']:.2f}   {x['cambio_en_H10']:+.2f} | {x['cambio_en_H33']:+.2f}")
json.dump(aj, open(D + "perfil_swot_icesat_T2.json", "w"), indent=1)
