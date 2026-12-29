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

let IDX, NIV, W = [];          // índice de teselas, niveles y cotas del agua por escenario (Float32Array, m)
let pos = 0;                   // posición en la barra (fraccionaria: permite transiciones)

function decodificarNiveles(n) {
  // Cada escenario trae la cota del agua cada `spaso` km en cm, como diferencias sucesivas.
  W = n.escenarios.map(e => {
    const a = new Float32Array(e.wse.length);
    let v = 0;
    for (let i = 0; i < a.length; i++) { v += e.wse[i]; a[i] = v / 100; }
    return a;
  });
  const valido = new Uint8Array(W[0].length);
  for (const [c0, c1] of n.validos) for (let c = c0; c <= c1 && c < valido.length; c++) valido[c] = 1;
  n.valido = valido;
}

function aguaEn(c, p) {
  if (!NIV.valido[c]) return -Infinity;
  const k = Math.floor(p), t = p - k, a = W[k], b = W[Math.min(k + 1, W.length - 1)];
  return a[c] + (b[c] - a[c]) * t;
}

const activas = new Set();
const Crecida = L.GridLayer.extend({
  createTile(coords, listo) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const z = coords.z, ys = IDX.teselas[z]?.[coords.x];
    if (!ys || !ys.includes(coords.y)) { setTimeout(() => listo(null, c), 0); return c; }
    const img = new Image();
    img.decoding = 'async';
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
        F[i] = f === 0 ? -Infinity : IDX.f0 + f * IDX.fpaso;
      }
      c._d = {cad, F, z, x: coords.x, y: coords.y, ctx: c.getContext('2d'), im: null};
      activas.add(c);
      pintar(c);
      listo(null, c);
    };
    img.onerror = () => listo(null, c);
    img.src = `teselas/${z}/${coords.x}/${coords.y}.png`;
    return c;
  }
});
const capa = new Crecida({minZoom: 5, maxZoom: 18, minNativeZoom: 6, maxNativeZoom: 12, className: 'crecida', zIndex: 5});
capa.on('tileunload', e => activas.delete(e.tile));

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
    let w = cache.get(ci); if (w === undefined) { w = aguaEn(ci, pos); cache.set(ci, w); }
    const p = w - f;
    if (p <= 0) { o[j + 3] = 0; continue; }
    const r = RAMPA[Math.min(63, (p / 3 * 63) | 0)];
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
function mostrar() {
  const e = NIV.escenarios[Math.round(pos)];
  $('tipo').textContent = e.tipo === 'serie' ? 'Lecturas DMH (simulado)' : 'Escenario hipotético';
  $('etiqueta').textContent = e.etiqueta;
  $('area').textContent = e.km2 != null ? `Área inundada: ${Math.round(e.km2).toLocaleString('es-PY')} km² fuera del cauce` : '';
  const filas = NIV.reglas.map(r => {
    const v = e.reglas?.[r.id];
    return `<tr><td>${r.nombre}</td><td>${r.rio}</td><td>${v == null ? '–' : fmt(v) + ' m'}</td></tr>`;
  });
  $('tablaReglas').innerHTML = filas.join('');
  $('tiempo').value = pos;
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
  $('icono').setAttribute('d', 'M8 5v14l11-7z'); $('play').setAttribute('aria-label', 'Reproducir');
}
$('play').addEventListener('click', () => reproduciendo ? parar() : reproducir());
$('tiempo').addEventListener('input', e => { parar(); pos = +e.target.value; repintar(); mostrar(); });
$('tiempo').addEventListener('change', e => { pos = Math.round(+e.target.value); repintar(); mostrar(); });

// Consulta de un punto: decodifica el píxel de la tesela de máxima resolución.
const ZN = 12;
map.on('click', async ev => {
  if (!IDX) return;
  const p = map.project(ev.latlng, ZN), x = Math.floor(p.x / 256), y = Math.floor(p.y / 256);
  let txt = 'Fuera del área simulada.';
  if (IDX.teselas[ZN]?.[x]?.includes(y)) {
    const img = new Image(); img.src = `teselas/${ZN}/${x}/${y}.png`;
    try {
      await img.decode();
      const t = document.createElement('canvas'); t.width = t.height = 256;
      const g = t.getContext('2d'); g.drawImage(img, 0, 0);
      const [r, gg, b, a] = g.getImageData(Math.floor(p.x) - x * 256, Math.floor(p.y) - y * 256, 1, 1).data;
      if (a !== 255) txt = 'No se inunda en ningún escenario simulado.';
      else {
        const v = (r << 16) | (gg << 8) | b, f = v & 4095, c = v >>> 12;
        if (f === 0) txt = 'Cauce permanente del río.';
        else {
          const F = IDX.f0 + f * IDX.fpaso, w = aguaEn(c, Math.round(pos)), prof = w - F;
          txt = prof > 0 ? `<b>Profundidad estimada: ${fmt(prof, 1)} m</b><br>Cota del agua ${fmt(w, 1)} m · terreno ${fmt(F, 1)} m`
                         : `Seco en este escenario.<br>Falta que el río suba ${fmt(-prof, 1)} m.`;
        }
      }
    } catch { txt = 'No se pudo leer el punto.'; }
  }
  L.popup().setLatLng(ev.latlng).setContent(txt + '<br><small>' + NIV.escenarios[Math.round(pos)].etiqueta + '</small>').openOn(map);
});

Promise.all([fetch('teselas/indice.json').then(r => r.json()), fetch('niveles.json').then(r => r.json())]).then(([i, n]) => {
  IDX = i; NIV = n;
  decodificarNiveles(n);
  const t = $('tiempo'); t.max = n.escenarios.length - 1;
  $('ejeIni').textContent = n.escenarios[0].etiqueta;
  const s = n.escenarios.findIndex(e => e.tipo !== 'serie');
  $('ejeMed').textContent = s > 0 ? n.escenarios[s].etiqueta : '';
  $('ejeFin').textContent = n.escenarios.at(-1).etiqueta;
  pos = Math.max(0, s > 0 ? s - 1 : 0);   // abre en el último día con lecturas
  // Abre sobre Asunción y alrededores: de lejos (todo el país) el agua se ve como un hilo.
  map.setView([-25.45, -57.75], map.getSize().x < 600 ? 9 : 10);
  capa.addTo(map);
  mostrar();
}).catch(() => { $('tipo').textContent = 'No se pudieron cargar los datos de la simulación.'; });
