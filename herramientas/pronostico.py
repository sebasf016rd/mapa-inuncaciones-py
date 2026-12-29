"""Recorta el GFS de NOAA para Paraguay. Ver demo/PRONOSTICO.md."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import shutil
from threading import Lock, local
import time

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
_sesiones = []
_candado = Lock()


def pedir(url, **opciones):
    if not hasattr(hilo, "sesion"):
        sesion = requests.Session()
        reintentos = Retry(total=3, backoff_factor=1, status_forcelist=(429, 500, 502, 503, 504))
        sesion.mount("https://", HTTPAdapter(max_retries=reintentos))
        hilo.sesion = sesion
        with _candado:
            _sesiones.append(sesion)
    return hilo.sesion.get(url, timeout=(10, 45), **opciones)


def cerrar_sesiones():
    with _candado:
        while _sesiones:
            _sesiones.pop().close()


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
    import eccodes as grib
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


def leer_rango(url, desde, hasta):
    rango = f"bytes={desde}-{hasta}" if hasta is not None else f"bytes={desde}-"
    prefijo = f"bytes {desde}-{hasta}/" if hasta is not None else f"bytes {desde}-"
    for intento in range(3):
        try:
            with pedir(url, headers={"Range": rango}, stream=True) as r:
                r.raise_for_status()
                if r.status_code != 206 or not r.headers.get("Content-Range", "").startswith(prefijo):
                    raise ValueError("Se esperaba una parte del archivo GRIB")
                return r.content
        except requests.RequestException:
            if intento == 2:
                raise
            time.sleep(1 << intento)


def descargar(ciclo, paso):
    url = archivo(ciclo, paso)
    indice = pedir(url + ".idx")
    indice.raise_for_status()
    filas = [linea.split(":") for linea in indice.text.splitlines() if linea.strip()]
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
        for i, fila in enumerate(filas):
            if len(fila) < 6 or tuple(fila[3:6]) != campo:
                continue
            desde = int(fila[1])
            siguiente = filas[i + 1] if i + 1 < len(filas) else None
            hasta = int(siguiente[1]) - 1 if siguiente and len(siguiente) > 1 else None
            contenido = leer_rango(url, desde, hasta)
            datos[nombre] = recortar(contenido, paso, inicio if nombre in ("mm", "sol") else paso)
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
    if ciclo.tzinfo is None:
        raise ValueError("ciclo debe incluir zona horaria UTC")

    def enteros(a):
        if not np.isfinite(a).all():
            raise ValueError("Valor no finito en GFS")
        return np.rint(a).astype(int).tolist()

    horas = []
    anterior = None
    try:
        with ThreadPoolExecutor(max_workers=12) as pool:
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
    finally:
        cerrar_sesiones()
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
    # Las horas del ciclo anterior se reemplazan juntas para no dejar la carpeta a medias.
    temporal = POR_HORA.with_name(POR_HORA.name + ".tmp")
    respaldo = POR_HORA.with_name(POR_HORA.name + ".anterior")
    for carpeta in (temporal, respaldo):
        if carpeta.exists():
            shutil.rmtree(carpeta)
    temporal.mkdir()
    for nombre, hora in por_archivo(salida).items():
        guardar(hora, temporal / nombre)
    if POR_HORA.exists():
        POR_HORA.rename(respaldo)
    try:
        temporal.rename(POR_HORA)
    except Exception:
        if respaldo.exists() and not POR_HORA.exists():
            respaldo.rename(POR_HORA)
        raise
    if respaldo.exists():
        shutil.rmtree(respaldo)
    guardar(salida, SALIDA)
