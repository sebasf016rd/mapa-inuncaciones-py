"""Lo que preparar.py deja escrito para que el navegador guarde la aplicación."""
import hashlib
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "cloudflare"))
import preparar


class GuardarAplicacionTest(unittest.TestCase):
    def armar(self, textos, base="demo"):
        with tempfile.TemporaryDirectory() as carpeta:
            sitio = Path(carpeta)
            for ruta, texto in textos.items():
                (sitio / ruta).parent.mkdir(parents=True, exist_ok=True)
                (sitio / ruta).write_bytes(texto.encode())
            preparar.guardar_aplicacion(sitio, list(textos), base)
            codigo = (sitio / base / "sw.js").read_text(encoding="utf-8")
            escritos = {ruta: (sitio / ruta).read_bytes() for ruta in textos}
        version = re.search(r"const VERSION = '([0-9a-f]{12})';", codigo)[1]
        return version, json.loads(re.search(r"const HASHES = (\{.*?\});", codigo)[1]), escritos

    def test_cada_pagina_lleva_la_marca_de_su_version_y_el_hash_es_el_del_archivo_final(self):
        for base, inicio in (("demo", "demo/"), ("", "")):
            textos = {f"{inicio}index.html": "<html></html>\n", f"{inicio}contacto/index.html": "<html>c</html>", f"{inicio}app.js": "1",
                      f"{inicio}teselas/7/1/2.png": "t", f"{inicio}calles/a.json": "{}", f"{inicio}revision/index.html": "privada"}
            version, hashes, escritos = self.armar(textos, base)
            guardados = {f"/{inicio}": f"{inicio}index.html", f"/{inicio}contacto/": f"{inicio}contacto/index.html", f"/{inicio}app.js": f"{inicio}app.js"}
            self.assertEqual(hashes, {ruta: hashlib.sha256(escritos[archivo]).hexdigest() for ruta, archivo in guardados.items()})
            for archivo, contenido in escritos.items():
                marca = f"<!-- mapa-{version} /{archivo.removesuffix('index.html')} -->\n" if archivo.endswith("index.html") and "revision" not in archivo else ""
                self.assertEqual(contenido.decode(), textos[archivo] + marca)

    def test_la_version_cambia_con_cualquier_archivo_y_se_repite_si_no_cambia_nada(self):
        textos = {"demo/index.html": "<html></html>", "demo/app.js": "1"}
        version = self.armar(textos)[0]
        self.assertEqual(self.armar(textos)[0], version)
        self.assertNotEqual(self.armar({**textos, "demo/app.js": "2"})[0], version)
        self.assertNotEqual(self.armar({**textos, "demo/index.html": "<html> </html>"})[0], version)


if __name__ == "__main__":
    unittest.main()
