# Fuentes externas para revisar

La vista permite contrastar noticias y reportes antes de editar los avisos del mapa. No envía reportes
vecinales ni decide si un camino está habilitado. Los caudales se muestran aparte.

## Abrir el mapa

La [demo](https://demo.mapainundacionespy.org/demo/) muestra por defecto los reportes de Alerta PY y Encarnación
que tienen día y zona conocidos. Comparten círculo con los avisos y reportes vecinales cercanos.
El tramo violeta indica cuántos vienen de fuentes externas. El total cuenta reportes y varias fuentes
pueden describir un mismo hecho. Los refugios y los puntos de donación conservan sus propios símbolos y cantidades.

Tocá un círculo con violeta para consultar la fecha, la fuente y la precisión de cada referencia.
Si también hay avisos o reportes vecinales, el primer botón permite abrirlos o acercarse para separarlos.
En **Capas → Reportes externos · 14 días** podés ocultar solo las referencias externas.

Al acercar el mapa se retiran primero los departamentos, luego los distritos y las localidades.
Las zonas más precisas se ocultan a escala de calle. Las referencias solo suman al círculo del mapa.
Se mantienen los recuentos de Avisos y reportes vecinales, el riesgo y los caminos.

Para consultar también los comunicados sin ubicación, los casos sin día exacto y los caudales, tocá
**Fuentes externas** arriba del mapa o **Avisos → Revisar fuentes externas**.
El [enlace directo](https://demo.mapainundacionespy.org/demo/revisar-fuentes) también funciona si el navegador
conserva una portada anterior. Las muestras ficticias se mantienen separadas.

Para una copia local, desde la raíz del proyecto, con Python 3.13 y Node.js 22.24, ejecutá

```powershell
python -B herramientas/fuentes.py --servir
```

Abrí [Fuentes externas](http://127.0.0.1:8794/) en este equipo. Podés volver desde **Avisos → Revisar fuentes externas**.
El servidor solo escucha en la dirección local. Para cambiar el puerto usá `--puerto 8795`. Para detenerlo, usá Ctrl+C.

Si ya tenés un servidor local en la raíz del proyecto, ejecutá `python -B herramientas/fuentes.py` para descargar una vez
y abrí `/demo/?fuentes=local#fuentes`. Con un servidor estático, repetí el comando antes de actualizar la vista.
La opción `?fuentes=local` solo funciona con un servidor local.

## Contrastar una noticia

1. En **Para revisar**, buscá una ruta o un lugar. La lista inicial cubre 14 fechas de Paraguay, incluido el día de
   la consulta. En los comunicados cuenta la publicación. En los reportes cuenta el día informado del hecho o,
   si falta en Encarnación, el del reporte. **Sin día exacto** reúne los casos sin fecha y los que solo indican
   un mes que se superpone con ese período.
2. Abrí una fila para leer su origen. **Comparar PY05**, por ejemplo, busca las menciones de la ruta en todas
   las fuentes y fechas de la copia. Un comunicado puede abarcar varios tramos o anunciar una reapertura.
   Confirmá el tramo, el sentido, la hora y la situación más reciente en los enlaces originales.
3. **Fuente ya citada** indica que una URL aparece en las fuentes de los avisos o de los pendientes
   al preparar la demo o la copia local.
   La coincidencia de un enlace o una ruta no prueba que sea el mismo hecho. Revisá la ubicación antes de
   aplicar el procedimiento editorial habitual. El importador nunca escribe en `reportes.json` ni en
   `reportes-pendientes.json`.
4. **Marcar como leída** guarda una huella del registro en ese navegador. La marca es personal y se puede
   deshacer. Una corrección que cambie los datos visibles vuelve a aparecer entre las referencias sin leer.

## Origen y límites

- [Alerta PY](https://alertaspy.org/descargas) ofrece un [inventario JSON](https://alertaspy.org/api/public/datos/alerta-py.json).
  Se seleccionan inundaciones, desbordamientos, raudales, cortes, puentes dañados y comunidades aisladas.
  Se excluyen los casos resueltos. La fuente combina reportes ciudadanos, planillas y detecciones con IA.
  Las coordenadas se redondean según la precisión declarada. No se publica el punto original de quien reporta.
  Si falta la precisión o no se reconoce, el reporte queda solo en la lista.
- Los portales del [MOPC](https://mopc.gov.py/) y de [Asunción](https://www.asuncion.gov.py/) publican
  [noticias por WordPress](https://developer.wordpress.org/rest-api/reference/posts/). Se filtran los títulos
  y el contenido por términos de inundación o cambios en la circulación. Es una búsqueda de candidatos que
  puede incluir notas generales u omitir noticias. Se conservan los títulos, las rutas mencionadas y los enlaces.
- [Encarnación y su COE](https://encarnacion.gov.py/noticias/hace-tu-reporte-desde-tu-celular/) muestran
  [reportes públicos](https://encarnacionnosune.com/emergencias). Se consulta la lista que utiliza ese mapa,
  que puede cambiar sin aviso. Solo se toman inundaciones, calles bloqueadas y árboles caídos activos dentro
  de la cobertura municipal. Se descartan texto libre, fotos y coordenadas originales. **Ver zona** dibuja un
  círculo orientativo de 600 m sobre el lugar redondeado a 0,005°. No representa el alcance de la inundación.
- [Open-Meteo](https://open-meteo.com/en/docs/flood-api) entrega el caudal diario simulado por
  [GloFAS](https://www.globalfloods.eu/) en m³/s durante siete días UTC. Se piden cinco celdas fijas de 0,05°
  próximas a Asunción, Concepción, Pilar, Encarnación y Ciudad del Este. La grilla puede representar un
  tributario. No se calcula altura, profundidad ni transitabilidad a partir del caudal. Tampoco se alteran
  las lecturas de la DMH, la simulación de crecidas o Flood Hub. Los datos se muestran redondeados con
  atribución [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Actualización y publicación

El mapa consulta dos fuentes. Al abrir la lista se completan las que faltan y al tocar actualizar se
consultan las cinco rutas de solo lectura. El Worker comparte cada lectura durante 15 minutos por centro de datos. Si un servicio
falla, se indica la hora de la última lectura disponible, que puede ser el respaldo de la publicación.
Después de 24 horas sin actualizar, esa fuente se retira. El botón no salta la caché del servidor.

El servidor local con `--servir` comparte la consulta durante 15 minutos entre las pestañas. Ambos usan
el mismo lector, sin tareas programadas ni envío de búsquedas, posiciones del teléfono o recorridos
a los proveedores. Se leen como máximo cinco páginas de cada portal. Si quedan páginas sin leer,
la lectura queda marcada como parcial.

La copia local en `demo/externos/datos.local.json` se reemplaza de forma atómica. Si falla una fuente se conserva
su última lectura con la hora original y una advertencia durante menos de 24 horas. Al vencer, figura sin datos.
El comando sin servidor devuelve un código de salida distinto de cero si hay errores o lecturas parciales.
La ausencia de referencias no garantiza que se pueda circular.

Al empaquetar la demo, `node herramientas/fuentes.mjs --demo` genera un respaldo independiente con los
campos reducidos y un índice de enlaces citados, fuera del directorio público. No lee la copia local.
El sitio de producción no incluye las rutas del Worker, los archivos ni la vista de revisión.
Antes de llevarla a producción, confirmá la reutilización de los datos de terceros. El
[acceso gratuito de Open-Meteo](https://open-meteo.com/en/terms) es para uso no comercial.
Un sitio con publicidad requiere un acceso compatible.

## Comprobaciones sin red

```powershell
python -B -m unittest pruebas.test_fuentes pruebas.test_preparar
node --test pruebas/externos.test.mjs pruebas/worker-fuentes.test.mjs
```

La prueba `pruebas/externos.playwright.js` recibe una página nueva de Playwright y usa el servidor local en
el puerto 8794. Simula las fuentes y los reportes vecinales, y comprueba el filtrado, la lectura, los errores
y las capas temporales del mapa sin enviar reportes.
