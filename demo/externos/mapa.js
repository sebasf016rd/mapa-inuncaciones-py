import {agrupar, controles, desplazar} from '../agrupar.js';
export {desplazar} from '../agrupar.js';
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
      if (!(m instanceof L.Marker) || !m.options.interactive) return;
      const punto = proyectar(m.getLatLng());
      if (m.options.desfaseAyuda) {
        const [dx, dy] = m.options.desfaseAyuda;
        ocupados.push({x: punto.x + dx, y: punto.y + dy, etiqueta: true});
      } else ocupados.push(punto);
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
  map.on('resize popupclose ayudamovida', programar);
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
