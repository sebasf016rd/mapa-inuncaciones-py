// «¿Puedo llegar?»: busca un camino y lo compara con los avisos de medios y los reportes vecinales.
// Nunca dice que un camino es seguro: solo muestra lo que se sabe de él.
// El camino se busca en el navegador, con calles de OpenStreetMap (ruteo.js): la salida y el destino no se mandan a un
// servicio de rutas. Los cortes conocidos se le pasan para que proponga cómo rodearlos.
import { vias, incidentes, resumirZona } from './comunidad/zonas.js';
import { LIMITE } from './limite.js';
import { CAMBIOS, TRAMOS } from './tramos.js';

// La página pide esta misma versión. Se cambia cuando cambia lo que se pasan entre las dos.
export const VERSION = 8;

// Un aviso de ruta o puente con ubicación exacta queda a pocos metros de la ruta dibujada. Los aproximados
// pueden estar lejos del corte real y los barrios ocupan una zona: esos se muestran como «cerca».
const EN_CAMINO = 100, CERCA_APROX = 3000, CERCA_BARRIO = 1000, CERCA_VECINAL = 200;
// Exacta es solo la ubicación que lo dice: si al aviso le falta el dato, un corte de la zona puede no estar en su punto.
const aproximado = x => x.aprox !== false;
// El dibujo de un corte puede decir que llega a menos: `radio`, en tramos.js.
const radioDe = x => tramoDe(x)?.radio || EN_CAMINO;
// Una calle o avenida cortada importa a pocas cuadras. En una ruta, el punto aproximado puede estar a kilómetros del corte.
const CALLE = /^(calle|av\.|avda|avenida)/i;
const CERCA_CALLE = 500, esCalle = x => aproximado(x) && x.tipo !== 'barrio' && CALLE.test(x.lugar || '');
// Un aviso de un tramo entero se compara con la ruta dibujada en tramos.js. Se usa si se avanza `USA_TRAMO` metros seguidos
// sobre él: cruzarlo, tocar una punta o pasar por una calle de al lado no es usarlo.
const SOBRE_TRAMO = 15, USA_TRAMO = 75, CERCA_TRAMO = 500, EN_PUNTA = 40;
// Una calle que cambió de mano o una entrada que se cerró (`CAMBIOS`) es corta, y se puede salir de ahí o llegar por la mitad.
// Menos que esto es doblar en la esquina.
const USA_CAMBIO = 5;
// Entre usarlo y no usarlo queda la duda: ir pegado al tramo, o avanzar poco sobre él o al lado por una ruta con el mismo
// número. El mapa puede tener las dos manos separadas o un dibujo algo corrido.
const PEGADO = 25, AL_LADO = 40, ALGO = 40;
const cercaTramo = x => CALLE.test(x.lugar || '') ? EN_CAMINO : CERCA_TRAMO;
// Una ruta cortada sin que se sepa en qué parte: el punto del aviso no alcanza para dar por revisados los viajes de la zona,
// ni los que van más lejos por esa misma ruta.
const SIN_UBICAR = 50000, MISMA_RUTA = 150000;

// Cada tramo guarda qué avisos lo nombran y con qué lugar. Si a un aviso le cambian el id, se lo reconoce por el lugar.
const limpio = t => String(t || '').normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
const lugarDe = x => limpio(x.lugar + (x.tramo ? JSON.stringify(x.tramo) : ''));
const porAviso = new Map(), porLugar = new Map();
for (const t of Object.values(TRAMOS)) for (const [id, lugar] of Object.entries(t.avisos)) {
  porAviso.set(id, {t, lugar: limpio(lugar)});
  porLugar.set(limpio(lugar), t);
}
export const tramoDe = x => porAviso.get(x.id)?.t || porLugar.get(lugarDe(x));
// Un corte que ocupa una parte de la ruta que no conocemos: no tiene dibujo, o el aviso cambió desde que se dibujó.
export function sinUbicar(x) {
  if (x.estado !== 'vigente' || x.tipo !== 'ruta' || x.corte === 'parcial' || x.corte === 'precaución') return false;
  if (tramoDe(x)) return porAviso.has(x.id) && porAviso.get(x.id).lugar !== lugarDe(x);
  const lugar = x.lugar || '', titulo = x.titulo || '';
  if (x.tramo || porKm(lugar) || porKm(titulo) || /\b(tramo|entre)\b/i.test(titulo)) return true;
  // Con un kilómetro alcanza: lo que sigue («km 52, tramo A – B») dice en qué parte de la ruta queda ese punto.
  if (KM.test(lugar)) return false;
  // Una ruta con número y ubicación aproximada puede estar cortada en cualquier parte. Un punto exacto solo es un tramo si lo dice.
  return /\b(tramo|entre)\b|\bdesde\b.*\bhasta\b/i.test(lugar) || DE_A.test(lugar) || (aproximado(x) && (numeros(lugar).length > 0 || /^(ruta|camino)\b/i.test(lugar)));
}
// Un kilómetro dice dónde es el corte. Dos («entre km 10 y km 35», «km 10 al 35»), o «desde el km 10», dicen que ocupa una
// parte de la ruta. Una fecha o una hora después del kilómetro no son otro kilómetro.
const KM = /\bk(?:m|il[oó]metros?)\.?\s*(\d+)/i, DE_A = /\bde\s+\p{Lu}[^,()]*\sa\s+\p{Lu}/u;
const DOS_KM = /\bk(m|il[oó]metros?)\.?\s*\d+([.,+]\d+)?\s*(y|a|al|hasta|[-–—/])\s*(el\s+)?(k(m|il[oó]metros?)\.?\s*)?\d+(?![\d/:°º])/i;
const porKm = texto => DOS_KM.test(texto) || /\b(desde|hasta)\s+(el\s+)?k(m|il[oó]metros?)\b/i.test(texto) ||
  new Set([...texto.matchAll(new RegExp(KM, 'gi'))].map(m => +m[1])).size > 1;
// «PY05», «PY 5», «PY-05», «PY09;PY05» y «Ruta Nacional 5» nombran las mismas rutas.
export const numeros = texto => [...String(texto || '').matchAll(/\b(PY|D)[\s.-]*0*(\d+)|\bruta\s+(?:(nacional|departamental)\s+)?(?:n(?:úmero|ro\.?|[°º.])\s*)?0*(\d{1,3})\b/gi)]
  .map(([, letra, n, clase, solo]) => letra ? letra.toUpperCase() + n : (/^d/i.test(clase) ? 'D' : 'PY') + solo);
// Desde esta separación entre el punto pedido y la calle, el tramo que falta se avisa y se revisa aparte.
const SIN_REVISAR = 100;
// Desde la calle más cercana no se pudo salir o llegar si la que se usa está más lejos que ella por más de esto: metros, o la
// décima parte de la distancia cuando no hay calles cerca. Si la más cercana no está unida al resto alcanza con un metro: el
// destino puede estar justo detrás de un portón.
const OTRA_CALLE = 10, OTRA_CALLE_SUELTA = 1, OTRA_CALLE_LEJOS = .1;
// Con un error mayor, la salida puede estar en otro barrio o del otro lado de un arroyo.
const PRECISION_GPS = 200;
// Lo más que corre el punto al pasarlo a la zona de unos 140 m.
const REDONDEO = 100;
// Sin una lectura nueva en este tiempo, lo que se muestra puede haber cambiado.
const AL_DIA = 12 * 60000;

// Polilínea codificada (precisión 5) a [[lat, lng], …].
export function decodificar(texto) {
  const puntos = [];
  let i = 0, lat = 0, lng = 0;
  const numero = () => {
    let b, corrimiento = 0, valor = 0;
    do {
      b = texto.charCodeAt(i++) - 63;
      if (!(b >= 0)) throw new Error('Ruta inválida');
      valor |= (b & 31) << corrimiento;
      corrimiento += 5;
    } while (b >= 32);
    return valor & 1 ? ~(valor >> 1) : valor >> 1;
  };
  while (i < texto.length) {
    lat += numero();
    lng += numero();
    puntos.push([lat / 1e5, lng / 1e5]);
  }
  return puntos;
}

// Distancia de un punto al camino, y a cuántos metros de la salida está ese lugar.
export function medir(camino, lat, lng) {
  const ky = 111195, kx = ky * Math.cos(lat * Math.PI / 180);
  let distancia = Infinity, avance = 0, recorrido = 0;
  for (let i = 1; i < camino.length; i++) {
    const ax = (camino[i - 1][1] - lng) * kx, ay = (camino[i - 1][0] - lat) * ky;
    const dx = (camino[i][1] - lng) * kx - ax, dy = (camino[i][0] - lat) * ky - ay;
    const largo = Math.hypot(dx, dy);
    const t = largo ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / largo ** 2)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < distancia) { distancia = d; avance = recorrido + t * largo; }
    recorrido += largo;
  }
  return {distancia, avance};
}

// Líneas partidas en trozos cortos y repartidas en una grilla, para encontrar rápido las cercanas. Devuelve una función que
// da los metros hasta la más cercana y, en `cada`, hasta cada una de las que hay cerca y en qué metro de ella cae. A más de unos
// 500 m no busca: da infinito.
const PASO_GRILLA = .01, LEJOS = {d: Infinity};
function enGrilla(lineas) {
  const grilla = new Map();
  lineas.forEach((linea, n) => {
    let metro = 0;
    for (let i = 1; i < linea.length; i++) {
      const [a, b] = [linea[i - 1], linea[i]], partes = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / .004) || 1;
      const en = k => [a[0] + (b[0] - a[0]) * k / partes, a[1] + (b[1] - a[1]) * k / partes];
      for (let k = 0; k < partes; k++) {
        const puntas = [en(k), en(k + 1)], trozo = {puntas, metro, n}, [f, c] = puntas[0].map(v => Math.floor(v / PASO_GRILLA));
        metro += medir(puntas, ...puntas[1]).avance;
        for (let y = f - 1; y <= f + 1; y++) for (let x = c - 1; x <= c + 1; x++) {
          const celda = y + '/' + x;
          if (!grilla.has(celda)) grilla.set(celda, []);
          grilla.get(celda).push(trozo);
        }
      }
    }
  });
  return (lat, lng) => {
    const cada = [];
    let cerca = Infinity;
    for (const {puntas, metro, n} of grilla.get(Math.floor(lat / PASO_GRILLA) + '/' + Math.floor(lng / PASO_GRILLA)) || []) {
      const {distancia: d, avance} = medir(puntas, lat, lng);
      if (!(cada[n]?.d <= d)) cada[n] = {d, metro: metro + avance};
      if (d < cerca) cerca = d;
    }
    return {d: cerca, cada};
  };
}
const dibujados = new Map();
// `lejos(a, b)`: la parte recta de `a` a `b` queda entera afuera del rectángulo del tramo, a más de 1 km. No hace falta medirla.
function hastaTramo(t) {
  if (!dibujados.has(t)) {
    const lineas = t.lineas.map(decodificar), caja = [0, 1].map(k => {
      const v = lineas.flat().map(p => p[k]);
      return [Math.min(...v) - .01, Math.max(...v) + .01];
    });
    dibujados.set(t, Object.assign(enGrilla(lineas), {lejos: (a, b) => caja.some(([min, max], k) => (a[k] < min && b[k] < min) || (a[k] > max && b[k] > max))}));
  }
  return dibujados.get(t);
}
// Junta las partes de un camino que van a menos de `limite` metros del tramo, con lo que cada una avanza a lo largo de él. Con
// `sentido` solo cuenta avanzar en el orden del dibujo. Entre un punto y el siguiente vale lo que avanza por una misma línea: en
// la esquina donde se tocan dos, la más cercana puede ser otra en cada punto.
function partesCerca(limite, sentido) {
  const partes = [];
  let parte = null, antes = null;
  return {partes, pasar(p, aca) {
    if (p.d > limite) { parte = antes = null; return; }
    if (!parte) partes.push(parte = {metros: 0, desde: aca});
    else {
      let avance = 0;
      p.cada.forEach(({d, metro}, n) => {
        const previo = antes.cada[n];
        if (d <= limite && previo?.d <= limite) avance = Math.max(avance, sentido ? metro - previo.metro : Math.abs(metro - previo.metro));
      });
      parte.metros += Math.min(avance, aca - antes.aca);
    }
    antes = {cada: p.cada, aca};
  }};
}
// Cuántos metros de un camino van por el tramo, dónde lo toca por primera vez y a qué distancia pasa. Se cuenta lo que se
// avanza a lo largo del tramo: al cruzarlo no se avanza, aunque se lo cruce varias veces.
// Si no lo usa, `dudoso` dice que puede ser la misma ruta. `alLado` son los metros que avanza cerca: solo importan si esa
// parte del camino tiene el mismo número.
export function sobreTramo(camino, t, minimo = USA_TRAMO) {
  const hasta = hastaTramo(t), [encima, pegado, alLado] = [SOBRE_TRAMO, PEGADO, AL_LADO].map(limite => partesCerca(limite, t.sentido));
  let recorrido = 0, cerca = Infinity, avanceCerca = 0;
  for (let i = 1; i < camino.length; i++) {
    const [a, b] = [camino[i - 1], camino[i]], largo = medir([a, b], ...b).avance;
    const ver = parte => {
      const p = hasta(a[0] + (b[0] - a[0]) * parte, a[1] + (b[1] - a[1]) * parte), aca = recorrido + largo * parte;
      if (p.d < cerca) { cerca = p.d; avanceCerca = aca; }
      for (const c of [encima, pegado, alLado]) c.pasar(p, aca);
    };
    // De a 40 m, y de a 10 m donde el tramo está al lado.
    const partes = hasta.lejos(a, b) ? 0 : Math.ceil(largo / 40) || 1;
    if (!partes) for (const c of [encima, pegado, alLado]) c.pasar(LEJOS);
    for (let k = 0; k < partes; k++) {
      const medio = hasta(a[0] + (b[0] - a[0]) * (k + .5) / partes, a[1] + (b[1] - a[1]) * (k + .5) / partes);
      const finas = medio.d <= AL_LADO + 20 ? Math.ceil(largo / partes / 10) || 1 : 1;
      for (let j = 0; j <= finas; j++) ver((k + j / finas) / partes);
    }
    recorrido += largo;
  }
  const suma = partes => partes.reduce((s, p) => s + p.metros, 0), largas = ({partes}) => partes.filter(p => p.metros >= minimo);
  const usos = largas(encima);
  return {metros: suma(usos), avance: usos[0]?.desde ?? avanceCerca, distancia: cerca,
    dudoso: !usos.length && (largas(pegado).length > 0 || suma(encima.partes) >= ALGO), alLado: suma(alLado.partes)};
}

// Cuántos metros de un camino van por una calle de CAMBIOS, y dónde entra: para el lado cerrado, y para el otro. Se mira cada
// cuadra (`cruces`: en qué punto empieza cada una). La que va por esa calle avanza casi todo su largo sobre el dibujo; la que la
// cruza o sale de su esquina, no.
function porLaCalle(camino, cruces, c) {
  const hasta = hastaTramo(c), lados = [{metros: 0, avance: 0}, {metros: 0, avance: 0}], cortes = [0, ...cruces, camino.length - 1];
  let recorrido = 0;
  for (let k = 1; k < cortes.length; k++) {
    const cuadra = camino.slice(cortes[k - 1], cortes[k] + 1), partes = cuadra.slice(1).map((p, i) => [cuadra[i], p]);
    const largo = partes.reduce((s, p) => s + medir(p, ...p[1]).avance, 0);
    if (!partes.every(p => hasta.lejos(...p))) lados.forEach((lado, i) => {
      const {metros} = sobreTramo(i ? [...cuadra].reverse() : cuadra, c, .8 * largo);
      if (metros && !lado.metros) lado.avance = recorrido;
      lado.metros += metros;
    });
    recorrido += largo;
  }
  return lados;
}

// El dibujo solo desmiente al punto del aviso si es de este aviso, tal como está ahora, y llega hasta ese punto.
const dibujado = (x, t) => t && !sinUbicar(x) && hastaTramo(t)(x.lat, x.lon).d <= EN_CAMINO;

// Un cambio de mano no tiene un dato propio en el aviso: se cuenta en el texto, y a los textos se les agrega al final. Vale
// mientras el aviso diga lo mismo que cuando se lo leyó para dibujarlo y, después de eso, solo que sigue cerrado («23/12 ABC: el
// acceso sigue cerrado.»), con la altura del río o sin ella. Antes de los dos puntos va la fecha y una fuente de esta
// lista: cualquier otra cosa, ahí o corregida más arriba, puede ser la noticia de que cambió.
const FUENTE = 'ABC( Color)?|ÚH|Última Hora|La Nación|HOY|MOPC|Migraciones|Telefuturo|ANNP|Municipalidad|Monumental|DMH|NPY';
const SIGUE = new RegExp(`^(\\s*\\d{1,2}/\\d{1,2} (${FUENTE})( y (${FUENTE}))?( \\((${FUENTE}|intendente|(informe de las |Radiocomunicaciones, )?([01]?\\d|2[0-3]):[0-5]\\d)\\))?: ` +
  '(el acceso |la calle )?sigue ((totalmente )?(cerrad|clausurad|inhabilitad|bloquead)[oa]|entre los tramos cerrados)( por (la )?(inundación|crecida)( del río( Paraguay)?)?)?' +
  '(; el río llegó a \\d{1,2}(,\\d{1,2})? m en Asunción( \\(([01]?\\d|2[0-3]):[0-5]\\d\\))?)?\\.)*\\s*$', 'iu');
export function loDice(c, aviso) {
  const leido = c.avisos[aviso.id];
  if (!leido?.detalle || !['titulo', 'lugar', 'ubicacion'].every(k => aviso[k] === leido[k])) return false;
  if (!aviso.detalle?.startsWith(leido.detalle)) return false;
  const agregado = aviso.detalle.slice(leido.detalle.length);
  if (!SIGUE.test(agregado)) return false;
  // Sin año, febrero puede tener 29 días.
  for (const [, dia, mes] of agregado.matchAll(/(\d+)\/(\d+)/g)) {
    if (!(+dia >= 1 && +dia <= [0,31,29,31,30,31,30,31,31,30,31,30,31][+mes])) return false;
  }
  return true;
}
// Los cambios de mano y las entradas cerradas que valen ahora: mientras siga vigente alguno de los avisos que lo cuentan (`x`).
// Si no está ninguno no se sabe qué pasó, igual que con un tramo que se quedó sin su aviso. Si alguno dice algo más (`duda`),
// tampoco se sabe: hasta que alguien lo lea puede ser al revés.
const cambiosDe = avisos => Object.values(CAMBIOS).flatMap(c => {
  const suyos = avisos.filter(x => x.id in c.avisos), vigentes = suyos.filter(x => x.estado === 'vigente'), otro = vigentes.find(x => !loDice(c, x));
  return vigentes.length || !suyos.length ? [{c, x: otro || vigentes[0], duda: !!otro}] : [];
});

// Los cortes que el buscador trata de rodear, con las mismas distancias que mira `revisar`. Sirve para proponer caminos: si uno
// queda libre o no lo dice la revisión. Por un corte de lugar aproximado o que nadie verificó no se propone cualquier desvío.
export function paraRodear(avisos, vecinales) {
  const tramos = new Set(), puntos = [], quizas = [], conAviso = new Set(avisos.map(tramoDe));
  for (const x of avisos) {
    if (x.estado !== 'vigente' || x.tipo === 'barrio' || x.corte === 'parcial' || x.corte === 'precaución') continue;
    const t = tramoDe(x);
    if (t) tramos.add(t);
    if (!aproximado(x)) puntos.push([x.lat, x.lon, radioDe(x)]);
    else if (!dibujado(x, t)) quizas.push([x.lat, x.lon, esCalle(x) ? CERCA_CALLE : CERCA_APROX]);
  }
  for (const t of Object.values(TRAMOS)) if (!conAviso.has(t)) tramos.add(t);
  for (const {posicion: {lat, lng}, reportes} of vecinales) {
    const r = reportes && resumirZona(reportes);
    if (r && pesarZona(r) > 2) (r.principal.revision === 'aprobado' ? puntos : quizas).push([lat, lng, CERCA_VECINAL]);
  }
  const cambios = cambiosDe(avisos).map(({c}) => c), dibujos = lista => lista.flatMap(t => t.lineas.map(decodificar));
  return {firmes: {lineas: dibujos([...tramos, ...cambios.filter(c => !c.sentido)]), manos: dibujos(cambios.filter(c => c.sentido)), puntos}, quizas};
}

// Avisos y reportes que tocan un camino, en el orden en que se los encuentra.
// `extremos` son la salida y el destino pedidos: el camino empieza y termina en la calle más cercana, y lo que
// queda en el medio también se revisa, en línea recta. Con GPS, la salida real está a menos de `margen` metros de la
// que se usa: lo que hay alrededor también cuenta. `rutas` son las partes del camino que tienen número de ruta.
// `medidas` guarda lo ya medido de este camino: con avisos nuevos, solo se mide lo que cambió de lugar. `cruces`: en qué puntos
// del camino empieza cada cuadra.
export function revisar(camino, avisos, vecinales, extremos = [camino[0], camino.at(-1)], margen = 0, rutas = [], medidas = new Map(), cruces = []) {
  const una = (clave, medida) => {
    if (!medidas.has(clave)) medidas.set(clave, medida());
    return medidas.get(clave);
  };
  const entero = [extremos[0], ...camino, extremos[1]];
  const tramos = [[extremos[0], camino[0]], [camino.at(-1), extremos[1]]]
    .map(t => ({t, largo: medir(t, ...t[1]).avance})).filter(({largo}) => largo > SIN_REVISAR);
  // Cerca de un tramo sin camino calculado no se sabe por dónde se pasa: se mira más lejos.
  const enHueco = (lat, lng) => tramos.some(({t, largo}) => medir(t, lat, lng).distancia <= Math.min(largo, 1000));
  const ubicar = (lat, lng) => una(lat + '/' + lng, () => {
    const {distancia: real, avance} = medir(entero, lat, lng);
    const salida = margen ? Math.max(0, medir([extremos[0], extremos[0]], lat, lng).distancia - margen) : Infinity;
    return {real, avance, distancia: Math.min(real, salida)};
  });
  // La salida o el destino sobre el tramo, también cuando la calle más cercana es la cerrada.
  const enPunta = t => {
    const hasta = hastaTramo(t);
    return hasta(...extremos[0]).d <= Math.max(EN_PUNTA, margen) || hasta(...extremos[1]).d <= EN_PUNTA || [camino[0], camino.at(-1)].some(p => hasta(...p).d <= SOBRE_TRAMO) ||
      tramos.some(({t: hueco}) => hueco.some(p => hasta(...p).d <= CERCA_TRAMO));
  };
  const conNumero = nombre => {
    const suyas = numeros(nombre);
    return rutas.filter(r => r.numeros.some(n => suyas.includes(n)));
  };
  const medirTramo = t => una(t, () => {
    const {alLado, ...m} = sobreTramo(entero, t), usa = m.metros > 0;
    // Al lado del tramo solo cuentan las partes del camino con su mismo número: así da igual en qué sentido se vaya.
    const mismas = () => conNumero(Object.values(t.avisos).join()).reduce((s, r) => s + sobreTramo(r.puntos, t).alLado, 0);
    return {...m, usa, punta: !usa && enPunta(t), dudoso: m.dudoso || (!usa && alLado >= ALGO && mismas() >= ALGO)};
  });
  const porRuta = x => una([x.lugar, x.lat, x.lon].join('/'), () => conNumero(x.lugar).some(r => medir(r.puntos, x.lat, x.lon).distancia <= MISMA_RUTA));
  const enCamino = [], cerca = [], previos = [], vecinos = [], sinTramo = [], dudosos = [];
  for (const x of avisos) {
    const vigente = x.estado === 'vigente', t = tramoDe(x), tramo = t && medirTramo(t), usa = !!tramo?.usa, grupo = t && (t.grupo || t.titulo);
    // Usar el tramo cerrado es tener el corte en el camino. También cuenta si se sale o se llega por él.
    if (usa || tramo?.punta) {
      (!vigente ? previos : usa ? enCamino : cerca).push({x, avance: tramo.avance, metros: usa ? 0 : tramo.distancia,
        usa: usa ? tramo.metros : 0, grupo, peso: vigente ? pesar(x, usa, false) : 2});
      continue;
    }
    const {real, distancia, avance} = ubicar(x.lat, x.lon), exacto = x.tipo !== 'barrio' && !aproximado(x), hueco = enHueco(x.lat, x.lon);
    // No saber hasta dónde llega un corte importa igual con su punto al lado que lejos.
    if (sinUbicar(x) && (real <= (CALLE.test(x.lugar) ? CERCA_APROX : SIN_UBICAR) || porRuta(x))) sinTramo.push(x);
    if (tramo?.dudoso && vigente && x.corte !== 'parcial' && x.corte !== 'precaución' && !dudosos.some(d => tramoDe(d) === t)) dudosos.push(x);
    if (!hueco && distancia > (exacto ? radioDe(x) : x.tipo === 'barrio' ? CERCA_BARRIO : CERCA_APROX)) {
      // Lo cruza o pasa al lado, sin usarlo.
      if (tramo?.distancia <= cercaTramo(x)) (vigente ? cerca : previos).push({x, avance: tramo.avance, metros: tramo.distancia, grupo, peso: 2});
      continue;
    }
    const enRuta = exacto && real <= radioDe(x), lejos = !exacto && !hueco && distancia > CERCA_CALLE;
    // Con el tramo dibujado ya se sabe que no va por él: haber pasado a 3 km del punto es una alerta, no un posible corte.
    const peso = !vigente || (lejos && esCalle(x)) || (aproximado(x) && !hueco && dibujado(x, t)) ? 2 : pesar(x, enRuta, lejos);
    (!vigente ? previos : enRuta ? enCamino : cerca).push({x, avance, metros: real, grupo, peso});
  }
  // Los avisos nunca se borran: un tramo sin ninguno de los suyos quiere decir que les cambiaron el id y el lugar, o que la
  // lista no cargó. Lo último que se supo es que estaba cerrado.
  const conAviso = new Set(avisos.map(tramoDe));
  const sinAviso = Object.values(TRAMOS).filter(t => !conAviso.has(t) && (medirTramo(t).usa || medirTramo(t).punta || medirTramo(t).dudoso));
  // Un cambio de mano o una entrada cerrada solo le importa a quien pasa por ahí. Se muestra con su nombre y abre el aviso. Si no
  // se sabe si sigue igual, el otro lado puede ser el cerrado.
  const cambiados = [];
  for (const {c, x, duda} of cambiosDe(avisos)) {
    const [cerrado, abierto] = una(c, () => porLaCalle(camino, cruces, c)), usa = cerrado.metros > USA_CAMBIO;
    if (usa && x) enCamino.push({x: {...x, titulo: c.titulo, lugar: c.lugar, corte: ''}, cambio: c, duda, metros: 0, usa: cerrado.metros,
      avance: medir([extremos[0], camino[0]], ...camino[0]).avance + cerrado.avance, grupo: c.titulo, peso: duda ? 4 : 5});
    if ((duda || !x) && (usa || abierto.metros > USA_CAMBIO)) x ? cambiados.push({c, x}) : sinAviso.push(c);
  }
  for (const x of vecinales) {
    const {lat, lng} = x.posicion, {real, distancia, avance} = ubicar(lat, lng);
    const resumen = (distancia <= CERCA_VECINAL || enHueco(lat, lng)) && resumirZona(x.reportes);
    if (resumen) vecinos.push({x, avance, metros: real, resumen, peso: pesarZona(resumen)});
  }
  for (const lista of [enCamino, cerca, previos, vecinos]) lista.sort((a, b) => a.avance - b.avance);
  // Varios avisos del mismo tramo son un solo corte al comparar caminos.
  const porCorte = new Map();
  for (const a of [...enCamino, ...cerca, ...previos, ...vecinos]) porCorte.set(a.grupo || a, Math.max(a.peso, porCorte.get(a.grupo || a) || 0));
  const pesos = [...porCorte.values()].sort((a, b) => b - a);
  // 3: puede estar cortado. 2: hay algo para mirar. 1: nada conocido, o solo reportes de paso sin corte.
  // `faltas`: cuánto hay de cada cosa que no se pudo revisar.
  const faltas = {puntas: tramos.length, dudas: sinTramo.length + sinAviso.length + dudosos.length + cambiados.length};
  return {enCamino, cerca, previos, vecinos, sinTramo, sinAviso, dudosos, cambiados, sinSaber: faltas.dudas > 0, pesos, nivel: pesos[0] > 2 ? 3 : pesos[0] || 1,
    faltas, incompleto: faltas.puntas + faltas.dudas > 0};
}

// Qué tan probable es que un auto no pase. 5: corte total en el camino. 4: corte en el camino sin detalle o sin
// verificar, o corte total cerca. 3: corte posible cerca, o reportes que se contradicen. Medio punto menos si está lejos.
// 2: paso limitado, barrio, previo o corte que un revisor ya no vio. 1: solo reportes de paso sin corte.
function pesar(x, enRuta, lejos) {
  if (x.tipo === 'barrio' || x.corte === 'parcial' || x.corte === 'precaución') return 2;
  return 3 + (x.corte === 'total') + enRuta - lejos / 2;
}
function pesarZona({peor, principal, contradictorio, mejoro}) {
  if (peor !== 'cortada') return peor === 'sin_corte' ? 1 : 2;
  const verificado = principal.revision === 'aprobado';
  return mejoro ? verificado ? 3 : 2 : verificado ? 5 : contradictorio ? 3 : 4;
}

export const alertas = r => r.enCamino.length + r.cerca.length + r.previos.length +
  r.vecinos.filter(v => v.resumen.peor !== 'sin_corte').length;

// El camino con la alerta menos grave. Los posibles cortes se comparan de a uno, del más grave al menos: así lo que
// comparten dos caminos no esconde la diferencia. Las alertas leves cuentan una sola vez.
// Después, gana el que tiene menos clases de cosas sin revisar. En un empate queda el primero, que es el más rápido.
export function elegir(opciones) {
  const claves = opciones.map(({revision: {pesos, faltas}}) => [...pesos.filter(p => p > 2), pesos.includes(2) ? 2 : 1, Object.values(faltas).filter(Boolean).length]);
  const menor = (a, b) => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
    return false;
  };
  return claves.reduce((mejor, c, i) => menor(c, claves[mejor]) ? i : mejor, 0);
}
// Si por `p` se está peor que por `o`: tiene alertas más graves, pasa por un vado, una parte para 4x4, una balsa o una parte
// privada por donde `o` no pasa, va mucho más por afuera del país, o le falta algo que a `o` no. Cada cosa se mira por separado:
// un vado no se nota en un camino al que ya le faltaba revisar otra parte, y cruzar otro no es lo mismo que cruzar ese.
const esPeor = (p, o) => elegir([p, o]) === 1 || p.peligros.some(k => !o.peligros.includes(k)) || p.fuera > 2 * o.fuera + 1000 || Object.entries(p.revision.faltas).some(([k, n]) => n > (o.revision.faltas[k] || 0));

// Un camino del buscador, con lo que hace falta para revisarlo. `cortadas`: si no se pudo usar la calle más cercana a cada punta.
export function armarOpcion(c, extremos, margen) {
  const desvios = separaciones(c.puntos, extremos);
  const cortada = (m, i) => c.saltos[i] > Math.max(OTRA_CALLE, m * OTRA_CALLE_LEJOS) || c.sueltas[i] > Math.max(OTRA_CALLE_SUELTA, m * OTRA_CALLE_LEJOS);
  return {...c, extremos, margen, desvios, cortadas: desvios.map(cortada), medidas: new Map(),
    // Qué partes van por una ruta con número, para los cortes que dicen la ruta y no el lugar.
    rutas: c.rutas.map(({ref, puntos}) => ({numeros: numeros(ref), puntos})).filter(r => r.numeros.length),
    fuera: metrosFuera([extremos[0], ...c.puntos, extremos[1]])};
}
export function revisarOpcion(o, avisos, vecinales) {
  const r = revisar(o.puntos, avisos || [], vecinales.filter(z => z.reportes), o.extremos, o.margen, o.rutas, o.medidas, o.cruces);
  Object.assign(r.faltas, {cortadas: o.cortadas.filter(Boolean).length, fuera: +(o.fuera > 0), balsa: +o.balsa, vados: o.vados.length, cuatro: +(o.cuatro > 0)});
  r.incompleto = Object.values(r.faltas).some(Boolean);
  return r;
}

// Sin los caminos mucho más largos que el habitual (el primero) que igual pasan por un posible corte: no ayudan.
export const utiles = opciones => opciones.filter(o => o === opciones[0] || o.revision.nivel < 3 || o.segundos <= opciones[0].segundos * 1.5 + 1200);

// Qué falta para poder decir que no hay alertas conocidas. `avisosEdad` y `vecinalesEdad`: hace cuánto se leyeron.
// `avisosDuda` es lo mismo que dice la pestaña Avisos: dudaAvisos, en index.html.
export function problemas(f) {
  const lista = [];
  if (!f.avisos) lista.push('No pudimos cargar los avisos de medios.');
  else {
    if (f.avisosFallo || !(f.avisosEdad <= AL_DIA)) lista.push('No pudimos actualizar los avisos de medios. Se usan los últimos que se cargaron.');
    if (f.avisosDuda) lista.push(`Avisos de medios: ${f.avisosDuda}. Puede faltar alguno.`);
  }
  if (!f.vecinalesLeidos || f.vecinales?.some(z => !z.reportes)) lista.push('No pudimos cargar los reportes vecinales.');
  else {
    if (f.vecinalesFallo || !(f.vecinalesEdad <= AL_DIA)) lista.push('No pudimos actualizar los reportes vecinales. Pueden faltar los más nuevos.');
    if (!f.vecinalesCompletos) lista.push('No pudimos cargar todos los reportes vecinales.');
  }
  return lista;
}

// Metros entre cada punto pedido y la punta del camino.
export const separaciones = (puntos, extremos) => [[extremos[0], puntos[0]], [puntos.at(-1), extremos[1]]]
  .map(t => medir(t, ...t[1]).avance);

// Metros del camino que quedan fuera de Paraguay, donde no hay avisos. El límite está simplificado a unos
// 60 m y hay calles que lo siguen: lo que está a menos de 150 m se toma como adentro.
let limite, hastaLimite;
function adentro(lat, lng) {
  let dentro = false;
  for (let i = 0, j = limite.length - 1; i < limite.length; j = i++) {
    const [a, b] = limite[i], [c, d] = limite[j];
    if ((a > lat) !== (c > lat) && lng < (d - b) * (lat - a) / (c - a) + b) dentro = !dentro;
  }
  return dentro;
}
export function metrosFuera(puntos) {
  limite ??= decodificar(LIMITE);
  hastaLimite ??= enGrilla([limite]);
  let total = 0, dentro = null;
  for (let i = 1; i < puntos.length; i++) {
    const [a, b] = [puntos[i - 1], puntos[i]], largo = medir([a, b], ...b).avance, partes = Math.ceil(largo / 400);
    const en = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (let k = 0; k < partes; k++) {
      const medio = en((k + .5) / partes);
      // Sin el límite cerca no se lo puede haber cruzado: sigue del mismo lado. Cerca, se mira de a 50 m.
      if (hastaLimite(...medio).d > 400) {
        dentro ??= adentro(...medio);
        if (!dentro) total += largo / partes;
        continue;
      }
      dentro = null;
      const finas = Math.ceil(largo / partes / 50);
      for (let j = 0; j < finas; j++) {
        const p = en((k + (j + .5) / finas) / partes);
        if (hastaLimite(...p).d > 150 && !adentro(...p)) total += largo / partes / finas;
      }
    }
  }
  return total;
}

// Lugares por donde Google Maps tiene que pasar para seguir el camino elegido (en un celular no acepta más de tres).
// Primero, donde se separa de los otros; después, repartidos. `evitar` descarta los que no conviene marcar como parada.
// Da null si no se puede distinguir de otro `peor`: el enlace podría abrir ese.
const SEPARADOS = 50, ENTRE_PASOS = 300;
export function puntosDePaso(puntos, otros, evitar = () => false) {
  const avances = [0];
  for (let i = 1; i < puntos.length; i++) avances.push(avances[i - 1] + medir([puntos[i - 1], puntos[i]], ...puntos[i]).avance);
  const largo = avances.at(-1), elegidos = [], separacion = Math.min(ENTRE_PASOS, largo * .1);
  const metros = (i, j) => medir([puntos[i], puntos[i]], ...puntos[j]).distancia;
  // Ni en las puntas ni dos veces en el mismo lugar, aunque el camino vuelva a pasar por ahí.
  const sirve = i => [0, puntos.length - 1, ...elegidos].every(j => metros(i, j) > separacion) && !evitar(...puntos[i]);
  const muestrear = cada => puntos.map((p, i) => i).filter(i => i % cada === 0), pocos = muestrear(Math.ceil(puntos.length / 150));
  for (const {puntos: otro, peor} of [...otros].sort((a, b) => !!b.peor - !!a.peor)) {
    if (elegidos.some(i => medir(otro, ...puntos[i]).distancia > SEPARADOS)) continue;
    // El punto más separado. Una diferencia corta puede caer entre dos muestras: contra un camino peor se miran todos.
    const buscar = (indices, hasta) => indices.map(i => ({i, d: hasta(...puntos[i])})).filter(({i, d}) => d > SEPARADOS && sirve(i))
      .reduce((a, b) => b.d > a.d ? b : a, {d: SEPARADOS});
    let lejos = buscar(pocos, (...p) => medir(otro, ...p).distancia);
    if (lejos.i === undefined && peor) {
      const hasta = enGrilla([otro]);
      lejos = buscar(muestrear(1), (...p) => hasta(...p).d);
    }
    if (lejos.i !== undefined && elegidos.length < 3) elegidos.push(lejos.i);
    else if (peor) return null;
  }
  if (largo >= 2000) for (const parte of [.5, .25, .75]) {
    const mejor = pocos.filter(i => Math.abs(avances[i] - largo * parte) < largo * .1 && elegidos.every(j => Math.abs(avances[i] - avances[j]) > largo * .08) && sirve(i))
      .reduce((a, b) => a === null || Math.abs(avances[b] - largo * parte) < Math.abs(avances[a] - largo * parte) ? b : a, null);
    if (mejor !== null && elegidos.length < 3) elegidos.push(mejor);
  }
  return elegidos.sort((a, b) => a - b).map(i => puntos[i]);
}

// Paradas para abrir el camino elegido en Google Maps, o null si no se ofrece: uno que puede estar cortado, porque Google no lo
// sabe y lo daría por bueno, si hay un corte que no se sabe ubicar, o si no se pudo usar la calle más cercana a una punta y Google
// podría ir por ahí. Se alejan de todos los avisos, aunque no estén en este camino, y de la salida por GPS.
export function paradasGoogle(o, otros, avisos = [], vecinales = []) {
  const {puntos, extremos: [salida], margen, revision: r} = o;
  if (r.nivel === 3 || r.sinSaber || r.faltas.cortadas) return null;
  const metros = (p, lat, lng) => medir([p, p], lat, lng).distancia;
  const caja = [0, 1].map(k => puntos.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity]));
  const alLado = p => p.every((v, k) => v > caja[k][0] - .03 && v < caja[k][1] + .03);
  const lejosDe = [...avisos.map(x => ({p: [x.lat, x.lon], radio: aproximado(x) || x.tipo === 'barrio' ? 1500 : 500})),
    ...vecinales.filter(z => z.reportes?.some(v => v.via !== 'sin_corte')).map(({posicion: {lat, lng}}) => ({p: [lat, lng], radio: 500}))].filter(({p}) => alLado(p));
  const cerrados = [...new Set(avisos.map(tramoDe))].filter(Boolean).map(hastaTramo);
  const evitar = (lat, lng) => (margen && metros(salida, lat, lng) < margen + 500) ||
    lejosDe.some(({p, radio}) => metros(p, lat, lng) < radio) || cerrados.some(hasta => hasta(lat, lng).d < CERCA_TRAMO);
  return puntosDePaso(puntos, otros.map(p => ({puntos: p.puntos, peor: esPeor(p, o)})), evitar);
}

// Enlace público, sin clave. Con salida por GPS no se la manda: Google usa la del dispositivo.
export function direccionGoogle({extremos: [salida, destino], margen}, paso) {
  const punto = p => p.map(v => v.toFixed(5)).join(',');
  return 'https://www.google.com/maps/dir/?' + new URLSearchParams({api: 1, travelmode: 'driving', destination: punto(destino),
    ...(margen ? {} : {origin: punto(salida)}), ...(paso.length && {waypoints: paso.map(punto).join('|')})});
}

// Google une las paradas por donde le conviene. `guiar` dice por dónde iría quien no conoce los cortes: si es peor que el camino
// elegido, se prueba con paradas que también lo separen de ese. Si no hay unas que sirvan, no hay enlace.
export async function enlaceGoogle(o, otros, avisos, vecinales, guiar) {
  const evitar = [...otros];
  for (let intento = 0; intento < 4; intento++) {
    const paso = paradasGoogle(o, evitar, avisos, vecinales), guia = paso && await guiar([o.extremos[0], ...paso, o.extremos[1]]);
    if (!guia) return null;
    const suya = armarOpcion(guia, o.extremos, o.margen);
    suya.revision = revisarOpcion(suya, avisos, vecinales);
    if (!esPeor(suya, o)) return direccionGoogle(o, paso);
    evitar.push(suya);
  }
  return null;
}

// Lo que se anuncia cuando se sabe si hay enlace: que sí, o que no.
const GOOGLE = ['Ya se puede abrir el camino en Google Maps.', 'No ofrecemos abrir este camino en Google Maps.'];

const minutos = segundos => Math.max(1, Math.round(segundos / 60));
export function duracion(segundos) {
  const total = minutos(segundos), h = Math.floor(total / 60), m = total % 60;
  return h ? h + ' h' + (m ? ' ' + m + ' min' : '') : m + ' min';
}

// Qué se dice de un camino sin posibles cortes cuando el habitual (el primero que da el buscador) tiene. Que lo evita solo se
// puede decir si se sabe dónde está el corte, y si no es solo lo que contaron vecinos y nadie verificó. La diferencia es la de los
// minutos que se leen en los botones.
export function comparar(o, habitual) {
  const [avisos, vecinos] = [[...habitual.revision.enCamino, ...habitual.revision.cerca], habitual.revision.vecinos].map(l => l.filter(a => a.peso > 2));
  const ubicado = ({x, cambio, duda}) => cambio ? !duda : aproximado(x) ? dibujado(x, tramoDe(x)) : !sinUbicar(x);
  const mas = minutos(o.segundos) - minutos(habitual.segundos), tiempo = mas ? duracion(Math.abs(mas) * 60) + (mas > 0 ? ' más' : ' menos') : 'casi lo mismo';
  if (!avisos.length && vecinos.every(v => v.resumen.principal.revision !== 'aprobado'))
    return `En el camino habitual hay ${vecinos.length > 1 ? 'cortes informados' : 'un corte informado'} por vecinos, sin verificar. Este no pasa por ahí y tarda ${tiempo}.`;
  return !o.revision.sinSaber && avisos.every(ubicado)
    ? `El camino habitual tiene un posible corte. Este lo evita y tarda ${tiempo}.`
    : `El camino habitual puede estar cortado. Este va por otro lado y tarda ${tiempo}, pero no sabemos si evita el corte.`;
}

const CORTES = {total: 'Corte total', parcial: 'Paso limitado: mirá el detalle', 'precaución': 'Se pasa con precaución'};
const km = new Intl.NumberFormat('es-PY', {maximumFractionDigits: 1});
const distancia = metros => metros < 1000 ? Math.round(metros / 10) * 10 + ' m'
  : enKm(metros) + ' km';
const enKm = metros => metros < 20000 ? km.format(metros / 1000) : String(Math.round(metros / 1000));
// Dónde queda un aviso. Al costado del camino, lo primero es a cuánto está: «a 0 m de la salida» parecía estar en la salida.
export const ubicacion = (avance, metros = 0) => metros > EN_CAMINO
  ? `A unos ${distancia(metros)} del camino, ${avance < 500 ? 'cerca de la salida' : 'a la altura del km ' + enKm(avance)}`
  : avance < 500 ? 'Cerca de la salida' : `A ${distancia(avance)} de la salida`;
const plural = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
const momento = new Intl.DateTimeFormat('es-PY', {timeZone: 'America/Asuncion', day: 'numeric', month: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});

function crear(etiqueta, texto, clase) {
  const e = document.createElement(etiqueta);
  if (texto) e.textContent = texto;
  if (clase) e.className = clase;
  return e;
}

// El buscador corre en otro hilo. Donde el navegador no puede, corre en la página.
export function abrirBuscador() {
  const esperan = new Map();
  let hilo = null, numero = 0, ultimo = 0, propio;
  const aca = async ({id, accion, dato}) => {
    propio ??= import('./ruteo.js').then(m => m.buscadorDelSitio());
    const b = await propio.catch(error => { propio = null; throw error; });
    return b[accion](dato, () => id === ultimo);
  };
  const sinHilo = () => {
    hilo?.terminate();
    hilo = null;
    for (const {mensaje, listo} of esperan.values()) listo(aca(mensaje));
    esperan.clear();
  };
  try {
    hilo = new Worker(new URL('./ruteo-worker.js', import.meta.url), {type: 'module'});
    hilo.onerror = e => { e.preventDefault(); sinHilo(); };
    hilo.onmessage = ({data: {id, respuesta, error}}) => {
      const {listo} = esperan.get(id) || {};
      esperan.delete(id);
      listo?.(error ? Promise.reject(Object.assign(new Error(error), {codigo: error})) : respuesta);
    };
  } catch { hilo = null; }
  const pedir = accion => dato => {
    const mensaje = {id: ++numero, accion, dato};
    if (accion === 'buscar') ultimo = mensaje.id;
    if (!hilo) return aca(mensaje);
    return new Promise(listo => {
      esperan.set(mensaje.id, {mensaje, listo});
      hilo.postMessage(mensaje);
    });
  };
  return {buscar: pedir('buscar'), guiar: pedir('guiar'), preparar: pedir('preparar')};
}
// Los reportes vecinales se arman de nuevo en cada lectura. Esto dice si cambiaron.
const dicen = zonas => JSON.stringify(zonas?.map(z => [z.posicion, z.reportes]));

// `fuentes()` da lo último que se leyó y `refrescar()` vuelve a leerlo. `activa()` dice si se está viendo este panel.
export function iniciar({version, map, fuentes, refrescar, activa, verAviso, abrirEnMapa, confirmarGPS, esperarBusqueda, iconos, fecha, adelantar}) {
  const $ = id => document.getElementById(id);
  // La página y este código se publican juntos, pero el navegador puede tener una de otra versión.
  if (version !== VERSION) {
    $('estadoLlegar').textContent = 'Hay una versión nueva del mapa. Recargá la página.';
    return null;
  }
  const capa = L.layerGroup().addTo(map);
  const buscador = abrirBuscador();
  // Mientras se escriben la salida y el destino ya se baja lo que usan todos los viajes.
  if (adelantar) buscador.preparar().catch(() => {});
  const campos = ['desde', 'hasta'].map((id, i) => ({
    id, letra: 'AB'[i], entrada: $(id), lista: $(id + 'Res'), punto: null, margen: 0, busqueda: null, buscando: ''
  }));
  let turno = 0, opciones = [], elegida = 0, rodeados = '', calles = '';
  let calculando = false, gps = null, movimientos = 0, encuadrado = -1, contenido = '', resumen = '';
  // También el teclado y los botones. Acomodar el tamaño del mapa no lo dispara.
  map.on('movestart zoomstart', () => { movimientos++; });

  const estado = texto => { $('estadoLlegar').textContent = texto; };
  const boton = () => { $('calcular').disabled = calculando || !!gps; };
  const marca = campo => L.marker(campo.punto, {interactive: false, keyboard: false, zIndexOffset: 2000,
    icon: L.divIcon({className: 'extremo', html: campo.letra, iconSize: [28, 28]})});

  function dibujar() {
    capa.clearLayers();
    const linea = (puntos, color, weight, dashArray) =>
      L.polyline(puntos, {color, weight, opacity: 1, interactive: false, dashArray}).addTo(capa);
    opciones.forEach((o, i) => { if (i !== elegida) linea(o.puntos, '#6b7c7f', 4); });
    const o = opciones[elegida];
    if (o) {
      linea(o.puntos, '#fff', 9);
      linea(o.puntos, '#1d4ed8', 5);
      // Punteado: lo que queda hasta la calle que se usa.
      [[o.extremos[0], o.puntos[0]], [o.puntos.at(-1), o.extremos[1]]].forEach((falta, i) => { if (o.desvios[i] > SIN_REVISAR || o.cortadas[i]) linea(falta, '#1d4ed8', 3, '4 8'); });
    }
    for (const c of campos) if (c.punto) marca(c).addTo(capa);
    // En el mapa, el botón dice cómo está el camino dibujado y abre la revisión.
    const v = o && veredicto(o), acceso = $('abrirLlegar');
    $('textoLlegar').textContent = v ? v.corto : '¿Puedo llegar?';
    acceso.className = 'boton' + (v ? ' ' + (v.clase || 'libre') : '');
    if (v) acceso.setAttribute('aria-label', v.titulo + '. Ver la revisión');
    else acceso.removeAttribute('aria-label');
    $('quitarCamino').hidden = !opciones.length;
  }

  // Deja el camino en la parte del mapa que no tapan los controles visibles.
  function encuadrar() {
    const o = opciones[elegida];
    if (!o) return;
    const m = map.getContainer().getBoundingClientRect(), panel = !matchMedia('(min-width:900px),(min-width:480px) and (max-height:520px)').matches;
    const tapan = selector => [...document.querySelectorAll(selector)].map(e => e.getBoundingClientRect())
      .filter(r => r.width && r.right > m.left && r.left < m.right && r.bottom > m.top && r.top < m.bottom);
    let arriba = 0, abajo = 0, derecha = 0;
    if (panel) for (const r of tapan('#busca,#zona,#accesoCamino .boton')) arriba = Math.max(arriba, r.bottom - m.top);
    for (const r of tapan('#map .leaflet-top.leaflet-right .leaflet-control')) if (r.bottom - m.top > arriba) derecha = Math.max(derecha, m.right - r.left);
    for (const r of tapan(panel ? '.leyenda,#yo,#estado,#map .leaflet-control-attribution' : '.leyenda,#map .leaflet-control-attribution')) abajo = Math.max(abajo, m.bottom - r.top);
    const margen = 22, libre = 64, sobra = arriba + abajo + 2 * margen + libre - m.height;
    // En una pantalla muy baja no entra todo: antes que sacar el camino de la vista, se acepta que algo lo tape.
    if (sobra > 0) {
      const parte = Math.max(0, 1 - sobra / (arriba + abajo));
      arriba *= parte;
      abajo *= parte;
    }
    map.fitBounds(L.latLngBounds([...o.puntos, ...o.extremos]), {animate: false,
      paddingTopLeft: [margen, arriba + margen], paddingBottomRight: [derecha + margen, abajo + margen]});
    encuadrado = movimientos;
  }

  // Un cambio en la salida o la llegada descarta el resultado anterior: ya no corresponde a lo que se lee arriba.
  function descartar() {
    ++turno;
    opciones = [];
    encuadrado = -1;
    $('cambioCamino').textContent = '';
    calculando = false;
    $('resultadoLlegar').hidden = true;
    $('resultadoLlegar').replaceChildren();
    boton();
    estado(gps ? 'Buscando tu ubicación…' : '');
    dibujar();
  }
  // Cada campo tiene su propia búsqueda. Se suelta antes de cancelarla, para no confundirla con una que falló.
  function soltar(campo) {
    const anterior = campo.busqueda;
    campo.busqueda = null;
    campo.buscando = '';
    anterior?.abort();
    campo.lista.hidden = true;
    if (campo === campos[0]) gps = null;
  }
  function fijar(campo, lat, lng, nombre, precision = null) {
    soltar(campo);
    if (precision > PRECISION_GPS) {
      campo.punto = null;
      campo.entrada.value = '';
      descartar();
      return estado(`Tu ubicación tiene un error de hasta ${distancia(precision)}. Escribí la salida o activá la ubicación precisa.`);
    }
    campo.punto = [lat, lng];
    campo.margen = precision === null ? 0 : (precision || 0) + REDONDEO;
    campo.entrada.value = nombre;
    descartar();
  }

  async function buscar(campo) {
    const q = campo.entrada.value.trim();
    if (!q) return campo.entrada.focus();
    if (campo.buscando === q) return;  // Ya se está buscando lo mismo.
    soltar(campo);
    boton();
    const control = campo.busqueda = new AbortController();
    campo.buscando = q;
    estado('Buscando…');
    let limite;
    try {
      await esperarBusqueda(() => control === campo.busqueda);
      if (control !== campo.busqueda) return;
      limite = setTimeout(() => control.abort(), 12000);
      const r = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=py&accept-language=es&q=' +
        encodeURIComponent(q), {signal: control.signal});
      if (!r.ok) throw new Error('Error ' + r.status);
      const lugares = await r.json();
      if (control !== campo.busqueda) return;
      campo.lista.replaceChildren(...lugares.map(x => {
        const li = crear('li'), b = crear('button', x.display_name);
        b.type = 'button';
        b.onclick = () => { fijar(campo, +x.lat, +x.lon, x.display_name.split(',').slice(0, 2).join(',')); $('calcular').focus(); };
        li.append(b);
        return li;
      }));
      campo.lista.hidden = !lugares.length;
      estado(lugares.length ? 'Elegí un resultado de la lista.' : 'Sin resultados. Probá con calle y ciudad.');
    } catch {
      if (control === campo.busqueda) estado('El buscador no respondió. Intentá de nuevo.');
    } finally {
      clearTimeout(limite);
      if (control === campo.busqueda) campo.buscando = '';
    }
  }

  async function ubicarme() {
    if (!navigator.geolocation) return estado('Tu navegador no permite obtener la ubicación.');
    if (!await confirmarGPS('Usamos tu zona aproximada como punto de salida. El camino se calcula en tu dispositivo: solo bajamos las calles de esa parte del país.')) return;
    // La salida anterior deja de valer ya: calcular espera a la nueva. Escribir otra salida cancela esta lectura.
    const [salida] = campos, lectura = {};
    soltar(salida);
    salida.punto = null;
    salida.entrada.value = '';
    gps = lectura;
    descartar();
    navigator.geolocation.getCurrentPosition(({coords}) => {
      // La misma zona de unos 140 m que usa el resto del mapa.
      if (gps === lectura) fijar(salida, Math.round(coords.latitude * 800) / 800, Math.round(coords.longitude * 750) / 750, 'Tu zona aproximada', coords.accuracy ?? 0);
    }, () => {
      if (gps !== lectura) return;
      gps = null;
      boton();
      estado('No pudimos obtener tu ubicación. Revisá el permiso o escribí la salida.');
    }, {enableHighAccuracy: true, timeout: 15000});
  }

  async function calcular() {
    if (calculando || gps) return;
    const falta = campos.find(c => !c.punto);
    if (falta) return falta.entrada.value.trim() ? buscar(falta)
      : (estado(falta.id === 'desde' ? 'Falta el punto de salida.' : 'Falta el destino.'), falta.entrada.focus());
    descartar();
    const actual = turno, quieto = movimientos;
    const extremos = campos.map(c => c.punto), {margen} = campos[0];
    calculando = true;
    boton();
    estado('Buscando caminos y revisando los avisos…');
    const demora = setTimeout(() => { if (actual === turno) estado('Seguimos buscando. Con poca señal puede tardar hasta un minuto…'); }, 6000);
    let limite;
    try {
      const buscar = async () => {
        // No se espera a los avisos nuevos para empezar. Si cambian los cortes se busca otra vez, con las calles ya bajadas.
        const cortes = cortesAhora();
        let [r] = await Promise.all([buscador.buscar({extremos, ...cortes}), refrescar()]);
        const nuevos = cortesAhora();
        rodeados = JSON.stringify(nuevos);
        if (actual === turno && rodeados !== JSON.stringify(cortes)) r = await buscador.buscar({extremos, ...nuevos});
        return r;
      };
      const respuesta = await Promise.race([buscar(), new Promise((_, no) => {
        limite = setTimeout(() => no(Object.assign(new Error('Tarda mucho'), {codigo: 'red'})), 60000);
      })]);
      if (actual !== turno) return;
      if (respuesta.codigo === 'lejos') return estado('No hay calles de Paraguay cerca de la salida o del destino.');
      if (respuesta.codigo !== 'ok') return estado('No encontramos un camino en auto entre esos puntos con las calles de Paraguay que figuran en el mapa.');
      calles = respuesta.fecha;
      opciones = respuesta.caminos.map(c => armarOpcion(c, extremos, margen));
      evaluar();
      opciones = utiles(opciones);
      elegida = elegir(opciones);
      estado('');
      const titulo = mostrar();
      // Si mientras tanto se fue a otra vista o movió el mapa, no se le cambia lo que está mirando.
      if (activa()) {
        const enMapa = map.getContainer().contains(document.activeElement);
        if (quieto === movimientos) encuadrar();
        // A quien está moviendo el mapa con el teclado no se le saca el foco.
        if (enMapa) estado(titulo.textContent + '.');
        else {
          titulo.focus({preventScroll: true});
          titulo.scrollIntoView({block: 'start'});
        }
      } else $('cambioCamino').textContent = titulo.textContent + '.';
    } catch (error) {
      if (actual !== turno) return;
      descartar();
      estado(error.codigo === 'red' ? 'No pudimos bajar las calles de la zona. Revisá tu conexión e intentá de nuevo.'
        : error.codigo === 'version' ? 'Hay una versión nueva del mapa. Recargá la página.' : 'No pudimos buscar el camino. Intentá de nuevo o recargá la página.');
    } finally {
      clearTimeout(limite);
      clearTimeout(demora);
      if (actual === turno) { calculando = false; boton(); }
    }
  }

  const cortesAhora = () => { const f = fuentes(); return paraRodear(f.avisos || [], f.vecinales); };
  // Con las mismas listas de antes el resultado es el mismo: no se vuelve a calcular. Las listas se dan por revisadas al final:
  // si algo falla, la próxima vez se intenta de nuevo.
  function evaluar() {
    const {avisos, vecinales, fluvial} = fuentes();
    // El pronóstico es independiente de los cortes. No cambia la búsqueda ni el orden de las opciones.
    if (fluvial) for (const o of opciones) o.fluvial = fluvial.revisar(o.puntos);
    for (const o of opciones) if (!o.revision || o.avisos !== avisos || o.vecinales !== vecinales) {
      const revision = revisarOpcion(o, avisos, vecinales);
      if (o.avisos !== avisos || dicen(o.vecinales) !== dicen(vecinales)) o.enlace = o.comprobando = undefined;
      Object.assign(o, {revision, avisos, vecinales});
    }
  }
  // Con un camino a la vista, los avisos y reportes nuevos se comparan apenas llegan. No se cambia el camino elegido.
  function revisarDeNuevo() {
    if (!opciones.length) return;
    const antes = resumen, caja = $('resultadoLlegar'), foco = caja.contains(document.activeElement);
    const anunciar = texto => {
      estado(texto);
      if (!activa()) $('cambioCamino').textContent = texto;
    };
    try { evaluar(); } catch {
      // Lo que se ve es de antes de los avisos nuevos: puede decir que no hay nada donde ahora hay un corte.
      descartar();
      if (foco) $('calcular').focus({preventScroll: true});
      return anunciar('No pudimos comparar tu camino con los últimos avisos. Tocá «Revisar camino» para intentar de nuevo.');
    }
    if (mostrar() && resumen !== antes) anunciar('La revisión cambió: ' + caja.querySelector('h3').textContent + '.');
    if (foco && !caja.contains(document.activeElement)) caja.querySelector('h3').focus({preventScroll: true});
  }

  // Lo que falta revisar de un camino: lo de las fuentes vale para todos, el resto es de cada uno.
  function faltasDe(o) {
    const lista = problemas(fuentes());
    [['la salida', 'salir', 'punto de salida', 'empieza'], ['el destino', 'llegar', 'destino', 'termina']].forEach(([nombre, usarla, punto, queda], i) => {
      const metros = distancia(o.desvios[i]);
      if (o.cortadas[i]) lista.push(`No encontramos cómo ${usarla} por la calle más cercana al ${punto}: puede haber un portón cerrado o faltar una unión en el mapa. El camino ${queda} a ${metros} (línea punteada).`);
      else if (o.desvios[i] > SIN_REVISAR) lista.push(`Entre ${nombre} y la calle más cercana hay ${metros} sin camino calculado (línea punteada).`);
    });
    if (o.balsa) lista.push('El camino cruza un río en balsa. No sabemos si está funcionando.');
    if (o.vados.length) {
      const [cuantos, lluvia] = o.vados.length === 1 ? ['un arroyo sin puente (vado o badén)', 'puede ser intransitable'] : [o.vados.length + ' arroyos sin puente (vados o badenes), el primero', 'pueden ser intransitables'];
      lista.push(`Según el mapa, el camino cruza ${cuantos} ${ubicacion(o.vados[0]).toLowerCase()}. Con lluvia ${lluvia}.`);
    }
    if (o.cuatro > 0) lista.push(`Según el mapa, ${distancia(Math.max(10, o.cuatro))} del camino son solo para vehículos 4x4.`);
    if (o.fuera > 0) lista.push(`Hay ${distancia(o.fuera)} fuera de Paraguay. Ahí no tenemos avisos.`);
    for (const x of o.revision.sinTramo) lista.push(`No sabemos en qué parte de la ruta es este corte: ${x.titulo}.`);
    for (const x of o.revision.dudosos) lista.push(`Tu camino va al lado de este corte y no sabemos si es la misma ruta: ${x.titulo}.`);
    for (const {c, x} of o.revision.cambiados) lista.push(`El aviso «${x.titulo}» cambió y todavía no lo comparamos con el mapa. Puede que ya no valga esto: «${c.titulo}».`);
    for (const t of o.revision.sinAviso) lista.push(`Tu camino usa o pasa al lado de un tramo que figuraba cerrado${o.avisos ? ' y ya no encontramos su aviso' : ''}: ${t.titulo}.`);
    return lista;
  }
  function veredicto(o) {
    const {nivel, enCamino, previos, vecinos} = o.revision;
    if (nivel === 3) return {titulo: 'Posible corte en este camino', corto: 'Posible corte', clase: 'corte'};
    if (nivel === 2) {
      const encima = enCamino.length || previos.length || vecinos.some(v => v.peso > 1);
      return {titulo: `Hay alertas ${encima ? 'en' : 'cerca de'} este camino`, corto: 'Hay alertas', clase: 'atencion'};
    }
    if (o.fluvial?.cruce) return {titulo: 'Riesgo de inundación previsto en la zona', corto: 'Riesgo previsto', clase: 'atencion'};
    return faltasDe(o).length || o.fluvial?.incompleto ? {titulo: 'Revisión incompleta', corto: 'Revisión incompleta', clase: 'atencion'}
      : o.fluvial ? {titulo: 'Sin avisos viales conocidos en este camino', corto: 'Sin avisos viales', clase: ''}
      : {titulo: 'Sin alertas conocidas en este camino', corto: 'Sin alertas conocidas', clase: ''};
  }

  function fila(icono, clase, titulo, lineas, abrir) {
    const li = crear('li', '', clase), b = crear('button', '', 'fila'), i = crear('i'), s = crear('span');
    b.type = 'button';
    i.innerHTML = icono;  // Dibujo fijo de la página, sin datos externos.
    s.append(crear('b', titulo), ...lineas.filter(Boolean).map(t => crear('small', t)));
    b.append(i, s);
    b.onclick = abrir;
    li.append(b);
    return li;
  }

  // El botón de Google Maps, o por qué no está. A dónde llevaría se comprueba después de mostrar el resultado, que no lo espera:
  // `o.enlace` no está definido hasta que se sabe, y es null si no se ofrece.
  function ponerGoogle(o) {
    const {revision: {nivel, sinSaber, faltas}, avisos, enlace} = o, nuevo = crear('div', '', 'google-camino'), texto = t => nuevo.append(crear('small', t));
    const viejo = $('resultadoLlegar').querySelector('.google-camino');
    // Sin la lista de avisos no se conocen los cortes: los reportes vecinales solos no alcanzan para ofrecer Google Maps.
    if (nivel === 3) texto('Este camino puede estar cortado y Google Maps podría no saberlo. Por eso no ofrecemos abrirlo ahí.');
    else if (!avisos) texto('No pudimos cargar los avisos de cortes. Por eso no ofrecemos abrirlo en Google Maps.');
    else if (sinSaber) texto('Hay un corte que no sabemos si toca tu camino, y Google Maps podría no conocerlo. Por eso no ofrecemos abrirlo ahí.');
    else if (faltas.cortadas) texto('No encontramos cómo usar la calle más cercana a una de las puntas, y Google Maps podría mandarte por ahí. Por eso no ofrecemos abrirlo ahí.');
    else if (enlace) {
      const google = crear('a', 'Abrir en Google Maps', 'boton');
      google.href = enlace;
      google.target = '_blank';
      google.rel = 'noopener noreferrer';
      nuevo.append(google);
      texto('Google Maps vuelve a calcular el camino: puede elegir otro y no conocer los cortes de este mapa.' +
        (enlace.includes('waypoints=') ? ' Los puntos intermedios aparecen como paradas.' : ''));
    } else if (enlace === null) texto('No ofrecemos abrirlo en Google Maps: podría llevarte por un camino parecido con más alertas, o con algo que este evita, como un vado.');
    else {
      const espera = crear('button', 'Abrir en Google Maps', 'boton');
      espera.type = 'button';
      espera.disabled = true;
      nuevo.append(espera);
      texto('Comprobando por dónde te llevaría Google Maps…');
      comprobarGoogle(o);
    }
    if (viejo.isEqualNode(nuevo)) return;
    viejo.replaceWith(nuevo);
    // Lo último que se anunció de Google Maps ya no es lo que se ve.
    if (GOOGLE.includes($('cambioCamino').textContent)) $('cambioCamino').textContent = '';
  }
  async function comprobarGoogle(o) {
    if (o.comprobando) return;
    const esta = o.comprobando = {}, otros = opciones.filter(p => p !== o);
    let limite;
    // Primero se dibuja el resultado.
    const enlace = await Promise.race([new Promise(listo => setTimeout(listo)).then(() => enlaceGoogle(o, otros, o.avisos, o.vecinales, buscador.guiar)),
      new Promise(listo => { limite = setTimeout(listo, 20000, null); })]).catch(() => null);
    clearTimeout(limite);
    if (o.comprobando !== esta) return;  // Llegaron otros avisos: hay que comprobarlo de nuevo.
    o.enlace = enlace;
    if (o !== opciones[elegida]) return;
    ponerGoogle(o);
    // El botón cambia sin que nadie toque nada: se anuncia una vez.
    const texto = GOOGLE[enlace ? 0 : 1];
    if (activa() && o.anunciado !== texto) $('cambioCamino').textContent = o.anunciado = texto;
  }

  // Dibuja el resultado y devuelve su título, o null si ya mostraba lo mismo.
  function mostrar() {
    const caja = $('resultadoLlegar'), o = opciones[elegida], {enCamino, cerca, previos, vecinos, nivel} = o.revision;
    const faltas = faltasDe(o), v = veredicto(o), f = fuentes();
    // La base entrega los de las últimas 48 h, pero sin conexión se siguen mostrando los que ya se habían leído.
    const notaVecinos = f.vecinalesFallo || !(f.vecinalesEdad <= AL_DIA)
      ? (f.vecinalesLeidos <= Date.now() ? `Leídos el ${momento.format(f.vecinalesLeidos)}. ` : '') + 'No pudimos actualizarlos: algunos pueden haber vencido.'
      : 'De las últimas 48 h.';
    const cortes = vecinos.filter(v => v.resumen.peor === 'cortada'), otros = vecinos.filter(v => v.resumen.peor !== 'cortada');
    const titulo = crear('h3', v.titulo, v.clase);
    titulo.tabIndex = -1;
    const partes = [titulo];
    if (o.fluvial?.texto) partes.push(crear('p', o.fluvial.texto, 'aviso-fluvial'));
    const cuenta = [enCamino.length && plural(enCamino.length, 'aviso vigente en la ruta', 'avisos vigentes en la ruta'),
      cerca.length && plural(cerca.length, 'aviso vigente cerca', 'avisos vigentes cerca'),
      cortes.length && plural(cortes.length, 'zona con reporte vecinal de corte total', 'zonas con reportes vecinales de corte total'),
      previos.length && plural(previos.length, 'aviso previo', 'avisos previos')].filter(Boolean);
    if (cuenta.length) partes.push(crear('p', cuenta.join(' · ') + '.'));
    if (faltas.length) {
      const ul = crear('ul', '', 'faltas');
      ul.append(...faltas.map(t => crear('li', t)));
      partes.push(crear('p', 'La revisión está incompleta:'), ul);
    }
    const [habitual] = opciones;
    if (nivel < 3 && habitual.revision.nivel === 3) partes.push(crear('p', comparar(o, habitual)));
    // Un corte que se supo después de buscar todavía no se intentó rodear.
    if (opciones.every(p => p.revision.nivel === 3)) partes.push(crear('p', JSON.stringify(cortesAhora()) === rodeados
      ? 'No encontramos un camino razonable que evite todos los posibles cortes.'
      : 'Los cortes cambiaron desde que buscaste. Tocá «Revisar camino» para ver si hay otro camino.'));
    if (nivel < 3) partes.push(crear('p', 'Puede haber cortes que nadie informó. No cruces si el agua cubre el camino.'));
    if (o.tierra >= 1000) partes.push(crear('p', `Según el mapa, al menos ${distancia(o.tierra)} son de tierra: con lluvia pueden quedar intransitables.`));
    if (o.privado) partes.push(crear('p', 'Parte del camino es privada o pasa por un portón privado: puede que necesites permiso.'));

    const selector = crear('div', '', 'opciones-camino');
    selector.setAttribute('role', 'group');
    selector.setAttribute('aria-label', 'Caminos encontrados');
    opciones.forEach((p, i) => {
      const b = crear('button'), n = alertas(p.revision);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(i === elegida));
      b.append(crear('b', distancia(p.metros)), crear('span', duracion(p.segundos)),
        crear('small', p.revision.nivel === 3 ? 'Posible corte · ' + plural(n, 'alerta', 'alertas') : n ? plural(n, 'alerta', 'alertas')
          : veredicto(p).corto));
      b.onclick = () => {
        elegida = i;
        estado('');  // Lo que se anunció era del otro camino.
        $('cambioCamino').textContent = '';
        mostrar();
        encuadrar();
        caja.querySelectorAll('.opciones-camino button')[i].focus();
      };
      selector.append(b);
    });
    partes.push(selector);

    const bloque = (nombre, nota, filas) => {
      if (!filas.length) return;
      const ul = crear('ul', '', 'lista-camino');
      ul.append(...filas);
      partes.push(crear('h4', nombre), ...(nota ? [crear('p', nota)] : []), ul);
    };
    const deAviso = ({x, avance, metros, usa, cambio}) => fila(iconos[x.tipo] || iconos.aviso, x.estado, x.titulo,
      [x.lugar, [CORTES[x.corte], fecha(x.fecha)].filter(Boolean).join(' · '),
        ubicacion(avance, metros) + (usa ? `. Tu camino va ${distancia(usa)} ${cambio?.sentido ? 'en el sentido cerrado' : 'por este tramo'}` : aproximado(x) ? ' · ubicación aproximada' : '')],
      // Si los avisos se volvieron a leer, se abre el que está ahora en el mapa.
      () => verAviso(fuentes().avisos?.find(a => a.id === x.id) || x));
    const deVecinos = ({x, avance, metros, resumen: r}) => fila(iconos.vecinal, r.peor === 'cortada' ? 'vigente' : 'vecinal',
      (r.contradictorio ? 'Reportes contradictorios: ' : '') + [...new Set(r.reportes.map(v => vias[v.via] || 'Sin detalle'))].join(' / '),
      [...r.reportes.slice(0, r.visibles).map(v => [vias[v.via] || 'Sin detalle', incidentes[v.incidente] || 'Inundación',
        v.revision === 'aprobado' ? 'Verificado' : 'Sin verificar', momento.format(Date.parse(v.creado))].join(' · ')),
      r.reportes.length > r.visibles && `Y ${r.reportes.length - r.visibles} más`, ubicacion(avance, metros)], () => abrirEnMapa(x.abrir));
    // Lo más grave va antes del botón del mapa, para que en el celular no quede escondido más abajo.
    bloque('En el camino', '', enCamino.map(deAviso));
    bloque('Vecinos informan corte total', notaVecinos, cortes.map(deVecinos));
    const cercaGrave = cerca.filter(c => c.peso > 2), cercaLeve = cerca.filter(c => !cercaGrave.includes(c));
    bloque('Posibles cortes cerca', 'Pueden estar o no sobre tu ruta.', cercaGrave.map(deAviso));
    const ver = crear('button', 'Ver el camino en el mapa', 'boton prim ver-camino');
    ver.type = 'button';
    ver.onclick = () => abrirEnMapa(encuadrar);
    const salidas = crear('div', '', 'salidas-camino'), grave = partes.length;
    salidas.append(ver, crear('div', '', 'google-camino'));
    bloque('Cerca del camino', 'Barrios afectados, pasos limitados y cortes que tu camino cruza o tiene cerca.', cercaLeve.map(deAviso));
    bloque('Otros reportes vecinales', notaVecinos, otros.map(deVecinos));
    bloque('Avisos previos en el camino', 'Sin novedades recientes. Pueden seguir igual o estar resueltos.', previos.map(deAviso));

    const fuentesTexto = crear('small', '', 'fuentes-camino');
    fuentesTexto.innerHTML = 'Tiempos sin contar tránsito, agua ni desvíos. Camino calculado en tu dispositivo con datos © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> (<a href="calles/LEEME.txt" target="_blank" rel="noopener">datos y licencia ODbL</a>). <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Corregir el mapa</a>.';
    if (calles) fuentesTexto.append(` Calles del ${fecha(calles)}.`);
    const {avisosFecha} = f;
    if (o.margen) partes.push(crear('small', `Tu salida es aproximada: puede estar a ${distancia(o.margen)} de donde estás. También revisamos esa zona.`, 'fuentes-camino'));
    partes.push(crear('small', avisosFecha ? 'Avisos de medios actualizados el ' + momento.format(avisosFecha) + '.' : '', 'fuentes-camino'), fuentesTexto);

    resumen = titulo.textContent + '|' + alertas(o.revision) + '|' + (o.fluvial?.texto || '');
    const nuevo = elegida + '|' + partes.map(p => p.textContent).join('|');
    if (nuevo === contenido && !caja.hidden) {
      // Lo de Google Maps puede cambiar sin que cambie el resto.
      ponerGoogle(o);
      return null;
    }
    contenido = nuevo;
    partes.splice(grave, 0, salidas);
    caja.replaceChildren(...partes);
    ponerGoogle(o);
    caja.hidden = false;
    dibujar();
    return titulo;
  }

  for (const c of campos) {
    c.entrada.addEventListener('input', () => {
      soltar(c);
      c.punto = null;
      descartar();
    });
    c.entrada.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !c.punto) { e.preventDefault(); buscar(c); }
    });
    $(c.id + 'Buscar').onclick = () => buscar(c);
  }
  $('salidaGPS').onclick = ubicarme;
  $('formLlegar').addEventListener('submit', e => { e.preventDefault(); calcular(); });
  $('borrarCamino').onclick = $('quitarCamino').onclick = () => {
    for (const c of campos) { soltar(c); c.punto = null; c.entrada.value = ''; }
    descartar();
  };
  // Con una ficha abierta, el botón del mapa se esconde en el celular y en el panel puede quedar más abajo de lo que se ve.
  const seVe = e => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  };
  $('quitarCamino').addEventListener('click', () => {
    const botones = [$('abrirLlegar'), $('cerrar')], visible = botones.find(seVe), otro = botones.find(e => e.offsetParent);
    if (visible || !otro) (visible || map.getContainer()).focus({preventScroll: true});
    else otro.focus();
  });
  // Los datos también vencen sin que llegue nada nuevo.
  // Al volver a la página, lo vencido se marca antes de esperar a la red.
  const alDia = () => {
    if (!opciones.length || document.hidden) return;
    revisarDeNuevo();
    Promise.resolve(refrescar(5 * 60000)).finally(revisarDeNuevo);
  };
  setInterval(alDia, 60000);
  document.addEventListener('visibilitychange', alDia);
  addEventListener('pageshow', e => { if (e.persisted) alDia(); });

  const nombrar = (lat, lng) => `Punto ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  return {
    revisarDeNuevo,
    // En el celular, los controles del mapa recién se ven al volver: el camino se acomoda otra vez si nadie movió el mapa.
    alVerMapa() { if (opciones.length && encuadrado === movimientos) encuadrar(); },
    // Desde la ficha de un punto: la ubicación propia es la salida; cualquier otro lugar, el destino.
    usar({lat, lng, tipo, precision}, nombre) {
      fijar(campos[tipo === 'gps' ? 0 : 1], lat, lng, tipo === 'toque' ? nombrar(lat, lng) : nombre, tipo === 'gps' ? precision ?? 0 : null);
    },
    // Tocar el mapa con el panel al lado completa lo que falta; con las dos puntas puestas, cambia el destino.
    tocar(lat, lng) { fijar(campos.find(c => !c.punto) || campos[1], lat, lng, nombrar(lat, lng)); }
  };
}
