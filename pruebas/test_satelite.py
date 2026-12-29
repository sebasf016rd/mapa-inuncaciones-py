import hashlib
import json
from pathlib import Path
import unittest

import numpy as np

from herramientas.generar_satelite import (
    SALIDA,
    compositar_rgb,
    construir_metadatos,
    erosionar_borde_nodata,
    limites_teselas,
)


RAIZ = Path(__file__).resolve().parents[1]


class PruebasGenerarSatelite(unittest.TestCase):
    def test_limites_teselas_coinciden_con_mosaico_encarnacion(self):
        indice = json.loads((RAIZ / 'demo' / 'teselas' / 'indice.json').read_text(encoding='utf-8'))
        x0, y0, ancho, alto = limites_teselas(indice['zonas'][0]['b'], 13)
        self.assertEqual((x0, y0), (indice['mosaicos']['13']['x'], indice['mosaicos']['13']['y']))
        self.assertEqual((ancho, alto), (8, 7))

    def test_erosionar_borde_nodata_recorta_solo_bordes_internos(self):
        mascara = np.ones((5, 5), dtype=bool)
        mascara[:, 0] = False
        recortada = erosionar_borde_nodata(mascara, radio=1)
        self.assertFalse(recortada[:, 1].any())
        self.assertTrue(recortada[:, 2:].all())

    def test_compositar_rgb_descarta_halo_en_borde_nodata_y_rellena_con_segunda_escena(self):
        primera = np.zeros((5, 5, 3), dtype=np.uint8)
        primera[:, 1] = (5, 5, 5)
        primera[:, 2:] = (10, 20, 30)
        segunda = np.full((5, 5, 3), 99, dtype=np.uint8)
        combinada = compositar_rgb([primera, segunda], radio_borde=1)
        self.assertEqual(tuple(combinada[2, 0]), (99, 99, 99))
        self.assertEqual(tuple(combinada[2, 1]), (99, 99, 99))
        self.assertEqual(tuple(combinada[2, 2]), (10, 20, 30))

    def test_compositar_rgb_rechaza_huecos_sin_datos(self):
        incompleta = np.zeros((2, 2, 3), dtype=np.uint8)
        incompleta[0, 0] = (10, 20, 30)
        with self.assertRaises(ValueError):
            compositar_rgb([incompleta], radio_borde=0)

    def test_compositar_rgb_valida_los_canales_antes_de_leerlos(self):
        for forma in [(2, 3), (2, 3, 1), (2, 3, 2), (2, 3, 4)]:
            with self.subTest(forma=forma), self.assertRaisesRegex(ValueError, 'RGB'):
                compositar_rgb([np.ones(forma, dtype=np.uint8)])

    def test_compositar_rgb_respeta_la_mascara_y_descarta_el_negro_aun_si_es_valido(self):
        rgb = np.array([[[10, 20, 30], [0, 0, 0], [10, 20, 30]]], dtype=np.uint8)
        mascara = np.array([[False, True, True]])
        fondo = np.full_like(rgb, 99)
        salida = compositar_rgb([(rgb, mascara), fondo], radio_borde=0)
        np.testing.assert_array_equal(salida, [[[99, 99, 99], [99, 99, 99], [10, 20, 30]]])

    def test_construir_metadatos_genera_sha256_coincidente(self):
        contenido = b'webp-de-prueba'
        meta = construir_metadatos(13, 2821, 4739, 8, 7, contenido, fecha='2026-09-16')
        self.assertEqual(meta['sha256'], hashlib.sha256(contenido).hexdigest())
        self.assertEqual((meta['z'], meta['x'], meta['y'], meta['ancho'], meta['alto']),
                         (13, 2821, 4739, 8, 7))

    def test_archivos_satelite_fuera_de_demo_teselas_e_integros(self):
        teselas = (RAIZ / 'demo' / 'teselas').resolve()
        self.assertNotIn(teselas, SALIDA.resolve().parents)
        self.assertNotEqual(SALIDA.resolve(), teselas)
        meta = json.loads((SALIDA / 'satelite.json').read_text(encoding='utf-8'))
        contenido = (SALIDA / f"satelite-{meta['z']}.webp").read_bytes()
        self.assertEqual(hashlib.sha256(contenido).hexdigest(), meta['sha256'])


if __name__ == '__main__':
    unittest.main()
