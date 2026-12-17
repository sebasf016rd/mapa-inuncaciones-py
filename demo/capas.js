import {color, escalas, muestra} from './campo.js';

function paleta(colores) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 1;
  const ctx = c.getContext('2d');
  const gradiente = ctx.createLinearGradient(0,0,256,0);
  colores.forEach((hex,i) => gradiente.addColorStop(i / (colores.length-1),hex));
  ctx.fillStyle = gradiente;
  ctx.fillRect(0,0,256,1);
  return ctx.getImageData(0,0,256,1).data;
}

export function crearCapas(mapa) {
  const fondo = L.DomUtil.create('canvas','leaflet-zoom-hide',mapa.getPane('overlayPane'));
  const flujo = L.DomUtil.create('canvas','leaflet-zoom-hide',mapa.getPane('overlayPane'));
  const ctx = fondo.getContext('2d'), trazos = flujo.getContext('2d');
  let cuadro;

  function detener() {
    cancelAnimationFrame(cuadro);
    trazos.clearRect(0,0,flujo.width,flujo.height);
  }

  function limpiar() {
    detener();
    ctx.clearRect(0,0,fondo.width,fondo.height);
  }

  function pintar(g, hora, variable, mostrarFlujo, reducirMovimiento) {
    detener();
    const {x:ancho, y:alto} = mapa.getSize();
    if (!ancho || !alto) return;
    const esquina = mapa.containerPointToLayerPoint([0,0]);
    L.DomUtil.setPosition(fondo, esquina);
    L.DomUtil.setPosition(flujo, esquina);
    // Un campo a resolución reducida basta para la grilla de 0,25°.
    const nx = fondo.width = Math.ceil(ancho / 4);
    const ny = fondo.height = Math.ceil(alto / 4);
    fondo.style.width = ancho + 'px';
    fondo.style.height = alto + 'px';
    const escala = escalas[variable];
    const rgb = paleta(escala.colores);
    const imagen = ctx.createImageData(nx,ny);
    const u = new Float32Array(nx*ny), v = new Float32Array(nx*ny);
    const longitudes = Array.from({length:nx}, (_,x) =>
      mapa.containerPointToLatLng([(x+.5)*ancho/nx,0]).lng);
    for (let y=0; y<ny; y++) {
      const lat = mapa.containerPointToLatLng([0,(y+.5)*alto/ny]).lat;
      for (let x=0; x<nx; x++) {
        const m = muestra(g,hora,lat,longitudes[x]);
        if (!m) continue;
        const k = y*nx+x;
        u[k] = m.u;
        v[k] = -m.v; // y de pantalla crece hacia el sur
        const c = 4*color(escala,m[variable]);
        imagen.data[4*k] = rgb[c];
        imagen.data[4*k+1] = rgb[c+1];
        imagen.data[4*k+2] = rgb[c+2];
        imagen.data[4*k+3] = variable === 'mm' ? Math.min(185, 600*m.mm) : 155;
      }
    }
    ctx.putImageData(imagen,0,0);
    if (!mostrarFlujo) return;
    flujo.width = ancho;
    flujo.height = alto;
    const indice = (x,y) => Math.floor(y*ny/alto)*nx + Math.floor(x*nx/ancho);
    trazos.lineCap = 'round';
    trazos.strokeStyle = '#ffffffde';
    trazos.shadowColor = '#0b294ecc';
    trazos.shadowBlur = 2;
    trazos.lineWidth = 1.6;
    if (reducirMovimiento) {
      // Flechas fijas cuando el dispositivo pide menos movimiento.
      trazos.beginPath();
      for (let y=32; y<alto; y+=65) for (let x=32; x<ancho; x+=65) {
        const k = indice(x,y);
        const rapidez = Math.hypot(u[k],v[k]);
        if (rapidez < .5) continue;
        const dx = u[k]/rapidez, dy = v[k]/rapidez;
        trazos.moveTo(x-12*dx,y-12*dy);
        trazos.lineTo(x,y);
        trazos.lineTo(x-5*dx-4*dy,y-5*dy+4*dx);
        trazos.moveTo(x,y);
        trazos.lineTo(x-5*dx+4*dy,y-5*dy-4*dx);
      }
      trazos.stroke();
      return;
    }

    // Integrar cada trazo en el campo local y desvanecer la estela a ~30 fps.
    const nuevo = () => ({x:Math.random()*ancho, y:Math.random()*alto, vida:15+Math.random()*55});
    const puntos = Array.from({length:Math.min(1800, Math.ceil(ancho*alto/850))}, nuevo);
    let ultimo = 0;
    function mover(ahora) {
      cuadro = requestAnimationFrame(mover);
      if (ahora - ultimo < 32) return;
      const dt = Math.min(60, ahora - ultimo) / 1000;
      ultimo = ahora;
      trazos.globalCompositeOperation = 'destination-out';
      trazos.fillStyle = 'rgba(0,0,0,.14)';
      trazos.fillRect(0,0,ancho,alto);
      trazos.globalCompositeOperation = 'source-over';
      trazos.beginPath();
      for (let i=0; i<puntos.length; i++) {
        const p = puntos[i];
        if (--p.vida <= 0 || p.x<0 || p.y<0 || p.x>=ancho || p.y>=alto) {
          puntos[i] = nuevo();
          continue;
        }
        const k = indice(p.x,p.y);
        if (Math.abs(u[k])+Math.abs(v[k]) < .5) continue;
        trazos.moveTo(p.x,p.y);
        p.x += u[k]*dt*5;
        p.y += v[k]*dt*5;
        trazos.lineTo(p.x,p.y);
      }
      trazos.stroke();
    }
    cuadro = requestAnimationFrame(mover);
  }
  return {pintar, detener, limpiar};
}
