// Tendencia de cada regla: cuánto cambió el río entre las últimas lecturas de niveles.json.
// Las lecturas se cargan a mano: siempre se dice de qué día son y nunca se presentan como el nivel de ahora.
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

export function antiguedad(fecha, ahora) {
  const hoy = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit'}).format(ahora);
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
  const reglas = niveles.reglas.map(r => ({...r, serie: lecturas(niveles, r.id)})).filter(r => r.serie.length > 1);
  if (!reglas.length) return;
  const ultima = reglas.map(r => r.serie.at(-1).fecha).sort().at(-1);

  const selector = $('reglaTendencia');
  for (const rio of new Set(reglas.map(r => r.rio))) {
    const grupo = document.createElement('optgroup');
    grupo.label = 'Río ' + rio;
    grupo.append(...reglas.filter(r => r.rio === rio).map(r => new Option(r.nombre, r.id)));
    selector.append(grupo);
  }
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
    svg.innerHTML = `<g class="guias">${guias}</g>
      <text x="${M.izq}" y="${ALTO - 5}">${corta(s[0].fecha)}</text><text x="${ANCHO - M.der}" y="${ALTO - 5}" text-anchor="end">${corta(fin.fecha)}</text>
      <polyline points="${s.map(l => x(l.fecha).toFixed(1) + ',' + y(l.nivel).toFixed(1)).join(' ')}"/>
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
  dibujar();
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
