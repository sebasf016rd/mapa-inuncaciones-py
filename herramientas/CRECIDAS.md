# Visor de crecidas de los ríos (`demo/crecidas/`)

Muestra la simulación de crecidas de los ríos Paraguay y Paraná día por día y
por escenario, con un botón de reproducción. Los datos salen de la simulación
que se corre en QGIS/Python sobre el DEM (ver `crecidas_rios\` en la PC del proyecto).

El sitio tiene un límite de 20.000 archivos (en dic. 2026 quedaban ~3.400 libres), así que **no** hay teselas por
escenario: un solo juego de teselas guarda el terreno, y el navegador calcula
el agua de cada día con la tabla `niveles.json`. Sumar un día nuevo es sumar
un escenario a esa tabla, sin regenerar teselas, siempre que no supere en ningún
punto al escenario más alto (ver «Recorte» abajo); si lo supera, hay que regenerarlas.

## Teselas: `demo/crecidas/teselas/{z}/{x}/{y}.png` (z6–z12) e `indice.json`

PNG RGBA de 256 px en Web Mercator. z12 ≈ 35 m por píxel (la resolución del
DEM); más cerca, el navegador agranda los píxeles. Alfa 0 = fuera del área de
cálculo. Con alfa 255, los 24 bits `v = R<<16 | G<<8 | B` son:

- `c = v >> 12`: posición a lo largo del eje global, en pasos de `spaso` km (0,5).
- `f = v & 4095`: 0 = cauce permanente; si no, cota de desborde
  `F = f0 + f·fpaso` (m, EGM2008; f0 = 30, fpaso = 0,04).

`F` es la cota mínima que tiene que alcanzar el agua para que el píxel quede
inundado **y conectado al río** (relleno desde el cauce: el máximo entre el
terreno y la cota de paso más baja). Así el navegador no tiene que calcular la
conexión: profundidad = cota del agua en `c` − `F`.

`indice.json`: `{f0, fpaso, spaso, zmin, zmax, limites:[[s,o],[n,e]], teselas:{z:{x:[y…]}}}`.

Se generan con:

```sh
python herramientas/crecidas_teselas.py --f F.tif --cadena C.tif --permanente P.tif --salida demo/crecidas/teselas
```

Los tres GeoTIFF van alineados (p. ej. EPSG:32721 a 30 m) y cubren todos los
tramos juntos.

**Recorte (desde v6b, 29-dic-2026):** antes de generar las teselas, `F` se deja en nodata donde el píxel
no se inunda en ningún escenario de `niveles.json` (`F ≥` cota máxima del agua en su posición + 0,05 m)
y no es cauce permanente (`simulaciones/crecidas/visor_web_v6b/w4_recortar_F.py`). Lo que se ve no cambia
(áreas idénticas), pero el área de cálculo v6b llega a 100 km del río y sin recorte serían 1.325 teselas
en vez de 1.141. Al tocar un píxel sin dato dentro de una tesela, el visor dice «No se inunda en ningún escenario».

En los zooms bajos, cada píxel toma el segundo `F` más bajo de
sus cuatro hijos (se pinta si al menos la mitad se inunda).

## Eje global

Un solo eje de posiciones para los dos ríos, sin superponerse:

| Tramo | km del eje global |
|---|---|
| Río Paraguay, Bahía Negra → confluencia | 0 – 1.232 |
| Paraná T1, Yacyretá (Aña Cuá) → confluencia | 1.300 – 1.520 |
| Paraná T2, Itaipú (Hernandarias) → Itacuá | 1.600 – 1.949 |

Cada píxel toma la posición del punto más cercano de su eje (en el interfluvio
de Ñeembucú, el del río más cercano).

## `demo/crecidas/niveles.json`

```json
{
  "spaso": 0.5,
  "validos": [[0, 2464], [2600, 3040], [3200, 3898]],
  "reglas": [{"id": "asuncion", "nombre": "Asunción", "rio": "Paraguay", "km": 812.4}],
  "escenarios": [
    {"id": "2026-12-19", "tipo": "serie", "etiqueta": "19/12/2026", "km2": 3944,
     "reglas": {"asuncion": 8.07}, "wse": [7612, 0, -1, …]}
  ]
}
```

- `validos`: rangos de índices `c` con agua; fuera de ellos no se inunda nada.
- `wse`: cota del agua cada `spaso` km del eje global, en cm, como diferencias
  sucesivas (el primer valor es absoluto). Mismo largo en todos los escenarios.
- `tipo`: `serie` (lecturas DMH) o `escenario` (hipotético). Primero la serie, en orden.
- `km2`: área inundada fuera del cauce permanente según la simulación.
