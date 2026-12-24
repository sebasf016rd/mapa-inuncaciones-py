"""Teselas del visor de crecidas (demo/crecidas/). Formato en herramientas/CRECIDAS.md.

Entrada: tres GeoTIFF alineados (cualquier proyección, p. ej. EPSG:32721 a 30 m):
  --f           cota de desborde F en m (cota mínima del agua para que el píxel quede inundado
                y conectado al río); nodata fuera del área de cálculo
  --cadena      posición a lo largo del eje global en km (la misma que usa niveles.json)
  --permanente  1 = cauce permanente (se pinta siempre como río), 0 = resto
Salida: <salida>/{z}/{x}/{y}.png (z6–z12) e <salida>/indice.json.

Uso:  python herramientas/crecidas_teselas.py --f F.tif --cadena C.tif --permanente P.tif --salida demo/crecidas/teselas
"""
import argparse, json, math
from pathlib import Path
import numpy as np
from PIL import Image

ZMAX, ZMIN = 12, 6
F0, FPASO, SPASO = 30.0, 0.04, 0.5     # F = F0 + código·FPASO (código 1..4095); cadena = índice·SPASO km
R = 6378137.0
ORIGEN = math.pi * R


def res(z):
    return 2 * ORIGEN / (256 * 2 ** z)


def a_mercator(ruta, z, caja):
    import rasterio
    from rasterio.warp import reproject, Resampling
    with rasterio.open(ruta) as s:
        x0, y0, x1, y1 = caja
        r = res(z)
        ancho, alto = int(round((x1 - x0) / r)), int(round((y1 - y0) / r))
        dst = np.full((alto, ancho), np.nan, np.float32)
        reproject(rasterio.band(s, 1), dst, src_nodata=s.nodata, dst_nodata=np.nan,
                  dst_transform=rasterio.transform.from_origin(x0, y1, r, r), dst_crs='EPSG:3857',
                  resampling=Resampling.nearest)

        return dst


def validos(F, cad):
    return np.isfinite(F) & np.isfinite(cad)


def codificar(F, cad, perm):
    valido = validos(F, cad)
    fc = np.where(perm > 0.5, 0, np.clip(np.round((F - F0) / FPASO), 1, 4095))
    cc = np.clip(np.round(np.where(valido, cad, 0) / SPASO), 0, 4095)
    v = (cc.astype(np.uint32) << 12) | np.nan_to_num(fc).astype(np.uint32)
    rgba = np.zeros(F.shape + (4,), np.uint8)
    rgba[..., 0], rgba[..., 1], rgba[..., 2] = (v >> 16) & 255, (v >> 8) & 255, v & 255
    rgba[..., 3] = np.where(valido, 255, 0)
    return rgba


def reducir(F, cad, perm):
    """2×2 → 1: con al menos 2 píxeles válidos, el segundo F más bajo (≈ mitad inundada) y su posición."""
    h, w = F.shape[0] // 2 * 2, F.shape[1] // 2 * 2
    def bloques(a):
        a = a[:h, :w]
        return np.stack([a[0::2, 0::2], a[0::2, 1::2], a[1::2, 0::2], a[1::2, 1::2]])
    f4, c4, p4 = bloques(F), bloques(cad), bloques(perm)
    valido = validos(f4, c4)
    cauce = valido & (p4 > 0.5)
    clave = np.where(valido, np.where(cauce, -np.inf, f4), np.inf)
    orden = np.argsort(clave, axis=0)
    i2 = orden[1:2]
    n = np.sum(valido, axis=0)
    Fn = np.take_along_axis(f4, i2, 0)[0]
    Cn = np.take_along_axis(c4, i2, 0)[0]
    Pn = (np.sum(cauce, axis=0) >= 2).astype(np.float32)
    Fn[n < 2] = np.nan
    return Fn, Cn, Pn


def main():
    import rasterio
    from rasterio.warp import transform_bounds
    ap = argparse.ArgumentParser()
    ap.add_argument('--f', required=True); ap.add_argument('--cadena', required=True)
    ap.add_argument('--permanente', required=True); ap.add_argument('--salida', required=True)
    a = ap.parse_args()
    with rasterio.open(a.f) as s:
        b = transform_bounds(s.crs, 'EPSG:3857', *s.bounds)
        lim = transform_bounds(s.crs, 'EPSG:4326', *s.bounds)
    # Se procesa de a una tesela de z6 (16384×16384 px de z12, ~1 GB por capa) para no cargar todo el río junto.
    r6 = res(ZMIN) * 256
    tx0, tx1 = int((b[0] + ORIGEN) // r6), int((b[2] + ORIGEN) // r6)
    ty0, ty1 = int((ORIGEN - b[3]) // r6), int((ORIGEN - b[1]) // r6)
    sal = Path(a.salida); indice = {}; total = 0
    for X in range(tx0, tx1 + 1):
        for Y in range(ty0, ty1 + 1):
            caja = (X * r6 - ORIGEN, ORIGEN - (Y + 1) * r6, (X + 1) * r6 - ORIGEN, ORIGEN - Y * r6)
            F = a_mercator(a.f, ZMAX, caja)
            if np.isnan(F).all():
                continue
            C = a_mercator(a.cadena, ZMAX, caja)
            P = np.nan_to_num(a_mercator(a.permanente, ZMAX, caja))
            for z in range(ZMAX, ZMIN - 1, -1):
                rgba = codificar(F, C, P)
                fac = 2 ** (z - ZMIN)
                n = rgba.shape[0] // 256
                for j in range(n):
                    for i in range(n):
                        t = rgba[j * 256:(j + 1) * 256, i * 256:(i + 1) * 256]
                        if not t[..., 3].any():
                            continue
                        x, y = X * fac + i, Y * fac + j
                        d = sal / str(z) / str(x); d.mkdir(parents=True, exist_ok=True)
                        Image.fromarray(t, 'RGBA').save(d / f'{y}.png', compress_level=9)
                        indice.setdefault(str(z), {}).setdefault(str(x), []).append(y)
                        total += 1
                if z > ZMIN:
                    F, C, P = reducir(F, C, P)
    json.dump({'f0': F0, 'fpaso': FPASO, 'spaso': SPASO, 'zmin': ZMIN, 'zmax': ZMAX,
               'limites': [[lim[1], lim[0]], [lim[3], lim[2]]], 'teselas': indice},
              open(sal / 'indice.json', 'w'), separators=(',', ':'))
    print(f'{total} teselas en {sal}')


if __name__ == '__main__':
    main()
