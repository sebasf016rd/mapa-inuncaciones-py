"""Solo se reemplaza una copia local después de recibir JSON completo del importador compartido."""
import json
from pathlib import Path
from subprocess import TimeoutExpired
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from herramientas import fuentes


class FuentesTest(TestCase):
    def test_reemplazo_atomico_de_la_copia_local(self):
        with TemporaryDirectory() as carpeta, patch.object(fuentes.subprocess, "check_output") as ejecutar:
            destino = Path(carpeta) / "datos.local.json"
            destino.write_text("no es json", encoding="utf8")
            dato = {"version": 1, "fuentes": {"alerta": {"items": [], "parcial": False, "consulta": "2026-12-26"}}}
            ejecutar.return_value = json.dumps(dato).encode()
            self.assertEqual(fuentes.actualizar(destino), dato)
            self.assertEqual(ejecutar.call_args.args[0][-1], "--local")
            for respuesta in (b"truncado", b"{}"):
                ejecutar.return_value = respuesta
                with self.assertRaises(ValueError):
                    fuentes.actualizar(destino)
            ejecutar.side_effect = TimeoutExpired("node", 30)
            with self.assertRaises(TimeoutExpired):
                fuentes.actualizar(destino)
            self.assertEqual(json.loads(destino.read_bytes()), dato)
            self.assertEqual(list(destino.parent.iterdir()), [destino])
