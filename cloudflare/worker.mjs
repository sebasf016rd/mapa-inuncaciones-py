import { accion, clavePublica, sitio, supabaseURL } from '../demo/comunidad/config.js';
import { incidentes, vias } from '../demo/comunidad/zonas.js';
import { luz } from './luz.mjs';

const origenesPorCanal = new Map([
  ['demo', new Set([sitio, 'https://sebasf016rd.github.io'])],
  ['produccion', new Set(['https://mapainundacionespy.org'])]
]);
const motivosContacto = new Map([
  ['consulta', 'Consulta general'], ['correccion', 'Corrección de datos'], ['publicidad', 'Publicidad']
]);
const bandeja = 'https://supabase.com/dashboard/project/ednqlbtpltyflissutgn/editor/17706';
const verificar = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const email = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;
const rutas = new Map([
  ['/api/reportes', {
    accion, tabla: 'reportes_vecinales', preparar: prepararReporte, invalido: 'reporte_invalido',
    limites: ['zona_repetida', 'limite_horario'], evento: 'fallo_servicio_reportes'
  }],
  ['/api/contacto', {
    accion: 'contacto', tabla: 'mensajes_contacto', preparar: prepararContacto, invalido: 'contacto_invalido',
    limites: ['limite_horario'], repetible: true
  }]
]);

function prepararReporte({id, fila, columna, incidente, via, origen, descripcion}) {
  if (!Number.isInteger(fila) || fila < -22400 || fila > -15200 ||
      !Number.isInteger(columna) || columna < -47250 || columna > -40500 ||
      !['gps', 'manual'].includes(origen) ||
      typeof incidente !== 'string' || !Object.hasOwn(incidentes, incidente) ||
      typeof via !== 'string' || !Object.hasOwn(vias, via) ||
      (descripcion !== null && (typeof descripcion !== 'string' || descripcion.includes('\0') || [...descripcion].length > 400)))
    return null;
  return {id, fila, columna, incidente, via, origen, descripcion};
}

function correoValido(correo) {
  return typeof correo === 'string' && correo.length <= 254 && correo.indexOf('@') <= 64 && email.test(correo);
}

function prepararContacto({id, correo, motivo, mensaje}) {
  if (!correoValido(correo) || !motivosContacto.has(motivo) || typeof mensaje !== 'string')
    return null;
  mensaje = mensaje.trim();
  if (!mensaje || [...mensaje].length > 1200 || mensaje.includes('\0')) return null;
  return {id, correo, motivo, mensaje};
}

function falloAviso() {
  console.error({evento: 'fallo_aviso_contacto'});
}

function escaparHTML(texto) {
  return texto.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function avisarContacto(env, {correo, motivo, mensaje}) {
  if (typeof env.EMAIL?.send !== 'function' || typeof env.CONTACTO_DESTINOS !== 'string') return;
  const destinos = new Set(env.CONTACTO_DESTINOS.split(',').map(c => c.trim())
    .filter(correoValido).map(c => c.toLowerCase()));
  if (!destinos.size) return;

  const subject = 'Nuevo mensaje de contacto · Sitio principal';
  const etiqueta = motivosContacto.get(motivo);
  const text = `${subject}\n\nCorreo: ${correo}\nMotivo: ${etiqueta}\n\nMensaje:\n${mensaje}\n\n` +
    `Abrir la bandeja en Supabase: ${bandeja}`;
  const html = `<p>${subject}</p><p><strong>Correo:</strong> ${escaparHTML(correo)}<br>` +
    `<strong>Motivo:</strong> ${escaparHTML(etiqueta)}</p>` +
    `<p><strong>Mensaje:</strong><br>${escaparHTML(mensaje).replace(/\r\n?|\n/g, '<br>')}</p>` +
    `<p><a href="${bandeja}">Abrir la bandeja en Supabase</a></p>`;
  return Promise.all([...destinos].map(async to => {
    try {
      await env.EMAIL.send({
        from: {email: 'contacto@avisos.mapainundacionespy.org', name: 'Mapa de inundaciones'},
        to, replyTo: correo, subject, text, html
      });
    } catch {
      falloAviso();
    }
  }));
}

const MAX_CUERPO = 8192;

async function leerCuerpo(request) {
  const largo = request.headers.get('Content-Length');
  if (largo !== null && (!/^\d+$/.test(largo.trim()) || Number(largo) > MAX_CUERPO)) return { grande: true };
  if (!request.body) return { datos: null };
  const lector = request.body.getReader();
  const partes = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_CUERPO) {
        await lector.cancel().catch(() => {});
        return { grande: true };
      }
      partes.push(value);
    }
  } finally {
    lector.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let pos = 0;
  for (const parte of partes) { bytes.set(parte, pos); pos += parte.byteLength; }
  try {
    return { datos: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { datos: null };
  }
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const { CANAL: canal = 'demo' } = env;
    if (pathname.startsWith('/api/luz/')) return luz(request, ctx);
    const ruta = rutas.get(pathname);
    if (!ruta) return new Response(null, {status: 404, headers: {'X-Content-Type-Options': 'nosniff'}});
    const origenes = origenesPorCanal.get(canal);
    if (!origenes) return new Response(null, {status: 503, headers: {'X-Content-Type-Options': 'nosniff'}});
    const origen = request.headers.get('Origin');
    if (!origenes.has(origen)) return new Response(null, {status: 403, headers: {'X-Content-Type-Options': 'nosniff'}});
    const headers = {
      'Access-Control-Allow-Origin': origen,
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'authorization, content-type',
      'X-Content-Type-Options': 'nosniff',
      'X-Version-Mapa': env.CF_VERSION_METADATA?.tag || 'local',
      'Vary': 'Origin',
      'Cache-Control': 'no-store'
    };
    const error = (status, message) => Response.json({message}, {status, headers});
    if (request.method === 'OPTIONS') {
      return new Response(null, {status: 204, headers: {...headers, 'Access-Control-Max-Age': '600'}});
    }
    if (request.method !== 'POST') return error(405, 'metodo_invalido');
    const sesion = request.headers.get('Authorization');
    if (!/^Bearer [\w.-]+$/.test(sesion || '')) return error(401, 'sin_sesion');
    if (!env.TURNSTILE_SECRET || !env.REPORTES_CLAVE) return error(503, 'verificacion_no_disponible');
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
      return error(415, 'formato_invalido');
    const leido = await leerCuerpo(request);
    if (leido.grande) return error(413, 'tamano_invalido');
    const datos = leido.datos;
    if (typeof datos?.id !== 'string' || !uuid.test(datos.id)) return error(400, ruta.invalido);
    const registro = ruta.preparar(datos);
    if (!registro) return error(400, ruta.invalido);
    const { id, respuesta } = datos;
    let repetido = false;
    if (typeof respuesta !== 'string' || !respuesta || respuesta.length > 2048)
      return error(403, 'verificacion_invalida');
    const ip = request.headers.get('CF-Connecting-IP')?.trim();
    if (ip && typeof env.LIMITE_IP?.limit === 'function') {
      try {
        const { success } = await env.LIMITE_IP.limit({ key: `${canal}:${ruta.accion}:${ip}` });
        if (!success) return error(429, 'limite_horario');
      } catch {
        // Si el límite perimetral falla, siguen vigentes Turnstile y el límite en Supabase.
      }
    }
    try {
      const consulta = new URLSearchParams({secret: env.TURNSTILE_SECRET, response: respuesta});
      if (ip) consulta.set('remoteip', ip);
      const r = await fetch(verificar, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
        body: consulta
      });
      if (!r.ok) return error(503, 'verificacion_no_disponible');
      const prueba = await r.json();
      if (prueba['error-codes']?.some(c => ['invalid-input-secret', 'missing-input-secret', 'internal-error'].includes(c)))
        return error(503, 'verificacion_no_disponible');
      // El mismo token sólo puede corresponder a un ID, incluso en envíos simultáneos.
      if (prueba.success !== true || prueba.action !== ruta.accion ||
          prueba.hostname !== new URL(origen).hostname || prueba.cdata !== id)
        return error(403, 'verificacion_invalida');

      // Supabase valida el JWT del usuario y mantiene las políticas y límites existentes.
      const guardado = await fetch(supabaseURL + '/rest/v1/' + ruta.tabla, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal',
          Authorization: sesion, apikey: clavePublica,
          'X-Canal-Mapa': canal, 'X-Verificacion-Mapa': env.REPORTES_CLAVE },
        body: JSON.stringify(registro)
      });
      if (!guardado.ok) {
        const {code, message} = await guardado.json().catch(() => ({}));
        if (ruta.limites.includes(message)) return error(429, message);
        // El ID ya está en la base: el mensaje había llegado y se perdió la respuesta. Reintentarlo no guarda otro.
        repetido = Boolean(ruta.repetible) && guardado.status === 409 && code === '23505';
        if (!repetido) return error(guardado.status === 401 ? 401 : 502, 'envio_fallido');
      }
    } catch {
      if (ruta.evento) console.error({ evento: ruta.evento });
      return error(503, 'envio_fallido');
    }

    if (canal === 'produccion' && ruta.accion === 'contacto') {
      try {
        // Al reintentar se avisa solo si la vez anterior no se llegó a avisar. La marca queda en la caché del centro de datos: si
        // el reintento entra por otro, el aviso puede llegar dos veces.
        const cache = globalThis.caches?.default, marca = new URL('/api/contacto/' + id, request.url).href;
        const avisado = repetido && await cache?.match(marca).catch(() => null);
        const aviso = !avisado && avisarContacto(env, registro);
        if (aviso) {
          const anotar = cache?.put(marca, new Response('avisado', {headers: {'Cache-Control': 'max-age=86400'}}));
          ctx.waitUntil(Promise.all([aviso, anotar?.catch(() => {})]));
        }
      } catch {
        falloAviso();
      }
    }
    return new Response(null, {status: 201, headers});
  }
};
