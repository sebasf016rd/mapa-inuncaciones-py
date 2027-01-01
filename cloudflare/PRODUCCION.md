# Publicar el mapa de producción

El paquete de producción abre el mapa en `/`. La versión de GitHub Pages
conserva su portada. Cloudflare administra el dominio personalizado del Worker
`mapa-inundaciones` por separado. El flujo automático de GitHub solo publica
la demo. Los comandos de prueba no publican el mapa.

El sitio principal incluye [¿Puedo llegar?](https://mapainundacionespy.org/#llegar)
y la [tendencia de los ríos](https://mapainundacionespy.org/crecidas/#tendencia).
El verificador comprueba las calles, la licencia y los recursos del gráfico en ambos sitios.
Las [lecturas de las reglas](../herramientas/CRECIDAS.md) se publican en la rama
`datos-rios` sin desplegar el Worker ni tocar la simulación.

## Verificar AdSense sin mostrar anuncios

Para esta entrega, usá el cambio preparado sobre la versión que corre en
producción. Comprobá que se conserva la revisión privada de reportes.
El checkout de `main` que no incluye esa página no sirve para reemplazarla.

El armado de producción lee el identificador público de `preparar.py`.
Inserta una sola etiqueta de verificación en la cabecera de la portada
y genera `/ads.txt` para la cuenta directa del titular. La etiqueta lleva
el prefijo `ca-pub-` y el archivo lleva `pub-`. El navegador no guarda
`ads.txt` en la caché de la aplicación. Ninguna de las dos demos lleva
el identificador ni el archivo.

1. Conservá `ADS_ENABLED = False`. Es un bloqueo de compilación. Cambiarlo
   por sí solo detiene el armado. La verificación no requiere scripts,
   permisos de red de Google, cookies de publicidad ni espacios vacíos.
2. Después de una publicación autorizada, ejecutá la comprobación de
   producción de abajo. Verificá que `/ads.txt` responda 200 como texto
   plano, que la etiqueta aparezca en el HTML servido y que se pueda
   entrar a `/acerca/` y `/privacidad/` desde la portada.
3. En [AdSense](https://support.google.com/adsense/answer/7584263?hl=es),
   abrí **Sitios**, elegí **mapainundacionespy.org** y **Etiqueta meta**,
   luego **Verificar** y **Solicitar revisión**. Mantené los anuncios
   automáticos desactivados. La aprobación del sitio no activa anuncios
   en esta versión.

### Antes de una futura activación

- Confirmá que el sitio está aprobado, quién gestiona los datos, los
  plazos de conservación y la política de privacidad. Prepará los
  [mensajes de consentimiento](https://support.google.com/adsense/answer/11546682?hl=es)
  y una plataforma certificada cuando corresponda. El permiso de GPS solo
  autoriza esa lectura. No habilita anuncios ni personalización.
- La capa Satélite consulta World Imagery y World Boundaries and Places.
  No hay constancia en el repositorio de que la licencia cubra un sitio
  con publicidad. Verificá los [términos de Esri](https://www.esri.com/en-us/legal/terms/web-site-service)
  para ambas capas o retiralas antes de monetizar.
- Creá los bloques manuales con sus propios identificadores. Evaluá
  primero Acerca del mapa. En Mapa y Pronóstico, revisá el contenido,
  el espacio y la separación de controles antes de decidir. Dejá Avisos,
  Reportar, Contacto, Privacidad y la revisión privada sin anuncios.
  No recargues bloques al mover el mapa ni al avanzar el pronóstico.
- En una entrega separada, implementá la [CSP estricta de Google](https://support.google.com/adsense/answer/16283098?hl=es)
  solo en las páginas autorizadas. Usá un nonce nuevo por respuesta y evitá
  su reutilización desde la caché. Probá con anuncios simulados y comprobá
  que rechazar el consentimiento conserve el mapa sin espacios ni pedidos
  publicitarios. La publicación de anuncios requiere autorización aparte.

## Probar la versión local

Usá los [requisitos de la demo](README.md#probar-y-publicar). Desde la raíz del
repositorio, ejecutá el servidor en el puerto 8787.

```sh
npm ci --prefix cloudflare --ignore-scripts
node cloudflare/node_modules/wrangler/bin/wrangler.js dev --local --config wrangler.produccion.jsonc --port 8787
```

Wrangler ejecuta `python cloudflare/preparar.py --produccion` y sirve
`cloudflare/dist-produccion/`. La demo usa `cloudflare/dist/`.
Con el servidor abierto, comprobá las rutas, los permisos de origen,
las teselas, los avisos de medios y el pronóstico.

```sh
node cloudflare/verificar.mjs --produccion
node --test pruebas/worker.test.mjs pruebas/agrupar.test.mjs pruebas/pronostico.test.mjs pruebas/sw.test.mjs pruebas/contacto.test.mjs pruebas/revision.test.mjs
python -m unittest pruebas.test_preparar
```

Para probar el formulario sin enviar datos a terceros, usá Playwright CLI
con Chrome en una sesión nueva. La prueba simula Turnstile y Supabase.
El primer envío falla. El segundo debe aparecer tanto en **Avisos**,
en la sección **Vecinales**, como en el mapa, incluso si los medios fallan.

```sh
playwright-cli -s=mapa-prod open about:blank --browser chrome
playwright-cli -s=mapa-prod resize 320 568
playwright-cli -s=mapa-prod run-code --filename pruebas/produccion.playwright.js
playwright-cli -s=mapa-prod close
```

El origen local no puede enviar reportes reales. En producción, `?ejemplo`
no activa ninguna simulación. Para practicar, usá [la demo con ejemplos](https://demo.mapainundacionespy.org/?ejemplo).

## Preparar Supabase

1. Revisá el historial del proyecto antes de publicar cambios en las dos demos.
   El proyecto existente ya tiene `reportes_vecinales`, `mostrar_sin_verificar`
   y `verificar_envios`. Las dos primeras figuran en Supabase con las versiones
   `20261217034150` y `20261217034553`. Evitá volver a aplicar esas migraciones
   si encontrás copias locales con otra fecha.
2. El proyecto actual ya tiene [separar_canales](../supabase/migrations/20261217151056_separar_canales.sql).
   Los registros anteriores quedan en `demo`. El Worker anterior puede seguir
   enviando al mismo canal.
3. Antes de subir código a `main`, ejecutá `node cloudflare/verificar-base.mjs`.
   La consulta comprueba el filtro con la clave pública sin descargar reportes.
   El flujo de Cloudflare detiene la publicación si falla. GitHub Pages
   se publica por separado y no tiene esa protección.
   El [flujo del pronóstico](../.github/workflows/pronostico.yml) repite
   la consulta cada seis horas. Si falla, revisá **Comprobar el canal de
   reportes en Supabase** en Actions. El pronóstico se actualiza por separado.
4. Actualizá los dos clientes de la demo antes de habilitar envíos de producción.
   Ambos deben consultar `canal=eq.demo`. El sitio principal usa
   `canal=eq.produccion`. Los dos conjuntos de datos se pueden consultar
   públicamente. Solo el Worker puede elegir el canal de un envío.
   La descripción, la foto y el autor se mantienen privados.
5. Generá una clave nueva para `REPORTES_CLAVE` del Worker de producción.
   Usá 32 bytes aleatorios. Guardá en Vault el hash SHA-256 del texto UTF-8,
   sin salto de línea, en hexadecimal minúsculo con el nombre
   `reportes_produccion_sha256`. Conservá `reportes_worker_sha256` para la demo.
   Si los hashes coinciden o falta el de producción, se bloquean los envíos
   de producción.

Para probar la separación, usá una base descartable con las tablas de reportes.
La [prueba SQL](../pruebas/separar_canales.sql) necesita una transacción y
una tabla de prueba en lugar de Vault. Nunca la ejecutes en el proyecto en uso.

## Revisar los reportes vecinales

Para habilitar refugios y donaciones, aplicá las [migraciones de ayuda](../supabase/ayuda-demo.md)
antes de publicar el Worker. Las pestañas de ayuda muestran el mapa público al entrar.
Con **Ver pruebas** se revisa la demo en el mismo sitio privado. Cada envío y cada
decisión se limitan al canal correspondiente.

La página privada <https://mapainundacionespy.org/revision/> muestra los reportes
de las últimas 48 horas con su texto y su foto. Cada reporte se puede verificar,
rechazar o volver a pendiente. Un reporte rechazado sale del mapa público.
Después de cada decisión se vuelve a consultar la lista, incluso si se perdió
la respuesta. Si no se pudo confirmar, tocá Actualizar antes de volver a decidir.
Si dos revisores vieron la misma versión, la base solo guarda la primera decisión.
El segundo ve un aviso y el estado actual. Para corregirlo, debe abrir la lista
correspondiente y decidir de nuevo. Volver a pendiente también cambia la versión.
Ninguna página pública la enlaza y la demo no la incluye. Escribí la contraseña únicamente
en `mapainundacionespy.org`.

Para usarla hacen falta una cuenta y el permiso de revisor. Ese permiso no incluye
los mensajes de Contacto ni el panel de Supabase.

1. Aplicá [revisar_reportes](../supabase/migrations/20261219171006_revisar_reportes.sql)
   y después [version_revision](../supabase/migrations/20261223230203_version_revision.sql)
   antes de publicar el código. Aplicá cada migración en una sola transacción y omití las que
   ya figuren en el historial. Las pestañas antiguas no pueden guardar decisiones sin versión.
   Recargá la página de revisión después de publicar. `verificar.mjs` comprueba la nueva firma.
2. En **Authentication**, **Users**, elegí **Add user** y **Create new user**. Escribí el
   correo, una contraseña larga que no se use en otro sitio y dejá marcado **Auto Confirm User**.
   Si el panel avisa que el correo ya existe, no sigas: cualquiera puede registrar un correo ajeno.
   Borrá esa cuenta y creala de nuevo.
3. Copiá el **UID** de la cuenta que creaste.
4. En el editor SQL, dale el permiso a ese UID.

   ```sql
   insert into privado_reportes.revisores values ('UID_DE_LA_CUENTA');
   ```

Para quitar el permiso, borrá la fila de `privado_reportes.revisores` o la cuenta.
El cambio vale desde el siguiente pedido, aunque la persona tenga la página abierta.
La sesión se guarda solo en la pestaña. Las columnas `revisado` y `revisado_por` de
`reportes_vecinales` indican cuándo se cambió un reporte por última vez y qué cuenta lo hizo.
La [prueba de permisos](../pruebas/revisar_reportes.sql) usa la misma base
descartable que la prueba de separación.

La página comparte el dominio con el mapa, así que un script que lograra ejecutarse en el mapa
es su mayor riesgo. Por eso `preparar.py` le arma copias propias de Leaflet, de los estilos y de
`config.js` y `zonas.js` dentro de `/revision/`, que `sw.js` no guarda ni sirve. Abrila en una
pestaña aparte del mapa. Antes de sumar publicidad o código de terceros al mapa, mudala a un
dominio propio.

## Leer los mensajes de Contacto

Abrí **Table Editor** en el panel de Supabase y elegí `mensajes_contacto`.
Filtrá por `canal = produccion` para ver los mensajes del sitio principal
o por `canal = demo` para ver los de las dos demos. Ordená por `creado`
de más reciente a más antiguo. Para responder, usá la dirección de la
columna `correo`.

## Avisos por correo

Cuando Supabase guarda un mensaje del sitio principal, el Worker envía un
aviso desde `contacto@avisos.mapainundacionespy.org`. Incluye el motivo, el
correo del visitante, el mensaje completo y un enlace a la bandeja privada.
Los reportes de inundaciones y las demos no generan avisos.

Usá **Responder** en tu correo. El campo `Reply-To` apunta a la dirección
que escribió el visitante. Revisala antes de compartir datos privados.
El formulario comprueba el formato de la dirección, pero no verifica quién
es el titular.

Para cambiar quién recibe los avisos, verificá primero la dirección nueva
en **Email Service** de Cloudflare. En el Worker `mapa-inundaciones`, editá
el secreto `CONTACTO_DESTINOS` y publicá el cambio. Reemplazá el valor anterior
con la nueva dirección o una lista de direcciones separadas por comas. No
guardes las direcciones en Git ni en la configuración de la demo.

Si falla el correo, el mensaje sigue disponible en la bandeja. El Worker
no reenvía el aviso automáticamente.

Si alguien envía otra vez el mismo mensaje porque no vio la confirmación, la base
no lo guarda de nuevo: el formulario repite el ID mientras la página siga abierta,
y el Worker arma con él y con el texto el que se guarda. Si recarga la página y lo
escribe otra vez, es un mensaje nuevo. El aviso se manda solo a quien no lo recibió.
Puede llegar dos veces si el segundo envío entra por otro centro de datos de
Cloudflare, mientras el primer aviso todavía se está enviando o si la caché
ya eliminó la marca del envío (dura como máximo 24 horas).

## Configurar el formulario de contacto

Antes de publicar el formulario por primera vez, aplicá la
[migración de contacto](../supabase/migrations/20261218001924_mensajes_contacto.sql)
después de `separar_canales`. El formulario usa las
claves existentes del Worker y una acción distinta de Turnstile (`contacto`).
Cada cuenta puede enviar hasta tres mensajes por hora en cada canal.
La base revisa ese límite antes que el ID. Al reintentar el tercero responde
`limite_horario` aunque ya lo tenga, y el formulario avisa que pudo haber llegado.
Los visitantes no pueden leer la bandeja. La [prueba de permisos](../pruebas/contacto.sql)
usa la misma base descartable que la prueba de separación.

## Configurar Cloudflare para el lanzamiento

1. Autorizá `mapainundacionespy.org` en el [widget de Turnstile](https://developers.cloudflare.com/turnstile/additional-configuration/hostname-management/).
   Conservá el acceso de GitHub Pages. El Worker comprueba el dominio exacto
   de cada [verificación](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).
2. Configurá `TURNSTILE_SECRET` y la nueva `REPORTES_CLAVE` en el Worker
   `mapa-inundaciones`. Mantené `CANAL=produccion` en la configuración.
   No reutilices el token de despliegue de la demo ni publiques secretos en Git.
3. Habilitá el envío desde `avisos.mapainundacionespy.org` en **Email Service**.
   Confirmá que los registros DNS estén listos, verificá el destinatario y
   configurá el secreto `CONTACTO_DESTINOS` solo en producción.
4. Para el primer lanzamiento, asociá el dominio principal al Worker de producción.
   Verificá la publicación con `node cloudflare/verificar.mjs --produccion https://mapainundacionespy.org`.
   El dominio `www` queda fuera de esta configuración.

## Publicar otra versión

Desde el commit aprobado, usá credenciales limitadas al Worker de producción.
Subí primero la versión. Confirmá el identificador antes de desplegarla.
Reemplazá `VERSION_ID` por el identificador que devolvió el primer comando de Wrangler.
Etiquetá la versión con el commit. El Worker devuelve la etiqueta en `X-Version-Mapa`
y la verificación final espera hasta que el sitio responda con ella.

```sh
etiqueta="prod-$(git rev-parse --short=12 HEAD)"
node cloudflare/verificar-base.mjs
node cloudflare/node_modules/wrangler/bin/wrangler.js versions upload --config wrangler.produccion.jsonc --tag "$etiqueta" --message "$(git rev-parse HEAD)"
node cloudflare/node_modules/wrangler/bin/wrangler.js versions deploy VERSION_ID@100% --config wrangler.produccion.jsonc
node cloudflare/verificar.mjs --produccion https://mapainundacionespy.org "$etiqueta"
```

Si falla la versión, volvé a desplegar el identificador de la última versión
que funcionaba. Conservá la migración de canales y los secretos.
