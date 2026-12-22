// «¿Puedo llegar?»: busca un camino y lo compara con los avisos de medios y los reportes vecinales.
// Nunca dice que un camino es seguro: solo muestra lo que se sabe de él.
// El camino lo calcula OSRM en el servidor de FOSSGIS. Es un servicio de uso liviano: una consulta por segundo
// como máximo, con la atribución a la vista. Un sitio con muchas visitas necesita otro proveedor.
const SERVICIO = 'https://routing.openstreetmap.de/routed-car/route/v1/driving/';

// Un aviso de ruta o puente con ubicación exacta queda a pocos metros de la ruta dibujada. Los aproximados
// pueden estar lejos del corte real y los barrios ocupan una zona: esos se muestran como «cerca».
const EN_CAMINO = 100, CERCA_APROX = 3000, CERCA_BARRIO = 1000, CERCA_VECINAL = 200;

// Polilínea codificada de OSRM (precisión 5) a [[lat, lng], …].
export function decodificar(texto) {
  const puntos = [];
  let i = 0, lat = 0, lng = 0;
  const numero = () => {
    let b, corrimiento = 0, valor = 0;
    do {
      b = texto.charCodeAt(i++) - 63;
      if (!(b >= 0)) throw new Error('Ruta inválida');
      valor |= (b & 31) << corrimiento;
      corrimiento += 5;
    } while (b >= 32);
    return valor & 1 ? ~(valor >> 1) : valor >> 1;
  };
  while (i < texto.length) {
    lat += numero();
    lng += numero();
    puntos.push([lat / 1e5, lng / 1e5]);
  }
  return puntos;
}

// Distancia de un punto al camino, y a cuántos metros de la salida está ese lugar.
export function medir(camino, lat, lng) {
  const ky = 111195, kx = ky * Math.cos(lat * Math.PI / 180);
  let distancia = Infinity, avance = 0, recorrido = 0;
  for (let i = 1; i < camino.length; i++) {
    const ax = (camino[i - 1][1] - lng) * kx, ay = (camino[i - 1][0] - lat) * ky;
    const dx = (camino[i][1] - lng) * kx - ax, dy = (camino[i][0] - lat) * ky - ay;
    const largo = Math.hypot(dx, dy);
    const t = largo ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / largo ** 2)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < distancia) { distancia = d; avance = recorrido + t * largo; }
    recorrido += largo;
  }
  return {distancia, avance};
}

// Avisos y reportes que tocan un camino, en el orden en que se los encuentra.
export function revisar(camino, avisos, vecinales) {
  const enCamino = [], cerca = [], previos = [], vecinos = [];
  for (const x of avisos) {
    const {distancia, avance} = medir(camino, x.lat, x.lon);
    const exacto = x.tipo !== 'barrio' && !x.aprox;
    if (distancia > (exacto ? EN_CAMINO : x.tipo === 'barrio' ? CERCA_BARRIO : CERCA_APROX)) continue;
    (x.estado !== 'vigente' ? previos : exacto ? enCamino : cerca).push({x, avance});
  }
  for (const x of vecinales) {
    const {distancia, avance} = medir(camino, x.posicion.lat, x.posicion.lng);
    if (distancia <= CERCA_VECINAL) vecinos.push({x, avance});
  }
  for (const lista of [enCamino, cerca, previos, vecinos]) lista.sort((a, b) => a.avance - b.avance);
  return {enCamino, cerca, previos, vecinos};
}

// La opción con menos avisos vigentes. En un empate queda la que el servicio puso primero.
export function elegir(opciones) {
  const peso = o => o.revision.enCamino.length * 1000 + o.revision.cerca.length + o.revision.vecinos.length;
  return opciones.reduce((mejor, o, i) => peso(o) < peso(opciones[mejor]) ? i : mejor, 0);
}

export function leerRespuesta(datos) {
  if (datos?.code !== 'Ok' || !datos.routes?.length || datos.waypoints?.length !== 2) throw new Error('Sin ruta');
  return {
    caminos: datos.routes.slice(0, 3).map(r => {
      const puntos = decodificar(r.geometry);
      if (puntos.length < 2 || !(r.distance >= 0) || !(r.duration >= 0)) throw new Error('Ruta inválida');
      return {puntos, metros: r.distance, segundos: r.duration};
    }),
    desvios: datos.waypoints.map(w => w.distance)
  };
}

export function duracion(segundos) {
  const minutos = Math.max(1, Math.round(segundos / 60)), h = Math.floor(minutos / 60), m = minutos % 60;
  return h ? h + ' h' + (m ? ' ' + m + ' min' : '') : m + ' min';
}

const km = new Intl.NumberFormat('es-PY', {maximumFractionDigits: 1});
const distancia = metros => metros < 1000 ? Math.round(metros / 10) * 10 + ' m'
  : (metros < 20000 ? km.format(metros / 1000) : Math.round(metros / 1000)) + ' km';
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);

function crear(etiqueta, texto, clase) {
  const e = document.createElement(etiqueta);
  if (texto) e.textContent = texto;
  if (clase) e.className = clase;
  return e;
}

export function iniciar({map, avisos, vecinales, actualizado, verAviso, abrirEnMapa, confirmarGPS, iconos, fecha}) {
  const $ = id => document.getElementById(id);
  const capa = L.layerGroup().addTo(map);
  const credito = 'Camino: <a href="https://routing.openstreetmap.de/about.html">OSRM · FOSSGIS</a>';
  const campos = ['desde', 'hasta'].map((id, i) => ({
    id, letra: 'AB'[i], entrada: $(id), lista: $(id + 'Res'), punto: null
  }));
  let turno = 0, ultimoPedido = 0, busqueda, opciones = [], elegida = 0, conCredito = false;

  const estado = texto => { $('estadoLlegar').textContent = texto; };
  const marca = campo => L.marker(campo.punto, {interactive: false, keyboard: false, zIndexOffset: 2000,
    icon: L.divIcon({className: 'extremo', html: campo.letra, iconSize: [28, 28]})});

  function dibujar() {
    capa.clearLayers();
    const linea = (o, color, weight) => L.polyline(o.puntos, {color, weight, opacity: 1, interactive: false}).addTo(capa);
    opciones.forEach((o, i) => { if (i !== elegida) linea(o, '#6b7c7f', 4); });
    if (opciones[elegida]) {
      linea(opciones[elegida], '#fff', 9);
      linea(opciones[elegida], '#1d4ed8', 5);
    }
    for (const c of campos) if (c.punto) marca(c).addTo(capa);
    $('quitarCamino').hidden = !opciones.length;
    if (!!opciones.length !== conCredito) {
      conCredito = !conCredito;
      map.attributionControl[conCredito ? 'addAttribution' : 'removeAttribution'](credito);
    }
  }
  function encuadrar() {
    const o = opciones[elegida];
    if (o) map.fitBounds(L.latLngBounds(o.puntos), {paddingTopLeft: [30, 80], paddingBottomRight: [30, 100], animate: false});
  }

  // Un cambio en la salida o la llegada descarta el resultado anterior: ya no corresponde a lo que se lee arriba.
  function descartar() {
    ++turno;
    opciones = [];
    $('resultadoLlegar').hidden = true;
    $('calcular').disabled = false;
    estado('');
    dibujar();
  }
  function fijar(campo, lat, lng, nombre) {
    busqueda?.abort();
    campo.punto = [lat, lng];
    campo.entrada.value = nombre;
    campo.lista.hidden = true;
    descartar();
  }

  async function buscar(campo) {
    const q = campo.entrada.value.trim();
    if (!q) return campo.entrada.focus();
    busqueda?.abort();
    const control = busqueda = new AbortController();
    const limite = setTimeout(() => control.abort(), 12000);
    estado('Buscando…');
    try {
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=py&accept-language=es&q=' +
        encodeURIComponent(q), {signal: control.signal});
      if (!r.ok) throw new Error('Error ' + r.status);
      const lugares = await r.json();
      if (control !== busqueda) return;
      campo.lista.replaceChildren(...lugares.map(x => {
        const li = crear('li'), b = crear('button', x.display_name);
        b.type = 'button';
        b.onclick = () => { fijar(campo, +x.lat, +x.lon, x.display_name.split(',').slice(0, 2).join(',')); $('calcular').focus(); };
        li.append(b);
        return li;
      }));
      campo.lista.hidden = !lugares.length;
      estado(lugares.length ? 'Elegí un resultado de la lista.' : 'Sin resultados. Probá con calle y ciudad.');
    } catch {
      if (control === busqueda) estado('El buscador no respondió. Intentá de nuevo.');
    } finally {
      clearTimeout(limite);
    }
  }

  async function ubicarme() {
    if (!navigator.geolocation) return estado('Tu navegador no permite obtener la ubicación.');
    if (!await confirmarGPS('Usamos tu zona aproximada como punto de salida. Al buscar el camino, esa zona se envía al servicio de rutas de OpenStreetMap Alemania (FOSSGIS).')) return;
    descartar();
    const actual = turno;
    estado('Buscando tu ubicación…');
    navigator.geolocation.getCurrentPosition(({coords}) => {
      // La misma zona de unos 140 m que usa el resto del mapa.
      if (actual === turno) fijar(campos[0], Math.round(coords.latitude * 800) / 800, Math.round(coords.longitude * 750) / 750, 'Tu zona aproximada');
    }, () => { if (actual === turno) estado('No pudimos obtener tu ubicación. Revisá el permiso o escribí la salida.'); },
    {enableHighAccuracy: true, timeout: 15000});
  }

  async function calcular() {
    const falta = campos.find(c => !c.punto);
    if (falta) return falta.entrada.value.trim() ? buscar(falta)
      : (estado(falta.id === 'desde' ? 'Falta el punto de salida.' : 'Falta el destino.'), falta.entrada.focus());
    descartar();
    const actual = turno;
    $('calcular').disabled = true;
    estado('Buscando caminos y revisando los avisos…');
    try {
      const espera = ultimoPedido + 1100 - Date.now();
      if (espera > 0) await new Promise(ok => setTimeout(ok, espera));
      if (actual !== turno) return;
      ultimoPedido = Date.now();
      const tramo = campos.map(c => c.punto[1].toFixed(5) + ',' + c.punto[0].toFixed(5)).join(';');
      const r = await fetch(SERVICIO + tramo + '?overview=full&geometries=polyline&alternatives=true', {signal: AbortSignal.timeout(20000)});
      const datos = await r.json();
      if (actual !== turno) return;
      if (datos.code === 'NoRoute' || datos.code === 'NoSegment') return estado('No encontramos un camino en auto entre esos puntos.');
      const {caminos, desvios} = leerRespuesta(datos);
      // Sin la lista de avisos no se puede decir nada del camino: se avisa en lugar de mostrarlo vacío.
      const lista = await avisos().catch(() => null);
      if (actual !== turno) return;
      const zonas = vecinales();
      opciones = caminos.map(c => ({...c, revision: revisar(c.puntos, lista || [], zonas.lista)}));
      elegida = elegir(opciones);
      estado('');
      mostrar({sinAvisos: !lista, sinVecinales: !zonas.listos, desvios});
      encuadrar();
    } catch {
      if (actual === turno) estado('El servicio de rutas no respondió. Intentá de nuevo en un rato.');
    } finally {
      if (actual === turno) $('calcular').disabled = false;
    }
  }

  function fila(icono, clase, titulo, lineas, abrir) {
    const li = crear('li', '', clase), b = crear('button', '', 'fila'), i = crear('i'), s = crear('span');
    b.type = 'button';
    i.innerHTML = icono;  // Dibujo fijo de la página, sin datos externos.
    s.append(crear('b', titulo), ...lineas.filter(Boolean).map(t => crear('small', t)));
    b.append(i, s);
    b.onclick = abrir;
    li.append(b);
    return li;
  }

  function mostrar(fallas) {
    const caja = $('resultadoLlegar'), o = opciones[elegida], {enCamino, cerca, previos, vecinos} = o.revision;
    const titulo = crear('h3'), partes = [];
    if (fallas.sinAvisos) {
      titulo.textContent = 'No pudimos revisar los avisos';
      titulo.className = 'atencion';
      partes.push(crear('p', 'El camino está dibujado, pero no sabemos si hay cortes. Recargá la página para volver a intentar.'));
    } else if (enCamino.length) {
      titulo.textContent = plural(enCamino.length, 'aviso vigente', 'avisos vigentes') + ' en este camino';
      titulo.className = 'corte';
      if (opciones.length > 1 && opciones.every(p => p.revision.enCamino.length))
        partes.push(crear('p', 'Todos los caminos que encontramos tienen avisos vigentes.'));
    } else if (cerca.length || vecinos.length) {
      titulo.textContent = 'Hay avisos cerca de este camino';
      titulo.className = 'atencion';
    } else titulo.textContent = 'Sin avisos conocidos en este camino';
    if (!enCamino.length && !fallas.sinAvisos)
      partes.push(crear('p', 'Puede haber cortes que nadie informó. No cruces si el agua cubre el camino.'));
    if (fallas.sinVecinales) partes.push(crear('p', 'Los reportes vecinales no se pudieron revisar.'));
    const lejos = fallas.desvios.map((d, i) => d > 500 && `La ${['salida', 'llegada'][i]} queda a ${distancia(d)} de la calle más cercana.`).filter(Boolean);
    if (lejos.length) partes.push(crear('p', lejos.join(' ')));

    const selector = crear('div', '', 'opciones-camino');
    selector.setAttribute('role', 'group');
    selector.setAttribute('aria-label', 'Caminos encontrados');
    opciones.forEach((p, i) => {
      const b = crear('button'), n = p.revision.enCamino.length;
      b.type = 'button';
      b.setAttribute('aria-pressed', String(i === elegida));
      b.append(crear('b', distancia(p.metros)), crear('span', duracion(p.segundos)),
        crear('small', fallas.sinAvisos ? 'Sin revisar' : n ? plural(n, 'aviso', 'avisos') : 'Sin avisos en ruta'));
      b.onclick = () => {
        elegida = i;
        mostrar(fallas);
        encuadrar();
        $('resultadoLlegar').querySelectorAll('.opciones-camino button')[i].focus();
      };
      selector.append(b);
    });

    const bloque = (nombre, nota, filas) => {
      if (!filas.length) return;
      const ul = crear('ul', '', 'lista-camino');
      ul.append(...filas);
      partes.push(crear('h4', nombre), ...(nota ? [crear('p', nota)] : []), ul);
    };
    const deAviso = ({x, avance}) => fila(iconos[x.tipo] || iconos.aviso, x.estado, x.titulo,
      [x.lugar, `${fecha(x.fecha)} · a ${distancia(avance)} de la salida` + (x.aprox ? ' · ubicación aproximada' : '')], () => verAviso(x));
    bloque('En el camino', '', enCamino.map(deAviso));
    bloque('Cerca del camino', 'Barrios afectados y avisos con ubicación aproximada: pueden estar o no sobre tu ruta.', cerca.map(deAviso));
    bloque('Reportes vecinales', 'De las últimas 48 h.', vecinos.map(({x, avance}) =>
      fila(iconos.vecinal, 'vecinal', x.titulo, [x.detalle, `a ${distancia(avance)} de la salida`], () => abrirEnMapa(x.abrir))));
    bloque('Avisos previos en el camino', 'Sin novedades recientes. Pueden seguir igual o estar resueltos.', previos.map(deAviso));

    const ver = crear('button', 'Ver el camino en el mapa', 'boton prim ver-camino');
    ver.type = 'button';
    ver.onclick = () => abrirEnMapa(encuadrar);
    const fuentes = crear('small', '', 'fuentes-camino');
    fuentes.innerHTML = 'Tiempos sin contar tránsito, agua ni desvíos. Camino: <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">OSRM · FOSSGIS</a>, datos © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> (ODbL). <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Corregir el mapa</a>.';
    caja.replaceChildren(titulo, selector, ver, ...partes,
      crear('small', fallas.sinAvisos ? '' : 'Avisos: ' + actualizado(), 'fuentes-camino'), fuentes);
    caja.hidden = false;
    dibujar();
  }

  for (const c of campos) {
    c.entrada.addEventListener('input', () => {
      busqueda?.abort();
      busqueda = null;
      c.lista.hidden = true;
      if (c.punto || opciones.length) { c.punto = null; descartar(); }
    });
    c.entrada.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !c.punto) { e.preventDefault(); buscar(c); }
    });
    $(c.id + 'Buscar').onclick = () => buscar(c);
  }
  $('salidaGPS').onclick = ubicarme;
  $('formLlegar').addEventListener('submit', e => { e.preventDefault(); calcular(); });
  $('borrarCamino').onclick = $('quitarCamino').onclick = () => {
    busqueda?.abort();
    for (const c of campos) { c.punto = null; c.entrada.value = ''; c.lista.hidden = true; }
    descartar();
  };
  $('quitarCamino').addEventListener('click', () => $('abrirLlegar').focus());

  // Hasta acá los botones no respondían: recién ahora se habilita el formulario.
  estado('');
  $('formLlegar').inert = false;

  const nombrar = (lat, lng) => `Punto ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  return {
    // Desde la ficha de un punto: la ubicación propia es la salida; cualquier otro lugar, el destino.
    usar({lat, lng, tipo}, nombre) {
      fijar(campos[tipo === 'gps' ? 0 : 1], lat, lng, tipo === 'toque' ? nombrar(lat, lng) : nombre);
    },
    // Tocar el mapa con el panel al lado completa lo que falta; con las dos puntas puestas, cambia el destino.
    tocar(lat, lng) { fijar(campos.find(c => !c.punto) || campos[1], lat, lng, nombrar(lat, lng)); }
  };
}
