import {MUNICIPALES, FECHA} from './municipales.js';
import {PUNTOS, CON_AGUA, PORTAL} from './puntos.js';
import {combinar} from './lista.js';

// Sin una confirmación en estos días, el refugio se muestra apagado y con la advertencia.
const DIAS = 7;
const CASA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.5 11.5H5V20h5v-5h4v5h5v-8.5h2.5z"/></svg>';
// Refugios en el mismo lugar que un punto de donación (donaciones/puntos.js).
const CON_DONACION = new Set(['asu-2', 'asu-3']);
const diaPY = new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/Asuncion'});
const corta = f => f.split('-').reverse().slice(0, 2).map(Number).join('/');
const numero = new Intl.NumberFormat('es-PY');

export function reunir(municipales, fecha, ahora, aportes = []) {
  const hoy = Date.parse(diaPY.format(ahora));
  const reciente = visto => (hoy - Date.parse(visto)) / 86400000 <= DIAS;
  return [
    ...municipales.map(([n, nombre, familias, lat, lon, marcas]) => ({
      id: 'asu-' + n, nombre, lugar: 'Asunción', lat, lon, familias, visto: fecha, municipal: true,
      aprox: !marcas.includes('v'), ocupacion: marcas.includes('o'), lleno: marcas.includes('l'),
      agua: CON_AGUA[n], fuente: ['Municipalidad de Asunción', PORTAL]
    })),
    ...PUNTOS, ...aportes.filter(p => !p.hasta || p.hasta >= diaPY.format(ahora))
  ].map(p => ({...p, confirmado: reciente(p.visto)}));
}

function crear(tag, texto = '', clase = '') {
  const e = document.createElement(tag);
  e.textContent = texto;
  e.className = clase;
  return e;
}
function enlace([texto, href]) {
  const a = crear('a', texto);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function globo(p, llegar) {
  const caja = crear('div', '', 'pop refugio-globo');
  const parrafo = texto => caja.append(crear('p', texto));
  caja.append(crear('span', (p.confirmado ? 'Refugio · dato del ' : 'Sin confirmar desde el ') + corta(p.visto), 'et ' + (p.confirmado ? 'confirmado' : 'dudoso')),
    crear('h3', p.nombre), crear('small', p.lugar + (p.aprox ? ' · ubicación aproximada' : '')));
  if (p.agua) {
    const alerta = crear('p', `Un medio informó agua en este refugio el ${corta(p.agua[0])}. `, 'agua');
    alerta.append(enlace(p.agua[1]));
    caja.append(alerta);
  }
  if (p.lleno) parrafo('Lleno, según la Municipalidad.');
  if (p.familias) parrafo(`${numero.format(p.familias)} ${p.familias === 1 ? 'familia alojada' : 'familias alojadas'}`);
  if (p.previsto) parrafo(`Lugar previsto para ${numero.format(p.previsto)} familias`);
  if (p.ocupacion) parrafo('Figura como ocupación: es un asentamiento de familias, no un predio cedido.');
  if (p.nota) parrafo(p.nota);
  parrafo(p.confirmado ? 'El mapa no sabe si queda lugar. Consultá antes de ir.' : 'Puede haber cerrado. Consultá antes de ir.');
  const ir = crear('a', '¿Puedo llegar?', 'boton');
  ir.href = '#llegar';
  ir.onclick = () => llegar({lat: p.lat, lng: p.lon}, p.nombre);
  const fuentes = crear('small', 'Fuente: ');
  fuentes.append(p.comunitario ? 'Aporte de la comunidad revisado' : enlace(p.fuente));
  caja.append(ir, fuentes);
  return caja;
}

export function iniciar({map, controlCapas, margenes, grupos, ahora, llegar, observarAyuda, inicial = true, alActualizar}) {
  const capa = L.layerGroup([], {attribution: `Refugios: <a href="${PORTAL}">Municipalidad de Asunción</a> y medios`});
  if (inicial) capa.addTo(map);
  controlCapas.addOverlay(capa, 'Refugios');
  const info = crear('div', '', 'info-refugio');
  info.innerHTML = CASA;
  const total = crear('span');
  info.append(total);
  document.querySelector('.leyenda').append(info);
  let aportes = [], cantidad = 0;
  let municipales = MUNICIPALES, fecha = FECHA, dibujada;
  function mostrar() {
    const clave = diaPY.format(ahora()) + fecha;
    if (clave === dibujada) return;
    dibujada = clave;
    const lista = reunir(municipales, fecha, ahora(), aportes);
    cantidad = lista.length;
    grupos.poner(capa, lista.map((p, i) => {
      // De cerca, los que comparten el punto se dibujan uno al lado del otro para poder tocarlos.
      const juntos = lista.slice(0, i).filter(q => Math.abs(q.lat - p.lat) < 1e-4 && Math.abs(q.lon - p.lon) < 1e-4).length;
      const corrido = 36 * (juntos + (CON_DONACION.has(p.id) ? 1 : 0));
      const titulo = (p.animales ? '' : 'Refugio: ') + p.nombre;
      const marca = L.marker([p.lat, p.lon], {title: titulo, alt: titulo, zIndexOffset: -50,
        icon: L.divIcon({className: '', iconSize: [32, 32], iconAnchor: [16 - corrido, 16], popupAnchor: [corrido, -14],
          html: `<div class="refugio${p.confirmado ? '' : ' dudoso'}${p.agua ? ' con-agua' : ''}">${CASA}</div>`})
      }).bindPopup(() => globo(p, llegar), {maxWidth: 300, maxHeight: 260, ...margenes});
      // La clave cambia con los datos: agrupar.js conserva la marca anterior si es la misma.
      return {clave: ['refugio', p.id, p.visto, p.familias, p.confirmado].join('/'), posicion: L.latLng(p.lat, p.lon),
        tipo: 'refugio', cantidad: 1, comunitario: p.comunitario, dibujo: marca, simbolo: CASA, confirmado: p.confirmado};
    }));
    total.textContent = 'Refugios · ' + cantidad;
    info.hidden = !cantidad || !map.hasLayer(capa);
    alActualizar?.(capa, cantidad);
  }
  capa.on('add remove', () => { info.hidden = !cantidad || !map.hasLayer(capa); });
  mostrar();
  setInterval(mostrar, 60000);
  observarAyuda('refugio', puntos => { aportes = puntos; dibujada = null; mostrar(); });
  // Si el portal no responde o cambió de formato, queda la copia guardada con su fecha.
  fetch('/api/refugios', {signal: AbortSignal.timeout(12000)})
    .then(r => r.ok ? r.json() : Promise.reject(new Error('Error ' + r.status)))
    .then(nueva => {
      if (nueva.fecha < FECHA) return;
      municipales = combinar(MUNICIPALES, new Map(nueva.lista));
      fecha = nueva.fecha;
      dibujada = null;
      mostrar();
    }).catch(() => console.warn('Se muestra la copia guardada de los refugios de Asunción.'));
}
