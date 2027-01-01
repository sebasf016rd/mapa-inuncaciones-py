import {areaDe, FUENTES, FUENTES_MAPA, filtrar, leerDemo, normalizar, preparar} from './datos.js';
import {iniciarMapa} from './mapa.js';

const $ = id => document.getElementById(id);
const estado = new Intl.DateTimeFormat('es-PY', {timeZone: 'America/Asuncion', day: 'numeric', month: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
const dia = f => f ? f.split('-').reverse().join('/') : 'Sin fecha';
const numero = new Intl.NumberFormat('es-PY', {maximumFractionDigits: 2});
const LEIDAS = 'referencias-leidas-v1';
const PAGINA = 20;

function crear(etiqueta, texto, clase) {
  const nodo = document.createElement(etiqueta);
  if (texto) nodo.textContent = texto;
  if (clase) nodo.className = clase;
  return nodo;
}

function boton(texto, accion) {
  const b = crear('button', texto);
  b.type = 'button';
  b.onclick = accion;
  return b;
}

const precision = {departamento: 'Solo departamento', distrito: 'Solo distrito',
  localidad: 'Localidad aproximada', zona: 'Zona aproximada'};

function resumenMapa(grupo, {total, detalleLocal, verLocales}, estados, mostrar) {
  const contenido = crear('div', null, 'pop reportes-externos');
  const n = grupo.length, titulo = n === 1 ? '1 reporte externo' : n + ' reportes externos';
  if (detalleLocal.length) {
    const ver = boton('Ver ' + new Intl.ListFormat('es').format(detalleLocal), verLocales);
    ver.className = 'ver-locales';
    contenido.append(crear('h3', total + ' reportes'), ver, crear('b', titulo, 'capa-externa'));
  } else contenido.append(crear('h3', titulo));
  contenido.append(crear('p', 'Últimos 14 días · Ubicación aproximada. Sin confirmación de corte.'));
  for (const {ficha: x, area} of grupo) {
    const nota = crear('article');
    nota.append(crear('small', [FUENTES[x.fuente], dia(x.fecha), estados[x.fuente]].filter(Boolean).join(' · ')),
      crear('strong', x.titulo), crear('span', precision[area.nivel] + ' · ' + area.nombre));
    if (x.citada.length) nota.append(crear('small', 'Fuente ya citada en ' + x.citada.join(' y ')));
    const enlaces = crear('div');
    enlaces.append(boton('Ver ' + area.nivel, () => mostrar(x, true)));
    if (x.enlaces.length) {
      const enlace = crear('a', 'Fuente ↗');
      enlace.href = x.enlaces[0];
      enlace.target = '_blank';
      enlace.rel = 'noopener noreferrer';
      enlaces.append(enlace);
    }
    nota.append(enlaces);
    contenido.append(nota);
  }
  return contenido;
}

function zonaExterna({map, abrirEnMapa, margenes}) {
  let globo;
  function mostrar(x, desdeMapa = false) {
    const celda = Boolean(x.celda);
    const area = areaDe(x);
    const [lat, lon] = x.celda || area.centro;
    const contenido = crear('div', null, 'pop');
    contenido.append(crear('b', celda ? 'GloFAS · ' + x.ciudad : x.titulo),
      crear('p', celda ? 'Celda del modelo de caudal. No es una zona inundada.'
        : FUENTES[x.fuente] + ' · ' + dia(x.fecha) + ' · ' + precision[area.nivel] + ' · ' + area.nombre +
          '. No confirma un corte.'));
    const volver = crear('a', desdeMapa ? 'Ver todas las fuentes' : 'Volver a fuentes');
    volver.href = '#fuentes';
    volver.onclick = () => {
      cerrar();
      if (desdeMapa) {
        $('volverFuentes').href = '#mapa';
        $('volverFuentes').setAttribute('aria-label', 'Volver al mapa');
      }
    };
    contenido.append(volver);
    abrirEnMapa(() => {
      cerrar();
      const estilo = {interactive: false, color: '#694399', dashArray: '6 5', weight: 3, fillOpacity: 0.12};
      const capa = celda
        ? L.rectangle([[lat - .025, lon - .025], [lat + .025, lon + .025]], estilo)
        : area.nivel === 'zona' ? L.circle([lat, lon], {...estilo, radius: 600}) : null;
      map.setView([lat, lon], celda ? 11 : area.zoom, {animate: false});
      capa?.addTo(map);
      // Ningún centro de distrito o departamento se señala como punto del hecho.
      const ancla = capa ? [capa.getBounds().getNorth(), lon] : area.centro;
      globo = L.popup({...margenes, maxWidth: 240, className: capa ? '' : 'area-administrativa'})
        .setLatLng(ancla).setContent(contenido);
      globo.once('remove', () => { capa?.remove(); globo = null; });
      globo.openOn(map);
    });
  }
  function cerrar() { globo?.remove(); }
  map.on('zoomstart', cerrar);
  return {mostrar, cerrar};
}

export function iniciar(opciones) {
  const zona = zonaExterna(opciones);
  const mapa = iniciarMapa(opciones, (grupo, resumen, estados) => resumenMapa(grupo, resumen, estados, zona.mostrar));
  const origen = $('origenExterno'), fecha = $('fechaExterna'), buscar = $('buscarExterno');
  const total = $('totalExternos'), lista = $('listaExternos'), mas = $('masExternos');
  const rio = $('rioExterno'), serie = $('serieExterna'), estadoVista = $('estadoExternos');
  const actualizar = $('releerExternos'), sinLeer = $('ocultarLeidos');
  const botones = document.querySelectorAll('#externos [aria-controls]');
  let copia, vista, ocupada = false, tope = PAGINA, leidas = new Set();
  let activa = false, listaAbierta = false, listaPendiente = true, ultimaMapa = 0, ultimaLista = 0;
  try { leidas = new Set(JSON.parse(localStorage.getItem(LEIDAS) || '[]')); } catch {}
  for (const [id, nombre] of Object.entries(FUENTES))
    if (id !== 'glofas') origen.add(new Option(nombre, id));

  function leer(x, b) {
    if (leidas.has(x.lectura)) leidas.delete(x.lectura);
    else leidas.add(x.lectura);
    try {
      localStorage.setItem(LEIDAS, JSON.stringify([...leidas].slice(-1000)));
    } catch {
      $('lecturaExterna').hidden = false;
      $('lecturaExterna').textContent = 'La lectura solo se recuerda en esta pestaña.';
    }
    if (sinLeer.checked) {
      const indice = [...lista.children].indexOf(b.closest('li'));
      listar();
      (lista.children[Math.min(lista.children.length - 1, indice)]?.querySelector('summary') || sinLeer)
        .focus({preventScroll: true});
    } else marcar(x, b);
  }

  function marcar(x, b) {
    const hecho = leidas.has(x.lectura);
    b.textContent = hecho ? 'Marcar sin leer' : 'Marcar como leída';
    b.closest('li').classList.toggle('leida', hecho);
  }

  function fila(x, consulta) {
    const li = crear('li'), caja = crear('details'), titulo = crear('summary');
    li.append(caja);
    caja.append(titulo);
    const meta = crear('span', null, 'meta-externa');
    meta.append(crear('b', FUENTES[x.fuente]), crear('span', x.mes ? dia(x.mes) + ' · Sin día' : dia(x.fecha)));
    titulo.append(meta, crear('strong', x.titulo));
    const mencion = x.rutas.find(r => consulta.includes(r.toLowerCase()) && !normalizar(x.titulo).includes(r.toLowerCase()));
    if (mencion) titulo.append(crear('small', 'Menciona ' + mencion + ' en el texto'));
    if (x.fuente === 'encarnacion') titulo.append(crear('small', 'Reporte municipal #' + x.id));
    else if (x.lugar && !x.titulo.includes(x.lugar)) titulo.append(crear('small', x.lugar));
    if (x.citada.length) titulo.append(crear('small', 'Fuente ya citada en ' + x.citada.join(' y '), 'citada'));
    const pie = crear('div', null, 'acciones-externas');
    const detalle = x.fuente === 'alerta' ? x.id + ' · ' + x.detalle : x.detalle;
    caja.append(crear('p', detalle));
    if (x.rutas.length) caja.append(crear('small', 'Rutas mencionadas · ' + x.rutas.join(', ')));
    for (const url of x.enlaces) {
      const enlace = crear('a', x.fuente === 'encarnacion' ? 'Mapa municipal ↗' :
        x.fuente === 'alerta' ? new URL(url).hostname.replace(/^www\./, '') + ' ↗' : 'Leer comunicado ↗');
      enlace.href = url;
      enlace.target = '_blank';
      enlace.rel = 'noopener noreferrer';
      pie.append(enlace);
    }
    if (!x.enlaces.length) caja.append(crear('small', 'Sin enlace a la fuente original.'));
    const area = areaDe(x);
    if (area) pie.append(boton('Ver ' + area.nivel, () => zona.mostrar(x)));
    for (const ruta of x.rutas) {
      if (!vista.fichas.some(otra => otra.fuente !== x.fuente && otra.rutas.includes(ruta)) ||
          (!origen.value && fecha.value === 'todas' && consulta === ruta.toLowerCase() && !sinLeer.checked)) continue;
      pie.append(boton('Comparar ' + ruta, () => {
        origen.value = '';
        fecha.value = 'todas';
        sinLeer.checked = false;
        buscar.value = ruta;
        filtrarLista();
        $('externos').scrollTop = 0;
        total.focus({preventScroll: true});
      }));
    }
    const b = boton('', () => leer(x, b));
    pie.append(b);
    caja.append(pie);
    marcar(x, b);
    return li;
  }

  function listar(desde = 0) {
    if (!vista) return;
    const filas = filtrar(vista.fichas, origen.value, fecha.value, buscar.value, sinLeer.checked ? leidas : null);
    const fuentes = origen.value ? [origen.value] : Object.keys(FUENTES).filter(id => id !== 'glofas');
    const sinDatos = fuentes.every(id => vista.estados[id] && !vista.fichas.some(x => x.fuente === id));
    total.textContent = sinDatos ? 'Sin datos' : filas.length === 1 ? '1 referencia' : filas.length + ' referencias';
    if (!desde) lista.replaceChildren();
    const consulta = normalizar(buscar.value.trim());
    for (const x of filas.slice(desde, tope)) lista.append(fila(x, consulta));
    if (!filas.length) {
      const fallo = origen.value && vista.estados[origen.value];
      const vacio = sinDatos ? fallo ? FUENTES[origen.value] + ' · ' + fallo : 'No hay fuentes disponibles.'
        : 'Sin coincidencias con estos filtros.';
      lista.append(crear('li', vacio, 'sin-externos'));
    }
    mas.hidden = filas.length <= tope;
  }

  function filtrarLista() { zona.cerrar(); tope = PAGINA; listar(); }
  origen.onchange = fecha.onchange = sinLeer.onchange = buscar.oninput = filtrarLista;
  mas.onclick = () => {
    const desde = tope;
    tope += PAGINA;
    listar(desde);
    lista.children[desde]?.querySelector('summary')?.focus({preventScroll: true});
  };

  function grafico() {
    serie.replaceChildren();
    const grupo = vista.caudal;
    rio.hidden = !grupo;
    if (!grupo) {
      serie.append(crear('p', 'Pronóstico no disponible. Probá actualizar las fuentes.'));
      return;
    }
    const punto = grupo.items[rio.selectedIndex];
    const tabla = crear('table'), encabezado = tabla.createTHead().insertRow();
    encabezado.append(crear('th', 'Día (UTC)'), crear('th', 'Caudal en m³/s'));
    const cuerpo = tabla.createTBody(), maximo = Math.max(1, ...punto.valores.filter(Number.isFinite));
    grupo.fechas.forEach((f, i) => {
      const valor = punto.valores[i];
      const tr = cuerpo.insertRow(), celda = crear('td');
      if (valor !== null) {
        const barra = crear('i');
        barra.style.width = (100 * valor / maximo) + '%';
        celda.append(barra);
      }
      celda.append(crear('span', valor === null ? 'Sin dato' : numero.format(valor)));
      tr.append(crear('td', dia(f)), celda);
    });
    serie.append(tabla, boton('Ver celda en el mapa', () => zona.mostrar(punto)));
  }
  rio.onchange = () => { zona.cerrar(); grafico(); };
  for (const b of botones) b.onclick = () => {
    zona.cerrar();
    for (const otro of botones) {
      otro.setAttribute('aria-pressed', String(b === otro));
      $(otro.getAttribute('aria-controls')).hidden = b !== otro;
    }
  };

  function pintar(completa = true) {
    vista = preparar(copia, Date.now());
    mapa.actualizar(vista);
    listaPendiente = !listaAbierta || !completa;
    if (listaPendiente) return;
    const problemas = Object.entries(vista.estados).filter(([, aviso]) => aviso);
    const resumen = problemas.map(([id, aviso]) => {
      const fechaCopia = copia.fuentes[id]?.consulta;
      return FUENTES[id] + ' · ' + aviso + (aviso === 'Copia anterior' ? ' del ' + estado.format(Date.parse(fechaCopia)) : '');
    });
    estadoVista.classList.toggle('advertencia', problemas.length > 0);
    const horas = Object.values(copia.fuentes).filter(g => g.consulta && !g.fallo).map(g => Date.parse(g.consulta));
    const inicio = horas.length ? Math.min(...horas) : vista.intento;
    const fin = horas.length ? Math.max(...horas) : inicio;
    const cuando = estado.format(inicio) === estado.format(fin) ? 'Consulta del ' + estado.format(inicio)
      : 'Consultas del ' + estado.format(inicio) + ' al ' + estado.format(fin);
    estadoVista.textContent = [cuando + ' (Paraguay)', ...resumen].join(' · ');
    $('datosExternos').hidden = false;
    for (const op of origen.options) {
      if (op.value) op.textContent = FUENTES[op.value] + (vista.estados[op.value] ? ' · ' + vista.estados[op.value] : '');
    }
    const eleccion = rio.value;
    rio.replaceChildren();
    for (const x of vista.caudal?.items || []) rio.add(new Option(x.ciudad + ' · Río ' + x.rio, x.ciudad));
    if (vista.caudal?.items.some(x => x.ciudad === eleccion)) rio.value = eleccion;
    grafico();
    listar();
  }

  const reciente = t => t > 0 && Date.now() - t < 15 * 60000;
  async function cargar(manual = false) {
    if (ocupada) return;
    // Reutilizar las dos consultas del mapa al pasar a la lista, incluso si aún estaban en curso.
    const completa = opciones.local || listaAbierta;
    const ids = completa ? Object.keys(FUENTES).filter(id => manual || !reciente(ultimaMapa) || !FUENTES_MAPA.includes(id))
      : FUENTES_MAPA;
    ocupada = actualizar.disabled = true;
    estadoVista.textContent = 'Leyendo las fuentes…';
    zona.cerrar();
    try {
      let datos;
      if (opciones.local) {
        const res = await fetch('externos/datos.local.json', {cache: 'no-store', signal: AbortSignal.timeout(45000)});
        if (!res.ok) throw new Error();
        datos = await res.json();
      } else datos = await leerDemo(copia, fetch, ids);
      if (vista && Date.parse(datos.intento) < vista.intento) throw new Error();
      copia = datos;
      pintar(completa);
      if (opciones.local || ids.includes('alerta')) ultimaMapa = Date.now();
      if (completa) ultimaLista = Date.now();
    } catch {
      if (!completa && listaAbierta) return;
      mapa.actualizar(null);
      ultimaLista = ultimaMapa = 0;
      $('datosExternos').hidden = true;
      estadoVista.classList.add('advertencia');
      estadoVista.textContent = opciones.local
        ? 'No se pudo leer la copia local. Ejecutá python -B herramientas/fuentes.py y volvé a intentar.'
        : 'No se pudieron consultar las fuentes. Revisá tu conexión y tocá actualizar.';
    } finally {
      ocupada = actualizar.disabled = false;
      if (!completa && listaAbierta) cargar();
    }
  }
  actualizar.onclick = () => cargar(true);
  function abrir(lista) {
    activa = true;
    listaAbierta = lista;
    mapa.mostrar(true);
    if (lista) zona.cerrar();
    revisar();
    if (!reciente(lista ? ultimaLista : ultimaMapa)) cargar();
    else if (lista && listaPendiente) pintar();
  }
  function ocultar() {
    activa = listaAbierta = false;
    mapa.mostrar(false);
    zona.cerrar();
  }
  // Retirar la copia si se venció mientras la pestaña seguía abierta, incluso al volver del reposo.
  function revisar() {
    if (!vista || ocupada || !activa || document.hidden) return;
    const nueva = preparar(copia, Date.now());
    if (nueva.fichas.length !== vista.fichas.length || Boolean(nueva.caudal) !== Boolean(vista.caudal) ||
        JSON.stringify(nueva.estados) !== JSON.stringify(vista.estados)) {
      zona.cerrar();
      pintar();
    }
  }
  document.addEventListener('visibilitychange', revisar);
  setInterval(revisar, 60000);
  return {abrir, ocultar};
}
