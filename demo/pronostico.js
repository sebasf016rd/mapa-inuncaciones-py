import {HORA, escalas, muestra, validar, ventana} from './campo.js';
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
let mapa, capas, tamano, repintar, punto, pedido, descarga, actualizar, animacion, grilla, periodo, serie;
let variable = 'viento';
let flujo = true;
let ajustando = false, conZoom = false, movido = false;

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

function pintar(conFlujo = flujo) {
  if (document.hidden) return;
  capas.pintar(grilla, periodo.horas[selector.valueAsNumber], variable, conFlujo, movimiento.matches);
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
  const {norte, oeste, paso, nx, ny} = grilla, margen = .01;
  const limites = L.latLngBounds([norte - (ny-1)*paso + margen, oeste + margen], [norte - margen, oeste + (nx-1)*paso - margen]);
  const total = mapa.project(limites.getSouthEast(), 0).subtract(mapa.project(limites.getNorthWest(), 0));
  const {x, y} = mapa.getSize();
  ajustando = true;
  // Leaflet redondea el zoom a cuartos (zoomSnap).
  mapa.setMinZoom(Math.max(6, Math.ceil(4 * Math.log2(Math.max(x / total.x, y / total.y))) / 4));
  mapa.panInsideBounds(limites, {animate:false});
  mapa.setMaxBounds(limites);
  ajustando = false;
}

function dibujar() {
  const {lat, lng} = punto;
  serie = periodo.horas.map(h => muestra(grilla, h, lat, lng));
  const escala = escalas[variable];
  el('unidad').textContent = escala.unidad;
  el('niveles').replaceChildren(...escala.valores.map(v => {
    const marca = document.createElement('span');
    marca.textContent = decimal.format(v);
    return marca;
  }));
  el('gradiente').style.background = 'linear-gradient(to right,' + escala.colores.join(',') + ')';
  const total = serie[0] ? serie.reduce((s,h) => s + h.mm, 0) : null;
  el('acumulado').textContent = 'Lluvia 24 h · ' + valor(total, 'mm');
  const valores = serie.map(h => h?.[variable] ?? 0);
  const base = Math.min(0,...valores);
  const alto = Math.max(1,...valores) - base;
  const grafico = el('graficoTiempo');
  const marcas = el('marcasTiempo');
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

// GitHub Pages sirve la demo desde main. La grilla se actualiza por separado.
function fuente() {
  const dominio = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/);
  const repo = location.pathname.split('/')[1];
  if (dominio && repo && repo !== 'demo')
    return 'https://raw.githubusercontent.com/' + dominio[1] + '/' + repo + '/datos-gfs/gfs.json';
  return './gfs.json';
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

// La ficha del mapa y esta vista comparten la misma descarga.
function renovar() {
  if (grilla && ventana(grilla, Date.now()) && Date.now() - grilla.consulta < HORA) return Promise.resolve();
  return descarga ??= (async () => {
    const control = new AbortController();
    const limite = setTimeout(() => control.abort(), 16000);
    try {
      const r = await fetch(fuente(), {signal:control.signal, cache:'no-cache', credentials:'omit', referrerPolicy:'no-referrer'});
      if (!r.ok) throw Error('No se pudo descargar la grilla');
      const datos = validar(await r.json());
      if (ventana(datos, Date.now())) grilla = {...datos, consulta:Date.now()};
    } finally {
      clearTimeout(limite);
      descarga = null;
    }
  })();
}

// Lluvia total y temperaturas extremas de las próximas 24 h, o null sin datos vigentes.
export async function resumen(lat, lng) {
  await renovar();
  const horas = grilla && ventana(grilla, Date.now())?.horas.map(h => muestra(grilla, h, lat, lng));
  if (!horas?.[0]) return null;
  const t = horas.map(h => h.t);
  return {mm:horas.reduce((s,h) => s + h.mm, 0), min:Math.min(...t), max:Math.max(...t)};
}

async function consultar() {
  pausa();
  clearTimeout(actualizar);
  const control = pedido = {};
  if (!periodo) estado('Consultando el pronóstico…');
  try { await renovar(); }
  catch {} // Ante un fallo transitorio se admite el ciclo anterior sólo si cubre las 24 h.
  if (control !== pedido) return;
  pedido = null;
  const ahora = Date.now();
  periodo = grilla && ventana(grilla, ahora);
  if (!periodo) {
    capas.limpiar();
    el('ciclo').textContent = '';
    estado('No hay un pronóstico actualizado para las próximas 24 h.', true);
    mapa.invalidateSize({animate:false});
    return;
  }
  estado('');
  selector.value = 0;
  const ciclo = grilla.ciclo * 1000;
  el('ciclo').textContent = ' · ' + fecha.format(ciclo) + ', ' + reloj.format(ciclo) + ' h';
  mapa.invalidateSize({animate:false});
  limitar();
  dibujar();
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
    minZoom:6, maxZoom:10, zoomControl:false, zoomAnimation:false, zoomSnap:.25, maxBoundsViscosity:1
  }).setView(centro, 8);
  mapa.attributionControl.setPrefix(false);
  punto = L.latLng(centro);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    noWrap:true,
    attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(mapa);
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
  // Durante el gesto se repintan los colores, sin el flujo, para que no queden bordes vacíos.
  mapa.on('move', () => {
    cancelAnimationFrame(repintar);
    if (periodo) repintar = requestAnimationFrame(() => pintar(false));
  });
  mapa.on('moveend', () => {
    cancelAnimationFrame(repintar);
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
  cancelAnimationFrame(repintar);
  tamano.disconnect();
  periodo = null;
  mapa.remove();
  mapa = null;
}
