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
let mapa, capas, tamano, punto, pedido, descarga, carpeta, actualizar, animacion, grilla, periodo, serie;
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

function pintar() {
  if (document.hidden) return;
  capas.pintar(periodo, periodo.horas[selector.valueAsNumber], variable, flujo, movimiento.matches);
}

function dibujarHora() {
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
  el('lectura').textContent = texto;
  ubicarLectura();
  selector.setAttribute('aria-valuetext', tramo + ', ' + texto);
  Array.from(el('graficoTiempo').children).forEach((b,j) => b.classList.toggle('actual', j === i));
  pintar();
}

// El globo señala el punto consultado sin salirse del mapa.
function ubicarLectura() {
  const {x, y} = mapa.latLngToContainerPoint(punto), lectura = el('lectura');
  const borde = lectura.offsetWidth / 2 + 4, corrido = Math.max(borde, Math.min(mapa.getSize().x - borde, x)) - x;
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
  const {lat, lng} = punto;
  // Mientras llegan las demás horas solo hay datos de la primera.
  serie = Array.from(periodo.horas, h => h && muestra(periodo, h, lat, lng));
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
  grafico.replaceChildren();
  marcas.replaceChildren();
  valores.forEach((n,i) => {
    const barra = document.createElement('span');
    barra.style.setProperty('--nivel', (n - base) / alto * 100 + '%');
    grafico.append(barra);
    if (i % 4 === 0) {
      const etiqueta = document.createElement('span');
      etiqueta.textContent = reloj.format(periodo.inicio + i*HORA) + 'h';
      marcas.append(etiqueta);
    }
  });
  dibujarHora();
}

// Carpeta de los datos. En GitHub Pages están en otra rama, y la carpeta superior contiene el nombre del repositorio.
function fuente() {
  const dominio = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/);
  const repo = new URL('../', location.href).pathname.split('/')[1];
  if (dominio && repo)
    return 'https://raw.githubusercontent.com/' + dominio[1] + '/' + repo + '/datos-gfs/';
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
  actualizar = setTimeout(consultar, periodo.inicio + HORA - Date.now() + 500);
}

const horaActual = () => Math.floor(Date.now() / HORA) * HORA;
const vigente = () => Boolean(grilla?.completa) && grilla.inicio === horaActual();

// Cada pedido se corta a los 16 s. fin() también cancela lo que siga en camino.
function plazo() {
  const control = new AbortController();
  const limite = setTimeout(() => control.abort(), 16000);
  return {signal:control.signal, fin() { clearTimeout(limite); control.abort(); }};
}

async function leer(ruta, signal) {
  const r = await fetch(ruta, {signal, cache:'no-cache', credentials:'omit', referrerPolicy:'no-referrer'});
  if (!r.ok) throw Error('No se pudo descargar el pronóstico');
  return [await r.json(), r.url];
}

// La grilla entera pesa unos 0,6 MB comprimida. Solo se usa si faltan los archivos por hora.
async function entera() {
  const {signal, fin} = plazo();
  try {
    const [datos] = await leer(fuente() + 'gfs.json', signal);
    const {ciclo, nx, ny, norte, oeste, paso} = validar(datos);
    const tramo = ventana(datos, Date.now());
    if (!tramo) throw Error('La grilla no cubre las próximas 24 h');
    grilla = {...tramo, ciclo, nx, ny, norte, oeste, paso, completa:true};
  } finally {
    fin();
  }
}

// Cada hora es un archivo de unos 16 kB comprimido. Con la primera ya se muestra el mapa, y después
// llegan juntas las otras 23. La ficha del mapa y esta vista comparten la misma descarga.
function renovar() {
  if (vigente()) return {primera:Promise.resolve(), todas:Promise.resolve()};
  return descarga ??= (() => {
    const inicio = horaActual(), n = inicio / HORA;
    const nueva = {inicio, horas:Array(24), completa:false};
    const {signal, fin} = plazo();
    const hora = async i => {
      const [h, url] = await leer((carpeta ?? fuente() + 'gfs/') + (n + i) + '.json', signal);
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
    const primera = hora(0).then(() => { grilla = nueva; });
    const todas = primera
      .then(() => turno)
      .then(() => Promise.all(Array.from({length:23}, (_,i) => hora(i + 1))))
      .then(() => { nueva.completa = true; })
      .finally(fin)
      .catch(entera)
      .finally(() => { descarga = null; });
    primera.catch(() => {});
    todas.catch(() => {});
    return {primera, todas};
  })();
}

// Lluvia total y temperaturas extremas de las próximas 24 h, o null sin datos vigentes.
export async function resumen(lat, lng) {
  await renovar().todas;
  if (!vigente()) return null;
  const horas = grilla.horas.map(h => muestra(grilla, h, lat, lng));
  if (!horas[0]) return null;
  const t = horas.map(h => h.t);
  return {mm:horas.reduce((s,h) => s + h.mm, 0), min:Math.min(...t), max:Math.max(...t)};
}

function mostrar() {
  if (periodo !== grilla) selector.value = 0;
  periodo = grilla;
  estado('');
  selector.disabled = play.disabled = !periodo.completa;
  const ciclo = periodo.ciclo * 1000;
  el('ciclo').textContent = ' · ' + fecha.format(ciclo) + ', ' + reloj.format(ciclo) + ' h';
  mapa.invalidateSize({animate:false});
  limitar();
  dibujar();
}

async function consultar() {
  pausa();
  clearTimeout(actualizar);
  const control = pedido = {};
  if (!periodo) estado('Consultando el pronóstico…');
  const {primera, todas} = renovar();
  // Con la primera hora ya se ve el mapa. El gráfico y la reproducción esperan a las 24.
  if (!periodo) {
    try { await primera; }
    catch {}
    if (control !== pedido) return;
    if (grilla?.inicio === horaActual() && !grilla.completa) mostrar();
  }
  try { await todas; }
  catch {}
  if (control !== pedido) return;
  pedido = null;
  if (!vigente()) {
    periodo = null;
    capas.limpiar();
    el('ciclo').textContent = '';
    estado('No hay un pronóstico actualizado para las próximas 24 h.', true);
    mapa.invalidateSize({animate:false});
    return;
  }
  mostrar();
  programarActualizacion();
}
el('reintentarTiempo').onclick = consultar;

function suspender() {
  pausa();
  clearTimeout(actualizar);
  pedido = null;
  capas.detener();
}
document.addEventListener('visibilitychange', () => {
  if (!mapa) return;
  if (document.hidden) suspender();
  else if (!periodo || Date.now() >= periodo.inicio + HORA) consultar();
  else {
    dibujarHora();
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
  // En una conexión lenta todo compite por el mismo lugar. Va primero la hora en curso, que pesa poco,
  // después el mapa base y al final las otras 23 horas. En una rápida no se espera nada.
  const este = mapa, pedida = performance.now();
  turno = Promise.race([renovar().primera.catch(() => {}), espera(700)]).then(() => {
    if (mapa !== este) return;
    base.addTo(mapa);
    if (performance.now() - pedida > 300) return Promise.race([new Promise(listo => base.once('load', listo)), espera(1500)]);
  });
  L.control.zoom({position:'topleft', zoomInTitle:'Acercar', zoomOutTitle:'Alejar'}).addTo(mapa);
  capas = crearCapas(mapa);
  despejar(mapa);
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
  mapa.on('resize', () => { if (periodo) limitar(); });
  mapa.on('zoomstart', () => { conZoom = true; });
  mapa.on('movestart', () => {
    movido = !ajustando && !conZoom;
    pausa();
    capas.detener();
    el('lectura').hidden = true;
  });
  // Los colores cubren toda la grilla y se mueven con el mapa. Las estelas vuelven al soltar.
  mapa.on('moveend', () => {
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
  suspender();
  tamano.disconnect();
  periodo = null;
  mapa.remove();
  mapa = null;
}
