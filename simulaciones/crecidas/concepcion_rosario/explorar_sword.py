import requests, json, time
out=[]; page=1
while True:
    for k in range(4):
        r=requests.get("https://fts.podaac.earthdata.nasa.gov/v1/rivers/reach/64",params=dict(page_size=500,page_number=page),timeout=120)
        if r.status_code in (200,206): break
        time.sleep(2)
    res=r.json().get('results',[])
    if page==1: print(list(res[0].keys()))
    out+=[x for x in res if -58.5<x['x']<-56.5 and -24.8<x['y']<-23.0]
    if len(res)<500: break
    page+=1
print(page,len(out))
json.dump(out,open("02_calibracion_swot/sword_reaches_zona.json","w"))
for x in sorted(out,key=lambda x:-x['facc'])[:40]: print(x['reach_id'],x['x'],x['y'],x['facc'],x['width'],x['wse'],x.get('river_name'))
