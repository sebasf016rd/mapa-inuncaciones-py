import {agrupar} from '../agrupar.js';
import {areaDe, FUENTES_MAPA} from './datos.js';

const ICONO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H4v18h16V9L14 3v6h6M8 13h8m-8 4h5"/></svg>';

export function gruposExternos(fichas, zoom, proyectar) {
  const visibles = [];
  for (const ficha of fichas) {
    const area = areaDe(ficha);
    if (area && zoom <= area.zoom) visibles.push({ficha, area});
  }
  return agrupar(visibles, zoom, p => {
    const {x, y} = proyectar(p.area.centro);
    // En la vista nacional dejar espacio para los avisos de circulación.
    return zoom === 6 ? {x: x * .75, y: y * .75} : {x, y};
  });
}

// Buscar de cerca hacia afuera. Con la leyenda en dos líneas puede quedar muy poco espacio.
const posiciones = [];
const distancia = ([x, y]) => x * x + y * y;
for (let x = -80; x <= 80; x += 4) for (let y = -80; y <= 80; y += 4)
  if (x * x + y * y <= 80 * 80) posiciones.push([x, y]);
posiciones.sort((a, b) => distancia(a) - distancia(b));

// Dar prioridad a los avisos y al espacio de los controles. Mover solo la etiqueta.
export function desplazar({x, y}, ocupados, cajas = [], tam) {
  if (tam && (x < 0 || x > tam.x || y < 0 || y > tam.y)) return [0, 0];
  const libre = ([dx, dy], margen) => {
    const cx = x + dx, cy = y + dy;
    if (tam && (cx < 24 || cy < 22 || cx > tam.x - 24 || cy > tam.y - 22)) return false;
    if (cajas.some(c => cx > c.left - 25 + margen && cx < c.right + 25 - margen &&
        cy > c.top - 21 + margen && cy < c.bottom + 21 - margen)) return false;
    return !ocupados.some(p => {
      const a = Math.abs(p.x - cx), b = Math.abs(p.y - cy);
      return p.etiqueta ? a < 49 - margen && b < 43 - margen :
        Math.hypot(Math.max(0, a - 22), Math.max(0, b - 16)) < 25 - margen;
    });
  };
  return posiciones.find(d => libre(d, 0)) || posiciones.find(d => libre(d, 6)) || posiciones[0];
}

function controles(mapa) {
  const {left, top} = mapa.getBoundingClientRect();
  const selector = '#map .leaflet-control, .leyenda, #yo, #crecidas, #abrirLlegar, #busca, #zona';
  return [...document.querySelectorAll(selector)].filter(e => e.offsetWidth).map(e => {
    const r = e.getBoundingClientRect();
    return {left: r.left - left, right: r.right - left, top: r.top - top, bottom: r.bottom - top};
  });
}

export function iniciarMapa({map, controlCapas, margenes}, contenido) {
  const capa = L.layerGroup().addTo(map);
  controlCapas.addOverlay(capa, '<span class="capa-externa">Reportes externos · 14 días</span>');
  let activa = false, fichas = [], estados = {}, cuadro, globo;
  const cerrar = () => globo?.remove();
  const proyectar = centro => map.latLngToContainerPoint(centro);
  function dibujar() {
    cuadro = null;
    capa.clearLayers();
    if (!activa || !map.hasLayer(capa)) return;
    const ocupados = [], cajas = controles(map.getContainer()), tam = map.getSize();
    map.eachLayer(m => {
      if (m instanceof L.Marker && m.options.interactive) ocupados.push(proyectar(m.getLatLng()));
    });
    for (const grupo of gruposExternos(fichas, map.getZoom(), proyectar)) {
      const p = grupo.reduce((s, x) => s.add(proyectar(x.area.centro)), L.point(0, 0)).divideBy(grupo.length).round();
      const centro = map.containerPointToLatLng(p);
      const [dx, dy] = desplazar(p, ocupados, cajas, tam);
      ocupados.push({x: p.x + dx, y: p.y + dy, etiqueta: true});
      const n = grupo.length, titulo = n === 1 ? '1 reporte externo' : n + ' reportes externos';
      const icon = L.divIcon({className: 'marca-externa', iconSize: [46, 44], iconAnchor: [23 - dx, 22 - dy],
        html: '<span>' + ICONO + n + '</span>'});
      const lugar = n === 1 ? ' · ' + grupo[0].area.nombre : '';
      const marca = L.marker(centro, {icon, title: titulo + lugar + ' · Ubicación aproximada', externa: true,
        riseOnHover: true, bubblingMouseEvents: false}).addTo(capa);
      marca.getElement().setAttribute('aria-label', marca.options.title);
      marca.on('click', () => {
        cerrar();
        globo = L.popup({...margenes, className: 'globo-externo', maxWidth: 280, offset: [dx, dy - 16]})
          .setLatLng(centro).setContent(contenido(grupo, titulo, estados)).openOn(map);
      });
    }
  }
  function programar() {
    if (!cuadro) cuadro = requestAnimationFrame(dibujar);
  }
  map.on('layeradd layerremove', ({layer}) => {
    if (activa && layer instanceof L.Marker && !layer.options.externa && layer.options.interactive) programar();
  });
  map.on('zoomend', () => { cerrar(); programar(); });
  map.on('resize popupclose', programar);
  map.on('moveend', () => { if (!document.body.classList.contains('con-globo')) programar(); });
  // Los créditos y la leyenda cambian de tamaño al llegar los reportes vecinales.
  const medidas = new ResizeObserver(() => {
    if (activa && !document.body.classList.contains('con-globo')) programar();
  });
  for (const e of document.querySelectorAll('.leyenda, #map .leaflet-control-attribution')) medidas.observe(e);
  capa.on('add', programar);
  capa.on('remove', () => { cerrar(); capa.clearLayers(); });
  function actualizar(vista) {
    cerrar();
    fichas = vista?.fichas || [];
    estados = vista?.estados || {};
    const incompleta = !vista || FUENTES_MAPA.some(id => estados[id]);
    const acceso = document.getElementById('accesoFuentes');
    acceso.classList.toggle('fuentes-incompletas', incompleta);
    acceso.title = incompleta ? 'Fuentes externas · Datos incompletos' : 'Revisar fuentes externas';
    programar();
  }
  function mostrar(visible) {
    if (visible === activa) return;
    activa = visible;
    if (!activa) cerrar();
    programar();
  }
  return {actualizar, mostrar};
}
