"""Servidor y archivo de revisión local. El lector se comparte con el Worker de la demo."""
import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
from tempfile import NamedTemporaryFile
from threading import Lock
from time import time

RAIZ = Path(__file__).resolve().parents[1]
SALIDA = RAIZ / "demo/externos/datos.local.json"


def actualizar(salida=SALIDA):
    contenido = subprocess.check_output(["node", str(RAIZ / "herramientas/fuentes.mjs"), "--local"], timeout=30)
    datos = json.loads(contenido)
    if datos.get("version") != 1 or not datos.get("fuentes"):
        raise ValueError("Respuesta inválida del importador")
    salida.parent.mkdir(parents=True, exist_ok=True)
    tmp = NamedTemporaryFile(dir=salida.parent, delete=False, suffix=".tmp")
    try:
        with tmp:
            tmp.write(contenido)
        Path(tmp.name).replace(salida)
    finally:
        Path(tmp.name).unlink(missing_ok=True)
    for nombre, fuente in datos["fuentes"].items():
        estado = "sin actualizar" if fuente.get("fallo") else "parcial" if fuente["parcial"] else "OK"
        cantidad = len(fuente["items"]) if fuente["consulta"] else "sin datos"
        print(f"{nombre}: {cantidad} ({estado})")
    return datos


class VistaLocal(SimpleHTTPRequestHandler):
    """Lectura en este equipo. Varias pestañas comparten una consulta cada 15 minutos."""
    candado = Lock()

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=RAIZ, **kwargs)

    def list_directory(self, path):
        self.send_error(404)

    def send_head(self):
        if self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}":
            return self.send_error(403)
        ruta = Path(self.translate_path(self.path)).resolve()
        if ruta == RAIZ:
            self.send_response(302)
            self.send_header("Location", "/demo/?fuentes=local#fuentes")
            self.end_headers()
            return None
        if ruta == SALIDA:
            if self.headers.get("Sec-Fetch-Site", "none") not in ("same-origin", "none"):
                return self.send_error(403)
            with self.candado:
                edad = time() - ruta.stat().st_mtime if ruta.exists() else None
                if edad is None or not 0 <= edad < 900:
                    try:
                        actualizar()
                    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError):
                        return self.send_error(503, "No se pudo preparar la copia local")
        elif ruta != RAIZ / "reportes.json" and not any(
            ruta.is_relative_to(RAIZ / base) for base in ("demo", "teselas", "vendor/leaflet-1.9.4")
        ):
            return self.send_error(404)
        elif ruta.name.startswith(".") or ruta.name.endswith((".local.json", ".tmp")):
            return self.send_error(404)
        return super().send_head()

    def copyfile(self, source, outputfile):
        # Leaflet cancela teselas en vuelo al mover el mapa o cerrar la pestaña.
        try:
            super().copyfile(source, outputfile)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--servir", action="store_true", help="Abrir el mapa local y consultar bajo demanda")
    parser.add_argument("--puerto", type=int, default=8794)
    args = parser.parse_args()
    if args.servir:
        with ThreadingHTTPServer(("127.0.0.1", args.puerto), VistaLocal) as servidor:
            print(f"Revisión local en http://127.0.0.1:{servidor.server_port}/", flush=True)
            try:
                servidor.serve_forever()
            except KeyboardInterrupt:
                pass
    else:
        resultado = actualizar()
        if any(f.get("fallo") or f.get("parcial") for f in resultado["fuentes"].values()):
            raise SystemExit(1)
