# Paso 2f: verificación independiente de los ceros del tramo 1 con ICESat-2 ATL13 (altura de agua continental).
# SlideRule ahora pide iniciar sesión con GitHub -> no se usa. API pública de OpenAltimetry (NASA, sin cuenta):
# getTracks?date= da las órbitas que cruzan el área ese día; atl13 da los puntos (lat, lon, altura).
import json, datetime as dt, time, requests, sys
BB = dict(minx=-58.30, miny=-27.65, maxx=-56.50, maxy=-27.15) if (sys.argv[3:] or ["T1"])[0] == "T1" else dict(minx=-55.95, miny=-27.50, maxx=-54.45, maxy=-25.38)
TT = (sys.argv[3:] or ["T1"])[0]
U = "https://openaltimetry.earthdatacloud.nasa.gov/data/api/icesat2/"
d0, d1 = dt.date.fromisoformat(sys.argv[1]), dt.date.fromisoformat(sys.argv[2])
out = []; d = d0
while d <= d1:
    try:
        tr = requests.get(U + "getTracks", params=dict(**BB, date=d.isoformat(), outputFormat="json"), timeout=90).json()["output"]["track"]
    except Exception as e: print("error getTracks", d, e); tr = []
    for k in tr:
        r = requests.get(U + "atl13", params=dict(**BB, date=d.isoformat(), trackId=k, outputFormat="json"), timeout=180).json()
        n = 0
        for s in r.get("series", []):
            for p in s.get("lat_lon_elev", []):
                out.append(dict(rgt=k, fecha=d.isoformat(), haz=s.get("beam"), fuerte=s.get("isStrongBeam"), lat=p[0], lon=p[1], h=p[2])); n += 1
        print(d, "RGT", k, n, "puntos", "| ejemplo", (r.get("series") or [{}])[0].get("lat_lon_elev", [None])[:1], flush=True)
    d += dt.timedelta(days=1)
json.dump(out, open(f"03_verificacion_icesat2/atl13_{TT}_{d0}_{d1}.json", "w"))
print("total", len(out))
