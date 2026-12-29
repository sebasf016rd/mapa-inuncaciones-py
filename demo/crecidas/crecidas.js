'use strict';
// Visor de crecidas de los ríos Paraguay y Paraná.
// Un solo juego de teselas guarda, por píxel de 30 m, la cota de desborde (F) y la posición a lo largo
// del eje del río. niveles.json trae la cota del agua a lo largo del eje para cada día y escenario.
// El navegador calcula: profundidad = cota del agua en esa posición − F. Así cualquier día o escenario
// (e incluso los intermedios, para la transición) sale de las mismas teselas. Formato: herramientas/CRECIDAS.md

const $ = id => document.getElementById(id);
const fmt = (v, d = 2) => v.toLocaleString('es-PY', {minimumFractionDigits: d, maximumFractionDigits: d});

const map = L.map('mapa', {zoomControl: true, attributionControl: false, fadeAnimation: false, minZoom: 5, maxZoom: 18});
L.control.attribution({position: 'bottomleft', prefix: false})
  .addAttribution('Niveles: DMH/DINAC vía GEOlab AEP · Altimetría: NASA/CNES SWOT, ICESat-2 · DEM: Copernicus, FABDEM V1-2 (Hawker et al. 2022, CC BY-NC-SA 4.0) en zonas urbanas OSM (ODbL)').addTo(map);
const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  {maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const satelite = L.layerGroup([
  L.tileLayer(esri + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', {maxZoom: 19, maxNativeZoom: 18,
    attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics y la comunidad GIS'}),
  L.tileLayer(esri + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {maxZoom: 19, maxNativeZoom: 18})
]);
L.control.layers({'Mapa': osm, 'Satélite': satelite}, null, {position: 'topright'}).addTo(map);
map.setView([-24.5, -57.5], 6);
// El panel cambia de alto al cargar los datos y al abrir las reglas. El mapa sigue el tamaño de su lugar:
// sin esto, el centro que usa Leaflet queda corrido y un punto consultado puede quedar tapado.
new ResizeObserver(() => map.invalidateSize({animate: false})).observe(map.getContainer());

// Rampa de profundidad (0 a 3 m) precalculada en 64 pasos: [r, g, b, a].
const RAMPA = (() => {
  const paradas = [[0, [159, 211, 242, 140]], [1.2, [61, 143, 209, 175]], [3, [10, 61, 143, 205]]];
  const out = [];
  for (let i = 0; i < 64; i++) {
    const d = i / 63 * 3;
    let k = 0; while (k < paradas.length - 2 && d > paradas[k + 1][0]) k++;
    const [d0, c0] = paradas[k], [d1, c1] = paradas[k + 1], t = Math.min(1, Math.max(0, (d - d0) / (d1 - d0)));
    out.push(c0.map((v, j) => Math.round(v + (c1[j] - v) * t)));
  }
  return out;
})();
const CAUCE = [43, 131, 186, 215];

let IDX, NIV, W = [];          // índice de teselas, niveles y cotas del agua por escenario (cm)
let pos = 0;                   // posición en la barra (fraccionaria: permite transiciones)

// Tanto el dibujo como la ficha comparan centímetros enteros en los escenarios de la tabla.
const umbralCm = f => Math.round((IDX.f0 + f * IDX.fpaso) * 100);
const distanciaCm = cm => cm < 10 ? 'menos de 0,1 m' : fmt(cm / 100, 1) + ' m';

function decodificarNiveles(n) {
  // Cada escenario trae la cota del agua cada `spaso` km en cm, como diferencias sucesivas.
  W = n.escenarios.map(e => {
    const a = new Float32Array(e.wse.length);
    let v = 0;
    for (let i = 0; i < a.length; i++) {
      if (!Number.isInteger(e.wse[i])) throw new Error('Cota inválida');
      v += e.wse[i];
      a[i] = v;
    }
    return a;
  });
  const valido = new Uint8Array(W[0].length);
  for (const [c0, c1] of n.validos) for (let c = c0; c <= c1 && c < valido.length; c++) valido[c] = 1;
  n.valido = valido;
}

function aguaEnCm(c, p) {
  if (!NIV.valido[c]) return NaN;
  const k = Math.floor(p), n = Math.min(k + 1, W.length - 1), a = W[k], b = W[n], e = NIV.escenarios;
  // Entre la última lectura y el primer escenario hipotético no hay niveles intermedios: se pasa de uno al otro.
  const t = (e[k].tipo === 'serie') === (e[n].tipo === 'serie') ? p - k : Math.round(p - k);
  return t === 0 ? a[c] : a[c] + (b[c] - a[c]) * t;
}

const activas = new Set(), fallidas = new Set(), demoradas = new Set();
// Sin la imagen, la zona se ve igual que si estuviera seca: se dice, tanto si falló como si todavía no llegó.
const avisarFallas = () => {
  $('fallaTeselas').hidden = !fallidas.size && !demoradas.size;
  const texto = (fallidas.size ? 'No se pudo cargar toda la simulación de esta zona.' : 'La simulación de esta zona todavía se está cargando.') +
    ' Lo que falta no se ve, aunque esté inundado.';
  if ($('fallaTeselas').textContent !== texto) $('fallaTeselas').textContent = texto;
};
const Crecida = L.GridLayer.extend({
  createTile(coords, listo) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const z = coords.z, ys = IDX.teselas[z]?.[coords.x];
    if (!ys || !ys.includes(coords.y)) { setTimeout(() => listo(null, c), 0); return c; }
    const img = new Image();
    img.decoding = 'async';
    let entregada = false;
    const entregar = () => { if (!entregada) listo(null, c); entregada = true; };
    const demora = setTimeout(() => { demoradas.add(c); avisarFallas(); }, 2500);
    let reintento;
    // Al salir de la vista se corta la descarga: si llegara después, quedaría guardada y se seguiría pintando.
    c._soltar = () => {
      clearTimeout(demora);
      clearTimeout(reintento);
      img.onload = img.onerror = null;
      img.removeAttribute('src');
      for (const lista of [activas, fallidas, demoradas]) lista.delete(c);
      avisarFallas();
    };
    img.onload = () => {
      const t = document.createElement('canvas'); t.width = t.height = 256;
      const g = t.getContext('2d', {willReadFrequently: true});
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, 256, 256).data;
      const cad = new Uint16Array(65536), F = new Float32Array(65536);
      for (let i = 0, j = 0; i < 65536; i++, j += 4) {
        if (px[j + 3] < 255) { F[i] = NaN; continue; }
        const v = (px[j] << 16) | (px[j + 1] << 8) | px[j + 2];
        cad[i] = v >>> 12;
        const f = v & 4095;
        F[i] = f === 0 ? -Infinity : umbralCm(f);
      }
      c._d = {cad, F, z, x: coords.x, y: coords.y, ctx: c.getContext('2d'), im: null};
      activas.add(c);
      clearTimeout(demora);
      fallidas.delete(c);
      demoradas.delete(c);
      avisarFallas();
      pintar(c);
      entregar();
    };
    const direccion = `teselas/${z}/${coords.x}/${coords.y}.png`;
    let intentos = 0;
    img.onerror = () => {
      entregar();
      clearTimeout(demora);
      demoradas.delete(c);
      fallidas.add(c);
      avisarFallas();
      reintento = setTimeout(() => { img.src = direccion + '?' + ++intentos; }, Math.min(60000, 3000 * 2 ** intentos));
    };
    img.src = direccion;
    return c;
  }
});
const capa = new Crecida({minZoom: 5, maxZoom: 18, minNativeZoom: 6, maxNativeZoom: 12, className: 'crecida', zIndex: 5});
capa.on('tileunload', ({tile}) => tile._soltar?.());

function pintar(c) {
  const d = c._d; if (!d) return;
  if (!d.im) d.im = d.ctx.createImageData(256, 256);
  const o = d.im.data, {cad, F} = d;
  // Cota del agua por posición, una sola vez por tesela y cuadro.
  const cache = new Map();
  for (let i = 0, j = 0; i < 65536; i++, j += 4) {
    const f = F[i];
    if (f !== f) { o[j + 3] = 0; continue; }           // NaN: fuera del área de cálculo
    if (f === -Infinity) { o[j] = CAUCE[0]; o[j + 1] = CAUCE[1]; o[j + 2] = CAUCE[2]; o[j + 3] = CAUCE[3]; continue; }
    const ci = cad[i];
    let w = cache.get(ci); if (w === undefined) { w = aguaEnCm(ci, pos); cache.set(ci, w); }
    const p = w - f;
    if (!(p > 0)) { o[j + 3] = 0; continue; }
    const r = RAMPA[Math.min(63, (p / 300 * 63) | 0)];
    o[j] = r[0]; o[j + 1] = r[1]; o[j + 2] = r[2]; o[j + 3] = r[3];
  }
  d.ctx.putImageData(d.im, 0, 0);
}

let pendiente = false;
function repintar() {
  if (pendiente) return; pendiente = true;
  requestAnimationFrame(() => { pendiente = false; activas.forEach(pintar); });
}

// ---- Panel ----
let mostrado;
function mostrar() {
  const e = NIV.escenarios[Math.round(pos)];
  // Un globo abierto habla del escenario anterior. Entre dos escenarios el agua dibujada tampoco es la del globo.
  if (mostrado && (e !== mostrado || !Number.isInteger(pos))) map.closePopup();
  $('tiempo').value = pos;
  // El agua y el deslizador se interpolan en cada cuadro. La tabla cambia solo de escenario.
  if (e === mostrado) return;
  mostrado = e;
  $('tipo').textContent = e.tipo === 'serie' ? 'Simulación del mapa' : 'Escenario hipotético';
  $('etiqueta').textContent = e.etiqueta;
  $('area').textContent = e.km2 != null ? `Área inundada: ${Math.round(e.km2).toLocaleString('es-PY')} km² fuera del cauce` : '';
  const filas = NIV.reglas.map(r => {
    const v = e.reglas?.[r.id];
    return `<tr><td>${r.nombre}</td><td>${r.rio}</td><td>${v == null ? '–' : fmt(v) + ' m'}</td></tr>`;
  });
  $('tablaReglas').innerHTML = filas.join('');
  $('tiempo').setAttribute('aria-valuetext', e.etiqueta);
}

let reproduciendo = false, ultimo = 0;
const VEL = 1.6;  // pasos por segundo
function paso(ts) {
  if (!reproduciendo) return;
  const dt = ultimo ? (ts - ultimo) / 1000 : 0; ultimo = ts;
  const max = NIV.escenarios.length - 1;
  // Los escenarios hipotéticos van más lento: se los mira más.
  const vel = NIV.escenarios[Math.floor(pos)].tipo === 'serie' ? VEL : VEL / 2.5;
  pos = Math.min(max, pos + dt * vel);
  repintar(); mostrar();
  if (pos >= max) return parar();
  requestAnimationFrame(paso);
}
function reproducir() {
  if (pos >= NIV.escenarios.length - 1) pos = 0;
  reproduciendo = true; ultimo = 0;
  $('icono').setAttribute('d', 'M7 5h4v14H7zM13 5h4v14h-4z'); $('play').setAttribute('aria-label', 'Pausar');
  requestAnimationFrame(paso);
}
function parar() {
  reproduciendo = false;
  if (!NIV) return;
  // Queda en un día o escenario entero: el mapa, el título y los globos dicen lo mismo.
  pos = Math.round(pos);
  repintar(); mostrar();
  $('icono').setAttribute('d', 'M8 5v14l11-7z'); $('play').setAttribute('aria-label', 'Reproducir');
}
// Se habilitan al final, con los niveles ya cargados.
$('play').disabled = $('tiempo').disabled = true;
$('play').addEventListener('click', () => reproduciendo ? parar() : reproducir());
$('tiempo').addEventListener('input', e => { const valor = +e.target.value; parar(); pos = valor; repintar(); mostrar(); });
// Con el teclado se pasa de a un día o escenario: el paso de la barra es mucho más chico, para poder arrastrarla.
$('tiempo').addEventListener('keydown', e => {
  const paso = {ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1}[e.key];
  if (!paso || !NIV) return;
  e.preventDefault();
  parar();
  pos = Math.max(0, Math.min(NIV.escenarios.length - 1, pos + paso));
  repintar(); mostrar();
});
$('tiempo').addEventListener('change', e => { pos = Math.round(+e.target.value); repintar(); mostrar(); });

// Consulta de un punto: decodifica el píxel de la tesela de máxima resolución.
const ZN = 12;
let turnoConsulta = 0;
async function consultar(punto, lugar = '', globo) {
  if (!IDX) return;
  const turno = ++turnoConsulta;
  map.closePopup();
  // Se consulta siempre un día o escenario entero, el mismo que queda dibujado.
  if (reproduciendo || !Number.isInteger(pos)) parar();
  const consultado = pos;
  const p = map.project(punto, ZN), x = Math.floor(p.x / 256), y = Math.floor(p.y / 256);
  let txt = 'Fuera del área simulada.';
  if (IDX.teselas[ZN]?.[x]?.includes(y)) {
    const img = new Image(); img.src = `teselas/${ZN}/${x}/${y}.png`;
    try {
      await img.decode();
      const t = document.createElement('canvas'); t.width = t.height = 256;
      const g = t.getContext('2d'); g.drawImage(img, 0, 0);
      const [r, gg, b, a] = g.getImageData(Math.floor(p.x) - x * 256, Math.floor(p.y) - y * 256, 1, 1).data;
      if (a !== 255) txt = 'Fuera del área simulada o sin agua en ningún escenario.';
      else {
        const v = (r << 16) | (gg << 8) | b, f = v & 4095, c = v >>> 12;
        if (f === 0) txt = 'Cauce permanente del río.';
        else {
          const F = umbralCm(f), w = aguaEnCm(c, consultado), prof = w - F;
          if (!Number.isFinite(prof)) txt = 'Sin datos de nivel para este punto.';
          else if (prof > 0) txt = `<b>Profundidad estimada: ${distanciaCm(prof)}</b><br>Cota del agua ${fmt(w / 100, 1)} m · terreno ${fmt(F / 100, 1)} m`;
          else txt = 'Seco en este escenario.<br>' + (prof === 0 ? 'El nivel coincide con la cota de desborde.'
            : `Falta que el río suba ${distanciaCm(-prof)}.`);
        }
      }
    } catch { txt = 'No se pudo leer el punto.'; }
  }
  if (turno !== turnoConsulta || pos !== consultado) return;  // Mientras se leía se consultó otro punto o cambió el escenario.
  L.popup(globo).setLatLng(punto).setContent(txt + '<br><small>' + lugar + NIV.escenarios[consultado].etiqueta + '</small>').openOn(map);
}
// Tocar el mapa también deja sin efecto una ubicación que se estaba buscando: si no, llegaría después y taparía este punto.
map.on('click', ev => { ++turnoGPS; avisar(''); consultar(ev.latlng); });

// Mi ubicación, como en el mapa principal: se avisa antes de pedir el permiso y el punto se redondea
// a una zona de unos 140 m. Ahí quedan la marca y la consulta.
const estadoGPS = L.DomUtil.create('p', 'estado-gps');
estadoGPS.setAttribute('role', 'status');
// Un aviso queda a la vista hasta el próximo intento o hasta que se toca el mapa.
function avisar(texto) { estadoGPS.textContent = texto; estadoGPS.hidden = !texto; }
avisar('');
let turnoGPS = 0, marca;

// El permiso previo del navegador no sustituye el aviso sobre el uso de esta lectura.
function confirmarGPS() {
  const dialogo = $('permisoGPS');
  if (dialogo.open || !dialogo.showModal) return Promise.resolve(false);
  dialogo.returnValue = 'cancelar';
  $('omitirGPS').onclick = () => dialogo.close('cancelar');
  $('aceptarGPS').onclick = () => dialogo.close('aceptar');
  dialogo.showModal();
  return new Promise(resolve => {
    dialogo.addEventListener('close', () => resolve(dialogo.returnValue === 'aceptar'), {once: true});
  });
}

async function miUbicacion() {
  avisar('');
  if (!navigator.geolocation) return avisar('Tu navegador no permite obtener la ubicación.');
  if (!await confirmarGPS()) return;
  const turno = ++turnoGPS;
  // El punto que se había tocado ya no vale, tampoco si todavía se estaba leyendo.
  ++turnoConsulta;
  map.closePopup();
  avisar('Buscando tu ubicación…');
  navigator.geolocation.getCurrentPosition(p => {
    if (turno !== turnoGPS) return;
    avisar('');
    const punto = L.latLng(Math.round(p.coords.latitude * 800) / 800, Math.round(p.coords.longitude * 750) / 750);
    // La marca es un elemento de la página y no un círculo de Leaflet: crecidas.css les da tamaño de ícono a todos los SVG.
    marca ??= L.marker(punto, {interactive: false, keyboard: false, icon: L.divIcon({className: 'marca-gps', iconSize: [22, 22]})});
    marca.setLatLng(punto).addTo(map);
    map.setView(punto, 14, {animate: false});
    // El globo se apoya sobre la marca, sin taparla.
    consultar(punto, 'Tu zona aproximada · ', {offset: [0, -4]});
  }, () => {
    if (turno === turnoGPS) avisar('No pudimos obtener tu ubicación. Revisá el permiso de ubicación del navegador.');
  }, {enableHighAccuracy: true, timeout: 15000});
}

const Ubicacion = L.Control.extend({
  options: {position: 'bottomright'},
  onAdd(mapa) {
    const caja = L.DomUtil.create('div', 'ubicacion');
    caja.append(estadoGPS);
    const boton = L.DomUtil.create('button', '', caja);
    boton.type = 'button';
    boton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/><circle cx="12" cy="12" r="1.5"/></svg>Mi ubicación';
    boton.onclick = miUbicacion;
    L.DomEvent.disableClickPropagation(caja);
    // En el celular el crédito ocupa todo el ancho y varias líneas: el botón queda encima de él.
    const credito = mapa.getContainer().querySelector('.leaflet-control-attribution');
    new ResizeObserver(() => { caja.style.marginBottom = credito.offsetHeight + 10 + 'px'; }).observe(credito);
    return caja;
  }
});

const leer = ruta => fetch(ruta).then(r => { if (!r.ok) throw new Error('Error ' + r.status); return r.json(); });
Promise.all([leer('teselas/indice.json'), leer('niveles.json')]).then(([i, n]) => {
  decodificarNiveles(n);
  IDX = i; NIV = n;
  const t = $('tiempo'); t.max = n.escenarios.length - 1;
  $('ejeIni').textContent = n.escenarios[0].etiqueta;
  const s = n.escenarios.findIndex(e => e.tipo !== 'serie');
  $('ejeMed').textContent = s > 0 ? n.escenarios[s].etiqueta : '';
  $('ejeFin').textContent = n.escenarios.at(-1).etiqueta;
  pos = Math.max(0, s > 0 ? s - 1 : 0);   // abre en el último día con lecturas
  // Abre sobre Asunción y alrededores: de lejos (todo el país) el agua se ve como un hilo.
  map.setView([-25.45, -57.75], map.getSize().x < 600 ? 9 : 10);
  capa.addTo(map);
  // El botón aparece con los datos: sin ellos no hay profundidad que estimar.
  new Ubicacion().addTo(map);
  mostrar();
  $('play').disabled = $('tiempo').disabled = false;
}).catch(() => { $('tipo').textContent = 'No se pudieron cargar los datos de la simulación. Recargá la página.'; });
