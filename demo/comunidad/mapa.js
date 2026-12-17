import { celda, centro, vias, incidentes } from './zonas.js';
import { ejemplo, enLinea, leerZonas } from './datos.js';

const hora = new Intl.DateTimeFormat('es-PY', { timeZone: 'America/Asuncion', day: 'numeric', month: 'short',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const VISIBLES = 4; // Reportes que entran en el globo.

function crear(etiqueta, texto, clase) {
  const e = document.createElement(etiqueta);
  if (texto) e.textContent = texto;
  if (clase) e.className = clase;
  return e;
}

function dibujar({ fila, columna, reportes }, margenes) {
  const punto = centro({ fila, columna }), cantidad = reportes.length, [ultimo] = reportes;
  const verificados = reportes.filter(r => r.revision === 'aprobado').length;
  const titulo = cantidadVecinal(cantidad);
  const popup = crear('div', '', 'pop'), lista = crear('ul', '', 'vecinales');
  for (const r of reportes.slice(0, VISIBLES)) {
    const item = crear('li');
    item.append(crear('b', incidentes[r.incidente] + ' · ' + vias[r.via]), crear('small', hora.format(Date.parse(r.creado))
      + (r.revision === 'aprobado' ? ' · Verificado' : ' · Sin verificar') + (r.origen === 'manual' ? ' · Marcado en el mapa' : '')));
    lista.append(item);
  }
  popup.append(crear('h3', titulo + ' en esta zona'), crear('small', 'Radio aprox. de 100 m · Últimas 48 h'), lista);
  if (cantidad > VISIBLES) popup.append(crear('small', `Y ${cantidad - VISIBLES} más`));
  const circulo = L.circle(punto, { radius: 100, color: '#006864', weight: 2, fillOpacity: 0.12, interactive: false,
    dashArray: verificados ? null : '6 6' });
  // De cerca, el último estado se lee sin abrir el globo.
  const icono = crear('div'), etiqueta = crear('em');
  etiqueta.append(incidentes[ultimo.incidente], crear('b', vias[ultimo.via]));
  etiqueta.hidden = true;
  icono.append(crear('span', String(cantidad)), etiqueta);
  const marca = L.marker(punto, { title: titulo, alt: titulo,
    icon: L.divIcon({ className: 'zona-vecinal' + (verificados ? '' : ' sin-verificar'), html: icono, iconSize: [34, 34] })
  }).bindPopup(popup, { offset: [0, -10], ...margenes });
  return { clave: [fila, columna, cantidad, verificados, ultimo.creado].join(), posicion: L.latLng(punto), tipo: 'vecinal', cantidad,
    dibujo: L.layerGroup([circulo, marca]), etiqueta };
}

function cantidadVecinal(n) {
  return n + (n === 1 ? ' reporte vecinal' : ' reportes vecinales');
}

export function iniciar(map, control, margenes, grupos) {
  const capa = L.layerGroup().addTo(map);
  control.addOverlay(capa, 'Reportes vecinales');
  const info = document.createElement('div');
  info.className = 'info-vecinal';
  document.querySelector('.leyenda').append(info);
  let conteos, puntos = new Map(), pedido = 0;
  let actualizarConsulta = () => {};
  async function actualizar() {
    const turno = ++pedido;
    const zonas = await leerZonas().catch(() => null);
    if (turno !== pedido) return; // Ya hay una consulta más nueva en curso.
    if (!zonas) { // Sin señal se conservan los reportes que ya estaban en el mapa.
      conteos ??= null;
      info.textContent = enLinea ? 'Reportes vecinales sin conexión' : 'Pruebas no disponibles';
      info.hidden = false;
      return actualizarConsulta();
    }
    conteos = new Map();
    puntos = new Map();
    let total = 0;
    for (const zona of zonas) {
      const clave = zona.fila + '/' + zona.columna;
      conteos.set(clave, zona.reportes.length);
      puntos.set(clave, dibujar(zona, margenes));
      total += zona.reportes.length;
    }
    grupos.poner(capa, [...puntos.values()]);
    info.textContent = `${ejemplo ? 'Reportes inventados' : enLinea ? 'Reportes vecinales' : 'Reportes de prueba'} · ${total} en 48 h`;
    info.hidden = !total;
    actualizarConsulta();
  }
  map.whenReady(actualizar);
  setInterval(() => { if (!document.hidden) actualizar(); }, 300000);
  window.addEventListener('pageshow', e => { if (e.persisted) actualizar(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) actualizar(); });
  // La consulta lee la misma cuadrícula en memoria sin enviar el punto consultado.
  function contar(lat, lng, salida) {
    const { fila, columna } = celda(lat, lng);
    const dato = document.createElement('div');
    dato.className = 'info-vecinal';
    salida.append(dato);
    actualizarConsulta = () => {
      dato.textContent = conteos
        ? cantidadVecinal(conteos.get(fila + '/' + columna) || 0) + ' en esta zona · Últimas 48 h'
        : conteos === null ? 'Reportes vecinales no disponibles' : 'Consultando reportes vecinales…';
    };
    actualizarConsulta();
  }
  // Muestra en el mapa la zona de un reporte recién guardado.
  function ver(zona) {
    actualizar();
    map.closePopup();
    if (!map.hasLayer(capa)) capa.addTo(map);
    // Si la zona ya se ve bien y por separado, el mapa no se mueve.
    const punto = puntos.get(zona.fila + '/' + zona.columna), nivel = map.getZoom();
    if (nivel < 14 || (punto && grupos.nivelSolo(punto.clave, nivel) > nivel) || !map.getBounds().pad(-0.25).contains(centro(zona))) map.setView(centro(zona), 16, {animate:false});
  }
  return {contar, ver, actualizar};
}
