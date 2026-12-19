"""Genera mosaicos de la primera zona para reducir las descargas al abrir el mapa."""
import hashlib
import io
import json
import math
from pathlib import Path

from PIL import Image, features

# Ancho y alto en píxeles para las vistas iniciales. En z13, cubrir la zona
# completa para consultas puntuales, con límites de memoria y transferencia.
VISTAS = {10: (426, 880), 11: (1660, 775), 12: (2048, 1180), 13: None}


def limites(z, zona):
    sur, oeste, norte, este = zona
    n = 2 ** z
    x0, x1 = [(lon + 180) / 360 * n for lon in (oeste, este)]
    y0, y1 = [(1 - math.asinh(math.tan(math.radians(lat))) / math.pi) * n / 2
              for lat in (norte, sur)]
    if VISTAS[z]:
        ancho, alto = VISTAS[z]
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        x0, x1 = cx - ancho / 512, cx + ancho / 512
        y0, y1 = cy - alto / 512, cy + alto / 512
    return int(x0), int(y0), int(x1), int(y1)


def mosaico(carpeta, z, nivel, zona):
    x0, y0, x1, y1 = limites(z, zona)
    ancho, alto = x1 - x0 + 1, y1 - y0 + 1
    if ancho * alto > 64:
        return None
    imagen = Image.new('RGBA', (ancho * 256, alto * 256))
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            if y in nivel.get(str(x), []):
                with Image.open(carpeta / str(z) / str(x) / f'{y}.png') as tile:
                    imagen.paste(tile.convert('RGBA'), ((x - x0) * 256, (y - y0) * 256))
    datos = io.BytesIO()
    imagen.save(datos, format='WEBP', lossless=True, exact=True)
    contenido = datos.getvalue()
    if len(contenido) > 192 * 1024:
        return None
    (carpeta / f'inicio-{z}.webp').write_bytes(contenido)
    return {'x': x0, 'y': y0, 'sha256': hashlib.sha256(contenido).hexdigest()}


def escribir_indice(carpeta, indice, vistas=VISTAS):
    """Arma los mosaicos de los niveles pedidos. La carpeta debe tener las teselas de esos niveles."""
    carpeta = Path(carpeta)
    indice['mosaicos'] = {}
    if indice['zonas'] and features.check('webp'):
        for z in vistas:
            nivel = indice['teselas'].get(str(z))
            info = mosaico(carpeta, z, nivel, indice['zonas'][0]['b']) if nivel else None
            if info:
                indice['mosaicos'][str(z)] = info
            else:
                (carpeta / f'inicio-{z}.webp').unlink(missing_ok=True)
    (carpeta / 'indice.json').write_text(
        json.dumps(indice, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')


if __name__ == '__main__':
    ruta = Path(__file__).resolve().parents[1] / 'teselas'
    escribir_indice(ruta, json.loads((ruta / 'indice.json').read_text(encoding='utf-8')))
