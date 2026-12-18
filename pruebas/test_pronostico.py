import unittest
import numpy as np

from herramientas.pronostico import por_archivo, por_hora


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

    def test_un_archivo_por_hora_con_el_ciclo_y_la_rejilla(self):
        horas = [dict(t=[1, 2], u=[3, 4], v=[5, 6], mm=[7, 8], sol=[9, 10]),
                 dict(t=[11, 12], u=[13, 14], v=[15, 16], mm=[17, 18], sol=[19, 20])]
        rejilla = dict(ciclo=7200, norte=-18, oeste=-65, paso=.25, nx=2, ny=1)
        archivos = por_archivo(dict(rejilla, horas=horas))
        # El ciclo de las 02:00 trae las horas que empiezan a las 03:00 y a las 04:00.
        self.assertEqual(list(archivos), ["3.json", "4.json"])
        self.assertEqual(archivos["4.json"], dict(rejilla, hora=4, **horas[1]))
