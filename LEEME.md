# Mapa de zonas inundables: cómo publicarlo

Carpeta: `index.html` (la web) + un GeoJSON por ciudad, todos en la misma carpeta (sin subcarpetas) (EPSG:4326, campo `riesgo` = alto/medio/bajo).
La configuración está arriba del script en `index.html` (bloque `CFG`): nombre del campo de riesgo, colores, código del contador.

## 1. Publicar gratis (Netlify Drop, ~2 minutos)
1. Entrá a https://app.netlify.com/drop y creá una cuenta gratis.
2. Arrastrá la carpeta `mapa-inundaciones` entera a la página.
3. Te da un enlace tipo `https://xxxx.netlify.app`. En *Site configuration > Change site name* podés ponerle un nombre como `mapa-inundaciones-py`.
4. Para actualizar: *Deploys* > arrastrá de nuevo la carpeta.

## 2. Contador de visitas (GoatCounter, gratis)
1. Registrate en https://www.goatcounter.com/signup y elegí un código, ej. `mapainundaciones`.
2. En *Settings*, activá **"Allow adding visitor counts on your website"** para que el contador se vea en la web.
3. En `index.html` poné `goatcounter: "mapainundaciones"` y volvé a subir la carpeta.
4. Las estadísticas completas (visitas por día, celular/PC, de dónde vienen, ej. Instagram) las ves en `https://mapainundaciones.goatcounter.com`.

## 3. Comentar "mapa" en el reel → enviar el enlace por DM
Requisito: cuenta de Instagram **profesional** (Creador o Empresa), con *Configuración > Mensajes > Herramientas conectadas: permitir acceso a mensajes* activado.
1. Creá cuenta en https://manychat.com y conectá tu Instagram.
2. *Automation > Templates* (o *Quick Automation*) > **"Auto-DM links from comments"**.
3. Post o reel: elegí el reel específico (o "cualquier publicación").
4. Palabra clave: `mapa` (agregá variantes: `Mapa`, `MAPA`).
5. Respuesta pública opcional al comentario: "¡Te lo mandé por DM! 📩".
6. Mensaje DM: texto corto + botón con el enlace de Netlify.
7. Activá la automatización y probala comentando "mapa" desde otra cuenta.

Ojo con el límite: el plan gratis de ManyChat ahora se informa en **25 contactos activos por mes** (antes eran 1.000; verificá en tu cuenta en *Settings > Billing*). Si el reel se viraliza vas a necesitar el plan Pro (~USD 15/mes) o, como respaldo gratis, poner el enlace en la bio y en un comentario fijado.

## 4. Agregar otra ciudad
1. Generá el .tif de la ciudad con la misma escala de valores (0 = alto, 1 = medio, 2 = bajo; 3 a 5 no se muestran).
2. Pasáselo a Claude: lo convierte a `<ciudad>.geojson` (en la misma carpeta que index.html).
3. En `index.html`, dentro de `ciudades:`, se agrega una línea, ej.
   `{nombre: "Coronel Bogado", archivo: "coronel-bogado.geojson"},`
4. En Netlify: *Deploys* > arrastrá de nuevo la carpeta completa. El enlace sigue siendo el mismo.
