// La serie automática cambia sin volver a publicar la simulación.
const URL_RIOS = 'https://raw.githubusercontent.com/sebasf016rd/mapa-inuncaciones-py/datos-rios/lecturas.json';
const CLAVE = 'rios-dmh-v1';
const DIA = 86400000;
const fmt = (v, d = 2) => v.toLocaleString('es-PY', {minimumFractionDigits: d, maximumFractionDigits: d});
const corta = f => +f.slice(8) + '/' + +f.slice(5, 7);
const FLECHAS = {sube: '▲', baja: '▼', estable: '▬', repetida: '?'};
const NOMBRES = {sube: 'Subía', baja: 'Bajaba', estable: 'Estable', repetida: 'Sin cambios en la lectura'};

// Lecturas de una regla, en orden de fecha: [{fecha, nivel}].
export function lecturas(niveles, id) {
  return niveles.escenarios.filter(e => e.tipo === 'serie' && Number.isFinite(e.reglas?.[id]))
    .map(e => ({fecha: e.id, nivel: e.reglas[id]})).sort((a, b) => a.fecha < b.fecha ? -1 : 1);
}

// Solo se aceptan las estaciones del visor, sin retroceder respecto de la última copia válida.
export function actualizarSeries(reglas, datos, ahora) {
  if (datos?.version !== 1) throw new Error('Formato de lecturas desconocido');
  // Una corrección puede bajar o subir la lectura sin cambiar su fecha.
  const revision = datos.revision === undefined ? 0 : datos.revision;
  if (!Number.isSafeInteger(revision) || (datos.revision !== undefined && revision < 1))
    throw new Error('Revisión de lecturas inválida');
  if (revision < (reglas.revision ?? 0)) throw new Error('Publicación anterior');
  const nuevas = reglas.map(r => {
    const serie = Object.entries(datos.lecturas[r.id]).sort(([a], [b]) => a.localeCompare(b))
      .map(([fecha, nivel]) => ({fecha, nivel}));
    if (serie.length < 2 || serie.length > 30 || serie.at(-1).fecha < r.serie.at(-1).fecha)
      throw new Error('Serie incompleta o anterior');
    for (const {fecha, nivel} of serie) {
      if (!/^20\d\d-\d\d-\d\d$/.test(fecha) || !Number.isFinite(Date.parse(fecha)) ||
          new Date(fecha).toISOString().slice(0, 10) !== fecha || antiguedad(fecha, ahora) < 0 ||
          !Number.isFinite(nivel) || nivel < -5 || nivel > (r.id === 'cde' ? 50 : 20))
        throw new Error('Lectura inválida');
    }
    if (revision && revision === reglas.revision && (serie.length !== r.serie.length ||
        serie.some((l, i) => l.fecha !== r.serie[i].fecha || l.nivel !== r.serie[i].nivel)))
      throw new Error('Lecturas distintas en la misma revisión');
    return {...r, serie};
  });
  return Object.assign(nuevas, {revision});
}

// Cada tramo empieza después de un día sin lectura.
export function tramos(serie) {
  const grupos = [];
  for (const l of serie) {
    const previo = grupos.at(-1)?.at(-1);
    if (!previo || Date.parse(l.fecha) - Date.parse(previo.fecha) !== DIA) grupos.push([]);
    grupos.at(-1).push(l);
  }
  return grupos;
}

// Cambio en centímetros desde la lectura de hace `dias` días exactos, o null si ese día no hay lectura.
export function cambio(serie, dias) {
  const ultima = serie.at(-1);
  if (!ultima) return null;
  const antes = serie.find(l => Date.parse(ultima.fecha) - Date.parse(l.fecha) === dias * DIA);
  return antes ? Math.round((ultima.nivel - antes.nivel) * 100) : null;
}

// Tres días con el mismo centímetro mientras hay crecida suele ser un dato que no se actualizó: no es «estable».
export function tendencia(serie) {
  const cm = cambio(serie, 1);
  if (cm === null) return null;
  if (cm === 0 && cambio(serie, 2) === 0) return 'repetida';
  return cm >= 3 ? 'sube' : cm <= -3 ? 'baja' : 'estable';
}

const calendario = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit'
});
export function antiguedad(fecha, ahora) {
  const hoy = calendario.format(ahora);
  return Math.round((Date.parse(hoy) - Date.parse(fecha)) / DIA);
}

// De cuándo es una lectura, en palabras. `vieja` marca lo que no puede leerse como la situación actual.
export function edad(fecha, ahora) {
  const dias = antiguedad(fecha, ahora);
  if (!Number.isFinite(dias) || dias < 0) return {vieja: true, texto: `Lectura con fecha ${corta(fecha)}, posterior a hoy: el dato puede estar mal.`};
  const cuando = dias === 0 ? 'de hoy' : dias === 1 ? 'de ayer' : `de hace ${dias} días`;
  return {vieja: dias > 1, texto: `Lectura del ${corta(fecha)}, ${cuando}.` + (dias ? ' El río puede haber cambiado desde entonces.' : '')};
}

const conSigno = cm => (cm > 0 ? '+' : cm < 0 ? '−' : '') + Math.abs(cm) + ' cm';

function iniciar(niveles) {
  const $ = id => document.getElementById(id);
  let reglas = niveles.reglas.map(r => ({...r, serie: lecturas(niveles, r.id)})).filter(r => r.serie.length > 1);
  if (!reglas.length) return;
  let guardadas;
  function recuperar() {
    try {
      const copia = localStorage.getItem(CLAVE);
      if (!copia || copia === guardadas) return;
      reglas = actualizarSeries(reglas, JSON.parse(copia), Date.now());
      guardadas = copia;
    } catch { /* Primera visita, sin almacenamiento o copia inválida o anterior. */ }
  }
  recuperar();

  const selector = $('reglaTendencia');
  for (const rio of new Set(reglas.map(r => r.rio))) {
    const grupo = document.createElement('optgroup');
    grupo.label = 'Río ' + rio;
    grupo.append(...reglas.filter(r => r.rio === rio).map(r => new Option(r.nombre, r.id)));
    selector.append(grupo);
  }
  function tabla() {
    const ultima = reglas.map(r => r.serie.at(-1).fecha).sort().at(-1);
    $('listaTendencia').replaceChildren(...reglas.map(r => {
      const tr = document.createElement('tr'), t = tendencia(r.serie), cm = cambio(r.serie, 1);
      const nombre = document.createElement('td'), b = document.createElement('button');
      b.type = 'button';
      b.textContent = r.nombre;
      b.onclick = () => { selector.value = r.id; dibujar(); selector.scrollIntoView({block: 'nearest'}); };
      nombre.append(b);
      const dia = document.createElement('td'), nivel = document.createElement('td'), delta = document.createElement('td');
      // Cada regla tiene su propia última lectura: puede ser más vieja que la de las demás.
      dia.textContent = corta(r.serie.at(-1).fecha);
      if (r.serie.at(-1).fecha !== ultima) dia.className = 'atrasada';
      nivel.textContent = fmt(r.serie.at(-1).nivel) + ' m';
      delta.textContent = t ? FLECHAS[t] + ' ' + (t === 'repetida' ? 'igual' : conSigno(cm)) : '–';
      delta.className = t || '';
      tr.append(nombre, dia, nivel, delta);
      return tr;
    }));
  }

  const ANCHO = 320, ALTO = 132, M = {izq: 38, der: 12, arr: 12, aba: 22};
  // La página puede quedar abierta varios días: la edad se vuelve a calcular.
  function fechar() {
    const {texto, vieja} = edad(reglas.find(x => x.id === selector.value).serie.at(-1).fecha, Date.now()), p = $('fechaTendencia');
    if (p.textContent !== texto) p.textContent = texto;
    p.classList.toggle('vieja', vieja);
  }
  setInterval(fechar, 60000);
  document.addEventListener('visibilitychange', fechar);
  function dibujar() {
    fechar();
    const r = reglas.find(x => x.id === selector.value), s = r.serie, fin = s.at(-1), t = tendencia(s);
    const c1 = cambio(s, 1), c7 = cambio(s, 7);
    $('nivelTendencia').textContent = fmt(fin.nivel) + ' m';
    $('signoTendencia').textContent = t ? FLECHAS[t] + ' ' + NOMBRES[t] : '';
    $('signoTendencia').className = t || '';
    $('cambioTendencia').textContent = t === 'repetida'
      ? 'La misma lectura tres días seguidos o más: puede no estar actualizada.'
      : [c1 !== null && conSigno(c1) + ' en 1 día', c7 !== null && conSigno(c7) + ' en 7 días'].filter(Boolean).join(' · ');

    const t0 = Date.parse(s[0].fecha), t1 = Date.parse(fin.fecha);
    const min = Math.min(...s.map(l => l.nivel)), max = Math.max(...s.map(l => l.nivel));
    // Paso del eje: el menor que deja hasta cuatro líneas.
    const paso = [.1, .2, .5, 1, 2, 5].find(p => Math.ceil(max / p) - Math.floor(min / p) <= 4) || 10;
    const y0 = Math.floor(min / paso) * paso, y1 = Math.max(y0 + paso, Math.ceil(max / paso) * paso);
    const x = f => M.izq + (Date.parse(f) - t0) / (t1 - t0) * (ANCHO - M.izq - M.der);
    const y = v => ALTO - M.aba - (v - y0) / (y1 - y0) * (ALTO - M.arr - M.aba);
    let guias = '';
    for (let v = y0; v <= y1 + 1e-9; v += paso)
      guias += `<line x1="${M.izq}" x2="${ANCHO - M.der}" y1="${y(v)}" y2="${y(v)}"/><text x="${M.izq - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v, paso < 1 ? 1 : 0)}</text>`;
    const svg = $('graficoTendencia');
    svg.setAttribute('viewBox', `0 0 ${ANCHO} ${ALTO}`);
    svg.setAttribute('aria-label', `Nivel en ${r.nombre}, en metros: de ${fmt(s[0].nivel)} el ${corta(s[0].fecha)} a ${fmt(fin.nivel)} el ${corta(fin.fecha)}.`);
    const lineas = tramos(s).map(grupo => {
      const puntos = grupo.map(l => x(l.fecha).toFixed(1) + ',' + y(l.nivel).toFixed(1));
      // Un día aislado se dibuja como punto.
      if (puntos.length === 1) puntos.push(puntos[0]);
      return `<polyline stroke-linecap="round" points="${puntos.join(' ')}"/>`;
    }).join('');
    svg.innerHTML = `<g class="guias">${guias}</g>
      <text x="${M.izq}" y="${ALTO - 5}">${corta(s[0].fecha)}</text><text x="${ANCHO - M.der}" y="${ALTO - 5}" text-anchor="end">${corta(fin.fecha)}</text>
      ${lineas}
      <line class="cursor" y1="${M.arr}" y2="${ALTO - M.aba}" visibility="hidden"/><circle r="4.5" cx="${x(fin.fecha)}" cy="${y(fin.nivel)}"/>`;
    const cursor = svg.querySelector('.cursor'), punto = svg.querySelector('circle'), lectura = $('lecturaTendencia');
    const marcar = (l, conCursor) => {
      punto.setAttribute('cx', x(l.fecha));
      punto.setAttribute('cy', y(l.nivel));
      cursor.setAttribute('x1', x(l.fecha));
      cursor.setAttribute('x2', x(l.fecha));
      cursor.setAttribute('visibility', conCursor ? 'visible' : 'hidden');
      lectura.textContent = `${corta(l.fecha)}: ${fmt(l.nivel)} m`;
    };
    marcar(fin, false);
    svg.onpointermove = svg.onpointerdown = e => {
      const caja = svg.getBoundingClientRect(), px = (e.clientX - caja.left) / caja.width * ANCHO;
      marcar(s.reduce((a, b) => Math.abs(x(b.fecha) - px) < Math.abs(x(a.fecha) - px) ? b : a), true);
    };
    svg.onpointerleave = () => marcar(fin, false);
  }
  selector.onchange = dibujar;
  selector.value = reglas.some(r => r.id === 'asuncion') ? 'asuncion' : reglas[0].id;
  tabla();
  dibujar();

  // Las pestañas abiertas vuelven a consultar sin cambiar la estación ni el escenario elegidos.
  let consultando = false, proxima = 0;
  async function actualizar() {
    if (consultando || document.hidden || Date.now() < proxima) return;
    consultando = true;
    const aviso = $('estadoTendencia');
    const control = new AbortController();
    const limite = setTimeout(() => control.abort(), 12000);
    try {
      recuperar();
      const alPedir = guardadas;
      const respuesta = await fetch(URL_RIOS, {
        cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer', signal: control.signal
      });
      if (!respuesta.ok) throw new Error('Error ' + respuesta.status);
      const datos = await respuesta.json();
      // Otra pestaña puede haber guardado lecturas más nuevas mientras llegaba esta respuesta.
      const guardar = () => {
        recuperar();
        const nuevas = actualizarSeries(reglas, datos, Date.now());
        // Durante la migración, si ambas copias carecen de revisión y empatan
        // las fechas, respetar la copia que otra pestaña guardó mientras tanto.
        if (!nuevas.revision && alPedir !== guardadas &&
            nuevas.every((r, i) => r.serie.at(-1).fecha === reglas[i].serie.at(-1).fecha)) return;
        reglas = nuevas;
        guardadas = JSON.stringify(datos);
        try { localStorage.setItem(CLAVE, guardadas); } catch { /* Sin almacenamiento. */ }
      };
      if (navigator.locks) await navigator.locks.request(CLAVE, guardar);
      else guardar();
      aviso.textContent = '';
      proxima = Date.now() + 30 * 60000;
    } catch {
      recuperar();
      aviso.textContent = guardadas ? 'Sin actualizar. Se muestran las últimas lecturas guardadas.'
        : 'Sin actualizar. Se muestran las lecturas históricas de la simulación.';
      proxima = Date.now() + 5 * 60000;
    } finally {
      clearTimeout(limite);
      consultando = false;
      tabla();
      dibujar();
    }
  }
  actualizar();
  setInterval(actualizar, 60000);
  document.addEventListener('visibilitychange', actualizar);
  addEventListener('online', () => { proxima = 0; actualizar(); });
  const caja = $('tendencia');
  caja.hidden = false;
  // Si se esconde el botón de pausa, al abrirla o al girar el celular, la simulación no sigue sola. `parar` es de crecidas.js.
  const pausar = () => { if (caja.open && !$('play').offsetWidth) window.parar?.(); };
  caja.addEventListener('toggle', pausar);
  addEventListener('resize', pausar);
  // En pantallas anchas hay lugar para verla abierta. En el celular taparía el mapa.
  caja.open = location.hash === '#tendencia' || matchMedia('(min-width:900px)').matches;
}

if (typeof document !== 'undefined') {
  fetch('niveles.json').then(r => { if (!r.ok) throw new Error('Error ' + r.status); return r.json(); }).then(iniciar)
    .catch(() => console.warn('No se pudo mostrar la tendencia de los ríos.'));
}
