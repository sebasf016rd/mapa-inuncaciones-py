"""Pinta como agua los ríos y embalses permanentes en las teselas de la demo. Ver demo/AGUA.md.

Uso (desde la raíz del repo):  python herramientas/filtrar_agua.py
Necesita: numpy, pillow, rasterio. La máscara se descarga solo si falta herramientas/huellas/agua-permanente.tif.

Lee teselas/ sin modificarla y escribe en demo/teselas/ solo las teselas que cambian, con un índice completo.
"""
import json
import math
from pathlib import Path
import shutil
import tempfile

import numpy as np
from PIL import Image
import rasterio
from rasterio.enums import Resampling
from rasterio.features import sieve
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT

if __package__:
    from .generar_teselas import PALETA, reducir_2x2
    from .mosaicos import escribir_indice, limites
else:
    from generar_teselas import PALETA, reducir_2x2
    from mosaicos import escribir_indice, limites

RAIZ = Path(__file__).resolve().parents[1]
ORIGEN, SALIDA = RAIZ / 'teselas', RAIZ / 'demo' / 'teselas'
MASCARA = RAIZ / 'herramientas' / 'huellas' / 'agua-permanente.tif'
WORLDCOVER = ('/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/'
              'ESA_WorldCover_10m_2021_v200_{}_Map.tif')
Z = 13
# Zonas hechas sin máscara de ríos. En ellas el agua permanente reemplaza al riesgo.
SIN_RIOS = ('Encarnación', 'Coronel Bogado', 'General Delgado / San Cosme',
            'Santiago / Ayolas / Corateí', 'Costa este (Nueva Alborada – Mayor Otaño)')
# Sur, oeste, norte, este. En el resto de esta área el agua solo completa celdas vacías.
AREA = (-27.95, -58.7, -25.22, -54.43)
MINIMO = 86          # píxeles de z13 (unas 2,5 ha): descarta charcos y píxeles sueltos
ANCHO = 2 ** Z * 256
LADO = 2 * math.pi * 6378137


def pixel(lat, lon):
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2
    return int((lon + 180) / 360 * ANCHO), int(y * ANCHO)


X0, Y0 = [v // 256 for v in pixel(AREA[2], AREA[1])]
X1, Y1 = [v // 256 + 1 for v in pixel(AREA[0], AREA[3])]


def descargar():
    alto, ancho = (Y1 - Y0) * 256, (X1 - X0) * 256
    res = LADO / ANCHO
    tr = from_origin(X0 * 256 * res - LADO / 2, LADO / 2 - Y0 * 256 * res, res, res)
    agua = np.zeros((alto, ancho), np.uint8)
    for cuadro in ('S27W060', 'S27W057', 'S30W060', 'S30W057'):
        with rasterio.open(WORLDCOVER.format(cuadro)) as fuente, \
             WarpedVRT(fuente, crs='EPSG:3857', transform=tr, width=ancho, height=alto,
                       resampling=Resampling.mode, nodata=0) as r:
            for _, v in r.block_windows(1):
                f, c = v.toslices()
                agua[f, c] |= r.read(1, window=v) == 80   # 80 = agua permanente
        print(cuadro, flush=True)
    agua &= sieve(agua, MINIMO, connectivity=8)
    MASCARA.parent.mkdir(parents=True, exist_ok=True)
    temporal = MASCARA.with_suffix('.tmp.tif')
    with rasterio.open(temporal, 'w', driver='GTiff', width=ancho, height=alto, count=1, dtype='uint8', nbits=1,
                       crs='EPSG:3857', transform=tr, compress='deflate', tiled=True) as w:
        w.write(agua, 1)
    temporal.replace(MASCARA)


def vecinos(m, funcion):
    # Relleno con False para que los bordes del área no se envuelvan al lado opuesto.
    for eje in (0, 1):
        pad = np.pad(m, ((2, 2), (0, 0)) if eje == 0 else ((0, 0), (2, 2)), constant_values=False)
        h, w = m.shape
        if eje == 0:
            m = funcion.reduce([pad[2 + d:2 + d + h, :] for d in range(-2, 3)])
        else:
            m = funcion.reduce([pad[:, 2 + d:2 + d + w] for d in range(-2, 3)])
    return m


def main():
    if not MASCARA.exists():
        descargar()
    with rasterio.open(MASCARA) as r:
        agua = r.read(1).astype(bool)
    # Franjas de hasta 4 píxeles (70 m) con agua a ambos lados: puentes y restos de orilla.
    angosto = vecinos(vecinos(agua, np.logical_or), np.logical_and) & ~agua

    indice = json.loads((ORIGEN / 'indice.json').read_text(encoding='utf-8'))
    zonas = {z['nombre']: z['b'] for z in indice['zonas']}
    reemplaza = np.zeros(agua.shape, bool)
    for nombre in SIN_RIOS:
        s, o, n, e = zonas[nombre]
        (x0, y0), (x1, y1) = pixel(n, o), pixel(s, e)
        f0 = max(0, min(agua.shape[0], y0 - Y0 * 256))
        f1 = max(0, min(agua.shape[0], y1 - Y0 * 256 + 1))
        c0 = max(0, min(agua.shape[1], x0 - X0 * 256))
        c1 = max(0, min(agua.shape[1], x1 - X0 * 256 + 1))
        if f0 < f1 and c0 < c1:
            reemplaza[f0:f1, c0:c1] = True

    def leer(z, x, y):
        if y not in indice['teselas'][str(z)].get(str(x), []):
            return np.zeros((256, 256), np.uint8)
        with Image.open(ORIGEN / f'{z}/{x}/{y}.png') as im:
            return np.array(im)

    cambios, antes, despues = {Z: {}}, np.zeros(5, int), np.zeros(5, int)
    for x in range(X0, X1):
        for y in range(Y0, Y1):
            v = np.s_[(y - Y0) * 256:(y - Y0 + 1) * 256, (x - X0) * 256:(x - X0 + 1) * 256]
            if not agua[v].any():
                continue
            t = leer(Z, x, y)
            nueva = np.where((agua[v] & ((t == 0) | reemplaza[v])) | (angosto[v] & (t > 0) & reemplaza[v]), 1, t)
            if (nueva != t).any():
                cambios[Z][x, y] = nueva.astype(np.uint8)
                antes += np.bincount(t.ravel(), minlength=5)
                despues += np.bincount(nueva.ravel(), minlength=5)
    print('vacío, agua, bajo, medio, alto (píxeles)', antes, despues)
    for z in range(Z - 1, indice['zmin'] - 1, -1):
        cambios[z] = {}
        for x, y in {(x // 2, y // 2) for x, y in cambios[z + 1]}:
            grande = np.block([[cambios[z + 1].get((2*x + i, 2*y + j), None) if (2*x + i, 2*y + j) in cambios[z + 1]
                                else leer(z + 1, 2*x + i, 2*y + j) for i in (0, 1)] for j in (0, 1)])
            nueva = reducir_2x2(grande)
            if (nueva != leer(z, x, y)).any():
                cambios[z][x, y] = nueva

    paleta = sum([list(c[:3]) for c in PALETA], [])
    indice['propias'] = {}
    with tempfile.TemporaryDirectory(dir=SALIDA.parent, prefix='.teselas-') as tmp:
        nueva_salida = Path(tmp) / 'salida'
        completa = Path(tmp) / 'mosaico'
        nueva_salida.mkdir()
        completa.mkdir()
        for z, nivel in cambios.items():
            for (x, y), t in sorted(nivel.items()):
                ruta = nueva_salida / f'{z}/{x}/{y}.png'
                ruta.parent.mkdir(parents=True, exist_ok=True)
                im = Image.fromarray(t)
                im.putpalette(paleta)
                im.save(ruta, transparency=bytes(c[3] for c in PALETA), bits=4)
                indice['propias'].setdefault(str(z), {}).setdefault(str(x), []).append(y)
                filas = indice['teselas'][str(z)].setdefault(str(x), [])
                if y not in filas:
                    filas.append(y)
                    filas.sort()
            print('z', z, len(nivel), 'teselas')
        # Copiar solo las teselas de z13 que entran en el mosaico inicial en lugar de todo teselas/.
        if indice['zonas']:
            mx0, my0, mx1, my1 = limites(Z, indice['zonas'][0]['b'])
            nivel_z = indice['teselas'].get(str(Z), {})
            for x in range(mx0, mx1 + 1):
                for y in range(my0, my1 + 1):
                    if y not in nivel_z.get(str(x), []):
                        continue
                    rel = Path(f'{Z}/{x}/{y}.png')
                    src = nueva_salida / rel if (nueva_salida / rel).exists() else ORIGEN / rel
                    if src.exists():
                        dst = completa / rel
                        dst.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(src, dst)
        # La demo abre en z13 y solo usa ese mosaico.
        escribir_indice(completa, indice, vistas=(Z,))
        if str(Z) in indice['mosaicos']:
            shutil.copy2(completa / f'inicio-{Z}.webp', nueva_salida / f'inicio-{Z}.webp')
        (nueva_salida / 'indice.json').write_text(
            json.dumps(indice, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
        respaldo = SALIDA.with_name(SALIDA.name + '.anterior')
        if respaldo.exists():
            shutil.rmtree(respaldo)
        if SALIDA.exists():
            SALIDA.rename(respaldo)
        try:
            nueva_salida.rename(SALIDA)
        except Exception:
            if respaldo.exists() and not SALIDA.exists():
                respaldo.rename(SALIDA)
            raise
        if respaldo.exists():
            shutil.rmtree(respaldo)


if __name__ == '__main__':
    main()
