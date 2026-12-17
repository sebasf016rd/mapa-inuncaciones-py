# Ríos y embalses en la demo

Las cinco zonas hechas en la primera etapa (Encarnación, Coronel Bogado, General Delgado / San Cosme,
Santiago / Ayolas / Corateí y Costa este) no tenían máscara de ríos. Por eso el Paraná aparecía como zona de riesgo.
En la demo, el agua permanente se pinta como **Agua** y la consulta responde «Río o espejo de agua».
La página principal no cambia hasta que el autor del análisis lo apruebe.

## Criterio

- La fuente es la clase 80 (agua permanente) de ESA WorldCover 2021, de 10 m.
- En esas cinco zonas, el agua permanente reemplaza al riesgo.
- En el resto del sur, solo completa celdas vacías. No cambia el riesgo ni la máscara de ríos de la zona sur.
- Se descartan cuerpos de agua de menos de 2,5 ha.
- En las cinco zonas se quita el riesgo de las franjas de hasta 70 m con agua a ambos lados, como los puentes.
- Los arroyos angostos y las orillas conservan su riesgo. Ninguna celda seca pasa a tener riesgo.

El filtro no recalcula el análisis. Conviene revisar el riesgo en la costa del embalse de Yacyretá,
porque la capa de riesgo no parece incluir su nivel actual.

## Regenerar

```sh
python -m pip install numpy pillow rasterio
python herramientas/filtrar_agua.py
```

El programa lee `teselas/` sin modificarla. Escribe en `demo/teselas/` solo las teselas que cambian, junto con un índice
completo y el mosaico inicial. Hay que repetirlo cada vez que se regenere `teselas/`.
La máscara está en `herramientas/huellas/agua-permanente.tif`. Si se borra, se descarga de nuevo.

## Crédito

© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium.
Licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Datos en [esa-worldcover.org](https://esa-worldcover.org/en/data-access).
