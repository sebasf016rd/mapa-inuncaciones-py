# Pronósticos de inundación de Google Flood Hub

Esta integración está en prueba. El visor distingue las alertas en estaciones,
las zonas con riesgo previsto y los avisos viales. No cambia los reportes, las
lecturas de la DMH ni la simulación de crecidas.

## Probar en el celular

Abrí [la simulación de Encarnación](https://demo.mapainundacionespy.org/demo/?floodhub=ejemplo).
Tocá **Alertas de inundación** para ver las dos estaciones y la zona violeta.
**Salir** vuelve a la demo habitual. Los pronósticos son ficticios. Los reportes
vecinales de la demo son públicos, así que evitá enviar pruebas.

La demo solo admite la muestra. Al abrir el enlace, el visor adapta las fechas de
la plantilla ficticia al inicio de la sesión. Si vence después de 12 horas, recargá
la página. La plantilla se comprueba contra el importador en cada publicación.
El sitio principal no incluye esta capa ni sus archivos.

## Probar localmente sin credenciales

Desde la raíz del proyecto, con Python 3.13, ejecutá estos dos comandos.

```powershell
python herramientas/floodhub.py --ejemplo
python -m http.server 8765 --bind 127.0.0.1
```

Abrí [la muestra local](http://127.0.0.1:8765/demo/?floodhub=ejemplo).
El ejemplo incluye dos alertas y una zona ficticia cerca de Encarnación.
El botón **Alertas de inundación** abre la lista y permite ocultar las marcas.
Tocá un punto dentro del contorno violeta para ver el aviso en la ficha.
En **¿Puedo llegar?** podés probar con un camino que termine en ese punto.
Ocultar la capa solo cambia el dibujo. El análisis de la ficha y del camino sigue activo.

La muestra se genera con la hora actual. Para renovarla, repetí el primer
comando y recargá la página. Para detener el servidor, usá Ctrl+C. El servidor
de desarrollo solo debe usarse en tu equipo. No publiques el directorio del proyecto.

Solo los pronósticos fluviales son ficticios. El resto del sitio conserva sus
fuentes habituales. No envíes reportes ni mensajes de prueba. Al salir de la
muestra o abrir la demo sin el parámetro, la aplicación no pide estos datos.

## Cuando Google habilite el proyecto

1. Confirmá el acceso al [servicio de pronósticos](https://developers.google.com/flood-forecasting/).
   Habilitá la API en el proyecto autorizado y restringí la clave a ese servicio.
2. Proporcioná `FLOOD_HUB_API_KEY` como variable de entorno privada del proceso
   que ejecuta el importador. No escribas la clave en el código, una URL ni el navegador.
3. Ejecutá `python herramientas/floodhub.py` y abrí
   [la vista de datos reales](http://127.0.0.1:8765/demo/?floodhub=local)
   con el servidor de desarrollo anterior. Sin clave el importador se detiene.
   La vista real nunca usa la muestra como reemplazo.
4. Contrastá la cobertura, los horarios y la posición de las estaciones con
   [Flood Hub](https://g.co/floodhub). Verificá en particular los eventos
   transfronterizos, el tamaño de las geometrías y la disponibilidad en Itapúa.
   No se espera una copia exacta de los marcadores de Google Maps.
5. Antes de publicar, acordá la frecuencia según las cuotas del proyecto, probá
   una actualización automática, revisá la atribución y habilitá por separado
   la publicación de datos reales y la interfaz. Por ahora no se programaron
   consultas a Google ni se habilitaron datos reales en los dominios públicos.

## Datos y límites

- [Estados de las estaciones](https://developers.google.com/flood-forecasting/rest/v1/floodStatus/searchLatestFloodStatusByArea)
  y [nombres](https://developers.google.com/flood-forecasting/rest/v1/gauges/searchGaugesByArea)
  se consultan para Paraguay. Se aceptan estados con `qualityVerified` y emisión
  de hasta 24 horas. Solo se marcan niveles sobre lo normal, severos o extremos.
- Los [eventos significativos](https://developers.google.com/flood-forecasting/rest/v1/significantEvents)
  se filtran por país afectado y se dibujan con sus
  [polígonos KML](https://developers.google.com/flood-forecasting/rest/v1/serializedPolygons).
  La zona de notificación de una estación no representa una superficie inundada.
  Se muestran también pronósticos futuros. Cuando solo hay una fecha mínima
  de fin, el visor lo señala y retira el aviso al llegar a ese límite.
- Los datos se distribuyen bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  El importador filtra y transforma las respuestas. El navegador compara el
  trazado con las zonas localmente, sin enviar puntos ni rutas a Google Flood Hub.
  Un cruce muestra una advertencia. No modifica el orden de los caminos ni confirma cortes.
- Los archivos `demo/floodhub/ejemplo.local.json` y `demo/floodhub/datos.local.json`
  se generan por separado y están excluidos de Git. Si falla el importador,
  queda la copia previa. El visor consulta el archivo local al abrir y cada
  15 minutos con la pestaña visible. Reintenta al minuto si hay un fallo.
  Las copias de más de 12 horas se retiran junto con sus advertencias.
  Estos plazos son decisiones de la prueba local.

## Verificación

```powershell
python -m unittest pruebas.test_floodhub
node --test pruebas/floodhub.test.mjs
```

La prueba de navegador [floodhub.playwright.js](../pruebas/floodhub.playwright.js)
recibe una página de Playwright en un contexto nuevo, con los service workers
bloqueados y el servidor local en el puerto 8765. Usa una ubicación simulada
y bloquea las escrituras externas.
