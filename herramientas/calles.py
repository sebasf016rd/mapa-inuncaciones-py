"""Arma demo/calles/: las calles y rutas de Paraguay para autos, que «¿Puedo llegar?» usa para buscar el camino en el
navegador (demo/ruteo.js), sin un servicio de rutas.

    python -m pip install osmium
    curl -L -o paraguay.osm.pbf https://download.geofabrik.de/south-america/paraguay-latest.osm.pbf
    python herramientas/calles.py paraguay.osm.pbf

Tarda un minuto. Con los mismos datos escribe siempre los mismos archivos, y con datos nuevos solo cambian las zonas que
alguien editó. Después hay que correr las pruebas: node --test pruebas/ruteo.test.mjs

© OpenStreetMap contributors. Los archivos derivan de su base de datos y se publican con la misma licencia, ODbL 1.0
(https://opendatacommons.org/licenses/odbl/1-0/). LEEME.txt, que se escribe junto con ellos, lo dice.

Las velocidades y las reglas de acceso siguen el perfil de autos de OSRM (BSD-2) que usa FOSSGIS
(github.com/fossgis-routing-server/cbf-routing-profiles), con estos cambios: el estado de una huella (tracktype) no frena a una
ruta, el piso de tierra limita aunque haya una máxima señalizada, una balsa suma la espera, un portón con llave no se pasa, y se
guarda qué es privado, qué es un vado y qué es solo para 4x4.

principal.json tiene las rutas de todo el país; x_y.json, lo demás de un cuadro de 0,25°. En cada archivo:
  n  cruces, ordenados: diferencia de x y de y con el anterior, en cienmilésimos de grado. Dos archivos hablan del mismo cruce
     si tiene las mismas coordenadas: por eso no hay dos cruces distintos en un mismo lugar.
  e  tramos entre dos cruces (a < b): diferencia de a con el anterior, y b - a.
  t  para cada tramo, qué fila de «c» le toca.
  c  filas distintas de [clase, km/h, preferencia en %, mano, piso, acceso, cuidado, ruta].
     mano: 0 las dos, 1 de a hacia b, 2 de b hacia a. piso: 0 sin dato, 1 firme, 2 tierra.
     acceso: 0 libre, 1 solo para quienes van ahí, 2 privado. cuidado: 1 vado, 2 solo para 4x4, 3 las dos cosas.
     Un portón privado o un vado que en el mapa es un punto queda como un tramo de un par de metros.
  g  dibujo de cada tramo: cuántos puntos hay entre las dos puntas y las diferencias de cada uno con el anterior.
  k  cuántos tramos, los primeros, están también en otro cuadro.
  s  giros prohibidos (solo en principal.json): cuántos cruces, y las coordenadas de cada uno en el orden en que se pasan.
Los números van como en las polilíneas de Google: de a 5 bits, desde el carácter 63.
"""

import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re

FORMATO = 1
CUADRO = 25_000  # Lado de cada cuadro, en cienmilésimos de grado.
TOLERANCIA = 2.0  # Metros que puede separarse el dibujo simplificado del original.
DESTINO = Path(__file__).resolve().parent.parent / "demo/calles"

CLASES = ["motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary",
          "tertiary_link", "unclassified", "residential", "living_street", "service", "track", "ferry"]
PRINCIPALES = {*CLASES[:10], "ferry"}
VELOCIDAD = dict(zip(CLASES, [90, 45, 85, 40, 65, 30, 55, 25, 40, 20, 25, 25, 10, 15, 10, 5]))
PISO = {"cement": 80, "compacted": 80, "fine_gravel": 80, "paving_stones": 60, "metal": 60, "bricks": 60, "grass": 40, "wood": 40,
        "sett": 40, "grass_paver": 40, "gravel": 40, "unpaved": 40, "ground": 40, "dirt": 40, "pebblestone": 40, "tartan": 40,
        "cobblestone": 30, "clay": 30, "earth": 20, "stone": 20, "rocky": 20, "sand": 20, "mud": 10}
FIRME = {"asphalt", "paved", "concrete", "concrete:plates", "concrete:lanes", "cement", "paving_stones", "bricks", "sett", "cobblestone", "metal"}
TIERRA = {"compacted", "fine_gravel", "gravel", "unpaved", "ground", "dirt", "pebblestone", "clay", "earth", "sand", "mud", "grass", "rocky", "stone"}
HUELLA = {"grade1": 15, "grade2": 5, "grade3": 0, "grade4": 0, "grade5": 0}
ESTADO = {"intermediate": 80, "bad": 40, "very_bad": 20, "horrible": 10, "very_horrible": 5, "impassable": 0}
PASAN = {"cattle_grid", "border_control", "toll_booth", "sally_port", "gate", "lift_gate", "swing_gate", "no", "entrance", "height_restrictor",
         "arch", "kerb"}
PROHIBIDO = {"no", "agricultural", "forestry", "emergency", "psv"}
# «permit» no está: es como figuran los peajes de la PY02.
PRIVADO = {"private", "military", "restricted"}
SOLO_DESTINO = {"delivery", "destination", "customers"}
ACCESOS = ("motorcar", "motor_vehicle", "vehicle", "access")
# El número puede faltar en «ref» y estar en el nombre: «Ruta Nacional 5».
CON_NUMERO = re.compile(r"\b(PY|D)[\s.-]*0*\d+|\bruta\b.*\d", re.I)
LEEME = """Calles y rutas de Paraguay para autos. Las usa «¿Puedo llegar?», de mapainundacionespy.org, para buscar caminos.

Datos de OpenStreetMap del {fecha}, © los colaboradores de OpenStreetMap: https://www.openstreetmap.org/copyright
Esta base de datos deriva de la de OpenStreetMap y está disponible con la misma licencia, Open Database License (ODbL) 1.0:
https://opendatacommons.org/licenses/odbl/1-0/
Se puede copiar, usar y modificar. Una versión modificada que se publique tiene que llevar esta licencia y estos créditos.

indice.json tiene la lista de los archivos: «principal» es principal.json, en esta misma carpeta.
Qué trae cada uno y el programa que los arma:
https://github.com/sebasf016rd/mapa-inuncaciones-py/blob/main/herramientas/calles.py
"""


def acceso(t):
    return next((t[k] for k in ACCESOS if k in t), None)


def vado(t):
    return int(t.get("ford", "no") != "no")


def obstaculo(t):
    """Lo que hay en un punto de la calle: None si un auto no pasa; si pasa, el (acceso, cuidado) de ese punto."""
    permiso, barrera = acceso(t), t.get("barrier")
    if permiso in PROHIBIDO or (barrera and t.get("locked") == "yes"):
        return None
    if barrera and not permiso and barrera not in PASAN and t.get("bollard") != "rising":
        return None
    return 2 if permiso in PRIVADO else 0, vado(t)


def leer_calle(t):
    """La fila de «c» de una calle, o None si por ahí no va un auto. La mano va como 1, -1 o 0."""
    if t.get("route") == "ferry" and "highway" not in t:
        # Hay lanchas de pasajeros sin aclarar que no llevan autos.
        permiso = acceso(t)
        if permiso not in {"yes", "designated", "permissive"} and (permiso or not re.search(r"balsa|ferry", t.get("name", ""), re.I)):
            return None
        return ("ferry", 5, 100, 0, 0, 0, 0, "")
    clase = t.get("highway")
    if clase not in VELOCIDAD or clase == "ferry" or t.get("area") == "yes" or t.get("status") == "impassable" or t.get("impassable") == "yes":
        return None
    permiso = acceso(t)
    if permiso in PROHIBIDO or t.get("service") == "emergency_access" or (clase in {"service", "track"} and permiso in PRIVADO):
        return None
    if t.get("oneway") == "reversible" or t.get("construction") not in {None, "no", "widening", "minor"}:
        return None
    piso = t.get("surface")
    limites = [PISO.get(piso, 999), ESTADO.get(t.get("smoothness"), 999)]
    if clase == "track":
        limites.append(HUELLA.get(t.get("tracktype"), 999))
    maxima = re.fullmatch(r"(\d+)( km/h)?", t.get("maxspeed", ""))
    velocidad = min(int(maxima[1]) * .8 if maxima and int(maxima[1]) >= 5 else VELOCIDAD[clase], *limites)
    if velocidad <= 0:
        return None
    una = t.get("oneway")
    mano = (1 if una in {"yes", "1", "true"} else -1 if una == "-1" else 0 if una == "no" else
            1 if t.get("junction") in {"roundabout", "circular"} or clase == "motorway" else 0)
    angosta = t.get("lanes") == "1" and not mano
    preferencia = 50 if angosta or t.get("service") in {"alley", "parking", "parking_aisle", "driveway", "drive-through", "drive-thru"} else 100
    ruta = next((v for v in (t.get("ref", ""), t.get("name", "")) if CON_NUMERO.search(v)), "")
    suelo = 1 if piso in FIRME else 2 if piso in TIERRA or clase == "track" else 0
    entrada = 2 if permiso in PRIVADO else int(permiso in SOLO_DESTINO)
    cuidado = vado(t) + 2 * (t.get("4wd_only", "no") != "no")
    return (clase, max(1, round(velocidad)), preferencia, mano, suelo, entrada, cuidado, ruta)


def leer(archivo):
    """Calles (id, fila, [(nodo, x, y)…]), obstáculos {nodo: lo que da obstaculo()} y giros prohibidos."""
    import osmium
    calles, obstaculos, giros = [], {}, []
    lectura = osmium.FileProcessor(archivo).with_locations().with_filter(
        osmium.filter.KeyFilter("highway", "route", "barrier", "ford", "type", *ACCESOS))
    for o in lectura:
        t = dict(o.tags)
        if o.is_node():
            paso = obstaculo(t)
            if paso != (0, 0):
                obstaculos[o.id] = paso
        elif o.is_way():
            fila = leer_calle(t)
            puntos = fila and [(n.ref, round(n.lon * 1e5), round(n.lat * 1e5)) for n in o.nodes if n.location.valid()]
            if puntos and len(puntos) > 1:
                calles.append((o.id, fila, puntos))
        elif o.is_relation() and t.get("type") == "restriction" and "motorcar" not in t.get("except", ""):
            tipo = t.get("restriction:motorcar") or t.get("restriction", "")
            papel = defaultdict(list)
            for m in o.members:
                papel[m.role].append((m.type, m.ref))
            if tipo.startswith(("no_", "only_")) and papel["from"] and papel["to"] and papel["via"]:
                giros.append((o.id, tipo.startswith("only_"), papel))
    return calles, obstaculos, giros


def simplificar(p, tolerancia=TOLERANCIA):
    """Douglas-Peucker. Las puntas quedan siempre."""
    if len(p) < 3:
        return p
    kx, ky = .908 * 1.11195, 1.11195  # Metros por cienmilésimo de grado a los 24,8° de latitud.
    quedan, pila = {0, len(p) - 1}, [(0, len(p) - 1)]
    while pila:
        i, j = pila.pop()
        x0, y0 = p[i]
        dx, dy = (p[j][0] - x0) * kx, (p[j][1] - y0) * ky
        largo2, peor, cual = dx * dx + dy * dy, tolerancia * tolerancia, 0
        for k in range(i + 1, j):
            ax, ay = (p[k][0] - x0) * kx, (p[k][1] - y0) * ky
            f = min(1, max(0, (ax * dx + ay * dy) / largo2)) if largo2 else 0
            d = (ax - f * dx) ** 2 + (ay - f * dy) ** 2
            if d > peor:
                peor, cual = d, k
        if cual:
            quedan.add(cual)
            pila += [(i, cual), (cual, j)]
    return [p[k] for k in sorted(quedan)]


class Red:
    """Tramos entre cruces. Un cruce se identifica por sus coordenadas."""

    def __init__(self, calles, obstaculos):
        # Por cuántos lados se llega a cada nodo: dos en el medio de una calle, uno donde termina.
        lados = Counter()
        for _, _, puntos in calles:
            for _ in range(2):
                lados.update(n for n, _, _ in puntos)
            lados.subtract((puntos[0][0], puntos[-1][0]))
        # Si no hay nada del otro lado no cambia nada. En una esquina no se sabe qué calle cierra un portón privado: la calle
        # privada ya tiene su propia etiqueta.
        self.obstaculos = {n: paso for n, paso in obstaculos.items() if lados[n] == 2 or (lados[n] > 2 and not (paso and paso[0]))}
        self.lugar, self.ocupado, self.tramos, self.de_calle, self.sueltos = {}, set(), [], defaultdict(list), 0
        for via, fila, puntos in sorted(calles):
            inicio = 0
            for i in range(1, len(puntos)):
                nodo = puntos[i][0]
                if i < len(puntos) - 1 and lados[nodo] == 2 and nodo not in self.obstaculos:
                    continue
                a, b = self.cruce(via, fila, puntos[inicio], True), self.cruce(via, fila, puntos[i], False)
                self.agregar(via, fila, a, b, [(x, y) for _, x, y in puntos[inicio + 1:i]])
                inicio = i

    def cruce(self, via, fila, punto, empieza):
        """El cruce donde empieza o termina un tramo. Cada lado de un obstáculo tiene el suyo."""
        nodo, x, y = punto
        if nodo not in self.obstaculos:
            return self.ubicar(nodo, x, y)
        self.sueltos += 1
        lado = self.ubicar(-self.sueltos, x, y)
        if paso := self.obstaculos[nodo]:
            # Se pasa de un lado al otro por el nodo, con el acceso y el cuidado del obstáculo.
            medio = self.ubicar(nodo, x, y)
            fila = (*fila[:5], max(fila[5], paso[0]), fila[6] | paso[1], fila[7])
            self.agregar(via, fila, *((medio, lado) if empieza else (lado, medio)))
        return lado

    def ubicar(self, nodo, x, y):
        if nodo not in self.lugar:
            while (x, y) in self.ocupado:
                x += 1
            self.ocupado.add((x, y))
            self.lugar[nodo] = (x, y)
        return nodo

    def agregar(self, via, fila, a, b, medio=()):
        dibujo = [self.lugar[a], *medio, self.lugar[b]]
        if len(dibujo) == 2 and a == b:
            return
        if orden(dibujo[0]) > orden(dibujo[-1]):
            dibujo = dibujo[::-1]
            fila = (*fila[:3], -fila[3], *fila[4:])
        self.de_calle[via].append((a, b))
        self.tramos.append((fila, dibujo))


def orden(p):
    """Los cruces cercanos quedan cerca en la lista, y las diferencias ocupan menos."""
    return p[0] // 1000, p[1], p[0]


def giros_prohibidos(giros, red):
    """Cada prohibición como la fila de cruces que no se puede recorrer en ese orden."""
    vecinos = defaultdict(set)
    for tramos in red.de_calle.values():
        for a, b in tramos:
            vecinos[a].add(b)
            vecinos[b].add(a)
    filas = set()
    for _, solo, papel in giros:
        hacia = [ref for tipo, ref in papel["to"] if tipo == "w"]
        desde = [ref for tipo, ref in papel["from"] if tipo == "w"]
        medio = papel["via"]
        for d in desde:
            for h in hacia:
                if len(medio) == 1 and medio[0][0] == "n":
                    pasos = [[medio[0][1]]]
                elif all(tipo == "w" for tipo, _ in medio):
                    pasos = recorridos([red.de_calle.get(ref, []) for _, ref in medio])
                else:
                    continue
                for paso in pasos:
                    antes, despues = punta(red.de_calle.get(d, []), paso[0]), punta(red.de_calle.get(h, []), paso[-1])
                    if antes is None or despues is None:
                        continue
                    fila = (antes, *paso, despues)
                    if solo:
                        # En ningún cruce de la fila se puede ir a otro lado.
                        for k in range(1, len(fila) - 1):
                            filas |= {(*fila[:k + 1], otro) for otro in vecinos[fila[k]] - {fila[k - 1], fila[k + 1]}}
                    elif antes != despues or len(paso) > 1:
                        filas.add(fila)
    return sorted(tuple(red.lugar[n] for n in fila) for fila in filas if all(n in red.lugar for n in fila))


def punta(tramos, cruce):
    """El otro extremo del único tramo de esa calle que toca el cruce."""
    otros = [b if a == cruce else a for a, b in tramos if cruce in (a, b)]
    return otros[0] if len(otros) == 1 else None


def recorridos(calles):
    """Los dos sentidos de una sucesión de calles que se tocan en las puntas."""
    tramos = [t for calle in calles for t in calle]
    grado = Counter(n for t in tramos for n in t)
    puntas = [n for n, veces in grado.items() if veces == 1]
    if len(puntas) != 2 or max(grado.values(), default=0) > 2 or len(tramos) > 8:
        return []
    fila, quedan = [puntas[0]], list(tramos)
    while quedan:
        t = next((t for t in quedan if fila[-1] in t), None)
        if t is None:
            return []
        quedan.remove(t)
        fila.append(t[1] if t[0] == fila[-1] else t[0])
    return [fila, fila[::-1]]


def texto(numeros):
    partes = []
    for n in numeros:
        n = n << 1 if n >= 0 else ~(n << 1)
        while n >= 32:
            partes.append(chr((n & 31 | 32) + 63))
            n >>= 5
        partes.append(chr(n + 63))
    return "".join(partes)


def empaquetar(propios, compartidos=()):
    cruces = sorted({p for _, d in (*propios, *compartidos) for p in (d[0], d[-1])}, key=orden)
    numero = {p: i for i, p in enumerate(cruces)}
    clave = lambda t: (numero[t[1][0]], numero[t[1][-1]], t[0], t[1])
    tramos = [*sorted(compartidos, key=clave), *sorted(propios, key=clave)]
    veces = Counter(fila for fila, _ in tramos)
    filas = sorted(veces, key=lambda f: (-veces[f], f))
    cual = {f: i for i, f in enumerate(filas)}
    n, e, t, g = [], [], [], []
    x = y = a = 0
    for p in cruces:
        n += [p[0] - x, p[1] - y]
        x, y = p
    for fila, d in tramos:
        i, j = numero[d[0]], numero[d[-1]]
        e += [i - a, j - i]
        a = i
        t.append(cual[fila])
        g.append(len(d) - 2)
        x, y = d[0]
        for p in d[1:-1]:
            g += [p[0] - x, p[1] - y]
            x, y = p
    return {"n": texto(n), "e": texto(e), "t": texto(t), "g": texto(g), "k": len(compartidos),
            "c": [[CLASES.index(f[0]), *f[1:3], {0: 0, 1: 1, -1: 2}[f[3]], *f[4:]] for f in filas]}


def armar(calles, obstaculos, giros):
    """{nombre de archivo: contenido}"""
    red = Red(calles, obstaculos)
    principales, cuadros, sueltos, vistos = [], defaultdict(list), defaultdict(list), set()
    for fila, dibujo in red.tramos:
        tramo = (fila, tuple(simplificar(dibujo)))
        if tramo in vistos:  # Hay calles dibujadas dos veces.
            continue
        vistos.add(tramo)
        if fila[0] in PRINCIPALES:
            principales.append(tramo)
            continue
        toca = {(x // CUADRO, y // CUADRO) for x, y in dibujo}
        for c in toca:
            (cuadros if len(toca) == 1 else sueltos)[c].append(tramo)
    archivos = {"principal": empaquetar(principales)}
    archivos["principal"]["s"] = texto(v for fila in giros_prohibidos(giros, red) for v in (len(fila), *(c for p in fila for c in p)))
    for c in sorted({*cuadros, *sueltos}):
        archivos[f"{c[0]}_{c[1]}"] = empaquetar(cuadros[c], sueltos[c])
    return archivos


def escribir(archivos, fecha, destino):
    destino.mkdir(parents=True, exist_ok=True)
    indice = {"formato": FORMATO, "fecha": fecha, "fuente": "© OpenStreetMap contributors",
              "licencia": "ODbL 1.0, https://opendatacommons.org/licenses/odbl/1-0/", "cuadro": CUADRO, "archivos": {}}
    total = 0
    for nombre, contenido in archivos.items():
        datos = json.dumps(contenido, ensure_ascii=False, separators=(",", ":")).encode()
        (destino / f"{nombre}.json").write_bytes(datos)
        indice["archivos"][nombre] = hashlib.sha256(datos).hexdigest()[:8]
        total += len(datos)
    (destino / "indice.json").write_bytes(json.dumps(indice, ensure_ascii=False, separators=(",", ":")).encode())
    (destino / "LEEME.txt").write_bytes(LEEME.format(fecha=fecha).encode())
    for viejo in destino.glob("*.json"):
        if viejo.stem != "indice" and viejo.stem not in archivos:
            viejo.unlink()
    print(f"{len(archivos)} archivos, {total / 1e6:.1f} MB sin comprimir, datos del {fecha}")


def principal():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("pbf", help="extracto de OpenStreetMap de Paraguay")
    p.add_argument("--destino", type=Path, default=DESTINO)
    a = p.parse_args()
    import osmium
    with osmium.io.Reader(a.pbf) as lector:
        fecha = lector.header().get("osmosis_replication_timestamp")[:10]
    if not fecha:
        raise SystemExit("El archivo no dice de qué fecha son los datos.")
    calles, obstaculos, giros = leer(a.pbf)
    if len(calles) < 150_000:
        raise SystemExit(f"Solo hay {len(calles)} calles: el archivo está incompleto o no es de Paraguay.")
    escribir(armar(calles, obstaculos, giros), fecha, a.destino)


if __name__ == "__main__":
    principal()
