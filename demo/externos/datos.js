// Las fuentes externas son material de revisión, nunca insumos de ruteo ni reportes vecinales.
export const FUENTES = {
  alerta: 'Alerta PY', mopc: 'MOPC', asuncion: 'Asunción', encarnacion: 'Encarnación', glofas: 'GloFAS'
};
const DIA = 86400000;
const dia = f => typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) &&
  Number.isFinite(Date.parse(f)) && new Date(f).toISOString().slice(0, 10) === f;
const enParaguay = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) &&
  p[0] >= -28 && p[0] <= -19 && p[1] >= -63 && p[1] <= -54;
export const normalizar = texto => texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/\b(py|d)[ -]?(\d{1,3})\b/g, (_, prefijo, n) => prefijo + n.padStart(prefijo === 'py' ? 2 : 3, '0'));
const fechaPY = new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/Asuncion'});

export const FUENTES_MAPA = ['alerta', 'encarnacion'];
// El zoom limita la escala de lectura. Un centro administrativo nunca ubica una calle.
const ESCALAS = {departamento: 7, distrito: 10, localidad: 12, zona: 13};
export function areaDe(x) {
  if (!dia(x.fecha)) return null;
  if (x.fuente === 'encarnacion' && enParaguay(x.zona))
    return {nivel: 'zona', centro: x.zona, nombre: 'Encarnación', zoom: ESCALAS.zona};
  const a = x.area;
  if (x.fuente !== 'alerta' || !a || !Object.hasOwn(ESCALAS, a.nivel) || !enParaguay(a.centro) ||
      typeof a.nombre !== 'string' || !a.nombre.trim()) return null;
  return {...a, zoom: ESCALAS[a.nivel]};
}

export async function leerDemo(anterior, pedir = fetch, ids = Object.keys(FUENTES)) {
  const intentos = [];
  const fuentes = await Promise.all(ids.map(async id => {
    const previa = anterior?.fuentes[id];
    try {
      const r = await pedir('/api/fuentes/' + id, {cache: 'no-store', signal: AbortSignal.timeout(22000)});
      if (!r.ok) throw new Error();
      const {version, fuente, intento, grupo} = await r.json();
      const hora = Date.parse(intento);
      if (version !== 1 || fuente !== id || !Number.isFinite(hora) || hora > Date.now() + 300000 ||
          !Array.isArray(grupo?.items) || Date.parse(grupo.consulta) > hora) throw new Error();
      intentos.push(hora);
      if (!previa?.consulta || (grupo.consulta && Date.parse(grupo.consulta) >= Date.parse(previa.consulta)))
        return [id, grupo];
    } catch { /* Las otras fuentes y las lecturas aún vigentes siguen disponibles. */ }
    return [id, previa ? {...previa, fallo: true} : {fallo: true, consulta: null, items: []}];
  }));
  if (!intentos.length && !anterior) throw new Error('Sin conexión con la demo');
  const intento = Math.max(...intentos, Date.parse(anterior?.intento) || 0);
  return {version: 1, intento: new Date(intento).toISOString(),
    fuentes: {...anterior?.fuentes, ...Object.fromEntries(fuentes)}};
}

function enlaceSeguro(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password;
  } catch { return false; }
}

function ficha(x, fuente, hoy) {
  if (!x || typeof x.id !== 'string' || !x.id ||
      ![x.titulo, x.lugar, x.tipo, x.detalle].every(t => typeof t === 'string') || !x.titulo ||
      (x.fecha !== null && (!dia(x.fecha) || x.fecha > hoy)) ||
      (x.mes != null && (x.fecha !== null || !dia(x.mes + '-01') || x.mes > hoy.slice(0, 7))) ||
      !Array.isArray(x.enlaces) || !x.enlaces.every(enlaceSeguro) ||
      (x.rutas && (!Array.isArray(x.rutas) || !x.rutas.every(r => /^(PY\d{2,3}|D\d{3})$/.test(r)))) ||
      !/^[a-f0-9]{24}$/.test(x.lectura) ||
      !Array.isArray(x.citada) || !x.citada.every(c => ['avisos', 'pendientes'].includes(c)) ||
      (x.zona && (fuente !== 'encarnacion' || !enParaguay(x.zona)))) throw new Error('Referencia inválida');
  const rutas = x.rutas || [];
  return {...x, fuente, rutas, busqueda: normalizar([x.id, x.titulo, x.lugar, x.tipo, FUENTES[fuente], ...rutas].join(' '))};
}

function validarCaudal(g) {
  return Array.isArray(g.fechas) && g.fechas.length === 7 && g.items.length &&
    g.fechas.every((f, i) => dia(f) && Date.parse(f) === Date.parse(g.fechas[0]) + DIA * i) &&
    g.fechas[0] === new Date(g.consulta).toISOString().slice(0, 10) &&
    g.items.every(x => x && typeof x.ciudad === 'string' && typeof x.rio === 'string' && enParaguay(x.celda) &&
      Array.isArray(x.valores) && x.valores.length === 7 && x.valores.some(Number.isFinite) &&
      x.valores.every(v => v === null || (Number.isFinite(v) && v >= 0 && v <= 500000)));
}

export function preparar(datos, ahora) {
  const intento = Date.parse(datos?.intento);
  if (datos?.version !== 1 || !datos.fuentes || !Number.isFinite(intento) || intento > ahora + 300000)
    throw new Error('No se reconoce la copia de fuentes');
  const estados = {}, fichas = [], hoy = fechaPY.format(ahora);
  let caudal = null;
  for (const fuente of Object.keys(FUENTES)) {
    const g = datos.fuentes[fuente];
    const consulta = Date.parse(g?.consulta);
    if (!Number.isFinite(consulta) || consulta > intento || !Array.isArray(g.items)) {
      estados[fuente] = 'Sin datos';
      continue;
    }
    if (ahora - consulta >= DIA) {
      estados[fuente] = 'Copia vencida';
      continue;
    }
    estados[fuente] = g.fallo ? 'Copia anterior' : g.parcial ? 'Lectura parcial' : '';
    try {
      if (fuente === 'glofas') {
        if (!validarCaudal(g)) throw new Error('Caudales inválidos');
        caudal = g;
      } else {
        const notas = g.items.map(x => ficha(x, fuente, hoy));
        const desde = new Date(Date.parse(hoy) - 13 * DIA).toISOString().slice(0, 10);
        fichas.push(...notas.filter(x => x.fecha ? x.fecha >= desde : !x.mes || x.mes >= desde.slice(0, 7)));
      }
    } catch { estados[fuente] = 'Datos inválidos'; }
  }
  fichas.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || a.titulo.localeCompare(b.titulo, 'es'));
  return {intento, estados, fichas, caudal};
}

export function filtrar(fichas, origen, fecha, texto, leidos) {
  const palabras = normalizar(texto.trim()).split(/\s+/);
  return fichas.filter(x => (!origen || x.fuente === origen) &&
    (fecha === 'todas' || (fecha === 'dia') === Boolean(x.fecha)) &&
    !leidos?.has(x.lectura) && palabras.every(p => x.busqueda.includes(p)));
}
