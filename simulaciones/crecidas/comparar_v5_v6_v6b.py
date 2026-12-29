# Áreas fuera del cauce permanente y CSI Sentinel-1 (15–27 dic) por versión: v5 (Copernicus), v6 (FABDEM), v6b (híbrido)
import csv, json
def rd(f): return {r["escenario"]: r for r in csv.DictReader(open(f, encoding="utf-8-sig"))}
VER = {"v5": ("rio_paraguay_completo/v5_hasta27dic", "rio_parana/T1_v5_serie27dic", "rio_parana/T2_v4_serie27dic", "rio_parana/union_confluencia_v5"),
       "v6": ("rio_paraguay_completo/v6_fabdem", "rio_parana/T1_v6_fabdem", "rio_parana/T2_v5_fabdem", "rio_parana/union_confluencia_v6_fabdem"),
       "v6b": ("rio_paraguay_completo/v6b_hibrida", "rio_parana/T1_v6b_hibrida", "rio_parana/T2_v5b_hibrida", "rio_parana/union_confluencia_v6b_hibrida")}
A = {}
for v, (py, t1, t2, e) in VER.items():
    U = rd(py + "/union/areas_inundadas_rio_completo.csv"); T1 = rd(t1 + "/areas_inundadas.csv"); T2 = rd(t2 + "/areas_inundadas.csv"); E = rd(e + "/empalme_confluencia.csv")
    for k, u in U.items():
        p = float(u["total_fuera_agua_permanente_km2"]); a1 = float(T1[k]["area_fuera_agua_permanente_km2"]); a2 = float(T2[k]["area_fuera_agua_permanente_km2"]); s = float(E[k]["solape_km2"])
        A.setdefault(k, {})[v] = (p, round(p + a1 + a2 - s, 1), a1, a2)
w = csv.writer(open("areas_fuera_cauce_v5_v6_v6b.csv", "w", newline="", encoding="utf-8-sig"))
w.writerow(["escenario"] + [f"{v}_{c}" for v in VER for c in ("paraguay_km2", "dos_rios_km2", "T1_km2", "T2_km2")])
for k, d in A.items(): w.writerow([k] + [x for v in VER for x in d[v]])
print("escenario          | río Paraguay v5 / v6 / v6b      | dos ríos v5 / v6 / v6b")
for k in ("serie_2026-12-19", "serie_2026-12-27", "record", "record_mas_1m", "record_mas_2m", "record_mas_3m", "record_mas_4m"):
    d = A[k]; print(f"{k:18s} | " + " / ".join(f"{d[v][0]:6.0f}" for v in VER) + " | " + " / ".join(f"{d[v][1]:6.0f}" for v in VER))
TR = {"norte": "{0}/norte", "centro": "{0}/centro_concepcion_rosario", "sur": "{0}/sur", "T1": "{1}", "T2": "{2}"}
print("\nCSI Sentinel-1 (VH < −18 dB; pasadas con ≥300 km² cubiertos y ≥5 km² de agua en radar)")
for v, p in VER.items():
    tp = fp = fn = 0; fila = []
    for t, pat in TR.items():
        J = json.load(open(pat.format(*p) + "/sentinel1_27dic/comparacion.json"))
        for k, z in J.items():
            if not k.endswith("<-18") or z["cubierto_km2"] < 300 or z["radar_km2"] < 5: continue
            a = z["ambos_km2"]; tp += a; fp += z["modelo_km2"] - a; fn += z["radar_km2"] - a; fila.append(f"{t} {k[:5]} {z['CSI']:.3f}")
    print(f"{v:4s}: CSI global {tp/(tp+fp+fn):.3f} | modelo confirmado {100*tp/(tp+fp):.1f}% | radar dentro del modelo {100*tp/(tp+fn):.1f}% | " + ", ".join(fila))
