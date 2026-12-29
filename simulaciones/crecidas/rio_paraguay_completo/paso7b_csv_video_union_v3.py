# CSV de la unión con el formato que usa paso6_video_tramo.py (orden: serie 1–19 dic y luego escenarios)
import csv
C = list(csv.DictReader(open("v3/centro_concepcion_rosario/areas_inundadas.csv", encoding="utf-8-sig")))
U = {r["escenario"]: r for r in csv.DictReader(open("v3/union/areas_inundadas_rio_completo.csv", encoding="utf-8-sig"))}
out = []
for r in C:
    f = {k: v for k, v in r.items() if k in ("escenario", "lecturas_reales") or k.startswith("nivel_")}
    f["area_fuera_agua_permanente_km2"] = U[r["escenario"]]["total_fuera_agua_permanente_km2"]; out.append(f)
with open("v3/union/areas_inundadas.csv", "w", newline="", encoding="utf-8-sig") as fo:
    w = csv.DictWriter(fo, list(out[0].keys())); w.writeheader(); w.writerows(out)
