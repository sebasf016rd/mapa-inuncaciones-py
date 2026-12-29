# ICESat-2 ATL08 (terreno, h_te_best_fit) sobre Concepción vía OpenAltimetry (API pública sin cuenta)
import json, datetime as dt, requests, sys
U = "https://openaltimetry.earthdatacloud.nasa.gov/data/api/icesat2/"
BB = dict(minx=-57.475, miny=-23.445, maxx=-57.405, maxy=-23.375)
d = dt.date(2024, 7, 1); d1 = dt.date(2025, 6, 30); out = []
while d <= d1:
    try: tr = requests.get(U + "getTracks", params=dict(**BB, date=d.isoformat(), outputFormat="json"), timeout=60).json()["output"]["track"]
    except Exception as e: tr = []; print("err", d, e, flush=True)
    for k in tr:
        try: r = requests.get(U + "atl08", params=dict(**BB, date=d.isoformat(), trackId=k, outputFormat="json"), timeout=120).json()
        except Exception as e: print("err atl08", d, k, e, flush=True); continue
        if d == dt.date(2024, 7, 1) or not out: json.dump(r, open("atl08_muestra_respuesta.json", "w"))
        for s in r.get("series", []):
            for p in s.get("lat_lon_elev_canopy", s.get("lat_lon_elev", [])):
                out.append(dict(fecha=d.isoformat(), rgt=k, haz=s.get("beam"), p=p))
        print(d, k, len(out), flush=True)
    d += dt.timedelta(days=1)
json.dump(out, open("atl08_concepcion.json", "w")); print("total", len(out))
