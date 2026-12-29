import { celda, centro, vias, incidentes, resumirZona, relojLectura } from './zonas.js';
import { local, leerZonas } from './datos.js';

const hora = new Intl.DateTimeFormat('es-PY', { timeZone: 'America/Asuncion', day: 'numeric', month: 'short',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const AL_DIA = 'Últimas 48 h', PARCIAL = 'Lectura parcial · Pueden faltar reportes';
const VIEJOS = 'Sin actualizar · Pueden faltar reportes';
const DURACION = 48 * 3600000;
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
  let puntos, pedido = 0, ultima, lectura, zonas, vencimiento, proximo, fallo = false;
  let actualizarConsulta = () => {};
  const vigencia = () => lectura.incierto ? 'Sin actualizar · Hora sin confirmar'
    : fallo ? VIEJOS : zonas.completo ? AL_DIA : PARCIAL;

  // La hora de la respuesta y el tiempo transcurrido evitan que un teléfono adelantado borre un corte.
  // Al vencer una fila se recalcula toda su zona, sin dar por hecha una nueva consulta a la base.
  function mostrar() {
    clearTimeout(vencimiento);
    if (!zonas) {
      puntos = null;
      info.textContent = 'Reportes vecinales no disponibles';
      info.hidden = false;
      actualizarAvisos(null);
      actualizarConsulta();
      return;
    }
    if (lectura.incierto || lectura.edad > VENCE) fallo = true;
    const ahora = lectura.ahora, nuevos = new Map(), avisos = [];
    let total = 0;
    proximo = Infinity;
    for (const zona of zonas) {
      const reportes = zona.reportes.filter(r => {
        const vence = Date.parse(r.creado) + DURACION;
        if (!(vence > ahora)) return false;
        proximo = Math.min(proximo, vence);
        return true;
      });
      if (!reportes.length) continue;
      const clave = zona.fila + '/' + zona.columna;
      const p = dibujar({...zona, reportes}, margenes, puntos?.get(clave));
      p.vigencia.textContent = vigencia();
      nuevos.set(clave, p);
      total += reportes.length;
      avisos.push({
        clave, reportes, titulo: p.aviso.titulo, detalle: p.aviso.detalle, cantidad: p.cantidad, posicion: p.posicion,
        abrir() {
          const actual = puntos?.get(clave);
          if (!actual) return;
          map.closePopup();
          if (!map.hasLayer(capa)) capa.addTo(map);
          map.setView(actual.posicion, 16, { animate: false });
          actual.marca.openPopup();
        }
      });
    }
    puntos = nuevos;
    if (Number.isFinite(proximo)) vencimiento = setTimeout(mostrar, proximo - ahora + 1);
    grupos.poner(capa, [...puntos.values()]);
    actualizarAvisos(avisos, {completo: zonas.completo, lectura, fallo});
    const titulo = local?.titulo ?? 'Reportes vecinales';
    info.textContent = fallo || !zonas.completo ? titulo + ' · ' + vigencia() : `${titulo} · ${total} en 48 h`;
    info.hidden = !total && !fallo && zonas.completo;
    actualizarConsulta();
  }

  const actualizar = () => ultima = leer(++pedido);
  async function leer(turno) {
    if (lectura && !fallo && (lectura.incierto || lectura.edad > VENCE)) mostrar();
    const recibidas = await leerZonas().catch(() => null);
    if (turno !== pedido) return ultima;
    fallo = !recibidas;
    if (recibidas) {
      zonas = recibidas;
      // Sin Date, el reloj del teléfono podría dar por vencido un corte vigente.
      // La última hora conocida y los reportes recibidos solo dan un límite inferior.
      if (zonas.lectura) lectura = zonas.lectura;
      else {
        let desde = lectura?.ahora ?? 0;
        for (const zona of zonas) desde = Math.max(desde, Date.parse(zona.reportes[0].creado));
        lectura = relojLectura(desde, {incierto: true});
      }
    }
    mostrar();
  }
  const refrescar = () => {
    if (document.hidden) return;
    // Al volver pueden quedar vencimientos pendientes. Con la misma lista se conserva el foco.
    if (lectura && lectura.ahora >= proximo) mostrar();
    if (!lectura || lectura.incierto || lectura.edad >= 30000) actualizar();
  };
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
      const n = puntos?.get(fila + '/' + columna)?.cantidad || 0;
      if (!puntos) dato.textContent = puntos === null ? 'Reportes vecinales no disponibles' : 'Consultando reportes vecinales…';
      else if (!n && (fallo || !zonas.completo)) dato.textContent = 'Reportes vecinales en esta zona · ' + vigencia();
      else dato.textContent = cantidadVecinal(n) + ' en esta zona · ' + vigencia();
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
