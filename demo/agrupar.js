// De lejos, los avisos y reportes cercanos se juntan en un círculo con el total. Al acercar se separan.
const RADIO = 60;    // Distancia en píxeles para juntar dos puntos.
const DETALLE = 16;  // Desde este zoom cada punto se ve por separado.
const ETIQUETA = { zoom: 15, ancho: 104, alto: 74 };  // Desde qué zoom y con cuánto lugar libre se lee el detalle.
const TIPOS = {
  vigente: ['var(--rojo)', 'aviso vigente', 'avisos vigentes'],
  previo: ['var(--amarillo)', 'aviso previo', 'avisos previos'],
  luz: ['#cf720b', 'reporte de luz', 'reportes de luz'],
  vecinal: ['var(--verde)', 'reporte vecinal', 'reportes vecinales'],
  refugio: ['#1d4f91', 'refugio', 'refugios'],
  donacion: ['#a3246f', 'punto de donación', 'puntos de donación']
};

// Cada punto se suma al grupo más cercano dentro de RADIO o empieza uno nuevo.
// La grilla de celdas de tamaño RADIO evita comparar todos contra todos cuando hay muchos reportes.
export function agrupar(puntos, nivel, proyectar) {
  if (nivel >= DETALLE) return puntos.map(p => [p]);
  const grupos = [], rejilla = new Map();
  const radio2 = RADIO * RADIO;
  for (const p of puntos) {
    const { x, y } = proyectar(p, nivel);
    const cx = Math.floor(x / RADIO), cy = Math.floor(y / RADIO);
    let cerca, minimo = radio2;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const vecinos = rejilla.get((cx + dx) + ',' + (cy + dy));
        if (!vecinos) continue;
        for (const g of vecinos) {
          const d2 = (x - g.x) ** 2 + (y - g.y) ** 2;
          if (d2 < minimo) { minimo = d2; cerca = g; }
        }
      }
    }
    if (cerca) cerca.puntos.push(p);
    else {
      const nuevo = { x, y, puntos: [p] };
      grupos.push(nuevo);
      const clave = cx + ',' + cy;
      let celda = rejilla.get(clave);
      if (!celda) rejilla.set(clave, celda = []);
      celda.push(nuevo);
    }
  }
  return grupos.map(g => g.puntos);
}

// `arriba` y `abajo` son los márgenes [x, y] que ocupan los controles sobre el mapa.
export function iniciar(map, arriba, abajo) {
  const dibujo = L.layerGroup().addTo(map), conjuntos = new Map();
  let visibles = [], dibujados = new Map();
  const proyectar = (p, nivel) => map.project(p.posicion, nivel);

  function actualizar() {
    const orden = Object.keys(TIPOS);
    visibles = [...conjuntos].flatMap(([capa, puntos]) => map.hasLayer(capa) ? puntos : [])
      .sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo) || (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0));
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
      nuevos.set(clave, dibujados.get(clave) || (puntos.length > 1 ? { dibujo: circulo(puntos) } : puntos[0]));
    }
    for (const [clave, p] of dibujados) if (!nuevos.has(clave)) dibujo.removeLayer(p.dibujo);
    for (const [clave, p] of nuevos) if (!dibujados.has(clave)) dibujo.addLayer(p.dibujo);
    dibujados = nuevos;
    const lugares = grupos.map(puntos => ({ punto: puntos[0], ...proyectarCache(puntos[0]) }));
    for (const p of nuevos.values()) {
      if (!p.etiqueta) continue;
      const { x, y } = proyectarCache(p);
      p.etiqueta.hidden = nivel < ETIQUETA.zoom || lugares.some(l => l.punto !== p
        && Math.abs(l.x - x) < ETIQUETA.ancho && Math.abs(l.y - y) < ETIQUETA.alto);
    }
  }

  function circulo(puntos) {
    const conteo = {};
    let total = 0;
    for (const p of puntos) {
      total += p.cantidad;
      conteo[p.tipo] = (conteo[p.tipo] || 0) + p.cantidad;
    }
    const partes = [], detalle = [];
    let desde = 0;
    for (const [tipo, [color, uno, varios]] of Object.entries(TIPOS)) {
      const n = conteo[tipo] || 0;
      if (!n) continue;
      partes.push(`${color} ${desde}% ${desde += n / total * 100}%`);
      detalle.push(n + ' ' + (n === 1 ? uno : varios));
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
    return L.marker(puntos[0].posicion, {
      title: detalle.join(', ') + '. Tocá para acercar', zIndexOffset: 1500,
      icon: L.divIcon({ className: '', html: anillo, iconSize: [46, 46] })
    }).on('click', () => separar(puntos));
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
  return {
    // Cada punto tiene clave, posicion, tipo, cantidad y dibujo (la capa que se ve cuando está solo).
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
