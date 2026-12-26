import {consultar, nombres, vigente} from './fuentes.mjs';

const MINUTO = 60000;
const headers = {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex',
  'Cross-Origin-Resource-Policy': 'same-origin'};

// Una petición por fuente. Una demora o una caída de un proveedor no bloquea los demás.
export async function atenderFuente(request, ctx, respaldo, cache = globalThis.caches?.default, ahora = Date.now()) {
  const url = new URL(request.url);
  const nombre = nombres.find(n => url.pathname === '/api/fuentes/' + n);
  if (!nombre || url.search) return new Response(null, {status: 404, headers});
  if (request.method !== 'GET') return new Response(null, {status: 405, headers: {...headers, Allow: 'GET'}});
  const origen = request.headers.get('Origin');
  if ((origen && origen !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site')
    return new Response(null, {status: 403, headers});

  const clave = url.origin + '/.cache/fuentes-v2/' + nombre;
  const copia = await cache?.match(clave).then(r => r?.json()).catch(() => null);
  const inicial = respaldo.fuentes[nombre];
  let grupo = vigente(copia?.grupo, ahora) ? copia.grupo : null;
  if (vigente(inicial, ahora) && (!grupo || inicial.consulta > grupo.consulta)) grupo = inicial;
  let intento = grupo?.consulta;
  const reciente = grupo && ahora - Date.parse(intento) < 15 * MINUTO;
  if (copia?.grupo.fallo && ahora - Date.parse(copia.intento) < MINUTO && (!grupo || grupo.fallo)) {
    intento = copia.intento;
    grupo ??= {fallo: true, consulta: null, items: []};
  } else if (!reciente || grupo.fallo) {
    grupo = await consultar(nombre, ahora, respaldo.citas, grupo);
    intento = new Date(ahora).toISOString();
    // Solo se guarda el resultado reducido. El reloj original se conserva incluso después de varios fallos.
    if (cache) ctx.waitUntil(cache.put(clave, Response.json({intento, grupo}, {
      headers: {'Cache-Control': 'public, max-age=86400'}
    })).catch(() => {}));
  }
  return Response.json({version: 1, fuente: nombre, intento, grupo}, {headers});
}
