import { celda, centro, vias, incidentes, horaPY } from './zonas.js';
import { enLinea, leerZonas } from './datos.js';

function dibujar(z, margenes) {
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
  const revision = document.createElement('p');
  revision.className = 'revision';
  revision.textContent = !z.verificados ? 'Sin verificar'
    : z.verificados === z.cantidad ? 'Verificado' : `${z.verificados} de ${z.cantidad} verificados`;
  popup.append(cabecera, tiempo, ultimo, detalle, revision);
  const circulo = L.circle(punto, { radius: 100, color: '#006864', weight: 2, fillOpacity: 0.12, interactive: false,
    dashArray: z.verificados ? null : '6 6' });
  const etiqueta = document.createElement('span');
  etiqueta.textContent = String(z.cantidad);
  const marca = L.marker(punto, { title: titulo, alt: titulo,
    icon: L.divIcon({ className: 'zona-vecinal' + (z.verificados ? '' : ' sin-verificar'), html: etiqueta, iconSize: [34, 34] })
  }).bindPopup(popup, { offset: [0, -10], ...margenes });
  return { clave: Object.values(z).join(), posicion: L.latLng(punto), tipo: 'vecinal', cantidad: z.cantidad,
    dibujo: L.layerGroup([circulo, marca]) };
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
      conteos.set(clave, zona.cantidad);
      puntos.set(clave, dibujar(zona, margenes));
      total += zona.cantidad;
    }
    grupos.poner(capa, [...puntos.values()]);
    info.textContent = `${enLinea ? 'Reportes vecinales' : 'Reportes de prueba'} · ${total} en 48 h`;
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
