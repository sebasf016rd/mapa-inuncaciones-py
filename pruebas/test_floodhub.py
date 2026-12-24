"""Contrato del importador de pronósticos. Sin credenciales ni acceso a la red."""
import json
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from herramientas import floodhub as fh


AHORA = datetime(2026, 12, 24, 14, tzinfo=timezone.utc)
ESTADOS = "floodStatus:searchLatestFloodStatusByArea"
EVENTOS = "significantEvents:search"


class PruebaFloodHub(unittest.TestCase):
    def setUp(self):
        self.datos = fh.ejemplo(AHORA)

    def test_plantilla_publica_solo_con_datos_ficticios(self):
        inicio = fh.instante("2000-01-01T00:00:00Z")
        muestra = fh.preparar(fh.ejemplo(inicio), inicio)
        self.assertEqual(json.loads((fh.CARPETA / "ejemplo.json").read_bytes()), {**muestra, "ejemplo": True})

    def test_dos_fuentes_y_paginas(self):
        pedidos = []

        def pedir(ruta, cuerpo=None):
            pedidos.append((ruta, cuerpo))
            if ruta == ESTADOS:
                datos = self.datos(ruta)["floodStatuses"]
                if "pageToken" not in cuerpo:
                    return {"floodStatuses": datos[:1], "nextPageToken": "siguiente"}
                return {"floodStatuses": datos[1:]}
            return self.datos(ruta)

        copia = fh.preparar(pedir, AHORA)
        self.assertEqual(pedidos[0][1], {"regionCode": "PY", "includeNonQualityVerified": False,
                                        "pageSize": 1000})
        self.assertEqual(pedidos[1][1], {**pedidos[0][1], "pageToken": "siguiente"})
        self.assertIn((EVENTOS, {"pageSize": 1000}), pedidos)
        self.assertEqual(copia["estaciones"], 3)
        self.assertEqual([e["nivel"] for e in copia["alertas"]], ["SEVERE", "ABOVE_NORMAL"])
        self.assertIn("Paraná", copia["alertas"][0]["nombre"])
        self.assertEqual(copia["eventos"][0]["zonas"][0][0][0], [-27.326, -55.898])
        self.assertTrue(copia["eventos"][0]["minimo"])
        self.assertEqual(copia["eventos"][0]["hasta"], "2026-12-25T16:00:00Z")

    def test_no_convierte_notificaciones_en_inundacion(self):
        estados = self.datos(ESTADOS)["floodStatuses"]
        estados[0]["serializedNotificationPolygonId"] = "no-es-inundacion"
        estados[1]["qualityVerified"] = False
        estados += [{**estados[0], "gaugeId": "D", "severity": "UNKNOWN"},
                    {**estados[0], "gaugeId": "E", "issuedTime": "2026-12-22T11:00:00Z"},
                    {**estados[0], "gaugeId": "F", "forecastTimeRange": {
                        "start": "2026-12-24T01:00:00Z", "end": fh.iso(AHORA)}}]
        self.datos(EVENTOS)["significantEvents"][0]["affectedCountryCodes"] = ["AR"]
        copia = fh.preparar(self.datos, AHORA)
        self.assertEqual(len(copia["alertas"]), 1)
        self.assertNotIn("zonas", copia["alertas"][0])
        self.assertEqual(copia["eventos"], [])

    def test_eventos_transfronterizos_con_fin_y_sin_estacion(self):
        e = self.datos(EVENTOS)["significantEvents"][0]
        e["affectedCountryCodes"] = ["AR", "PY"]
        e["eventInterval"] = {"startTime": "2026-12-24T10:00:00-03:00", "endTime": "2026-12-24T22:00:00Z"}
        self.datos(ESTADOS).clear()
        copia = fh.preparar(self.datos, AHORA)
        self.assertEqual(copia["estaciones"], 0)
        self.assertFalse(copia["eventos"][0]["minimo"])
        self.assertEqual(copia["eventos"][0]["desde"], "2026-12-24T13:00:00Z")
        e["eventInterval"]["endTime"] = fh.iso(AHORA)
        self.assertEqual(fh.preparar(self.datos, AHORA)["eventos"], [])

    def test_no_publica_respuestas_incompletas_o_incoherentes(self):
        for respuesta in ({"nextPageToken": "repetido"}, {"error": "falló"}, {"floodStatuses": None}):
            with self.subTest(respuesta=respuesta), self.assertRaises(ValueError):
                fh.preparar(lambda *args: respuesta, AHORA)
        self.datos("serializedPolygons/prueba")["polygonId"] = "otro"
        with self.assertRaises(ValueError):
            fh.preparar(self.datos, AHORA)
        self.datos(ESTADOS)["floodStatuses"][0]["gaugeLocation"]["latitude"] = float("nan")
        with self.assertRaisesRegex(ValueError, "Coordenadas"):
            fh.preparar(self.datos, AHORA)

    def test_kml_con_huecos_y_multipoligonos(self):
        poligono = """<Polygon>
          <outerBoundaryIs><LinearRing><coordinates>1,2,0 3,2,0 3,4,0 1,2,0</coordinates></LinearRing></outerBoundaryIs>
          <innerBoundaryIs><LinearRing><coordinates>2,2.1 2.5,2.1 2.5,2.2 2,2.1</coordinates></LinearRing></innerBoundaryIs>
          </Polygon>"""
        zonas = fh.poligonos("<MultiGeometry>" + poligono * 2 + "</MultiGeometry>")
        self.assertEqual(len(zonas), 2)
        self.assertEqual(zonas[1][1][0], [2.1, 2])
        for malo in ("<kml/>", poligono.replace("1,2,0 3", "8,8,0 3"),
                     poligono.replace("1,2,0", "1,nan,0"), "<!DOCTYPE kml>" + poligono):
            with self.assertRaises(ValueError):
                fh.poligonos(malo)

    def test_clave_solo_en_cabecera(self):
        with patch.object(fh, "build_opener") as construir:
            abrir = construir.return_value.open
            abrir.return_value.__enter__.return_value.read.return_value = b"{}"
            fh.cliente("ficticia")(ESTADOS, {"regionCode": "PY"})
            consulta = abrir.call_args.args[0]
            self.assertEqual(consulta.full_url, fh.BASE + ESTADOS)
            self.assertEqual(consulta.get_header("X-goog-api-key"), "ficticia")
            self.assertEqual(json.loads(consulta.data), {"regionCode": "PY"})

    def test_ejemplo_no_pide_la_clave_y_no_sobrescribe_la_copia_real(self):
        with TemporaryDirectory() as destino, patch.object(fh, "CARPETA", Path(destino)), \
                patch.object(fh, "cliente", side_effect=AssertionError("Sin red")), \
                patch("sys.argv", ["floodhub.py", "--ejemplo"]):
            real = Path(destino) / "datos.local.json"
            real.write_bytes(b"anterior")
            fh.main()
            self.assertTrue(json.loads((Path(destino) / "ejemplo.local.json").read_bytes())["ejemplo"])
            self.assertEqual(real.read_bytes(), b"anterior")
