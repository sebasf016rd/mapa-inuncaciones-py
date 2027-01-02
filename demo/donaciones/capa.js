import {PUNTOS, TABLERO} from './puntos.js';

// Sin una confirmación en estos días, el punto se muestra apagado y con la advertencia.
const DIAS = 7;
const CORAZON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5 4 12.6a5 5 0 0 1 7.1-7.1l.9 1 .9-1a5 5 0 0 1 7.1 7.1z"/></svg>';
const diaPY = new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/Asuncion'});
const corta = f => f.split('-').reverse().map(Number).join('/');

// Los que siguen abiertos en esa fecha. `hasta` incluye ese día.
export function vigentes(puntos, ahora) {
  const hoy = diaPY.format(ahora);
  return puntos.filter(p => !p.hasta || p.hasta >= hoy)
    .map(p => ({...p, confirmado: (Date.parse(hoy) - Date.parse(p.visto)) / 86400000 <= DIAS}));
}

function crear(tag, texto = '', clase = '') {
  const e = document.createElement(tag);
  e.textContent = texto;
  e.className = clase;
  return e;
}
function enlace(texto, href) {
  const a = crear('a', texto);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function globo(p, llegar) {
  const caja = crear('div', '', 'pop donacion-globo');
  caja.append(crear('span', p.confirmado ? 'Confirmado el ' + corta(p.visto) : 'Sin confirmar', 'et ' + (p.confirmado ? 'confirmada' : 'dudosa')),
    crear('h3', p.nombre), crear('small', p.lugar + (p.aprox ? ' · ubicación aproximada' : '')));
  const fila = (titulo, texto) => {
    if (!texto) return;
    const linea = crear('p');
    linea.append(crear('b', titulo + ' '), texto);
    caja.append(linea);
  };
  if (!p.confirmado) caja.append(crear('p', `Último dato: ${corta(p.visto)}. Consultá antes de ir, puede haber cerrado.`));
  fila('Reciben:', p.recibe);
  fila('Horario:', p.horario);
  if (p.nota) caja.append(crear('p', p.nota));
  if (p.hasta) fila('Hasta:', corta(p.hasta));
  const ir = crear('a', '¿Puedo llegar?', 'boton');
  ir.href = '#llegar';
  ir.onclick = () => llegar({lat: p.lat, lng: p.lon}, p.nombre);
  const fuentes = crear('small', 'Datos: ');
  fuentes.append(p.comunitario ? 'Aporte de la comunidad revisado' : enlace('Esri Paraguay', TABLERO));
  if (p.fuente) fuentes.append(' · ', enlace(...p.fuente));
  caja.append(ir, fuentes);
  return caja;
}

export function iniciar({map, controlCapas, margenes, grupos, ahora, llegar, observarAyuda, inicial = true, alActualizar}) {
  const capa = L.layerGroup([], {attribution: `Donaciones: <a href="${TABLERO}">Esri Paraguay</a>`});
  if (inicial) capa.addTo(map);
  controlCapas.addOverlay(capa, 'Puntos de donación');
  const info = crear('div', '', 'info-donacion');
  info.innerHTML = CORAZON;
  const total = crear('span');
  info.append(total);
  document.querySelector('.leyenda').append(info);
  let dia, aportes = [], cantidad = 0;
  function mostrar() {
    const hoy = diaPY.format(ahora());
    if (hoy === dia) return;
    dia = hoy;
    const lista = vigentes([...PUNTOS, ...aportes], ahora());
    cantidad = lista.length;
    grupos.poner(capa, lista.map(p => {
      const titulo = 'Punto de donación: ' + p.nombre;
      const marca = L.marker([p.lat, p.lon], {title: titulo, alt: titulo, zIndexOffset: -100,
        icon: L.divIcon({className: '', iconSize: [32, 32], popupAnchor: [0, -14],
          html: `<div class="donacion${p.confirmado ? '' : ' dudosa'}">${CORAZON}</div>`})
      }).bindPopup(() => globo(p, llegar), {maxWidth: 300, maxHeight: 260, ...margenes});
      return {clave: `donacion/${p.id}/${p.confirmado}`, posicion: L.latLng(p.lat, p.lon), tipo: 'donacion', cantidad: 1, comunitario: p.comunitario, dibujo: marca, simbolo: CORAZON, confirmado: p.confirmado};
    }));
    total.textContent = 'Puntos de donación · ' + cantidad;
    info.hidden = !cantidad || !map.hasLayer(capa);
    alActualizar?.(capa, cantidad);
  }
  capa.on('add remove', () => { info.hidden = !cantidad || !map.hasLayer(capa); });
  mostrar();
  // La página puede quedar abierta de un día para el otro.
  setInterval(mostrar, 60000);
  observarAyuda('donacion', puntos => { aportes = puntos; dia = null; mostrar(); });
}
