import { zonaGPS, centro, incidentes, vias } from './zonas.js';

const $ = id => document.getElementById(id);
const form = $('reporte');
const ICONOS = {
  camino: 'M7 3 4 21M17 3l3 18M12 4v3m0 4v3m0 4v3',
  puente: 'M2 9h20M2 15c4 0 4-6 10-6s6 6 10 6M6 9v9m12-9v9',
  barrio: 'm3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14m6-12v14',
  vivienda: 'm4 11 8-7 8 7v9H4zM10 20v-6h4v6'
};
let zona, fijada, foto, mapa, circulo, ultima, preparando = false, enviando = false, simulada = false;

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
  $('enviar').disabled = !zona || preparando || enviando;
  $('enviar').textContent = enviando ? 'Guardando…' : preparando ? 'Preparando foto…' : 'Probar reporte';
}

function mostrarZona() {
  const punto = centro(zona);
  $('mapaReporte').hidden = false;
  if (!mapa) {
    mapa = L.map('mapaReporte', {
      zoomControl: false, attributionControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false,
      doubleClickZoom: false, boxZoom: false, keyboard: false, fadeAnimation: false
    });
    L.control.attribution({ prefix: false }).addAttribution('© OpenStreetMap').addTo(mapa);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { className: 'base' }).addTo(mapa);
    circulo = L.circle(punto, { radius: 100, color: '#006864', weight: 2, fillOpacity: 0.18, interactive: false });
  }
  mapa.invalidateSize();
  mapa.setView(punto, 16, { animate: false });
  circulo.setLatLng(punto).addTo(mapa);
}

function localizar(simular = false) {
  simulada = simular;
  zona = null;
  actualizar();
  $('gps').textContent = 'Buscando tu ubicación…';
  $('gps').classList.remove('fallo');
  $('localizar').disabled = $('simular').disabled = true;
  return new Promise(resolve => {
    function fallo(mensaje) {
      $('gps').textContent = mensaje;
      $('gps').classList.add('fallo');
      $('localizar').disabled = $('simular').disabled = false;
      $('localizar').querySelector('span').textContent = 'Reintentar ubicación';
      $('ubicar').hidden = false;
      resolve(false);
    }
    function exito({ coords }) {
      try { zona = zonaGPS(coords); }
      catch (e) { return fallo(e.message); }
      fijada = Date.now();
      $('gps').textContent = simulada ? 'Encarnación, ubicación simulada' : 'Ubicación de tu dispositivo';
      $('ubicar').hidden = true;
      mostrarZona();
      actualizar();
      resolve(true);
    }
    if (simular) return exito({ coords: { latitude: -27.33, longitude: -55.83, accuracy: 25 } });
    if (!navigator.geolocation) return fallo('Este navegador no permite obtener tu ubicación.');
    navigator.geolocation.getCurrentPosition(exito, e => fallo(e.code === 1
      ? 'Permití el acceso a tu ubicación en el navegador.'
      : 'No pudimos ubicarte. Revisá el GPS y probá otra vez.'),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  });
}

// Al dibujar los píxeles en un lienzo nuevo se descartan el EXIF y el nombre original.
async function prepararFoto(archivo) {
  if (!archivo.type.startsWith('image/') || archivo.size > 16 * 1024 * 1024) throw new Error();
  const imagen = await createImageBitmap(archivo);
  const lienzo = document.createElement('canvas');
  const escala = Math.min(1, 1280 / Math.max(imagen.width, imagen.height));
  lienzo.width = Math.round(imagen.width * escala);
  lienzo.height = Math.round(imagen.height * escala);
  lienzo.getContext('2d').drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  imagen.close();
  const jpeg = await new Promise(ok => lienzo.toBlob(ok, 'image/jpeg', 0.78));
  if (!jpeg || jpeg.size > 1048576) throw new Error();
  return jpeg;
}

function quitarFoto() {
  const imagen = $('vista').querySelector('img');
  if (foto) URL.revokeObjectURL(imagen.src);
  imagen.removeAttribute('src');
  foto = null;
  $('vista').hidden = true;
  $('adjuntar').hidden = false;
}

function registrar({ fila, columna, incidente, via }) {
  const ahora = Date.now();
  const registros = JSON.parse(sessionStorage.getItem('mapa-inuncaciones-py/demo/v1') || '[]')
    .filter(z => ahora - Date.parse(z.ultimo) < 48 * 3600000);
  registros.push({ fila, columna, incidente, via, ultimo: new Date(ahora).toISOString() });
  sessionStorage.setItem('mapa-inuncaciones-py/demo/v1', JSON.stringify(registros));
}

function reiniciar() {
  form.reset();
  quitarFoto();
  zona = null;
  $('gps').textContent = 'Ubicación del dispositivo';
  $('localizar').querySelector('span').textContent = 'Usar mi ubicación';
  $('localizar').disabled = $('simular').disabled = false;
  $('ubicar').hidden = false;
  $('mapaReporte').hidden = true;
  $('error').textContent = '';
  actualizar();
}

async function enviar(e) {
  e.preventDefault();
  if (enviando || preparando || !zona) return;
  enviando = true;
  actualizar();
  $('error').textContent = '';
  try {
    if (Date.now() - fijada > 120000 && !await localizar(simulada)) {
      $('localizar').focus();
      return;
    }
    registrar({ ...zona, incidente: form.elements.incidente.value, via: form.elements.via.value });
    ultima = zona;
    reiniciar();
    form.hidden = true;
    $('resultado').hidden = false;
    $('resultado').querySelector('p').textContent = 'Prueba completada. Solo vos ves este reporte, en esta pestaña.';
    $('ver').focus();
  } catch {
    $('error').textContent = 'No pudimos guardar la prueba en esta pestaña. Permití el almacenamiento del sitio y probá de nuevo.';
  } finally {
    enviando = false;
    actualizar();
  }
}

export function iniciar(alVer) {
  opciones('incidentes', 'incidente', incidentes);
  opciones('vias', 'via', vias);
  $('localizar').onclick = () => localizar();
  $('simular').onclick = () => localizar(true);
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
    $('localizar').focus();
  };
}
