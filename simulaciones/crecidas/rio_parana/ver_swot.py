import json, csv, collections
main = json.load(open("02_calibracion_swot/sword_tramos_parana.json"))
info = {}
for x in main: info.setdefault(str(x["reach_id"]), []).append(x)
obs = collections.defaultdict(list); n = collections.Counter()
for r in csv.DictReader(open("02_calibracion_swot/swot_crudo.csv")):
    try: w = float(r["wse"]); q = int(float(r["reach_q"])); u = float(r["wse_u"]); dk = float(r["dark_frac"])
    except: n["mal"] += 1; continue
    if w < -100: n["nodata"] += 1; continue
    for x in info[r["reach_id"]]:
        obs[(x["tramo"], r["time_str"][:10])].append((round(x["km_eje"], 1), round(w, 2), q, round(u, 2), round(dk, 2), round(x["dist_eje_m"])))
print(n)
for k in sorted(obs):
    print(k, sorted(obs[k]))
