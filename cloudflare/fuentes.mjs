// La demo y la herramienta local leen los mismos contratos. Solo devuelven campos de revisión.
const PRENSA = {mopc: 'mopc.gov.py', asuncion: 'www.asuncion.gov.py'};
const ENC = 'https://encarnacionnosune.com';
const CATEGORIAS = new Set(['Inundación', 'Raudal', 'Desbordamiento de río', 'Ruta o camino cortado',
  'Puente caído o dañado', 'Comunidad aislada']);
const MUNICIPALES = new Map([['inundaciones', 'Inundación'], ['calles-bloqueadas', 'Calle bloqueada'],
  ['arboles-caidos', 'Árbol caído']]);
const DIA = 86400000, DIAS = 14, MAX_PAGINAS = 5, MAX_BYTES = 5000000;
const fecha = ms => new Date(ms).toISOString().slice(0, 10);
const diaPY = ms => fecha(ms - 3 * 3600000);
const valido = dia => typeof dia === 'string' && /^\d{4}-\d\d-\d\d$/.test(dia) && fecha(Date.parse(dia)) === dia;
export const nombres = ['alerta', 'mopc', 'asuncion', 'encarnacion', 'glofas'];

// Centros de celdas del cauce, no coordenadas de ciudades ni de reglas de la DMH.
const celdas = [
  ['Asunción', 'Paraguay', -25.275, -57.675],
  ['Concepción', 'Paraguay', -23.425, -57.525],
  ['Pilar', 'Paraguay', -26.875, -58.375],
  ['Encarnación', 'Paraná', -27.375, -55.925],
  ['Ciudad del Este', 'Paraná', -25.525, -54.625]
];

async function descargar(url, signal) {
  const r = await fetch(url, {redirect: 'manual', signal, headers: {
    Accept: 'application/json', 'User-Agent': 'MapaInundacionesPY/1.0 (+https://mapainundacionespy.org/acerca/)'
  }});
  if (r.status !== 200 || !r.body || Number(r.headers.get('content-length')) > MAX_BYTES) {
    await r.body?.cancel();
    throw new Error('Respuesta inesperada');
  }
  const lector = r.body.getReader(), decoder = new TextDecoder('utf-8', {fatal: true});
  let bytes = 0, texto = '';
  for (;;) {
    const {value, done} = await lector.read();
    if (done) break;
    bytes += value.length;
    if (bytes > MAX_BYTES) {
      await lector.cancel();
      throw new Error('Respuesta demasiado grande');
    }
    texto += decoder.decode(value, {stream: true});
  }
  return {datos: JSON.parse(texto + decoder.decode()), cabeceras: r.headers};
}

const entidades = {amp: '&', nbsp: ' ', quot: '"', lt: '<', gt: '>', apos: "'", ndash: '–', mdash: '—',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü'};
function texto(s, limite = 200) {
  if (typeof s !== 'string') throw new Error('Falta texto');
  return s.replace(/<[^<>]*>/g, ' ').replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entidad, clave) => {
    if (!clave.startsWith('#')) return Object.hasOwn(entidades, clave) ? entidades[clave] : entidad;
    const valor = Number(clave.slice(1).replace(/^x/i, '0x'));
    return valor > 0 && valor <= 0x10ffff ? String.fromCodePoint(valor) : ' ';
  }).replace(/\s+/g, ' ').trim().slice(0, limite).trim();
}

function rutas(texto) {
  // Las menciones permiten comparar artículos. No identifican el tramo afectado.
  const datos = new Set();
  for (const [, prefijo, n] of texto.toUpperCase().matchAll(/\b(PY|D)[ -]?(\d{1,3})\b/g))
    datos.add(prefijo + n.padStart(prefijo === 'PY' ? 2 : 3, '0'));
  return [...datos].sort().slice(0, 10);
}

function enlace(valor, dominio) {
  if (typeof valor !== 'string' || valor.length > 1500 || !valor.startsWith('https://') ||
      /[\s\\\x00-\x1f]/.test(valor)) return false;
  try {
    const url = new URL(valor);
    return !url.port && !url.username && !url.password && url.hostname.includes('.') &&
      (!dominio || url.hostname === dominio);
  } catch { return false; }
}

export function referencias(avisos, pendientes) {
  const vistas = {};
  for (const [nombre, lista] of Object.entries({avisos, pendientes})) {
    for (const aviso of lista.reportes) for (const fuente of aviso.fuentes || []) {
      if (!enlace(fuente?.url)) continue;
      const usos = vistas[fuente.url.replace(/\/+$/, '')] ??= [];
      if (!usos.includes(nombre)) usos.push(nombre);
    }
  }
  return vistas;
}

function fechaPY(s, utc = false) {
  if (typeof s !== 'string' || !valido(s.slice(0, 10)) || s[10] !== 'T') throw new Error('Fecha inválida');
  if (!/(Z|[+-]\d\d:\d\d)$/.test(s)) {
    if (!utc) throw new Error('Falta la zona horaria');
    s += 'Z';
  }
  return diaPY(Date.parse(s));
}

// La referencia solo se dibuja a la escala indicada por la fuente. No publicar el punto original.
const PRECISIONES = new Map([
  ['Solo se conoce el departamento (ubicación aproximada)', ['departamento', 10]],
  ['Distrito identificado (ubicación aproximada)', ['distrito', 50]],
  ['Localidad identificada (ubicación aproximada)', ['localidad', 100]],
  ['Ubicación indicada por quien reportó, aún sin verificar', ['zona', 200]]
]);
function areaAlerta(f, lugar) {
  const precision = PRECISIONES.get(f.precision_ubicacion);
  const lat = f.latitud, lon = f.longitud;
  if (!precision || !valido(f.fecha) || !Number.isFinite(lat) || !Number.isFinite(lon) ||
      lat < -28 || lat > -19 || lon < -63 || lon > -54) return;
  const [nivel, escala] = precision;
  const nombre = nivel === 'departamento' ? texto(f.departamento || '', 70) : lugar;
  if (!nombre) return;
  return {nivel, nombre, centro: [lat, lon].map(v => Math.round(v * escala) / escala)};
}

function alerta(f) {
  if (typeof f.categoria !== 'string') throw new Error('Categoría ausente');
  if (!CATEGORIAS.has(f.categoria) || f.estado_operativo === 'resuelto' || f.resuelto_el) return null;
  if (!/^APY-\d+$/.test(f.codigo) || typeof f.estado_operativo !== 'string') throw new Error('Código o estado inválido');
  // Las planillas pueden indicar solo el mes. Un centroide de distrito no localiza el incidente.
  const mes = typeof f.fecha === 'string' && /^\d{4}-\d\d$/.test(f.fecha) ? f.fecha : null;
  const lugar = [f.distrito, f.departamento].filter(Boolean).map(v => texto(v, 70)).join(', ');
  const detalle = [f.precision_ubicacion, f.ingreso, f.verificacion].filter(Boolean).map(v => texto(v, 90)).join(' · ');
  const titulo = texto(f.titulo);
  return {id: f.codigo, titulo, fecha: mes ? null : f.fecha, mes, tipo: f.categoria, lugar, detalle,
    area: areaAlerta(f, lugar),
    rutas: rutas(titulo + ' ' + texto(f.descripcion || '', 2500)),
    enlaces: [...new Set((f.fuentes || '').split(' | ').filter(u => enlace(u)))].slice(0, 5)};
}

const AGUA = /\b(inundac|inundad|crecida|desbord|raudal|anegam|anegad|riada)/;
const VIA = /\b(rutas?|py[ -]?\d+|d[ -]?\d{3}|caminos?|calles?|avenidas?|transito|vehicular|puentes?|vial|calzada|costanera|paso|circulacion)\b/;
const CAMBIO = /\b(clausur|intransit|cortad|cortes?\b|interrump|desvi[oa]|cierre|cerrad|reabr|reapert|restric|transitabili|paso (vehicular|auxiliar|provisori)|restablec|bloquead|colaps|habilit\w* (?:el |la |un |una )?(?:paso|transito|ruta|calle|avenida|puente|circulacion))/;

function boletin(f, dominio) {
  const titulo = texto(f.title.rendered);
  const nota = (titulo + '. ' + texto(f.content.rendered, 12000)).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
  // Una oficina cerrada y una dirección en otro párrafo no indican un corte.
  const vial = nota.split(/[.!?;]/).some(s => VIA.test(s) && CAMBIO.test(s) && !/cerrad[ao]s? al publico/.test(s));
  if (!AGUA.test(nota) && !vial) return null;
  if (!Number.isSafeInteger(f.id) || !enlace(f.link, dominio)) throw new Error('Nota inválida');
  return {id: String(f.id), titulo, fecha: fechaPY(f.date_gmt, true), rutas: rutas(nota),
    tipo: vial ? 'Tránsito' : 'Crecidas e inundaciones', lugar: '', enlaces: [f.link],
    detalle: 'Comunicado institucional · Revisá el lugar y la vigencia en la nota.'};
}

function encarnacion(f) {
  const tipo = MUNICIPALES.get(f.category.slug);
  if (!tipo) return null;
  if (![f.activity, f.status, f.geography_status, f.verification].every(v => typeof v === 'string'))
    throw new Error('Falta el estado municipal');
  if (f.activity !== 'active' || f.status === 'resolved' || f.geography_status !== 'inside') return null;
  const lat = f.latitude, lon = f.longitude;
  if (!Number.isSafeInteger(f.id) || f.id < 1 || !Number.isFinite(lat) || !Number.isFinite(lon) ||
      lat < -27.43 || lat > -27.13 || lon < -56.03 || lon > -55.78) throw new Error('Fuera del municipio');
  const barrio = texto(f.neighborhood?.name || '', 80).toLowerCase().replace(/(^|\s)\p{L}/gu, s => s.toUpperCase());
  const origen = f.verification === 'official' ? 'Verificación municipal' : 'Reporte ciudadano sin verificar';
  // No conservar texto libre, fotos ni el punto original de una persona.
  return {id: String(f.id), titulo: tipo + ' en ' + (barrio || 'Encarnación'), lugar: 'Encarnación', tipo,
    fecha: fechaPY(f.occurred_at || f.reported_at), detalle: origen + ' · Zona aproximada',
    zona: [Math.round(lat * 200) / 200, Math.round(lon * 200) / 200], enlaces: [ENC + '/emergencias']};
}

async function reunir(fuente, filas, hoy, citadas, parcial) {
  if (!Array.isArray(filas)) throw new Error('Falta la lista');
  const desde = fecha(Date.parse(hoy) - (DIAS - 1) * DIA);
  const unicas = new Map();
  let omitidos = 0;
  for (const f of filas) {
    try {
      const x = fuente === 'alerta' ? alerta(f) : fuente === 'encarnacion' ? encarnacion(f) : boletin(f, PRENSA[fuente]);
      if (!x) continue;
      if (!x.titulo || (x.fecha !== null && (!valido(x.fecha) || x.fecha > hoy)) ||
          (x.mes && (!valido(x.mes + '-01') || x.mes > hoy.slice(0, 7)))) throw new Error('Fecha o título inválido');
      if ((x.fecha && x.fecha < desde) || (x.mes && x.mes < desde.slice(0, 7))) continue;
      const anterior = unicas.get(x.id);
      if (!anterior) unicas.set(x.id, x);
      else if (JSON.stringify(anterior) !== JSON.stringify(x)) parcial = true;
    } catch { omitidos++; }
  }
  if (omitidos && omitidos === filas.length) throw new Error('Formato de registros desconocido');
  const items = [...unicas.values()];
  const codificador = new TextEncoder();
  await Promise.all(items.map(async x => {
    x.citada = [...new Set(x.enlaces.flatMap(u => citadas[u.replace(/\/+$/, '')] || []))].sort();
    // La marca de lectura del navegador pierde vigencia cuando cambia la referencia.
    const hash = await crypto.subtle.digest('SHA-256', codificador.encode(JSON.stringify([fuente, x])));
    x.lectura = [...new Uint8Array(hash, 0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
  }));
  return {items, omitidos, parcial: parcial || omitidos > 0};
}

async function noticias(fuente, pedir, hoy, citas) {
  if (fuente === 'alerta') {
    const {datos} = await pedir('https://alertaspy.org/api/public/datos/alerta-py.json');
    return reunir(fuente, datos.acontecimientos, hoy, citas, false);
  }
  const filas = [];
  let mas = false;
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    let lote;
    if (fuente === 'encarnacion') {
      const {datos} = await pedir(ENC + '/api/emergencias/reportes?activity=active&layer=general&page=' + pagina + '&per_page=50');
      if (datos.meta.current_page !== pagina || !Object.hasOwn(datos.links, 'next')) throw new Error('Página inesperada');
      lote = datos.data;
      mas = Boolean(datos.links.next);
    } else {
      const after = fecha(Date.parse(hoy) - DIAS * DIA) + 'T23:59:59';
      const consulta = new URLSearchParams({after, per_page: 100, page: pagina, orderby: 'date', order: 'desc',
        _fields: 'id,date_gmt,title,link,content'});
      const {datos, cabeceras} = await pedir('https://' + PRENSA[fuente] + '/wp-json/wp/v2/posts?' + consulta);
      const total = cabeceras.get('X-WP-TotalPages');
      if (!/^\d+$/.test(total) || (Number(total) < pagina && (pagina !== 1 || datos.length)))
        throw new Error('Total de páginas inválido');
      lote = datos;
      mas = pagina < Number(total);
    }
    if (!Array.isArray(lote) || (mas && !lote.length)) throw new Error('Paginación inválida');
    filas.push(...lote);
    if (!mas) break;
  }
  return reunir(fuente, filas, hoy, citas, mas);
}

async function caudales(pedir, ahora) {
  const lat = celdas.map(c => c[2]).join(','), lon = celdas.map(c => c[3]).join(',');
  const {datos} = await pedir('https://flood-api.open-meteo.com/v1/flood?latitude=' + lat + '&longitude=' + lon +
    '&timezone=GMT&cell_selection=nearest&daily=river_discharge&forecast_days=7');
  if (!Array.isArray(datos) || datos.length !== celdas.length) throw new Error('Faltan puntos de GloFAS');
  const fechas = Array.from({length: 7}, (_, i) => fecha(ahora + i * DIA));
  const items = celdas.map(([ciudad, rio, lat, lon], i) => {
    const f = datos[i], valores = f.daily.river_discharge;
    // Open-Meteo omite location_id para el primer punto. No intercambiar series entre celdas.
    if ((f.location_id ?? 0) !== i || !Number.isFinite(f.latitude) || !Number.isFinite(f.longitude) ||
        Math.abs(f.latitude - lat) >= .001 || Math.abs(f.longitude - lon) >= .001 || f.utc_offset_seconds !== 0 ||
        f.daily_units.river_discharge !== 'm³/s' || JSON.stringify(f.daily.time) !== JSON.stringify(fechas) ||
        !Array.isArray(valores) || valores.length !== 7 || !valores.some(Number.isFinite) ||
        valores.some(v => v !== null && (!Number.isFinite(v) || v < 0 || v > 500000))) throw new Error('Serie inválida');
    return {ciudad, rio, celda: [lat, lon], valores};
  });
  return {fechas, items, parcial: items.some(x => x.valores.includes(null))};
}

export function vigente(grupo, ahora) {
  const edad = ahora - Date.parse(grupo?.consulta);
  return edad >= 0 && edad < DIA && Array.isArray(grupo.items);
}

export async function consultar(fuente, ahora, citas, anterior, obtener = descargar) {
  if (!nombres.includes(fuente)) throw new Error('Fuente desconocida');
  try {
    const signal = AbortSignal.timeout(18000);
    const pedir = url => obtener(url, signal);
    const grupo = fuente === 'glofas' ? await caudales(pedir, ahora) : await noticias(fuente, pedir, diaPY(ahora), citas);
    return {...grupo, consulta: new Date(ahora).toISOString()};
  } catch {
    return vigente(anterior, ahora) ? {...anterior, fallo: true} : {fallo: true, consulta: null, items: []};
  }
}
