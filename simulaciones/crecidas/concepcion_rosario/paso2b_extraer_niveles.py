# Paso 2b: lee (como texto, sin ejecutar) las lecturas DMH de datos.js de geolab -> niveles_dmh_geolab.csv
import re
src=open('02_calibracion_swot/descargas/datos.js',encoding='utf8').read()
want=['concepcion','puerto_antequera','rosario']; rows={}
pat=re.compile(r'\b(concepcion|puerto_antequera|rosario)\s*:\s*\{\s*nivel\s*:\s*(-?[\d.]+)\s*,(.{0,120}?)fecha\s*:\s*"(\d{4}-\d\d-\d\d)"', re.S)
for m in pat.finditer(src):
    tail=src[m.end():m.end()+40]
    if 'antiguo' in tail: continue
    rows[(m.group(1),m.group(4))]=float(m.group(2))
with open('02_calibracion_swot/niveles_dmh_geolab.csv','w') as f:
    f.write('estacion,fecha,nivel_m\n')
    for (e,d),v in sorted(rows.items()): f.write(f'{e},{d},{v}\n')
for w in want:
    ks=sorted(d for e,d in rows if e==w); print(w,len(ks),ks[0],ks[-1],[(d[5:],rows[(w,d)]) for d in ks if d>='2026-11-25'])
