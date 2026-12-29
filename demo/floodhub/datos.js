// Coordenadas [latitud, longitud] en todo el visor. Solo los eventos tienen una superficie.
const HORA = 3600000;
export const niveles = {EXTREME: 'Alerta extrema', SEVERE: 'Alerta severa', ABOVE_NORMAL: 'Nivel sobre lo normal'};
function hora(texto) {
  if (typeof texto !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(texto)) return NaN;
  const t = Date.parse(texto);
  return Number.isFinite(t) && new Date(t).toISOString() === texto.replace('Z', '.000Z') ? t : NaN;
}
const esPunto = p => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Math.abs(p[0]) <= 90 &&
  Number.isFinite(p[1]) && Math.abs(p[1]) <= 180;
const anillo = a => Array.isArray(a) && a.length >= 4 && a.every(esPunto) &&
  a[0][0] === a.at(-1)[0] && a[0][1] === a.at(-1)[1];
const periodo = e => hora(e?.desde) < hora(e?.hasta);

export function validar(datos, ejemplo, ahora) {
  if (datos?.version !== 1 || datos.ejemplo !== ejemplo || !(hora(datos.consulta) <= ahora + 5 * 60000) ||
      !Array.isArray(datos.alertas) || !Array.isArray(datos.eventos) ||
      !Number.isSafeInteger(datos.estaciones) || datos.estaciones < datos.alertas.length)
    throw new Error('Archivo incompatible');
  for (const e of datos.alertas) {
    if (!periodo(e) || e.zonas !== undefined || !Object.hasOwn(niveles, e.nivel) || !esPunto(e.punto) ||
        !(hora(e.emitido) <= hora(datos.consulta) + 5 * 60000) ||
        (e.nombre != null && typeof e.nombre !== 'string')) throw new Error('Estación inválida');
  }
  for (const e of datos.eventos) {
    if (!periodo(e) || e.punto !== undefined || typeof e.minimo !== 'boolean' || !Array.isArray(e.zonas) || !e.zonas.length ||
        !e.zonas.every(z => Array.isArray(z) && z.length && z.every(anillo))) throw new Error('Zona inválida');
  }
  return datos;
}

// La demo se puede abrir meses después de publicarse. Solo la plantilla ficticia
// empieza al abrir la página. Las consultas reales conservan siempre su fecha.
export function simular(plantilla, ahora) {
  validar(plantilla, true, ahora);
  const ajuste = Math.floor(ahora / 1000) * 1000 - hora(plantilla.consulta);
  const mover = f => new Date(hora(f) + ajuste).toISOString().replace('.000Z', 'Z');
  const intervalo = e => ({...e, desde: mover(e.desde), hasta: mover(e.hasta)});
  return {...plantilla, consulta: mover(plantilla.consulta),
    alertas: plantilla.alertas.map(e => ({...intervalo(e), emitido: mover(e.emitido)})),
    eventos: plantilla.eventos.map(intervalo)};
}

export function vigente(datos, ahora) {
  const edad = ahora - hora(datos.consulta);
  return edad >= -5 * 60000 && edad <= 12 * HORA;
}

// Un período que comienza mañana también interesa para planificar. Su fecha siempre acompaña al aviso.
export function vigentes(datos, ahora) {
  if (!datos || !vigente(datos, ahora)) return [];
  const lista = [...datos.eventos, ...datos.alertas];
  return lista.filter(e => hora(e.hasta) > ahora && (!e.punto || ahora - hora(e.emitido) <= 24 * HORA));
}

function lado(a, b, p) {
  return (b[1] - a[1]) * (p[0] - a[0]) - (b[0] - a[0]) * (p[1] - a[1]);
}

function seTocan(a, b, c, d) {
  for (let j = 0; j < 2; j++) {
    if (Math.max(a[j], b[j]) < Math.min(c[j], d[j]) || Math.max(c[j], d[j]) < Math.min(a[j], b[j])) return false;
  }
  return lado(a, b, c) * lado(a, b, d) <= 0 && lado(c, d, a) * lado(c, d, b) <= 0;
}

function contiene(anillo, p) {
  let dentro = false;
  for (let i = 1; i < anillo.length; i++) {
    const a = anillo[i - 1], b = anillo[i];
    if ((a[0] > p[0]) !== (b[0] > p[0]) && (lado(a, b, p) > 0) === (b[0] < a[0])) dentro = !dentro;
  }
  return dentro;
}

function tocaZona(camino, [exterior, ...huecos]) {
  const inicio = camino[0];
  if (contiene(exterior, inicio) && !huecos.some(h => contiene(h, inicio))) return true;
  // También detecta cruces entre dos vértices exteriores, tangencias y un punto sobre el borde.
  for (const borde of [exterior, ...huecos]) {
    const min = [Infinity, Infinity], max = [-Infinity, -Infinity];
    for (const p of borde) for (let j = 0; j < 2; j++) {
      min[j] = Math.min(min[j], p[j]);
      max[j] = Math.max(max[j], p[j]);
    }
    for (let i = camino.length === 1 ? 0 : 1; i < camino.length; i++) {
      const a = camino[i - 1] || inicio, b = camino[i];
      if ((a[0] < min[0] && b[0] < min[0]) || (a[0] > max[0] && b[0] > max[0]) ||
          (a[1] < min[1] && b[1] < min[1]) || (a[1] > max[1] && b[1] > max[1])) continue;
      for (let k = 1; k < borde.length; k++) if (seTocan(a, b, borde[k - 1], borde[k])) return true;
    }
  }
  return false;
}

export function cruces(lista, puntos, extremos) {
  if (!puntos.length) return [];
  // La calle puede terminar antes de la zona donde se eligió la salida o el destino.
  const recorrido = extremos ? [extremos[0], ...puntos, extremos[1]] : puntos;
  return lista.filter(e => e.zonas?.some(z => tocaZona(recorrido, z)));
}
