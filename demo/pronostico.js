/* Pronóstico de la demo sin fines comerciales. Revisar la licencia antes de activar anuncios. */
const el = id => document.getElementById(id);
const panel = el('pronostico');
const selector = el('horaTiempo');
const play = el('reproducir');
const capas = panel.querySelectorAll('[data-capa]');
const reloj = new Intl.DateTimeFormat('es-PY', {timeZone:'America/Asuncion', hour:'2-digit', hourCycle:'h23'});
const fecha = new Intl.DateTimeFormat('es-PY', {timeZone:'America/Asuncion', day:'numeric', month:'short'});
const decimal = new Intl.NumberFormat('es-PY', {maximumFractionDigits:1});
const unidades = {precipitation:'mm', temperature_2m:'°C', wind_speed_10m:'km/h'};
const cache = new Map();
const HORA = 3600000;
let mapa, puntos, pedido, espera, actualizar, animacion, pronosticos, marcadores;
let variable = 'precipitation';

function pausa() {
  clearInterval(animacion);
  animacion = null;
  play.textContent = '▶';
  play.setAttribute('aria-label', 'Reproducir pronóstico');
}

play.onclick = () => {
  if (animacion) return pausa();
  if (selector.valueAsNumber === 23) selector.value = 0;
  dibujarHora();
  play.textContent = 'Ⅱ';
  play.setAttribute('aria-label', 'Pausar pronóstico');
  animacion = setInterval(() => {
    selector.stepUp();
    dibujarHora();
    if (selector.valueAsNumber === 23) pausa();
  }, 1100);
};
selector.oninput = () => { pausa(); dibujarHora(); };
for (const boton of capas) boton.onclick = () => {
  variable = boton.dataset.capa;
  for (const otro of capas) otro.setAttribute('aria-pressed', String(otro === boton));
  panel.dataset.variable = variable;
  if (pronosticos) dibujar();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pausa();
  else if (panel.open && pronosticos && Date.now() >= pronosticos[0][0].inicio + HORA) {
    selector.value = 0;
    consultar();
  }
});

// Cada punto es una muestra del modelo, sin interpolar lluvia entre zonas.
// Sólo se envían coordenadas en una cuadrícula de 0,05° (unos 5 km en Paraguay).
function muestras() {
  const {x, y} = mapa.getSize();
  const columnas = x >= 730 ? 5 : x >= 295 ? 3 : 1;
  const filas = y >= 245 ? 3 : 1;
  // Dejar libres el zoom y los créditos aun en un teléfono en horizontal.
  const pasoY = Math.min(y / 3, y / 2 - (y < 340 ? 68 : 96));
  el('mapaTiempo').classList.toggle('zoom-horizontal', y < 340);
  const posiciones = [];
  for (let j = 0; j < filas; j++) {
    for (let i = 0; i < columnas; i++) {
      const p = mapa.containerPointToLatLng([(i + .5) * x / columnas, y / 2 + (j - (filas - 1) / 2) * pasoY]);
      posiciones.push(p);
    }
  }
  const [centro] = posiciones.splice(Math.floor(posiciones.length / 2), 1);
  return [centro, ...posiciones];
}

function normalizar(datos, cantidad) {
  const sitios = Array.isArray(datos) ? datos : [datos];
  if (sitios.length !== cantidad) throw Error('Faltan zonas');
  const inicio = sitios[0].hourly.time[0];
  if (!Number.isFinite(inicio)) throw Error('Falta la hora');
  return sitios.map(({hourly:h}) => {
    if (h.time.length !== 25 || h.time.some((t,i) => t !== inicio + i * 3600)) throw Error('Horario incompleto');
    // La precipitación y su probabilidad corresponden a la hora ANTERIOR
    // al sello de tiempo. Viento y temperatura son instantáneos al inicio.
    return h.time.slice(0,24).map((t,i) => ({
      inicio: t * 1000,
      precipitation: h.precipitation[i+1],
      probabilidad: h.precipitation_probability[i+1],
      temperature_2m: h.temperature_2m[i],
      wind_speed_10m: h.wind_speed_10m[i],
      direccion: h.wind_direction_10m[i]
    }));
  });
}

function cancelar() {
  pausa();
  clearTimeout(espera);
  clearTimeout(actualizar);
  pedido?.abort();
  pedido = null;
  pronosticos = null;
  puntos?.clearLayers();
  el('datosTiempo').hidden = true;
  el('cargaTiempo').hidden = false;
  el('mensajeTiempo').textContent = 'Consultando el pronóstico…';
  el('reintentarTiempo').hidden = true;
}

async function consultar() {
  cancelar();
  if (!panel.open) return;
  const lugares = muestras();
  const aproximar = n => Math.round(n * 20) / 20;
  const parametros = new URLSearchParams({
    latitude: lugares.map(p => aproximar(p.lat)).join(','),
    longitude: lugares.map(p => aproximar(p.lng)).join(','),
    hourly: 'precipitation,precipitation_probability,temperature_2m,wind_speed_10m,wind_direction_10m',
    forecast_hours: 25, timeformat: 'unixtime', timezone: 'UTC'
  });
  const clave = parametros.toString();
  const control = new AbortController();
  pedido = control;
  const limite = setTimeout(() => control.abort(), 12000);
  try {
    let entrada = cache.get(clave);
    if (!entrada || entrada.vence <= Date.now()) {
      const r = await fetch('https://api.open-meteo.com/v1/forecast?' + clave, {
        signal: control.signal, referrerPolicy: 'no-referrer', credentials: 'omit'
      });
      if (!r.ok) throw Error('Pronóstico no disponible');
      const datos = normalizar(await r.json(), lugares.length);
      if (pedido !== control) return;
      entrada = {datos, vence: Math.min(Date.now() + 15 * 60000, datos[0][0].inicio + HORA)};
      if (cache.size >= 12) cache.delete(cache.keys().next().value);
      cache.set(clave, entrada);
    }
    pronosticos = entrada.datos;
    marcadores = lugares.map((p,i) => {
      const icon = L.divIcon({className:'tiempo-punto' + (i ? '' : ' elegido'), iconSize:[76,32], iconAnchor:[38,i ? 16 : 44]});
      return L.marker(p, {icon, interactive:false, keyboard:false, zIndexOffset:i ? 0 : 500})
        .addTo(puntos).getElement();
    });
    el('cargaTiempo').hidden = true;
    el('datosTiempo').hidden = false;
    dibujar();
    const siguiente = pronosticos[0][0].inicio + HORA - Date.now();
    if (siguiente > 0) actualizar = setTimeout(() => {
      if (!document.hidden) { selector.value = 0; consultar(); }
    }, siguiente + 1000);
  } catch {
    if (pedido !== control) return;
    el('datosTiempo').hidden = true;
    el('cargaTiempo').hidden = false;
    el('mensajeTiempo').textContent = 'No se pudo cargar el pronóstico de esta zona.';
    el('reintentarTiempo').hidden = false;
  } finally {
    clearTimeout(limite);
    if (pedido === control) pedido = null;
  }
}
el('reintentarTiempo').onclick = consultar;

function valor(n, unidad) {
  if (!Number.isFinite(n)) return '—';
  return (unidad === 'mm' ? decimal.format(n) : Math.round(n)) + ' ' + unidad;
}

function dibujarHora() {
  const i = selector.valueAsNumber;
  const h = pronosticos[0][i];
  const dia = fecha.format(h.inicio);
  const cuando = dia === fecha.format(Date.now()) ? 'Hoy' : dia;
  const tramo = cuando + ', ' + reloj.format(h.inicio) + '–' + reloj.format(h.inicio + HORA) + ' h';
  el('franja').textContent = tramo;
  el('cantidad').textContent = valor(h.precipitation, 'mm');
  el('probabilidad').textContent = valor(h.probabilidad, '%');
  el('temperatura').textContent = valor(h.temperature_2m, '°C');
  el('viento').textContent = valor(h.wind_speed_10m, 'km/h');
  selector.setAttribute('aria-valuetext', tramo + ', ' + valor(h[variable], unidades[variable]));
  for (const [j,barra] of Array.from(el('graficoTiempo').children).entries()) {
    barra.classList.toggle('actual', j === i);
  }
  marcadores.forEach((marca,j) => {
    const dato = pronosticos[j][i];
    const n = dato[variable];
    marca.textContent = valor(n, unidades[variable]);
    marca.classList.toggle('seco', variable === 'precipitation' && n === 0);
    marca.classList.toggle('intenso', variable === 'precipitation' && n >= 5);
    if (variable === 'wind_speed_10m' && n > 0 && Number.isFinite(dato.direccion)) {
      const flecha = document.createElement('span');
      flecha.textContent = '↑';
      flecha.style.transform = 'rotate(' + (dato.direccion + 180) + 'deg)';
      marca.prepend(flecha);
    }
  });
}

function dibujar() {
  const serie = pronosticos[0];
  const total = serie.every(h => Number.isFinite(h.precipitation))
    ? serie.reduce((s,h) => s + h.precipitation, 0) : null;
  el('acumulado').textContent = '24 h · ' + valor(total, 'mm');
  const valores = serie.map(h => h[variable]).filter(Number.isFinite);
  const base = Math.min(0,...valores);
  const alto = Math.max(1,...valores) - base;
  const grafico = el('graficoTiempo');
  const marcas = el('marcasTiempo');
  grafico.classList.toggle('sin-lluvia', variable === 'precipitation' && total === 0);
  grafico.replaceChildren();
  marcas.replaceChildren();
  serie.forEach((h,i) => {
    const barra = document.createElement('span');
    const n = h[variable];
    if (Number.isFinite(n)) barra.style.setProperty('--nivel', (n - base) / alto * 100 + '%');
    else barra.className = 'sin-dato';
    grafico.append(barra);
    if (i % 4 === 0) {
      const etiqueta = document.createElement('span');
      etiqueta.textContent = reloj.format(h.inicio) + 'h';
      marcas.append(etiqueta);
    }
  });
  dibujarHora();
}

export function abrir(centro, zoom) {
  if (mapa) return;
  selector.value = 0;
  mapa = L.map('mapaTiempo', {
    minZoom:5, maxZoom:10, zoomControl:false, zoomAnimation:false,
    maxBounds:[[-40,-75],[-10,-40]], maxBoundsViscosity:1
  }).setView(centro, Math.min(zoom,10));
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(mapa);
  L.control.zoom({position:'topleft', zoomInTitle:'Acercar', zoomOutTitle:'Alejar'}).addTo(mapa);
  puntos = L.layerGroup().addTo(mapa);
  mapa.on('click', e => mapa.panTo(e.latlng));
  mapa.on('movestart', cancelar);
  mapa.on('moveend', () => {
    cancelar();
    espera = setTimeout(consultar, 450);
  });
  consultar();
}
panel.addEventListener('close', () => {
  cancelar();
  mapa?.remove();
  mapa = null;
});
