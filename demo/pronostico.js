import {HORA, escalas, mismaRejilla, muestra, validar, validarHora, ventana} from './campo.js';
import {crearCapas} from './capas.js';
import {despejar} from './despejar.js';

const el = id => document.getElementById(id);
const panel = el('pronostico');
const selector = el('horaTiempo');
const play = el('reproducir');
const botones = panel.querySelectorAll('[data-capa]');
const movimiento = matchMedia('(prefers-reduced-motion: reduce)');
const zona = {timeZone:'America/Asuncion'};
const reloj = new Intl.DateTimeFormat('es-PY', {...zona, hour:'2-digit', hourCycle:'h23'});
const fecha = new Intl.DateTimeFormat('es-PY', {...zona, day:'numeric', month:'short'});
const decimal = new Intl.NumberFormat('es-PY', {maximumFractionDigits:1});
const CACHE_TIEMPO = 'pronostico-v1';
const TTL_CACHE = 30 * 60 * 1000;
let mapa, capas, tamano, limpiarDespejar, punto, pedido, descarga, carpeta, actualizar, animacion, grilla, periodo, serie;
let serieClave = '', barraActual = -1, marcasInicio = null;
let variable = 'viento';
let flujo = true;
let ajustando = false, conZoom = false, movido = false;
// Lo que esperan las demás horas después de la primera. abrir() pone acá la carga del mapa base.
let turno = Promise.resolve();
const espera = ms => new Promise(listo => setTimeout(listo, ms));

function pausa() {
  clearInterval(animacion);
  animacion = null;
  play.textContent = '▶';
  play.setAttribute('aria-label', 'Reproducir pronóstico');
}

play.onclick = () => {
  if (animacion) return pausa();
  if (play.disabled || !periodo?.completa) return;
  if (selector.valueAsNumber === 23) selector.value = 0;
  dibujarHora(false);
  play.textContent = 'Ⅱ';
  play.setAttribute('aria-label', 'Pausar pronóstico');
  animacion = setInterval(() => {
    if (play.disabled || !periodo?.completa) return pausa();
    selector.stepUp();
    dibujarHora(false);
    if (selector.valueAsNumber === 23) pausa();
  }, 1100);
};
selector.oninput = () => {
  pausa();
  if (!selector.disabled && periodo?.completa) dibujarHora(true);
};

// En iOS Safari, tocar una barra sobre <input type="range" opacity:0> no mueve el control.
// Convertir el toque o arrastre horizontal en el índice de hora (0..23).
const eje = selector.parentElement;
let arrastrando = false;
const elegirDesdeX = clientX => {
  if (selector.disabled || !periodo) return;
  const rect = eje.getBoundingClientRect();
  if (!rect.width) return;
  const indice = Math.max(0, Math.min(23, Math.floor((clientX - rect.left) / rect.width * 24)));
  if (selector.valueAsNumber === indice) return;
  selector.value = indice;
  pausa();
  dibujarHora(true);
};
eje.addEventListener('pointerdown', e => {
  if (selector.disabled || e.button > 0) return;
  arrastrando = true;
  eje.setPointerCapture?.(e.pointerId);
  elegirDesdeX(e.clientX);
});
eje.addEventListener('pointermove', e => { if (arrastrando) elegirDesdeX(e.clientX); });
for (const fin of ['pointerup', 'pointercancel']) eje.addEventListener(fin, () => { arrastrando = false; });

for (const boton of botones) boton.onclick = () => {
  variable = boton.dataset.capa;
  for (const otro of botones) otro.setAttribute('aria-pressed', String(otro === boton));
  panel.dataset.variable = variable;
  dibujar();
};
el('flujo').onclick = () => {
  flujo = !flujo;
  el('flujo').setAttribute('aria-pressed', String(flujo));
  pintar();
};
movimiento.onchange = () => { if (mapa && periodo) pintar(); };

function valor(n, clave) {
  if (!Number.isFinite(n)) return '—';
  if (clave === 'mm') return decimal.format(n) + ' mm';
  return Math.round(n) + ' ' + escalas[clave].unidad;
}

function pintar(instantaneo = false) {
  if (document.hidden || !periodo) return;
  const hora = periodo.horas[selector.valueAsNumber];
  if (!hora) return;
  capas.pintar(periodo, hora, variable, flujo, movimiento.matches, instantaneo);
}

function dibujarHora(instantaneo = false) {
  const i = selector.valueAsNumber;
  const hora = periodo.inicio + i * HORA;
  const dia = fecha.format(hora);
  const cuando = dia === fecha.format(Date.now()) ? 'Hoy' : dia;
  const tramo = cuando + ', ' + reloj.format(hora) + '–' + reloj.format(hora + HORA) + ' h';
  el('franja').textContent = tramo;
  const dato = serie[i];
  for (const clave of Object.keys(escalas)) el(clave).textContent = valor(dato?.[clave], clave);
  let texto = dato ? valor(dato[variable], variable) : 'Fuera de cobertura';
  if (dato && variable === 'viento' && dato.viento >= .5) {
    const rumbo = Math.round(Math.atan2(dato.u, dato.v) * 4 / Math.PI);
    texto += ' ' + ['↑','↗','→','↘','↓','↙','←','↖'][(rumbo + 8) % 8];
  }
  const lectura = el('lectura');
  const cambioTexto = lectura.textContent !== texto;
  if (cambioTexto) lectura.textContent = texto;
  ubicarLectura();
  selector.setAttribute('aria-valuetext', tramo + ', ' + texto);
  const barras = el('graficoTiempo').children;
  if (barraActual !== i) {
    if (barraActual >= 0) barras[barraActual]?.classList.remove('actual');
    barras[i]?.classList.add('actual');
    barraActual = i;
  }
  pintar(instantaneo);
}

// El globo señala el punto consultado sin salirse del mapa.
function ubicarLectura() {
  const {x, y} = mapa.latLngToContainerPoint(punto), lectura = el('lectura');
  const anchoMapa = mapa.getSize().x;
  const borde = lectura.offsetWidth / 2 + 4, corrido = Math.max(borde, Math.min(anchoMapa - borde, x)) - x;
  lectura.style.left = x + 'px';
  lectura.style.top = y + 'px';
  lectura.style.setProperty('--corrido', corrido + 'px');
  lectura.classList.toggle('abajo', y < 60);
}

// El mapa no sale de la grilla: en pantallas grandes se aleja hasta donde hay datos.
function limitar() {
  const {norte, oeste, paso, nx, ny} = periodo, margen = .01;
  const limites = L.latLngBounds([norte - (ny-1)*paso + margen, oeste + margen], [norte - margen, oeste + (nx-1)*paso - margen]);
  const total = mapa.project(limites.getSouthEast(), 0).subtract(mapa.project(limites.getNorthWest(), 0));
  const {x, y} = mapa.getSize();
  ajustando = true;
  // Leaflet redondea el zoom a cuartos (zoomSnap). Si hay que acercar, se hace sin animación para no mostrar el borde.
  const minimo = Math.max(6, Math.ceil(4 * Math.log2(Math.max(x / total.x, y / total.y))) / 4);
  if (mapa.getZoom() < minimo) mapa.setZoom(minimo, {animate:false});
  mapa.setMinZoom(minimo);
  mapa.panInsideBounds(limites, {animate:false});
  mapa.setMaxBounds(limites);
  ajustando = false;
}

function dibujar() {
  if (!periodo) return;
  const {lat, lng} = punto;
  // Reutilizar la serie del punto cuando solo cambia la variable (viento/lluvia/sol/temp).
  const clave = `${periodo.inicio}:${periodo.ciclo}:${periodo.completa}:${lat}:${lng}`;
  if (serieClave !== clave) {
    serie = Array.from(periodo.horas, h => h && muestra(periodo, h, lat, lng));
    serieClave = clave;
  }
  const escala = escalas[variable];
  el('unidad').textContent = escala.unidad;
  el('niveles').replaceChildren(...escala.valores.map(v => {
    const marca = document.createElement('span');
    marca.textContent = decimal.format(v);
    return marca;
  }));
  el('gradiente').style.background = 'linear-gradient(to right,' + escala.colores.join(',') + ')';
  const total = periodo.completa && serie[0] ? serie.reduce((s,h) => s + h.mm, 0) : null;
  el('acumulado').textContent = 'Lluvia 24 h · ' + (periodo.completa ? valor(total, 'mm') : '…');
  const valores = serie.map(h => h?.[variable] ?? 0);
  const base = Math.min(0,...valores);
  const alto = Math.max(1,...valores) - base;
  const grafico = el('graficoTiempo');
  const marcas = el('marcasTiempo');
  grafico.classList.toggle('cargando', !periodo.completa);
  grafico.classList.toggle('sin-lluvia', variable === 'mm' && total !== null && total < .05);
  // Crear las 24 barras una sola vez y actualizar solo --nivel en cada cambio de capa o punto.
  if (grafico.children.length !== 24) {
    grafico.replaceChildren(...Array.from({length:24}, () => document.createElement('span')));
    barraActual = -1;
  }
  for (let i = 0; i < 24; i++) {
    grafico.children[i].style.setProperty('--nivel', (valores[i] - base) / alto * 100 + '%');
  }
  if (marcasInicio !== periodo.inicio) {
    marcasInicio = periodo.inicio;
    marcas.replaceChildren(...Array.from({length:6}, (_, k) => {
      const etiqueta = document.createElement('span');
      etiqueta.textContent = reloj.format(periodo.inicio + k * 4 * HORA) + 'h';
      return etiqueta;
    }));
  }
  dibujarHora(false);
}

// Carpeta de los datos. En Cloudflare y GitHub Pages se piden directo a GitHub para evitar un salto 302.
function fuente() {
  const dominio = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/);
  const repo = new URL('../', location.href).pathname.split('/')[1];
  if (dominio && repo)
    return 'https://raw.githubusercontent.com/' + dominio[1] + '/' + repo + '/datos-gfs/';
  if (location.hostname === 'mapainundacionespy.org' || location.hostname.endsWith('.mapainundacionespy.org'))
    return 'https://raw.githubusercontent.com/sebasf016rd/mapa-inuncaciones-py/datos-gfs/';
  return './';
}

function estado(mensaje, reintentar = false) {
  for (const id of ['lectura','datosTiempo','escala','flujo']) el(id).hidden = Boolean(mensaje);
  el('cargaTiempo').hidden = !mensaje;
  el('mensajeTiempo').textContent = mensaje;
  el('reintentarTiempo').hidden = !reintentar;
}

function programarActualizacion() {
  clearTimeout(actualizar);
  actualizar = setTimeout(() => consultar(), Math.max(1000, periodo.inicio + HORA - Date.now() + 500));
}

const horaActual = () => Math.floor(Date.now() / HORA) * HORA;
const vigente = () => Boolean(grilla?.completa) && grilla.inicio === horaActual();

// Cada pedido se corta a los 16 s. fin() también cancela lo que siga en camino.
function plazo() {
  const control = new AbortController();
  const limite = setTimeout(() => control.abort(), 16000);
  return {signal:control.signal, fin() { clearTimeout(limite); control.abort(); }};
}

async function abrirCache() {
  if (!('caches' in window)) return null;
  try { return await caches.open(CACHE_TIEMPO); } catch { return null; }
}

function limpiarCache(horaMinima) {
  abrirCache().then(async cache => {
    if (!cache) return;
    for (const req of await cache.keys()) {
      const m = req.url.match(/\/(\d+)\.json$/);
      if (m && Number(m[1]) < horaMinima) await cache.delete(req);
    }
  }).catch(() => {});
}

async function leer(ruta, signal) {
  const r = await fetch(ruta, {signal, cache:'no-cache', credentials:'omit', referrerPolicy:'no-referrer'});
  if (!r.ok) throw Error('No se pudo descargar el pronóstico');
  return [await r.json(), r.url];
}

// Guarda cada hora en Cache API durante 30 min para que reabrir la pestaña o recargar sea instantáneo.
async function leerHoraCacheada(ruta, numHora, signal, forzarRed) {
  const clave = new URL(ruta, location.href).href;
  const cache = !forzarRed ? await abrirCache() : null;
  if (cache) {
    try {
      const guardado = await cache.match(clave);
      const fechaGuardado = Number(guardado?.headers.get('X-Guardado') || 0);
      const edad = Date.now() - fechaGuardado;
      if (guardado && edad >= 0 && edad < TTL_CACHE) {
        return [await guardado.json(), guardado.headers.get('X-Origen') || clave];
      }
    } catch {}
  }
  const r = await fetch(ruta, {signal, cache: forzarRed ? 'no-cache' : 'default', credentials:'omit', referrerPolicy:'no-referrer'});
  if (!r.ok) throw Error('No se pudo descargar el pronóstico');
  const texto = await r.text();
  const datos = JSON.parse(texto);
  validarHora(datos, numHora);
  abrirCache().then(c => c?.put(clave, new Response(texto, {
    headers: { 'Content-Type': 'application/json', 'X-Guardado': String(Date.now()), 'X-Origen': r.url }
  }))).catch(() => {});
  return [datos, r.url];
}

// La grilla entera pesa unos 0,6 MB comprimida. Solo se usa si faltan los archivos por hora.
async function entera() {
  const {signal, fin} = plazo();
  try {
    const [datos] = await leer(fuente() + 'gfs.json', signal);
    const {ciclo, nx, ny, norte, oeste, paso} = validar(datos);
    const tramo = ventana(datos, Date.now());
    if (!tramo) throw Error('La grilla no cubre las próximas 24 h');
    return {...tramo, ciclo, nx, ny, norte, oeste, paso, completa:true};
  } finally {
    fin();
  }
}

// Cada hora es un archivo de unos 13–18 kB comprimido. Con la primera ya se muestra el mapa, y después
// llegan juntas las otras 23 con su propio plazo independiente.
function renovar(forzarRed = false) {
  const inicio = horaActual();
  if (!forzarRed && vigente()) return {inicio, primera:Promise.resolve(), todas:Promise.resolve()};
  if (descarga && !forzarRed && descarga.inicio === inicio) return descarga;
  const n = inicio / HORA;
  const nueva = {inicio, horas:Array(24), completa:false};
  const hora = async (i, signal) => {
    const [h, url] = await leerHoraCacheada((carpeta ?? fuente() + 'gfs/') + (n + i) + '.json', n + i, signal, forzarRed);
    validarHora(h, n + i);
    // El servidor puede redirigir a donde están los datos. Las demás horas se piden ahí, sin ese paso.
    carpeta ??= url.slice(0, url.lastIndexOf('/') + 1);
    if (!i) {
      const {ciclo, nx, ny, norte, oeste, paso} = h;
      Object.assign(nueva, {ciclo, nx, ny, norte, oeste, paso});
    } else if (!mismaRejilla(h, nueva)) throw Error('Las horas no comparten la rejilla');
    // Justo después de publicarse un ciclo pueden convivir horas de dos. Se informa el más viejo.
    nueva.ciclo = Math.min(nueva.ciclo, h.ciclo);
    nueva.horas[i] = h;
  };
  const p0 = plazo();
  // Una descarga iniciada antes del cambio de hora puede terminar después de la nueva.
  const primera = hora(0, p0.signal).then(() => {
    if (descarga === actual) grilla = nueva;
  }).finally(p0.fin);
  const actual = {
    inicio,
    primera,
    todas: primera
      .then(() => turno)
      .then(async () => {
        const pResto = plazo();
        try {
          await Promise.all(Array.from({length:23}, (_,i) => hora(i + 1, pResto.signal)));
          nueva.completa = true;
          limpiarCache(n);
        } finally {
          pResto.fin();
        }
      })
      .catch(async () => {
        if (descarga !== actual) return;
        const completa = await entera();
        if (descarga === actual) grilla = completa;
      })
      .finally(() => { if (descarga === actual) descarga = null; })
  };
  primera.catch(() => {});
  actual.todas.catch(() => {});
  return descarga = actual;
}

// Lluvia total y temperaturas extremas de las próximas 24 h, o null sin datos vigentes. `inicio`: la hora en que empiezan.
export async function resumen(lat, lng) {
  await renovar().todas;
  // Si cambió la hora mientras se descargaba, se piden una vez las 24 h nuevas.
  if (!vigente()) await renovar().todas;
  if (!vigente()) return null;
  const horas = grilla.horas.map(h => muestra(grilla, h, lat, lng));
  if (!horas[0]) return null;
  const t = horas.map(h => h.t);
  return {inicio:grilla.inicio, mm:horas.reduce((s,h) => s + h.mm, 0), min:Math.min(...t), max:Math.max(...t)};
}

function mostrar() {
  if (periodo !== grilla || !grilla.completa) selector.value = 0;
  periodo = grilla;
  estado('');
  selector.disabled = play.disabled = !periodo.completa;
  const ciclo = periodo.ciclo * 1000;
  el('ciclo').textContent = ' · ' + fecha.format(ciclo) + ', ' + reloj.format(ciclo) + ' h';
  mapa.invalidateSize({animate:false});
  limitar();
  dibujar();
  programarActualizacion();
}

function retirarPeriodo() {
  pausa();
  clearTimeout(actualizar);
  periodo = serie = null;
  serieClave = '';
  selector.disabled = play.disabled = true;
  selector.removeAttribute('aria-valuetext');
  capas.limpiar();
  el('ciclo').textContent = '';
}

async function consultar(forzarRed = false, reintentoHora = false) {
  const control = pedido = {};
  const renovando = !!periodo || reintentoHora;
  retirarPeriodo();
  estado(renovando ? 'Actualizando el pronóstico…' : 'Consultando el pronóstico…');
  const {inicio, primera, todas} = renovar(forzarRed);
  // Con la primera hora ya se ve el mapa. El gráfico y la reproducción esperan a las 24.
  const primeraLista = await primera.then(() => true, () => false);
  if (control !== pedido) return;
  if (primeraLista && grilla?.inicio === horaActual() && !grilla.completa) mostrar();
  try { await todas; }
  catch {}
  if (control !== pedido) return;
  pedido = null;
  if (!vigente()) {
    // Si cambió la hora mientras se descargaba la ventana anterior, pedir la nueva una vez.
    if (!reintentoHora && inicio !== horaActual()) {
      return consultar(forzarRed, true);
    }
    retirarPeriodo();
    estado('No hay un pronóstico actualizado para las próximas 24 h.', true);
    mapa.invalidateSize({animate:false});
    return;
  }
  mostrar();
}
el('reintentarTiempo').onclick = () => consultar(true);

function suspender() {
  pausa();
  clearTimeout(actualizar);
  pedido = null;
  capas?.detener();
}
document.addEventListener('visibilitychange', () => {
  if (!mapa) return;
  if (document.hidden) suspender();
  else if (!periodo?.completa || selector.disabled || periodo.inicio !== horaActual()) consultar();
  else {
    dibujarHora(false);
    programarActualizacion();
  }
});

export function abrir(centro) {
  if (mapa) return;
  mapa = L.map('mapaTiempo', {
    minZoom:6, maxZoom:10, zoomControl:false, zoomSnap:.25, maxBoundsViscosity:1
  }).setView(centro, 8);
  mapa.attributionControl.setPrefix(false);
  punto = L.latLng(centro);
  const base = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    noWrap:true,
    attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  });
  // En una conexión lenta se prioriza la hora en curso y luego un breve respiro para las teselas base.
  const este = mapa, pedida = performance.now();
  turno = Promise.race([renovar().primera.catch(() => {}), espera(500)]).then(() => {
    if (mapa !== este) return;
    base.addTo(mapa);
    if (performance.now() - pedida > 250) return Promise.race([new Promise(listo => base.once('load', listo)), espera(400)]);
  });
  L.control.zoom({position:'topleft', zoomInTitle:'Acercar', zoomOutTitle:'Alejar'}).addTo(mapa);
  capas = crearCapas(mapa);
  limpiarDespejar = despejar(mapa);
  // El panel cambia de alto al cargar los datos y el mapa ocupa lo que queda.
  tamano = new ResizeObserver(() => mapa.invalidateSize({animate:false}));
  tamano.observe(el('mapaTiempo'));
  // Tocar consulta ese punto sin mover el mapa. Al arrastrar se consulta el centro.
  mapa.on('click', e => {
    if (!periodo) return;
    pausa();
    punto = e.latlng;
    dibujar();
  });
  mapa.on('resize', ({target}) => {
    if (target !== mapa || !periodo) return;
    limitar();
    if (punto) ubicarLectura();
  });
  mapa.on('zoomstart', () => { conZoom = true; });
  mapa.on('zoomend', () => { conZoom = false; });
  mapa.on('movestart', () => {
    movido = !ajustando && !conZoom;
    if (ajustando) return;
    pausa();
    capas.detener();
    el('lectura').hidden = true;
  });
  // Los colores cubren toda la grilla y se mueven con el mapa. Las estelas vuelven al soltar.
  mapa.on('moveend', ({target}) => {
    // Leaflet puede terminar un ajuste de tamaño después de cerrar o volver a abrir el pronóstico.
    if (target !== mapa || ajustando) return;
    if (movido || !mapa.getBounds().contains(punto)) punto = mapa.getCenter();
    movido = conZoom = false;
    if (!periodo) return;
    el('lectura').hidden = false;
    dibujar();
  });
  consultar();
}

export function cerrar() {
  if (!mapa) return;
  pedido = null;
  retirarPeriodo();
  limpiarDespejar?.();
  limpiarDespejar = null;
  tamano.disconnect();
  capas?.destruir();
  capas = null;
  el('graficoTiempo').children[barraActual]?.classList.remove('actual');
  barraActual = -1;
  ajustando = conZoom = movido = false;
  mapa.remove();
  mapa = null;
}
