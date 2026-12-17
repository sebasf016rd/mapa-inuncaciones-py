import { accion, clavePublica, sitio, supabaseURL } from '../demo/comunidad/config.js';
import { incidentes, vias } from '../demo/comunidad/zonas.js';

const origenesPorCanal = new Map([
  ['demo', new Set([sitio, 'https://sebasf016rd.github.io'])],
  ['produccion', new Set(['https://mapainundacionespy.org'])]
]);
const verificar = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

// Sólo una celda por verificación. No reenviar campos libres, autor ni revisión.
function validar(d) {
  return d && typeof d.id === 'string' && uuid.test(d.id) &&
    Number.isInteger(d.fila) && d.fila >= -22400 && d.fila <= -15200 &&
    Number.isInteger(d.columna) && d.columna >= -47250 && d.columna <= -40500 &&
    ['gps', 'manual'].includes(d.origen) &&
    typeof d.incidente === 'string' && Object.hasOwn(incidentes, d.incidente) &&
    typeof d.via === 'string' && Object.hasOwn(vias, d.via) &&
    (d.descripcion === null || (typeof d.descripcion === 'string' && d.descripcion.length <= 400));
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/api/reportes') return new Response(null, {status: 404});
    const { CANAL: canal = 'demo' } = env;
    const origenes = origenesPorCanal.get(canal);
    if (!origenes) return new Response(null, {status: 503});
    const origen = request.headers.get('Origin');
    if (!origenes.has(origen)) return new Response(null, {status: 403});
    const headers = {
      'Access-Control-Allow-Origin': origen,
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'authorization, content-type',
      'X-Version-Mapa': env.CF_VERSION_METADATA?.tag || 'local',
      'Vary': 'Origin',
      'Cache-Control': 'no-store'
    };
    const error = (status, message) => Response.json({message}, {status, headers});
    if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers});
    if (request.method !== 'POST') return error(405, 'metodo_invalido');
    const sesion = request.headers.get('Authorization');
    if (!/^Bearer [\w.-]+$/.test(sesion || '')) return error(401, 'sin_sesion');
    if (!env.TURNSTILE_SECRET || !env.REPORTES_CLAVE) return error(503, 'verificacion_no_disponible');
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json')
      return error(415, 'formato_invalido');
    if (!request.headers.has('Content-Length') || Number(request.headers.get('Content-Length')) > 8192)
      return error(413, 'tamano_invalido');
    const datos = await request.json().catch(() => null);
    if (!validar(datos)) return error(400, 'reporte_invalido');
    const { id, fila, columna, incidente, via, origen: tipo, descripcion, respuesta } = datos;
    if (typeof respuesta !== 'string' || !respuesta || respuesta.length > 2048)
      return error(403, 'verificacion_invalida');
    try {
      const r = await fetch(verificar, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
        body: new URLSearchParams({secret: env.TURNSTILE_SECRET, response: respuesta})
      });
      if (!r.ok) return error(503, 'verificacion_no_disponible');
      const prueba = await r.json();
      if (prueba['error-codes']?.some(c => ['invalid-input-secret', 'missing-input-secret', 'internal-error'].includes(c)))
        return error(503, 'verificacion_no_disponible');
      // El mismo token sólo puede corresponder a un ID, incluso en envíos simultáneos.
      if (prueba.success !== true || prueba.action !== accion ||
          prueba.hostname !== new URL(origen).hostname || prueba.cdata !== id)
        return error(403, 'verificacion_invalida');

      // Supabase valida el JWT del usuario y mantiene las políticas y límites existentes.
      const guardado = await fetch(supabaseURL + '/rest/v1/reportes_vecinales', {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal',
          Authorization: sesion, apikey: clavePublica,
          'X-Canal-Mapa': canal, 'X-Verificacion-Mapa': env.REPORTES_CLAVE },
        body: JSON.stringify({id, fila, columna, incidente, via, origen: tipo, descripcion})
      });
      if (guardado.ok) return new Response(null, {status: 201, headers});
      const {message} = await guardado.json().catch(() => ({}));
      if (['zona_repetida', 'limite_horario'].includes(message)) return error(429, message);
      return error(guardado.status === 401 ? 401 : 502, 'envio_fallido');
    } catch {
      console.error({ evento: 'fallo_servicio_reportes' });
      return error(503, 'envio_fallido');
    }
  }
};
