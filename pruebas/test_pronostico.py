from datetime import datetime, timezone
import unittest
from unittest.mock import patch
import numpy as np

from herramientas import pronostico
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

    def test_descargar_incluye_el_ultimo_registro_del_idx(self):
        idx = "\n".join([
            "1:0:d=2026121900:TMP:2 m above ground:1 hour fcst:",
            "2:100:d=2026121900:UGRD:10 m above ground:1 hour fcst:",
            "3:200:d=2026121900:VGRD:10 m above ground:1 hour fcst:",
            "4:300:d=2026121900:APCP:surface:0-1 hour acc fcst:",
            "5:400:d=2026121900:DSWRF:surface:0-1 hour ave fcst:",
        ])
        rangos = []

        class Respuesta:
            def __init__(self, status_code=200, text="", content=b"", headers=None):
                self.status_code = status_code
                self.text = text
                self.content = content
                self.headers = headers or {}

            def raise_for_status(self):
                pass

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def falso_pedir(url, headers=None, stream=False):
            if url.endswith(".idx"):
                return Respuesta(200, text=idx)
            rango = headers["Range"]
            rangos.append(rango)
            prefijo = rango.replace("bytes=", "bytes ")
            cr = f"{prefijo}500/501" if prefijo.endswith("-") else f"{prefijo}/501"
            return Respuesta(206, content=b"grib", headers={"Content-Range": cr})

        with patch.object(pronostico, "pedir", side_effect=falso_pedir), \
             patch.object(pronostico, "recortar", return_value=np.array([1.0])):
            datos = pronostico.descargar(datetime(2026, 12, 19, 0, tzinfo=timezone.utc), 1)
        self.assertEqual(set(datos), {"t", "u", "v", "mm", "sol"})
        self.assertIn("bytes=400-", rangos)

    def test_generar_exige_zona_horaria(self):
        with self.assertRaises(ValueError):
            pronostico.generar(datetime(2026, 12, 19, 0))
