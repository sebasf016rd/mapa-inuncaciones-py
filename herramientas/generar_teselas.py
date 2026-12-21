"""Convierte las capas de riesgo (GeoJSON, teselas compactas o ráster) en teselas PNG por nivel de zoom.

Uso (desde la raíz del repo):  python herramientas/generar_teselas.py
Necesita: numpy, pillow, rasterio  (pip install numpy pillow rasterio)

Salida en teselas/:
  {z}/{x}/{y}.png  imágenes de 256 px con los colores de la leyenda (solo donde hay datos)
  indice.json      qué teselas existen por zoom (la web no pide las vacías) + zonas con su recuadro
Un ráster (.tif) trae los códigos de CODIGO por celda: 0 vacío, 1 agua, 2 bajo, 3 medio, 4 alto.
Las clases se guardan en una grilla de 1 segundo de arco (~30 m, igual que el análisis);
z13 (~17 m/px) es la resolución completa y los zoom menores se arman por mayoría 2x2.
"""
import json, math, os, shutil, sys
from itertools import product
import numpy as np
from PIL import Image
from rasterio.features import rasterize
from rasterio.transform import from_origin
if __package__:
    from .mosaicos import escribir_indice
else:
    from mosaicos import escribir_indice

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SALIDA = os.path.join(RAIZ, 'teselas')
ZMIN, ZMAX = 6, 13
PASO = 1 / 3600                       # 1 segundo de arco
CODIGO = {'agua': 1, 'bajo': 2, 'medio': 3, 'alto': 4}
# color y opacidad = CFG.clases del index.html
PALETA = [(0, 0, 0, 0), (43, 131, 186, 153), (255, 255, 191, 130), (253, 174, 97, 107), (215, 25, 28, 89)]

# Cada bloque de 2x2 tiene solo 5**4 combinaciones (incluido el fondo).
# En caso de empate gana la clase de mayor código, igual que en la votación.
VOTOS = np.array([
    max(range(5), key=lambda k: (bloque.count(k), k))
    for bloque in product(range(5), repeat=4)
], dtype=np.uint8)

def reducir_2x2(big):
    # Índice en base 5 (0..624). Usar uint16 para evitar desbordamiento.
    i = big[::2, ::2].astype(np.uint16)
    i *= 5
    i += big[::2, 1::2]
    i *= 5
    i += big[1::2, ::2]
    i *= 5
    i += big[1::2, 1::2]
    return VOTOS[i]

def compacto_a_geo(j):
    if 'type' in j: return j
    ox, oy = j['o']; dx, dy = j['d']
    def anillo(r):
        c, x, y = [], 0, 0
        for i in range(0, len(r), 2):
            x += r[i]; y += r[i + 1]; c.append((ox + x * dx, oy - y * dy))
        return c
    return {'type': 'FeatureCollection', 'features': [
        {'type': 'Feature', 'properties': {'riesgo': k}, 'geometry': {'type': 'MultiPolygon', 'coordinates': [[anillo(r) for r in p] for p in ps]}}
        for k, ps in j['f']]}

def archivos(fuente, riesgo=None):
    """Archivos de una zona. Con 'riesgo' (un .tif), la carpeta aporta solo el agua y el ráster, el riesgo."""
    ruta = os.path.join(RAIZ, fuente)
    if os.path.isdir(ruta):
        with open(os.path.join(ruta, 'indice.json'), encoding='utf-8') as f:
            entradas = json.load(f)
        for e in entradas:
            for k in ('a',) if riesgo else ('a', 't'):  # agua primero; las zonas se imponen por máximo
                if e.get(k): yield os.path.join(ruta, e[k])
    else:
        yield ruta
    if riesgo:
        yield os.path.join(RAIZ, riesgo)

def recuadro(gj):
    xs, ys = [], []
    def recorrer(c):
        if not c: return
        if isinstance(c[0], (int, float)): xs.append(c[0]); ys.append(c[1])
        else:
            for s in c: recorrer(s)
    for f in gj['features']:
        if f.get('geometry'): recorrer(f['geometry']['coordinates'])
    return (min(xs), min(ys), max(xs), max(ys)) if xs else None

def recuadro_raster(ruta):
    """Recuadro (oeste, sur, este, norte) en grados de las celdas con datos."""
    import rasterio
    from rasterio.warp import transform_bounds
    with rasterio.open(ruta) as r:
        hay = r.read(1) > 0
        filas, cols = np.flatnonzero(hay.any(1)), np.flatnonzero(hay.any(0))
        if not len(filas): return None
        oeste, norte = r.transform * (cols[0], filas[0])
        este, sur = r.transform * (cols[-1] + 1, filas[-1] + 1)
        return transform_bounds(r.crs, 'EPSG:4326', oeste, sur, este, norte)

def pintar_raster(G, ruta, b, W, N):
    """Lleva el ráster a la grilla de 1" (vecino más cercano) y lo suma por máximo, como las capas vectoriales."""
    import rasterio
    from rasterio.warp import reproject, Resampling
    alto, ancho = G.shape
    c0 = max(int((b[0] - W) / PASO) - 1, 0); c1 = min(int((b[2] - W) / PASO) + 2, ancho)
    f0 = max(int((N - b[3]) / PASO) - 1, 0); f1 = min(int((N - b[1]) / PASO) + 2, alto)
    dst = np.zeros((f1 - f0, c1 - c0), np.uint8)
    with rasterio.open(ruta) as r:
        reproject(r.read(1), dst, src_transform=r.transform, src_crs=r.crs, src_nodata=0,
                  dst_transform=from_origin(W + c0 * PASO, N - f0 * PASO, PASO, PASO), dst_crs='EPSG:4326',
                  dst_nodata=0, resampling=Resampling.nearest)
    np.maximum(G[f0:f1, c0:c1], dst, out=G[f0:f1, c0:c1])

def borrar_huella(G, ruta, W, N):
    """Pone en 0 la grilla donde el ráster 'ruta' vale distinto de 0 (área de la zona que reemplaza)."""
    import rasterio
    from rasterio.warp import reproject, Resampling
    dst = np.zeros(G.shape, np.uint8)
    with rasterio.open(ruta) as r:
        reproject(r.read(1), dst, src_transform=r.transform, src_crs=r.crs,
                  dst_transform=from_origin(W, N, PASO, PASO), dst_crs='EPSG:4326', resampling=Resampling.nearest)
    G[dst > 0] = 0
    print('huella', os.path.basename(ruta), int((dst > 0).sum()), 'celdas reemplazadas')

def main():
    with open(os.path.join(RAIZ, 'herramientas', 'zonas_config.json'), encoding='utf-8') as archivo:
        conf = json.load(archivo)
    capas, zonas = [], []
    for z in conf['zonas']:
        cajas = []
        for a in archivos(z['fuente'], z.get('riesgo')):
            if a.endswith('.tif'):
                b = recuadro_raster(a)
                if b: capas.append(('raster:' + a, b)); cajas.append(b)
                continue
            with open(a, encoding='utf-8') as f:
                gj = compacto_a_geo(json.load(f))
            b = recuadro(gj)
            if b: capas.append((gj, b)); cajas.append(b)
        if not cajas: continue
        if z.get('reemplaza'):            # tapa lo de zonas anteriores dentro de su huella
            capas.insert(len(capas) - len(cajas), ('huella', os.path.join(RAIZ, z['reemplaza'])))
        sur = min(c[1] for c in cajas); oeste = min(c[0] for c in cajas); norte = max(c[3] for c in cajas); este = max(c[2] for c in cajas)
        # recuadro = solo donde hay zonas de riesgo (sin el agua) si se puede
        zonas.append({'nombre': z['nombre'], 'b': [round(sur, 5), round(oeste, 5), round(norte, 5), round(este, 5)]})
        print(z['nombre'], len(cajas), 'archivos')
    cj = [b for g, b in capas if not isinstance(g, str) or g.startswith('raster:')]
    W = math.floor(min(b[0] for b in cj)); N = math.ceil(max(b[3] for b in cj))
    E = math.ceil(max(b[2] for b in cj)); S = math.floor(min(b[1] for b in cj))
    ancho, alto = round((E - W) / PASO), round((N - S) / PASO)
    print('grilla', ancho, 'x', alto)
    G = np.zeros((alto, ancho), np.uint8)
    for gj, b in capas:
        if gj == 'huella':
            borrar_huella(G, b, W, N); continue
        if isinstance(gj, str):
            pintar_raster(G, gj[len('raster:'):], b, W, N); continue
        x0, y0, x1, y1 = b
        c0 = max(int((x0 - W) / PASO) - 1, 0); c1 = min(int((x1 - W) / PASO) + 2, ancho)
        f0 = max(int((N - y1) / PASO) - 1, 0); f1 = min(int((N - y0) / PASO) + 2, alto)
        tr = from_origin(W + c0 * PASO, N - f0 * PASO, PASO, PASO)
        formas = sorted(
            ((f['geometry'], CODIGO[str(f['properties'].get('riesgo', '')).lower().strip()])
             for f in gj['features'] if f.get('geometry') and str(f['properties'].get('riesgo', '')).lower().strip() in CODIGO),
            key=lambda par: par[1],
        )
        if formas:
            m = rasterize(formas, out_shape=(f1 - f0, c1 - c0), transform=tr, fill=0, dtype='uint8')
            np.maximum(G[f0:f1, c0:c1], m, out=G[f0:f1, c0:c1])

    def lon2x(lon, z): return (lon + 180) / 360 * 2 ** z
    def lat2y(lat, z): return (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * 2 ** z
    def x2lon(x, z): return x / 2 ** z * 360 - 180
    def y2lat(y, z): return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2 ** z))))

    niveles = {}
    z = ZMAX
    tx0, tx1 = int(lon2x(W, z)), int(lon2x(E, z))
    ty0, ty1 = int(lat2y(N, z)), int(lat2y(S, z))
    sub = (np.arange(256) + 0.5) / 256
    act = {}
    filas_por_ty = {}
    for ty in range(ty0, ty1 + 1):
        filas = np.floor((N - np.array([y2lat(ty + s, z) for s in sub])) / PASO).astype(int)
        fv = (filas >= 0) & (filas < alto)
        filas_por_ty[ty] = (np.clip(filas, 0, alto - 1), fv)
    for tx in range(tx0, tx1 + 1):
        cols = np.floor((np.array([x2lon(tx + s, z) for s in sub]) - W) / PASO).astype(int)
        cv = (cols >= 0) & (cols < ancho); cols = np.clip(cols, 0, ancho - 1)
        for ty in range(ty0, ty1 + 1):
            filas, fv = filas_por_ty[ty]
            t = G[np.ix_(filas, cols)] * (fv[:, None] & cv[None, :])
            if t.any(): act[(tx, ty)] = t.astype(np.uint8)
    niveles[z] = act
    for z in range(ZMAX - 1, ZMIN - 1, -1):
        hijos, act = niveles[z + 1], {}
        for (x, y) in {(x // 2, y // 2) for (x, y) in hijos}:
            big = np.zeros((512, 512), np.uint8)
            for dx in (0, 1):
                for dy in (0, 1):
                    h = hijos.get((2 * x + dx, 2 * y + dy))
                    if h is not None: big[dy * 256:(dy + 1) * 256, dx * 256:(dx + 1) * 256] = h
            t = reducir_2x2(big)
            if t.any(): act[(x, y)] = t
        niveles[z] = act
    temporal = SALIDA + '.tmp'
    respaldo = SALIDA + '.anterior'
    for carpeta in (temporal, respaldo):
        if os.path.isdir(carpeta): shutil.rmtree(carpeta)
    os.makedirs(temporal, exist_ok=True)
    pal = sum([list(c[:3]) for c in PALETA], [])
    trans = bytes(c[3] for c in PALETA)
    indice = {'zmin': ZMIN, 'zmax': ZMAX, 'zonas': zonas, 'teselas': {}}
    total = 0
    for z, act in niveles.items():
        porx = {}
        for (x, y), t in act.items():
            d = os.path.join(temporal, str(z), str(x)); os.makedirs(d, exist_ok=True)
            im = Image.fromarray(t, 'P'); im.putpalette(pal)
            im.save(os.path.join(d, f'{y}.png'), transparency=trans, bits=4)
            porx.setdefault(str(x), []).append(y)
        indice['teselas'][str(z)] = {x: sorted(v) for x, v in porx.items()}
        total += len(act)
        print('z', z, len(act), 'teselas')
    escribir_indice(temporal, indice)
    if os.path.isdir(SALIDA): os.rename(SALIDA, respaldo)
    try:
        os.rename(temporal, SALIDA)
    except Exception:
        if os.path.isdir(respaldo) and not os.path.isdir(SALIDA): os.rename(respaldo, SALIDA)
        raise
    if os.path.isdir(respaldo): shutil.rmtree(respaldo)
    print('total', total)

if __name__ == '__main__':
    main()
