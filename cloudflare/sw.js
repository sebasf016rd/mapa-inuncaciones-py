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

// Se guarda todo o nada: una copia a medias mezclaría archivos de dos versiones.
// En actualizaciones, los archivos con el mismo hash se copian de la caché anterior sin volver a bajarlos.
self.addEventListener('install', e => e.waitUntil((async () => {
  let prevCache = null, prevHashes = {};
  try {
    const claves = (await caches.keys()).filter(c => c.startsWith('mapa-') && c !== CACHE);
    for (let i = claves.length - 1; i >= 0; i--) {
      const c = await caches.open(claves[i]);
      const meta = await c.match(REGISTRO);
      if (meta) { prevCache = c; prevHashes = await meta.json(); break; }
    }
  } catch {}
  const cache = await caches.open(CACHE);
  try {
    await Promise.all(ARCHIVOS.map(async ruta => {
      if (prevCache && prevHashes[ruta] === HASHES[ruta]) {
        const existente = await prevCache.match(ruta, {ignoreVary: true});
        // Se comprueba el contenido, no solo el registro: una copia alterada no debe pasar de versión en versión.
        if (existente && await sha256(existente.clone()) === HASHES[ruta]) { await cache.put(ruta, existente); return; }
      }
      const r = await fetch(ruta, {cache: inmutable(ruta) ? 'default' : 'no-cache'});
      if (!r.ok || r.redirected) throw new Error('No se pudo guardar ' + ruta);
      await cache.put(ruta, r);
    }));
    await cache.put(REGISTRO, new Response(JSON.stringify(HASHES), {headers: {'Content-Type': 'application/json'}}));
  } catch (error) {
    await caches.delete(CACHE);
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
