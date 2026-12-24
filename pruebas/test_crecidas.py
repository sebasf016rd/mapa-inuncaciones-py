import unittest

import numpy as np

from herramientas.crecidas_teselas import codificar, reducir


class TeselasCrecidasTest(unittest.TestCase):
    def test_el_segundo_umbral_debe_tener_posicion_valida(self):
        f = np.array([[40, 55], [45, 80]], dtype=np.float32)
        for ausente in (np.nan, np.inf, -np.inf):
            cadena = np.array([[0, .5], [ausente, 1.5]], dtype=np.float32)
            salida = reducir(f, cadena, np.zeros_like(f))
            self.assertEqual([v.item() for v in salida], [55, .5, 0])
            self.assertEqual(codificar(*salida)[0, 0, 3], 255)
            self.assertEqual(codificar(f, cadena, np.zeros_like(f))[1, 0, 3], 0)

    def test_no_se_cuenta_un_cauce_sin_datos(self):
        f = np.array([[40, 55], [np.nan, 80]], dtype=np.float32)
        cadena = np.array([[0, .5], [1, np.nan]], dtype=np.float32)
        perm = np.array([[1, 0], [1, 1]], dtype=np.float32)
        self.assertEqual([v.item() for v in reducir(f, cadena, perm)], [55, .5, 0])
        perm[0, 1] = 1
        self.assertEqual(reducir(f, cadena, perm)[2].item(), 1)
        for n in [1, 0]:
            cadena[0, n] = np.nan
            self.assertEqual(codificar(*reducir(f, cadena, perm))[0, 0, 3], 0)
