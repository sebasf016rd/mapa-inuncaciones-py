# Refugios

Capa de la demo con los refugios para las familias afectadas por la inundación. No se publica en producción.

## Fuentes

- **Asunción** (`municipales.js`): lista del [Portal Municipal de Emergencia](https://emergencia.asuncion.gov.py/), leída el
  29/12/2026 (174 refugios, 12.814 familias). Al abrir el mapa, la demo vuelve a leer la planilla del portal
  (`cloudflare/api-refugios.mjs`, copia de 15 minutos) y actualiza familias y estado. Si el portal no responde, queda la copia guardada con su fecha. Las coordenadas son siempre las de la
  copia, porque la planilla solo trae enlaces cortos de Google Maps.
- **Concepción, Ñeembucú y Villeta** (`puntos.js`): notas de medios, ubicadas en Google Maps y Overture. No encontramos una
  lista oficial con ubicaciones. Villeta recibe a los evacuados de Alberdi.
- El refugio de mascotas sale de GeoResiliencia Paraguay.

`visto` es la última fecha en que la fuente lo nombró: con más de 7 días, el refugio pasa solo a «Sin confirmar».

## Qué quedó afuera

- 52 refugios municipales sin ubicación en el portal. Los más grandes: Albergue Casa Familiar (166 familias), detrás del
  cerro Lambaré (127), Tare'yi (122), DINAVISA 2 (120) y Laguna Cateura (106).
- Cuatro municipales con ubicación: ECEME (lo usan las Fuerzas Armadas, y su enlace lleva al RI 14), Capilla Virgen de la
  Merced (se inundó), Club Oriental (en mudanza) y Caacupemí (sin familias informadas).
- Concepción: San Luis y General Díaz, porque las notas no dicen dónde quedan, y los que solo se nombraron el 9/12.
- Ñeembucú: escuelas rurales de Mayor Martínez, Villalbín y Cerrito que no pudimos ubicar.
- Los nombres y teléfonos de los funcionarios que figuran en la planilla.
