# Mapa de zonas con potencial de inundación (Itapúa, Paraguay)

Web estática (Leaflet) donde la gente busca su dirección o usa su ubicación y ve si cae en una zona con potencial de inundación.
Autor: Ing. Sebastián Fernández Romero.

## Estructura
- `index.html`: toda la web. La configuración está en el bloque `CFG` (ciudades, colores, contador GoatCounter).
- `*.geojson`: una capa por zona, en la misma carpeta que `index.html` (EPSG:4326, campo `riesgo` = alto / medio / bajo).
  Encarnación, Coronel Bogado, General Delgado / San Cosme, Santiago / Ayolas / Corateí, Costa este.
- `herramientas/`: scripts para convertir un ráster de QGIS (.tif, valores 0 = alto, 1 = medio, 2 = bajo) a GeoJSON.
  - `tif2geojson_gdal.py entrada.tif salida.geojson [simplificación_m=5]` (solo GDAL, funciona en la consola de QGIS / OSGeo4W).
  - `raster2geojson.py` (versión con rasterio + shapely).
- `LEEME.md`: notas de publicación anteriores (Netlify, GoatCounter, ManyChat).

## Cómo se muestran las zonas
La web no carga los GeoJSON: muestra `teselas/{z}/{x}/{y}.png`, imágenes pre-generadas por nivel de zoom
(de lejos simplificadas, desde zoom 13 a resolución completa de 30 m). Así abre rápido en el celular.
La consulta de un punto lee el color del píxel de la tesela de zoom 13.

## Agregar o actualizar una zona
1. Dejá la fuente en el repo: un `.geojson` (campo `riesgo` = alto / medio / bajo / agua) o una carpeta de teselas compactas (`indice.json` + `t_*.json` / `a_*.json`).
2. Agregala en `herramientas/zonas_config.json` (el orden es el de los botones).
3. Corré `pip install numpy pillow rasterio` (una vez) y `python herramientas/generar_teselas.py` (tarda ~2 min). Regenera toda la carpeta `teselas/`.
4. Commit y push: GitHub Pages publica solo.

## Probar en tu PC
Los GeoJSON se cargan con `fetch`, así que no alcanza con abrir el archivo con doble clic. Desde esta carpeta:
`python -m http.server 8000` y abrí http://localhost:8000

## Publicación
No necesita compilación: el directorio de salida es la raíz del repositorio (`/`).
