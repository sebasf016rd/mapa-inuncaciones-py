import {areaDe, FUENTES_MAPA} from './datos.js';

// El centro sirve para agrupar a la escala de la fuente. No es una coordenada de corte.
export function puntosExternos(fichas, vincular) {
  const puntos = [];
  for (const ficha of fichas) {
    const area = areaDe(ficha);
    if (!area) continue;
    puntos.push({clave: 'externo/' + ficha.fuente + '/' + ficha.lectura, tipo: 'externo', cantidad: 1,
      posicion: area.centro, zoomMax: area.zoom, ficha, area, vincular});
  }
  return puntos;
}

export function iniciarMapa({map, controlCapas, margenes, grupos}, contenido) {
  const capa = L.layerGroup().addTo(map);
  controlCapas.addOverlay(capa, '<span class="capa-externa">Reportes externos · 14 días</span>');
  let activa = false, puntos = [], estados = {}, globo;
  const cerrar = () => globo?.remove();
  map.on('zoomstart', cerrar);

  function vincular(marca, externos, resumen) {
    marca.bindPopup(() => contenido(externos, resumen, estados),
      {...margenes, className: 'globo-externo', maxWidth: 280, offset: [0, -18]})
      .on('popupopen', e => { globo = e.popup; })
      .on('popupclose', () => { globo = null; });
  }

  function actualizar(vista) {
    cerrar();
    puntos = puntosExternos(vista?.fichas || [], vincular);
    estados = vista?.estados || {};
    const incompleta = !vista || FUENTES_MAPA.some(id => estados[id]);
    const acceso = document.getElementById('accesoFuentes');
    acceso.classList.toggle('fuentes-incompletas', incompleta);
    acceso.title = incompleta ? 'Fuentes externas · Datos incompletos' : 'Revisar fuentes externas';
    if (activa) grupos.poner(capa, puntos);
  }
  function mostrar(visible) {
    if (visible === activa) return;
    activa = visible;
    if (!activa) cerrar();
    if (puntos.length) grupos.poner(capa, activa ? puntos : []);
  }
  return {actualizar, mostrar};
}
