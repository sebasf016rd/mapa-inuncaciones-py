# Mapa en Cloudflare

La [versión de producción](PRODUCCION.md) tiene su propio paquete y Worker.
El flujo automático de GitHub solo publica la demo.

## Demo

El Worker `mapa-inundaciones-demo` sirve la demo en
<https://demo.mapainundacionespy.org/>. La raíz redirige a `/demo/` y
conserva `?ejemplo`. No se configura el dominio principal, `www` ni
`workers.dev`. GitHub Pages sigue funcionando por separado.
Las visitas por `http://` pasan a `https://` con una regla de la zona en
Cloudflare, «Redirecciones del mapa», igual que en el sitio principal.

## Probar y publicar

Cada cambio en `main` que afecte la demo, sus teselas o el Worker ejecuta
[Demo en Cloudflare](../.github/workflows/cloudflare.yml). El flujo valida
el código, sube una versión identificada por la ejecución, publica solo
esa versión y verifica el sitio. No configura DNS. Para repetir un despliegue,
usá **Run workflow** en la rama `main`. Para volver a una versión anterior,
usá **Deployments** en el panel del Worker y revertí el cambio en Git.

GitHub Actions usa la variable `CLOUDFLARE_ACCOUNT_ID` y el secreto
`CLOUDFLARE_API_TOKEN` con el rol Individual Workers Editor limitado a este Worker.
Los secretos del Worker se administran en Cloudflare, fuera del repositorio.

Desde la raíz del repositorio, con Git, Python 3.13 con Pillow (`python -m pip install pillow`) y Node.js 22.19 o superior,
ejecutá la vista local y dejala abierta.

```sh
npm ci --prefix cloudflare --ignore-scripts
node cloudflare/node_modules/wrangler/bin/wrangler.js dev --local
```

En otra terminal, verificá las rutas, las dos capas de teselas y las fuentes.
La prueba necesita internet y no envía reportes.

```sh
node cloudflare/verificar.mjs
```

Para validar el paquete local y comprobar la versión pública por separado,
ejecutá los siguientes comandos.

```sh
node cloudflare/node_modules/wrangler/bin/wrangler.js versions upload --dry-run
node cloudflare/verificar.mjs https://demo.mapainundacionespy.org
```

Wrangler ejecuta `python cloudflare/preparar.py` antes de servir o publicar.
La carpeta `cloudflare/dist/` se reemplaza por completo. El programa toma
los archivos públicos de la demo y Leaflet incluidos en Git, con su contenido
local. Al agregar recursos nuevos, revisá la selección en `preparar.py`.
Las teselas de z13 se publican en lotes de 4×4 (`teselas/13/lote-X-Y.png`), porque Workers gratis
admite hasta 20.000 archivos. El índice publicado lo indica con `"lote": 4` y el mapa recorta cada tesela del lote.
Para cada tesela del índice usa la versión de agua si existe en `propias`
y, en caso contrario, la original. Verifica el mosaico y los
[límites del plan gratuito](https://developers.cloudflare.com/workers/platform/limits/#static-assets).

## Las calles de «¿Puedo llegar?»

El camino se busca en el navegador, sin un servicio de rutas: [`ruteo.js`](../demo/ruteo.js) corre en otro hilo y usa las
calles de OpenStreetMap que están en `demo/calles/`. `principal.json` tiene las rutas de todo el país (unos 540 KB
comprimido) y cada `x_y.json`, las demás calles de un cuadro de 25 km. Un viaje baja solo los cuadros por donde puede ir.
Los dos sitios los publican con un día de caché, en `/calles/` y `/demo/calles/`. El navegador
revalida el índice y `sw.js` no guarda las calles.

Una calle o un portón privado sirve para salir de ahí o para llegar, nunca para pasar. Los vados y lo que es solo para 4x4 se
evitan si el otro camino tarda hasta dos horas más, o hasta 15 minutos si el vado tiene pavimento. Si el camino elegido igual
pasa por uno, el resultado dice dónde está y la revisión queda incompleta.

Si no hay cómo salir o llegar por la calle más cercana (un portón cerrado o una unión que falta en el mapa), el camino usa
otra, muestra con una línea punteada lo que falta y la revisión queda incompleta. Se avisa desde 10 m de diferencia, o desde
1 m si la más cercana no se une con ninguna otra. Un portón que no está en OpenStreetMap no se puede notar.

Los tramos cerrados que nombran los avisos están en [`tramos.js`](../demo/tramos.js), que escribe
[`herramientas/tramos.mjs`](../herramientas/tramos.mjs). Ahí también está `CAMBIOS`: lo que un aviso cuenta además de su corte,
como una calle que quedó de un solo sentido. Cuando cambien los avisos, corré `node herramientas/tramos.mjs --revisar` para
saber qué hay que volver a dibujar.

En `CAMBIOS` se comparan el título, el lugar, la ubicación y el detalle con los que se leyeron al dibujar el corte.
Al final del detalle se puede agregar que sigue cerrado, con fecha y fuente conocida («23/12 ABC: el acceso sigue cerrado.»),
con la altura del río o sin ella. Ante otro cambio, la revisión queda incompleta en ambos sentidos. `--revisar` muestra
qué cambió. Si no afecta el sentido de la calle, se confirma con `node herramientas/tramos.mjs costanera-rio-ypane --confirmar`.
Si lo afecta, se corrige en la herramienta.

Antes de dar el enlace a Google Maps se calcula, con nuestras calles, el camino que saldría con esos mismos puntos. Si tiene
alertas más graves que el elegido, o un vado, una parte para 4x4, una balsa o una parte privada por donde el elegido no pasa,
no se ofrece. Es una estimación: Google tiene otras calles y otros tiempos, y puede dar otro camino.

Las calles no se actualizan solas. Para traer las nuevas, seguí los pasos de
[`herramientas/calles.py`](../herramientas/calles.py). La fecha de los datos se ve al pie de cada resultado.

`demo/calles/` es una base de datos derivada de OpenStreetMap, © los colaboradores de OpenStreetMap, y se publica con la misma
licencia, [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/): quien publique una versión
modificada tiene que usar esa licencia y conservar los créditos. Lo dicen `indice.json` y `LEEME.txt`, que se publican con los
datos, y cada resultado tiene un enlace a `LEEME.txt`. El código de este repositorio no es parte de esa base.

## La aplicación queda guardada en el navegador

`preparar.py` escribe `sw.js` a partir de [`sw.js`](sw.js) y agrega su registro
([`sw-registro.js`](sw-registro.js)) a la página del mapa. Después de la primera
visita el navegador guarda la página, los estilos, los programas, Leaflet, las
fuentes y el índice. Desde la segunda visita abre con esa copia, sin
esperar a la red, y también sin conexión. GitHub Pages no lo usa.

- La vista inicial muestra el país. Un enlace válido con `#punto` abre directamente
  el lugar compartido en el nivel 16. El mosaico de ciudad sigue publicado para
  versiones anteriores, pero no se descarga para instalar la aplicación.
- El service worker no guarda los avisos, los reportes vecinales, el pronóstico
  ni las teselas sueltas. Por separado, la aplicación puede reutilizar durante
  30 minutos cada archivo horario validado del [pronóstico](../demo/PRONOSTICO.md)
  mediante la API Cache. El botón de reintento omite esa copia.
- Con la página abierta y a la vista, los avisos
  y los reportes se vuelven a leer cada 5 minutos. Los avisos salen de GitHub, que
  limita los pedidos de cada dirección (en la red celular la comparten muchos
  teléfonos): si no se pueden leer, la página espera cada vez más antes de insistir,
  hasta 5 minutos. Si pasan más de 12 minutos sin una lectura exitosa o el
  contador se desajusta al dormir, la lista muestra una advertencia hasta que se vuelva a leer.
  Conviene adelantar `actualizado` en cada edición. Vale la fecha válida más
  reciente. A igual fecha, una respuesta atrasada solo puede agregar o agravar
  cortes. Para dar por habilitado el paso o rebajar un corte, se espera otra
  lectura que confirme el cambio.
- Los reportes vecinales se leen por fecha de creación, hasta 20 páginas de
  500 filas. Si se alcanza el límite o hay una página entera con la misma
  fecha, el mapa indica que la lectura es parcial. Cada reporte deja de contar
  a las 48 horas aunque no haya conexión. El plazo se calcula con la hora de
  la respuesta cuando está disponible y el contador de la página. Si el reloj
  del teléfono cambia o el contador se detiene al dormir, se vuelve a consultar
  al servidor. Mientras no se pueda confirmar la hora, se advierte al usuario
  y solo se descartan los reportes cuyo plazo ya transcurrió en el contador.
  Si falta la cabecera `Date`, se conserva la última referencia conocida y se
  toma la fecha del reporte más nuevo como límite inferior de la hora actual.
- Los archivos del [ejemplo fluvial](../herramientas/FLOODHUB.md) se piden
  solo al abrir esa prueba en la demo. Su descarga no condiciona la instalación
  de la aplicación sin conexión.
- El mapa de la demo suma los reportes externos con fecha y zona conocidas al círculo de reportes
  cercanos. El tramo violeta se puede ocultar en Capas. La referencia se retira al superar su escala.
  La [revisión de fuentes externas](../herramientas/FUENTES.md) se abre desde Mapa, Avisos o
  `/demo/revisar-fuentes`. Solo el Worker de la demo incluye
  `/api/fuentes/` y su respaldo de lectura. La instalación sin conexión no guarda esta vista.
- La lista y la versión salen de lo que se publica. Al publicar otra versión, la
  página abre con la copia anterior, baja la nueva completa y se recarga sola si
  nadie la tocó todavía. Al volver a la pestaña se comprueba si hay una actualización.
  Si ya la están usando, la leyenda ofrece **Actualizar a la nueva versión**. Un formulario
  abierto conserva sus datos y sigue usando los módulos de su versión hasta recargar.
  La siguiente navegación usa la versión actual aunque queden otras pestañas abiertas.
- Para salir de una copia anterior que no se actualiza, abrí [Actualizar el mapa](https://mapainundacionespy.org/actualizar/)
  o [Actualizar la demo](https://demo.mapainundacionespy.org/demo/actualizar/). Esta página queda
  fuera de la caché de la aplicación y no borra los datos del navegador.
- Cada archivo se compara con su hash antes de guardarlo. Si falta alguno o llega
  uno de otra versión, no se guarda ninguno: el navegador sigue con la versión
  anterior y prueba otra vez en la próxima visita. Después de publicar,
  `verificar.mjs` compara todos los archivos de la lista. Lo único que acepta de más
  es el script de visitas que Cloudflare agrega a las páginas.
- Algunos antivirus agregan un script a las páginas en el camino, y su hash ya no
  coincide. Por eso `preparar.py` escribe la versión y la dirección al final de cada
  página (`<!-- mapa-… /contacto/ -->`), y con esa marca también se acepta. La marca
  evita mezclar versiones o páginas, pero no detecta otros cambios. Los demás
  archivos tienen que ser idénticos.
- Si algo en el camino cambia siempre uno de esos archivos, no se puede guardar
  ninguna versión nueva. Con tres intentos fallidos así, y más de un día después del
  primero, el navegador descarta los archivos de la copia anterior, incluso si
  queda otra pestaña abierta. La próxima visita viene de la red y vuelve a intentar.
  Mientras tanto no abre sin conexión. Los intentos sin conexión o con el servidor
  caído no cuentan.
- Para apagarlo, reemplazá el contenido de `cloudflare/sw.js` por el siguiente,
  quitá el registro en `preparar.py` y publicá. Cada navegador borra su copia la
  próxima vez que abre el sitio.

```js
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(claves => Promise.all(claves.map(c => caches.delete(c))))
    .then(() => self.registration.unregister())
));
```

`_headers` además deja Leaflet y las fuentes guardados por un año. Una versión
nueva de Leaflet va en otra carpeta y una fuente nueva necesita otro nombre.

## Datos que se actualizan sin volver a publicar

- `_redirects` dirige `/demo/gfs.json` y `/demo/gfs/*` a la rama `datos-gfs` del
  repositorio original y `/reportes.json` a los avisos de `main`. El navegador necesita
  acceso a `raw.githubusercontent.com`. Si cambia el repositorio, actualizá las tres rutas.
- Las dos demos usan el canal `demo` de Supabase. Antes de actualizar los
  clientes, aplicá [la migración de canales](PRODUCCION.md#preparar-supabase).
  Las sesiones anónimas se guardan por dominio.
  Para probar sin escribir en Supabase, abrí
  [la demo con ejemplos](https://demo.mapainundacionespy.org/?ejemplo).
- Las actualizaciones de avisos y grillas no ejecutan el despliegue.

## Electricidad

La pestaña **Luz** muestra los reportes de electricidad de
[Mapa de Emergencia](https://mapaemergencia.org/) (Guido Boselli y colaboradores,
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), que cubre el Gran Asunción.
Es de solo lectura: no tiene formulario y no usa Supabase.

- La pestaña aparece en `mapainundacionespy.org` y en `demo.mapainundacionespy.org`. En la demo
  se oculta en el modo de ejemplo. GitHub Pages no la muestra, porque necesita las rutas del Worker.
- El Worker responde `/api/luz/externa?horas=` (2, 6, 12 o 24), `/api/luz/barrios` y
  `/api/luz/historico` desde [`luz.mjs`](luz.mjs). Guarda una lectura de cada recurso en la
  caché de Cloudflare, por centro de datos: los reportes se renuevan cada 10 minutos, los
  barrios una vez por día y el histórico una vez por hora. Si la fuente falla, sigue con la
  última lectura buena hasta 15 minutos, 7 días y 2 horas, y después responde 503.
- La licencia pide dar el crédito. Está en el borde del mapa de **Luz**, en
  **Fuentes y criterios** y en cada globo. Mantenelo visible al cambiar la página.
- Los dos Workers responden esas rutas y cada sitio guarda sus propias lecturas. El navegador
  consulta solo a nuestro dominio: no hace pedidos a Mapa de Emergencia.
- Con **Luz** abierta, la página actualiza el resumen una vez por minuto. Cambiar
  de período inicia una lectura inmediata. Se comparte cualquier consulta del mismo
  período en curso. Solo se admite un reintento si la respuesta ya llega vencida.
  El plan gratuito da
  100.000 llamadas por día entre los dos Workers, y `/api/reportes` y `/api/contacto` usan el
  mismo cupo. Revisá el uso en Cloudflare si las visitas crecen mucho.
- `ahora` es la hora de la respuesta del Worker y `consulta` la de la lectura
  de la fuente. Las zonas vencen en pantalla sin pedir otro resumen. Hasta la
  próxima lectura se muestran las zonas vigentes y se avisa si la vista es parcial.
  `barrios_hasta` y `recientes_hasta` indican cuándo se deja de conocer cada
  agregado. Si vencen los barrios, se usa la grilla de zonas. Una celda mixta
  vencida puede conservar reportes sueltos con un plazo propio. Si la respuesta
  llega con plazos vencidos, se vuelve a consultar una sola vez. Si vence el total
  reciente, se oculta. El gris solo indica menos de tres reportes cuando hay
  una lectura que lo confirma.
- Límite conocido: el plan gratuito da unos 10 ms de proceso por pedido. Alcanza para los
  cientos de reportes por día de una semana tranquila. Con varios miles en 24 horas, la
  lectura puede pasar ese límite y la página avisa que no pudo cargar los reportes.
- Si faltan los polígonos de todos los barrios con reportes, se muestra la grilla de zonas
  de unos 500 m. Si solo faltan algunos, se conserva el resto y se indica cuántos reportes
  no se pudieron ubicar. El histórico no muestra porcentajes en los días sin participantes.

Además de `pruebas/luz.test.mjs` y `pruebas/worker-luz.test.mjs`, se puede ejecutar
`playwright-cli run-code --filename pruebas/luz.playwright.js` en una sesión limpia con
cualquiera de los dos Workers locales en el puerto 8787. La prueba usa datos ficticios.
La vista local
tampoco muestra la pestaña con `127.0.0.1`. Para verla, abrí Chromium con
`--host-resolver-rules="MAP demo.mapainundacionespy.org 127.0.0.1"` y
`--unsafely-treat-insecure-origin-as-secure=http://demo.mapainundacionespy.org:8787`
y entrá a `http://demo.mapainundacionespy.org:8787/demo/#luz`. Para la versión de producción,
usá `mapainundacionespy.org` en los dos argumentos y entrá a `http://mapainundacionespy.org:8787/#luz`.

## Verificación de envíos

Al abrir **Reportar**, la demo carga Turnstile en modo administrado.
El widget admite `demo.mapainundacionespy.org` y `sebasf016rd.github.io`.
Ambos sitios envían los reportes a `https://demo.mapainundacionespy.org/api/reportes`.
El Worker valida el token con Siteverify, comprueba el dominio, la acción y
el ID del reporte y usa la sesión del autor para insertar una sola fila.
La foto se sube después al almacenamiento privado con los permisos del autor.
Las consultas del mapa y el modo de ejemplo no necesitan Turnstile.

Para mantener la instalación existente, conservá estos valores fuera del repositorio.

- En el Worker, `TURNSTILE_SECRET` es la clave privada del widget de
  [Turnstile](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).
  La clave de sitio pública está en `demo/comunidad/config.js`.
- `REPORTES_CLAVE` es un secreto independiente generado con 32 bytes aleatorios.
  En Supabase Vault, `reportes_worker_sha256` guarda únicamente el hash
  SHA-256 del texto UTF-8 de esa clave en hexadecimal minúsculo, sin salto de línea.
  No se necesita la clave de servicio de Supabase.
- La migración `verificar_envios` requiere las tablas de reportes existentes y
  el hash en Vault. Activala después de comprobar el Worker y los dos formularios.
  El disparador bloquea los envíos directos incluso si se omite la interfaz.
  Si volvés a una versión anterior a Turnstile, esos formularios no podrán enviar.

Las pruebas de `pruebas/worker.test.mjs` simulan los servicios externos.
Para probar el disparador en una base descartable con las tablas de reportes,
ejecutá una transacción con el hash de `solo-prueba` en Vault, la migración
`verificar_envios` y `pruebas/verificar_envios.sql`. Terminá con `rollback`.
Nunca uses la clave de prueba en la instalación pública.
