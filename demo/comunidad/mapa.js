import { celda, centro, vias, incidentes, horaPY } from './zonas.js';

function consultarZonas() {
  const grupos = new Map();
  const registros = JSON.parse(sessionStorage.getItem('mapa-inuncaciones-py/demo/v1') || '[]');
  for (const z of registros) {
    if (Date.now() - Date.parse(z.ultimo) >= 48*3600000) continue;
    const clave = z.fila + '/' + z.columna;
    const cantidad = (grupos.get(clave)?.cantidad || 0) + 1;
    grupos.delete(clave);
    grupos.set(clave, {...z,cantidad});
  }
  return [...grupos.values()];
}

function dibujar(z, capa, margenes) {
  const punto = centro(z);
  const titulo = cantidadVecinal(z.cantidad);
  const popup = document.createElement('div');
  popup.className = 'pop';
  const cabecera = document.createElement('h3');
  cabecera.textContent = titulo + ' en esta zona';
  const tiempo = document.createElement('small');
  tiempo.textContent = 'Radio aprox. de 100 m · Últimas 48 h';
  const ultimo = document.createElement('p');
  ultimo.textContent = 'Último aviso · ' + horaPY(z.ultimo) + (z.origen === 'manual' ? ' · Lugar marcado en el mapa' : '');
  const detalle = document.createElement('b');
  detalle.textContent = incidentes[z.incidente] + ' · ' + vias[z.via];
  popup.append(cabecera, tiempo, ultimo, detalle);
  L.circle(punto, { radius: 100, color: '#006864', weight: 2, fillOpacity: 0.12, interactive: false }).addTo(capa);
  const etiqueta = document.createElement('span');
  etiqueta.textContent = String(z.cantidad);
  L.marker(punto, { title: titulo, alt: titulo,
    icon: L.divIcon({ className: 'zona-vecinal', html: etiqueta, iconSize: [34, 34] })
  }).bindPopup(popup, { offset: [0, -10], ...margenes }).addTo(capa);
}

function cantidadVecinal(n) {
  return n + (n === 1 ? ' reporte vecinal' : ' reportes vecinales');
}

export function iniciar(map, control, margenes) {
  const capa = L.layerGroup().addTo(map);
  control.addOverlay(capa, 'Reportes vecinales');
  const info = document.createElement('div');
  info.className = 'info-vecinal';
  document.querySelector('.leyenda').append(info);
  let conteos;
  let actualizarConsulta = () => {};
  function actualizar() {
    try {
      const zonas = consultarZonas();
      capa.clearLayers();
      conteos = new Map();
      let total = 0;
      for (const zona of zonas) {
        conteos.set(zona.fila + '/' + zona.columna, Number(zona.cantidad));
        dibujar(zona, capa, margenes);
        total += Number(zona.cantidad);
      }
      info.textContent = 'Reportes de prueba · ' + total + ' en 48 h';
      info.hidden = !total;
    } catch {
      capa.clearLayers();
      conteos = null;
      info.textContent = 'Pruebas no disponibles';
      info.hidden = false;
    } finally {
      actualizarConsulta();
    }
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
        : conteos === null ? 'Pruebas no disponibles' : 'Consultando reportes vecinales…';
    };
    actualizarConsulta();
  }
  // Muestra en el mapa la zona de un reporte recién guardado.
  function ver(zona) {
    actualizar();
    map.closePopup();
    if (!map.hasLayer(capa)) capa.addTo(map);
    // Si la zona ya se ve bien, el mapa no se mueve.
    if (map.getZoom() < 14 || !map.getBounds().pad(-0.25).contains(centro(zona))) map.setView(centro(zona), 16, {animate:false});
  }
  return {contar, ver, actualizar};
}
