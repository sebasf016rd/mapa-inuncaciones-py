import unittest
import numpy as np

from herramientas.pronostico import por_hora


class PronosticoTest(unittest.TestCase):
    def test_desacumular_lluvia_y_promedio_de_radiacion(self):
        antes = dict(mm=np.array([1., 0.]), sol=np.array([200., 0.]))
        ahora = dict(mm=np.array([3., 1.]), sol=np.array([300., 100.]))
        mm, sol = por_hora(antes, ahora, 3)
        np.testing.assert_allclose(mm, [2., 1.])
        np.testing.assert_allclose(sol, [500., 300.])

    def test_primer_paso_tras_cambio_de_tramo_no_resta_el_anterior(self):
        antes = dict(mm=11, sol=400)
        ahora = dict(mm=2, sol=100)
        self.assertEqual(por_hora(antes, ahora, 1), (2, 100))

    def test_redondeo_del_grib_no_produce_valores_negativos(self):
        antes = dict(mm=4.01, sol=20.01)
        ahora = dict(mm=4, sol=10)
        self.assertEqual(por_hora(antes, ahora, 2), (0, 0))
