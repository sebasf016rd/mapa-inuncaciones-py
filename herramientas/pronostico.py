"""Recorta el GFS de NOAA para Paraguay. Ver demo/PRONOSTICO.md."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import shutil
from threading import local

import eccodes as grib
import numpy as np
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

SALIDA = Path(__file__).resolve().parents[1] / "demo" / "gfs.json"
# La misma grilla, con un archivo por hora: la página muestra el mapa con solo el primero.
POR_HORA = SALIDA.with_suffix("")
ORIGEN = "https://noaa-gfs-bdp-pds.s3.amazonaws.com"
NORTE, SUR, OESTE, ESTE = -18, -32, -65, -50
# Ciclos de 6 h. El margen permite seguir mostrando 24 h si falta un ciclo.
HORAS = 42
hilo = local()


def pedir(url, **opciones):
    if not hasattr(hilo, "sesion"):
        hilo.sesion = requests.Session()
        reintentos = Retry(total=3, backoff_factor=1, status_forcelist=(429, 500, 502, 503, 504))
        hilo.sesion.mount("https://", HTTPAdapter(max_retries=reintentos))
    return hilo.sesion.get(url, timeout=(10, 45), **opciones)


def archivo(ciclo, hora):
    return (f"{ORIGEN}/gfs.{ciclo:%Y%m%d}/{ciclo:%H}/atmos/"
            f"gfs.t{ciclo:%H}z.pgrb2.0p25.f{hora:03d}")


def ultimo_ciclo(ahora):
    ciclo = ahora.replace(hour=ahora.hour // 6 * 6, minute=0, second=0, microsecond=0)
    for _ in range(3):
        r = pedir(archivo(ciclo, HORAS) + ".idx")
        # S3 también devuelve 403 para objetos aún no publicados.
        if r.status_code not in (403, 404):
            r.raise_for_status()
            if ":DSWRF:surface:" in r.text:
                return ciclo
        ciclo -= timedelta(hours=6)
    raise ValueError("No hay un ciclo completo del GFS")


def recortar(mensaje, paso, inicio):
    g = grib.codes_new_from_message(mensaje)
    try:
        esperado = dict(Ni=1440, Nj=721, scanningMode=0, numberOfMissing=0,
                        latitudeOfFirstGridPointInDegrees=90, longitudeOfFirstGridPointInDegrees=0,
                        iDirectionIncrementInDegrees=.25, jDirectionIncrementInDegrees=.25,
                        startStep=inicio, endStep=paso)
        for clave, valor in esperado.items():
            if grib.codes_get(g, clave) != valor:
                raise ValueError(f"GFS inesperado en f{paso:03d}, campo {clave}")
        valores = grib.codes_get_values(g).reshape(721, 1440)
        return valores[(90-NORTE)*4:(90-SUR)*4+1, (360+OESTE)*4:(360+ESTE)*4+1].flatten()
    finally:
        grib.codes_release(g)


def descargar(ciclo, paso):
    url = archivo(ciclo, paso)
    indice = pedir(url + ".idx")
    indice.raise_for_status()
    filas = [linea.split(":") for linea in indice.text.splitlines()]
    inicio = (paso - 1) // 6 * 6
    tramo = f"{inicio}-{paso} hour"
    campos = {
        "t": ("TMP", "2 m above ground", f"{paso} hour fcst"),
        "u": ("UGRD", "10 m above ground", f"{paso} hour fcst"),
        "v": ("VGRD", "10 m above ground", f"{paso} hour fcst"),
        "mm": ("APCP", "surface", tramo + " acc fcst"),
        "sol": ("DSWRF", "surface", tramo + " ave fcst"),
    }
    datos = {}
    for nombre, campo in campos.items():
        for fila, siguiente in zip(filas, filas[1:]):
            if tuple(fila[3:6]) != campo:
                continue
            desde, hasta = int(fila[1]), int(siguiente[1]) - 1
            with pedir(url, headers={"Range": f"bytes={desde}-{hasta}"}, stream=True) as r:
                r.raise_for_status()
                if r.status_code != 206 or not r.headers["Content-Range"].startswith(f"bytes {desde}-{hasta}/"):
                    raise ValueError("Se esperaba una parte del archivo GRIB")
                datos[nombre] = recortar(r.content, paso, inicio if nombre in ("mm", "sol") else paso)
            break
        else:
            raise ValueError(f"Falta {campo} en {url}")
    return datos


def por_hora(anterior, actual, n):
    # APCP es acumulado y DSWRF es un promedio desde el inicio del tramo
    # de seis horas. Recuperar sólo la hora que termina en el paso actual.
    mm = actual["mm"]
    sol = actual["sol"] * n
    if n > 1:
        mm = mm - anterior["mm"]
        sol = sol - anterior["sol"] * (n - 1)
    return np.maximum(mm, 0), np.maximum(sol, 0)


def generar(ciclo):
    def enteros(a):
        if not np.isfinite(a).all():
            raise ValueError("Valor no finito en GFS")
        return np.rint(a).astype(int).tolist()

    horas = []
    anterior = None
    with ThreadPoolExecutor(max_workers=4) as pool:
        for paso, actual in enumerate(pool.map(lambda p: descargar(ciclo, p), range(1, HORAS+1)), 1):
            if anterior is not None:
                mm, sol = por_hora(anterior, actual, (paso - 1) % 6 + 1)
                # Temperatura y componentes del viento al inicio, precipitación
                # y radiación durante la hora siguiente. Décimas salvo W/m².
                horas.append(dict(t=enteros((anterior["t"] - 273.15)*10),
                                  u=enteros(anterior["u"]*10), v=enteros(anterior["v"]*10),
                                  mm=enteros(mm*10), sol=enteros(sol)))
            anterior = actual
            print(f"GFS {ciclo:%Y-%m-%d %H} UTC +{paso} h", flush=True)
    return dict(ciclo=int(ciclo.timestamp()), norte=NORTE, oeste=OESTE, paso=.25,
                nx=(ESTE-OESTE)*4+1, ny=(NORTE-SUR)*4+1, horas=horas)


def por_archivo(grilla):
    # Cada archivo lleva la rejilla y el ciclo, y se llama como la hora Unix en que empieza.
    comun = {clave: valor for clave, valor in grilla.items() if clave != "horas"}
    primera = grilla["ciclo"] // 3600 + 1
    return {f"{primera + i}.json": dict(comun, hora=primera + i, **datos)
            for i, datos in enumerate(grilla["horas"])}


def guardar(datos, destino):
    temporal = destino.with_name(destino.name + ".tmp")
    temporal.write_text(json.dumps(datos, separators=(",", ":")), encoding="utf-8")
    temporal.replace(destino)


if __name__ == "__main__":
    ciclo = ultimo_ciclo(datetime.now(timezone.utc))
    salida = generar(ciclo)
    # Las horas del ciclo anterior se borran: la carpeta se publica tal cual.
    shutil.rmtree(POR_HORA, ignore_errors=True)
    POR_HORA.mkdir()
    for nombre, hora in por_archivo(salida).items():
        guardar(hora, POR_HORA / nombre)
    guardar(salida, SALIDA)
