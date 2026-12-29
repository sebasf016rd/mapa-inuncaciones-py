// Electricidad, solo lectura: reportes públicos de Mapa de Emergencia (CC BY 4.0).
// La caché de Cloudflare guarda una lectura de cada recurso por centro de datos,
// compartida entre todos los visitantes y períodos.
const MAPA = 'https://mapaemergencia.org/';
const API = 'https://whllvpsufbhwyethggkf.supabase.co/rest/v1/';
const MINUTO = 60000, HORA = 60 * MINUTO, DIA = 24 * HORA;
const PERIODOS = ['2', '6', '12', '24'], RECIENTE = 3 * HORA;
// Cada lectura trae hasta 20.000 reportes. Con más, el plan gratuito no alcanza a procesarlos.
const PAGINA = 1000, PAGINAS = 20;
const CREDITO = {
  fuente: MAPA, licencia: 'https://creativecommons.org/licenses/by/4.0/',
  atribucion: 'Mapa de Emergencia · Guido Boselli y colaboradores. Datos de electricidad agrupados.'
};
const FECHA = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/;

const iso = ms => new Date(ms).toISOString();
const codigo = v => typeof v === 'string' && /^[0-9]{7,8}$/.test(v);
const entero = (v, minimo, maximo) => Number.isInteger(v) && v >= minimo && v <= maximo;
const entre = (v, minimo, maximo) => typeof v === 'number' && v > minimo && v < maximo;
function invalido(motivo) { throw new Error(motivo); }

async function obtener(url, opciones = {}) {
  const r = await fetch(url, {redirect: 'manual', signal: AbortSignal.timeout(10000), ...opciones,
    headers: {'User-Agent': 'mapainundacionespy.org/1.0 (public electricity reports)', ...opciones.headers}});
  if (r.status !== 200 && !(r.status === 206 && url.startsWith(API + 'ultimos?'))) invalido('HTTP ' + r.status);
  return r;
}

async function claveMapa() {
  const config = await (await obtener(MAPA + 'config.js')).text();
  const clave = config.match(/SUPABASE_ANON_KEY\s*:\s*["']([^"']+)["']/);
  if (!clave || !config.includes(new URL(API).origin)) invalido('Configuración pública sin verificar');
  return clave[1];
}

// La vista pública ya elige el último estado de cada dispositivo en 24 h.
// No pedir device_id, comentarios ni fotos. De cada reporte queda solo su celda de 0,005° (≈500 m).
async function descargarFilas(fecha) {
  const apikey = await claveMapa();
  const consulta = new URLSearchParams({select: 'id,created_at,lat,lng,luz,barrio_id', order: 'id.desc',
    limit: PAGINA, created_at: 'gt.' + iso(fecha - DIA)});
  const filas = [];
  let ultimo = Infinity;
  for (let i = 0; i < PAGINAS; i++) {
    const pagina = await (await obtener(API + 'ultimos?' + consulta, {headers: {apikey}})).json();
    if (!Array.isArray(pagina)) invalido('Respuesta inesperada');
    for (const r of pagina) {
      if (!Number.isInteger(r.id) || r.id >= ultimo) invalido('Paginación inválida');
      ultimo = r.id;
      const hora = FECHA.test(r.created_at) ? Date.parse(r.created_at) : NaN;
      if (!(hora <= fecha + 2 * MINUTO) || typeof r.luz !== 'boolean' ||
          typeof r.lat !== 'number' || typeof r.lng !== 'number' ||
          !(r.lat >= -25.60 && r.lat <= -25.05 && r.lng >= -57.85 && r.lng <= -57.35) ||
          (r.barrio_id != null && !codigo(r.barrio_id)))
        invalido('Reporte fuera del formato o de Gran Asunción');
      filas.push([Math.floor(r.lat * 200), Math.floor(r.lng * 200), +r.luz, hora, r.barrio_id ?? null]);
    }
    if (pagina.length < PAGINA) return {filas};
    // El cursor evita contar dos veces una fila si entran reportes durante la descarga.
    consulta.set('id', 'lt.' + ultimo);
  }
  invalido('Demasiados reportes');
}

async function descargarBarrios() {
  // El sitio distribuye GeoJSON como una asignación. Se lee como datos, sin ejecutarlo.
  const texto = (await (await obtener(MAPA + 'barrios.js?v=ga1')).text()).trim();
  const { features } = JSON.parse(texto.replace(/^window\.BARRIOS=/, '').replace(/;$/, ''));
  const barrios = {};
  for (const { properties: p, geometry: g } of features) {
    if (!codigo(p.id) || Object.hasOwn(barrios, p.id) || g.type !== 'Polygon' || typeof p.nombre !== 'string' ||
        typeof p.ciudad !== 'string' || !g.coordinates.length) invalido('Barrio inválido');
    for (const anillo of g.coordinates) {
      if (anillo.length < 4 || anillo[0].join() !== anillo.at(-1).join() ||
          anillo.some(c => c.length !== 2 || !entre(c[0], -58, -57) || !entre(c[1], -26, -25)))
        invalido('Polígono inválido');
    }
    barrios[p.id] = {nombre: p.nombre, ciudad: p.ciudad, anillos: g.coordinates};
  }
  if (!features.length) invalido('Sin geometrías');
  return {barrios, cartografia: 'INE · Censo 2022, simplificado por Mapa de Emergencia'};
}

async function descargarHistorico() {
  // Igual que la app pública, la función se invoca sin argumentos. Al vencer su caché horaria
  // el servicio la recalcula y no admite una consulta GET.
  const filas = await (await obtener(API + 'rpc/historico', {method: 'POST', body: '{}',
    headers: {apikey: await claveMapa(), 'Content-Type': 'application/json'}})).json();
  const dias = new Map();
  for (const f of filas) {
    if (iso(Date.parse(f.d + 'T00:00:00Z')).slice(0, 10) !== f.d || dias.has(f.d) ||
        !entero(f.n, 0, 1e8) || !entero(f.luz, 0, 100)) invalido('Resumen diario inválido');
    const barrios = {};
    for (const [id, [n, sin]] of Object.entries(f.b)) {
      if (!codigo(id) || !entero(n, 3, f.n) || !entero(sin, 0, 100)) invalido('Resumen de barrio inválido');
      barrios[id] = {n, sin};
    }
    dias.set(f.d, {fecha: f.d, n: f.n, con: f.luz, barrios});
  }
  return {dias: [...dias.values()].sort((a, b) => a.fecha < b.fecha ? -1 : 1)};
}

const recursos = {
  filas: {descargar: descargarFilas, refresco: 10 * MINUTO, vigencia: 15 * MINUTO},
  barrios: {descargar: descargarBarrios, refresco: DIA, vigencia: 7 * DIA},
  historico: {descargar: descargarHistorico, refresco: HORA, vigencia: 2 * HORA}
};

// Última lectura vigente de un recurso, o null. Si la descarga falla se conserva la anterior
// hasta que venza y se reintenta a los 2 minutos.
async function leer(nombre, request, ctx) {
  const { descargar, refresco, vigencia } = recursos[nombre];
  const llave = new URL('/api/luz/cache/1/' + nombre, request.url).href;
  const guardado = await caches.default.match(llave);
  let consulta = Number(guardado?.headers.get('X-Consulta')) || 0;
  let intento = Number(guardado?.headers.get('X-Intento')) || 0;
  let texto = guardado ? await guardado.text() : '';
  const fecha = Date.now();
  if (fecha - intento >= (consulta === intento ? refresco : Math.min(refresco, 2 * MINUTO))) {
    intento = fecha;
    try {
      texto = JSON.stringify(await descargar(fecha));
      consulta = fecha;
    } catch {
      console.error({evento: 'fallo_mapa_emergencia', recurso: nombre});
    }
    ctx.waitUntil(caches.default.put(llave, new Response(texto, {headers: {
      'Cache-Control': 'max-age=' + vigencia / 1000, 'X-Consulta': String(consulta), 'X-Intento': String(intento)
    }})));
  }
  if (Date.now() - consulta >= vigencia) return null;
  return {texto, credito: {...CREDITO, consulta: iso(consulta), reintento: consulta !== intento,
    valido_hasta: iso(consulta + vigencia)}};
}

function agrupar(filas, desde, ventana) {
  const zonas = new Map();
  for (const [fila, columna, luz, hora] of filas) {
    if (hora <= desde) continue;
    const id = fila + '/' + columna;
    let zona = zonas.get(id);
    if (!zona) zonas.set(id, zona = {fila, columna, con_luz: 0, sin_luz: 0, ultimo: hora, vence: hora + ventana});
    zona[luz ? 'con_luz' : 'sin_luz']++;
    zona.ultimo = Math.max(zona.ultimo, hora);
    zona.vence = Math.min(zona.vence, hora + ventana);
  }
  return [...zonas.values()].map(z => ({...z, ultimo: iso(z.ultimo), vence: iso(z.vence)}));
}

function resumir(filas, fecha, horas) {
  const ventana = horas * HORA, desde = fecha - ventana, reciente = fecha - Math.min(ventana, RECIENTE);
  const conteos = new Map(), barrios = {}, recientes = {sin_luz: 0, con_luz: 0};
  let venceRecientes = Infinity, venceBarrios = Infinity;
  for (const [, , luz, hora, barrio] of filas) {
    // Los totales cuentan solo las últimas 3 h del período. Lo más antiguo queda en el mapa.
    if (hora > reciente) {
      recientes[luz ? 'con_luz' : 'sin_luz']++;
      venceRecientes = Math.min(venceRecientes, hora + Math.min(ventana, RECIENTE));
    }
    if (!barrio || hora <= desde) continue;
    let b = conteos.get(barrio);
    if (!b) conteos.set(barrio, b = {n: 0, sin: 0, ultimo: hora, primero: hora});
    b.n++;
    b.sin += !luz;
    b.ultimo = Math.max(b.ultimo, hora);
    b.primero = Math.min(b.primero, hora);
  }
  for (const [id, b] of conteos) {
    if (b.n < 3) continue;
    barrios[id] = {n: b.n, sin: Math.round(100 * b.sin / b.n), ultimo: iso(b.ultimo)};
    venceBarrios = Math.min(venceBarrios, b.primero + ventana);
  }
  // El mapa marca por zona los reportes que no entran en un barrio con el mínimo.
  const sueltas = filas.filter(f => !Object.hasOwn(barrios, f[4]));
  // Solo el servidor conoce los reportes que componen cada total. Indicar hasta
  // cuándo se puede mostrar cada resumen sin publicar las filas individuales.
  return {horas, zonas: agrupar(filas, desde, ventana), sueltas: agrupar(sueltas, desde, ventana), barrios, recientes,
    barrios_hasta: Number.isFinite(venceBarrios) ? iso(venceBarrios) : null,
    recientes_hasta: Number.isFinite(venceRecientes) ? iso(venceRecientes) : null};
}

export async function luz(request, ctx) {
  const url = new URL(request.url), recurso = url.pathname.slice('/api/luz/'.length);
  const responder = (cuerpo, status = 200) => new Response(cuerpo, {status, headers: {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'
  }});
  if (!['externa', 'barrios', 'historico'].includes(recurso)) return new Response(null, {status: 404});
  if (request.method !== 'GET') return responder('{"error":"metodo_invalido"}', 405);
  const horas = url.searchParams.getAll('horas');
  if (recurso === 'externa' && (horas.length > 1 || !PERIODOS.includes(horas[0] ?? '24')))
    return responder('{"error":"periodo_invalido"}', 400);
  const lectura = await leer(recurso === 'externa' ? 'filas' : recurso, request, ctx);
  if (!lectura) return responder('{"error":"fuente_no_disponible"}', 503);
  // «consulta» corresponde a la fuente y puede llevar varios minutos en caché.
  const ahora = Date.now();
  const credito = JSON.stringify({...lectura.credito, ahora: iso(ahora)});
  // Los barrios y el histórico salen como se guardaron: el crédito se une al texto sin volver a interpretarlo.
  if (recurso !== 'externa') return responder(credito.slice(0, -1) + ',' + lectura.texto.slice(1));
  const resumen = resumir(JSON.parse(lectura.texto).filas, ahora, Number(horas[0] ?? 24));
  return responder(credito.slice(0, -1) + ',' + JSON.stringify(resumen).slice(1));
}
