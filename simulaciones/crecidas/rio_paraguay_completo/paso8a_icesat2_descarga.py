# Paso 8a: ICESat-2 ATL13 (OpenAltimetry, API pública sin cuenta) sobre todo el río Paraguay, jun–dic 2026, en 5 cajas a lo largo del río.
import json, datetime as dt, requests, sys
U = "https://openaltimetry.earthdatacloud.nasa.gov/data/api/icesat2/"
CAJAS = [(-58.45, -21.05, -57.60, -19.95), (-58.15, -22.55, -57.60, -21.05), (-58.05, -24.55, -56.95, -22.55),
         (-57.95, -25.85, -57.05, -24.55), (-58.75, -27.35, -57.40, -25.85)]
d0, d1 = dt.date(2026, 6, 1), dt.date(2026, 12, 20)
out = []; vistos = set()
for (x0, y0, x1, y1) in CAJAS:
    BB = dict(minx=x0, miny=y0, maxx=x1, maxy=y1); d = d0
    while d <= d1:
        try: tr = requests.get(U + "getTracks", params=dict(**BB, date=d.isoformat(), outputFormat="json"), timeout=90).json()["output"]["track"]
        except Exception as e: print("error", d, e); tr = []
        for k in tr:
            try: r = requests.get(U + "atl13", params=dict(**BB, date=d.isoformat(), trackId=k, outputFormat="json"), timeout=180).json()
            except Exception as e: print("error atl13", d, k, e); continue
            n = 0
            for s in r.get("series", []):
                for p in s.get("lat_lon_elev", []):
                    key = (round(p[0], 6), round(p[1], 6))
                    if key in vistos: continue
                    vistos.add(key); out.append(dict(rgt=k, fecha=d.isoformat(), haz=s.get("beam"), lat=p[0], lon=p[1], h=p[2])); n += 1
            if n: print(BB["miny"], d, "RGT", k, n, flush=True)
        d += dt.timedelta(days=1)
json.dump(out, open("03_verificacion_icesat2/atl13_rio_paraguay.json", "w"))
print("total", len(out))
