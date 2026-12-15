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

## Agregar una zona
1. Convertí el .tif con uno de los scripts de `herramientas/` y dejá el `.geojson` junto a `index.html`.
2. En `index.html`, dentro de `ciudades:`, agregá una línea: `{nombre: "Nueva zona", archivo: "nueva-zona.geojson"},`
3. Hacé commit y push: el sitio se vuelve a publicar solo (si está conectado a Cloudflare Pages o GitHub Pages).

## Probar en tu PC
Los GeoJSON se cargan con `fetch`, así que no alcanza con abrir el archivo con doble clic. Desde esta carpeta:
`python -m http.server 8000` y abrí http://localhost:8000

## Publicación
No necesita compilación: el directorio de salida es la raíz del repositorio (`/`).
