"""Prepara pronósticos fluviales para el visor local. No modifica reportes ni simulaciones."""
import argparse
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import tempfile
from urllib.parse import quote
from urllib.request import HTTPRedirectHandler, Request, build_opener
import xml.etree.ElementTree as ET


BASE = "https://floodforecasting.googleapis.com/v1/"
CARPETA = Path(__file__).resolve().parents[1] / "demo" / "floodhub"
NIVELES = {"ABOVE_NORMAL", "SEVERE", "EXTREME"}
MAX_BYTES = 8 * 1024 * 1024


class SinRedireccion(HTTPRedirectHandler):
    # La clave del proyecto solo puede llegar al servicio de Google.
    def redirect_request(self, *args):
        return None


def cliente(clave):
    http = build_opener(SinRedireccion)

    def pedir(ruta, cuerpo=None):
        consulta = Request(BASE + ruta, headers={"X-Goog-Api-Key": clave, "Content-Type": "application/json"},
                           data=json.dumps(cuerpo).encode() if cuerpo is not None else None)
        with http.open(consulta, timeout=30) as respuesta:
            contenido = respuesta.read(MAX_BYTES + 1)
        if len(contenido) > MAX_BYTES:
            raise ValueError("Respuesta demasiado grande")
        return json.loads(contenido)
    return pedir


def paginas(pedir, ruta, campo, **parametros):
    consulta = {"pageSize": 1000, **parametros}
    vistos = set()
    for _ in range(100):
        pagina = pedir(ruta, consulta.copy())
        # La codificación JSON de protobuf puede omitir una lista vacía.
        if not isinstance(pagina, dict) or set(pagina) - {campo, "nextPageToken"}:
            raise ValueError(f"Respuesta inesperada en {campo}")
        filas = pagina.get(campo, [])
        if not isinstance(filas, list):
            raise ValueError(f"Lista inválida en {campo}")
        yield from filas
        token = pagina.get("nextPageToken")
        if not token:
            return
        if not isinstance(token, str) or token in vistos:
            raise ValueError("Paginación inválida")
        vistos.add(token)
        consulta["pageToken"] = token
    raise ValueError("Demasiadas páginas")


def instante(fecha):
    t = datetime.fromisoformat(fecha.replace("Z", "+00:00"))
    if t.tzinfo is None:
        raise ValueError("Fecha sin zona horaria")
    return t.astimezone(timezone.utc)


def iso(t):
    return t.isoformat(timespec="seconds").replace("+00:00", "Z")


def periodo(inicio, fin):
    desde, hasta = instante(inicio), instante(fin)
    if desde >= hasta:
        raise ValueError("Período inválido")
    return {"desde": iso(desde), "hasta": iso(hasta)}


def punto(lat, lon):
    if (type(lat) not in (int, float) or type(lon) not in (int, float)
            or not -90 <= lat <= 90 or not -180 <= lon <= 180):
        raise ValueError("Coordenadas inválidas")
    return [lat, lon]


def poligonos(kml):
    # Los KML vienen en longitud, latitud y altura opcional. Leaflet usa latitud, longitud.
    if "<!DOCTYPE" in kml.upper() or "<!ENTITY" in kml.upper():
        raise ValueError("KML no admitido")

    def anillo(borde):
        texto = borde.findtext("./{*}LinearRing/{*}coordinates")
        if not texto:
            raise ValueError("Contorno vacío")
        puntos = []
        for par in texto.split():
            lon, lat, *_ = par.split(",")
            puntos.append(punto(float(lat), float(lon)))
        if len(puntos) < 4 or puntos[0] != puntos[-1] or len(set(map(tuple, puntos))) < 3:
            raise ValueError("Contorno inválido")
        return puntos

    raiz = ET.fromstring(kml)
    zonas = []
    for p in raiz.iter():
        if p.tag.split("}")[-1] != "Polygon":
            continue
        exterior = p.findall("./{*}outerBoundaryIs")
        if len(exterior) != 1:
            raise ValueError("Falta el contorno exterior")
        zonas.append([anillo(exterior[0]), *(anillo(b) for b in p.findall("./{*}innerBoundaryIs"))])
    if not zonas:
        raise ValueError("Área sin polígonos")
    return zonas


def preparar(pedir, ahora):
    region = {"regionCode": "PY", "includeNonQualityVerified": False}
    estados = paginas(pedir, "floodStatus:searchLatestFloodStatusByArea", "floodStatuses", **region)
    estaciones = {}
    for e in estados:
        if e.get("qualityVerified") is not True:
            continue
        clave = e["gaugeId"]
        if not clave or clave in estaciones:
            raise ValueError("Estación repetida o sin identificador")
        emitido = instante(e["issuedTime"])
        if emitido > ahora + timedelta(minutes=5):
            raise ValueError("Fecha de emisión futura")
        rango = e["forecastTimeRange"]
        intervalo = periodo(rango["start"], rango["end"])
        if instante(intervalo["hasta"]) <= ahora or ahora - emitido > timedelta(hours=24):
            continue
        nivel = e.get("severity")
        if nivel not in NIVELES | {"NO_FLOODING"}:
            continue
        lugar = e["gaugeLocation"]
        estaciones[clave] = {**intervalo, "nivel": nivel, "emitido": iso(emitido),
                             "punto": punto(lugar["latitude"], lugar["longitude"])}

    alertas = {k: e for k, e in estaciones.items() if e["nivel"] in NIVELES}
    if alertas:
        for g in paginas(pedir, "gauges:searchGaugesByArea", "gauges", **region):
            if g["gaugeId"] in alertas:
                lugar = " · ".join(dict.fromkeys(v.strip() for v in (g.get("siteName"), g.get("river")) if v))
                if lugar:
                    alertas[g["gaugeId"]]["nombre"] = lugar[:140]

    # Un evento puede cruzar la frontera aunque sus estaciones estén en otro país.
    # Nunca se usa el área de notificación de una estación como zona de inundación.
    eventos = []
    for e in paginas(pedir, "significantEvents:search", "significantEvents"):
        paises = e["affectedCountryCodes"]
        if not isinstance(paises, list):
            raise ValueError("Países inválidos")
        if "PY" not in paises:
            continue
        rango = e["eventInterval"]
        minimo = not rango.get("endTime")
        intervalo = periodo(rango["startTime"], rango["minimumEndTime"] if minimo else rango["endTime"])
        if instante(intervalo["hasta"]) <= ahora:
            continue
        clave = e["eventPolygonId"]
        if not clave or clave in (".", ".."):
            raise ValueError("Evento sin área")
        area = pedir("serializedPolygons/" + quote(clave, safe=""))
        if area["polygonId"] != clave:
            raise ValueError("El área no corresponde al evento")
        eventos.append({**intervalo, "minimo": minimo, "zonas": poligonos(area["kml"])})
    return {"version": 1, "consulta": iso(ahora), "estaciones": len(estaciones),
            "alertas": list(alertas.values()), "eventos": eventos}


def ejemplo(ahora):
    """Respuestas ficticias para recorrer el mismo importador sin credenciales ni red."""
    def hora(h):
        return iso(ahora + timedelta(hours=h))

    def regla(id_, nivel, lat, lon):
        return {"gaugeId": id_, "qualityVerified": True, "issuedTime": hora(-1), "severity": nivel,
                "gaugeLocation": {"latitude": lat, "longitude": lon},
                "forecastTimeRange": {"start": hora(-1), "end": hora(18)}}

    kml = """<kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><Polygon>
      <outerBoundaryIs><LinearRing><coordinates>
      -55.898,-27.326 -55.887,-27.308 -55.869,-27.313 -55.863,-27.325
      -55.879,-27.336 -55.898,-27.326
      </coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>"""
    datos = {
        "floodStatus:searchLatestFloodStatusByArea": {"floodStatuses": [
            regla("A", "SEVERE", -27.331, -55.907), regla("B", "ABOVE_NORMAL", -27.295, -55.834),
            regla("C", "NO_FLOODING", -27.25, -55.8)]},
        "gauges:searchGaugesByArea": {"gauges": [
            {"gaugeId": "A", "siteName": "Encarnación", "river": "Paraná"},
            {"gaugeId": "B", "siteName": "Cambyretá"}]},
        "significantEvents:search": {"significantEvents": [
            {"affectedCountryCodes": ["PY"], "eventPolygonId": "prueba",
             "eventInterval": {"startTime": hora(2), "minimumEndTime": hora(26)}}]},
        "serializedPolygons/prueba": {"polygonId": "prueba", "kml": kml}
    }
    return lambda ruta, cuerpo=None: datos[ruta]


def guardar(datos, destino):
    contenido = json.dumps(datos, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
    if len(contenido) > MAX_BYTES:
        raise ValueError("Archivo demasiado grande")
    destino.parent.mkdir(exist_ok=True, parents=True)
    archivo = tempfile.NamedTemporaryFile(dir=destino.parent, delete=False)
    temporal = Path(archivo.name)
    try:
        with archivo:
            archivo.write(contenido)
        temporal.replace(destino)
    finally:
        temporal.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ejemplo", action="store_true", help="usar solo respuestas ficticias")
    args = parser.parse_args()
    ahora = datetime.now(timezone.utc)
    clave = os.environ.get("FLOOD_HUB_API_KEY")
    if not args.ejemplo and not clave:
        parser.error("Falta FLOOD_HUB_API_KEY. Para la prueba local usá --ejemplo.")
    pedir = ejemplo(ahora) if args.ejemplo else cliente(clave)
    datos = preparar(pedir, ahora)
    datos["ejemplo"] = args.ejemplo
    modo = "ejemplo" if args.ejemplo else "local"
    guardar(datos, CARPETA / ("ejemplo.local.json" if args.ejemplo else "datos.local.json"))
    print(f"{modo}: estaciones {datos['estaciones']}, alertas {len(datos['alertas'])}, "
          f"eventos {len(datos['eventos'])}. Abrí /demo/?floodhub={modo}")


if __name__ == "__main__":
    main()
