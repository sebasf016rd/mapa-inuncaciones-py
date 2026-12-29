# Paso 2c: series SWOT RiverSP (Hydrocron) de los tramos SWORD del cauce principal Concepción–Rosario
import requests, json, csv, io, time
reaches = json.load(open("02_calibracion_swot/sword_reaches_zona.json"))
main = [r for r in reaches if r["facc"] > 600000 and str(r["reach_id"]).endswith("1")]
main.sort(key=lambda r: -r["y"])
URL = "https://soto.podaac.earthdatacloud.nasa.gov/hydrocron/v1/timeseries"
fields = "reach_id,time_str,wse,wse_u,reach_q,reach_q_b,dark_frac,xovr_cal_q,ice_clim_f,width,p_lat,p_lon,cycle_id,pass_id"
rows = []
for r in main:
    for coll in ["SWOT_L2_HR_RiverSP_D", None]:
        params = dict(feature="Reach", feature_id=r["reach_id"], start_time="2023-07-01T00:00:00Z",
                      end_time="2026-12-20T23:59:59Z", output="csv", fields=fields)
        if coll: params["collection_name"] = coll
        for k in range(4):
            q = requests.get(URL, params=params, timeout=180)
            if q.status_code in (200, 400, 404): break
            time.sleep(5)
        if q.status_code == 200: break
    if q.status_code != 200:
        print(r["reach_id"], q.status_code, q.text[:150]); continue
    j = q.json(); txt = j["results"]["csv"]
    n = 0
    for row in csv.DictReader(io.StringIO(txt)):
        if row.get("time_str") in (None, "", "no_data"): continue
        row["coleccion"] = coll or "default"; rows.append(row); n += 1
    print(r["reach_id"], r["y"], "obs", n)
keys = sorted({k for row in rows for k in row})
with open("02_calibracion_swot/swot_reaches_crudo.csv", "w", newline="") as f:
    w = csv.DictWriter(f, keys); w.writeheader(); w.writerows(rows)
print("total", len(rows))
