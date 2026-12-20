import { zonaGPS, celda, centro, enArea, incidentes, vias } from './zonas.js';
import { envioConfigurado, guardar, local } from './datos.js';
import { crearVerificacion } from './verificacion.js';

const $ = id => document.getElementById(id);
const form = $('reporte');
const ICONOS = {
  camino: 'M7 3 4 21M17 3l3 18M12 4v3m0 4v3m0 4v3',
  puente: 'M2 9h20M2 15c4 0 4-6 10-6s6 6 10 6M6 9v9m12-9v9',
  barrio: 'm3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14m6-12v14',
  vivienda: 'm4 11 8-7 8 7v9H4zM10 20v-6h4v6'
};
const ZOOM_MINIMO = 15; // Para marcar un lugar hay que distinguir las calles.
let verificacion, desafio, confirmarGPS;
let zona, origen, fijada, foto, mapa, circulo, zoom, ultima, inicioMapa, alMover, alGuardar, intento = 0, preparando = false, enviando = false;

function opciones(contenedor, nombre, valores) {
  for (const [id, texto] of Object.entries(valores)) {
    const opcion = document.createElement('input');
    opcion.type = 'radio';
    opcion.name = nombre;
    opcion.value = id;
    opcion.required = true;
    const etiqueta = document.createElement('label');
    etiqueta.append(opcion);
    if (nombre === 'incidente') etiqueta.insertAdjacentHTML('beforeend',
      `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONOS[id]}"/></svg>`);
    etiqueta.append(texto);
    $(contenedor).append(etiqueta);
  }
}

function actualizar() {
  $('enviar').disabled = !zona || preparando || enviando || (!local && !desafio);
  $('enviar').textContent = enviando ? 'Enviando…' : preparando ? 'Preparando foto…' : local?.boton ?? 'Enviar reporte';
}

// El mismo mapa muestra la zona del GPS o permite moverlo para marcar un lugar.
function abrirMapa(punto, nivel, marcando) {
  const caja = $('mapaReporte');
  caja.hidden = false;
  caja.classList.toggle('con-marcador', marcando);
  if (!mapa) {
    // Acercar desde el centro mantiene el lugar debajo del marcador.
    mapa = L.map(caja, {
      zoomControl: false, attributionControl: false, boxZoom: false, fadeAnimation: false, maxZoom: 19,
      touchZoom: 'center', scrollWheelZoom: 'center', doubleClickZoom: 'center'
    });
    L.control.attribution({ prefix: false }).addAttribution('© OpenStreetMap').addTo(mapa);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { className: 'base', maxZoom: 19 }).addTo(mapa);
    circulo = L.circle(punto, { radius: 100, color: '#006864', weight: 2, fillOpacity: 0.18, interactive: false });
    zoom = L.control.zoom({ position: 'topright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' });
    mapa.on('moveend', revisarLugar);
  }
  permitirMover(marcando);
  mapa.invalidateSize();
  mapa.setView(punto, nivel, { animate: false });
  if (marcando) circulo.remove(); else circulo.setLatLng(punto).addTo(mapa);
}

// No cambia la vista, el tamaño ni el marcador.
function permitirMover(si) {
  const caja = $('mapaReporte');
  for (const gesto of ['dragging', 'touchZoom', 'scrollWheelZoom', 'doubleClickZoom', 'keyboard']) {
    mapa[gesto][si ? 'enable' : 'disable']();
  }
  caja.tabIndex = si ? 0 : -1;
  caja.setAttribute('aria-hidden', String(!si));
  if (si) zoom.addTo(mapa); else zoom.remove();
}

function fijar(nuevaZona, tipo) {
  zona = nuevaZona;
  origen = tipo;
  fijada = Date.now();
  $('gps').textContent = tipo === 'gps' ? 'Ubicación de tu dispositivo' : 'Lugar marcado en el mapa';
  $('gps').classList.remove('fallo');
  $('ubicar').hidden = $('marcado').hidden = true;
  $('cambiar').hidden = false;
  if (tipo === 'gps') {
    abrirMapa(centro(zona), 16, false);
    alMover(L.latLng(centro(zona)));
  } else permitirMover(false);
  actualizar();
}

// Vuelve a las dos opciones. Conserva el resto del formulario.
function elegirUbicacion() {
  zona = null;
  $('gps').textContent = '¿Dónde es la inundación?';
  $('gps').classList.remove('fallo');
  $('localizar').querySelector('span').textContent = 'Usar mi ubicación';
  $('localizar').disabled = false;
  $('ubicar').hidden = false;
  $('marcado').hidden = $('cambiar').hidden = $('mapaReporte').hidden = true;
  alMover(null);
  actualizar();
}

// Recibe un punto del mapa principal. Uno tocado de cerca queda listo. Los demás se revisan y confirman de cerca.
function usar({ lat, lng, tipo, nivel }) {
  if (enviando) return;
  const nuevo = form.hidden;
  $('resultado').hidden = true;
  form.hidden = false;
  if (nuevo) verificacion?.iniciar();
  if (tipo === 'gps') {
    elegirUbicacion();
    return void localizar();
  }
  ++intento;
  zona = null;
  $('localizar').disabled = false;
  $('ubicar').hidden = $('cambiar').hidden = true;
  $('marcado').hidden = false;
  const listo = tipo === 'toque' && nivel >= ZOOM_MINIMO && enArea(lat, lng);
  abrirMapa([lat, lng], Math.max(nivel, 16), true);
  revisarLugar();
  actualizar();
  if (listo) fijar(celda(lat, lng), 'manual');
}

function marcar() {
  ++intento; // Descarta una búsqueda del GPS que siga en curso.
  // Al cambiar un lugar ya marcado, el mapa sigue donde estaba.
  const cambiando = zona && origen === 'manual';
  zona = null;
  $('ubicar').hidden = $('cambiar').hidden = true;
  $('marcado').hidden = false;
  if (cambiando) permitirMover(true);
  else {
    const { punto, nivel } = inicioMapa();
    abrirMapa(punto, nivel, true);
  }
  revisarLugar();
  actualizar();
  $('mapaReporte').focus({ preventScroll: cambiando });
}

function revisarLugar() {
  if ($('marcado').hidden) return;
  const { lat, lng } = mapa.getCenter();
  alMover(L.latLng(lat, lng));
  const dentro = enArea(lat, lng), cerca = mapa.getZoom() >= ZOOM_MINIMO;
  $('gps').textContent = !dentro ? 'Ese lugar está fuera del área de reportes de Paraguay.'
    : cerca ? 'Mové el mapa hasta el lugar' : 'Acercá el mapa hasta ver las calles';
  $('gps').classList.toggle('fallo', !dentro);
  $('confirmar').disabled = !dentro || !cerca;
}

async function localizar(renovar = false) {
  const turno = ++intento;
  const motivo = renovar ? 'Pasaron más de dos minutos. Volvé a confirmar tu ubicación antes de enviar. ' : '';
  const uso = local ? 'Usamos el GPS para ubicar tu prueba en este dispositivo.'
    : 'Calculamos una zona de unos 100 m de radio. Solo si enviás el reporte se publica esa zona durante 48 horas.';
  const acepta = await confirmarGPS(motivo + uso + ' También podés marcar el lugar a mano.');
  if (turno !== intento) return false;
  if (!acepta) {
    if (renovar) elegirUbicacion();
    return false;
  }
  zona = null;
  actualizar();
  $('gps').textContent = 'Buscando tu ubicación…';
  $('gps').classList.remove('fallo');
  $('localizar').disabled = true;
  return new Promise(resolve => {
    function fallo(mensaje) {
      if (turno !== intento) return resolve(false);
      elegirUbicacion();
      $('gps').textContent = mensaje + ' También podés marcar el lugar en el mapa.';
      $('gps').classList.add('fallo');
      $('localizar').querySelector('span').textContent = 'Reintentar ubicación';
      resolve(false);
    }
    function exito({ coords }) {
      if (turno !== intento) return resolve(false);
      try { fijar(zonaGPS(coords), 'gps'); }
      catch (e) { return fallo(e.message); }
      resolve(true);
    }
    if (!navigator.geolocation) return fallo('Este navegador no permite obtener tu ubicación.');
    navigator.geolocation.getCurrentPosition(exito, e => fallo(e.code === 1
      ? 'Permití el acceso a tu ubicación en el navegador.'
      : 'No pudimos ubicarte. Revisá el GPS y probá otra vez.'),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  });
}

// Al dibujar los píxeles en un lienzo nuevo se descartan el EXIF y el nombre original.
async function prepararFoto(archivo) {
  if ((archivo.type && !archivo.type.startsWith('image/')) || archivo.size > 16 * 1024 * 1024) throw new Error();
  const imagen = await createImageBitmap(archivo);
  try {
    const lienzo = document.createElement('canvas');
    for (const [maxLado, calidad] of [[1280, 0.78], [1280, 0.62], [960, 0.65]]) {
      const escala = Math.min(1, maxLado / Math.max(imagen.width, imagen.height));
      lienzo.width = Math.round(imagen.width * escala);
      lienzo.height = Math.round(imagen.height * escala);
      lienzo.getContext('2d').drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
      const jpeg = await new Promise(ok => lienzo.toBlob(ok, 'image/jpeg', calidad));
      if (jpeg && jpeg.size <= 1048576) return jpeg;
    }
    throw new Error();
  } finally {
    imagen.close();
  }
}

function quitarFoto() {
  const imagen = $('vista').querySelector('img');
  if (foto) URL.revokeObjectURL(imagen.src);
  imagen.removeAttribute('src');
  foto = null;
  $('vista').hidden = true;
  $('adjuntar').hidden = false;
}

function limpiarFormulario() {
  form.reset();
  quitarFoto();
  $('error').textContent = '';
  elegirUbicacion();
}

async function enviar(e) {
  e.preventDefault();
  if (enviando || preparando || !zona || (!local && !desafio)) return;
  enviando = true;
  actualizar();
  $('error').textContent = '';
  try {
    form.inert = true;
    // Una lectura del GPS vence a los dos minutos. Un lugar marcado no depende de dónde está el dispositivo.
    if (origen === 'gps' && Date.now() - fijada > 120000 && !await localizar(true)) {
      form.inert = false;
      $('localizar').focus();
      return;
    }
    const conFoto = await guardar({ ...zona, origen, incidente: form.elements.incidente.value, via: form.elements.via.value,
      descripcion: $('descripcion').value.trim() }, foto, desafio);
    verificacion?.quitar();
    alGuardar();
    ultima = zona;
    limpiarFormulario();
    form.hidden = true;
    $('resultado').hidden = false;
    $('resultado').querySelector('p').textContent = local?.exito ??
      'Listo. Tu reporte ya se ve en el mapa como “sin verificar”.' + (conFoto ? '' : ' La foto no se pudo guardar. No hace falta que lo reenvíes.');
    $('ver').focus();
  } catch (e) {
    verificacion?.iniciar();
    $('error').textContent = {
      verificacion_invalida: 'La verificación no fue válida. Esperá a que se renueve y probá de nuevo.',
      verificacion_no_disponible: 'No pudimos verificar el envío. Probá de nuevo en unos minutos.',
      zona_repetida: 'Ya enviaste un reporte para esta zona en los últimos 10 minutos.',
      limite_horario: 'Alcanzaste el límite de seis reportes por hora. Probá más tarde.'
    }[e.message] || local?.error || 'No pudimos confirmar el envío. Revisá tu conexión y probá de nuevo.';
  } finally {
    form.inert = false;
    enviando = false;
    actualizar();
  }
}

// `desde` indica el punto y el zoom donde empieza el mapa para marcar. `mover` recibe el lugar marcado, o null.
// `guardado` avisa que hay un reporte nuevo para dibujar en el mapa.
export function iniciar(alVer, desde, mover, guardado, pedirPermiso) {
  confirmarGPS = pedirPermiso;
  inicioMapa = desde;
  alMover = mover;
  alGuardar = guardado;
  $('privacidad').textContent = local?.privacidad ??
    'Durante 48 h, todos pueden ver la zona aproximada, la hora, qué se inundó y si se puede pasar. La foto y el texto quedan privados para revisión.';
  form.hidden = false;
  if (local) {
    actualizar();
  } else if (envioConfigurado) {
    verificacion = crearVerificacion(valor => { desafio = valor; actualizar(); });
    verificacion.iniciar();
  } else {
    $('verificacion').textContent = 'El envío de reportes no está configurado. No se puede enviar el reporte.';
  }
  opciones('incidentes', 'incidente', incidentes);
  opciones('vias', 'via', vias);
  $('localizar').onclick = () => localizar();
  $('marcar').onclick = marcar;
  $('confirmar').onclick = () => {
    mapa.stop();
    const { lat, lng } = mapa.getCenter();
    if (!enArea(lat, lng) || mapa.getZoom() < ZOOM_MINIMO) return revisarLugar();
    fijar(celda(lat, lng), 'manual');
    $('cambiar').focus({ preventScroll: true });
  };
  $('cancelar').onclick = () => { elegirUbicacion(); $('marcar').focus(); };
  $('cambiar').onclick = () => {
    if (origen === 'manual') return marcar();
    elegirUbicacion();
    $('localizar').focus();
  };
  $('camara').onclick = () => $('tomar').click();
  $('galeria').onclick = () => $('elegir').click();
  $('quitar').onclick = quitarFoto;
  for (const input of form.querySelectorAll('[type=file]')) input.onchange = async () => {
    const archivo = input.files[0];
    if (!archivo) return;
    input.value = '';
    preparando = true;
    actualizar();
    $('error').textContent = '';
    $('camara').disabled = $('galeria').disabled = true;
    try {
      foto = await prepararFoto(archivo);
      $('vista').querySelector('img').src = URL.createObjectURL(foto);
      $('vista').hidden = false;
      $('adjuntar').hidden = true;
    } catch {
      $('error').textContent = 'No se pudo preparar la foto. Probá con una imagen más chica o enviá sin foto.';
    } finally {
      $('camara').disabled = $('galeria').disabled = preparando = false;
      actualizar();
    }
  };
  form.onsubmit = enviar;
  $('ver').onclick = () => alVer(ultima);
  $('otro').onclick = () => {
    $('resultado').hidden = true;
    form.hidden = false;
    verificacion?.iniciar();
    $('localizar').focus();
  };
  return { usar };
}
