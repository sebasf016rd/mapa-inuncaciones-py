import { supabaseURL, clavePublica, canal } from '../comunidad/config.js';
import { centro, incidentes, vias } from '../comunidad/zonas.js';

const $ = id => document.getElementById(id);
const SESION = 'mapa-inuncaciones-py/revision';
// Cada enlace abre una vista en la misma pestaña y conserva la sesión del revisor.
const parametros = new URLSearchParams(document.location?.search);
const solicitado = parametros.get('tipo');
const tipo = ['refugio', 'donacion'].includes(solicitado) ? solicitado : 'inundacion';
const ayuda = tipo !== 'inundacion';
const prueba = parametros.get('prueba') === '1';
const canalAyuda = prueba ? 'demo' : 'produccion';
const nombre = tipo === 'refugio' ? 'Refugio' : 'Punto de donación';
const sujeto = ayuda ? 'El lugar' : 'El reporte';
const coordenadas = r => ayuda ? [r.lat, r.lon] : centro(r);
$(tipo).setAttribute('aria-current', 'page');
if (ayuda) {
  const titulo = tipo === 'refugio' ? 'Revisar refugios' : 'Revisar donaciones';
  document.title = $('tituloAcceso').textContent = $('tituloRevision').textContent = titulo;
  $('destino').hidden = false;
  $('canalAyuda').textContent = prueba ? 'Mapa de prueba' : 'Mapa público';
  $('cambiarCanal').textContent = prueba ? 'Ver mapa público' : 'Ver pruebas';
  $('cambiarCanal').href = '?tipo=' + tipo + (prueba ? '' : '&prueba=1');
  if (prueba) {
    $('destino').className = 'prueba';
    for (const t of ['refugio', 'donacion']) $(t).href = '?tipo=' + t + '&prueba=1';
  }
  $('indicaciones').textContent = 'Verificá el lugar y descartá datos personales. ' + (prueba
    ? 'Las aprobaciones solo aparecen en el mapa de prueba.'
    : 'Los lugares aprobados aparecen en el mapa público en hasta cinco minutos.');
  $('mapa').setAttribute('aria-label', 'Ubicación de los lugares propuestos');
}
const ESTADOS = ayuda ? {
  pendiente: { filtro: 'Pendientes', accion: 'Volver a pendiente', hecho: 'volvió a pendientes' },
  aprobado: { filtro: 'Aprobados', accion: 'Aprobar', hecho: 'quedó aprobado' },
  rechazado: { filtro: 'Rechazados', accion: 'Rechazar', hecho: 'quedó rechazado' }
} : {
  pendiente: { filtro: 'Pendientes', accion: 'Volver a pendiente', hecho: 'volvió a pendientes' },
  aprobado: { filtro: 'Verificados', accion: 'Verificar', hecho: 'quedó verificado' },
  rechazado: { filtro: 'Rechazados', accion: 'Rechazar', hecho: 'quedó rechazado y sale del mapa' }
};
const hora = new Intl.DateTimeFormat('es-PY', { timeZone: 'America/Asuncion', weekday: 'short', day: 'numeric', month: 'short',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fotos = new Map(); // ID del reporte → dirección local de la foto ya bajada.
const PAIS = [[-25.3, -57.5], 7];
let sesion = null, reportes = [], filtro = 'pendiente', cambios = 0, mapa, capa;
// Las listas se numeran al pedirlas: una que llega tarde no reemplaza a otra que se pidió después.
let pedidas = 0, mostrada = 0;
// ID de los reportes con una decisión sin confirmar. Hasta que contesta el servidor no se les puede poner otra: la respuesta de la
// primera podría llegar después que la segunda y mostrar lo contrario de lo que quedó guardado.
let enCurso = new Set();

// La sesión dura lo que dura la pestaña. El mapa público comparte la dirección del sitio: por eso se abre en
// otra pestaña, donde sus scripts no pueden leerla.
try { sesion = JSON.parse(sessionStorage.getItem(SESION)); } catch {}

// Mientras dura un ingreso, `sesion` es siempre el mismo objeto, también al renovarla. Así cada pedido sabe, cuando llega la
// respuesta, si todavía es de este ingreso o si ya se salió.
function guardarSesion(nueva) {
  sesion = nueva;
  try {
    if (sesion) sessionStorage.setItem(SESION, JSON.stringify(sesion, ['token', 'renovar', 'vence']));
    else sessionStorage.removeItem(SESION);
  } catch {}
}

async function pedir(ruta, { token, datos, keepalive, leer } = {}) {
  const headers = { apikey: clavePublica };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (datos) headers['Content-Type'] = 'application/json';
  const control = new AbortController();
  const limite = setTimeout(() => control.abort(), 30000);
  try {
    const res = await fetch(supabaseURL + ruta, { method: datos ? 'POST' : 'GET', headers, cache: 'no-store', keepalive,
      body: datos && JSON.stringify(datos), signal: control.signal });
    if (res.ok) return await leer?.(res);
    const { message } = await res.json().catch(() => ({}));
    throw Object.assign(new Error(message || 'Error ' + res.status), { estado: res.status });
  } finally {
    clearTimeout(limite);
  }
}

const pedirSesion = (tipo, datos) => pedir('/auth/v1/token?grant_type=' + tipo, { datos, leer: r => r.json() })
  .then(r => ({ token: r.access_token, renovar: r.refresh_token, vence: Date.now() + r.expires_in * 1000 }));

// `alSalir`: el pedido que cierra la sesión sigue aunque ya se haya salido o se cierre la pestaña.
async function conSesion(ruta, datos, {alSalir = false, leer} = {}) {
  const esta = sesion, sinSesion = () => Object.assign(new Error('sin_sesion'), { estado: 401 });
  if (!esta) throw sinSesion();
  if (esta.vence < Date.now() + 60000) {
    // Supabase cambia la clave de renovación en cada uso: los pedidos simultáneos comparten la misma.
    await (esta.renovando ??= pedirSesion('refresh_token', { refresh_token: esta.renovar }).then(nueva => {
      Object.assign(esta, nueva);
      if (esta === sesion) guardarSesion(esta); // Si ya se salió, no se guarda de nuevo.
    }).finally(() => { esta.renovando = null; }))
      .catch(e => { throw e.estado >= 400 && e.estado < 429 ? Object.assign(e, { estado: 401 }) : e; });
    if (esta !== sesion && !alSalir) throw sinSesion();
  }
  return pedir(ruta, { token: esta.token, datos, keepalive: alSalir, leer });
}

// No queda nada de la sesión a la vista: tampoco las marcas, los contadores ni la zona que se miraba.
function salir(mensaje = '') {
  guardarSesion(null);
  for (const url of fotos.values()) URL.revokeObjectURL(url);
  fotos.clear();
  reportes = [];
  enCurso = new Set();
  filtro = 'pendiente';
  $('lista').replaceChildren();
  $('filtros').replaceChildren();
  avisar('');
  capa?.clearLayers();
  mapa?.setView(...PAIS, { animate: false });
  $('revision').hidden = true;
  $('acceso').hidden = false;
  $('entrar').reset();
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
  const esta = sesion;
  ver.disabled = true;
  ver.textContent = 'Cargando la foto…';
  try {
    if (!fotos.has(id)) {
      const foto = await conSesion(`/storage/v1/object/authenticated/fotos-vecinales/${id}.jpg`, null, {leer: r => r.blob()});
      if (esta !== sesion) return;
      // La subió un desconocido: se abre siempre como imagen, nunca como página.
      fotos.set(id, URL.createObjectURL(new Blob([foto], { type: 'image/jpeg' })));
    }
  } catch (error) {
    if (esta !== sesion || cerroSesion(error)) return;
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

const tieneVersion = r => Number.isInteger(r.version_revision) && r.version_revision >= 0;

function fecha(dia) {
  return dia.split('-').reverse().join('/');
}

function datosLugar(r, caja) {
  const titulo = crear('h2');
  titulo.append(crear('span', String(r.numero), 'numero ' + tipo), r.nombre);
  caja.append(titulo, crear('p', r.lugar, 'localidad'));
  if (r.detalle) caja.append(crear('blockquote', r.detalle));
  caja.append(crear('p', 'Dato del ' + fecha(r.visto) + (r.hasta ? ' · Hasta el ' + fecha(r.hasta) : ''), 'datos'));
  if (r.vencido) caja.append(crear('p', 'El plazo ya terminó. Este lugar no se muestra en el mapa.', 'vencido'));
}

function tarjeta(r) {
  const li = crear('li'), punto = coordenadas(r);
  li.id = 'r-' + r.id;
  li.tabIndex = -1;
  if (ayuda) datosLugar(r, li);
  else {
    const titulo = crear('h2'), creado = Date.parse(r.creado);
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
  }
  const enlaces = crear('div', '', 'enlaces'), google = crear('a', 'Abrir en Google Maps');
  google.href = `https://www.google.com/maps/search/?api=1&query=${punto.map(n => n.toFixed(5))}`;
  google.target = '_blank';
  google.rel = 'noreferrer';
  enlaces.append(boton('Ver en el mapa', '', () => {
    mapa.setView(punto, 16, { animate: false });
    $('mapa').scrollIntoView({ block: 'nearest' });
  }), google);
  li.append(enlaces, decisiones(r));
  return li;
}

function decisiones(r) {
  const acciones = crear('div', '', 'acciones');
  for (const revision of ['aprobado', 'rechazado', 'pendiente']) {
    if (revision === r.revision || (ayuda && r.vencido && revision === 'aprobado')) continue;
    const b = boton(ESTADOS[revision].accion, revision, () => marcar(r, revision, acciones));
    b.disabled = enCurso.has(r.id) || !tieneVersion(r);
    acciones.append(b);
  }
  return acciones;
}

async function marcar(reporte, revision, acciones) {
  if (!tieneVersion(reporte) || enCurso.has(reporte.id)) return;
  const {id, version_revision: version_esperada} = reporte;
  const esta = sesion, curso = enCurso;
  curso.add(id);
  for (const b of acciones.children) b.disabled = true;
  if (ayuda) {
    mapa.closePopup();
    dibujar();
    avisar('Guardando la decisión…');
  }
  const ruta = ayuda ? '/rest/v1/rpc/revisar_ayuda' : '/rest/v1/rpc/revisar_reporte';
  const datos = { id, revision, version_esperada };
  if (ayuda) datos.canal = canalAyuda;
  const error = await conSesion(ruta, datos).then(() => null, e => e);
  if (esta !== sesion) {
    // La escritura pudo terminar después de volver a entrar. Solo se consulta con la sesión actual.
    if (sesion) { cambios++; await cargar(); }
    return;
  }
  if (error && cerroSesion(error)) return;
  // Una respuesta perdida no dice si se guardó, y otra persona pudo decidir mientras esperábamos.
  // Se descartan las listas pedidas antes de esta respuesta y se lee el estado real, sin repetir la escritura.
  cambios++;
  const leida = await cargar();
  curso.delete(id);
  if (esta !== sesion) return;
  const r = reportes.find(r => r.id === id);
  const conflicto = error?.message === 'revision_desactualizada';
  const estado = !ayuda && r?.revision === 'aprobado' ? 'verificado' : r?.revision;
  if (!leida || (r && !tieneVersion(r))) {
    if (r?.version_revision === version_esperada) r.version_revision = null;
    const motivo = conflicto ? sujeto + ' cambió. No se guardó tu decisión.' : 'No se pudo confirmar la decisión.';
    avisar(motivo + ' Tocá Actualizar antes de volver a decidir.', true);
  } else if (!r) avisar(sujeto + ' ya no está en la lista.');
  else if (error?.message === 'lugar_vencido') avisar('El plazo del lugar ya terminó. No se publicó.', true);
  else if (conflicto) avisar(`${sujeto} ${r.numero} cambió. No se guardó tu decisión. Ahora figura como ${estado}.`, true);
  else if (r.revision === revision) avisar(`${sujeto} ${r.numero} ${ESTADOS[revision].hecho}.`);
  else avisar(`La decisión no coincide con la lista actual. ${sujeto} ${r.numero} figura como ${estado}.`, true);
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
  if (!visibles.length) $('lista').append(crear('li', ayuda ? 'No hay lugares en esta lista.' : 'No hay reportes en esta lista.'));

  if (!mapa) {
    mapa = L.map('mapa', { attributionControl: false, maxZoom: 19 }).setView(...PAIS);
    L.control.attribution({ prefix: false }).addAttribution('© OpenStreetMap').addTo(mapa);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(mapa);
    capa = L.featureGroup().addTo(mapa);
  }
  // Los reportes de la misma zona caen en el mismo punto y comparten la marca.
  const zonas = new Map();
  for (const r of visibles) {
    const clave = coordenadas(r).join('/');
    zonas.set(clave, [...zonas.get(clave) ?? [], r]);
  }
  capa.clearLayers();
  for (const grupo of zonas.values()) {
    const numeros = grupo.map(r => r.numero).join(', ');
    const etiqueta = (ayuda ? nombre : 'Reporte') + ' ' + numeros;
    const marca = L.marker(coordenadas(grupo[0]), { title: etiqueta, alt: etiqueta,
      icon: L.divIcon({ className: 'marca-reporte', html: crear('span', numeros, 'numero ' + tipo), iconSize: [34, 34] })
    });
    if (ayuda) {
      // Usar nodos de texto tanto en la lista como dentro del mapa.
      marca.bindPopup(() => {
        const caja = crear('div', '', 'lugar');
        for (const r of grupo) {
          const ficha = crear('section');
          datosLugar(r, ficha);
          ficha.append(decisiones(r));
          caja.append(ficha);
        }
        return caja;
      }, {minWidth: 150, maxWidth: 290, maxHeight: 212});
    } else marca.on('click', () => $('r-' + grupo[0].id).focus());
    marca.addTo(capa);
  }
}

function encuadrar() {
  if (capa.getLayers().length) mapa.fitBounds(capa.getBounds(), { padding: [30, 30], maxZoom: 14, animate: false });
}

async function cargar() {
  const esta = sesion, turno = ++pedidas, antes = cambios;
  let datos;
  try {
    datos = ayuda
      ? await conSesion('/rest/v1/rpc/ayuda_para_revisar', {tipo_lugar: tipo, canal: canalAyuda}, {leer: r => r.json()})
      : await conSesion('/rest/v1/rpc/reportes_para_revisar', { canal }, {leer: r => r.json()});
  } catch (error) {
    // Ya se salió, o hay una lista pedida después: vale lo que pase con esa.
    if (esta !== sesion || turno !== pedidas || cerroSesion(error)) return;
    $('acceso').hidden = true;
    $('revision').hidden = false;
    return avisar('No se pudieron cargar los reportes. Revisá tu conexión y tocá Actualizar.', true);
  }
  if (esta !== sesion || antes !== cambios) return false;
  if (turno < mostrada) return true; // Ya se mostró otra lista posterior a la decisión.
  mostrada = turno;
  const primera = !mapa || $('revision').hidden;
  reportes = datos.map((r, i) => ({ ...r, numero: i + 1 }));
  $('acceso').hidden = true;
  $('revision').hidden = false;
  if (reportes.some(r => !tieneVersion(r))) avisar('Falta la versión de algunos reportes. Tocá Actualizar antes de decidir.', true);
  else avisar('');
  dibujar();
  if (primera) { mapa.invalidateSize(); encuadrar(); }
  return true;
}

$('entrar').onsubmit = async evento => {
  evento.preventDefault();
  $('campos').disabled = true;
  $('error').textContent = '';
  try {
    guardarSesion(await pedirSesion('password', { email: $('correo').value.trim(), password: $('clave').value }));
    $('clave').value = '';
    await cargar();
  } catch (error) {
    $('error').textContent = error.estado === 400 ? 'El correo o la contraseña no coinciden.'
      : error.estado === 429 ? 'Hubo demasiados intentos. Esperá unos minutos y probá de nuevo.'
      : 'No se pudo entrar. Revisá tu conexión y probá de nuevo.';
  }
  $('campos').disabled = false;
};
$('salir').onclick = () => {
  conSesion('/auth/v1/logout?scope=local', {}, {alSalir: true}).catch(() => {}); // También la cierra en Supabase, sin hacer esperar.
  salir();
};
$('actualizar').onclick = cargar;
document.addEventListener('visibilitychange', () => { if (!document.hidden && sesion) cargar(); });
// Las copias de la demo no tienen las cabeceras que protegen esta página.
if (canal === 'produccion') {
  // Al volver con el botón Atrás no mostrar la lista de una sesión cerrada en otra sección.
  window.addEventListener('pagehide', () => { $('revision').hidden = true; });
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
}
if (canal !== 'produccion') $('campos').disabled = true;
else if (sesion) {
  $('acceso').hidden = true;
  cargar();
}
