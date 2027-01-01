# Lugares de ayuda en la demo

En **Reportar**, elegí **Refugio** o **Donaciones**. Escribí el nombre del lugar y la ciudad o el barrio. Marcá y confirmá la entrada pública en el mapa. El detalle es opcional. El envío queda pendiente y no modifica los reportes de inundación.

## Revisar propuestas

1. Abrí `public.puntos_ayuda_demo` en el editor de tablas de Supabase con tu cuenta de administración y filtrá por `revision = pendiente`.
2. Verificá la ubicación, la actividad y los horarios con la entidad responsable. Buscá duplicados en la capa correspondiente. Excluí domicilios particulares, datos personales, teléfonos, cuentas bancarias y pedidos de transferencias.
3. Revisá el nombre, la ciudad, la nota y las coordenadas. Los datos revisados se publican tal como están escritos. En `visto` indicá la última fecha de confirmación en Paraguay. Si se conoce una fecha de cierre, cargala en `hasta` (inclusive).
4. Guardá `revision = aprobado` para publicar o `revision = rechazado` para descartar o retirar el punto. Si falta verificarlo, dejalo en `pendiente`.

La demo lee los aprobados al abrir el mapa y cada cinco minutos mientras está visible. Después de siete días sin confirmación, la marca indica «Sin confirmar». La autoría y las propuestas pendientes o rechazadas quedan fuera de la lectura pública. El formulario admite tres lugares por sesión anónima por hora y requiere Turnstile.

Las pruebas de acceso están en `pruebas/ayuda.sql`. Ejecutalas únicamente en una base local descartable con las funciones de prueba de `pruebas/contacto.sql`.
