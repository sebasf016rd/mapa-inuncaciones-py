# Paso 2a: tramos SWORD (v16/v17 vía FTS de PO.DAAC) en la zona Concepción–Rosario
import requests, json, time
out=[]; page=1
while True:
    for k in range(5):
        r=requests.get("https://fts.podaac.earthdata.nasa.gov/v1/rivers/reach/642",params=dict(page_size=100,page_number=page),timeout=120)
        if r.status_code in (200,206): break
        time.sleep(3)
    res=r.json().get('results',[])
    out+=[x for x in res if -58.2<x['x']<-56.6 and -24.7<x['y']<-23.1]
    if len(res)<100: break
    page+=1
json.dump(out,open("02_calibracion_swot/sword_reaches_zona.json","w"),indent=0)
print(page,len(out))
for x in sorted(out,key=lambda x:x['y'],reverse=True):
    if x['width']>150: print(x['reach_id'],x['x'],x['y'],round(x['facc']),x['width'],x['wse'],x.get('river_name'),x.get('reach_len'))
