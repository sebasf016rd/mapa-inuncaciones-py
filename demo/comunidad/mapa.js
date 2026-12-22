import { celda, centro, vias, incidentes, resumirZona } from './zonas.js';
import { local, leerZonas } from './datos.js';

const hora = new Intl.DateTimeFormat('es-PY', { timeZone: 'America/Asuncion', day: 'numeric', month: 'short',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// La base entrega los de las últimas 48 h. Sin conexión siguen a la vista los que ya se habían leído.
const AL_DIA = 'Últimas 48 h', VIEJOS = 'Sin actualizar: algunos pueden haber vencido';
const VENCE = 12 * 60000;  // Se leen cada 5 minutos. Pasado este tiempo sin una lectura nueva, ya no se dan por recientes.

function crear(etiqueta, texto, clase) {
  const e = document.createElement(etiqueta);
  if (texto) e.textContent = texto;
  if (clase) e.className = clase;
  return e;
}

function dibujar({ fila, columna, reportes }, margenes, anterior) {
  const punto = centro({ fila, columna }), cantidad = reportes.length;
  const { principal, contradictorio, verificado, destacados, visibles, reportes: orden } = resumirZona(reportes);
  const estado = r => vias[r.via] || 'Sin detalle';
  const cuando = r => hora.format(Date.parse(r.creado)) + (r.revision === 'aprobado' ? ' · Verificado' : ' · Sin verificar');
  const recientes = orden.slice(0, visibles).map(r => ({
    titulo: (incidentes[r.incidente] || 'Inundación') + ' · ' + estado(r), detalle: cuando(r), manual: r.origen === 'manual'
  }));
  const aviso = destacados.length > 1 ? {
    titulo: (incidentes[principal.incidente] || 'Inundación') + ' · ' + (contradictorio ? 'Reportes contradictorios' : estado(principal)),
    detalle: destacados.map(r => estado(r) + ', ' + cuando(r)).join(' / ')
  } : recientes[0];
  const clave = [fila, columna, cantidad, verificado, contradictorio, JSON.stringify(recientes)].join();
  // agrupar.js conserva la marca anterior si no cambió la clave. Avisos debe abrir esa misma marca.
  if (anterior?.clave === clave) return anterior;
  const titulo = cantidadVecinal(cantidad);
  const popup = crear('div', '', 'pop'), lista = crear('ul', '', 'vecinales');
  for (const r of recientes) {
    const item = crear('li');
    item.append(crear('b', r.titulo), crear('small', r.detalle + (r.manual ? ' · Marcado en el mapa' : '')));
    lista.append(item);
  }
  const vigencia = crear('span', AL_DIA), nota = crear('small', 'Radio aprox. de 100 m · ');
  nota.append(vigencia);
  popup.append(crear('h3', titulo + ' en esta zona'), nota);
  if (contradictorio) popup.append(crear('p', 'Los reportes se contradicen. Puede seguir cortado.'));
  popup.append(lista);
  if (cantidad > visibles) popup.append(crear('small', `Y ${cantidad - visibles} más`));
  const circulo = L.circle(punto, { radius: 100, color: '#006864', weight: 2, fillOpacity: 0.12, interactive: false,
    dashArray: verificado ? null : '6 6' });
  // De cerca, el estado se lee sin abrir el globo.
  const icono = crear('div'), etiqueta = crear('em');
  etiqueta.append(incidentes[principal.incidente] || 'Inundación', crear('b', contradictorio ? 'Contradictorio' : estado(principal)));
  etiqueta.hidden = true;
  icono.append(crear('span', String(cantidad)), etiqueta);
  const marca = L.marker(punto, { title: titulo, alt: titulo,
    icon: L.divIcon({ className: 'zona-vecinal' + (verificado ? '' : ' sin-verificar'), html: icono, iconSize: [34, 34] })
  }).bindPopup(popup, { offset: [0, -10], ...margenes });
  return { clave, posicion: L.latLng(punto), tipo: 'vecinal', cantidad,
    dibujo: L.layerGroup([circulo, marca]), etiqueta, marca, aviso, vigencia };
}

function cantidadVecinal(n) {
  return n + (n === 1 ? ' reporte vecinal' : ' reportes vecinales');
}

export function iniciar(map, control, margenes, grupos, actualizarAvisos) {
  const capa = L.layerGroup().addTo(map);
  control.addOverlay(capa, 'Reportes vecinales');
  const info = document.createElement('div');
  info.className = 'info-vecinal';
  document.querySelector('.leyenda').append(info);
  let puntos, pedido = 0, ultima, ultimaCarga = null, viejos = false;
  // Si corrigieron el reloj del teléfono hacia atrás, la resta da de menos: también se mira el contador de la página.
  const edad = () => {
    if (!ultimaCarga) return Infinity;
    const reloj = Date.now() - ultimaCarga.reloj;
    return reloj < 0 ? Infinity : Math.max(reloj, performance.now() - ultimaCarga.contador);
  };
  const marcar = pasados => {
    viejos = pasados;
    for (const p of puntos?.values() ?? []) p.vigencia.textContent = viejos ? VIEJOS : AL_DIA;
  };
  let actualizarConsulta = () => {};
  // Se conservan los reportes que ya estaban en el mapa y se dice que pueden haber vencido.
  function sinActualizar() {
    puntos ??= null;
    info.textContent = puntos?.size ? 'Sin actualizar. Se muestran los últimos reportes disponibles: algunos pueden haber vencido.' : 'Reportes vecinales no disponibles';
    info.hidden = false;
    marcar(true);
    actualizarAvisos(null);
    actualizarConsulta();
  }
  const actualizar = () => ultima = leer(++pedido);
  async function leer(turno) {
    // Al volver después de un rato, lo vencido se marca antes de esperar a la red.
    if (ultimaCarga && edad() > VENCE) sinActualizar();
    const zonas = await leerZonas().catch(() => null);
    if (turno !== pedido) return ultima; // Ya hay una consulta más nueva en curso: quien espera, espera a esa.
    if (!zonas) return sinActualizar();
    ultimaCarga = {reloj: Date.now(), contador: performance.now()};
    const nuevos = new Map();
    let total = 0;
    for (const zona of zonas) {
      const clave = zona.fila + '/' + zona.columna;
      nuevos.set(clave, dibujar(zona, margenes, puntos?.get(clave)));
      total += zona.reportes.length;
    }
    puntos = nuevos;
    marcar(false);
    grupos.poner(capa, [...puntos.values()]);
    actualizarAvisos(Array.from(puntos.entries(), ([claveZona, p], i) => ({
      reportes: zonas[i].reportes,
      titulo: p.aviso.titulo, detalle: p.aviso.detalle, cantidad: p.cantidad, posicion: p.posicion,
      abrir() {
        const actual = puntos?.get(claveZona) || p;
        map.closePopup();
        if (!map.hasLayer(capa)) capa.addTo(map);
        map.setView(actual.posicion, 16, { animate: false });
        actual.marca.openPopup();
      }
    })), zonas.completo);
    info.textContent = `${local?.titulo ?? 'Reportes vecinales'} · ${total} en 48 h`;
    info.hidden = !total;
    actualizarConsulta();
  }
  const refrescar = () => { if (!document.hidden && edad() >= 30000) actualizar(); };
  map.whenReady(actualizar);
  setInterval(() => { if (!document.hidden) actualizar(); }, 300000);
  window.addEventListener('pageshow', e => { if (e.persisted) refrescar(); });
  document.addEventListener('visibilitychange', refrescar);
  // La consulta lee la misma cuadrícula en memoria sin enviar el punto consultado.
  function contar(lat, lng, salida) {
    const { fila, columna } = celda(lat, lng);
    const dato = document.createElement('div');
    dato.className = 'info-vecinal';
    salida.append(dato);
    actualizarConsulta = () => {
      dato.textContent = puntos
        ? cantidadVecinal(puntos.get(fila + '/' + columna)?.cantidad || 0) + ' en esta zona · ' + (viejos ? VIEJOS : AL_DIA)
        : puntos === null ? 'Reportes vecinales no disponibles' : 'Consultando reportes vecinales…';
    };
    actualizarConsulta();
  }
  // Muestra en el mapa la zona de un reporte recién guardado.
  async function ver(zona) {
    await actualizar();
    map.closePopup();
    if (!map.hasLayer(capa)) capa.addTo(map);
    // Si la zona ya se ve bien y por separado, el mapa no se mueve.
    const punto = puntos?.get(zona.fila + '/' + zona.columna), nivel = map.getZoom();
    if (nivel < 14 || (punto && grupos.nivelSolo(punto.clave, nivel) > nivel) || !map.getBounds().pad(-0.25).contains(centro(zona))) map.setView(centro(zona), 16, {animate:false});
  }
  return {contar, ver, actualizar};
}
