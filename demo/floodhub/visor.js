import {cruces, niveles, simular, validar, vigente, vigentes} from './datos.js';

const fecha = new Intl.DateTimeFormat('es-PY', {timeZone: 'America/Asuncion',
  day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
const cuando = f => fecha.format(Date.parse(f));
const intervalo = e => (e.minimo ? 'Desde el ' : 'Del ') + cuando(e.desde) +
  (e.minimo ? ' hasta al menos el ' : ' al ') + cuando(e.hasta);
const nombre = e => e.punto ? e.nombre || e.punto.map(x => x.toFixed(3) + '°').join(', ') : 'Zona de riesgo elevado';
const ola = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 7q2.5-3 5 0t5 0 5 0 5 0M2 12q2.5-3 5 0t5 0 5 0 5 0M2 17q2.5-3 5 0t5 0 5 0 5 0"/></svg>';
function crear(tipo, texto, clase) {
  const el = document.createElement(tipo);
  if (clase) el.className = clase;
  el.textContent = texto;
  return el;
}

export function iniciar({map, controlCapas, margenes, abrirEnMapa, modo, muestraPublica, punto, cambio}) {
  const ejemplo = modo === 'ejemplo';
  const prefijo = ejemplo ? 'Ejemplo ficticio · ' : 'Google Flood Hub · ';
  const barra = document.getElementById('avisoDemo');
  barra.querySelector('b').textContent = 'PRUEBA';
  barra.querySelector('span').textContent = (ejemplo ? 'Pronósticos ficticios' : 'Google Flood Hub') + ' · Los reportes son públicos';
  const salir = document.getElementById('ejemplo');
  salir.textContent = 'Salir';
  salir.href = './';
  const abrir = crear('button', '');
  abrir.id = 'abrirFluvial';
  abrir.setAttribute('aria-haspopup', 'dialog');
  abrir.innerHTML = ola + '<b>Alertas de inundación</b><span role="status"></span><span aria-hidden="true">›</span>';
  document.getElementById('anuncio').hidden = true;
  barra.after(abrir);
  const panel = document.createElement('dialog');
  panel.id = 'panelFluvial';
  panel.setAttribute('aria-labelledby', 'tituloFluvial');
  panel.innerHTML = `
    <header><h2 id="tituloFluvial">Alertas de inundación</h2>
      <button type="button" aria-label="Cerrar" autofocus>×</button></header>
    <div class="cuerpo-fluvial">
      <strong class="origen-fluvial"></strong>
      <p role="status"></p>
      <label><input type="checkbox" checked> Mostrar en el mapa</label>
      <ul></ul>
      <p>El contorno indica dónde se prevé un riesgo elevado. Las ondas marcan estaciones con alerta. Ninguno confirma un corte de calle.</p>
      <footer>Hora de Paraguay · <a href="https://sites.research.google/floodforecasting/" target="_blank" rel="noopener noreferrer">Google Flood Hub</a>
        · <a href="https://creativecommons.org/licenses/by/4.0/deed.es" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></footer>
    </div>`;
  document.body.append(panel);
  panel.querySelector('.origen-fluvial').textContent = ejemplo ? 'Ejemplo ficticio · Sin validez operativa' : 'Google Flood Hub · Datos adaptados';
  panel.querySelector('button').onclick = () => panel.close();
  abrir.onclick = () => panel.showModal();
  const ver = panel.querySelector('input');
  const lista = panel.querySelector('ul');
  const aviso = crear('p', '', 'aviso-fluvial');
  aviso.hidden = true;
  aviso.setAttribute('role', 'status');
  document.getElementById('estadoMas').prepend(aviso);
  const capa = L.layerGroup().addTo(map);
  controlCapas.addOverlay(capa, ejemplo ? 'Pronóstico ficticio' : 'Pronóstico fluvial');
  ver.onchange = () => ver.checked ? capa.addTo(map) : capa.remove();
  capa.on('add remove', () => { ver.checked = map.hasLayer(capa); });

  let datos, activos = [], fallo = false, cargando = false, proxima = 0, inicial = true, ultimoEstado;
  let consultas = new WeakMap();
  const estado = () => {
    if (!datos) return fallo ? 'Pronóstico no disponible' : 'Buscando pronósticos…';
    if (!vigente(datos, Date.now())) return 'Pronóstico vencido';
    if (fallo) return 'Sin actualizar';
    if (!datos.estaciones && !activos.length) return 'Sin datos de cobertura';
    return '';
  };
  function revisar(puntos, extremos) {
    if (!consultas.has(puntos)) consultas.set(puntos, cruces(activos, puntos, extremos));
    const zonas = consultas.get(puntos);
    const problema = estado();
    const mensaje = zonas.length ? 'El camino cruza una zona con riesgo de inundación previsto. ' +
      zonas.map(intervalo).join(' · ') + '. Esto no confirma un corte.' : '';
    return {cruce: !!zonas.length, incompleto: !!problema,
      texto: mensaje || problema ? prefijo + [problema, mensaje].filter(Boolean).join('. ') : ''};
  }
  function actualizarPunto() {
    const p = punto();
    const zonas = p ? cruces(activos, [[p.lat, p.lng]]) : [];
    aviso.hidden = !zonas.length;
    aviso.textContent = zonas.length ? prefijo + (fallo ? 'Sin actualizar. ' : '') + 'Este punto está en una zona con riesgo de inundación previsto. ' +
      zonas.map(intervalo).join(' · ') + '. No indica si esta calle está cortada.' : '';
  }

  function dibujar() {
    capa.clearLayers();
    lista.replaceChildren();
    const marcas = [];
    for (const e of activos) {
      const tipo = e.punto ? niveles[e.nivel] : 'Pronóstico regional';
      const detalle = crear('div', '', 'pop');
      detalle.append(crear('small', prefijo + tipo), crear('h3', nombre(e)), crear('p', intervalo(e)));
      if (e.punto) detalle.append(crear('small', 'Emitido el ' + cuando(e.emitido)));
      const zona = !e.punto;
      const marca = zona
        ? L.polygon(e.zonas, {color: '#7038a0', weight: 3, dashArray: '7 5', fillOpacity: .14, interactive: false})
        : L.marker(e.punto, {title: prefijo + nombre(e) + ' · ' + tipo, icon: L.divIcon({
            className: 'onda-fluvial ' + e.nivel, html: ola, iconSize: [32, 32], popupAnchor: [0, -18]})});
      marca.bindPopup(detalle, {...margenes, maxWidth: 248}).addTo(capa);
      marcas.push(marca);
      const fila = crear('li', ''), boton = crear('button', '', 'fila');
      const icono = crear('i', '', zona ? 'contorno-fluvial' : 'onda-fluvial ' + e.nivel);
      if (!zona) icono.innerHTML = ola;
      const texto = crear('span', '');
      texto.append(crear('small', tipo), crear('b', nombre(e)), crear('small', intervalo(e)));
      if (!zona) texto.append(crear('small', 'Emitido el ' + cuando(e.emitido)));
      boton.append(icono, texto, crear('span', '›', 'flecha-fluvial'));
      boton.onclick = () => {
        panel.close();
        abrirEnMapa(() => {
          if (!map.hasLayer(capa)) capa.addTo(map);
          if (zona) map.fitBounds(marca.getBounds(), {maxZoom: 13, padding: [36, 60], animate: false});
          else map.setView(e.punto, 12, {animate: false});
          marca.openPopup();
        });
      };
      fila.append(boton);
      lista.append(fila);
    }
    // Solo el ejemplo abre sobre Encarnación. Nunca desplazar una consulta ni un viaje.
    if (ejemplo && inicial && !location.hash && marcas.length && !punto()) {
      const {x, y} = map.getSize();
      // Dejar las ondas libres de los accesos a caminos, el zoom y los créditos del mapa.
      let margen = {padding: [42, 78]};
      if (x === innerWidth) {
        margen = y < 500 ? {paddingTopLeft: [75, 164], paddingBottomRight: [41, 156], maxZoom: 11}
                         : {paddingTopLeft: [30, 150], paddingBottomRight: [86, 156]};
      } else if (y < 490) {
        margen = x < 300 ? {paddingTopLeft: [12, 10], paddingBottomRight: [134, 156], maxZoom: 10}
                         : {paddingTopLeft: [26, 22], paddingBottomRight: [82, 141], maxZoom: 11};
      }
      map.fitBounds(L.featureGroup(marcas).getBounds(), {maxZoom: 12, animate: false, ...margen});
    }
    inicial = false;
  }

  function presentar() {
    const nuevos = vigentes(datos, Date.now());
    const cambiaron = nuevos.length !== activos.length || nuevos.some((e, i) => e !== activos[i]);
    if (cambiaron) {
      activos = nuevos;
      consultas = new WeakMap();
      dibujar();
    }
    const problema = estado();
    if (!cambiaron && ultimoEstado === problema + datos?.consulta) return;
    ultimoEstado = problema + datos?.consulta;
    const resumen = problema || (activos.length ? String(activos.length) : 'Sin alertas vigentes');
    abrir.querySelector('[role=status]').textContent = resumen;
    const fecha = datos ? (ejemplo ? 'Simulación del ' : 'Consulta del ') + cuando(datos.consulta) + '.' : '';
    panel.querySelector('[role=status]').textContent = [problema || (!activos.length ? 'No figuran alertas en la consulta.' : ''),
      fecha, 'La cobertura es parcial.'].filter(Boolean).join(' ');
    actualizarPunto();
    cambio();
  }

  async function consultar() {
    if (document.hidden || cargando) return;
    presentar();
    if ((muestraPublica && datos) || Date.now() < proxima) return;
    cargando = true;
    const control = new AbortController();
    const limite = setTimeout(() => control.abort(), 12000);
    try {
      const url = new URL(muestraPublica ? 'ejemplo.json' : ejemplo ? 'ejemplo.local.json' : 'datos.local.json', import.meta.url);
      const respuesta = await fetch(url, {signal: control.signal, cache: 'no-store', credentials: 'omit'});
      if (!respuesta.ok) throw new Error('No disponible');
      const archivo = await respuesta.json();
      const copia = muestraPublica ? simular(archivo, Date.now()) : validar(archivo, ejemplo, Date.now());
      if (datos && copia.consulta < datos.consulta) throw new Error('Archivo anterior');
      if (copia.consulta !== datos?.consulta) datos = copia;
      fallo = false;
    } catch {
      fallo = true;
    } finally {
      clearTimeout(limite);
      cargando = false;
      proxima = Date.now() + (fallo ? 1 : 15) * 60000;
      presentar();
    }
  }
  setInterval(consultar, 60000);
  document.addEventListener('visibilitychange', consultar);
  addEventListener('pageshow', consultar);
  addEventListener('online', () => { proxima = 0; consultar(); });
  consultar();
  return {revisar, actualizarPunto};
}
