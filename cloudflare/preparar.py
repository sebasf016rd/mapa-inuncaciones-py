"""Prepara solo los archivos públicos de la demo para Workers Static Assets."""

import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile


CARPETA = Path(__file__).resolve().parent
RAIZ = CARPETA.parent
DESTINO = CARPETA / "dist"
MAX_ARCHIVOS = 20_000
MAX_BYTES = 25 * 1024 * 1024
INDICE = "demo/teselas/indice.json"


def teselas(indice):
    """Usar la misma selección entre la capa original y la de agua que en demo/index.html."""
    for z, columnas in indice["teselas"].items():
        for x, filas in columnas.items():
            propias = set(indice["propias"].get(z, {}).get(x, []))
            for y in filas:
                prefijo = "demo/" if y in propias else ""
                yield f"{prefijo}teselas/{z}/{x}/{y}.png"


def archivos_publicos():
    salida = subprocess.check_output(
        ["git", "ls-files", "-z", "--", "demo", "teselas", "vendor/leaflet-1.9.4"],
        cwd=RAIZ,
    )
    versionados = set(salida.decode().split("\0"))
    indice = json.loads((RAIZ / INDICE).read_bytes())
    archivos = {INDICE, "demo/index.html", "demo/comunidad/index.html", *teselas(indice)}
    for z, info in indice["mosaicos"].items():
        ruta = f"demo/teselas/inicio-{z}.webp"
        if hashlib.sha256((RAIZ / ruta).read_bytes()).hexdigest() != info["sha256"]:
            raise ValueError(f"El mosaico no coincide con el índice: {ruta}")
        archivos.add(ruta)
    for ruta in versionados:
        p = Path(ruta)
        if p.parent.as_posix() in {"demo", "demo/comunidad", "demo/fuentes",
                                  "vendor/leaflet-1.9.4", "vendor/leaflet-1.9.4/images"}:
            if p.suffix in {".css", ".js", ".woff2", ".svg", ".png"} or p.name in {"OFL.txt", "LICENSE"}:
                archivos.add(ruta)
    faltantes = archivos - versionados
    if faltantes:
        raise ValueError(f"Faltan {len(faltantes)} archivos en Git, por ejemplo {min(faltantes)}")
    return archivos


def preparar():
    archivos = archivos_publicos()
    if len(archivos) > MAX_ARCHIVOS:
        raise ValueError(f"La demo supera el límite de {MAX_ARCHIVOS} archivos del plan gratuito")
    total = 0
    # Una falla al copiar o validar no debe dejar una publicación a medias.
    with tempfile.TemporaryDirectory(dir=CARPETA, prefix=".dist-") as temporal:
        sitio = Path(temporal) / "sitio"
        for ruta in sorted(archivos):
            origen = RAIZ / ruta
            tamano = origen.stat().st_size
            if not 0 < tamano <= MAX_BYTES or origen.is_symlink():
                raise ValueError(f"Archivo inválido o demasiado grande: {ruta}")
            total += tamano
            destino = sitio / ruta
            destino.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(origen, destino)
        for nombre in ("_headers", "_redirects"):
            shutil.copyfile(CARPETA / nombre, sitio / nombre)
        if DESTINO.exists():
            if DESTINO.resolve() != DESTINO:
                raise ValueError(f"Destino redirigido: {DESTINO}")
            shutil.rmtree(DESTINO)
        sitio.rename(DESTINO)
    print(f"Demo: {len(archivos)} archivos, {total / 1024**2:.1f} MiB. "
          f"Quedan {MAX_ARCHIVOS - len(archivos)} archivos disponibles.")


if __name__ == "__main__":
    preparar()
