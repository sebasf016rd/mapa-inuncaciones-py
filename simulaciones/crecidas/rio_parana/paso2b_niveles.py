# lecturas DMH de las reglas del río Paraná desde datos.js de geolab (leído como texto)
import re, json
src=open('02_calibracion_swot/datos_geolab.js',encoding='utf8').read()
ids=['ayolas','coratei','panchito_lopez','cerrito','ita_cora','paso_patria','ita_piru','cde','encarnacion','san_cosme']
rows={}
pat=re.compile(r'\b('+'|'.join(ids)+r')\s*:\s*\{\s*nivel\s*:\s*(-?[\d.]+)\s*,(.{0,120}?)fecha\s*:\s*"(\d{4}-\d\d-\d\d)"', re.S)
for m in pat.finditer(src):
    if 'antiguo' in src[m.end():m.end()+40]: continue
    rows[(m.group(1),m.group(4))]=float(m.group(2))
hist={}
for m in re.finditer(r'^\s*('+'|'.join(ids)+r')\s*:\s*\{\s*min:\{nivel:(-?[\d.]+),\s*fecha:"([\d-]+)"\},\s*max:\{nivel:(-?[\d.]+),\s*fecha:"([\d-]+)"\}',src,re.M):
    hist[m.group(1)]=dict(min=float(m.group(2)),fecha_min=m.group(3),max=float(m.group(4)),fecha_max=m.group(5))
with open('02_calibracion_swot/niveles_dmh_geolab.csv','w') as f:
    f.write('estacion,fecha,nivel_m\n')
    for (e,d),v in sorted(rows.items()): f.write(f'{e},{d},{v}\n')
json.dump(hist,open('02_calibracion_swot/historico_geolab.json','w'),indent=1)
for w in ids:
    ks=sorted(d for e,d in rows if e==w)
    dic=[(d[8:],rows[(w,d)]) for d in ks if d>='2026-12-01']
    print(w,len(ks),ks[0] if ks else None,ks[-1] if ks else None,'hist max',hist.get(w,{}).get('max'),'| dic:',dic)
