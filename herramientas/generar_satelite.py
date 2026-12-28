"""Genera la vista satelital inicial (Copernicus Sentinel-2 L2A) en WebP para Encarnación.

Uso (desde la raíz del repo):  python herramientas/generar_satelite.py
Necesita: numpy, pillow, rasterio. Lee los GeoTIFF públicos de Sentinel-2 L2A en AWS
(Open Data, acceso sin clave) y escribe demo/satelite/satelite-13.webp y satelite.json.
"""
import argparse
import hashlib
import io
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, features

if __package__:
    from .mosaicos import limites
else:
    from mosaicos import limites

RAIZ = Path(__file__).resolve().parents[1]
INDICE = RAIZ / 'demo' / 'teselas' / 'indice.json'
SALIDA = RAIZ / 'demo' / 'satelite'
Z = 13
CALIDAD_DEFECTO = 60
MAX_BYTES = 512 * 1024
LADO = 2 * math.pi * 6378137
BORDE_NODATA = 3  # píxeles a recortar en bordes internos sin datos para evitar halo de remuestreo

FECHA = '2026-09-16'
FUENTE = 'Copernicus Sentinel-2 L2A'
ESCENAS = (
    'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/'
    '21/J/XK/2026/9/S2B_21JXK_20260916_0_L2A/TCI.tif',
    'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/'
    '21/J/WK/2026/9/S2A_21JWK_20260916_1_L2A/TCI.tif',
)


def limites_teselas(zona, z=Z):
    """Devuelve (x0, y0, ancho, alto) en teselas XYZ para cubrir la zona al nivel z."""
    x0, y0, x1, y1 = limites(z, zona)
    return x0, y0, x1 - x0 + 1, y1 - y0 + 1


def erosionar_borde_nodata(mascara, radio=BORDE_NODATA):
    """Recorta píxeles adyacentes a bordes internos sin datos sin afectar el contorno exterior."""
    if radio <= 0:
        return mascara.copy()
    pad = np.pad(mascara, radio, constant_values=True)
    alto, ancho = mascara.shape
    resultado = np.ones((alto, ancho), dtype=bool)
    for dy in range(-radio, radio + 1):
        for dx in range(-radio, radio + 1):
            resultado &= pad[radio + dy:radio + dy + alto, radio + dx:radio + dx + ancho]
    return resultado


def compositar_rgb(capas, radio_borde=BORDE_NODATA):
    """Combina matrices RGB (H, W, 3) rellenando los píxeles sin datos (0, 0, 0) con capas siguientes.

    Acepta matrices RGB o pares (rgb, mascara_valida). En capas con huecos internos sin datos,
    recorta una franja estrecha antes de usarlas para evitar líneas oscuras del remuestreo.
    """
    if not capas:
        raise ValueError('Se necesita al menos una capa RGB')
    primera = capas[0][0] if isinstance(capas[0], tuple) else capas[0]
    resultado = np.zeros_like(primera, dtype=np.uint8)
    cubierto = np.zeros(primera.shape[:2], dtype=bool)
    for entrada in capas:
        if isinstance(entrada, tuple):
            capa, valida = entrada
            valida = np.asarray(valida, dtype=bool)
        else:
            capa = entrada
            valida = (capa[:, :, 0] != 0) | (capa[:, :, 1] != 0) | (capa[:, :, 2] != 0)
        if capa.shape != resultado.shape or capa.ndim != 3 or capa.shape[2] != 3:
            raise ValueError('Las capas RGB deben compartir forma (H, W, 3)')
        if valida.shape != resultado.shape[:2]:
            raise ValueError('La máscara debe coincidir con el tamaño (H, W) de la capa')
        valida = valida & ((capa[:, :, 0] != 0) | (capa[:, :, 1] != 0) | (capa[:, :, 2] != 0))
        if not valida.all() and radio_borde > 0:
            valida = erosionar_borde_nodata(valida, radio_borde)
        usar = ~cubierto & valida
        resultado[usar] = capa[usar]
        cubierto |= usar
    faltantes = int(np.count_nonzero(~cubierto))
    if faltantes:
        raise ValueError(f'Quedaron {faltantes} píxeles sin datos en la vista satelital')
    return resultado


def construir_metadatos(z, x, y, ancho, alto, contenido, fecha=FECHA, fuente=FUENTE):
    return {
        'z': z,
        'x': x,
        'y': y,
        'ancho': ancho,
        'alto': alto,
        'sha256': hashlib.sha256(contenido).hexdigest(),
        'fecha': fecha,
        'fuente': fuente,
    }


def descargar_rgb(urls, z, x0, y0, ancho_teselas, alto_teselas):
    import rasterio
    from rasterio.enums import Resampling
    from rasterio.transform import from_origin
    from rasterio.vrt import WarpedVRT

    ancho_px, alto_px = ancho_teselas * 256, alto_teselas * 256
    res = LADO / (2 ** z * 256)
    tr = from_origin(x0 * 256 * res - LADO / 2, LADO / 2 - y0 * 256 * res, res, res)
    capas = []
    with rasterio.Env(AWS_NO_SIGN_REQUEST='YES', GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR'):
        for url in urls:
            with rasterio.open('/vsicurl/' + url) as fuente, \
                 WarpedVRT(fuente, crs='EPSG:3857', transform=tr, width=ancho_px, height=alto_px,
                           resampling=Resampling.bilinear, src_nodata=0, nodata=0) as vrt:
                # rasterio devuelve (3, H, W); transponer a (H, W, 3) para Pillow.
                rgb = np.transpose(vrt.read([1, 2, 3]), (1, 2, 0))
                valida = vrt.dataset_mask() == 255
                capas.append((rgb, valida))
    return compositar_rgb(capas)


def generar(calidad=CALIDAD_DEFECTO, salida=SALIDA, indice_ruta=INDICE):
    if not features.check('webp'):
        raise RuntimeError('Pillow no tiene soporte para WebP')
    indice = json.loads(Path(indice_ruta).read_text(encoding='utf-8'))
    if not indice.get('zonas'):
        raise ValueError('El índice no tiene zonas')
    x0, y0, ancho, alto = limites_teselas(indice['zonas'][0]['b'], Z)
    rgb = descargar_rgb(ESCENAS, Z, x0, y0, ancho, alto)
    datos = io.BytesIO()
    Image.fromarray(rgb, mode='RGB').save(datos, format='WEBP', quality=calidad, method=6)
    contenido = datos.getvalue()
    if len(contenido) > MAX_BYTES:
        raise ValueError(f'La imagen WebP pesa {len(contenido)} bytes y supera el límite de {MAX_BYTES}')
    salida = Path(salida)
    salida.mkdir(parents=True, exist_ok=True)
    imagen_ruta = salida / f'satelite-{Z}.webp'
    meta_ruta = salida / 'satelite.json'
    meta = construir_metadatos(Z, x0, y0, ancho, alto, contenido)
    imagen_ruta.write_bytes(contenido)
    meta_ruta.write_text(json.dumps(meta, separators=(',', ':'), ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'{imagen_ruta.name}: {ancho}x{alto} teselas ({ancho * 256}x{alto * 256} px), '
          f'{len(contenido) / 1024:.1f} KiB, sha256={meta["sha256"][:12]}')
    return meta


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--calidad', type=int, default=CALIDAD_DEFECTO, help='calidad WebP (1-100)')
    generar(calidad=parser.parse_args().calidad)
