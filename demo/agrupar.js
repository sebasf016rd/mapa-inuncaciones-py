// Avisos, reportes vecinales y referencias externas comparten el círculo. Cada tipo de ayuda se cuenta y se abre por separado.
const ayuda = tipo => tipo === 'refugio' || tipo === 'donacion';
const RADIO = 60;    // Distancia en píxeles para juntar dos puntos.
const VISTA_GENERAL = 4;  // Mostrar el nombre junto a la cantidad cuando el país ocupa poco espacio.
const VISTA_PAIS = 6;  // En la vista local, limitar a 80 px la distancia entre cada icono y su lugar.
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

// Probar primero alrededor del punto. Cerca de un borde pueden hacer falta dos anchos
// de etiqueta para separar las dos clases de ayuda del mismo círculo.
let posiciones;
function posicionesCercanas() {
  if (posiciones) return posiciones;
  const cerca = [], lejos = [];
  const distancia = ([x, y]) => x * x + y * y;
  for (let x = -200; x <= 200; x += 4) for (let y = -200; y <= 200; y += 4) {
    const d = x * x + y * y;
    if (d <= 80 * 80) cerca.push([x, y]);
    else if (d <= 200 * 200 && x % 8 === 0 && y % 8 === 0) lejos.push([x, y]);
  }
  const ordenar = (a, b) => distancia(a) - distancia(b);
  posiciones = {cerca: cerca.sort(ordenar), lejos: lejos.sort(ordenar)};
  return posiciones;
}

export function desplazar({x, y}, ocupados, cajas = [], tam, {ancho = 46, alto = 32, lado = 0, nivel = 0} = {}) {
  // Si asoma solo una parte del icono, todavía puede tapar otro al desplazar el mapa.
  if (tam && (x <= -ancho / 2 || x >= tam.x + ancho / 2 || y <= -alto / 2 || y >= tam.y + alto / 2)) return [0, 0];
  // Dejar al menos 42 px de alto para tocar los iconos pequeños junto a los botones.
  const espacioY = Math.max(21, alto / 2 + 2);
  const libre = ([dx, dy], margen, controles = true) => {
    const cx = x + dx, cy = y + dy;
    if (tam && (cx < ancho / 2 || cy < alto / 2 || cx > tam.x - ancho / 2 || cy > tam.y - alto / 2)) return false;
    if (controles && cajas.some(c => cx > c.left - ancho / 2 - 2 && cx < c.right + ancho / 2 + 2 &&
        cy > c.top - espacioY && cy < c.bottom + espacioY)) return false;
    return !ocupados.some(p => Math.abs(p.x - cx) < (ancho + (p.ancho || 46)) / 2 + margen &&
      Math.abs(p.y - cy) < (alto + (p.alto || 46)) / 2 + margen);
  };
  // A escala continental, dejar el reporte en el centro entre Refugios y Donaciones.
  if (lado && ocupados.length) {
    const centro = ocupados[0];
    const preferido = [centro.x + lado * 96 - x, centro.y - y];
    if (libre(preferido, 12)) return preferido;
  }
  const {cerca, lejos} = posicionesCercanas();
  return cerca.find(d => libre(d, 12)) || cerca.find(d => libre(d, 2)) ||
    (nivel <= VISTA_PAIS && lejos.find(d => libre(d, 6))) || cerca.find(d => libre(d, 0, false)) ||
    (nivel <= VISTA_PAIS && lejos.find(d => libre(d, 0, false))) || [0, 0];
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
      if (ayuda(p.tipo)) marcas.push({marca: p.dibujo, centro, tipo: p.tipo});
      else if (centro.x >= -50 && centro.y >= -50 && centro.x <= tam.x + 50 && centro.y <= tam.y + 50)
        ocupados.push(centro);
    }
    const cajas = nivel < DETALLE ? controles(map.getContainer()) : [];
    const nacional = nivel < VISTA_GENERAL && ocupados.length === 1;
    for (const {marca, centro, tipo} of marcas) {
      const el = marca.getElement();
      if (!el) continue;
      const opciones = marca.options.icon.options;
      const [ancho, alto] = opciones.iconSize;
      const original = opciones.iconAnchor ? ancho / 2 - opciones.iconAnchor[0] : 0;
      const anterior = marca.options.desfaseAyuda;
      const lado = nacional ? (tipo === 'refugio' ? -1 : 1) : 0;
      // En detalle se conservan los desplazamientos de los predios compartidos de la capa original.
      const [dx, dy] = nivel >= DETALLE ? [original, 0] : marca.isPopupOpen() && anterior ? anterior
        : desplazar(centro, ocupados, cajas, tam, {ancho, alto, lado, nivel});
      const punto = {x: centro.x + dx, y: centro.y + dy, ancho, alto};
      ocupados.push(punto);
      if (nivel < DETALLE && Math.hypot(dx, dy) > 22)
        trazos.push([marca.getLatLng(), map.containerPointToLatLng(punto)]);
      marca.options.desfaseAyuda = [dx, dy];
      // Usar los márgenes del icono sin interferir con la transformación de zoom de Leaflet.
      el.style.marginLeft = (dx - ancho / 2) + 'px';
      el.style.marginTop = (dy - alto / 2) + 'px';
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
    // En un mapa bajo, reservar las etiquetas grandes para la vista continental.
    const conRotulos = nivel < VISTA_GENERAL || (nivel === VISTA_GENERAL && map.getSize().y >= 480);
    const coords = new Map();
    const proyectarCache = p => {
      let c = coords.get(p);
      if (!c) coords.set(p, c = map.project(p.posicion, nivel));
      return c;
    };
    const grupos = agrupar(visibles, nivel, proyectarCache);
    for (const puntos of grupos) {
      // Lo que no cambió sigue en el mapa, con su globo abierto.
      const primero = puntos[0];
      const rotulo = conRotulos && ayuda(primero.tipo) && puntos.length > 1;
      const clave = (rotulo ? 'general/' : '') + puntos.map(p => p.clave).join('\0');
      nuevos.set(clave, dibujados.get(clave) || (puntos.length === 1 && primero.tipo !== 'externo' ? primero : {
        tipo: primero.tipo, posicion: primero.posicion,
        dibujo: ayuda(primero.tipo) ? grupoAyuda(puntos, rotulo) : circulo(puntos)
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

  function grupoAyuda(puntos, rotulo) {
    const {tipo, posicion, simbolo} = puntos[0];
    const n = puntos.length, sinConfirmar = puntos.every(p => !p.confirmado);
    const aviso = sinConfirmar ? ' · Sin confirmar' : '';
    const titulo = n + ' ' + TIPOS[tipo][2] + aviso + '. Tocá para acercar';
    const estilo = sinConfirmar ? (tipo === 'refugio' ? ' dudoso' : ' dudosa') : '';
    const nombre = tipo === 'refugio' ? 'Refugios' : 'Donaciones';
    const clase = rotulo ? 'grupo-ayuda general ' + tipo + '-general' : 'grupo-ayuda';
    return L.marker(posicion, {
      title: titulo, zIndexOffset: 1600,
      icon: L.divIcon({className: clase, iconSize: rotulo ? [88, 56] : [46, 44],
        html: `<div class="${tipo}${estilo}">${simbolo}</div><b>${n}</b>` + (rotulo ? `<span>${nombre}</span>` : '')})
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
  map.on('resize', () => {
    if (map.getZoom() === VISTA_GENERAL && hayAyuda) actualizar();
  });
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
