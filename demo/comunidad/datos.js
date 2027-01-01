import { supabaseURL, clavePublica, sitio, canal, claveSitio, accion } from './config.js';
import { enArea, lecturaReportes, relojLectura } from './zonas.js';

export let local = null;
/* solo-demo */
if (canal === 'demo' && new URLSearchParams(location.search).has('ejemplo')) {
  local = await import('./ejemplo.js');
}
/* /solo-demo */
const SESION = 'mapa-inuncaciones-py/sesion';
const baseConfigurada = Boolean(canal && supabaseURL && clavePublica?.startsWith('sb_publishable_'));
export const envioConfigurado = Boolean(baseConfigurada && claveSitio && accion &&
  (canal === 'produccion' ? sitio === '' : sitio));

let sesionMemoria = null, renovando = null, leyendo = null, precarga = null;

function leerSesionGuardada() {
  try {
    const bruto = localStorage.getItem(SESION);
    if (!bruto) return sesionMemoria;
    const datos = JSON.parse(bruto);
    if (datos && typeof datos.token === 'string' && typeof datos.vence === 'number') {
      sesionMemoria = datos;
      return datos;
    }
  } catch {}
  return sesionMemoria;
}

function guardarSesion(datos) {
  sesionMemoria = datos;
  try { localStorage.setItem(SESION, JSON.stringify(datos)); } catch {}
}

async function pedir(ruta, { token, espera = 15000, soloEstado = false, ...opciones } = {}) {
  const destino = ruta.startsWith('/api/') ? sitio : supabaseURL;
  const headers = { ...opciones.headers };
  if (destino === supabaseURL) headers.apikey = clavePublica;
  if (token) headers.Authorization = 'Bearer ' + token;
  if (typeof opciones.body === 'string') headers['Content-Type'] = 'application/json';
  const control = new AbortController();
  // El límite incluye la lectura del contenido. En los envíos exitosos alcanza con el estado.
  const limite = setTimeout(() => control.abort(), espera), listo = () => clearTimeout(limite);
  const res = await fetch(destino + ruta, { cache: 'no-store', ...opciones, headers, signal: control.signal })
    .catch(e => { listo(); throw e; });
  const leer = () => res.json().finally(listo);
  if (res.ok && soloEstado) { listo(); return res; }
  if (res.ok) return { fecha: Date.parse(res.headers.get('Date')), json: leer };
  const { message } = await leer().catch(() => ({}));
  throw Object.assign(new Error(message || 'Error ' + res.status), { estado: res.status });
}

async function sesion() {
  const actual = leerSesionGuardada();
  if (actual?.vence > Date.now() + 60000) return actual.token;
  return renovando ??= (async () => {
    const entrar = (ruta, datos) => pedir('/auth/v1/' + ruta, { method: 'POST', body: JSON.stringify(datos) });
    let res;
    if (actual?.renovar) {
      res = await entrar('token?grant_type=refresh_token', { refresh_token: actual.renovar })
        .catch(e => { if (!(e.estado >= 400 && e.estado < 429)) throw e; });
    }
    res ??= await entrar('signup', { data: {} });
    const datos = await res.json();
    const nueva = { token: datos.access_token, renovar: datos.refresh_token, vence: Date.now() + datos.expires_in * 1000 };
    guardarSesion(nueva);
    return nueva.token;
  })().finally(() => { renovando = null; });
}

async function leerReportes() {
  if (local) return {reportes: local.reportes().sort((a, b) => Date.parse(b.creado) - Date.parse(a.creado)),
    completo: true, lectura: relojLectura()};
  if (!baseConfigurada) throw new Error('base_no_configurada');
  const reportes = [], limite = 500, paginas = 20;
  let filtro = '', completo = true, lectura;
  for (let i = 0; i < paginas; i++) {
    const res = await pedir('/rest/v1/reportes_vecinales?' + lecturaReportes
      + '&canal=eq.' + canal + '&limit=' + limite + filtro);
    // La precarga puede llegar antes que Leaflet. El plazo corre desde la respuesta.
    if (Number.isFinite(res.fecha)) lectura = relojLectura(res.fecha);
    const pagina = await res.json();
    if (!Array.isArray(pagina)) throw new Error('Lista de reportes inválida');
    const borde = pagina.at(-1)?.creado;
    if (pagina.length < limite || i === paginas - 1 || !Number.isFinite(Date.parse(borde))) {
      reportes.push(...pagina);
      return {reportes, completo: completo && pagina.length < limite, lectura};
    }
    // Una baja antes de la página siguiente no debe saltarse un corte. La API pública no expone el ID:
    // releer juntas las filas de la última fecha, con toda su precisión y sin duplicar las que ya vimos.
    let fin = pagina.length - 1;
    while (fin && pagina[fin - 1]?.creado === borde) fin--;
    if (fin) reportes.push(...pagina.slice(0, fin));
    else {
      // No se puede saber si hay más de 500 con esa misma fecha. Conservar la página y seguir hacia atrás.
      completo = false;
      reportes.push(...pagina);
    }
    filtro = '&creado=' + (fin ? 'lte.' : 'lt.') + encodeURIComponent(borde);
  }
}

function agruparPorZona({reportes, completo, lectura}) {
  const zonas = new Map();
  for (const r of reportes) {
    if (!Number.isInteger(r?.fila) || !Number.isInteger(r.columna) || !Number.isFinite(Date.parse(r.creado))) {
      completo = false;
      continue;
    }
    const clave = r.fila + '/' + r.columna;
    if (!zonas.has(clave)) zonas.set(clave, { fila: r.fila, columna: r.columna, reportes: [] });
    zonas.get(clave).reportes.push(r);
  }
  return Object.assign([...zonas.values()], {completo, lectura});
}

// Inicia la descarga en paralelo con Leaflet para evitar una espera en cascada al abrir el mapa.
export function precargar() {
  if (precarga || leyendo) return;
  precarga = leerReportes().then(agruparPorZona);
  precarga.catch(() => {});
}

// Agrupa los reportes de 48 h por zona, del más nuevo al más viejo. Quien pregunta mientras hay una lectura en curso,
// también la inicial, recibe esa misma: dos a la vez podían llegar al revés y dejar la más vieja.
export function leerZonas() {
  if (!leyendo) {
    const esta = leyendo = (precarga || leerReportes().then(agruparPorZona)).finally(() => { if (leyendo === esta) leyendo = null; });
    precarga = null;
  }
  return leyendo;
}

async function enviar(ruta, datos, desafio) {
  if (!envioConfigurado) throw new Error('envio_no_configurado');
  if (!desafio?.respuesta) throw new Error('verificacion_invalida');
  const token = await sesion(), {id, respuesta} = desafio;
  const envio = await pedir(ruta, { method: 'POST', token, espera: 25000, soloEstado: true,
    body: JSON.stringify({ id, respuesta, ...datos }) });
  if (envio.status !== 201) throw new Error('envio_fallido');
  return token;
}

/* solo-demo */
export async function enviarAyuda(punto, desafio) {
  if (local || canal !== 'demo') throw new Error('envio_no_configurado');
  await enviar('/api/ayuda', punto, desafio);
}

// La base solo deja leer los puntos aprobados y las columnas públicas.
export async function leerAyuda() {
  if (local || canal !== 'demo') return [];
  const res = await pedir('/rest/v1/puntos_ayuda_demo?select=tipo,nombre,lugar,detalle,lat,lon,visto,hasta&order=tipo,nombre,lat,lon');
  const filas = await res.json();
  if (!Array.isArray(filas)) throw new Error('Lista de ayuda inválida');
  return filas.filter(p => p && ['refugio', 'donacion'].includes(p.tipo) && Number.isFinite(p.lat) &&
    Number.isFinite(p.lon) && enArea(p.lat, p.lon) && p.nombre && p.lugar && p.visto)
    .map(p => ({...p, id: 'aporte-' + JSON.stringify(p), comunitario: true, nota: p.detalle}));
}

// Una consulta para las dos capas, sin demorar la carga de las listas locales.
const capasAyuda = new Map();
let ultimaAyuda = [], leyendoAyuda = false, proximaLectura = 0;
export function observarAyuda(tipo, mostrar) {
  capasAyuda.set(tipo, mostrar);
  if (ultimaAyuda.length) mostrar(ultimaAyuda.filter(p => p.tipo === tipo));
  if (capasAyuda.size === 1) {
    actualizarAyuda();
    setInterval(() => { if (!document.hidden) actualizarAyuda(); }, 300000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) actualizarAyuda(); });
  }
}

async function actualizarAyuda() {
  if (leyendoAyuda || performance.now() < proximaLectura) return;
  leyendoAyuda = true;
  try {
    const nuevos = await leerAyuda();
    proximaLectura = performance.now() + 60000;
    if (JSON.stringify(nuevos) === JSON.stringify(ultimaAyuda)) return;
    ultimaAyuda = nuevos;
    for (const [tipo, mostrar] of capasAyuda) mostrar(nuevos.filter(p => p.tipo === tipo));
  } catch { console.warn('No se pudieron actualizar los lugares propuestos por la comunidad.'); }
  finally { leyendoAyuda = false; }
}
/* /solo-demo */

export async function enviarContacto({ correo, motivo, mensaje }, desafio) {
  await enviar('/api/contacto', { correo, motivo, mensaje }, desafio);
}

// Devuelve false si el reporte se guardó pero la foto no.
export async function guardar({ descripcion, ...reporte }, foto, desafio) {
  if (local) return local.guardar(reporte);
  // Una lectura que empezó antes puede no traer el reporte nuevo: la próxima empieza de cero. También si falló el envío,
  // porque pudo guardarse sin que llegara la respuesta.
  const token = await enviar('/api/reportes', { ...reporte, descripcion: descripcion || null }, desafio)
    .finally(() => { leyendo = precarga = null; });
  if (!foto) return true;
  return pedir(`/storage/v1/object/fotos-vecinales/${desafio.id}.jpg`, { method: 'POST', token, espera: 60000, soloEstado: true,
    headers: { 'Content-Type': 'image/jpeg' }, body: foto }).then(() => true, () => false);
}
