"""Prepara la demo o el sitio de producción para Workers Static Assets."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile


CARPETA = Path(__file__).resolve().parent
RAIZ = CARPETA.parent
MAX_ARCHIVOS = 20_000
MAX_BYTES = 25 * 1024 * 1024
INDICE = "demo/teselas/indice.json"
CRECIDAS = "demo/crecidas/teselas/indice.json"
# Las teselas del nivel máximo se publican en lotes de LOTE x LOTE: Workers gratis admite 20.000 archivos
# y z13 (30 m) solo ya pasa de 18.000. demo/index.html las recorta del lote; el índice publicado dice "lote".
LOTE = 4
SOLO_DEMO = {"demo/publicidad.css", "demo/vivero.svg", "demo/comunidad/ejemplo.js",
             "demo/comunidad/index.html"}


def teselas(indice, sin_zmax=False):
    """Usar la misma selección entre la capa original y la de agua que en demo/index.html."""
    for z, columnas in indice["teselas"].items():
        if sin_zmax and int(z) == indice["zmax"]:
            continue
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
    archivos = {INDICE, "demo/index.html", "demo/comunidad/index.html", "demo/contacto/index.html", "demo/crecidas/index.html",
                *teselas(indice, sin_zmax=True)}
    # Visor de crecidas: sus teselas y datos, si ya se generaron (herramientas/CRECIDAS.md).
    if (RAIZ / CRECIDAS).exists():
        crecidas = json.loads((RAIZ / CRECIDAS).read_bytes())
        archivos |= {CRECIDAS, "demo/crecidas/niveles.json"}
        archivos |= {f"demo/crecidas/teselas/{z}/{x}/{y}.png"
                     for z, columnas in crecidas["teselas"].items() for x, filas in columnas.items() for y in filas}
    for z, info in indice["mosaicos"].items():
        ruta = f"demo/teselas/inicio-{z}.webp"
        if hashlib.sha256((RAIZ / ruta).read_bytes()).hexdigest() != info["sha256"]:
            raise ValueError(f"El mosaico no coincide con el índice: {ruta}")
        archivos.add(ruta)
    for ruta in versionados:
        p = Path(ruta)
        if p.parent.as_posix() in {"demo", "demo/comunidad", "demo/contacto", "demo/crecidas", "demo/fuentes",
                                  "vendor/leaflet-1.9.4", "vendor/leaflet-1.9.4/images"}:
            if p.suffix in {".css", ".js", ".woff2", ".svg", ".png"} or p.name in {"OFL.txt", "LICENSE"}:
                archivos.add(ruta)
    faltantes = archivos - versionados
    if faltantes:
        raise ValueError(f"Faltan {len(faltantes)} archivos en Git, por ejemplo {min(faltantes)}")
    return archivos


def lotes(indice):
    """Grupos de teselas del nivel máximo: (X, Y) del lote -> rutas de sus teselas con su posición."""
    z = indice["zmax"]
    grupos = {}
    for ruta in teselas({**indice, "teselas": {str(z): indice["teselas"][str(z)]}}):
        x, y = (int(v) for v in ruta.removesuffix(".png").split("/")[-2:])
        grupos.setdefault((x // LOTE, y // LOTE), []).append((ruta, x % LOTE, y % LOTE))
    return grupos


def escribir_lotes(indice, carpeta):
    """Arma cada lote como PNG de paleta, con los mismos colores y transparencias que las teselas."""
    from PIL import Image
    z = indice["zmax"]
    for (lx, ly), partes in lotes(indice).items():
        lienzo = None
        for ruta, dx, dy in partes:
            with Image.open(RAIZ / ruta) as tesela:
                if lienzo is None:
                    lienzo = Image.new("P", (256 * LOTE, 256 * LOTE), 0)
                    lienzo.putpalette(tesela.getpalette())
                    transparencia = tesela.info.get("transparency")
                lienzo.paste(tesela, (dx * 256, dy * 256))
        destino = carpeta / f"{z}/lote-{lx}-{ly}.png"
        destino.parent.mkdir(parents=True, exist_ok=True)
        lienzo.save(destino, transparency=transparencia, bits=4)
        yield destino


def para_produccion(origen):
    """El código fuente funciona directamente en GitHub Pages, sin compilar la demo."""
    texto = origen.read_text(encoding="utf-8")
    texto = re.sub(r"(?ms)^[ \t]*<!-- solo-demo -->.*?<!-- /solo-demo -->\n?", "", texto)
    texto = re.sub(r"(?ms)^[ \t]*/\* solo-demo \*/.*?/\* /solo-demo \*/\n?", "", texto)
    if origen.name == "index.html":
        texto = texto.replace("Demo | ", "").replace(" https://demo.mapainundacionespy.org", "")
        if origen.parent == RAIZ / "demo":
            texto = texto.replace("../", "/")
    elif origen.name == "config.js":
        texto += "export const canal = 'produccion';\nexport const sitio = '';\n"
    if re.search(r"\bdemo\b", texto, re.IGNORECASE):
        raise ValueError(f"Quedaron referencias a la demo en {origen}")
    return texto.encode("utf-8")


def con_registro(pagina):
    """Agregar a la página del mapa el registro de sw.js, que solo existe en lo que arma este archivo."""
    registro = (CARPETA / "sw-registro.js").read_text(encoding="utf-8")
    partes = pagina.decode("utf-8").split("</body>")
    if len(partes) != 2 or "</script>" in registro:
        raise ValueError("No se pudo agregar el registro de sw.js a la página del mapa")
    return f"{partes[0]}<script>\n{registro}</script>\n</body>{partes[1]}".encode("utf-8")


def guardar_aplicacion(sitio, publicados, base):
    """Escribir sw.js con la lista de lo que el navegador guarda: todo menos las teselas sueltas."""
    rutas = {}
    for ruta in sorted(publicados):
        if re.search(r"(^|/)teselas/\d+/", ruta) or Path(ruta).name in {"OFL.txt", "LICENSE"}:
            continue
        # Una carpeta se guarda con su dirección real: /contacto/index.html redirige a /contacto/.
        rutas["/" + ruta.removesuffix("index.html")] = hashlib.sha256((sitio / ruta).read_bytes()).hexdigest()
    version = hashlib.sha256(json.dumps(rutas, sort_keys=True).encode()).hexdigest()[:12]
    texto = (CARPETA / "sw.js").read_text(encoding="utf-8")
    if texto.count("'__VERSION__'") != 1 or texto.count("__ARCHIVOS__") != 1:
        raise ValueError("sw.js no tiene los lugares para la versión y la lista de archivos")
    texto = texto.replace("__VERSION__", version).replace("__ARCHIVOS__", json.dumps(sorted(rutas), indent=1))
    (sitio / base / "sw.js").write_text(texto, encoding="utf-8", newline="\n")
    return len(rutas)


def reglas(sitio, produccion):
    for nombre in ("_headers", "_redirects"):
        origen = CARPETA / nombre
        if not produccion:
            shutil.copyfile(origen, sitio / nombre)
            continue
        lineas = origen.read_text(encoding="utf-8").splitlines()
        if nombre == "_headers":
            lineas = [linea.replace("/demo/fuentes/", "/fuentes/") for linea in lineas
                      if not linea.lstrip().startswith("X-Robots-Tag:")]
        else:
            lineas = [linea.replace("/demo/gfs", "/gfs", 1) for linea in lineas
                      if not re.match(r"^\s*/\s+", linea)]
        (sitio / nombre).write_text("\n".join(lineas) + "\n", encoding="utf-8")


def preparar(produccion=False):
    salida = CARPETA / ("dist-produccion" if produccion else "dist")
    archivos = archivos_publicos()
    if produccion:
        archivos -= SOLO_DEMO
    indice = json.loads((RAIZ / INDICE).read_bytes())
    cantidad_lotes = len(lotes(indice))
    if len(archivos) + cantidad_lotes + 1 > MAX_ARCHIVOS:
        raise ValueError(f"El sitio supera el límite de {MAX_ARCHIVOS} archivos del plan gratuito")
    total = 0
    publicados = []
    # Una falla al copiar o validar no debe dejar una publicación a medias.
    with tempfile.TemporaryDirectory(dir=CARPETA, prefix=".dist-") as temporal:
        sitio = Path(temporal) / "sitio"
        for ruta in sorted(archivos):
            origen = RAIZ / ruta
            tamano = origen.stat().st_size
            if not 0 < tamano <= MAX_BYTES or origen.is_symlink():
                raise ValueError(f"Archivo inválido o demasiado grande: {ruta}")
            publicados.append(ruta.removeprefix("demo/") if produccion else ruta)
            destino = sitio / publicados[-1]
            destino.parent.mkdir(parents=True, exist_ok=True)
            if produccion and (origen.name == "index.html" or
                               ruta in {"demo/comunidad/config.js", "demo/comunidad/datos.js"}):
                contenido = para_produccion(origen)
            elif ruta == "demo/index.html":
                contenido = origen.read_bytes()
            elif ruta == INDICE:
                contenido = json.dumps({**indice, "lote": LOTE}, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
            else:
                contenido = None
                shutil.copyfile(origen, destino)
            if contenido is not None:
                if ruta == "demo/index.html":
                    contenido = con_registro(contenido)
                tamano = destino.write_bytes(contenido)
            total += tamano
        base_teselas = sitio / Path(INDICE).parent.relative_to("demo" if produccion else ".")
        for destino in escribir_lotes(indice, base_teselas):
            publicados.append(destino.relative_to(sitio).as_posix())
            total += destino.stat().st_size
        guardados = guardar_aplicacion(sitio, publicados, "" if produccion else "demo")
        reglas(sitio, produccion)
        if salida.exists():
            if salida.resolve() != salida:
                raise ValueError(f"Destino redirigido: {salida}")
            shutil.rmtree(salida)
        sitio.rename(salida)
    nombre = "Producción" if produccion else "Demo"
    print(f"{nombre}: {len(archivos) + cantidad_lotes} archivos ({cantidad_lotes} lotes de z{indice['zmax']}) y sw.js, {total / 1024**2:.1f} MiB. "
          f"El navegador guarda {guardados}. Quedan {MAX_ARCHIVOS - len(archivos) - cantidad_lotes - 1} archivos disponibles.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--produccion", action="store_true", help="preparar la aplicación para la raíz del sitio")
    preparar(parser.parse_args().produccion)
