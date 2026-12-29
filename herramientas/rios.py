"""Lecturas de la DMH para el gráfico de tendencias. No modifica la simulación."""
import argparse
import html
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import re
import time
import unicodedata
from urllib.request import Request, urlopen

FUENTE = "https://www.meteorologia.gov.py/nivel-rio/"
ESTACIONES = {
    "bahia_negra": 2000086033, "fuerte_olimpo": 2000086010, "isla_margarita": 2000086009,
    "vallemi": 2000086088, "concepcion": 2000086134, "puerto_antequera": 2000086184,
    "rosario": 2000086183, "asuncion": 2000086218, "villeta": 2000086211,
    "alberdi": 2000086254, "pilar": 2000086255, "humaita": 2000086252,
    "ayolas": 2000086261, "coratei": 2000086264, "panchito_lopez": 2000086263,
    "cerrito": 2000086253, "ita_cora": 2000086288, "ita_piru": 2000086257, "cde": 2000086248,
}
POR_CODIGO = {v: k for k, v in ESTACIONES.items()}
CANTIDAD = 30


def descargar(ruta):
    pedido = Request(FUENTE + ruta, headers={
        "User-Agent": "MapaInundacionesPY/1.0 (+https://mapainundacionespy.org/acerca/)"})
    with urlopen(pedido, timeout=25) as respuesta:
        contenido = respuesta.read(1_000_001)
        if len(contenido) > 1_000_000 or not respuesta.url.startswith(FUENTE):
            raise ValueError("Respuesta inesperada de la DMH")
        return contenido.decode("utf-8")


def verificar_nombre(estacion, nombre):
    texto = unicodedata.normalize("NFKD", nombre.casefold())
    clave = "_".join("".join(c for c in texto if not unicodedata.combining(c)).split())
    if clave != ("ciudad_del_este" if estacion == "cde" else estacion):
        raise ValueError(f"Nombre inesperado para {estacion}")


def verificar_lectura(estacion, fecha, nivel, hoy):
    dia = date.fromisoformat(fecha)
    if dia.isoformat() != fecha or dia > hoy or dia.year < 2000:
        raise ValueError(f"Fecha inválida en {estacion}")
    # Las reglas tienen ceros locales. Un cero o un valor negativo sí puede ser una lectura.
    if type(nivel) not in (int, float) or not -5 <= nivel <= (50 if estacion == "cde" else 20):
        raise ValueError(f"Nivel inválido en {estacion}")


def resumen(pagina, hoy):
    lecturas = {}
    for fila in re.findall(r"<tr\b[^>]*>(.*?)</tr>", pagina, re.I | re.S):
        enlace = re.search(r'vermas_convencional\.php\?code=(\d+)["\']', fila)
        if not enlace or int(enlace[1]) not in POR_CODIGO:
            continue
        estacion = POR_CODIGO[int(enlace[1])]
        if estacion in lecturas:
            raise ValueError(f"Estación duplicada: {estacion}")
        celdas = re.findall(r"<td\b[^>]*>(.*?)</td>", fila, re.I | re.S)
        if len(celdas) < 3:
            continue
        nombre, dia, valor = [html.unescape(re.sub("<[^>]*>", "", c)).strip() for c in celdas[:3]]
        verificar_nombre(estacion, nombre)
        metros = re.fullmatch(r"([+-]?\d{1,2}(?:[.,]\d{1,2})?)\s*m", valor)
        if not metros or not dia:
            continue
        fecha = datetime.strptime(dia, "%d-%m-%Y").date().isoformat()
        nivel = float(metros[1].replace(",", "."))
        verificar_lectura(estacion, fecha, nivel, hoy)
        lecturas[estacion] = (fecha, nivel)
    if not lecturas or max(f for f, _ in lecturas.values()) < (hoy - timedelta(days=2)).isoformat():
        raise ValueError("No se encontraron lecturas recientes en la tabla de la DMH")
    return lecturas


def historial(pagina, estacion, hoy):
    # La DMH publica las fechas observadas y los niveles de su gráfico en dos listas paralelas.
    bloque = re.search(r"\bvar\s+php_vars\s*=\s*([^;]+);", pagina)
    if not bloque:
        raise ValueError("Sin histórico")
    datos = json.loads(bloque[1])
    verificar_nombre(estacion, datos["nombre"])
    serie = {}
    for fecha, nivel in zip(datos["categories"], datos["data"], strict=True):
        if nivel is None:
            continue
        verificar_lectura(estacion, fecha, nivel, hoy)
        if fecha in serie:
            raise ValueError(f"Fecha duplicada en {estacion}")
        serie[fecha] = nivel
    return serie


def actualizar(anterior, hoy, obtener=descargar):
    revision = 0
    if anterior is not None:
        if anterior["version"] != 1 or anterior["lecturas"].keys() != ESTACIONES.keys():
            raise ValueError("Archivo anterior incompatible")
        if "revision" in anterior:
            revision = anterior["revision"]
            if type(revision) is not int or not 1 <= revision < 2**53:
                raise ValueError("Revisión de lecturas inválida")
        for estacion, serie in anterior["lecturas"].items():
            for fecha, nivel in serie.items():
                verificar_lectura(estacion, fecha, nivel, hoy)
    tabla = resumen(obtener("indexconvencional.php"), hoy)
    resultado = {}
    for estacion, codigo in ESTACIONES.items():
        serie = dict(anterior["lecturas"][estacion]) if anterior else {}
        ultima = max(serie, default="")
        if estacion not in tabla or tabla[estacion][0] < ultima:
            if not serie:
                raise ValueError(f"Falta la estación {estacion} en la tabla inicial")
            print(f"::warning::Se conserva la última lectura de {estacion} ({ultima})")
        else:
            fecha, nivel = tabla[estacion]
            # Una sola consulta al índice por ejecución normal. Volver al histórico
            # si se perdió una ejecución o la estación tardó más de un día en informar.
            if not ultima or (date.fromisoformat(fecha) - date.fromisoformat(ultima)).days > 1:
                try:
                    time.sleep(0.5)
                    datos = historial(obtener(f"vermas.php?id={codigo}"), estacion, hoy)
                    serie.update({f: n for f, n in datos.items() if ultima < f < fecha})
                except (OSError, ValueError, TypeError, KeyError) as error:
                    if not serie:
                        raise
                    print(f"::warning::No se pudo recuperar el histórico de {estacion}: {error}")
            serie[fecha] = nivel
        if len(serie) < 2:
            raise ValueError(f"Faltan lecturas para {estacion}")
        resultado[estacion] = dict(sorted(serie.items())[-CANTIDAD:])
        print(estacion, max(serie), serie[max(serie)], "m")
    # La fecha de observación puede repetirse si la DMH corrige el nivel del día.
    if not revision or resultado != anterior["lecturas"]:
        revision += 1
        if revision >= 2**53:
            raise ValueError("Revisión de lecturas fuera de rango")
    return {"version": 1, "revision": revision, "lecturas": resultado}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("salida", type=Path)
    parser.add_argument("--anterior", type=Path)
    args = parser.parse_args()
    previo = json.loads(args.anterior.read_bytes()) if args.anterior else None
    hoy = datetime.now(timezone(timedelta(hours=-3))).date()
    datos = actualizar(previo, hoy)
    args.salida.write_text(json.dumps(datos, sort_keys=True, separators=(",", ":")) + "\n",
                           encoding="utf-8", newline="\n")
