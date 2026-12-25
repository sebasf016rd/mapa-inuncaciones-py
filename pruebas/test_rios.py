import io
import json
import unittest
from contextlib import redirect_stdout
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch
from herramientas import rios


HOY = date(2026, 12, 23)


def fila(nivel="8.82 m", fecha="23-12-2026", nombre="Asunción", codigo=2000086218):
    return (f'<tr><td><span>{nombre}</span></td><td>{fecha}</td><td>{nivel}</td>'
            f'<td><a href="vermas_convencional.php?code={codigo}">VER MÁS</a></td></tr>')


def historico(niveles, nombre="Asunción"):
    return "var php_vars = " + json.dumps({
        "nombre": nombre, "categories": ["2026-12-20", "2026-12-21", "2026-12-22"], "data": niveles}) + ";"


class PruebaRios(unittest.TestCase):
    def setUp(self):
        self.previo = {"version": 1, "lecturas": {
            k: {"2026-12-19": 1.5, "2026-12-20": 1.7} for k in rios.ESTACIONES}}

    def test_estaciones(self):
        archivo = Path(__file__).resolve().parents[1] / "demo/crecidas/niveles.json"
        reglas = json.loads(archivo.read_bytes())["reglas"]
        self.assertEqual({r["id"] for r in reglas}, rios.ESTACIONES.keys())
        self.assertEqual(len(rios.POR_CODIGO), 19)
        for r in reglas:
            rios.verificar_nombre(r["id"], r["nombre"])

    def test_validacion(self):
        self.assertEqual(rios.resumen(fila("0 m"), HOY)["asuncion"], ("2026-12-23", 0))
        self.assertEqual(rios.resumen(fila("-1,61m"), HOY)["asuncion"][1], -1.61)
        for pagina in ("", fila("s/d"), fila("10 cm"), fila("99 m"), fila(nombre="Pilar"),
                       fila(fecha="24-12-2026"), fila(fecha="18-12-2026"), fila() + fila()):
            with self.subTest(pagina=pagina), self.assertRaises(ValueError):
                rios.resumen(pagina, HOY)
        for datos in (historico([2, 4]), historico([2, False, 4]), historico([1, 2, 3], "Pilar")):
            with self.assertRaises(ValueError):
                rios.historial(datos, "asuncion", HOY)

    def actualizar(self, obtener):
        with patch.object(rios.time, "sleep"), redirect_stdout(io.StringIO()):
            return rios.actualizar(self.previo, HOY, obtener)["lecturas"]

    def test_recupera_ausencias_sin_rellenar_dias(self):
        def obtener(ruta):
            if ruta == "indexconvencional.php":
                return fila()
            self.assertEqual(ruta, "vermas.php?id=2000086218")
            return historico([1.7, None, 8.68])
        series = self.actualizar(obtener)
        self.assertEqual(series["pilar"], self.previo["lecturas"]["pilar"])
        self.assertEqual(series["asuncion"], {"2026-12-19": 1.5, "2026-12-20": 1.7,
                                              "2026-12-22": 8.68, "2026-12-23": 8.82})

    def test_si_falla_el_historico_conserva_la_tabla(self):
        series = self.actualizar(lambda ruta: fila() if ruta.startswith("index") else "")
        self.assertEqual(series["asuncion"]["2026-12-23"], 8.82)
        self.assertNotIn("2026-12-22", series["asuncion"])

    def test_correccion_del_dia_y_estacion_atrasada(self):
        self.previo["lecturas"]["asuncion"]["2026-12-23"] = 8.81
        self.previo["lecturas"]["pilar"]["2026-12-23"] = 8.8
        tabla = fila() + fila("8 m", "22-12-2026", "Pilar", 2000086255)
        series = self.actualizar(lambda ruta: tabla)
        self.assertEqual(series["pilar"], self.previo["lecturas"]["pilar"])
        self.assertEqual(series["asuncion"]["2026-12-23"], 8.82)
        self.assertEqual(self.previo["lecturas"]["asuncion"]["2026-12-23"], 8.81)

    def test_la_revision_cambia_solo_si_cambia_la_serie(self):
        self.previo["lecturas"]["asuncion"]["2026-12-23"] = 8.82
        with redirect_stdout(io.StringIO()):
            inicial = rios.actualizar(self.previo, HOY, lambda _: fila())
            self.assertEqual(inicial["revision"], 1)
            self.assertEqual(inicial["lecturas"], self.previo["lecturas"])
            self.assertEqual(rios.actualizar(inicial, HOY, lambda _: fila()), inicial)
            corregida = rios.actualizar(inicial, HOY, lambda _: fila("8.81 m"))
            self.assertEqual(corregida["revision"], 2)
            self.assertEqual(corregida["lecturas"]["asuncion"]["2026-12-23"], 8.81)
            self.assertEqual(rios.actualizar(corregida, HOY, lambda _: fila())["revision"], 3)

    def test_una_revision_danada_no_reinicia_el_contador(self):
        for revision in (True, 0, -1, "2", 1.5, 2**53, None):
            with self.subTest(revision=revision), self.assertRaises(ValueError):
                rios.actualizar({**self.previo, "revision": revision}, HOY, lambda _: fila())

    def test_dia_siguiente_rota_una_vez_sin_pedir_historicos(self):
        def obtener(ruta):
            self.assertEqual(ruta, "indexconvencional.php")
            return fila()
        self.previo["lecturas"]["asuncion"] = {
            (HOY - timedelta(days=i)).isoformat(): 1.5 for i in range(1, 31)}
        series = self.actualizar(obtener)
        self.assertEqual(len(series["asuncion"]), 30)
        self.assertEqual(min(series["asuncion"]), (HOY - timedelta(days=29)).isoformat())
        self.assertEqual(series["asuncion"][HOY.isoformat()], 8.82)
        self.previo["lecturas"] = series
        self.assertEqual(self.actualizar(obtener), series)

    def test_un_error_no_reinicia_la_serie(self):
        self.previo["lecturas"].pop("pilar")
        with self.assertRaises(ValueError):
            self.actualizar(lambda ruta: fila())
        with self.assertRaises(ValueError):
            rios.actualizar(None, HOY, lambda ruta: fila())
