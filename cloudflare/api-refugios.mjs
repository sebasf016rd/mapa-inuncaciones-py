import {API, leerLista} from '../demo/refugios/lista.js';

const headers = {'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex', 'Cross-Origin-Resource-Policy': 'same-origin'};
const MAX_BYTES = 1000000;

// Lee la planilla municipal y devuelve solo lo que muestra el mapa, sin los contactos de los funcionarios.
export async function atenderRefugios(request, ctx, cache = globalThis.caches?.default, ahora = Date.now()) {
  const url = new URL(request.url);
  if (url.search) return new Response(null, {status: 404, headers});
  if (request.method !== 'GET') return new Response(null, {status: 405, headers: {...headers, Allow: 'GET'}});
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') return new Response(null, {status: 403, headers});
  const clave = url.origin + '/.cache/refugios-v1';
  const responder = datos => Response.json(datos, {headers: {...headers, 'Cache-Control': 'no-store'}});
  const copia = await cache?.match(clave).then(r => r?.json()).catch(() => null);
  if (copia) return responder(copia);
  try {
    const r = await fetch(API, {redirect: 'manual', signal: AbortSignal.timeout(9000), headers: {Accept: 'text/csv',
      'User-Agent': 'MapaInundacionesPY/1.0 (+https://mapainundacionespy.org/acerca/)'}});
    if (r.status !== 200) throw new Error('Respuesta inesperada');
    const texto = await r.text();
    if (texto.length > MAX_BYTES) throw new Error('Respuesta demasiado grande');
    const {fecha, lista} = leerLista(texto, ahora);
    const datos = {fecha, lista: [...lista]};
    if (cache) ctx.waitUntil(cache.put(clave, Response.json(datos, {headers: {'Cache-Control': 'public, max-age=900'}})).catch(() => {}));
    return responder(datos);
  } catch {
    return new Response(null, {status: 502, headers: {...headers, 'Cache-Control': 'no-store'}});
  }
}
