// Guarda la aplicación en el navegador: la segunda visita abre sin esperar a la red, y también sin conexión.
// preparar.py completa VERSION, ARCHIVOS y HASHES con lo que publica. Todo lo demás (avisos, reportes vecinales,
// pronóstico y teselas) no pasa por acá: se pide siempre a la red o a su propia caché.
const VERSION = '__VERSION__';
const ARCHIVOS = __ARCHIVOS__;
const HASHES = __HASHES__;
const CACHE = 'mapa-' + VERSION;
const REGISTRO = '/__hashes__.json';
const guardados = new Set(ARCHIVOS);
const inmutable = ruta => ruta.startsWith('/vendor/leaflet-1.9.4/') || ruta.includes('/fuentes/');
const sha256 = async respuesta => Array.from(
  new Uint8Array(await crypto.subtle.digest('SHA-256', await respuesta.arrayBuffer())),
  b => b.toString(16).padStart(2, '0')).join('');

// Un archivo es de esta versión si coincide su hash. A una página le pueden agregar un script en el camino, como hacen algunos
// antivirus: ahí alcanza con la marca que le pone preparar.py al final, que dice qué versión es y qué página. No protege de otros
// cambios: solo evita guardar una página de otra versión, o una en el lugar de otra.
const esDeEstaVersion = async (ruta, r) => await sha256(r.clone()) === HASHES[ruta] ||
  (ruta.endsWith('/') && (await r.clone().text()).includes(`<!-- ${CACHE} ${ruta} -->`));

// Una copia vieja de un solo archivo rompería la página en cada visita. Se pide otra vez, sin cachés, y si sigue sin ser de esta
// versión no se instala nada: queda la anterior hasta el próximo intento.
async function bajar(ruta) {
  let otro = false;
  for (const cache of [inmutable(ruta) ? 'default' : 'no-cache', 'reload']) {
    const r = await fetch(ruta, {cache});
    otro = r.ok && !r.redirected;
    if (!otro) break;
    if (await esDeEstaVersion(ruta, r)) return r;
  }
  throw Object.assign(new Error('No se pudo guardar ' + ruta), {otro});
}

// Un antivirus o el filtro de una red pueden cambiar siempre el mismo archivo. Ahí no se podría guardar ninguna versión nueva, y esa
// persona vería la vieja para siempre. Si la instalación falla así varias veces y desde hace más de un día, se deja de usar la copia:
// la próxima visita viene de la red, y vuelve a intentar. Estar sin conexión, o con el servidor caído, no cuenta. La cuenta se borra al
// activar una versión, como las otras cachés.
const FALLAS = 'mapa-fallas', CUENTA = '/__fallas__.json', VECES = 3, UN_DIA = 24 * 3600000;
async function contarFalla() {
  const cache = await caches.open(FALLAS), antes = await cache.match(CUENTA), ahora = Date.now();
  const {veces, desde} = antes ? await antes.json() : {veces: 0, desde: ahora};
  const cuenta = {veces: veces + 1, desde: Math.min(desde, ahora)};
  await cache.put(CUENTA, new Response(JSON.stringify(cuenta), {headers: {'Content-Type': 'application/json'}}));
  if (cuenta.veces < VECES || ahora - cuenta.desde < UN_DIA) return;
  // Otra pestaña puede mantener vivo el registro y recuperarlo al volver a abrir el mapa.
  // Solo al abandonar la copia se retiran también sus archivos: aun ese registro usará la red.
  for (const clave of await caches.keys()) {
    if (clave.startsWith('mapa-') && clave !== FALLAS) await caches.delete(clave);
  }
  // No se espera: el navegador lo hace recién cuando termina esta instalación.
  self.registration.unregister().catch(() => {});
}

// Se guarda todo o nada: una copia a medias mezclaría archivos de dos versiones.
// En actualizaciones, los archivos con el mismo hash se copian de la caché anterior sin volver a bajarlos.
self.addEventListener('install', e => e.waitUntil((async () => {
  // Si solo cambió este archivo, la caché es la misma que usa la versión activa: se revisa y, si algo falla, no se borra.
  const enUso = await caches.has(CACHE);
  let prevCache = null, prevHashes = {}, propia = false;
  try {
    // Primero la propia. Después las otras, de la más nueva a la más vieja.
    const claves = (await caches.keys()).filter(c => c.startsWith('mapa-') && c !== CACHE).reverse();
    for (const clave of enUso ? [CACHE, ...claves] : claves) {
      const c = await caches.open(clave);
      const meta = await c.match(REGISTRO);
      if (meta) { prevCache = c; prevHashes = await meta.json(); propia = clave === CACHE; break; }
    }
  } catch {}
  const cache = await caches.open(CACHE);
  try {
    await Promise.all(ARCHIVOS.map(async ruta => {
      if (prevCache && prevHashes[ruta] === HASHES[ruta]) {
        const existente = await prevCache.match(ruta, {ignoreVary: true});
        // Se comprueba el contenido, no solo el registro: una copia alterada no debe pasar de versión en versión.
        if (existente && await sha256(existente.clone()) === HASHES[ruta]) return propia ? undefined : cache.put(ruta, existente);
      }
      await cache.put(ruta, await bajar(ruta));
    }));
    await cache.put(REGISTRO, new Response(JSON.stringify(HASHES), {headers: {'Content-Type': 'application/json'}}));
  } catch (error) {
    if (!enUso) await caches.delete(CACHE);
    if (error.otro) await contarFalla().catch(() => {});
    throw error;
  }
})()));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(claves => Promise.all(
    claves.filter(c => c.startsWith('mapa-') && c !== CACHE).map(c => caches.delete(c))
  ))
));

// La página pide el cambio de versión cuando todavía nadie la tocó (ver sw-registro.js).
// Si hay otra pestaña abierta, se espera a que se cierren para no mezclar módulos de dos versiones.
self.addEventListener('message', e => {
  if (e.data !== 'activar') return;
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(clientes => {
    if (clientes.length <= 1) return self.skipWaiting();
  }));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // La revisión tiene una sesión con permisos y un script del mapa podría cambiar esta copia: sus archivos
  // vienen siempre del servidor.
  if (e.request.referrer && new URL(e.request.referrer).pathname.includes('/revision/')) return;
  // Una carpeta pedida sin la barra final se redirige, como hace el servidor. Servirla en esa dirección
  // rompería sus enlaces relativos (contacto.js se buscaría en la carpeta de arriba).
  if (e.request.mode === 'navigate' && guardados.has(url.pathname + '/')) {
    url.pathname += '/';
    return e.respondWith(Response.redirect(url.href, 307));
  }
  if (!guardados.has(url.pathname)) return;
  // Si el navegador borró la copia, se sigue por la red.
  e.respondWith(caches.open(CACHE).then(cache => cache.match(url.pathname, {ignoreVary: true})).then(r => r || fetch(e.request)));
});
