# Simulación de crecidas de los ríos Paraguay y Paraná (dic. 2026)

Scripts, tablas y notas de la simulación que alimenta el visor `demo/crecidas/`.
Esta carpeta **no se publica** en el sitio (está fuera de `demo/`); es el respaldo
del método para quien tenga que rehacer o actualizar los datos.

**Versión recomendada: v6b híbrida** (serie diaria 1–27 dic + récord nuevo hasta +4 m).

## Método (resumen)

1. **Eje del río** (OSM) con cadenamiento en km: río Paraguay Bahía Negra → confluencia (km 0–1.232);
   Paraná T1 Yacyretá (Aña Cuá) → confluencia; Paraná T2 Itaipú (Hernandarias) → Itacuá.
2. **Ceros de las reglas** (m, EGM2008): calibrados con SWOT (Hydrocron) y luego recalculados con
   ICESat-2 ATL13 (131 cruces, ajuste por mínimos cuadrados, residuo RMS 0,13 m). Humaitá queda con
   su cero SWOT (sin cruces). Ita Enramada y Paso de Patria se excluyen. Tabla: `ceros_reglas.csv`.
   En T2 la cota es `a + b·H_CDE` por tramo SWOT, ajustada con 17 cruces ICESat-2.
3. **Cota del agua** = cero + lectura DMH (vía GeoLab), interpolada linealmente a lo largo del eje.
   Cada celda toma la cota del punto del eje más cercano.
4. **Inundado** = terreno < cota del agua **y** conectado al cauce. Las áreas se informan
   fuera del cauce permanente (JRC Global Surface Water, ocurrencia ≥ 50 %).
5. **Área de cálculo**: franja de 25 km por lado, ampliada por tramos de 10 km hasta 100 km donde el
   agua toca el borde; terreno ≤ escenario máximo + 5 m. Sigue tocando con 100 km en km 1140–1150
   (Pilar, Ñeembucú).
6. **Verificación**: Sentinel-1 RTC (Planetary Computer), agua = VH < −18 dB (y < −20 dB);
   CSI = TP / (TP + FP + FN).

## Versiones (cuál reemplaza a cuál)

| Versión | Fecha | Qué cambia | Estado |
|---|---|---|---|
| v1 | dic. 2026 | Concepción–Rosario solo (`concepcion_rosario/`), ceros SWOT | Reemplazada |
| v2 | 19-dic | Río Paraguay completo (norte, centro, sur), ceros SWOT | Reemplazada por v3 |
| v3 | 20-dic | Ceros ICESat-2; serie 1–19 dic + récord … +2 m | Reemplazada |
| v4 | 21-dic | Escenarios récord +2,5 … +4 m; área de cálculo ampliada hasta 100 km | Reemplazada |
| v5 | 27-dic | Serie 1–27 dic + **récord nuevo** (máx. histórico o lectura máx. hasta el 27-dic) +0,5 … +4 m | Referencia |
| v6 | 28-dic | Igual que v5 con **FABDEM** en todo el río | Descartada (inunda de más en el campo) |
| **v6b** | 28-dic | Igual que v5 con DEM **híbrido**: FABDEM en zonas urbanas OSM (transición de 150 m), Copernicus en el resto | **Recomendada** |

Paraná: T1 v1 → v2 (ICESat-2) → v3 → v4 → v5 → v6 → **v6b**; T2 v1 → v2 → v3 → v4 → v5 (FABDEM) → **v5b (híbrida)**.
El empalme de la confluencia es el máximo de T1 y del tramo sur del río Paraguay (`rio_parana/paso7_empalme_confluencia_v*.py`).
Cada carpeta tiene su `LEEME.txt` con el detalle.

## Decisiones

- **Por qué v6b.** El Copernicus GLO-30 mide la superficie (techos y árboles), así que en las ciudades
  el agua no entraba: en Concepción, el 27-dic llegaba a ~120 m de la costa, cuando en el terreno
  llegaba a ~500 m. FABDEM (Copernicus sin edificios ni árboles) lo lleva a ~330 m, pero en el campo
  agrega 1.400–3.700 km² que el radar no confirma (CSI 0,354 → 0,329). La híbrida usa FABDEM solo en
  lo urbano: mismo resultado que v6 en las ciudades y mismo acuerdo con el radar que v5 (CSI 0,353).
- **Zona urbana** = landuse OSM residential / commercial / industrial / retail ∪ densidad de edificios
  OSM ≥ 8 % en 270 m, con cierre de 60 m. No se usan los polígonos `place` (en Paraguay suelen ser
  todo el distrito). Peso FABDEM = 1 − distancia/150 m.
- El control de ~500 m tierra adentro vale **solo para Concepción** (observación de campo).

## Resultados clave (v5 / v6 / v6b)

| Río Paraguay, km² fuera del cauce | v5 | v6 | v6b |
|---|---|---|---|
| 27-dic | 8.491 | 9.895 | 8.514 |
| Récord nuevo | 9.444 | 11.046 | 9.475 |
| Récord +2 m | 19.591 | 22.308 | 19.638 |
| Récord +4 m | 27.023 | 30.750 | 27.050 |

Concepción (mediana de 15 transectos desde la costanera), 27-dic: 120 m / 330 m / 330 m.

Tablas: `areas_fuera_cauce_v5_v6_v6b.csv`, `comparacion_v5_v6_v6b.txt` (incluye CSI por tramo y pasada),
`diagnostico_concepcion_28dic/` (transectos, puntos de Concepción, Asunción, Pilar y Alberdi, hospital IPS),
`lecturas_27dic/` (lecturas DMH usadas hasta el 27-dic).

## Limitaciones

- En Concepción quedan ~0,5 m de diferencia contra lo observado (el hospital IPS queda 1,2 m por encima del agua).
- El DEM (30 m) no ve terraplenes, desagües ni calles; el modelo es estático (sin caudal ni tiempo de llegada).
- Entre reglas, la cota es interpolación lineal; Humaitá depende de SWOT (sin ICESat-2).
- Los días sin lectura se interpolan en el tiempo y quedan marcados "parcial".
- La zona urbana depende de lo cargado en OSM.

## Cómo correr

Los scripts usan rutas absolutas de la PC del proyecto: la carpeta raíz `D:/KAO/test/Floods Itapua/crecidas_rios/`
(variable `RC` en la mayoría). Para usarlos en otra máquina, cambiá esa ruta. Entornos: conda `qgis_dev`
(simulación, GDAL, scikit-image) y `crecidas_web` (GDAL + OpenCV, visor web).

- v6b completa: `correr_v6b_hibrida.sh` (río Paraguay A/B/C, Paraná T1/T2, unión y empalme), luego
  `rio_paraguay_completo/correr_S1_v6b.sh` (radar) y `comparar_v5_v6_v6b.py`.
- DEM híbrido: `v6b_hibrida/extraer_osm.py` → `v6b_hibrida/armar_dem_hibrido.py`
  (necesita `fabdem/bajar_teselas_fabdem.py` + `fabdem/armar_dem_fabdem.py`).
- QGIS: `exec(open(r".../cargar_qgis_v6b_hibrida.py", encoding="utf-8").read())` (capas al 60 % de opacidad).
- Visor web: `visor_web_v6b/` (vigente: w2_niveles → w1_rasters_FCP → w3_verificar → w4_recortar_F) y luego `herramientas/crecidas_teselas.py` con `F_recortado.tif`. `visor_web/` es la versión anterior (v3).

## Disponibles a pedido (no están en el repo por tamaño)

DEM Copernicus recortados, teselas y DEM FABDEM (~2 GB), DEM híbrido y peso FABDEM, `urbano_osm.gpkg`
(1,7 M edificios), rásters de profundidad por escenario, áreas de cálculo, agua permanente, VH de Sentinel-1,
rásters F/C/P del visor, videos y GIF, y los JSON crudos grandes de ICESat-2 y GeoLab (`datos_geolab.js`).

## Fuentes y licencias

- **Copernicus DEM GLO-30** — © DLR e.V. 2010–2014 y © Airbus Defence and Space GmbH 2014–2018, provisto bajo el programa COPERNICUS de la Unión Europea y la ESA.
- **FABDEM V1-2** — Hawker, L., Uhe, P., Paulo, L., Sosa, J., Savage, J., Sampson, C., Neal, J. (2022). *A 30 m global map of elevation with forests and buildings removed.* Environmental Research Letters 17, 024016. Licencia **CC BY-NC-SA 4.0** (uso no comercial).
- **OpenStreetMap** — © colaboradores de OpenStreetMap, licencia **ODbL**.
- **JRC Global Surface Water** — Pekel et al. (2016), Nature 540, 418–422; EC JRC / Google.
- **SWOT** (NASA/CNES, Hydrocron, PO.DAAC) y **SWORD** (río).
- **ICESat-2 ATL13** (NASA/NSIDC, vía OpenAltimetry).
- **Sentinel-1 RTC** (ESA Copernicus; Microsoft Planetary Computer).
- **Lecturas de reglas**: Dirección de Meteorología e Hidrología (DMH) / GeoLab, y AEP.
