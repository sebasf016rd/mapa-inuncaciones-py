import { iniciar as iniciarGrupos } from '../agrupar.js';

const $ = id => document.getElementById(id);
const reloj = new Intl.DateTimeFormat('es-PY', { timeZone: 'America/Asuncion', day:'numeric', month:'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const hora = fecha => reloj.format(Date.parse(fecha));
export const limites = z => [[z.fila / 200, z.columna / 200], [(z.fila + 1) / 200, (z.columna + 1) / 200]];
const clave = z => z.fila + '/' + z.columna;
const punto = z => [(z.fila + .5) / 200, (z.columna + .5) / 200];
const rayo = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 2-11 12h8l-1 8 11-13h-8z"/></svg>';
const FUENTE = 'mapaemergencia.org';
const HORA = 3600000;
// Horas durante las que un reporte cuenta como reciente. El servidor usa el mismo valor para los totales.
const RECIENTE = 3;

export function hace(desde, ahora) {
  const minutos = Math.floor((ahora - desde) / 60000);
  return minutos < 1 ? 'hace instantes' : minutos < 60 ? 'hace ' + minutos + ' min' : 'hace ' + Math.floor(minutos / 60) + ' h';
}

// Un reporte viejo pesa menos a la vista: reciente hasta 3 h, intermedio hasta 12 h y antiguo después.
export const antiguedad = (desde, ahora) => ahora - desde < RECIENTE * HORA ? 0 : ahora - desde < 12 * HORA ? 1 : 2;
const rellenos = [.64, .42, .22], opacidades = [1, .78, .55];

// Con pocos reportes se muestra la cantidad. Hasta 9, el porcentaje redondeado la conserva exacta.
export const proporcion = ({n, sin}) => n < 10 ? Math.round(sin * n / 100) + ' de ' + n + ' sin luz' : sin + '% sin luz';

const conteo = (sin, con) => [sin && sin + ' sin luz', con && con + ' con luz'].filter(Boolean).join(' · ');
const clase = z => z.sin && z.con ? 'mixto' : z.sin ? 'corte' : 'servicio';
const resumen = z => z.sin && z.con ? 'Reportes distintos' : z.sin ? 'Sin luz' : 'Con luz';

function texto(tag, valor) {
  const e = document.createElement(tag);
  e.textContent = valor;
  return e;
}

function agregarCredito(contenedor) {
  const credito = $('creditoLuz').cloneNode(true);
  credito.removeAttribute('id');
  contenedor.append(document.querySelector('.origen-luz a').cloneNode(true), document.createElement('br'), credito);
}

function globo(z, horas) {
  const pop = document.createElement('div');
  pop.className = 'pop';
  pop.append(texto('h3', resumen(z)), texto('small', 'Sin verificar · ' + horas + ' h · Zonas de ≈500 m'));
  const lista = document.createElement('ul');
  lista.className = 'vecinales';
  const li = document.createElement('li');
  li.append(texto('b', conteo(z.sin, z.con) + ' · ' + hora(z.ultimo)));
  agregarCredito(li);
  lista.append(li);
  pop.append(lista);
  return pop;
}

function marca(z, map, margenes, previa, horas, franja) {
  const id = ['luz', horas, franja, z.id, z.ultimo, z.sin, z.con].join(' ');
  if (id === previa?.clave) return previa;
  const titulo = conteo(z.sin, z.con) + ' · Sin verificar';
  const icon = L.divIcon({className: 'marca-luz ' + clase(z), html: rayo, iconSize: [30, 30]});
  const area = L.rectangle(limites(z), {color: z.sin ? '#b85a00' : '#006864',
    weight: 2, dashArray: '5 5', fillOpacity: .08, interactive: false});
  const dibujo = L.marker(z.posicion, {icon, title: titulo, alt: titulo, opacity: opacidades[franja]})
    .on('popupopen', () => area.addTo(map))
    .on('popupclose', () => area.remove())
    .bindPopup(globo(z, horas), {offset: [0, -10], ...margenes});
  return { clave: id, posicion: L.latLng(z.posicion), dibujo, tipo: 'luz', sin: z.sin, cantidad: z.sin + z.con };
}

// El archivo abre en el día más reciente que tenga algún barrio con datos.
export function diaInicial(dias) {
  for (let i = dias.length - 1; i >= 0; i--) if (Object.keys(dias[i].barrios).length) return i;
  return dias.length - 1;
}

const fechaDia = (fecha, largo = false) => new Date(fecha + 'T12:00:00Z').toLocaleDateString('es-PY', {
  day: 'numeric', month: largo ? 'long' : 'short', year: largo ? 'numeric' : undefined, timeZone: 'America/Asuncion'
});
const colores = ['#158478', '#ecc541', '#e8812e', '#bd3234'];
export const colorBarrio = dato => Number.isInteger(dato?.n) && dato.n >= 3 &&
  Number.isFinite(dato.sin) && dato.sin >= 0 && dato.sin <= 100
  ? colores[Math.min(3, Math.floor(dato.sin / 25))] : null;

// Usar la misma selección para los polígonos, el encuadre y la lista.
export function barriosConDatos(geo, resumen) {
  return Object.entries(resumen ?? {}).filter(([id, dato]) => geo?.[id]?.anillos?.length && colorBarrio(dato))
    .sort(([, a], [, b]) => b.sin - a.sin || b.n - a.n);
}

// Las celdas de «zonas» ya incluyen todos los reportes. «sueltas» solo trae los que no forman un barrio.
// Si no se puede dibujar ningún barrio, usar la grilla completa sin contar dos veces las mismas personas.
export function vistaLuz(geo, actual, hist) {
  const resumen = hist?.barrios ?? actual?.barrios;
  const barrios = barriosConDatos(geo, resumen);
  const sinPlano = Object.entries(resumen ?? {}).reduce((n, [id, dato]) =>
    n + (!geo?.[id]?.anillos?.length && colorBarrio(dato) ? dato.n : 0), 0);
  const celdas = barrios.length ? actual?.sueltas : actual?.zonas;
  const zonas = (geo === undefined ? [] : celdas ?? []).map(z => ({
    id: clave(z), fila: z.fila, columna: z.columna, posicion: punto(z),
    sin: z.sin_luz, con: z.con_luz, ultimo: z.ultimo
  })).sort((a, b) => Date.parse(b.ultimo) - Date.parse(a.ultimo));
  // Sin participantes el histórico no tiene porcentajes, aunque la fuente devuelva con=0.
  const totales = hist ? (hist.n ? {sin: 100 - hist.con, con: hist.con} : null)
    : actual ? {sin: actual.recientes.sin_luz, con: actual.recientes.con_luz} : null;
  return {barrios, zonas, sinPlano, totales};
}

async function pedir(ruta) {
  const control = new AbortController();
  const limite = setTimeout(() => control.abort(), 18000);
  try {
    const r = await fetch(ruta, {cache: 'no-store', signal: control.signal});
    if (r.ok) {
      const d = await r.json();
      if (Number.isFinite(Date.parse(d.consulta)) && Date.parse(d.valido_hasta) > Date.now()) return d;
    }
  } catch { /* El panel distingue la falta de conexión de una respuesta sin reportes. */ }
  finally { clearTimeout(limite); }
  return null;
}

// Los barrios con geometría que no llegan al mínimo se dibujan en gris.
export function barriosSinDatos(geo, activos) {
  const conDatos = new Set(activos.map(([id]) => id));
  return Object.keys(geo ?? {}).filter(id => geo[id]?.anillos?.length && !conDatos.has(id));
}

// `relativos` reúne los textos que dicen hace cuánto fue un reporte, para ponerlos al día.
function crearBarrios(map, capa, fondo, margenes, relativos) {
  let geometria, anterior, periodoActual;
  const grises = new Map();
  const anillos = barrio => barrio.anillos.map(r => r.map(([x, y]) => [y, x]));
  const cantidad = dato => dato.n < 10 ? '' : ' · ' + dato.n + ' reportes';

  function globoSinDatos({nombre, ciudad}) {
    const pop = document.createElement('div');
    pop.className = 'pop barrio-luz';
    pop.append(texto('h3', nombre + ' · ' + ciudad), texto('small', periodoActual),
      texto('b', 'Sin datos suficientes · menos de 3 reportes'));
    agregarCredito(pop);
    return pop;
  }

  function gris(id) {
    if (!grises.has(id)) {
      grises.set(id, L.polygon(anillos(geometria[id]), {pane: 'sinDatos', className: 'barrio-sin-datos',
        color: '#4f5f63', weight: 1, opacity: .8, fillColor: '#66757a', fillOpacity: .34})
        .bindPopup(() => globoSinDatos(geometria[id]), margenes));
    }
    return grises.get(id);
  }

  function globo({nombre, ciudad}, dato, periodo) {
    const pop = document.createElement('div');
    pop.className = 'pop barrio-luz';
    pop.append(texto('h3', nombre + ' · ' + ciudad), texto('small', periodo + ' · Sin verificar'),
      texto('b', proporcion(dato) + cantidad(dato)));
    if (dato.ultimo) pop.append(texto('small', 'Último reporte ' + hace(Date.parse(dato.ultimo), Date.now())));
    agregarCredito(pop);
    return pop;
  }

  function dibujar([id, dato], periodo, ahora) {
    const barrio = geometria[id];
    const color = colorBarrio(dato);
    const fillOpacity = dato.ultimo ? rellenos[antiguedad(Date.parse(dato.ultimo), ahora)] : .56;
    const poligono = L.polygon(anillos(barrio), {color, weight: 2, fillOpacity, className: 'barrio-electricidad'})
      .bindPopup(() => globo(barrio, dato, periodo), margenes).addTo(capa);
    const li = document.createElement('li');
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'fila';
    boton.style.setProperty('--color', color);
    const rotulo = document.createElement('span'), detalle = document.createElement('small');
    relativos.set(detalle, {antes: barrio.ciudad + cantidad(dato), fecha: dato.ultimo && Date.parse(dato.ultimo)});
    rotulo.append(texto('b', barrio.nombre), detalle);
    boton.append(rotulo, texto('b', proporcion(dato)), texto('span', '›'));
    boton.onclick = () => {
      map.fitBounds(poligono.getBounds(), {padding: [25, 25], maxZoom: 15, animate: false});
      poligono.openPopup();
    };
    li.append(boton);
    return li;
  }

  return (geo, activos, periodo, ahora) => {
    const clave = JSON.stringify([periodo, activos.map(([id, d]) =>
      [id, d.n, d.sin, d.ultimo, d.ultimo && antiguedad(Date.parse(d.ultimo), ahora)])]);
    if (geometria === geo && anterior === clave) return;
    if (geometria !== geo) {
      fondo.clearLayers();
      grises.clear();
    }
    anterior = clave;
    geometria = geo;
    periodoActual = periodo;
    capa.clearLayers();
    $('listaBarrios').replaceChildren(...activos.map(par => dibujar(par, periodo, ahora)));
    // Cada polígono gris se crea una vez. Al cambiar de período solo se agrega o se quita.
    const visibles = new Set(barriosSinDatos(geo, activos));
    for (const id of visibles) fondo.addLayer(gris(id));
    for (const [id, poligono] of grises) if (!visibles.has(id)) fondo.removeLayer(poligono);
  };
}

// `pais` son los límites con los que abre el mapa: todo Paraguay, como el de inundaciones.
export function iniciar(mapaBase, pais) {
  const panel = $('panelLuz');
  const map = L.map('mapaLuz', {zoomControl: false, attributionControl: false, fadeAnimation: false, zoomSnap: .25})
    .fitBounds(pais, {animate: false});
  // El crédito de los reportes queda siempre a la vista en el mapa. El completo está en «Fuentes y criterios».
  const [fuente, licencia] = document.querySelectorAll('.origen-luz a');
  const credito = L.control.attribution({prefix: false, position: 'bottomleft'})
    .addAttribution(`Reportes: ${fuente.outerHTML} · ${licencia.outerHTML}`).addTo(map);
  L.tileLayer(mapaBase, {className: 'base', maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
  L.control.zoom({position: 'topright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar'}).addTo(map);
  const arriba = [12, 12], abajo = [12, 24];
  const margenes = {autoPanPaddingTopLeft: arriba, autoPanPaddingBottomRight: abajo};
  const grupos = iniciarGrupos(map, arriba, abajo);
  const capa = L.featureGroup().addTo(map);
  // Debajo de los barrios con datos, para que sus bordes no queden tapados.
  map.createPane('sinDatos').style.zIndex = 350;
  const fondo = L.featureGroup().addTo(map);
  const relativos = new Map();
  const pintarBarrios = crearBarrios(map, capa, fondo, margenes, relativos);
  document.querySelectorAll('.colores-luz span').forEach((s, i) => s.style.setProperty('--color', colores[i]));
  // La vista que el mapa sostiene hasta que alguien lo mueve: el país al abrir
  // y todo el Gran Asunción después de elegir un período.
  let horas = 24, geometria, archivo, dia, encuadre = 'pais', altoLeyenda = 0;
  map.on('movestart', () => { encuadre = null; });
  let pidiendoGeo, pidiendoArchivo, vencimiento, intervalo, datos, pedido = 0;
  let marcas = new Map(), zonas = [], firma;
  const ubicaciones = new Map();

  function abrir(id) {
    const m = marcas.get(id);
    if (!m) return;
    map.closePopup();
    map.setView(m.posicion, 16, {animate: false});
    m.dibujo.openPopup();
  }

  function distancias() {
    const origen = map.getCenter();
    for (const [nodo, z] of ubicaciones) {
      const km = origen.distanceTo(z.posicion) / 1000;
      const distancia = km < .5 ? 'A menos de 500 m' : 'A ' + km.toLocaleString('es-PY', {maximumFractionDigits: 1}) + ' km';
      nodo.textContent = distancia + ' del centro del mapa';
    }
  }

  function edades(ahora) {
    for (const [nodo, r] of relativos) {
      if (!nodo.isConnected) relativos.delete(nodo);
      else nodo.textContent = [r.antes, r.fecha && hace(r.fecha, ahora)].filter(Boolean).join(' · ');
    }
  }

  function fila(z) {
    const li = document.createElement('li');
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'fila ' + clase(z);
    const icono = document.createElement('i');
    icono.innerHTML = rayo;
    const detalle = document.createElement('span');
    const distancia = document.createElement('small');
    ubicaciones.set(distancia, z);
    detalle.append(texto('b', conteo(z.sin, z.con)), distancia);
    const origen = document.createElement('small');
    relativos.set(origen, {antes: FUENTE, fecha: Date.parse(z.ultimo)});
    detalle.append(origen);
    boton.append(icono, detalle, texto('span', '›'));
    boton.lastChild.setAttribute('aria-hidden', 'true');
    boton.onclick = () => abrir(z.id);
    li.append(boton);
    return li;
  }

  // Todo el Gran Asunción: el contorno de los barrios, tengan datos o no.
  const region = () => L.latLngBounds(Object.values(geometria?.barrios ?? {})
    .flatMap(b => (b.anillos ?? []).flat().map(([x, y]) => [y, x])));

  // Sin argumento repone la vista sostenida. El botón centra los barrios con datos o las marcas y, si no hay, los barrios en gris.
  function encuadrar(manual) {
    const vista = manual === true ? null : encuadre;
    if (manual !== true && !vista) return;
    const limites = vista === 'pais' ? L.latLngBounds(pais) : vista ? region()
      : capa.getLayers().length ? capa.getBounds()
      : zonas.length ? L.latLngBounds(zonas.map(z => z.posicion)) : fondo.getBounds();
    if (!limites.isValid() || !map.getSize().y) return;
    if (!vista) map.closePopup();
    // La leyenda tapa la parte baja del mapa. En un mapa bajo se le cede hasta el 40% del alto.
    // Se le guarda el mayor alto que tuvo: así la misma vista no cambia de un período a otro ni mientras carga.
    const leyenda = $('leyendaLuz');
    if (!leyenda.hidden) altoLeyenda = Math.max(altoLeyenda, leyenda.offsetHeight);
    const pie = altoLeyenda ? Math.min(altoLeyenda + credito.getContainer().offsetHeight + 16, Math.round(map.getSize().y * .4)) : 30;
    // Arriba, una vista sostenida puede llegar casi al borde: los botones quedan a los costados.
    map.fitBounds(limites, {maxZoom: 14, paddingTopLeft: [25, vista ? 8 : 25], paddingBottomRight: [52, pie], animate: false});
    // Este ajuste también avisa `movestart`: la vista sigue sostenida hasta que la mueva otro.
    encuadre = vista;
  }

  function ampliar(si) {
    $('ampliarLuz').setAttribute('aria-pressed', String(si));
    $('ampliarLuz').setAttribute('aria-label', si ? 'Mostrar los filtros' : 'Ampliar el mapa');
    panel.classList.toggle('ampliado', si);
  }
  $('ampliarLuz').onclick = () => ampliar(!panel.classList.contains('ampliado'));
  $('centrarLuz').onclick = () => encuadrar(true);
  $('pestanaLuz').onclick = () => {
    ampliar(false);
    panel.querySelector('.contenido-luz').scrollTop = 0;
  };
  // La vista sostenida se acomoda al tamaño del mapa y al de la leyenda, que aparece con los reportes.
  const tamanos = new ResizeObserver(() => {
    if (panel.hidden) return;
    panel.style.setProperty('--pie-luz', (credito.getContainer().offsetHeight + 6) + 'px');
    map.invalidateSize({animate: false});
    encuadrar();
  });
  tamanos.observe(credito.getContainer());
  tamanos.observe($('mapaLuz'));
  tamanos.observe($('leyendaLuz'));

  function calendario() {
    const dias = archivo?.dias || [];
    const i = dias.findIndex(d => d.fecha === dia);
    $('diasLuz').hidden = !!horas || i < 0;
    for (const boton of document.querySelectorAll('[data-dia]')) {
      boton.hidden = !!horas || i < 0;
      boton.disabled = +boton.dataset.dia < 0 ? i <= 0 : i >= dias.length - 1;
    }
    if (horas || i < 0) return;
    $('fechaLuz').textContent = fechaDia(dia, true);
    $('diaLuz').max = dias.length - 1;
    $('diaLuz').value = i;
    $('diaLuz').setAttribute('aria-valuetext', $('fechaLuz').textContent);
    $('inicioLuz').textContent = fechaDia(dias[0].fecha);
    $('finLuz').textContent = fechaDia(dias.at(-1).fecha);
    return dias[i];
  }

  function dibujar() {
    if (panel.hidden || document.hidden) return;
    const ahora = Date.now();
    clearTimeout(vencimiento);
    if (horas && datos) {
      // Al vencer una celda también pueden cambiar los barrios y los totales del mismo resumen.
      const proxima = Math.min(...[datos.valido_hasta, ...datos.zonas.map(z => z.vence)]
        .map(f => Date.parse(f)).filter(Number.isFinite));
      if (proxima <= ahora) datos = undefined;
      else if (Number.isFinite(proxima)) vencimiento = setTimeout(() => { dibujar(); actualizar(); }, proxima - ahora + 50);
    }
    const hist = calendario();
    const periodo = horas ? 'Últimas ' + horas + ' h' : hist ? 'Histórico · ' + fechaDia(dia) : 'Histórico';
    const geo = geometria && geometria.barrios;
    const {barrios, zonas: nuevas, sinPlano, totales} = vistaLuz(geo, datos, hist);
    pintarBarrios(geo, barrios, periodo, ahora);
    const franjas = nuevas.map(z => antiguedad(Date.parse(z.ultimo), ahora));
    const nuevaFirma = JSON.stringify([horas, nuevas, franjas]);
    if (firma !== nuevaFirma) {
      firma = nuevaFirma;
      zonas = nuevas;
      marcas = new Map(zonas.map((z, i) => [z.id, marca(z, map, margenes, marcas.get(z.id), horas, franjas[i])]));
      grupos.poner(capa, [...marcas.values()]);
      ubicaciones.clear();
      $('zonasLuz').replaceChildren(...zonas.map(fila));
      distancias();
    }
    edades(ahora);
    const cantidad = barrios.length, sueltos = zonas.length, grises = fondo.getLayers().length;
    $('centrarLuz').disabled = !cantidad && !sueltos && !grises;
    $('leyendaLuz').hidden = !cantidad && !sueltos;
    $('escalaBarrios').hidden = !cantidad;
    $('sinDatosLuz').hidden = !grises;
    $('clavesLuz').hidden = !sueltos;
    // La clave de antigüedad aparece solo si algo de lo dibujado está aclarado.
    $('edadLuz').hidden = !franjas.some(Boolean) &&
      !barrios.some(([, d]) => d.ultimo && antiguedad(Date.parse(d.ultimo), ahora));
    $('vacioLuz').hidden = !!(cantidad || sueltos);
    if (!cantidad && !sueltos) {
      const cargando = geometria === undefined || (horas ? datos === undefined : archivo === undefined);
      $('vacioLuz').textContent = cargando ? 'Cargando reportes…'
        : (horas ? !datos : !hist) ? 'No se pudieron cargar los reportes.'
        : horas ? 'No hay reportes en este período.'
        : !hist.n ? 'Sin datos para esta fecha.'
        : !geometria || sinPlano ? 'Cartografía no disponible para estos reportes.'
        : 'Ningún barrio reúne 3 reportes en esta fecha.';
    }

    const tramo = Math.min(horas, RECIENTE);
    const {sin, con} = totales ?? {sin: 0, con: 0};
    const total = sin + con;
    const unidad = hist ? '%' : '';
    $('sinLuz').textContent = total ? sin + unidad : '—';
    $('conLuz').textContent = total ? con + unidad : '—';
    $('resumenLuz').hidden = $('proporcionLuz').hidden = !total;
    // Con reportes en el período pero ninguno reciente, se dice eso en lugar de mostrar ceros.
    $('tituloResumenLuz').hidden = !total && !datos?.zonas.length;
    $('tituloResumenLuz').textContent = hist ? 'Total de participantes'
      : (total ? 'Reportes recientes · ' : 'Sin reportes recientes · ') + tramo + ' h';
    if (total) $('proporcionLuz').style.setProperty('--sin-luz', (100 * sin / total) + '%');
    const estado = [];
    if (horas) {
      if (!datos) estado.push(FUENTE + (datos === null ? ' sin conexión' : ' cargando…'));
      else {
        const n = datos.zonas.reduce((s, z) => s + z.sin_luz + z.con_luz, 0);
        estado.push(FUENTE + ' · ' + n + (n === 1 ? ' reporte' : ' reportes') + ' en ' + horas + ' h' +
          ' · ' + hora(datos.consulta) + ' PY' + (datos.reintento ? ' (sin actualizar)' : ''));
      }
    } else if (hist) {
      estado.push(FUENTE, hist.n.toLocaleString('es-PY') + (hist.n === 1 ? ' participante' : ' participantes') + ' · ' + fechaDia(dia, true));
      if (!hist.n) estado.push('Sin datos para esta fecha.');
      if (archivo.reintento) estado.push('Última lectura guardada del histórico.');
    } else estado.push(archivo === undefined ? 'Cargando histórico…' : 'Histórico no disponible.');
    if (geometria !== undefined) {
      if (sueltos && !cantidad && (!geometria || sinPlano)) estado.push('Falta cartografía de barrios. Los reportes se muestran por zona.');
      else if (sinPlano) estado.push('Falta cartografía para ' + sinPlano + ' reportes. Se incluyen en el total del período, pero no se ven en el mapa.');
    }
    $('criterioLuz').textContent = !horas
      ? 'Último reporte por dispositivo en 48 h. El día en curso puede estar incompleto. Solo Mapa de Emergencia. Datos sin verificar.'
      : 'Se colorean los barrios con al menos 3 reportes de Mapa de Emergencia. El color es más claro cuando el último reporte es más antiguo. Los barrios en gris no llegan a ese mínimo. Sus reportes se ven como marcas, en zonas de ≈500 m. Los totales cuentan solo los reportes de las últimas ' + tramo + ' h. Datos sin verificar. Sin datos, el estado se desconoce.';
    $('estadoLuz').replaceChildren(...estado.map(linea => {
      const fila = texto('span', linea);
      if (linea.startsWith(FUENTE)) {
        fila.replaceChildren(document.querySelector('.origen-luz a').cloneNode(true), linea.slice(FUENTE.length));
      }
      return fila;
    }));
    $('tituloListaLuz').textContent = cantidad === 1 ? '1 barrio con datos'
      : cantidad ? cantidad + ' barrios con datos' : 'Ningún barrio reúne 3 reportes';
    $('tituloListaLuz').hidden = !cantidad && (!sueltos || !geometria || !!sinPlano);
    $('otrosLuz').hidden = !sueltos;
    $('tituloZonasLuz').textContent = cantidad ? 'Otros reportes' : 'Reportes por zona';
  }

  async function leer() {
    const turno = ++pedido;
    const actual = await pedir('/api/luz/externa?horas=' + horas);
    if (turno !== pedido || !horas) return;
    datos = actual?.horas === horas && Array.isArray(actual.zonas) && Array.isArray(actual.sueltas) &&
      Number.isInteger(actual.recientes?.sin_luz) && Number.isInteger(actual.recientes?.con_luz) ? actual : null;
    dibujar();
  }

  function recursos() {
    if (!pidiendoGeo && !(Date.parse(geometria?.valido_hasta) > Date.now())) {
      pidiendoGeo = pedir('/api/luz/barrios').then(d => {
        geometria = d?.barrios ? d : null;
        pidiendoGeo = null;
        dibujar();
        // Si se eligió un período antes de tener la cartografía, la región se encuadra ahora.
        encuadrar();
      });
    }
    if (!horas && !pidiendoArchivo && !(Date.parse(archivo?.consulta) + HORA > Date.now())) {
      pidiendoArchivo = pedir('/api/luz/historico').then(d => {
        archivo = d?.dias?.length ? d : null;
        if (archivo && !archivo.dias.some(r => r.fecha === dia)) dia = archivo.dias[diaInicial(archivo.dias)].fecha;
        pidiendoArchivo = null;
        dibujar();
      });
    }
  }

  function actualizar() {
    if (document.hidden || panel.hidden) return;
    if (horas) leer();
    recursos();
  }

  function cambiar(periodo) {
    if (periodo !== horas) {
      pedido++;
      datos = undefined;
    }
    map.closePopup();
    encuadre = 'region';
    horas = periodo;
    for (const b of document.querySelectorAll('[data-horas]')) b.setAttribute('aria-pressed', String(+b.dataset.horas === horas));
    dibujar();
    actualizar();
    encuadrar();
  }

  for (const b of document.querySelectorAll('[data-horas]')) b.onclick = () => cambiar(+b.dataset.horas);
  $('diaLuz').oninput = () => {
    dia = archivo.dias[+$('diaLuz').value].fecha;
    dibujar();
  };
  for (const b of document.querySelectorAll('[data-dia]')) b.onclick = () => {
    $('diaLuz').value = +$('diaLuz').value + Number(b.dataset.dia);
    $('diaLuz').oninput();
  };
  map.on('moveend', distancias);
  document.addEventListener('visibilitychange', () => { dibujar(); actualizar(); });
  return {
    abrir() {
      map.invalidateSize({animate: false});
      dibujar();
      actualizar();
      clearInterval(intervalo);
      intervalo = setInterval(actualizar, 60000);
    },
    cerrar() {
      clearInterval(intervalo);
      clearTimeout(vencimiento);
      ampliar(false);
      map.closePopup();
    }
  };
}
