"""Lo que preparar.py deja escrito para que el navegador guarde la aplicación."""
import hashlib
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "cloudflare"))
import preparar


class ArchivosPublicosTest(unittest.TestCase):
    def test_cada_sitio_exige_solo_los_archivos_que_publica(self):
        comunes = {preparar.INDICE, preparar.SATELITE, "demo/satelite.js", "demo/satelite/satelite-13.webp",
                   "demo/index.html", "demo/contacto/index.html", "demo/acerca/index.html",
                   "demo/privacidad/index.html", "demo/crecidas/index.html", "demo/informacion.css",
                   "demo/calles/indice.json", "demo/calles/LEEME.txt"}
        demo = comunes | preparar.SOLO_DEMO
        principal = comunes | {"demo/revision/index.html"}
        webp_sat = b"webp-satelite-prueba"
        sat_meta = {"z": 13, "sha256": hashlib.sha256(webp_sat).hexdigest()}
        with tempfile.TemporaryDirectory() as carpeta, patch.object(preparar, "RAIZ", Path(carpeta)), \
                patch.object(preparar.subprocess, "check_output") as git:
            for nombre, contenido in [(preparar.INDICE, {"teselas": {}, "mosaicos": {}}),
                                      ("demo/calles/indice.json", {"archivos": {}}),
                                      (preparar.SATELITE, sat_meta)]:
                ruta = Path(carpeta) / nombre
                ruta.parent.mkdir(parents=True, exist_ok=True)
                ruta.write_text(json.dumps(contenido), encoding="utf-8")
            (Path(carpeta) / "demo/satelite/satelite-13.webp").write_bytes(webp_sat)
            for produccion, archivos in [(True, principal), (False, demo)]:
                git.return_value = "\0".join(archivos).encode()
                self.assertEqual(preparar.archivos_publicos(produccion), archivos)
                with self.assertRaisesRegex(ValueError, "Faltan"):
                    preparar.archivos_publicos(not produccion)
            locales = {"demo/floodhub/datos.local.json", "demo/externos/datos.local.json", "demo/externos/datos.tmp"}
            for nombre in ("visor.css", "visor.js", "mapa.js", "datos.js"):
                self.assertIn("demo/externos/" + nombre, demo)
                self.assertNotIn("demo/externos/" + nombre, principal)
            git.return_value = "\0".join(principal | demo | locales).encode()
            self.assertEqual(preparar.archivos_publicos(True), principal)
            self.assertEqual(preparar.archivos_publicos(False), demo)

    def test_la_vista_satelital_con_hash_distinto_detiene_la_preparacion(self):
        with tempfile.TemporaryDirectory() as carpeta, patch.object(preparar, "RAIZ", Path(carpeta)), \
                patch.object(preparar.subprocess, "check_output", return_value=b""):
            for nombre, contenido in [(preparar.INDICE, {"teselas": {}, "mosaicos": {}}),
                                      ("demo/calles/indice.json", {"archivos": {}}),
                                      (preparar.SATELITE, {"z": 13, "sha256": "0" * 64})]:
                ruta = Path(carpeta) / nombre
                ruta.parent.mkdir(parents=True, exist_ok=True)
                ruta.write_text(json.dumps(contenido), encoding="utf-8")
            (Path(carpeta) / "demo/satelite/satelite-13.webp").write_bytes(b"otro-contenido")
            with self.assertRaisesRegex(ValueError, "vista satelital"):
                preparar.archivos_publicos(True)

    def test_la_revision_de_fuentes_se_quita_entera_en_produccion(self):
        pagina = preparar.para_produccion(preparar.RAIZ / "demo/index.html").decode()
        for marca in ("irFuentes", "accesoFuentes", "externos/", "tituloExternos", "GloFAS", "VISTAS.fuentes"):
            self.assertNotIn(marca, pagina)

    def test_el_enlace_directo_no_reutiliza_la_portada_guardada_y_solo_existe_en_la_demo(self):
        with tempfile.TemporaryDirectory() as carpeta:
            sitio = Path(carpeta)
            preparar.reglas(sitio, False)
            reglas = (sitio / "_redirects").read_text(encoding="utf8")
            self.assertRegex(reglas, r"(?m)^/demo/revisar-fuentes\s+/demo/\s+200$")
            preparar.reglas(sitio, True)
            publicas = (sitio / "_redirects").read_text(encoding="utf8")
            self.assertNotIn("revisar-fuentes", publicas)
            self.assertNotIn("/demo/", publicas)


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

    def test_abrir_la_demo_normal_no_descarga_las_vistas_opcionales(self):
        portada = {"demo/index.html": "<html></html>", "demo/app.js": "1"}
        version, hashes, escritos = self.armar({**portada, **dict.fromkeys(preparar.OPCIONALES, "muestra")})
        self.assertEqual(set(hashes), {"/demo/", "/demo/app.js"})
        self.assertEqual(version, self.armar(portada)[0])
        self.assertTrue(preparar.OPCIONALES.issubset(escritos))

    def test_los_mosaicos_se_publican_sin_condicionar_la_instalacion(self):
        for base, inicio in (("demo", "demo/"), ("", "")):
            comunes = {inicio + "index.html": "<html></html>", inicio + "teselas/indice.json": "{}",
                       inicio + "satelite.js": "export {};", inicio + "satelite/satelite.json": "{}"}
            imagenes = {**{f"{inicio}teselas/inicio-{z}.webp": "webp" for z in (10, 13)},
                        f"{inicio}satelite/satelite-13.webp": "webp-sat"}
            version, hashes, escritos = self.armar({**comunes, **imagenes}, base)
            self.assertEqual(set(hashes), {"/" + inicio, "/" + inicio + "teselas/indice.json",
                                           "/" + inicio + "satelite.js", "/" + inicio + "satelite/satelite.json"})
            self.assertEqual(version, self.armar(comunes, base)[0])
            self.assertTrue(imagenes.keys() <= escritos.keys())


if __name__ == "__main__":
    unittest.main()
