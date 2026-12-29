# Pronóstico de Paraguay

En `/demo/`, la pestaña **Pronóstico** abre un mapa regional centrado en el punto
que estabas mirando en **Mapa**. Si consultaste una dirección, se centra en ella. Tocá un lugar para consultarlo sin
mover el mapa, o arrastrá para consultar el centro. El mapa no sale del área con datos.
Elegí Viento, Lluvia, Sol o Temp. para cambiar el color del mapa y el gráfico.
El botón Flujo de viento muestra u oculta las estelas sobre cualquier capa.
Si el dispositivo pide menos movimiento, aparecen flechas fijas.

Las 24 franjas corresponden a la hora de Paraguay. El gráfico y el valor del punto
usan la misma interpolación que el mapa. La fecha junto a NOAA GFS identifica
el ciclo de origen. La grilla de 0,25° tiene puntos separados por unos 25 km.
Acercar la vista no agrega detalle meteorológico. No es radar ni predicción de inundaciones.

- **Viento** muestra la rapidez a 10 m sobre el suelo en km/h. Las flechas apuntan
  hacia donde se mueve el aire. Las estelas indican el flujo en la hora elegida.
- **Lluvia** muestra los mm de esa hora y el acumulado de las 24 h en el centro.
  El fondo queda transparente en las zonas secas. El GFS determinista no da
  una probabilidad de lluvia por hora.
- **Sol** muestra el promedio horario de radiación solar que llega a la superficie
  en W/m². Puede valer cero de noche.
- **Temp.** muestra la temperatura del aire a 2 m en °C.

## Prueba local

Desde la raíz del proyecto, con Python 3.13 en un entorno virtual:

```sh
python -m pip install -r herramientas/requirements-pronostico.txt
python herramientas/pronostico.py
python -m http.server 8000 --bind 127.0.0.1
```

Abrí <http://127.0.0.1:8000/demo/>. Para renovar el pronóstico, repetí el
segundo comando en otra terminal. El archivo local `demo/gfs.json` y la carpeta
`demo/gfs/` quedan fuera de Git.

El generador escribe los mismos datos de dos formas: la grilla entera en
`gfs.json` (unos 0,6 MB comprimida) y un archivo por hora en `gfs/`, de unos
16 kB comprimido. Al abrir la pestaña o al mostrar el resumen de una
dirección, el navegador pide primero la hora en curso y con eso ya muestra el
mapa. Después pide juntas las otras 23, y recién entonces habilita el gráfico
y la reproducción. Si falta algún archivo por hora, usa la grilla entera. Con
ahorro de datos, el resumen no descarga nada.

Cada hora validada se puede reutilizar por 30 minutos con la API Cache del
navegador. Es una caché independiente de la instalación sin conexión. Al cambiar
la hora o volver a la pestaña se oculta la ventana vencida mientras se actualiza.
La primera hora nueva permite consultar el mapa. El selector y la reproducción
se habilitan al completar las 24 horas. Si falla la descarga, **Reintentar**
vuelve a pedir los archivos a la red.

Los colores de cada hora se calculan una sola vez, en una imagen que cubre toda
la grilla. Leaflet la mueve y la agranda con el mapa, así que arrastrar o
acercar no recalcula nada. Las estelas del viento siguen su camino cuando
cambia la hora.

## Actualización en GitHub Pages

El flujo [pronostico.yml](../.github/workflows/pronostico.yml) se ejecuta al
publicar el generador en `main`, cada seis horas y a pedido desde Actions.
Necesita permiso de escritura en la rama de datos. El flujo conserva sólo
el ciclo más reciente en `datos-gfs`, en un commit sin padres. No guardes
trabajo manual en esa rama. Si cambia la firma del commit automático, el
contenido esperado o la referencia durante la actualización, se detiene.

En la URL de proyecto de GitHub Pages y en los dos sitios de Cloudflare se leen
`gfs/` y `gfs.json` de esa rama por `raw.githubusercontent.com`. En otros dominios se usan `./gfs/` y
`./gfs.json`, que deben renovarse con el generador en el servidor de
publicación o redirigir a esa rama. Si faltan horas, la interfaz ofrece
reintentar y oculta los valores vencidos.
Si falla la actualización, revisá la última ejecución en Actions antes de
volver a ejecutar **Pronóstico de Paraguay**.

## Fuente y pruebas

El [programa de datos abiertos de NOAA](https://www.noaa.gov/big-data-project-frequently-asked-questions)
ofrece los datos sin costo de acceso ni restricciones de uso. El [GFS](https://www.noaa.gov/nodd/datasets)
se descarga de su réplica pública en AWS sin clave. El procesamiento y el
alojamiento dependen de las cuotas de la plataforma que los ejecute.
La publicidad de la demo sigue siendo una muestra local.

El generador descarga por rangos HTTP únicamente los mensajes necesarios del
[archivo GRIB2](https://www.nco.ncep.noaa.gov/pmb/products/gfs/gfs.t00z.pgrb2.0p25.f003.shtml).
Resta acumulados de precipitación y convierte promedios de radiación en
valores por hora, respetando los reinicios cada seis horas. Cada elemento de
`horas` empieza en `ciclo + (índice + 1) × 3600` segundos Unix. Los arreglos
van de norte a sur y oeste a este. Las componentes u y v se guardan en
décimas de m/s, la temperatura en décimas de °C, la lluvia en décimas de mm
y la radiación en W/m².

Cada archivo de `gfs/` se llama como la hora Unix en que empieza (los segundos
Unix divididos por 3600) y repite el ciclo y la rejilla junto a los cinco
arreglos de esa hora. Así cada uno se valida solo, y pueden convivir horas de
dos ciclos durante los minutos en que se publica uno nuevo.

```sh
node --test pruebas/pronostico.test.mjs
python -m unittest discover -s pruebas -p "test_pronostico.py"
```
