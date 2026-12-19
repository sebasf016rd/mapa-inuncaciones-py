// De lejos, los avisos y reportes cercanos se juntan en un círculo con el total. Al acercar se separan.
const RADIO = 60;    // Distancia en píxeles para juntar dos puntos.
const DETALLE = 16;  // Desde este zoom cada punto se ve por separado.
const ETIQUETA = { zoom: 15, ancho: 104, alto: 74 };  // Desde qué zoom y con cuánto lugar libre se lee el detalle.
const TIPOS = {
  vigente: ['var(--rojo)', 'aviso vigente', 'avisos vigentes'],
  tramo: ['var(--amarillo)', 'tramo cerrado', 'tramos cerrados'],
  previo: ['var(--gris-previo)', 'aviso previo', 'avisos previos'],
  vecinal: ['var(--verde)', 'reporte vecinal', 'reportes vecinales']
};

// Cada punto se suma al grupo más cercano o empieza uno nuevo. `proyectar` da su posición en píxeles.
export function agrupar(puntos, nivel, proyectar) {
  if (nivel >= DETALLE) return puntos.map(p => [p]);
  const grupos = [];
  for (const p of puntos) {
    const { x, y } = proyectar(p, nivel);
    let cerca, minimo = RADIO;
    for (const g of grupos) {
      const d = Math.hypot(x - g.x, y - g.y);
      if (d < minimo) { minimo = d; cerca = g; }
    }
    if (cerca) cerca.puntos.push(p); else grupos.push({ x, y, puntos: [p] });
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
      .sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo) || (a.clave < b.clave ? -1 : 1));
    const nuevos = new Map(), nivel = map.getZoom(), grupos = agrupar(visibles, nivel, proyectar);
    for (const puntos of grupos) {
      // Lo que no cambió sigue en el mapa, con su globo abierto.
      const clave = puntos.map(p => p.clave).join();
      nuevos.set(clave, dibujados.get(clave) || (puntos.length > 1 ? { dibujo: circulo(puntos) } : puntos[0]));
    }
    for (const [clave, p] of dibujados) if (!nuevos.has(clave)) dibujo.removeLayer(p.dibujo);
    for (const [clave, p] of nuevos) if (!dibujados.has(clave)) dibujo.addLayer(p.dibujo);
    dibujados = nuevos;
    const lugares = grupos.map(puntos => proyectar(puntos[0], nivel));
    for (const { etiqueta, posicion } of nuevos.values()) {
      if (!etiqueta) continue;
      const { x, y } = map.project(posicion, nivel);
      etiqueta.hidden = nivel < ETIQUETA.zoom || lugares.some(l => (l.x !== x || l.y !== y)
        && Math.abs(l.x - x) < ETIQUETA.ancho && Math.abs(l.y - y) < ETIQUETA.alto);
    }
  }

  function circulo(puntos) {
    const total = puntos.reduce((n, p) => n + p.cantidad, 0), partes = [], detalle = [];
    let desde = 0;
    for (const [tipo, [color, uno, varios]] of Object.entries(TIPOS)) {
      const n = puntos.reduce((n, p) => n + (p.tipo === tipo ? p.cantidad : 0), 0);
      if (!n) continue;
      partes.push(`${color} ${desde}% ${desde += n / total * 100}%`);
      detalle.push(n + ' ' + (n === 1 ? uno : varios));
    }
    const anillo = document.createElement('div'), numero = document.createElement('b');
    anillo.className = 'grupo';
    anillo.style.background = `conic-gradient(${partes.join()})`;
    numero.textContent = total;
    anillo.append(numero);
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
