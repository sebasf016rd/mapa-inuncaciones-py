// Avisos, reportes vecinales y referencias externas comparten el círculo. Cada tipo de ayuda se cuenta y se abre por separado.
const ayuda = tipo => tipo === 'refugio' || tipo === 'donacion';
const RADIO = 60;    // Distancia en píxeles para juntar dos puntos.
const DETALLE = 16;  // Desde este zoom cada punto se ve por separado.
const ETIQUETA = { zoom: 15, ancho: 104, alto: 74 };  // Desde qué zoom y con cuánto lugar libre se lee el detalle.
const TIPOS = {
  vigente: ['var(--rojo)', 'aviso vigente', 'avisos vigentes'],
  previo: ['var(--amarillo)', 'aviso previo', 'avisos previos'],
  luz: ['#cf720b', 'reporte de luz', 'reportes de luz'],
  vecinal: ['var(--verde)', 'reporte vecinal', 'reportes vecinales'],
  externo: ['#684196', 'reporte externo', 'reportes externos'],
  refugio: ['#1d4f91', 'refugio', 'refugios'],
  donacion: ['#a3246f', 'punto de donación', 'puntos de donación']
};

// Cada punto se suma al grupo más cercano dentro de RADIO o empieza uno nuevo.
// La grilla de celdas de tamaño RADIO evita comparar todos contra todos cuando hay muchos reportes.
export function agrupar(puntos, nivel, proyectar) {
  const grupos = [], rejilla = new Map();
  const radio2 = RADIO * RADIO;
  for (const p of puntos) {
    // También se aplica al buscar el zoom al que un aviso queda solo.
    if (p.zoomMax != null && nivel > p.zoomMax) continue;
    if (nivel >= DETALLE) { grupos.push([p]); continue; }
    const { x, y } = proyectar(p, nivel);
    const clase = ayuda(p.tipo) ? p.tipo : null;
    const cx = Math.floor(x / RADIO), cy = Math.floor(y / RADIO);
    let cerca, minimo = radio2;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const vecinos = rejilla.get((cx + dx) + ',' + (cy + dy));
        if (!vecinos) continue;
        for (const g of vecinos) {
          if (g.clase !== clase) continue;
          const d2 = (x - g.x) ** 2 + (y - g.y) ** 2;
          if (d2 < minimo) { minimo = d2; cerca = g; }
        }
      }
    }
    if (cerca) cerca.puntos.push(p);
    else {
      const nuevo = { x, y, clase, puntos: [p] };
      grupos.push(nuevo.puntos);
      const clave = cx + ',' + cy;
      let celda = rejilla.get(clave);
      if (!celda) rejilla.set(clave, celda = []);
      celda.push(nuevo);
    }
  }
  return grupos;
}

// Buscar de cerca hacia afuera. Con la leyenda en dos líneas puede quedar muy poco espacio.
let posiciones;
function posicionesCercanas() {
  if (posiciones) return posiciones;
  posiciones = [];
  const distancia = ([x, y]) => x * x + y * y;
  for (let x = -80; x <= 80; x += 4) for (let y = -80; y <= 80; y += 4)
    if (x * x + y * y <= 80 * 80) posiciones.push([x, y]);
  posiciones.sort((a, b) => distancia(a) - distancia(b));
  return posiciones;
}

// Dar prioridad a los avisos y al espacio de los controles. Mover solo la etiqueta.
export function desplazar({x, y}, ocupados, cajas = [], tam, alto = 16) {
  if (tam && (x < 0 || x > tam.x || y < 0 || y > tam.y)) return [0, 0];
  const libre = ([dx, dy], margen) => {
    const cx = x + dx, cy = y + dy;
    if (tam && (cx < 24 || cy < 22 || cx > tam.x - 24 || cy > tam.y - 22)) return false;
    if (cajas.some(c => cx > c.left - 25 + margen && cx < c.right + 25 - margen &&
        cy > c.top - 21 + margen && cy < c.bottom + 21 - margen)) return false;
    return !ocupados.some(p => {
      const a = Math.abs(p.x - cx), b = Math.abs(p.y - cy);
      return p.etiqueta ? a < 49 - margen && b < 45 - margen :
        Math.hypot(Math.max(0, a - 22), Math.max(0, b - alto)) < 25 - margen;
    });
  };
  const posiciones = posicionesCercanas();
  return posiciones.find(d => libre(d, 0)) || posiciones.find(d => libre(d, 6)) ||
    posiciones.find(d => libre(d, 10)) || posiciones[0];
}

function controles(mapa) {
  const {left, top} = mapa.getBoundingClientRect();
  const selector = '#map .leaflet-control, .leyenda, #yo, #crecidas, #abrirLlegar, #busca, #zona';
  return [...document.querySelectorAll(selector)].filter(e => e.offsetWidth).map(e => {
    const r = e.getBoundingClientRect();
    return {left: r.left - left, right: r.right - left, top: r.top - top, bottom: r.bottom - top};
  });
}

// `arriba` y `abajo` son los márgenes [x, y] que ocupan los controles sobre el mapa.
export function iniciar(map, arriba, abajo) {
  const dibujo = L.layerGroup().addTo(map), conjuntos = new Map();
  let visibles = [], dibujados = new Map();
  const proyectar = (p, nivel) => map.project(p.posicion, nivel);

  // Reservar primero los avisos. Solo se desplaza el icono, nunca la posición para abrir el lugar o llegar.
  let cuadro, medidas, hayAyuda, guias;
  function acomodarAyuda() {
    cuadro = null;
    const nivel = map.getZoom(), tam = map.getSize(), ocupados = [], marcas = [];
    const trazos = [];
    for (const p of dibujados.values()) {
      const centro = map.latLngToContainerPoint(p.posicion);
      if (ayuda(p.tipo)) marcas.push({marca: p.dibujo, centro});
      else if (centro.x >= -50 && centro.y >= -50 && centro.x <= tam.x + 50 && centro.y <= tam.y + 50)
        ocupados.push(centro);
    }
    const cajas = nivel < DETALLE ? controles(map.getContainer()) : [];
    for (const {marca, centro} of marcas) {
      const el = marca.getElement();
      if (!el) continue;
      const opciones = marca.options.icon.options;
      const [ancho, alto] = opciones.iconSize;
      const original = opciones.iconAnchor ? ancho / 2 - opciones.iconAnchor[0] : 0;
      const anterior = marca.options.desfaseAyuda;
      // En detalle se conservan los desplazamientos de los predios compartidos de la capa original.
      const [dx, dy] = nivel >= DETALLE ? [original, 0] : marca.isPopupOpen() && anterior ? anterior
        : desplazar(centro, ocupados, cajas, tam, alto / 2);
      const punto = {x: centro.x + dx, y: centro.y + dy, etiqueta: true};
      ocupados.push(punto);
      if (nivel < DETALLE && Math.hypot(dx, dy) > 22)
        trazos.push([marca.getLatLng(), map.containerPointToLatLng(punto)]);
      if (el.style.translate && anterior && anterior[0] === dx && anterior[1] === dy) continue;
      marca.options.desfaseAyuda = [dx, dy];
      el.style.translate = (dx - original) + 'px ' + dy + 'px';
      opciones.popupAnchor = [dx, dy - 14];
    }
    // Una sola capa debajo de todos los símbolos une los que se apartaron con su lugar en el mapa.
    if (trazos.length) {
      guias ??= L.polyline([], {color: '#425961', weight: 1.5, opacity: .8, interactive: false});
      guias.setLatLngs(trazos).addTo(map);
    } else guias?.remove();
  }
  function programarAyuda() {
    if (!cuadro && hayAyuda) cuadro = requestAnimationFrame(acomodarAyuda);
  }

  function actualizar() {
    const orden = Object.keys(TIPOS);
    visibles = [...conjuntos].flatMap(([capa, puntos]) => map.hasLayer(capa) ? puntos : [])
      // Los externos llegan ordenados por fecha, del más reciente al más antiguo.
      .sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo) ||
        (a.tipo === 'externo' ? 0 : a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0));
    const nuevos = new Map(), nivel = map.getZoom();
    const coords = new Map();
    const proyectarCache = p => {
      let c = coords.get(p);
      if (!c) coords.set(p, c = map.project(p.posicion, nivel));
      return c;
    };
    const grupos = agrupar(visibles, nivel, proyectarCache);
    for (const puntos of grupos) {
      // Lo que no cambió sigue en el mapa, con su globo abierto.
      const clave = puntos.map(p => p.clave).join('\0');
      const primero = puntos[0];
      nuevos.set(clave, dibujados.get(clave) || (puntos.length === 1 && primero.tipo !== 'externo' ? primero : {
        tipo: primero.tipo, posicion: primero.posicion,
        dibujo: ayuda(primero.tipo) ? grupoAyuda(puntos) : circulo(puntos)
      }));
    }
    for (const [clave, p] of dibujados) if (!nuevos.has(clave)) dibujo.removeLayer(p.dibujo);
    for (const [clave, p] of nuevos) if (!dibujados.has(clave)) dibujo.addLayer(p.dibujo);
    dibujados = nuevos;
    hayAyuda = visibles.some(p => ayuda(p.tipo));
    if (!hayAyuda) guias?.remove();
    if (hayAyuda && !medidas) {
      medidas = new ResizeObserver(programarAyuda);
      for (const e of document.querySelectorAll('.leyenda, #map .leaflet-control-attribution, #map .leaflet-control-layers')) medidas.observe(e);
    }
    programarAyuda();
    const lugares = grupos.map(puntos => ({ punto: puntos[0], ...proyectarCache(puntos[0]) }));
    for (const p of nuevos.values()) {
      if (!p.etiqueta) continue;
      const { x, y } = proyectarCache(p);
      p.etiqueta.hidden = nivel < ETIQUETA.zoom || lugares.some(l => l.punto !== p
        && Math.abs(l.x - x) < ETIQUETA.ancho && Math.abs(l.y - y) < ETIQUETA.alto);
    }
  }

  function grupoAyuda(puntos) {
    const {tipo, posicion, simbolo} = puntos[0];
    const n = puntos.length, sinConfirmar = puntos.every(p => !p.confirmado);
    const aviso = sinConfirmar ? ' · Sin confirmar' : '';
    const titulo = n + ' ' + TIPOS[tipo][2] + aviso + '. Tocá para acercar';
    const estilo = sinConfirmar ? (tipo === 'refugio' ? ' dudoso' : ' dudosa') : '';
    return L.marker(posicion, {
      title: titulo, zIndexOffset: 1600,
      icon: L.divIcon({className: 'grupo-ayuda', iconSize: [46, 44],
        html: `<div class="${tipo}${estilo}">${simbolo}</div><b>${n}</b>`})
    }).on('add', e => e.target.getElement().setAttribute('aria-label', titulo))
      .on('click', () => separar(puntos));
  }

  function circulo(puntos) {
    const conteo = {};
    let total = 0;
    for (const p of puntos) {
      total += p.cantidad;
      conteo[p.tipo] = (conteo[p.tipo] || 0) + p.cantidad;
    }
    const partes = [], detalle = [], detalleLocal = [];
    let desde = 0;
    for (const [tipo, [color, uno, varios]] of Object.entries(TIPOS)) {
      const n = conteo[tipo] || 0;
      if (!n) continue;
      partes.push(`${color} ${desde}% ${desde += n / total * 100}%`);
      const texto = n + ' ' + (n === 1 ? uno : varios);
      detalle.push(texto);
      if (tipo !== 'externo') detalleLocal.push(texto);
    }
    const anillo = document.createElement('div'), numero = document.createElement('b');
    anillo.className = 'grupo';
    anillo.style.background = `conic-gradient(${partes.join()})`;
    numero.textContent = total;
    anillo.append(numero);
    // El mapa de electricidad agrupa sus puntos por separado.
    if (puntos.every(p => p.tipo === 'luz')) {
      const sin = puntos.reduce((n, p) => n + p.sin, 0);
      const corte = 100 * sin / total;
      anillo.style.background = `conic-gradient(#f6a42f ${corte}%, #00736c ${corte}%)`;
      detalle[0] = `Electricidad · ${sin} sin luz · ${total - sin} con luz`;
      numero.className = 'cantidad-luz';
      numero.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 2-11 12h8l-1 8 11-13h-8z"/></svg>';
      numero.append(String(total));
    }
    const externos = conteo.externo ? puntos.filter(p => p.tipo === 'externo') : [];
    const lugar = externos.length === 1 ? ' · ' + externos[0].area.nombre : '';
    const titulo = detalle.join(', ') + (externos.length
      ? lugar + ' · Ubicación externa aproximada. Tocá para ver los reportes' : '. Tocá para acercar');
    const marca = L.marker(puntos[0].posicion, {
      title: titulo, zIndexOffset: 1500,
      icon: L.divIcon({className: externos.length ? 'con-externos' : '', html: anillo, iconSize: [46, 46]})
    }).on('add', e => e.target.getElement().setAttribute('aria-label', titulo));
    if (!externos.length) return marca.on('click', () => separar(puntos));

    // Ofrecer las fuentes antes de acercar, ya que en el siguiente zoom pueden dejar de verse.
    const locales = puntos.filter(p => p.tipo !== 'externo');
    const verLocales = () => {
      map.closePopup();
      if (locales.length > 1) return separar(locales);
      const p = locales[0];
      map.setView(p.posicion, DETALLE, {animate: false});
      (p.marca || p.dibujo).openPopup();
    };
    externos[0].vincular(marca, externos, {total, detalleLocal, verLocales});
    return marca;
  }

  // Acerca lo justo para separar el grupo. El círculo tocado queda en su lugar, salvo que otro punto no entre en pantalla.
  function separar(puntos) {
    let nivel = map.getZoom() + 1;
    while (nivel < DETALLE && agrupar(puntos, nivel, proyectar).length === 1) nivel++;
    const tamano = map.getSize(), fijo = map.latLngToContainerPoint(puntos[0].posicion);
    const origen = proyectar(puntos[0], nivel).subtract(fijo);
    const caja = L.bounds(puntos.map(p => proyectar(p, nivel).subtract(origen)));
    const correr = eje => {
      const k = eje === 'x' ? 0 : 1, min = arriba[k] + 30, max = tamano[eje] - abajo[k] - 30;
      return caja.min[eje] < min ? caja.min[eje] - min : Math.max(0, Math.min(caja.max[eje] - max, caja.min[eje] - min));
    };
    const centro = origen.add(tamano.divideBy(2)).add([correr('x'), correr('y')]);
    map.setView(map.unproject(centro, nivel), nivel, { animate: !matchMedia('(prefers-reduced-motion:reduce)').matches });
  }

  map.on('zoomend', actualizar);
  map.on('moveend resize popupclose', () => {
    if (map.getZoom() < DETALLE) programarAyuda();
  });
  return {
    // Cada punto tiene clave, posicion, tipo y cantidad. Un punto externo aporta zoomMax y vincular
    // para abrir su referencia desde el círculo. El resto aporta dibujo para cuando queda solo.
    // `etiqueta` es opcional: un elemento del dibujo que se muestra de cerca.
    poner(capa, puntos) {
      if (!conjuntos.has(capa)) capa.on('add remove', actualizar);
      conjuntos.set(capa, puntos);
      actualizar();
    },
    // Primer zoom, a partir de `desde`, en el que el punto se ve por separado.
    nivelSolo(clave, desde) {
      let nivel = desde;
      while (nivel < DETALLE && agrupar(visibles, nivel, proyectar).some(g => g.length > 1 && g.some(p => p.clave === clave))) nivel++;
      return nivel;
    }
  };
}
