# Mapa de zonas con potencial de inundación (Itapúa, Paraguay)

Web estática (Leaflet) donde la gente busca su dirección o usa su ubicación y ve si cae en una zona con potencial de inundación.
Autor: Ing. Sebastián Fernández Romero.

## Estructura
- El sitio principal es https://mapainundacionespy.org/ (Cloudflare, armado desde `demo/`; ver `cloudflare/PRODUCCION.md`).
- `index.html` y `404.html` de la raíz solo redirigen el link viejo de GitHub Pages (https://sebasf016rd.github.io/mapa-inuncaciones-py/) al dominio nuevo, conservando la consulta y el ancla. El mapa anterior queda en el historial de Git. El orden de las zonas se define en `herramientas/zonas_config.json`.
- `vendor/leaflet-1.9.4/` incluye Leaflet, sus imágenes y su licencia para servir el mapa desde el mismo sitio.
- `*.geojson`: una capa por zona, en la raíz del repositorio (EPSG:4326, campo `riesgo` = alto / medio / bajo).
  Encarnación, Coronel Bogado, General Delgado / San Cosme, Santiago / Ayolas / Corateí, Costa este.
- `herramientas/`: scripts para convertir un ráster de QGIS (.tif, valores 0 = alto, 1 = medio, 2 = bajo) a GeoJSON.
  - `tif2geojson_gdal.py entrada.tif salida.geojson [simplificación_m=5]` (solo GDAL, funciona en la consola de QGIS / OSGeo4W).
  - `raster2geojson.py` (versión con rasterio + shapely).
- `LEEME.md`: notas de publicación anteriores (Netlify, GoatCounter, ManyChat).

## Cómo se muestran las zonas
La web muestra imágenes preparadas por nivel de zoom en `teselas/{z}/{x}/{y}.png`.
La consulta de un punto siempre usa el píxel de zoom 13, a la resolución del análisis de unos 30 m.
Los niveles más alejados se calculan por mayoría de cuatro píxeles. Ante un empate gana el código más alto.

La página pide el índice al abrir y carga las teselas PNG de la vista inicial.
Un enlace con `#punto` abre directamente el lugar compartido. En Cloudflare las
teselas de zoom 13 se agrupan en lotes PNG. La consulta aprovecha las imágenes
ya cargadas y el enlace compartido conserva el píxel consultado con cinco decimales.
Los mosaicos WebP se siguen publicando por compatibilidad con versiones anteriores.
Los avisos y los reportes vecinales se consultan por separado.

Para contrastar noticias de rutas, reportes de inundación y pronósticos de caudal, abrí
[Fuentes externas en la demo](https://demo.mapainundacionespy.org/demo/?fuentes=revision#fuentes).
La [revisión](herramientas/FUENTES.md) no cambia los avisos ni el ruteo.

## Agregar o actualizar una zona
1. Dejá la fuente en el repo: un `.geojson` (campo `riesgo` = alto / medio / bajo / agua) o una carpeta de teselas compactas (`indice.json` + `t_*.json` / `a_*.json`).
2. Agregala en `herramientas/zonas_config.json` (el orden es el de los botones).
3. Corré `pip install numpy pillow rasterio` (una vez) y `python herramientas/generar_teselas.py`. Regenera toda la carpeta `teselas/`, incluidos el índice y los mosaicos si Pillow admite WebP.
4. Commit y push, y publicá el sitio principal como indica `cloudflare/PRODUCCION.md`.

## Probar en tu PC
Si ya tenés las teselas, podés actualizar solo los mosaicos y sus referencias en el índice con `python herramientas/mosaicos.py`.
Para probar la web, ejecutá `python -m http.server 8000` en esta carpeta y abrí http://localhost:8000.
La verificación de los mosaicos requiere HTTPS o localhost.

## Publicación
No necesita compilación: el directorio de salida es la raíz del repositorio (`/`).
