// Guarda la aplicación en el navegador: la segunda visita abre sin esperar a la red, y también sin conexión.
// preparar.py completa VERSION y ARCHIVOS con lo que publica. Todo lo demás (avisos, reportes vecinales,
// pronóstico y teselas) no pasa por acá: se pide siempre a la red, como antes.
const VERSION = '__VERSION__';
const ARCHIVOS = __ARCHIVOS__;
const CACHE = 'mapa-' + VERSION;
const guardados = new Set(ARCHIVOS);

// Se guarda todo o nada: una copia a medias mezclaría archivos de dos versiones.
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(cache => Promise.all(ARCHIVOS.map(async ruta => {
    const r = await fetch(ruta, {cache: 'no-cache'});
    if (!r.ok || r.redirected) throw new Error('No se pudo guardar ' + ruta);
    await cache.put(ruta, r);
  }))).catch(async error => {
    await caches.delete(CACHE);
    throw error;
  })
));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(claves => Promise.all(
    claves.filter(c => c.startsWith('mapa-') && c !== CACHE).map(c => caches.delete(c))
  ))
));

// La página pide el cambio de versión cuando todavía nadie la tocó (ver sw-registro.js).
self.addEventListener('message', e => {
  if (e.data === 'activar') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !guardados.has(url.pathname)) return;
  // La revisión tiene una sesión con permisos y un script del mapa podría cambiar esta copia: sus archivos
  // vienen siempre del servidor.
  if (e.request.referrer && new URL(e.request.referrer).pathname.includes('/revision/')) return;
  // Si el navegador borró la copia, se sigue por la red.
  e.respondWith(caches.open(CACHE).then(cache => cache.match(url.pathname, {ignoreVary: true})).then(r => r || fetch(e.request)));
});
