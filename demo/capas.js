import {color, escalas, mismaRejilla} from './campo.js';

// Muestras por celda de la grilla en la imagen de colores. La grilla es de 0,25°: más detalle no agrega datos.
const DETALLE = 6;
// Píxeles de pantalla por celda del campo de viento que siguen las estelas.
const PASO = 6;
// Escalones de la tabla de colores por unidad de la leyenda (km/h, mm, W/m², °C) y por unidad del archivo
// (décimas de m/s, décimas de mm, W/m², décimas de °C). La lluvia lleva más porque su transparencia cambia rápido.
const ESCALONES = {viento:[8, 2.88], mm:[200, 20], sol:[1, 1], t:[10, 1]};
const TRAZO = '#ffffffde', CONTORNO = '#0b294e52';
const CALENTAMIENTO = [4, 4, 3, 3];
const tablas = {};

// Para cada valor posible, su color ya armado como píxel. Así pintar un punto es interpolar y leer la tabla.
function tabla(variable) {
  if (tablas[variable]) return tablas[variable];
  const escala = escalas[variable], [porUnidad, porDato] = ESCALONES[variable];
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 1;
  const ctx = c.getContext('2d');
  const gradiente = ctx.createLinearGradient(0,0,256,0);
  escala.colores.forEach((hex,i) => gradiente.addColorStop(i / (escala.colores.length-1),hex));
  ctx.fillStyle = gradiente;
  ctx.fillRect(0,0,256,1);
  const rgb = ctx.getImageData(0,0,256,1).data;
  const tope = Math.ceil(escala.valores.at(-1) * porUnidad);
  const pixeles = new Uint32Array(tope + 1);
  for (let q = 0; q <= tope; q++) {
    const valor = q / porUnidad, k = 4*color(escala,valor);
    // La lluvia queda transparente en las zonas secas.
    const alfa = variable === 'mm' ? Math.min(185, Math.round(600*valor)) : 155;
    pixeles[q] = (alfa << 24 | rgb[k+2] << 16 | rgb[k+1] << 8 | rgb[k]) >>> 0;
  }
  return tablas[variable] = {pixeles, tope, porDato};
}

export function crearCapas(mapa) {
  // Los colores van en dos imágenes que cubren toda la grilla. Leaflet las mueve y las agranda con el mapa,
  // así que arrastrar o acercar no vuelve a calcular nada. Se alternan para pasar de una hora a otra de a poco.
  const campos = [0,1].map(() => {
    const lienzo = document.createElement('canvas');
    return {lienzo, ctx:lienzo.getContext('2d')};
  });
  const flujo = L.DomUtil.create('canvas','leaflet-zoom-hide',mapa.getPane('overlayPane'));
  const trazos = flujo.getContext('2d');
  let malla, imagen, frente = 0, pintado = {};
  let viento, estelas = {}, puntos = [], cuadro;

  // La imagen tiene las filas espaciadas como el mapa (Mercator), para que Leaflet pueda estirarla sin deformarla.
  function preparar(g) {
    const ancho = (g.nx-1) * DETALLE;
    const mercator = lat => Math.log(Math.tan(Math.PI/4 + lat*Math.PI/360));
    const sur = g.norte - (g.ny-1)*g.paso, este = g.oeste + (g.nx-1)*g.paso;
    const arriba = mercator(g.norte), abajo = mercator(sur);
    const alto = Math.round(ancho * (arriba - abajo) / ((este - g.oeste) * Math.PI/180));
    const columnas = new Int32Array(ancho), pesosX = new Float32Array(ancho);
    const filas = new Int32Array(alto), pesosY = new Float32Array(alto);
    for (let x = 0; x < ancho; x++) {
      const gx = (x + .5) / DETALLE;
      columnas[x] = Math.min(g.nx-2, Math.floor(gx));
      pesosX[x] = gx - columnas[x];
    }
    for (let y = 0; y < alto; y++) {
      const m = arriba + (y + .5) / alto * (abajo - arriba);
      const gy = (g.norte - (2*Math.atan(Math.exp(m)) - Math.PI/2) * 180/Math.PI) / g.paso;
      const j = Math.max(0, Math.min(g.ny-2, Math.floor(gy)));
      filas[y] = j * g.nx;
      pesosY[y] = gy - j;
    }
    for (const {lienzo, capa} of campos) {
      capa?.remove();
      lienzo.width = ancho;
      lienzo.height = alto;
      lienzo.style.opacity = 0;
    }
    for (const campo of campos) {
      // svgOverlay ubica y anima cualquier elemento, no solo un SVG. imageOverlay solo acepta <img>.
      campo.capa = L.svgOverlay(campo.lienzo, [[sur, g.oeste], [g.norte, este]], {className:'campo'}).addTo(mapa);
    }
    // Las estelas van encima de los colores.
    flujo.parentNode?.append(flujo);
    imagen = campos[0].ctx.createImageData(ancho,alto);
    malla = {g, ancho, alto, columnas, pesosX, filas, pesosY};
    pintado = {};
  }

  function pintarCampo(ctx, h, variable) {
    const {pixeles, tope, porDato} = tabla(variable);
    const {g:{nx}, ancho, alto, columnas, pesosX, filas, pesosY} = malla;
    const salida = new Uint32Array(imagen.data.buffer);
    const esViento = variable === 'viento', A = esViento ? h.u : h[variable], B = h.v;
    let p = 0;
    for (let y = 0; y < alto; y++) {
      const a0 = filas[y], b0 = a0 + nx, fy = pesosY[y], gy = 1 - fy;
      for (let x = 0; x < ancho; x++, p++) {
        const a = a0 + columnas[x], b = b0 + columnas[x], fx = pesosX[x], gx = 1 - fx;
        let q = (A[a]*gx + A[a+1]*fx)*gy + (A[b]*gx + A[b+1]*fx)*fy;
        if (esViento) {
          // Se interpolan las componentes y después se calcula la rapidez, como en muestra().
          const v = (B[a]*gx + B[a+1]*fx)*gy + (B[b]*gx + B[b+1]*fx)*fy;
          q = Math.sqrt(q*q + v*v);
        }
        q *= porDato;
        salida[p] = pixeles[q < 0 ? 0 : q > tope ? tope : (q + .5) | 0];
      }
    }
    ctx.putImageData(imagen,0,0);
  }

  // Viento de la hora en cada celda de la pantalla, en km/h. La y de pantalla crece hacia el sur.
  function leerViento(h) {
    const {g, fw, fh, columnas, pesosX, filas, pesosY, u, v} = viento;
    for (let y = 0, k = 0; y < fh; y++) {
      const a0 = filas[y], b0 = a0 + g.nx, fy = pesosY[y], gy = 1 - fy;
      for (let x = 0; x < fw; x++, k++) {
        const a = a0 + columnas[x], b = b0 + columnas[x], fx = pesosX[x], gx = 1 - fx;
        u[k] = ((h.u[a]*gx + h.u[a+1]*fx)*gy + (h.u[b]*gx + h.u[b+1]*fx)*fy) * .36;
        v[k] = ((h.v[a]*gx + h.v[a+1]*fx)*gy + (h.v[b]*gx + h.v[b+1]*fx)*fy) * -.36;
      }
    }
    viento.hora = h;
  }

  // Al cambiar la vista, el lienzo de las estelas vuelve a cubrir el mapa y se recalcula qué celda ve cada píxel.
  function encuadrar(g) {
    const {x:ancho, y:alto} = mapa.getSize();
    const esquina = mapa.containerPointToLayerPoint([0,0]);
    L.DomUtil.setPosition(flujo, esquina);
    flujo.width = ancho;
    flujo.height = alto;
    const fw = Math.ceil(ancho / PASO), fh = Math.ceil(alto / PASO);
    const columnas = new Int32Array(fw), pesosX = new Float32Array(fw);
    const filas = new Int32Array(fh), pesosY = new Float32Array(fh);
    for (let x = 0; x < fw; x++) {
      const gx = (mapa.containerPointToLatLng([(x+.5)*PASO,0]).lng - g.oeste) / g.paso;
      columnas[x] = Math.max(0, Math.min(g.nx-2, Math.floor(gx)));
      pesosX[x] = Math.max(0, Math.min(1, gx - columnas[x]));
    }
    for (let y = 0; y < fh; y++) {
      const gy = (g.norte - mapa.containerPointToLatLng([0,(y+.5)*PASO]).lat) / g.paso;
      const j = Math.max(0, Math.min(g.ny-2, Math.floor(gy)));
      filas[y] = j * g.nx;
      pesosY[y] = Math.max(0, Math.min(1, gy - j));
    }
    viento = {g, ancho, alto, fw, fh, columnas, pesosX, filas, pesosY, u:new Float32Array(fw*fh), v:new Float32Array(fw*fh)};
    trazos.lineCap = 'round';
  }

  // Línea clara con un contorno oscuro por detrás, para que se lea sobre cualquier color.
  function trazar() {
    trazos.lineWidth = 1.6;
    trazos.strokeStyle = TRAZO;
    trazos.stroke();
    trazos.globalCompositeOperation = 'destination-over';
    trazos.lineWidth = 3;
    trazos.strokeStyle = CONTORNO;
    trazos.stroke();
    trazos.globalCompositeOperation = 'source-over';
  }

  function detener() {
    cancelAnimationFrame(cuadro);
    cuadro = null;
    trazos.clearRect(0,0,flujo.width,flujo.height);
    estelas = {};
  }

  function limpiar() {
    detener();
    for (const {lienzo} of campos) lienzo.style.opacity = 0;
    pintado = {};
  }

  function destruir() {
    detener();
    for (const campo of campos) {
      campo.capa?.remove();
      campo.capa = null;
      campo.lienzo.width = campo.lienzo.height = 0;
    }
    flujo.remove();
    flujo.width = flujo.height = 0;
    malla = imagen = viento = null;
    puntos = [];
    pintado = {};
  }

  // Flechas fijas cuando el dispositivo pide menos movimiento.
  function flechas() {
    const {ancho, alto, fw, u, v} = viento;
    trazos.clearRect(0,0,ancho,alto);
    trazos.beginPath();
    for (let y=32; y<alto; y+=65) for (let x=32; x<ancho; x+=65) {
      const k = Math.floor(y/PASO)*fw + Math.floor(x/PASO);
      const rapidez = Math.hypot(u[k],v[k]);
      if (rapidez < .5) continue;
      const dx = u[k]/rapidez, dy = v[k]/rapidez;
      trazos.moveTo(x-12*dx,y-12*dy);
      trazos.lineTo(x,y);
      trazos.lineTo(x-5*dx-4*dy,y-5*dy+4*dx);
      trazos.moveTo(x,y);
      trazos.lineTo(x-5*dx+4*dy,y-5*dy-4*dx);
    }
    trazar();
  }

  const reiniciar = p => {
    p.x = Math.random() * viento.ancho;
    p.y = Math.random() * viento.alto;
    p.vida = 15 + Math.random() * 55;
    return p;
  };

  // Avanza cada trazo dt milisegundos por el viento del lugar. Las estelas se desvanecen unas 30 veces por segundo.
  function avanzar(dt, borrar) {
    const {ancho, alto, fw, u, v} = viento, paso = dt / 1000 * 5, edad = dt / 32;
    if (borrar) {
      trazos.globalCompositeOperation = 'destination-out';
      trazos.fillStyle = 'rgba(0,0,0,.23)';
      trazos.fillRect(0,0,ancho,alto);
      trazos.globalCompositeOperation = 'source-over';
    }
    trazos.beginPath();
    for (let i = 0; i < puntos.length; i++) {
      const p = puntos[i];
      if ((p.vida -= edad) <= 0 || p.x < 0 || p.y < 0 || p.x >= ancho || p.y >= alto) {
        reiniciar(p);
        continue;
      }
      const k = Math.floor(p.y/PASO)*fw + Math.floor(p.x/PASO);
      if (Math.abs(u[k])+Math.abs(v[k]) < .5) continue;
      trazos.moveTo(p.x,p.y);
      p.x += u[k]*paso;
      p.y += v[k]*paso;
      trazos.lineTo(p.x,p.y);
    }
    trazar();
  }

  function animar() {
    const {ancho, alto} = viento;
    const cantidad = Math.min(1800, Math.ceil(ancho*alto/850));
    puntos = Array.from({length:cantidad}, () => reiniciar({x:0, y:0, vida:0}));
    trazos.clearRect(0,0,ancho,alto);
    // Repartir el arranque en 4 cuadros para evitar un tirón largo tras arrastrar o acercar.
    // Hasta 60 pasos por segundo, aunque la pantalla refresque más rápido. Si el equipo no llega,
    // se baja a 30, que alcanza para que el flujo se vea continuo.
    let ultimo = 0, borrado = 0, intervalo = 13, atrasos = 0, fase = 0;
    const mover = ahora => {
      cuadro = requestAnimationFrame(mover);
      if (fase < CALENTAMIENTO.length) {
        for (let i = 0; i < CALENTAMIENTO[fase]; i++) avanzar(32, true);
        fase++;
        ultimo = borrado = ahora;
        return;
      }
      const dt = ahora - ultimo;
      if (dt < intervalo) return;
      ultimo = ahora;
      atrasos = dt > 25 ? atrasos + 2 : Math.max(0, atrasos - 1);
      if (atrasos > 40) intervalo = 30;
      const borrar = ahora - borrado >= 30;
      if (borrar) borrado = ahora;
      avanzar(Math.min(60, dt), borrar);
    };
    cuadro = requestAnimationFrame(mover);
  }

  // Pinta la hora y la variable pedidas. Si ya están a la vista no repite nada, y las estelas siguen su camino.
  function pintar(g, hora, variable, mostrarFlujo, reducirMovimiento, instantaneo = false) {
    const {x:ancho, y:alto} = mapa.getSize();
    if (!ancho || !alto) return;
    if (!malla || !mismaRejilla(malla.g, g)) preparar(g);
    if (pintado.hora !== hora || pintado.variable !== variable) {
      if (instantaneo) {
        const activo = campos[frente];
        activo.lienzo.classList.add('sin-transicion');
        campos[1 - frente].lienzo.classList.add('sin-transicion');
        pintarCampo(activo.ctx, hora, variable);
        activo.lienzo.style.opacity = 1;
        campos[1 - frente].lienzo.style.opacity = 0;
      } else {
        const atras = campos[1 - frente];
        atras.lienzo.classList.remove('sin-transicion');
        campos[frente].lienzo.classList.remove('sin-transicion');
        pintarCampo(atras.ctx, hora, variable);
        atras.lienzo.style.opacity = 1;
        campos[frente].lienzo.style.opacity = 0;
        frente = 1 - frente;
      }
      pintado = {hora, variable};
    }
    const modo = !mostrarFlujo ? 'oculto' : reducirMovimiento ? 'fijo' : 'animado';
    const centro = mapa.getCenter(), encuadre = [ancho, alto, mapa.getZoom(), centro.lat, centro.lng].join();
    if (estelas.modo === modo && estelas.encuadre === encuadre && viento?.hora === hora) return;
    if (modo === 'oculto') return detener();
    const mismaVista = estelas.modo === modo && estelas.encuadre === encuadre && viento && mismaRejilla(viento.g, g);
    if (!mismaVista) {
      detener();
      encuadrar(g);
    }
    leerViento(hora);
    estelas = {modo, encuadre};
    if (modo === 'fijo') flechas();
    else if (!cuadro) animar();
  }
  return {pintar, detener, limpiar, destruir};
}
