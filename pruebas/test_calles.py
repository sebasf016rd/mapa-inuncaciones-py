import json
import tempfile
import unittest
from pathlib import Path

from herramientas.calles import armar, empaquetar, escribir, leer_calle, obstaculo, simplificar, texto


def numeros(t):
    """Lo contrario de calles.texto."""
    salida, valor, corrimiento = [], 0, 0
    for c in t:
        b = ord(c) - 63
        valor |= (b & 31) << corrimiento
        corrimiento += 5
        if b < 32:
            salida.append(~(valor >> 1) if valor & 1 else valor >> 1)
            valor = corrimiento = 0
    return salida


def tramos(datos):
    """[(punta, punta, fila)] de un archivo."""
    n, e, x, y, a, cruces, filas = numeros(datos["n"]), numeros(datos["e"]), 0, 0, 0, [], []
    for i in range(0, len(n), 2):
        x, y = x + n[i], y + n[i + 1]
        cruces.append((x, y))
    for i, t in enumerate(numeros(datos["t"])):
        a += e[2 * i]
        filas.append((cruces[a], cruces[a + e[2 * i + 1]], datos["c"][t]))
    return filas


def calle(via, *puntos, **etiquetas):
    return via, leer_calle({"highway": "residential", **etiquetas}), list(puntos)


class CallesTest(unittest.TestCase):
    def test_velocidad_piso_y_mano(self):
        fila = lambda **t: leer_calle({"highway": "primary", **t})
        self.assertEqual(fila(), ("primary", 65, 100, 0, 0, 0, 0, ""))
        self.assertEqual(fila(maxspeed="80", surface="asphalt", ref="PY09")[1:], (64, 100, 0, 1, 0, 0, "PY09"))
        # La tierra limita aunque haya una máxima señalizada; el estado de una huella no frena a una ruta.
        self.assertEqual(fila(maxspeed="80", surface="dirt")[1], 40)
        self.assertEqual(fila(tracktype="grade2")[1], 65)
        self.assertEqual(leer_calle({"highway": "track", "tracktype": "grade2"})[1], 5)
        self.assertEqual([fila(**t)[3] for t in ({"oneway": "yes"}, {"oneway": "-1"}, {"junction": "roundabout"}, {"oneway": "no", "junction": "roundabout"})], [1, -1, 1, 0])
        self.assertEqual([fila(name=n)[7] for n in ("Ruta Nacional 5", "Avenida 9 de Julio")], ["Ruta Nacional 5", ""])

    def test_por_donde_no_va_un_auto(self):
        for t in ({"highway": "footway"}, {"highway": "primary", "access": "no"}, {"highway": "track", "access": "private"},
                  {"highway": "primary", "construction": "yes"}, {"highway": "track", "tracktype": "grade5"},
                  {"route": "ferry", "name": "Lancha de pasajeros"}, {"route": "ferry", "name": "Balsa", "motor_vehicle": "no"}):
            self.assertIsNone(leer_calle(t), t)
        self.assertEqual(leer_calle({"highway": "primary", "access": "no", "motor_vehicle": "yes"})[0], "primary")
        self.assertEqual([leer_calle({"route": "ferry", **t})[0] for t in ({"name": "Balsa Rosario"}, {"motorcar": "yes"})], ["ferry", "ferry"])

    def test_calles_privadas_vados_y_4x4(self):
        fila = lambda **t: leer_calle({"highway": "residential", **t})[5:7]
        self.assertEqual([fila(access=a) for a in ("yes", "permit", "destination", "private", "military")], [(0, 0), (0, 0), (1, 0), (2, 0), (2, 0)])
        self.assertEqual([fila(ford="yes"), fila(ford="no"), fila(**{"4wd_only": "yes"}), fila(ford="stream", **{"4wd_only": "yes"})], [(0, 1), (0, 0), (0, 2), (0, 3)])

    def test_obstaculos_en_un_punto(self):
        porton = {"barrier": "gate"}
        for t in ({"barrier": "block"}, {**porton, "access": "no"}, {**porton, "locked": "yes"}, {**porton, "locked": "yes", "access": "private"}):
            self.assertIsNone(obstaculo(t), t)
        # Los peajes de la PY02 figuran con «permit»: no son un portón privado.
        for t in ({}, porton, {**porton, "locked": "no"}, {**porton, "access": "yes"}, {"barrier": "toll_booth", "motor_vehicle": "permit"}):
            self.assertEqual(obstaculo(t), (0, 0), t)
        self.assertEqual([obstaculo({**porton, "access": "private"}), obstaculo({"ford": "yes"}), obstaculo({"ford": "no"})], [(2, 0), (0, 1), (0, 0)])

    def test_numeros_de_ida_y_vuelta(self):
        v = [0, 1, -1, 15, 16, -16, -17, 25000, -5760000]
        self.assertEqual(numeros(texto(v)), v)

    def test_simplificar_no_se_separa_mas_de_dos_metros(self):
        self.assertEqual(simplificar([(0, 0), (50, 1), (100, 0)]), [(0, 0), (100, 0)])
        self.assertEqual(simplificar([(0, 0), (50, 3), (100, 0)]), [(0, 0), (50, 3), (100, 0)])

    def test_las_calles_se_parten_en_los_cruces_y_en_los_obstaculos(self):
        a, b, c, d = (1, 10, 10), (2, 20, 10), (3, 30, 10), (4, 20, 30)
        calles = [calle(1, a, b, c), calle(2, b, d)]
        self.assertEqual(len(tramos(armar(calles, {}, [])["0_0"])), 3)
        # Un bloque en la calle 2: sus dos partes ya no se tocan.
        con = lambda paso, nodo=5: tramos(armar([calle(1, a, b, c), calle(2, b, (5, 20, 20), d)], {nodo: paso}, [])["0_0"])
        cortada = con(None)
        self.assertEqual(len(cortada), 4)
        self.assertEqual(len([p for t in cortada for p in t[:2] if p == (20, 20)]), 1)
        # Un portón privado o un vado: entre las dos partes hay un paso con su marca, y se llega de un lado al otro.
        for paso in ((2, 0), (0, 1)):
            partes = con(paso)
            self.assertEqual(sorted(tuple(f[5:7]) for _, _, f in partes), sorted([(0, 0)] * 4 + [paso] * 2))
            veces = [p for t in partes for p in t[:2]]
            self.assertEqual(sorted(veces.count(p) for p in {*veces}), [1, 1, 1, 2, 2, 2, 3])
        # En una esquina un portón privado no cierra la calle de todos, y en la punta de una calle no hay a dónde pasar.
        self.assertEqual([len(con((2, 0), n)) for n in (2, 4)], [3, 3])

    def test_un_vado_no_cambia_la_mano(self):
        for mano, pasa in (("yes", True), ("-1", False)):
            partes = tramos(armar([calle(1, (1, 10, 10), (2, 20, 10), (3, 30, 10), oneway=mano)], {2: (0, 1)}, [])["0_0"])
            salidas = {a: b for x, y, f in partes for a, b in [(x, y) if f[3] == 1 else (y, x)]}
            punto, final = ((10, 10), (30, 10)) if pasa else ((30, 10), (10, 10))
            for _ in range(4):
                punto = salidas[punto]
            self.assertEqual((len(partes), punto), (4, final))

    def test_mano_segun_el_orden_de_los_cruces(self):
        ida, vuelta = ((1, 10, 10), (2, 5000, 10)), ((2, 5000, 10), (1, 10, 10))
        for puntos, mano, esperada in ((ida, "yes", 1), (vuelta, "yes", 2), (ida, "-1", 2), (ida, "no", 0)):
            [(_, _, fila)] = tramos(armar([calle(1, *puntos, oneway=mano)], {}, [])["0_0"])
            self.assertEqual(fila[3], esperada)

    def test_giros_prohibidos_y_obligatorios(self):
        centro, o, e, n = (1, 100, 100), (2, 50, 100), (3, 150, 100), (4, 100, 150)
        calles = [(via, leer_calle({"highway": "primary"}), [centro, otro]) for via, otro in ((1, o), (2, e), (3, n))]
        giro = lambda solo: [(9, solo, {"from": [("w", 1)], "via": [("n", 1)], "to": [("w", 2)]})]
        s = lambda giros: numeros(armar(calles, {}, giros)["principal"]["s"])
        self.assertEqual(s(giro(False)), [3, 50, 100, 100, 100, 150, 100])
        self.assertEqual(s(giro(True)), [3, 50, 100, 100, 100, 100, 150])
        self.assertEqual(s([]), [])
        # Con un vado al lado, el giro sigue siendo desde la punta que toca la esquina.
        lejos = [calles[0], (2, calles[1][1], [centro, (5, 140, 100), e]), calles[2]]
        self.assertEqual(numeros(armar(lejos, {5: (0, 1)}, giro(False))["principal"]["s"]), [3, 50, 100, 100, 100, 140, 100])

    def test_giro_obligatorio_por_una_calle(self):
        # Viniendo de la 1 hay que seguir por la 2 hasta la 3: en ninguno de los dos cruces se dobla.
        o, a, b, e, n1, n2 = ((i, x, y) for i, (x, y) in enumerate(((0, 0), (100, 0), (200, 0), (300, 0), (100, 90), (200, 90)), 1))
        calles = [(via, leer_calle({"highway": "primary"}), list(p)) for via, p in enumerate(((o, a), (a, b), (b, e), (a, n1), (b, n2)), 1)]
        s = numeros(armar(calles, {}, [(9, True, {"from": [("w", 1)], "via": [("w", 2)], "to": [("w", 3)]})])["principal"]["s"])
        self.assertEqual(s, [3, 0, 0, 100, 0, 100, 90, 4, 0, 0, 100, 0, 200, 0, 200, 90])

    def test_una_calle_repetida_queda_una_vez(self):
        puntos = (1, 10, 10), (2, 20, 10)
        self.assertEqual(len(tramos(armar([calle(1, *puntos), calle(2, *puntos)], {}, [])["0_0"])), 1)
        self.assertEqual(len(tramos(armar([calle(1, *puntos), calle(2, *puntos, surface="mud")], {}, [])["0_0"])), 2)

    def test_una_calle_entre_dos_cuadros_esta_en_los_dos_y_primero(self):
        archivos = armar([calle(1, (1, 24990, 10), (2, 25010, 10)), calle(2, (1, 24990, 10), (3, 100, 10))], {}, [])
        self.assertEqual([(archivos[n]["k"], len(tramos(archivos[n]))) for n in ("0_0", "1_0")], [(1, 2), (1, 1)])
        self.assertEqual(tramos(archivos["0_0"])[0], tramos(archivos["1_0"])[0])

    def test_escribe_siempre_lo_mismo_y_quita_lo_viejo(self):
        archivos = armar([calle(1, (1, 10, 10), (2, 20, 10))], {}, [])
        with tempfile.TemporaryDirectory() as carpeta:
            destino = Path(carpeta)
            (destino / "9_9.json").write_text("{}")
            escribir(archivos, "2026-12-21", destino)
            self.assertEqual(sorted(p.name for p in destino.iterdir()), ["0_0.json", "LEEME.txt", "indice.json", "principal.json"])
            antes = (destino / "indice.json").read_bytes()
            escribir(archivos, "2026-12-21", destino)
            self.assertEqual((destino / "indice.json").read_bytes(), antes)
            self.assertEqual(json.loads(antes)["fecha"], "2026-12-21")
            # La licencia viaja con los datos.
            for texto_ in (json.loads(antes)["licencia"], (destino / "LEEME.txt").read_text("utf-8")):
                self.assertIn("https://opendatacommons.org/licenses/odbl/1-0/", texto_)
        self.assertEqual(empaquetar([]), {"n": "", "e": "", "t": "", "g": "", "k": 0, "c": []})


if __name__ == "__main__":
    unittest.main()
