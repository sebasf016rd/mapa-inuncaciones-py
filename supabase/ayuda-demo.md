# Lugares de ayuda en la demo

En **Reportar**, elegí **Refugio** o **Donaciones**. Escribí el nombre del lugar y la ciudad o el barrio. Marcá y confirmá la entrada pública en el mapa. El detalle es opcional. El envío queda pendiente y no modifica los reportes de inundación.

## Revisar propuestas

1. Entrá a [Refugios](https://mapainundacionespy.org/revision/?tipo=refugio) o [Donaciones](https://mapainundacionespy.org/revision/?tipo=donacion) con tu cuenta de revisión. Escribí la contraseña únicamente en `mapainundacionespy.org`.
2. En **Pendientes**, tocá la marca o buscá su número en la lista. Verificá la ubicación, la actividad y los horarios con la entidad responsable. Buscá duplicados en la capa correspondiente. Excluí domicilios particulares, datos personales, teléfonos, cuentas bancarias y pedidos de transferencias.
3. Revisá el nombre, la ciudad y la nota. Tocá **Aprobar** para publicar en la demo o **Rechazar** para descartar. Si falta verificar el lugar, dejalo pendiente. Esta decisión no modifica el mapa público de producción.
4. Para retirar una publicación, abrí **Aprobados** y elegí **Volver a pendiente** o **Rechazar**. Si otra persona cambió el lugar, revisá los datos actualizados antes de decidir de nuevo.

Aprobar no cambia la fecha del dato. Si hace falta corregir el texto, las coordenadas, la última fecha de confirmación en Paraguay (`visto`) o la fecha de cierre inclusive (`hasta`), una persona con acceso administrativo puede editar `public.puntos_ayuda_demo`. Los lugares vencidos no se pueden aprobar.

La demo lee los aprobados al abrir el mapa y cada cinco minutos mientras está visible. Después de siete días sin confirmación, la marca indica «Sin confirmar». La autoría y las propuestas pendientes o rechazadas quedan fuera de la lectura pública. El formulario admite tres lugares por sesión anónima por hora y requiere Turnstile.

La revisión usa los [permisos del equipo de reportes](../cloudflare/PRODUCCION.md) y la [migración de revisión de ayuda](migrations/20270101130624_revisar_ayuda_demo.sql). Las pruebas de acceso están en `pruebas/ayuda.sql` y `pruebas/revision_ayuda.sql`. Ejecutalas únicamente en una base local descartable con las funciones de prueba de `pruebas/contacto.sql`.
