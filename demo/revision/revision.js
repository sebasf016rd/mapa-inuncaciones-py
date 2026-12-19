import { supabaseURL, clavePublica, canal } from '../comunidad/config.js';
import { centro, incidentes, vias } from '../comunidad/zonas.js';

const $ = id => document.getElementById(id);
const SESION = 'mapa-inuncaciones-py/revision';
const ESTADOS = {
  pendiente: { filtro: 'Pendientes', accion: 'Volver a pendiente', hecho: 'volvió a pendientes' },
  aprobado: { filtro: 'Verificados', accion: 'Verificar', hecho: 'quedó verificado' },
  rechazado: { filtro: 'Rechazados', accion: 'Rechazar', hecho: 'quedó rechazado y sale del mapa' }
};
const hora = new Intl.DateTimeFormat('es-PY', { timeZone: 'America/Asuncion', weekday: 'short', day: 'numeric', month: 'short',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fotos = new Map(); // ID del reporte → dirección local de la foto ya bajada.
let sesion = null, renovando = null, reportes = [], filtro = 'pendiente', cambios = 0, mapa, capa;

// La sesión dura lo que dura la pestaña. El mapa público comparte la dirección del sitio: por eso se abre en
// otra pestaña, donde sus scripts no pueden leerla.
try { sesion = JSON.parse(sessionStorage.getItem(SESION)); } catch {}

function guardarSesion(datos) {
  sesion = datos && { token: datos.access_token, renovar: datos.refresh_token, vence: Date.now() + datos.expires_in * 1000 };
  try {
    if (sesion) sessionStorage.setItem(SESION, JSON.stringify(sesion));
    else sessionStorage.removeItem(SESION);
  } catch {}
}

async function pedir(ruta, { token, datos } = {}) {
  const headers = { apikey: clavePublica };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (datos) headers['Content-Type'] = 'application/json';
  const res = await fetch(supabaseURL + ruta, { method: datos ? 'POST' : 'GET', headers, cache: 'no-store',
    body: datos && JSON.stringify(datos), signal: AbortSignal.timeout(30000) });
  if (res.ok) return res;
  const { message } = await res.json().catch(() => ({}));
  throw Object.assign(new Error(message || 'Error ' + res.status), { estado: res.status });
}

const entrar = (tipo, datos) => pedir('/auth/v1/token?grant_type=' + tipo, { datos }).then(r => r.json()).then(guardarSesion);

async function conSesion(ruta, datos) {
  if (!sesion) throw Object.assign(new Error('sin_sesion'), { estado: 401 });
  if (sesion.vence < Date.now() + 60000) {
    // Supabase cambia la clave de renovación en cada uso: los pedidos simultáneos comparten la misma.
    await (renovando ??= entrar('refresh_token', { refresh_token: sesion.renovar }).finally(() => { renovando = null; }))
      .catch(e => { throw e.estado >= 400 && e.estado < 429 ? Object.assign(e, { estado: 401 }) : e; });
  }
  return pedir(ruta, { token: sesion.token, datos });
}

function salir(mensaje = '') {
  guardarSesion(null);
  for (const url of fotos.values()) URL.revokeObjectURL(url);
  fotos.clear();
  reportes = [];
  $('lista').replaceChildren();
  $('revision').hidden = true;
  $('acceso').hidden = false;
  $('error').textContent = mensaje;
}

function avisar(texto, fallo = false) {
  $('estado').textContent = texto;
  $('estado').classList.toggle('fallo', fallo);
}

// Devuelve true si el error cerró la sesión.
function cerroSesion(error) {
  if (error.message === 'sin_permiso') salir('Esta cuenta no tiene permiso para revisar reportes.');
  else if (error.estado === 401) salir('La sesión venció. Entrá de nuevo.');
  else return false;
  return true;
}

function crear(etiqueta, texto, clase) {
  const e = document.createElement(etiqueta);
  if (texto) e.textContent = texto;
  if (clase) e.className = clase;
  return e;
}

function boton(texto, clase, accion) {
  const b = crear('button', texto, clase);
  b.type = 'button';
  b.onclick = accion;
  return b;
}

// Se baja al tocar el botón: una foto que cuelgue el navegador no vuelve a abrirse sola.
async function mostrarFoto(id, ver) {
  ver.disabled = true;
  ver.textContent = 'Cargando la foto…';
  try {
    if (!fotos.has(id)) {
      const foto = await (await conSesion(`/storage/v1/object/authenticated/fotos-vecinales/${id}.jpg`)).blob();
      if (!sesion) return;
      // La subió un desconocido: se abre siempre como imagen, nunca como página.
      fotos.set(id, URL.createObjectURL(new Blob([foto], { type: 'image/jpeg' })));
    }
  } catch (error) {
    if (cerroSesion(error)) return;
    ver.disabled = false;
    ver.textContent = 'No se pudo cargar la foto. Reintentar';
    return;
  }
  const enlace = crear('a', '', 'foto'), img = crear('img');
  img.alt = 'Foto del reporte';
  img.src = enlace.href = fotos.get(id);
  enlace.target = '_blank';
  enlace.rel = 'noopener';
  enlace.append(img);
  ver.replaceWith(enlace);
}

function tarjeta(r) {
  const li = crear('li'), titulo = crear('h2'), punto = centro(r), creado = Date.parse(r.creado);
  li.id = 'r-' + r.id;
  li.tabIndex = -1;
  titulo.append(crear('span', String(r.numero), 'numero'), `${incidentes[r.incidente]} · ${vias[r.via]}`);
  li.append(titulo,
    crear('p', `Enviado ${hora.format(creado)} · ${r.origen === 'gps' ? 'Ubicación del dispositivo' : 'Lugar marcado a mano'}`, 'datos'),
    crear('p', `Sale del mapa ${hora.format(creado + 48 * 3600000)}`, 'datos'));
  if (r.descripcion) li.append(crear('blockquote', r.descripcion));
  if (r.foto) {
    const ver = boton('Ver la foto', 'ver-foto', () => mostrarFoto(r.id, ver));
    li.append(ver);
    if (fotos.has(r.id)) mostrarFoto(r.id, ver);
  }
  const enlaces = crear('div', '', 'enlaces'), google = crear('a', 'Abrir en Google Maps');
  google.href = `https://www.google.com/maps/search/?api=1&query=${punto.map(n => n.toFixed(5))}`;
  google.target = '_blank';
  google.rel = 'noreferrer';
  enlaces.append(boton('Ver en el mapa', '', () => {
    mapa.setView(punto, 16, { animate: false });
    $('mapa').scrollIntoView({ block: 'nearest' });
  }), google);
  const acciones = crear('div', '', 'acciones');
  for (const revision of ['aprobado', 'rechazado', 'pendiente']) {
    if (revision !== r.revision) acciones.append(boton(ESTADOS[revision].accion, revision, () => marcar(r, revision, acciones)));
  }
  li.append(enlaces, acciones);
  return li;
}

async function marcar(r, revision, acciones) {
  for (const b of acciones.children) b.disabled = true;
  try {
    await conSesion('/rest/v1/rpc/revisar_reporte', { id: r.id, revision });
  } catch (error) {
    if (cerroSesion(error)) return;
    for (const b of acciones.children) b.disabled = false;
    return avisar(error.message === 'reporte_inexistente' ? `El reporte ${r.numero} ya salió del mapa. Tocá Actualizar.`
      : `No se pudo guardar el reporte ${r.numero}. Revisá tu conexión y probá de nuevo.`, true);
  }
  cambios++;
  // Actualizar pudo reemplazar la lista mientras se guardaba.
  for (const otro of reportes) if (otro.id === r.id) otro.revision = revision;
  avisar(`El reporte ${r.numero} ${ESTADOS[revision].hecho}.`);
  dibujar();
}

function dibujar() {
  const visibles = reportes.filter(r => r.revision === filtro);
  $('filtros').replaceChildren(...Object.entries(ESTADOS).map(([estado, { filtro: nombre }]) => {
    const b = boton(nombre, '', () => { filtro = estado; avisar(''); dibujar(); encuadrar(); $('filtros').querySelector('[aria-pressed=true]').focus(); });
    b.append(crear('span', String(reportes.filter(r => r.revision === estado).length)));
    b.setAttribute('aria-pressed', estado === filtro);
    return b;
  }));
  $('lista').replaceChildren(...visibles.map(tarjeta));
  if (!visibles.length) $('lista').append(crear('li', 'No hay reportes en esta lista.'));

  if (!mapa) {
    mapa = L.map('mapa', { attributionControl: false, maxZoom: 19 }).setView([-25.3, -57.5], 7);
    L.control.attribution({ prefix: false }).addAttribution('© OpenStreetMap').addTo(mapa);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(mapa);
    capa = L.featureGroup().addTo(mapa);
  }
  // Los reportes de la misma zona caen en el mismo punto y comparten la marca.
  const zonas = new Map();
  for (const r of visibles) {
    const clave = r.fila + '/' + r.columna;
    zonas.set(clave, [...zonas.get(clave) ?? [], r]);
  }
  capa.clearLayers();
  for (const grupo of zonas.values()) {
    const numeros = grupo.map(r => r.numero).join(', ');
    L.marker(centro(grupo[0]), { title: 'Reporte ' + numeros, alt: 'Reporte ' + numeros,
      icon: L.divIcon({ className: 'marca-reporte', html: crear('span', numeros, 'numero'), iconSize: [34, 34] })
    }).on('click', () => $('r-' + grupo[0].id).focus()).addTo(capa);
  }
}

function encuadrar() {
  if (capa.getLayers().length) mapa.fitBounds(capa.getBounds(), { padding: [30, 30], maxZoom: 14, animate: false });
}

async function cargar() {
  const antes = cambios;
  let datos;
  try {
    datos = await (await conSesion('/rest/v1/rpc/reportes_para_revisar', { canal })).json();
  } catch (error) {
    if (cerroSesion(error)) return;
    $('acceso').hidden = true;
    $('revision').hidden = false;
    return avisar('No se pudieron cargar los reportes. Revisá tu conexión y tocá Actualizar.', true);
  }
  if (!sesion) return;
  if (antes !== cambios) return cargar(); // La respuesta es anterior a un cambio recién guardado.
  const primera = !mapa || $('revision').hidden;
  reportes = datos.map((r, i) => ({ ...r, numero: i + 1 }));
  $('acceso').hidden = true;
  $('revision').hidden = false;
  avisar('');
  dibujar();
  if (primera) { mapa.invalidateSize(); encuadrar(); }
}

$('entrar').onsubmit = async evento => {
  evento.preventDefault();
  $('campos').disabled = true;
  $('error').textContent = '';
  try {
    await entrar('password', { email: $('correo').value.trim(), password: $('clave').value });
    $('clave').value = '';
    await cargar();
  } catch (error) {
    $('error').textContent = error.estado === 400 ? 'El correo o la contraseña no coinciden.'
      : error.estado === 429 ? 'Hubo demasiados intentos. Esperá unos minutos y probá de nuevo.'
      : 'No se pudo entrar. Revisá tu conexión y probá de nuevo.';
  }
  $('campos').disabled = false;
};
$('salir').onclick = async () => {
  $('salir').disabled = true;
  await conSesion('/auth/v1/logout?scope=local', {}).catch(() => {}); // También la cierra en Supabase.
  $('salir').disabled = false;
  salir();
};
$('actualizar').onclick = cargar;
document.addEventListener('visibilitychange', () => { if (!document.hidden && sesion) cargar(); });
// Las copias de la demo no tienen las cabeceras que protegen esta página.
if (canal !== 'produccion') $('campos').disabled = true;
else if (sesion) {
  $('acceso').hidden = true;
  cargar();
}
