# Paso 2d: tramo 2 (Itaipú–Itacuá). Una sola regla útil (Ciudad del Este, km 10,5). La superficie se arma con la forma de las
# pasadas SWOT: para cada tramo SWORD limpio se ajusta wse = a + b·H_CDE (H = lectura de CDE del día, interpolada si falta ese día,
# sólo si hay lectura a ≤ 3 días). Así cada escenario de CDE da una cota en cada tramo y se interpola por km de eje.
# Fuera: 97–150 km (cañón: valores de 105–194 m, ecos del borde), 243 (fijo 83–85 m: no sigue al río), tramos a > 2,5 km del eje.
import json, csv, datetime as dt, collections
import numpy as np
D = "02_calibracion_swot/"
main = {str(x["reach_id"]): x for x in json.load(open(D + "sword_tramos_parana.json")) if x["tramo"] == "T2"}
EXCL_KM = lambda k: 95 < k < 155 or 240 < k < 246
L = {r["fecha"]: float(r["nivel_m"]) for r in csv.DictReader(open(D + "niveles_dmh_geolab.csv")) if r["estacion"] == "cde"}
fe = sorted(L); tt = np.array([dt.date.fromisoformat(f).toordinal() for f in fe]); hh = np.array([L[f] for f in fe])
def H(f):
    t = dt.date.fromisoformat(f).toordinal()
    if np.abs(tt - t).min() > 3 or t > tt.max() or t < tt.min(): return None
    return float(np.interp(t, tt, hh))
obs = collections.defaultdict(list)
for r in csv.DictReader(open(D + "swot_crudo.csv")):
    x = main.get(r["reach_id"])
    if not x or x["dist_eje_m"] > 2500 or EXCL_KM(x["km_eje"]): continue
    try: w = float(r["wse"]); u = float(r["wse_u"]); dk = float(r["dark_frac"]); q = int(float(r["reach_q"]))
    except Exception: continue
    if w < 0 or u > 0.3 or dk > 0.5 or q > 2: continue
    h = H(r["time_str"][:10])
    if h is not None: obs[r["reach_id"]].append((h, w, r["time_str"][:10]))
aj = []
for rid, L_ in obs.items():
    if len(L_) < 6: continue
    h = np.array([a for a, _, _ in L_]); w = np.array([b for _, b, _ in L_]); ok = np.ones(len(h), bool)
    for _ in range(3):
        b, a = np.polyfit(h[ok], w[ok], 1); res = w - (a + b * h); s = np.std(res[ok])
        nuevo = np.abs(res) <= max(2.5 * s, 0.4)
        if (nuevo == ok).all(): break
        ok = nuevo
    aj.append(dict(reach_id=rid, km_eje=round(main[rid]["km_eje"], 2), a=round(float(a), 3), b=round(float(b), 4), n=int(ok.sum()), n_total=len(h),
                   sigma_m=round(float(np.std(res[ok])), 3), H_min=round(float(h[ok].min()), 2), H_max=round(float(h[ok].max()), 2)))
aj.sort(key=lambda x: x["km_eje"])
print("tramo SWORD        km    cota = a + b·H_CDE      n    σ (m)   rango H observado")
for x in aj: print(f"{x['reach_id']}  {x['km_eje']:6.1f}  {x['a']:7.2f} + {x['b']:.3f}·H   {x['n']:2d}/{x['n_total']:<2d}  {x['sigma_m']:.2f}   {x['H_min']}–{x['H_max']}")
json.dump(aj, open(D + "perfil_swot_T2.json", "w"), indent=1)
# cero de la regla CDE: cota del perfil en km 10,5 menos la lectura (si b ≈ 1 es constante)
R = json.load(open("01_ejes/reglas_sobre_eje.json"))["T2"]; kc = R["cde"]["km_eje"]
k = np.array([x["km_eje"] for x in aj]); A = np.array([x["a"] for x in aj]); Bb = np.array([x["b"] for x in aj])
for Hc in (10, 20, 30):
    z = A + Bb * Hc; s0 = (z[1] - z[0]) / (k[1] - k[0]); zc = z[0] + s0 * (kc - k[0])
    print(f"H_CDE {Hc} m -> cota en CDE {zc:.2f} m, cero equivalente {zc - Hc:.2f} m")
print("\npendiente media (cm/km) según el nivel en CDE:")
for Hc in (8, 15, 22, 29, 33, 35):
    z = A + Bb * Hc
    def p(k0, k1): return 100 * (np.interp(k0, k, z) - np.interp(k1, k, z)) / (k1 - k0)
    print(f"  H {Hc:4.1f}: km 12–83 {p(12.3, 82.6):5.1f} | 83–165 {p(82.6, 165.1):5.1f} | 165–280 {p(165.1, 279.8):5.1f} | 280–336 {p(279.8, 335.6):5.1f}")
