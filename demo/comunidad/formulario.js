import { horaPY, zonaGPS, incidentes, vias } from './zonas.js';

const $ = selector => document.querySelector(selector);
const form = $('form');
let zona, fijada, foto, preparando = false, enviando = false;

function reloj() {
  $('#hora').textContent = horaPY(Date.now());
}
reloj();
setInterval(reloj, 30000);

$('#inicio').hidden = true;
form.hidden = false;
$('#demo').hidden = false;
for (const [id, nombre] of Object.entries(incidentes)) {
  $('#incidente').add(new Option(nombre, id));
}
for (const [id, nombre] of Object.entries(vias)) {
  const opcion = document.createElement('input');
  opcion.type = 'radio';
  opcion.name = 'via';
  opcion.value = id;
  opcion.required = true;
  const etiqueta = document.createElement('label');
  etiqueta.append(opcion, nombre);
  $('#vias').append(etiqueta);
}

function actualizar() {
  $('#enviar').disabled = !zona || preparando || enviando;
  $('#enviar').textContent = enviando ? 'Guardando…' : preparando ? 'Preparando foto…'
    : 'Probar reporte';
}

let simulada = false;
function localizar(simular = false) {
  simulada = simular;
  zona = null;
  actualizar();
  $('#gps').textContent = 'Buscando tu ubicación…';
  $('#gps').classList.remove('fallo');
  $('#localizar').disabled = $('#simular').disabled = true;
  return new Promise(resolve => {
    function fallo(mensaje) {
      $('#gps').textContent = mensaje;
      $('#gps').classList.add('fallo');
      $('#localizar').disabled = $('#simular').disabled = false;
      $('#localizar').textContent = 'Reintentar ubicación';
      resolve(false);
    }
    function exito({ coords }) {
      try { zona = zonaGPS(coords); }
      catch (e) { return fallo(e.message); }
      fijada = Date.now();
      $('#gps').textContent = simulada ? 'Encarnación · Simulación' : 'Zona ubicada por GPS';
      $('#localizar').hidden = $('#simular').hidden = true;
      $('.fila small').textContent = 'El mapa mostrará la zona aproximada, con un radio de 100 m.';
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
$('#localizar').onclick = () => localizar();
$('#simular').onclick = () => localizar(true);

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

$('#camara').onclick = () => $('#tomar').click();
$('#galeria').onclick = () => $('#elegir').click();
for (const input of form.querySelectorAll('[type=file]')) {
  input.onchange = async () => {
    const archivo = input.files[0];
    if (!archivo) return;
    input.value = '';
    preparando = true;
    actualizar();
    $('#error').textContent = '';
    $('#camara').disabled = $('#galeria').disabled = true;
    try {
      foto = await prepararFoto(archivo);
      $('#vista img').src = URL.createObjectURL(foto);
      $('#vista').hidden = false;
      $('#adjuntar').hidden = true;
    } catch {
      $('#error').textContent = 'No se pudo preparar la foto. Probá con una imagen más chica o enviá sin foto.';
    } finally {
      $('#camara').disabled = $('#galeria').disabled = preparando = false;
      actualizar();
    }
  };
}

function quitarFoto() {
  if (foto) URL.revokeObjectURL($('#vista img').src);
  $('#vista img').removeAttribute('src');
  foto = null;
  $('#vista').hidden = true;
  $('#adjuntar').hidden = false;
}
$('#quitar').onclick = quitarFoto;

function registrar({fila,columna,incidente,via}) {
  const ahora=Date.now();
  const registros=JSON.parse(sessionStorage.getItem('mapa-inuncaciones-py/demo/v1') || '[]')
    .filter(z => ahora - Date.parse(z.ultimo) < 48*3600000);
  registros.push({fila,columna,incidente,via,ultimo:new Date(ahora).toISOString()});
  sessionStorage.setItem('mapa-inuncaciones-py/demo/v1',JSON.stringify(registros));
  return 'Prueba completada. Solo vos ves este reporte en esta pestaña. Volvé al mapa para ver la zona y su contador.';
}

form.onsubmit = async e => {
  e.preventDefault();
  if (enviando || preparando || !zona) return;
  enviando = true;
  actualizar();
  $('#error').textContent = '';
  try {
    if (Date.now() - fijada > 120000 && !await localizar(simulada)) {
      $('#localizar').hidden = $('#simular').hidden = false;
      $('#localizar').focus();
      return;
    }
    const reporte = { ...zona, incidente: $('#incidente').value, via: form.elements.via.value };
    form.inert = true;
    $('#resultado p').textContent = registrar(reporte);
    $('#ver').href = '../#prueba';
    form.hidden = true;
    form.reset();
    quitarFoto();
    $('#resultado').hidden = false;
    $('#ver').focus();
  } catch (e) {
    $('#error').textContent = 'No pudimos guardar la prueba en esta pestaña. Permití el almacenamiento del sitio y probá de nuevo.';
  } finally {
    form.inert = false;
    enviando = false;
    actualizar();
  }
};
