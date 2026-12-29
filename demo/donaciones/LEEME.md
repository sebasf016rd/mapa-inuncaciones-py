# Puntos de donación

Capa de la demo con los lugares que reciben donaciones. No se publica en producción.

## Fuente y crédito

Los datos salen del tablero [Locales de donaciones](https://esri-paraguay.maps.arcgis.com/apps/dashboards/39a0fdc36c874b05ac6f43f8964d7104)
de **Esri Paraguay**: dos capas públicas, «Puntos_Donaciones_Extraidos_WEB» (8 puntos) y los resultados de su
encuesta «Recepción de donaciones» (24 puntos). Se leyeron el 29/12/2026.

Las capas se pueden consultar sin cuenta, pero **no declaran una licencia** (los campos de licencia y de créditos están
vacíos). El crédito a Esri Paraguay tiene que seguir visible en cada globo, en el borde del mapa y en Acerca del mapa.

## Qué quedó afuera

- Los que ya habían terminado: UIP (18/12), Protección Vegetal FCA/UNA (14/12), UC Itapúa (17/12) y Capitán Meza (18/12).
- Tres que son domicilios particulares.
- Los nombres y teléfonos de personas, y los datos para transferir dinero. Quien los necesite los ve en el tablero.

## Actualizar

Editá `puntos.js`. `visto` es la última fecha en que una fuente lo dio por activo: con más de 7 días, el punto pasa solo
a «Sin confirmar». Después de `hasta`, deja de mostrarse. Si la fecha no sale de Esri Paraguay, agregá la `fuente`.
