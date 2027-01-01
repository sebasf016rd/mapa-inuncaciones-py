# Lugares de ayuda en el mapa público y la demo

En **Reportar**, elegí **Refugio** o **Donaciones**. Escribí el nombre del lugar y la ciudad o el barrio. Marcá y confirmá la entrada pública en el mapa. El detalle es opcional. El envío queda pendiente y no modifica los reportes de inundación.

## Revisar propuestas

1. Entrá a [Refugios](https://mapainundacionespy.org/revision/?tipo=refugio) o [Donaciones](https://mapainundacionespy.org/revision/?tipo=donacion) con tu cuenta de revisión. Escribí la contraseña únicamente en `mapainundacionespy.org`.
2. Comprobá que diga **Mapa público**. Para moderar solo la demo, elegí **Ver pruebas**. Las decisiones de un mapa no cambian el otro.
3. En **Pendientes**, tocá la marca o buscá su número en la lista. Verificá la ubicación, la actividad y los horarios con la entidad responsable. Buscá duplicados en la capa correspondiente. Excluí domicilios particulares, datos personales, teléfonos, cuentas bancarias y pedidos de transferencias.
4. Revisá el nombre, la ciudad y la nota. Tocá **Aprobar** para publicar en el mapa seleccionado o **Rechazar** para descartar. Si falta verificar el lugar, dejalo pendiente.
5. Para retirar una publicación, abrí **Aprobados** y elegí **Volver a pendiente** o **Rechazar**. Si otra persona cambió el lugar, revisá los datos actualizados antes de decidir de nuevo.

Aprobar no cambia la fecha del dato. Si hace falta corregir el texto, las coordenadas, la última fecha de confirmación en Paraguay (`visto`) o la fecha de cierre inclusive (`hasta`), una persona con acceso administrativo puede editar `public.puntos_ayuda`. Los lugares vencidos no se pueden aprobar.

Cada mapa lee sus aprobados al abrir el mapa y cada cinco minutos mientras está visible. Después de siete días sin confirmación, la marca indica «Sin confirmar». La autoría y las propuestas pendientes o rechazadas quedan fuera de la lectura pública. El formulario admite tres lugares por sesión anónima por hora y requiere Turnstile.

La revisión usa los [permisos del equipo de reportes](../cloudflare/PRODUCCION.md) y las migraciones [propuestas](migrations/20270101121826_puntos_ayuda_demo.sql), [revisión](migrations/20270101130624_revisar_ayuda_demo.sql) y [canales](migrations/20270101143745_ayuda_por_canal.sql), en ese orden. El Worker determina el canal mediante su clave. La vista `puntos_ayuda_demo` mantiene la compatibilidad con copias anteriores de la demo. Las pruebas de acceso están en `pruebas/ayuda.sql`, `pruebas/revision_ayuda.sql` y `pruebas/ayuda_canales.sql`. Ejecutalas únicamente en una base local descartable con las funciones de prueba de `pruebas/contacto.sql`.
